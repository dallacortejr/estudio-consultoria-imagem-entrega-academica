import { fixedJewelryBackground, JEWELRY_CORNER_RADIUS_MM } from './jewelry-model.mjs';
import {initialImage,slotMarkup,ASSET} from './image-model.mjs';
import {validateSlot} from './image-slots.mjs';
import {bandGeometry,bandMarkup,flatterBandTop} from './standard-band.mjs';
import {GLASSES_IDS,fittingLabels} from './glasses-model.mjs';
import {isBiotypeVector,biotypeVectorMarkup} from './biotype-diagram.mjs';
import {isMoodboardOutline} from './moodboard-model.mjs';
import {fixedColorLayer} from './color-reference-model.mjs';
export const U=72/25.4;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function presentation(name){return {name,visible:true,locked:false,rotation:0,opacity:1};}
export function initialGraphic(s){return {id:s.id,sourceId:s.id,asset:'original',kind:s.kind,x:s.x,y:s.y,width:s.width,height:s.height,...presentation(s.label),stroke:s.style.stroke,fill:s.style.fill,strokeWidth:s.style.strokeWidth,dash:s.style.dash,line:s.line||[0,0,1,1],fit:'contain',zoom:1,panX:0,panY:0,keepRatio:true};}
export function initialLayerImage(s,i=initialImage(s)){return {...i,sourceId:s.id,...presentation(s.label)};}
export function upgradeProject(p,m){if(p.source!==m.source||p.pages.length!==m.pages.length)throw Error('Referência incompatível.');if(p.version===3){validateLayerCatalog(p,m);return p;}const out=structuredClone(p);out.version=3;out.pages.forEach((pg,n)=>{const cat=m.pages[n];if(pg.locked){Object.assign(pg,{images:[],graphics:[],layers:[]});return;}pg.images=(pg.images||cat.images.filter(i=>!i.locked).map(initialImage)).map(i=>{const s=cat.images.find(s=>s.id===i.id);if(!s)throw Error('Imagem de referência desconhecida.');return initialLayerImage(s,i)});pg.graphics=cat.graphics.map(initialGraphic);pg.layers=[...(cat.layerOrder||[])];});return out;}
export function defaultLayers(pg,cat){return {images:cat.images.filter(s=>!s.locked).map(s=>initialLayerImage(s)),graphics:cat.graphics.map(initialGraphic),layers:[...(cat.layerOrder||[])]};}
const finite=(v,a,b)=>Number.isFinite(v)&&v>=a&&v<=b;
const color=c=>c==='none'||/^#[0-9a-f]{6}$/i.test(c);
export function validateLayerItems(items,n,type){
 if(!Array.isArray(items)||items.length>500)throw Error('Lista de camadas inválida.');const ids=new Set(),prefix=`guia-p${String(n).padStart(2,'0')}-`;
 return items.map(i=>{if(!i||typeof i.id!=='string'||!i.id.startsWith(prefix)||!(type==='image'?/-(i\d{3}|iu[\w-]+)$/:/-(v\d{3}|vu[\w-]+)$/).test(i.id)||ids.has(i.id))throw Error('Identificador de camada inválido.');ids.add(i.id);
 if(typeof i.name!=='string'||i.name.length>120||typeof i.visible!=='boolean'||typeof i.locked!=='boolean'||!finite(i.rotation,-360,360)||!finite(i.opacity,0,1)||typeof i.keepRatio!=='boolean')throw Error('Propriedades de camada inválidas.');
 if(!(i.sourceId===null||typeof i.sourceId==='string'&&i.sourceId.startsWith(prefix))||!(i.asset==='original'||ASSET.test(i.asset)||type==='graphic'&&i.asset==='shape'))throw Error('Origem de camada inválida.');
 for(const [key,min,max] of [['x',-1016,1524],['y',-572,857.25],['width',1,1524],['height',1,857.25],['zoom',1,5],['panX',-100,100],['panY',-100,100]])if(!finite(i[key],min,max))throw Error('Dimensão de camada inválida.');
 if(!['contain','cover'].includes(i.fit))throw Error('Enquadramento inválido.');
 if(type==='graphic'&&(!['graphic','line','arrow','ellipse','rect'].includes(i.kind)||!color(i.stroke)||!color(i.fill)||!finite(i.strokeWidth,.05,20)||!['solid','dashed'].includes(i.dash)||!Array.isArray(i.line)||i.line.length!==4||i.line.some(v=>!finite(v,-5000,5000))))throw Error('Desenho inválido.');
 if(i.standardBand!==undefined&&(i.standardBand!==true||type!=='graphic'||i.sourceId!==prefix+'v001'))throw Error('Faixa padrão inválida.');
 if(i.biotypeShape!==undefined&&(n!==31||type!=='graphic'||i.asset!=='shape'||i.kind!=='rect'||!isBiotypeVector(i.biotypeShape)))throw Error('Destaque de biotipo inválido.');
 if(i.biotypeRounded!==undefined&&(typeof i.biotypeRounded!=='boolean'||!isBiotypeVector(i.biotypeShape)))throw Error('Curvatura do destaque de biotipo inválida.');
 if(i.biotypeLineContrast!==undefined&&(typeof i.biotypeLineContrast!=='boolean'||type!=='image'||i.id!=='guia-p31-i001'))throw Error('Contraste do croqui inválido.');
 if(type==='image'&&(!Number.isInteger(i.order)||i.order<0||i.order>999))throw Error('Ordem de imagem inválida.');
 if(i.slot!==undefined)validateSlot(i.slot);
 if('makeupPalette'in i&&(type!=='image'||i.id!=='guia-p63-i001'||i.sourceId!==i.id||!/^[0-9a-f]{64}\.png$/.test(i.asset)||
    typeof i.makeupPalette!=='string'||!/^(?:primavera|verao|outono|inverno)-[a-z]+$/.test(i.makeupPalette)))throw Error('Cartela do quadro de maquiagem inválida.');
 if('moodboardPalette'in i&&(type!=='image'||!/^guia-p37-i00[1-4]$/.test(i.id)||!ASSET.test(i.asset)||
    !/^(?:primavera|verao|outono|inverno)-[a-z]+$/.test(i.moodboardPalette)))throw Error('Cartela da imagem do moodboard inválida.');
 if('fitting'in i&&(type!=='image'||!GLASSES_IDS.includes(i.id)||!i.fitting||Object.keys(i.fitting).sort().join()!=='asset,mode'||
    i.fitting.asset!==i.asset||i.asset==='original'||!['real','simulation'].includes(i.fitting.mode)))throw Error('Origem da foto de armação inválida.');
 return structuredClone(i);});
}
export function validateLayerPage(pg,n){const images=validateLayerItems(pg.images,n,'image'),graphics=validateLayerItems(pg.graphics,n,'graphic'),ids=[...images,...graphics].map(i=>i.id);if(!Array.isArray(pg.layers)||pg.layers.length!==ids.length||new Set(pg.layers).size!==ids.length||pg.layers.some(id=>!ids.includes(id)))throw Error('Ordem das camadas inválida.');if(pg.locked&&ids.length)throw Error('Capa protegida.');return {images,graphics,layers:[...pg.layers]};}
export function validateLayerCatalog(p,m){
 if(p.source!==m.source||p.version!==3||p.pages.length!==m.pages.length)throw Error('Referência de camadas incompatível.');
 p.pages.forEach((pg,n)=>{
  validateLayerPage(pg,n+1);
  const cat=m.pages[n];
  if(cat.number!==pg.number)throw Error('Catálogo fora da ordem do modelo.');
  if(m.layout_version===1){
   const prefix='guia-p'+String(pg.number).padStart(2,'0')+'-';
   if(pg.title!==cat.title||pg.chapter!==cat.chapter||!Array.isArray(cat.fieldIds)||pg.fields.some(f=>!cat.fieldIds.includes(f.id)&&!f.id.startsWith(prefix+'u')))
    throw Error('Campos incompatíveis com esta página do modelo.');
  }
  if(pg.locked)return;
  for(const [type,items,base] of [['image',pg.images,cat.images.filter(i=>!i.locked)],['graphic',pg.graphics,cat.graphics]]){
   for(const s of base){
    const i=items.find(item=>item.id===s.id);
    if(!i||i.sourceId!==s.id)throw Error('Camada original ausente ou alterada.');
   }
   for(const i of items){
    if(i.sourceId&&!base.some(s=>s.id===i.sourceId))throw Error('Origem de camada desconhecida.');
    if(i.asset==='original'&&!i.sourceId)throw Error('Camada sem referência original.');
    if(!base.some(s=>s.id===i.id)&&!(type==='image'?/-iu[\w-]+$/:/-vu[\w-]+$/).test(i.id))throw Error('Nova camada com identificador inválido.');
    if(i.standardBand&&(m.layout_version===1?i.sourceId!==cat.standardBand:pg.number<44||pg.number>50))
     throw Error('Faixa padrão incompatível com esta página do modelo.');
   }
  }
 });
}
export function newShape(page,kind){return {id:`guia-p${String(page).padStart(2,'0')}-vu${crypto.randomUUID()}`,sourceId:null,asset:'shape',kind,x:70,y:55,width:kind==='line'||kind==='arrow'?80:50,height:kind==='line'||kind==='arrow'?1:50,...presentation(({line:'Linha',arrow:'Seta',ellipse:'Círculo / elipse',rect:'Retângulo'})[kind]),stroke:'#ad9551',fill:'none',strokeWidth:.7,dash:'solid',line:[0,.5,1,.5],fit:'contain',zoom:1,panX:0,panY:0,keepRatio:true};}
export function newImage(page,asset){return {id:`guia-p${String(page).padStart(2,'0')}-iu${crypto.randomUUID()}`,sourceId:null,asset,x:70,y:55,width:100,height:100,fit:'contain',zoom:1,panX:0,panY:0,keepRatio:true,order:0,...presentation('Nova imagem')};}
export function duplicateLayer(item,page){const out=structuredClone(item);delete out.fitting;delete out.moodboardPalette;delete out.makeupPalette;out.id=`guia-p${String(page).padStart(2,'0')}-${'kind'in item?'vu':'iu'}${crypto.randomUUID()}`;out.name=(out.name+' — cópia').slice(0,120);out.x+=5;out.y+=5;out.locked=false;return out;}
export function itemsOf(pg){return [...pg.images,...pg.graphics];}
export function layerPristine(pg,cat){const d=defaultLayers(pg,cat),visual=items=>items.map(item=>{const v={...item};delete v.name;delete v.locked;return v;});return same(visual(pg.images),visual(d.images))&&same(visual(pg.graphics),visual(d.graphics))&&same(pg.layers,d.layers);}
export function restored(item,cat){const s=cat.images.find(s=>s.id===item.sourceId);if(s)return {...initialLayerImage(s),id:item.id,name:item.id===s.id?s.label:item.name};const g=cat.graphics.find(s=>s.id===item.sourceId);if(g)return {...initialGraphic(g),id:item.id,name:item.id===g.id?g.label:item.name};return null;}
export function endpoints(i){return [i.x+i.line[0]*i.width,i.y+i.line[1]*i.height,i.x+i.line[2]*i.width,i.y+i.line[3]*i.height];}
export function withEndpoints(i,points){let [a,b,c,d]=points;const x=Math.min(a,c)-(Math.abs(c-a)<1?.5:0),y=Math.min(b,d)-(Math.abs(d-b)<1?.5:0),width=Math.max(1,Math.abs(c-a)),height=Math.max(1,Math.abs(d-b));return {x,y,width,height,line:[(a-x)/width,(b-y)/height,(c-x)/width,(d-y)/height]};}
function attrs(i){return `fill="${i.fill}" stroke="${i.stroke}" stroke-width="${i.strokeWidth*U}" ${i.dash==='dashed'?`stroke-dasharray="${i.strokeWidth*U*5} ${i.strokeWidth*U*3}"`:''}`;}
function primitive(i){const x=i.x*U,y=i.y*U,w=i.width*U,h=i.height*U;if(i.kind==='line'||i.kind==='arrow'){const [a,b,c,d]=endpoints(i).map(v=>v*U),id='arrow-'+i.id;return (i.kind==='arrow'?`<defs><marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0L10 5L0 10Z" fill="${i.stroke}"/></marker></defs>`:'')+`<line x1="${a}" y1="${b}" x2="${c}" y2="${d}" ${attrs({...i,fill:'none'})} ${i.kind==='arrow'?`marker-end="url(#${id})"`:''}/>`;}if(i.kind==='ellipse')return `<ellipse cx="${x+w/2}" cy="${y+h/2}" rx="${w/2}" ry="${h/2}" ${attrs(i)}/>`;
 if(fixedColorLayer(i)&&i.colorDecoration==='sparkle'){
  const points=[[.5,.17],[.61,.39],[.83,.5],[.61,.61],[.5,.83],[.39,.61],[.17,.5],[.39,.39]]
   .map(([a,b])=>`${x+a*w},${y+b*h}`).join(' ');
  return `<polygon points="${points}" ${attrs(i)}/>`;
 }
 const rounded=isMoodboardOutline(i)||fixedColorLayer(i)&&i.colorDecoration==='outline';
 const radius=rounded?Math.min(w,h)/2:fixedJewelryBackground(i)?JEWELRY_CORNER_RADIUS_MM*U:i.id==='guia-p55-v003'&&i.asset==='shape'?6*U:0;
 return `<rect x="${x}" y="${y}" width="${w}" height="${h}"${radius?` rx="${radius}"`:''} ${attrs(i)}/>`;}
