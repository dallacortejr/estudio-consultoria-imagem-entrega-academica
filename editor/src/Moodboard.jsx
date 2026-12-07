import React, {useEffect, useRef, useState} from 'react';
import {MOODBOARD_SLOTS, moodboardReview, moodboardSlots, moodboardTitleState} from './moodboard-model.mjs';
import './haircut-references.css';

function ReferencePicker({slot, image, palette, client, disabled, preview, onPreview, onConfirm}) {
  const [library, setLibrary] = useState(null);
  const [found, setFound] = useState(null);
  const [authorized, setAuthorized] = useState(false);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const work = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    client.moodboardLibrary(slot, controller.signal).then(result => {
      if (!controller.signal.aborted && result.palette === palette.asset) setLibrary(result.references);
    }).catch(error => { if (!controller.signal.aborted) setMessage(error.message); });
    return () => { controller.abort(); work.current?.abort(); };
  }, [client, palette.asset, slot]);

  async function run(label, action) {
    const controller = new AbortController();
    work.current = controller;
    setMessage('');
    setBusy(label);
    try { await action(controller.signal); }
    catch (error) { if (!controller.signal.aborted) setMessage(error.message); }
    finally { if (!controller.signal.aborted) setBusy(''); }
  }

  function loadFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !authorized) return;
    void run('Cadastrando referência…', async signal => {
      const record = await client.addMoodboardReference(slot, palette.asset, file, signal);
      if (!signal.aborted) {
        setAuthorized(false);
        setLibrary(items => [record, ...(items ?? []).filter(item => item.asset !== record.asset)]);
      }
    });
  }

  function search() {
    void run('Buscando referências…', async signal => {
      setFound(null);
      const result = await client.searchMoodboard(slot, signal);
      if (!signal.aborted && result.palette === palette.asset) setFound(result);
    });
  }

  const canReview = (image?.asset !== 'original' && image?.visible && image?.moodboardPalette !== palette.id);
  const choices = [
    ...(library ?? []).map(item => ({...item, url:client.moodboardImage(slot,item.asset), source:'library'})),
    ...(found?.suggestions ?? []).map(item => ({...item, asset:item.id+'.png', url:'data:image/png;base64,'+item.preview,
      source:'search', batch:found.batch})),
  ];

  return <>
    {slot === 'guia-p37-i004' && <p className="small">Um PNG recortado permite sobrepor o look ao restante do moodboard.</p>}
    {canReview && <p role="status">Confira se a imagem atual combina com {palette.name}.</p>}
    {canReview && <button type="button" disabled={disabled||!!preview} onClick={() => onPreview({asset:image.asset,
      title:'Imagem atual da moldura',source:'current',url:client.resourceUrl(image.asset)})}>Rever imagem atual na moldura</button>}
    <details>
      <summary>Cadastrar referência para {palette.name}</summary>
      <label><input type="checkbox" checked={authorized} disabled={disabled||!!busy||!!preview}
        onChange={event=>setAuthorized(event.target.checked)}/> Autorizo reutilizar este material nesta conta e cartela.</label>
      <label>Arquivo JPG, PNG ou WebP<input type="file" disabled={!authorized||disabled||!!busy||!!preview}
        accept="image/png,image/jpeg,image/webp" onChange={loadFile}/></label>
    </details>
    {library?.length === 0 && <p className="small">Ainda não há referências autorizadas para esta moldura e cartela.</p>}
    <button type="button" disabled={disabled||!!busy||!!preview} onClick={search}>Buscar até três sugestões</button>
    {busy && <p role="status">{busy}</p>}
    {message && <p role="alert">{message}</p>}
    {found && !found.suggestions.length && <p role="status">Nenhuma imagem encontrada com licença compatível.</p>}
    {preview && <div className="actions">
      <span>Na prévia: {preview.option.title}</span>
      <button type="button" disabled={disabled||!!busy} onClick={() => void run('Aplicando referência…', () => onConfirm(preview))}>
        {preview.option.source === 'current' ? 'Confirmar que continua adequada' : 'Confirmar e aplicar referência'}
      </button>
      <button type="button" disabled={!!busy} onClick={() => onPreview(null)}>Cancelar prévia</button>
    </div>}
    {choices.length > 0 && <details open={!preview}>
      <summary>Referências disponíveis ({choices.length})</summary>
      <div className="haircut-results">{choices.map((option) => <figure key={option.source+option.asset}>
        <img src={option.url} alt={option.title} loading="lazy"/>
        <figcaption>{option.title}
          {option.source_url ? <span><a href={option.source_url} target="_blank" rel="noreferrer">Fonte</a>{' · '}
            <a href={option.license_url} target="_blank" rel="noreferrer">{option.license}</a></span> : <span>Biblioteca autorizada da conta</span>}
          {option.creator && <span>{option.creator}</span>}
          <button type="button" disabled={disabled||!!busy} onClick={() => onPreview(option)}>Ver na moldura</button>
        </figcaption>
      </figure>)}</div>
    </details>}
  </>;
}

export function Moodboard({project, page, client, fichaRevision, disabled, preview, onTitle, onPreview, onConfirm}) {
  const [options, setOptions] = useState(null);
  const [slot, setSlot] = useState('');
  const [message, setMessage] = useState('');
  const attempted = useRef('');
  const palette = options?.palette;
  const titleState = palette ? moodboardTitleState(page,palette) : null;
  const slots = moodboardSlots(page);
  const activeSlot = slots.find(image => image.id === slot) ?? slots[0];
  const review = palette ? moodboardReview(page,palette) : [];

  useEffect(() => {
    const controller = new AbortController();
    client.personalColor(controller.signal).then(value => {
      if (!controller.signal.aborted) setOptions(value);
    }).catch(error => { if (!controller.signal.aborted) setMessage(error.message); });
    return () => controller.abort();
  }, [client]);

  useEffect(() => {
    if (!palette || titleState !== 'automatic' || disabled || preview || attempted.current === palette.asset) return;
    attempted.current = palette.asset;
    onTitle(project,palette);
  }, [disabled, onTitle, palette, preview, project, titleState]);

  return <section className="haircut-references" aria-labelledby="moodboard-heading">
    <h2 id="moodboard-heading">Moodboard da cartela</h2>
    {message && <p role="alert">{message}</p>}
    {!options && !message && <p role="status">Consultando a ficha…</p>}
    {options && !palette && <p>Confirme na ficha uma das 12 cartelas do catálogo.</p>}
    {palette && <>
      <p><strong>Cartela confirmada na ficha: {palette.name}</strong></p>
      {titleState !== 'current' && !preview && <button type="button" disabled={disabled}
        onClick={() => onTitle(project,palette)}>Usar título da ficha</button>}
      {review.length > 0 && <p role="alert">Imagens para revisar com a cartela atual: {review.map(i=>MOODBOARD_SLOTS[i.id]).join(', ')}.</p>}
      {activeSlot ? <>
        <label>Moldura do moodboard<select value={activeSlot.id} disabled={disabled||!!preview} onChange={event=>setSlot(event.target.value)}>
          {slots.map(image => <option key={image.id} value={image.id}>{MOODBOARD_SLOTS[image.id]}</option>)}
        </select></label>
        <ReferencePicker key={palette.asset+activeSlot.id} slot={activeSlot.id} image={activeSlot} palette={palette} client={client}
          disabled={disabled} preview={preview} onConfirm={onConfirm} onPreview={option => onPreview(option && {
            snapshot:project, slot:activeSlot.id, option, palette, fichaRevision,
          })}/>
      </> : <p>Desbloqueie uma das molduras para inserir uma referência.</p>}
    </>}
  </section>;
}
