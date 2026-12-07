export async function frameBitmap(file) {
  if (!file.size || file.size > 6 * 1024 * 1024) throw Error('Selecione uma armação PNG de até 6 MB.');
  const header = new DataView(await file.slice(0, 24).arrayBuffer());
  if (header.byteLength < 24 || header.getUint32(0) !== 0x89504e47 ||
      header.getUint32(4) !== 0x0d0a1a0a || header.getUint32(16) * header.getUint32(20) > 4_000_000) {
    throw Error('Use um PNG frontal da armação com fundo e lentes transparentes, até 4 megapixels.');
  }
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 800 / bitmap.width);
    const canvas = new OffscreenCanvas(Math.floor(bitmap.width * scale), Math.max(1, Math.floor(bitmap.height * scale)));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let left = canvas.width, top = canvas.height, right = -1, bottom = -1;
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < canvas.width; x++) {
        if (rgba[(y * canvas.width + x) * 4 + 3] < 65) continue;
        left = Math.min(left, x); right = Math.max(right, x);
        top = Math.min(top, y); bottom = Math.max(bottom, y);
      }
    }
    const width = right-left+1, height = bottom-top+1;
    if (width < 85 || width / height < 1.65 || width / height > 6) {
      throw Error('Use uma imagem frontal em PNG, com a armação inteira e o fundo vazado.');
    }
    for (const lens of [.25, .75]) {
      let clear = 0, total = 0;
      for (let y = Math.ceil(height*.31); y < height*.66; y++) {
        for (let x = Math.ceil(width*(lens-.10)); x < width*(lens+.10); x++) {
          total++;
          if (rgba[((top+y) * canvas.width + left+x)*4+3] < 48) clear++;
        }
      }
      if (clear < total*.65) throw Error('As lentes precisam estar vazadas para manter os olhos visíveis.');
    }
    return createImageBitmap(canvas, left, top, width, height);
  } finally {
    bitmap.close();
  }
}

export async function renderFitting(source, frameFile = null, adjustments = null) {
  const bitmap = await createImageBitmap(source.blob);
  let frame;
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0);
    if (frameFile) {
      frame = await frameBitmap(frameFile);
      const { anchors } = source;
      const width = anchors.width * (1 + adjustments.size / 100);
      const height = frame.height * width / frame.width;
      const centerX = (anchors.left.x+anchors.right.x+anchors.bridge.x)/3;
      const centerY = (anchors.left.y+anchors.right.y)/2;
      ctx.save();
      ctx.translate(centerX + adjustments.horizontal, centerY + adjustments.vertical);
      ctx.rotate(anchors.angle + adjustments.rotate * Math.PI / 180);
      ctx.drawImage(frame, -width/2, -height*.48, width, height);
      ctx.restore();
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(bitmap, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
    }
    const color = await canvas.convertToBlob({ type: 'image/png' });
    const gray = ctx.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < gray.data.length; i += 4) {
      const tone = Math.round(.2126*gray.data[i]+.7152*gray.data[i+1]+.0722*gray.data[i+2]);
      gray.data[i] = gray.data[i+1] = gray.data[i+2] = tone;
    }
    ctx.putImageData(gray, 0, 0);
    return { color, mono: await canvas.convertToBlob({ type: 'image/png' }) };
  } finally {
    bitmap.close();
    frame?.close();
  }
}

export async function preparePreview(source, frame, adjustments, analysis) {
  const { color, mono } = await renderFitting(source, frame, adjustments);
  const digest = await crypto.subtle.digest('SHA-256', await mono.arrayBuffer());
  const asset = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('') + '.png';
  const portrait = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(Error('Não foi possível preparar o recorte.'));
    reader.readAsDataURL(mono);
  });
  return { color, portrait, asset, analysis, mode: frame ? 'simulation' : 'real' };
}
