import React, { useEffect, useRef, useState } from 'react';
import { photoLabels, photoTargets, suggestTargets } from './photo-placement.mjs';
import './photo-intake.css';

const limit = 12;
const photoFormat = 'image/jpeg,image/png,image/webp';

function createPhotoWorker() {
  return new Worker(new URL('./photo-worker.mjs', import.meta.url), { type: 'module' });
}

function processPhoto(worker, row, signal) {
  return new Promise((resolve, reject) => {
    const stop = () => finish(reject, new DOMException('Seleção cancelada.', 'AbortError'));
    const timer = setTimeout(() => finish(reject, Error('O processamento demorou demais.')), 60000);
    function finish(callback, payload) {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      worker.onmessage = null;
      worker.onerror = null;
      callback(payload);
    }
    worker.onmessage = event => {
      if (event.data.id === row.id) finish(resolve, event.data);
    };
    worker.onerror = () => finish(reject, Error('Não foi possível iniciar o tratamento neste navegador.'));
    if (signal.aborted) {
      stop();
    } else {
      signal.addEventListener('abort', stop, { once: true });
      worker.postMessage({ id: row.id, file: row.file });
    }
  });
}

function PhotoDestinations({ row, targets, claimed, onChange }) {
  const [all, setAll] = useState(false);
  const suggestions = suggestTargets(targets, row.types);
  const suggestedIds = new Set(suggestions.map(target => target.id));
  const displayed = all ? targets : [...suggestions, ...targets.filter(target =>
    row.slots.includes(target.id) && !suggestedIds.has(target.id)
  )];
  return <>
    <label>
      Enquadramento
      <select value={row.types.join(',')} onChange={event => onChange({ types: event.target.value.split(',').filter(Boolean) })}>
        <option value="">Indicar manualmente</option>
        <option value="corpo">Corpo inteiro</option>
        <option value="frontal">De frente</option>
        <option value="frontal,rosto">Rosto aproximado de frente</option>
        <option value="rosto">Rosto aproximado</option>
        <option value="perfil">De perfil</option>
        <option value="perfil,rosto">Rosto aproximado de perfil</option>
      </select>
    </label>
    {!suggestions.length && <p>Sem sugestão automática para este enquadramento.</p>}
    <div className="photo-destinations">
      {displayed.map(target => {
        const alreadyClaimed = claimed.has(target.id) && !row.slots.includes(target.id);
        return <label key={target.id}>
          <input
            type="checkbox"
            checked={row.slots.includes(target.id)}
            disabled={alreadyClaimed || (target.requiresOriginal ? !row.originalValid : !row.blob)}
            onChange={event => onChange({
              slots: event.target.checked ? [...row.slots, target.id] : row.slots.filter(id => id !== target.id),
            })}
          />
          <span>{target.label}{target.requiresOriginal && ' · usar original para análise'}
            {alreadyClaimed ? ' · selecionado em outra foto' : target.occupied ? ' · já tem foto' : ''}
          </span>
        </label>;
      })}
    </div>
    <button type="button" onClick={() => setAll(value => !value)}>
      {all ? 'Ver só sugestões' : 'Ver todos os campos de foto'}
    </button>
    {row.slots.length > 0 && <p>{row.slots.length} {row.slots.length === 1 ? 'destino selecionado' : 'destinos selecionados'}</p>}
  </>;
}

