import {test} from 'node:test';
import assert from 'node:assert/strict';
import {colorAdviceStatus,colorObservations,confirmColorAdvice,mergeColorDefaults,savedColorSamples,
  setColorOrientation,suggestCautionText,suggestColorPairs,validateColorPages} from '../src/color-reference-model.mjs';

const cool = {asset:'a'.repeat(64)+'.png',colors:['#E7E1CD','#EAB5C9','#964F6F','#A4B6CB','#505696','#115C66','#66C6BA']};
const light = {asset:'b'.repeat(64)+'.png',colors:['#EEE0AB','#F2AEC8','#EA8594','#AD69A1','#9F8EC4','#A2C1E2','#6BC9C9']};
const context = ['Fria','Suave','Clara','Médio'];
const mockDoc = text => ({type:'doc',content:[{type:'paragraph',content:text?[{type:'text',text}]:[]}]});

function project() {
  const pages=Array.from({length:69},(_,i)=>({number:i+1,fields:[],graphics:[],images:[],layers:[]}));
  for(const [number,fields,graphics] of [[38,3,17],[39,5,6],[40,3,8]]){
    const page=pages[number-1];
    page.fields=Array.from({length:fields},(_,i)=>({id:`guia-p${number}-t00${i+1}`,content:mockDoc('')}));
    page.graphics=Array.from({length:graphics},(_,i)=>{
      const id=`guia-p${number}-v${String(i+1).padStart(3,'0')}`;
      return {id,sourceId:id,asset:'original',locked:false,visible:false,x:10+i,y:20+i,
        slot:{state:'empty',role:'material_padrao'}};
    });
    page.layers=page.graphics.map(i=>i.id);
  }
  return {visual_model:{id:'shared-exemplo4-069'},pages};
}

test('combinações de Verão Frio vêm da cartela e Verão Claro deixa pares sem amostras pendentes',()=>{
  assert.deepEqual(suggestColorPairs(cool.colors),[['#E7E1CD','#A4B6CB'],['#115C66','#66C6BA'],['#EAB5C9','#964F6F']]);
  const [neutral,analog,mono]=suggestColorPairs(light.colors);
  assert.deepEqual(neutral,['','']);
  assert.ok(analog.every(color=>light.colors.includes(color)));
  assert.deepEqual(mono,['','']);
  assert.deepEqual(suggestColorPairs(['#AAAAAA','#AAAAAA']),[['',''],['',''],['','']]);
});

test('confirmar combinações só preenche a página 39 e sinaliza troca de cartela sem sobrescrever',()=>{
  const input=project();
  const colors=suggestColorPairs(cool.colors).flat();
  const result=confirmColorAdvice(input,39,cool,colors);
  assert.deepEqual(savedColorSamples(result.pages[38]),colors);
  assert.deepEqual(result.pages[37],input.pages[37]);
  assert.deepEqual(result.pages[38].layers,input.pages[38].layers);
  assert.deepEqual(result.pages.filter((_,i)=>i!==38),input.pages.filter((_,i)=>i!==38));
  assert.equal(colorAdviceStatus(result,'combinations',cool,[]),'current');
  assert.equal(colorAdviceStatus(result,'combinations',light,[]),'review');
  assert.throws(()=>confirmColorAdvice(input,39,cool,['#FFFFFF','','','','','']),/dois tons/);
  assert.deepEqual(validateColorPages(result,result.color_pages),result.color_pages);
});

test('ressalvas usam só os dados fornecidos, mantêm lacunas e pedem revisão ao mudar o contraste',()=>{
  const input=project();
  assert.deepEqual(colorObservations({avaliacao:{teste_coloracao:{intensidade:' Suave '}}}),['','Suave','','']);
  assert.equal(suggestCautionText(['','','','']),'');
  const text=suggestCautionText(context);
  assert.match(text,/muito quentes/);
  assert.match(text,/médio/);
  assert.ok(text.length<=230);
  const tones=['#ED5729','','','','','','',''];
  const result=confirmColorAdvice(input,40,cool,tones,{text,observations:context});
  assert.deepEqual(savedColorSamples(result.pages[39]),tones);
  assert.deepEqual(result.pages.slice(0,39),input.pages.slice(0,39));
  assert.equal(colorAdviceStatus(result,'cautions',cool,context),'current');
  assert.equal(colorAdviceStatus(result,'cautions',cool,['Fria','Suave','Clara','Baixo']),'review');
  assert.equal(colorAdviceStatus(result,'cautions',light,context),'review');
  assert.throws(()=>confirmColorAdvice(input,40,cool,tones,{text:'',observations:context}),/justificativa/);
  assert.throws(()=>validateColorPages(result,{cautions:{palette:cool.asset,observations:[]}}),/inválidas/);
});

test('padrões no modelo anterior preservam campos preenchidos, e orientação individual fica separada',()=>{
  const input=project(),base=project();
  const heading = base.pages[37].fields[1];
  Object.assign(heading,{content:mockDoc('CORES UNIVERSAIS'),category:'padrao_consultora'});
  base.pages[37].graphics[0].colorUniversal = true;
  input.pages[37].fields[2].content=mockDoc('Orientação anterior');
  const initialized=mergeColorDefaults(input,base);
  const oriented=setColorOrientation(initialized,'Experimente um lenço.');
  assert.deepEqual(oriented.pages[37].fields.slice(0,3),initialized.pages[37].fields);
  assert.deepEqual(oriented.pages[37].graphics,initialized.pages[37].graphics);
  assert.equal(initialized.pages[37].fields[2].content.content[0].content[0].text,'Orientação anterior');
  assert.deepEqual(setColorOrientation(oriented,'').pages,initialized.pages);
});
