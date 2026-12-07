import { FaceLandmarker, ImageSegmenter, PoseLandmarker } from '@mediapipe/tasks-vision';
import wasmLoader from '@mediapipe/tasks-vision/vision_wasm_module_internal.js?url';
import wasmBinary from '@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url';
import { classifyFraming } from './photo-placement.mjs';
import { FACE_FRAME, faceFrame, browPolygon } from './eyebrow-model.mjs';
import { GLASSES_FRAME, faceGlassesFrame, likelyWearingGlasses } from './glasses-model.mjs';

const limitBytes = 20 * 1024 * 1024;
const worker = /** @type {DedicatedWorkerGlobalScope} */ (/** @type {unknown} */ (globalThis));
function fileset(task) {
  const loader = new URL(wasmLoader, worker.location.href);
  // MediaPipe consumes the temporary module factory after each task starts.
  loader.searchParams.set('task', task);
  return { wasmLoaderPath: loader.href, wasmBinaryPath: new URL(wasmBinary, worker.location.href).href };
}
const model = name => ({
  delegate: /** @type {const} */ ('CPU'),
  modelAssetPath: new URL('../photo-models/' + name, worker.location.href).href,
});
const canvas = () => new OffscreenCanvas(1, 1);
let segmenter;
let faceLandmarker;
let poseLandmarker;

async function detectFace(bitmap) {
  faceLandmarker ??= await FaceLandmarker.createFromOptions(fileset('face'), {
    baseOptions: model('face_landmarker.task'), runningMode: 'IMAGE', numFaces: 2,
    minFaceDetectionConfidence: .35, minFacePresenceConfidence: .45,
    outputFacialTransformationMatrixes: true, canvas: canvas(),
  });
  return faceLandmarker.detect(bitmap);
}

async function detectPose(bitmap) {
  poseLandmarker ??= await PoseLandmarker.createFromOptions(fileset('pose'), {
    baseOptions: model('pose_landmarker_lite.task'), runningMode: 'IMAGE', numPoses: 2, canvas: canvas(),
  });
  return poseLandmarker.detect(bitmap);
}

async function detectFraming(bitmap) {
  const face = await detectFace(bitmap);
  const pose = await detectPose(bitmap);
  return classifyFraming(face.faceLandmarks, face.facialTransformationMatrixes[0]?.data, pose.landmarks);
}

async function openPhoto(file) {
  if (!file.size || file.size > limitBytes) throw Error('Selecione uma foto de até 20 MB.');
  const view = new DataView(await file.arrayBuffer());
  const has = (at, value) => at + 4 <= view.byteLength && view.getUint32(at) === value;
  const png = has(0, 0x89504e47) && has(4, 0x0d0a1a0a);
  const webp = has(0, 0x52494646) && has(8, 0x57454250);
  const jpeg = view.byteLength >= 3 && view.getUint16(0) === 0xffd8 && view.getUint8(2) === 0xff;
  if (!png && !webp && !jpeg) throw Error('Use uma foto JPG, PNG ou WebP válida.');
  if (png) {
    for (let offset = 8; offset + 12 <= view.byteLength && !has(offset + 4, 0x49444154);) {
      if (has(offset + 4, 0x6163544c)) throw Error('Selecione uma foto estática.');
      offset += 12 + view.getUint32(offset);
    }
  }
  if (webp && has(12, 0x56503858) && view.byteLength > 20 && (view.getUint8(20) & 2)) {
    throw Error('Selecione uma foto estática.');
  }
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw Error('Esta foto está danificada ou tem um formato inválido.');
  }
  if (bitmap.width * bitmap.height > 40000000) {
    bitmap.close();
    throw Error('A foto excede 40 megapixels.');
  }
  return bitmap;
}

