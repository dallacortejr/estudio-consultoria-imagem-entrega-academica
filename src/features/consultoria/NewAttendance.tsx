import { FieldHelp } from "./FieldHelp";
import { useFocusedEmptyField } from "./useFocusedEmptyField";
import { useState } from "react";
import { X } from "lucide-react";
import type { Package, Session } from "./types";
import { clientFields, createIntake, mergeIntake, previewForm, type IntakePreview } from "./intake";

export function NewAttendance({
  packages,
  onClose,
  onCreated,
}: {
  packages: Package[];
  onClose: () => void;
  onCreated: (s: Session) => void;
}) {
  const [files, setFiles] = useState<Record<string, File>>({});
  const [documents, setDocuments] = useState<IntakePreview[]>([]);
  const [step, setStep] = useState<"files" | "review">("files");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [cliente, setCliente] = useState<Record<string, string>>({}),
    [questionario, setQuestionario] = useState<Record<string, string>>({});
  const [resolved, setResolved] = useState<string[]>([]),
    [confirmed, setConfirmed] = useState(false);
  const merged = mergeIntake(documents);
  const fieldHelp = useFocusedEmptyField();
  const questions = new Map([["objetivo", "Objetivo de imagem"]]);
  for (const doc of documents)
    for (const field of doc.fields)
      if (field.target === "questionario" && field.key !== "objetivo")
        questions.set(field.key, field.label);
  async function prepare() {
    setBusy(true);
    setError("");
    try {
      const loaded = [];
      for (const kind of ["cadastro", "cores"])
        if (files[kind]) loaded.push(await previewForm(files[kind], kind));
      const data = mergeIntake(loaded);
      setDocuments(loaded);
      setCliente(data.cliente);
      setQuestionario(data.questionario);
      setResolved([]);
      setConfirmed(false);
      setStep("review");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível conferir os PDFs.");
    } finally {
      setBusy(false);
    }
  }
  function origin(target: string, key: string) {
    const rows = merged.sources[target + "." + key];
    return rows?.length ? (
      <small>
        {rows
          .map((r) => (r.kind === "cadastro" ? "Cadastro" : "Cores") + " · página " + r.page)
          .join(" / ")}
      </small>
    ) : (
      <small>Não identificado no arquivo; preencha somente se disponível.</small>
    );
  }
  return (
    <div className="modal-backdrop">
      <section
        className="panel modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-title"
        style={{ maxHeight: "90vh", overflowY: "auto" }}
      >
        <button
          className="modal-close"
          aria-label="Fechar cadastro"
          onClick={onClose}
          disabled={busy}
        >
          <X size={20} />
        </button>
        <span className="eyebrow">UM NOVO COMEÇO</span>
        <h2 id="new-title">Novo atendimento</h2>
        {error && <p role="alert">{error}</p>}
        {step === "files" ? (
          <>
            <p>
              Selecione as fichas já respondidas pela cliente e exportadas do Google Forms. Nenhum
              atendimento será criado antes da conferência.
            </p>
            {(
              [
                ["cadastro", "Cadastro da cliente"],
                ["cores", "Informações iniciais da consultoria de cores"],
              ] as const
            ).map(([kind, label]) => (
              <label key={kind}>
                {label}
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  disabled={busy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    setFiles((prev) => {
                      const next = { ...prev };
                      if (file) next[kind] = file;
                      else delete next[kind];
                      return next;
                    });
                  }}
                />
              </label>
            ))}
            <p>
              Os campos começam em branco. Você pode anexar uma ou as duas fichas, ou preencher
              manualmente.
            </p>
            <button
              className="primary"
              disabled={busy || !Object.keys(files).length}
              onClick={() => void prepare()}
            >
              {busy ? "Lendo PDFs localmente…" : "Preparar dados para conferência"}
            </button>
            <button
              disabled={busy}
              onClick={() => {
                setDocuments([]);
                setCliente({});
                setQuestionario({});
                setConfirmed(false);
                setStep("review");
              }}
            >
              Preencher manualmente
            </button>
          </>
        ) : (
          <form
            onFocus={fieldHelp.follow}
            onChange={fieldHelp.dismiss}
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              setBusy(true);
              setError("");
              void (async () => {
                try {
                  const s = await createIntake({
                    prepare_visual: true,
                    previews: Object.fromEntries(documents.map((d) => [d.kind, d.id])),
                    cliente,
                    questionario,
                    modo: String(form.get("modo")),
                    pacote: String(form.get("pacote")),
                    confirmed,
                    resolved_conflicts: resolved,
                  });
                  onCreated(s);
                } catch (e) {
                  setError(
                    e instanceof Error ? e.message : "Não foi possível criar o atendimento.",
                  );
                } finally {
                  setBusy(false);
                }
              })();
            }}
          >
            <p>
              Confira o cadastro e as respostas antes de iniciar. Modalidade e pacote são escolhas
              da consultora; avaliações profissionais começam vazias.
            </p>
            {documents.map((doc) => (
              <details key={doc.id}>
                <summary>
                  {doc.kind === "cadastro" ? "Cadastro" : "Cores"} — {doc.filename} ({doc.pages}{" "}
                  páginas)
                </summary>
                {doc.warnings.map((w, i) => (
                  <p key={i}>{w}</p>
                ))}
              </details>
            ))}
            {merged.conflicts.map((key) => {
              const items = merged.sources[key]!;
              return (
                <label key={key}>
                  Divergência: {items[0]!.label}
                  <select
                    required
                    value={
                      resolved.includes(key)
                        ? (
                            items.findIndex(
                              (r) =>
                                r.value ===
                                (key.startsWith("cliente.") ? cliente : questionario)[r.key],
                            ) + 1
                          ).toString()
                        : ""
                    }
                    onChange={(e) => {
                      const selected = items[Number(e.target.value) - 1];
                      if (!selected) return;
                      if (selected.target === "cliente")
                        setCliente((c) => ({ ...c, [selected.key]: selected.value }));
                      else setQuestionario((q) => ({ ...q, [selected.key]: selected.value }));
                      setResolved((keys) => [...new Set([...keys, key])]);
                      setConfirmed(false);
                    }}
                  >
                    <option value="">Escolha a resposta correta</option>
                    <option value="0" disabled>
                      Valor ajustado manualmente no cadastro
                    </option>
                    {items.map((r, i) => (
                      <option key={i} value={String(i + 1)}>
                        {r.kind === "cadastro" ? "Cadastro" : "Cores"}: {r.value}
                      </option>
                    ))}
                  </select>
                </label>
              );
            })}
            <div className="form-grid">
              {clientFields.map(([key, label]) => (
                <label key={key}>
                  {label}
                  <input
                    name={"cliente_" + key}
                    required={key === "nome"}
                    type={key === "data_nascimento" ? "date" : key === "email" ? "email" : "text"}
                    value={cliente[key] || ""}
                    maxLength={["endereco", "disponibilidade"].includes(key) ? 1000 : 254}
                    onChange={(e) => {
                      setCliente((c) => ({ ...c, [key]: e.target.value }));
                      setConfirmed(false);
                    }}
                  />
                  {origin("cliente", key)}
                  {fieldHelp.name === "cliente_" + key && (
                    <FieldHelp>
                      Confira {label.toLowerCase()} na ficha respondida ou confirme esse dado com a
                      cliente.
                    </FieldHelp>
                  )}
                </label>
              ))}
              <label>
                Modalidade
                <select name="modo">
                  <option value="feminino">Feminino</option>
                  <option value="masculino">Masculino</option>
                </select>
              </label>
              <label>
                Pacote
                <select name="pacote">
                  {packages.map((p) => (
                    <option value={p.id} key={p.id}>
                      {p.nome}
                    </option>
                  ))}
                </select>
              </label>
              {[...questions].map(([key, label]) => (
                <label key={key}>
                  {label}
                  <textarea
                    name={key}
                    rows={3}
                    maxLength={2000}
                    value={questionario[key] || ""}
                    onChange={(e) => {
                      setQuestionario((q) => ({ ...q, [key]: e.target.value }));
                      setConfirmed(false);
                    }}
                  />
                  {origin("questionario", key)}
                  {fieldHelp.name === key && (
                    <FieldHelp>
                      Registre o que a cliente informou sobre {label.toLowerCase()}. Se a ficha
                      estiver incompleta, confirme com ela.
                    </FieldHelp>
                  )}
                </label>
              ))}
            </div>
            <label>
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              Conferi os dados e as respostas desta cliente. As avaliações e diagnósticos serão
              feitos pela consultora.
            </label>
            <button
              type="submit"
              className="primary"
              disabled={busy || !confirmed || merged.conflicts.some((k) => !resolved.includes(k))}
            >
              {busy ? "Criando…" : "Criar atendimento"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (
                  confirm(
                    "Voltar aos arquivos? Ao preparar novamente, os ajustes desta prévia serão substituídos.",
                  )
                )
                  setStep("files");
              }}
            >
              Voltar aos arquivos
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
