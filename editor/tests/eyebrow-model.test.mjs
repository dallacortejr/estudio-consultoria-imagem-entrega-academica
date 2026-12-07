import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eyebrowTargets, placeEyebrows } from '../src/eyebrow-model.mjs';

function project() {
  const pages = Array.from({ length: 69 }, (_, index) => ({ number: index + 1, images: [], fields: [], layers: [] }));
  pages[15].images = [77, 285].map((x, i) => ({
    id: 'guia-p16-i00' + (i + 1), sourceId: 'guia-p16-i00' + (i + 1),
    x, y: 98, width: 180, height: 150, opacity: .8, rotation: 0,
    asset: 'original', locked: false, visible: false, slot: { role: 'foto_cliente', state: 'empty' },
  }));
  return { visual_model: { id: 'shared-exemplo4-069' }, pages };
}

test('the approved pair only updates the two page 16 slots in a new draft', () => {
  const previous = project();
  const next = placeEyebrows(previous, { reference: 'reference.png', simulation: 'edited.png' });
  assert.deepEqual(next.pages[15].images.map(image => image.asset), ['reference.png', 'edited.png']);
  assert.deepEqual(previous.pages[15].images.map(image => image.asset), ['original', 'original']);
  assert.deepEqual(next.pages.filter(page => page.number !== 16), previous.pages.filter(page => page.number !== 16));
  assert.deepEqual(next.pages[15].images.map(image => [image.x, image.y, image.width, image.height]), [[77,98,180,150],[285,98,180,150]]);
  for (const image of next.pages[15].images) {
    assert(image.visible);
    assert.equal(image.slot.state, 'filled');
    assert.deepEqual([image.fit, image.zoom, image.panX, image.panY, image.opacity], ['contain',1,0,0,1]);
  }
});

test('simulation is limited to the matching Exemplo 4 frames', () => {
  const other = project();
  other.visual_model.id = 'shared-layout-007';
  assert.equal(eyebrowTargets(other), null);
  const altered = project();
  altered.pages[15].images[1].width = 150;
  assert.equal(eyebrowTargets(altered), null);
  assert.throws(() => placeEyebrows(altered, { reference: 'a.png', simulation: 'b.png' }));
});
