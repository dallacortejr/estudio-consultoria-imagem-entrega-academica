import type { useCareHelp } from "./useCareHelp";

export function CareHelp({ help }: { help: ReturnType<typeof useCareHelp> }) {
  if (help.loading) return <p role="status">Consultando a Metodologia…</p>;
  return (
    <div>
      <p>{help.guidance}</p>
      {help.anamnese && (
        <p>
          <strong>Anamnese · Cores de cosméticos e cabelo</strong>
          <br />
          {help.anamnese}
        </p>
      )}
      <p>{help.followUp}</p>
      {help.sources.length < help.expectedSources && (
        <p>Parte da ajuda da Metodologia está indisponível.</p>
      )}
      {help.sources.map((source) => (
        <details key={source.file}>
          <summary>{source.title}</summary>
          <p>{source.excerpt}</p>
        </details>
      ))}
    </div>
  );
}
