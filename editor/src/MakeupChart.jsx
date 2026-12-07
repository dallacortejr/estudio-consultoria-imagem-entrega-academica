import React, {useEffect, useRef, useState} from 'react';
import {canPlaceMakeupChart, shouldSyncMakeupChart} from './makeup-chart-model.mjs';
import './haircut-references.css';

export function MakeupChart({project, page, client, visible, disabled, onApply}) {
  const [options, setOptions] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [selected, setSelected] = useState('');
  const [file, setFile] = useState(null);
  const [authorized, setAuthorized] = useState(false);
  const attempted = useRef('');
  const active = options?.active;
  const canPlace = canPlaceMakeupChart(page);
  const linked = page.chart.makeupPalette === active?.id && Boolean(active);

  useEffect(() => {
    const controller = new AbortController();
    client.makeupChart(controller.signal).then(data => {
      if (!controller.signal.aborted) setOptions(data);
    }).catch(err => {
      if (!controller.signal.aborted) setError(err.message);
    });
    return () => controller.abort();
  }, [client]);

  useEffect(() => {
    const key = active && active.id + ':' + active.asset;
    if (disabled || busy || !shouldSyncMakeupChart(page, active) || attempted.current === key) return;
    attempted.current = key;
    setBusy('Preparando o quadro da cartela…');
    onApply(project, active).catch(err => setError(err.message)).finally(() => setBusy(''));
  }, [active, busy, disabled, onApply, page, project]);

  async function action(label, work) {
    if (busy || disabled) return;
    setBusy(label);
    setError('');
    try { await work(); }
    catch (err) { setError(err.message); }
    finally { setBusy(''); }
  }

  if (!visible) return null;

  return <section className="haircut-references" aria-labelledby="makeup-chart-heading">
    <h2 id="makeup-chart-heading">Quadro de maquiagem da cartela</h2>
    {!options && !error && <p role="status">Consultando a ficha…</p>}
    {options && !options.confirmed && <p>Confirme a cartela em Ficha → Avaliação de coloração.</p>}
    {options?.confirmed && !active && <p>Selecione uma das 12 cartelas do método na ficha.</p>}
    {active && <>
      <p><strong>Cartela confirmada na ficha: {active.name}</strong></p>
      <p><a href={active.source_url} target="_blank" rel="noreferrer">Abrir cartela oficial</a> · Studio Immagine</p>
      {!active.asset && !linked && <p>Imagem oficial pendente. Cadastre uma cópia autorizada para usar o quadro no editor e no PDF.</p>}
      {linked && <p>Quadro da cartela vinculado à página.</p>}
      {!canPlace && <p>Habilite e desbloqueie a camada para aplicar o quadro.</p>}
      {active.asset && page.chart.asset !== active.asset && <button type="button"
        disabled={disabled || Boolean(busy) || !canPlace}
        onClick={() => action('Aplicando o quadro…', () => onApply(project, active))}>Usar quadro oficial</button>}
    </>}
    {options && <details>
      <summary>Biblioteca da conta</summary>
      <form className="actions" onSubmit={event => {
        event.preventDefault();
        const form = event.currentTarget;
        action('Cadastrando o quadro…', async () => {
          await client.registerMakeupChart(selected || active?.id || '', file, authorized);
          setOptions(await client.makeupChart());
          setFile(null);
          setAuthorized(false);
          form.reset();
        });
      }}>
        <label>Cartela<select value={selected || active?.id || ''} disabled={disabled || Boolean(busy)}
          onChange={event => setSelected(event.target.value)}>
          <option value="" disabled>Selecione a estação</option>
          {options.sources.map(item => <option key={item.id} value={item.id}>{item.name}{item.asset ? ' · cadastrada' : ''}</option>)}
        </select></label>
        <label>Imagem autorizada<input type="file" accept="image/png,image/jpeg,image/webp"
          disabled={disabled || Boolean(busy)} onChange={event => setFile(event.target.files[0] ?? null)}/></label>
        <label><input type="checkbox" checked={authorized} disabled={disabled || Boolean(busy)}
          onChange={event => setAuthorized(event.target.checked)}/> Tenho autorização para incorporar e exportar esta imagem nos dossiês.</label>
        <button disabled={disabled || Boolean(busy) || !(selected || active?.id) || !file || !authorized}>Cadastrar quadro</button>
      </form>
    </details>}
    {busy && <p role="status">{busy}</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
