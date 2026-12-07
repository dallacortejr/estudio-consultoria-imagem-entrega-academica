import {isExample4} from './model-family.mjs';
import {contentHasText} from './attendance-model.mjs';

export const COLOR_REFERENCE_PAGES = [38,39,40];
export const PAIR_LABELS = ['Neutro claro com colorido claro','Matizes vizinhas','Monocromático'];
export const CLEAR_SUMMER_REFERENCE = ['#BFC1CC','#88A5CD','#759BA3','#8881A5','#FF94D5','#CB75A7'];
export const HEX = /^#[0-9a-f]{6}$/i;
export const MAX_CAUTION_NOTE = 230;
const ASSET = /^[a-f0-9]{64}\.png$/;
const CAUTION_ID = 'guia-p40-t003';
const ORIENTATION_ID = 'guia-p38-uorientacao';
const OBSERVATION_FIELDS = ['temperatura','intensidade','profundidade','contraste_observado'];
const STANDARD_FIELDS = {38:['t002','t003'],39:['t002','t003','t004','t005'],40:['t002']};
const paragraph = text => ({type:'doc',content:[{type:'paragraph',...(text?{content:[{type:'text',text}]}:{})}]});

export function colorReferencePage(project, page) {
  return isExample4(project) && project.pages.length === 69 &&
    COLOR_REFERENCE_PAGES.includes(page) && !project.pages[page-1]?.locked ? project.pages[page-1] : null;
}

function standardField(page, field) {
  return STANDARD_FIELDS[page.number].some(suffix => field.id === `guia-p${page.number}-${suffix}`);
}

export function fixedColorField(page, field) {
  return page.number === 38 && field?.category === 'padrao_consultora' && standardField(page,field);
}

export function fixedColorLayer(layer) {
  return layer?.colorUniversal === true && /^guia-p38-v0(?:0[1-9]|1[0-7])$/.test(layer.id);
}

function emptyLayer(layer) {
  return !layer.locked && layer.id === layer.sourceId && layer.asset === 'original' && layer.slot?.state === 'empty';
}

export function needsColorDefaults(page) {
  return page.fields.some(field => standardField(page,field) && !contentHasText(field.content))
    || page.graphics.some(item => emptyLayer(item) && (page.number === 38 || item.slot.role === 'material_padrao'));
}

export function mergeColorDefaults(project, approved) {
  const next = structuredClone(project);
  for (const number of COLOR_REFERENCE_PAGES) {
    const page = colorReferencePage(next,number);
    const base = approved.pages[number-1];
    if (!page || !base) continue;
    for (const field of page.fields) {
      if (!standardField(page,field) || contentHasText(field.content)) continue;
      const source = base.fields.find(item => item.id === field.id && item.category === 'padrao_consultora');
      if (source) Object.assign(field,{content:structuredClone(source.content),category:source.category});
    }
    for (const layer of page.graphics.filter(emptyLayer)) {
      const source = base.graphics.find(item => item.id === layer.id);
      if (!source) continue;
      if (number === 38 && fixedColorLayer(source)) {
        Object.assign(layer,structuredClone(source));
      } else if (number !== 38 && source.slot?.role === 'referencia_sugerida') {
        layer.name = source.name;
        layer.slot.role = source.slot.role;
      }
    }
  }
  return next;
}

function dimensions(/** @type {string} */ color) {
  const [r,g,b] = color.slice(1).match(/../g).map(channel => Number.parseInt(channel,16)/255);
  const max = Math.max(r,g,b), min = Math.min(r,g,b);
  const chroma = max-min;
  const segment = !chroma ? 0 : max===r ? (g-b)/chroma : max===g ? 2+(b-r)/chroma : 4+(r-g)/chroma;
  return {color,hue:(60*segment+360)%360,light:(max+min)/2,chroma};
}

