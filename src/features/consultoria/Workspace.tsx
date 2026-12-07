import { CopilotaLauncher } from "./CopilotaLauncher";
import { NewAttendance } from "./NewAttendance";
import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  FileText,
  History,
  LayoutDashboard,
  Plus,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
  Activity,
} from "lucide-react";
import { api, apiUrl, request, downloadAttendanceBackup, importFolder } from "./api";
import { Fichas } from "./Fichas";
import { Library } from "./Library";
import { References } from "./References";
import { Dossie } from "./Dossie";
import { DemoBilling } from "./DemoBilling";
import { Copiloto, HistoryPanel, Methodology, Monitor } from "./Panels";
import { Account, type Consultant } from "./Access";
import type { Fields, Session, Package } from "./types";
import { clientName } from "./format";
import { notifyWorkFolder, useWorkFolder } from "./work-folder";

const normalizeName = (name: string) =>
  name.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR");

const navigation = [
  ["atendimento", "Atendimento", LayoutDashboard],
  ["referencias", "Referências", BookOpen],
  ["dossie", "Dossiê", FileText],
  ["copiloto", "Copiloto", Sparkles],
  ["metodologia", "Metodologia", BookOpen],
  ["historico", "Histórico de casos", History],
  ["monitoramento", "Monitoramento", Activity],
  ["biblioteca", "Biblioteca editorial", BookOpen],
] as const;

