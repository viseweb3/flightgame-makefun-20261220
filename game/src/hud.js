// hud.js — everything drawn over the 3D view: compass ribbon, airspeed and
// altitude tapes, objective card, chart, fuel/hull/parcel readouts, target
// and parcel-sight markers, warnings, toasts, and the menu / pause /
// end-of-flight screens with their clickable buttons.

import { WORLD, ROUTE, riverX, clamp, lerp } from './world.js';
import { objectiveOf } from './render.js';

const TAU = Math.PI * 2;
const INK = '#fff3d8';
const DIM = 'rgba(255,236,205,0.72)';
const PANEL = 'rgba(26,16,22,0.62)';
const EDGE = 'rgba(255,196,110,0.55)';

function panel(ctx, x, y, w, h, r = 10) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = PANEL;
  ctx.fill();
  ctx.strokeStyle = EDGE;
  ctx.lineWidth = 1.2;
  ctx.stroke();
}
function text(ctx, str, x, y, size, colour = INK, align = 'left', font = 'Georgia, serif', weight = 700) {
  ctx.fillStyle = colour;
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}
const headingDeg = g => ((g.plane.heading * 180 / Math.PI) % 360 + 360) % 360;
const knots = g => g.plane.speed * 1.944;
const feet = g => Math.max(0, g.plane.y - 58) * 3.281;

// ---- compass ribbon ---------------------------------------------------------
function drawCompass(ctx, g) {
  const { W } = g;
  const w = Math.min(520, W * 0.44), x = W / 2 - w / 2, y = 14, h = 40;
  panel(ctx, x, y, w, h, 8);
  const hdg = headingDeg(g);
  const pxPerDeg = w / 110;
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 3, y + 3, w - 6, h - 6, 6); ctx.clip();
  const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  for (let d = -60; d <= 60; d += 5) {
    const deg = ((Math.round((hdg + d) / 5) * 5) % 360 + 360) % 360;
    const sx = W / 2 + (deg - hdg > 180 ? deg - hdg - 360 : deg - hdg < -180 ? deg - hdg + 360 : deg - hdg) * pxPerDeg;
    if (sx < x + 6 || sx > x + w - 6) continue;
    const major = deg % 45 === 0;
    ctx.strokeStyle = major ? '#ffd98a' : DIM;
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(sx, y + h - 8);
    ctx.lineTo(sx, y + h - (major ? 18 : 13));
    ctx.stroke();
    if (major) text(ctx, names[deg], sx, y + 13, 15, deg === 0 ? '#ffb03c' : INK, 'center');
    else if (deg % 30 === 0) text(ctx, String(deg / 10), sx, y + 12, 11, DIM, 'center', '"Courier New", monospace');
  }
  // objective bearing bug
  const obj = objectiveOf(g);
  const bearing = ((Math.atan2(obj.x - g.plane.x, obj.z - g.plane.z) * 180 / Math.PI) + 360) % 360;
  let rel = bearing - hdg;
  if (rel > 180) rel -= 360; if (rel < -180) rel += 360;
  const bx = clamp(W / 2 + rel * pxPerDeg, x + 12, x + w - 12);
  ctx.fillStyle = '#7fe8a8';
  ctx.beginPath();
  ctx.moveTo(bx, y + h - 4); ctx.lineTo(bx - 6, y + h - 14); ctx.lineTo(bx + 6, y + h - 14);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  // centre lubber + digital heading
  ctx.fillStyle = '#ffb03c';
  ctx.beginPath();
  ctx.moveTo(W / 2, y + 3); ctx.lineTo(W / 2 - 6, y - 6); ctx.lineTo(W / 2 + 6, y - 6);
  ctx.closePath(); ctx.fill();
  text(ctx, String(Math.round(hdg)).padStart(3, '0') + '°', W / 2, y + h + 15, 16, INK, 'center', '"Courier New", monospace');
}

