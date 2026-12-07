import {isExample4} from './model-family.mjs';
import {contentHasText} from './attendance-model.mjs';

export const MAKEUP_CHART_PAGE = 63;
const FRAME = 'guia-p63-i001';
const TITLE = 'guia-p63-t002';
const ASSET = /^[0-9a-f]{64}\.png$/;

export function makeupChartPage(project) {
  if (!isExample4(project) || project.pages.length !== 69) return null;
  const page = project.pages[MAKEUP_CHART_PAGE - 1];
  const chart = page.images.find(item => item.id === FRAME && item.sourceId === FRAME);
  const title = page.fields.find(item => item.id === TITLE);
  return !page.locked && chart && title ? {chart, title} : null;
}

export function canPlaceMakeupChart({chart}) {
  return !chart.locked && !['unused', 'excluded'].includes(chart.slot?.state);
}

export function shouldSyncMakeupChart(page, palette) {
  if (!palette || !canPlaceMakeupChart(page)) return false;
  if (page.chart.makeupPalette) return page.chart.makeupPalette !== palette.id;
  return page.chart.slot?.state === 'empty' && (Boolean(palette.asset) || !contentHasText(page.title.content));
}

export function placeMakeupChart(project, palette) {
  const page = makeupChartPage(project);
  if (!page || !canPlaceMakeupChart(page) || (palette.asset && !ASSET.test(palette.asset))) {
    throw Error('A moldura do quadro de maquiagem está indisponível.');
  }
  const next = structuredClone(project);
  const {chart, title} = makeupChartPage(next);
  if (!contentHasText(title.content)) {
    Object.assign(title, {x:55, y:30, width:405, height:46, fontFamily:'Montserrat', fontSize:44, bold:true});
  }
  title.content = {
    type:'doc',
    content:['MAQUIAGEM PARA', palette.name.toLocaleUpperCase('pt-BR')].map(text => ({
      type:'paragraph', content:[{type:'text', text}],
    })),
  };
  if (palette.asset) {
    if (chart.asset === 'original') Object.assign(chart, {x:260, y:87, width:248, height:167.4});
    Object.assign(chart, {
      asset:palette.asset, visible:true, makeupPalette:palette.id, fit:'contain', zoom:1, panX:0, panY:0,
    });
  } else {
    Object.assign(chart, {asset:'original', visible:false});
    delete chart.makeupPalette;
  }
  if (chart.slot) chart.slot.state = palette.asset ? 'filled' : 'empty';
  if (next.integration) {
    next.integration.bindings = next.integration.bindings.filter(item => item.field_id !== TITLE);
  }
  return next;
}
