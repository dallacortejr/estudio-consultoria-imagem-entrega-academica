import {isExample4,standard106} from './model-family.mjs';
export const FIRST_LOOK = 48;
export const LAST_LOOK = 54;
export const looksByTone = number => number >= FIRST_LOOK && number <= LAST_LOOK;
const paletteId = /^[a-f0-9]{64}\.png$/;
const hex = /^#[0-9A-F]{6}$/;
const object = value => value && typeof value==='object' && !Array.isArray(value);
const keys = value => Object.keys(value).sort().join();

export function validateLookSeries(project, series) {
  if (!isExample4(project) || project.pages.length!==69 ||
    !object(series) || keys(series)!=='palette,selected,tones' || !paletteId.test(series.palette) ||
    !Array.isArray(series.tones) || series.tones.length!==7 ||
    series.tones.some(t=>!object(t)||keys(t)!=='hex,name'||typeof t.hex!=='string'||!hex.test(t.hex)||
      typeof t.name!=='string'||!t.name.trim()||t.name.length>40) ||
    !Array.isArray(series.selected) || series.selected.some((n,i)=>!Number.isInteger(n)||n<0||n>=7||i>0&&n<=series.selected[i-1])) {
    throw Error('Seleção de cores para os looks inválida.');
  }
  return structuredClone(series);
}

export function visiblePages(project) {
  const selected = project.look_series?.selected;
  return selected ? project.pages.filter(page=>!looksByTone(page.number)||selected.includes(page.number-FIRST_LOOK)) : project.pages;
}

export function seriesTitle(project, page, ordinal=page.number) {
  const tone = looksByTone(page.number) && project.look_series?.tones[page.number-FIRST_LOOK];
  if (tone) return 'Looks em '+tone.name;
  return project.look_series && /^Página \d+$/.test(page.title) ? 'Página '+String(ordinal).padStart(2,'0') : page.title;
}

export function looksTitleField(project, page, field) {
  return !!project.look_series && looksByTone(page.number) && field.id===`guia-p${page.number}-t001`;
}

export function toggleLookTone(project, index, checked) {
  const selected = new Set(project.look_series.selected);
  if (checked) selected.add(index);
  else selected.delete(index);
  return {...project,look_series:{...project.look_series,selected:[...selected].sort((a,b)=>a-b)}};
}

export function prepareLookSeries(project, spec) {
  if (project.look_series?.palette===spec.palette) return project;
  const series = validateLookSeries(project,{...spec,selected:[0,1,2,3,4,5,6]});
  const next = structuredClone(project);
  next.look_series = series;
  next.color_pages ??= {};
  for (const [i,tone] of series.tones.entries()) {
    const number = FIRST_LOOK+i;
    const page = next.pages[number-1], prefix = `guia-p${number}-`;
    const field = page.fields.find(item=>item.id===prefix+'t001');
    const band = page.graphics.find(item=>item.id===prefix+'v001'&&item.standardBand);
    const ids = [1,2,3].map(n=>prefix+`i00${n}`);
    const frames = ids.map(id=>page.images.find(item=>item.id===id));
    if (!field || !band || frames.some(frame=>!frame||frame.slot?.role!=='referencia_sugerida')) {
      throw Error('A composição por cor é incompatível com este dossiê.');
    }
    if (next.visual_model.id === standard106) {
      field.content = {type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Looks em '+tone.name}]}]};
      for (const [index,frame] of frames.entries()) frame.name = 'Looks em '+tone.name+' · exemplo '+(index+1);
      if (next.integration) next.integration.bindings = next.integration.bindings.filter(b=>b.field_id!==field.id);
      delete next.color_pages['looks_'+number];
      continue;
    }
    Object.assign(field,{
      x:64,y:14,width:392,height:24,fontFamily:'Montserrat',originalFont:'Montserrat-Regular',
      align:'center',fontSize:48,bold:false,italic:false,lineHeight:1.12,color:'#F7F4FC',category:'padrao_consultora',
      content:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Looks em '+tone.name}]}]},
    });
    Object.assign(band,{asset:'shape',kind:'rect',fill:'#737373',x:60,y:-4,width:400,height:54,locked:true,visible:true,
      name:'Faixa do título · looks por cor'});
    for (const [index,frame] of frames.entries()) {
      Object.assign(frame,{asset:'original',visible:false,locked:false,x:50+index*142,width:136,
        height:241,y:34,fit:'cover',zoom:1,panX:0,panY:0,rotation:0,opacity:1,
        name:`Looks em ${tone.name} · exemplo ${index+1}`});
      frame.slot.state = 'empty';
    }
    const removed = page.images.filter(frame=>!frame.sourceId).map(frame=>frame.id);
    page.images = page.images.filter(frame=>frame.sourceId);
    page.layers = [...page.layers.filter(id=>!removed.includes(id)&&!ids.includes(id)&&id!==band.id),...ids,band.id];
    if (next.integration) next.integration.bindings = next.integration.bindings.filter(b=>b.field_id!==field.id);
    delete next.color_pages['looks_'+number];
  }
  return next;
}
