import {isExample4} from './model-family.mjs';
export const HAIR_COLOR_PHOTO = 'guia-p18-i001';
export const HAIR_COLOR_CHART = 'guia-p18-i002';
const DETAIL = 'guia-p18-t004';
const CIRCLE = 'guia-p18-v001';
const assets = /^[a-f0-9]{64}\.(png|jpg|webp)$/;
const choices = /^[a-z0-9-]{1,40}$/;

export function hairColorPage(project) {
  if (!isExample4(project) || project.pages.length !== 69) return null;
  const page = project.pages[17];
  if (page.locked || [HAIR_COLOR_PHOTO, HAIR_COLOR_CHART].some(id =>
    !page.images.some(image => image.id === id && image.sourceId === id && !image.locked && image.slot))) return null;
  return page;
}

export function validateHairColor(project, data) {
  const page = hairColorPage(project);
  if (!page || !data || Object.keys(data).join() !== 'approval' ||
      [HAIR_COLOR_PHOTO, HAIR_COLOR_CHART].some(id => page.images.find(image => image.id === id).slot.required !== true)) {
    throw Error('Configuração da página de cor do cabelo inválida.');
  }
  const a = data.approval;
  if (a !== null && (!a || Object.keys(a).sort().join() !== 'chart,detail_hash,nuance,photo,technique'
      || typeof a.nuance !== 'string' || !choices.test(a.nuance) || typeof a.technique !== 'string' || !choices.test(a.technique)
      || typeof a.detail_hash !== 'string' || !/^[a-f0-9]{64}$/.test(a.detail_hash)
      || typeof a.photo !== 'string' || !assets.test(a.photo) || typeof a.chart !== 'string' || !assets.test(a.chart) || a.photo === a.chart)) {
    throw Error('Confirmação das referências de cor inválida.');
  }
  return structuredClone(data);
}

function textOf(node) {
  if (node.type === 'text') return node.text;
  if (node.type === 'hardBreak') return '\n';
  const divider = ['paragraph', 'heading', 'codeBlock'].includes(node.type) ? '' : '\n';
  return (node.content ?? []).map(textOf).join(divider);
}

export function hairColorDetails(page) {
  const content = page?.fields.find(field => field.id === DETAIL)?.content;
  return content ? textOf(content) : '';
}

export async function hairColorDetailsHash(detail) {
  const buffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(detail));
  return Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function composeHairColor(page, pair) {
  const layers = [...page.layers];
  const graphics = page.graphics.map(layer =>
    layer.id === CIRCLE && layer.asset === 'original' && layer.slot?.state === 'empty'
      ? { ...layer, asset: 'shape', visible: true, slot: { ...layer.slot, state: 'filled' } }
      : layer);
  const circle = layers.indexOf(CIRCLE);
  if (circle > 0) layers.unshift(...layers.splice(circle, 1));
  const photo = layers.indexOf(HAIR_COLOR_PHOTO), chart = layers.indexOf(HAIR_COLOR_CHART);
  if (chart < photo) [layers[chart], layers[photo]] = [layers[photo], layers[chart]];
  const photoFrame = page.images.find(image => image.id === HAIR_COLOR_PHOTO);
  const chartFrame = page.images.find(image => image.id === HAIR_COLOR_CHART);
  const fittedHeight = (frame, choice) => Math.min(frame.height, frame.width * choice.height / choice.width);
  const photoHeight = fittedHeight(photoFrame, pair.photo), chartHeight = fittedHeight(chartFrame, pair.chart);
  const chartTop = Math.min(chartFrame.y + chartFrame.height - chartHeight, photoFrame.y + photoHeight - 10);
  if (chartTop < chartFrame.y) throw Error('O retrato é curto demais para sobrepor a cartela. Escolha uma foto mais vertical.');
  const images = page.images.map(image => {
    const chosen = image.id === HAIR_COLOR_PHOTO ? pair.photo : image.id === HAIR_COLOR_CHART ? pair.chart : null;
    if (!chosen) return image;
    const upper = image.id === HAIR_COLOR_PHOTO;
    const visibleHeight = upper ? photoHeight : chartHeight;
    const top = upper ? photoFrame.y : chartTop;
    const panY = (top - image.y - (image.height - visibleHeight) / 2) * 100 / image.height;
    return {
      ...image, asset: chosen.name, visible: true, opacity: 1, fit: 'contain', zoom: 1, panX: 0, panY,
      slot: { ...image.slot, state: 'filled', required: true },
    };
  });
  return { ...page, images, graphics, layers };
}

export function placeHairColor(project, pair, approval) {
  const page = hairColorPage(project);
  if (!page || approval.photo === approval.chart) throw Error('Confira as duas molduras de cor do cabelo.');
  const next = structuredClone(project);
  next.pages[17] = composeHairColor(next.pages[17], {
    photo: { ...pair.photo, name: approval.photo },
    chart: { ...pair.chart, name: approval.chart },
  });
  next.hair_color = validateHairColor(next, { approval });
  return next;
}

export function hairColorReady(page, approval, hash) {
  if (!page || !approval || approval.detail_hash !== hash) return false;
  return [[HAIR_COLOR_PHOTO, approval.photo], [HAIR_COLOR_CHART, approval.chart]].every(([id, asset]) =>
    page.images.some(image => image.id === id && image.visible && image.opacity > 0
      && image.slot?.state === 'filled' && image.asset === asset));
}
