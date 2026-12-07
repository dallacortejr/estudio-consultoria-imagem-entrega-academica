import React,{useEffect,useRef,useState} from 'react';
import {PRINT_PATTERNS,PRINT_SCALES,printCriteria,printStamp,printTargets} from './print-model.mjs';
import './haircut-references.css';

function PrintFrame({project,frame,label,client,disabled,onChange,onPreview}) {
  const [result,setResult]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const request=useRef(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  const criteria=printCriteria(project,frame.id);
  const previous=project.print_pages.reviewed[frame.id];
  const stale=previous?.asset===frame.asset && previous.input!==printStamp(criteria);

  async function search() {
    const controller=new AbortController();
    request.current=controller;
    setError('');setBusy(true);setResult(null);
    try {
      const found=await client.searchPrints(criteria,controller.signal);
      if (!controller.signal.aborted) setResult(found);
    } catch(err) {
      if (!controller.signal.aborted) setError(err.message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <fieldset>
    <legend>{label}</legend>
    {criteria.kind && <div className="actions">
      <label>Tipo de estampa<select value={criteria.kind} disabled={disabled} onChange={e=>onChange(frame.id,'kind',e.target.value)}>
        {Object.entries(PRINT_PATTERNS).map(([key,value])=><option key={key} value={key}>{value}</option>)}
      </select></label>
      <label>Escala<select value={criteria.scale} disabled={disabled} onChange={e=>onChange(frame.id,'scale',e.target.value)}>
        {Object.entries(PRINT_SCALES).map(([key,value])=><option key={key} value={key}>{value}</option>)}
      </select></label>
    </div>}
    {stale&&<p role="status">Critérios alterados. A imagem atual ficará até você confirmar outra.</p>}
    {!stale&&frame.slot.state==='filled'&&<p className="small">Imagem presente nesta composição.</p>}
    <button type="button" onClick={()=>void search()} disabled={disabled||busy||criteria.description===''}>Buscar até três sugestões</button>
    {busy&&<p role="status">Buscando referências de estampa…</p>}
    {error&&<p role="alert">{error}</p>}
    {result&&!result.suggestions.length&&<p>Nenhuma referência compatível. Você pode mudar os critérios ou usar uma imagem do computador.</p>}
    {!!result?.suggestions.length&&<div className="haircut-results">{result.suggestions.map(option=>
      <figure key={option.id}>
        <img src={'data:image/png;base64,'+option.preview} alt={option.title} loading="lazy"/>
        <figcaption>{option.title}
          <span>{option.creator&&option.creator+' · '}<a href={option.source_url} target="_blank" rel="noreferrer">Fonte</a> ·{' '}
          <a href={option.license_url} target="_blank" rel="noreferrer">{option.license}</a></span>
          <button type="button" disabled={disabled} onClick={()=>onPreview({snapshot:project,criteria,batch:result.batch,option})}>
            Ver na página
          </button>
        </figcaption>
      </figure>)}</div>}
  </fieldset>;
}

export function PrintReferences({project,page,client,disabled,preview,onPreview,onConfirm,onChange}) {
  const [saving,setSaving]=useState(false),[error,setError]=useState('');
  const targets=printTargets(project,page);
  return <section className="haircut-references" aria-labelledby="print-references-heading">
    <h2 id="print-references-heading">Referências de estampas</h2>
    {page===58&&<label>Descreva o animal print<textarea maxLength={140} rows={2} disabled={disabled||!!preview}
      value={project.print_pages.animal} onChange={e=>onChange(null,'animal',e.target.value)}/></label>}
    {targets.map(({frame,label})=><PrintFrame key={JSON.stringify(printCriteria(project,frame.id))}
      project={project} frame={frame} label={label} client={client} disabled={disabled||!!preview}
      onChange={onChange} onPreview={onPreview}/>)}
    {preview&&<div className="actions">
      <button type="button" disabled={disabled||saving} onClick={async()=>{
        setSaving(true);setError('');
        try {await onConfirm(preview);} catch(err) {setError(err.message);} finally {setSaving(false);}
      }}>Confirmar troca desta foto</button>
      <button type="button" disabled={saving} onClick={()=>{onPreview(null);setError('');}}>Cancelar prévia</button>
    </div>}
    {error&&<p role="alert">{error}</p>}
  </section>;
}
