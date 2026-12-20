// render.js — a hand-rolled 3D renderer on Canvas 2D: dusk sky, low-poly
// canyon terrain with strata shading, the mail arches and drop pads, depot
// buildings, the Emberline mailplane in chase view, and a lit-instrument
// cockpit. Everything is projected from the same camera basis.

import {
  WORLD, ROUTE, CACTI, ROCKS, PINES, CLOUDS, BUILDINGS, HAMLET,
  WATER_TOWER, WINDMILL, WINDSOCK, terrainHeight, riverX, clamp, lerp,
} from './world.js';

const TAU = Math.PI * 2;

// Camera basis from yaw/pitch/roll. Forward is +z at yaw 0 (north).
export function basis(yaw, pitch, roll) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const f = { x: sy * cp, y: sp, z: cy * cp };
  const r0 = { x: cy, y: 0, z: -sy };
  const u0 = { x: f.y * r0.z - f.z * r0.y, y: f.z * r0.x - f.x * r0.z, z: f.x * r0.y - f.y * r0.x };
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const r = { x: r0.x * cr - u0.x * sr, y: r0.y * cr - u0.y * sr, z: r0.z * cr - u0.z * sr };
  const u = { x: u0.x * cr + r0.x * sr, y: u0.y * cr + r0.y * sr, z: u0.z * cr + r0.z * sr };
  return { f, r, u };
}

class Projector {
  constructor(g) {
    this.g = g;
    this.b = basis(g.cam.yaw, g.cam.pitch, g.cam.roll);
    this.cx = g.W / 2; this.cy = g.H / 2;
    this.focal = g.H * 0.98;
  }
  // Returns {x, y, z(depth), s(px per metre)} or null when behind the camera.
  point(x, y, z) {
    const dx = x - this.g.cam.x, dy = y - this.g.cam.y, dz = z - this.g.cam.z;
    const depth = dx * this.b.f.x + dy * this.b.f.y + dz * this.b.f.z;
    if (depth < 2.2) return null;
    const rx = dx * this.b.r.x + dy * this.b.r.y + dz * this.b.r.z;
    const uy = dx * this.b.u.x + dy * this.b.u.y + dz * this.b.u.z;
    const s = this.focal / depth;
    return { x: this.cx + rx * s, y: this.cy - uy * s, z: depth, s };
  }
  dist(x, y, z) {
    return Math.hypot(x - this.g.cam.x, y - this.g.cam.y, z - this.g.cam.z);
  }
}

function poly(ctx, pts, fill, stroke) {
  if (pts.some(p => !p)) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
}

// Mix two [r,g,b] colours; returns a css rgb() string.
function mix(a, b, t) {
  return `rgb(${(a[0] + (b[0] - a[0]) * t) | 0},${(a[1] + (b[1] - a[1]) * t) | 0},${(a[2] + (b[2] - a[2]) * t) | 0})`;
}
const FOG = [216, 130, 106];       // dusk haze on the horizon
const fogT = d => clamp((d - 750) / 3200, 0, 0.80);

