import { isExample4 } from './model-family.mjs';

const shared = {
  'guia-p17-t005': ['visagismo', 'cabelo', 'Corte de cabelo'],
};
const standard65 = {
  'guia-p04-t003': ['temperamento', 'primario', 'Temperamento primário'],
  'guia-p07-t004': ['temperamento', 'secundario', 'Temperamento secundário'],
  'guia-p17-t005': shared['guia-p17-t005'],
  'guia-p13-t003': ['visagismo', 'formato_rosto', 'Formato do rosto'],
  'guia-p13-t004': ['visagismo', 'formato_rosto', 'Análise do rosto'],
  'guia-p27-t002': ['medidas', 'pontos_atencao', 'Análise da silhueta'],
  'guia-p27-t003': ['medidas', 'tronco_cm', 'Tronco', ' cm'],
  'guia-p27-t004': ['medidas', 'pernas_cm', 'Pernas', ' cm'],
  'guia-p59-t002': ['coloracao', 'cartela', 'Maquiagem para a cartela'],
  'guia-p59-t003': ['makeup', 'palette', 'Maquiagem por cartela'],
  'guia-p59-t004': ['makeup', 'base', 'Teste da base'],
};
const example69 = {
  ...shared,
  'guia-p04-t003': ['temperamento', 'primario', 'Temperamento dominante'],
  'guia-p07-t003': ['temperamento', 'secundario', 'Temperamento complementar'],
  'guia-p10-t003': ['visagismo', 'contraste_faixa', 'Contraste pessoal'],
  'guia-p12-t003': ['visagismo', 'formato_rosto', 'Formato do rosto'],
  'guia-p12-t004': ['visagismo', 'formato_rosto', 'Análise do rosto'],
  'guia-p13-t003': ['visagismo', 'perfil', 'Perfil do rosto'],
  'guia-p13-t004': ['visagismo', 'perfil', 'Análise do perfil'],
  'guia-p27-t003': ['medidas', 'medidas', 'Medidas da cliente'],
  'guia-p27-t005': ['medidas', 'biotipo_confirmado', 'Biotipo'],
  'guia-p27-t006': ['medidas', 'pontos_atencao', 'Análise da silhueta'],
  'guia-p28-t003': ['medidas', 'tronco_cm', 'Tronco', ' cm'],
  'guia-p28-t004': ['medidas', 'pernas_cm', 'Pernas', ' cm'],
  'guia-p31-t005': ['medidas', 'pontos_atencao', 'Análise da silhueta'],
  'guia-p34-t004': ['medidas', 'objetivo_cintura', 'Orientação para a cintura'],
  'guia-p36-t004': ['coloracao', 'cartela', 'Sua cartela é'],
  'guia-p60-t003': ['coloracao', 'metais', 'Orientação de metais'],
  'guia-p63-t002': ['coloracao', 'cartela', 'Maquiagem para a cartela'],
  'guia-p63-t003': ['makeup', 'palette', 'Maquiagem por cartela'],
  'guia-p63-t004': ['makeup', 'base', 'Teste da base'],
};

export function guidedRule(project, id) {
  if (isExample4(project)) return example69[id];
  if (project.visual_model?.id === 'shared-layout-007') return standard65[id];
  return undefined;
}

const evaluationTitles = {
  temperamento: 'Temperamento', visagismo: 'Visagismo', medidas: 'Tipologia física',
  coloracao: 'Avaliação de coloração', makeup: 'Avaliação de coloração',
};

export function confirmedPalette(session) {
  const color = session.avaliacao?.coloracao;
  return ['sim','true','1'].includes(String(color?.confirmada_pelo_consultor).trim().toLowerCase())
    ? String(color?.cartela ?? '').trim() : '';
}

export function evaluatedText(rule, session, id) {
  const [group, field, title, unit = ''] = rule;
  const data = session.avaliacao?.[group];
  if (group === 'coloracao' && !confirmedPalette(session)) {
    return {message:'Confirme a cartela na Avaliação de coloração da ficha antes de preencher este campo.'};
  }
  if (field === 'medidas') {
    const values = [['ombro_cm','Ombros'],['busto_cm','Busto'],['torax_cm','Tórax'],['cintura_cm','Cintura'],['quadril_cm','Quadril']]
      .filter(([key]) => String(data?.[key] ?? '').trim())
      .map(([key,label]) => label + ' · ' + data[key] + ' cm');
    return values.length ? {text:values.join('\n'),reference:'Ficha · Tipologia física'} :
      {message:'Registre as medidas aferidas em Tipologia física para preencher esta caixa.'};
  }
  const value = String(data?.[field] ?? '').trim();
  if (!value) return {message:`Preencha “${title}” em Avaliação do consultor → ${evaluationTitles[group]}.`};
  const titled = ['guia-p04-t003','guia-p07-t003','guia-p07-t004','guia-p36-t004','guia-p59-t002','guia-p63-t002'];
  const prefix = titled.includes(id) ? title + ': ' : '';
  const explanation = id === 'guia-p12-t004' || id === 'guia-p13-t004'
    ? title + ' registrado na avaliação: ' : '';
  return {text:prefix + explanation + value + unit,reference:'Ficha · ' + evaluationTitles[group]};
}
