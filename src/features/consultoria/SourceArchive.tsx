import { useState } from "react";
import { apiUrl, request } from "./api";
import type { DossierArchive, Session } from "./types";
import { label } from "./format";
import "./source-archive.css";

export function SourceArchive({ session }: { session: Session }) {
  const [archive, setArchive] = useState<DossierArchive | null>(null);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const source = session.dossie_origem;
  if (!source) return null;
  const selected = archive?.paginas[page - 1];
  const fieldLabel = (field: string) => field.split(".").map(label).join(" › ");
  return (
    <section className="panel source-archive">
      <span className="eyebrow">DOSSIÊ DE ORIGEM</span>
      <h2>{source.titulo}</h2>
      <p>
        {source.paginas} páginas de referência · rosto, biotipo e coloração pessoal. Este guia é
        parcial. A consultoria completa será preparada em outra etapa.
      </p>
      <p>
        {source.tipo === "guia_anonimizado"
          ? "Cópia de referência sem nome, contatos, medidas ou imagens pessoais."
          : "Arquivo histórico privado desta conta, preservado com os dados da cliente."}{" "}
        Os textos abaixo são cópias de trabalho para sua revisão. O original permanece preservado.
      </p>
      {!!source.revisao_pendente.length && (
        <p className="source-review">
          Há pontos aguardando a revisão profissional. A importação preserva as versões existentes.
        </p>
      )}
      {!archive && (
        <button
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              setArchive(await request<DossierArchive>(`/sessions/${session.id}/source`));
            } catch (err) {
              setError(err instanceof Error ? err.message : "Não foi possível consultar a origem.");
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Carregando origem…" : "Consultar páginas e mapeamento"}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      {archive && (
        <div className="source-content">
          <label>
            Página do dossiê de origem
            <select value={page} onChange={(event) => setPage(Number(event.target.value))}>
              {archive.paginas.map((item) => (
                <option key={item.numero} value={item.numero}>
                  {item.numero} · {item.titulo}
                </option>
              ))}
            </select>
          </label>
          {selected && (
            <article>
              <h3>
                {selected.numero}. {selected.titulo}
              </h3>
              <p className="muted small">
                Bloco: {selected.bloco} · {selected.dimensao.width} × {selected.dimensao.height} na
                origem.
              </p>
              {!!selected.revisao_pendente.length && (
                <p className="source-review">Ponto pendente de revisão da consultora.</p>
              )}
              {selected.arquivo_previa && (
                <figure>
                  <img
                    src={apiUrl(`/sessions/${session.id}/source/pages/${page}/preview`)}
                    alt={`Prévia da página ${page} do dossiê de origem`}
                  />
                  <figcaption>
                    Prévia original para consulta. Não é a geração visual do novo dossiê.
                  </figcaption>
                </figure>
              )}
              <h4>Texto preservado da origem</h4>
              <div className="source-text">
                {selected.texto.trim() || "Página composta por referências visuais."}
              </div>
              <details>
                <summary>Campos relacionados a esta página</summary>
                <p>
                  O mapa relaciona campos existentes e campos previstos para os próximos passos.
                </p>
                <ul>
                  {selected.campos.map((field) => (
                    <li key={field}>{fieldLabel(field)}</li>
                  ))}
                </ul>
              </details>
            </article>
          )}
          <details>
            <summary>Dados transcritos para a ficha e pontos a conferir</summary>
            <p>
              Valores copiados da fonte; não são uma nova aprovação ou um diagnóstico calculado pelo
              sistema.
            </p>
            <div className="source-fields">
              {archive.campos_transcritos.map((field, index) => (
                <div key={index}>
                  <strong>{fieldLabel(field.campo)}</strong>
                  <span>
                    {field.valor ?? "Não preenchido"} · página {field.pagina}
                  </span>
                  <small>{field.status.replaceAll("_", " ")}</small>
                </div>
              ))}
            </div>
          </details>
          <details>
            <summary>Limites desta preparação</summary>
            <ul>
              {archive.limitacoes.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </details>
          {archive.url_original && (
            <a className="button" href={archive.url_original} target="_blank" rel="noreferrer">
              Abrir original no Canva
            </a>
          )}
        </div>
      )}
    </section>
  );
}