// ---- sky ------------------------------------------------------------------
function drawSky(ctx, g, pr) {
  const { W, H } = g;
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  const dark = clamp(1 - g.sunset / 360, 0, 1);      // deepens as night falls
  grad.addColorStop(0, mix([38, 44, 92], [10, 14, 44], dark));
  grad.addColorStop(0.42, mix([96, 78, 128], [40, 36, 84], dark));
  grad.addColorStop(0.68, mix([214, 116, 84], [120, 62, 72], dark));
  grad.addColorStop(0.86, mix([250, 178, 102], [196, 108, 74], dark));
  grad.addColorStop(1, mix([252, 205, 140], [220, 140, 92], dark));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // early stars in the indigo band
  ctx.fillStyle = 'rgba(255,244,214,0.85)';
  for (let i = 0; i < 130; i++) {
    const sx = ((i * 733) % 1280) / 1280 * W;
    const sy = ((i * 389) % 300) / 300 * H * 0.34;
    const tw = 0.35 + 0.65 * Math.abs(Math.sin(g.time * 0.7 + i * 1.7));
    ctx.globalAlpha = (0.25 + dark * 0.75) * tw * (1 - sy / (H * 0.4));
    ctx.fillRect(sx, sy, i % 7 === 0 ? 2.2 : 1.3, i % 7 === 0 ? 2.2 : 1.3);
  }
  ctx.globalAlpha = 1;

  // the low sun, west-northwest, with a warm halo
  const sun = pr.point(g.cam.x - 5200, g.cam.y + 430 - dark * 260, g.cam.z + 2600);
  if (sun) {
    const halo = ctx.createRadialGradient(sun.x, sun.y, 4, sun.x, sun.y, H * 0.55);
    halo.addColorStop(0, 'rgba(255,214,140,0.95)');
    halo.addColorStop(0.12, 'rgba(255,178,102,0.55)');
    halo.addColorStop(1, 'rgba(255,150,90,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, W, H);
    ctx.beginPath();
    ctx.arc(sun.x, sun.y, H * 0.045, 0, TAU);
    ctx.fillStyle = '#ffe9bb';
    ctx.fill();
  }

  // drifting dusk clouds: stacked soft ellipses, lit from below
  const clouds = [];
  for (const c of CLOUDS) {
    const x = c.x + ((g.time * c.drift) % 6400) - 0;
    const p = pr.point(x > 3200 ? x - 6400 : x, c.y, c.z);
    if (p && p.z < 5200) clouds.push({ p, s: c.s });
  }
  clouds.sort((a, b) => b.p.z - a.p.z);
  for (const { p, s } of clouds) {
    const w = s * p.s, h = w * 0.16;
    if (w < 26) continue;
    for (let i = 0; i < 3; i++) {
      const ox = (i - 1) * w * 0.3, oy = Math.sin(i * 2.4) * h * 0.4;
      const cg = ctx.createRadialGradient(p.x + ox, p.y + oy, 2, p.x + ox, p.y + oy, w * 0.34);
      cg.addColorStop(0, 'rgba(255,196,150,0.36)');
      cg.addColorStop(0.55, 'rgba(196,124,128,0.24)');
      cg.addColorStop(1, 'rgba(150,100,130,0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.ellipse(p.x + ox, p.y + oy, w * 0.34, h * (0.8 + (i % 3) * 0.22), 0, 0, TAU);
      ctx.fill();
    }
  }
}

// ---- terrain ---------------------------------------------------------------
const STRATA = [
  [232, 178, 112], [210, 124, 78], [186, 88, 60], [162, 66, 54],
  [138, 54, 50], [114, 48, 48], [96, 52, 56],
];
function terrainColour(x, z, h, slopeX, slopeZ) {
  let c;
  if (h < WORLD.waterY + 2.5 && Math.abs(x - riverX(z)) < 36) {
    c = [46, 128, 128];                                   // river water
  } else if (h < 30) {
    c = [214, 162, 108];                                  // gorge sand
  } else {
    const bandF = Math.abs(h / 34) % STRATA.length;
    const band = Math.floor(bandF), bandT = bandF - band;
    const cA = STRATA[band], cB = STRATA[(band + 1) % STRATA.length];
    c = [lerp(cA[0], cB[0], bandT), lerp(cA[1], cB[1], bandT), lerp(cA[2], cB[2], bandT)];
    if (h > 250) {                                        // pinyon-dark mesa tops
      const t = clamp((h - 250) / 160, 0, 0.55);
      c = [lerp(c[0], 74, t), lerp(c[1], 92, t), lerp(c[2], 62, t)];
    }
    // scrub patches on the flats
    const scrub = Math.sin(x * 0.021 + Math.sin(z * 0.017) * 3) * Math.sin(z * 0.019);
    if (h < 130 && scrub > 0.55) {
      const t = (scrub - 0.55) * 0.8;
      c = [lerp(c[0], 116, t), lerp(c[1], 118, t), lerp(c[2], 66, t)];
    }
  }
  // sun from the west: west-facing slopes glow, east faces fall to plum shade
  const jitter = 0.985 + 0.03 * Math.abs(Math.sin(x * 12.9898 + z * 78.233));
  const shade = clamp((1 + slopeX * 1.15 - Math.abs(slopeZ) * 0.35) * jitter, 0.5, 1.26);
  return [clamp(c[0] * shade, 0, 255), clamp(c[1] * shade, 0, 255), clamp(c[2] * shade, 0, 255)];
}

function drawTerrainGrid(ctx, g, pr, step, extent) {
  const cx = Math.round(g.cam.x / step) * step;
  const cz = Math.round(g.cam.z / step) * step;
  const n = Math.ceil(extent / step);
  const size = 2 * n + 1;
  const heights = new Float32Array(size * size);
  for (let iz = 0; iz < size; iz++) {
    for (let ix = 0; ix < size; ix++) {
      heights[iz * size + ix] = terrainHeight(cx + (ix - n) * step, cz + (iz - n) * step);
    }
  }
  const quads = [];
  for (let iz = 0; iz < size - 1; iz++) {
    for (let ix = 0; ix < size - 1; ix++) {
      const x0 = cx + (ix - n) * step, z0 = cz + (iz - n) * step;
      const x1 = x0 + step, z1 = z0 + step;
      const h00 = heights[iz * size + ix], h10 = heights[iz * size + ix + 1];
      const h01 = heights[(iz + 1) * size + ix], h11 = heights[(iz + 1) * size + ix + 1];
      const mx = x0 + step / 2, mz = z0 + step / 2;
      const mh = (h00 + h10 + h01 + h11) / 4;
      const d = pr.dist(mx, mh, mz);
      if (d > extent + step * 1.6) continue;
      const p00 = pr.point(x0, h00, z0), p10 = pr.point(x1, h10, z0);
      const p11 = pr.point(x1, h11, z1), p01 = pr.point(x0, h01, z1);
      if (!p00 && !p10 && !p11 && !p01) continue;
      const pts = [p00, p10, p11, p01].filter(Boolean);
      if (pts.length < 3) continue;
      if (pts.every(p => p.x < -260 || p.x > g.W + 260) ||
          pts.every(p => p.y < -260 || p.y > g.H + 260)) continue;
      const slopeX = ((h00 + h01) - (h10 + h11)) / (2 * step);
      const slopeZ = ((h00 + h10) - (h01 + h11)) / (2 * step);
      const col = terrainColour(mx, mz, mh, slopeX, slopeZ);
      quads.push({ pts, d, fill: mix(col, FOG, fogT(d)) });
    }
  }
  quads.sort((a, b) => b.d - a.d);
  for (const q of quads) poly(ctx, q.pts, q.fill);
}

// ---- small scenery ---------------------------------------------------------
function drawBox(ctx, pr, b, fog) {
  const { x, y, z, w, d, h } = b;
  const hw = w / 2, hd = d / 2;
  const c = [
    [x - hw, y, z - hd], [x + hw, y, z - hd], [x + hw, y, z + hd], [x - hw, y, z + hd],
    [x - hw, y + h, z - hd], [x + hw, y + h, z - hd], [x + hw, y + h, z + hd], [x - hw, y + h, z + hd],
  ].map(p => pr.point(p[0], p[1], p[2]));
  if (c.some(p => !p)) return;
  const faces = [
    { pts: [c[0], c[1], c[5], c[4]], shade: 0.78 },   // south
    { pts: [c[1], c[2], c[6], c[5]], shade: 0.58 },   // east (in shade)
    { pts: [c[2], c[3], c[7], c[6]], shade: 0.92 },   // north
    { pts: [c[3], c[0], c[4], c[7]], shade: 1.12 },   // west (sunlit)
  ];
  const wall = hex(b.wall), top = hex(b.top);
  for (const f of faces) {
    const col = [wall[0] * f.shade, wall[1] * f.shade, wall[2] * f.shade];
    poly(ctx, f.pts, mix(col, FOG, fog));
  }
  if (b.roof === 'gable') {
    const ridgeY = y + h + Math.min(w, d) * 0.32;
    const r0 = pr.point(x - hw, ridgeY, z), r1 = pr.point(x + hw, ridgeY, z);
    if (r0 && r1) {
      poly(ctx, [c[4], c[5], r1, r0], mix([top[0] * 1.15, top[1] * 1.15, top[2] * 1.15], FOG, fog));
      poly(ctx, [c[7], c[6], r1, r0], mix(top, FOG, fog));
      poly(ctx, [c[4], r0, c[7]], mix([wall[0] * 1.05, wall[1] * 1.05, wall[2] * 1.05], FOG, fog));
      poly(ctx, [c[5], c[6], r1], mix([wall[0] * 0.66, wall[1] * 0.66, wall[2] * 0.66], FOG, fog));
    }
  } else {
    poly(ctx, [c[4], c[5], c[6], c[7]], mix(top, FOG, fog));
  }
  // lamplit windows on the sun side
  const mid = pr.point(x - hw - 0.2, y + h * 0.55, z);
  if (mid && mid.s > 0.55) {
    ctx.fillStyle = 'rgba(255,205,110,0.95)';
    const s = Math.max(1.6, mid.s * 1.5);
    for (let i = -1; i <= 1; i++) {
      const wp = pr.point(x - hw - 0.2, y + h * 0.55, z + i * d * 0.28);
      if (wp) ctx.fillRect(wp.x - s / 2, wp.y - s / 2, s, s * 1.3);
    }
  }
}
function hex(h) {
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}

function drawRunway(ctx, g, pr) {
  const { x, z, length, width } = WORLD.depot;
  const y = 58.4, hw = width / 2, hl = length / 2;
  const corners = [
    pr.point(x - hw, y, z - hl), pr.point(x + hw, y, z - hl),
    pr.point(x + hw, y, z + hl), pr.point(x - hw, y, z + hl),
  ];
  if (corners.some(p => !p)) return;
  const fog = fogT(pr.dist(x, y, z));
  poly(ctx, corners, mix([96, 74, 62], FOG, fog));                 // graded dirt strip
  // pale centreline dashes
  ctx.fillStyle = mix([246, 232, 200], FOG, fog);
  for (let i = 0; i < 14; i++) {
    const zz = z - hl + 26 + i * ((length - 52) / 13);
    const a = pr.point(x - 0.9, y + 0.15, zz - 9), b = pr.point(x + 0.9, y + 0.15, zz - 9);
    const c = pr.point(x + 0.9, y + 0.15, zz + 9), d = pr.point(x - 0.9, y + 0.15, zz + 9);
    if (a && b && c && d) poly(ctx, [a, b, c, d], ctx.fillStyle);
  }
  // threshold bars at both ends
  for (const endZ of [z - hl + 14, z + hl - 14]) {
    for (let i = -2; i <= 2; i++) {
      const xx = x + i * (width / 5.4);
      const a = pr.point(xx - 1.6, y + 0.15, endZ - 7), b = pr.point(xx + 1.6, y + 0.15, endZ - 7);
      const c = pr.point(xx + 1.6, y + 0.15, endZ + 7), d = pr.point(xx - 1.6, y + 0.15, endZ + 7);
      if (a && b && c && d) poly(ctx, [a, b, c, d], ctx.fillStyle);
    }
  }
  // lantern edge lights, brighter as dark falls
  const glow = 0.55 + clamp(1 - g.sunset / 360, 0, 1) * 0.45;
  for (let i = 0; i <= 12; i++) {
    const zz = z - hl + i * (length / 12);
    for (const side of [-1, 1]) {
      const p = pr.point(x + side * (hw + 3.5), y + 1.1, zz);
      if (!p) continue;
      const r = clamp(p.s * 0.85, 1.1, 5);
      const rg = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3.4);
      rg.addColorStop(0, `rgba(255,214,130,${glow})`);
      rg.addColorStop(1, 'rgba(255,180,90,0)');
      ctx.fillStyle = rg;
      ctx.beginPath(); ctx.arc(p.x, p.y, r * 3.4, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffe6ae';
      ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.55, 0, TAU); ctx.fill();
    }
  }
}

// ---- route furniture -------------------------------------------------------
export function objectiveOf(g) {
  if (g.leg < ROUTE.length) return ROUTE[g.leg];
  return { kind: 'land', name: 'Emberline Depot', x: WORLD.depot.x, z: WORLD.depot.z, y: 58, r: 40 };
}

function drawArch(ctx, g, pr, leg, isTarget, done) {
  const d = pr.dist(leg.x, leg.y, leg.z);
  if (d > 3400) return;
  const right = { x: Math.cos(leg.heading), z: -Math.sin(leg.heading) };
  const pts = [];
  const SEG = 40;
  for (let i = 0; i <= SEG; i++) {
    const a = (i / SEG) * TAU;
    const px = leg.x + right.x * Math.cos(a) * leg.r;
    const pz = leg.z + right.z * Math.cos(a) * leg.r;
    const py = leg.y + Math.sin(a) * leg.r;
    pts.push(pr.point(px, py, pz));
  }
  if (pts.some(p => !p)) return;
  const pulse = isTarget ? 0.75 + 0.25 * Math.sin(g.time * 3.2) : 1;
  // stone-and-timber ring: dark under-stroke, then the lit face
  for (const [width, style] of [
    [Math.max(2, leg.r * pts[0].s * 0.16), done ? 'rgba(90,80,74,0.85)' : 'rgba(74,44,34,0.92)'],
    [Math.max(1.2, leg.r * pts[0].s * 0.10),
     done ? 'rgba(150,140,128,0.8)' : isTarget ? `rgba(255,${(190 * pulse) | 0},84,0.98)` : 'rgba(240,170,96,0.9)'],
  ]) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (const p of pts) ctx.lineTo(p.x, p.y);
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  // lanterns strung around the ring
  const lanterns = d < 1900 ? 14 : 0;
  for (let i = 0; i < lanterns; i++) {
    const p = pts[Math.floor(i / lanterns * SEG)];
    const r = clamp(p.s * 1.15, 1.2, 6) * (isTarget ? pulse : 0.85);
    const rg = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3.2);
    rg.addColorStop(0, done ? 'rgba(200,190,170,0.5)' : 'rgba(255,220,150,0.95)');
    rg.addColorStop(1, 'rgba(255,180,90,0)');
    ctx.fillStyle = rg;
    ctx.beginPath(); ctx.arc(p.x, p.y, r * 3.2, 0, TAU); ctx.fill();
  }
  // support struts down to the ground when the ring hangs low
  if (d < 1600 && leg.y - leg.r - terrainHeight(leg.x, leg.z) < 72) {
    ctx.strokeStyle = 'rgba(70,44,32,0.85)';
    ctx.lineWidth = Math.max(1, pts[0].s * 0.7);
    for (const side of [-1, 1]) {
      const top = pr.point(leg.x + right.x * side * leg.r * 0.92, leg.y - leg.r * 0.38,
                           leg.z + right.z * side * leg.r * 0.92);
      const gx = leg.x + right.x * side * leg.r * 1.25, gz = leg.z + right.z * side * leg.r * 1.25;
      const foot = pr.point(gx, terrainHeight(gx, gz), gz);
      if (top && foot) {
        ctx.beginPath(); ctx.moveTo(top.x, top.y); ctx.lineTo(foot.x, foot.y); ctx.stroke();
      }
    }
  }
}

