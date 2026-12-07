import {isExample4} from './model-family.mjs';
import files from './biotype-croquis-assets.json' with { type: 'json' };
import previousFiles from './biotype-assets.json' with { type: 'json' };
import {BIOTYPE_DIAGRAM_ID, withBiotypeDiagram} from './biotype-diagram.mjs';

export const BIOTYPE_PAGE = 31;
const layerId = 'guia-p31-i001';
const emptyName = 'Ilustração padrão — biotipo a confirmar';
const catalog = [
  ['ampulheta', 'Ampulheta (X)', ['ampulheta', 'x', 'ampulheta x', 'ampulheta ou x']],
  ['triangulo', 'Triângulo (A)', ['triangulo', 'triangular', 'a', 'triangulo a', 'triangulo ou a']],
  ['triangulo_invertido', 'Triângulo invertido (Y)', ['triangulo invertido', 'y', 'triangulo invertido y', 'triangulo invertido ou y']],
  ['retangulo', 'Retângulo (H)', ['retangulo', 'retangular', 'h', 'retangulo h', 'retangulo ou h']],
  ['oval', 'Oval (O)', ['oval', 'o', 'oval o']],
  ['magro', 'Magro (I)', ['magro', 'magro i', 'magro ou i', 'i']],
  ['equilibrado', 'Equilibrado', ['equilibrado', 'ideal', 'ideal equilibrado']],
].map(([key, label, aliases]) => ({
  key, label, aliases, filename: files[String(key)], previousFilename: previousFiles[String(key)],
  url: './biotipo/croquis-editoriais/' + key + '.png',
}));
const knownFiles = new Set(catalog.flatMap(type => [type.filename, type.previousFilename]));

export function biotypeFromFicha(session) {
  const raw = session?.avaliacao?.medidas?.biotipo_confirmado;
  if (typeof raw !== 'string' || !raw.trim()) return { state: 'pending', type: null };
  const normalized = raw.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();
  const type = catalog.find(item => item.aliases.includes(normalized)) ?? null;
  return { state: type ? 'selected' : 'unrecognized', type };
}

export function biotypeLayer(project) {
  if (!isExample4(project) || project.pages.length !== 69) return null;
  const page = project.pages[BIOTYPE_PAGE - 1];
  return page.images.find(layer => layer.id === layerId && layer.slot?.role === 'material_padrao') ?? null;
}

export function biotypePreview(project, session) {
  const layer = biotypeLayer(project);
  if (!layer) return null;
  const { type, state } = biotypeFromFicha(session);
  if (layer.locked || ['unused', 'excluded'].includes(layer.slot.state) ||
      (layer.asset !== 'original' && (!knownFiles.has(layer.asset) || !layer.visible))) {
    return { state: 'manual', type, page: null, urls: null, needsSave: false };
  }

  const preferred = type?.filename ?? 'original';
  const asset = type?.previousFilename === layer.asset ? layer.asset : preferred;
  const changedAsset = asset !== layer.asset;
  const name = type
    ? changedAsset ? 'Ilustração padrão — biotipo ' + type.label : layer.name
    : emptyName;
  const selected = { ...layer, name, asset, visible: Boolean(type),
    slot: { ...layer.slot, state: type ? 'filled' : 'empty' } };
  const currentPage = project.pages[BIOTYPE_PAGE - 1];
  const withImage = { ...currentPage, images: currentPage.images.map(image => image.id === layerId ? selected : image) };
  const page = withBiotypeDiagram(withImage, selected, type, changedAsset && asset === type?.filename);
  return {
    state, type, page,
    urls: type && changedAsset ? { [type.filename]: type.url } : null,
    canAddDiagram: !!type && !changedAsset && asset === type.filename && !currentPage.layers.includes(BIOTYPE_DIAGRAM_ID),
    needsSave: changedAsset || selected.visible !== layer.visible || selected.slot.state !== layer.slot.state || page.graphics !== currentPage.graphics,
  };
}

export function addBiotypeDiagram(project, session) {
  const preview = biotypePreview(project, session);
  if (!preview?.canAddDiagram) return project;
  const page = project.pages[BIOTYPE_PAGE - 1];
  const diagram = withBiotypeDiagram(page, biotypeLayer(project), preview.type, true);
  return { ...project, pages: project.pages.map(item => item === page ? diagram : item) };
}

export async function materializeBiotype(project, session, upload, readAsset = fetch) {
  const preview = biotypePreview(project, session);
  if (!preview?.page) return project;
  if (preview.type && preview.urls) {
    const response = await readAsset(preview.type.url);
    if (!response.ok) throw Error('A ilustração do biotipo está indisponível. O rascunho foi preservado.');
    const asset = await upload(await response.blob());
    if (asset.filename !== preview.type.filename) {
      throw Error('A ilustração do biotipo não corresponde ao catálogo. O rascunho foi preservado.');
    }
  }
  return { ...project, pages: project.pages.map(page => page.number === BIOTYPE_PAGE ? preview.page : page) };
}
