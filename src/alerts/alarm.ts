import type { AlertLevel } from '../detection/types';

type AudioContextCtor = typeof AudioContext;

function getContextConstructor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as Window & { webkitAudioContext?: AudioContextCtor };
  return window.AudioContext ?? w.webkitAudioContext ?? null;
}

const SCHEDULE_AHEAD_S = 0.4;
const TICK_MS = 150;

/**
 * Synthesised alarm patterns. No audio files are used.
 *  - level 1: soft double chime followed by a 3 s pause, repeated
 *  - level 2: loud pulsing beep alternating 2.5 kHz and 3 kHz
 *  - level 3: continuous siren sweeping 600 to 1400 Hz
 *
 * unlock() must be called from a user gesture before play() will be audible.
 */
export class Alarm {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  /** Per-pattern bus so scheduled sounds can be cut off instantly on stop. */
  private bus: GainNode | null = null;
  private volume = 0.8;
  private level: AlertLevel | 0 = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private nextAt = 0;
  private step = 0;

  private readonly stateListeners = new Set<(state: string) => void>();

  /**
   * Follows the audio context state ('running', 'suspended' or, on iOS, 'interrupted'). A call or another app taking
   * the audio shows up here. Returns the function that stops listening.
   */
  onAudioState(listener: (state: string) => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  /** The audio context state, or null before it exists. */
  get audioState(): string | null {
    return this.context?.state ?? null;
  }

  /** Creates or resumes the audio context. Call from a click or touch handler. */
  async unlock(): Promise<boolean> {
    const Ctor = getContextConstructor();
    if (!Ctor) return false;
    if (!this.context || this.context.state === 'closed') {
      this.context = new Ctor();
      this.master = this.context.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.context.destination);
      // iOS resumes only after a sound has been started inside the gesture.
      const silent = this.context.createBufferSource();
      silent.buffer = this.context.createBuffer(1, 1, 22050);
      silent.connect(this.context.destination);
      silent.start(0);
      this.context.addEventListener('statechange', this.onStateChange);
    }
    if (this.context.state !== 'running') await this.context.resume().catch(() => undefined);
    return this.context.state === 'running';
  }

  get unlocked(): boolean {
    return this.context?.state === 'running';
  }

  /** Master volume from 0 to 1. */
  setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, volume));
    if (this.master && this.context) this.master.gain.setTargetAtTime(this.volume, this.context.currentTime, 0.02);
  }

  /** Plays a short tone so the user can verify audio during setup. */
  async testTone(): Promise<boolean> {
    if (!(await this.unlock()) || !this.context || !this.master) return false;
    this.tone(this.context.currentTime, 880, 0.25, 0.4, 'sine', this.master);
    return true;
  }

  /** Starts the pattern for a level, replacing any pattern that is playing. Level 0 stops. */
  play(level: AlertLevel): void {
    if (level === 0) {
      this.stop();
      return;
    }
    if (this.level === level && this.timer !== null) return;
    this.stop();
    if (!this.context || !this.master) return;
    if (this.context.state === 'suspended') void this.context.resume().catch(() => undefined);
    this.bus = this.context.createGain();
    this.bus.connect(this.master);
    this.level = level;
    this.step = 0;
    this.nextAt = this.context.currentTime + 0.02;
    this.pump();
    this.timer = setInterval(() => this.pump(), TICK_MS);
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.level = 0;
    const bus = this.bus;
    this.bus = null;
    if (bus && this.context) {
      bus.gain.setTargetAtTime(0, this.context.currentTime, 0.01);
      setTimeout(() => bus.disconnect(), 100);
    }
  }

  get playing(): boolean {
    return this.timer !== null;
  }

  dispose(): void {
    this.stop();
    this.context?.removeEventListener('statechange', this.onStateChange);
    void this.context?.close().catch(() => undefined);
    this.context = null;
    this.master = null;
  }

  private readonly onStateChange = (): void => {
    if (this.context) for (const listener of this.stateListeners) listener(this.context.state);
    // iOS may interrupt audio (calls, Siri). Try to continue the pattern.
    if (this.context && this.context.state !== 'running' && this.timer !== null) {
      void this.context.resume().catch(() => undefined);
    }
  };

  /** Schedules pattern events a short time ahead of the audio clock. */
  private pump(): void {
    const ctx = this.context;
    if (!ctx) return;
    if (this.nextAt < ctx.currentTime) this.nextAt = ctx.currentTime + 0.01;
    while (this.nextAt < ctx.currentTime + SCHEDULE_AHEAD_S) {
      this.nextAt += this.scheduleStep(this.nextAt);
      this.step += 1;
    }
  }

  /** Schedules one step of the active pattern and returns its length in seconds. */
  private scheduleStep(at: number): number {
    switch (this.level) {
      case 1: {
        // Two soft notes, then a pause.
        const phase = this.step % 3;
        if (phase === 0) this.tone(at, 660, 0.18, 0.25);
        if (phase === 1) this.tone(at, 880, 0.22, 0.25);
        return phase === 2 ? 3.0 : 0.25;
      }
      case 2: {
        const freq = this.step % 2 === 0 ? 2500 : 3000;
        this.tone(at, freq, 0.16, 0.9, 'square');
        return 0.24;
      }
      case 3: {
        // One sweep cycle of the siren per step.
        this.siren(at, 1.0);
        return 1.0;
      }
      default:
        return 1;
    }
  }

  private tone(
    at: number,
    frequency: number,
    duration: number,
    peak: number,
    type: OscillatorType = 'sine',
    output: GainNode | null = this.bus,
  ): void {
    const ctx = this.context;
    if (!ctx || !output) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(peak, at + 0.01);
    gain.gain.setValueAtTime(peak, at + Math.max(0.01, duration - 0.02));
    gain.gain.linearRampToValueAtTime(0, at + duration);
    osc.connect(gain);
    gain.connect(output);
    osc.start(at);
    osc.stop(at + duration + 0.02);
  }

  private siren(at: number, duration: number): void {
    const ctx = this.context;
    if (!ctx || !this.bus) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(600, at);
    osc.frequency.linearRampToValueAtTime(1400, at + duration / 2);
    osc.frequency.linearRampToValueAtTime(600, at + duration);
    gain.gain.value = 1;
    osc.connect(gain);
    gain.connect(this.bus);
    osc.start(at);
    osc.stop(at + duration + 0.02);
  }
}
