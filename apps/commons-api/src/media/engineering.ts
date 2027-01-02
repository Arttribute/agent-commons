// Shared by Studio and the agent tool. Only finite numbers enter these
// fixed equations. A study is independent of arbitrary artifact code.
type Field = [
  label: string,
  unit: string,
  initial: number,
  min: number,
  max: number,
];
type Series = { x: string; y: string; points: [number, number][] };
type Results = {
  metrics: Record<string, number>;
  plot: Series;
  notes?: string;
};
type Method = {
  title: string;
  description: string;
  source: string;
  fields: Record<string, Field>;
  solve: (v: Record<string, number>) => Results;
};
const study = (method: Method) => method;
const g = 9.80665;
function line(
  x: string,
  y: string,
  end: number,
  fn: (x: number) => number,
): Series {
  return {
    x,
    y,
    points: Array.from({ length: 81 }, (_, i) => [
      (i * end) / 80,
      fn((i * end) / 80),
    ]),
  };
}
const flow =
  'https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/drag-equation/';
const density: Field = ['Air density', 'kg/m³', 1.225, 0.01, 10];
const hours: Field = ['Operating time', 'h', 24, 0, 8784];
const eta: Field = ['Efficiency', '%', 90, 0.1, 100];
const beam =
  'https://courses.grainger.illinois.edu/tam251/fa2017/BeamDeflectionTables.pdf';
