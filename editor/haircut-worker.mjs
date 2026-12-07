import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const dist = fileURLToPath(new URL('./dist/', import.meta.url));
const origin = 'http://haircut.local';
const [folder, inputCount, outputCount, kind = 'haircut'] = process.argv.slice(2);
const count = Number(inputCount), limit = Number(outputCount);
if (!folder || !Number.isInteger(count) || count < 1 || count > 6
    || !Number.isInteger(limit) || limit < 1 || limit > 3 || !['haircut', 'hair-color', 'hair-finish'].includes(kind)) {
  throw Error('Lote de recorte inválido.');
}
const workerFile = (await readdir(path.join(dist, 'assets')))
  .find(name => /^photo-worker-[\w-]+\.js$/.test(name));
if (!workerFile) throw Error('Compile o editor antes de preparar os recortes.');

const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/') return route.fulfill({ body: '<!doctype html>', contentType: 'text/html' });
    if (!/^\/(?:assets\/[\w-]+\.(?:js|wasm)|photo-models\/(?:selfie_multiclass_256x256\.tflite|face_landmarker\.task|pose_landmarker_lite\.task))$/.test(url.pathname)) {
      return route.abort();
    }
    const contentType = url.pathname.endsWith('.js') ? 'application/javascript'
      : url.pathname.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream';
    await route.fulfill({ path: path.join(dist, url.pathname.slice(1)), contentType });
  });
  await page.goto(origin);
  const originals = await Promise.all(Array.from({ length: count }, async (_, index) =>
    (await readFile(path.join(folder, 'original-' + index + '.png'))).toString('base64')));
  const cutouts = await page.evaluate(async ({ workerFile, originals, limit, kind }) => {
    const worker = new Worker('/assets/' + workerFile, { type: 'module' });
    /** @type {Array<{index:number, png:string}>} */
    const results = [];
    try {
      for (const [index, base64] of originals.entries()) {
        const file = new Blob([Uint8Array.from(atob(base64), c => c.charCodeAt(0))], { type: 'image/png' });
        const blob = await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(Error('Recorte excedeu o tempo permitido.')), 12000);
          worker.onmessage = ({ data }) => {
            clearTimeout(timer);
            if (data.blob || /cabelo|localizar a pessoa|retrato/.test(data.error || '')) resolve(data.blob);
            else reject(Error(data.error || 'Recorte inválido.'));
          };
          worker.onerror = event => {
            clearTimeout(timer);
            reject(Error(event.message));
          };
          worker.postMessage({ id: index, kind, file });
        });
        if (!blob) continue;
        const png = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(',')[1]);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
        results.push({ index, png: String(png) });
        if (results.length === limit) break;
      }
      return results;
    } finally {
      worker.terminate();
    }
  }, { workerFile, originals, limit, kind });
  await Promise.all(cutouts.map(({ index, png }) =>
    writeFile(path.join(folder, 'cutout-' + index + '.png'), Buffer.from(png, 'base64'))));
} finally {
  await browser.close();
}
