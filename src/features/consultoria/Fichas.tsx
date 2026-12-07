import { FieldHelp } from "./FieldHelp";
import { useFocusedEmptyField } from "./useFocusedEmptyField";
import { evaluationHint, evaluationLabel, evaluationReferences } from "./evaluationGuide";
import { CareHelp } from "./FichaHelp";
import { useCareHelp } from "./useCareHelp";
import { clientFields, intakeDocuments, downloadIntake, type IntakeDocument } from "./intake";
import { useEffect, useRef, useState } from "react";
import { Save, Check } from "lucide-react";
import type { Fields, Session } from "./types";
import { TemperamentSupport } from "./DossierVisual";
import { request } from "./api";
import { questions, nextFichaSuggestion } from "./fichaSuggestions";

const sections: [string, string, string[]][] = [
  [
    "temperamento",
    "Temperamento",
    [
      "primario",
      "secundario",
      "sanguineo_pct",
      "colerico_pct",
      "melancolico_pct",
      "fleumatico_pct",
    ],
  ],
  [
    "visagismo",
    "Visagismo",
    [
      "formato_rosto",
      "posicao_pele",
      "posicao_cabelo",
      "contraste_graus",
      "contraste_faixa",
      "perfil",
      "terco_superior_cm",
      "terco_medio_cm",
      "terco_inferior_cm",
      "lado_dominante",
      "sobrancelha",
      "cabelo",
      "barba",
    ],
  ],
  [
    "medidas",
    "Tipologia física",
    [
      "altura_cm",
      "peso_kg",
      "ombro_cm",
      "busto_cm",
      "torax_cm",
      "cintura_cm",
      "quadril_cm",
      "tronco_cm",
      "pernas_cm",
      "biotipo_confirmado",
      "pontos_atencao",
      "objetivo_pescoco",
      "objetivo_busto",
      "objetivo_cintura",
      "objetivo_abdominal",
    ],
  ],
  [
    "teste_coloracao",
    "Teste de coloração",
    ["temperatura", "intensidade", "profundidade", "vermelhos", "contraste_observado"],
  ],
  ["coloracao", "Avaliação de coloração", ["cartela", "confirmada_pelo_consultor", "metais"]],
  ["estilo", "Estilo", ["detectado", "desejado", "toques"]],
];
function evaluationFields(fields: string[], mode: string) {
  return fields.filter((field) =>
    mode === "masculino" ? field !== "busto_cm" : !["torax_cm", "barba"].includes(field),
  );
}

function hasEvaluationValue(values: Fields | undefined, field: string) {
  const value = String(values?.[field] ?? "").trim();
  return field === "confirmada_pelo_consultor"
    ? ["sim", "true", "1"].includes(value.toLowerCase())
    : Boolean(value);
}