const section: Record<string, Field> = {
  span: ['Span', 'm', 6, 0.01, 200],
  width: ['Width', 'mm', 160, 1, 12000],
  depth: ['Depth', 'mm', 300, 1, 12000],
  E: ['Elastic modulus', 'GPa', 12, 0.01, 1000],
};
function transport(rail: boolean) {
  const specific: Record<string, Field> = rail
    ? {
        A: ['Davis A', 'N', 5500, 0, 1e7],
        B: ['Davis B', 'N·s/m', 160, 0, 1e6],
        C: ['Davis C', 'N·s²/m²', 7, 0, 1e6],
      }
    : {
        Cd: ['Drag coefficient', '', 0.29, 0, 4],
        area: ['Frontal area', 'm²', 2.2, 0.001, 500],
        density,
        Crr: ['Rolling coefficient', '', 0.011, 0, 0.5],
        wind: ['Headwind', 'm/s', 0, -80, 80],
      };
  return study({
    title: rail ? 'Rail traction' : 'Road load',
    description: rail
      ? 'Davis resistance A + Bv + Cv² at train level with speed in m/s. Supply measured coefficients. Straight track and constant grade.'
      : 'Longitudinal motion at fixed grade. Aerodynamic, rolling and slope forces with a traction and power limit. No cornering or gear changes.',
    source: rail
      ? 'https://railroads.dot.gov/sites/fra.dot.gov/files/fra_net/16100/1981_POWER%20CONDITIONING%20HARDWARE%20FOR%20AC%20TRACTION%20BASED.PDF#page=149'
      : 'https://nepis.epa.gov/Exe/ZyPURL.cgi?Dockey=P1001D6I.TXT',
    fields: {
      speed: ['Speed', 'km/h', rail ? 140 : 100, 0, 700],
      mass: ['Total mass', 'kg', rail ? 450000 : 1600, 0.1, 1e8],
      ...specific,
      grade: ['Grade', '%', 1, -50, 50],
      power: ['Drive power', 'kW', rail ? 4500 : 120, 0.01, 1e6],
      traction: ['Tractive effort limit', 'kN', rail ? 260 : 7, 0.001, 1e5],
      eta,
    },
    solve(v) {
      const angle = Math.atan(v.grade / 100);
      const slope = v.mass * g * Math.sin(angle);
      const speed = v.speed / 3.6;
      const base = rail ? v.A : v.mass * g * Math.cos(angle) * v.Crr;
      const drag = (u: number) =>
        rail
          ? v.C * u * u
          : 0.5 *
            v.density *
            v.area *
            v.Cd *
            (u + v.wind) *
            Math.abs(u + v.wind);
      const resistance = (u: number) =>
        base + (rail ? v.B * u : 0) + slope + drag(u);
      const drive = (u: number) =>
        Math.min(v.traction * 1000, (v.power * 10 * v.eta) / Math.max(1e-6, u));
      const net = (u: number) => drive(u) - resistance(u);
      return {
        metrics: {
          [rail ? 'Quadratic resistance · N' : 'Drag · N']: drag(speed),
          'Grade resistance · N': slope,
          'Total resistance · N': resistance(speed),
          'Wheel demand · kW': (resistance(speed) * speed) / 1000,
          'Force reserve · N': net(speed),
          'Acceleration · m/s²': net(speed) / v.mass,
        },
        plot: line(
          'Speed · km/h',
          'Force reserve · N',
          Math.max(v.speed * 1.6, 30),
          (x) => net(x / 3.6),
        ),
      };
    },
  });
}
export const studies = {
  road: transport(false),
  rail: transport(true),
  aero: study({
    title: 'Aerodynamics',
    source: flow,
    description:
      'Steady force estimates using supplied coefficients and reference areas. Negative lift represents downforce. Coefficients vary with attitude, flow regime and geometry.',
    fields: {
      speed: ['Airspeed', 'm/s', 25, 0, 200],
      density,
      area: ['Drag area reference', 'm²', 1.7, 0.00001, 10000],
      Cd: ['Drag coefficient', '', 0.78, 0, 5],
      liftArea: ['Lift area reference', 'm²', 1.7, 0.00001, 10000],
      Cl: ['Lift coefficient', '', -2, -8, 8],
      length: ['Reference length', 'm', 4.8, 0.001, 200],
      mu: ['Dynamic viscosity', 'µPa·s', 18.1, 0.01, 500],
    },
    solve(v) {
      const q = 0.5 * v.density * v.speed ** 2,
        D = q * v.Cd * v.area;
      return {
        metrics: {
          'Dynamic pressure · Pa': q,
          'Drag · N': D,
          'Lift · N': q * v.Cl * v.liftArea,
          'Drag power · kW': (D * v.speed) / 1000,
          Reynolds: (v.density * v.speed * v.length * 1e6) / v.mu,
        },
        plot: line(
          'Airspeed · m/s',
          'Drag · N',
          Math.max(v.speed * 1.5, 20),
          (u) => 0.5 * v.density * u * u * v.Cd * v.area,
        ),
      };
    },
  }),
  beam: study({
    title: 'Simply supported beam',
    source: beam,
    description:
      'Linear elastic rectangular section with a central point load and uniform line load. Include self-weight in the line load. Small deflections, no shear deformation or code factors.',
    fields: {
      ...section,
      P: ['Centre load', 'kN', 12, 0, 1e6],
      w: ['Line load', 'kN/m', 3, 0, 1e6],
    },
    solve({ span, width: b, depth: h, E, P, w }) {
      const L = span * 1000,
        EI = (E * 1000 * b * h ** 3) / 12,
        F = P * 1000,
        M = (F * L) / 4 + (w * L * L) / 8;
      const plot = line('Position · m', 'Deflection · mm', span, (x) => {
        const a = Math.min(x, span - x) * 1000;
        return (
          (F * a * (3 * L ** 2 - 4 * a * a)) / (48 * EI) +
          (w * a * (L ** 3 - 2 * L * a * a + a ** 3)) / (24 * EI)
        );
      });
      const mid = plot.points[40][1];
      return {
        metrics: {
          'Each reaction · kN': (F + w * L) / 2000,
          'Peak moment · kN·m': M / 1e6,
          'Peak bending · MPa': (6 * M) / (b * h * h),
          'Midspan deflection · mm': mid,
        },
        plot,
        notes:
          L / h < 10 || mid > L / 20
            ? 'Short span or large deflection. Check the limits of beam theory.'
            : undefined,
      };
    },
  }),
  column: study({
    title: 'Column buckling',
    source: 'https://www.princeton.edu/~humcomp/sophlab/m%26mgl_18.htm',
    description:
      'Euler elastic buckling about the weak axis. Ideal straight column, centric loading and user-supplied effective length factor. Material yielding, imperfections and local buckling omitted.',
    fields: {
      ...section,
      K: ['Effective length factor', '', 1, 0.1, 5],
      P: ['Axial load', 'kN', 120, 0, 1e7],
    },
    solve({ span, width: b, depth: h, E, K, P }) {
      const I = (Math.max(b, h) * Math.min(b, h) ** 3) / 12;
      const capacity = (l: number) =>
        (Math.PI ** 2 * E * I) / (1000 * l * K) ** 2;
      return {
        metrics: {
          'Elastic critical load · kN': capacity(span),
          'Applied stress · MPa': (P * 1000) / (b * h),
          Slenderness: (span * K * 1000) / Math.sqrt(I / (b * h)),
          'Applied / critical': P / capacity(span),
        },
        plot: line(
          'Load · kN',
          'Axial shortening · mm',
          Math.max(1, P * 1.5),
          (q) => (q * span * 1000) / (b * h * E),
        ),
      };
    },
  }),
  feeder: study({
    title: 'Three-phase feeder',
    source:
      'https://www.ocw.mit.edu/courses/6-061-introduction-to-electric-power-systems-spring-2011/6_061_s11_textbook.pdf',
    description:
      'Balanced sinusoidal receiving load at a lagging power factor. Per-phase series impedance and phasor voltage. No harmonics, faults, transients or protection coordination.',
    fields: {
      voltage: ['Line voltage at load', 'V', 400, 1, 1e6],
      power: ['Real load', 'kW', 80, 0, 1e7],
      pf: ['Power factor', '', 0.9, 0.01, 1],
      R: ['Phase resistance', 'Ω', 0.05, 0, 1e5],
      X: ['Phase reactance', 'Ω', 0.03, 0, 1e5],
    },
    solve({ voltage: V, power: P, pf, R, X }) {
      const I = (P * 1000) / (Math.sqrt(3) * V * pf),
        lag = Math.sqrt(1 - pf * pf);
      const loss = (3 * I * I * R) / 1000;
      const send =
        Math.sqrt(3) *
        Math.hypot(
          V / Math.sqrt(3) + I * (R * pf + X * lag),
          I * (X * pf - R * lag),
        );
      return {
        metrics: {
          'Line current · A': I,
          'Apparent power · kVA': P / pf,
          'Reactive power · kvar': (P * lag) / pf,
          'Copper loss · kW': loss,
          'Source voltage · V': send,
          'Voltage change · %': 100 * (send / V - 1),
        },
        plot: line(
          'Current · A',
          'Copper loss · kW',
          Math.max(1, I * 1.5),
          (i) => (3 * i * i * R) / 1000,
        ),
      };
    },
  }),
  hydro: study({
    title: 'Hydropower',
    source:
      'https://www1.eere.energy.gov/water/pdfs/doewater-10107-vol.1-pt1.pdf',
    description:
      'Water at 1,000 kg/m³. Steady turbine and generator efficiency with head loss proportional to squared flow. Excludes surge, cavitation and discharge constraints.',
    fields: {
      head: ['Gross head', 'm', 40, 0.1, 3000],
      flow: ['Flow', 'm³/s', 12, 0.001, 1e5],
      loss: ['Head loss at flow', 'm', 3, 0, 3000],
      eta,
      hours,
    },
    solve({ head, flow, loss, eta, hours }) {
      const output = (q: number) =>
        (g * q * Math.max(0, head - loss * (q / flow) ** 2) * eta) / 100;
      return {
        metrics: {
          'Net head · m': head - loss,
          'Output · kW': output(flow),
          'Generated · MWh': (output(flow) * hours) / 1000,
        },
        plot: line('Discharge · m³/s', 'Output · kW', 1.4 * flow, output),
        notes:
          loss >= head ? 'No available pressure head at this flow.' : undefined,
      };
    },
  }),
  thermal: study({
    title: 'Thermal plant',
    source: 'https://www.eia.gov/Tools/faqs/faq.php?id=107&t=7',
    description:
      'Steady energy balance. Gross electrical efficiency and constant auxiliary load. Use the same heating-value basis throughout. No transient or grid stability model.',
    fields: {
      input: ['Fuel heat rate', 'MW thermal', 500, 0.01, 1e6],
      eta: ['Gross efficiency', '%', 40, 0.1, 100],
      aux: ['Auxiliary demand', 'MW', 12, 0, 1e5],
      hours,
    },
    solve({ input, eta, aux, hours }) {
      const gross = (input * eta) / 100,
        net = gross - aux;
      return {
        metrics: {
          'Gross · MW': gross,
          'Net export · MW': net,
          'Rejected heat · MW': input - gross,
          'Net efficiency · %': (100 * net) / input,
          ...(net > 0
            ? { 'Net heat rate · kJ/kWh': (3600 * input) / net }
            : {}),
          'Net energy · MWh': net * hours,
        },
        plot: line(
          'Heat input · MW',
          'Net export · MW',
          input * 1.1,
          (x) => (x * eta) / 100 - aux,
        ),
        notes:
          net <= 0 ? 'Auxiliaries consume all available output.' : undefined,
      };
    },
  }),
  solar: study({
    title: 'Solar and storage',
    source: 'https://www.nrel.gov/docs/fy14osti/62641.pdf',
    description:
      'Illustrative clear day with sinusoidal irradiance, constant cell temperature and demand. Inverter clipping plus AC-coupled storage. No weather file, shading or export limit.',
    fields: {
      dc: ['Array DC rating', 'kW', 500, 0.01, 1e7],
      ac: ['Inverter limit', 'kW', 400, 0.01, 1e7],
      peak: ['Peak irradiance', 'W/m²', 920, 0, 1500],
      day: ['Daylight', 'h', 12, 0.1, 24],
      temp: ['Cell temperature', '°C', 45, -50, 120],
      gamma: ['Power coefficient', '%/°C', -0.4, -0.8, 0],
      eta: ['AC conversion', '%', 96, 0.1, 100],
      size: ['Usable storage', 'kWh', 800, 0, 1e8],
      rate: ['Storage limit', 'kW', 150, 0, 1e7],
      demand: ['Constant load', 'kW', 128, 0, 1e7],
      roundtrip: ['Round trip', '%', 90, 1, 100],
    },
    solve(v) {
      const points: [number, number][] = [];
      const eff = Math.sqrt(v.roundtrip / 100),
        dt = 1 / 12;
      let soc = v.size * 0.5,
        bought = 0,
        sold = 0,
        production = 0,
        clipped = 0;
      for (let i = 0; i < 288; i++) {
        const t = (i + 0.5) * dt;
        const ir =
          Math.abs(t - 12) < v.day / 2
            ? Math.cos(((t - 12) * Math.PI) / v.day) * v.peak
            : 0;
        const potential =
          ((v.dc * ir) / 1000) *
          (1 + v.gamma * 0.01 * (v.temp - 25)) *
          v.eta *
          0.01;
        const pv = Math.min(v.ac, potential);
        production += pv * dt;
        clipped += (potential - pv) * dt;
        const spare = pv - v.demand;
        const flow =
          spare >= 0
            ? Math.min(spare, v.rate, (v.size - soc) / (dt * eff))
            : -Math.min(-spare, v.rate, (soc * eff) / dt);
        soc = Math.max(
          0,
          Math.min(v.size, soc + flow * dt * (flow > 0 ? eff : 1 / eff)),
        );
        const grid = spare - flow;
        sold += Math.max(0, grid) * dt;
        bought += Math.max(0, -grid) * dt;
        points.push([t, grid]);
      }
      return {
        metrics: {
          'Generation · kWh': production,
          'Clipped · kWh': clipped,
          'Imports · kWh': bought,
          'Exports · kWh': sold,
          'Final storage · kWh': soc,
        },
        plot: { x: 'Hour of day', y: 'Grid export · kW', points },
        notes: 'Starts half full. Negative grid export means imports.',
      };
    },
  }),
};
export type StudyKind = keyof typeof studies;
export type Study = { kind: StudyKind; inputs: Record<string, number> };
export function evaluate(st: Study) {
  if (!Object.hasOwn(studies, st.kind)) throw Error('Unknown study.');
  const method = studies[st.kind];
  const v: Record<string, number> = {};
  for (const k of Object.keys(st.inputs))
    if (!Object.hasOwn(method.fields, k)) throw Error('Unknown field ' + k);
  for (const [k, [label, , base, min, max]] of Object.entries(method.fields)) {
    const n = st.inputs[k] ?? base;
    if (!Number.isFinite(n) || n < min || n > max)
      throw Error(label + ' must be between ' + min + ' and ' + max + '.');
    v[k] = n;
  }
  return { inputs: v, ...method.solve(v) };
}
