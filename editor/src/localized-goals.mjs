import {isExample4} from './model-family.mjs';
// Generalizações editoriais do Exemplo 4 (p. 32–35), escolhidas pela consultora.
const goals = {
  32: {
    name: 'Pescoço', key: 'objetivo_pescoco', direction: 'Alongar visualmente o pescoço',
    aliases: ['alongar o pescoço', 'afinar o pescoço'],
    lines: [
      'Experimente decotes abertos, como o decote em V.',
      'Prefira golas baixas quando quiser dar mais espaço visual ao pescoço.',
      'Teste colares ou lenços leves e compridos, com o volume afastado do pescoço.',
    ],
  },
  33: {
    name: 'Busto', key: 'objetivo_busto', direction: 'Suavizar visualmente o volume do busto',
    aliases: ['suavizar o busto', 'suavizar a região dos seios', 'suavizar o volume do busto'],
    lines: [
      'Experimente linhas verticais com a terceira peça aberta.',
      'Teste tecidos leves e caimento solto na região do busto.',
      'Quando quiser reduzir o destaque, evite concentrar bolsos, estampas ou sobreposições nessa região.',
    ],
  },
  34: {
    name: 'Cintura', key: 'objetivo_cintura', direction: 'Afinar visualmente a cintura',
    aliases: ['afinar a cintura'],
    lines: [
      'Teste casacos abertos para criar uma linha vertical no look.',
      'Ao usar cinto, experimente uma faixa estreita próxima à cor da roupa.',
      'Compare comprimentos de blusas e casacos para evitar uma linha horizontal de destaque na cintura.',
    ],
  },
  35: {
    name: 'Região abdominal', key: 'objetivo_abdominal', direction: 'Suavizar visualmente a região abdominal',
    aliases: ['suavizar a região abdominal', 'disfarçar a barriga', 'disfarçar a barriguinha'],
    lines: [
      'Experimente caimentos fluidos que acompanhem o corpo sem aderir ao abdômen.',
      'Compare a escala das estampas e evite volumes concentrados na região quando quiser suavizá-la.',
      'Teste os comprimentos e a altura do cós no corpo antes de decidir.',
    ],
  },
};

const imageId = number => `guia-p${number}-i001`;
const fieldId = number => `guia-p${number}-t004`;
const normalize = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[.!?]+$/, '').trim();
export const NOT_APPLICABLE = 'Não se aplica neste atendimento.';

export function localizedGoal(project, number, session = null) {
  const goal = goals[number];
  if (!goal || !isExample4(project) || project.pages.length !== 69) return null;
  const page = project.pages[number - 1];
  const field = page.fields.find(item => item.id === fieldId(number));
  const layer = page.images.find(item => item.id === imageId(number) && item.slot?.role === 'material_padrao');
  if (!field || !layer) return null;
  const value = session?.avaliacao?.medidas?.[goal.key];
  const fromFicha = typeof value === 'string' ? value.trim() : '';
  return {
    ...goal, field, layer, fromFicha,
    matchesFicha: !!fromFicha && [goal.direction, ...goal.aliases].some(item => normalize(item) === normalize(fromFicha)),
  };
}

export function applyLocalizedGuidance(project, number, raw, notApplicable = false) {
  const goal = localizedGoal(project, number);
  if (!goal) throw Error('Campo de objetivo localizado indisponível.');
  if (notApplicable && goal.layer.locked) throw Error('Desbloqueie a camada da ilustração antes de marcar a página.');
  const lines = notApplicable ? [NOT_APPLICABLE] : raw.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (!lines.length || lines.length > 20 || lines.join('\n').length > 1600) {
    throw Error('Informe de 1 a 20 orientações em até 1600 caracteres.');
  }
  const next = structuredClone(project);
  const page = next.pages[number - 1];
  const field = page.fields.find(item => item.id === goal.field.id);
  const paragraphs = lines.map(text => ({type:'paragraph', content:[{type:'text', text}]}));
  field.content = {type:'doc', content:notApplicable ? paragraphs : [
    {type:'bulletList', content:paragraphs.map(paragraph => ({type:'listItem', content:[paragraph]}))},
  ]};
  const image = page.images.find(item => item.id === goal.layer.id);
  if (notApplicable) {
    image.slot.state = 'unused';
    image.visible = false;
  } else if (image.slot.state === 'unused' && !image.locked) {
    image.visible = image.asset !== 'original';
    image.slot.state = image.visible ? 'filled' : 'empty';
  }
  if (next.integration) {
    next.integration.bindings = next.integration.bindings.filter(binding => binding.field_id !== field.id);
  }
  return next;
}

function emptyOriginal(item) {
  return item?.asset === 'original' && item.slot?.state === 'empty' && !item.locked;
}

export function needsLocalizedIllustration(project) {
  return [32, 33, 34, 35].some(number => emptyOriginal(localizedGoal(project, number)?.layer));
}

export function installLocalizedIllustration(project, base, filename) {
  const next = structuredClone(project);
  for (const number of [32, 33, 34, 35]) {
    const target = localizedGoal(next, number)?.layer;
    if (!emptyOriginal(target)) continue;
    const reference = base.pages[number - 1]?.images.find(item => item.id === target.id && item.asset === filename);
    if (!reference) throw Error('Ilustração padrão incompatível com esta página.');
    Object.assign(target, reference);
  }
  return next;
}