// ---- speed / altitude tapes -------------------------------------------------
function drawTape(ctx, g, side) {
  const { W, H } = g;
  const w = 84, h = Math.min(300, H * 0.42);
  const x = side === 'left' ? 16 : W - 16 - w;
  const y = H / 2 - h / 2;
  panel(ctx, x, y, w, h, 9);
  const isSpeed = side === 'left';
  const value = isSpeed ? knots(g) : feet(g);
  const step = isSpeed ? 10 : 100;
  const pxPerUnit = isSpeed ? 2.6 : 0.26;
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 2, y + 2, w - 4, h - 4, 7); ctx.clip();
  if (isSpeed) {
    // stall band + flap band painted on the tape
    const stallKt = (g.plane.flaps ? 37 : 47);
    const yStall = H / 2 + (value - stallKt) * pxPerUnit;
    ctx.fillStyle = 'rgba(255,74,60,0.4)';
    ctx.fillRect(x + 2, yStall, 12, y + h - yStall);
    ctx.fillStyle = 'rgba(127,232,168,0.35)';
    const yFlap = H / 2 + (value - 78) * pxPerUnit;
    ctx.fillRect(x + 2, yStall - (78 - stallKt) * pxPerUnit, 12, (78 - stallKt) * pxPerUnit);
    void yFlap;
  }
  const first = Math.floor((value - h / 2 / pxPerUnit) / step) * step;
  for (let v = first; v < value + h / 2 / pxPerUnit + step; v += step) {
    if (v < 0) continue;
    const sy = H / 2 + (value - v) * pxPerUnit;
    ctx.strokeStyle = DIM; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + w - 18, sy); ctx.lineTo(x + w - 6, sy);
    ctx.stroke();
    text(ctx, String(v), x + w - 24, sy, 13, DIM, 'right', '"Courier New", monospace', 400);
  }
  ctx.restore();
  // current value box
  ctx.fillStyle = '#ffb03c';
  ctx.beginPath(); ctx.roundRect(x + 6, H / 2 - 17, w - 12, 34, 6); ctx.fill();
  text(ctx, String(Math.round(value)), x + w / 2, H / 2 + 1, 21, '#2c1c10', 'center', '"Courier New", monospace');
  text(ctx, isSpeed ? 'KNOTS' : 'ALT · FT', x + w / 2, y - 14, 12.5, INK, 'center');
  if (!isSpeed) {
    const agl = Math.max(0, g.plane.y - g.groundY) * 3.281;
    text(ctx, 'AGL ' + Math.round(agl), x + w / 2, y + h - 15, 12,
         agl < 160 && !g.plane.onGround ? '#ff8a6a' : DIM, 'center', '"Courier New", monospace');
  } else {
    text(ctx, g.plane.flaps ? 'FLAPS DOWN' : 'FLAPS UP', x + w / 2, y + h + 15, 11.5,
         g.plane.flaps ? '#7fe8a8' : DIM, 'center');
  }
}

// ---- objective card, score, clock ------------------------------------------
function drawObjectiveCard(ctx, g) {
  const obj = objectiveOf(g);
  const x = 16, y = 14, w = 292, h = 104;
  panel(ctx, x, y, w, h, 10);
  const legLabel = g.leg < ROUTE.length
    ? `LEG ${g.leg + 1}/${ROUTE.length} · ${obj.kind === 'arch' ? 'ARCH' : 'MAIL DROP'}`
    : 'DONE · COME HOME';
  text(ctx, legLabel, x + 14, y + 18, 11.5, '#ffb03c');
  text(ctx, obj.name, x + 14, y + 42, 21, INK);
  const distKm = (g.targetDist / 1000).toFixed(1);
  const bearing = ((Math.atan2(obj.x - g.plane.x, obj.z - g.plane.z) * 180 / Math.PI) + 360) % 360;
  text(ctx, `${distKm} km · bearing ${String(Math.round(bearing)).padStart(3, '0')}°`,
       x + 14, y + 66, 13.5, DIM, 'left', '"Courier New", monospace', 400);
  const hint = obj.kind === 'arch' ? 'Fly through the lantern ring'
    : obj.kind === 'drop' ? (g.parcels > 0 ? 'SPACE drops a parcel — use the sight' : 'No parcels! Land at the depot to reload')
    : 'Land on the strip and roll to a stop';
  text(ctx, hint, x + 14, y + 88, 12.5, obj.kind === 'drop' && g.parcels === 0 ? '#ff8a6a' : DIM);
  // route pips
  ROUTE.forEach((leg, i) => {
    const px = x + w - 16 - (ROUTE.length - 1 - i) * 17, py = y + 18;
    ctx.beginPath(); ctx.arc(px, py, 5.5, 0, TAU);
    ctx.fillStyle = i < g.leg ? '#7fe8a8' : i === g.leg ? '#ffb03c' : 'rgba(255,236,205,0.3)';
    ctx.fill();
    if (leg.kind === 'drop') {
      ctx.strokeStyle = 'rgba(26,16,22,0.8)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(px, py, 2.4, 0, TAU); ctx.stroke();
    }
  });
}

