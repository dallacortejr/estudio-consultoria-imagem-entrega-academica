import {BUNDLED_FONTS} from './font-catalog.mjs';
import {validateIntegration} from './attendance-model.mjs';
import {validateLayerPage} from './layers-model.mjs';
import {validateImages} from './image-model.mjs';
import {validateHairColor} from './hair-color-model.mjs';
import {validateColorPages} from './color-reference-model.mjs';
import {validateLookSeries} from './look-series.mjs';
import {validatePrintPages} from './print-model.mjs';
export const FONTS=['Arial','Georgia','Verdana','Times New Roman','Tahoma','Trebuchet MS',...BUNDLED_FONTS];
const fail=()=>{throw Error('Projeto inválido ou incompatível com este dossiê. Nenhuma alteração foi importada.');};
const obj=v=>v&&typeof v==='object'&&!Array.isArray(v);
const num=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
const col=v=>typeof v==='string'&&/^#[\da-f]{6}$/i.test(v);
export function validateProject(input,seed){
 if(!obj(input)||input.format!==seed.format||![1,2,3].includes(input.version)||input.source!==seed.source||JSON.stringify(input.dimensions)!==JSON.stringify([508,285.75])||!Array.isArray(input.pages)||input.pages.length!==seed.pages.length||input.pages.length<2||input.pages.length>99||(input.version<3&&input.pages.length!==65))fail();
 let count=0;
 function node(v,depth=0){
  if(depth>20||!obj(v)||!['doc','paragraph','text','hardBreak','bulletList','orderedList','listItem','heading','blockquote','codeBlock','horizontalRule'].includes(v.type))fail();
    const children=v.content||[];
  const allowed={doc:['paragraph','heading','bulletList','orderedList','blockquote','codeBlock','horizontalRule'],paragraph:['text','hardBreak'],heading:['text','hardBreak'],bulletList:['listItem'],orderedList:['listItem'],listItem:['paragraph','heading','bulletList','orderedList','blockquote','codeBlock'],blockquote:['paragraph','heading','bulletList','orderedList','blockquote','codeBlock'],codeBlock:['text'],text:[],hardBreak:[],horizontalRule:[]};
  if(!Array.isArray(children)||children.some(c=>!obj(c)||!allowed[v.type].includes(c.type)))fail();
  if(v.type==='text'){
   if(typeof v.text!=='string'||v.text.length>50000)fail();count+=v.text.length;if(count>2000000)fail();
   const r={type:'text',text:v.text};
   if(v.marks){if(!Array.isArray(v.marks)||v.marks.length>6)fail();r.marks=v.marks.map(m=>{if(!obj(m)||!['bold','italic','strike','underline','code'].includes(m.type))fail();return {type:m.type};});}
   return r;
  }
  const r={type:v.type};if(v.type==='orderedList')r.attrs={start:Number.isInteger(v.attrs?.start)&&v.attrs.start>0&&v.attrs.start<100000?v.attrs.start:1};if(v.type==='heading')r.attrs={level:[1,2,3,4,5,6].includes(v.attrs?.level)?v.attrs.level:2};
  if(v.content){if(!Array.isArray(v.content)||v.content.length>3000)fail();r.content=v.content.map(x=>node(x,depth+1));}
  return r;
 }
 const ids=new Set();
 const pages=input.pages.map((p,i)=>{
  if(!obj(p)||p.number!==i+1||!Array.isArray(p.fields)||p.fields.length>200||(i===0&&input.version===3?typeof p.locked!=='boolean':p.locked!==(i===0))||(p.locked&&p.fields.length!==0))fail();
  const fields=p.fields.map(t=>{
   if(!obj(t)||typeof t.id!=='string'||!/^guia-p\d{2}-(t\d{3}|u[\w-]+)$/.test(t.id)||!t.id.startsWith(`guia-p${String(i+1).padStart(2,'0')}-`)||ids.has(t.id))fail();ids.add(t.id);
   if(!num(t.x,-508,1016)||!num(t.y,-286,572)||!num(t.width,1,508)||!num(t.height,1,285.75)||!num(t.fontSize,4,180)||!num(t.lineHeight,.8,3)||!FONTS.includes(t.fontFamily)||!col(t.color)||!['left','center','right','justify','esquerda','centro'].includes(t.align)||typeof t.bold!=='boolean'||typeof t.italic!=='boolean'||t.content?.type!=='doc')fail();
   return {id:t.id,x:t.x,y:t.y,width:t.width,height:t.height,fontSize:t.fontSize,lineHeight:t.lineHeight,fontFamily:t.fontFamily,color:t.color,align:({esquerda:'left',centro:'center'})[t.align]||t.align,bold:t.bold,italic:t.italic,content:node(t.content),role:String(t.role||'texto').slice(0,80),category:String(t.category||'personalizado_atendimento').slice(0,100),originalFont:String(t.originalFont||'').slice(0,160),warnings:Array.isArray(t.warnings)?t.warnings.filter(x=>typeof x==='string').slice(0,10):[]};
  });const result={...seed.pages[i],locked:p.locked,fields};if(input.version===3)Object.assign(result,validateLayerPage(p,i+1));if(input.version===2){result.images=validateImages(p.images,i+1);if(i===0&&result.images.length)fail();}return result;
 });const result={format:seed.format,version:input.version,source:seed.source,dimensions:[508,285.75],pages};if(input.integration!==undefined)result.integration=validateIntegration(input.integration,pages);if(input.resources!==undefined){const r=input.resources;if(!obj(r)||Object.keys(r).some(k=>!['cover','logo','reference_authorized'].includes(k))||['cover','logo'].some(k=>r[k]!=null&&!/^[a-f0-9]{64}\.(png|jpg|webp)$/.test(r[k]))||r.reference_authorized!==undefined&&typeof r.reference_authorized!=='boolean')fail();result.resources=structuredClone(r);}if(input.visual_model!==undefined){const m=input.visual_model;if(!obj(m)||Object.keys(m).sort().join()!=='id,mapping_revision,visual_revision'||typeof m.id!=='string'||!m.id.length||m.id.length>100||m.mapping_revision!==8||m.visual_revision!==18)fail();result.visual_model=structuredClone(m);}
 if(input.hair_color!==undefined)result.hair_color=validateHairColor(result,input.hair_color);
 if(input.color_pages!==undefined)result.color_pages=validateColorPages(result,input.color_pages);
 if(input.look_series!==undefined)result.look_series=validateLookSeries(result,input.look_series);
 if(input.print_pages!==undefined)result.print_pages=validatePrintPages(result,input.print_pages);
 return result;
}
export const clone=o=>structuredClone(o);
const outsideContent = 'Caixa fora da área de conteúdo.';
const headerLine = 20;
const leftLine = 30;
const rounding = 0.01; // The position controls display hundredths of a millimetre.
const insideSheet = ({x, y, width, height}) =>
 x >= 0 && y >= 0 && x + width <= 508 + rounding && y + height <= 285.75 + rounding;

