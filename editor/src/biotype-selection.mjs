import assets from './biotype-croquis-assets.json' with { type: 'json' };

const rasterWidth = 1184;
const rasterHeight = 800;
const padding = 3;
const bounds = new Map([
  [assets.ampulheta, [849, 24, 1102, 769]],
  [assets.triangulo, [849, 24, 1101, 769]],
  [assets.triangulo_invertido, [849, 24, 1101, 769]],
  [assets.retangulo, [850, 24, 1100, 769]],
  [assets.oval, [843, 24, 1107, 769]],
  [assets.magro, [852, 24, 1099, 769]],
  [assets.equilibrado, [849, 24, 1101, 769]],
]);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function visibleBounds(page, image) {
  const content = page === 31 && !('kind' in image) && bounds.get(image.asset);
  if (!content) return null;
  const { width, height, zoom, panX, panY } = image;
  // Mesma transformação e recorte visual do SVG, em coordenadas da moldura.
  const fit = image.fit === 'cover' ? Math.max : Math.min;
  const scale = zoom * fit(width / rasterWidth, height / rasterHeight);
  const x = (width - rasterWidth * scale) / 2 + panX * width / 100;
  const y = (height - rasterHeight * scale) / 2 + panY * height / 100;
  const left = Math.max(0, x + content[0] * scale);
  const top = Math.max(0, y + content[1] * scale);
  const right = Math.min(width, x + content[2] * scale);
  const bottom = Math.min(height, y + content[3] * scale);
  return right > left && bottom > top ? { left, top, right, bottom } : null;
}

function rotatePoint(image, x, y) {
  const radians = image.rotation * Math.PI / 180;
  const cx = image.width / 2, cy = image.height / 2;
  const dx = x - cx, dy = y - cy;
  return {
    x: image.x + cx + dx * Math.cos(radians) - dy * Math.sin(radians),
    y: image.y + cy + dx * Math.sin(radians) + dy * Math.cos(radians),
  };
}

export function croquiSelectionBox(page, image) {
  const visible = visibleBounds(page, image);
  if (!visible) return null;
  const left = Math.max(0, visible.left - padding), right = Math.min(image.width, visible.right + padding);
  const top = Math.max(0, visible.top - padding), bottom = Math.min(image.height, visible.bottom + padding);
  const center = rotatePoint(image, (left + right) / 2, (top + bottom) / 2);
  const width = right - left, height = bottom - top;
  return { x: center.x - width / 2, y: center.y - height / 2, width, height };
}

export function resizeCroquiSelection(page, image, dx, dy) {
  const visible = visibleBounds(page, image);
  if (!visible) return null;
  const w = visible.right - visible.left, h = visible.bottom - visible.top;
  const previousAnchor = rotatePoint(image, visible.left, visible.top);
  let width, height;
  if (image.keepRatio) {
    const factor = 1 + (dx * w + dy * h) / (w * w + h * h);
    const bounded = clamp(factor, Math.max(1 / image.width, 1 / image.height),
      Math.min(1524 / image.width, 857.25 / image.height));
    width = image.width * bounded;
    height = image.height * bounded;
  } else {
    width = clamp(image.width * (1 + dx / w), 1, 1524);
    height = clamp(image.height * (1 + dy / h), 1, 857.25);
  }
  const resized = { ...image, width, height };
  const next = visibleBounds(page, resized);
  if (!next) return { x: image.x, y: image.y, width: image.width, height: image.height };
  const anchor = rotatePoint(resized, next.left, next.top);
  return {
    width, height,
    x: clamp(image.x + previousAnchor.x - anchor.x, -1016, 1524),
    y: clamp(image.y + previousAnchor.y - anchor.y, -572, 857.25),
  };
}
