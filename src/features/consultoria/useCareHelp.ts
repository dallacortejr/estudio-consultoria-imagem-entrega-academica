import { useEffect, useState } from "react";
import { request } from "./api";

type Passage = { fonte: string; secao: string; texto: string };

const references = [
  {
    query: "Visagismo cabelo corte volume franja finalização",
    file: "02_visagismo.md",
    section: "Cabelo",
    title: "Visagismo → Cabelo",
    example: "Para cabelo, pergunte como costuma secar e finalizar os fios.",
  },
  {
    query: "Maquiagem por cartela blush batom sombras",
    file: "07_maquiagem_acessorios.md",
    section: "Maquiagem por cartela",
    title: "Maquiagem, acessórios e óculos → Maquiagem por cartela",
    example: "Para maquiagem, pergunte quais produtos usa e em quais ocasiões.",
  },
];

export function useCareHelp(active: boolean, cosmetics: string) {
  const [passages, setPassages] = useState<(Passage | undefined)[] | null>(null);

  useEffect(() => {
    if (!active) {
      setPassages(null);
      return;
    }
    const controller = new AbortController();
    void Promise.all(
      references.map(async ({ query, file, section }) => {
        const result = await request<{ trechos: Passage[] }>(
          "/knowledge?" + new URLSearchParams({ q: query }),
          "GET",
          undefined,
          { signal: controller.signal, timeoutMs: 8000 },
        ).catch(() => null);
        return result?.trechos.find((item) => item.fonte === file && item.secao === section);
      }),
    ).then((result) => {
      if (!controller.signal.aborted) setPassages(result);
    });
    return () => controller.abort();
  }, [active]);

  const sources = references.flatMap((reference, index) => {
    const passage = passages?.[index];
    return passage ? [{ ...reference, excerpt: passage.texto }] : [];
  });
  const excerpt = cosmetics.trim();
  const anamnese = excerpt.length > 125 ? excerpt.slice(0, 124).trimEnd() + "…" : excerpt;
  const guidance = [
    "Registre a rotina da cliente.",
    ...sources.map((source) => source.example),
    ...(sources.length ? ["Se barba se aplicar, pergunte como ela é aparada e cuidada."] : []),
  ].join(" ");
  const followUp = "Pergunte quais produtos usa no dia a dia e como costuma finalizar o cabelo.";
  const spoken = [guidance, anamnese && "Na anamnese: " + anamnese, followUp]
    .filter(Boolean)
    .join(" ");
  return {
    expectedSources: references.length,
    loading: passages === null,
    sources,
    guidance,
    followUp,
    anamnese,
    spoken,
  };
}
