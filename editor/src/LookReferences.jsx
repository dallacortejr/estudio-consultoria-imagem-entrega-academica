import React,{useEffect,useState} from 'react';
import {HARMONY_LABELS,LOOK_PAGE,MAX_LOOK_NOTE,OPENING_FRAMES,OPENING_PAGE,lookFrames,lookNote,lookReviewed,lookRecord,lookSlots} from './look-reference-model.mjs';
import './haircut-references.css';
import {looksByTone} from './look-series.mjs';

function LookFrame({frame,number,pair,plan,client,selected,used,disabled,onSelect,reviewed}) {
  const [found,setFound] = useState(null);
  const [failure,setFailure] = useState('');
  const [attempt,retry] = useState(frame.slot.state==='empty'||plan.page===OPENING_PAGE&&!reviewed ? 1 : 0);
  const [pending,setPending] = useState(Boolean(attempt));
  const slot = frame.id;

  useEffect(()=>{
    if (!attempt) return;
    const controller = new AbortController();
    client.searchLooks(slot,plan.key,controller.signal,plan.page).then(value=>{
      if (!controller.signal.aborted) setFound(value);
    }).catch(error=>{
      if (!controller.signal.aborted) setFailure(error.message);
    }).finally(()=>{
      if (!controller.signal.aborted) setPending(false);
    });
    return ()=>controller.abort();
  },[attempt,client,plan.key,plan.page,slot]);

  const existing = frame.asset!=='original' && frame.slot.state==='filled';
  return <fieldset>
    <legend>{OPENING_FRAMES[slot]?.label??'Look '+number}</legend>
    {OPENING_FRAMES[slot]&&<p className="small">{OPENING_FRAMES[slot].detail}</p>}
    <div className="actions">{pair.map((color,index)=><span key={index}>
      <span aria-hidden="true" style={{backgroundColor:color,width:14,height:14,border:'1px solid #888',display:'inline-block',verticalAlign:'middle',marginRight:5}}/>{color}
    </span>)}</div>
    {existing && <p className="small">{reviewed?'Look presente nesta composição.':'Confira a foto atual para a cartela e as combinações da ficha.'}</p>}
    <button type="button" disabled={disabled||pending} onClick={()=>{
      setFound(null);setFailure('');setPending(true);onSelect(null);retry(value=>value+1);
    }}>{attempt?'Refazer busca':'Buscar até três sugestões'}</button>
    {pending && <p role="status">Buscando referências deste look…</p>}
    {failure && <p role="alert">{failure}</p>}
    {found && !found.suggestions.length && <p role="status">Nenhum resultado compatível com as cores e a licença.</p>}
    {!!found?.suggestions.length && <div className="haircut-results">{found.suggestions.map(option=>
      <figure key={option.id}>
        <img src={'data:image/png;base64,'+option.preview} alt={option.title} loading="lazy"/>
        <figcaption>{option.title}
          <span>{option.creator && <>{option.creator} · </>}<a href={option.source_url} target="_blank" rel="noreferrer">Fonte</a>
            {' · '}<a href={option.license_url} target="_blank" rel="noreferrer">{option.license}</a></span>
          <button type="button" disabled={disabled||used.includes(option.source_url)}
            aria-pressed={selected?.id===option.id}
            onClick={()=>onSelect(selected?.id===option.id ? null : {...option,batch:found.batch})}>
            {selected?.id===option.id?'Remover da seleção':'Selecionar look'}</button>
        </figcaption>
      </figure>)}</div>}
  </fieldset>;
}

