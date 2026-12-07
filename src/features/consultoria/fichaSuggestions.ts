export const questions = [
  [
    "objetivo",
    "Objetivo e intenção de imagem",
    "O que você gostaria de alcançar com a consultoria?",
  ],
  ["duvidas", "Dúvidas e pontos de atenção", "Em quais escolhas de imagem você tem mais dúvidas?"],
  [
    "rotina",
    "Rotina e ocasiões frequentes",
    "Para quais ocasiões você mais precisa se vestir no dia a dia?",
  ],
  [
    "estilo_atual",
    "Estilo atual e peças favoritas",
    "Que peças e estampas você mais gosta de usar hoje?",
  ],
  [
    "cuidados",
    "Cuidados com cabelo, maquiagem ou barba",
    "Quais cuidados fazem parte da sua rotina?",
  ],
  [
    "acessorios",
    "Óculos e acessórios",
    "Você usa óculos ou outros acessórios? Quais costuma escolher?",
  ],
  ["cores_atuais", "Cores que usa atualmente", "Quais cores aparecem mais no seu guarda-roupa?"],
  ["cores_neutras", "Cores neutras favoritas", "Quais cores neutras você prefere?"],
  [
    "cores_roupas_acessorios",
    "Preferência de cores nas roupas ou acessórios",
    "Você prefere usar cor nas roupas ou nos acessórios?",
  ],
  ["combinacoes_cores", "Facilidade para combinar cores", "Como você se sente ao combinar cores?"],
  ["estampas", "Preferências de estampas", "Que estampas ou peças lisas você costuma escolher?"],
  [
    "tendencias_cores",
    "Relação com tendências de cores",
    "As tendências de cores influenciam suas escolhas?",
  ],
  [
    "cosmeticos_cores",
    "Cores de cosméticos e cabelo",
    "Quais tons você usa no cabelo ou na maquiagem?",
  ],
] as const;

type Key = (typeof questions)[number][0];
const sources: Partial<Record<Key, { key: Key; mentions: RegExp }>> = {
  acessorios: {
    key: "cores_roupas_acessorios",
    mentions: /acessório|óculos|armaç[ãõ]|brinco|colar|pulseira|anel|anéis/i,
  },
  duvidas: { key: "combinacoes_cores", mentions: /dificuldade|dúvida|difícil/i },
  estilo_atual: { key: "estampas", mentions: /prefer|gost|costum|uso|usar|tenho/i },
};

export function nextFichaSuggestion(
  answers: Record<string, string>,
  deferred: ReadonlySet<string>,
) {
  const missing = (key: Key) => !answers[key]?.trim() && !deferred.has(key);
  const question = questions.find(([key]) => missing(key));
  if (!question) return null;

  const [field, title, prompt] = question;
  const rule = sources[field];
  const excerpt = rule && answers[rule.key]?.trim();
  const source =
    rule && excerpt && excerpt.length <= 2000 && rule.mentions.test(excerpt)
      ? { title: questions.find(([key]) => key === rule.key)![1], text: excerpt }
      : null;
  return { field, title, prompt, source };
}
