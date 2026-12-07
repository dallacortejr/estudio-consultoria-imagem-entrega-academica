export const BIOTYPE_DIAGRAM_ID = 'guia-p31-vu-destaque-biotipo';

// Os sete símbolos usam a área de 156 × 194 do X aprovado, com o mesmo eixo.
const profiles = {
  ampulheta: [[0, 0], [156, 0], [103, 97], [156, 194], [0, 194], [53, 97]],
  triangulo: [[32, 0], [124, 0], [156, 194], [0, 194]],
  triangulo_invertido: [[0, 0], [156, 0], [124, 194], [32, 194]],
  retangulo: [[0, 0], [156, 0], [156, 194], [0, 194]],
  oval: null,
  magro: [[31, 0], [125, 0], [125, 194], [31, 194]],
  equilibrado: [[0, 0], [156, 0], [141, 97], [156, 194], [0, 194], [15, 97]],
};

export function isBiotypeVector(key) {
  return typeof key === 'string' && Object.hasOwn(profiles, key);
}

export function biotypeVectorMarkup(key, x, y, w, h, style, rounded = false) {
  if (key === 'ampulheta' && rounded) {
    const point = (u, v) => `${x + w * u / 156} ${y + h * v / 194}`;
    const path = [
      `M ${point(0, 0)} L ${point(156, 0)}`,
      `C ${point(147, 38)} ${point(105, 68)} ${point(105, 97)}`,
      `C ${point(105, 126)} ${point(145, 157)} ${point(156, 194)} L ${point(0, 194)}`,
      `C ${point(11, 157)} ${point(51, 126)} ${point(51, 97)}`,
      `C ${point(51, 68)} ${point(9, 38)} ${point(0, 0)} Z`,
    ].join(' ');
    return `<path d="${path}" ${style}/>`;
  }
  const profile = profiles[key];
  if (profile === null) return `<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}" ${style}/>`;
  const points = profile.map(([u, v]) => `${x + w * u / 156},${y + h * v / 194}`).join(' ');
  return `<polygon points="${points}" ${style}/>`;
}

function geometry(image) {
  const fit = image.fit === 'cover' ? Math.max : Math.min;
  const scale = fit(image.width / 1184, image.height / 800) * image.zoom;
  const cx = (944 - 592) * scale + image.panX * image.width / 100;
  const cy = (271 - 400) * scale + image.panY * image.height / 100;
  const radians = image.rotation * Math.PI / 180;
  return {
    x: image.x + image.width / 2 + cx * Math.cos(radians) - cy * Math.sin(radians) - 78 * scale,
    y: image.y + image.height / 2 + cx * Math.sin(radians) + cy * Math.cos(radians) - 97 * scale,
    width: 156 * scale, height: 194 * scale, rotation: image.rotation,
  };
}

export function withBiotypeDiagram(page, image, type, insert = false) {
  const existing = page.graphics.find(item => item.id === BIOTYPE_DIAGRAM_ID);
  if (!existing && (!type || !insert)) return page;
  if (existing && (existing.asset !== 'shape' || !isBiotypeVector(existing.biotypeShape))) return page;
  if (!type) {
    return { ...page, graphics: page.graphics.filter(item => item !== existing),
      layers: page.layers.filter(id => id !== BIOTYPE_DIAGRAM_ID) };
  }

  const key = String(type.key);
  if (!isBiotypeVector(key) || existing?.biotypeShape === key) return page;
  const name = 'Destaque de biotipo — ' + type.label;
  if (existing) {
    return { ...page, graphics: page.graphics.map(item => item === existing ? { ...item, name, biotypeShape: key } : item) };
  }
  const overlay = {
    id: BIOTYPE_DIAGRAM_ID, sourceId: null, asset: 'shape', kind: 'rect', name, biotypeShape: key,
    ...geometry(image), visible: true, locked: false, opacity: .46, fit: 'contain',
    zoom: 1, panX: 0, panY: 0, keepRatio: true, stroke: 'none', fill: '#f392bd',
    strokeWidth: .7, dash: 'solid', line: [0, .5, 1, .5],
  };
  const layers = [...page.layers];
  layers.splice(layers.indexOf(image.id) + 1, 0, overlay.id);
  return { ...page, graphics: [...page.graphics, overlay], layers };
}
