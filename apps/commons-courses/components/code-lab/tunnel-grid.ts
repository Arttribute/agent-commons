// D3Q19, single relaxation time. Kinematic viscosity and inlet speed are
// in lattice units. The display maps a small range of physical speeds to
// low Mach numbers. This is a coarse reduced-Re flow experiment.
export const nx = 84,
  ny = 32,
  nz = 48,
  sliceSize = nx * ny,
  cells = sliceSize * nz,
  nu = 0.024;
export type Snapshot = { field: Float32Array; iteration: number };
export function volumeFlow(wall: Uint8Array, speed: number) {
  if (wall.length !== cells || !(speed > 0 && speed <= 0.06))
    throw Error("Invalid tunnel grid");
  const dx = [0, 1, -1, 0, 0, 0, 0, 1, -1, 1, -1, 1, -1, 1, -1, 0, 0, 0, 0];
  const dy = [0, 0, 0, 1, -1, 0, 0, 1, -1, -1, 1, 0, 0, 0, 0, 1, -1, 1, -1];
  const dz = [0, 0, 0, 0, 0, 1, -1, 0, 0, 0, 0, 1, -1, -1, 1, 1, -1, -1, 1];
  const step = dx.map((x, k) => x + nx * dy[k] + sliceSize * dz[k]);
  const weights = dx.map((_, k) => (k === 0 ? 1 / 3 : k < 7 ? 1 / 18 : 1 / 36));
  const tau = 1 / (0.5 + 3 * nu);
  const inlet = dx.map(
    (d, k) =>
      weights[k] * (1 + 3 * d * speed + (4.5 * d * d - 1.5) * speed * speed),
  );
  // Pull scheme. Use the opposite population at the same site for a
  // link ending at a solid (halfway bounce-back). Never wrap a row.
  let a = new Float32Array(19 * cells),
    b = new Float32Array(a.length);
  const from = new Int32Array(a.length),
    field = new Float32Array(cells * 4);
  const active = new Int32Array(cells),
    outlet = new Int32Array(ny * nz);
  let count = 0,
    faces = 0;
  for (let z = 0, i = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++, i++) {
        if (wall[i]) continue;
        const j = i * 19;
        a.set(inlet, j);
        b.set(inlet, j);
        field[i * 4] = speed;
        field[i * 4 + 3] = 1;
        if (!x || !y || !z || y === ny - 1 || z === nz - 1) continue;
        if (x === nx - 1) {
          outlet[faces++] = j;
          continue;
        }
        active[count++] = i;
        for (let k = 0; k < 19; k++) {
          const neighbor = i - step[k];
          from[j + k] = wall[neighbor]
            ? j + (k % 2 ? k + 1 : k - 1)
            : neighbor * 19 + k;
        }
      }
  const f = new Float64Array(19);
  let iteration = 0;
  function advance(n = 1) {
    for (let t = 0; t < n; t++) {
      for (let q = 0; q < count; q++) {
        const i = active[q],
          j = i * 19,
          p = i * 4;
        let r = 0;
        for (let k = 0; k < 19; k++) {
          const value = a[from[j + k]];
          f[k] = value;
          r += value;
        }
        const x =
          (f[1] -
            f[2] +
            f[7] -
            f[8] +
            f[9] -
            f[10] +
            f[11] -
            f[12] +
            f[13] -
            f[14]) /
          r;
        const y =
          (f[3] -
            f[4] +
            f[7] -
            f[8] -
            f[9] +
            f[10] +
            f[15] -
            f[16] +
            f[17] -
            f[18]) /
          r;
        const z =
          (f[5] -
            f[6] +
            f[11] -
            f[12] -
            f[13] +
            f[14] +
            f[15] -
            f[16] -
            f[17] +
            f[18]) /
          r;
        const v2 = x * x + y * y + z * z;
        if (!(r > 0.72 && r < 1.28 && v2 < 0.075))
          throw Error(
            "Unstable flow at this resolution. Reduce speed and restart.",
          );
        field[p] = x;
        field[p + 1] = y;
        field[p + 2] = z;
        field[p + 3] = r;
        const iso = 1 - 1.5 * v2;
        for (let k = 0; k < 19; k++) {
          const s = dx[k] * x + dy[k] * y + dz[k] * z;
          const eq = weights[k] * r * (iso + 3 * s + 4.5 * s * s);
          b[j + k] = f[k] + tau * (eq - f[k]);
        }
      }
      for (let q = 0; q < faces; q++) {
        const i = outlet[q];
        for (let k = 0; k < 19; k++) b[i + k] = b[i - 19 + k];
        const p = (i / 19) * 4;
        for (let k = 0; k < 4; k++) field[p + k] = field[p - 4 + k];
      }
      const next = a;
      a = b;
      b = next;
      iteration++;
    }
  }
  return {
    advance,
    snapshot: (): Snapshot => ({ field: field.slice(), iteration }),
  };
}
