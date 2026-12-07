import React, { useEffect, useRef, useState } from 'react';
import './haircut-references.css';

const lengths = { short: 'Curto', medium: 'Médio', long: 'Longo' };
const textures = { straight: 'Liso', wavy: 'Ondulado', curly: 'Cacheado', coily: 'Crespo' };

function Options({ label, values, value, disabled, onChange, blank = 'Selecione', defaultValue = '' }) {
  return <label>{label}
    <select aria-label={label} value={value} disabled={disabled} onChange={event => onChange(event.target.value)}>
      <option value={defaultValue}>{blank}</option>
      {Object.entries(values ?? {}).map(([key, name]) => <option value={key} key={key}>{name}</option>)}
    </select>
  </label>;
}

export function HairFinishReferences({ project, slots, disabled, client, preview, onPreview, onApply }) {
  const [catalog, setCatalog] = useState(null);
  const [criteria, setCriteria] = useState({ type: '', texture: 'any', length: 'any' });
  const [accessory, setAccessory] = useState('');
  const [results, setResults] = useState({});
  const [chosen, setChosen] = useState(/** @type {Record<string, any>} */ ({}));
  const [phase, setPhase] = useState('');
  const [message, setMessage] = useState('');
  const active = useRef(null);
  const ready = slots.filter(slot => slot.kind === 'photo').every(slot => chosen[slot.id]);
  const canAddAccessories = slots.some(slot => slot.kind === 'accessory');

  useEffect(() => {
    const controller = new AbortController();
    client.hairFinishOptions(controller.signal)
      .then(value => { if (!controller.signal.aborted) setCatalog(value); })
      .catch(error => { if (!controller.signal.aborted) setMessage(error.message); });
    return () => { controller.abort(); active.current?.abort(); };
  }, [client]);

  async function search(kind) {
    const controller = new AbortController();
    active.current = controller;
    setPhase(kind);
    setMessage('');
    onPreview(null);
    try {
      const filters = kind === 'photo' ? criteria : { type: accessory };
      const result = await client.searchHairFinish({ ...filters, kind }, controller.signal);
      if (!controller.signal.aborted) setResults(previous => ({ ...previous, [kind]: result }));
    } catch (error) {
      if (!controller.signal.aborted) setMessage(error.message);
    } finally {
      if (!controller.signal.aborted) setPhase('');
    }
  }

  function choose(slot, candidate) {
    const result = results[slot.kind];
    const item = result?.suggestions.find(option => option.id === candidate);
    onPreview(null);
    setMessage('');
    setChosen(previous => {
      const next = { ...previous };
      if (!candidate) delete next[slot.id];
      else if (item) next[slot.id] = { ...item, batch: result.batch };
      return next;
    });
  }

  function show() {
    try {
      onPreview({ snapshot: project, chosen });
      setMessage('');
    } catch (error) {
      setMessage(error.message);
    }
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

  const blocked = disabled || !!phase;
  return <section className="haircut-references" aria-labelledby="hair-finish-heading">
    <h2 id="hair-finish-heading">Finalização do cabelo</h2>
    <p>Escolha três exemplos de penteado que acompanhem o detalhamento. Inclua até dois acessórios quando fizerem parte da orientação.</p>
    <div className="haircut-criteria">
      <Options label="Acabamento" values={catalog?.styles} value={criteria.type} disabled={blocked || !catalog}
        onChange={type => setCriteria(previous => ({ ...previous, type }))} />
      <Options label="Textura" values={textures} value={criteria.texture} disabled={blocked}
        onChange={texture => setCriteria(previous => ({ ...previous, texture }))} blank="Sem preferência" defaultValue="any" />
      <Options label="Comprimento" values={lengths} value={criteria.length} disabled={blocked}
        onChange={length => setCriteria(previous => ({ ...previous, length }))} blank="Sem preferência" defaultValue="any" />
    </div>
    <div className="actions"><button disabled={blocked || !criteria.type} onClick={() => search('photo')}>Buscar penteados</button></div>
    {canAddAccessories && <div className="actions">
      <Options label="Tipo de acessório" values={catalog?.accessories} value={accessory} disabled={blocked || !catalog} onChange={setAccessory} />
      <button disabled={blocked || !accessory} onClick={() => search('accessory')}>Buscar acessórios</button>
    </div>}
    {phase && <p role="status">{phase === 'apply' ? 'Aplicando a composição…' : 'Buscando referências…'}</p>}
    {message && <p role="alert">{message}</p>}
    {['photo', 'accessory'].map(kind => {
      const result = results[kind];
      if (!result) return null;
      return <fieldset key={kind} disabled={blocked}>
        <legend>{kind === 'photo' ? 'Penteados encontrados' : 'Acessórios encontrados'}</legend>
        {result.suggestions.length === 0
          ? <p role="status">Nenhuma imagem compatível nesta busca. Ajuste os critérios.</p>
          : <div className="haircut-results">{result.suggestions.map(item => <figure key={item.id}>
            <img src={'data:image/png;base64,' + item.preview} alt={item.title} />
            <figcaption><strong>{item.title}</strong>{item.creator && <span>{item.creator}</span>}
              {item.source_url && <span><a href={item.source_url} target="_blank" rel="noreferrer">Fonte original</a>{' · '}
                <a href={item.license_url} target="_blank" rel="noreferrer">{item.license}</a></span>}
            </figcaption>
          </figure>)}</div>}
      </fieldset>;
    })}
    <div className="haircut-criteria">
      {slots.map(slot => {
        const options = results[slot.kind]?.suggestions ?? [];
        const selected = chosen[slot.id];
        const selectable = selected && !options.some(item => item.id === selected.id) ? [selected, ...options] : options;
        return <label key={slot.id}>{slot.label}
          <select aria-label={slot.label} value={selected?.id ?? ''} disabled={blocked || !selectable.length}
            onChange={event => choose(slot, event.target.value)}>
            <option value="">{slot.kind === 'photo' ? 'Selecione' : 'Deixar vazio'}</option>
            {selectable.map(item => <option key={item.id} value={item.id}
              disabled={Object.entries(chosen).some(([id, other]) => id !== slot.id && other.id === item.id)}>{item.title}</option>)}
          </select>
        </label>;
      })}
    </div>
    <div className="actions">
      <button disabled={blocked || !ready || !!preview} onClick={show}>Ver finalização na página</button>
      {preview && <a href="#hair-finish-page-preview">Conferir enquadramento na página</a>}
      <button disabled={blocked || !preview} onClick={apply}>Confirmar e aplicar finalização</button>
      {preview && <button disabled={blocked} onClick={() => onPreview(null)}>Voltar à edição</button>}
    </div>
  </section>;
}
