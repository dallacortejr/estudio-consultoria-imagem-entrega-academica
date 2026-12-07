export const COVER_NAME_FIELD='guia-p01-t004';
export const FICHA_SOURCES={
 'cliente.nome':'Nome completo',
 'cliente.nome_preferido':'Nome preferido',
 'questionario.objetivo':'Objetivo de imagem',
 'questionario.cores_atuais':'Cores que usa atualmente',
 'questionario.cores_neutras':'Cores neutras favoritas',
 'questionario.cores_roupas_acessorios':'Preferências de cores em roupas e acessórios',
 'questionario.combinacoes_cores':'Combinações de cores',
 'questionario.estampas':'Preferências de estampas',
 'questionario.tendencias_cores':'Relação com tendências de cores',
 'questionario.cosmeticos_cores':'Cores de cosméticos e cabelo',
};
const fail=()=>{throw Error('Mapeamento do atendimento inválido.');};
export function validateIntegration(value,pages){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['origin','bindings'].includes(k)))fail();
 const origin=value.origin??null;
 if(origin&&(!origin.project_id||!origin.sid||!Number.isInteger(origin.revision)||origin.revision<1||Object.keys(origin).sort().join()!=='project_id,revision,sid'||['project_id','sid'].some(k=>typeof origin[k]!=='string'||origin[k].length>100)))fail();
 const bindings=value.bindings??[],seen=new Set();if(!Array.isArray(bindings)||bindings.length>200)fail();
 for(const b of bindings){
  const ficha=b?.source_kind==='ficha';
  const keys=ficha?'block,field_id,page,source_hash,source_kind,source_revision':'block,field_id,page,source_hash,source_revision';
  const coverName=ficha&&isFichaName(b.block)&&b.field_id===COVER_NAME_FIELD;
  if(!b||Object.keys(b).sort().join()!==keys||typeof b.block!=='string'||!b.block.length||b.block.length>200||(ficha&&!Object.hasOwn(FICHA_SOURCES,b.block))||
     !Number.isInteger(b.page)||b.page<(coverName?1:2)||b.page>pages.length||!pages[b.page-1]?.fields.some(f=>f.id===b.field_id)||
     seen.has(b.field_id)||!Number.isInteger(b.source_revision)||b.source_revision<0||!/^[a-f0-9]{64}$/.test(b.source_hash))fail();
  seen.add(b.field_id);
 }
 return structuredClone({origin,bindings});
}
export function cleanTemplate(project,origin=null){
 const out=structuredClone(project);
 if(out.visual_model){for(const pg of out.pages){for(const f of pg.fields){if(f.category!=='padrao_consultora')f.content={type:'doc',content:[{type:'paragraph'}]};f.warnings=[];}for(const i of [...pg.images,...pg.graphics]){if(i.slot?.role==='foto_cliente'){i.asset='original';delete i.fitting;i.visible=false;i.slot.state='empty';}}}out.integration={origin,bindings:[]};return out;}
 delete out.resources;
 for(const pg of out.pages){pg.title=`Página ${String(pg.number).padStart(2,'0')}`;for(const f of pg.fields){if(f.category!=='padrao_consultora')f.content={type:'doc',content:[{type:'paragraph'}]};f.warnings=[];}
 for(const key of ['images','graphics'])pg[key]=pg[key].filter(i=>i.sourceId||i.asset==='shape').map(i=>({...i,asset:i.asset==='shape'?'shape':'original',visible:false,name:key==='images'?'Imagem':'Marcação'}));
 const ids=new Set([...pg.images,...pg.graphics].map(i=>i.id));pg.layers=pg.layers.filter(id=>ids.has(id));}
 out.integration={origin,bindings:[]};return out;
}
export const draftKey=(owner,sid)=>`dossie-attendance-v1:${encodeURIComponent(owner)}:${encodeURIComponent(sid)}`;
export async function textHash(text){const digest=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));return [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');}
export function isFichaName(key){return key==='cliente.nome'||key==='cliente.nome_preferido';}

export function fichaValue(session,key){
 if(!Object.hasOwn(FICHA_SOURCES,key))return '';
 const [section,field]=key.split('.');
 const value=session?.[section]?.[field];
 if(typeof value!=='string')return '';
 return isFichaName(key)?value.trim().replace(/\s+/g,' '):value.trim().replace(/\r\n/g,'\n');
}

export function contentHasText(node){
 return Boolean(node?.text?.trim())||Boolean(node?.content?.some(contentHasText));
}

async function applyText(project,session,key,fieldId,text,fromFicha){
 const coverName=fromFicha&&isFichaName(key)&&fieldId===COVER_NAME_FIELD;
 const next=structuredClone(project);
 const page=next.pages.find(p=>!p.locked&&(p.number>1||coverName)&&p.fields.some(f=>f.id===fieldId));
 if(!page)throw Error('Escolha um campo editável.');
 const field=page.fields.find(f=>f.id===fieldId);
 field.content={type:'doc',content:text.split(/\r?\n/).map(line=>line?{type:'paragraph',content:[{type:'text',text:line}]}:{type:'paragraph'})};
 field.category='personalizado_atendimento';
 next.integration??={origin:null,bindings:[]};
 next.integration.bindings=next.integration.bindings.filter(b=>b.field_id!==fieldId);
 next.integration.bindings.push({block:key,page:page.number,field_id:fieldId,source_revision:session.revision,
  source_hash:await textHash(text),...(fromFicha?{source_kind:'ficha'}:{})});
 return next;
}

export async function applyBlock(project,session,block,fieldId){
 const entry=session.paginas?.[block];
 if(!entry?.aprovada||!entry.texto?.trim())throw Error('Somente texto salvo e aprovado pode ser aplicado.');
 return applyText(project,session,block,fieldId,entry.texto,false);
}

export async function applyFicha(project,session,key,fieldId,shownValue){
 const value=fichaValue(session,key);
 if(!value||value!==shownValue)throw Error('A resposta da ficha foi alterada. Confira o valor atual antes de aplicar.');
 return applyText(project,session,key,fieldId,value,true);
}