function LookChoices({project,page,displayPage=page.number,plan,client,disabled,preview,onPreview,onConfirm}) {
  const [choices,setChoices] = useState({});
  const [note,setNote] = useState(null);
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  const orientation = page.number===LOOK_PAGE;
  const single = page.number===OPENING_PAGE || looksByTone(page.number);
  const saved = project.color_pages?.[lookRecord(page.number)];
  const previousNote = lookNote(page);
  const displayedNote = note ?? (previousNote || plan.note);
  const stale = saved && saved.criteria!==plan.key;
  const frames = lookFrames(page);
  const currentChoices = Object.fromEntries(frames.filter(image=>choices[image.id]).map(image=>[image.id,choices[image.id]]));
  const picked = Object.keys(currentChoices).length;

  async function run(action) {
    setBusy(true);setMessage('');
    try {await action();}
    catch (error) {setMessage(error.message);}
    finally {setBusy(false);}
  }

  return <>
    <p><strong>{plan.name}</strong> · {picked} de {frames.length} looks selecionados</p>
    {stale && <p role="status">A ficha ou as combinações mudaram. Confira a orientação e as imagens antes de aplicar.</p>}
    {orientation&&<label>Orientação de uso<textarea rows={2} maxLength={MAX_LOOK_NOTE} value={displayedNote}
      disabled={disabled||busy||!!preview} onChange={event=>setNote(event.target.value)}/></label>}
    {orientation&&stale && <button type="button" disabled={disabled||busy||!!preview} onClick={()=>setNote(plan.note)}>Usar orientação da ficha atual</button>}
    {frames.map(frame=><LookFrame key={frame.id} frame={frame} number={lookSlots(page.number).indexOf(frame.id)+1}
      pair={plan.pairs[frame.id]} plan={plan} client={client} reviewed={lookReviewed(project,frame,plan)}
      selected={currentChoices[frame.id]} used={Object.entries(currentChoices).filter(([slot])=>slot!==frame.id).map(([,option])=>option.source_url)}
      disabled={disabled||busy||!!preview} onSelect={value=>setChoices(items=>single?(value?{[frame.id]:value}:{}):({...items,[frame.id]:value}))}/>)}
    {message && <p role="alert">{message}</p>}
    <div className="actions">{preview ? <>
      <button type="button" disabled={disabled||busy} onClick={()=>void run(async()=>{
        await onConfirm(preview);
        setChoices({});setNote(null);
      })}>{single?'Confirmar troca desta foto':'Confirmar e aplicar à página'}</button>
      <button type="button" disabled={busy} onClick={()=>onPreview(null)}>Cancelar prévia</button>
    </> : <button type="button" disabled={disabled||busy||orientation&&!displayedNote.trim()||single&&!picked}
      onClick={()=>void run(()=>onPreview({snapshot:project,plan,choices:currentChoices,note:displayedNote}))}>Ver prévia da página {displayPage}</button>}</div>
  </>;
}

function RestoreOpening({project,page,originals,disabled,onRestore}) {
  const [message,setMessage] = useState('');
  const frames = lookFrames(page).filter(frame=>originals?.[frame.id] && frame.asset!==originals[frame.id]);
  if (page.number!==OPENING_PAGE || !frames.length) return null;
  return <div className="actions">
    {frames.map(frame=><button type="button" key={frame.id} disabled={disabled} onClick={()=>{
      setMessage('');
      try {onRestore(project,frame.id,originals[frame.id]);} catch(error) {setMessage(error.message);}
    }}>Restaurar foto original · {OPENING_FRAMES[frame.id].label}</button>)}
    {message && <p role="alert">{message}</p>}
  </div>;
}

export function LookReferences(props) {
  const {client,page} = props;
  const number = page.number;
  const [attempt,retry] = useState(0);
  const [data,setData] = useState(null);
  const [failure,setFailure] = useState('');
  useEffect(()=>{
    const controller = new AbortController();
    client.lookOptions(controller.signal,number).then(value=>{
      if (!controller.signal.aborted) setData(value);
    }).catch(error=>{
      if (!controller.signal.aborted) setFailure(error.message);
    });
    return ()=>controller.abort();
  },[client,attempt,number]);

  return <section className="haircut-references" aria-labelledby="look-references-heading">
    <h2 id="look-references-heading">{looksByTone(number)?'Fotos de looks por cor':number===OPENING_PAGE?'Fotos da abertura':(HARMONY_LABELS[number]??'Cores para abusar')+' · looks da cartela'}</h2>
    {number===OPENING_PAGE&&<RestoreOpening {...props} originals={data?.originals} disabled={props.disabled||!!props.preview}/>}
    {failure ? <><p role="alert">{failure}</p><button type="button" onClick={()=>{setFailure('');retry(value=>value+1);}}>Atualizar ficha</button></> :
      !data ? <p role="status">Consultando a cartela e as combinações…</p> :
      !data.plan ? <p>Confirme uma cartela na ficha para buscar looks.</p> :
      data.plan.pending ? <p>{data.plan.name} · Esta harmonia está pendente na cartela. Confira o exemplo didático da página.</p> :
      <LookChoices key={data.plan.key} {...props} plan={data.plan}/>}
  </section>;
}
