import {isExample4} from './model-family.mjs';
const SLOT_IDS = ['guia-p17-i001', 'guia-p17-i002'];
const assetName = /^[a-f0-9]{64}\.png$/;

export function haircutSlots(project) {
  if (!isExample4(project) || project.pages.length !== 69) return [];
  const page = project.pages[16];
  if (page.locked) return [];
  return SLOT_IDS.flatMap((id, index) => {
    const slot = page.images.find(image => image.id === id && image.sourceId === id);
    return slot?.slot?.role === 'referencia_sugerida' && slot.slot.state === 'empty'
      && !slot.locked && slot.asset === 'original' ? [{ id, label: 'Moldura ' + (index + 1) }] : [];
  });
}

export function haircutPage(page, assets) {
  return {
    ...page,
    images: page.images.map(image => Object.hasOwn(assets, image.id) ? {
      ...image, asset: assets[image.id], visible: true, fit: 'contain', zoom: 1, panX: 0, panY: 0,
      slot: { ...image.slot, state: 'filled' },
    } : image),
  };
}

export function placeHaircutReferences(project, assets) {
  const eligible = haircutSlots(project).map(slot => slot.id);
  const entries = Object.entries(assets);
  if (!entries.length || entries.some(([slot, asset]) => !eligible.includes(slot) || !assetName.test(asset))) {
    throw Error('Confira as molduras de corte antes de inserir as referências.');
  }
  const next = structuredClone(project);
  next.pages[16] = haircutPage(next.pages[16], assets);
  return next;
}
