import React, {useEffect, useRef, useState} from 'react';
import {contentHasText, COVER_NAME_FIELD, FICHA_SOURCES, fichaValue} from './attendance-model.mjs';
import {visiblePages, looksTitleField} from './look-series.mjs';
import {fixedColorField} from './color-reference-model.mjs';
import {guidedRule, evaluatedText, confirmedPalette} from './guided-field-rules.mjs';
import './copilota-editor.css';

export function guidedTextTargets(project) {
  return visiblePages(project).flatMap((page, index) => page.locked ? [] :
    page.fields.filter(field => !contentHasText(field.content) && field.category !== "padrao_consultora" && !fixedColorField(page, field) &&
      !looksTitleField(project, page, field) && (page.number !== 1 || field.id === COVER_NAME_FIELD))
      .map(field => ({id: field.id, number: page.number, ordinal: index + 1, role: field.role})));
}

async function suggest(project, session, target, lookup, signal) {
  const binding = project.integration?.bindings?.find(item => item.field_id === target.id);
  if (binding) {
    const page = session.paginas?.[binding.block];
    const text = binding.source_kind === 'ficha' ? fichaValue(session, binding.block) : page?.aprovada && page.texto?.trim();
    if (text) return {text, reference: binding.source_kind === 'ficha' ? 'Ficha da cliente' : 'Bloco aprovado'};
  }
  if (target.id === COVER_NAME_FIELD) {
    return {text: fichaValue(session, 'cliente.nome'), reference: 'Cadastro da cliente'};
  }
  const rule = guidedRule(project, target.id);
  if (!rule) return {message: 'Escolha uma resposta relacionada da ficha ou descreva o conteúdo que esta caixa deve apresentar.'};
  if (rule[0] !== 'makeup') return evaluatedText(rule, session, target.id);
  const color = confirmedPalette(session);
  if (!color) {
    return {message: 'Confirme a cartela na avaliação de coloração da ficha para receber uma sugestão.'};
  }
  const query = rule[1] === "base" ? "Maquiagem corretiva subtom preparar pele hidratar base" : "Maquiagem por cartela blush batom sombras";
  const {trechos} = await lookup(query, signal);
  const source = trechos.find(item => item.fonte === '07_maquiagem_acessorios.md' &&
    item.secao === (rule[1] === 'base' ? 'Maquiagem corretiva e por formato de rosto' : 'Maquiagem por cartela'));
  if (!source) return {message: 'A referência de maquiagem está indisponível.'};
  const preference = session.questionario?.cosmeticos_cores?.trim();
  // O índice também pode devolver toda a lista de estações em uma única linha.
  const seasonEntries = source.texto.matchAll(/(?:^|\s)[-+*]\s+\*\*(Verão|Outono|Inverno|Primavera)(?::\*\*|\*\*\s*:)\s*(.+?)(?=\s+[-+*]\s+|\s*$)/gis);
  const season = color.split(/\s+/)[0].toLowerCase();
  const traits = [...seasonEntries].find(([, label]) => label.toLowerCase() === season)?.[2].trim();
  if (rule[1] !== 'base' && !traits) {
    return {message: 'A Metodologia local não trouxe uma orientação de maquiagem para esta cartela.'};
  }
  const text = rule[1] === 'base'
    ? 'Teste a base na pele, na linha do maxilar, e confira o subtom em luz natural.'
    : ['Sua cartela é ' + color + '.', traits && 'Para começar, experimente ' + traits, preference && 'Preferência relatada: ' + preference].filter(Boolean).join(' ');
  return {text, reference: 'Maquiagem, acessórios e óculos → ' + source.secao};
}

