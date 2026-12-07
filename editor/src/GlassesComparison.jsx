import React, { useEffect, useRef, useState } from 'react';
import { contrasts, hasPriorityPhoto } from './glasses-model.mjs';
import { frameBitmap, preparePreview } from './glasses-preview.mjs';
import './photo-intake.css';
import './glasses-comparison.css';

const blankEntry = () => ({
  mode: 'real', photo: '', frame: null, frameLabel: '', criteria: { shape: '', design: '', color: '' },
  tuning: { size: 0, vertical: 0, horizontal: 0, rotate: 0 },
  analysis: { color: '', contrast: '', notes: '' },
});
const labels = { shape: 'Formato', design: 'Linhas da armação', color: 'Cor da armação' };
const sliders = [
  ['size', 'Largura (%)', -30, 30], ['vertical', 'Altura (px)', -70, 70],
  ['horizontal', 'Posição lateral (px)', -60, 60], ['rotate', 'Rotação (°)', -18, 18],
];

function Photo({ blob, alt }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const src = URL.createObjectURL(blob);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [blob]);
  return url ? <img src={url} alt={alt} /> : null;
}

function runPhoto(worker, file, id) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(reject, Error('O recorte demorou demais. Tente uma foto menor.')), 60000);
    function finish(complete, value) {
      clearTimeout(timer);
      worker.onmessage = null;
      worker.onerror = null;
      complete(value);
    }
    worker.onmessage = ({ data }) => {
      if (data.id !== id) return;
      if (data.error) finish(reject, Error(data.error));
      else finish(resolve, data);
    };
    worker.onerror = () => finish(reject, Error('Não foi possível iniciar o recorte local.'));
    worker.postMessage({ kind: 'glasses', id, file });
  });
}