export function suggestColorPairs(samples) {
  const candidates = [...new Set(samples.filter(color=>HEX.test(color)).map(color=>color.toUpperCase()))].map(dimensions);
  const byChroma = (a,b) => a.chroma-b.chroma || b.light-a.light;
  const neutral = candidates.filter(c=>c.light>=.67 && c.chroma<=.13).sort(byChroma)[0];
  const colored = candidates.filter(c=>c.light>=.60 && c.chroma>.13).sort(byChroma)[0];
  const chromatic = candidates.filter(c=>c.chroma>=.12);
  const pairs = chromatic.flatMap((a,i)=>chromatic.slice(i+1).map(b=>{
    const distance = Math.abs(a.hue-b.hue);
    return {colors:[a.color,b.color],gap:Math.min(distance,360-distance),
      difference:Math.max(Math.abs(a.light-b.light),Math.abs(a.chroma-b.chroma))};
  })).sort((a,b)=>a.gap-b.gap || b.difference-a.difference);
  return [
    neutral && colored ? [neutral.color,colored.color] : ['',''],
    pairs.find(pair=>pair.gap>12 && pair.gap<=55)?.colors ?? ['',''],
    pairs.find(pair=>pair.gap<=12 && pair.difference>=.10)?.colors ?? ['',''],
  ];
}

export function colorObservations(session) {
  const ficha = session?.avaliacao?.teste_coloracao;
  return OBSERVATION_FIELDS.map(field=>String(ficha?.[field] ?? '').trim().replace(/\s+/g,' ').slice(0,160));
}

const plain = value => value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[-–]/g,' ');

export function suggestCautionText(observations) {
  const [temperature,intensity,depth,contrast] = observations.map(plain);
  const traits = [
    /^(neutr[ao] )?fri[ao]$/.test(temperature) ? 'muito quentes' : /^(neutr[ao] )?quente$/.test(temperature) ? 'muito frios' : '',
    /^(suave|baixa|baixo)$/.test(intensity) ? 'muito intensos' : /^(intens[ao]|brilhante|alta|alto)$/.test(intensity) ? 'muito apagados' : '',
    /^clar[ao]$/.test(depth) ? 'muito escuros' : /^escur[ao]$/.test(depth) ? 'muito claros' : '',
  ].filter(Boolean);
  const recordedContrast = /^(baixo|medio|alto)( (claro|escuro))?$/.test(contrast)
    ? ' Contraste observado: '+observations[3].toLowerCase()+'.' : '';
  if (!traits.length) return recordedContrast.trim();
  const terms = new Intl.ListFormat('pt-BR').format(traits);
  return 'Perto do rosto, avalie tons '+terms+' com cautela.'+recordedContrast+
    ' Para adaptá-los, experimente um acessório da sua cartela próximo ao rosto.';
}

export function colorAdviceStatus(project, kind, palette, observations) {
  const saved = project.color_pages?.[kind];
  if (!saved) return 'new';
  return palette?.asset === saved.palette &&
    (kind !== 'cautions' || saved.observations.every((value,i)=>value===observations[i])) ? 'current' : 'review';
}

function swatches(page) {
  const count = page.number === 39 ? 6 : 8;
  return Array.from({length:count},(_,i)=>page.graphics.find(layer=>
    layer.id === `guia-p${page.number}-v${String(i+1).padStart(3,'0')}` && layer.sourceId === layer.id));
}

export function savedColorSamples(page) {
  return swatches(page).map(layer=>layer?.asset==='shape' && layer.visible && layer.slot?.state==='filled'
    && HEX.test(layer.fill) ? layer.fill : '');
}

export function colorPageText(page, id=CAUTION_ID) {
  const field = page.fields.find(item=>item.id===id);
  return field?.content.content?.map(item=>(item.content ?? []).map(node=>node.text ?? '\n').join(''))
    .join('\n') ?? '';
}

export function setColorOrientation(project, value) {
  const next = structuredClone(project);
  const page = colorReferencePage(next,38);
  if (!page) throw Error('Página de cores universais indisponível.');
  const text = value.trim();
  const existing = page.fields.find(field=>field.id===ORIENTATION_ID);
  if (!text) {
    page.fields = page.fields.filter(field=>field.id!==ORIENTATION_ID);
  } else if (existing) {
    existing.content = paragraph(text);
  } else {
    page.fields.push({id:ORIENTATION_ID,x:92.49,y:248,width:346.63,height:21,fontFamily:'Arial',
      fontSize:22,lineHeight:1.2,color:'#2f2f2f',bold:false,italic:true,align:'center',
      role:'orientação individual',category:'personalizado_atendimento',originalFont:'',warnings:[],content:paragraph(text)});
  }
  return next;
}

