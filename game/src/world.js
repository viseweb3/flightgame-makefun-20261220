// world.js — the Emberline canyon country: a deterministic desert heightfield
// (dunes, flat-top mesas, a river gorge), the depot airstrip, and tonight's
// mail route of stone arches and drop pads. Pure data + maths, no rendering.

export const WORLD = {
  half: 3200,          // playable square is [-half, half] on x and z, metres
  waterY: 6,           // river surface height in the gorge
  depot: { x: 0, z: -2050, heading: 0, length: 620, width: 34 },
};

// ---- deterministic value noise -------------------------------------------
function hash2(ix, iz) {
  let h = (ix * 374761393 + iz * 668265263) | 0;
  h = (h ^ (h >> 13)) | 0;
  h = Math.imul(h, 1274126177);
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}
function smooth(t) { return t * t * (3 - 2 * t); }
function noise2(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const a = hash2(ix, iz), b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  const u = smooth(fx), v = smooth(fz);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, z, octaves) {
  let sum = 0, amp = 0.55, freq = 1, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise2(x * freq, z * freq);
    norm += amp; amp *= 0.5; freq *= 2.13;
  }
  return sum / norm; // 0..1
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
function smoothstep(a, b, v) {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

// The river snakes north through the gorge; its centreline x for a given z.
export function riverX(z) {
  return Math.sin(z * 0.00062) * 620 + Math.sin(z * 0.0017 + 1.3) * 190;
}

// Terrain height in metres. Mesas are noise plateaus with steep skirts, the
// gorge is carved along the river, the depot bench is flattened for the strip,
// and rim mountains close the world at the edges.
export function terrainHeight(x, z) {
  // rolling dune field
  let h = 20 + fbm(x * 0.00045 + 7.3, z * 0.00045 - 2.1, 3) * 48;
  h += fbm(x * 0.0035, z * 0.0035, 2) * 7;

  // flat-top mesas: quantise a broad noise field into benches
  const m = fbm(x * 0.00034 - 4.7, z * 0.00034 + 9.2, 2);
  const mesa = smoothstep(0.595, 0.675, m) * 128 + smoothstep(0.755, 0.83, m) * 96;
  h += mesa;

  // river gorge: carve down toward the water near the centreline
  const dRiver = Math.abs(x - riverX(z));
  const gorge = 1 - smoothstep(52, 255, dRiver);
  h = lerp(h, WORLD.waterY - 4 + fbm(x * 0.01, z * 0.01, 1) * 3, gorge * gorge * 0.96);

  // depot bench: a level shelf for the strip and its buildings
  const dx = Math.abs(x - WORLD.depot.x), dz = Math.abs(z - WORLD.depot.z);
  const bench = (1 - smoothstep(150, 420, dx)) * (1 - smoothstep(430, 780, dz));
  h = lerp(h, 58, bench);

  // rim mountains at the world edge
  const edge = Math.max(Math.abs(x), Math.abs(z));
  h += smoothstep(2680, 3380, edge) * (300 + fbm(x * 0.001 + 3, z * 0.001, 2) * 230);
  return h;
}

// Is (x,z) on the depot runway surface (within the strip, near bench height)?
export function onRunway(x, z) {
  return Math.abs(x - WORLD.depot.x) < WORLD.depot.width / 2 + 6 &&
         Math.abs(z - WORLD.depot.z) < WORLD.depot.length / 2 + 10;
}
export const RUNWAY_Y = 58;

// ---- tonight's mail route -------------------------------------------------
// A leg is either an arch to thread (fly through the ring of lanterns) or a
// drop pad (release a mail parcel so it lands inside the lit circle).
// heading = the direction of travel the arch faces, radians, 0 = north (+z).
export const ROUTE = [
  { kind: 'arch', name: 'First Arch',      x: -60,   z: -1250, y: 205, r: 34, heading: 0.0 },
  { kind: 'drop', name: 'Saguaro Flats',   x: -980,  z: -820,  r: 46 },
  { kind: 'arch', name: 'River Gate',      x: 240,   z: -260,  y: 150, r: 30, heading: 0.55 },
  { kind: 'arch', name: 'Mesa Window',     x: 1180,  z: 240,   y: 330, r: 30, heading: 1.15 },
  { kind: 'drop', name: 'Coyote Wells',    x: 1560,  z: 1080,  r: 42 },
  { kind: 'arch', name: 'The Chimneys',    x: 420,   z: 1560,  y: 300, r: 28, heading: -1.25 },
  { kind: 'drop', name: 'Lantern Hollow',  x: -760,  z: 1380,  r: 40 },
  { kind: 'arch', name: 'Homeward Arch',   x: -420,  z: -1620, y: 215, r: 34, heading: 2.75 },
];
for (const leg of ROUTE) {
  if (leg.kind === 'drop') leg.y = terrainHeight(leg.x, leg.z);
}

// ---- scenery scatter (deterministic, seeded by position hash) ------------
function scatter(count, seed, place) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const x = (hash2(seed + i * 3, seed * 7 + i) * 2 - 1) * 2950;
    const z = (hash2(seed * 13 + i, seed + i * 5) * 2 - 1) * 2950;
    const item = place(x, z, i);
    if (item) out.push(item);
  }
  return out;
}

