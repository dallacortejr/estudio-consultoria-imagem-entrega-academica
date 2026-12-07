import { useEffect, useRef, useState } from "react";
import { Download, Eye } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { apiUrl, download, request, RequestError } from "./api";
import type { Session } from "./types";

type OnDelivery = (session: Session, downloaded: boolean) => void;

type Issue = {
  page: number;
  field: string;
  name?: string;
  problem: string;
  blocking: boolean;
};

type Preview = {
  working?: boolean;
  id: string;
  revision: number;
  pages: number;
  pdf_ready: boolean;
  issues: Issue[];
};

type PreviewState =
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "error"; message: string }
  | { kind: "ready"; value: Preview };

const renderTimeout = 260_000;
const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : "Não foi possível concluir a operação.";

async function fetchDocument(path: string, mime: string, signal: AbortSignal) {
  const response = await fetch(apiUrl(path), { credentials: "include", cache: "no-store", signal });
  if (response.status === 401) throw new Error("Entre novamente para acessar o dossiê.");
  if (!response.ok || !response.headers.get("content-type")?.startsWith(mime)) {
    throw new Error("Não foi possível carregar o arquivo. Tente novamente.");
  }
  return response.blob();
}

function PreviewPage({ path, page }: { path: string; page: number }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = "";
    fetchDocument(
      path,
      "image/png",
      AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
    )
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(errorMessage(e));
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path, attempt]);

  if (error)
    return (
      <div>
        <p role="alert">{error}</p>
        <button
          type="button"
          onClick={() => {
            setError("");
            setAttempt((n) => n + 1);
          }}
        >
          Recarregar página
        </button>
      </div>
    );
  if (!url) return <p role="status">Carregando página {page}…</p>;
  return (
    <img
      className="mx-auto block w-full rounded-sm"
      src={url}
      alt={page === 1 ? "Capa do dossiê" : `Composição da página ${page}`}
      width={960}
      height={540}
      onError={() => setError("Não foi possível exibir a página.")}
    />
  );
}

function DeliveryPreview({
  sessionId,
  onOpenEditor,
  onDelivery,
  onWorking,
}: {
  sessionId: string;
  onOpenEditor: () => void;
  onDelivery: OnDelivery;
  onWorking: (working: boolean) => void;
}) {
  const base = `/sessions/${encodeURIComponent(sessionId)}/visual-project`;
  const [state, setState] = useState<PreviewState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const { revision } = await request<{ revision: number }>(
          base + "/working",
          "POST",
          undefined,
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        const value = await request<Preview>(
          base + `/revisions/${revision}/preview`,
          "POST",
          undefined,
          { signal: controller.signal, timeoutMs: renderTimeout },
        );
        if (!controller.signal.aborted) setState({ kind: "ready", value });
      } catch (e) {
        if (controller.signal.aborted) return;
        setState(
          e instanceof RequestError && e.status === 404
            ? { kind: "missing" }
            : { kind: "error", message: errorMessage(e) },
        );
      }
    }
    void load();
    return () => controller.abort();
  }, [base, attempt]);

  function refresh() {
    setState({ kind: "loading" });
    setAttempt((n) => n + 1);
  }

  if (state.kind === "ready")
    return (
      <ReadyPreview
        base={base}
        preview={state.value}
        refresh={refresh}
        onDelivery={onDelivery}
        onWorking={onWorking}
      />
    );
  if (state.kind === "loading") return <p role="status">Preparando a visualização do dossiê…</p>;
  if (state.kind === "missing")
    return (
      <div>
        <p>
          Este atendimento ainda não tem um projeto visual salvo. Crie o dossiê no editor e atualize
          a visualização.
        </p>
        <div className="actions">
          <button type="button" onClick={onOpenEditor}>
            Abrir editor visual
          </button>
          <button type="button" onClick={refresh}>
            Atualizar visualização
          </button>
        </div>
      </div>
    );
  return (
    <div>
      <p role="alert">{state.message}</p>
      <button type="button" onClick={refresh}>
        Tentar novamente
      </button>
    </div>
  );
}