function drawDropPad(ctx, g, pr, leg, isTarget, done) {
  const d = pr.dist(leg.x, leg.y, leg.z);
  if (d > 3400) return;
  const y = leg.y + 0.6;
  const ring = (radius, style, width) => {
    ctx.beginPath();
    let started = false;
    for (let i = 0; i <= 44; i++) {
      const a = (i / 44) * TAU;
      const px = leg.x + Math.cos(a) * radius, pz = leg.z + Math.sin(a) * radius;
      const p = pr.point(px, terrainHeight(px, pz) + 0.7, pz);
      if (!p) { started = false; continue; }
      if (!started) { ctx.moveTo(p.x, p.y); started = true; } else ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = style; ctx.lineWidth = width; ctx.stroke();
  };
  const centre = pr.point(leg.x, y, leg.z);
  if (centre) {
    const glowR = clamp(leg.r * centre.s, 4, 340);
    const rg = ctx.createRadialGradient(centre.x, centre.y, 0, centre.x, centre.y, glowR);
    rg.addColorStop(0, done ? 'rgba(170,220,180,0.30)' : isTarget ? 'rgba(255,214,120,0.42)' : 'rgba(255,200,120,0.22)');
    rg.addColorStop(1, 'rgba(255,190,100,0)');
    ctx.fillStyle = rg;
    ctx.beginPath(); ctx.arc(centre.x, centre.y, glowR, 0, TAU); ctx.fill();
  }
  ring(leg.r, done ? 'rgba(150,225,170,0.9)' : isTarget ? 'rgba(255,222,130,0.98)' : 'rgba(245,190,110,0.85)',
       clamp(2.4 * (centre ? centre.s : 0.1), 1.4, 7));
  ring(leg.r * 0.55, 'rgba(255,240,200,0.75)', clamp(1.4 * (centre ? centre.s : 0.1), 1, 4));
  ring(leg.r * 0.16, 'rgba(255,248,220,0.95)', clamp(1.8 * (centre ? centre.s : 0.1), 1.2, 5));
  // a pillar of lantern light so the pad reads from altitude
  if (isTarget && centre) {
    const top = pr.point(leg.x, leg.y + 190, leg.z);
    if (top) {
      const lg = ctx.createLinearGradient(centre.x, centre.y, top.x, top.y);
      lg.addColorStop(0, 'rgba(255,220,140,0.34)');
      lg.addColorStop(1, 'rgba(255,220,140,0)');
      ctx.fillStyle = lg;
      const w = clamp(leg.r * centre.s * 0.5, 3, 90);
      ctx.beginPath();
      ctx.moveTo(centre.x - w, centre.y); ctx.lineTo(centre.x + w, centre.y);
      ctx.lineTo(top.x + w * 0.25, top.y); ctx.lineTo(top.x - w * 0.25, top.y);
      ctx.closePath(); ctx.fill();
    }
  }
  // corner lanterns
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + 0.39;
    const px = leg.x + Math.cos(a) * leg.r, pz = leg.z + Math.sin(a) * leg.r;
    const p = pr.point(px, terrainHeight(px, pz) + 3.2, pz);
    if (!p) continue;
    const r = clamp(p.s * 1.1, 1.1, 5.5);
    const rg = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3);
    rg.addColorStop(0, 'rgba(255,224,150,0.95)');
    rg.addColorStop(1, 'rgba(255,180,90,0)');
    ctx.fillStyle = rg;
    ctx.beginPath(); ctx.arc(p.x, p.y, r * 3, 0, TAU); ctx.fill();
  }
}

