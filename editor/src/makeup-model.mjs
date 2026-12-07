import { newShape } from './layers-model.mjs';

const photoId = 'guia-p20-i001';
const markerPrefix = 'guia-p20-vu-maquiagem-';
export const products = {
  bronzer: { label: 'Bronzer', fill: '#654429', stroke: 'none' },
  blush: { label: 'Blush', fill: '#e8aca0', stroke: 'none' },
  iluminador: { label: 'Iluminador', fill: '#efe3d0', stroke: 'none' },
  corretivo: { label: 'Corretivo', fill: '#f5f5f5', stroke: '#b29b7e' },
};

export function makeupBounds(page) {
  if (page?.number !== 20 || page.locked) return null;
  const photo = page.images.find(image =>
    image.id === photoId && image.name === 'Retratos fixos de maquiagem' && image.locked && image.visible
    && /^[a-f0-9]{64}\.png$/.test(image.asset));
  return photo ? { x: photo.x, y: photo.y, width: (photo.width - 10) / 2, height: photo.height } : null;
}

export function fixedMakeupLayer(page, item) {
  return !!item && !!makeupBounds(page) && (item.id === photoId || /^guia-p20-v00[1-9]$/.test(item.id));
}

export function makeupProduct(item) {
  const key = item.id.startsWith(markerPrefix) && item.id.slice(markerPrefix.length).split('-')[0];
  return item.kind === 'ellipse' && item.sourceId === null && item.asset === 'shape' && Object.hasOwn(products, key) ? key : null;
}

export function pointFromClient(x, y, rectangle, bounds) {
  return { x: bounds.x + (x - rectangle.left) * bounds.width / rectangle.width,
    y: bounds.y + (y - rectangle.top) * bounds.height / rectangle.height };
}

export function pointCenter(marker) {
  return { x: marker.x + marker.width / 2, y: marker.y + marker.height / 2 };
}

export function placePoint(point, diameter, bounds) {
  const size = Math.max(1, Math.min(12, diameter));
  const radius = size / 2;
  const clamp = (value, from, length) => Math.max(from, Math.min(value - radius, from + length - size));
  return { x: clamp(point.x, bounds.x, bounds.width), y: clamp(point.y, bounds.y, bounds.height),
    width: size, height: size };
}

export function newMakeupPoint(product, point, diameter, bounds) {
  const shape = newShape(20, 'ellipse');
  const style = products[product];
  return { ...shape, id: markerPrefix + product + '-' + crypto.randomUUID(), name: 'Maquiagem · ' + style.label,
    fill: style.fill, stroke: style.stroke, strokeWidth: .35, ...placePoint(point, diameter, bounds) };
}
