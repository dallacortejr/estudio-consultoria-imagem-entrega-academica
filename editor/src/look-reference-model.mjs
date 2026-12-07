import {isExample4} from './model-family.mjs';
import {contentHasText} from './attendance-model.mjs';
import {colorPageText,HEX} from './color-reference-model.mjs';
import {ASSET} from './image-model.mjs';
import {FIRST_LOOK,looksByTone} from './look-series.mjs';

export const LOOK_PAGE = 41;
export const OPENING_PAGE = 47;
export const OPENING_FRAMES = {
  'guia-p47-iu-esquerda':{label:'Esquerda',detail:'Corpo inteiro, de preferência caminhando ou com as mãos nos bolsos.'},
  'guia-p47-iu-centro':{label:'Centro',detail:'Look expressivo com o rosto visível.'},
  'guia-p47-iu-direita':{label:'Direita',detail:'Casaco ou sobreposição em destaque, com recorte abaixo do queixo e acima dos joelhos.'},
};
export const HARMONY_LABELS = {43:'Monocromática',44:'Análogas',45:'Complementar',46:'Tríade'};
export const lookSlots = page => page===OPENING_PAGE ? Object.keys(OPENING_FRAMES) : [1,2,3].map(index=>`guia-p${page}-i00${index}`);
export const LOOK_SLOTS = lookSlots(LOOK_PAGE);
export const lookRecord = page => page===LOOK_PAGE ? 'looks' : 'looks_'+page;
const titleId = page => `guia-p${page}-t002`;
const noteId = page => `guia-p${page}-t003`;
const ROLES = ['unused','excluded'];
const SWATCHES = {43:4,44:3,45:2,46:3};
export const MAX_LOOK_NOTE = 180;

export function lookPage(project, number=LOOK_PAGE) {
  if (!isExample4(project) || project.pages.length !== 69 ||
      number!==LOOK_PAGE&&number!==OPENING_PAGE&&!looksByTone(number)&&!Object.hasOwn(HARMONY_LABELS,number)) return null;
  const page = project.pages[number-1];
  if (looksByTone(number)) return !page.locked && project.look_series?.selected.includes(number-FIRST_LOOK) ? page : null;
  if (number===OPENING_PAGE) return !page.locked && page.images.some(frame=>Object.hasOwn(OPENING_FRAMES,frame.id)) ? page : null;
  const hasWheel = number===LOOK_PAGE || page.graphics?.some(layer=>layer.id===`guia-p${number}-v001` &&
    layer.slot?.state==='filled' && layer.asset!=='original');
  return !page.locked && hasWheel && [titleId(number),noteId(number)].every(id=>page.fields.some(field=>field.id===id))
    ? page : null;
}

export function lookFrames(page) {
  const slots = lookSlots(page.number);
  return page.images.filter(image=>slots.includes(image.id) && (image.id===image.sourceId || (page.number===OPENING_PAGE && image.sourceId===null)) &&
    !image.locked && image.slot?.role==='referencia_sugerida' && !ROLES.includes(image.slot.state));
}

export function lookNote(page) {
  return colorPageText(page,noteId(page.number));
}

export function lookReviewed(project,image,plan) {
  const saved = project.color_pages?.[lookRecord(plan.page??LOOK_PAGE)];
  return Boolean(saved?.criteria===plan.key && saved?.images?.[image.id]===image.asset);
}

function writeText(field,text) {
  field.content = {type:'doc',content:[{type:'paragraph',content:[{type:'text',text}]}]};
}

export function composeLooks(project,plan,note,assets) {
  const number = plan.page??LOOK_PAGE;
  const orientation = number===LOOK_PAGE;
  const opening = number===OPENING_PAGE;
  const series = looksByTone(number);
  const single = opening || series;
  const current = lookPage(project,number);
  const permitted = current && new Set(lookFrames(current).map(frame=>frame.id));
  const text = note.trim();
  if (!current || !ASSET.test(plan.palette) || orientation && (!text || text.length>MAX_LOOK_NOTE) ||
    single && Object.keys(assets).length!==1 ||
    series && (project.look_series?.palette!==plan.palette || plan.colors?.[0]!==project.look_series.tones[number-FIRST_LOOK].hex) ||
    !orientation && !single && (plan.pending || !Array.isArray(plan.colors) || plan.colors.length !== (number===46?3:2) ||
      plan.colors.some(color=>!HEX.test(color))) ||
    Object.entries(assets).some(([slot,asset])=>!permitted.has(slot) || !ASSET.test(String(asset)))) {
    throw Error('Confira a orientação e os looks selecionados.');
  }
  const next = structuredClone(project);
  const page = lookPage(next,number);
  if (orientation) {
    const title = page.fields.find(field=>field.id===titleId(number));
    if (!contentHasText(title.content)) {
      title.category = 'padrao_consultora';
      writeText(title,'CORES PARA ABUSAR');
    }
    writeText(page.fields.find(field=>field.id===noteId(number)),text);
    if (next.integration) next.integration.bindings = next.integration.bindings.filter(item=>item.field_id!==noteId(number));
  } else if (!single) {
    for (let index=0;index<SWATCHES[number];index++) {
      const layer = page.graphics.find(item=>item.id===`guia-p${number}-v${String(13+index).padStart(3,'0')}`);
      if (!layer || layer.asset!=='shape') continue;
      const color = plan.colors[index];
      if (color) layer.fill = color;
      layer.visible = Boolean(color);
      layer.slot.state = color?'filled':'unused';
    }
  }
  for (const frame of lookFrames(page)) {
    if (!Object.hasOwn(assets,frame.id)) continue;
    if (opening || frame.asset==='original') Object.assign(frame,{fit:'cover',zoom:1,panX:0,panY:0});
    Object.assign(frame,{asset:assets[frame.id],visible:true});
    frame.slot.state = 'filled';
  }
  next.color_pages ??= {};
  const key = lookRecord(number);
  const previous = next.color_pages[key];
  next.color_pages[key] = {
    palette:plan.palette,criteria:plan.key,
    images:{...(previous?.criteria===plan.key ? previous.images : {}),...assets},
  };
  return next;
}

export function restoreOpeningPhoto(project,slot,asset) {
  const page = lookPage(project,OPENING_PAGE);
  if (!page || !ASSET.test(asset) || !lookFrames(page).some(image=>image.id===slot)) {
    throw Error('A foto original da abertura está indisponível.');
  }
  const next = structuredClone(project);
  const frame = next.pages[OPENING_PAGE-1].images.find(image=>image.id===slot);
  Object.assign(frame,{asset,visible:true,fit:'cover',zoom:1,panX:0,panY:0});
  frame.slot.state = 'filled';
  const previous = next.color_pages?.looks_47;
  if (previous) {
    delete previous.images[slot];
    if (!Object.keys(previous.images).length) delete next.color_pages.looks_47;
  }
  return next;
}