function drawTowers(ctx, g, pr) {
  // water tower: legs, tank, conical roof
  const wt = WATER_TOWER, d = pr.dist(wt.x, wt.y, wt.z);
  if (d < 2600) {
    ctx.strokeStyle = 'rgba(66,42,30,0.95)';
    const top = pr.point(wt.x, wt.y + wt.h, wt.z);
    if (top) {
      ctx.lineWidth = Math.max(1, top.s * 0.8);
      for (const [ox, oz] of [[-7, -7], [7, -7], [7, 7], [-7, 7]]) {
        const foot = pr.point(wt.x + ox, wt.y, wt.z + oz);
        const shoulder = pr.point(wt.x + ox * 0.55, wt.y + wt.h - 12, wt.z + oz * 0.55);
        if (foot && shoulder) {
          ctx.beginPath(); ctx.moveTo(foot.x, foot.y); ctx.lineTo(shoulder.x, shoulder.y); ctx.stroke();
        }
      }
      const tankW = 11 * top.s, tankH = 13 * top.s;
      ctx.fillStyle = mix([140, 92, 58], FOG, fogT(d));
      ctx.fillRect(top.x - tankW / 2, top.y - tankH * 0.2, tankW, tankH);
      ctx.fillStyle = mix([92, 56, 38], FOG, fogT(d));
      ctx.beginPath();
      ctx.moveTo(top.x - tankW * 0.62, top.y - tankH * 0.2);
      ctx.lineTo(top.x + tankW * 0.62, top.y - tankH * 0.2);
      ctx.lineTo(top.x, top.y - tankH * 0.95);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,230,180,0.9)';
      ctx.font = `700 ${Math.max(5, tankH * 0.34)}px Georgia, serif`;
      ctx.textAlign = 'center';
      if (tankW > 26) ctx.fillText('MAIL', top.x, top.y + tankH * 0.42);
    }
  }
  // windmill with slowly turning blades
  const wm = WINDMILL;
  if (pr.dist(wm.x, wm.y, wm.z) < 2200) {
    const hub = pr.point(wm.x, wm.y + wm.h, wm.z);
    const foot = pr.point(wm.x, wm.y, wm.z);
    if (hub && foot) {
      ctx.strokeStyle = 'rgba(70,48,36,0.95)';
      ctx.lineWidth = Math.max(1, hub.s * 0.7);
      ctx.beginPath(); ctx.moveTo(foot.x, foot.y); ctx.lineTo(hub.x, hub.y); ctx.stroke();
      const R = 9.5 * hub.s;
      ctx.strokeStyle = 'rgba(226,204,172,0.92)';
      ctx.lineWidth = Math.max(1, hub.s * 0.55);
      for (let i = 0; i < 8; i++) {
        const a = g.time * 0.9 + (i / 8) * TAU;
        ctx.beginPath();
        ctx.moveTo(hub.x, hub.y);
        ctx.lineTo(hub.x + Math.cos(a) * R, hub.y + Math.sin(a) * R);
        ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(hub.x, hub.y, R, 0, TAU);
      ctx.strokeStyle = 'rgba(226,204,172,0.4)'; ctx.stroke();
    }
  }
  // windsock showing the live wind
  const ws = WINDSOCK;
  if (pr.dist(ws.x, ws.y, ws.z) < 1800) {
    const top = pr.point(ws.x, ws.y + ws.h, ws.z);
    const foot = pr.point(ws.x, ws.y, ws.z);
    if (top && foot) {
      ctx.strokeStyle = '#e8dcc4'; ctx.lineWidth = Math.max(1, top.s * 0.35);
      ctx.beginPath(); ctx.moveTo(foot.x, foot.y); ctx.lineTo(top.x, top.y); ctx.stroke();
      const dir = Math.atan2(g.wind.x, g.wind.z);
      const tip = pr.point(ws.x + Math.sin(dir) * 7.5, ws.y + ws.h - 0.8, ws.z + Math.cos(dir) * 7.5);
      if (tip) {
        ctx.strokeStyle = '#e8642c';
        ctx.lineWidth = Math.max(1.4, top.s * 1.15);
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(top.x, top.y); ctx.lineTo(tip.x, tip.y); ctx.stroke();
        ctx.lineCap = 'butt';
      }
    }
  }
}

