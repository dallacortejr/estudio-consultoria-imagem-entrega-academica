import React from 'react';

export function LookSeriesPicker({series,onToggle,disabled}) {
  return <fieldset className="panel">
    <legend>Cores para os looks</legend>
    <p>{series.selected.length} {series.selected.length===1?'página de looks':'páginas de looks'}</p>
    <div className="actions">{series.tones.map((tone,index)=><label key={index} style={{display:'inline-flex',alignItems:'center',gap:5}}>
      <input type="checkbox" checked={series.selected.includes(index)} disabled={disabled}
        onChange={event=>onToggle(index,event.target.checked)}/>
      <span aria-hidden="true" style={{display:'inline-block',width:14,height:14,
        backgroundColor:tone.hex,border:'1px solid #6b6b6b'}}/>{tone.name}
    </label>)}</div>
  </fieldset>;
}
