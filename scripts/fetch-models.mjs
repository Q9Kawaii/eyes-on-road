import { cp, mkdir, rename, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const modelsDir = join(root, 'public', 'models');
const wasmSource = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const wasmTarget = join(root, 'public', 'mediapipe-wasm');

const MODELS = [
  {
    name: 'face_landmarker.task',
    url: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  },
  {
    name: 'efficientdet_lite0.tflite',
    url: 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite',
  },
];

async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function download(model) {
  const target = join(modelsDir, model.name);
  if (await exists(target)) {
    console.log(`[models] ${model.name} present`);
    return;
  }
  console.log(`[models] downloading ${model.name}`);
  const response = await fetch(model.url);
  if (!response.ok) {
    throw new Error(`Download failed for ${model.name}: HTTP ${response.status}`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  const partial = `${target}.part`;
  await writeFile(partial, buffer);
  await rename(partial, target);
  console.log(`[models] saved ${model.name} (${(buffer.length / 1048576).toFixed(1)} MiB)`);
}

async function copyWasm() {
  if (!(await exists(wasmSource))) {
    throw new Error('Missing @mediapipe/tasks-vision. Run npm install first.');
  }
  await mkdir(wasmTarget, { recursive: true });
  await cp(wasmSource, wasmTarget, { recursive: true });
  console.log('[models] wasm runtime copied');
}

await mkdir(modelsDir, { recursive: true });
await Promise.all(MODELS.map(download));
await copyWasm();
