import { FieldHelp } from "./FieldHelp";
import { useFocusedEmptyField } from "./useFocusedEmptyField";
import { useState } from "react";
import { ArrowUpRight, Plus, Search } from "lucide-react";
import type { Reference, Session } from "./types";
import { clientName } from "./format";

export function References({
  session,
  busy,
  onSave,
  onDirty,
}: {
  session: Session;
  busy: boolean;
  onDirty: (dirty: boolean) => void;
  onSave: (body: Omit<Reference, "id" | "quando">) => Promise<boolean>;
}) {
  const help = useFocusedEmptyField();
  const color = session.avaliacao["coloracao"];
  const palette = ["sim", "true", "1"].includes(
    String(color?.["confirmada_pelo_consultor"]).trim().toLowerCase(),
  )
    ? color?.["cartela"]
    : null;
  const { objetivo, rotina, estampas } = session.questionario;
  const tips: Record<string, string> = {
    titulo: "Dê à referência um nome que identifique a peça ou a composição.",
    tipo: "Informe o tipo, como look, acessório, estampa ou corte de cabelo.",
    ocasiao: rotina
      ? `Considere a rotina informada: “${rotina}”.`
      : "Indique em qual ocasião a cliente poderia usar esta referência.",
    cor_modelagem: [
      palette
        ? `Use a cartela confirmada ${palette} como critério.`
        : "Descreva a cor, a modelagem e os detalhes que você quer comparar.",
      estampas,
    ]
      .filter(Boolean)
      .join(" "),
    orientacao: objetivo
      ? `Explique como a referência contribui para este objetivo: “${objetivo}”.`
      : "Explique por que esta referência faz sentido para a cliente.",
    link: "Cole o endereço da publicação de origem, se houver.",
  };
  const [search, setSearch] = useState("");
  const [title, setTitle] = useState("");
  const references = (session.referencias || []).filter((r) =>
    `${r.titulo} ${r.tipo} ${r.orientacao} ${r.ocasiao} ${r.cor_modelagem}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  return (
    <section className="panel">
      <span className="eyebrow">SELEÇÃO EXCLUSIVA DO ATENDIMENTO</span>
      <h2>Referências de {clientName(session)}.</h2>
      <p>
        Você escolhe cada peça, composição ou exemplo e registra como ela se conecta ao objetivo
        desta cliente.
      </p>
      <form
        onFocus={help.follow}
        onChange={() => {
          help.dismiss();
          onDirty(true);
        }}
        className="reference-form"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const f = new FormData(form);
          const success = await onSave({
            titulo: String(f.get("titulo")),
            tipo: String(f.get("tipo")),
            orientacao: String(f.get("orientacao")),
            ocasiao: String(f.get("ocasiao")),
            cor_modelagem: String(f.get("cor_modelagem")),
            link: String(f.get("link")),
          });
          if (success) {
            setTitle("");
            form.reset();
            onDirty(false);
          }
        }}
      >
        <div className="form-grid">
          <label>
            Peça, composição ou referência
            <input
              name="titulo"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Descreva a referência escolhida por você…"
              maxLength={200}
              required
            />
            {help.name === "titulo" && <FieldHelp>{tips[help.name]}</FieldHelp>}
          </label>
          <label>
            Tipo — preenchido pelo consultor
            <input
              name="tipo"
              placeholder="Organização livre, conforme este atendimento"
              maxLength={100}
            />
            {help.name === "tipo" && <FieldHelp>{tips[help.name]}</FieldHelp>}
          </label>
          <label>
            Ocasião ou contexto
            <input name="ocasiao" maxLength={200} />
            {help.name === "ocasiao" && <FieldHelp>{tips[help.name]}</FieldHelp>}
          </label>
          <label>
            Cor, modelagem e detalhes
            <input name="cor_modelagem" maxLength={500} />
            {help.name === "cor_modelagem" && <FieldHelp>{tips[help.name]}</FieldHelp>}
          </label>
          <label>
            Orientação profissional
            <textarea
              name="orientacao"
              placeholder="Por que esta referência faz sentido para esta cliente?"
              rows={3}
              maxLength={2000}
            />
            {help.name === "orientacao" && <FieldHelp>{tips[help.name]}</FieldHelp>}
          </label>
          <label>
            Link da referência
            <input name="link" type="url" placeholder="https://…" maxLength={1000} />
            <small>As imagens podem ser adicionadas na página correspondente do dossiê.</small>
            {help.name === "link" && <FieldHelp>{tips[help.name]}</FieldHelp>}
          </label>
        </div>
        <div className="form-footer">
          <p>Adicionar referências devolve as páginas para revisão.</p>
          <button className="primary" disabled={busy || !title.trim()}>
            <Plus size={16} />
            Guardar neste atendimento
          </button>
        </div>
      </form>
      <label className="search-input">
        <Search size={16} />
        <input
          aria-label="Buscar referências desta cliente"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar apenas nas referências desta cliente…"
        />
      </label>
      {!references.length ? (
        <div className="empty-state">
          <h3>Um espaço para suas escolhas.</h3>
          <p>
            As referências começam vazias. O copiloto consulta apenas o material que você registrar
            para esta cliente.
          </p>
        </div>
      ) : (
        <div className="knowledge-grid">
          {references.map((r) => (
            <article className="reference-card" key={r.id}>
              <span className="eyebrow">{r.tipo || "Referência personalizada"}</span>
              <h3>{r.titulo}</h3>
              <p>{r.orientacao}</p>
              <small>{[r.ocasiao, r.cor_modelagem].filter(Boolean).join(" · ")}</small>
              {r.link && (
                <a href={r.link} target="_blank" rel="noopener noreferrer">
                  Abrir referência <ArrowUpRight size={14} />
                </a>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
