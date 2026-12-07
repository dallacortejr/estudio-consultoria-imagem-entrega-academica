import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import {webcrypto} from 'node:crypto';
import {JSDOM,VirtualConsole} from 'jsdom';import {cleanTemplate,draftKey} from '../src/attendance-model.mjs';
import {editorBundle} from './editor-bundle.mjs';
const root=new URL('../',import.meta.url),read=async p=>fs.readFile(new URL(p,root),'utf8');
async function open(sid,rows,storage={},account='A',choose=null){
 const vc=new VirtualConsole(),errors=[];vc.on('jsdomError',e=>{if(!String(e.message).includes('Not implemented'))errors.push(e.message)});
 const dom=new JSDOM('<!doctype html><div id="root"></div>',{url:'http://127.0.0.1:3020/?sid='+sid,pretendToBeVisual:true,runScripts:'outside-only',virtualConsole:vc}),w=dom.window,calls=[];
 w.structuredClone=structuredClone;w.TextEncoder=TextEncoder;Object.defineProperty(w.crypto,'subtle',{value:webcrypto.subtle});w.ResizeObserver=class{observe(){}disconnect(){}};w.URL.createObjectURL=()=> 'blob:test';w.URL.revokeObjectURL=()=>{};w.confirm=()=>true;
 for(const [k,v] of Object.entries(storage))w.localStorage.setItem(k,v);
 w.fetch=async(url,options={})=>{const u=new URL(String(url),w.location.href);calls.push([u.href,options]);if(u.port==='8000'){
 assert.equal(options.credentials,'include');assert.equal(options.headers?.['X-Revision-Token'],undefined);
 let data,status=200;const r=rows[sid];
 if(u.pathname==='/auth/me')data={consultant:{id:account,logo:r.profileLogo??null},csrf:'csrf-'+account};
 else if(u.pathname==='/visual-models/options')data=r.options??{models:[{id:'synthetic-model',pages:65,label:'Modelo sintético'}],default_id:'synthetic-model'};
 else if(u.pathname.endsWith('/resources/model-base.json'))data=r.seed??r.project;
 else if(u.pathname.endsWith('/resources/layer-manifest.json')){data=structuredClone(r.catalog??syntheticCatalog(r.project));for(const p of data.pages)for(const i of [...p.images,...p.graphics]){i.originalMarkup='';i.layerMarkup='';delete i.thumbnail;}}
 else if(/\/resources\/layer-pages\/\d{2}\.json$/.test(u.pathname))data={defs:'',sequence:[{type:'static',markup:'<rect width="1440" height="810" fill="#e7e8eb"/>'},...r.project.pages[Number(u.pathname.match(/(\d{2})\.json$/)[1])-1].layers.map(id=>({type:'image',id}))]};
 else if(u.pathname.endsWith('/visual-project/from-model')){assert.equal(u.searchParams.get('model_id'),r.project.visual_model.id);delete r.uncreated;data=r;status=201;}
 else if(u.pathname.endsWith('/visual-project')&&r.uncreated){data={detail:'not found'};status=404;}
 else if(u.pathname===`/sessions/${sid}`)data={id:sid,revision:5,paginas:{Temperamento:{aprovada:true,texto:'Bloco aprovado '+sid}},...r.ficha};
 else if(u.pathname==='/knowledge')data={trechos:r.knowledge??[]};
 else if(options.method==='PUT'){assert.equal(options.headers['X-CSRF-Token'],'csrf-'+account);const b=JSON.parse(options.body);if(b.expected_revision!==r.revision){status=409;data={detail:'conflict'}}else{r.revision++;r.project=b.project;data=r}}
 else data=r;
 return new Response(JSON.stringify(data),{status});}
 assert.equal(u.pathname.startsWith('/api/revisions'),false,'Integrated mode must not obtain a local write token');
 try{return new Response(await read('public'+u.pathname))}catch{return new Response('',{status:404})}};
 w.eval(await editorBundle(w));
 const wait=async fn=>{for(let n=0;n<150;n++){if(fn())return;await new Promise(r=>setTimeout(r,20))}throw Error('UI condition timed out: '+w.document.body.textContent.slice(0,1000))};
 const button=t=>[...w.document.querySelectorAll('button')].find(e=>e.textContent===t),select=t=>[...w.document.querySelectorAll('label')].find(e=>e.textContent.startsWith(t))?.querySelector('select'),change=(el,v)=>{assert(el);el.value=v;el.dispatchEvent(new w.Event('change',{bubbles:true}))};
 if(choose){await wait(()=>!!select('Modelo do dossiê'));change(select('Modelo do dossiê'),choose);button('Criar dossiê').click();}
 await wait(()=>!!button('Salvar no atendimento'));
 return {w,dom,calls,errors,wait,button,select,change,changeAccount:next=>{account=next},key:draftKey(account,sid),snapshot:()=>JSON.parse(w.localStorage.getItem(draftKey(account,sid))),storage:()=>Object.fromEntries(Array.from({length:w.localStorage.length},(_,n)=>{const k=w.localStorage.key(n);return [k,w.localStorage.getItem(k)]}))};
}
function syntheticCatalog(project) {
 return { layout_version: 1, source: project.source, pages: project.pages.map(page => ({
  number: page.number, title: page.title, chapter: page.chapter,
  fieldIds: page.fields.map(field => field.id),
  images: page.images.map(image => ({ id: image.id, name: image.name })), graphics: [],
 })) };
}