export function Workspace({
  consultant,
  onProfile,
  onLogout,
  storageWarning,
}: {
  consultant: Consultant;
  onProfile: (c: Consultant) => void;
  onLogout: () => Promise<void>;
  storageWarning?: string;
}) {
  const [packages, setPackages] = useState<Package[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]),
    [sid, setSid] = useState("");
  const [view, setView] = useState("atendimento"),
    [connected, setConnected] = useState(false),
    [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [newOpen, setNewOpen] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const [fichaFocus, setFichaFocus] = useState(0);
  const fichaSection = useRef<HTMLElement>(null);
  const [guideRequest, setGuideRequest] = useState(0);
  const [fichaReviewReady, setFichaReviewReady] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const workspace = useRef<HTMLDivElement>(null);
  const conversation = useRef<HTMLElement>(null);
  const [showPrevious, setShowPrevious] = useState(false);
  const [resume, setResume] = useState("");
  const [archiveSearch, setArchiveSearch] = useState("");
  const workFolder = useWorkFolder(consultant.id, connected);
  function trackFolder(session: Session) {
    void workFolder
      .track(session)
      .catch(() => setNotice("Cópia pendente. Você ainda pode baixar o ZIP pelo dossiê."));
  }
  const activeSessions = sessions.filter((item) => !item.entrega);
  const archivedSessions = sessions.flatMap((item) =>
    item.entrega && normalizeName(clientName(item)).includes(normalizeName(archiveSearch.trim()))
      ? [{ item, delivery: item.entrega }]
      : [],
  );
  const imported = activeSessions.filter((item) => item.dossie_origem);
  const listedSessions =
    imported.length && !showPrevious
      ? activeSessions.filter((item) => item.dossie_origem || item.cliente || item.id === sid)
      : activeSessions;
  const session = activeSessions.find((item) => item.id === sid) || null;
  const fichaNeedsReview = view === "fichas" && Boolean(session) && !fichaReviewReady;
  const navigationView = view === "fichas" ? "atendimento" : view;
  const pageTitle =
    view === "fichas"
      ? "Fichas"
      : view === "conta"
        ? "Meu perfil e assinatura"
        : navigation.find(([id]) => id === view)?.[1];
  const pack = packages.find((p) => p.id === session?.pacote) || packages[0]!;
  async function reconnect() {
    setLoading(true);
    try {
      const [items, catalog] = await Promise.all([
        api.sessions(),
        request<{ pacotes: Package[] }>("/catalog"),
      ]);
      if (!catalog.pacotes.length) throw new Error("O catálogo de serviços está vazio.");
      setPackages(catalog.pacotes);
      setSessions(items);
      setConnected(true);
      setError("");
    } catch (err) {
      setConnected(false);
      setError(err instanceof Error ? err.message : "Não foi possível conectar ao serviço.");
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void reconnect();
  }, []);
  useEffect(() => {
    if (fichaFocus) fichaSection.current?.focus();
  }, [fichaFocus]);
  function navigate(next: string) {
    if (busy || next === view) return;
    if (unsaved) {
      setNotice("Salve as alterações antes de mudar de área ou de atendimento.");
      return;
    }
    setView(next);
    if (next === "fichas") setFichaFocus((count) => count + 1);
    setNotice("");
  }
  function openAttendance(id: string) {
    setFichaReviewReady(false);
    setSid(id);
    setResume(id);
    setView("fichas");
    setFichaFocus((count) => count + 1);
  }
  useEffect(() => {
    function protect(event: BeforeUnloadEvent) {
      if (unsaved) event.preventDefault();
    }
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [unsaved]);
  function replace(s: Session) {
    setSessions((prev) => prev.map((p) => (p.id === s.id ? s : p)));
    notifyWorkFolder(consultant.id);
  }
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (!connected) throw new Error("Reconecte o serviço antes de alterar seus dados.");
      await action();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível concluir a ação.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function saveFicha(
    q: Record<string, string>,
    a: Record<string, Fields>,
    cliente?: Session["cliente"],
  ) {
    if (!session) return false;
    return run(async () => replace(await api.ficha(session, q, a, cliente)));
  }
  async function savePage(page: string, text: string) {
    if (!session) return false;
    return run(async () => replace(await api.save(session, page, text)));
  }
  async function decision(page: string, action: string) {
    if (!session) return false;
    return run(async () => replace(await api.decision(session, page, action)));
  }
  return (
    <div className="atelier-app" ref={workspace}>
      <aside className="sidebar">
        <a className="brand" href="/">
          <span className="brand-symbol">
            {consultant.logo ? (
              <img
                className="consultant-logo"
                src={consultant.logo}
                alt={`Logo de ${consultant.name}`}
              />
            ) : (
              consultant.name.slice(0, 1).toUpperCase()
            )}
          </span>
          <span className="brand-identity">
            {consultant.name}
            <small className="professional-tagline">
              {consultant.tagline ?? "consultoria de imagem"}
            </small>
          </span>
        </a>
        <div className="workspace-label">ESTÚDIO DO CONSULTOR</div>
        <nav aria-label="Navegação principal">
          {navigation.map(([id, title, Icon]) => (
            <button
              aria-label={title}
              className={navigationView === id ? "active" : ""}
              onClick={() => navigate(id)}
              key={id}
            >
              <Icon size={18} />
              <span>{title}</span>
              {navigationView === id && <ChevronRight className="nav-arrow" size={15} />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="authority">
            <ShieldCheck size={21} />
            <div>
              <strong>Seu olhar, sua decisão.</strong>
              <p>A IA apoia. Você conduz e aprova cada entrega.</p>
            </div>
          </div>
          <button
            className="consultant"
            onClick={() => navigate("conta")}
            aria-label="Meu perfil e assinatura"
          >
            <span className="avatar">
              {consultant.photo ? (
                <img src={consultant.photo} alt={`Foto de ${consultant.name}`} />
              ) : (
                consultant.name.slice(0, 1).toUpperCase()
              )}
            </span>
            <div>
              <strong>{consultant.name}</strong>
              <small>Conta individual · Piloto</small>
            </div>
            <span className="online-dot" />
          </button>
        </div>
      </aside>
      <main className="workspace">
        <header className="topbar">
          <div className="breadcrumb">
            {consultant.logo && (
              <img
                className="workspace-logo"
                src={consultant.logo}
                alt={`Logo de ${consultant.name}`}
              />
            )}
            <span className="mobile-studio-identity">
              <strong>{consultant.name}</strong>
              <small className="professional-tagline">
                {consultant.tagline ?? "consultoria de imagem"}
              </small>
            </span>
            <span className="desktop-studio-label">Estúdio</span>
            <ChevronRight className="desktop-studio-label" size={14} />
            {view === "fichas" && (
              <>
                <span className="desktop-studio-label">Atendimento</span>
                <ChevronRight className="desktop-studio-label" size={14} aria-hidden="true" />
              </>
            )}
            <span className="desktop-studio-label">{pageTitle}</span>
          </div>
          <div className="topbar-right">
            <span className="demo-tag">PILOTO SEM COBRANÇA</span>
            <button
              className="avatar small-avatar"
              aria-label="Abrir meu perfil"
              onClick={() => navigate("conta")}
            >
              {consultant.photo ? (
                <img src={consultant.photo} alt={`Foto de ${consultant.name}`} />
              ) : (
                consultant.name.slice(0, 1).toUpperCase()
              )}
            </button>
          </div>
        </header>
        <div className="workspace-content">
          <div className="workspace-heading-frame">
            <div className="page-heading">
              <div>
                <span className="eyebrow">
                  {view === "fichas" ? "ATENDIMENTO" : "CONSULTORIA DE IMAGEM & ESTILO"}
                </span>
                <h1>
                  {view === "atendimento" ? "Cada imagem começa com uma história." : pageTitle}
                </h1>
                <p>
                  {view === "atendimento"
                    ? "Organize o atendimento. Transforme sua análise em um dossiê com propósito."
                    : view === "conta"
                      ? "Seu cadastro, seu espaço de trabalho e sua assinatura."
                      : session
                        ? `${clientName(session)} · ${pack.nome}`
                        : view === "historico"
                          ? "Consulte os atendimentos encerrados pelo nome da cliente."
                          : null}
                </p>
              </div>
              {view !== "dossie" && (
                <Dialog.Root open={guideOpen} onOpenChange={setGuideOpen}>
                  <CopilotaLauncher
                    accountId={consultant.id}
                    startFicha={
                      fichaNeedsReview ? () => setGuideRequest((request) => request + 1) : undefined
                    }
                    disabled={fichaNeedsReview && busy}
                    focusChat={
                      view === "copiloto" && session
                        ? () => {
                            const panel = conversation.current;
                            (
                              panel?.querySelector<HTMLInputElement>("input:enabled") ?? panel
                            )?.focus();
                          }
                        : undefined
                    }
                  />
                  <Dialog.Portal container={workspace.current}>
                    <Dialog.Overlay className="copilot-overlay" />
                    <Dialog.Content className="copilot-drawer">
                      <div className="copilot-drawer-heading">
                        <Dialog.Title>Copilota</Dialog.Title>
                        <Dialog.Close className="copilot-close" aria-label="Fechar Copilota">
                          <X size={20} aria-hidden="true" />
                        </Dialog.Close>
                      </div>
                      <Dialog.Description>
                        Orientação para preparar e acompanhar o atendimento.
                      </Dialog.Description>
                      {guideOpen && session && !fichaNeedsReview ? (
                        <Copiloto
                          conversationRef={conversation}
                          key={session.id}
                          session={session}
                          busy={busy}
                          connected={connected}
                          onSend={(action) => run(async () => replace(await action()))}
                        />
                      ) : (
                        <p>Selecione uma cliente em Atendimento para conversar por texto.</p>
                      )}
                    </Dialog.Content>
                  </Dialog.Portal>
                </Dialog.Root>
              )}
            </div>
          </div>
          {!connected && (
            <div className="connection-note" role="status">
              <span>
                {loading
                  ? "Conectando ao serviço…"
                  : "O serviço está indisponível. Reconecte para acessar e salvar seus atendimentos."}
              </span>
              <button onClick={reconnect} disabled={loading}>
                Conectar serviço <ArrowUpRight size={14} />
              </button>
            </div>
          )}
          {error && (
            <div className="message error" role="alert">
              {error}
              <button aria-label="Fechar aviso" onClick={() => setError("")}>
                <X size={16} />
              </button>
            </div>
          )}
          {notice && (
            <div className="message notice" role="status">
              {notice}
            </div>
          )}
          {session &&
            ![
              "atendimento",
              "fichas",
              "historico",
              "monitoramento",
              "metodologia",
              "conta",
            ].includes(view) && (
              <div className="session-strip">
                <div>
                  <span className="eyebrow">EM ATENDIMENTO</span>
                  <select
                    aria-label="Cliente em atendimento"
                    value={session.id}
                    onChange={(e) => {
                      if (unsaved) {
                        setNotice("Salve as alterações antes de mudar de atendimento.");
                        return;
                      }
                      setSid(e.target.value);
                      setError("");
                      setNotice("");
                    }}
                    disabled={busy}
                  >
                    {listedSessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {clientName(s)}
                      </option>
                    ))}
                  </select>
                  {!!imported.length &&
                    sessions.some((item) => !item.dossie_origem && !item.cliente) && (
                      <label className="small prior-sessions-toggle">
                        <input
                          type="checkbox"
                          checked={showPrevious}
                          onChange={(event) => setShowPrevious(event.target.checked)}
                        />
                        Mostrar atendimentos anteriores preservados
                      </label>
                    )}
                </div>
                <div>
                  <span className="eyebrow">PACOTE CONTRATADO</span>
                  <strong>{pack.nome.replace(/^Pacote \d+ · /, "")}</strong>
                  <small>
                    {pack.formato} · {pack.paginas.length}{" "}
                    {session.dossie_origem ? "blocos de trabalho" : "páginas"}
                  </small>
                </div>
              </div>
            )}
          {(storageWarning || workFolder.pending) && (
            <p role="status" className="muted small">
              {workFolder.pending
                ? "Cópia pendente. Reconecte a pasta no perfil ou baixe o ZIP pelo dossiê."
                : storageWarning}
            </p>
          )}
          {connected && !loading && view === "atendimento" && (
            <div className="attendance-start">
              <section className="panel first-attendance">
                <h2>Comece uma nova consultoria</h2>
                <p>
                  Cadastre a cliente e carregue as fichas de cadastro e de anamnese para preparar o
                  dossiê.
                </p>
                <button
                  className="primary"
                  disabled={busy || unsaved}
                  onClick={() => setNewOpen(true)}
                >
                  <Plus size={17} aria-hidden="true" />
                  Novo atendimento
                </button>
                <small>Cada atendimento fica separado dentro da sua conta.</small>
              </section>
              <section className="panel first-attendance">
                <h2>Clientes em atendimento</h2>
                {activeSessions.length ? (
                  <form
                    className="attendance-resume"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (
                        !resume ||
                        !activeSessions.some((item) => item.id === resume) ||
                        busy ||
                        unsaved
                      )
                        return;
                      openAttendance(resume);
                      setError("");
                      setNotice("");
                    }}
                  >
                    <select
                      aria-label="Selecionar cliente para continuar"
                      value={resume}
                      onChange={(event) => setResume(event.target.value)}
                    >
                      <option value="">Selecione uma cliente</option>
                      {activeSessions.map((item) => (
                        <option key={item.id} value={item.id}>
                          {clientName(item)}
                        </option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      disabled={
                        !resume ||
                        busy ||
                        unsaved ||
                        !activeSessions.some((item) => item.id === resume)
                      }
                    >
                      Continuar
                    </button>
                  </form>
                ) : (
                  <p>Nenhum atendimento em andamento.</p>
                )}
              </section>
              <section className="panel archive-banner">
                <div>
                  <span className="eyebrow">BACKUP E RECUPERAÇÃO</span>
                  <h3>Recupere um atendimento salvo.</h3>
                  <p>
                    Selecione o ZIP salvo no seu computador. A restauração abre uma cópia do
                    atendimento para você revisar.
                  </p>
                </div>
                <label className={`button ${!connected || busy || unsaved ? "disabled" : ""}`}>
                  <Upload size={16} />
                  Restaurar backup do dossiê
                  <input
                    aria-label="Restaurar backup do dossiê"
                    type="file"
                    accept=".zip"
                    hidden
                    disabled={!connected || busy || unsaved}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (unsaved) {
                        setNotice("Salve as alterações antes de importar um atendimento.");
                        e.target.value = "";
                        return;
                      }
                      if (file)
                        void run(async () => {
                          const s = await importFolder(file, true);
                          setSessions((prev) => [...prev, s]);
                          trackFolder(s);
                          setSid(s.id);
                          setView("atendimento");
                          setNotice("Pasta importada. Revise as páginas antes de aprovar.");
                        });
                      e.target.value = "";
                    }}
                  />
                </label>
              </section>
            </div>
          )}
          {connected &&
            view === "dossie" &&
            (import.meta.env["VITE_HOSTED_DEMO"] !== "true" || !session) && (
              <a
                className="example-dossier-link"
                href={apiUrl("/visual-models/example/pdf")}
                target="_blank"
                rel="noopener noreferrer"
              >
                <BookOpen size={17} aria-hidden="true" /> Ver dossiê de exemplo
              </a>
            )}
          {session && view === "fichas" && (
            <section
              className="attendance-ficha"
              aria-label="Ficha da cliente"
              ref={fichaSection}
              tabIndex={-1}
            >
              <Fichas
                key={session.id}
                session={session}
                busy={busy}
                onDirty={setUnsaved}
                guideRequest={guideRequest}
                onReviewReady={setFichaReviewReady}
                onSave={saveFicha}
              />
            </section>
          )}
          {session && view === "biblioteca" && (
            <Library
              key={session.id}
              session={session}
              connected={connected}
              busy={busy}
              run={run}
              onDirty={setUnsaved}
            />
          )}
          {session && view === "referencias" && (
            <References
              key={session.id}
              session={session}
              busy={busy}
              onDirty={setUnsaved}
              onSave={(body) =>
                run(async () =>
                  replace(
                    await request<Session>(`/sessions/${session.id}/references`, "POST", {
                      revision: session.revision,
                      ...body,
                    }),
                  ),
                )
              }
            />
          )}
          {session && view === "dossie" && (
            <Dossie
              key={session.id}
              session={session}
              pack={pack}
              busy={busy}
              connected={connected}
              onDirty={setUnsaved}
              onDelivery={(closed, downloaded) => {
                replace(closed);
                setSid("");
                setResume("");
                setView("historico");
                setNotice(
                  downloaded
                    ? "Dossiê gerado. Atendimento encerrado."
                    : "Atendimento encerrado. Baixe o PDF na entrega registrada no histórico.",
                );
              }}
              onSave={savePage}
              onDecision={decision}
              onExport={() => run(() => downloadAttendanceBackup(session))}
              onRemovePhoto={(page, index) =>
                run(async () => replace(await api.removePhoto(session, page, index)))
              }
              onPhoto={(page, file) =>
                run(async () => {
                  if (file.size > 3_000_000) throw new Error("Envie uma imagem com até 3 MB.");
                  const data = await new Promise<string>((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(String(reader.result));
                    reader.onerror = reject;
                    reader.readAsDataURL(file);
                  });
                  replace(await api.photo(session, page, file.name, data));
                })
              }
            />
          )}
          {session && view === "copiloto" && (
            <Copiloto
              conversationRef={conversation}
              key={session.id}
              session={session}
              busy={busy}
              connected={connected}
              onSend={(action) => run(async () => replace(await action()))}
            />
          )}
          {view === "conta" && (
            <>
              <Account
                consultant={consultant}
                onProfile={(updated) => {
                  onProfile(updated);
                  setNotice("");
                }}
                onLogout={onLogout}
                onDirty={setUnsaved}
              />
              <DemoBilling session={session} disabled={busy || unsaved || !connected} />
            </>
          )}
          {!session &&
            !loading &&
            !["atendimento", "conta", "metodologia", "historico", "monitoramento"].includes(
              view,
            ) && (
              <section className="panel">
                <p className="muted">Selecione uma cliente em Atendimento para continuar.</p>
                <button className="button" onClick={() => navigate("atendimento")}>
                  Ir para Atendimento
                </button>
              </section>
            )}
          {view === "metodologia" && <Methodology />}
          {view === "historico" && connected && (
            <section className="panel archived-attendances">
              <h2>Atendimentos encerrados</h2>
              <label>
                Buscar pelo nome
                <input
                  type="search"
                  value={archiveSearch}
                  onChange={(event) => setArchiveSearch(event.target.value)}
                />
              </label>
              <ul>
                {archivedSessions.map(({ item, delivery }) => (
                  <li key={item.id}>
                    <div>
                      <strong>{clientName(item)}</strong>
                      <p>
                        Revisão {delivery.revision} ·{" "}
                        {new Date(delivery.quando).toLocaleDateString("pt-BR")}
                      </p>
                    </div>
                    <div className="actions">
                      <a
                        className="button"
                        href={apiUrl(
                          `/sessions/${encodeURIComponent(item.id)}/visual-project/artifacts/${encodeURIComponent(delivery.artifact_id)}`,
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Baixar PDF da entrega
                      </a>
                      <button
                        disabled={busy || unsaved}
                        onClick={() =>
                          void run(async () => {
                            const reopened = await request<Session>(
                              `/sessions/${encodeURIComponent(item.id)}/reopen`,
                              "POST",
                              { revision: item.revision },
                            );
                            replace(reopened);
                            openAttendance(reopened.id);
                            setNotice("Atendimento reaberto.");
                          })
                        }
                      >
                        Reabrir atendimento
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              {!archivedSessions.length && <p>Nenhum atendimento encerrado encontrado.</p>}
            </section>
          )}
          {view === "historico" && <HistoryPanel busy={busy} connected={connected} onRun={run} />}
          {view === "monitoramento" && <Monitor connected={connected} />}
          <footer className="workspace-footer">
            <span>{consultant.name} · Copiloto de Consultoria de Imagem</span>
            <span>O consultor dá a palavra final.</span>
          </footer>
        </div>
      </main>
      {newOpen && (
        <NewAttendance
          packages={packages}
          onClose={() => setNewOpen(false)}
          onCreated={(s) => {
            setSessions((prev) => [...prev, s]);
            trackFolder(s);
            openAttendance(s.id);
            setNewOpen(false);
          }}
        />
      )}
    </div>
  );
}
