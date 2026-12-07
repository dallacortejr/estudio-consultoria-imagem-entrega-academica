import React,{useEffect,useState} from 'react';
import {COVER_NAME_FIELD,FICHA_SOURCES,fichaValue,isFichaName,textHash} from './attendance-model.mjs';
import {looksTitleField,seriesTitle,visiblePages} from './look-series.mjs';

export function BlockMapping({project,session,onApply,onRefresh,disabled}){
 const approved=Object.entries(session.paginas||{}).filter(([,value])=>value.aprovada&&value.texto?.trim());
 const answers=Object.entries(FICHA_SOURCES).filter(([key])=>fichaValue(session,key));
 const [source,setSource]=useState({kind:'block',key:''});
 const [page,setPage]=useState(2),[field,setField]=useState(''),[changed,setChanged]=useState({});
 const bindings=project.integration?.bindings;
 useEffect(()=>{
  let live=true;
  Promise.all((bindings||[]).map(async binding=>{
   const ficha=binding.source_kind==='ficha';
   const block=session.paginas?.[binding.block];
   const value=ficha?fichaValue(session,binding.block):(block?.aprovada?block.texto:'');
   return [binding.field_id,!value||await textHash(value)!==binding.source_hash];
  })).then(rows=>{if(live)setChanged(Object.fromEntries(rows));});
  return()=>{live=false;};
 },[bindings,session]);
 const coverName=source.kind==='ficha'&&isFichaName(source.key);
 const visible=visiblePages(project), ordinals=new Map(visible.map((item,index)=>[item.number,index+1]));
 const pages=visible.filter(item=>!item.locked&&(item.number>1||
  coverName&&item.fields.some(item=>item.id===COVER_NAME_FIELD)));
 const fields=pages.find(item=>item.number===page)?.fields.filter(item=>(page>1||item.id===COVER_NAME_FIELD)&&!looksTitleField(project,project.pages[page-1],item))||[];
 const selectedAnswer=source.kind==='ficha'?fichaValue(session,source.key):'';
 const currentSource=source.kind==='ficha'?selectedAnswer:approved.find(([name])=>name===source.key)?.[1].texto;
 const canApply=!disabled&&Boolean(currentSource)&&fields.some(item=>item.id===field);
 function chooseSource(kind,key){
  setSource({kind,key});
  if(page===1&&(kind!=='ficha'||!isFichaName(key))){setPage(2);setField('');}
 }
 return <details className="panel" open>
  <summary>Bloco → página → campo</summary>
  <p>Escolha uma resposta da ficha ou um bloco aprovado e indique a caixa de destino. A formatação da caixa será preservada.</p>
  <div className="actions">
   <label>Bloco aprovado<select value={source.kind==='block'?source.key:''} onChange={e=>chooseSource('block',e.target.value)}>
    <option value="">Selecione…</option>{approved.map(([name])=><option key={name} value={name}>{name}</option>)}
   </select></label>
   <label>Resposta da ficha<select value={source.kind==='ficha'?source.key:''} onChange={e=>chooseSource('ficha',e.target.value)}>
    <option value="">Selecione…</option>{answers.map(([key,label])=><option key={key} value={key}>{label}</option>)}
   </select></label>
   <label>Página de destino<select value={page} onChange={e=>{setPage(Number(e.target.value));setField('');}}>
    {pages.map(item=><option key={item.number} value={item.number}>{ordinals.get(item.number)} · {seriesTitle(project,item,ordinals.get(item.number))}</option>)}
   </select></label>
   <label>Campo de destino<select value={field} onChange={e=>setField(e.target.value)}>
    <option value="">Selecione…</option>{fields.map(item=><option key={item.id} value={item.id}>{item.id} · {item.role}</option>)}
   </select></label>
   <button disabled={!canApply} onClick={()=>onApply(source.kind,source.key,field,selectedAnswer)}>
    {source.kind==='ficha'?'Aplicar resposta da ficha':'Aplicar texto aprovado'}
   </button>
   <button disabled={disabled} onClick={onRefresh}>Atualizar ficha e blocos</button>
  </div>
  {selectedAnswer&&<p className="small" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}><strong>Texto da ficha para conferir</strong><br/>{selectedAnswer}</p>}
  {!approved.length&&<p>Nenhum bloco aprovado disponível.</p>}
  {!answers.length&&<p>Nenhuma resposta da ficha disponível para aplicar.</p>}
  <ul>{(bindings||[]).map(binding=>{
   const ficha=binding.source_kind==='ficha';
   const label=ficha?FICHA_SOURCES[binding.block]:binding.block;
   const status=changed[binding.field_id]===undefined?'Conferindo origem…':changed[binding.field_id]
    ? ficha?'Resposta da ficha alterada — confira antes de reaplicar':'Origem alterada ou aprovação retirada — conferir, sem atualização automática'
    : ficha?'Resposta da ficha conferida':'Texto de origem conferido';
   return <li key={binding.field_id}>{label} → página {ordinals.get(binding.page)??'omitida'} → {binding.field_id} · {status} (revisão {binding.source_revision})</li>;
  })}</ul>
 </details>;
}
