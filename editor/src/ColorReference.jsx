import React,{useEffect,useState} from 'react';
import {CLEAR_SUMMER_REFERENCE, HEX, MAX_CAUTION_NOTE, PAIR_LABELS, colorAdviceStatus, colorObservations,
  colorOrientation, colorPageText, fixedColorLayer, savedColorSamples, suggestCautionText,
  suggestColorPairs} from './color-reference-model.mjs';
import './haircut-references.css';

function Swatch({label,value,onChange,list=undefined,disabled}) {
  return <div className="actions">
    <input type="color" value={HEX.test(value)?value:'#ffffff'} style={{width:34,flexShrink:0}}
      aria-label={'Escolher '+label} disabled={disabled} onChange={e=>onChange(e.target.value)}/>
    <label>{label}<input type="text" maxLength={7} placeholder="#RRGGBB" value={value} list={list}
      disabled={disabled} aria-invalid={Boolean(value&&!HEX.test(value))} onChange={e=>onChange(e.target.value.trim())}/></label>
  </div>;
}

export function ColorReference({project,page,client,session,disabled,defaultsNeeded,onDefaults,onOrientation,onConfirm}) {
  const number = page.number;
  const [data,setData] = useState(null);
  const [edited,setEdited] = useState(null);
  const [note,setNote] = useState(null);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const list = 'cores-cartela-'+number;
  const palette = data?.palette;
  const observations = colorObservations(session);
  const kind = number===39?'combinations':'cautions';
  const state = colorAdviceStatus(project,kind,palette,observations);
  const stale = Boolean(data && state==='review');
  const sourceFixed = page.graphics.some(fixedColorLayer);
  const suggestions = number===39 && palette ? suggestColorPairs(palette.colors).flat() : Array(8).fill('');
  const current = savedColorSamples(page);
  const values = edited ?? (state==='current' || state==='new' && current.some(Boolean) ? current : suggestions);
  const detail = note ?? (number===38?colorOrientation(page):
    state==='current' || state==='new' && colorPageText(page) ? colorPageText(page) : suggestCautionText(observations));

  useEffect(()=>{
    if (number===38) return;
    const controller = new AbortController();
    client.personalColor(controller.signal).then(result=>{
      if (!controller.signal.aborted) setData(result);
    }).catch(error=>{if (!controller.signal.aborted) setMessage(error.message);});
    return ()=>controller.abort();
  },[client,number]);

  async function run(action) {
    setBusy(true);
    setMessage('');
    try {await action();}
    catch(error) {setMessage(error.message);}
    finally {setBusy(false);}
  }

  function change(i,value) {
    setEdited(values.map((color,index)=>index===i?value.toUpperCase():color));
  }

  function confirm() {
    void run(async ()=>{
      await onConfirm(project,number,palette,values,{text:detail,observations});
      setEdited(null);
      setNote(null);
    });
  }

  return <section className="haircut-references" aria-labelledby="color-reference-heading">
    <h2 id="color-reference-heading">{number===38?'Cores universais':number===39?'Combinações da cartela':'Cores com ressalva'}</h2>
    {defaultsNeeded && <button type="button" disabled={disabled||busy}
      onClick={()=>void run(()=>onDefaults(project))}>Preencher referências padrão</button>}
    {message && <p role="alert">{message}</p>}
    {busy && <p role="status">Preparando o rascunho…</p>}
    {number===38 ? <>
      <p className="small">As 12 amostras são fixas no modelo Exemplo 4.</p>
      {sourceFixed && <><label>Orientação individual<textarea value={detail} maxLength={120} rows={2}
        disabled={disabled||busy} onChange={e=>setNote(e.target.value)}/></label>
        <button type="button" disabled={disabled||busy||note===null}
          onClick={()=>void run(async()=>{await onOrientation(project,detail);setNote(null);})}>Aplicar orientação individual</button></>}
    </> : <>
      {!data && !message && <p role="status">Consultando a ficha…</p>}
      {data && !palette && <p>Confirme uma cartela na avaliação de coloração da ficha.</p>}
      {stale && <p role="alert">A ficha mudou. Confira as escolhas anteriores antes de confirmar novamente.</p>}
      {palette && <>
        <p><strong>{palette.name}</strong></p>
        <fieldset disabled={disabled||busy}>
          <datalist id={list}>{palette.colors.map(color=><option key={color} value={color}/>)}</datalist>
          {number===39 ? <>
            <p className="small">Os pares sugeridos partem das amostras da cartela. Confira a composição com o moodboard da página 37.</p>
            {palette.id==='verao-claro' && <button type="button"
              onClick={()=>setEdited([...CLEAR_SUMMER_REFERENCE])}>Ver pares do Exemplo 4 neste painel</button>}
            {PAIR_LABELS.map((pair,i)=><fieldset key={pair}>
              <legend>{pair}</legend>
              <div className="haircut-criteria">{[0,1].map(j=><Swatch key={j} label={pair+' · cor '+(j+1)}
                value={values[2*i+j]} onChange={value=>change(2*i+j,value)} list={list} disabled={false}/>)}</div>
              {!values[2*i] && !values[2*i+1] && <p className="small">Par pendente. Escolha os dois tons para incluí-lo.</p>}
            </fieldset>)}
          </> : <>
            <dl className="haircut-criteria">
              {['Temperatura','Intensidade','Profundidade','Contraste observado'].map((label,i)=>
                <div key={label}><dt>{label}</dt><dd>{observations[i]||'Pendente na ficha'}</dd></div>)}
            </dl>
            <label>Justificativa e orientação de uso<textarea rows={3} value={detail} maxLength={MAX_CAUTION_NOTE}
              onChange={e=>setNote(e.target.value)}/></label>
            <div className="haircut-criteria">{values.map((color,i)=><Swatch key={i} label={'Tom com ressalva '+(i+1)}
              value={color} onChange={value=>change(i,value)} disabled={false}/>)}</div>
          </>}
          <button type="button" disabled={defaultsNeeded} onClick={confirm}>{number===39?'Confirmar combinações':'Confirmar ressalvas'}</button>
        </fieldset>
      </>}
    </>}
  </section>;
}
