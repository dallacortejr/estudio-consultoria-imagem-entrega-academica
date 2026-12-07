import {isExample4} from './model-family.mjs';
export const PRINT_SLOTS = {
  55:['Detalhe da abertura'],
  56:['Look para a orientação'],
  57:['Referência 1','Referência 2','Referência 3'],
  58:['Animal print no look','Detalhe da estampa'],
};
export const PRINT_PATTERNS = {
  floral:'Floral',watercolor:'Aquarela',gingham:'Xadrez vichy',stripe:'Listras',
  dots:'Poás',geometric:'Geométrica',abstract:'Abstrata',
};
export const PRINT_SCALES = {small:'Pequena',medium:'Média',large:'Grande'};
const ASSET = /^[a-f0-9]{64}\.(?:png|jpg|webp)$/;
const EXAMPLE_CROPS = [{zoom:1.24,panY:-4.8},{zoom:1.24,panY:-5},{zoom:1.27,panY:-5.4}];
const defaults = {
  'guia-p55-i001':{kind:'gingham',scale:'medium'},
  'guia-p56-i001':{kind:'watercolor',scale:'small'},
  'guia-p57-i001':{kind:'floral',scale:'small'},
  'guia-p57-i002':{kind:'gingham',scale:'medium'},
  'guia-p57-i003':{kind:'watercolor',scale:'medium'},
};
const keys = item => Object.keys(item).sort().join();
const plain = item => item && typeof item==='object' && !Array.isArray(item);
const slots = Object.keys(PRINT_SLOTS).flatMap(n=>PRINT_SLOTS[n].map((_,i)=>slotId(n,i)));

function slotId(number,index) {
  return 'guia-p'+number+'-i00'+(index+1);
}

export function printTargets(project,number) {
  if (!project?.print_pages || !Object.hasOwn(PRINT_SLOTS,number)) return [];
  const page=project.pages[number-1];
  if (!page||page.locked) return [];
  return PRINT_SLOTS[number].flatMap((label,index)=>{
    const id=slotId(number,index);
    const frame=page.images.find(item=>item.id===id&&item.sourceId===id&&!item.locked&&
      !['unused','excluded'].includes(item.slot?.state));
    return frame ? [{frame,label}] : [];
  });
}

export function validatePrintPages(project,input) {
  if (!isExample4(project) || project.pages.length!==69 ||
    !plain(input) || keys(input)!=='animal,reviewed,settings' ||
    typeof input.animal!=='string' || input.animal.length>140 ||
    !plain(input.settings) || keys(input.settings)!==keys(defaults) ||
    Object.values(input.settings).some(item=>!plain(item)||keys(item)!=='kind,scale'||
      !Object.hasOwn(PRINT_PATTERNS,item.kind)||!Object.hasOwn(PRINT_SCALES,item.scale)) ||
    !plain(input.reviewed) || Object.entries(input.reviewed).some(([slot,item])=>!slots.includes(slot)||
      !plain(item)||keys(item)!=='asset,input'||typeof item.asset!=='string'||!ASSET.test(item.asset)||
      typeof item.input!=='string'||item.input.length>140)) {
    throw Error('Configuração de estampas inválida.');
  }
  return structuredClone(input);
}

export function printCriteria(project,slot) {
  return project.print_pages.settings[slot]
    ? {slot,...project.print_pages.settings[slot]}
    : {slot,description:project.print_pages.animal.trim()};
}

export function printStamp(criteria) {
  return criteria.description ?? criteria.kind + '|' + criteria.scale;
}

export function placePrintAsset(project,criteria,asset) {
  const number=Number(criteria.slot.slice(6,8));
  const targets=printTargets(project,number);
  if (!targets.some(({frame})=>frame.id===criteria.slot) || !ASSET.test(asset) ||
      printStamp(criteria)!==printStamp(printCriteria(project,criteria.slot))) {
    throw Error('Os critérios ou a moldura de estampas mudaram.');
  }
  const next=structuredClone(project);
  const frame=next.pages[number-1].images.find(item=>item.id===criteria.slot);
  const crop=number===57 ? EXAMPLE_CROPS[Number(frame.id.at(-1))-1] : {zoom:1,panY:0};
  Object.assign(frame,{asset,visible:true,panX:0,...crop});
  frame.slot.state='filled';
  next.print_pages.reviewed[frame.id]={asset,input:printStamp(criteria)};
  return next;
}