function drawScoreCard(ctx, g) {
  const { W } = g;
  const w = 236, x = W - 16 - w, y = 14, h = 104;
  panel(ctx, x, y, w, h, 10);
  text(ctx, 'SCORE', x + 14, y + 18, 11.5, '#ffb03c');
  text(ctx, String(g.score).padStart(6, '0'), x + w - 14, y + 20, 22, INK, 'right', '"Courier New", monospace');
  if (g.combo > 1) text(ctx, `COMBO ×${g.combo}`, x + 14, y + 44, 14, '#7fe8a8');
  else text(ctx, g.best > 0 ? `BEST ${g.best}` : 'FIRST RUN', x + 14, y + 44, 12.5, DIM);
  // daylight clock
  const mins = Math.max(0, Math.floor(g.sunset / 60));
  const secs = Math.max(0, Math.floor(g.sunset % 60));
  text(ctx, 'DARK IN', x + 14, y + 70, 11.5, '#ffb03c');
  text(ctx, `${mins}:${String(secs).padStart(2, '0')}`, x + w - 14, y + 70, 19,
       g.sunset < 60 ? '#ff8a6a' : INK, 'right', '"Courier New", monospace');
  const frac = clamp(g.sunset / 360, 0, 1);
  ctx.fillStyle = 'rgba(255,236,205,0.18)';
  ctx.beginPath(); ctx.roundRect(x + 14, y + 86, w - 28, 7, 3.5); ctx.fill();
  const grad = ctx.createLinearGradient(x + 14, 0, x + w - 14, 0);
  grad.addColorStop(0, '#ff8a4a'); grad.addColorStop(1, '#ffd98a');
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.roundRect(x + 14, y + 86, (w - 28) * frac, 7, 3.5); ctx.fill();
}

// ---- chart (minimap) ---------------------------------------------------------
function drawChart(ctx, g) {
  const { W, H } = g;
  const size = Math.min(196, H * 0.27);
  const x = W - 16 - size, y = H - 16 - size;
  panel(ctx, x, y, size, size, 10);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 3, y + 3, size - 6, size - 6, 8); ctx.clip();
  const map = (wx, wz) => [
    x + size / 2 + (wx / WORLD.half) * (size / 2 - 8),
    y + size / 2 - (wz / WORLD.half) * (size / 2 - 8),
  ];
  ctx.fillStyle = 'rgba(122,74,52,0.55)';
  ctx.fillRect(x, y, size, size);
  // river
  ctx.strokeStyle = 'rgba(96,196,196,0.85)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  for (let wz = -3200; wz <= 3200; wz += 160) {
    const [mx, my] = map(riverX(wz), wz);
    if (wz === -3200) ctx.moveTo(mx, my); else ctx.lineTo(mx, my);
  }
  ctx.stroke();
  // route line
  ctx.strokeStyle = 'rgba(255,217,138,0.5)';
  ctx.lineWidth = 1.4;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  let [sx, sy] = map(WORLD.depot.x, WORLD.depot.z);
  ctx.moveTo(sx, sy);
  for (const leg of ROUTE) { const [mx, my] = map(leg.x, leg.z); ctx.lineTo(mx, my); }
  ctx.lineTo(sx, sy);
  ctx.stroke();
  ctx.setLineDash([]);
  ROUTE.forEach((leg, i) => {
    const [mx, my] = map(leg.x, leg.z);
    ctx.beginPath(); ctx.arc(mx, my, i === g.leg ? 5 : 3.4, 0, TAU);
    ctx.fillStyle = i < g.leg ? '#7fe8a8' : i === g.leg ? '#ffb03c' : 'rgba(255,236,205,0.75)';
    ctx.fill();
  });
  // depot
  const [dx, dy] = map(WORLD.depot.x, WORLD.depot.z);
  ctx.fillStyle = '#fff3d8';
  ctx.fillRect(dx - 2, dy - 7, 4, 14);
  text(ctx, 'DEPOT', dx, dy + 15, 9.5, INK, 'center');
  // plane arrow
  const [px, py] = map(g.plane.x, g.plane.z);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(g.plane.heading);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(0, -8); ctx.lineTo(5, 6); ctx.lineTo(0, 3); ctx.lineTo(-5, 6);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.restore();
  text(ctx, 'N', x + size - 13, y + 13, 12, '#ffb03c', 'center');
}

