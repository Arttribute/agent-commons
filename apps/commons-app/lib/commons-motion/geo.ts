export type Pt = [number, number];
export type Ctx = CanvasRenderingContext2D;

/** Smooth curve through every point. Extra values after x and y (such as a line width) are smoothed the same way. */
export function curve(p: readonly (readonly number[])[], per = 7, closed = false): number[][] {
  const n = p.length, out: number[][] = [], at = (i: number) => closed ? p[(i + n) % n] : p[i < 0 ? 0 : i >= n ? n - 1 : i];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
    for (let k = 0; k < per; k++) {
      const t = k / per, t2 = t * t, t3 = t2 * t;
      out.push(b.map((_, j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t2 + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t3)));
    }
  }
  if (!closed) out.push([...p[n - 1]]);
  return out;
}
export function trace(g: Ctx, p: readonly (readonly number[])[], close = true) {
  p.forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); if (close) g.closePath();
}
export function poly(g: Ctx, p: readonly (readonly number[])[], close = true) { g.beginPath(); trace(g, p, close); }

/** The outline of a line whose thickness changes along the way: [x, y, width]. Ends are round. This is how an ink pen draws. */
export function ribbon(p: readonly (readonly number[])[], add = 0, capStart = true, capEnd = true): Pt[] {
  const n = p.length, A: Pt[] = [], B: Pt[] = [], cap: Pt[] = [], cap0: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = p[Math.max(0, i - 1)], b = p[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l, r = Math.max(0, p[i][2] / 2 + add);
    A.push([p[i][0] + nx * r, p[i][1] + ny * r]); B.push([p[i][0] - nx * r, p[i][1] - ny * r]);
    if (i === n - 1 && capEnd) { const s = Math.atan2(ny, nx); for (let k = 1; k < 20; k++) { const t = s - Math.PI * k / 20; cap.push([p[i][0] + Math.cos(t) * r, p[i][1] + Math.sin(t) * r]); } }
    if (i === 0 && capStart) { const s = Math.atan2(-ny, -nx); for (let k = 1; k < 20; k++) { const t = s - Math.PI * k / 20; cap0.push([p[i][0] + Math.cos(t) * r, p[i][1] + Math.sin(t) * r]); } }
  }
  return [...A, ...cap, ...B.reverse(), ...cap0];
}

