import React, { useEffect, useRef, useState } from 'react';
import { hairColorDetails, hairColorDetailsHash, hairColorReady } from './hair-color-model.mjs';
import './haircut-references.css';

const kinds = [
  { id: 'photo', name: 'Foto frontal', search: 'Buscar fotos' },
  { id: 'chart', name: 'Cartela de mechas', search: 'Buscar cartelas' },
];
const pendingName = '0'.repeat(64) + '.png';
const fileTypes = ['image/png', 'image/jpeg', 'image/webp'];

function readFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(Error('Não foi possível abrir o arquivo da cartela.'));
    reader.readAsDataURL(file);
  });
}

async function previewAsset(option) {
  const image = new Image();
  image.src = option.url;
  await image.decode();
  if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > 40000000) {
    throw Error('Use uma imagem estática de até 40 megapixels.');
  }
  return { ...option, width: image.naturalWidth, height: image.naturalHeight };
}

function Results({ kind, result, chosen, current, local, disabled, onChoose }) {
  const options = [
    ...(local ? [local] : []),
    ...(current ? [current] : []),
    ...(result?.suggestions ?? []).map(item => ({
      ...item, name: item.id + '.png', url: 'data:image/png;base64,' + item.preview,
      request: { batch: result.batch, id: item.id },
    })),
  ];
  return <fieldset disabled={disabled}>
    <legend>{kind.name} obrigatória</legend>
    {result && !result.suggestions.length && <p role="status">Nenhum resultado compatível para esta nuance e técnica.</p>}
    {options.length > 0 && <div className="haircut-results">
      {options.map((item, index) => <figure key={item.name + index}>
        <img src={item.url} alt={kind.name + ' · ' + item.title} />
        <figcaption>
          <label><input type="radio" name={'hair-color-' + kind.id} checked={chosen?.name === item.name &&
            (chosen?.request === 'saved') === (item.request === 'saved')}
            onChange={() => onChoose(item)} /> {item.title}</label>
          {item.creator && <span>{item.creator}</span>}
          {item.source_url && <span><a href={item.source_url} target="_blank" rel="noreferrer">Fonte original</a>
            {item.license_url && <> · <a href={item.license_url} target="_blank" rel="noreferrer">{item.license}</a></>}</span>}
        </figcaption>
      </figure>)}
    </div>}
  </fieldset>;
}