export function VisualTextGuide({project, session, disabled, onSelect, onApply, lookup, selected}) {
  const [active, setActive] = useState(false);
  const [skipped, setSkipped] = useState(new Set());
  const [targetId, setTargetId] = useState('');
  const [pausedId, setPausedId] = useState('');
  const [applying, setApplying] = useState(false);
  const targets = guidedTextTargets(project);
  const selectedTarget = targets.find(item => item.id === selected && item.id !== pausedId && !skipped.has(item.id));
  const direct = !active && Boolean(selectedTarget);
  const target = selectedTarget ?? targets.find(item => item.id === targetId) ?? targets.find(item => !skipped.has(item.id));
  function go(item) {
    if (item) onSelect(item);
    setTargetId(item?.id ?? '');
  }
  if (!active && (!direct || disabled)) return <button type="button" disabled={disabled} onClick={() => {go(target); setPausedId(''); setActive(true);}}>Copilota · Preencher textos pendentes</button>;
  if (!target) return <section className="visual-text-guide"><p>{skipped.size ? 'Há campos pulados para rever.' : 'Os campos de texto disponíveis estão preenchidos.'}</p>
    {skipped.size > 0 && <button type="button" onClick={() => {setSkipped(new Set());go(targets[0]);}}>Rever campos pulados</button>}
    <button type="button" onClick={() => setActive(false)}>Fechar guia</button></section>;
  async function advance(text) {
    if (disabled || applying) return;
    if (text) {
      setApplying(true);
      try {
        if (!await onApply(target, text, session.revision)) return;
      } finally {
        setApplying(false);
      }
    }
    const nextSkipped = text ? skipped : new Set(skipped).add(target.id);
    setSkipped(nextSkipped);
    if (active) go(targets.find(item => item.id !== target.id && !nextSkipped.has(item.id)));
  }
  return <VisualGuideStep key={target.id+':'+session.revision} {...{project, session, target, lookup, advance}}
    disabled={disabled || applying} focusGuide={active}
    onPause={() => {setPausedId(target.id);setTargetId(target.id);setActive(false);}} />;

}

function VisualGuideStep({project, session, target, lookup, disabled, advance, onPause, focusGuide}) {
  const [proposal, setProposal] = useState(null);
  const [draft, setDraft] = useState(null);
  const box = useRef(null);
  const {id, number, ordinal, role} = target;
  useEffect(() => {
    const controller = new AbortController();
    suggest(project, session, {id, number, ordinal, role}, lookup, controller.signal)
      .then(result => {if (!controller.signal.aborted) setProposal(result);})
      .catch(() => {if (!controller.signal.aborted) setProposal({message:'A referência está indisponível. Você pode escrever o conteúdo.'});});
    return () => controller.abort();
  }, [project, session, id, number, ordinal, role, lookup]);
  useEffect(() => {if (focusGuide) box.current?.focus({preventScroll:true});}, [focusGuide]);
  return <section ref={box} tabIndex={-1} className="visual-text-guide" aria-label="Copilota do dossiê">
    <span className="visual-duda" aria-hidden="true" />
    <div className="visual-guide-message">
      <h3>Página {target.ordinal} · {target.role}</h3><p>{target.id}</p>
      {proposal === null ? <p role="status">Preparando a sugestão…</p> : <>
        {proposal.text && <p>Você pode registrar: {proposal.text}</p>}
        {proposal.reference && <details><summary>Ver referência</summary><p>{proposal.reference}</p></details>}
        {!proposal.text && <p>{proposal.message ?? 'Escolha uma resposta relacionada da ficha ou escreva o texto para este campo.'}</p>}
        {!proposal.text && target.number !== 1 && <label>Usar resposta da ficha
          <select value="" disabled={disabled} onChange={event => setDraft(fichaValue(session,event.target.value))}>
            <option value="">Selecione uma resposta…</option>
            {Object.entries(FICHA_SOURCES).filter(([key]) => key.startsWith('questionario.') && fichaValue(session,key))
              .map(([key,label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>}
        {draft !== null && <label>Texto para conferir<textarea rows={4} value={draft} disabled={disabled} onChange={event => setDraft(event.target.value)} /></label>}
        <div className="actions">
          {(draft ?? proposal.text)?.trim() && <button disabled={disabled} onClick={() => advance((draft ?? proposal.text).trim())}>Aplicar ao rascunho</button>}
          {draft === null && <button disabled={disabled} onClick={() => setDraft(proposal.text ?? '')}>{proposal.text ? 'Editar' : 'Escrever texto'}</button>}
          <button disabled={disabled} onClick={() => advance()}>Pular</button>
          <button onClick={onPause}>Pausar</button>
        </div>
      </>}
    </div>
  </section>;
}