// ---- fuel / hull / parcels / wind -------------------------------------------
function drawShipCard(ctx, g) {
  const { H } = g;
  const x = 16, w = 252, h = 140, y = H - 16 - h;
  panel(ctx, x, y, w, h, 10);
  const bar = (label, frac, colour, valueText, yy, warn) => {
    text(ctx, label, x + 14, yy, 11.5, warn ? '#ff8a6a' : '#ffb03c');
    text(ctx, valueText, x + w - 14, yy, 13, INK, 'right', '"Courier New", monospace');
    ctx.fillStyle = 'rgba(255,236,205,0.16)';
    ctx.beginPath(); ctx.roundRect(x + 14, yy + 10, w - 28, 8, 4); ctx.fill();
    ctx.fillStyle = colour;
    ctx.beginPath(); ctx.roundRect(x + 14, yy + 10, (w - 28) * clamp(frac, 0, 1), 8, 4); ctx.fill();
  };
  bar('FUEL', g.fuel / 100, g.fuel < 22 ? '#ff6a4a' : '#ffb03c',
      Math.round(g.fuel) + '%', y + 18, g.fuel < 22);
  bar('HULL', g.hull / 100, g.hull < 35 ? '#ff6a4a' : '#7fe8a8',
      Math.round(g.hull) + '%', y + 52, g.hull < 35);
  // parcels aboard
  text(ctx, 'PARCELS', x + 14, y + 94, 11.5, '#ffb03c');
  for (let i = 0; i < 5; i++) {
    const px = x + 92 + i * 24, py = y + 94;
    ctx.fillStyle = i < g.parcels ? '#c98a4a' : 'rgba(255,236,205,0.16)';
    ctx.beginPath(); ctx.roundRect(px - 8, py - 7, 16, 14, 2.5); ctx.fill();
    if (i < g.parcels) {
      ctx.strokeStyle = 'rgba(60,36,20,0.85)'; ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(px - 8, py); ctx.lineTo(px + 8, py);
      ctx.moveTo(px, py - 7); ctx.lineTo(px, py + 7);
      ctx.stroke();
    }
  }
  // wind readout
  const windKt = Math.round(Math.hypot(g.wind.x, g.wind.z) * 1.944);
  const fromDeg = ((Math.atan2(-g.wind.x, -g.wind.z) * 180 / Math.PI) + 360) % 360;
  text(ctx, `WIND ${String(Math.round(fromDeg)).padStart(3, '0')}°/${windKt}kt · gusting`,
       x + 14, y + 122, 12, DIM, 'left', '"Courier New", monospace', 400);
}

