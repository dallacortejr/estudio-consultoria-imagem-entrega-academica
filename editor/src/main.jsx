import {VisualMediaHelp} from './VisualMediaHelp.jsx';
import {VisualTextGuide} from './VisualTextGuide.jsx';
import {isExample4, standard106} from './model-family.mjs';
import {RenderDocument} from './RenderDocument.jsx';
import {BaseLayout} from './BaseLayout.jsx';
import {ProjectResources} from './ProjectResources.jsx';
import {PhotoIntake} from './PhotoIntake.jsx';
import {EyebrowSimulation} from './EyebrowSimulation.jsx';
import {eyebrowTargets,placeEyebrows} from './eyebrow-model.mjs';
import {HaircutReferences} from './HaircutReferences.jsx';
import {haircutSlots,placeHaircutReferences} from './haircut-model.mjs';
import {HairColorReferences} from './HairColorReferences.jsx';
import {composeHairColor,hairColorPage,placeHairColor} from './hair-color-model.mjs';
import {HairFinishReferences} from './HairFinishReferences.jsx';
import {hairFinishSlots,placeHairFinish} from './hair-finish-model.mjs';
import {JewelryReferences} from './JewelryReferences.jsx';
import {JEWELRY_ANCHOR, REFERENCE_PAGES, jewelryPreview, jewelrySlots, placeJewelry} from './jewelry-model.mjs';
import {useMakeupEditor} from './MakeupEditor.jsx';
import {GlassesComparison} from './GlassesComparison.jsx';
import {GLASSES_PAGE, glassesSlots, placeGlasses} from './glasses-model.mjs';
import {makeupBounds} from './makeup-model.mjs';
import {placePhotos} from './photo-placement.mjs';
import {resolveScene,textStyle} from './page-composition.mjs';
import {attendanceSid} from './attendance-api.mjs';
import {BIOTYPE_PAGE,biotypeLayer,biotypeFromFicha,biotypePreview,materializeBiotype,addBiotypeDiagram} from './biotype-model.mjs';
import {applyLocalizedGuidance,installLocalizedIllustration,localizedGoal,needsLocalizedIllustration} from './localized-goals.mjs';
import {LocalizedGoals} from './LocalizedGoals.jsx';
import {PersonalColor} from './PersonalColor.jsx';
import {COLOR_PAGE,personalColorPage,placeColorLandscape,placePersonalColor} from './personal-color-model.mjs';
import {MakeupChart} from './MakeupChart.jsx';
import {DemoBlushes} from './DemoBlushes.jsx';
import {MAKEUP_CHART_PAGE,makeupChartPage,placeMakeupChart} from './makeup-chart-model.mjs';
import {Moodboard} from './Moodboard.jsx';
import {ColorReference} from './ColorReference.jsx';
import {LookReferences} from './LookReferences.jsx';
import {PrintReferences} from './PrintReferences.jsx';
import {placePrintAsset,printTargets} from './print-model.mjs';
import {StoneReferences} from './StoneReferences.jsx';
import {placeStone,stoneTargets} from './stone-model.mjs';
import {LookSeriesPicker} from './LookSeriesPicker.jsx';
import {looksByTone,looksTitleField,prepareLookSeries,seriesTitle,toggleLookTone,visiblePages} from './look-series.mjs';
import {composeLooks,lookPage,restoreOpeningPhoto} from './look-reference-model.mjs';
import {colorReferencePage,colorObservations,confirmColorAdvice,fixedColorField,mergeColorDefaults,needsColorDefaults,setColorOrientation} from './color-reference-model.mjs';
import {MOODBOARD_PAGE,moodboardPage,placeMoodboardImage,updateMoodboardTitle} from './moodboard-model.mjs';
import {AttendanceEntry,readProjectFile} from './AttendanceEntry.jsx';
import {BlockMapping} from './BlockMapping.jsx';
import {cleanTemplate,applyBlock,applyFicha,contentHasText} from './attendance-model.mjs';
import {ensureFontAvailable,fontNotice,BUNDLED_FONTS} from './font-catalog.mjs';
import './fonts.css';
import {useLayerEditing as useImageEditing} from './LayerEditor.jsx';
import {defaultLayers,newImage,upgradeProject} from './layers-model.mjs';
import React,{useState,useRef,useEffect,useCallback,useMemo} from 'react';
import {createRoot} from 'react-dom/client';
import {useEditor,EditorContent} from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Moveable from 'react-moveable';
import {validateProject,clone,makeField,fieldWarnings,FONTS} from './model.mjs';
import './style.css';
import {syncEditable,syncDocument,userDocumentChanged} from './editor-sync.mjs';
const U=72/25.4,LOCAL_KEY='dossie-text-editor-v1';
function downloadJson(contents,filename){
 const url=URL.createObjectURL(new Blob([contents],{type:'application/json'}));
 const link=document.createElement('a');
 link.href=url;
 link.download=filename;
 link.click();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function Box({field,selected,onSelect,onChange,onEditor,onOverflow,showOutline=false}){
 const host=useRef(null),currentField=useRef(field);currentField.current=field;
 const editor=useEditor({extensions:[StarterKit.configure({link:false})],content:field.content,editable:selected,editorProps:{attributes:{'aria-label':`Texto ${field.id}`}},onUpdate:({editor,transaction})=>{if(userDocumentChanged(editor,transaction,currentField.current.content))onChange({content:editor.getJSON()},'typing')}});
 useEffect(()=>{if(!editor)return;syncEditable(editor,selected);if(selected)onEditor(editor);},[editor,selected,onEditor]);
 useEffect(()=>{syncDocument(editor,field.content)},[editor,field.content]);
 useEffect(()=>{const el=host.current;if(!el)return;const check=()=>{const body=el.querySelector('.tiptap');onOverflow(field.id,!!body&&(body.scrollHeight>el.clientHeight+2||body.scrollWidth>el.clientWidth+2));};const observer=new ResizeObserver(check);observer.observe(el);if(el.firstElementChild)observer.observe(el.firstElementChild);check();return()=>observer.disconnect();},[field,editor,onOverflow]);
 return <div ref={host} id={field.id} data-field={field.id} className={`text-box ${selected?'selected':''}`} style={{...textStyle(field),...(showOutline?{color:'transparent'}:{})}} onPointerDown={e=>{e.stopPropagation();onSelect(field.id)}}><EditorContent editor={editor}/></div>;
}
function NumberControl({label,value,onChange,min,max,step=.1}){return <label>{label}<input type="number" key={value} defaultValue={Number(value.toFixed(2))} min={min} max={max} step={step} onBlur={e=>{const v=Number(e.target.value);if(e.target.value!==''&&Number.isFinite(v)&&v>=min&&v<=max)onChange(v);else e.target.value=value;}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/></label>}
function App({attendance=null}){
 const KEY=attendance?.key||LOCAL_KEY;
 const [haircutPreview,setHaircutPreview]=useState(null);
 const [hairColorPreview,setHairColorPreview]=useState(null);
 const [hairFinishPreview,setHairFinishPreview]=useState(null);
 const [jewelryPagePreview,setJewelryPagePreview]=useState(null);
 const [glassesPagePreview,setGlassesPagePreview]=useState(null);
 const [moodboardDraft,setMoodboardDraft]=useState(null);
 const [lookDraft,setLookDraft]=useState(null);
 const [printDraft,setPrintDraft]=useState(null);
 const [stoneDraft,setStoneDraft]=useState(null);
 const [markingMakeup,setMarkingMakeup]=useState(false);
 const remoteRevision=useRef(attendance?.record.revision||0),lastServer=useRef('');
 const [accessBlocked,setAccessBlocked]=useState(false);
 const [coverReference,setCoverReference]=useState(null);
 const [approved,setApproved]=useState(null),[loadingBase,setLoadingBase]=useState(false);
 const [recovery,setRecovery]=useState(null),[linkedSession,setLinkedSession]=useState(attendance?.session||null);
 function backupDraft(){const old=localStorage.getItem(KEY);if(old)localStorage.setItem(KEY+':backup:'+Date.now(),old);}
 function downloadPendingDraft(){
  const saved=localStorage.getItem(KEY);
  if(saved)downloadJson(saved,`dossie-rascunho-pendente-${attendance.sid}.json`);
 }

 const remoteError=useCallback(e=>{setError(e.message);if(e.status===401)setAccessBlocked(true)},[]);
 const refreshBlocks=useCallback(async()=>{try{setLinkedSession(await attendance.client.session());setAccessBlocked(false)}catch(e){remoteError(e)}},[attendance,remoteError]);
 useEffect(()=>{if(!attendance)return;const check=()=>void refreshBlocks();window.addEventListener('focus',check);return()=>window.removeEventListener('focus',check)},[attendance,refreshBlocks]);
 async function generateDelivery(kind){if(JSON.stringify(ref.current)!==lastServer.current||biotypePreview(ref.current,linkedSession)?.needsSave){setError('Salve as alterações no atendimento antes de gerar ou exportar.');return;}setSaving(true);try{let blob,name;if(kind==='package'){blob=await attendance.client.completePackage();name='atendimento-completo.zip'}else{const result=await attendance.client.artifact(remoteRevision.current,kind);blob=await attendance.client.downloadArtifact(result.id);name=(attendance.record.working?'dossie-em-andamento':'dossie-revisao-'+result.revision)+(kind==='pdf'?'.pdf':kind==='review-pdf'?'-conferencia.pdf':'-checklist.zip')}const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),5000);setStatus('Arquivo pronto: '+name);}catch(e){remoteError(e)}finally{setSaving(false)}}
 async function applyLinkedText(kind,key,id,preview){
  try{
   const latest=await attendance.client.session();
   setLinkedSession(latest);
   const current=ref.current;
   const page=current.pages.find(item=>item.fields.some(field=>field.id===id));
   const field=page?.fields.find(item=>item.id===id);
   if(!field||fixedColorField(page,field))throw Error('Escolha um campo editável.');
   const next=kind==='ficha'?await applyFicha(current,latest,key,id,preview):await applyBlock(current,latest,key,id);
   if(current!==ref.current)throw Error('O rascunho mudou durante a conferência. Escolha o campo novamente.');
   if(contentHasText(field.content)&&!confirm('Substituir o texto desta caixa? A formatação e a posição serão preservadas.'))return;
   commit(next);
   changePage(page.number);
   setSelected(id);
   setError('');
   setStatus('Texto aplicado ao rascunho. Confira os avisos e salve no atendimento.');
  }catch(e){remoteError(e);}
 }

 const previewNumber = attendance ? Number(new URLSearchParams(location.search).get('preview')) : 0;
 const requestedPage = attendance && Number.isInteger(previewNumber) ? visiblePages(attendance.record.project)[previewNumber-1]?.number : null;
 const [fontBusy,setFontBusy]=useState(false),[migrationBackup,setMigrationBackup]=useState(false),[manifest,setManifest]=useState(null),[,setSeed]=useState(null),[project,setProject]=useState(null),[page,setPage]=useState(Number.isInteger(requestedPage)&&requestedPage>=1&&requestedPage<=attendance?.seed.pages.length?requestedPage:2),[selected,setSelected]=useState(null),[scale,setScale]=useState(.35),[original,setOriginal]=useState(false),[status,setStatus]=useState('Carregando…'),[error,setError]=useState(''),[overflow,setOverflow]=useState({}),[,setHistoryTick]=useState(0),[activeEditor,setActiveEditor]=useState(null),[target,setTarget]=useState(null),[documentEpoch,setDocumentEpoch]=useState(0),[revisionName,setRevisionName]=useState('Cópia de trabalho'),[revisionInfo,setRevisionInfo]=useState(null),[saving,setSaving]=useState(false),[templateInfo,setTemplateInfo]=useState(null);
 const fontRequest=useRef(0),savedRevisionName=useRef(''),baseline=useRef(null),ref=useRef(null),seedRef=useRef(null),stage=useRef(null),file=useRef(null),history=useRef({past:[],future:[],group:'',time:0}),lastExport=useRef(''),drag=useRef(null),fitDone=useRef(false),moveable=useRef(null);
 const installRemote=useCallback(record=>{const next=upgradeProject(validateProject(record.project,seedRef.current),attendance.manifest);baseline.current=cleanTemplate(next);remoteRevision.current=record.revision;lastServer.current=JSON.stringify(next);lastExport.current=lastServer.current;ref.current=next;setProject(next);setRevisionName(record.working?'Dossiê em andamento':'Revisão '+record.revision);setDocumentEpoch(x=>x+1);setSelected(null);setActiveEditor(null);setOverflow({});},[attendance]);
 useEffect(()=>{if(attendance){try{const s=validateProject(attendance.seed,attendance.seed);seedRef.current=s;setSeed(s);setManifest(attendance.manifest);installRemote(attendance.record);const saved=localStorage.getItem(KEY);if(saved){const parsed=JSON.parse(saved);if(parsed.project?.version<3)localStorage.setItem(KEY+':before-v3',saved);const draft=upgradeProject(validateProject(parsed.project,s),attendance.manifest);if(JSON.stringify(draft)!==lastServer.current)setRecovery({...parsed,project:draft});}setStatus(attendance.record.working?'Dossiê em andamento. Salve para atualizar este atendimento.':'Dossiê aberto do atendimento.');}catch(e){setRecovery({invalid:true});setError('Não foi possível conferir o rascunho. Ele foi preservado. '+e.message)}return;}Promise.all(['./seed.json','./layer-manifest.json','./layer-example.json','./cover-manifest.json','./cover-fields.json'].map(url=>fetch(url).then(r=>{if(!r.ok)throw Error('Falha ao abrir os dados do editor.');return r.json()}))).then(([raw,m,example,cover,coverArt])=>{setCoverReference(coverArt);const s=validateProject(raw,raw);m.pages[0]=cover;setManifest(m);let draft=upgradeProject(validateProject(example,s),m);seedRef.current=s;setSeed(s);try{const saved=localStorage.getItem(KEY);if(saved){const parsed=JSON.parse(saved);if(parsed.project?.version<3&&!localStorage.getItem(KEY+'-before-v3')){try{localStorage.setItem(KEY+'-before-v3',saved)}catch{setError('Não foi possível guardar o backup anterior à migração. Exporte uma cópia do projeto.');}}setMigrationBackup(!!localStorage.getItem(KEY+'-before-v3'));draft=upgradeProject(validateProject(parsed.project,s),m);savedRevisionName.current=parsed.revisionName||'';lastExport.current=parsed.lastExport||'';setStatus('Cópia de trabalho recuperada deste navegador.');}else{lastExport.current=JSON.stringify(s);setStatus('Modelo inicial carregado.');}}catch{setError('Não foi possível recuperar a cópia local. O modelo inicial foi aberto; exporte para guardar os ajustes.');}baseline.current=clone(draft);ref.current=draft;setProject(draft);if(savedRevisionName.current)setRevisionName(savedRevisionName.current);}).catch(e=>setError(e.message));},[attendance,KEY,installRemote]);
 useEffect(()=>{if(!project||recovery)return;const timer=setTimeout(()=>{try{localStorage.setItem(KEY,JSON.stringify({project,lastExport:lastExport.current,revisionName,...(attendance?{revision:remoteRevision.current}:{} )}));setStatus(attendance?'Rascunho deste atendimento salvo no navegador; use Salvar no atendimento para criar uma revisão.':'Cópia de trabalho salva neste navegador. Exporte o JSON para guardar ou devolver os ajustes.');}catch{setStatus('Falha ao salvar neste navegador. Use Exportar projeto para guardar os ajustes.');}},400);return()=>clearTimeout(timer)},[project,revisionName,recovery,KEY,attendance]);
 useEffect(()=>{if(project&&!fitDone.current&&stage.current){fitDone.current=true;setScale(Math.max(.15,Math.min(1,(stage.current.parentElement.parentElement.clientWidth-60)/1440)));}},[project]);
 const commit=useCallback((next,group='')=>{if(next.integration)next.integration.bindings=next.integration.bindings.filter(b=>next.pages.some(p=>p.fields.some(f=>f.id===b.field_id)));if(JSON.stringify(next)===JSON.stringify(ref.current))return;const h=history.current,now=Date.now();if(!group||h.group!==group||now-h.time>900){h.past.push(ref.current);if(h.past.length>40)h.past.shift();}h.group=group;h.time=now;h.future=[];ref.current=next;setProject(next);setHistoryTick(x=>x+1);},[]);
 const seriesEnabled = !!project?.look_series || project?.visual_model?.id === standard106;
 const [seriesReady,setSeriesReady] = useState(false);
 useEffect(()=>{
  if (!attendance || !seriesEnabled || recovery) return;
  const controller = new AbortController();
  attendance.client.lookSeriesTones(controller.signal).then(({series})=>{
   if (controller.signal.aborted || !ref.current) return;
   setSeriesReady(Boolean(series));
   if (!series || ref.current.look_series?.palette===series.palette) return;
   commit(prepareLookSeries(ref.current,series));
   setLookDraft(null);
   setStatus('Cartela atualizada. Confira a nova sequência e salve no atendimento.');
  }).catch(error=>{if(!controller.signal.aborted){setSeriesReady(false);remoteError(error);}});
  return ()=>controller.abort();
 },[attendance,seriesEnabled,recovery,linkedSession?.revision,documentEpoch,commit,remoteError]);
 const navigation = project ? visiblePages(project) : [];
 useEffect(()=>{
  if (project && !visiblePages(project).some(item=>item.number===page)) changePage(47);
 },[project,page]);
 function selectLookTone(index,checked) {
  setLookDraft(null);
  commit(toggleLookTone(ref.current,index,checked));
 }
 async function applyPhotos(snapshot, rows, targets) {
  const assertCurrent=()=>{
   if(ref.current!==snapshot)throw Error('O rascunho mudou durante o envio. Confira os destinos novamente.');
  };
  const byId=new Map(targets.map(target=>[target.id,target]));
  const assignments=[];
  for(const row of rows){
   const assets=new Map();
   for(const id of row.slots){
    assertCurrent();
    const target=byId.get(id);
    if(!target)throw Error('O campo de foto já não está disponível.');
    const blob=target.requiresOriginal?row.file:row.blob;
    if(!blob)throw Error('A versão selecionada desta foto está indisponível.');
    if(!assets.has(blob))assets.set(blob,(await attendance.client.upload(blob)).filename);
    assignments.push({id,asset:assets.get(blob)});
   }
  }
  assertCurrent();
  commit(placePhotos(snapshot,assignments));
  changePage(byId.get(assignments[0].id).page);
  setError('');
  setStatus('Fotos inseridas no rascunho. Confira o enquadramento e salve no atendimento.');
 }
 async function applyEyebrows(snapshot, pair) {
  if (ref.current !== snapshot || !eyebrowTargets(snapshot)) throw Error('Confira novamente as molduras da página 16.');
  const assets = await attendance.client.uploadEyebrows(pair);
  if (ref.current !== snapshot) throw Error('O rascunho mudou durante o envio. Confira novamente a página 16.');
  commit(placeEyebrows(snapshot, assets));
  setError('');
  setStatus('Comparação inserida no rascunho. Salve no atendimento para criar uma revisão.');
 }
 function showHaircutPreview(selection) {
  if(!selection){setHaircutPreview(null);return;}
  const assets={}, urls={};
  for(const {slot,candidate} of selection.selections){
   const suggestion=selection.suggestions.find(item=>item.id===candidate);
   if(!suggestion||!/^[a-f0-9]{64}$/.test(candidate)||!/^[A-Za-z0-9+/]+={0,2}$/.test(suggestion.preview))return;
   const name=candidate+'.png';
   assets[slot]=name;
   urls[name]='data:image/png;base64,'+suggestion.preview;
  }
  setSelected(null);
  setHaircutPreview({snapshot:selection.snapshot,batch:selection.batch,selections:selection.selections,assets,urls});
 }
 async function applyHaircutReferences(preview) {
  if(ref.current!==preview.snapshot)throw Error('O rascunho mudou. Confira novamente as molduras.');
  const result=await attendance.client.approveHaircuts(preview.batch,preview.selections,remoteRevision.current);
  if(ref.current!==preview.snapshot)throw Error('O rascunho mudou durante a aprovação. Confira novamente as molduras.');
  commit(placeHaircutReferences(preview.snapshot,result.assets));
  setHaircutPreview(null);
  setError('');
  setStatus('Referências aprovadas no rascunho. Salve no atendimento para criar uma revisão.');
 }
 function showHairColorPreview(selection) {
  if(!selection){setHairColorPreview(null);return;}
  if(ref.current!==selection.snapshot||page!==18)throw Error('A página mudou. Confira as escolhas novamente.');
  setSelected(null);
  setHairColorPreview({
   ...selection,
   fichaRevision:linkedSession?.revision,
   page:composeHairColor(hairColorPage(selection.snapshot),selection.pair),
   urls:Object.fromEntries(Object.values(selection.pair).map(item=>[item.name,item.url])),
  });
 }
 async function applyHairColorReferences(preview) {
  if(ref.current!==preview.snapshot)throw Error('O rascunho mudou. Confira a composição novamente.');
  const {approval}=await attendance.client.approveHairColor(preview.request,remoteRevision.current);
  if(ref.current!==preview.snapshot)throw Error('O rascunho mudou durante a confirmação. Confira a composição novamente.');
  if(['photo','chart'].some(kind=>preview.request[kind]==='saved'&&approval[kind]!==preview.pair[kind].name)){
   throw Error('As imagens conferidas são diferentes das imagens da revisão salva. Selecione novamente.');
  }
  commit(placeHairColor(preview.snapshot,preview.pair,approval));
  setHairColorPreview(null);
  setError('');
  setStatus('Foto e cartela confirmadas no rascunho. Salve no atendimento para criar uma revisão.');
 }
 function showHairFinishPreview(selection) {
  if(!selection){setHairFinishPreview(null);return;}
  if(ref.current!==selection.snapshot||page!==19)throw Error('A página mudou. Confira os penteados e acessórios novamente.');
  const assets={},urls={};
  const selections=Object.entries(selection.chosen).map(([slot,item])=>{
   if(!/^[a-f0-9]{64}$/.test(item.id)||!/^[A-Za-z0-9+/]+={0,2}$/.test(item.preview)){
    throw Error('Uma referência da busca não está disponível.');
   }
   const asset=item.id+'.png';
   assets[slot]=asset;
   urls[asset]='data:image/png;base64,'+item.preview;
   return {slot,batch:item.batch,candidate:item.id};
  });
  const preview=placeHairFinish(selection.snapshot,assets);
  setSelected(null);
  setHairFinishPreview({snapshot:selection.snapshot,page:preview.pages[18],selections,urls});
 }
 async function applyHairFinishReferences(preview) {
  if(ref.current!==preview.snapshot)throw Error('O rascunho mudou. Confira a composição novamente.');
  const {assets}=await attendance.client.approveHairFinish(preview.selections,remoteRevision.current);
  if(ref.current!==preview.snapshot)throw Error('O rascunho mudou durante a confirmação. Confira a composição novamente.');
  commit(placeHairFinish(preview.snapshot,assets));
  setHairFinishPreview(null);
  setError('');
  setStatus('Finalização confirmada no rascunho. Salve no atendimento para criar uma revisão.');
 }
 function showJewelryPreview(selection) {
  if(!selection){setJewelryPagePreview(null);return;}
  if(ref.current!==selection.snapshot||!Object.hasOwn(REFERENCE_PAGES,page))throw Error('A página mudou. Confira as referências novamente.');
  const next=jewelryPreview(selection.snapshot,selection.chosen,page);
  setSelected(null);
  setJewelryPagePreview(next);
 }
 async function applyJewelryReferences(preview) {
  if(ref.current!==preview.snapshot)throw Error('O rascunho mudou. Confira a composição novamente.');
  const {assets}=await attendance.client.approveJewelry(preview.selections,remoteRevision.current,preview.page.number);
  if(ref.current!==preview.snapshot)throw Error('O rascunho mudou durante a confirmação. Confira a composição novamente.');
  if(preview.selections.some(({slot})=>assets[slot]!==preview.replacements[slot].asset)){
   throw Error('As imagens confirmadas diferem da prévia. Selecione as referências novamente.');
  }
  commit(placeJewelry(preview.snapshot,preview.replacements,preview.page.number));
  setJewelryPagePreview(null);
  setError('');
  setStatus('Acessórios confirmados no rascunho. Salve no atendimento para criar uma revisão.');
 }
 function showGlassesPreview(selection) {
  if(!selection){setGlassesPagePreview(null);return;}
  if(page!==GLASSES_PAGE||ref.current!==selection.snapshot)throw Error('O rascunho mudou. Confira a comparação novamente.');
  const next=placeGlasses(selection.snapshot,selection.selections);
  const urls=Object.fromEntries(Object.values(selection.selections).map(item=>[item.asset,'data:image/png;base64,'+item.portrait]));
  setSelected(null);
  setGlassesPagePreview({...selection,page:next.pages[GLASSES_PAGE-1],urls});
 }
 async function applyGlasses(preview) {
  if(ref.current!==preview.snapshot)throw Error('O rascunho mudou. Confira a comparação novamente.');
  const selections=Object.fromEntries(Object.entries(preview.selections).map(([id,item])=>[id,{portrait:item.portrait,mode:item.mode}]));
  const {assets}=await attendance.client.approveGlasses(selections,remoteRevision.current);
  if(ref.current!==preview.snapshot)throw Error('O rascunho mudou. Confira a comparação novamente.');
  if(Object.entries(preview.selections).some(([id,item])=>assets[id]?.asset!==item.asset||assets[id]?.mode!==item.mode)){
   throw Error('A resposta não corresponde à prévia. Confira a comparação novamente.');
  }
  commit(placeGlasses(preview.snapshot,preview.selections));
  setGlassesPagePreview(null);
  setError('');
  setStatus('Comparação aplicada ao rascunho. Salve no atendimento para criar uma revisão.');
 }
 const patch=useCallback((id,values,group='')=>{const next=clone(ref.current);const p=next.pages.find(p=>p.fields.some(f=>f.id===id));if(!p||p.locked)return;const field=p.fields.find(t=>t.id===id);if(fixedColorField(p,field))return;Object.assign(field,values);commit(next,group?`${id}:${group}`:'');},[commit]);
 const reportOverflow=useCallback((id,value)=>setOverflow(o=>o[id]===value?o:{...o,[id]:value}),[]);
 function undo(){const h=history.current;if(!h.past.length)return;h.future.push(ref.current);const n=h.past.pop();h.group='';ref.current=n;setProject(n);setHistoryTick(x=>x+1);}
 function redo(){const h=history.current;if(!h.future.length)return;h.past.push(ref.current);const n=h.future.pop();h.group='';ref.current=n;setProject(n);setHistoryTick(x=>x+1);}
 useEffect(()=>{const leave=e=>{if(ref.current&&JSON.stringify(ref.current)!==lastExport.current){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',leave);return()=>window.removeEventListener('beforeunload',leave)},[]);
 useEffect(()=>{setTarget(null);const timer=requestAnimationFrame(()=>setTarget(selected&&!original?document.getElementById(selected):null));return()=>cancelAnimationFrame(timer)},[selected,page,original,documentEpoch]);
 useEffect(()=>{const id=requestAnimationFrame(()=>moveable.current?.updateRect());return()=>cancelAnimationFrame(id)},[project,scale,target]);
 async function chooseFont(family){
  const id=selected;if(!id)return;const token=++fontRequest.current;const current=ref.current.pages.flatMap(p=>p.fields).find(t=>t.id===id);if(!current)return;setFontBusy(true);setError('');
  try{await ensureFontAvailable(family,current);if(token!==fontRequest.current)return;if(!ref.current.pages.some(p=>p.fields.some(t=>t.id===id)))return;patch(id,{fontFamily:family});setStatus('Fonte aplicada somente à caixa selecionada. Confira as quebras de linha e os avisos.');}catch(e){setError(e.message)}finally{if(token===fontRequest.current)setFontBusy(false)}
 }
 const projectFontFamilies=useMemo(()=>project?[...new Set(project.pages.flatMap(p=>p.fields.map(t=>t.fontFamily)))].filter(f=>BUNDLED_FONTS.includes(f)).sort():[],[project]);
 useEffect(()=>{let live=true;if(projectFontFamilies.length)Promise.all(projectFontFamilies.map(f=>ensureFontAvailable(f))).catch(e=>{if(live)setError(e.message+' Os dados salvos foram mantidos.');});return()=>{live=false}},[projectFontFamilies]);
 function selectGuidedText({number,id}){
  changePage(number);
  setSelected(id);
 }
 async function applyGuidedText({number,id},text,expectedFichaRevision){
  try {
   const latest=await attendance.client.session();
   setLinkedSession(latest);
   if(latest.revision!==expectedFichaRevision){
    setError('A ficha mudou desde a sugestão. Confira a nova prévia antes de aplicar.');
    return false;
   }
  } catch(error) {
   remoteError(error);
   return false;
  }
  const next=clone(ref.current);
  const page=next.pages.find(item=>item.number===number);
  const field=page?.fields.find(item=>item.id===id);
  if(saving||accessBlocked||recovery||original||!field||page.locked||field.category==='padrao_consultora'||contentHasText(field.content)||fixedColorField(page,field)||looksTitleField(next,page,field)){
   setError('O campo mudou ou está protegido. Confira a caixa antes de aplicar.');
   return false;
  }
  const paragraph=field.content?.content?.find(node=>node.type==='paragraph');
  field.content={type:'doc',content:text.split(/\r?\n/).map(line=>({...paragraph,type:'paragraph',content:line?[{type:'text',text:line}]:[]}))};
  field.category='personalizado_atendimento';
  if(next.integration)next.integration.bindings=next.integration.bindings.filter(binding=>binding.field_id!==id);
  commit(next);
  setStatus('Texto aplicado ao rascunho. Confira na página e salve no atendimento.');
  return true;
 }

 function changeDiagnosisBackground(fill){
  const next=clone(ref.current);
  const background=next.pages[35]?.graphics.find(item=>item.id==='guia-p36-vu-fundo-diagnostico');
  if(background){background.fill=fill.toUpperCase();commit(next,'diagnosis-background');}
 }
 function changePage(n){setPage(n);setSelected(null);setOriginal(false);setHaircutPreview(null);setHairColorPreview(null);setHairFinishPreview(null);setJewelryPagePreview(null);setGlassesPagePreview(null);setMoodboardDraft(null);setLookDraft(null);setPrintDraft(null);setStoneDraft(null);setMarkingMakeup(false);}
 function exportProject(){const checked=validateProject(ref.current,seedRef.current);const blob=new Blob([JSON.stringify(checked,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download="dossie-copia-de-trabalho.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);lastExport.current=JSON.stringify(ref.current);try{localStorage.setItem(KEY,JSON.stringify({project:ref.current,lastExport:lastExport.current,revisionName,...(attendance?{revision:remoteRevision.current}:{})}));}catch{setError('A cópia no navegador não pôde ser atualizada; o arquivo exportado foi preservado.');}setStatus('JSON exportado. Ele depende da pasta IMAGENS; para transportar fotos, use Exportar projeto completo (ZIP).');}
 async function importProject(e){const f=e.target.files?.[0];e.target.value='';if(!f)return;if(attendance){try{if(f.name.toLowerCase().endsWith('.zip'))throw Error('ZIP com mídias permanece no modo local. Neste atendimento importe apenas JSON.');if(!confirm('Substituir o rascunho por este JSON? Uma cópia do rascunho atual será preservada.'))return;backupDraft();const raw=await readProjectFile(f);if(raw.version<3)localStorage.setItem(KEY+':before-v3:'+Date.now(),JSON.stringify(raw));const next=upgradeProject(validateProject(raw,seedRef.current),manifest);baseline.current=cleanTemplate(next);commit(next);setDocumentEpoch(x=>x+1);setSelected(null);setStatus('JSON importado. Salve para registrar as alterações no atendimento.');}catch(err){setError(err.message)}return;}try{if(f.size>256*1024*1024)throw Error('O pacote excede 256 MB.');const info=await api('./api/revisions');let raw;if(f.name.toLowerCase().endsWith('.zip')){if(JSON.stringify(ref.current)!==lastExport.current&&!confirm('Há alterações não exportadas. Substituir pelo pacote completo?'))return;raw=(await api('./api/package/import',{method:'POST',headers:{'Content-Type':'application/zip','X-Revision-Token':info.writeToken},body:f})).project;}else{if(f.size>12*1024*1024)throw Error('O JSON excede 12 MB.');raw=JSON.parse(await f.text());}const next=upgradeProject(validateProject(raw,seedRef.current),manifest);if(!f.name.toLowerCase().endsWith('.zip')&&JSON.stringify(ref.current)!==lastExport.current&&!confirm('Há alterações ainda não exportadas. Substituir pelo arquivo importado?'))return;baseline.current=clone(next);commit(next);setDocumentEpoch(x=>x+1);lastExport.current=JSON.stringify(next);setRevisionName(f.name);setSelected(null);setActiveEditor(null);setTarget(null);setOverflow({});setStatus('Projeto importado: '+f.name+'. Você pode desfazer esta importação.');setError('');}catch(e){setError(e.message)}}

 function exportMigrationBackup(){try{const saved=JSON.parse(localStorage.getItem(KEY+'-before-v3'));if(!saved?.project)throw Error('Cópia anterior indisponível.');const blob=new Blob([JSON.stringify(saved.project,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='dossie-copia-anterior-camadas.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){setError(e.message)}}
 async function exportPackage(){
  if(attendance){setError('ZIP com mídias permanece disponível no modo local.');return;}setSaving(true);setError('');try{const snapshot=clone(ref.current),info=await api('./api/revisions');const response=await fetch('./api/package/export',{method:'POST',headers:{'Content-Type':'application/json','X-Revision-Token':info.writeToken},body:JSON.stringify(snapshot)});if(!response.ok){const e=await response.json();throw Error(e.error||'Falha ao exportar o pacote.');}const blob=await response.blob(),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='dossie-projeto-completo.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);lastExport.current=JSON.stringify(snapshot);setStatus('ZIP completo solicitado. Confira o download com textos, imagens e referência.');}catch(e){setError(e.message)}finally{setSaving(false)}
 }
 async function api(path,options={}){
  const response=await fetch(path,{cache:'no-store',...options});let result;
  try{result=await response.json()}catch{throw Error('Não foi possível comunicar com o servidor de revisões. Exporte uma cópia e reabra o editor atualizado.');}
  if(!response.ok)throw Error(result.error||'Falha ao acessar as revisões.');return result;
 }
 useEffect(()=>{if(attendance)return;api('./api/revisions').then(setRevisionInfo).catch(e=>setError(e.message));fetch('./template-info.json',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(setTemplateInfo).catch(()=>{});},[attendance]);
 async function saveRevision(){
  if(attendance){
   if(saving||recovery)return;
   setSaving(true);setError('');
   try{
    const draft=ref.current;
    let snapshot=validateProject(draft,seedRef.current);
    if(biotypeLayer(snapshot)&&biotypePreview(snapshot,linkedSession)?.state!=='manual'){
     const latest=await attendance.client.session();
     setLinkedSession(latest);
     const shown=biotypeFromFicha(linkedSession),actual=biotypeFromFicha(latest);
     if(shown.type?.key!==actual.type?.key||shown.state!==actual.state)
      throw Error('A tipologia na ficha mudou. Confira a prévia atualizada antes de salvar.');
     snapshot=await materializeBiotype(snapshot,latest,file=>attendance.client.upload(file));
     if(ref.current!==draft)throw Error('O rascunho mudou durante a preparação da ilustração. Confira e salve novamente.');
    }
    const record=await attendance.client.save(snapshot,remoteRevision.current);
    remoteRevision.current=record.revision;
    lastServer.current=JSON.stringify(snapshot);
    lastExport.current=lastServer.current;
    if(ref.current===draft&&JSON.stringify(draft)!==lastServer.current){ref.current=snapshot;setProject(snapshot);}
    setRevisionName(record.working?'Dossiê em andamento':'Revisão '+record.revision);
    try{localStorage.setItem(KEY,JSON.stringify({project:ref.current,revision:record.revision,revisionName:record.working?'Dossiê em andamento':'Revisão '+record.revision,lastExport:lastServer.current}));}
    catch{setError('Salvo na API, mas o navegador não conseguiu atualizar o rascunho.');}
    setStatus(record.working?'Dossiê em andamento salvo.':'Salvo no atendimento: revisão '+record.revision);
   }catch(e){remoteError(e)}finally{setSaving(false)}
   return;
  }
  if(saving)return;setSaving(true);setError('');
  try{
   const snapshot=clone(ref.current),info=await api('./api/revisions');
   const result=await api('./api/revisions',{method:'POST',headers:{'Content-Type':'application/json','X-Revision-Token':info.writeToken},body:JSON.stringify(snapshot)});
   const name=result.revision.filename;setRevisionName(name);lastExport.current=JSON.stringify(snapshot);setRevisionInfo(await api('./api/revisions'));
   try{localStorage.setItem(KEY,JSON.stringify({project:ref.current,lastExport:lastExport.current,revisionName:name}));}catch{setError('A revisão foi salva na pasta, mas a cópia automática do navegador não pôde ser atualizada.');}
   setStatus('Salvo na pasta REVISÃO: '+name);
  }catch(e){setError(e.message)}finally{setSaving(false)}
 }
 async function loadLatest(){
  if(attendance){if(saving||recovery)return;if(JSON.stringify(ref.current)!==lastServer.current&&!confirm('Há mudanças no rascunho. Guardar uma cópia e carregar a revisão atual do servidor?'))return;setSaving(true);try{backupDraft();installRemote(await attendance.client.load());await refreshBlocks();setStatus('Dossiê atualizado com a versão do servidor.');}catch(e){remoteError(e)}finally{setSaving(false)}return;}
  if(saving)return;setSaving(true);setError('');
  try{
   const info=await api('./api/revisions');if(!info.latest)throw Error('Não há revisões na pasta.');
   const result=await api('./api/revisions/'+encodeURIComponent(info.latest.filename));const next=upgradeProject(validateProject(result.project,seedRef.current),manifest);
   if(JSON.stringify(ref.current)!==lastExport.current&&!confirm('Há alterações ainda não guardadas. Exporte ou salve uma revisão antes de substituí-las. Deseja continuar?'))return;
   baseline.current=clone(next);commit(next);setDocumentEpoch(x=>x+1);setSelected(null);setActiveEditor(null);setTarget(null);setOverflow({});setRevisionName(result.revision.filename);lastExport.current=JSON.stringify(next);setRevisionInfo(info);setStatus('Revisão carregada: '+result.revision.filename);
  }catch(e){setError(e.message)}finally{setSaving(false)}
 }

 function applyLocalizedGoal(text, notApplicable) {
  try {
   const goal = localizedGoal(ref.current, page, linkedSession);
   if (!goal || saving || recovery || original || accessBlocked) return false;
   if (contentHasText(goal.field.content) && !confirm('Substituir o texto atual desta página?')) return false;
   commit(applyLocalizedGuidance(ref.current, page, text, notApplicable));
   setStatus(notApplicable ? 'Página marcada como não aplicável. Salve a revisão para registrar.' : 'Orientações aplicadas ao rascunho. Confira o texto na página e salve a revisão.');
   return true;
  } catch (error) {
   setError(error.message);
   return false;
  }
 }

 async function applyLocalizedArt() {
  if (saving || recovery || original || accessBlocked || !needsLocalizedIllustration(ref.current)) return;
  setSaving(true);
  setError('');
  try {
   const draft = ref.current;
   const base = await attendance.client.approvedBase(draft.visual_model.id);
   const standardLayer = localizedGoal({...base.project, visual_model:draft.visual_model}, 32)?.layer;
   if (!standardLayer || standardLayer.asset === 'original') throw Error('Ilustração padrão indisponível.');
   const next = installLocalizedIllustration(draft, base.project, standardLayer.asset);
   const response = await fetch(base.media.resourceUrl(standardLayer.asset), {credentials:'include', cache:'no-store'});
   if (!response.ok) throw Error('Não foi possível carregar a ilustração padrão.');
   const asset = await attendance.client.upload(await response.blob());
   if (asset.filename !== standardLayer.asset) throw Error('A ilustração não corresponde ao modelo aprovado.');
   if (ref.current !== draft) throw Error('O rascunho mudou. Confira as camadas antes de aplicar novamente.');
   commit(next);
   setStatus('Ilustração aplicada aos espaços vazios das páginas 32–35. Salve a revisão para registrar.');
  } catch (error) {
   remoteError(error);
  } finally {
   setSaving(false);
  }
 }

 async function applyPersonalPalette(draft, palette) {
  if (ref.current !== draft) throw Error('O rascunho mudou. Confira a cartela antes de aplicar.');
  const revision = remoteRevision.current;
  const originalPage = JSON.stringify(draft.pages[COLOR_PAGE-1]);
  const result = await attendance.client.applyPersonalColor(palette.asset, revision);
  if (remoteRevision.current !== revision || result.asset !== palette.asset ||
    JSON.stringify(ref.current.pages[COLOR_PAGE-1]) !== originalPage) throw Error('O rascunho ou a cartela mudou. Confira antes de aplicar.');
  commit(placePersonalColor(ref.current, palette));
  setStatus('Cartela da ficha aplicada no rascunho. Salve no atendimento para registrar.');
 }

 async function applyMakeupChart(draft, palette) {
  const revision = remoteRevision.current;
  const previousPage = JSON.stringify(draft.pages[MAKEUP_CHART_PAGE - 1]);
  if (JSON.stringify(ref.current?.pages[MAKEUP_CHART_PAGE - 1]) !== previousPage) {
   throw Error('A página mudou. Confira o quadro antes de aplicar.');
  }
  const result = palette.asset
   ? await attendance.client.applyMakeupChart(palette.id, palette.asset, revision)
   : (await attendance.client.makeupChart()).active;
  if (remoteRevision.current !== revision || result?.asset !== palette.asset || result?.id !== palette.id ||
    JSON.stringify(ref.current?.pages[MAKEUP_CHART_PAGE - 1]) !== previousPage) {
   throw Error('O quadro ou o rascunho mudou. Confira novamente a cartela.');
  }
  commit(placeMakeupChart(ref.current, result));
  setStatus(result.asset ? 'Quadro aplicado no rascunho. Salve no atendimento para registrar.'
   : 'Diagnóstico aplicado no rascunho. O quadro autorizado está pendente.');
 }

 async function applyDemoBlushes() {
  const before=ref.current.pages[63];
  const revision=remoteRevision.current;
  const {items}=await attendance.client.applyDemoBlushes(revision);
  if (ref.current?.pages[63]!==before || remoteRevision.current!==revision) throw Error('A página mudou. Confira antes de aplicar.');
  const next=structuredClone(ref.current);
  const page=next.pages[63];
  const filled=new Set();
  const content=text=>({type:'doc',content:[{type:'paragraph',content:[{type:'text',text}]}]});
  for(const [id,text] of [['guia-p64-t002','MAQUIAGEM'],['guia-p64-t003','BLUSHES']]){
   const heading=page.fields.find(item=>item.id===id);
   if(heading&&!heading.content.content?.some(paragraph=>paragraph.content?.some(node=>node.text?.trim()))){
    Object.assign(heading,{x:55,align:'left',content:content(text)});
   }
  }
  for(const {image,field,asset,name,source} of items){
   const frame=page.images.find(item=>item.id===image);
   const label=page.fields.find(item=>item.id===field);
   if(!frame || !label || frame.locked || ['unused','excluded'].includes(frame.slot?.state)) throw Error('O par de imagem e legenda precisa de revisão.');
   Object.assign(frame,{asset,name:name+' · '+source,visible:true,fit:'contain',zoom:1,panX:0,panY:0});
   if(frame.slot) frame.slot.state='filled';
   label.content=content(name);
   label.fontSize=Math.min(label.fontSize,25);
   filled.add(field);
  }
  if(next.integration) next.integration.bindings=next.integration.bindings.filter(item=>!filled.has(item.field_id));
  commit(next);
  setStatus('Mostruário fictício aplicado. Salve uma revisão para registrar.');
 }

 async function applyPersonalLandscape(draft, palette, batch, candidate) {
  if (ref.current !== draft) throw Error('O rascunho mudou. Confira a paisagem antes de aplicar.');
  const {asset} = await attendance.client.applyColorLandscape(palette, batch, candidate, remoteRevision.current);
  if (ref.current !== draft || asset !== candidate+'.png') throw Error('O rascunho ou a paisagem mudou. Confira antes de aplicar.');
  commit(placeColorLandscape(draft, asset));
  setStatus('Paisagem confirmada no rascunho. Salve no atendimento para registrar.');
 }

 function applyMoodboardTitle(draft, palette) {
  if (ref.current === draft) commit(updateMoodboardTitle(draft,palette));
 }

 function showMoodboard(selection) {
  if (!selection) { setMoodboardDraft(null); return; }
  if (ref.current !== selection.snapshot) return;
  const {slot,option,palette} = selection;
  const draft = placeMoodboardImage(selection.snapshot,slot,option.asset,palette);
  setSelected(null);
  setMoodboardDraft({...selection,page:moodboardPage(draft),urls:{[option.asset]:option.url}});
 }

 async function applyMoodboard(preview) {
  const {snapshot,slot,option,palette} = preview;
  if (ref.current !== snapshot) throw Error('O rascunho mudou. Confira a moldura novamente.');
  const revision = remoteRevision.current;
  if (option.source === 'current') {
   const latest = await attendance.client.personalColor();
   if (latest.palette?.asset !== palette.asset) throw Error('A cartela mudou. Confira novamente a imagem.');
  } else {
   const result = await attendance.client.applyMoodboard({
    slot,palette:palette.asset,source:option.source,candidate:option.asset.split('.')[0],batch:option.batch,
   },revision);
   if (result.asset !== option.asset || result.palette_id !== palette.id) throw Error('A referência ou a cartela mudou.');
  }
  if (ref.current !== snapshot || remoteRevision.current !== revision) throw Error('O rascunho mudou durante a confirmação.');
  commit(placeMoodboardImage(snapshot,slot,option.asset,palette));
  setMoodboardDraft(null);
  setStatus('Referência confirmada no rascunho. Salve no atendimento para registrar.');
 }

 function changePrintCriteria(slot,key,value) {
  const next=clone(ref.current);
  if (key==='animal') next.print_pages.animal=value;
  else next.print_pages.settings[slot][key]=value;
  commit(next,'print-criteria');
 }
 function showPrint(selection) {
  if (!selection) {setPrintDraft(null);return;}
  const {snapshot,criteria,option}=selection;
  if (ref.current!==snapshot || !/^[a-f0-9]{64}$/.test(option.id) ||
      !/^[a-zA-Z0-9+/]+={0,2}$/.test(option.preview)) return;
  const asset=option.id+'.png';
  const composed=placePrintAsset(snapshot,criteria,asset);
  setSelected(null);
  setPrintDraft({...selection,page:composed.pages[page-1],urls:{[asset]:'data:image/png;base64,'+option.preview},
    fichaRevision:linkedSession?.revision});
 }
 async function confirmPrint(preview) {
  const {snapshot,criteria,batch,option}=preview, revision=remoteRevision.current;
  if (ref.current!==snapshot) throw Error('O rascunho mudou. Confira a estampa novamente.');
  const result=await attendance.client.confirmPrint(criteria,batch,option.id,revision);
  if (ref.current!==snapshot || remoteRevision.current!==revision || result.asset!==option.id+'.png')
    throw Error('A revisão mudou durante a confirmação.');
  commit(placePrintAsset(snapshot,criteria,result.asset));
  setPrintDraft(null);
  setStatus('Foto aplicada ao rascunho. Salve no atendimento para criar uma revisão.');
 }
 function showStone(selection) {
  if (!selection) {setStoneDraft(null);return;}
  const {snapshot,criteria,option}=selection;
  if (ref.current!==snapshot || !/^[a-f0-9]{64}$/.test(option.id) ||
      !/^[a-zA-Z0-9+/]+={0,2}$/.test(option.preview)) {
   throw Error('A composição ou a referência mudou. Faça a busca novamente.');
  }
  const asset=option.id+'.png';
  const crop=selection.crop ?? {zoom:1,panX:0,panY:0};
  const next=placeStone(snapshot,criteria.slot,asset,crop);
  setSelected(null);
  setStoneDraft({...selection,crop,page:next.pages[page-1],urls:{[asset]:'data:image/png;base64,'+option.preview},
    revision:remoteRevision.current});
 }
 async function confirmStone(preview) {
  const {snapshot,criteria,batch,option,revision}=preview;
  if (ref.current!==snapshot || remoteRevision.current!==revision) throw Error('Confira a pedra novamente.');
  const result=await attendance.client.confirmStone(criteria,batch,option.id,revision);
  if (ref.current!==snapshot || remoteRevision.current!==revision || result.asset!==option.id+'.png')
   throw Error('A revisão mudou durante a confirmação.');
  commit(placeStone(snapshot,criteria.slot,result.asset,preview.crop));
  setStoneDraft(null);
  setStatus('Pedra aplicada ao rascunho. Salve no atendimento para criar uma revisão.');
 }
 function showLooks(selection) {
  if (!selection) {setLookDraft(null);return;}
  if (ref.current!==selection.snapshot) throw Error('O rascunho mudou. Confira os looks novamente.');
  const assets = Object.fromEntries(Object.entries(selection.choices).map(([slot,choice])=>[slot,choice.id+'.png']));
  const draft = composeLooks(selection.snapshot,selection.plan,selection.note,assets);
  const urls = Object.fromEntries(Object.values(selection.choices).map(choice=>[choice.id+'.png','data:image/png;base64,'+choice.preview]));
  setSelected(null);
  setLookDraft({...selection,page:lookPage(draft,selection.plan.page),urls,fichaRevision:linkedSession?.revision});
 }

 async function confirmLooks(preview) {
  const {snapshot,plan,note,choices} = preview;
  if (ref.current!==snapshot) throw Error('O rascunho mudou. Confira a prévia novamente.');
  const revision = remoteRevision.current;
  const selections = Object.fromEntries(Object.entries(choices).map(([slot,choice])=>
    [slot,{batch:choice.batch,candidate:choice.id}]));
  const result = await attendance.client.applyLooks(plan.key,selections,revision,plan.page);
  if (ref.current!==snapshot || revision!==remoteRevision.current) throw Error('O rascunho mudou durante a confirmação.');
  commit(composeLooks(snapshot,plan,note,result.assets));
  setLookDraft(null);
  setStatus('Looks aplicados ao rascunho. Salve no atendimento para criar uma revisão.');
 }

 function restoreLookOpening(snapshot,slot,asset){
  if (ref.current!==snapshot) throw Error('O rascunho mudou. Confira a foto novamente.');
  commit(restoreOpeningPhoto(snapshot,slot,asset));
  setStatus('Foto original restaurada no rascunho. Salve para criar uma revisão.');
 }

 async function toggleBase(){
  if(!attendance||original){setOriginal(!original);return;}
  setLoadingBase(true);setError('');
  try{
   const base=attendance.manifest.layout_version===1
    ? {project:attendance.seed,manifest:attendance.manifest,media:attendance.client}
    : await attendance.client.approvedBase(ref.current.visual_model?.id);
   const checked=validateProject(base.project,seedRef.current);
   setApproved({...base,project:upgradeProject(checked,base.manifest)});
   setOriginal(true);
  }catch(e){remoteError(e)}finally{setLoadingBase(false)}
 }
 async function applyColorDefaults(draft){
  const base=await attendance.client.approvedBase(draft.visual_model.id);
  if(ref.current!==draft)throw Error('O rascunho mudou. Confira as páginas de coloração novamente.');
  commit(mergeColorDefaults(draft,base.project));
  setStatus('Referências padrão no rascunho. Salve para criar uma revisão.');
 }
 function applyColorOrientation(draft,note){
  if(ref.current!==draft)throw Error('O rascunho mudou. Confira a orientação novamente.');
  commit(setColorOrientation(draft,note));
  setStatus('Orientação individual no rascunho. Salve para criar uma revisão.');
 }
 async function applyColorAdvice(draft,number,palette,values,options){
  const latest=await attendance.client.session();
  const current=await attendance.client.personalColor();
  setLinkedSession(latest);
  if(ref.current!==draft||current.palette?.asset!==palette.asset||
    number===40&&JSON.stringify(colorObservations(latest))!==JSON.stringify(options.observations))
    throw Error('A ficha ou o rascunho mudou. Confira a seleção novamente.');
  commit(confirmColorAdvice(draft,number,palette,values,options));
  setStatus('Seleção confirmada no rascunho. Salve para criar uma revisão.');
 }
 const comparison=attendance&&original?approved:null;
 const displayProject=comparison?.project??project;
 const displayMedia=comparison?.media??attendance?.client;
 const activeHaircutPreview=attendance&&page===17&&!original&&!recovery&&haircutPreview?.snapshot===project?haircutPreview:null;
 const activeHairColorPreview=attendance&&page===18&&!original&&!recovery&&hairColorPreview?.snapshot===project&&hairColorPreview.fichaRevision===linkedSession?.revision?hairColorPreview:null;
 const activeHairFinishPreview=attendance&&page===19&&!original&&!recovery&&hairFinishPreview?.snapshot===project?hairFinishPreview:null;
 const activeJewelryPreview=attendance&&jewelryPagePreview?.page.number===page&&!original&&!recovery&&jewelryPagePreview.snapshot===project?jewelryPagePreview:null;
 const activeGlassesPreview=attendance&&page===GLASSES_PAGE&&!original&&!recovery&&glassesPagePreview?.snapshot===project?glassesPagePreview:null;
 const activeMoodboard=attendance&&page===MOODBOARD_PAGE&&!original&&!recovery?moodboardPage(project):null;
 const activeMoodboardPreview=activeMoodboard&&moodboardDraft?.snapshot===project&&moodboardDraft.fichaRevision===linkedSession?.revision?moodboardDraft:null;
 const automaticBiotype=attendance&&page===BIOTYPE_PAGE&&!original&&!recovery?biotypePreview(project,linkedSession):null;
 const looks=attendance&&!original&&!recovery?lookPage(project,page):null;
 const activeLookPreview=looks&&lookDraft?.page.number===page&&lookDraft.snapshot===project&&lookDraft.fichaRevision===linkedSession?.revision?lookDraft:null;
 const prints=attendance&&!original&&!recovery&&printTargets(project,page).length>0;
 const activePrintPreview=prints&&printDraft?.page.number===page&&printDraft.snapshot===project&&printDraft.fichaRevision===linkedSession?.revision?printDraft:null;
 const stones=attendance&&!original&&!recovery?stoneTargets(project,page):[];
 const makeupChart=attendance&&!original&&!recovery?makeupChartPage(project):null;
 const activeStonePreview=stones.length&&stoneDraft?.snapshot===project&&stoneDraft.revision===remoteRevision.current?stoneDraft:null;
 const compositionPreview=activeHairColorPreview||activeHairFinishPreview||activeJewelryPreview||activeGlassesPreview||activeMoodboardPreview||activeLookPreview||activePrintPreview||activeStonePreview;
 const activeReferencePreview=activeHaircutPreview||compositionPreview;
 const makeupAvailable=!!attendance&&page===20&&isExample4(project)&&!!makeupBounds(project.pages[19]);
 const editingMakeup=makeupAvailable&&markingMakeup&&!original&&!recovery&&!saving;
 const makeup=useMakeupEditor({project,active:editingMakeup,commit});
 const imagesUI=useImageEditing({project:displayProject,page,manifest:comparison?.manifest??manifest,commit,stage,scale,original:attendance?false:original,accountMode:!!attendance,mediaClient:displayMedia,referenceAuthorized:!!displayProject?.resources?.reference_authorized,comparison:!!attendance&&(original||!!recovery||!!activeReferencePreview||editingMakeup),restoreProject:baseline.current,setError,setStatus,api,clearText:()=>setSelected(null),onTextSelect:id=>setSelected(id),haircutPreview:activeHaircutPreview,compositionPreview:automaticBiotype?.page?automaticBiotype:compositionPreview});
 if(accessBlocked)return <main><h1>Sessão do atendimento indisponível</h1><p role="alert">{error}</p><p>O rascunho foi preservado na conta de origem.</p><button onClick={refreshBlocks}>Revalidar sessão</button></main>;
 if(!project)return <main><h1>Editor de textos</h1><p role="alert">{error||'Preparando as páginas…'}</p></main>;
 const current=activeLookPreview?.page??activeGlassesPreview?.page??displayProject.pages[page-1];
 const protectedField = t=>fixedColorField(current,t)||looksTitleField(project,current,t);
 const field=current.fields.find(t=>t.id===selected&&!protectedField(t)),locked=current.locked||original||!!recovery||!!activeReferencePreview||editingMakeup;
 const pageOrdinal = navigation.findIndex(item=>item.number===page)+1 || 47;
 const pageNumberLabel = 'Página '+String(pageOrdinal).padStart(2,'0');
 const pageName = seriesTitle(project,current,pageOrdinal);
 const availableHaircuts=attendance&&page===17?haircutSlots(project):[];
 const bodyGoal=attendance&&localizedGoal(project,page,linkedSession);
 const personalColor=attendance?personalColorPage(project):null;
 const activeColorReference=attendance&&!original&&!recovery?colorReferencePage(project,page):null;
 const colorPage=attendance&&page===18?hairColorPage(project):null;
 const finishSlots=attendance&&page===19?hairFinishSlots(project):[];
 const accessorySlots=attendance?jewelrySlots(project,page):[];
 const fittingSlots=attendance&&page===GLASSES_PAGE?glassesSlots(project):[];
 const coverOutlines=new Set();
 if(page===1&&!locked&&coverReference){
  const styleKeys=['x','y','width','height','fontFamily','fontSize','lineHeight','color','align','bold','italic'];
  for(const field of current.fields){
   const source=coverReference.fields.find(t=>t.id===field.id);
   if(source&&styleKeys.every(key=>field[key]===source[key])&&JSON.stringify(field.content)===JSON.stringify(source.content)&&!(selected===field.id&&imagesUI.mode==='text'))coverOutlines.add(field.id);
  }
 }
 const coverGlyphs=coverOutlines.size?resolveScene('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 810">'+coverReference.defs+[...coverOutlines].map(id=>coverReference.glyphs[id]).join('')+'</svg>','1-text'):null;
 const referenceFields=new Map(seedRef.current?.pages[current.number-1]?.fields.map(field=>[field.id,field]));
 const alerts=current.fields.flatMap(t=>[...fieldWarnings(t,{pageNumber:current.number,reference:looksTitleField(project,current,t)?t:referenceFields.get(t.id)}),...(overflow[t.id]?['Texto excede a caixa. Aumente a caixa ou ajuste o conteúdo.']:[])].map(message=>({id:t.id,message})));
 function coverFields(){return attendance?baseline.current.pages[0].fields:coverReference.fields;}
 function enableCover(){
  if(saving||original||recovery||!ref.current.pages[0].locked)return;
  setSaving(true);setError('');
  try{
   const fields=clone(coverFields()),next=clone(ref.current),cover=next.pages[0];
   if(!cover.locked)return;
   Object.assign(cover,{locked:false,fields},defaultLayers(cover,manifest.pages[0]));
   if(attendance){
    const asset=next.resources?.cover;
    if(asset){
     const image={...newImage(1,asset),name:'Capa autorizada',x:0,y:0,width:508,height:285.75};
     cover.images.push(image);cover.layers.push(image.id);
    }
   }
   const checked=upgradeProject(validateProject(next,seedRef.current),manifest);
   commit(checked);
   setStatus('Capa editável. Salve quando quiser criar uma nova revisão.');
  }catch(e){setError(e.message)}finally{setSaving(false)}
 }
 function add(){const next=clone(ref.current),t=makeField(page);next.pages[page-1].fields.push(t);commit(next);setSelected(t.id)}
 function duplicate(){if(!field)return;const next=clone(ref.current),t={...clone(field),id:makeField(page).id,x:field.x+5,y:field.y+5};next.pages[page-1].fields.push(t);commit(next);setSelected(t.id)}
 function remove(){if(!field)return;const next=clone(ref.current);next.pages[page-1].fields=next.pages[page-1].fields.filter(t=>t.id!==field.id);commit(next);setSelected(null)}
 function restoreField(){if(!field)return;try{const fields=page===1?coverFields():(attendance?baseline.current:seedRef.current).pages[page-1].fields;const initial=fields.find(t=>t.id===field.id);if(initial)patch(field.id,clone(initial));else remove()}catch(e){setError(e.message)}}
 function restorePage(){
  if(!confirm(page===1?'Restaurar os textos da capa? Você poderá desfazer.':attendance?'Restaurar textos desta página à base limpa? Você poderá desfazer.':'Restaurar esta página ao padrão aprovado da alteração 011? Você poderá desfazer.'))return;
  try{
   const fields=page===1?coverFields():(attendance?baseline.current:seedRef.current).pages[page-1].fields;
   const next=clone(ref.current);
   const currentFields=next.pages[page-1].fields;
   next.pages[page-1].fields=clone(fields).map(item=>currentFields.find(f=>f.id===item.id&&protectedField(f))??item);
   commit(next);setSelected(null);
  }catch(e){setError(e.message)}
 }
 const update=v=>field&&patch(field.id,v);
 const logoSrc=attendance
  ? (displayProject.resources?.logo ? displayMedia.resourceUrl(displayProject.resources.logo) : null)
  : './consultant-logo-reference.png';
 return <><header><div><span className="eyebrow">PROTÓTIPO LOCAL · TEXTOS, IMAGENS E CAMADAS</span><h1>Editor de textos do dossiê</h1></div><div className="actions"><button onClick={saveRevision} disabled={saving||!project||!!recovery||!!comparison||!!activeReferencePreview}>{saving?'Aguarde…':attendance?'Salvar no atendimento':'Salvar revisão na pasta do projeto'}</button><button onClick={exportProject}>Exportar projeto</button>{migrationBackup&&<button onClick={exportMigrationBackup}>Baixar cópia anterior</button>}<button onClick={exportPackage} disabled={saving||!project||!!attendance}>Exportar projeto completo</button><button onClick={()=>file.current.click()} disabled={!!recovery||!!comparison}>Importar projeto</button><input hidden ref={file} type="file" accept={attendance?".json,application/json":".json,.zip,application/json,application/zip"} onChange={importProject}/></div></header>
 {attendance?<div className="revision-bar"><span><b>Atendimento:</b> {attendance.sid}</span><span>{revisionName}</span>{project.visual_model&&<span>{attendance.manifest.layout_version===1?attendance.seed.pages[0].title:'Modelo aprovado: mapa 008 · visual 018'}</span>}<button onClick={loadLatest} disabled={saving||!!recovery}>{attendance.record.working?'Atualizar dossiê':'Reabrir última revisão do atendimento'}</button><a href="/" target="_blank" rel="noreferrer">Modo local separado</a>{attendance.record.working&&<p>Salve os ajustes no dossiê em andamento. A revisão final é registrada na entrega.</p>}</div>:<div className="revision-bar">{templateInfo&&<span><b>{templateInfo.label}</b></span>}<span><b>Em edição:</b> {revisionName}</span><span><b>Última na pasta:</b> {revisionInfo?.latest?.filename||"consultando…"}</span><button onClick={loadLatest} disabled={saving||!revisionInfo?.latest}>Abrir última revisão da pasta</button></div>}<div className="status" role="status">{status}</div>{error&&<div className="error" role="alert">{error}<button onClick={()=>setError('')}>Fechar aviso</button></div>}
 {attendance&&recovery&&<div className="error" role="alert">Há um rascunho separado. A revisão salva está visível para conferência.<button onClick={downloadPendingDraft}>Baixar rascunho pendente</button><button disabled={recovery.invalid} onClick={()=>{try{backupDraft();const draft=clone(recovery.project);remoteRevision.current=recovery.revision||0;ref.current=draft;setProject(draft);setDocumentEpoch(x=>x+1);setRecovery(null);setStatus('Rascunho recuperado da revisão '+remoteRevision.current+'. Conflitos não serão sobrescritos.');}catch(e){setError(e.name==='QuotaExceededError'?'O armazenamento está cheio. Baixe o rascunho pendente para guardar uma cópia.':e.message)}}}>Recuperar rascunho</button><button onClick={()=>{try{backupDraft();setRecovery(null);setStatus('Revisão do servidor mantida; rascunho anterior guardado em backup.');}catch(e){setError(e.name==='QuotaExceededError'?'O armazenamento está cheio. O rascunho continua preservado e pode ser baixado.':e.message)}}}>Manter revisão do servidor</button></div>}
 {attendance&&!original&&<ProjectResources project={project} client={attendance.client} operational={new URLSearchParams(window.location.search).get('work')==='1'} commit={commit} onError={setError} onStatus={setStatus} onGenerate={generateDelivery} deliveryBusy={saving}/>}
 {attendance&&linkedSession&&!locked&&!saving&&imagesUI.mode!=='image'&&(
   <VisualMediaHelp layer={current.images.find(layer=>!layer.locked&&layer.slot?.state==='empty'&&layer.asset==='original')} missing={imagesUI.missing} session={linkedSession}/>
 )}
 {attendance&&<div className="photo-intake-entry"><PhotoIntake project={project} disabled={saving||!!recovery||original||accessBlocked} onApply={applyPhotos}/></div>}
 {attendance&&page===16&&eyebrowTargets(project)&&<div className="photo-intake-entry"><EyebrowSimulation project={project} targets={eyebrowTargets(project)} disabled={saving||!!recovery||original||accessBlocked} onGenerate={(input,signal)=>attendance.client.previewEyebrows(input,signal)} onApply={applyEyebrows}/></div>}
 {!!availableHaircuts.length&&<div className="photo-intake-entry"><HaircutReferences project={project} slots={availableHaircuts} disabled={saving||!!recovery||original||accessBlocked} preview={activeHaircutPreview} onSearch={(criteria,signal)=>attendance.client.searchHaircuts(criteria,signal)} onPreview={showHaircutPreview} onApply={applyHaircutReferences}/></div>}
 {!!finishSlots.length&&<div className="photo-intake-entry"><HairFinishReferences project={project} slots={finishSlots} client={attendance.client} disabled={saving||!!recovery||original||accessBlocked} preview={activeHairFinishPreview} onPreview={showHairFinishPreview} onApply={applyHairFinishReferences}/></div>}
 {!!accessorySlots.length&&<div className="photo-intake-entry"><JewelryReferences key={attendance.sid+':'+page} project={project} number={page} slots={accessorySlots} client={attendance.client} disabled={saving||!!recovery||original||accessBlocked} preview={activeJewelryPreview} onPreview={showJewelryPreview} onApply={applyJewelryReferences}/></div>}
 {!!fittingSlots.length&&<div className="photo-intake-entry"><GlassesComparison key={attendance.sid} project={project} slots={fittingSlots} client={attendance.client} disabled={saving||!!recovery||original||accessBlocked} preview={activeGlassesPreview} onPreview={showGlassesPreview} onApply={applyGlasses}/></div>}
 {attendance&&<BlockMapping project={project} session={linkedSession} disabled={saving||!!recovery||original} onApply={applyLinkedText} onRefresh={refreshBlocks}/>}
 <div className="workspace"><aside className="pages"><h2>{navigation.length} páginas</h2><label>Ir à página<select value={page} onChange={e=>changePage(Number(e.target.value))}>{navigation.map((p,i)=><option key={p.number} value={p.number}>{String(i+1).padStart(2,'0')} · {seriesTitle(project,p,i+1)}</option>)}</select></label><nav>{navigation.map((p,i)=><button key={p.number} className={page===p.number?'chosen':''} onClick={()=>changePage(p.number)}>{String(i+1).padStart(2,'0')} · {seriesTitle(project,p,i+1)}{p.locked?' 🔒':''}</button>)}</nav></aside>
 <main><div className="topbar">{imagesUI.toolbar}<h2>{pageNumberLabel}{!seriesEnabled||pageName!==pageNumberLabel ? ' · '+pageName : ''}</h2><div className="actions"><button disabled={loadingBase} onClick={toggleBase}>{original?'Voltar à edição':attendance?'Ver base limpa':'Ver original'}</button><button onClick={undo} disabled={!!comparison||!history.current.past.length}>Desfazer</button><button onClick={redo} disabled={!!comparison||!history.current.future.length}>Refazer</button><button onClick={()=>setScale(Math.max(.15,Math.min(1,(stage.current.parentElement.parentElement.clientWidth-60)/1440)))}>Ajustar à tela</button><label>Zoom<select value={scale} onChange={e=>setScale(Number(e.target.value))}>{![.35,.5,.62,.75,1].includes(scale)&&<option value={scale}>{Math.round(scale*100)}% (ajustado)</option>}{[.35,.5,.62,.75,1].map(n=><option value={n} key={n}>{Math.round(n*100)}%</option>)}</select></label>{makeupAvailable&&<button type="button" aria-pressed={editingMakeup} onClick={()=>{setSelected(null);setMarkingMakeup(!markingMakeup)}} disabled={original||!!recovery||saving}>Editar pontos de maquiagem</button>}</div></div>
 {page===1&&current.locked&&!original&&!recovery&&<div className="actions"><button onClick={enableCover} disabled={saving}>Editar capa</button>{attendance&&project.resources?.cover&&<small>O arquivo de capa enviado será uma camada de imagem. Os textos gravados nele fazem parte da imagem.</small>}</div>}
 <p id={activeHaircutPreview?'haircut-page-preview':activeHairColorPreview?'hair-color-page-preview':activeHairFinishPreview?'hair-finish-page-preview':activeJewelryPreview?JEWELRY_ANCHOR:activeGlassesPreview?'glasses-page-preview':undefined} className="hint">{activeReferencePreview?'Prévia temporária. Confira as imagens antes de confirmar.':editingMakeup?'Clique no retrato esquerdo para marcar. Use o painel para ajustar cada ponto.':current.locked?'Capa original.':original?(attendance?'Base aprovada da conta, somente para comparação.':'Comparação: referência original, sem edição.'):imagesUI.mode==='image'?'Selecione uma camada na lista ou na página. Use a alça para mover, o canto para redimensionar ou os controles à direita. Os textos ficam protegidos.':'Clique no texto para editar. Arraste pela alça “Mover caixa” ou use os valores em mm. Redimensione pelo canto inferior direito.'}</p>
 {automaticBiotype&&<p className="hint" role="status">{automaticBiotype.state==='manual'?'Ilustração administrada manualmente nesta camada.':automaticBiotype.state==='unrecognized'?'O biotipo confirmado na ficha não corresponde ao catálogo. Confira a ficha.':automaticBiotype.type?'Biotipo confirmado na ficha: '+automaticBiotype.type.label+(automaticBiotype.needsSave?' · Prévia. Salve para registrar na revisão.':''):'Biotipo pendente. Confirme a tipologia física na ficha.'}</p>}
 {automaticBiotype?.canAddDiagram&&<button type="button" disabled={saving} onClick={()=>commit(addBiotypeDiagram(ref.current,linkedSession))}>Adicionar destaque vetorial</button>}
 {bodyGoal&&<LocalizedGoals key={`${documentEpoch}:${page}`} goal={bodyGoal} number={page} disabled={locked||saving} needsArt={needsLocalizedIllustration(project)} onArt={applyLocalizedArt} onApply={applyLocalizedGoal}/>}
 {personalColor&&!original&&!recovery&&<PersonalColor key={documentEpoch} project={project} page={personalColor} client={attendance.client} fichaRevision={linkedSession?.revision} visible={page===COLOR_PAGE} disabled={saving} onPalette={applyPersonalPalette} onLandscape={applyPersonalLandscape} onBackground={attendance.record.working?async (draft, palette, color)=>{
  const latest=await attendance.client.personalColor();
  if(ref.current!==draft||latest.palette?.asset!==palette.asset)throw Error('A ficha ou o dossiê mudou. Confira a cartela atual.');
  changeDiagnosisBackground(color);
 }:undefined}/>}
 {activeMoodboard&&<Moodboard key={`${documentEpoch}:${linkedSession?.revision}`} project={project} page={activeMoodboard}
  client={attendance.client} fichaRevision={linkedSession?.revision} disabled={saving} preview={activeMoodboardPreview}
  onTitle={applyMoodboardTitle} onPreview={showMoodboard} onConfirm={applyMoodboard}/>}
 {activeColorReference&&<ColorReference key={`${documentEpoch}:${page}:${linkedSession?.revision}`} project={project}
  page={activeColorReference} client={attendance.client} session={linkedSession} disabled={saving}
  defaultsNeeded={needsColorDefaults(activeColorReference)} onDefaults={applyColorDefaults}
  onOrientation={applyColorOrientation} onConfirm={applyColorAdvice}/>}
 {seriesEnabled&&!original&&!recovery&&(page===47||looksByTone(page))&&<LookSeriesPicker
  series={project.look_series} onToggle={selectLookTone} disabled={saving||!seriesReady||!!activeReferencePreview}/>}
 {prints&&<PrintReferences key={documentEpoch+':prints:'+page+':'+linkedSession?.revision} project={project} page={page}
  client={attendance.client} disabled={saving} preview={activePrintPreview} onPreview={showPrint} onConfirm={confirmPrint} onChange={changePrintCriteria}/>}
 {!!stones.length&&<StoneReferences key={documentEpoch+':stones'} targets={stones} project={project}
  client={attendance.client} disabled={saving} preview={activeStonePreview} onPreview={showStone} onConfirm={confirmStone}/>}
 {makeupChart&&<MakeupChart key={`${documentEpoch}:${linkedSession?.revision}`} project={project}
  page={makeupChart} client={attendance.client} visible={page===MAKEUP_CHART_PAGE} disabled={saving} onApply={applyMakeupChart}/>}
 {attendance&&page===64&&isExample4(project)&&!original&&!recovery&&
  <DemoBlushes key={`${documentEpoch}:${linkedSession?.revision}`} client={attendance.client} disabled={saving} onApply={applyDemoBlushes}/>}
 {looks&&<LookReferences key={`${documentEpoch}:${page}:${linkedSession?.revision}`} project={project} page={looks} displayPage={pageOrdinal}
  client={attendance.client} disabled={saving} preview={activeLookPreview} onPreview={showLooks} onConfirm={confirmLooks} onRestore={restoreLookOpening}/>}
 <div className="canvas-scroll"><div className="canvas-space" style={{width:1440*scale,height:810*scale}}><div className={`page ${imagesUI.mode==='image'?'image-mode':''}`} ref={stage} style={{transform:`scale(${scale})`}} onPointerDown={e=>{if(!(e.target instanceof Element&&e.target.closest(".moveable-control-box,.drag-handle,.text-box")))setSelected(null)}}>{!attendance&&<img draggable="false" style={{visibility:!locked&&imagesUI.ready?'hidden':'visible'}} className="background" alt={original||current.locked?'Página original':'Imagens e moldura fixas, sem os textos editáveis'} src={`./pages/${String(page).padStart(2,'0')}-${original||current.locked?'original':'background-logo-free'}.png?fundos=${page===16?'20261113-sem-estrela':'20261112-logo2x'}`}/>}
 {attendance&&current.locked&&<>{displayProject.resources?.cover?<img className="background" alt="Capa autorizada original" src={displayMedia.resourceUrl(displayProject.resources.cover)}/>:<p>Capa protegida. Selecione uma capa autorizada nos recursos deste projeto.</p>}</>}
 {imagesUI.scene}
 {makeup.canvas}
 {coverGlyphs&&<div className="image-scene" aria-hidden="true" dangerouslySetInnerHTML={{__html:coverGlyphs}}/>}
 {page!==1&&!current.locked&&(!original||attendance)&&logoSrc&&<><img className="brand-lower" alt="Logo da consultora ampliada no canto inferior esquerdo" src={logoSrc} draggable="false" style={{position:"absolute",left:-5*U,bottom:-5*U,width:40*U,height:40*U,objectFit:"contain",pointerEvents:"none",userSelect:"none"}}/>
 <img className="brand-copy" alt="Logo da consultora no canto superior direito" src={logoSrc} draggable="false" style={{position:"absolute",right:5*U,top:1.285714286*U,width:20*U,height:20*U,objectFit:"contain",pointerEvents:"none",userSelect:"none"}}/></>}
 {(!current.locked&&(!locked||attendance))&&current.fields.map(t=><Box key={`${documentEpoch}:${t.id}`} field={t} showOutline={coverOutlines.has(t.id)} selected={!locked&&!protectedField(t)&&imagesUI.mode==='text'&&selected===t.id} onSelect={id=>{if(!locked&&!protectedField(t)&&imagesUI.mode==='text')setSelected(id)}} onChange={(v,g)=>{if(!locked)patch(t.id,v,g)}} onEditor={setActiveEditor} onOverflow={reportOverflow}/>)}
 {!locked&&imagesUI.mode==='text'&&field&&<button className="drag-handle" style={{left:field.x*U,top:field.y*U-28}} onPointerDown={e=>e.stopPropagation()}>⠿ Mover caixa</button>}
 {!locked&&imagesUI.mode==='text'&&target&&field&&<Moveable ref={moveable} target={target} container={stage.current} draggable resizable origin={false} renderDirections={['se']} dragTarget=".drag-handle" zoom={1/scale} onDragStart={e=>{drag.current={x:field.x,y:field.y,cx:e.clientX,cy:e.clientY};}} onDrag={e=>{const a=drag.current;e.target.style.left=(a.x+(e.clientX-a.cx)/scale/U)*U+'px';e.target.style.top=(a.y+(e.clientY-a.cy)/scale/U)*U+'px';}} onDragEnd={e=>{if(!e.isDrag)return;const x=parseFloat(target.style.left)/U,y=parseFloat(target.style.top)/U;update({x:Math.max(-508,Math.min(1016,x)),y:Math.max(-286,Math.min(572,y))});}} onResizeStart={e=>{drag.current={w:field.width,h:field.height,cx:e.clientX,cy:e.clientY};}} onResize={e=>{const a=drag.current;e.target.style.width=Math.max(1,Math.min(508,a.w+(e.clientX-a.cx)/scale/U))*U+'px';e.target.style.height=Math.max(1,Math.min(285.75,a.h+(e.clientY-a.cy)/scale/U))*U+'px';}} onResizeEnd={e=>{if(e.isDrag)update({width:parseFloat(target.style.width)/U,height:parseFloat(target.style.height)/U});}}/>}
 </div></div></div>
 {colorPage&&<details className="panel" key={documentEpoch}>
  <summary>Ajustar cor do cabelo</summary>
  <HairColorReferences key={`${documentEpoch}:${linkedSession?.revision}`} project={project} page={colorPage}
   client={attendance.client} disabled={saving||!!recovery||original||accessBlocked}
   preview={activeHairColorPreview} onPreview={showHairColorPreview} onApply={applyHairColorReferences}/>
 </details>}
 {!locked&&<details className="alerts" open={alerts.length>0}><summary>{alerts.length} avisos nesta página</summary>{alerts.map((a,i)=><button key={i} onClick={()=>setSelected(a.id)}>{a.id}: {a.message}</button>)}<p>Os avisos não cortam o texto e não impedem salvar o rascunho. Este protótipo não aprova nem gera o PDF final.</p></details>}
 </main><aside className="properties">{attendance?.record.working&&!locked&&current.number===36&&current.graphics.filter(layer=>layer.id==='guia-p36-vu-fundo-diagnostico').map(layer=><label key={layer.id}>Fundo do diagnóstico <input type="color" value={layer.fill} onChange={event=>changeDiagnosisBackground(event.target.value)}/></label>)}{attendance&&linkedSession&&<VisualTextGuide key={attendance.sid+':'+documentEpoch} project={project}
  session={linkedSession} disabled={saving||!!recovery||original||!!activeReferencePreview||editingMakeup||imagesUI.mode==='image'}
  selected={selected} onSelect={selectGuidedText} onApply={applyGuidedText} lookup={attendance.client.knowledge}/>}{attendance&&linkedSession&&imagesUI.mode==='image'&&!locked&&
  <VisualMediaHelp layer={imagesUI.selectedLayer} missing={imagesUI.missing} session={linkedSession}/>}{editingMakeup?makeup.panel:imagesUI.mode==='image'?imagesUI.panel:<><h2>Texto selecionado</h2><div className="actions"><button onClick={add} disabled={locked}>Adicionar caixa</button><button onClick={restorePage} disabled={locked}>Restaurar página</button></div>
 {!locked&&<label>Escolher campo<select value={selected||''} onChange={e=>setSelected(e.target.value||null)}><option value="">Selecione…</option>{current.fields.filter(t=>!protectedField(t)).map((t,i)=><option key={t.id} value={t.id}>{i+1} · {t.id}</option>)}</select></label>}
 {field&&!locked?<><p className="small">{field.id} · {field.role}</p><div className="numeric"><NumberControl label="X (mm)" value={field.x} min={-508} max={1016} onChange={x=>update({x})}/><NumberControl label="Y (mm)" value={field.y} min={-286} max={572} onChange={y=>update({y})}/><NumberControl label="Largura (mm)" value={field.width} min={1} max={508} onChange={width=>update({width})}/><NumberControl label="Altura (mm)" value={field.height} min={1} max={285.75} onChange={height=>update({height})}/></div>
 <label>Fonte<select value={field.fontFamily} disabled={fontBusy} onChange={e=>chooseFont(e.target.value)}>{FONTS.map(x=><option key={x}>{x}</option>)}</select></label><p className="small">Fonte original: {field.originalFont||'Nova caixa'}. {fontBusy?'Carregando fonte local…':fontNotice(field.fontFamily)} <a href="./como-usar-fontes.html" target="_blank" rel="noreferrer">Sobre as fontes</a></p>
 <div className="numeric"><NumberControl label="Tamanho (pt)" value={field.fontSize} min={4} max={180} onChange={fontSize=>update({fontSize})}/><NumberControl label="Entrelinhas" value={field.lineHeight} min={.8} max={3} step={.05} onChange={lineHeight=>update({lineHeight})}/></div>
 <label>Cor da caixa<input type="color" value={field.color} onChange={e=>update({color:e.target.value})}/></label><label>Alinhamento<select value={field.align} onChange={e=>update({align:e.target.value})}>{[['left','Esquerda'],['center','Centro'],['right','Direita'],['justify','Justificado']].map(([v,l])=><option value={v} key={v}>{l}</option>)}</select></label>
 <div className="actions"><button aria-pressed={field.bold} onClick={()=>update({bold:!field.bold})}>Negrito na caixa</button><button aria-pressed={field.italic} onClick={()=>update({italic:!field.italic})}>Itálico na caixa</button></div><p className="small">Selecione um trecho para aplicar formatação parcial:</p><div className="actions"><button onMouseDown={e=>e.preventDefault()} disabled={!activeEditor} onClick={()=>activeEditor?.chain().focus().toggleBold().run()}>Negrito</button><button onMouseDown={e=>e.preventDefault()} disabled={!activeEditor} onClick={()=>activeEditor?.chain().focus().toggleItalic().run()}>Itálico</button><button disabled={!activeEditor} onClick={()=>activeEditor?.chain().focus().toggleBulletList().run()}>Lista</button></div>
 <div className="actions"><button onClick={duplicate}>Duplicar caixa</button><button onClick={remove}>Excluir caixa</button><button onClick={restoreField}>Restaurar caixa</button></div><details><summary>Conferência do texto</summary>{field.warnings.map((w,i)=><p key={i}>{w}</p>)}</details></>:<p>Selecione uma caixa na página ou na lista. A referência original fica protegida.</p>}
 </>}<hr/><p className="small">508 × 285,75 mm · linhas a 30 / 20 mm · imagens independentes. Para enviar textos e fotos, use Exportar projeto completo (ZIP). O arquivo original permanece preservado.</p><a href="./layer-example.json" download>Baixar projeto de exemplo</a><p><a href="./como-usar-camadas.html" target="_blank" rel="noreferrer">Como editar e guardar camadas</a></p></aside></div></>;
}
function Entry(){try{if(new URLSearchParams(window.location.search).get('base')==='1')return <BaseLayout/>;const sid=attendanceSid(window.location);return sid?<AttendanceEntry sid={sid} Editor={App}/>:import.meta.env?.VITE_ATTENDANCE_ONLY==='true'?<main><h1>Editor do dossiê</h1><p>Abra o editor pelo atendimento no aplicativo.</p></main>:<App/>}catch(e){return <main><p role="alert">{e.message}</p></main>}}
createRoot(document.getElementById('root')).render(globalThis['__DOSSIE_RENDER_INPUT__']?<RenderDocument input={globalThis['__DOSSIE_RENDER_INPUT__']}/>:<Entry/>);







