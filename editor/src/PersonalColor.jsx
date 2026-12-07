import React, {useEffect, useRef, useState} from 'react';
import './haircut-references.css';
import {shouldApplyPersonalColor} from './personal-color-model.mjs';

export function PersonalColor({project, page, client, fichaRevision, visible, disabled, onPalette, onLandscape, onBackground}) {
  const [options, setOptions] = useState(null);
  const [search, setSearch] = useState(null);
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const attempted = useRef('');
  const palette = options?.palette;
  const currentPalette = palette && page.chart.visible &&
    (page.chart.asset === palette.asset || page.catalogId === palette.id);
  const suggestions = palette?.asset === search?.palette ? search?.suggestions ?? [] : [];
  const lightest = onBackground && palette?.colors?.reduce((best, hex) => {
    const brightness = (color) => {
      const channels = color.slice(1).match(/../g).map(value => parseInt(value, 16) / 255);
      return channels.reduce((sum, channel, i) =>
        sum + [0.2126, 0.7152, 0.0722][i] * (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4), 0);
    };
    return brightness(hex) > brightness(best) ? hex : best;
  });
  const hasLandscape = suggestions.some(item => item.id === selected);

  useEffect(() => {
    const controller = new AbortController();
    setOptions(null);
    setMessage('');
    client.personalColor(controller.signal).then(data => {
      if (!controller.signal.aborted) {
        setOptions(data);
        setSearch(null);
        setSelected('');
      }
    }).catch(error => {
      if (!controller.signal.aborted) setMessage(error.message);
    });
    return () => controller.abort();
  }, [client, fichaRevision]);

  useEffect(() => {
    if (disabled || busy || !shouldApplyPersonalColor(page, palette) || attempted.current === palette.asset) return;
    attempted.current = palette.asset;
    setBusy('Preparando cartela confirmada…');
    onPalette(project, palette).catch(error => setMessage(error.message)).finally(() => setBusy(''));
  }, [busy, disabled, onPalette, page, palette, project]);

  async function action(label, work) {
    if (busy || disabled) return;
    setMessage('');
    setBusy(label);
    try { await work(); }
    catch (error) { setMessage(error.message); }
    finally { setBusy(''); }
  }

  if (!visible) return null;

  return <section className="haircut-references" aria-labelledby="personal-color-heading">
    <h2 id="personal-color-heading">Cartela pessoal e paisagem</h2>
    {!options && !message && <p role="status">Consultando a ficha…</p>}
    {options && !options.confirmed && <p>Confirme a cartela em Ficha → Avaliação de coloração.</p>}
    {options?.confirmed && !options.supported && <p>Selecione uma das 12 cartelas da tabela na ficha.</p>}
    {palette && <>
      <p><strong>Cartela confirmada na ficha: {palette.name}</strong></p>
      <p className="small">Tabela v{palette.version} · {palette.source}</p>
      {lightest && project.pages[35].graphics.some(layer=>layer.id==='guia-p36-vu-fundo-diagnostico') &&
        <button type="button" disabled={disabled || !!busy}
          onClick={() => action('Conferindo a cartela…', () => onBackground(project, palette, lightest))}>
          Usar o tom mais claro no fundo do diagnóstico
        </button>}
      {page.chart.asset !== palette.asset && currentPalette &&
        <p className="small">A página mantém a imagem da cartela que foi salva nesta revisão.</p>}
      {!currentPalette && page.chart.locked &&
        <p className="small">Desbloqueie a camada da cartela para atualizar o rascunho.</p>}
      {message && shouldApplyPersonalColor(page, palette) &&
        <button type="button" disabled={disabled || !!busy}
          onClick={() => action('Preparando cartela confirmada…', () => onPalette(project, palette))}>Tentar atualizar cartela</button>}
      {currentPalette && <div className="actions">
        <button type="button" disabled={disabled || !!busy || page.landscape?.locked} onClick={() => action('Buscando paisagens…', async () => {
          setSearch(null);
          setSelected('');
          const result = await client.searchColorLandscape();
          setSearch({...result, palette:palette.asset});
        })}>Buscar até três paisagens</button>
      </div>}
    </>}
    {busy && <p role="status">{busy}</p>}
    {message && <p role="alert">{message}</p>}
    {search && search.palette === palette?.asset && !suggestions.length &&
      <p role="status">A busca não retornou paisagens com licença compatível.</p>}
    {currentPalette && !!suggestions.length && <>
      <div className="haircut-results">
        {suggestions.slice(0,3).map(item => <figure key={item.id}>
          <img src={'data:image/png;base64,'+item.preview} alt={item.title}/>
          <figcaption>
            <label><input type="radio" name="personal-color-landscape" value={item.id} checked={selected===item.id}
              disabled={disabled || !!busy} onChange={() => setSelected(item.id)}/>{item.title}</label>
            {item.creator && <span>{item.creator}</span>}
            <span><a href={item.source_url} target="_blank" rel="noreferrer">Fonte original</a>{' · '}
              <a href={item.license_url} target="_blank" rel="noreferrer">{item.license}</a></span>
          </figcaption>
        </figure>)}
      </div>
      <button type="button" disabled={!hasLandscape || disabled || !!busy} onClick={() => action('Aplicando paisagem…', async () => {
        await onLandscape(project, palette.asset, search.batch, selected);
        setSearch(null);
        setSelected('');
      })}>Confirmar e aplicar paisagem</button>
    </>}
  </section>;
}