// ---- markers, warnings, toasts ----------------------------------------------
function drawMarkers(ctx, g) {
  const { W, H } = g;
  // flight-path vector + nose marker
  ctx.strokeStyle = 'rgba(255,243,216,0.9)';
  ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.arc(W / 2, H / 2, 13, 0, TAU); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(W / 2 - 26, H / 2); ctx.lineTo(W / 2 - 13, H / 2);
  ctx.moveTo(W / 2 + 13, H / 2); ctx.lineTo(W / 2 + 26, H / 2);
  ctx.moveTo(W / 2, H / 2 - 13); ctx.lineTo(W / 2, H / 2 - 22);
  ctx.stroke();
  ctx.fillStyle = '#ffb03c';
  ctx.beginPath(); ctx.arc(W / 2, H / 2, 2.4, 0, TAU); ctx.fill();

  // objective marker (clamped to the screen edge when off-view)
  const obj = objectiveOf(g);
  let mx, my, off = false;
  if (g.targetScreen) { mx = g.targetScreen.x; my = g.targetScreen.y; }
  else { mx = W / 2; my = H * 0.3; off = true; }
  const cmx = clamp(mx, 120, W - 120), cmy = clamp(my, 120, H - 150);
  if (cmx !== mx || cmy !== my) off = true;
  const pulse = 1 + 0.14 * Math.sin(g.time * 4);
  ctx.strokeStyle = '#7fe8a8';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(cmx, cmy - 17 * pulse); ctx.lineTo(cmx + 17 * pulse, cmy);
  ctx.lineTo(cmx, cmy + 17 * pulse); ctx.lineTo(cmx - 17 * pulse, cmy);
  ctx.closePath(); ctx.stroke();
  ctx.fillStyle = '#7fe8a8';
  ctx.beginPath(); ctx.arc(cmx, cmy, 3, 0, TAU); ctx.fill();
  const label = `${obj.name} · ${(g.targetDist / 1000).toFixed(1)} km${off ? ' ›' : ''}`;
  ctx.font = '700 13px Georgia, serif';
  const tw = ctx.measureText(label).width;
  panel(ctx, cmx - tw / 2 - 26, cmy + 24, tw + 52, 26, 7);
  text(ctx, label, cmx, cmy + 38, 13, INK, 'center');

  // parcel impact sight while a drop is next
  if (obj.kind === 'drop' && g.parcels > 0 && g.sightScreen && !g.plane.onGround) {
    const s = g.sightScreen;
    const onPad = Math.hypot(g.sight.x - obj.x, g.sight.z - obj.z) <= obj.r;
    ctx.strokeStyle = onPad ? '#7fe8a8' : 'rgba(255,217,138,0.95)';
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(s.x, s.y, onPad ? 15 : 11, 0, TAU); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(s.x - 20, s.y); ctx.lineTo(s.x - 7, s.y);
    ctx.moveTo(s.x + 7, s.y); ctx.lineTo(s.x + 20, s.y);
    ctx.moveTo(s.x, s.y - 20); ctx.lineTo(s.x, s.y - 7);
    ctx.moveTo(s.x, s.y + 7); ctx.lineTo(s.x, s.y + 20);
    ctx.stroke();
    text(ctx, onPad ? 'DROP!' : 'sight', s.x, s.y - 30, 12.5, onPad ? '#7fe8a8' : DIM, 'center');
  }
}

function drawWarnings(ctx, g) {
  const { W, H } = g;
  const warnings = [];
  if (g.stall) warnings.push(['STALL — NOSE DOWN, ADD POWER', '#ff5a3c']);
  else if (g.terrainWarn) warnings.push(['TERRAIN — PULL UP', '#ffb03c']);
  if (g.fuel <= 0) warnings.push(['ENGINE OUT — GLIDE TO THE STRIP', '#ff5a3c']);
  else if (g.fuel < 16) warnings.push(['LOW FUEL — DEPOT OR DOWN', '#ffb03c']);
  if (g.hull < 35) warnings.push(['HULL CRITICAL', '#ff5a3c']);
  warnings.slice(0, 2).forEach(([msg, colour], i) => {
    if (Math.sin(g.time * 6) < -0.55) return;      // blink
    const y = H * 0.20 + i * 40;
    ctx.font = '700 17px Georgia, serif';
    const tw = ctx.measureText(msg).width;
    panel(ctx, W / 2 - tw / 2 - 70, y - 17, tw + 140, 34, 8);
    text(ctx, msg, W / 2, y + 1, 17, colour, 'center');
  });
  // throttle + climb strip under the nose marker (cockpit has its own gauges)
  if (g.cam.mode === 'cockpit') return;
  const tw2 = 210, tx = W / 2 - tw2 / 2, ty = H - 44;
  panel(ctx, tx, ty, tw2, 30, 8);
  text(ctx, 'THR', tx + 12, ty + 16, 11, '#ffb03c');
  ctx.fillStyle = 'rgba(255,236,205,0.16)';
  ctx.beginPath(); ctx.roundRect(tx + 46, ty + 10, 92, 10, 5); ctx.fill();
  ctx.fillStyle = '#ffb03c';
  ctx.beginPath(); ctx.roundRect(tx + 46, ty + 10, 92 * g.plane.throttle, 10, 5); ctx.fill();
  const vsi = Math.round(g.sinkRate * 197);
  text(ctx, (vsi >= 0 ? '▲' : '▼') + Math.abs(vsi), tx + tw2 - 12, ty + 16, 13,
       vsi < -900 ? '#ff8a6a' : INK, 'right', '"Courier New", monospace');
}

