import type { DebugFrame, EngineDebugState, LandmarkPoint } from '../../detection/debug';
import {
  computeViewport,
  EYE_A_CONTOUR,
  EYE_B_CONTOUR,
  headDirection,
  landmarkBounds,
  MOUTH_CONTOUR,
  NOSE_TIP,
  toCanvasX,
  toCanvasY,
  type Bounds,
  type Direction,
  type Viewport,
} from './geometry';
import { Presence } from './presence';

const GREEN = '#3ddc84';
const RED = '#ff4d4f';
const AMBER = '#ffb020';
const INFO = '#4da3ff';
const NEUTRAL = 'rgba(242, 245, 248, 0.85)';

/** Arrow length per inter-ocular distance of lean, as a share of the canvas width. */
const ARROW_GAIN = 0.3;

/**
 * Draws detection results over the camera preview on a canvas: eye contours,
 * mouth outline, face box, head direction and phone boxes. The canvas is not
 * mirrored by CSS; positions are mirrored in code so text stays readable.
 */
export class OverlayRenderer {
  private readonly context: CanvasRenderingContext2D | null;
  private cssWidth = 0;
  private cssHeight = 0;
  private readonly bounds: Bounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  private readonly direction: Direction = { dx: 0, dy: 0 };
  private resizeObserver: ResizeObserver | null = null;
  private readonly presence: Presence;