/** @param {{pageNumber?: number, reference?: Parameters<typeof insideSheet>[0] & {id: string}}} options */
export function fieldWarnings(field, options = {}) {
 const {pageNumber = 2, reference} = options;
 if (!insideSheet(field)) return [outsideContent];
 if (pageNumber === 1) return [];
 if (field.x < leftLine) return [outsideContent];
 if (field.y >= headerLine) return [];

 // The approved model may position a title in the band or across its lower line.
 if (!reference || reference.id !== field.id || reference.y >= headerLine ||
     reference.x < leftLine || !insideSheet(reference)) return [outsideContent];
 const referenceBottom = reference.y + reference.height;
 const crossesHeaderLine = referenceBottom > headerLine;
 const top = crossesHeaderLine ? reference.y : 0;
 const bottom = crossesHeaderLine ? referenceBottom : headerLine;
 return field.y >= top - rounding && field.y + field.height <= bottom + rounding
  ? [] : [outsideContent];
}
export function makeField(page){return {id:`guia-p${String(page).padStart(2,'0')}-u${crypto.randomUUID()}`,x:45,y:35,width:160,height:35,fontFamily:'Arial',fontSize:24,color:'#303030',bold:false,italic:false,align:'left',lineHeight:1.2,content:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Digite seu texto'}]}]},role:'texto',category:'personalizado_atendimento',originalFont:'',warnings:[]};}

