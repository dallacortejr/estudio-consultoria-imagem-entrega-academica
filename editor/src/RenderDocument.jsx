import {placeholderSvg,slotIssues} from './image-slots.mjs';
import React,{useEffect} from 'react';
import {generateHTML} from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import {composeLayers} from './layers-model.mjs';
import {resolveScene,textStyle,MM} from './page-composition.mjs';
import {ensureFontAvailable} from './font-catalog.mjs';

export function RenderDocument({input}) {
 const resource=name=>'/resources/'+name;
 const sheets=React.useMemo(()=> (input.visiblePages??input.project.pages.map(p=>p.number))
   .map(number=>input.project.pages[number-1]),[input]);
 const ordinals=React.useMemo(()=>new Map(sheets.map((p,i)=>[p.number,i+1])),[sheets]);
 const {scenes,sceneIssues}=React.useMemo(()=>{const scenes=new Map(),sceneIssues=[];for(const page of sheets){if(page.locked)continue;try{scenes.set(page.number,resolveScene(composeLayers(input.templates[page.number-1],page,input.catalog.pages[page.number-1]),page.number,resource))}catch{scenes.set(page.number,'');sceneIssues.push({page:ordinals.get(page.number),field:'reference',problem:'Camada sem referência; miniatura incompleta'})}}return {scenes,sceneIssues}},[input,sheets,ordinals]);
 useEffect(()=>{let active=true;(async()=>{try{
  const fields=sheets.flatMap(p=>p.fields);
  const failures=[...(input.initialIssues||[]),...sceneIssues];
  for(const page of sheets){const missing=[...page.images,...page.graphics].filter(i=>!['original','shape'].includes(i.asset)&&!input.resources.includes(i.asset)).map(i=>i.asset);failures.push(...slotIssues(page,missing).map(issue=>({...issue,page:ordinals.get(page.number)})));}
  await Promise.all([...new Set(fields.map(f=>f.fontFamily))].map(async f=>{try{await ensureFontAvailable(f)}catch{for(const page of sheets)for(const field of page.fields)if(field.fontFamily===f)failures.push({page:ordinals.get(page.number),field:field.id,problem:'Fonte ausente: '+f})}}));
  await document.fonts.ready;

  await Promise.all([...document.images].map(async image=>{try{await image.decode()}catch{failures.push({page:Number(image.closest('[data-page]')?.getAttribute('data-page')),field:image.alt,problem:'Imagem ou logo ausente'})}}));
  // SVG <image> decoding is verified as separate image objects as well.
  await Promise.all([...document.querySelectorAll('svg image')].map(async element=>{const url=element.getAttribute('href')||element.getAttribute('xlink:href');if(!url||url.startsWith('#'))return;try{const image=new Image();await new Promise((resolve,reject)=>{image.onload=()=>resolve(null);image.onerror=()=>reject(Error('Imagem não carregada'));image.src=url;})}catch{failures.push({page:Number(element.closest('[data-page]')?.getAttribute('data-page')),field:element.id,problem:'Imagem SVG ausente'})}}));
  for(const page of sheets)for(const layer of [...page.images,...page.graphics])if(layer.visible&&/placeholder|inserir imagem|trocar foto/i.test(layer.name))failures.push({page:ordinals.get(page.number),field:layer.id,problem:'Possível imagem ou marcação provisória; conferir manualmente'});
  for(const element of document.querySelectorAll('[data-field]')){
   const body=element.firstElementChild;
   if(body.scrollHeight>element.clientHeight+2||body.scrollWidth>element.clientWidth+2)failures.push({page:Number(element.closest('[data-page]').getAttribute('data-page')),field:element.getAttribute('data-field'),problem:'Texto excede a caixa'});
   const text=element.textContent||'';
   if(/\{\{[^}]+\}\}|\[\s*(?:preencher|inserir|nome da cliente)[^\]]*\]|digite seu texto|lorem ipsum/i.test(text))failures.push({page:Number(element.closest('[data-page]').getAttribute('data-page')),field:element.getAttribute('data-field'),problem:'Possível placeholder; revisar manualmente'});
  }
  if(active)globalThis['__DOSSIE_RENDER_RESULT__']={ready:true,issues:failures,pages:sheets.length};
 }catch(error){if(active)globalThis['__DOSSIE_RENDER_RESULT__']={ready:false,error:error.message}}})();return()=>{active=false}},[input,sceneIssues,sheets,ordinals]);
 return <><style>{`@page{size:508mm 285.75mm;margin:0}html,body{margin:0;padding:0;background:white}.print-sheet{position:relative;width:508mm;height:285.75mm;overflow:hidden;break-after:page;page-break-after:always}.print-sheet:last-child{break-after:auto;page-break-after:auto}.print-canvas{width:1440px;height:810px;position:absolute;left:0;top:0;transform:scale(1.3333333333333333);transform-origin:top left;overflow:hidden}.print-canvas .text-box{cursor:default;border:1px solid transparent}.print-canvas .text-box:hover{border-color:transparent}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}`}</style>{sheets.map((page,index)=>
  <section className="print-sheet" key={page.number} data-page={index+1}><div className="print-canvas">
   {page.locked?<img className="background" src={resource(input.project.resources?.cover)} alt="Capa autorizada"/>:<>
    <div className="image-scene" dangerouslySetInnerHTML={{__html:scenes.get(page.number)}}/>
    {input.review&&<div className="image-scene" dangerouslySetInnerHTML={{__html:placeholderSvg(page,[...page.images,...page.graphics].filter(i=>!['original','shape'].includes(i.asset)&&!input.resources.includes(i.asset)).map(i=>i.asset))}}/>}
    {page.number!==1&&input.project.resources?.logo&&<><img className="brand-lower" alt="Logo inferior" src={resource(input.project.resources.logo)} style={{position:'absolute',left:-5*MM,bottom:-5*MM,width:40*MM,height:40*MM,objectFit:'contain'}}/>
    <img className="brand-copy" alt="Logo superior" src={resource(input.project.resources.logo)} style={{position:'absolute',right:5*MM,top:1.285714286*MM,width:20*MM,height:20*MM,objectFit:'contain'}}/></>}
    {page.fields.map(field=><div className="text-box" key={field.id} data-field={field.id} style={textStyle(field)}><div className="tiptap" dangerouslySetInnerHTML={{__html:generateHTML(field.content,[StarterKit.configure({link:false})])}}/></div>)}
   </>}
  </div></section>)}</>;
}