async function data() {
 const fields = ['t001', 't002'].map((suffix, index) => ({
  id: 'guia-p02-' + suffix, x: 55, y: 30 + index * 45, width: 200, height: 30,
  fontFamily: 'Montserrat', fontSize: 36, lineHeight: 1.2, align: 'left',
  color: '#333333', bold: false, italic: false, category: 'personalizado_atendimento',
  role: 'texto', originalFont: '',
  content: { type: 'doc', content: [{ type: 'paragraph' }] },
 }));
 const image = { id: 'guia-p02-i001', sourceId: 'guia-p02-i001', asset: 'original',
  name: 'Foto sintética', x: 285, y: 60, width: 100, height: 100, fit: 'contain', zoom: 1,
  panX: 0, panY: 0, keepRatio: true, order: 0, visible: false, locked: false, rotation: 0, opacity: 1 };
 const pages = Array.from({ length: 65 }, (_, index) => ({
  number: index + 1, title: 'Página ' + (index + 1), chapter: 'Teste', locked: index === 0,
  fields: index === 1 ? fields : [], images: index === 1 ? [image] : [],
  graphics: [], layers: index === 1 ? [image.id] : [],
 }));
 const project = cleanTemplate({ format: 'dossie-text-editor', version: 3, source: 'a'.repeat(64),
  dimensions: [508, 285.75], pages });
 const seed = structuredClone(project);
 project.visual_model = { id: 'synthetic-model', mapping_revision: 8, visual_revision: 18 };
 return { id: 'P-A', owner: 'A', sid: 'S-A', revision: 1, project, seed };
}