function drawToast(ctx, g) {
  if (!g.toast || g.time > g.toast.until) return;
  const { W, H } = g;
  const age = g.toast.until - g.time;
  ctx.globalAlpha = clamp(age / 0.4, 0, 1) * clamp((g.toast.life - age) / 0.25, 0, 1);
  const y = H * 0.30;
  text(ctx, g.toast.title, W / 2, y, 34, '#ffe9bb', 'center');
  if (g.toast.sub) text(ctx, g.toast.sub, W / 2, y + 34, 16, INK, 'center', 'Georgia, serif', 400);
  ctx.globalAlpha = 1;
}

export function drawHud(ctx, g) {
  drawCompass(ctx, g);
  drawTape(ctx, g, 'left');
  drawTape(ctx, g, 'right');
  drawObjectiveCard(ctx, g);
  drawScoreCard(ctx, g);
  if (g.cam.mode !== 'cockpit') {
    drawChart(ctx, g);
    drawShipCard(ctx, g);
  }
  drawMarkers(ctx, g);
  drawWarnings(ctx, g);
  drawToast(ctx, g);
  const { W, H } = g;
  if (g.cam.mode === 'cockpit') return;
  text(ctx, 'Mouse steer · wheel throttle · SPACE drop · C cockpit · F flaps · P pause',
       W / 2, H - 14, 12, 'rgba(255,236,205,0.55)', 'center', 'Georgia, serif', 400);
}

// ---- screens ------------------------------------------------------------------
function button(ctx, g, id, label, x, y, w, h, primary = false) {
  const hover = g.mouse.x >= x && g.mouse.x <= x + w && g.mouse.y >= y && g.mouse.y <= y + h;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 11);
  ctx.fillStyle = primary ? (hover ? '#ff9a4a' : '#e8642c') : (hover ? 'rgba(255,217,138,0.28)' : 'rgba(26,16,22,0.66)');
  ctx.fill();
  ctx.strokeStyle = primary ? '#ffd98a' : EDGE;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  text(ctx, label, x + w / 2, y + h / 2 + 1, 18, primary ? '#fff6e2' : INK, 'center');
  g.buttons.push({ id, x, y, w, h });
}

export function drawMenu(ctx, g) {
  const { W, H } = g;
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, 'rgba(18,12,34,0.42)');
  grad.addColorStop(0.55, 'rgba(18,12,34,0.10)');
  grad.addColorStop(1, 'rgba(18,10,20,0.66)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  text(ctx, 'EMBERLINE MAIL Co. PRESENTS', W / 2, H * 0.115, 14, '#ffb03c', 'center');
  ctx.save();
  ctx.shadowColor = 'rgba(20,8,20,0.85)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 4;
  text(ctx, 'EMBERLINE', W / 2, H * 0.20, Math.min(96, W * 0.085), '#ffe9bb', 'center');
  text(ctx, '— Canyon Mail Run —', W / 2, H * 0.20 + Math.min(62, W * 0.052), Math.min(34, W * 0.03), '#ffb98a', 'center', 'Georgia, serif', 400);
  ctx.restore();

  const bw = Math.min(680, W * 0.86), bx = W / 2 - bw / 2, by = H * 0.415, bh = H * 0.295;
  panel(ctx, bx, by, bw, bh, 14);
  const lines = [
    ['Tonight’s route', 'Thread 5 lantern arches and drop mail on 3 lit pads,'],
    ['', 'then land back at the depot before dark (6:00).'],
    ['Mind the ship', 'Fuel burns fast at full throttle. Hard arrivals bend the hull.'],
    ['', 'Land at the depot any time to refuel, repair and reload.'],
    ['Fly her', 'Mouse steers · wheel or Shift/Ctrl throttle · SPACE drops a parcel'],
    ['', 'Arrows/WASD fly · C cockpit · F flaps · P pause · R restart · M mute'],
  ];
  lines.forEach(([head, body], i) => {
    const y = by + 34 + i * (bh - 52) / 5.4;
    if (head) text(ctx, head.toUpperCase(), bx + 26, y, 12.5, '#ffb03c');
    text(ctx, body, bx + 168, y, 15, INK, 'left', 'Georgia, serif', 400);
  });

  button(ctx, g, 'start', '✈  TAKE OFF', W / 2 - 150, by + bh + 22, 300, 54, true);
  if (g.best > 0) text(ctx, `Best score ${g.best}`, W / 2, by + bh + 100, 14, DIM, 'center');
  text(ctx, 'Throttle up with the wheel, rotate at 55 kt, follow the green diamond.',
       W / 2, H - 22, 13, 'rgba(255,236,205,0.75)', 'center', 'Georgia, serif', 400);
}

