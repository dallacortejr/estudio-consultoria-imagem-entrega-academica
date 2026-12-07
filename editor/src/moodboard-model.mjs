import {isExample4} from './model-family.mjs';
import {contentHasText} from './attendance-model.mjs';
import {ASSET} from './image-model.mjs';

export const MOODBOARD_PAGE = 37;
export const MOODBOARD_SLOTS = {
  'guia-p37-i001': 'Composição de objetos',
  'guia-p37-i002': 'Cenário e formas',
  'guia-p37-i003': 'Detalhe de textura',
  'guia-p37-i004': 'Look em destaque',
};
const TITLE = 'guia-p37-t001';
const BANNER = 'guia-p37-v002';
const titlePrefix = 'Moodboard ';
const legacyTitlePrefix = 'Moodboard — ';
const headingFont = 'Montserrat';
const headingSize = 41;
const headingTop = 23.1;
const outlineRight = 482;
const textOf = node => node.type === 'text' ? node.text : (node.content ?? []).map(textOf).join('');

export function moodboardPage(project) {
  if (!isExample4(project) || project.pages.length !== 69) return null;
  const page = project.pages[MOODBOARD_PAGE - 1];
  return page.locked || !page.fields.some(field => field.id === TITLE) ? null : page;
}

export function moodboardSlots(page) {
  return page.images.filter(image => Object.hasOwn(MOODBOARD_SLOTS, image.id) && image.sourceId === image.id &&
    !image.locked && image.slot?.role === 'material_padrao' && !['unused','excluded'].includes(image.slot.state));
}

export function moodboardTitleState(page, palette) {
  const field = page.fields.find(item => item.id === TITLE);
  const content = textOf(field.content);
  const runs = field.content.content?.[0]?.content;
  const linked = runs?.length === 2 && runs[0].text === titlePrefix
    && runs[1].marks?.some(mark => mark.type === 'italic');
  return [titlePrefix + palette.name, legacyTitlePrefix + palette.name].includes(content) ? 'current'
    : !contentHasText(field.content) || content.startsWith(legacyTitlePrefix) || linked ? 'automatic' : 'custom';
}

export function isMoodboardOutline(layer) {
  return layer.moodboardOutline === true && layer.asset === 'shape' && layer.kind === 'rect';
}

export function updateMoodboardTitle(project, palette) {
  const current = moodboardPage(project);
  if (!current) throw Error('A página do moodboard está indisponível.');
  const next = structuredClone(project);
  const page = moodboardPage(next);
  const title = page.fields.find(field => field.id === TITLE);
  const previousRight = title.x + title.width;
  const defaultGeometry = (title.fontFamily === 'Arial' && title.fontSize === 33 && Math.abs(previousRight - 483.58) < .03)
    || (title.fontFamily === headingFont && title.fontSize === headingSize
      && Math.abs(previousRight - (outlineRight - 5)) < .03 && title.y === headingTop);
  const width = Math.max(193.7, Math.ceil(((titlePrefix + palette.name).length * 25 + 30) * 25.4 / 72));
  const x = outlineRight - width;
  title.content = {type:'doc',content:[{type:'paragraph',content:[
    {type:'text',text:titlePrefix},
    {type:'text',text:palette.name,marks:[{type:'italic'}]},
  ]}]};
  if (defaultGeometry) {
    Object.assign(title, {x:x+5,y:headingTop,width:width-10,height:18.5,
      fontFamily:headingFont,fontSize:headingSize,lineHeight:1.15,color:'#737373',align:'center',
      bold:false,italic:false,originalFont:'Montserrat-Regular'});
  }
  const backing = page.graphics.find(layer => layer.id === BANNER && !layer.locked);
  const defaultBacking = backing?.slot && (isMoodboardOutline(backing) ||
    backing.asset === 'original' && backing.slot?.state === 'empty' ||
    backing.asset === 'shape' && backing.kind === 'rect' && backing.fill === '#252839');
  if (defaultGeometry && defaultBacking) {
    Object.assign(backing, {x,y:21.15,width,height:22.4,asset:'shape',kind:'rect',
      fill:'none',stroke:'#E6DBF6',strokeWidth:1.06,opacity:1,visible:true,moodboardOutline:true});
    backing.slot.state = 'filled';
    const previousBorder = page.graphics.find(layer => layer.id === 'guia-p37-v001' && !layer.locked
      && layer.asset === 'original' && !layer.visible && layer.slot?.state === 'empty');
    if (previousBorder) previousBorder.slot.state = 'unused';
  }
  for (const frame of moodboardSlots(page)) {
    if (frame.asset === 'original' && frame.slot.state === 'empty' && /moodboard\s*outono suave/i.test(frame.name)) {
      frame.name = 'Moodboard — ' + MOODBOARD_SLOTS[frame.id];
    }
  }
  if (next.integration) next.integration.bindings = next.integration.bindings.filter(item => item.field_id !== TITLE);
  return next;
}

export function moodboardReview(page, palette) {
  return page.images.filter(image => Object.hasOwn(MOODBOARD_SLOTS, image.id) &&
    image.visible && image.asset !== 'original' && image.slot?.state === 'filled' &&
    image.moodboardPalette !== palette.id);
}

export function placeMoodboardImage(project, slot, asset, palette) {
  const page = moodboardPage(project);
  const old = page && moodboardSlots(page).find(item => item.id === slot);
  if (!old || !ASSET.test(asset)) throw Error('A moldura do moodboard está indisponível.');
  const next = structuredClone(project);
  const image = moodboardPage(next).images.find(item => item.id === slot);
  if (old.asset === 'original' && old.slot.state === 'empty') {
    image.fit = slot === 'guia-p37-i004' ? 'contain' : 'cover';
    image.name = 'Moodboard — ' + MOODBOARD_SLOTS[slot];
  }
  Object.assign(image, {asset,visible:true,moodboardPalette:palette.id});
  image.slot.state = 'filled';
  return next;
}
