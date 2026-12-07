import React, { useEffect, useRef, useState } from 'react';
import { FACE_FRAME } from './eyebrow-model.mjs';
import './photo-intake.css';

const actions = [
  ['falhas', 'Preencher falhas'], ['arco-suave', 'Suavizar arco'], ['arco-alto', 'Elevar arco'],
  ['mais-fina', 'Afinar'], ['mais-cheia', 'Dar volume'], ['cauda', 'Alongar a cauda'], ['livre', 'Ajuste livre'],
];

function base64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(Error('Não foi possível ler o recorte.'));
    reader.readAsDataURL(blob);
  });
}

export function EyebrowSimulation({ project, targets, disabled, onGenerate, onApply }) {
  const dialog = useRef(null);
  const worker = useRef(null);
  const request = useRef(null);
  const [source, setSource] = useState(null);
  const [url, setUrl] = useState('');
  const [side, setSide] = useState('both');
  const [action, setAction] = useState('arco-suave');
  const [strength, setStrength] = useState('leve');
  const [guidance, setGuidance] = useState('');
  const [showMask, setShowMask] = useState(false);
  const [preview, setPreview] = useState(null);
  const [phase, setPhase] = useState('');
  const [message, setMessage] = useState('');
  const polygons = source ? (side === 'both' ? [source.polygons.left, source.polygons.right] : [source.polygons[side]]) : [];

  useEffect(() => {
    if (!source) return;
    const next = URL.createObjectURL(source.blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [source]);

  useEffect(() => () => {
    worker.current?.terminate();
    request.current?.abort();
  }, []);

  function clearPreview() {
    setShowMask(false);
    setPreview(null);
    setMessage('');
  }

  function close() {
    worker.current?.terminate();
    worker.current = null;
    request.current?.abort();
    request.current = null;
    setPhase('');
    setSource(null);
    setUrl('');
    clearPreview();
  }

  function prepare(file) {
    if (!file) return;
    worker.current?.terminate();
    setSource(null);
    setUrl('');
    clearPreview();
    setPhase('preparing');
    const active = new Worker(new URL('./photo-worker.mjs', import.meta.url), { type: 'module' });
    worker.current = active;
    function finish(result) {
      if (active !== worker.current) return;
      active.terminate();
      worker.current = null;
      setPhase('');
      if (result.error) setMessage(result.error);
      else setSource(result);
    }
    active.onmessage = ({ data }) => finish(data);
    active.onerror = () => finish({ error: 'Não foi possível preparar o recorte nesta foto.' });
    active.postMessage({ kind: 'eyebrows', id: 1, file });
  }

  async function generate() {
    if (!source || !showMask || phase || disabled) return;
    const controller = new AbortController();
    request.current = controller;
    setPhase('generating');
    setPreview(null);
    setMessage('');
    try {
      const pair = await onGenerate({
        source: await base64(source.blob), polygons, action, strength, guidance: guidance.trim(),
        seed: crypto.getRandomValues(new Uint32Array(1))[0],
      }, controller.signal);
      if (!controller.signal.aborted) setPreview(pair);
    } catch (error) {
      if (!controller.signal.aborted) setMessage(error.message);
    } finally {
      if (request.current === controller) {
        request.current = null;
        setPhase('');
      }
    }
  }

  async function apply() {
    if (!preview || phase || disabled) return;
    setPhase('applying');
    setMessage('');
    try {
      await onApply(project, preview);
      dialog.current?.close();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setPhase('');
    }
  }

  return <>
    <button disabled={disabled} onClick={() => dialog.current?.showModal()}>Simular sobrancelhas</button>
    <dialog ref={dialog} className="photo-intake" aria-labelledby="eyebrow-title" onClose={close}
      onCancel={event => { if (phase === 'applying') event.preventDefault(); }}>
      <h2 id="eyebrow-title">Simulação de sobrancelhas · página 16</h2>
      <label>Foto frontal sem espelhamento
        <input type="file" accept="image/jpeg,image/png,image/webp" disabled={!!phase || disabled}
          onChange={event => { prepare(event.target.files?.[0]); event.target.value = ''; }} />
      </label>
      {source && <>
        <div className="eyebrow-options">
          <label>Sobrancelha
            <select aria-label="Sobrancelha" value={side} disabled={!!phase} onChange={event => { setSide(event.target.value); clearPreview(); }}>
              <option value="both">As duas</option><option value="left">Esquerda da cliente</option><option value="right">Direita da cliente</option>
            </select>
          </label>
          <label>Ajuste
            <select aria-label="Ajuste" value={action} disabled={!!phase} onChange={event => { setAction(event.target.value); clearPreview(); }}>
              {actions.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </select>
          </label>
          <label>Intensidade
            <select aria-label="Intensidade" value={strength} disabled={!!phase} onChange={event => { setStrength(event.target.value); clearPreview(); }}>
              <option value="leve">Leve</option><option value="medio">Moderada</option><option value="forte">Mais visível</option>
            </select>
          </label>
        </div>
        <label>Orientação da consultora
          <textarea value={guidance} maxLength={110} disabled={!!phase} onChange={event => { setGuidance(event.target.value); clearPreview(); }} />
        </label>
        <div className="photo-comparison eyebrow-comparison">
          <figure><figcaption>Original monocromático</figcaption>
            <div className="eyebrow-frame"><img src={preview ? 'data:image/png;base64,' + preview.reference : url || undefined}
              alt="Recorte original do rosto" /></div>
          </figure>
          <figure><figcaption>{preview ? 'Simulação monocromática' : 'Área da simulação'}</figcaption>
            <div className="eyebrow-frame">
              <img src={preview ? 'data:image/png;base64,' + preview.simulation : url || undefined} alt={preview ? 'Recorte com simulação de sobrancelhas' : 'Recorte para conferência da área'} />
              {showMask && !preview && <svg viewBox={`0 0 ${FACE_FRAME.width} ${FACE_FRAME.height}`} aria-label="Área marcada para simulação">
                {polygons.map((polygon, index) => <polygon key={index} points={polygon.map(point => point.join(',')).join(' ')} />)}
              </svg>}
            </div>
          </figure>
        </div>
        <div className="toolbar">
          <button disabled={!!phase || disabled} onClick={() => setShowMask(true)}>Conferir área de ajuste</button>
          <button disabled={!!phase || disabled || !showMask || action === 'livre' && !guidance.trim()} onClick={generate}>Gerar prévia local</button>
        </div>
      </>}
      {phase && <p role="status">{{ preparing: 'Preparando o recorte transparente…', generating: 'Gerando a simulação local…', applying: 'Inserindo as duas fotos no rascunho…' }[phase]}</p>}
      {message && <p role="alert">{message}</p>}
      {preview && targets.some(target => target.occupied) && <p>Confirmar substituirá as duas fotos da página 16 neste rascunho.</p>}
      <div className="toolbar photo-intake-footer">
        <button disabled={phase === 'applying'} onClick={() => dialog.current?.close()}>{preview ? 'Fechar sem aplicar' : 'Deixar para depois'}</button>
        <button disabled={!preview || !!phase || disabled} onClick={apply}>Confirmar e aplicar</button>
      </div>
    </dialog>
  </>;
}