const questionExamples: Record<string, string> = {
  objetivo: "Quero montar combinações práticas para ir ao trabalho.",
  duvidas: "Tenho dificuldade para combinar cores que já tenho no guarda-roupa.",
  rotina: "Trabalho presencial durante a semana e costumo sair para jantar aos sábados.",
  estilo_atual: "Uso calças retas e blusas lisas na maioria dos dias.",
  cuidados: "Costumo secar o cabelo ao natural e usar maquiagem leve no trabalho.",
  acessorios: "Uso óculos diariamente e prefiro brincos pequenos.",
  cores_atuais: "Uso azul, branco e cinza com frequência.",
  cores_neutras: "Prefiro cinza e creme.",
  cores_roupas_acessorios: "Prefiro usar cores nas roupas e manter os acessórios neutros.",
  combinacoes_cores: "Uso um neutro com uma cor e tenho dificuldade em combinar dois tons fortes.",
  estampas: "Prefiro estampas pequenas e com pouco contraste.",
  tendencias_cores:
    "Experimento tendências pontualmente, em peças que combinam com o que já tenho.",
  cosmeticos_cores: "Costumo usar batom rosado e sombra marrom.",
};
export function Fichas({
  session,
  busy,
  onSave,
  onDirty,
  guideRequest,
  onReviewReady,
}: {
  session: Session;
  busy: boolean;
  onDirty: (dirty: boolean) => void;
  guideRequest: number;
  onReviewReady: (ready: boolean) => void;
  onSave: (
    q: Record<string, string>,
    a: Record<string, Fields>,
    cliente?: Session["cliente"],
  ) => Promise<boolean>;
}) {
  const fieldHelp = useFocusedEmptyField();
  const [tab, setTab] = useState(session.cliente ? "cadastro" : "questionario"),
    [q, setQ] = useState(session.questionario),
    [a, setA] = useState(session.avaliacao);
  const [client, setClient] = useState(session.cliente || {});
  const [documents, setDocuments] = useState<IntakeDocument[]>([]),
    [documentError, setDocumentError] = useState("");
  const [palettes, setPalettes] = useState<{ id: string; name: string }[]>([]);
  const [paletteError, setPaletteError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    request<{ palettes: { id: string; name: string }[] }>(
      "/personal-color/catalog",
      "GET",
      undefined,
      {
        signal: controller.signal,
      },
    )
      .then((catalog) => {
        if (!controller.signal.aborted) setPalettes(catalog.palettes);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setPaletteError(
            error instanceof Error ? error.message : "Tabela de cartelas indisponível.",
          );
      });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    let live = true;
    intakeDocuments(session.id)
      .then((rows) => {
        if (live) setDocuments(rows);
      })
      .catch((e) => {
        if (live)
          setDocumentError(e instanceof Error ? e.message : "Falha ao consultar formulários.");
      });
    return () => {
      live = false;
    };
  }, [session.id]);
  const [saved, setSaved] = useState(false);
  type Step = {
    group: "cadastro" | "questionario" | "avaliacao";
    section?: string;
    field: string;
    title: string;
    prompt: string;
    source: { title: string; text: string } | null;
  };
  const [evaluationDeferred, setEvaluationDeferred] = useState<Set<string>>(() => new Set());
  const [deferred, setDeferred] = useState<Set<string>>(() => new Set());
  const [guide, setGuide] = useState<Step | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [edit, setEdit] = useState<string | null>(null);
  const seenRequest = useRef(guideRequest);
  const guideBox = useRef<HTMLElement>(null);
  const reviewSummary = useRef<HTMLDivElement>(null);
  const cosmetics = q["cosmeticos_cores"] ?? "";
  const care = guide?.group === "questionario" && guide.field === "cuidados";
  const help = useCareHelp(reviewing && care, cosmetics);
  const [reference, setReference] = useState<{
    title: string;
    fonte: string;
    secao: string;
    texto: string;
  } | null>(null);
  useEffect(() => {
    if (!reviewing || !guide || guide.group === "cadastro" || care) return;
    const preferredSource =
      guide.section === "medidas"
        ? session.modo === "masculino"
          ? "05_tipologia_masculina.md"
          : "04_tipologia_feminina.md"
        : guide.section && evaluationReferences[guide.section];
    const controller = new AbortController();
    const title = guide.title;
    void request<{ trechos: { fonte: string; secao: string; texto: string }[] }>(
      "/knowledge?" +
        new URLSearchParams({ q: guide.section ? `${title} ${guide.prompt}` : title }),
      "GET",
      undefined,
      { signal: controller.signal, timeoutMs: 8000 },
    )
      .then(({ trechos }) => {
        const passage = preferredSource
          ? trechos.find((item) => item.fonte === preferredSource)
          : trechos[0];
        if (passage && !controller.signal.aborted) setReference({ ...passage, title });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [reviewing, guide, care, session.modo]);
  const original = guide?.source?.text ?? (care ? cosmetics.trim() : "");
  const filled =
    guide &&
    (guide.section
      ? hasEvaluationValue(a[guide.section], guide.field)
      : (guide.group === "cadastro" ? client : q)[guide.field]?.trim());

  const pendingEdit = edit !== null && edit !== original;
  const draftDirty =
    pendingEdit ||
    JSON.stringify(q) !== JSON.stringify(session.questionario) ||
    JSON.stringify(a) !== JSON.stringify(session.avaliacao) ||
    JSON.stringify(client) !== JSON.stringify(session.cliente || {});
  const cadastroPrompts: Record<string, string> = {
    nome_preferido: "Por exemplo, o apelido que a cliente prefere usar.",
    disponibilidade: "Por exemplo, dias e horários em que a cliente pode se reunir.",
    pagamento: "Registre a forma de pagamento combinada com a cliente.",
    parcelas: "Registre a quantidade de parcelas combinada, quando houver parcelamento.",
  };
  function next(
    clientDraft: Record<string, string>,
    answers: Record<string, string>,
    skipped: ReadonlySet<string>,
  ): Step | null {
    const missing =
      session.cliente &&
      clientFields.find(([key]) => !clientDraft[key]?.trim() && !skipped.has(key));
    if (missing) {
      const [field, title] = missing;
      return {
        group: "cadastro",
        field,
        title,
        source: null,
        prompt:
          cadastroPrompts[field] ??
          `Confira com a cliente o dado “${title}” e registre a resposta.`,
      };
    }
    const suggestion = nextFichaSuggestion(answers, skipped);
    return suggestion ? { ...suggestion, group: "questionario" } : null;
  }
  function nextEvaluation(skipped: ReadonlySet<string>): Step | null {
    for (const [section, , fields] of sections) {
      const field = evaluationFields(fields, session.modo).find(
        (key) =>
          !skipped.has(section + "." + key) &&
          !hasEvaluationValue(a[section], key) &&
          (key !== "confirmada_pelo_consultor" || hasEvaluationValue(a[section], "cartela")),
      );
      if (field) {
        const title = evaluationLabel(field);
        return {
          group: "avaliacao",
          section,
          field,
          title,
          source: null,
          prompt: evaluationHint(field, title),
        };
      }
    }
    return null;
  }
  function startEvaluation() {
    setEdit(null);
    show(guide?.group === "avaliacao" ? guide : nextEvaluation(evaluationDeferred));
  }
  function show(step: Step | null) {
    setGuide(step);
    setReviewing(true);
    if (step) setTab(step.group);
  }
  useEffect(() => {
    if (seenRequest.current === guideRequest) return;
    seenRequest.current = guideRequest;
    if (pendingEdit) {
      show(guide);
    } else {
      show(
        guide && !filled
          ? guide
          : (next(client, q, deferred) ?? nextEvaluation(evaluationDeferred)),
      );
    }
  });
  useEffect(() => {
    if (!reviewing) return;
    if (!guide) {
      reviewSummary.current?.focus();
      return;
    }
    if (tab !== guide.group) return;
    const box = guideBox.current;
    const section = box?.closest("details");
    if (section) section.open = true;
    box?.focus({ preventScroll: true });
    box?.parentElement?.scrollIntoView({
      block: "center",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }, [guide, reviewing, tab]);
  function advance(text?: string, skip = false) {
    if (!guide || busy) return;
    if (guide.section) {
      if (!filled && !skip) return;
      const skipped =
        !filled && skip
          ? new Set(evaluationDeferred).add(guide.section + "." + guide.field)
          : evaluationDeferred;
      setEvaluationDeferred(skipped);
      show(nextEvaluation(skipped));
      return;
    }
    let clientDraft = client;
    let answers = q;
    let skipped = deferred;
    const value = text?.trim();
    if (value && !filled) {
      if (guide.group === "cadastro") {
        clientDraft = { ...client, [guide.field]: value };
        setClient(clientDraft);
      } else {
        answers = { ...q, [guide.field]: value };
        setQ(answers);
      }
      setSaved(false);
    } else if (skip && !filled) {
      skipped = new Set(deferred).add(guide.field);
      setDeferred(skipped);
    } else if (!filled) return;
    setEdit(null);
    show(next(clientDraft, answers, skipped) ?? nextEvaluation(evaluationDeferred));
  }
  function fieldGuide(group: Step["group"], field: string, section?: string) {
    if (
      !reviewing ||
      !guide ||
      guide.group !== group ||
      guide.field !== field ||
      guide.section !== section
    )
      return null;
    return (
      <section
        className="ficha-field-guide"
        ref={guideBox}
        tabIndex={-1}
        aria-label={`Copilota · ${guide.title}`}
        key={group + field}
      >
        <span className="ficha-walking-duda" aria-hidden="true" />
        <div className="ficha-guide-message">
          <h3>{guide.title}</h3>
          {original && !filled && (
            <p>
              Neste campo, você pode registrar: <strong>{original}</strong>
            </p>
          )}
          {guide.source && (
            <details>
              <summary>Ver referência</summary>
              <p>Anamnese · {guide.source.title}</p>
            </details>
          )}
          {care ? <CareHelp help={help} /> : <p>{guide.prompt}</p>}
          {!original && !filled && group === "questionario" && (
            <p>Exemplo de resposta: “{questionExamples[field]}”</p>
          )}
          {!care && reviewing && guide.group !== "cadastro" && reference?.title === guide.title && (
            <details>
              <summary>Ver referência da Metodologia</summary>
              <p>
                {reference.fonte} · {reference.secao}
              </p>
              <p>{reference.texto}</p>
            </details>
          )}
          {edit !== null && !filled && (
            <label>
              Resposta da cliente
              <input
                autoFocus
                value={edit}
                maxLength={
                  group === "cadastro"
                    ? ["endereco", "disponibilidade"].includes(field)
                      ? 1000
                      : 254
                    : 2000
                }
                type={field === "data_nascimento" ? "date" : field === "email" ? "email" : "text"}
                onChange={(event) => setEdit(event.target.value)}
              />
            </label>
          )}
          <div className="ficha-suggestion-actions">
            {(filled || edit !== null || original) && (
              <button
                type="button"
                className="primary"
                disabled={busy || (!filled && !(edit ?? original).trim())}
                onClick={() => advance(edit ?? original)}
              >
                {" "}
                {filled ? "Continuar" : "Usar e continuar"}
              </button>
            )}
            {group !== "avaliacao" && !filled && edit === null && (
              <button type="button" disabled={busy} onClick={() => setEdit(original)}>
                {original ? "Editar" : "Registrar resposta"}
              </button>
            )}
            {edit !== null && (
              <button type="button" onClick={() => setEdit(null)}>
                Cancelar edição
              </button>
            )}
            <button type="button" disabled={busy} onClick={() => advance(undefined, true)}>
              Pular
            </button>
            <button type="button" onClick={() => setReviewing(false)}>
              Pausar
            </button>
          </div>
        </div>
      </section>
    );
  }
  useEffect(() => {
    onDirty(draftDirty);
    if (draftDirty) onReviewReady(false);
  }, [draftDirty, onDirty, onReviewReady]);
  function update(section: string, field: string, value: string) {
    setSaved(false);
    setA((prev) => {
      const changedCartela =
        section === "coloracao" && field === "cartela" && value !== prev[section]?.[field];
      return {
        ...prev,
        [section]: {
          ...prev[section],
          ...(changedCartela ? { confirmada_pelo_consultor: "" } : {}),
          [field]: value,
        },
      };
    });
  }
  return (
    <section className="panel ficha-panel">
      <div className="section-heading">
        <div>
          <span className="eyebrow">Base do atendimento</span>
          <h2>Ouvir, observar e registrar.</h2>
          <p>O relato da cliente e a avaliação profissional têm origens distintas.</p>
        </div>
      </div>
      {reviewing &&
        !guide &&
        (() => {
          const pending = next(client, q, deferred) ?? nextEvaluation(evaluationDeferred);
          const hasSkipped = deferred.size > 0 || evaluationDeferred.size > 0;
          return (
            <div className="ficha-suggestion" ref={reviewSummary} tabIndex={-1}>
              <p role="status">
                {pending
                  ? "Ainda há campos para revisar."
                  : draftDirty
                    ? "Salve a ficha para concluir a revisão."
                    : hasSkipped
                      ? "Você pode concluir a revisão ou voltar aos campos pulados."
                      : "Você chegou ao fim dos campos pendentes."}
              </p>
              {pending ? (
                <button type="button" onClick={() => show(pending)}>
                  Continuar revisão
                </button>
              ) : (
                <button
                  type="button"
                  className="primary"
                  disabled={busy || draftDirty}
                  onClick={() => {
                    setReviewing(false);
                    onReviewReady(true);
                  }}
                >
                  Concluir revisão
                </button>
              )}
              {hasSkipped && (
                <button
                  type="button"
                  onClick={() => {
                    setDeferred(new Set());
                    setEvaluationDeferred(new Set());
                    show(next(client, q, new Set()) ?? nextEvaluation(new Set()));
                  }}
                >
                  Rever campos pulados
                </button>
              )}
            </div>
          );
        })()}
      {documents.length > 0 && (
        <details>
          <summary>Formulários respondidos anexados ({documents.length})</summary>
          {documents.map((doc) => (
            <button
              type="button"
              key={doc.id}
              onClick={() => {
                void downloadIntake(session.id, doc).catch((e) =>
                  setDocumentError(e instanceof Error ? e.message : "Falha ao abrir formulário."),
                );
              }}
            >
              Baixar {doc.kind === "cadastro" ? "cadastro" : "ficha de cores"} — {doc.filename}
            </button>
          ))}
        </details>
      )}
      {documentError && <p role="alert">{documentError}</p>}
      <div className="subtabs ficha-subtabs">
        {session.cliente && (
          <button
            className={tab === "cadastro" ? "active" : ""}
            onClick={() => {
              setReviewing(false);
              setTab("cadastro");
            }}
          >
            Cadastro da cliente
          </button>
        )}
        <button
          className={tab === "questionario" ? "active" : ""}
          onClick={() => {
            setReviewing(false);
            setTab("questionario");
          }}
        >
          Questionário da cliente
        </button>
        <button
          className={tab === "avaliacao" ? "active" : ""}
          onClick={() => {
            setReviewing(false);
            setTab("avaliacao");
          }}
        >
          Avaliação do consultor
        </button>
        {!reviewing && guide && (
          <button type="button" className="ficha-resume" onClick={() => show(guide)}>
            Retomar preenchimento
          </button>
        )}
      </div>
      {tab === "avaliacao" && !reviewing && guide?.group !== "avaliacao" && (
        <button type="button" disabled={busy || pendingEdit} onClick={startEvaluation}>
          Pedir ajuda na avaliação
        </button>
      )}
      <form
        onFocus={fieldHelp.follow}
        onChange={fieldHelp.dismiss}
        onSubmit={async (e) => {
          e.preventDefault();
          if (pendingEdit) return;
          setSaved(await onSave(q, a, session.cliente ? client : undefined));
        }}
      >
        {tab === "cadastro" ? (
          <div className="form-grid">
            {clientFields.map(([key, title]) => (
              <div
                key={key}
                className={
                  reviewing && guide?.group === "cadastro" && guide.field === key
                    ? "ficha-active-field"
                    : undefined
                }
              >
                <label>
                  {title}
                  <input
                    name={"cadastro." + key}
                    type={key === "data_nascimento" ? "date" : key === "email" ? "email" : "text"}
                    value={client[key] || ""}
                    maxLength={["endereco", "disponibilidade"].includes(key) ? 1000 : 254}
                    onChange={(e) => {
                      setClient((prev) => ({ ...prev, [key]: e.target.value }));
                      setSaved(false);
                    }}
                  />
                </label>
                {fieldGuide("cadastro", key)}
                {!reviewing && fieldHelp.name === "cadastro." + key && (
                  <FieldHelp>
                    {cadastroPrompts[key] ?? "Confira esse dado com a cliente antes de registrar."}
                  </FieldHelp>
                )}
              </div>
            ))}
            <p>Dados cadastrais separados do relato usado pelo copiloto.</p>
          </div>
        ) : tab === "questionario" ? (
          <div className="form-grid">
            {questions.map(([field, title, prompt]) => (
              <div
                key={field}
                className={
                  reviewing && guide?.group === "questionario" && guide.field === field
                    ? "ficha-active-field"
                    : undefined
                }
              >
                <label>
                  {title}
                  <textarea
                    id={`questionario-${field}`}
                    name={"questionario." + field}
                    value={q[field!] || ""}
                    maxLength={2000}
                    onChange={(e) => {
                      setQ({ ...q, [field!]: e.target.value });
                      setSaved(false);
                    }}
                    rows={3}
                    placeholder="Registre o relato com suas próprias palavras…"
                  />
                </label>
                {fieldGuide("questionario", field)}
                {!reviewing && fieldHelp.name === "questionario." + field && (
                  <FieldHelp>{prompt}</FieldHelp>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="evaluation-sections">
            {sections.map(([section, title, fields]) => (
              <details open={section === "visagismo"} key={section}>
                <summary>
                  {title}
                  <span>Preenchimento pelo consultor</span>
                </summary>
                <div className="form-grid compact">
                  {evaluationFields(fields, session.modo).map((field) => (
                    <div
                      key={field}
                      className={
                        reviewing && guide?.section === section && guide.field === field
                          ? "ficha-active-field"
                          : undefined
                      }
                    >
                      <label>
                        {section === "coloracao" && field === "cartela" ? (
                          <>
                            Cartela
                            <select
                              name={section + "." + field}
                              value={String(a[section]?.[field] ?? "")}
                              disabled={!palettes.length}
                              onChange={(e) => update(section, field, e.target.value)}
                            >
                              <option value="">Selecione a cartela</option>
                              {a[section]?.[field] &&
                                !palettes.some((item) => item.name === a[section]?.[field]) && (
                                  <option value={String(a[section]?.[field])}>
                                    {String(a[section]?.[field])}
                                  </option>
                                )}
                              {palettes.map((item) => (
                                <option key={item.id} value={item.name}>
                                  {item.name}
                                </option>
                              ))}
                            </select>
                            {paletteError && <small role="alert">{paletteError}</small>}
                          </>
                        ) : section === "coloracao" && field === "confirmada_pelo_consultor" ? (
                          <>
                            <input
                              type="checkbox"
                              checked={["sim", "true", "1"].includes(
                                String(a[section]?.[field] ?? "")
                                  .trim()
                                  .toLowerCase(),
                              )}
                              disabled={!String(a[section]?.["cartela"] ?? "").trim()}
                              onChange={(e) =>
                                update(section, field, e.target.checked ? "sim" : "")
                              }
                            />
                            Cartela confirmada pela consultora
                          </>
                        ) : (
                          <>
                            {evaluationLabel(field)}
                            <input
                              name={section + "." + field}
                              value={String(a[section]?.[field] ?? "")}
                              maxLength={1000}
                              onChange={(e) => update(section, field, e.target.value)}
                            />
                          </>
                        )}
                      </label>
                      {fieldGuide("avaliacao", field, section)}
                      {!reviewing && fieldHelp.name === section + "." + field && (
                        <FieldHelp>{evaluationHint(field, evaluationLabel(field))}</FieldHelp>
                      )}
                    </div>
                  ))}
                </div>
              </details>
            ))}
          </div>
        )}
        <div className="form-footer">
          <p>Alterar a ficha devolve as páginas aprovadas para revisão.</p>
          {pendingEdit && <p>Aplique ou cancele a edição da sugestão antes de salvar.</p>}
          <button className="primary" disabled={busy || pendingEdit} type="submit">
            {saved ? <Check size={16} /> : <Save size={16} />}
            {saved ? "Ficha salva" : "Salvar ficha"}
          </button>
        </div>
      </form>
      {tab === "avaliacao" && <TemperamentSupport key={session.id} />}
    </section>
  );
}