async function removeBackground(bitmap, faceOnly = false, requireHair = false, onAccessoryMask = null) {
  segmenter ??= await ImageSegmenter.createFromOptions(fileset('segmenter'), {
    baseOptions: model('selfie_multiclass_256x256.tflite'), runningMode: 'IMAGE',
    outputConfidenceMasks: true, outputCategoryMask: false, canvas: canvas(),
  });
  const output = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = output.getContext('2d');
  let foreground = 0, maskError;
  segmenter.segment(bitmap, result => {
    try {
      const background = result.confidenceMasks?.[0];
      if (!background || result.confidenceMasks.length !== 6) throw Error('O modelo não retornou um recorte válido.');
      onAccessoryMask?.(result.confidenceMasks[5]);
      const { width, height } = background;
      const source = background.getAsFloat32Array();
      const hair = (faceOnly || requireHair) && result.confidenceMasks[1].getAsFloat32Array();
      const skin = faceOnly && result.confidenceMasks[3].getAsFloat32Array();
      const accessories = faceOnly && result.confidenceMasks[5].getAsFloat32Array();
      const mask = new OffscreenCanvas(width, height);
      const maskContext = mask.getContext('2d');
      const pixels = maskContext.createImageData(width, height);
      let hairPixels = 0;
      for (let p = 0; p < source.length; p++) {
        const confidence = faceOnly ? hair[p] + skin[p] + (requireHair ? 0 : accessories[p]) : 1 - source[p];
        const opacity = Math.max(0, Math.min(1, (confidence - .15) / .70));
        pixels.data[p * 4 + 3] = Math.round(255 * opacity);
        if (opacity > .5) foreground++;
        if (requireHair && hair[p] > .5) hairPixels++;
      }
      if (requireHair && hairPixels < source.length * .003) throw Error('O cabelo não ficou visível no recorte.');
      if (foreground < source.length * .005) throw Error('Não foi possível localizar a pessoa com segurança.');
      if (requireHair) keepHaircutSubject(pixels, hair);
      maskContext.putImageData(pixels, 0, 0);
      ctx.drawImage(bitmap, 0, 0);
      ctx.globalCompositeOperation = 'destination-in';
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(mask, 0, 0, bitmap.width, bitmap.height);
    } catch (error) {
      maskError = error;
    }
  });
  if (maskError) throw maskError;
  if (!foreground) throw Error('O modelo não retornou um recorte válido.');
  const blob = await output.convertToBlob({ type: 'image/png' });
  if (blob.size > limitBytes) throw Error('O PNG tratado excede 20 MB. Selecione outra foto ou uma cópia local menor.');
  return blob;
}

function keepHaircutSubject({ data, width, height }, hair) {
  const sizes = [0];
  const labels = new Uint32Array(width * height);
  const queue = new Uint32Array(labels.length);
  let subject = 0;
  for (let pixel = 0; pixel < labels.length; pixel++) {
    if (labels[pixel] || !data[pixel * 4 + 3]) continue;
    const label = sizes.length;
    let count = 1, hairConfidence = 0;
    queue[0] = pixel;
    labels[pixel] = label;
    for (let offset = 0; offset < count; offset++) {
      const current = queue[offset], x = current % width, y = Math.floor(current / width);
      hairConfidence += hair[current];
      for (let row = Math.max(0, y - 1); row <= Math.min(height - 1, y + 1); row++) {
        for (let col = Math.max(0, x - 1); col <= Math.min(width - 1, x + 1); col++) {
          const neighbor = row * width + col;
          if (labels[neighbor] || !data[neighbor * 4 + 3]) continue;
          labels[neighbor] = label;
          queue[count++] = neighbor;
        }
      }
    }
    sizes.push(hairConfidence);
    if (hairConfidence > sizes[subject]) subject = label;
  }
  for (let pixel = 0; pixel < labels.length; pixel++) {
    if (labels[pixel] !== subject) data[pixel * 4 + 3] = 0;
  }
}