function shapeUnchanged(i,s){return ['x','y','width','height','kind','stroke','fill','strokeWidth','dash','line'].every(k=>same(i[k],initialGraphic(s)[k]));}
export function renderLayer(i,cat){if(!i.visible||i.slot&&(['unused','excluded'].includes(i.slot.state)||i.slot.role==='foto_cliente'&&i.asset==='original'))return '';let body='';const image=cat.images.find(s=>s.id===i.sourceId),graphic=cat.graphics.find(s=>s.id===i.sourceId);if(!('kind'in i)){const s=image||{x:i.x,y:i.y,width:i.width,height:i.height,opacity:1};body=slotMarkup(i,{...s,originalMarkup:s.layerMarkup||s.originalMarkup});}
 else if(i.asset!=='original'&&i.asset!=='shape')body=slotMarkup(i,{x:i.x,y:i.y,width:i.width,height:i.height,opacity:1});
 else if(i.asset==='shape'&&isBiotypeVector(i.biotypeShape))body=biotypeVectorMarkup(i.biotypeShape,i.x*U,i.y*U,i.width*U,i.height*U,attrs(i),i.biotypeRounded===true);
 else if(i.standardBand&&(i.asset==='original'||i.asset==='shape'&&i.kind==='rect'&&i.locked)){ 
  const sx=i.width/bandGeometry.width,sy=i.height/bandGeometry.height;
  body=`<g transform="translate(${(i.x-bandGeometry.x*sx)*U} ${(i.y-bandGeometry.y*sy)*U}) scale(${sx} ${sy})">${bandMarkup}</g>`;
  if(i.asset==='shape')body+=flatterBandTop(i,U);
 }
 else if(i.asset==='shape'||graphic&&i.kind!=='graphic'&&!shapeUnchanged(i,graphic))body=primitive(i);
 else if(graphic){const sx=i.width/graphic.width,sy=i.height/graphic.height;body=`<g transform="translate(${(i.x-graphic.x*sx)*U} ${(i.y-graphic.y*sy)*U}) scale(${sx} ${sy})">${graphic.originalMarkup}</g>`;}
 if(i.id==='guia-p31-i001'&&i.biotypeLineContrast===true)body=`<g style="filter:brightness(.64)">${body}</g>`;
 const native=('kind'in i)&&(i.asset==='shape'||graphic&&i.kind!=='graphic'&&!shapeUnchanged(i,graphic));const alpha=i.opacity*(native&&graphic&&!i.standardBand?graphic.baseOpacity:1);return `<g opacity="${alpha}" transform="rotate(${i.rotation} ${(i.x+i.width/2)*U} ${(i.y+i.height/2)*U})">${body}</g>`;
}
function sceneOrder(sequence, page){
 const band=page.graphics.find(i=>i.id===`guia-p${String(page.number).padStart(2,"0")}-v001`&&i.standardBand);
 if(!band)return sequence;
 if (page.number>=48 && page.number<=54 && band.locked) {
  const lines=sequence.filter(entry=>entry.type==='static'&&entry.markup.includes('stroke="#ad9551"'));
  const ordered=sequence.filter(entry=>!lines.includes(entry));
  const first=ordered.findIndex(entry=>entry.type!=='static');
  if (first>=0) ordered.splice(first,0,...lines);
  return ordered;
 }
 const firstLayer=sequence.findIndex(entry=>entry.type!=='static');
 const topLine=sequence.findIndex(entry=>entry.type==='static'&&entry.markup.includes('d="M0 761.22708H1440"'));
 if(firstLayer<0||topLine<=firstLayer)return sequence;
 const sorted=[...sequence];
 sorted.splice(firstLayer,0,...sorted.splice(topLine,1));
 return sorted;
}
export function composeLayers(template,pg,cat){const byId=new Map(itemsOf(pg).map(i=>[i.id,i]));let index=0;const sequence=sceneOrder(template.sequence,pg);const dynamic=sequence.filter(e=>e.type!=='static').length;let html='';for(const e of sequence){if(e.type==='static')html+=e.markup;else{const i=byId.get(pg.layers[index++]);if(i)html+=renderLayer(i,cat);if(index===dynamic)while(index<pg.layers.length){const extra=byId.get(pg.layers[index++]);if(extra)html+=renderLayer(extra,cat);}}}if(dynamic===0)for(const id of pg.layers)html+=renderLayer(byId.get(id),cat);return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1440" height="810" viewBox="0 0 1440 810">${template.defs}${html}${fittingLabels(pg)}</svg>`;}
