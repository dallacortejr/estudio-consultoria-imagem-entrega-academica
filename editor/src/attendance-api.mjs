class HttpError extends Error {status=0;}

export function attendanceSid(location){const params=new URLSearchParams(location.search);if(!params.has('sid'))return null;const sid=params.get('sid');if(!/^[A-Za-z0-9_-]{1,100}$/.test(sid))throw Error('Atendimento inválido na URL.');return sid;}

export function createAttendanceClient(sid,location,fetcher=globalThis.fetch,apiPath=import.meta.env?.VITE_ATTENDANCE_API_PATH){

 if(apiPath && !/^\/[a-zA-Z0-9_/-]*$/.test(apiPath))throw Error('Caminho da API inválido.');
 if(apiPath?.includes('//'))throw Error('Caminho da API inválido.');
 if(!['localhost','127.0.0.1'].includes(location.hostname) && !(apiPath && location.protocol==='https:'))throw Error('Abra pelo mesmo endereço local usado no aplicativo principal.');

 const base=apiPath ? location.origin+apiPath.replace(/\/$/,'') : `${location.protocol}//${location.hostname}:8000`,path=`/sessions/${encodeURIComponent(sid)}/visual-project`;let owner=null,csrf='',profile=null;

 async function request(route,method='GET',body,signal=undefined){let r;const deadline=AbortSignal.timeout(/\/(pdf|review-pdf|acceptance|eyebrows\/preview|(?:haircut|hair-color|hair-finish|jewelry|glasses|personal-color\/(?:landscape|moodboard|looks)|prints|stones)\/search)$/.test(route.split('?')[0])?300000:30000);try{r=await fetcher(base+route,{method,credentials:'include',cache:'no-store',headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(method!=='GET'?{'X-CSRF-Token':csrf}:{})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:signal?AbortSignal.any([deadline,signal]):deadline})}catch{throw Error('API indisponível. O rascunho foi preservado; não houve troca para o modo local.');}

 let data;try{data=await r.json()}catch{throw Error('Resposta inválida da API. Seu rascunho foi preservado.');}if(!r.ok){const e=new HttpError(r.status===401?'Sessão expirada. Entre no aplicativo principal e tente novamente.':r.status===409?'Conflito de revisão. Seu rascunho foi preservado; recarregue ou recupere manualmente.':typeof data.detail==='string'?data.detail:data.detail?.message?data.detail.message+' '+(data.detail.issues||[]).map(i=>'Pág. '+i.page+' '+i.field+': '+i.problem).join('; '):'Confira os dados do projeto.');e.status=r.status;throw e;}return data;}

 async function authenticate(){const value=await request('/auth/me');if(owner&&owner!==value.consultant.id){const e=new HttpError('A conta mudou. Reabra o editor pelo atendimento correto; rascunho preservado.');e.status=401;throw e;}owner=value.consultant.id;profile=value.consultant;csrf=value.csrf;return owner;}

 return {get owner(){return owner},get profile(){return profile},authenticate,

 async session(){await authenticate();return request(`/sessions/${encodeURIComponent(sid)}`)},
 async knowledge(query,signal){return request('/knowledge?'+new URLSearchParams({q:query}),'GET',undefined,signal)},

 async load(){await authenticate();return request(path)},
 async openWorking(){await authenticate();return request(path+'/working','POST')},

 async modelOptions(){await authenticate();return request('/visual-models/options')},
 async fromModel(id){await authenticate();return request(path+'/from-model'+(id?'?model_id='+encodeURIComponent(id):''),'POST')},
 async approvedBase(id){
  await authenticate();
  const record=await request('/visual-models/base'+(id?'?model_id='+encodeURIComponent(id):''));
  const resourceUrl=name=>base+'/visual-models/'+encodeURIComponent(record.id)+'/resources/'+name.split('/').map(encodeURIComponent).join('/');
  const response=await fetcher(resourceUrl('layer-manifest.json'),{credentials:'include',cache:'no-store',signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw Error('Não foi possível carregar as referências da base aprovada.');
  const manifest=await response.json();
  for(const p of manifest.pages)p.template=resourceUrl('layer-pages/'+String(p.number).padStart(2,'0')+'.json');
  return {project:record.project,manifest,media:{resourceUrl}};
 },
 async resourceJson(name){await authenticate();const r=await fetcher(this.resourceUrl(name),{credentials:'include',cache:'no-store'});if(!r.ok)throw Error('Recursos do modelo aprovado indisponíveis.');return r.json()},
 async installModel(file){await authenticate();const r=await fetcher(base+'/visual-models?authorized=true',{method:'POST',credentials:'include',headers:{'Content-Type':'application/zip','X-CSRF-Token':csrf},body:file,signal:AbortSignal.timeout(120000)});const data=await r.json();if(!r.ok)throw Error(data.detail||'Pacote do modelo inválido.');return data},

 async latestTemplate(){await authenticate();return request('/visual-projects/latest-template?exclude_sid='+encodeURIComponent(sid))},

 async create(project){await authenticate();return request(path,'POST',{project})},

 async save(project,revision){await authenticate();return request(path,'PUT',{project,expected_revision:revision})},
 async previewEyebrows(input,signal){await authenticate();if(signal?.aborted)throw signal.reason;return request(path+'/eyebrows/preview','POST',input,signal)},
 async uploadEyebrows(pair){await authenticate();return request(path+'/eyebrows/assets','POST',pair)},
 async searchHaircuts(criteria,signal){await authenticate();if(signal?.aborted)throw signal.reason;return request(path+'/haircut/search','POST',criteria,signal)},
 async approveHaircuts(batch,selections,revision){await authenticate();return request(path+'/haircut/approve','POST',{batch,selections,expected_revision:revision})},
 async hairColorOptions(signal){await authenticate();return request(path+'/hair-color/options','GET',undefined,signal)},
 async searchHairColor(criteria,signal){await authenticate();if(signal?.aborted)throw signal.reason;return request(path+'/hair-color/search','POST',criteria,signal)},
 async approveHairColor(selection,revision){await authenticate();return request(path+'/hair-color/approve','POST',{...selection,expected_revision:revision})},
 async hairFinishOptions(signal){await authenticate();return request(path+'/hair-finish/options','GET',undefined,signal)},
 async searchHairFinish(criteria,signal){await authenticate();if(signal?.aborted)throw signal.reason;return request(path+'/hair-finish/search','POST',criteria,signal)},
 async approveHairFinish(selections,revision){await authenticate();return request(path+'/hair-finish/approve','POST',{selections,expected_revision:revision})},
 async jewelryOptions(signal,page=21){await authenticate();return request(path+'/jewelry/options?page='+page,'GET',undefined,signal)},
 async searchJewelry(criteria,signal,page=21){await authenticate();if(signal?.aborted)throw signal.reason;return request(path+'/jewelry/search?page='+page,'POST',criteria,signal)},
 async approveJewelry(selections,revision,page=21){await authenticate();return request(path+'/jewelry/approve?page='+page,'POST',{selections,expected_revision:revision})},
 async glassesOptions(signal){await authenticate();return request(path+'/glasses/options','GET',undefined,signal)},
 async searchGlasses(criteria,signal){await authenticate();if(signal?.aborted)throw signal.reason;return request(path+'/glasses/search','POST',criteria,signal)},
 async approveGlasses(selections,revision){await authenticate();return request(path+'/glasses/assets','POST',{selections,expected_revision:revision})},

 async lookSeriesTones(signal){await authenticate();return request(path+'/personal-color/looks/tones','GET',undefined,signal)},
 async lookOptions(signal,page=41){await authenticate();return request(path+'/personal-color/looks?page='+page,'GET',undefined,signal)},
 async searchPrints(criteria,signal){await authenticate();return request(path+'/prints/search','POST',criteria,signal)},
 async confirmPrint(criteria,batch,candidate,revision){await authenticate();return request(path+'/prints/apply','POST',{criteria,batch,candidate,expected_revision:revision})},
 async searchStones(criteria,signal){await authenticate();if(signal?.aborted)throw signal.reason;return request(path+'/stones/search','POST',criteria,signal)},
 async confirmStone(criteria,batch,candidate,revision){await authenticate();return request(path+'/stones/apply','POST',{criteria,batch,candidate,expected_revision:revision})},
 async searchLooks(slot,criteria,signal,page=41){await authenticate();if(signal?.aborted)throw signal.reason;const params=new URLSearchParams({slot,criteria,page:String(page)});return request(path+'/personal-color/looks/search?'+params,'POST',undefined,signal)},
 async applyLooks(criteria,selections,revision,page=41){await authenticate();return request(path+'/personal-color/looks/apply?page='+page,'POST',{criteria,selections,expected_revision:revision})},
 async personalColor(signal){await authenticate();return request(path+'/personal-color','GET',undefined,signal)},
 async makeupChart(signal){await authenticate();return request(path+'/makeup-chart','GET',undefined,signal)},
 async demoBlushes(signal){await authenticate();return request(path+'/demo-blushes','GET',undefined,signal)},
 async applyDemoBlushes(revision){await authenticate();return request(path+'/demo-blushes','POST',{revision})},
 async applyMakeupChart(palette,asset,revision){
  await authenticate();
  return request(path+'/makeup-chart/apply','POST',{palette,asset,expected_revision:revision});
 },
 async registerMakeupChart(palette,file,authorized){
  await authenticate();
  const params=new URLSearchParams({palette,authorized:String(authorized)});
  const response=await fetcher(base+path+'/makeup-chart/library?'+params,{
   method:'POST',credentials:'include',headers:{'Content-Type':'application/octet-stream','X-CSRF-Token':csrf},
   body:file,signal:AbortSignal.timeout(60000),
  });
  const data=await response.json();
  if(!response.ok)throw Error(typeof data.detail==='string'?data.detail:'Não foi possível cadastrar o quadro.');
  return data;
 },
 async applyPersonalColor(palette,revision){await authenticate();return request(path+'/personal-color/apply','POST',{palette,expected_revision:revision})},
 async searchColorLandscape(signal){await authenticate();return request(path+'/personal-color/landscape/search','POST',undefined,signal)},
 async applyColorLandscape(palette,batch,candidate,revision){await authenticate();return request(path+'/personal-color/landscape/apply','POST',{palette,batch,candidate,expected_revision:revision})},
 async moodboardLibrary(slot,signal){await authenticate();return request(path+'/personal-color/moodboard/library?slot='+encodeURIComponent(slot),'GET',undefined,signal)},
 moodboardImage(slot,asset){return base+path+'/personal-color/moodboard/library/'+encodeURIComponent(asset)+'?slot='+encodeURIComponent(slot)},
 async searchMoodboard(slot,signal){await authenticate();return request(path+'/personal-color/moodboard/search?slot='+encodeURIComponent(slot),'POST',undefined,signal)},
 async applyMoodboard(selection,revision){await authenticate();return request(path+'/personal-color/moodboard/apply','POST',{...selection,expected_revision:revision})},
 async addMoodboardReference(slot,palette,file,signal){
  await authenticate();
  const params=new URLSearchParams({slot,palette,title:file.name,authorized:'true'});
  const r=await fetcher(base+path+'/personal-color/moodboard/library?'+params,{method:'POST',credentials:'include',
   headers:{'Content-Type':'application/octet-stream','X-CSRF-Token':csrf},body:file,
   signal:signal?AbortSignal.any([signal,AbortSignal.timeout(60000)]):AbortSignal.timeout(60000)});
  const data=await r.json();
  if(!r.ok)throw Error(typeof data.detail==='string'?data.detail:'Não foi possível cadastrar a referência.');
  return data;
 },

 resourceUrl(name){return base+path+'/resources/'+name.split('/').map(encodeURIComponent).join('/')},

 async upload(file){await authenticate();const response=await fetcher(base+path+'/assets',{method:'POST',credentials:'include',headers:{'Content-Type':'application/octet-stream','X-CSRF-Token':csrf},body:file,signal:AbortSignal.timeout(60000)});const data=await response.json();if(!response.ok)throw Error(data.detail||'Falha ao enviar imagem.');return data},

 async prepareReference(file){await authenticate();const response=await fetcher(base+path+'/resources/reference?authorized=true',{method:'POST',credentials:'include',headers:{'Content-Type':'application/zip','X-CSRF-Token':csrf},body:file,signal:AbortSignal.timeout(120000)});const data=await response.json();if(!response.ok)throw Error(data.detail||'Falha ao preparar referência.');return data},

 async resources(){await authenticate();return request(path+'/resources')},

 async artifact(revision,kind){await authenticate();return request(path+'/revisions/'+revision+'/'+kind,'POST')},
 async downloadArtifact(id){await authenticate();const r=await fetcher(base+path+'/artifacts/'+encodeURIComponent(id),{credentials:'include',cache:'no-store'});if(!r.ok)throw Error('Não foi possível baixar o arquivo.');return r.blob()},
 async completePackage(){await authenticate();const r=await fetcher(base+'/sessions/'+encodeURIComponent(sid)+'/complete-package?latest_only=true',{credentials:'include',cache:'no-store'});if(!r.ok)throw Error('Não foi possível exportar o atendimento.');return r.blob()},
 async revisions(){await authenticate();return request(path+'/revisions')},

 };

}

