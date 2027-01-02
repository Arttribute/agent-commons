// Single-relaxation-time lattice Boltzmann flow, in lattice units.
// D2Q9 with halfway no-slip bounce-back and open far-field boundaries.
// This is an intentionally low Reynolds number 2D experiment. No
// inference about real drag coefficients is made from the raster.
export const viscosity = 0.022;
const dx = [0, 1, 0, -1, 0, 1, -1, -1, 1];
const dy = [0, 0, 1, 0, -1, 1, 1, -1, -1];
const opposite = [0, 3, 4, 1, 2, 7, 8, 5, 6];
const weights = [
  4 / 9,
  1 / 9,
  1 / 9,
  1 / 9,
  1 / 9,
  1 / 36,
  1 / 36,
  1 / 36,
  1 / 36,
];
export function flowGrid(
  width: number,
  height: number,
  solid: Uint8Array,
  inlet: number,
) {
  const length = width * height;
  if (
    width < 5 ||
    height < 5 ||
    length !== solid.length ||
    !(inlet >= 0 && inlet <= 0.06)
  )
    throw Error("Invalid tunnel parameters");
  let a = new Float32Array(length * 9),
    b = a.slice();
  const u = new Float32Array(length),
    v = u.slice(),
    rho = u.slice();
  const omega = 1 / (0.5 + 3 * viscosity);
  const equilibrium = (k: number, speed: number) =>
    weights[k] *
    (1 + 3 * dx[k] * speed + (4.5 * dx[k] ** 2 - 1.5) * speed ** 2);
  // Precompute destinations so the inner loop never samples outside the grid.
  const dest = new Int32Array(a.length);
  for (let i = 0; i < length; i++) {
    const x = i % width,
      y = Math.floor(i / width);
    const speed = solid[i] ? 0 : inlet;
    u[i] = speed;
    rho[i] = 1;
    for (let k = 0; k < 9; k++) {
      const j = i * 9 + k;
      a[j] = b[j] = equilibrium(k, speed);
      const to = i + dy[k] * width + dx[k];
      dest[j] = solid[to] ? i * 9 + opposite[k] : 9 * to + k;
    }
    if (solid[i] && (!x || !y || x >= width - 2 || y === height - 1))
      throw Error("Move the object away from the boundary");
  }
  const edge = dx.map((_, k) => equilibrium(k, inlet));
  let steps = 0;
  function step(count = 1) {
    for (let t = 0; t < count; t++) {
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const i = y * width + x;
          if (solid[i]) continue;
          const j = i * 9;
          // Reservoir at left, top and bottom. Zero-gradient outlet to the right.
          if (!x || y === 0 || y === height - 1)
            for (let k = 0; k < 9; k++) a[j + k] = edge[k];
          else if (x === width - 1)
            for (let k = 0; k < 9; k++) a[j + k] = a[j - 9 + k];
          const r =
            a[j] +
            a[j + 1] +
            a[j + 2] +
            a[j + 3] +
            a[j + 4] +
            a[j + 5] +
            a[j + 6] +
            a[j + 7] +
            a[j + 8];
          const vx =
            (a[j + 1] - a[j + 3] + a[j + 5] - a[j + 6] - a[j + 7] + a[j + 8]) /
            r;
          const vy =
            (a[j + 2] - a[j + 4] + a[j + 5] + a[j + 6] - a[j + 7] - a[j + 8]) /
            r;
          const vsq = vx * vx + vy * vy;
          if (!(r > 0.72 && r < 1.28 && vsq < 0.075))
            throw Error(
              "Flow diverged. Try a lower speed or a different angle.",
            );
          rho[i] = r;
          u[i] = vx;
          v[i] = vy;
          for (let k = 0; k < 9; k++) {
            const s = vx * dx[k] + vy * dy[k];
            const eq = r * weights[k] * (1 + 3 * s + 4.5 * s * s - 1.5 * vsq);
            b[dest[j + k]] = a[j + k] + omega * (eq - a[j + k]);
          }
        }
      }
      const tmp = a;
      a = b;
      b = tmp;
      steps++;
    }
  }
  return {
    width,
    height,
    solid,
    u,
    v,
    rho,
    step,
    get steps() {
      return steps;
    },
  };
}
