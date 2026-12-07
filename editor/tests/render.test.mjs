import {newImage,newShape} from '../src/layers-model.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {renderSnapshot} from '../render-worker.mjs';
import {resolveScene,textStyle} from '../src/page-composition.mjs';

test('shared composition preserves geometry and resolves authenticated media with page-scoped SVG ids',()=>{
 const svg='<svg><clipPath id="clip1"/><image href="./api/assets/abc.png"/><path clip-path="url(#clip1)"/></svg>';
 const result=resolveScene(svg,3,n=>'http://local/'+n);assert.match(result,/id="page-3-clip1"/);assert.match(result,/url\(#page-3-clip1\)/);assert.match(result,/http:\/\/local\/abc.png/);
 assert.equal(textStyle({x:55}).left,55*72/25.4);
});

test('real Chromium renders 65 synthetic pages offline, local fonts, transparent layers and records overflow without changes',async()=>{
 const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'dossie-render-test-'));
 try {
  const resources=path.join(temporary,'resources');await fs.mkdir(resources);await fs.cp(new URL('../public/fonts/',import.meta.url),path.join(resources,'fonts'),{recursive:true});
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64');await fs.writeFile(path.join(resources,'sample.png'),png);
  const names=['sample.png'];for(const item of await fs.readdir(path.join(resources,'fonts')))if(!item.includes('.'))continue;else names.push('fonts/'+item);
  const project={format:'dossie-text-editor',version:3,source:'synthetic',dimensions:[508,285.75],resources:{cover:'sample.png',logo:'sample.png'},pages:Array.from({length:65},(_,i)=>({number:i+1,locked:i===0,fields:i===0?[]:[{id:'guia-p'+String(i+1).padStart(2,'0')+'-t001',x:55,y:30,width:200,height:30,fontFamily:'Montserrat',fontSize:36,lineHeight:1.2,color:'#333333',bold:true,italic:false,align:'left',content:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Página '+(i+1)+' — Árvore & estilo'}]}]}}],images:[],graphics:[],layers:[]}))};
  const photo={...newImage(2,'sample.png'),x:80,y:85,width:100,height:75,fit:'cover',zoom:1.4,panX:12,panY:-5,rotation:12};
  const circle={...newShape(2,'ellipse'),x:60,y:65,width:140,height:120,fill:'#aaccdd',opacity:.35};
  project.pages[1].images.push(photo);project.pages[1].graphics.push(circle);project.pages[1].layers.push(circle.id,photo.id);
  const templates=project.pages.map(()=>({defs:'',sequence:[{type:'static',markup:'<rect width="1440" height="810" fill="#e7e8eb"/><path d="M85.03937 0V810M0 56.69291H1440" stroke="#ad9551" stroke-width=".7937008"/>'}]}));
  const input={project,catalog:{pages:project.pages.map(()=>({images:[],graphics:[]}))},templates,resources:names};const before=JSON.stringify(input);
  const result=await renderSnapshot(input,resources,path.join(temporary,'pdf'),{pdf:true,thumbnails:false});assert.equal(result.pages,65);assert.deepEqual(result.issues,[]);assert.equal(JSON.stringify(input),before);assert.equal((await fs.readFile(path.join(temporary,'pdf/dossie.pdf'))).subarray(0,5).toString(),'%PDF-');
  // The Python backend suite checks MediaBox and embedded font descriptors.
  const destination=process.env.DOSSIE_SYNTHETIC_PDF;
  if(destination)await fs.copyFile(path.join(temporary,'pdf/dossie.pdf'),destination);
  // A real review PDF keeps searchable empty-slot labels; final PDF blocks them.
  const empty={...newImage(3,'original'),name:'Foto da cliente - corpo inteiro',visible:false,
    slot:{role:'foto_cliente',kind:'image',state:'empty',required:true,scope:'same_account'}};
  project.pages[2].images.push(empty);project.pages[2].layers.push(empty.id);
  input.review=true;
  const review=await renderSnapshot(input,resources,path.join(temporary,'review'),{pdf:true,thumbnails:false});
  assert.ok(review.issues.some(i=>i.field===empty.id&&i.problem==='Imagem não preenchida'));
  const reviewDestination=process.env.DOSSIE_SYNTHETIC_REVIEW_PDF;
  if(reviewDestination)await fs.copyFile(path.join(temporary,'review/dossie.pdf'),reviewDestination);
  input.review=false;
  await assert.rejects(()=>renderSnapshot(input,resources,path.join(temporary,'blocked'),{pdf:true,thumbnails:false}),/bloqueado/);
  empty.slot.state='unused';
  await renderSnapshot(input,resources,path.join(temporary,'unused'),{pdf:true,thumbnails:false});
  project.pages[1].fields[0].height=1;project.pages[2].fields[0].content.content[0].content[0].text='Digite seu texto';
  const audit=await renderSnapshot(input,resources,path.join(temporary,'audit'),{pdf:false,thumbnails:false});assert.ok(audit.issues.some(i=>i.page===2&&/excede/.test(i.problem)));assert.ok(audit.issues.some(i=>i.page===3&&/placeholder/.test(i.problem)));
 } finally {await fs.rm(temporary,{recursive:true,force:true})}
});