/** Spread n points evenly along a closed outline, starting at the top and running clockwise, so any shape can turn into any other. */
export function even(p: readonly (readonly number[])[], n: number): Pt[] {
  let area = 0; p.forEach((a, i) => { const b = p[(i + 1) % p.length]; area += a[0] * b[1] - b[0] * a[1]; });
  const q = area < 0 ? [...p].reverse() : [...p];
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const a of q) { x0 = Math.min(x0, a[0]); x1 = Math.max(x1, a[0]); y0 = Math.min(y0, a[1]); y1 = Math.max(y1, a[1]); }
  const L = q.map((a, i) => { const b = q[(i + 1) % q.length]; return Math.hypot(b[0] - a[0], b[1] - a[1]); }), sum = L.reduce((a, b) => a + b, 0), fine: Pt[] = [];
  let i = 0, d = 0; const m = n * 6;
  for (let k = 0; k < m; k++) { const t = sum * k / m; while (d + L[i] < t && i < q.length - 1) d += L[i++]; const f = L[i] ? (t - d) / L[i] : 0, a = q[i], b = q[(i + 1) % q.length]; fine.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]); }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; let best = 0, s = 1e9;
  fine.forEach((a, k) => { const e = Math.abs(Math.atan2(a[0] - cx, cy - a[1])); if (e < s - 1e-4) { s = e; best = k; } });
  return Array.from({ length: n }, (_, k) => fine[(best + k * 6) % m]);
}
/** The smallest outline that contains every point. */
export function hull(p: Pt[]): Pt[] {
  const s = [...p].sort((a, b) => a[0] - b[0] || a[1] - b[1]), half = (q: Pt[]) => { const o: Pt[] = []; for (const c of q) { while (o.length > 1) { const a = o[o.length - 2], b = o[o.length - 1]; if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) <= 0) o.pop(); else break; } o.push(c); } o.pop(); return o; };
  return [...half(s), ...half(s.reverse())];
}
/** Points of a rounded rectangle, w by h, centred on 0, 0. */
export function box(w: number, h: number, r: number, per = 18): Pt[] {
  const o: Pt[] = [], X = w / 2 - r, Y = h / 2 - r, c: [number, number, number][] = [[X, -Y, -90], [X, Y, 0], [-X, Y, 90], [-X, -Y, 180]];
  for (const [x, y, a] of c) for (let k = 0; k <= per; k++) { const t = (a + 90 * k / per) * Math.PI / 180; // a corner a little squarer than a circle, like the drawn head
    const co = Math.cos(t), si = Math.sin(t); o.push([x + Math.sign(co) * Math.abs(co) ** 0.9 * r, y + Math.sign(si) * Math.abs(si) ** 0.9 * r]); }
  return o;
}
export function rr(g: Ctx, x: number, y: number, w: number, h: number, r: number) { g.beginPath(); g.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2))); }
export function dot(g: Ctx, x: number, y: number, r: number, c: string) { g.fillStyle = c; g.beginPath(); g.arc(x, y, Math.max(0, r), 0, 7); g.fill(); }
export function line(g: Ctx, c: string, w: number, ...q: number[]) { g.strokeStyle = c; g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; g.beginPath(); for (let i = 0; i < q.length; i += 2) i ? g.lineTo(q[i], q[i + 1]) : g.moveTo(q[i], q[i + 1]); g.stroke(); }
/** A soft limb: every point is [x, y, radius]. Unlike an offset outline it stays clean in tight bends. */
export function limb(g: Ctx, p: readonly (readonly number[])[], add = 0, begin = true) {
  const gap = Math.max(2.5, 1.3 / (g.getTransform().a || 1)); if (begin) g.beginPath(); p.forEach((q, i) => { const n = p[i + 1], k = n ? Math.max(1, Math.ceil(Math.hypot(n[0] - q[0], n[1] - q[1]) / gap)) : 1; for (let j = 0; j < k; j++) { const t = j / k, x = n ? q[0] + (n[0] - q[0]) * t : q[0], y = n ? q[1] + (n[1] - q[1]) * t : q[1], r = Math.max(0, (n ? q[2] + (n[2] - q[2]) * t : q[2]) + add); g.moveTo(x + r, y); g.arc(x, y, r, 0, 6.2832); } });
}
/** Rounds the corners of a polygon. */
export function soften(q: readonly Pt[], r: number | readonly number[]): Pt[] {
  return q.flatMap((p, i) => { const R = typeof r === 'number' ? r : r[i], a = q[(i + q.length - 1) % q.length], n = q[(i + 1) % q.length], at = (t: Pt): Pt => { const d = Math.hypot(t[0] - p[0], t[1] - p[1]) || 1, k = Math.min(R, d * .48); return [p[0] + (t[0] - p[0]) / d * k, p[1] + (t[1] - p[1]) / d * k]; }, A = at(a), B = at(n); return R < 1 ? [p] : Array.from({ length: 9 }, (_, k) => { const t = k / 8, u = 1 - t; return [u * u * A[0] + 2 * u * t * p[0] + t * t * B[0], u * u * A[1] + 2 * u * t * p[1] + t * t * B[1]] as Pt; }); });
}
/** Moves each side of a convex four-cornered shape inwards by its own distance. d[i] belongs to the side from corner i to the next. */
export function shrink(q: readonly Pt[], d: readonly number[]): Pt[] {
  let area = 0; q.forEach((a, i) => { const b = q[(i + 1) % q.length]; area += a[0] * b[1] - b[0] * a[1]; }); const s = area > 0 ? 1 : -1;
  const L = q.map((a, i) => { const b = q[(i + 1) % q.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l * s, ny = (b[0] - a[0]) / l * s; return { p: [a[0] + nx * d[i], a[1] + ny * d[i]] as Pt, v: [(b[0] - a[0]) / l, (b[1] - a[1]) / l] as Pt }; });
  return L.map((b, i) => { const a = L[(i + L.length - 1) % L.length], c = a.v[0] * b.v[1] - a.v[1] * b.v[0]; if (Math.abs(c) < 1e-3) return b.p; const t = ((b.p[0] - a.p[0]) * b.v[1] - (b.p[1] - a.p[1]) * b.v[0]) / c; return [a.p[0] + a.v[0] * t, a.p[1] + a.v[1] * t]; });
}
