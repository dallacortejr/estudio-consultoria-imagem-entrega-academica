import {isExample4} from './model-family.mjs';
export const GLASSES_PAGE = 25;
export const GLASSES_IDS = ['guia-p25-i001', 'guia-p25-i002'];
export const GLASSES_FRAME = { width: 760, height: 880 };
export const FITTING_EYE_DISTANCE = 138;
export const contrasts = { low: 'Baixo', medium: 'Médio', high: 'Alto' };
const PAGE_MM = 72 / 25.4;

export function glassesSlots(project) {
  if (!isExample4(project) || project.pages.length !== 69) return [];
  const page = project.pages[GLASSES_PAGE - 1];
  if (page.locked) return [];
  const slots = GLASSES_IDS.map(id => page.images.find(image =>
    image.id === id && image.sourceId === id && !image.locked &&
    image.slot?.role === 'foto_cliente' && image.slot.state !== 'excluded'));
  return slots.every(Boolean) ? slots : [];
}

export function hasPriorityPhoto(image) {
  return !!image && image.asset !== 'original' && (image.visible || image.slot?.state === 'filled') &&
    !['unused', 'excluded'].includes(image.slot?.state) && image.fitting?.mode !== 'simulation';
}

function paragraph(text, marks = undefined) {
  return { type: 'paragraph', content: [{ type: 'text', text, ...(marks ? { marks } : {}) }] };
}

export function placeGlasses(project, selections) {
  if (!glassesSlots(project).length || !Object.keys(selections).length) throw Error('Confira as molduras da página 25.');
  const next = structuredClone(project);
  const page = next.pages[GLASSES_PAGE - 1];
  for (const [id, entry] of Object.entries(selections)) {
    const index = GLASSES_IDS.indexOf(id);
    const image = page.images.find(item => item.id === id);
    if (index < 0 || !image || (entry.mode === 'simulation' && hasPriorityPhoto(image))) {
      throw Error('Preserve as fotos reais ou escolha outra moldura.');
    }
    Object.assign(image, { asset: entry.asset, visible: true, fit: 'contain', zoom: 1, panX: 0, panY: 0,
      fitting: { asset: entry.asset, mode: entry.mode } });
    image.slot.state = 'filled';
    const field = page.fields.find(item => item.id === 'guia-p25-t00' + (4 + index));
    const { color, contrast, notes } = entry.analysis;
    if (field && (color.trim() || contrast || notes.trim())) {
      const lines = [paragraph('Armação ' + (index === 0 ? 'A' : 'B'), [{ type: 'bold' }])];
      if (color.trim()) lines.push(paragraph('Cor: ' + color.trim()));
      if (contrasts[contrast]) lines.push(paragraph('Contraste: ' + contrasts[contrast]));
      if (notes.trim()) lines.push(paragraph(notes.trim()));
      field.content = { type: 'doc', content: lines };
      field.category = 'personalizado_atendimento';
    }
  }
  return next;
}

export function fittingLabels(page) {
  if (page.number !== GLASSES_PAGE) return '';
  return page.images.filter(i => GLASSES_IDS.includes(i.id) && i.visible && i.slot?.state === 'filled' &&
    i.fitting?.mode === 'simulation' && i.fitting.asset === i.asset).map(i => {
    const x = (i.x + i.width / 2) * PAGE_MM, y = Math.min(280, i.y + i.height - 5) * PAGE_MM;
    const label = i.id === GLASSES_IDS[0] ? 'Armação A · Simulação' : 'Armação B · Simulação';
    return '<g aria-label="' + label + '"><rect x="' + (x - 101) + '" y="' + (y - 24) +
      '" width="202" height="28" rx="4" fill="#f5f1e6"/><text x="' + x + '" y="' + (y - 5) +
      '" text-anchor="middle" font-family="Arial" font-size="16" font-weight="bold" fill="#33312d">' + label + '</text></g>';
  }).join('');
}

export function faceGlassesFrame(landmarks, width, height) {
  const point = index => ({ x: landmarks[index].x * width, y: landmarks[index].y * height });
  const average = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const eyeA = average(point(33), point(133)), eyeB = average(point(362), point(263));
  const [left, right] = eyeA.x < eyeB.x ? [eyeA, eyeB] : [eyeB, eyeA];
  const middle = average(left, right);
  const distance = Math.hypot(right.x-left.x, right.y-left.y);
  if (distance < 45 || left.x < width*.04 || right.x > width*.96) {
    throw Error('Use um retrato frontal nítido com os dois olhos visíveis.');
  }
  const scale = FITTING_EYE_DISTANCE / distance;
  const dx = GLASSES_FRAME.width/2 - middle.x*scale;
  const dy = 338 - middle.y*scale;
  const convert = item => ({ x: item.x*scale + dx, y: item.y*scale + dy });
  const bridge = convert(point(168));
  const angle = Math.atan2(right.y-left.y, right.x-left.x);
  return { scale, dx, dy, anchors: { left: convert(left), right: convert(right), bridge,
    angle, width: FITTING_EYE_DISTANCE * 1.78 }, sourceEyes: [left, right] };
}

export function likelyWearingGlasses(mask, eyes, sourceWidth, sourceHeight) {
  if (!mask || eyes.length !== 2) return false;
  const probabilities = mask.getAsFloat32Array();
  const eyeDistance = Math.abs(eyes[0].x - eyes[1].x) * mask.width / sourceWidth;
  return eyes.every(eye => {
    const x = eye.x * mask.width/sourceWidth, y = eye.y*mask.height/sourceHeight;
    const rx = Math.max(3, Math.round(eyeDistance*.48)), ry = Math.max(2, Math.round(eyeDistance*.34));
    let probable = 0, count = 0;
    for (let iy = Math.max(0, Math.floor(y-ry)); iy <= Math.min(mask.height-1, y+ry); iy++) {
      for (let ix = Math.max(0, Math.floor(x-rx)); ix <= Math.min(mask.width-1, x+rx); ix++) {
        count++;
        if (probabilities[iy*mask.width+ix] > .28) probable++;
      }
    }
    return count > 0 && probable/count >= .04;
  });
}