test('visual guide applies only to a selected empty field and saves a separate revision',async()=>{
 const record=await data(),page=record.project.pages.find(p=>p.number===2);
 const [first,second]=page.fields;
 const content=text=>({type:'doc',content:[{type:'paragraph',content:[{type:'text',text}]}]});
 first.content=content('Texto existente');
 second.category='personalizado_atendimento';
 record.project.integration={origin:null,bindings:[{block:'Temperamento',page:2,field_id:second.id,source_revision:5,source_hash:'a'.repeat(64)}]};
 const rows={'S-A':record};
 let a=await open('S-A',rows);
 try{
  a.change(a.select('Escolher campo'),first.id);
  await a.wait(()=>a.select('Escolher campo').value===first.id);
  assert.equal(a.w.document.querySelector('.visual-text-guide'),null);
  a.change(a.select('Escolher campo'),second.id);
  const guide=()=>a.w.document.querySelector('.visual-text-guide');
  await a.wait(()=>guide()?.textContent.includes(second.id)&&guide()?.textContent.includes('Bloco aprovado S-A'));
  record.ficha={revision:6};
  a.button('Aplicar ao rascunho').click();
  await a.wait(()=>a.w.document.body.textContent.includes('A ficha mudou desde'));
  assert.equal(record.revision,1);
  await a.wait(()=>a.button('Aplicar ao rascunho')&&!a.button('Aplicar ao rascunho').disabled);
  a.button('Aplicar ao rascunho').click();
  await a.wait(()=>a.w.document.body.textContent.includes('Texto aplicado ao rascunho'));
  assert.equal(record.revision,1);
  assert.deepEqual(second.content,{type:'doc',content:[{type:'paragraph'}]});
  a.button('Salvar no atendimento').click();
  await a.wait(()=>record.revision===2);
  assert.deepEqual(record.project.pages[1].fields[0].content,content('Texto existente'));
  assert.deepEqual(record.project.pages[1].fields[1],{...second,content:content('Bloco aprovado S-A'),category:'personalizado_atendimento'});
  a.w.close();
  a=await open('S-A',rows);
  assert.equal(record.revision,2);
  assert.deepEqual(record.project.pages[1].fields[1].content,content('Bloco aprovado S-A'));
 }finally{a.w.close();}
});

test('visual guide distinguishes confirmed and pending color diagnoses',async()=>{
 const record=await data(),sample=record.project.pages[1].fields[0];
 record.project.visual_model={id:'shared-layout-069-r106',mapping_revision:8,visual_revision:18};
 record.project.pages=Array.from({length:69},(_,i)=>({
  number:i+1,title:'Página '+(i+1),chapter:'Teste',locked:false,
  fields:[{...sample,category:'personalizado_atendimento',id:i===62?'guia-p63-t003':'guia-p'+String(i+1).padStart(2,'0')+'-t001',
   content:{type:'doc',content:[i===62?{type:'paragraph'}:{type:'paragraph',content:[{type:'text',text:'Preenchido'}]}]}}],
  images:[],graphics:[],layers:[]
 }));
 record.seed=structuredClone(record.project);
 delete record.seed.visual_model;
 record.catalog={layout_version:1,source:record.project.source,pages:record.project.pages.map(p=>({
  number:p.number,title:p.title,chapter:p.chapter,fieldIds:p.fields.map(f=>f.id),images:[],graphics:[]
 }))};
 record.knowledge=[{fonte:'07_maquiagem_acessorios.md',secao:'Maquiagem por cartela',texto:'- A maquiagem **repete os pigmentos naturais** da pessoa. - **Verão:** rosados e malvas. - **Outono:** terrosos. - **Inverno:** vermelhos frios. - **Primavera:** corais. - **Quantidade de cor:** prefira o equilíbrio.'}];
 for(const confirmed of [false,true]){
  record.ficha={questionario:{cosmeticos_cores:'Prefere tons rosados.'},avaliacao:{coloracao:{cartela:'Verão Frio',confirmada_pelo_consultor:confirmed?'sim':''}}};
  const a=await open('S-A',{'S-A':record});
  try{
   a.button('Copilota · Preencher textos pendentes').click();
   const message=confirmed?'experimente rosados e malvas':'Confirme a cartela';
   await a.wait(()=>a.w.document.querySelector('.visual-text-guide')?.textContent.includes(message));
   const guide = a.w.document.querySelector('.visual-text-guide');
   assert.doesNotMatch(guide.textContent, /Outono|Inverno|Primavera|pigmentos naturais|Quantidade de cor/);
   if (confirmed) assert.match(guide.textContent, /Prefere tons rosados/);
   assert.equal(a.select('Ir à página').value,'63');
   assert.equal(Boolean(a.button('Aplicar ao rascunho')),confirmed);
   assert.equal(record.revision,1);
  }finally{a.w.close();}
 }
});

