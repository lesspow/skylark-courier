// world.js — the Shattered Coast: a seeded island heightfield, its airfield,
// harbour town, lighthouse and the ring courses the courier flies.
// Everything is analytic: terrainHeight(x, z) is the single source of truth
// for the mesh, the collision, the sea foam and the minimap.

export const WORLD = {
  size: 8400,            // metres across the playable square
  seaLevel: 0,
  airfield: { x: -620, z: 1560, elev: 7, headingDeg: 90 },
  runway: { length: 940, width: 46, thresholdX: -1090, endX: -150, z: 1560, elev: 7 },
  town: { x: 260, z: 1660 },
  lighthouse: { x: 1660, z: 980 },
  peak: { x: -1500, z: -980, height: 560 },
};

function hash2(ix, iz) {
  let h = (ix * 374761393 + iz * 668265263) | 0;
  h = (h ^ (h >> 13)) | 0;
  h = Math.imul(h, 1274126177);
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}

function valueNoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

function fbm(x, z, octaves) {
  let sum = 0, amp = 0.5, freq = 1, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise(x * freq, z * freq);
    norm += amp; amp *= 0.52; freq *= 2.13;
  }
  return sum / norm;
}

function ridged(x, z) {
  const n = fbm(x, z, 4);
  return 1 - Math.abs(2 * n - 1);
}

function gauss(x, z, cx, cz, sigma) {
  const dx = x - cx, dz = z - cz;
  return Math.exp(-(dx * dx + dz * dz) / (2 * sigma * sigma));
}

function smoothstep(a, b, t) {
  const s = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return s * s * (3 - 2 * s);
}

// The canyon: a winding river gorge cut through the central ridge, running
// north from the harbour. Its centre line is a sine meander in x.
export function canyonCentreX(z) {
  return 620 + 330 * Math.sin(z * 0.0016 + 0.7) + 120 * Math.sin(z * 0.0041);
}

function rawHeight(x, z) {
  const d = Math.hypot(x * 0.92, z * 1.04);
  const island = smoothstep(3300, 1500, d);                 // 1 inland, 0 at sea
  let h = -26 + island * 60;
  h += gauss(x, z, WORLD.peak.x, WORLD.peak.z, 950) * WORLD.peak.height;
  h += gauss(x, z, -300, -1500, 800) * 360;                  // northern ridge
  h += gauss(x, z, 1250, -650, 720) * 320;                   // eastern highlands
  h += gauss(x, z, -1900, 350, 700) * 300;                   // western shoulder
  h += gauss(x, z, 1750, 1150, 520) * 150;                   // lighthouse point
  const hills = ridged(x * 0.00042 + 7.3, z * 0.00042 - 2.1);
  h += island * Math.pow(hills, 2.2) * 245;
  h += island * (fbm(x * 0.0021, z * 0.0021, 4) - 0.5) * 90;
  // Carve the canyon where the ridge is high enough to hold it.
  const cz = smoothstep(1750, 900, z) * smoothstep(-2300, -1500, z);
  const off = Math.abs(x - canyonCentreX(z));
  const carve = cz * smoothstep(300, 90, off);
  h = h * (1 - carve * 0.92) + (26 + 40 * smoothstep(1600, -1800, z)) * carve;
  // Southern coastal shelf: gentle ground for the airfield and town.
  const shelf = smoothstep(700, 1350, z) * smoothstep(2400, 1700, Math.abs(x + 200));
  h = h * (1 - shelf * 0.88) + (10 + fbm(x * 0.001, z * 0.001, 3) * 26) * shelf * 0.88;
  return h;
}

// Flattened pads: runway strip and town terrace blend into the raw island.
export function terrainHeight(x, z) {
  let h = rawHeight(x, z);
  const r = WORLD.runway;
  const dxr = Math.max(r.thresholdX - 130 - x, 0, x - (r.endX + 130));
  const dzr = Math.abs(z - r.z) - 95;
  const padD = Math.hypot(Math.max(dxr, 0), Math.max(dzr, 0));
  const pad = smoothstep(340, 40, padD);
  h = h * (1 - pad) + r.elev * pad;
  const townD = Math.hypot(x - WORLD.town.x, z - WORLD.town.z);
  const townPad = smoothstep(560, 240, townD);
  h = h * (1 - townPad * 0.92) + 13 * townPad * 0.92;
  const lhD = Math.hypot(x - WORLD.lighthouse.x, z - WORLD.lighthouse.z);
  const lhPad = smoothstep(300, 90, lhD);
  h = h * (1 - lhPad) + 34 * lhPad;
  return h;
}