function ReadyPreview({
  base,
  preview,
  refresh,
  onDelivery,
  onWorking,
}: {
  base: string;
  preview: Preview;
  refresh: () => void;
  onDelivery: OnDelivery;
  onWorking: (working: boolean) => void;
}) {
  const [page, setPage] = useState(1);
  const [pdfState, setPdfState] = useState<"idle" | "working" | "stale" | "done">("idle");
  const [error, setError] = useState("");
  const pendingDownload = useRef<AbortController | null>(null);
  useEffect(() => () => pendingDownload.current?.abort(), []);
  const pageIssues = preview.issues.filter((issue) => issue.page === page || issue.page === 0);
  const problemPages = [
    ...new Set(preview.issues.map((issue) => issue.page).filter((n) => n > 0)),
  ].sort((a, b) => a - b);

  async function savePdf() {
    if (pendingDownload.current) return;
    if (
      !window.confirm(
        "Gerar o PDF final e encerrar este atendimento? Você poderá reabri-lo pelo Histórico de casos.",
      )
    )
      return;
    const controller = new AbortController();
    pendingDownload.current = controller;
    onWorking(true);
    setPdfState("working");
    setError("");
    let delivered: Session | undefined;
    let downloaded = false;
    try {
      const { id, revision, session } = await request<{
        id: string;
        revision: number;
        session: Session;
      }>(base + `/revisions/${preview.revision}/delivery`, "POST", undefined, {
        signal: controller.signal,
        timeoutMs: renderTimeout,
      });
      delivered = session;
      if (controller.signal.aborted) return;
      const pdf = await fetchDocument(
        base + `/artifacts/${encodeURIComponent(id)}`,
        "application/pdf",
        AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]),
      );
      if (controller.signal.aborted) return;
      download(pdf, `dossie-revisao-${revision}.pdf`);
      downloaded = true;
      setPdfState("done");
    } catch (e) {
      if (controller.signal.aborted) return;
      setError(errorMessage(e));
      setPdfState(e instanceof RequestError && e.status === 409 ? "stale" : "idle");
    } finally {
      pendingDownload.current = null;
      if (!controller.signal.aborted) {
        onWorking(false);
        if (delivered) onDelivery(delivered, downloaded);
      }
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="muted small">
          {preview.working ? "Dossiê em andamento" : `Revisão visual ${preview.revision}`} ·{" "}
          {preview.pages} páginas
        </p>
        <div className="actions">
          <button type="button" onClick={refresh} disabled={pdfState === "working"}>
            Atualizar visualização
          </button>
          <button
            type="button"
            disabled={!preview.pdf_ready || pdfState === "working" || pdfState === "stale"}
            onClick={() => void savePdf()}
          >
            <Download size={16} /> Gerar dossiê para entrega
          </button>
        </div>
      </div>
      {pdfState === "working" && <p role="status">Gerando o PDF final…</p>}
      {pdfState === "done" && <p role="status">Download do PDF iniciado.</p>}
      {error && <p role="alert">{error}</p>}
      {!preview.pdf_ready && <p>Resolva as pendências que bloqueiam o PDF no editor visual.</p>}
      <PreviewPage
        key={page}
        page={page}
        path={base + `/previews/${encodeURIComponent(preview.id)}/pages/${page}`}
      />
      <nav className="flex flex-wrap items-center gap-2" aria-label="Páginas da visualização">
        <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>
          Anterior
        </button>
        <label className="flex items-center gap-2">
          Ir à página
          <select value={page} onChange={(event) => setPage(Number(event.target.value))}>
            {Array.from({ length: preview.pages }, (_, i) => (
              <option key={i + 1} value={i + 1}>
                {i === 0 ? "01 · Capa" : String(i + 1).padStart(2, "0")}
              </option>
            ))}
          </select>
        </label>
        <button type="button" disabled={page === preview.pages} onClick={() => setPage(page + 1)}>
          Próxima
        </button>
        {!!problemPages.length && (
          <label className="flex items-center gap-2">
            Páginas com avisos
            <select
              value={problemPages.includes(page) ? page : ""}
              onChange={(event) => {
                if (event.target.value) setPage(Number(event.target.value));
              }}
            >
              <option value="">Selecione</option>
              {problemPages.map((n) => (
                <option key={n} value={n}>
                  Página {n}
                </option>
              ))}
            </select>
          </label>
        )}
      </nav>
      {!!pageIssues.length && (
        <details key={page} open>
          <summary>
            {pageIssues.length} {pageIssues.length === 1 ? "aviso" : "avisos"} nesta visualização
          </summary>
          <ul className="list-disc pl-5">
            {pageIssues.map((issue) => (
              <li key={`${issue.page}:${issue.field}:${issue.problem}`}>
                {issue.page === 0 ? "Documento" : `Página ${issue.page}`} ·{" "}
                {issue.name || issue.field} · {issue.problem}
                {issue.blocking && " (bloqueia o PDF)"}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

export function DossierDelivery({
  sessionId,
  disabled,
  onOpenEditor,
  onDelivery,
}: {
  sessionId: string;
  disabled: boolean;
  onOpenEditor: () => void;
  onDelivery: OnDelivery;
}) {
  const [open, setOpen] = useState(false);
  const [working, setWorking] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!working) setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <button type="button" disabled={disabled}>
          <Eye size={16} /> Visualizar dossiê
        </button>
      </DialogTrigger>
      <DialogContent className="w-[calc(100%-1rem)] max-w-5xl max-h-[94dvh] overflow-y-auto">
        <DialogTitle className="pr-8">Visualizar dossiê</DialogTitle>
        <DialogDescription>
          Confira o trabalho atual antes de gerar o PDF para entrega.
        </DialogDescription>
        {open && (
          <DeliveryPreview
            sessionId={sessionId}
            onOpenEditor={onOpenEditor}
            onDelivery={onDelivery}
            onWorking={setWorking}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