test('integrated UI maps approved block, saves and reopens latest revision; two attendances and local draft remain independent',async()=>{
 const rows={'S-A':await data(),'S-B':await data()},local='LOCAL_DRAFT_UNCHANGED';let a=await open('S-A',rows,{'dossie-text-editor-v1':local});
 try{
 a.change(a.select('Bloco aprovado'),'Temperamento');a.change(a.select('Campo de destino'),'guia-p02-t001');a.button('Aplicar texto aprovado').click();
 await a.wait(()=>a.w.document.body.textContent.includes('Texto aplicado ao rascunho'));a.button('Salvar no atendimento').click();await a.wait(()=>rows['S-A'].revision===2);await new Promise(r=>setTimeout(r,450));
 assert(rows['S-A'].project.pages[1].fields[0].content.content[0].content[0].text.includes('S-A'));assert.equal(rows['S-B'].revision,1);assert.equal(a.w.localStorage.getItem('dossie-text-editor-v1'),local);
 const saved=a.storage();a.w.close();a=await open('S-A',rows,saved);await new Promise(r=>setTimeout(r,450));assert.equal(a.snapshot().revision,2);assert.equal(a.snapshot().project.integration.bindings.length,1);
 const b=await open('S-B',rows,a.storage());try{await new Promise(r=>setTimeout(r,450));assert.equal(b.snapshot().revision,1);assert.equal(b.snapshot().project.integration.bindings.length,0);assert.equal(b.w.localStorage.getItem(a.key),a.w.localStorage.getItem(a.key));assert.equal(b.errors.length,0)}finally{b.w.close()}
 assert.equal(a.errors.length,0);
 }finally{a.w.close()}
});

test('conflict keeps draft and requires explicit recovery on reopening without replacing saved local work',async()=>{
 const rows={'S-A':await data()},p=structuredClone(rows['S-A'].project);p.pages[1].fields[0].content={type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'RASCUNHO_PRESERVADO'}]}]};
 const key=draftKey('A','S-A'),saved=JSON.stringify({project:p,revision:1,lastExport:''});rows['S-A'].revision=2;
 const a=await open('S-A',rows,{[key]:saved,'dossie-text-editor-v1':'LOCAL'});
 try{await new Promise(r=>setTimeout(r,450));assert.equal(a.w.localStorage.getItem(key),saved);assert(a.button('Salvar no atendimento').disabled);
 a.button('Recuperar rascunho').click();await new Promise(r=>setTimeout(r,450));assert.equal(a.snapshot().revision,1);a.button('Salvar no atendimento').click();await a.wait(()=>a.w.document.body.textContent.includes('Conflito de revisão'));
 assert.equal(rows['S-A'].revision,2);assert(a.w.localStorage.getItem(key).includes('RASCUNHO_PRESERVADO'));assert.equal(a.w.localStorage.getItem('dossie-text-editor-v1'),'LOCAL');assert(Object.keys(a.storage()).some(k=>k.startsWith(key+':backup:')));
 }finally{a.w.close()}
});


test('changing account masks the previous attendance on focus and keeps its scoped draft',async()=>{
 const rows={'S-A':await data()},a=await open('S-A',rows);
 try{await new Promise(r=>setTimeout(r,450));const saved=a.w.localStorage.getItem(a.key);a.changeAccount('B');a.w.dispatchEvent(new a.w.Event('focus'));await a.wait(()=>a.w.document.body.textContent.includes('Sessão do atendimento indisponível'));assert.equal(a.button('Salvar no atendimento'),undefined);assert.equal(a.w.localStorage.getItem(a.key),saved);assert.equal(a.w.localStorage.getItem(draftKey('B','S-A')),null);assert.equal(rows['S-A'].revision,1)}finally{a.w.close()}
});

