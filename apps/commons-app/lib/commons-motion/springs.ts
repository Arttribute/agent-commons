/** A bank of springs. Each value chases its target with a little overshoot, so every change is smooth and can be interrupted. */
export class Springs {
  x: Float32Array; v: Float32Array; to: Float32Array;
  constructor(init: ArrayLike<number>) { this.x = Float32Array.from(init); this.v = new Float32Array(init.length); this.to = Float32Array.from(init); }
  /** Long frames are cut into short steps, so movement is the same on a slow device. */
  step(dt: number, k: number, c: number, from = 0, end = this.x.length) {
    const { x, v, to } = this, n = Math.max(1, Math.ceil(dt * 120 - .01)); dt /= n;
    for (let s = 0; s < n; s++) for (let i = from; i < end; i++) { v[i] += ((to[i] - x[i]) * k - v[i] * c) * dt; x[i] += v[i] * dt; }
  }
  snap() { this.x.set(this.to); this.v.fill(0); }
}
export const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const approach = (a: number, b: number, rate: number, dt: number) => a + (b - a) * (1 - Math.exp(-rate * dt));
/** Smooth, non-repeating wobble in -1..1. */
export const wobble = (t: number, seed = 0) => (Math.sin(t + seed) + Math.sin(t * 1.73 + seed * 2.1) * 0.6 + Math.sin(t * 0.57 + seed * 3.7) * 0.7) / 2.3;
