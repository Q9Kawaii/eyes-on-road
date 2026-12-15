import { RULES } from './config';
import type { ClosedBy } from './eyes';
import type { LookAtPhoneState } from './lookAtPhone';
import type { FaceMetrics } from './types';

/** A normalised landmark. Coordinates are 0 to 1 across the frame. */
export interface LandmarkPoint {
  x: number;
  y: number;
  z?: number;
}

/** A phone detection box in video pixels. */
export interface PhoneBox {
  x: number;
  y: number;
  width: number;
  height: number;
  score: number;
}

/**
 * Per-frame data the pipeline hands to a live view. The object and its arrays
 * are reused between frames, so a consumer must copy anything it keeps.
 */
export interface DebugFrame {
  /** Sample time, the same clock the engine uses. */
  t: number;
  face: FaceMetrics | null;
  landmarks: readonly LandmarkPoint[] | null;
  /** Result of the most recent phone detector run, held until the next run. */
  phoneBoxes: readonly PhoneBox[];
  /** Best score of the most recent run, 0 when nothing was found. */
  phoneScore: number;
  /** False when the object model is not available. */
  phoneAvailable: boolean;
  videoWidth: number;
  videoHeight: number;
  /** Average total cost of a frame: worker inference plus main thread work. */
  processingMs: number;
  /** Average time the models took, in the worker. Zero when they run on the main thread. */
  workerMs: number;
  /** Average main thread time per frame, including the models when they run there. */
  mainMs: number;
  /** Camera frames skipped because the previous frame was still being analysed. */
  droppedFrames: number;
  /** Where the models run, or null before the first frame. */
  backend: 'worker' | 'main' | null;
  fps: number;
}

export function createDebugFrame(): DebugFrame {
  return {
    t: 0,
    face: null,
    landmarks: null,
    phoneBoxes: [],
    phoneScore: 0,
    phoneAvailable: false,
    videoWidth: 0,
    videoHeight: 0,
    processingMs: 0,
    workerMs: 0,
    mainMs: 0,
    droppedFrames: 0,
    backend: null,
    fps: 0,
  };
}

/**
 * Live values of every engine detector, refreshed on each update. The engine
 * returns one shared instance, so readers must not keep a reference across frames.
 * Durations are in milliseconds on the sample clock.
 */
export interface EngineDebugState {
  t: number;
  faceVisible: boolean;

  // Eyes, blinks, microsleep.
  /** EAR below this closes the eyes on its own. */
  earThreshold: number;
  /** EAR below this closes the eyes when the blink score also reaches blinkThreshold. */
  earSoftThreshold: number;
  /** Mean eyeBlink blendshape score of the latest frame, 0 without a face. */
  blink: number;
  blinkThreshold: number;
  /** The closed decision of the latest frame, which also feeds PERCLOS and blink counting. */
  eyesClosed: boolean;
  /** Which branch closed the eyes, or null when they count as open (or the phone stretch holds it off). */
  closedBy: ClosedBy;
  /** True for a short time after any closure, so a fast blink stays visible. */
  eyesClosedLatched: boolean;
  /** Length of the current closure, 0 while the eyes are open. */
  closedMs: number;
  /** Length of the most recently finished closure. */
  lastClosureMs: number;
  eyesClosedLimitMs: number;
  microsleepLimitMs: number;
  blinkCount: number;
  /** Blinks per minute, null while there is too little data. */
  blinkRate: number | null;
  /** True for a short time after each blink. */
  blinkLatched: boolean;
  lastBlinkMs: number;
  perclos: number;
  perclosWarm: boolean;

  // Yawn.
  marThreshold: number;
  mouthOpen: boolean;
  yawnMs: number;
  yawnLimitMs: number;
  /** Yawns inside the last ten minutes. */
  yawnsRecent: number;

  // Head pose.
  yawDelta: number;
  pitchDelta: number;
  nodMs: number;
  nodLimitMs: number;

  // Gaze.
  /** Eye direction relative to the calibrated baseline. */
  gazeDelta: number;
  lookingAway: boolean;
  awayMs: number;
  awayLimitMs: number;
  awayLevel2LimitMs: number;

  // Phone.
  phoneMs: number;
  phoneLimitMs: number;
  phoneActive: boolean;

  // Looking at the phone (screen on the windscreen, or a phone in the lap).
  lookPhone: LookAtPhoneState;
  lookPhoneMs: number;
  lookPhoneLimitMs: number;
  lookPhoneActive: boolean;
  /** False when the road view is near the camera axis, so the screen case is switched off. */
  lookPhoneScreenAvailable: boolean;
  /** Eye direction relative to the road baseline; negative is down. */
  gazeDownDelta: number;
  /** The phone is detected and the eyes point down. */
  phoneGazeDown: boolean;

  // Face presence and camera quality.
  faceLostMs: number;
  faceLostLimitMs: number;
  luminance: number | null;
  lowLight: boolean;
  blocked: boolean;

  fatigueScore: number;
  /** Trip fatigue, 0 to 100. */
  tripFatigue: number;
  /** Highest level among open events. */
  maxLevel: number;
}

/**
 * True while the driver looks recovered: face visible, eyes open and the head
 * turned toward the road. A level 3 alert stops once this holds for a moment.
 */
export function isAttentive(s: Readonly<EngineDebugState>): boolean {
  return s.faceVisible && !s.eyesClosed && Math.abs(s.yawDelta) < RULES.lookAwayYawDeg;
}

export function createEngineDebugState(): EngineDebugState {
  return {
    t: 0,
    faceVisible: false,
    earThreshold: 0,
    earSoftThreshold: 0,
    blink: 0,
    blinkThreshold: 0,
    eyesClosed: false,
    closedBy: null,
    eyesClosedLatched: false,
    closedMs: 0,
    lastClosureMs: 0,
    eyesClosedLimitMs: 0,
    microsleepLimitMs: 0,
    blinkCount: 0,
    blinkRate: null,
    blinkLatched: false,
    lastBlinkMs: 0,
    perclos: 0,
    perclosWarm: false,
    marThreshold: 0,
    mouthOpen: false,
    yawnMs: 0,
    yawnLimitMs: 0,
    yawnsRecent: 0,
    yawDelta: 0,
    pitchDelta: 0,
    nodMs: 0,
    nodLimitMs: 0,
    gazeDelta: 0,
    lookingAway: false,
    awayMs: 0,
    awayLimitMs: 0,
    awayLevel2LimitMs: 0,
    phoneMs: 0,
    phoneLimitMs: 0,
    phoneActive: false,
    lookPhone: 'no',
    lookPhoneMs: 0,
    lookPhoneLimitMs: 0,
    lookPhoneActive: false,
    lookPhoneScreenAvailable: false,
    gazeDownDelta: 0,
    phoneGazeDown: false,
    faceLostMs: 0,
    faceLostLimitMs: 0,
    luminance: null,
    lowLight: false,
    blocked: false,
    fatigueScore: 0,
    tripFatigue: 0,
    maxLevel: 0,
  };
}
