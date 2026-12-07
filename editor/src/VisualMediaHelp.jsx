import React from 'react';
import { slotIssue } from './image-slots.mjs';
import { confirmedPalette } from './guided-field-rules.mjs';

export function VisualMediaHelp({ layer, missing, session }) {
  if (!layer || layer.locked || !slotIssue(layer, missing)) return null;
  const palette = confirmedPalette(session);
  const subject = layer.name || layer.id;
  const role = layer.slot.role;
  const note = role === 'foto_cliente'
    ? 'Escolha uma foto da cliente que corresponda ao enquadramento indicado. Confira o recorte antes de aplicar.'
    : role === 'material_padrao'
      ? 'Selecione a ilustração correspondente no material aprovado da consultora.'
      : palette
        ? `Use “${subject}” e a cartela ${palette} como critérios na busca existente desta página.`
        : `Use “${subject}” como ponto de partida. Se a referência depender de cor, confirme a cartela na ficha primeiro.`;
  return <div className="visual-media-help" role="status">
    <img src="/copilota.png?v=rosa-malva" alt="" width={28} height={50}/>
    <p><strong>{subject}</strong><br/>{note}</p>
  </div>;
}
