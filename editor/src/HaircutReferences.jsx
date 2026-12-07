import React, { useEffect, useRef, useState } from 'react';
import './haircut-references.css';

/** @type {Record<string, [string, Record<string,string>]>} */
const criteriaOptions = {
  cut: ['Corte', { bob: 'Chanel / bob', 'long-bob': 'Long bob', pixie: 'Pixie', layers: 'Em camadas', fringe: 'Com franja', afro: 'Afro' }],
  texture: ['Textura', { straight: 'Liso', wavy: 'Ondulado', curly: 'Cacheado', coily: 'Crespo' }],
  length: ['Comprimento', { short: 'Curto', medium: 'Médio, na altura dos ombros', long: 'Longo' }],
  view: ['Vista', { front: 'De frente', side: 'De perfil', back: 'De trás' }],
};

export function HaircutReferences({ project, slots, disabled, preview, onSearch, onPreview, onApply }) {
  const [open, setOpen] = useState(true);
  const [criteria, setCriteria] = useState({ cut: 'any', texture: 'any', length: 'any', view: 'any' });
  const [result, setResult] = useState(null);
  const [assignment, setAssignment] = useState({});
  const [phase, setPhase] = useState(null);
  const [message, setMessage] = useState('');
  const request = useRef(null);
  const active = useRef(true);
  const chosen = Object.entries(assignment).map(([slot, candidate]) => ({ slot, candidate }));
  const canSearch = Object.values(criteria).some(value => value !== 'any');

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; request.current?.abort(); };
  }, []);

  function clear() {
    setResult(null);
    setAssignment({});
    setMessage('');
    onPreview(null);
  }

  async function search(event) {
    event.preventDefault();
    if (disabled || phase || !canSearch) return;
    clear();
    const controller = new AbortController();
    request.current = controller;
    setPhase('search');
    try {
      const data = await onSearch(criteria, controller.signal);
      if (!controller.signal.aborted) setResult(data);
    } catch (error) {
      if (!controller.signal.aborted) setMessage(error.message);
    } finally {
      if (request.current === controller) {
        request.current = null;
        if (active.current) setPhase(null);
      }
    }
  }

  function choose(slot, candidate) {
    onPreview(null);
    setMessage('');
    setAssignment(previous => {
      const next = { ...previous };
      if (!candidate) delete next[slot];
      else next[slot] = candidate;
      return next;
    });
  }

  function showPreview() {
    if (!result?.batch || !chosen.length) return;
    setMessage('');
    onPreview({ snapshot: project, batch: result.batch, selections: chosen, suggestions: result.suggestions });
  }

  async function apply() {
    if (!preview || phase || disabled) return;
    setPhase('applying');
    setMessage('');
    try {
      await onApply(preview);
      if (active.current) clear();
    } catch (error) {
      if (active.current) setMessage(error.message);
    } finally {
      if (active.current) setPhase(null);
    }
  }

  function defer() {
    if (phase === 'applying') return;
    request.current?.abort();
    request.current = null;
    setPhase(null);
    clear();
    setOpen(false);
  }

  if (!open) return <button onClick={() => setOpen(true)} disabled={disabled}>Buscar referências de corte</button>;
  return <section className="haircut-references" aria-labelledby="haircut-heading">
    <h2 id="haircut-heading">Que tipo de corte você quer mostrar?</h2>
    <form onSubmit={search}>
      <div className="haircut-criteria">
        {Object.entries(criteriaOptions).map(([key, [label, options]]) => (
          <label key={key}>{label}
            <select aria-label={label} value={criteria[key]} disabled={!!phase || disabled}
              onChange={event => { setCriteria({ ...criteria, [key]: event.target.value }); clear(); }}>
              <option value="any">Sem preferência</option>
              {Object.entries(options).map(([id, option]) => <option key={id} value={id}>{option}</option>)}
            </select>
          </label>
        ))}
      </div>
      <div className="actions">
        <button disabled={!canSearch || !!phase || disabled}>{result ? 'Refazer busca na internet' : 'Buscar na internet'}</button>
        <button type="button" onClick={defer} disabled={phase === 'applying'}>Deixar para depois</button>
      </div>
    </form>
    {phase && <p role="status">{phase === 'search' ? 'Buscando exemplos de corte e preparando os recortes…' : 'Aplicando as referências aprovadas…'}</p>}
    {message && <p role="alert">{message}</p>}
    {result && !result.suggestions.length && <p role="status">Nenhuma imagem com licença compatível e recorte válido foi encontrada. Ajuste a busca ou deixe as molduras vazias.</p>}
    {!!result?.suggestions.length && <>
      <div className="haircut-results">
        {result.suggestions.slice(0, 3).map((item, index) => <figure key={item.id}>
          <img src={'data:image/png;base64,' + item.preview} alt={'Exemplo de corte ' + (index + 1)} />
          <figcaption>
            <strong>{item.title}</strong>
            {item.creator && <span>{item.creator}</span>}
            <span><a href={item.source_url} target="_blank" rel="noreferrer">Fonte original</a>{' · '}
              <a href={item.license_url} target="_blank" rel="noreferrer">{item.license}</a></span>
          </figcaption>
        </figure>)}
      </div>
      <div className="haircut-criteria">
        {slots.map(slot => <label key={slot.id}>{slot.label}
          <select aria-label={slot.label} disabled={!!phase || disabled} value={assignment[slot.id] || ''}
            onChange={event => choose(slot.id, event.target.value)}>
            <option value="">Deixar vazia</option>
            {result.suggestions.slice(0,3).map((item, index) => <option key={item.id} value={item.id}
              disabled={chosen.some(option => option.candidate === item.id && option.slot !== slot.id)}>
              {(index + 1) + ' · ' + item.title}
            </option>)}
          </select>
        </label>)}
      </div>
      <div className="actions">
        <button disabled={!chosen.length || !!phase || disabled || !!preview} onClick={showPreview}>Ver nas molduras</button>
        {preview && <a href="#haircut-page-preview">Conferir enquadramento na página</a>}
        <button disabled={!preview || !!phase || disabled} onClick={apply}>Confirmar e aplicar referências</button>
      </div>
    </>}
  </section>;
}