test('new approved attendance uses authenticated reference and empty frames; unused choice saves and reopens',async()=>{
 const record=await data();record.uncreated=true;record.project.visual_model={id:'synthetic-model',mapping_revision:8,visual_revision:18};
 const logo='a'.repeat(64)+'.png';record.project.resources={logo};record.profileLogo='data:image/png;base64,other';
 const pg=record.project.pages.find(p=>p.images.length),image=pg.images[0];image.name='Foto da cliente — análise';image.slot={role:'foto_cliente',kind:'image',state:'empty',required:true,scope:'same_account'};
 const rows={'S-A':record};let a=await open('S-A',rows);
 try{
  const marks=[...a.w.document.querySelectorAll('img.brand-lower,img.brand-copy')];
  assert.equal(marks.length,2);assert(marks.every(mark=>mark.src.endsWith('/resources/'+logo)));
  a.change(a.select('Ir à página'),String(pg.number));await a.wait(()=>!!a.button('Imagens')&&!a.button('Imagens').disabled);a.button('Imagens').click();
  await a.wait(()=>!!a.w.document.querySelector('[aria-label="Campos de imagem pendentes"]'));
  a.change(a.select('Escolher imagem'),image.id);await a.wait(()=>!!a.button('Não utilizar neste atendimento'));
  a.button('Não utilizar neste atendimento').click();await a.wait(()=>!a.w.document.querySelector('[aria-label="Campos de imagem pendentes"]'));
  a.button('Salvar no atendimento').click();await a.wait(()=>record.revision===2);await new Promise(r=>setTimeout(r,450));
  assert.equal(record.project.pages[pg.number-1].images[0].slot.state,'unused');
  assert(a.calls.some(([url])=>new URL(url).pathname.endsWith('/from-model')));assert(a.calls.some(([url])=>url.endsWith('/resources/layer-manifest.json')));
  const saved=a.storage();a.w.close();a=await open('S-A',rows,saved);await new Promise(r=>setTimeout(r,450));
  assert.equal(a.snapshot().project.pages[pg.number-1].images[0].slot.state,'unused');assert.equal(a.errors.length,0);
 }finally{a.w.close()}
});

test('logo pending identifies the profile setup without displaying an unsaved mark',async()=>{
 const record=await data();const a=await open('S-A',{'S-A':record});
 try{
  assert.equal(a.w.document.querySelectorAll('img.brand-lower,img.brand-copy').length,0);
  assert(a.w.document.querySelector('summary').textContent.includes('símbolo interno pendente'));
  assert(a.w.document.body.textContent.includes('Conta → Perfil'));
 }finally{a.w.close()}
});