export function colorOrientation(page) {return colorPageText(page,ORIENTATION_ID);}

export function confirmColorAdvice(project, pageNumber, palette, values, options={text:'',observations:[]}) {
  const next = structuredClone(project);
  const page = colorReferencePage(next,pageNumber);
  const length = pageNumber === 39 ? 6 : 8;
  if (!page || ![39,40].includes(pageNumber) || !ASSET.test(palette?.asset)
      || values.length!==length || values.some(v=>v && !HEX.test(v))) throw Error('Confira a cartela e os códigos HEX.');
  const colors = values.map(v=>v.toUpperCase());
  if (pageNumber === 39) {
    if (!colors.some(Boolean)) throw Error('Escolha pelo menos uma combinação.');
    for (let i=0;i<colors.length;i+=2) {
      const [a,b]=colors.slice(i,i+2);
      if (Boolean(a)!==Boolean(b) || a && a===b) throw Error('Cada par preenchido precisa de dois tons diferentes.');
    }
  } else {
    const target = page.fields.find(field=>field.id===CAUTION_ID);
    const note = options.text.trim();
    if (!target || !note || note.length > MAX_CAUTION_NOTE || options.observations.length!==4)
      throw Error('Confira a justificativa antes de confirmar.');
    target.content = paragraph(note);
    if (next.integration) next.integration.bindings = next.integration.bindings.filter(item=>item.field_id!==CAUTION_ID);
  }
  swatches(page).forEach((layer,i)=>{
    const color = colors[i];
    if (!layer?.slot || layer.locked || ['unused','excluded'].includes(layer.slot.state)) {
      if (color) throw Error('Uma das amostras selecionadas está bloqueada ou indisponível.');
      return;
    }
    if (color) {
      Object.assign(layer,{asset:'shape',visible:true,kind:'ellipse',fill:color,stroke:'none'});
      layer.slot.state='filled';
    } else if (layer.asset==='shape') {
      Object.assign(layer,{asset:'original',visible:false});
      layer.slot.state='empty';
    }
  });
  next.color_pages = {...next.color_pages};
  if (pageNumber===39) next.color_pages.combinations = {palette:palette.asset};
  else next.color_pages.cautions = {palette:palette.asset,observations:[...options.observations]};
  return next;
}

export function validateColorPages(project, input) {
  if (!colorReferencePage(project,39) || !input || typeof input!=='object' || Array.isArray(input))
    throw Error('Referências de coloração incompatíveis.');
  for (const [kind,record] of Object.entries(input)) {
    if (kind==='looks'||/^looks_(?:4[3-9]|5[0-4])$/.test(kind)) {
      const page = kind==='looks'?41:Number(kind.slice(6));
      const slot = page===47 ? /^guia-p47-iu-(?:esquerda|centro|direita)$/ : new RegExp(`^guia-p${page}-i00[1-3]$`);
      if (!record || !ASSET.test(record.palette) || !/^[a-f0-9]{64}$/.test(record.criteria) ||
        Object.keys(record).sort().join()!=='criteria,images,palette' || !record.images ||
        typeof record.images!=='object' || Array.isArray(record.images) || Object.entries(record.images).some(([id,asset])=>
          !slot.test(id)||typeof asset!=='string'||!ASSET.test(asset))) throw Error('Referências de looks inválidas.');
      continue;
    }
    if (!record || !ASSET.test(record.palette) || !['combinations','cautions'].includes(kind) ||
      Object.keys(record).sort().join() !== (kind==='cautions'?'observations,palette':'palette') ||
      kind==='cautions' && (!Array.isArray(record.observations) || record.observations.length!==4
        || record.observations.some(value=>typeof value!=='string'||value.length>160))) throw Error('Referências de coloração inválidas.');
  }
  return structuredClone(input);
}
