import React, {useEffect, useState} from 'react';
import './haircut-references.css';

export function DemoBlushes({client, disabled, onApply}) {
  const [options, setOptions] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    client.demoBlushes(controller.signal).then(setOptions).catch(err => {
      if (!controller.signal.aborted && err.status !== 404) setError(err.message);
    });
    return () => controller.abort();
  }, [client]);
  if (!options) return error ? <p role="alert">{error}</p> : null;
  return <section className="haircut-references">
    <h2>Blushes de demonstração</h2>
    {options.items.length ? <>
      <p>{options.source}</p>
      <ul>{options.items.map(({image, name, field}) => <li key={image}>{name} · {image} / {field}</li>)}</ul>
      <button type="button" disabled={busy || disabled} onClick={async () => {
        setBusy(true);
        setError('');
        try { await onApply(); } catch (err) { setError(err.message); }
        finally { setBusy(false); }
      }}>Aplicar seis exemplos fictícios ao rascunho</button>
    </> : <p>Confirme Verão Frio na ficha para consultar o mostruário de teste.</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
