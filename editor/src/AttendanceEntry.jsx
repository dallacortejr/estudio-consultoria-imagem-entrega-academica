import React,{useEffect,useState} from 'react';
import {unzipSync,strFromU8} from 'fflate';
import {createAttendanceClient} from './attendance-api.mjs';
import {cleanTemplate,draftKey} from './attendance-model.mjs';
import {validateProject} from './model.mjs';
import {upgradeProject} from './layers-model.mjs';

export async function readProjectFile(file){
 if(file.size>256*1024*1024)throw Error('Arquivo maior que 256 MB.');
 if(!file.name.toLowerCase().endsWith('.zip')){if(file.size>12*1024*1024)throw Error('JSON maior que 12 MB.');return JSON.parse(await file.text());}
 let total=0,count=0;const files=unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:f=>{total+=f.originalSize;if(++count>1000||total>256*1024*1024||f.originalSize>40*1024*1024)throw Error('ZIP excede os limites.');if(f.name==='projeto.json'&&f.originalSize>12*1024*1024)throw Error('JSON maior que 12 MB.');return f.name==='projeto.json';}});
 if(!files['projeto.json'])throw Error('ZIP sem projeto.json.');return JSON.parse(strFromU8(files['projeto.json']));
}

export async function attendanceManifest(client,record,fallback){
 if(!record.project.visual_model)return fallback;
 const manifest=await client.resourceJson('layer-manifest.json');
 for(const p of manifest.pages)if(p.number!==1||manifest.layout_version===1)p.template=client.resourceUrl('layer-pages/'+String(p.number).padStart(2,'0')+'.json');
 return manifest;
}

async function legacyJson(name) {
 const response=await fetch('./'+name);
 if (!response.ok) throw Error('Referência histórica indisponível nesta instalação.');
 return response.json();
}

async function openRecord(entry,record){
 const {client}=entry;
 const manifest=await attendanceManifest(client,record,null) ?? await legacyJson('layer-manifest.json');
 const seed=manifest.layout_version===1 ? await client.resourceJson('model-base.json') : await legacyJson('seed.json');
 return {...entry,seed,manifest,record,key:draftKey(client.owner,entry.sid)};
}

async function createFromModel(client,id){
 try{return await client.fromModel(id);}catch(e){if(e.status===409)return client.load();throw e;}
}

export function AttendanceEntry({sid,Editor}){
 const [context,setContext]=useState(null),[error,setError]=useState(''),[waiting,setWaiting]=useState(null),[busy,setBusy]=useState(false);
 const [modelChoice,setModelChoice]=useState('');
 useEffect(()=>{let live=true;
 (async()=>{const client=createAttendanceClient(sid,window.location);
 const session=await client.session();
 const entry={sid,client,session};let record;
 if(new URLSearchParams(window.location.search).get('work')==='1'){record=await client.openWorking();}else try{record=await client.load();}catch(e){
  if(e.status!==404)throw e;
  const options=await client.modelOptions();
  if(options.models.length>1){
   if(live){setWaiting({...entry,models:options.models});setModelChoice(options.default_id);}
   return;
  }
  if(options.models.length===1){record=await createFromModel(client,options.default_id);}
  else{
   const template=await client.latestTemplate();
   if(!template.project){if(live)setWaiting(entry);return;}
   try{record=await client.create(template.project);}catch(err){if(err.status!==409)throw err;record=await client.load();}
  }
 }
 const ready=await openRecord(entry,record);if(live)setContext(ready);
 })().catch(e=>{if(live)setError(e.message)});return()=>{live=false};},[sid]);
 async function selectModel(event){
  event.preventDefault();
  if(!waiting||busy||!modelChoice)return;
  setBusy(true);setError('');
  try{setContext(await openRecord(waiting,await createFromModel(waiting.client,modelChoice)));}catch(e){setError(e.message);}finally{setBusy(false);}
 }
 async function installApproved(event){const file=event.target.files?.[0];event.target.value='';if(!file||!waiting)return;
 if(!confirm('Instalar os materiais do mapa 008/revisão 018 somente nesta conta? Confirme que são materiais da própria consultora. Novos atendimentos começarão sem fotos de clientes anteriores.'))return;
 setBusy(true);setError('');try{const {client}=waiting;const installed=await client.installModel(file);setContext(await openRecord(waiting,await createFromModel(client,installed.id)));}catch(e){setError(e.message)}finally{setBusy(false)}}
 async function importBase(event){const f=event.target.files?.[0];event.target.value='';if(!f||!waiting)return;setBusy(true);setError('');try{
 const raw=await readProjectFile(f),{client}=waiting;
 const [seed,manifest]=await Promise.all(['seed.json','layer-manifest.json'].map(legacyJson));
 if(!confirm('Usar somente layout e padrões desta cópia? Textos pessoais serão limpos e imagens ocultadas. O arquivo original não muda.'))return;
 if(raw.version<3)localStorage.setItem(draftKey(client.owner,sid)+':before-v3:'+Date.now(),JSON.stringify(raw));
 const project=cleanTemplate(upgradeProject(validateProject(raw,seed),manifest));
 let record;try{record=await client.create(project)}catch(e){if(e.status!==409)throw e;record=await client.load();}
 setContext(await openRecord(waiting,record));
 }catch(e){setError(e.message)}finally{setBusy(false)}}
 if(context)return <Editor attendance={context}/>;
 return <main><h1>Editor visual do atendimento</h1>{error&&<p role="alert">{error}</p>}{waiting?.models?<form onSubmit={selectModel}><label>Modelo do dossiê<select value={modelChoice} onChange={event=>setModelChoice(event.target.value)} disabled={busy}>{waiting.models.map(model=><option key={model.id} value={model.id}>{model.label} · {model.pages} páginas</option>)}</select></label><button disabled={busy||!modelChoice}>Criar dossiê</button></form>:waiting?<><p>Nenhum outro atendimento desta conta possui projeto visual. Escolha uma base: somente layout e textos classificados como padrão serão reutilizados.</p><label>Instalar modelo aprovado desta consultora (mapa 008 / visual 018)<input type="file" accept=".zip" disabled={busy} onChange={installApproved}/></label><label>Importar base JSON ou ZIP (sem transferir fotos)<input type="file" accept=".json,.zip" disabled={busy} onChange={importBase}/></label></>:!error&&<p>Autenticando e abrindo o dossiê…</p>}<p>O modo local e seus rascunhos permanecem separados. <a href="/">Abrir modo local</a></p></main>;
}
