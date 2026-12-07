import assert from 'node:assert/strict';
import test from 'node:test';
import {LOOK_SLOTS,composeLooks,lookReviewed,lookNote,restoreOpeningPhoto} from '../src/look-reference-model.mjs';
import {validateColorPages} from '../src/color-reference-model.mjs';

const empty = {type:'doc',content:[{type:'paragraph'}]};
const asset = 'a'.repeat(64)+'.png';
const plan = {palette:'b'.repeat(64)+'.png',key:'c'.repeat(64)};
const slot = LOOK_SLOTS[0];
function original() {
  const pages = Array.from({length:69},(_,i)=>({number:i+1}));
  pages[38].locked = false;
  Object.assign(pages[40],{
    locked:false,
    fields:['guia-p41-t002','guia-p41-t003'].map(id=>({id,fontSize:25,content:empty})),
    images:[{id:slot,sourceId:slot,x:90,y:110,width:110,height:160,asset:'original',locked:false,
      slot:{role:'referencia_sugerida',state:'empty'}}],
  });
  return {visual_model:{id:'shared-exemplo4-069'},pages};
}

test('looks preview changes only page 41, preserves its frames and records the diagnosis',()=>{
  const base = original();
  const snapshot = structuredClone(base);
  const edited = composeLooks(base,plan,'Claros e frios.',{[slot]:asset});
  assert.deepEqual(base,snapshot);
  assert.deepEqual(edited.pages.filter(page=>page.number!==41),base.pages.filter(page=>page.number!==41));
  const frame = edited.pages[40].images[0];
  assert.equal(frame.asset,asset);
  assert.equal(frame.x,90);
  assert.equal(frame.height,160);
  assert.equal(frame.fit,'cover');
  assert.equal(lookNote(edited.pages[40]),'Claros e frios.');
  assert.equal(edited.pages[40].fields[0].fontSize,25);
  assert.equal(lookReviewed(edited,frame,plan),true);
  assert.equal(lookReviewed(edited,frame,{...plan,key:'d'.repeat(64)}),false);
  assert.deepEqual(validateColorPages(edited,edited.color_pages),edited.color_pages);
  assert.throws(()=>composeLooks(base,plan,'Claros e frios.',{'guia-p42-i001':asset}));
});


test('harmonia preserva o texto didático e aplica cores e fotos só na própria página',()=>{
  const base=original();
  const page=base.pages[42];
  const id='guia-p43-i001';
  Object.assign(page,{locked:false,fields:[2,3].map(n=>({
    id:`guia-p43-t00${n}`,fontSize:24,content:{type:'doc',content:[{type:'text',text:'Didático'}]},
  })),images:[{id,sourceId:id,asset:'original',locked:false,slot:{role:'referencia_sugerida',state:'empty'}}],
  graphics:[{id:'guia-p43-v001',asset,slot:{state:'filled'}}, ...[13,14,15,16].map(i=>({
    id:`guia-p43-v0${i}`,asset:'shape',slot:{state:'filled'},
  }))]});
  const harmony={...plan,page:43,colors:['#EAB5C9','#964F6F']};
  const next=composeLooks(base,harmony,'',{[id]:asset});
  assert.deepEqual(next.pages[42].fields,page.fields);
  assert.deepEqual(next.pages[42].graphics.slice(1).map(i=>[i.fill,i.slot.state]),[
    ['#EAB5C9','filled'],['#964F6F','filled'],[undefined,'unused'],[undefined,'unused'],
  ]);
  assert.deepEqual(next.pages[40],base.pages[40]);
  assert.equal(next.color_pages.looks_43.images[id],asset);
  assert.deepEqual(validateColorPages(next,next.color_pages),next.color_pages);
  assert.throws(()=>composeLooks(base,{...harmony,pending:true},'',{}));
});

test('as três fotos da abertura são independentes e restauração preserva o restante',()=>{
  const base=original();
  const page=base.pages[46];
  const id='guia-p47-iu-esquerda';
  const ids=[id,'guia-p47-iu-centro','guia-p47-iu-direita'];
  Object.assign(page,{locked:false,fields:[{id:'guia-p47-t001',fontSize:46,content:empty}],
    images:ids.map(ident=>({id:ident,sourceId:null,asset,visible:true,locked:false,fit:'cover',
      slot:{role:'referencia_sugerida',state:'filled'}})),graphics:[]});
  const updated='d'.repeat(64)+'.png';
  const val={...plan,page:47};
  const edited=composeLooks(base,val,'',{[id]:updated});
  assert.equal(edited.pages[46].images[0].asset,updated);
  assert.deepEqual(edited.pages[46].images.slice(1),page.images.slice(1));
  assert.deepEqual(edited.pages[46].fields,page.fields);
  assert.deepEqual(edited.pages[45],base.pages[45]);
  assert.deepEqual(validateColorPages(edited,edited.color_pages),edited.color_pages);
  assert.throws(()=>composeLooks(base,val,'',{[id]:updated,[ids[1]]:updated}));
  const restored=restoreOpeningPhoto(edited,id,asset);
  assert.equal(restored.pages[46].images[0].asset,asset);
  assert.equal(restored.color_pages.looks_47,undefined);
});
