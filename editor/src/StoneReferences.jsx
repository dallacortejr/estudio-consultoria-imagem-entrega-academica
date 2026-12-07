import React, {useEffect, useRef, useState} from 'react';
import './haircut-references.css';

function StoneFrame({frame, label, caption, project, client, disabled, onPreview}) {
  const [description, setDescription] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef(null);
  useEffect(() => () => request.current?.abort(), []);

  async function search(event) {
    event.preventDefault();
    if (disabled || busy || description.trim().length < 2) return;
    const controller = new AbortController();
    request.current = controller;
    const criteria = {slot: frame.id, description: description.trim()};
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const found = await client.searchStones(criteria, controller.signal);
      if (!controller.signal.aborted) setResult({...found, criteria});
    } catch (err) {
      if (!controller.signal.aborted) setError(err.message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <form onSubmit={search}><fieldset>
    <legend>{label}{caption ? ' · ' + caption : ''}</legend>
    <label>Pedra desejada, cor ou acabamento
      <input value={description} maxLength={120} disabled={disabled || busy}
        placeholder="Ex.: ametista lilás em cristal bruto"
        onChange={event => {setDescription(event.target.value);setResult(null);setError('');}}/>
    </label>
    <button type="submit" disabled={disabled || busy || description.trim().length < 2}>
      Buscar até três sugestões
    </button>
    {busy && <p role="status">Buscando pedras e preparando os recortes…</p>}
    {error && <p role="alert">{error}</p>}
    {result && !result.suggestions.length &&
      <p>Nenhuma referência com recorte adequado. Experimente outros critérios ou use Imagens → Substituir imagem.</p>}
    {!!result?.suggestions.length && <div className="haircut-results">
      {result.suggestions.map(option => <figure key={option.id}>
        <img src={'data:image/png;base64,' + option.preview} alt={option.title} loading="lazy"/>
        <figcaption>{option.title}
          <span>{option.creator && option.creator + ' · '}
            <a href={option.source_url} target="_blank" rel="noreferrer">Fonte</a> ·{' '}
            <a href={option.license_url} target="_blank" rel="noreferrer">{option.license}</a>
          </span>
          <button type="button" disabled={disabled} onClick={() =>
            onPreview({snapshot: project, criteria: result.criteria, batch: result.batch, option})}>
            Ver na página
          </button>
        </figcaption>
      </figure>)}
    </div>}
  </fieldset></form>;
}

export function StoneReferences({targets, project, client, disabled, preview, onPreview, onConfirm}) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');

  function previewSelection(selection) {
    setError('');
    try {onPreview(selection);} catch (err) {setError(err.message);}
  }

  async function confirm() {
    setConfirming(true);
    setError('');
    try {await onConfirm(preview);} catch (err) {setError(err.message);}
    finally {setConfirming(false);}
  }

  return <section className="haircut-references" aria-labelledby="stone-references-heading">
    <h2 id="stone-references-heading">Referências de pedras</h2>
    <p>Confira o recorte e a cor na página antes de trocar. A legenda é editável no modo Textos.</p>
    {targets.map(target => <StoneFrame key={target.frame.id} {...target} project={project}
      client={client} disabled={disabled || !!preview} onPreview={previewSelection}/>)}
    {preview && <div className="actions" aria-label="Confirmação da troca de pedra">
      <label>Ampliação do recorte<input type="range" min={1} max={2} step={.05} value={preview.crop.zoom}
        disabled={disabled || confirming} onChange={event => previewSelection({...preview,
          crop: {...preview.crop, zoom: Number(event.target.value)}})}/></label>
      <label>Deslocamento horizontal<input type="range" min={-30} max={30} value={preview.crop.panX}
        disabled={disabled || confirming} onChange={event => previewSelection({...preview,
          crop: {...preview.crop, panX: Number(event.target.value)}})}/></label>
      <label>Deslocamento vertical<input type="range" min={-30} max={30} value={preview.crop.panY}
        disabled={disabled || confirming} onChange={event => previewSelection({...preview,
          crop: {...preview.crop, panY: Number(event.target.value)}})}/></label>
      <button type="button" disabled={disabled || confirming} onClick={() => void confirm()}>
        Confirmar troca desta pedra
      </button>
      <button type="button" disabled={confirming} onClick={() => previewSelection(null)}>Cancelar prévia</button>
    </div>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
