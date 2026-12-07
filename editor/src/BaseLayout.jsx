import React, {useEffect, useMemo, useRef, useState} from 'react';
import {generateHTML} from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import {createAttendanceClient} from './attendance-api.mjs';
import {contentHasText} from './attendance-model.mjs';
import {composeLayers} from './layers-model.mjs';
import {placeholderSvg, slotIssues} from './image-slots.mjs';
import {PAGE_WIDTH, PAGE_HEIGHT, resolveScene, textStyle} from './page-composition.mjs';

export function BaseLayout() {
 const [base, setBase] = useState(null);
 const [number, setNumber] = useState(1);
 const [scene, setScene] = useState(null);
 const [error, setError] = useState('');
 const [scale, setScale] = useState(0);
 const viewport = useRef(null);
 const page = base?.project.pages[number-1];
 const slots = page ? slotIssues(page) : [];
 const extensions = useMemo(() => [StarterKit.configure({link:false})], []);

 useEffect(() => {
  let active = true;
  createAttendanceClient('',window.location).approvedBase()
   .then(result => { if (active) setBase(result); })
   .catch(err => { if (active) setError(err.message); });
  return () => { active = false; };
 }, []);

 useEffect(() => {
  const observer = new ResizeObserver(([entry]) => setScale(Math.min(1, entry.contentRect.width / PAGE_WIDTH)));
  observer.observe(viewport.current);
  return () => observer.disconnect();
 }, []);

 useEffect(() => {
  if (!base) return;
  const controller = new AbortController();
  const catalog = base.manifest.pages[number-1];
  fetch(catalog.template, {credentials:'include', signal:controller.signal})
   .then(response => {
    if (!response.ok) throw Error('A composição desta página está indisponível.');
    return response.json();
   })
   .then(template => {
    const markup = resolveScene(composeLayers(template, page, catalog), number, base.media.resourceUrl);
    if (!controller.signal.aborted) setScene({number, markup});
   })
   .catch(err => { if (!controller.signal.aborted) setError(err.message); });
  return () => controller.abort();
 }, [base, number, page]);

 function navigate(value) {
  setError('');
  setNumber(value);
 }

 return <>
  <header><h1>Base do dossiê</h1></header>
  <main>
   {base && <div className="actions">
    <button type="button" disabled={number===1} onClick={() => navigate(number-1)}>Anterior</button>
    <label style={{margin:0}}>Página
     <select value={number} onChange={event => navigate(Number(event.target.value))}>
      {base.project.pages.map(item => <option key={item.number} value={item.number}>
       {String(item.number).padStart(2,'0')} · {item.title}
      </option>)}
     </select>
    </label>
    <button type="button" disabled={number===base.project.pages.length}
     onClick={() => navigate(number+1)}>Próxima</button>
    <span>{number} de {base.project.pages.length} páginas</span>
   </div>}
   <div ref={viewport} style={{marginTop:16}}>
    {error ? <p role="alert">{error}</p> : scene?.number!==number ? <p role="status">Carregando a base…</p> :
     <section aria-label={'Layout da página '+number} style={{height:PAGE_HEIGHT*scale,overflow:'hidden'}}>
      <div className="page" style={{transform:`scale(${scale})`,overflow:'hidden'}}>
       <div className="image-scene" aria-hidden="true" dangerouslySetInnerHTML={{__html:scene.markup}}/>
       <div className="image-scene" dangerouslySetInnerHTML={{__html:placeholderSvg(page)}}/>
       {page.fields.map(field => {
        const filled = contentHasText(field.content);
        return <div className="text-box" key={field.id} title={field.id+' · '+field.role}
         style={{...textStyle(field),cursor:'default',borderColor:filled?'transparent':'#78918c'}}>
         {filled && <div className="tiptap" dangerouslySetInnerHTML={{__html:generateHTML(field.content,extensions)}}/>}
        </div>;
       })}
      </div>
     </section>}
   </div>
   {page && <details>
    <summary>Campos da página</summary>
    <ul>
     {page.fields.filter(field => !contentHasText(field.content)).map(field =>
      <li key={field.id}>{field.id} · {field.role}</li>)}
     {slots.map(slot => <li key={slot.field}>{slot.field} · {slot.name}</li>)}
     {number>1 && <li>Símbolo das páginas internas · cadastro da consultora</li>}
    </ul>
   </details>}
  </main>
 </>;
}
