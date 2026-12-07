import type { Session } from "./types";

// Nome de apresentação; não altera o identificador usado na persistência ou pela IA.
export function clientName(session: Pick<Session, "cliente" | "identificador">) {
  return session.cliente?.["nome"]?.trim() || session.identificador;
}

// Somente apresentação da resposta: não regrava mensagens nem envia o nome à IA.
export function copilotClientText(
  text: string,
  session: Pick<Session, "cliente" | "identificador">,
) {
  const name = session.cliente?.["nome"]?.trim();
  if (!name || !session.identificador) return text;
  const identifier = session.identificador.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(
    new RegExp(`(?<![\\p{L}\\p{N}_-])${identifier}(?![\\p{L}\\p{N}_-])`, "gu"),
    () => name,
  );
}

export function label(value: string) {
  const localizedGoals: Record<string, string> = {
    objetivo_pescoco: "Objetivo para o pescoço",
    objetivo_busto: "Objetivo para o busto",
    objetivo_cintura: "Objetivo para a cintura",
    objetivo_abdominal: "Objetivo para a região abdominal",
  };
  if (Object.hasOwn(localizedGoals, value)) return localizedGoals[value]!;
  return value.replaceAll("_", " ").replace(/\bpct\b/g, "%");
}

// Formatação de leitura: não modifica mensagens salvas, fontes ou saída da IA.
export function formatCopilotText(text: string) {
  const marker = /(^|[ \t]+)(\d{1,2})[.)][ \t]+(?=(?:\*\*)?[\p{L}(])/gmu;
  const items = Array.from(text.matchAll(marker));
  const starts = new Set<number>();
  for (let i = 0; i < items.length; i++) {
    if (items[i]![2] !== "1") continue;
    let end = i + 1;
    while (end < items.length && Number(items[end]![2]) === end - i + 1) end++;
    if (end - i < 2) continue;
    for (let j = i; j < end; j++) starts.add(items[j]!.index!);
    i = end - 1;
  }
  return text.replace(marker, (match: string, space: string, _number: string, offset: number) =>
    starts.has(offset) && offset > 0 && text[offset - 1] !== "\n"
      ? "\n\n" + match.slice(space.length)
      : match,
  );
}

// Não converter custo ausente em zero nem estimar tarifas de provedores.
export function formatApiCost(cost: number | null | undefined) {
  if (typeof cost !== "number" || !Number.isFinite(cost) || cost < 0) return "Não informado";
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  }).format(cost);
}
