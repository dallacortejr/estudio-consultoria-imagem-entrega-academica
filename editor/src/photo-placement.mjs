import {example4Family, isExample4} from './model-family.mjs';
// Keys are scoped to a model. “Lateral direita” in a slot name positions the
// layer on the page and does not describe the direction of the client's face.
const destinations = {
  'shared-layout-007': {
    frontal: ['p13-i001', 'p14-i002', 'p16-i001'],
    perfil: ['p14-i001'],
    rosto: ['p15-i001', 'p15-i002'],
    corpo: ['p26-i001', 'p26-i002', 'p27-i001', 'p27-i002', 'p28-i001', 'p29-i001'],
  },
  'shared-exemplo4-069': {
    frontal: ['p12-i001', 'p13-i002', 'p15-i001', 'p16-i001'],
    perfil: ['p13-i001'],
    rosto: ['p14-i001', 'p14-i002'],
    corpo: ['p27-i001', 'p27-i002', 'p28-i001', 'p28-i002', 'p29-i001', 'p30-i001'],
  },
};

// The unaltered file remains available for manual decisions on these pages.
const originalOnly = {
  'shared-layout-007': ['p11-i002', 'p32-i002'],
  'shared-exemplo4-069': ['p10-i002', 'p36-i002'],
};

export const photoLabels = {
  corpo: 'Corpo inteiro',
  rosto: 'Rosto aproximado',
  frontal: 'De frente',
  perfil: 'De perfil',
};

export function photoTargets(project) {
  const model = isExample4(project) ? example4Family : project.visual_model?.id;
  const mapping = destinations[model];
  const preserveOriginal = originalOnly[model] ?? [];
  return project.pages.flatMap(page => {
    if (page.locked) return [];
    return page.images.filter(image =>
      !image.locked && image.slot?.role === 'foto_cliente' &&
      !['unused', 'excluded'].includes(image.slot.state)
    ).map(image => ({
      id: image.id,
      page: page.number,
      label: `Pág. ${String(page.number).padStart(2, '0')} · ${page.title} · ${image.name}`,
      types: Object.keys(mapping ?? {}).filter(type => mapping[type].includes(image.id.slice(5))),
      requiresOriginal: preserveOriginal.includes(image.id.slice(5)),
      occupied: image.asset !== 'original',
    }));
  });
}

export function suggestTargets(targets, types) {
  return targets.filter(target => types.some(type => target.types.includes(type)))
    .sort((a, b) => Number(a.occupied) - Number(b.occupied));
}

// Placement is applied once, after uploads and the editor's snapshot check.
export function placePhotos(project, assignments) {
  const eligible = new Set(photoTargets(project).map(target => target.id));
  const bySlot = new Map();
  for (const { id, asset } of assignments) {
    if (!eligible.has(id) || bySlot.has(id)) throw Error('Confira os destinos das fotos novamente.');
    bySlot.set(id, asset);
  }
  const next = structuredClone(project);
  for (const page of next.pages) {
    for (const image of page.images) {
      if (!bySlot.has(image.id)) continue;
      const asset = bySlot.get(image.id);
      if (asset !== image.asset) delete image.fitting;
      Object.assign(image, { asset, visible: true, fit: 'contain', zoom: 1, panX: 0, panY: 0 });
      image.slot.state = 'filled';
    }
  }
  return next;
}

const visible = (point, threshold) => point && point.visibility >= threshold &&
  point.x > 0.01 && point.x < 0.99 && point.y > 0.01 && point.y < 0.99;

export function classifyFraming(faces, matrix, poses) {
  if (faces.length > 1 || poses.length > 1) return [];
  const pose = poses[0];
  if (pose && [0, 11, 12, 23, 24, 27, 28, 31, 32].every(index => visible(pose[index], .64))) {
    return ['corpo'];
  }
  const face = faces[0];
  if (!face?.length || !matrix) return [];
  const height = Math.max(...face.map(p => p.y)) - Math.min(...face.map(p => p.y));
  if (height < .18) return [];
  const yaw = Math.abs(Math.atan2(-matrix[2], Math.hypot(matrix[0], matrix[1])) * 180 / Math.PI);
  if (!Number.isFinite(yaw)) return [];
  if (yaw >= 38) return height >= .42 ? ['perfil', 'rosto'] : ['perfil'];
  if (yaw <= 20) return height >= .42 ? ['frontal', 'rosto'] : ['frontal'];
  return [];
}