export function drawPause(ctx, g) {
  const { W, H } = g;
  ctx.fillStyle = 'rgba(14,10,24,0.58)';
  ctx.fillRect(0, 0, W, H);
  text(ctx, 'PAUSED', W / 2, H * 0.34, 46, '#ffe9bb', 'center');
  text(ctx, 'The mail waits for no one — except now.', W / 2, H * 0.34 + 44, 16, DIM, 'center', 'Georgia, serif', 400);
  button(ctx, g, 'resume', 'RESUME FLIGHT', W / 2 - 140, H * 0.47, 280, 50, true);
  button(ctx, g, 'restart', 'RESTART ROUTE', W / 2 - 140, H * 0.47 + 66, 280, 50);
  button(ctx, g, 'menu', 'BACK TO MENU', W / 2 - 140, H * 0.47 + 132, 280, 50);
}

export function drawEnd(ctx, g) {
  const { W, H } = g;
  ctx.fillStyle = g.mode === 'won' ? 'rgba(16,20,26,0.52)' : 'rgba(24,8,14,0.62)';
  ctx.fillRect(0, 0, W, H);
  const won = g.mode === 'won';
  text(ctx, won ? 'MAIL DELIVERED' : 'FLIGHT OVER', W / 2, H * 0.20, 52,
       won ? '#aef0c0' : '#ffb0a0', 'center');
  text(ctx, g.endReason, W / 2, H * 0.20 + 46, 17, INK, 'center', 'Georgia, serif', 400);

  const bw = Math.min(520, W * 0.84), bx = W / 2 - bw / 2, by = H * 0.335, bh = 216;
  panel(ctx, bx, by, bw, bh, 14);
  const rows = [
    ['Arches threaded', `${g.stats.arches} / 5`],
    ['Parcels delivered', `${g.stats.drops} / 3`],
    ['Parcels missed', String(g.stats.misses)],
    ['Landings', String(g.stats.landings)],
    ['Fuel remaining', Math.round(g.fuel) + '%'],
    ['Hull remaining', Math.round(g.hull) + '%'],
  ];
  rows.forEach(([label, value], i) => {
    const y = by + 30 + i * 27;
    text(ctx, label, bx + 28, y, 15, DIM, 'left', 'Georgia, serif', 400);
    text(ctx, value, bx + bw - 28, y, 15, INK, 'right', '"Courier New", monospace');
  });
  ctx.strokeStyle = EDGE; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(bx + 28, by + bh - 42); ctx.lineTo(bx + bw - 28, by + bh - 42); ctx.stroke();
  text(ctx, 'FINAL SCORE', bx + 28, by + bh - 20, 13, '#ffb03c');
  text(ctx, String(g.score), bx + bw - 28, by + bh - 20, 24, '#ffe9bb', 'right', '"Courier New", monospace');
  if (g.newBest) text(ctx, '★ NEW BEST ★', W / 2, by + bh + 26, 16, '#7fe8a8', 'center');

  button(ctx, g, 'restart', '✈  FLY AGAIN', W / 2 - 260, by + bh + 48, 250, 52, true);
  button(ctx, g, 'menu', 'MENU', W / 2 + 10, by + bh + 48, 250, 52);
}