export function terrainSlope(x, z) {
  const e = 14;
  const dx = terrainHeight(x + e, z) - terrainHeight(x - e, z);
  const dz = terrainHeight(x, z + e) - terrainHeight(x, z - e);
  return Math.hypot(dx, dz) / (2 * e);
}

export function onRunway(x, z) {
  const r = WORLD.runway;
  return x >= r.thresholdX - 10 && x <= r.endX + 10 && Math.abs(z - r.z) <= r.width / 2 + 4;
}

export function runwayCentrelineOffset(z) {
  return z - WORLD.runway.z;
}

// Deterministic scatter (trees, houses) from a small LCG so every pilot
// and every screenshot sees the same coast.
export function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function scatterTrees(count, seed) {
  const rng = makeRng(seed);
  const trees = [];
  let guard = count * 30;
  while (trees.length < count && guard-- > 0) {
    const x = (rng() - 0.5) * 6400, z = (rng() - 0.5) * 6400;
    const h = terrainHeight(x, z);
    if (h < 9 || h > 330) continue;
    if (terrainSlope(x, z) > 0.85) continue;
    if (Math.abs(z - WORLD.runway.z) < 190 && x > -1400 && x < 100) continue;
    if (Math.hypot(x - WORLD.town.x, z - WORLD.town.z) < 330) continue;
    trees.push({ x, z, h, s: 0.75 + rng() * 0.9, tone: rng() });
  }
  return trees;
}

export function scatterTown(seed) {
  const rng = makeRng(seed);
  const houses = [];
  for (let row = 0; row < 7; row++) {
    for (let col = 0; col < 11; col++) {
      if (rng() < 0.22) continue;
      const x = WORLD.town.x - 330 + col * 66 + (rng() - 0.5) * 22;
      const z = WORLD.town.z - 210 + row * 68 + (rng() - 0.5) * 22;
      const h = terrainHeight(x, z);
      if (h < 4) continue;
      houses.push({
        x, z, h,
        w: 26 + rng() * 20, d: 24 + rng() * 18,
        tall: 13 + rng() * (row === 3 ? 34 : 17),
        rot: (rng() - 0.5) * 0.24, tone: rng(),
      });
    }
  }
  return houses;
}

// Ring courses. Each ring: centre, radius, and the heading the course
// expects through it (for the HUD arrow and the pass test).
function ring(x, y, z, r, headingDeg) {
  return { x, y, z, r, heading: headingDeg * Math.PI / 180, passed: false, missed: false };
}

export const COURSES = {
  ringRunner: [
    ring(560, 195, 1560, 60, 90),
    ring(1350, 265, 1180, 58, 55),
    ring(1720, 380, 420, 58, 10),
    ring(1180, 545, -420, 56, 320),
    ring(240, 545, -900, 56, 285),
    ring(-780, 800, -620, 56, 250),
    ring(-1900, 720, 500, 58, 205),
    ring(-1500, 470, 1150, 60, 155),
  ],
  canyonCourier: [
    ring(980, 150, 1250, 54, 350),
    ring(canyonCentreX(820), 120, 820, 36, 0),
    ring(canyonCentreX(320), 130, 320, 34, 355),
    ring(canyonCentreX(-220), 150, -220, 34, 5),
    ring(canyonCentreX(-760), 180, -760, 36, 350),
    ring(canyonCentreX(-1300), 230, -1300, 40, 0),
    ring(150, 420, -1750, 60, 290),
    ring(-700, 800, -1400, 60, 245),
  ],
  nightMail: [
    ring(420, 260, 1400, 62, 80),
    ring(1250, 320, 760, 60, 40),
    ring(1700, 430, -60, 60, 350),
    ring(900, 600, -820, 60, 300),
    ring(-80, 570, -420, 62, 255),
    ring(-1050, 540, 520, 64, 195),
  ],
};

export function freshCourse(name) {
  return COURSES[name].map((r) => ({ ...r, passed: false, missed: false }));
}