function printText(page,index,content,styles={}) {
  const field=page.fields.find(item=>item.id==='guia-p'+page.number+'-t00'+index);
  Object.assign(field,{fontFamily:'Montserrat',originalFont:'Montserrat-Regular',lineHeight:1.24,
    align:'left',color:'#29262B',bold:false,italic:false, ...styles,
    content:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:content}]}]}});
}

function geometry(page,index,x,y,width,height,fit) {
  const item=page.images.find(layer=>layer.id===slotId(page.number,index));
  Object.assign(item,{x,y,width,height,fit,zoom:1,panX:0,panY:0});
}

export function alignPrintOpening(opening, reference) {
  const title = opening.fields.find(field=>field.id==='guia-p55-t001');
  const referenceTitle = reference.fields.find(field=>field.id==='guia-p42-t001');
  const art = opening.graphics.find(layer=>layer.id==='guia-p55-v003');
  const referenceArt = reference.graphics.find(layer=>layer.id==='guia-p42-v003');
  if (!title || !referenceTitle || !art || !ASSET.test(referenceArt?.asset??'')) {
    throw Error('Arte de abertura do Círculo Cromático indisponível.');
  }
  for (const key of ['x','y','width','height','fontSize','lineHeight','fontFamily','originalFont','color','align','bold','italic']) {
    title[key]=referenceTitle[key];
  }
  for (const key of ['asset','kind','x','y','width','height','visible','rotation','opacity','stroke','fill',
    'strokeWidth','dash','line','fit','zoom','panX','panY','keepRatio']) {
    art[key]=structuredClone(referenceArt[key]);
  }
  art.name='Contorno e estrelas · Estampas';
  art.slot.state='filled';
}

export function fitPrintGuidance(guidance) {
  geometry(guidance,0,292,24,207,248,'contain');
}

export function fitPrintExamples(examples) {
  for (const [index,crop] of EXAMPLE_CROPS.entries()) {
    geometry(examples,index,55+index*143,52,141.5,222,'cover');
    const frame=examples.images.find(item=>item.id===slotId(57,index));
    Object.assign(frame,crop);
  }
}

export function preparePrintPages(project, paletteName, contrast) {
  const next=structuredClone(project);
  next.print_pages={settings:structuredClone(defaults),animal:'Onça pequena em cinza frio sobre fundo claro',reviewed:{}};

  const opening=next.pages[54], guidance=next.pages[55], examples=next.pages[56], animal=next.pages[57];
  geometry(opening,0,0,0,508,285.75,'cover');
  printText(opening,1,'Estampas');
  alignPrintOpening(opening,next.pages[41]);
  for (const layer of opening.graphics.filter(item=>item.id!=='guia-p55-v003')) {
    layer.visible=false;
    layer.slot.state='unused';
  }

  for (const page of [guidance,examples,animal]) {
    printText(page,1,'COLORAÇÃO PESSOAL',{x:55,y:3,width:255,height:17,fontSize:35,bold:true,lineHeight:1.08});
    printText(page,2,'ESTAMPAS',{x:55,y:27,width:200,height:18,fontSize:28,bold:true,lineHeight:1.08});
  }
  printText(guidance,3,'Para '+paletteName+', experimente estampas frias de contraste '+contrast+'.',
    {x:55,y:65,width:214,height:39,fontSize:29});
  printText(guidance,4,'Florais delicados e desenhos em aquarela, em escala pequena, deixam o fundo claro à mostra.',
    {x:55,y:108,width:214,height:51,fontSize:28});
  printText(guidance,5,'Experimente azul acinzentado, rosa frio ou malva. Se usar uma cor de outra estação, teste-a em detalhes da estampa.',
    {x:55,y:163,width:214,height:62,fontSize:28});
  fitPrintGuidance(guidance);
  fitPrintExamples(examples);

  printText(animal,3,'Animal print',{x:55,y:72,width:208,height:21,fontSize:37,bold:true});
  printText(animal,4,'Comece por uma onça em cinza frio, com fundo claro e contraste baixo a médio. Compare o desenho de perto e veja como a estampa aparece na roupa.',
    {x:55,y:100,width:190,height:95,fontSize:28});
  geometry(animal,0,261,51,171,225,'contain');
  geometry(animal,1,394,54,90,217,'cover');
  animal.layers=[slotId(58,1),slotId(58,0)];
  return next;
}
