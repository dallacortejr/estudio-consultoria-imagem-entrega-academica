import React, {useState} from 'react';
import {NOT_APPLICABLE} from './localized-goals.mjs';

export function LocalizedGoals({goal, number, disabled, needsArt, onArt, onApply}) {
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(false);
  const unavailable = goal.layer.slot.state === 'unused';

  function apply(notApplicable) {
    if (onApply(draft, notApplicable)) {
      setDraft('');
      setEditing(false);
    }
  }

  return <details className="photo-intake-entry">
    <summary>Objetivo localizado · {goal.name}</summary>
    {goal.fromFicha && <p className="small">Objetivo na ficha: {goal.fromFicha}</p>}
    {unavailable && <p className="small">{NOT_APPLICABLE}</p>}
    <div className="actions">
      {needsArt && <button type="button" disabled={disabled} onClick={onArt}>Aplicar ilustração padrão nas páginas 32–35</button>}
      <button type="button" disabled={disabled} onClick={() => {
        setDraft(goal.lines.join('\n'));
        setEditing(true);
      }}>{goal.matchesFicha ? 'Preparar sugestões para o objetivo da ficha' : `Preparar sugestões: ${goal.direction}`}</button>
      <button type="button" disabled={disabled} onClick={() => {
        setDraft('');
        setEditing(true);
      }}>Escrever orientações</button>
      <button type="button" disabled={disabled || unavailable || goal.layer.locked} onClick={() => apply(true)}>Não se aplica</button>
    </div>
    {editing && <fieldset disabled={disabled}>
      <legend>Conferir orientações</legend>
      <label>Uma orientação por linha<textarea rows={5} maxLength={1600} value={draft} onChange={event => setDraft(event.target.value)}/></label>
      <p className="small">Referência da consultora · Exemplo 4, página {number}.</p>
      <div className="actions">
        <button type="button" disabled={!draft.trim()} onClick={() => apply(false)}>Confirmar e aplicar orientações</button>
        <button type="button" onClick={() => setEditing(false)}>Cancelar</button>
      </div>
    </fieldset>}
  </details>;
}
