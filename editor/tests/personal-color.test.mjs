import assert from 'node:assert/strict';
import {test} from 'node:test';
import {personalColorPage,placePersonalColor,placeColorLandscape,shouldApplyPersonalColor} from '../src/personal-color-model.mjs';

const chartAsset = 'c'.repeat(64)+'.png';
const firstLandscape = 'a'.repeat(64)+'.png';
const secondLandscape = 'b'.repeat(64)+'.png';
const fixture = () => {
  const pages = Array.from({length:69}, (_,index)=>({number:index+1}));
  pages[35] = {number:36, locked:false, images:[{id:'guia-p36-i001',asset:'original',slot:{role:'material_padrao',state:'empty'}}],
    graphics:[], layers:['guia-p36-i001'],
    fields:[{id:'guia-p36-t004',fontSize:29,content:{type:'doc',content:[{type:'paragraph'}]}}]};
  return {visual_model:{id:'shared-exemplo4-069'}, pages};
};

test('cartela e legenda ficam restritas à página 36, mantendo a formatação do texto', () => {
  const input = fixture();
  assert.equal(personalColorPage(input).empty,true);
  const output = placePersonalColor(input,{asset:chartAsset,name:'Verão Claro'});
  assert.deepEqual(output.pages.slice(0,35),input.pages.slice(0,35));
  assert.deepEqual(output.pages.slice(36),input.pages.slice(36));
  const {chart,caption} = personalColorPage(output);
  assert.equal(chart.asset,chartAsset);
  assert.equal(chart.slot.state,'filled');
  assert.equal(caption.fontSize,29);
  assert.equal(caption.content.content[0].content[0].text,'Sua cartela é: Verão Claro');
  assert.equal(personalColorPage(input).chart.asset,'original');
});

test('aprovar e trocar uma paisagem não altera a cartela nem a legenda', () => {
  const chartOnly = placePersonalColor(fixture(),{asset:chartAsset,name:'Verão Claro'});
  const together = placeColorLandscape(chartOnly,firstLandscape);
  const replaced = placeColorLandscape(together,secondLandscape);
  const view = personalColorPage(replaced);
  assert.deepEqual(view.chart,personalColorPage(chartOnly).chart);
  assert.deepEqual(view.caption,personalColorPage(chartOnly).caption);
  assert.equal(view.landscape.asset,secondLandscape);
  assert.equal(view.landscape.x+view.landscape.width,view.chart.x);
  assert.equal(replaced.pages[35].layers.length,2);
});

test('o editor aplica mudanças de diagnóstico e conserva a imagem de revisões da mesma cartela', () => {
  const clear = {id:'verao-claro', name:'Verão Claro', asset:chartAsset};
  const cool = {id:'verao-frio', name:'Verão Frio', asset:'d'.repeat(64)+'.png'};
  assert.equal(shouldApplyPersonalColor(personalColorPage(fixture()),clear),true);
  const original = placeColorLandscape(placePersonalColor(fixture(),clear),firstLandscape);
  const current = personalColorPage(original);
  assert.equal(shouldApplyPersonalColor(current,{...clear,asset:cool.asset}),false);
  assert.equal(shouldApplyPersonalColor(current,cool),true);
  const changed = personalColorPage(placePersonalColor(original,cool));
  assert.equal(changed.chart.asset,cool.asset);
  assert.equal(changed.caption.content.content[0].content[0].text,'Sua cartela é: Verão Frio');
  assert.deepEqual(changed.landscape,current.landscape);
  current.chart.locked = true;
  assert.equal(shouldApplyPersonalColor(current,cool),false);
});