async function cropHairSubject(blob, bottomLimit = Infinity) {
  const subject = await createImageBitmap(blob);
  try {
    const width = subject.width, height = Math.min(subject.height, bottomLimit);
    const input = new OffscreenCanvas(width, height);
    const ctx = input.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(subject, 0, 0);
    const rgba = ctx.getImageData(0, 0, width, height).data;
    let left = width, top = height, right = -1, bottom = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (rgba[(y * width + x) * 4 + 3] < 24) continue;
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
      }
    }
    if (right < left || bottom < top) throw Error('O cabelo não ficou visível no recorte.');
    if (Number.isFinite(bottomLimit) && top < 2) throw Error('O topo do cabelo está cortado na foto.');
    const cropWidth = right - left + 1, cropHeight = bottom - top + 1;
    if (Math.min(cropWidth, cropHeight) < 72) throw Error('O cabelo está pequeno demais na foto.');
    if (Number.isFinite(bottomLimit) && cropWidth / cropHeight > .88) {
      throw Error('Use um retrato mais vertical, com o cabelo emoldurando o rosto.');
    }
    const margin = Math.max(4, Math.round(Math.max(cropWidth, cropHeight) * .018));
    const output = new OffscreenCanvas(cropWidth + 2 * margin, cropHeight + 2 * margin);
    output.getContext('2d').drawImage(subject, left, top, cropWidth, cropHeight, margin, margin, cropWidth, cropHeight);
    return output.convertToBlob({ type: 'image/png' });
  } finally {
    subject.close();
  }
}

async function prepareHairColor(bitmap) {
  const face = await detectFace(bitmap);
  const framing = classifyFraming(face.faceLandmarks, face.facialTransformationMatrixes[0]?.data, []);
  if (!framing.includes('frontal')) throw Error('Use um retrato frontal com um rosto em destaque.');
  const pose = await detectPose(bitmap);
  const shoulders = [pose.landmarks[0]?.[11], pose.landmarks[0]?.[12]];
  if (pose.landmarks.length !== 1 || shoulders.some(point => !point || point.visibility < .5 || point.y < 0 || point.y > .95)) {
    throw Error('O retrato precisa mostrar os dois ombros.');
  }
  const faceY = face.faceLandmarks[0].map(point => point.y);
  const faceHeight = Math.max(...faceY) - Math.min(...faceY);
  const shoulderY = Math.max(...shoulders.map(point => point.y));
  if (shoulderY + faceHeight * .15 > 1) throw Error('O retrato precisa mostrar o busto.');
  const bottom = Math.min(bitmap.height, Math.ceil((shoulderY + faceHeight * .65) * bitmap.height));
  return cropHairSubject(await removeBackground(bitmap, false, true), bottom);
}

async function prepareEyebrows(bitmap) {
  const face = await detectFace(bitmap);
  const landmarks = face.faceLandmarks[0];
  const matrix = face.facialTransformationMatrixes[0]?.data;
  const frontal = classifyFraming(face.faceLandmarks, matrix, []);
  if (!landmarks || !frontal.includes('frontal')) throw Error('Selecione uma foto frontal, nítida e com apenas um rosto.');
  const { width, height } = FACE_FRAME;
  const frame = faceFrame(landmarks, bitmap.width, bitmap.height);
  const coordinates = links => links.flatMap(({ start, end }) =>
    [landmarks[start], landmarks[end]].map(point => ({
      x: point.x * bitmap.width * frame.scale + frame.x,
      y: point.y * bitmap.height * frame.scale + frame.y,
    })));
  const polygons = {
    left: browPolygon(coordinates(FaceLandmarker.FACE_LANDMARKS_LEFT_EYEBROW), coordinates(FaceLandmarker.FACE_LANDMARKS_LEFT_EYE)),
    right: browPolygon(coordinates(FaceLandmarker.FACE_LANDMARKS_RIGHT_EYEBROW), coordinates(FaceLandmarker.FACE_LANDMARKS_RIGHT_EYE)),
  };
  // Bound the segmentation input without changing the coordinate system used for both photos.
  const inputScale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const input = new OffscreenCanvas(Math.round(bitmap.width * inputScale), Math.round(bitmap.height * inputScale));
  input.getContext('2d').drawImage(bitmap, 0, 0, input.width, input.height);
  const subject = await createImageBitmap(await removeBackground(input, true));
  try {
    const output = new OffscreenCanvas(width, height);
    const ctx = output.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(subject, frame.x, frame.y, bitmap.width * frame.scale, bitmap.height * frame.scale);
    const alpha = ctx.getImageData(0, 0, width, height).data;
    if (!Object.values(polygons).every(polygon => {
      const x = Math.round((polygon[0][0] + polygon[1][0]) / 2);
      const y = Math.round((polygon[0][1] + polygon[3][1]) / 2);
      return alpha[(y * width + x) * 4 + 3] > 200;
    })) throw Error('O recorte não preservou as sobrancelhas. Escolha uma foto com melhor iluminação.');
    return { blob: await output.convertToBlob({ type: 'image/png' }), polygons };
  } finally {
    subject.close();
  }
}