  enabled = true;
  mirrored = true;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.context = canvas.getContext('2d');
    this.presence = new Presence(canvas);
    if (typeof ResizeObserver === 'function') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(canvas);
    }
    this.resize();
  }

  dispose(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.presence.dispose();
  }

  clear(): void {
    this.context?.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /** Matches the drawing buffer to the displayed size and the device pixel ratio. */
  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    if (width === this.cssWidth && height === this.cssHeight && this.canvas.width === Math.round(width * ratio)) return;
    this.cssWidth = width;
    this.cssHeight = height;
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
    this.context?.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  draw(frame: DebugFrame, state: Readonly<EngineDebugState>): void {
    const ctx = this.context;
    // Nothing is drawn for a hidden canvas or a page in the background. The size comes from the
    // resize observer, so drawing never reads the layout.
    if (!ctx || !this.presence.visible) return;
    ctx.clearRect(0, 0, this.cssWidth, this.cssHeight);
    if (!this.enabled || frame.videoWidth === 0) return;
    const vp = computeViewport(frame.videoWidth, frame.videoHeight, this.cssWidth, this.cssHeight, this.mirrored);

    const landmarks = frame.landmarks;
    if (landmarks && frame.face) {
      this.drawFaceBox(ctx, vp, landmarks, state);
      this.drawEye(ctx, vp, landmarks, EYE_A_CONTOUR, frame.face.earLeft < state.earThreshold);
      this.drawEye(ctx, vp, landmarks, EYE_B_CONTOUR, frame.face.earRight < state.earThreshold);
      this.drawMouth(ctx, vp, landmarks, state);
      this.drawHeadDirection(ctx, vp, landmarks, frame);
    }
    this.drawPhones(ctx, vp, frame);
  }

  private drawFaceBox(ctx: CanvasRenderingContext2D, vp: Viewport, landmarks: readonly LandmarkPoint[], state: Readonly<EngineDebugState>): void {
    if (!landmarkBounds(landmarks, this.bounds)) return;
    const b = this.bounds;
    const w = vp.videoWidth;
    const h = vp.videoHeight;
    const padX = (b.maxX - b.minX) * 0.06 * w;
    const padY = (b.maxY - b.minY) * 0.06 * h;
    const x1 = toCanvasX(vp, b.minX * w - padX);
    const x2 = toCanvasX(vp, b.maxX * w + padX);
    const y1 = toCanvasY(vp, b.minY * h - padY);
    const y2 = toCanvasY(vp, b.maxY * h + padY);
    ctx.lineWidth = 2;
    ctx.strokeStyle = state.maxLevel >= 2 ? RED : state.maxLevel >= 1 ? AMBER : 'rgba(242, 245, 248, 0.55)';
    ctx.setLineDash([8, 6]);
    ctx.strokeRect(Math.min(x1, x2), y1, Math.abs(x2 - x1), y2 - y1);
    ctx.setLineDash([]);
  }

  private drawEye(ctx: CanvasRenderingContext2D, vp: Viewport, landmarks: readonly LandmarkPoint[], contour: readonly number[], closed: boolean): void {
    this.trace(ctx, vp, landmarks, contour);
    ctx.lineWidth = 3;
    ctx.strokeStyle = closed ? RED : GREEN;
    ctx.fillStyle = closed ? 'rgba(255, 77, 79, 0.28)' : 'rgba(61, 220, 132, 0.12)';
    ctx.fill();
    ctx.stroke();
  }

  private drawMouth(ctx: CanvasRenderingContext2D, vp: Viewport, landmarks: readonly LandmarkPoint[], state: Readonly<EngineDebugState>): void {
    this.trace(ctx, vp, landmarks, MOUTH_CONTOUR);
    ctx.lineWidth = state.mouthOpen ? 4 : 2;
    ctx.strokeStyle = state.mouthOpen ? AMBER : NEUTRAL;
    ctx.fillStyle = state.mouthOpen ? 'rgba(255, 176, 32, 0.25)' : 'rgba(0, 0, 0, 0)';
    ctx.fill();
    ctx.stroke();
  }

  private drawHeadDirection(ctx: CanvasRenderingContext2D, vp: Viewport, landmarks: readonly LandmarkPoint[], frame: DebugFrame): void {
    const nose = landmarks[NOSE_TIP];
    if (!nose || !headDirection(landmarks, frame.videoWidth, frame.videoHeight, this.direction)) return;
    const originX = toCanvasX(vp, nose.x * frame.videoWidth);
    const originY = toCanvasY(vp, nose.y * frame.videoHeight);
    // Leaning toward larger video x moves left on a mirrored canvas.
    const sign = vp.mirrored ? -1 : 1;
    const gain = ARROW_GAIN * this.cssWidth;
    const endX = originX + sign * this.direction.dx * gain;
    const endY = originY + this.direction.dy * gain;
    const angle = Math.atan2(endY - originY, endX - originX);
    ctx.lineWidth = 4;
    ctx.strokeStyle = INFO;
    ctx.fillStyle = INFO;
    ctx.beginPath();
    ctx.moveTo(originX, originY);
    ctx.lineTo(endX, endY);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(endX, endY);
    ctx.lineTo(endX - 12 * Math.cos(angle - 0.45), endY - 12 * Math.sin(angle - 0.45));
    ctx.lineTo(endX - 12 * Math.cos(angle + 0.45), endY - 12 * Math.sin(angle + 0.45));
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(originX, originY, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawPhones(ctx: CanvasRenderingContext2D, vp: Viewport, frame: DebugFrame): void {
    const boxes = frame.phoneBoxes;
    for (let i = 0; i < boxes.length; i += 1) {
      const box = boxes[i];
      if (!box) continue;
      const x1 = toCanvasX(vp, box.x);
      const x2 = toCanvasX(vp, box.x + box.width);
      const left = Math.min(x1, x2);
      const top = toCanvasY(vp, box.y);
      const width = Math.abs(x2 - x1);
      const height = box.height * vp.scale;
      ctx.lineWidth = 4;
      ctx.strokeStyle = RED;
      ctx.strokeRect(left, top, width, height);
      const label = `phone ${box.score.toFixed(2)}`;
      ctx.font = '600 15px system-ui, sans-serif';
      const labelWidth = ctx.measureText(label).width + 12;
      const labelTop = Math.max(0, top - 24);
      ctx.fillStyle = RED;
      ctx.fillRect(left, labelTop, labelWidth, 24);
      ctx.fillStyle = '#1a0204';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, left + 6, labelTop + 12);
    }
  }

  private trace(ctx: CanvasRenderingContext2D, vp: Viewport, landmarks: readonly LandmarkPoint[], contour: readonly number[]): void {
    ctx.beginPath();
    for (let i = 0; i < contour.length; i += 1) {
      const p = landmarks[contour[i] ?? 0];
      if (!p) continue;
      const x = toCanvasX(vp, p.x * vp.videoWidth);
      const y = toCanvasY(vp, p.y * vp.videoHeight);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }
}
