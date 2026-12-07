import {isExample4} from './model-family.mjs';
import { photoTargets, placePhotos } from './photo-placement.mjs';

const IDS = ['guia-p16-i001', 'guia-p16-i002'];
export const FACE_FRAME = { width: 960, height: 800 };

export function eyebrowTargets(project) {
  if (!isExample4(project) || project.pages.length !== 69) return null;
  const page = project.pages[15];
  const slots = IDS.map(id => page.images.find(image => image.id === id && image.sourceId === id));
  const targets = new Map(photoTargets(project).filter(target => target.page === 16).map(target => [target.id, target]));
  if (slots.some(slot => !slot || !targets.has(slot.id))) return null;
  const [left, right] = slots;
  if (left.x >= right.x || left.width !== right.width || left.height !== right.height
      || left.rotation !== right.rotation || Math.abs(left.width / left.height - 1.2) > .001) return null;
  return IDS.map(id => targets.get(id));
}

export function placeEyebrows(project, pair) {
  const targets = eyebrowTargets(project);
  if (!targets || !pair.reference || !pair.simulation) throw Error('Confira as duas molduras de sobrancelhas.');
  const next = placePhotos(project, [
    { id: targets[0].id, asset: pair.reference },
    { id: targets[1].id, asset: pair.simulation },
  ]);
  for (const image of next.pages[15].images) {
    if (IDS.includes(image.id)) image.opacity = 1;
  }
  return next;
}

export function faceFrame(landmarks, width, height) {
  const left = Math.min(...landmarks.map(point => point.x)) * width;
  const right = Math.max(...landmarks.map(point => point.x)) * width;
  const top = Math.min(...landmarks.map(point => point.y)) * height;
  const chin = Math.max(...landmarks.map(point => point.y)) * height;
  if (left < 0 || top < 0 || right > width || chin > height || chin - top < 40) {
    throw Error('Use uma foto frontal que mostre o rosto inteiro.');
  }
  const heightOfFace = chin - top;
  const cropHeight = Math.max(heightOfFace * 1.55, (right - left) * 1.55 / 1.2);
  const scale = FACE_FRAME.height / cropHeight;
  return {
    scale, x: FACE_FRAME.width / 2 - (left + right) / 2 * scale,
    y: FACE_FRAME.height - (chin + heightOfFace * .12) * scale,
  };
}

export function browPolygon(brow, eye) {
  const { width, height } = FACE_FRAME;
  const x0 = Math.floor(Math.min(...brow.map(p => p.x)));
  const x1 = Math.ceil(Math.max(...brow.map(p => p.x)));
  const y0 = Math.floor(Math.min(...brow.map(p => p.y)));
  const y1 = Math.ceil(Math.max(...brow.map(p => p.y)));
  const pad = Math.max(6, Math.round((x1 - x0) * .09));
  const bottom = Math.min(y1 + pad, Math.floor(Math.min(...eye.map(p => p.y))) - 3);
  if (x0 - pad < 0 || x1 + pad >= width || y0 - pad < 0 || bottom >= height
      || x1 - x0 < 26 || x1 - x0 + 2 * pad > width * .32 || bottom <= y1
      || bottom - y0 + pad > height * .18) {
    throw Error('Não foi possível marcar as sobrancelhas. Use uma foto frontal, nítida e sem espelhamento.');
  }
  return [[x0-pad,y0-pad], [x1+pad,y0-pad], [x1+pad,bottom], [x0-pad,bottom]];
}