// Saguaro cacti on the flats, kept out of the gorge and off the strip.
export const CACTI = scatter(720, 11, (x, z, i) => {
  const y = terrainHeight(x, z);
  if (y < 34 || y > 190 || onRunway(x, z) || Math.abs(x - riverX(z)) < 150) return null;
  return { x, y, z, s: 0.75 + hash2(i, 99) * 0.8, arms: hash2(i, 7) > 0.35 };
});
// Weathered boulders, denser on mesa skirts.
export const ROCKS = scatter(520, 23, (x, z, i) => {
  const y = terrainHeight(x, z);
  if (y < 16 || onRunway(x, z)) return null;
  return { x, y, z, s: 2.5 + hash2(i, 31) * 7, rot: hash2(i, 17) * Math.PI };
});
// Pinyon pines up on the high benches.
export const PINES = scatter(460, 37, (x, z, i) => {
  const y = terrainHeight(x, z);
  if (y < 185 || y > 430) return null;
  return { x, y, z, s: 0.8 + hash2(i, 41) * 0.9 };
});
// Drifting dusk clouds.
export const CLOUDS = scatter(46, 53, (x, z, i) => ({
  x, z, y: 560 + hash2(i, 61) * 260, s: 130 + hash2(i, 67) * 230,
  drift: 2.5 + hash2(i, 71) * 3.5,
}));

// Depot buildings beside the strip: hangar, office, fuel shed, water tower,
// windmill, and a row of lantern posts. Boxes are drawn by the renderer.
export const BUILDINGS = [
  { x: -95, z: -2180, w: 54, d: 38, h: 17, roof: 'gable', wall: '#8a5a3b', top: '#5d3a26', label: 'HANGAR' },
  { x: -88, z: -2055, w: 30, d: 24, h: 12, roof: 'gable', wall: '#a06a42', top: '#6e452a', label: 'MAIL OFFICE' },
  { x: 82,  z: -1960, w: 26, d: 20, h: 10, roof: 'flat',  wall: '#7c4f33', top: '#4e3120', label: 'FUEL' },
  { x: 96,  z: -2140, w: 22, d: 22, h: 11, roof: 'gable', wall: '#96633d', top: '#633f27', label: 'BUNKHOUSE' },
  { x: -70, z: -1905, w: 18, d: 16, h: 9,  roof: 'flat',  wall: '#86562f', top: '#54341e', label: '' },
];
for (const b of BUILDINGS) b.y = terrainHeight(b.x, b.z);
export const WATER_TOWER = { x: 120, z: -2240, y: terrainHeight(120, -2240), h: 46 };
export const WINDMILL = { x: -130, z: -1985, y: terrainHeight(-130, -1985), h: 34 };
export const WINDSOCK = { x: 44, z: -2320, y: RUNWAY_Y, h: 13 };

// A tiny settlement at Coyote Wells so the drop pad reads as inhabited.
export const HAMLET = [];
for (let i = 0; i < 9; i++) {
  const x = 1560 + (hash2(i, 101) - 0.5) * 330;
  const z = 1080 + (hash2(i, 103) - 0.5) * 300;
  if (Math.hypot(x - 1560, z - 1080) < 85) continue;
  HAMLET.push({ x, z, y: terrainHeight(x, z), w: 16 + hash2(i, 107) * 14,
                d: 14 + hash2(i, 109) * 12, h: 8 + hash2(i, 113) * 6,
                roof: i % 2 ? 'gable' : 'flat', wall: '#8f5f3a', top: '#5b3a24', label: '' });
}

export { clamp, lerp, smoothstep };
