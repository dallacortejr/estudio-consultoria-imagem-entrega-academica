const evaluationLabels: Record<string, string> = {
  primario: "Temperamento primário",
  secundario: "Temperamento secundário",
  sanguineo_pct: "Sanguíneo (%)",
  colerico_pct: "Colérico (%)",
  melancolico_pct: "Melancólico (%)",
  fleumatico_pct: "Fleumático (%)",
  formato_rosto: "Formato do rosto",
  posicao_pele: "Posição da pele",
  posicao_cabelo: "Posição do cabelo",
  contraste_graus: "Contraste na escala de cinza",
  contraste_faixa: "Faixa de contraste",
  perfil: "Perfil do rosto",
  terco_superior_cm: "Terço superior (cm)",
  terco_medio_cm: "Terço médio (cm)",
  terco_inferior_cm: "Terço inferior (cm)",
  lado_dominante: "Lado dominante",
  sobrancelha: "Sobrancelha",
  cabelo: "Cabelo",
  barba: "Barba",
  altura_cm: "Altura (cm)",
  peso_kg: "Peso (kg)",
  ombro_cm: "Ombros (cm)",
  busto_cm: "Busto (cm)",
  torax_cm: "Tórax (cm)",
  cintura_cm: "Cintura (cm)",
  quadril_cm: "Quadril (cm)",
  tronco_cm: "Tronco (cm)",
  pernas_cm: "Pernas (cm)",
  biotipo_confirmado: "Biotipo confirmado",
  pontos_atencao: "Pontos de atenção",
  objetivo_pescoco: "Objetivo para o pescoço",
  objetivo_busto: "Objetivo para o busto",
  objetivo_cintura: "Objetivo para a cintura",
  objetivo_abdominal: "Objetivo para a região abdominal",
  temperatura: "Temperatura",
  intensidade: "Intensidade",
  profundidade: "Profundidade",
  vermelhos: "Vermelhos",
  contraste_observado: "Contraste observado",
  cartela: "Cartela",
  confirmada_pelo_consultor: "Cartela confirmada pela consultora",
  metais: "Metais",
  detectado: "Estilo observado",
  desejado: "Estilo desejado",
  toques: "Toques de outros estilos",
};

export function evaluationLabel(field: string) {
  return evaluationLabels[field] ?? field.replaceAll("_", " ");
}

const evaluationHints: Record<string, string> = {
  primario: "Registre o temperamento predominante que você identificou na análise.",
  secundario: "Registre o temperamento complementar que você observou no atendimento.",
  formato_rosto:
    "Insira o formato que você analisou. Compare a largura da testa e das maçãs do rosto, o contorno da mandíbula e o comprimento do rosto.",
  posicao_pele: "Anote em que ponto da escala de cinza a pele se aproxima na foto monocromática.",
  posicao_cabelo: "Anote a posição do cabelo na mesma escala de cinza usada para a pele.",
  contraste_graus:
    "Registre a distância entre as posições observadas da pele e do cabelo na escala de cinza.",
  contraste_faixa: "Registre a faixa que você identificou: baixo, médio ou alto contraste.",
  perfil:
    "Descreva o perfil observado na foto lateral, considerando a relação entre testa, nariz e queixo.",
  lado_dominante:
    "Compare as duas vistas e registre qual lado apresentou maior expressão na sua análise.",
  sobrancelha: "Descreva o formato atual e a intervenção que você recomenda, quando houver.",
  cabelo: "Registre a orientação de corte, volume ou finalização adequada ao objetivo de imagem.",
  barba: "Descreva o contorno atual da barba e o ajuste que você recomenda, se houver.",
  biotipo_confirmado:
    "Registre o biotipo que você confirmou ao comparar ombros, cintura e quadril.",
  pontos_atencao: "Anote quais proporções merecem atenção e o que você observou na análise.",
  objetivo_pescoco: "Registre o efeito visual desejado para a região do pescoço.",
  objetivo_busto: "Registre a orientação de proporção e volume que você quer trabalhar no busto.",
  objetivo_cintura: "Registre se a orientação é marcar, suavizar ou manter a linha da cintura.",
  objetivo_abdominal:
    "Registre o objetivo visual para a região abdominal e a estratégia escolhida.",
  temperatura: "Compare as reações aos tecidos quentes e frios e registre a temperatura observada.",
  intensidade: "Compare cores suaves e vivas e registre como a pele reagiu a cada uma.",
  profundidade: "Compare tons claros e escuros e registre a profundidade observada no teste.",
  vermelhos: "Registre quais famílias de vermelho funcionaram melhor no teste com tecidos.",
  contraste_observado: "Anote o contraste que você observou nas combinações de tecidos.",
  cartela: "Selecione a cartela que você identificou no teste de coloração.",
  confirmada_pelo_consultor:
    "Marque a confirmação depois de conferir se a cartela selecionada corresponde ao diagnóstico.",
  metais: "Registre a cor e o acabamento dos metais que você recomenda para esta cliente.",
  detectado: "Registre o estilo que você observou nas escolhas e na rotina da cliente.",
  desejado: "Registre o estilo que a cliente deseja expressar depois da consultoria.",
  toques: "Anote elementos de outros estilos que podem complementar a imagem desejada.",
};

export function evaluationHint(field: string, title: string) {
  return (
    evaluationHints[field] ??
    (field.endsWith("_pct")
      ? "Registre o percentual que você obteve na avaliação deste temperamento."
      : field.endsWith("_cm")
        ? "Registre a medida que você conferiu, em centímetros."
        : field === "peso_kg"
          ? "Registre o peso informado ou aferido, em quilogramas."
          : `Registre o que você observou em ${title.toLowerCase()}.`)
  );
}

export const evaluationReferences: Record<string, string> = {
  temperamento: "03_temperamento.md",
  visagismo: "02_visagismo.md",
  teste_coloracao: "01_coloracao_pessoal.md",
  coloracao: "01_coloracao_pessoal.md",
  estilo: "06_estilos_universais.md",
};
