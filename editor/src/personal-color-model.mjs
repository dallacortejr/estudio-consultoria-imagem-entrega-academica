import {isExample4,standard106} from './model-family.mjs';
import {contentHasText} from './attendance-model.mjs';
import {ASSET} from './image-model.mjs';

export const COLOR_PAGE = 36;
const CHART = 'guia-p36-i001';
const CAPTION = 'guia-p36-t004';
const SCENE = 'guia-p36-iupaisagem';
const width = 84;
const frame = {y:105, width, height:width*780/480};
const captionText = name => 'Sua cartela é: ' + name;
const chartLabel = 'Cartela padrão — ';
const colorKey = name => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/\s+/g, '-');

export function personalColorPage(project) {
  if (!isExample4(project) || project.pages.length !== 69) return null;
  const page = project.pages[COLOR_PAGE - 1];
  const chart = page.images.find(item => item.id === CHART && item.slot?.role === 'material_padrao');
  const caption = page.fields.find(item => item.id === CAPTION);
  return !page.locked && chart && caption ? {
    chart, caption, landscape:page.images.find(item => item.id === SCENE),
    catalogId:chart.name?.startsWith(chartLabel) ? colorKey(chart.name.slice(chartLabel.length)) : null,
    empty:chart.asset === 'original' && chart.slot.state === 'empty' && !contentHasText(caption.content),
  } : null;
}

export function shouldApplyPersonalColor(page, palette) {
  if (!page || !palette || page.chart.locked || ['unused', 'excluded'].includes(page.chart.slot.state)) return false;
  return page.empty || Boolean(page.catalogId && page.catalogId !== palette.id);
}

export function placePersonalColor(project, palette) {
  const current = personalColorPage(project);
  if (!current || current.chart.locked || !ASSET.test(palette.asset) || current.chart.slot.state === 'excluded') {
    throw Error('A moldura da cartela está indisponível.');
  }
  const next = structuredClone(project);
  const {chart, caption} = personalColorPage(next);
  if (next.visual_model.id !== standard106 && chart.asset === 'original') {
    Object.assign(chart, frame, {x:401, fit:'contain', zoom:1, panX:0, panY:0});
    Object.assign(caption, {x:317, y:77, width:168, height:23});
  }
  Object.assign(chart, {asset:palette.asset, visible:true, name:chartLabel + palette.name});
  chart.slot.state = 'filled';
  const lines = next.visual_model.id === standard106 ? ['Sua cartela é:', palette.name.toLocaleUpperCase('pt-BR')] : [captionText(palette.name)];
  caption.content = {type:'doc', content:lines.map(text=>({type:'paragraph', content:[{type:'text', text}]}))};
  if (next.integration) {
    next.integration.bindings = next.integration.bindings.filter(item => item.field_id !== CAPTION);
  }
  return next;
}

export function placeColorLandscape(project, asset) {
  const current = personalColorPage(project);
  if (!current || !ASSET.test(asset) || current.landscape?.locked) throw Error('A camada da paisagem está indisponível.');
  const next = structuredClone(project);
  const page = next.pages[COLOR_PAGE-1];
  const {landscape, chart} = personalColorPage(next);
  if (landscape) {
    Object.assign(landscape, {asset, visible:true});
    landscape.slot.state = 'filled';
  } else {
    page.images.push({
      id:SCENE, sourceId:null, asset, name:'Paisagem ilustrativa da cartela', visible:true, locked:false,
      x:chart.x-chart.width, y:chart.y, width:chart.width, height:chart.height,
      fit:'contain', zoom:1, panX:0, panY:0, keepRatio:true, order:2, opacity:1, rotation:0,
      slot:{role:'referencia_sugerida', kind:'image', scope:'same_account', state:'filled', required:false},
    });
    page.layers.push(SCENE);
  }
  return next;
}
