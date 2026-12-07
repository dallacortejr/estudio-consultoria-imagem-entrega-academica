import {isExample4} from './model-family.mjs';
const slots = [
  { id: 'guia-p19-i001', kind: 'photo', label: 'Penteado 1 · superior' },
  { id: 'guia-p19-i002', kind: 'photo', label: 'Penteado 2 · direita' },
  { id: 'guia-p19-i003', kind: 'photo', label: 'Penteado 3 · esquerda' },
  { id: 'guia-p19-i004', kind: 'accessory', label: 'Acessório 1 · direita' },
  { id: 'guia-p19-i005', kind: 'accessory', label: 'Acessório 2 · esquerda' },
];
const CIRCLE = 'guia-p19-v001';
const assetName = /^[a-f0-9]{64}\.png$/;

export function hairFinishSlots(project) {
  if (!isExample4(project) || project.pages.length !== 69) return [];
  const page = project.pages[18];
  if (page.locked) return [];
  const eligible = slots.filter(({ id }) => page.images.some(image =>
    image.id === id && image.sourceId === id && !image.locked
    && image.slot?.role === 'referencia_sugerida' && image.slot.state !== 'excluded'));
  return eligible.filter(slot => slot.kind === 'photo').length === 3 ? eligible : [];
}

export function composeHairFinish(page, assets) {
  const graphics = page.graphics.map(layer =>
    layer.id === CIRCLE && layer.asset === 'original' && layer.slot?.state === 'empty'
      ? { ...layer, kind: 'ellipse', asset: 'shape', visible: true, slot: { ...layer.slot, state: 'filled' } }
      : layer);
  const layers = [...page.layers];
  const circle = layers.indexOf(CIRCLE);
  if (circle > 0) layers.unshift(...layers.splice(circle, 1));
  const images = page.images.map(image => {
    if (Object.hasOwn(assets, image.id)) {
      return { ...image, asset: assets[image.id], visible: true, fit: 'contain', zoom: 1, panX: 0, panY: 0,
        slot: { ...image.slot, state: 'filled' } };
    }
    if (!image.locked && image.slot?.state === 'empty' && slots.some(slot => slot.id === image.id && slot.kind === 'accessory')) {
      return { ...image, visible: false, slot: { ...image.slot, state: 'unused' } };
    }
    return image;
  });
  return { ...page, graphics, layers, images };
}

export function placeHairFinish(project, assets) {
  const available = hairFinishSlots(project);
  const entries = Object.entries(assets);
  if (!available.length || available.some(slot => slot.kind === 'photo' && !Object.hasOwn(assets, slot.id))
      || entries.some(([id, asset]) => !available.some(slot => slot.id === id) || !assetName.test(asset))
      || new Set(Object.values(assets)).size !== entries.length) {
    throw Error('Escolha três penteados diferentes e até dois acessórios distintos.');
  }
  const next = structuredClone(project);
  next.pages[18] = composeHairFinish(next.pages[18], assets);
  return next;
}