async function prepareGlasses(bitmap) {
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const input = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
  input.getContext('2d').drawImage(bitmap, 0, 0, input.width, input.height);
  const canvasBitmap = await createImageBitmap(input);
  try {
    const face = await detectFace(canvasBitmap);
    const types = classifyFraming(face.faceLandmarks, face.facialTransformationMatrixes[0]?.data, []);
    if (!types.includes('frontal')) throw Error('Use uma foto de frente com um único rosto em destaque.');
    const frame = faceGlassesFrame(face.faceLandmarks[0], input.width, input.height);
    let probableGlasses = false;
    const mask = await removeBackground(canvasBitmap, false, false, accessory => {
      probableGlasses = likelyWearingGlasses(accessory, frame.sourceEyes, input.width, input.height);
    });
    const person = await createImageBitmap(mask);
    try {
      const output = new OffscreenCanvas(GLASSES_FRAME.width, GLASSES_FRAME.height);
      const ctx = output.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(person, frame.dx, frame.dy, input.width*frame.scale, input.height*frame.scale);
      if ([frame.anchors.left, frame.anchors.right].some(({x,y}) =>
        ctx.getImageData(Math.round(x),Math.round(y),1,1).data[3] < 190)) {
        throw Error('O recorte não preservou os olhos. Escolha outra foto.');
      }
      return { blob: await output.convertToBlob({ type: 'image/png' }), anchors: frame.anchors, probableGlasses };
    } finally {
      person.close();
    }
  } finally {
    canvasBitmap.close();
  }
}

worker.onmessage = async ({ data }) => {
  let bitmap;
  let types = [], classificationError = false, blob, error, originalValid = false;
  try {
    bitmap = await openPhoto(data.file);
    if (data.kind === 'eyebrows') {
      worker.postMessage({ id: data.id, ...await prepareEyebrows(bitmap) });
      return;
    }
    if (data.kind === 'glasses') {
      worker.postMessage({ id: data.id, ...await prepareGlasses(bitmap) });
      return;
    }
    if (data.kind === 'haircut') {
      worker.postMessage({ id: data.id, blob: await cropHairSubject(await removeBackground(bitmap, true, true)) });
      return;
    }
    if (data.kind === 'hair-finish') {
      worker.postMessage({ id: data.id, blob: await cropHairSubject(await removeBackground(bitmap, false, true)) });
      return;
    }
    if (data.kind === 'hair-color') {
      worker.postMessage({ id: data.id, blob: await prepareHairColor(bitmap) });
      return;
    }
    originalValid = true;
    try {
      blob = await removeBackground(bitmap);
    } catch (failure) {
      error = failure.message || 'Não foi possível retirar o fundo desta foto.';
    }
    try {
      types = await detectFraming(bitmap);
    } catch {
      classificationError = true;
    }
  } catch (failure) {
    error = failure.message || 'Não foi possível abrir esta foto.';
  } finally {
    bitmap?.close();
  }
  worker.postMessage({ id: data.id, blob, types, error, classificationError, originalValid });
};
