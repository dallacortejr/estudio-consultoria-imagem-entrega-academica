import { useEffect, useState } from "react";
import { Check, CheckCheck, Download, RotateCcw, Save } from "lucide-react";
import type { Package, Session, Source } from "./types";
import { apiUrl, request } from "./api";
import { DossierDelivery } from "./DossierDelivery";
import { SourceArchive } from "./SourceArchive";
import { clientName } from "./format";

const dudaPortrait = "/copilota.png?v=duda-rosa-malva";

export function Dossie({
  session: s,
  pack,
  busy,
  connected,
  onDelivery,
  onSave,
  onDirty,
  onDecision,
  onExport,
  onPhoto,
  onRemovePhoto,
}: {
  session: Session;
  pack: Package;
  busy: boolean;
  connected: boolean;
  onDelivery: (session: Session, downloaded: boolean) => void;
  onDirty: (dirty: boolean) => void;
  onSave: (page: string, text: string) => Promise<boolean>;
  onDecision: (page: string, decision: string) => Promise<unknown>;
  onExport: () => Promise<unknown>;
  onPhoto: (page: string, file: File) => Promise<unknown>;
  onRemovePhoto: (page: string, index: number) => Promise<unknown>;
}) {
  const [page, setPage] = useState(pack.paginas[0]!),
    [edits, setEdits] = useState<Record<string, string>>({});
  const [focused, setFocused] = useState("");
  const [preview, setPreview] = useState<{
    page: string;
    revision: number;
    texto: string;
    fontes: Source[];
  }>();
  const [editingPreview, setEditingPreview] = useState(false);
  const [pendingPage, setPendingPage] = useState("");
  const [previewError, setPreviewError] = useState<{ page: string; message: string }>();
  const previewBusy = pendingPage === page;
  const error = previewError?.page === page ? previewError.message : undefined;
  const shown = preview?.page === page ? preview : undefined;
  const color = s.avaliacao["coloracao"];
  const confirmed = ["sim", "true", "1"].includes(
    String(color?.["confirmada_pelo_consultor"]).trim().toLowerCase(),
  );
  const face = s.avaliacao["visagismo"]?.["formato_rosto"];
  const biotype = s.avaliacao["medidas"]?.["biotipo_confirmado"];
  const objective = s.questionario["objetivo"]?.trim();
  let hint = objective
    ? `Use o objetivo relatado como ponto de partida: “${objective}”.`
    : "Registre o que foi observado e como isso orienta este bloco.";
  if (/visagismo|rosto|cabelo|franja/i.test(page))
    hint = face
      ? `Relacione as recomendações ao formato registrado na ficha: ${face}.`
      : "Registre o formato do rosto na Avaliação do consultor antes de orientar corte ou acessórios.";
  if (/tipologia|silhueta|proporç/i.test(page))
    hint = biotype
      ? `Use o biotipo confirmado na ficha como referência: ${biotype}.`
      : "Confira as medidas e registre o biotipo na Avaliação do consultor.";
  if (/coloração|cartela|composições de looks/i.test(page))
    hint =
      confirmed && color?.["cartela"]
        ? `Use a cartela confirmada ${color["cartela"]} para orientar as cores deste bloco.`
        : "Confira o teste e confirme a cartela na Avaliação de coloração.";
  async function preparePreview() {
    setPreview(undefined);
    setEditingPreview(false);
    setPendingPage(page);
    setPreviewError(undefined);
    try {
      const result = await request<{ revision: number; texto: string; fontes: Source[] }>(
        `/sessions/${s.id}/pages/${encodeURIComponent(page)}/draft-preview`,
        "POST",
      );
      setPreview({ ...result, page });
    } catch (cause) {
      setPreviewError({
        page,
        message: cause instanceof Error ? cause.message : "A sugestão está indisponível.",
      });
    } finally {
      setPendingPage("");
    }
  }
  const saved = s.paginas[page],
    text = edits[page] ?? saved?.texto ?? "";
  const dirty = text !== (saved?.texto ?? ""),
    approved = Boolean(saved?.aprovada) && !dirty;
  const photos = s.fotos[page] ?? [];
  const count = pack.paginas.filter((p) => s.paginas[p]?.aprovada).length;
  const hasUnsavedText = Object.entries(edits).some(([p, t]) => t !== (s.paginas[p]?.texto ?? ""));
  useEffect(() => {
    onDirty(hasUnsavedText);
  }, [hasUnsavedText, onDirty]);
  async function applyPreview() {
    if (!shown?.texto.trim() || text.trim() || approved || shown.revision !== s.revision) return;
    setPendingPage(page);
    setPreviewError(undefined);
    try {
      const latest = await request<Session>(`/sessions/${s.id}`);
      if (
        latest.revision !== shown.revision ||
        latest.paginas[page]?.aprovada ||
        latest.paginas[page]?.texto?.trim()
      ) {
        setPreview(undefined);
        setPreviewError({
          page,
          message: "O atendimento mudou. Peça uma nova sugestão para conferir a ficha atual.",
        });
        return;
      }
      setEdits((previous) =>
        previous[page]?.trim() ? previous : { ...previous, [page]: shown.texto },
      );
      setPreview(undefined);
    } catch (cause) {
      setPreviewError({
        page,
        message: cause instanceof Error ? cause.message : "Não foi possível conferir a ficha.",
      });
    } finally {
      setPendingPage("");
    }
  }
  async function save() {
    if (!(await onSave(page, text))) return;
    setEdits((prev) => {
      const next = { ...prev };
      delete next[page];
      return next;
    });
  }
  function openEditor() {
    const configured = import.meta.env["VITE_DOSSIE_EDITOR_URL"];
    const url = new URL(configured || window.location.href, window.location.origin);
    if (!configured) {
      url.port = "3020";
      url.pathname = "/";
    }
    url.search = new URLSearchParams({ sid: s.id, work: "1" }).toString();
    url.hash = "";
    window.open(url.toString(), "_blank", "noopener,noreferrer");
  }
  return (
    <section className="dossier-layout">
      <div className="actions" style={{ gridColumn: "1 / -1" }}>
        <button disabled={busy || !connected || dirty || hasUnsavedText} onClick={openEditor}>
          Abrir editor visual
        </button>
        {import.meta.env["VITE_HOSTED_DEMO"] === "true" ? (
          connected && (
            <a
              className="button"
              href={apiUrl("/visual-models/example/pdf")}
              target="_blank"
              rel="noopener noreferrer"
            >
              Ver dossiê de exemplo
            </a>
          )
        ) : (
          <DossierDelivery
            key={s.id}
            sessionId={s.id}
            disabled={busy || !connected || hasUnsavedText}
            onOpenEditor={openEditor}
            onDelivery={onDelivery}
          />
        )}
      </div>
      {s.dossie_origem && <SourceArchive key={s.id} session={s} />}
      <aside className="panel page-list">
        <div className="eyebrow">Seu dossiê</div>
        <h3>Seções do dossiê</h3>
        <div className="progress-track">
          <span style={{ width: `${(count / pack.paginas.length) * 100}%` }} />
        </div>
        <p className="muted small">
          {count} de {pack.paginas.length} seções aprovadas
        </p>
        <nav aria-label="Seções do dossiê">
          {pack.paginas.map((p, i) => (
            <button
              className={p === page ? "selected" : ""}
              key={p}
              onClick={() => {
                if (p !== page) {
                  setFocused("");
                  setPage(p);
                }
              }}
            >
              <span className="page-number">
                {s.paginas[p]?.aprovada ? <Check size={14} /> : String(i + 1).padStart(2, "0")}
              </span>
              <span>{p}</span>
            </button>
          ))}
        </nav>
        <section className="dossier-backup" aria-labelledby="dossier-backup-title">
          <h4 id="dossier-backup-title">Salvar o trabalho no computador</h4>
          <p>
            O ZIP inclui os dados salvos e, quando há um projeto visual, a versão atual do dossiê
            com seus recursos de edição. Guarde o arquivo no local de sua escolha.
          </p>
          <button
            type="button"
            disabled={busy || !connected || hasUnsavedText}
            onClick={() => void onExport()}
          >
            <Download size={16} />
            Baixar backup (.zip)
          </button>
          {hasUnsavedText && <p role="status">Salve o texto em edição antes de baixar a cópia.</p>}
        </section>
      </aside>
      <div className="panel page-editor">
        <div className="section-heading">
          <div>
            <span className="eyebrow">
              {clientName(s)} / {String(pack.paginas.indexOf(page) + 1).padStart(2, "0")}
            </span>
            <h2>{page}</h2>
          </div>
          <span className={`badge ${approved ? "approved" : "review"}`}>
            {approved ? "Aprovada pelo consultor" : "Em elaboração"}
          </span>
        </div>
        <label className="editor-label" htmlFor="dossier-text">
          Texto da página {dirty && <span>· alterações não salvas</span>}
        </label>
        <textarea
          id="dossier-text"
          className="dossier-text"
          value={text}
          maxLength={20000}
          onFocus={() => setFocused(page)}
          onChange={(e) => setEdits({ ...edits, [page]: e.target.value })}
          placeholder="Comece a escrever ou peça ao copiloto um rascunho fundamentado na ficha e na metodologia.\n\nRevise o texto antes de aprovar esta página."
        />
        {focused === page && !text.trim() && !approved && (
          <aside
            id="dossier-draft-preview"
            className="dossier-copilota-response"
            aria-label="Prévia do rascunho"
          >
            <img src={dudaPortrait} alt="" width={44} height={78} />
            <div className="dossier-copilota-bubble">
              <strong>Copilota</strong>
              {previewBusy && <p role="status">Preparando a prévia…</p>}
              {error && <p role="alert">{error}</p>}
              {!shown && !previewBusy && (
                <>
                  {!error && <p>{hint}</p>}
                  <div className="ficha-suggestion-actions">
                    <button
                      type="button"
                      className="soft"
                      disabled={busy || Boolean(pendingPage) || !connected || dirty}
                      onClick={() => void preparePreview()}
                      title={
                        dirty ? "Salve suas alterações antes de solicitar um rascunho." : undefined
                      }
                    >
                      Sugerir rascunho
                    </button>
                  </div>
                </>
              )}
              {shown && (
                <>
                  {editingPreview ? (
                    <label>
                      Texto da sugestão
                      <textarea
                        rows={6}
                        maxLength={20000}
                        value={shown.texto}
                        disabled={previewBusy}
                        onChange={(event) => setPreview({ ...shown, texto: event.target.value })}
                      />
                    </label>
                  ) : (
                    <p className="dossier-copilota-draft">{shown.texto}</p>
                  )}
                  {shown.fontes.length > 0 && (
                    <details>
                      <summary>Ver referências</summary>
                      {shown.fontes.map((source) => (
                        <p key={source.fonte + source.secao}>
                          {source.fonte} · {source.secao}
                        </p>
                      ))}
                    </details>
                  )}
                  {shown.revision !== s.revision && (
                    <p role="status">
                      O atendimento mudou. Peça uma nova sugestão para conferir a ficha atual.
                    </p>
                  )}
                  <div className="ficha-suggestion-actions">
                    <button
                      type="button"
                      disabled={
                        busy ||
                        previewBusy ||
                        Boolean(text.trim()) ||
                        !shown.texto.trim() ||
                        approved ||
                        shown.revision !== s.revision
                      }
                      onClick={() => void applyPreview()}
                    >
                      Aplicar ao rascunho
                    </button>
                    {!editingPreview && (
                      <button
                        type="button"
                        disabled={previewBusy}
                        onClick={() => setEditingPreview(true)}
                      >
                        Editar
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={previewBusy}
                      onClick={() => {
                        setPreview(undefined);
                        setPreviewError(undefined);
                        setFocused("");
                      }}
                    >
                      Pular
                    </button>
                  </div>
                </>
              )}
            </div>
          </aside>
        )}
        {saved?.fontes.length ? (
          <details className="sources">
            <summary>Fundamentação do rascunho · {saved.fontes.length} fontes</summary>
            {saved.fontes.map((f, i) => (
              <p key={i}>
                {f.fonte} › {f.secao}
              </p>
            ))}
          </details>
        ) : null}
        <section className="visual-references" aria-labelledby="dossier-references-title">
          <span id="dossier-references-title" className="eyebrow">
            Referências visuais da seção
          </span>
          <div className="actions dossier-page-actions">
            <label
              className={`button ${!connected || busy ? "disabled" : ""}`}
              title={`Adicionar uma imagem relacionada a ${page}`}
            >
              Adicionar referência à seção
              <input
                type="file"
                accept="image/png,image/jpeg"
                hidden
                disabled={!connected || busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void onPhoto(page, file);
                  e.target.value = "";
                }}
              />
            </label>
            <button disabled={busy || !dirty} onClick={save}>
              <Save size={16} />
              Salvar texto
            </button>
            <button
              className={approved ? "" : "primary"}
              disabled={busy || dirty || !text.trim()}
              onClick={() => onDecision(page, approved ? "reabrir" : "aprovar")}
            >
              {approved ? <RotateCcw size={16} /> : <CheckCheck size={16} />}
              {approved ? "Reabrir seção" : "Aprovar seção"}
            </button>
          </div>
          {photos.length > 0 && (
            <div className="photo-grid">
              {photos.map((photo, i) => (
                <figure key={i}>
                  <img src={photo.data_url} alt={photo.nome} />
                  <figcaption>{photo.nome}</figcaption>
                  <button
                    type="button"
                    disabled={!connected || busy}
                    aria-label={`Remover imagem ${i + 1}: ${photo.nome}`}
                    onClick={() => {
                      if (window.confirm(`Remover a imagem “${photo.nome}” desta página?`)) {
                        void onRemovePhoto(page, i);
                      }
                    }}
                  >
                    Remover imagem
                  </button>
                </figure>
              ))}
            </div>
          )}
        </section>
      </div>
    </section>
  );
}
