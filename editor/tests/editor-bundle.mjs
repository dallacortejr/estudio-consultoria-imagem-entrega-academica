import { readFile } from 'node:fs/promises';

export async function editorBundle(window) {
  const dist = new URL('../dist/', import.meta.url);
  const document = await readFile(new URL('index.html', dist), 'utf8');
  const entry = document.match(/<script type="module"[^>]+src="([^"]+)"/)?.[1];
  if (!entry) throw Error('Editor output has no module entry. Run npm run build.');
  const source = await readFile(new URL(entry, dist), 'utf8');
  // jsdom evaluates the built module as a script. Resolve its worker URL as a browser would.
  return source.replaceAll('import.meta.url', JSON.stringify(new URL(entry, window.location.href).href));
}
