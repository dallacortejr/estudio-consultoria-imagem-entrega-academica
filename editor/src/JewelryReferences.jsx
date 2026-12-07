import React, { useEffect, useRef, useState } from 'react';
import { defaultFraming, JEWELRY_ANCHOR, JEWELRY_PAGE, REFERENCE_PAGES, jewelryOrientation } from './jewelry-model.mjs';
import './haircut-references.css';

const adjustments = [
  { key: 'zoom', name: 'Zoom', min: 1, max: 3, step: .05 },
  { key: 'panX', name: 'Deslocamento horizontal', min: -45, max: 45, step: 1 },
  { key: 'panY', name: 'Deslocamento vertical', min: -45, max: 45, step: 1 },
];

export function JewelryReferences({ project, number, slots, client, disabled, preview, onPreview, onApply }) {
  const [types, setTypes] = useState(null);
  const [criteria, setCriteria] = useState({});
  const [results, setResults] = useState({});
  const [chosen, setChosen] = useState(/** @type {Record<string, any>} */ ({}));
  const [phase, setPhase] = useState('');
  const [message, setMessage] = useState('');
  const active = useRef(null);
  const blocked = disabled || !!phase;
  const definition = REFERENCE_PAGES[number];
  const isJewelry = number === JEWELRY_PAGE;
  const groups = Object.keys(definition.groups).filter(kind => slots.some(slot => slot.kind === kind));
  const fieldsFor = kind => isJewelry
    ? [{ key: 'style', label: 'Estilo de ' + definition.groups[kind].label.toLowerCase(), values: types?.[kind] ?? {} }]
    : types?.[kind] ?? [];

  useEffect(() => {
    const controller = new AbortController();
    client.jewelryOptions(controller.signal, number)
      .then(value => { if (!controller.signal.aborted) setTypes(value); })
      .catch(error => { if (!controller.signal.aborted) setMessage(error.message); });
    return () => { controller.abort(); active.current?.abort(); };
  }, [client, number]);

  async function search(kind) {
    const controller = new AbortController();
    active.current = controller;
    onPreview(null);
    setPhase(kind);
    setMessage('');
    try {
      const query = isJewelry ? { kind, style: criteria[kind].style } : { kind, filters: criteria[kind] };
      const result = await client.searchJewelry(query, controller.signal, number);
      if (!controller.signal.aborted) setResults(previous => ({ ...previous, [kind]: result }));
    } catch (error) {
      if (!controller.signal.aborted) setMessage(error.message);
    } finally {
      if (!controller.signal.aborted) setPhase('');
    }
  }

  function choose(slot, id) {
    const result = results[slot.kind];
    const selected = result?.suggestions.find(item => item.id === id);
    onPreview(null);
    const next = { ...chosen };
    if (!id) delete next[slot.id];
    else if (selected) next[slot.id] = { ...selected, batch: result.batch,
      framing: { ...defaultFraming, fit: number >= 23 ? 'contain' : defaultFraming.fit } };
    setChosen(next);
  }

  function show(next = chosen) {
    try {
      onPreview({ snapshot: project, chosen: next });
      setMessage('');
    } catch (error) {
      onPreview(null);
      setMessage(error.message);
    }
  }

  function frame(slot, key, value) {
    const item = chosen[slot.id];
    const next = { ...chosen, [slot.id]: { ...item, framing: { ...item.framing, [key]: value } } };
    setChosen(next);
    if (preview) show(next);
  }

  async function apply() {
    setPhase('apply');
    setMessage('');
    try {
      await onApply(preview);
      setChosen({});
      setResults({});
    } catch (error) {
      setMessage(error.message);
    } finally {
      setPhase('');
    }
  }

  return <section className="haircut-references" aria-labelledby="jewelry-heading">
    <h2 id="jewelry-heading">{definition.title}</h2>
    <p>Escolha os critérios conforme a orientação da página. Cada busca traz até três sugestões.</p>
    {groups.map(kind => {
      const { label } = definition.groups[kind];
      const result = results[kind];
      const orientation = jewelryOrientation(project, kind, number);
      const fields = fieldsFor(kind);
      return <fieldset key={kind} disabled={blocked}>
        <legend>{label}</legend>
        {orientation && <p>{orientation}</p>}
        <div className="actions">
          {fields.map(field => <label key={field.key}>{field.label}
            <select value={criteria[kind]?.[field.key] ?? ''} disabled={!types}
              onChange={event => setCriteria({ ...criteria, [kind]: { ...criteria[kind], [field.key]: event.target.value } })}>
              <option value="">Selecione</option>
              {Object.entries(field.values).map(([key, option]) => <option key={key} value={key}>{String(option)}</option>)}
            </select>
          </label>)}
          <button disabled={!types || !fields.length || fields.some(field => !criteria[kind]?.[field.key])}
            onClick={() => search(kind)}>Buscar {label.toLowerCase()}</button>
        </div>
        {result && (result.suggestions.length ? <div className="haircut-results">
          {result.suggestions.map(item => <figure key={item.id}>
            <img src={'data:image/png;base64,' + item.preview} alt={item.title} />
            <figcaption><strong>{item.title}</strong>{item.creator && <span>{item.creator}</span>}
              {item.source_url && <span><a href={item.source_url} target="_blank" rel="noreferrer">Fonte original</a>{' · '}
                <a href={item.license_url} target="_blank" rel="noreferrer">{item.license}</a></span>}
            </figcaption>
          </figure>)}
        </div> : <p role="status">Nenhuma imagem compatível nesta busca. Você pode ajustar o estilo ou enviar uma referência em Imagens.</p>)}
        <div className="haircut-criteria">
          {slots.filter(slot => slot.kind === kind).map(slot => {
            const selected = chosen[slot.id];
            const options = result?.suggestions ?? [];
            const available = selected && !options.some(item => item.id === selected.id) ? [selected, ...options] : options;
            return <label key={slot.id}>{slot.label}
              <select aria-label={slot.label} value={selected?.id ?? ''} disabled={!available.length}
                onChange={event => choose(slot, event.target.value)}>
                <option value="">Sem nova imagem</option>
                {available.map(item => <option key={item.id} value={item.id}
                  disabled={Object.entries(chosen).some(([id, other]) => id !== slot.id && other.id === item.id)}>{item.title}</option>)}
              </select>
            </label>;
          })}
        </div>
      </fieldset>;
    })}
    {phase && <p role="status">{phase === 'apply' ? 'Aplicando referências…' : 'Buscando referências…'}</p>}
    {message && <p role="alert">{message}</p>}
    {preview && <details><summary>Ajustar enquadramento</summary>
      {slots.filter(slot => chosen[slot.id]).map(slot => <fieldset key={slot.id} disabled={blocked}>
        <legend>{slot.label}</legend>
        <div className="haircut-criteria">
          <label>Encaixe<select value={chosen[slot.id].framing.fit} onChange={event => frame(slot, 'fit', event.target.value)}>
            <option value="cover">Preencher com recorte</option><option value="contain">Mostrar imagem inteira</option>
          </select></label>
          {adjustments.map(({ key, name, min, max, step }) => <label key={key}>
            {name} · {chosen[slot.id].framing[key]}
            <input aria-label={name} type="range" min={min} max={max} step={step} value={chosen[slot.id].framing[key]}
              onChange={event => frame(slot, key, Number(event.target.value))} />
          </label>)}
        </div>
      </fieldset>)}
    </details>}
    <div className="actions">
      <button disabled={blocked || !Object.keys(chosen).length || !!preview} onClick={() => show()}>{isJewelry ? 'Ver acessórios na página' : 'Ver referências na página'}</button>
      {preview && <a href={'#' + JEWELRY_ANCHOR}>Conferir enquadramento na página</a>}
      <button disabled={blocked || !preview} onClick={apply}>{isJewelry ? 'Confirmar e aplicar acessórios' : 'Confirmar e aplicar referências'}</button>
      {preview && <button disabled={blocked} onClick={() => onPreview(null)}>Voltar à edição</button>}
    </div>
  </section>;
}
