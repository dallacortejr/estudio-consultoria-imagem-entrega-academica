import {isExample4} from './model-family.mjs';
export const JEWELRY_PAGE = 21;
export const JEWELRY_ANCHOR = 'jewelry-page-preview';
export const JEWELRY_CORNER_RADIUS_MM = 14;
const jewelryGroups = {
  earring: { label: 'Brincos', field: 'guia-p21-t004' },
  necklace: { label: 'Colares', field: 'guia-p21-t005' },
};
export const REFERENCE_PAGES = {
  21: { title: 'Referências de brincos e colares', groups: jewelryGroups },
  22: { title: 'Referências de decotes', groups: { neckline: { label: 'Decotes', fields: [4, 5] } } },
  23: { title: 'Referências de óculos — formato e tamanho', groups: { glasses: { label: 'Armações', fields: [4] } } },
  24: { title: 'Referências de óculos — cor e acabamento', groups: {
    high: { label: 'Contraste médio ou alto', fields: [5] },
    low: { label: 'Baixo contraste', fields: [6] },
  } },
};
const slots = [
  { id: 'guia-p21-i001', kind: 'earring', label: 'Brinco em uso' },
  { id: 'guia-p21-i002', kind: 'earring', label: 'Detalhe do brinco' },
  { id: 'guia-p21-i003', kind: 'necklace', label: 'Colar em uso — exemplo 1' },
  { id: 'guia-p21-i004', kind: 'necklace', label: 'Colar em uso — exemplo 2' },
];
const digest = /^[a-f0-9]{64}$/;
export const defaultFraming = { fit: 'cover', zoom: 1, panX: 0, panY: 0 };

export function fixedJewelryBackground(layer) {
  return /^guia-p2[0-4]-v001$/.test(layer?.id) && layer.asset === 'shape' && layer.kind === 'rect' && layer.locked;
}

export function jewelrySlots(project, number = JEWELRY_PAGE) {
  if (!Object.hasOwn(REFERENCE_PAGES, number) || !isExample4(project) || project.pages.length !== 69) return [];
  const page = project.pages[number - 1];
  if (page.locked || !page.graphics.some(fixedJewelryBackground)) return [];
  const eligible = image => image.id === image.sourceId && !image.locked &&
    image.slot?.role === 'referencia_sugerida' && !['excluded', 'unused'].includes(image.slot.state);
  if (number === JEWELRY_PAGE) return slots.filter(({ id }) => page.images.some(image => image.id === id && eligible(image)));
  const groups = number === 22 ? { neckline: [1, 2, 3, 4] } : number === 23 ? { glasses: [1, 2, 3, 4] } :
    { high: [3, 4], low: [1, 2] };
  return Object.entries(groups).flatMap(([kind, indexes]) => indexes.flatMap(index => {
    const id = `guia-p${number}-i00${index}`;
    const image = page.images.find(item => item.id === id && eligible(item));
    return image ? [{ id, kind, label: image.name }] : [];
  }));
}

export function placeJewelry(project, replacements, number = JEWELRY_PAGE) {
  const available = new Set(jewelrySlots(project, number).map(slot => slot.id));
  const entries = Object.entries(replacements);
  if (!entries.length || new Set(entries.map(([, item]) => item.asset)).size !== entries.length ||
      entries.some(([id, item]) => !available.has(id) || !/^[a-f0-9]{64}\.png$/.test(item.asset))) {
    throw Error('Escolha imagens distintas nas molduras disponíveis.');
  }
  const next = structuredClone(project);
  const page = next.pages[number - 1];
  for (const image of page.images) {
    if (!Object.hasOwn(replacements, image.id)) continue;
    const { asset, fit, zoom, panX, panY } = replacements[image.id];
    Object.assign(image, { asset, fit, zoom, panX, panY, visible: true });
    image.slot.state = 'filled';
  }
  return next;
}

export function jewelryPreview(snapshot, chosen, number = JEWELRY_PAGE) {
  const replacements = {}, urls = {};
  const selections = Object.entries(chosen).map(([slot, item]) => {
    if (typeof item.id !== 'string' || !digest.test(item.id) || typeof item.preview !== 'string' ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(item.preview)) {
      throw Error('Uma referência da busca não está disponível.');
    }
    const asset = item.id + '.png';
    replacements[slot] = { ...item.framing, asset };
    urls[asset] = 'data:image/png;base64,' + item.preview;
    return { slot, batch: item.batch, candidate: item.id };
  });
  return { snapshot, selections, urls, replacements, page: placeJewelry(snapshot, replacements, number).pages[number - 1] };
}

export function jewelryOrientation(project, kind, number = JEWELRY_PAGE) {
  const group = REFERENCE_PAGES[number].groups[kind];
  const ids = group.fields?.map(index => `guia-p${number}-t00${index}`) ?? [group.field];
  const flatten = node => node.type === 'text' ? node.text : (node.content ?? []).map(flatten)
    .join(node.type === 'paragraph' ? '' : ' ');
  return project.pages[number - 1].fields.filter(field => ids.includes(field.id))
    .map(field => flatten(field.content).trim()).filter(Boolean).join(' ');
}