function drawScatter(ctx, g, pr) {
  const items = [];
  const push = (list, kind, maxD) => {
    for (const it of list) {
      const d = pr.dist(it.x, it.y, it.z);
      if (d < maxD) items.push({ it, kind, d });
    }
  };
  push(CACTI, 'cactus', 1500);
  push(PINES, 'pine', 1900);
  push(ROCKS, 'rock', 1300);
  items.sort((a, b) => b.d - a.d);
  for (const { it, kind, d } of items) {
    const base = pr.point(it.x, it.y, it.z);
    if (!base) continue;
    const fog = fogT(d);
    if (kind === 'cactus') {
      const hgt = 7.5 * it.s * base.s;
      if (hgt < 2.5) continue;
      ctx.strokeStyle = mix([52, 96, 58], FOG, fog);
      ctx.lineWidth = clamp(base.s * 0.85, 1, 7);
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(base.x, base.y - hgt); ctx.stroke();
      if (it.arms && hgt > 7) {
        ctx.lineWidth *= 0.72;
        for (const side of [-1, 1]) {
          const ay = base.y - hgt * (side < 0 ? 0.52 : 0.66);
          ctx.beginPath();
          ctx.moveTo(base.x, ay);
          ctx.lineTo(base.x + side * hgt * 0.24, ay);
          ctx.lineTo(base.x + side * hgt * 0.24, ay - hgt * 0.3);
          ctx.stroke();
        }
      }
      ctx.lineCap = 'butt';
    } else if (kind === 'pine') {
      const hgt = 13 * it.s * base.s;
      if (hgt < 3) continue;
      ctx.fillStyle = mix([46, 78, 50], FOG, fog);
      for (let tier = 0; tier < 3; tier++) {
        const w = hgt * (0.42 - tier * 0.1), y0 = base.y - hgt * tier * 0.3;
        ctx.beginPath();
        ctx.moveTo(base.x - w / 2, y0); ctx.lineTo(base.x + w / 2, y0);
        ctx.lineTo(base.x, y0 - hgt * 0.48); ctx.closePath(); ctx.fill();
      }
    } else {
      const s = it.s * base.s;
      if (s < 1.6) continue;
      ctx.fillStyle = mix([150, 96, 70], FOG, fog);
      ctx.beginPath();
      ctx.moveTo(base.x - s, base.y);
      ctx.lineTo(base.x - s * 0.45, base.y - s * 0.85);
      ctx.lineTo(base.x + s * 0.3, base.y - s * 1.05);
      ctx.lineTo(base.x + s, base.y - s * 0.3);
      ctx.lineTo(base.x + s * 0.8, base.y);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = mix([196, 134, 92], FOG, fog);
      ctx.beginPath();
      ctx.moveTo(base.x - s * 0.45, base.y - s * 0.85);
      ctx.lineTo(base.x + s * 0.3, base.y - s * 1.05);
      ctx.lineTo(base.x + s * 0.1, base.y - s * 0.45);
      ctx.closePath(); ctx.fill();
    }
  }
}

