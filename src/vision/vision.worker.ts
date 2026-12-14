/// Classic worker: runs the face landmarker and the phone detector off the main thread.
import { FilesetResolver } from '@mediapipe/tasks-vision';
import { getFaceDelegate } from './delegate';
import { InferenceCore } from './inference';
import { createFaceLandmarker } from './landmarker';
import { createPhoneDetector } from './phoneDetector';
import type { FromWorker, ToWorker } from './protocol';

/** The part of the worker scope this file uses, since the project compiles against the DOM library. */
interface WorkerScope {
  onmessage: ((event: MessageEvent<ToWorker>) => void) | null;
  postMessage(message: FromWorker, transfer: Transferable[]): void;
  close(): void;
}

const scope = self as unknown as WorkerScope;
let core: InferenceCore | null = null;

function post(message: FromWorker, transfer: Transferable[] = []): void {
  scope.postMessage(message, transfer);
}

async function init(message: Extract<ToWorker, { type: 'init' }>): Promise<void> {
  try {
    const { paths } = message;
    const fileset = await FilesetResolver.forVisionTasks(paths.wasm);
    const landmarker = await createFaceLandmarker(fileset, paths.faceModel);
    const detector = message.phone ? await createPhoneDetector(fileset, paths.objectModel).catch(() => null) : null;
    core = new InferenceCore(landmarker, detector);
    post({ type: 'ready', delegate: getFaceDelegate() ?? 'CPU', phoneAvailable: detector !== null });
  } catch (error) {
    post({ type: 'initError', message: error instanceof Error ? error.message : String(error) });
  }
}

function analyse(message: Extract<ToWorker, { type: 'frame' }>): void {
  const { id, t, bitmap, phone } = message;
  try {
    if (!core) throw new Error('The models are not loaded');
    const frame = core.run(bitmap, t, phone, bitmap.width, bitmap.height);
    const transfer: Transferable[] = [];
    for (const array of [frame.landmarks, frame.matrix, frame.blendshapes, frame.phone]) {
      if (array) transfer.push(array.buffer);
    }
    post({ type: 'result', id, frame }, transfer);
  } catch (error) {
    post({ type: 'frameError', id, message: error instanceof Error ? error.message : String(error) });
  } finally {
    bitmap.close();
  }
}

scope.onmessage = (event) => {
  const message = event.data;
  if (message.type === 'init') void init(message);
  else if (message.type === 'frame') analyse(message);
  else {
    core?.close();
    core = null;
    scope.close();
  }
};