test('new attendance selects a 69-page model, maps the last field and reopens that model',async()=>{
 const record=await data(),sample=record.project.pages[1].fields[0];
 record.project.source='a'.repeat(64);
 record.project.visual_model={id:'test-69',mapping_revision:8,visual_revision:18};
 record.project.pages=Array.from({length:69},(_,i)=>({number:i+1,title:'Página '+(i+1),chapter:'Teste',
  locked:false,fields:[{...sample,id:'guia-p'+String(i+1).padStart(2,'0')+'-t001'}],images:[],graphics:[],layers:[]}));
 record.seed=structuredClone(record.project);
 delete record.seed.visual_model;
 record.catalog={layout_version:1,source:record.project.source,pages:record.project.pages.map(p=>({
  number:p.number,title:p.title,chapter:p.chapter,fieldIds:p.fields.map(f=>f.id),images:[],graphics:[]
 }))};
 record.uncreated=true;
 record.options={models:[{id:'default',pages:65,label:'Base compartilhada 007'},{id:'test-69',pages:69,label:'Modelo sintético'}],default_id:'default'};
 const rows={'S-A':record};
 let a=await open('S-A',rows,{},'A','test-69');
 try{
  assert.equal(a.select('Ir à página').options.length,69);
  a.change(a.select('Ir à página'),'69');
  a.button('Ver base limpa').click();
  await a.wait(()=>!!a.button('Voltar à edição'));
  a.button('Voltar à edição').click();
  a.change(a.select('Bloco aprovado'),'Temperamento');
  a.change(a.select('Página de destino'),'69');
  a.change(a.select('Campo de destino'),'guia-p69-t001');
  a.button('Aplicar texto aprovado').click();
  await a.wait(()=>a.w.document.body.textContent.includes('Texto aplicado ao rascunho'));
  a.button('Salvar no atendimento').click();
  await a.wait(()=>record.revision===2);
  assert.equal(record.project.integration.bindings[0].page,69);
  a.w.close();
  a=await open('S-A',rows);
  assert.equal(a.select('Ir à página').options.length,69);
  assert(!a.calls.some(([url])=>url.includes('/visual-models/options')));
  assert.equal(a.errors.length,0);
 }finally{a.w.close();}
});


test('previews ficha text, confirms replacement and warns about changes after saving',async()=>{
 const rows={'S-A':await data()};
 rows['S-A'].ficha={cliente:{nome:'Pessoa Fictícia',email:'privado@example.invalid'},
  questionario:{objetivo:'Quero experimentar novas combinações.',estampas:'Estampas geométricas.'}};
 const geometry=structuredClone(rows['S-A'].project.pages[1].fields[0]);
 let a=await open('S-A',rows);
 try{
  const options=[...a.select('Resposta da ficha').options].map(option=>option.textContent);
  assert(options.includes('Objetivo de imagem')&&options.includes('Preferências de estampas'));
  assert(!options.some(label=>label.includes('E-mail')));
  a.change(a.select('Resposta da ficha'),'questionario.objetivo');
  a.change(a.select('Campo de destino'),'guia-p02-t001');
  assert(a.w.document.body.textContent.includes('Quero experimentar novas combinações.'));
  a.button('Aplicar resposta da ficha').click();
  await a.wait(()=>a.w.document.body.textContent.includes('Texto aplicado ao rascunho'));
  a.button('Salvar no atendimento').click();
  await a.wait(()=>rows['S-A'].revision===2);
  let saved=rows['S-A'].project;
  const updated=saved.pages[1].fields[0];
  for(const property of ['x','y','width','height','fontFamily','fontSize','align','color','bold'])assert.deepEqual(updated[property],geometry[property]);
  assert.equal(saved.integration.bindings[0].source_kind,'ficha');
  assert.equal(saved.integration.bindings[0].block,'questionario.objetivo');

  rows['S-A'].ficha.questionario.objetivo='Objetivo revisto pela cliente.';
  a.button('Aplicar resposta da ficha').click();
  await a.wait(()=>a.w.document.body.textContent.includes('A resposta da ficha foi alterada.'));
  assert.equal(rows['S-A'].revision,2);
  await a.wait(()=>a.w.document.body.textContent.includes('Resposta da ficha alterada — confira antes de reaplicar'));
  let confirms=0;
  a.w.confirm=()=>{confirms++;return false;};
  a.button('Aplicar resposta da ficha').click();
  await a.wait(()=>confirms===1);
  assert.equal(rows['S-A'].revision,2);
  a.w.close();a=await open('S-A',rows);
  await a.wait(()=>a.w.document.body.textContent.includes('Resposta da ficha alterada — confira antes de reaplicar'));
  const content=rows['S-A'].project.pages[1].fields[0].content;
  assert.equal(content.content[0].content[0].text,'Quero experimentar novas combinações.');
  assert.equal(a.errors.length,0);
 }finally{a.w.close();}
});
