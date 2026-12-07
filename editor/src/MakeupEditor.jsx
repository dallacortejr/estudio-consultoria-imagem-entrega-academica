import React, { useRef, useState } from 'react';
import { U } from './layers-model.mjs';
import { makeupBounds, makeupProduct, newMakeupPoint, placePoint, pointCenter, pointFromClient, products } from './makeup-model.mjs';
import './makeup-editor.css';

function NumberField({ label, value, min, max, onChange }) {
  return <label>{label}
    <input type="number" key={value} step=".1" min={min} max={max} defaultValue={Number(value.toFixed(1))}
      onBlur={event => {
        const entered = Number(event.target.value);
        if (event.target.value.trim() && Number.isFinite(entered) && entered >= min && entered <= max) onChange(entered);
        else event.target.value = String(Number(value.toFixed(1)));
      }}
      onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
  </label>;
}

export function useMakeupEditor({ project, active, commit }) {
  const [product, setProduct] = useState('bronzer');
  const [diameter, setDiameter] = useState(4);
  const [selected, setSelected] = useState(null);
  const gesture = useRef(null);
  const startedOnPoint = useRef(false);
  const projectRef = useRef(project);
  projectRef.current = project;
  const page = project?.pages?.[19];
  const bounds = makeupBounds(page);
  const marks = bounds ? page.graphics.filter(item => makeupProduct(item) && item.visible && !item.locked) : [];
  const marker = marks.find(item => item.id === selected);
  const markerStyle = marker ? products[makeupProduct(marker)] : null;

  function editPage(change, group = '') {
    if (!active || !bounds) return;
    const next = structuredClone(projectRef.current);
    change(next.pages[19]);
    projectRef.current = next;
    commit(next, group);
  }

  function add(event) {
    if (event.target !== event.currentTarget || startedOnPoint.current) return;
    const point = pointFromClient(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect(), bounds);
    const item = newMakeupPoint(product, point, diameter, bounds);
    editPage(page => { page.graphics.push(item); page.layers.push(item.id); });
    setSelected(item.id);
  }

  function update(id, point, size, group = '') {
    editPage(page => {
      const item = page.graphics.find(mark => mark.id === id);
      if (item && makeupProduct(item) && !item.locked) Object.assign(item, placePoint(point, size, bounds));
    }, group);
  }

  function remove() {
    editPage(page => {
      page.graphics = page.graphics.filter(item => item.id !== marker.id);
      page.layers = page.layers.filter(id => id !== marker.id);
    });
    setSelected(null);
  }

  const canvas = active && bounds ? <div className="makeup-canvas" data-testid="makeup-left-portrait"
    aria-label="Área de marcação do retrato esquerdo"
    style={{ left: bounds.x * U, top: bounds.y * U, width: bounds.width * U, height: bounds.height * U }}
    onPointerDown={event => { startedOnPoint.current = false; event.stopPropagation(); }} onClick={add}>
    {marks.map((item, index) => <button type="button" key={item.id} className="makeup-point"
      aria-label={'Ponto de ' + products[makeupProduct(item)].label + ' ' + (index + 1)} aria-pressed={item.id === selected}
      style={{ left: (item.x - bounds.x) * U, top: (item.y - bounds.y) * U, width: item.width * U, height: item.height * U }}
      onClick={event => { event.stopPropagation(); setSelected(item.id); }}
      onPointerDown={event => {
        if (event.button !== 0) return;
        event.stopPropagation();
        startedOnPoint.current = true;
        setSelected(item.id);
        const target = event.currentTarget, rectangle = target.parentElement.getBoundingClientRect();
        const center = pointCenter(item), pointer = pointFromClient(event.clientX, event.clientY, rectangle, bounds);
        gesture.current = { rectangle, offsetX: center.x - pointer.x, offsetY: center.y - pointer.y,
          group: 'maquiagem:' + item.id + ':' + Date.now() };
        target.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event => {
        if (!gesture.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const { rectangle, offsetX, offsetY, group } = gesture.current;
        const point = pointFromClient(event.clientX, event.clientY, rectangle, bounds);
        update(item.id, { x: point.x + offsetX, y: point.y + offsetY }, item.width, group);
      }}
      onLostPointerCapture={() => { gesture.current = null; }}
    />)}
  </div> : null;

  const center = marker ? pointCenter(marker) : null;
  const panel = active && bounds ? <>
    <h2>Pontos de maquiagem</h2>
    <p className="small">Escolha o produto e clique no retrato esquerdo. Arraste um ponto para mudar a posição.</p>
    <div className="makeup-products" role="group" aria-label="Produto para marcar">
      {Object.entries(products).map(([id, style]) =>
        <button type="button" key={id} aria-pressed={product === id} onClick={() => setProduct(id)}>
          <span aria-hidden="true" style={{ backgroundColor: style.fill }} />{style.label}
        </button>)}
    </div>
    <NumberField label="Diâmetro de novos pontos (mm)" value={diameter} min={1} max={12} onChange={setDiameter} />
    <label>Ponto selecionado
      <select aria-label="Ponto selecionado" value={marker?.id ?? ''} onChange={e => setSelected(e.target.value || null)}>
        <option value="">Selecione</option>
        {marks.map((point, index) => <option key={point.id} value={point.id}>{index + 1} · {products[makeupProduct(point)].label}</option>)}
      </select>
    </label>
    {marker && <>
      <h3>{markerStyle.label}</h3>
      <div className="numeric">
        <NumberField label="X no retrato (mm)" value={center.x - bounds.x} min={0} max={bounds.width}
          onChange={x => update(marker.id, { ...center, x: bounds.x + x }, marker.width)} />
        <NumberField label="Y no retrato (mm)" value={center.y - bounds.y} min={0} max={bounds.height}
          onChange={y => update(marker.id, { ...center, y: bounds.y + y }, marker.width)} />
      </div>
      <NumberField label="Diâmetro do ponto (mm)" value={marker.width} min={1} max={12} onChange={size => update(marker.id, center, size)} />
      <div className="actions"><button type="button" onClick={remove}>Excluir ponto</button></div>
    </>}
  </> : null;

  return { canvas, panel };
}