function drawParcelsAndParticles(ctx, g, pr) {
  for (const p of g.parcelList) {
    const s = pr.point(p.x, p.y, p.z);
    if (!s) continue;
    const size = clamp(1.5 * s.s, 2, 26);
    // little parachute canopy above the mail sack
    ctx.fillStyle = 'rgba(250,240,220,0.95)';
    ctx.beginPath();
    ctx.arc(s.x, s.y - size * 1.5, size * 1.25, Math.PI, 0);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(90,64,44,0.8)'; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(s.x - size * 1.25, s.y - size * 1.5); ctx.lineTo(s.x, s.y);
    ctx.moveTo(s.x + size * 1.25, s.y - size * 1.5); ctx.lineTo(s.x, s.y);
    ctx.stroke();
    ctx.fillStyle = '#a86a34';
    ctx.fillRect(s.x - size * 0.55, s.y - size * 0.4, size * 1.1, size * 0.95);
    ctx.fillStyle = '#f4e3c0';
    ctx.fillRect(s.x - size * 0.55, s.y - size * 0.05, size * 1.1, size * 0.22);
  }
  for (const pt of g.particles) {
    const s = pr.point(pt.x, pt.y, pt.z);
    if (!s) continue;
    const r = clamp(pt.size * s.s, 1, 60) * (1 + pt.age * 1.6);
    ctx.globalAlpha = clamp(pt.alpha * (1 - pt.age / pt.life), 0, 1);
    ctx.fillStyle = pt.colour;
    ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// ---- the mailplane ---------------------------------------------------------
// Local axes: +x right wing, +y up, +z nose. Polygons are depth-sorted.
function planePolygons(g) {
  const cream = '#f2e3c2', teal = '#1f6f6b', orange = '#e8642c', dark = '#3a2c22';
  const shade = (c, t) => {
    const rgb = hex(c);
    return mix(rgb, [40, 26, 40], t);
  };
  const P = [];
  const quad = (pts, colour) => P.push({ pts, colour });
  // fuselage: tapered prism from tail (z=-5.2) to cowl (z=3.4)
  const ring = (z, w, h, cy) => [
    [-w, cy - h * 0.55, z], [w, cy - h * 0.55, z], [w, cy + h * 0.45, z], [-w, cy + h * 0.45, z],
  ];
  const rings = [ring(-5.2, 0.38, 1.0, 0.55), ring(-2.4, 0.92, 1.7, 0.35),
                 ring(0.6, 1.08, 1.95, 0.3), ring(2.6, 1.0, 1.8, 0.32), ring(3.5, 0.72, 1.4, 0.35)];
  const sideShade = [0.34, 0.1, 0.0, 0.22];
  for (let i = 0; i < rings.length - 1; i++) {
    for (let s = 0; s < 4; s++) {
      const a = rings[i][s], b = rings[i][(s + 1) % 4];
      const c = rings[i + 1][(s + 1) % 4], d = rings[i + 1][s];
      const base = s === 2 ? cream : s === 0 ? teal : cream;
      quad([a, b, c, d], shade(base, sideShade[s] + (i === 0 ? 0.08 : 0)));
    }
  }
  // orange cheatline along both flanks
  for (const side of [-1, 1]) {
    quad([[side * 0.79, 0.28, -2.4], [side * 0.96, 0.24, 0.6],
          [side * 0.96, 0.62, 0.6], [side * 0.79, 0.66, -2.4]], orange);
    quad([[side * 0.96, 0.24, 0.6], [side * 0.89, 0.26, 2.6],
          [side * 0.89, 0.64, 2.6], [side * 0.96, 0.62, 0.6]], orange);
  }
  // open cockpit rim + pilot head + mail sacks behind
  quad([[-0.62, 1.22, -0.9], [0.62, 1.22, -0.9], [0.62, 1.22, 0.9], [-0.62, 1.22, 0.9]], dark);
  quad([[-0.5, 1.2, -1.9], [0.5, 1.2, -1.9], [0.55, 1.55, -1.1], [-0.55, 1.55, -1.1]], '#a86a34');
  // high wing with teal tips, slight dihedral
  for (const side of [-1, 1]) {
    const tipY = 1.62, rootY = 1.34;
    quad([[side * 0.4, rootY, 1.55], [side * 5.6, tipY, 1.15],
          [side * 5.6, tipY, -0.85], [side * 0.4, rootY, -1.05]], side < 0 ? shade(cream, 0.06) : cream);
    quad([[side * 4.4, tipY - 0.05, 1.22], [side * 5.6, tipY, 1.15],
          [side * 5.6, tipY, -0.85], [side * 4.4, tipY - 0.05, -0.92]], teal);
    quad([[side * 0.4, rootY - 0.16, 1.55], [side * 5.6, tipY - 0.16, 1.15],
          [side * 5.6, tipY, 1.15], [side * 0.4, rootY, 1.55]], orange);
    // lift struts
    quad([[side * 0.7, -0.35, 0.9], [side * 2.9, 1.42, 0.75],
          [side * 2.9, 1.5, 0.55], [side * 0.7, -0.28, 0.7]], dark);
  }
  // tail feathers
  quad([[-2.5, 0.95, -5.4], [2.5, 0.95, -5.4], [2.1, 0.95, -4.0], [-2.1, 0.95, -4.0]], teal);
  quad([[0, 0.8, -5.4], [0, 2.35, -5.15], [0, 2.2, -4.1], [0, 0.9, -4.2]], orange);
  quad([[0.06, 0.85, -5.35], [0.06, 2.3, -5.12], [0.06, 2.16, -4.15], [0.06, 0.92, -4.24]], shade(orange, 0.18));
  // fixed gear: legs, axle, spatted wheels
  for (const side of [-1, 1]) {
    quad([[side * 0.6, -0.5, 1.15], [side * 1.3, -1.45, 1.3],
          [side * 1.38, -1.45, 1.05], [side * 0.68, -0.5, 0.9]], dark);
    quad([[side * 1.08, -2.05, 1.8], [side * 1.56, -2.05, 1.8],
          [side * 1.56, -1.1, 0.7], [side * 1.08, -1.1, 0.7]], shade(teal, 0.12));
  }
  quad([[0, -0.1, -5.1], [0.16, -1.15, -5.5], [-0.16, -1.15, -5.5]], dark); // tailskid
  return P;
}

function drawPlane(ctx, g, pr) {
  const p = g.plane;
  // soft shadow on the ground below
  const gy = terrainHeight(p.x, p.z);
  const shadow = pr.point(p.x + (p.y - gy) * 0.55, gy + 0.8, p.z - (p.y - gy) * 0.18);
  if (shadow && p.y - gy < 420) {
    const r = clamp(7.5 * shadow.s, 2, 90);
    ctx.fillStyle = `rgba(40,20,30,${clamp(0.34 - (p.y - gy) / 1400, 0.05, 0.34)})`;
    ctx.beginPath();
    ctx.ellipse(shadow.x, shadow.y, r, r * 0.34, -p.heading * 0.4, 0, TAU);
    ctx.fill();
  }
  const b = basis(p.heading, p.pitch, p.roll);
  const toWorld = ([lx, ly, lz]) => [
    p.x + b.r.x * lx + b.u.x * ly + b.f.x * lz,
    p.y + b.r.y * lx + b.u.y * ly + b.f.y * lz,
    p.z + b.r.z * lx + b.u.z * ly + b.f.z * lz,
  ];
  const drawn = [];
  for (const face of planePolygons(g)) {
    const world = face.pts.map(toWorld);
    const screen = world.map(w => pr.point(w[0], w[1], w[2]));
    if (screen.some(s => !s)) continue;
    const depth = screen.reduce((a, s) => a + s.z, 0) / screen.length;
    drawn.push({ screen, colour: face.colour, depth });
  }
  drawn.sort((a, b2) => b2.depth - a.depth);
  for (const d of drawn) poly(ctx, d.screen, d.colour, 'rgba(46,30,24,0.35)');

  // pilot: leather helmet + scarf streaming
  const head = pr.point(...toWorld([0, 1.62, 0.15]));
  if (head) {
    const r = clamp(0.34 * head.s, 1.5, 16);
    ctx.fillStyle = '#6e4526';
    ctx.beginPath(); ctx.arc(head.x, head.y, r, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#e8642c';
    ctx.lineWidth = Math.max(1.2, r * 0.42);
    ctx.lineCap = 'round';
    const flutter = Math.sin(g.time * 11) * r * 0.5;
    ctx.beginPath();
    ctx.moveTo(head.x, head.y + r * 0.5);
    ctx.quadraticCurveTo(head.x - r * 1.6, head.y + r * 0.9 + flutter,
                         head.x - r * 3.1, head.y + r * 0.4 - flutter);
    ctx.stroke();
    ctx.lineCap = 'butt';
  }
  // propeller: blurred disc + two blades, speed follows throttle
  const hub = pr.point(...toWorld([0, 0.35, 3.85]));
  if (hub) {
    const R = clamp(1.85 * hub.s, 3, 130);
    ctx.fillStyle = 'rgba(240,226,200,0.13)';
    ctx.beginPath(); ctx.arc(hub.x, hub.y, R, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(240,226,200,0.30)';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(hub.x, hub.y, R, 0, TAU); ctx.stroke();
    const a = g.propAngle;
    ctx.strokeStyle = 'rgba(58,38,26,0.9)';
    ctx.lineWidth = clamp(0.16 * hub.s, 1.2, 7);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(hub.x + Math.cos(a) * R * 0.96, hub.y + Math.sin(a) * R * 0.96);
    ctx.lineTo(hub.x - Math.cos(a) * R * 0.96, hub.y - Math.sin(a) * R * 0.96);
    ctx.stroke();
    ctx.lineCap = 'butt';
    ctx.fillStyle = '#e8642c';
    ctx.beginPath(); ctx.arc(hub.x, hub.y, clamp(0.24 * hub.s, 1.6, 10), 0, TAU); ctx.fill();
  }
  // wingtip nav lanterns: port red, starboard green, tail white
  const blink = (g.time % 1.4) < 0.16;
  for (const [local, colour] of [
    [[-5.6, 1.62, 0.15], '#ff4a3c'], [[5.6, 1.62, 0.15], '#3ce88a'], [[0, 1.0, -5.45], '#fff3d0'],
  ]) {
    const s = pr.point(...toWorld(local));
    if (!s) continue;
    const r = clamp(0.22 * s.s, 1.4, 7) * (blink ? 1.7 : 1);
    const rg = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, r * 3.4);
    rg.addColorStop(0, colour);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.beginPath(); ctx.arc(s.x, s.y, r * 3.4, 0, TAU); ctx.fill();
  }
}

// ---- cockpit ---------------------------------------------------------------
function gauge(ctx, x, y, r, label, value01, text, danger) {
  const face = ctx.createRadialGradient(x, y - r * 0.3, r * 0.1, x, y, r);
  face.addColorStop(0, '#3d2f24');
  face.addColorStop(1, '#191008');
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = face; ctx.fill();
  ctx.strokeStyle = danger ? '#ff5a3c' : '#c99a54';
  ctx.lineWidth = Math.max(1.6, r * 0.07);
  ctx.stroke();
  // tick marks
  ctx.strokeStyle = 'rgba(255,224,170,0.9)';
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
    const long = i % 5 === 0;
    ctx.lineWidth = long ? 2.2 : 1.1;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * r * (long ? 0.74 : 0.82), y + Math.sin(a) * r * (long ? 0.74 : 0.82));
    ctx.lineTo(x + Math.cos(a) * r * 0.92, y + Math.sin(a) * r * 0.92);
    ctx.stroke();
  }
  const a = Math.PI * 0.75 + clamp(value01, 0, 1) * Math.PI * 1.5;
  ctx.strokeStyle = '#ffd98a';
  ctx.lineWidth = Math.max(1.8, r * 0.06);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - Math.cos(a) * r * 0.18, y - Math.sin(a) * r * 0.18);
  ctx.lineTo(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8);
  ctx.stroke();
  ctx.lineCap = 'butt';
  ctx.fillStyle = '#ffca7a';
  ctx.beginPath(); ctx.arc(x, y, r * 0.11, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(255,226,180,0.95)';
  ctx.font = `700 ${Math.max(8, r * 0.3)}px Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.fillText(label, x, y + r * 0.52);
  ctx.font = `700 ${Math.max(9, r * 0.36)}px "Courier New", monospace`;
  ctx.fillStyle = '#ffe9bb';
  ctx.fillText(text, x, y - r * 0.34);
}

function drawCockpit(ctx, g) {
  const { W, H } = g;
  const p = g.plane;
  // engine cowl + spinning prop arc low in the frame
  const cowlY = H * 0.86;
  ctx.fillStyle = '#17504c';
  ctx.beginPath();
  ctx.moveTo(W * 0.36, H);
  ctx.quadraticCurveTo(W * 0.42, cowlY, W * 0.5, cowlY - H * 0.015);
  ctx.quadraticCurveTo(W * 0.58, cowlY, W * 0.64, H);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(232,100,44,0.9)';
  ctx.fillRect(W * 0.485, cowlY + H * 0.01, W * 0.03, H * 0.14);
  const propR = H * 0.34;
  ctx.strokeStyle = 'rgba(244,230,204,0.20)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(W / 2, cowlY - H * 0.02, propR, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
  const a = g.propAngle;
  ctx.strokeStyle = 'rgba(58,38,26,0.55)';
  ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(W / 2 + Math.cos(a) * propR, cowlY - H * 0.02 + Math.sin(a) * propR);
  ctx.lineTo(W / 2 - Math.cos(a) * propR, cowlY - H * 0.02 - Math.sin(a) * propR);
  ctx.stroke(); ctx.lineCap = 'butt';

  // windscreen frame
  ctx.strokeStyle = 'rgba(43,30,20,0.95)';
  ctx.lineWidth = Math.max(7, H * 0.016);
  ctx.beginPath();
  ctx.moveTo(W * 0.015, H); ctx.lineTo(W * 0.085, H * 0.30);
  ctx.quadraticCurveTo(W * 0.10, H * 0.16, W * 0.24, H * 0.10);
  ctx.lineTo(W * 0.76, H * 0.10);
  ctx.quadraticCurveTo(W * 0.90, H * 0.16, W * 0.915, H * 0.30);
  ctx.lineTo(W * 0.985, H);
  ctx.stroke();
  ctx.lineWidth = Math.max(4, H * 0.009);
  ctx.beginPath(); ctx.moveTo(W * 0.5, H * 0.10); ctx.lineTo(W * 0.5, H * 0.30); ctx.stroke();

  // instrument panel: worn leather + brass, lit amber
  const panelY = H * 0.665;
  const panel = ctx.createLinearGradient(0, panelY, 0, H);
  panel.addColorStop(0, '#4a3421');
  panel.addColorStop(0.16, '#38261a');
  panel.addColorStop(1, '#1e130c');
  ctx.fillStyle = panel;
  ctx.beginPath();
  ctx.moveTo(0, H);
  ctx.lineTo(0, panelY + H * 0.05);
  ctx.quadraticCurveTo(W * 0.5, panelY - H * 0.055, W, panelY + H * 0.05);
  ctx.lineTo(W, H);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#c99a54';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, panelY + H * 0.05);
  ctx.quadraticCurveTo(W * 0.5, panelY - H * 0.055, W, panelY + H * 0.05);
  ctx.stroke();
  // panel rivets
  ctx.fillStyle = 'rgba(220,180,110,0.8)';
  for (let i = 0; i < 22; i++) {
    const x = (i / 21) * W;
    const y = panelY + H * 0.05 - Math.sin((i / 21) * Math.PI) * H * 0.052 + 7;
    ctx.beginPath(); ctx.arc(x, y, 2, 0, TAU); ctx.fill();
  }

  const knots = p.speed * 1.944;
  const feet = Math.max(0, (p.y - 58)) * 3.281;
  const headingDeg = ((p.heading * 180 / Math.PI) % 360 + 360) % 360;
  const gy = H * 0.845, gr = H * 0.074;
  gauge(ctx, W * 0.155, gy, gr, 'KNOTS', knots / 160, String(Math.round(knots)), knots < 52 && !p.onGround);
  gauge(ctx, W * 0.315, gy, gr, 'ALT FT', (feet % 1000) / 1000, String(Math.round(feet)), false);

  // artificial horizon in the middle
  const hx = W * 0.5, hy = gy, hr = gr * 1.12;
  ctx.save();
  ctx.beginPath(); ctx.arc(hx, hy, hr, 0, TAU); ctx.clip();
  ctx.translate(hx, hy);
  ctx.rotate(-p.roll);
  const pitchPx = clamp(p.pitch, -0.7, 0.7) * hr * 1.5;
  ctx.fillStyle = '#7fb2c9'; ctx.fillRect(-hr * 1.4, -hr * 1.4 + pitchPx, hr * 2.8, hr * 1.4);
  ctx.fillStyle = '#8a5a34'; ctx.fillRect(-hr * 1.4, pitchPx, hr * 2.8, hr * 1.4);
  ctx.strokeStyle = '#ffe9bb'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-hr * 1.4, pitchPx); ctx.lineTo(hr * 1.4, pitchPx); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,233,187,0.75)';
  for (const off of [-0.45, -0.22, 0.22, 0.45]) {
    ctx.beginPath();
    ctx.moveTo(-hr * 0.3, pitchPx + off * hr);
    ctx.lineTo(hr * 0.3, pitchPx + off * hr);
    ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath(); ctx.arc(hx, hy, hr, 0, TAU);
  ctx.strokeStyle = '#c99a54'; ctx.lineWidth = Math.max(2, hr * 0.07); ctx.stroke();
  ctx.strokeStyle = '#ffd98a'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(hx - hr * 0.55, hy); ctx.lineTo(hx - hr * 0.16, hy); ctx.lineTo(hx, hy + hr * 0.14);
  ctx.lineTo(hx + hr * 0.16, hy); ctx.lineTo(hx + hr * 0.55, hy);
  ctx.stroke(); ctx.lineCap = 'butt';
  ctx.fillStyle = 'rgba(255,226,180,0.95)';
  ctx.font = `700 ${Math.max(8, hr * 0.27)}px Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.fillText('HORIZON', hx, hy + hr * 0.68);

  gauge(ctx, W * 0.685, gy, gr, 'HEADING', headingDeg / 360,
        String(Math.round(headingDeg)).padStart(3, '0') + '°', false);
  gauge(ctx, W * 0.845, gy, gr, 'CLIMB', 0.5 + clamp(g.sinkRate, -14, 14) / 28,
        (g.sinkRate >= 0 ? '+' : '') + Math.round(g.sinkRate * 197), g.sinkRate < -9);

  // small gauges + warning lamps along the top of the panel
  const sy = H * 0.705, sr = H * 0.041;
  gauge(ctx, W * 0.235, sy, sr, 'FUEL', g.fuel / 100, String(Math.round(g.fuel)), g.fuel < 22);
  gauge(ctx, W * 0.765, sy, sr, 'THROTTLE', p.throttle, String(Math.round(p.throttle * 100)), false);
  const lamps = [
    ['STALL', g.stall, '#ff5a3c'], ['TERRAIN', g.terrainWarn, '#ffb03c'],
    ['LOW FUEL', g.fuel < 22, '#ffb03c'], ['FLAPS', p.flaps, '#7fe8a8'],
  ];
  lamps.forEach(([label, on, colour], i) => {
    const x = W * (0.415 + i * 0.057), y = H * 0.70;
    ctx.beginPath(); ctx.arc(x, y, H * 0.0135, 0, TAU);
    ctx.fillStyle = on ? colour : 'rgba(90,70,50,0.55)';
    ctx.fill();
    ctx.strokeStyle = '#c99a54'; ctx.lineWidth = 1.4; ctx.stroke();
    if (on) {
      const rg = ctx.createRadialGradient(x, y, 0, x, y, H * 0.04);
      rg.addColorStop(0, colour + 'aa'); rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg;
      ctx.beginPath(); ctx.arc(x, y, H * 0.04, 0, TAU); ctx.fill();
    }
    ctx.fillStyle = on ? '#ffe9bb' : 'rgba(230,205,170,0.55)';
    ctx.font = `700 ${Math.max(7, H * 0.0135)}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.fillText(label, x, y + H * 0.033);
  });
  // brass placard
  ctx.fillStyle = 'rgba(201,154,84,0.92)';
  const pw = W * 0.17, ph = H * 0.032;
  ctx.fillRect(W / 2 - pw / 2, H * 0.945, pw, ph);
  ctx.fillStyle = '#2c1c10';
  ctx.font = `700 ${Math.max(9, H * 0.019)}px Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.fillText('EMBERLINE MAIL Co. · No. 7', W / 2, H * 0.945 + ph * 0.72);

  // control stick tilting with roll and pitch
  const stickBaseX = W * 0.5, stickBaseY = H * 1.0;
  const stickTopX = stickBaseX + Math.sin(p.roll) * W * 0.055;
  const stickTopY = H * 0.90 + clamp(p.pitch, -0.6, 0.6) * H * 0.05;
  ctx.strokeStyle = '#241610';
  ctx.lineWidth = Math.max(7, H * 0.013);
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(stickBaseX, stickBaseY); ctx.lineTo(stickTopX, stickTopY); ctx.stroke();
  ctx.strokeStyle = '#5d3a26';
  ctx.lineWidth = Math.max(5, H * 0.010);
  ctx.beginPath();
  ctx.moveTo(stickTopX - W * 0.026, stickTopY);
  ctx.lineTo(stickTopX + W * 0.026, stickTopY);
  ctx.stroke();
  ctx.lineCap = 'butt';
}

// ---- scene -----------------------------------------------------------------
export function drawScene(ctx, g) {
  const pr = new Projector(g);
  drawSky(ctx, g, pr);
  drawTerrainGrid(ctx, g, pr, 85, 3400);
  drawTerrainGrid(ctx, g, pr, 20, 420);

  // distance-sorted set pieces
  const pieces = [];
  const add = (x, y, z, fn) => pieces.push({ d: pr.dist(x, y, z), fn });
  add(WORLD.depot.x, 58, WORLD.depot.z, () => drawRunway(ctx, g, pr));
  for (const b of [...BUILDINGS, ...HAMLET]) {
    add(b.x, b.y, b.z, () => drawBox(ctx, pr, b, fogT(pr.dist(b.x, b.y, b.z))));
  }
  add(WATER_TOWER.x, WATER_TOWER.y, WATER_TOWER.z, () => drawTowers(ctx, g, pr));
  ROUTE.forEach((leg, i) => {
    const done = i < g.leg, isTarget = i === g.leg;
    if (leg.kind === 'arch') add(leg.x, leg.y, leg.z, () => drawArch(ctx, g, pr, leg, isTarget, done));
    else add(leg.x, leg.y, leg.z, () => drawDropPad(ctx, g, pr, leg, isTarget, done));
  });
  pieces.sort((a, b) => b.d - a.d);
  for (const piece of pieces) piece.fn();

  drawScatter(ctx, g, pr);
  drawParcelsAndParticles(ctx, g, pr);

  // birds riding the evening thermal over the gorge
  ctx.strokeStyle = 'rgba(44,30,44,0.85)';
  ctx.lineWidth = 1.8;
  for (let i = 0; i < 7; i++) {
    const bx = riverX(g.plane.z + 300) + Math.sin(g.time * 0.24 + i * 1.9) * 260;
    const bz = g.plane.z + 340 + Math.cos(g.time * 0.19 + i * 2.3) * 220;
    const by = 330 + Math.sin(g.time * 0.8 + i) * 26 + i * 7;
    const s = pr.point(bx, by, bz);
    if (!s || s.z > 1600) continue;
    const w = clamp(2.6 * s.s, 2, 15);
    const flap = Math.sin(g.time * 7 + i * 1.4) * w * 0.42;
    ctx.beginPath();
    ctx.moveTo(s.x - w, s.y - flap);
    ctx.quadraticCurveTo(s.x - w * 0.4, s.y + w * 0.18, s.x, s.y);
    ctx.quadraticCurveTo(s.x + w * 0.4, s.y + w * 0.18, s.x + w, s.y - flap);
    ctx.stroke();
  }

  if (g.cam.mode === 'cockpit' && g.mode !== 'menu') drawCockpit(ctx, g);
  else drawPlane(ctx, g, pr);

  // screen positions the HUD needs for its markers
  const obj = objectiveOf(g);
  g.targetScreen = pr.point(obj.x, obj.y + (obj.kind === 'drop' ? 26 : 0), obj.z);
  g.targetDist = pr.dist(obj.x, obj.y, obj.z);
  g.sightScreen = g.sight ? pr.point(g.sight.x, g.sight.y, g.sight.z) : null;
}