export function PhotoIntake({ project, disabled, onApply }) {
  const dialog = useRef(null), picker = useRef(null), worker = useRef(null);
  const cancellation = useRef(null), urls = useRef(new Set());
  const [rows, setRows] = useState([]), [error, setError] = useState('');
  const [processing, setProcessing] = useState(false), [applying, setApplying] = useState(false);
  const targets = photoTargets(project);
  const claimed = new Set(rows.flatMap(row => row.slots));

  useEffect(() => {
    const previews = urls.current;
    return () => {
      cancellation.current?.abort();
      worker.current?.terminate();
      for (const url of previews) URL.revokeObjectURL(url);
      previews.clear();
    };
  }, []);

  function preview(blob) {
    const url = URL.createObjectURL(blob);
    urls.current.add(url);
    return url;
  }

  function removePreview(url) {
    if (urls.current.delete(url)) URL.revokeObjectURL(url);
  }

  function reset() {
    cancellation.current?.abort();
    cancellation.current = null;
    worker.current?.terminate();
    worker.current = null;
    for (const url of urls.current) URL.revokeObjectURL(url);
    urls.current.clear();
    setRows([]);
    setProcessing(false);
    setError('');
    dialog.current.close();
  }

  function update(id, patch) {
    setRows(current => current.map(row => row.id === id ? { ...row, ...patch } : row));
  }

  async function importFiles(event) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (!files.length) return;
    if (files.length + rows.length > limit) {
      setError(`Selecione até ${limit} fotos por lote. A seleção atual foi mantida.`);
      return;
    }
    const operation = new AbortController();
    cancellation.current = operation;
    setProcessing(true);
    setError('');
    const batch = files.map(file => ({ id: crypto.randomUUID(), file, slots: [], types: [], pending: true }));
    setRows(current => [...current, ...batch]);
    for (const row of batch) {
      if (operation.signal.aborted) break;
      try {
        worker.current ??= createPhotoWorker();
        const result = await processPhoto(worker.current, row, operation.signal);
        if (operation.signal.aborted) break;
        update(row.id, {
          ...result,
          pending: false,
          originalUrl: result.originalValid ? preview(row.file) : '',
          processedUrl: result.blob ? preview(result.blob) : '',
        });
      } catch (failure) {
        if (operation.signal.aborted) break;
        worker.current?.terminate();
        worker.current = null;
        update(row.id, { pending: false, error: failure.message });
      }
    }
    if (!operation.signal.aborted) setProcessing(false);
  }

  async function apply() {
    const chosen = rows.filter(row => row.slots.length);
    const used = targets.filter(target => claimed.has(target.id));
    const replace = used.filter(target => target.occupied);
    if (!chosen.length) return;
    if (replace.length && !window.confirm(
      `Substituir ${replace.length} ${replace.length === 1 ? 'foto já inserida' : 'fotos já inseridas'}?\n\n${replace.map(t => t.label).join('\n')}`
    )) return;
    setApplying(true);
    setError('');
    try {
      await onApply(project, chosen, targets);
      reset();
    } catch (failure) {
      setError(failure.message || 'Falha ao enviar as fotos. Os campos do dossiê foram preservados.');
    } finally {
      setApplying(false);
    }
  }

  return <>
    <button type="button" disabled={disabled || !targets.length} onClick={() => dialog.current.showModal()}>
      Importar fotos da cliente
    </button>
    <dialog ref={dialog} className="photo-intake" aria-labelledby="photo-intake-title"
      onCancel={event => { event.preventDefault(); if (!applying) reset(); }}>
      <h2 id="photo-intake-title">Importar fotos da cliente</h2>
      <p>Selecione as fotos no computador, confira o fundo removido e marque as páginas em que deseja usar cada foto.</p>
      <p className="small">Até {limit} fotos por lote. JPG, PNG ou WebP, até 20 MB e 40 MP por foto.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <input ref={picker} type="file" multiple accept={photoFormat} hidden onChange={importFiles} />
      <div className="actions">
        <button type="button" disabled={applying || processing || rows.length >= limit} onClick={() => picker.current.click()}>
          {rows.length ? 'Selecionar mais fotos' : 'Selecionar fotos'}
        </button>
      </div>
      {processing && <p role="status">Processando fotos… {rows.filter(row => !row.pending).length} de {rows.length}</p>}
      {rows.map(row => <article key={row.id} className="photo-row">
        <div className="photo-row-title">
          <h3>{row.file.name}</h3>
          <button type="button" aria-label={`Retirar ${row.file.name} do lote`} disabled={applying || row.pending} onClick={() => {
            removePreview(row.originalUrl);
            removePreview(row.processedUrl);
            setRows(current => current.filter(item => item.id !== row.id));
          }}>Retirar do lote</button>
        </div>
        {row.error && <p role="alert">{row.error}</p>}
        {row.classificationError && <p>Enquadramento indisponível. Escolha o destino manualmente.</p>}
        {row.originalUrl && <div className="photo-comparison">
          <figure><img src={row.originalUrl} alt="Foto original"/><figcaption>Original</figcaption></figure>
          {row.processedUrl && <figure><img src={row.processedUrl} alt="Foto com fundo transparente"/><figcaption>Fundo removido</figcaption></figure>}
        </div>}
        {row.pending ? <p>Aguardando processamento…</p> : row.originalValid && <fieldset disabled={applying}>
          <legend>{row.types.map(type => photoLabels[type]).join(' · ') || 'Sem enquadramento identificado'}</legend>
          <PhotoDestinations row={row} targets={targets} claimed={claimed} onChange={patch => update(row.id, patch)}/>
        </fieldset>}
      </article>)}
      <div className="actions photo-intake-footer">
        <button type="button" disabled={applying} onClick={reset}>Cancelar</button>
        <button type="button" disabled={disabled || applying || processing || !claimed.size} onClick={apply}>
          {applying ? 'Enviando fotos…' : 'Aplicar fotos selecionadas'}
        </button>
      </div>
    </dialog>
  </>;
}