export function HairColorReferences({ project, page, disabled, client, preview, onPreview, onApply }) {
  const approval = project.hair_color?.approval;
  const [criteria, setCriteria] = useState(() => ({ nuance: approval?.nuance ?? '', technique: approval?.technique ?? '' }));
  const [catalog, setCatalog] = useState(null);
  const [results, setResults] = useState({});
  const [choice, setChoice] = useState(/** @type {Record<string, any>} */ ({}));
  const [phase, setPhase] = useState('');
  const [message, setMessage] = useState('');
  const [hash, setHash] = useState(null);
  const pending = useRef(null);
  const detail = hairColorDetails(page);
  const matching = approval && approval.nuance === criteria.nuance && approval.technique === criteria.technique;
  const ready = hairColorReady(page, approval, hash);
  const stored = catalog?.local_chart;
  const local = stored && {
    ...stored, title: stored.title + ' · Acervo local',
    url: 'data:' + stored.mime + ';base64,' + stored.preview, request: {library_sha256: stored.sha256},
  };

  useEffect(() => {
    const controller = new AbortController();
    client.hairColorOptions(controller.signal)
      .then(value => { if (!controller.signal.aborted) setCatalog(value); })
      .catch(error => { if (!controller.signal.aborted) setMessage(error.message); });
    return () => { controller.abort(); pending.current?.abort(); };
  }, [client]);

  useEffect(() => {
    let live = true;
    hairColorDetailsHash(detail).then(value => { if (live) setHash(value); })
      .catch(error => { if (live) setMessage(error.message); });
    return () => { live = false; };
  }, [detail]);

  function change(key, value) {
    setCriteria(previous => ({ ...previous, [key]: value }));
    setResults({});
    setChoice({});
    setMessage('');
    onPreview(null);
  }

  function select(kind, option) {
    setChoice(previous => ({ ...previous, [kind]: option }));
    setMessage('');
    onPreview(null);
  }

  async function search(kind) {
    const controller = new AbortController();
    pending.current = controller;
    setPhase(kind);
    select(kind, null);
    setResults(previous => ({ ...previous, [kind]: null }));
    try {
      const result = await client.searchHairColor({ ...criteria, kind }, controller.signal);
      if (!controller.signal.aborted) setResults(previous => ({ ...previous, [kind]: result }));
    } catch (error) {
      if (!controller.signal.aborted) setMessage(error.message);
    } finally {
      if (!controller.signal.aborted) setPhase('');
    }
  }

  async function ownChart(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setPhase('file');
    try {
      if (!fileTypes.includes(file.type) || !file.size || file.size > 20 * 1024 * 1024) {
        throw Error('Selecione uma cartela JPG, PNG ou WebP de até 20 MB.');
      }
      const url = await readFile(file);
      const option = await previewAsset({ name: pendingName, title: file.name, url, request: { file: url.split(',')[1] } });
      select('chart', option);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setPhase('');
    }
  }

  async function show() {
    setPhase('preview');
    setMessage('');
    try {
      const [photo, chart, detail_hash] = await Promise.all([
        previewAsset(choice.photo), previewAsset(choice.chart), hairColorDetailsHash(detail),
      ]);
      onPreview({ snapshot: project, pair: { photo, chart }, request: { ...criteria, detail_hash, photo: photo.request, chart: chart.request } });
    } catch (error) {
      setMessage(error.message);
    } finally {
      setPhase('');
    }
  }

  async function apply() {
    setPhase('apply');
    setMessage('');
    try {
      await onApply(preview);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setPhase('');
    }
  }

  const blocked = disabled || !!phase;
  return <section className="haircut-references" aria-labelledby="hair-color-heading">
    <h2 id="hair-color-heading">Cor do cabelo</h2>
    <p>Use uma foto frontal até o busto e uma cartela que acompanhe o detalhamento desta página.</p>
    {ready
      ? <p role="status">Foto e cartela confirmadas para o detalhamento atual.</p>
      : <p role="status">{approval ? 'Confira e reconfirme a foto e a cartela para o detalhamento atual.' : 'Foto frontal e cartela aguardam confirmação.'}</p>}
    <div className="haircut-criteria">
      {[
        ['nuance', 'Nuance', catalog?.nuances],
        ['technique', 'Técnica', catalog?.techniques],
      ].map(([key, label, options]) => <label key={key}>{label}
        <select aria-label={label} disabled={blocked || !catalog} value={criteria[key]}
          onChange={event => change(key, event.target.value)}>
          <option value="">Selecione</option>
          {Object.entries(options ?? {}).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select>
      </label>)}
    </div>
    <div className="actions">
      {kinds.map(kind => <button key={kind.id} disabled={blocked || !catalog || !criteria.nuance || !criteria.technique}
        onClick={() => search(kind.id)}>{kind.search}</button>)}
    </div>
    {phase && <p role="status">{phase === 'photo' || phase === 'chart' ? 'Buscando referências…' : 'Preparando a composição…'}</p>}
    {message && <p role="alert">{message}</p>}
    {catalog && !local && <p role="status">{catalog.palette
      ? 'A arte de cinco mechas de ' + catalog.palette + ' ainda não está no acervo. Selecione um arquivo ou use a busca.'
      : 'Confirme a estação na ficha para consultar a cartela do acervo. A seleção manual está disponível.'}</p>}
    {kinds.map(kind => <Results key={kind.id} kind={kind} result={results[kind.id]}
      chosen={choice[kind.id]} disabled={blocked} onChoose={option => select(kind.id, option)}
      local={kind.id === 'chart' ? local : null}
      current={matching && { name: approval[kind.id], title: 'Usar ' + kind.name.toLowerCase() + ' salva',
        url: client.resourceUrl(approval[kind.id]), request: 'saved' }} />)}
    <label>Cartela de arquivo próprio
      <input aria-label="Cartela de arquivo próprio" type="file" accept="image/jpeg,image/png,image/webp" disabled={blocked}
        onChange={ownChart} />
    </label>
    {choice.chart?.request?.file && <p>Arquivo escolhido: {choice.chart.title}</p>}
    <div className="actions">
      <button disabled={blocked || !criteria.nuance || !criteria.technique || !choice.photo || !choice.chart || !!preview}
        onClick={show}>Ver foto e cartela na página</button>
      {preview && <a href="#hair-color-page-preview">Conferir enquadramento na página</a>}
      <button disabled={blocked || !preview} onClick={apply}>Confirmar e aplicar foto e cartela</button>
      {preview && <button disabled={blocked} onClick={() => onPreview(null)}>Voltar à edição</button>}
    </div>
  </section>;
}
