import {isExample4} from './model-family.mjs';
export const STONE_PAGE = 61;

const fields = [
  ['guia-p61-i002', 'guia-p61-t003', 'Superior esquerda'],
  ['guia-p61-i001', 'guia-p61-t004', 'Superior direita'],
  ['guia-p61-i003', 'guia-p61-t005', 'Inferior esquerda'],
  ['guia-p61-i004', 'guia-p61-t006', 'Inferior direita'],
];
const png = /^[a-f0-9]{64}\.png$/;

export function stoneTargets(project, number) {
  const page = project?.pages[STONE_PAGE - 1];
  if (number !== STONE_PAGE || !isExample4(project) ||
      project.pages.length !== 69 || !page || page.locked) return [];
  return fields.flatMap(([id, field, label]) => {
    const frame = page.images.find(image => image.id === id && image.sourceId === id &&
      !image.locked && image.slot?.role === 'referencia_sugerida' &&
      !['unused', 'excluded'].includes(image.slot.state));
    if (!frame) return [];
    const caption = page.fields.find(box => box.id === field)?.content.content
      .flatMap(paragraph => paragraph.content ?? []).map(node => node.text ?? '').join(' ').trim();
    return [{frame, label, caption}];
  });
}

export function placeStone(project, slot, asset, crop) {
  if (!stoneTargets(project, STONE_PAGE).some(({frame}) => frame.id === slot) || !png.test(asset)) {
    throw Error('Moldura ou imagem de pedra inválida.');
  }
  const next = structuredClone(project);
  const image = next.pages[STONE_PAGE - 1].images.find(frame => frame.id === slot);
  Object.assign(image, {asset, visible: true});
  if (crop) Object.assign(image, {fit: 'contain', zoom: crop.zoom, panX: crop.panX, panY: crop.panY});
  image.slot.state = 'filled';
  return next;
}