export function GlassesComparison({ project, slots, client, disabled, preview, onPreview, onApply }) {
  const [rows, setRows] = useState([]);
  const [forms, setForms] = useState([blankEntry(), blankEntry()]);
  const [options, setOptions] = useState(null);
  const [results, setResults] = useState([null, null]);
  const [phase, setPhase] = useState('');
  const [message, setMessage] = useState('');
  const worker = useRef(null);
  const activeSearch = useRef(null);
  const mounted = useRef(true);
  const block = disabled || !!phase;

  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    client.glassesOptions(controller.signal).then(data => {
      if (!controller.signal.aborted) setOptions(data);
    }).catch(error => {
      if (!controller.signal.aborted) setMessage(error.message);
    });
    return () => {
      mounted.current = false;
      controller.abort();
      activeSearch.current?.abort();
      worker.current?.terminate();
      worker.current = null;
    };
  }, [client]);

  function update(index, patch) {
    setForms(current => current.map((form, i) => i === index ? { ...form, ...patch } : form));
    onPreview(null);
  }

  async function importPhotos(event) {
    const files = Array.from(event.target.files);
    event.target.value = '';
    if (!files.length) return;
    if (rows.length + files.length > 12) {
      setMessage('Selecione até 12 fotos para a comparação.');
      return;
    }
    onPreview(null);
    setPhase('preparing');
    setMessage('');
    const workerInstance = new Worker(new URL('./photo-worker.mjs', import.meta.url), { type: 'module' });
    worker.current = workerInstance;
    const prepared = [];
    try {
      for (const file of files) {
        const id = crypto.randomUUID();
        try {
          const data = await runPhoto(workerInstance, file, id);
          if (!mounted.current) return;
          prepared.push({ ...data, id, name: file.name, presence: '' });
        } catch (error) {
          prepared.push({ id, name: file.name, error: error.message });
          if (!mounted.current) return;
        }
      }
      setRows(current => [...current, ...prepared].sort((a, b) => Number(!!b.probableGlasses) - Number(!!a.probableGlasses)));
    } finally {
      workerInstance.terminate();
      if (mounted.current) setPhase('');
    }
  }

  function classify(id, presence) {
    setRows(current => current.map(row => row.id === id ? { ...row, presence } : row));
    setForms(current => {
      const available = current.map(form =>
        form.photo === id && !(presence === 'yes' && form.mode === 'real') && !(presence === 'no' && form.mode === 'simulation')
          ? { ...form, photo: '' } : form);
      if (presence !== 'yes' || available.some(form => form.photo === id)) return available;
      const empty = available.findIndex((form, i) => !form.photo && !hasPriorityPhoto(slots[i]));
      return available.map((form, i) => i === empty ? { ...form, mode: 'real', photo: id } : form);
    });
    onPreview(null);
  }

  function canSimulate(index) {
    const other = forms[1 - index];
    return !hasPriorityPhoto(slots[index]) &&
      !rows.some(row => row.presence === 'yes' && !(other.mode === 'real' && other.photo === row.id));
  }

  async function search(index) {
    const controller = new AbortController();
    activeSearch.current = controller;
    setPhase('search');
    setMessage('');
    onPreview(null);
    try {
      const result = await client.searchGlasses(forms[index].criteria, controller.signal);
      if (!controller.signal.aborted) {
        setResults(current => current.map((row, i) => i === index ? result : row));
      }
    } catch (error) {
      if (!controller.signal.aborted) setMessage(error.message);
    } finally {
      if (!controller.signal.aborted) setPhase('');
    }
  }

  async function selectFrame(index, file, name) {
    if (!file) return;
    setPhase('frame');
    setMessage('');
    try {
      const bitmap = await frameBitmap(file);
      bitmap.close();
      if (mounted.current) update(index, { frame: file, frameLabel: name });
    } catch (error) {
      if (mounted.current) setMessage(error.message);
    } finally {
      if (mounted.current) setPhase('');
    }
  }

  function fromSearch(index, item) {
    const frame = new Blob([Uint8Array.from(atob(item.preview), byte => byte.charCodeAt(0))], { type: 'image/png' });
    return selectFrame(index, frame, item.title);
  }

  async function show() {
    const selections = {};
    setPhase('preview');
    setMessage('');
    try {
      for (let index = 0; index < slots.length; index++) {
        const form = forms[index];
        if (!form.photo) continue;
        const row = rows.find(item => item.id === form.photo);
        const simulation = form.mode === 'simulation';
        if (simulation && (!canSimulate(index) || !form.frame || row?.presence !== 'no') ||
            !simulation && row?.presence !== 'yes') {
          throw Error('Confira a foto e a armação em cada moldura selecionada.');
        }
        selections[slots[index].id] = await preparePreview(row, simulation ? form.frame : null, form.tuning, form.analysis);
      }
      if (new Set(Object.values(selections).map(item => item.asset)).size !== Object.keys(selections).length) {
        throw Error('Escolha duas fotos ou armações diferentes.');
      }
      if (mounted.current) onPreview({ snapshot: project, selections });
    } catch (error) {
      if (mounted.current) setMessage(error.message);
    } finally {
      if (mounted.current) setPhase('');
    }
  }

  async function apply() {
    setPhase('apply');
    setMessage('');
    try {
      await onApply(preview);
      if (mounted.current) setForms([blankEntry(), blankEntry()]);
    } catch (error) {
      if (mounted.current) setMessage(error.message);
    } finally {
      if (mounted.current) setPhase('');
    }
  }

  return <section className="haircut-references glasses-comparison" aria-labelledby="glasses-heading">
    <h2 id="glasses-heading">Comparar armações</h2>
    <p>Importe primeiro as fotos de frente com os óculos da cliente. Confirme o que aparece em cada foto.</p>
    <label>Fotos frontais da cliente <input type="file" multiple accept="image/jpeg,image/png,image/webp"
      disabled={block} onChange={importPhotos} /></label>
    {!!rows.length && <div className="glasses-sources">{rows.map(row => <div key={row.id}>
      {!row.error && <Photo blob={row.blob} alt={'Recorte de ' + row.name} />}
      <p><strong>{row.name}</strong></p>
      {row.error ? <p role="alert">{row.error}</p> : <>
        {row.probableGlasses && <p>Possível foto com óculos</p>}
        <label>Óculos na foto
          <select aria-label={'Óculos na foto ' + row.name} value={row.presence} disabled={block}
            onChange={event => classify(row.id, event.target.value)}>
            <option value="">Conferir</option><option value="yes">Com óculos</option><option value="no">Sem óculos</option>
          </select>
        </label>
      </>}
    </div>)}</div>}
    <div className="glasses-slots">{slots.map((slot, index) => {
      const form = forms[index], letter = index === 0 ? 'A' : 'B';
      const simulation = form.mode === 'simulation';
      const candidates = rows.filter(row => row.presence === (simulation ? 'no' : 'yes') &&
        (simulation || forms[1-index].photo !== row.id));
      return <fieldset key={slot.id} disabled={block}>
        <legend>Armação {letter}</legend>
        {slot.asset !== 'original' && <p>{hasPriorityPhoto(slot) ? 'Foto atual priorizada' : 'Simulação atual'}</p>}
        <label>Tipo de imagem
          <select aria-label={'Tipo de imagem ' + letter} value={form.mode}
            onChange={event => update(index, { mode: event.target.value, photo: '' })}>
            <option value="real">Foto real com óculos</option>
            <option value="simulation" disabled={!canSimulate(index)}>Simular se faltar a foto</option>
          </select>
        </label>
        <label>{simulation ? 'Foto base sem óculos' : 'Foto com a armação'}
          <select aria-label={'Foto da armação ' + letter} value={form.photo}
            onChange={event => update(index, { photo: event.target.value })}>
            <option value="">Selecione</option>
            {candidates.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
          </select>
        </label>
        {simulation && <>
          <div className="glasses-filters">{Object.entries(labels).map(([key, label]) => <label key={key}>{label}
            <select value={form.criteria[key]} disabled={!options}
              onChange={event => update(index, { criteria: { ...form.criteria, [key]: event.target.value } })}>
              <option value="">Selecione</option>
              {Object.entries(options?.[key] ?? {}).map(([id, title]) => <option key={id} value={id}>{String(title)}</option>)}
            </select>
          </label>)}</div>
          <button type="button" disabled={!options || !form.photo || Object.values(form.criteria).some(value => !value)}
            onClick={() => search(index)}>Buscar armações</button>
          {results[index] && (!results[index].suggestions.length
            ? <p role="status">Nenhuma armação adequada nesta busca. Ajuste os critérios ou envie um PNG frontal.</p>
            : <div className="haircut-results">{results[index].suggestions.map(item => <figure key={item.id}>
              <img alt={item.title} src={'data:image/png;base64,' + item.preview} />
              <figcaption>
                <strong>{item.title}</strong>{item.creator && <span>{item.creator}</span>}
                {item.source_url && <span><a href={item.source_url} target="_blank" rel="noreferrer">Fonte original</a>{' · '}
                  <a href={item.license_url} target="_blank" rel="noreferrer">{item.license}</a></span>}
                <button type="button" onClick={() => fromSearch(index, item)}>Escolher armação</button>
              </figcaption>
            </figure>)}</div>)}
          <label>PNG frontal com fundo e lentes transparentes
            <input type="file" accept="image/png" onChange={event => {
              void selectFrame(index, event.target.files[0], event.target.files[0]?.name);
              event.target.value = '';
            }} />
          </label>
          {form.frame && <><p>Armação escolhida · {form.frameLabel}</p>
            {sliders.map(([key, title, min, max]) => <label key={key}>{title} · {form.tuning[key]}
              <input aria-label={title + ' ' + letter} type="range" min={Number(min)} max={Number(max)}
                value={form.tuning[key]} onChange={event => update(index,
                  { tuning: { ...form.tuning, [key]: Number(event.target.value) } })} />
            </label>)}
          </>}
        </>}
        <div className="glasses-filters">
          <label>Cor observada <input type="text" maxLength={48} value={form.analysis.color}
            onChange={event => update(index, { analysis: { ...form.analysis, color: event.target.value } })} /></label>
          <label>Contraste <select value={form.analysis.contrast}
            onChange={event => update(index, { analysis: { ...form.analysis, contrast: event.target.value } })}>
            <option value="">A definir</option>
            {Object.entries(contrasts).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
        </div>
        <label>Observações <textarea maxLength={220} value={form.analysis.notes}
          onChange={event => update(index, { analysis: { ...form.analysis, notes: event.target.value } })} /></label>
        {preview?.selections[slot.id] && <div className="photo-comparison">
          <figure><Photo blob={preview.selections[slot.id].color} alt={'Prévia em cor da armação ' + letter} /><figcaption>Em cor</figcaption></figure>
          <figure><img src={'data:image/png;base64,' + preview.selections[slot.id].portrait} alt={'Prévia monocromática da armação ' + letter} />
            <figcaption>{simulation ? 'Simulação monocromática' : 'Foto real monocromática'}</figcaption></figure>
        </div>}
      </fieldset>;
    })}</div>
    {phase && <p role="status">{phase === 'search' ? 'Buscando armações…' :
      phase === 'apply' ? 'Aplicando a comparação…' : 'Preparando a prévia local…'}</p>}
    {message && <p role="alert">{message}</p>}
    <div className="actions">
      <button type="button" disabled={block || !forms.some(form => form.photo)} onClick={show}>Ver comparação na página</button>
      {preview && <a href="#glasses-page-preview">Conferir no dossiê</a>}
      <button type="button" disabled={block || !preview} onClick={apply}>Confirmar e aplicar comparação</button>
      {preview && <button type="button" disabled={block} onClick={() => onPreview(null)}>Voltar à edição</button>}
    </div>
  </section>;
}
