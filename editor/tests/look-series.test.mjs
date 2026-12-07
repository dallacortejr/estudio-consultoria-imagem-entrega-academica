import assert from 'node:assert/strict';
import {test} from 'node:test';
import {prepareLookSeries,toggleLookTone,visiblePages} from '../src/look-series.mjs';
import {composeLooks} from '../src/look-reference-model.mjs';

const palette = 'a'.repeat(64)+'.png';
const tones = ['creme','rosa','malva','azul','índigo','petróleo','verde-água'].map((name,i)=>({name,hex:'#12345'+i}));
function sample() {
  const pages = Array.from({length:69},(_,i)=>{
    const number=i+1,prefix='guia-p'+number+'-';
    const images=[1,2,3].map(j=>({id:prefix+'i00'+j,sourceId:prefix+'i00'+j,slot:{role:'referencia_sugerida',state:'empty'}}));
    return {number,fields:[{id:prefix+'t001'}],images,graphics:[{id:prefix+'v001',standardBand:true}],
      layers:[...images.map(item=>item.id),prefix+'v001']};
  });
  return {pages,visual_model:{id:'shared-exemplo4-069'}};
}
test('the selected swatches project consecutive printed pages without renumbering fields',()=>{
  const previous=sample();
  let next=prepareLookSeries(previous,{palette,tones});
  assert.equal(visiblePages(next).length,69);
  for (const i of [0,1,4,5]) next=toggleLookTone(next,i,false);
  const visible=visiblePages(next);
  assert.equal(visible.length,65);
  assert.deepEqual(visible.slice(47,51).map(page=>page.number),[50,51,54,55]);
  assert.deepEqual(visible.at(-1),previous.pages[68]);
  assert.deepEqual(visible[50].fields,previous.pages[54].fields);
  const looksPage = next.pages[49];
  assert.equal(looksPage.fields[0].content.content[0].content[0].text,'Looks em malva');
  const [banner] = looksPage.graphics;
  assert.equal(banner.asset,'shape');
  assert.ok(banner.y<0);
  assert.equal(banner.y + banner.height - looksPage.images[0].y,16);
  assert.equal(looksPage.layers.at(-1),banner.id);
  assert.equal(looksPage.fields[0].fontSize,48);
  assert.equal(previous.look_series,undefined);
});
test('disabling a tone keeps its photo and changing the palette clears its three frames',()=>{
  let next=prepareLookSeries(sample(),{palette,tones});
  const id='guia-p50-i002',asset='b'.repeat(64)+'.png';
  const plan={page:50,palette,colors:[tones[2].hex],key:'c'.repeat(64)};
  next=composeLooks(next,plan,'',{[id]:asset});
  assert.equal(next.pages[49].images[1].asset,asset);
  assert.equal(next.pages[49].images[0].asset,'original');
  next=toggleLookTone(toggleLookTone(next,2,false),2,true);
  assert.equal(next.pages[49].images[1].asset,asset);
  assert.throws(()=>composeLooks(next,plan,'',{[id]:asset,'guia-p50-i001':asset}),/Confira/);
  const newDraft=prepareLookSeries(next,{palette:'d'.repeat(64)+'.png',tones});
  assert.equal(newDraft.pages[49].images[1].asset,'original');
  assert.equal(newDraft.color_pages.looks_50,undefined);
  assert.equal(next.pages[49].images[1].asset,asset);
});
