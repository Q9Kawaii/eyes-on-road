/**
 * Fixed-capacity ring of (time, value) samples. Appending never allocates, so it
 * can run on every video frame. When full, the oldest sample is overwritten.
 */
export class SampleRing {
  private readonly times: Float64Array;
  private readonly values: Float32Array;
  private head = 0;
  private count = 0;

  constructor(readonly capacity: number) {
    this.times = new Float64Array(capacity);
    this.values = new Float32Array(capacity);
  }

  get size(): number {
    return this.count;
  }

  push(t: number, value: number): void {
    this.times[this.head] = t;
    this.values[this.head] = value;
    this.head = (this.head + 1) % this.capacity;
    if (this.count < this.capacity) this.count += 1;
  }

  clear(): void {
    this.head = 0;
    this.count = 0;
  }

  /** Calls the visitor for every sample not older than `spanMs` before `now`, oldest first. */
  forEachSince(now: number, spanMs: number, visit: (t: number, value: number) => void): void {
    const from = now - spanMs;
    const start = (this.head - this.count + this.capacity) % this.capacity;
    for (let i = 0; i < this.count; i += 1) {
      const index = (start + i) % this.capacity;
      const t = this.times[index] ?? 0;
      if (t >= from) visit(t, this.values[index] ?? 0);
    }
  }

  /** Smallest value inside the span, or null when there are no samples. */
  minSince(now: number, spanMs: number): number | null {
    let min: number | null = null;
    this.forEachSince(now, spanMs, (_t, value) => {
      if (min === null || value < min) min = value;
    });
    return min;
  }
}
