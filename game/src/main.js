// main.js — Emberline: Canyon Mail Run. Game state, flight model, input,
// route logic (arches, parcel drops, landings, refuel/repair), particles,
// and the ?shot= scenes used for the entry screenshots. Rendering lives in
// render.js, the HUD and screens in hud.js, sound in audio.js.

import { WORLD, ROUTE, terrainHeight, onRunway, RUNWAY_Y, clamp, lerp } from './world.js';
import { drawScene, objectiveOf } from './render.js';
import { drawHud, drawMenu, drawPause, drawEnd } from './hud.js';
import { SoundBank } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const sound = new SoundBank();
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');

const G = {
  W: 1280, H: 720, mode: 'menu', time: 0, sunset: 360,
  plane: null, cam: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, mode: 'chase' },
  leg: 0, score: 0, combo: 0, fuel: 100, hull: 100, parcels: 5,
  parcelList: [], particles: [], toast: null, sight: null,
  wind: { x: 0, z: 0 }, stall: false, terrainWarn: false, sinkRate: 0,
  groundY: RUNWAY_Y, targetScreen: null, targetDist: 0, sightScreen: null,
  buttons: [], mouse: { x: -99, y: -99, active: false }, keys: new Set(),
  best: 0, newBest: false, endReason: '', propAngle: 0, shake: 0,
  stats: { arches: 0, drops: 0, misses: 0, landings: 0 },
  prevArchSide: null, refuelMsgAt: -99, stallHornAt: -99, shot: SHOT,
};
try { G.best = Number(localStorage.getItem('emberline-best')) || 0; } catch { G.best = 0; }

function freshPlane() {
  return {
    x: WORLD.depot.x, y: RUNWAY_Y + 2.1, z: WORLD.depot.z - 240,
    heading: 0, pitch: 0, roll: 0, speed: 0, throttle: 0,
    onGround: true, flaps: false, vy: 0,
  };
}

function resetRun() {
  G.plane = freshPlane();
  G.leg = 0; G.score = 0; G.combo = 0;
  G.fuel = 100; G.hull = 100; G.parcels = 5;
  G.parcelList = []; G.particles = []; G.toast = null;
  G.sunset = 360; G.newBest = false; G.prevArchSide = null;
  G.stats = { arches: 0, drops: 0, misses: 0, landings: 0 };
  G.cam.mode = 'chase';
  snapCamera();
}
G.plane = freshPlane();

function toast(title, sub = '', life = 2.6) {
  G.toast = { title, sub, life, until: G.time + life };
  if (statusEl) statusEl.textContent = title + (sub ? '. ' + sub : '');
}

// ---- camera -----------------------------------------------------------------
function snapCamera() {
  const p = G.plane;
  G.cam.x = p.x - Math.sin(p.heading) * 30;
  G.cam.y = p.y + 9;
  G.cam.z = p.z - Math.cos(p.heading) * 30;
  G.cam.yaw = p.heading; G.cam.pitch = -0.06; G.cam.roll = 0;
}
function angleLerp(a, b, t) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
function updateCamera(dt) {
  const p = G.plane;
  if (G.mode === 'menu') {
    // slow orbit over the depot at dusk, mailplane parked on the strip
    const a = G.time * 0.055 + 2.4;
    G.cam.x = WORLD.depot.x + Math.sin(a) * 330;
    G.cam.z = WORLD.depot.z + Math.cos(a) * 330;
    G.cam.y = 205 + Math.sin(G.time * 0.13) * 26;
    G.cam.yaw = Math.atan2(WORLD.depot.x - G.cam.x, WORLD.depot.z - G.cam.z);
    G.cam.pitch = -0.30;
    G.cam.roll = Math.sin(G.time * 0.1) * 0.03;
    return;
  }
  if (G.cam.mode === 'cockpit') {
    const f = { x: Math.sin(p.heading) * Math.cos(p.pitch), y: Math.sin(p.pitch),
                z: Math.cos(p.heading) * Math.cos(p.pitch) };
    G.cam.x = p.x + f.x * 1.1; G.cam.y = p.y + 1.55 + f.y; G.cam.z = p.z + f.z * 1.1;
    G.cam.yaw = p.heading; G.cam.pitch = p.pitch; G.cam.roll = p.roll;
  } else {
    const back = 24 + p.speed * 0.075;
    const tx = p.x - Math.sin(p.heading) * back;
    const tz = p.z - Math.cos(p.heading) * back;
    const ty = p.y + 6.4 - Math.sin(p.pitch) * 9;
    const k = 1 - Math.exp(-dt * 4.2);
    G.cam.x = lerp(G.cam.x, tx, k);
    G.cam.y = lerp(G.cam.y, Math.max(ty, terrainHeight(tx, tz) + 4), k);
    G.cam.z = lerp(G.cam.z, tz, k);
    G.cam.yaw = angleLerp(G.cam.yaw, p.heading, 1 - Math.exp(-dt * 3.4));
    G.cam.pitch = lerp(G.cam.pitch, p.pitch * 0.55 - 0.045, 1 - Math.exp(-dt * 3.6));
    G.cam.roll = lerp(G.cam.roll, p.roll * 0.52, 1 - Math.exp(-dt * 3.2));
  }
  if (G.shake > 0.003) {
    G.cam.y += (Math.random() - 0.5) * G.shake;
    G.cam.roll += (Math.random() - 0.5) * G.shake * 0.05;
  }
}

// ---- particles ----------------------------------------------------------------
function puff(x, y, z, n, colour, size, alpha, life, spread = 3, rise = 2) {
  for (let i = 0; i < n; i++) {
    G.particles.push({
      x: x + (Math.random() - 0.5) * spread, y: y + Math.random() * 1.5,
      z: z + (Math.random() - 0.5) * spread,
      vx: (Math.random() - 0.5) * 4, vy: Math.random() * rise, vz: (Math.random() - 0.5) * 4,
      age: 0, life: life * (0.6 + Math.random() * 0.7), size, alpha, colour,
    });
  }
}
function updateParticles(dt) {
  for (const pt of G.particles) {
    pt.age += dt;
    pt.x += (pt.vx + G.wind.x * 0.4) * dt;
    pt.y += pt.vy * dt;
    pt.z += (pt.vz + G.wind.z * 0.4) * dt;
  }
  G.particles = G.particles.filter(pt => pt.age < pt.life);
}

// ---- flight model ---------------------------------------------------------------
function updateWind() {
  // evening katabatic flow off the western rim, gusting
  const gust = 1 + 0.45 * Math.sin(G.time * 0.37) + 0.25 * Math.sin(G.time * 1.13 + 2);
  G.wind.x = 4.6 * gust;
  G.wind.z = -2.1 * gust;
}

function controlInputs() {
  const k = G.keys;
  let rollIn = 0, pitchIn = 0;
  if (k.has('arrowleft') || k.has('a')) rollIn -= 1;
  if (k.has('arrowright') || k.has('d')) rollIn += 1;
  if (k.has('arrowdown') || k.has('s')) pitchIn += 1;   // pull: nose up
  if (k.has('arrowup') || k.has('w')) pitchIn -= 1;     // push: nose down
  if (G.mouse.active && rollIn === 0 && pitchIn === 0) {
    const nx = (G.mouse.x / G.W) * 2 - 1;
    const ny = (G.mouse.y / G.H) * 2 - 1;
    rollIn = clamp(nx * 1.7, -1, 1);
    pitchIn = clamp(-ny * 1.5, -1, 1);
    if (Math.abs(nx) < 0.05) rollIn = 0;
    if (Math.abs(ny) < 0.05) pitchIn = 0;
  }
  return { rollIn, pitchIn };
}

function updateFlight(dt) {
  const p = G.plane;
  const { rollIn, pitchIn } = controlInputs();

  // throttle keys
  if (G.keys.has('shift')) p.throttle = clamp(p.throttle + dt * 0.55, 0, 1);
  if (G.keys.has('control')) p.throttle = clamp(p.throttle - dt * 0.55, 0, 1);

  // fuel burn: gentle at cruise, thirsty at full chat
  if (G.fuel > 0) {
    G.fuel = Math.max(0, G.fuel - dt * (0.085 + p.throttle * p.throttle * 0.34));
  }
  const power = G.fuel > 0 ? p.throttle : 0;

  const stallSpeed = p.flaps ? 19 : 24;
  G.stall = !p.onGround && p.speed < stallSpeed;
  if (G.stall && G.time - G.stallHornAt > 0.9) {
    G.stallHornAt = G.time;
    sound.stallHorn();
  }

  if (p.onGround) {
    // ground roll: engine vs drag vs brakes, rudder steering, rotate to fly
    const accel = power * 11.5 - p.speed * 0.055 - (G.keys.has('b') ? 9 : 0)
                - (p.flaps ? p.speed * 0.02 : 0);
    p.speed = Math.max(0, p.speed + accel * dt);
    p.heading += rollIn * clamp(p.speed / 26, 0, 1) * 0.5 * dt * (p.speed > 0.5 ? 1 : 0);
    p.roll = lerp(p.roll, rollIn * 0.05, dt * 5);
    p.pitch = lerp(p.pitch, 0.02, dt * 4);
    p.x += Math.sin(p.heading) * p.speed * dt;
    p.z += Math.cos(p.heading) * p.speed * dt;
    const gy = onRunway(p.x, p.z) ? RUNWAY_Y : terrainHeight(p.x, p.z);
    p.y = gy + 2.1;
    G.sinkRate = 0;
    if (p.speed > 14 && Math.random() < 0.55) {
      puff(p.x - Math.sin(p.heading) * 4, gy + 0.6, p.z - Math.cos(p.heading) * 4,
           1, 'rgba(226,182,130,1)', 1.6, 0.32, 1.1, 2.5, 1.6);
    }
    if (pitchIn > 0.25 && p.speed > stallSpeed + 3.5) {
      p.onGround = false;
      p.pitch = 0.16;
      toast('Airborne', 'Follow the green diamond to ' + objectiveOf(G).name, 2.2);
    }
    // parked on the strip: the ground crew refuels, patches and reloads
    if (p.speed < 2.5 && onRunway(p.x, p.z) && G.leg > 0 || (p.speed < 2.5 && onRunway(p.x, p.z) && (G.fuel < 99 || G.hull < 99 || G.parcels < 5))) {
      const before = G.fuel;
      G.fuel = Math.min(100, G.fuel + dt * 16);
      G.hull = Math.min(100, G.hull + dt * 11);
      if (G.parcels < 5 && G.fuel > 96) G.parcels = 5;
      if (before < 96 && G.fuel >= 96 && G.time - G.refuelMsgAt > 8) {
        G.refuelMsgAt = G.time;
        sound.refuelClank();
        toast('Refuelled & patched', 'Parcels reloaded — throttle up when ready', 2.6);
      }
    }
    // rolling off the strip into rough country at speed bends things
    if (!onRunway(p.x, p.z) && p.speed > 26) {
      G.hull -= dt * 7;
      G.shake = Math.max(G.shake, 0.35);
      if (G.hull <= 0) return endFlight(false, 'You tore the gear off in the scrub.');
    }
  } else {
    // airborne: bank to turn, pitch trades speed for height
    const authority = clamp(p.speed / 42, 0.35, 1.15);
    const targetRoll = rollIn * 1.02;
    p.roll += clamp(targetRoll - p.roll, -dt * 2.6 * authority, dt * 2.6 * authority);
    const turnRate = Math.tan(clamp(p.roll, -1.15, 1.15)) * 9.8 / Math.max(p.speed, 16);
    p.heading += turnRate * dt * 0.92;
    const targetPitch = pitchIn * 0.52 - (G.stall ? 0.34 : 0);
    p.pitch += clamp(targetPitch - p.pitch, -dt * 1.5 * authority, dt * 1.5 * authority);
    p.pitch = clamp(p.pitch, -0.85, 0.75);

    const thrust = power * 15.5;
    const drag = 0.0042 * p.speed * p.speed * (p.flaps ? 1.55 : 1)
               + Math.abs(p.roll) * 1.7;
    const gravityAlong = -Math.sin(p.pitch) * 9.8;
    p.speed = clamp(p.speed + (thrust - drag + gravityAlong) * dt, 6, 96);

    const liftSink = G.stall ? -(stallSpeed - p.speed) * 0.85 : 0;
    const vy = Math.sin(p.pitch) * p.speed * 0.94 + liftSink;
    G.sinkRate = vy;
    p.vy = vy;
    p.x += (Math.sin(p.heading) * Math.cos(p.pitch) * p.speed + G.wind.x) * dt;
    p.z += (Math.cos(p.heading) * Math.cos(p.pitch) * p.speed + G.wind.z) * dt;
    p.y += vy * dt;
    p.y = Math.min(p.y, 980);
    // soft world edge: rim mountains push you back
    const edge = Math.max(Math.abs(p.x), Math.abs(p.z));
    if (edge > WORLD.half - 60) {
      p.heading += dt * 0.55 * (Math.sin(p.heading) * Math.sign(p.x) > 0 ? 1 : -1);
      if (edge > WORLD.half + 200) { p.x = clamp(p.x, -WORLD.half, WORLD.half); p.z = clamp(p.z, -WORLD.half, WORLD.half); }
    }
    // exhaust puffs
    if (power > 0.12 && Math.random() < power * 0.8) {
      puff(p.x - Math.sin(p.heading) * 5, p.y - 0.6, p.z - Math.cos(p.heading) * 5,
           1, 'rgba(210,190,180,1)', 0.85, 0.20, 0.9, 0.8, 0.4);
    }
    G.shake = G.stall ? 0.22 : Math.max(0, G.shake - dt * 1.6);

    // ground contact
    const gy = onRunway(p.x, p.z) ? RUNWAY_Y : terrainHeight(p.x, p.z);
    G.groundY = gy;
    if (p.y <= gy + 2.1) return touchDown(gy);
  }

  G.groundY = onRunway(p.x, p.z) ? RUNWAY_Y : terrainHeight(p.x, p.z);
  const agl = p.y - G.groundY;
  G.terrainWarn = !p.onGround && agl < 95 && G.sinkRate < -3.5 && !onRunway(p.x, p.z);
  G.propAngle += dt * (4 + (G.fuel > 0 ? p.throttle : 0) * 46 + p.speed * 0.12);
  sound.updateFlight(p.throttle, p.speed, G.fuel > 0 && (p.throttle > 0.02 || !p.onGround));
}

function touchDown(gy) {
  const p = G.plane;
  const sink = -G.sinkRate;
  const onStrip = onRunway(p.x, p.z);
  const headingErr = Math.abs(((p.heading % Math.PI) + Math.PI) % Math.PI);
  const aligned = Math.min(headingErr, Math.PI - headingErr) < 0.42;
  p.y = gy + 2.1;

  if (gy < WORLD.waterY + 3) {
    puff(p.x, gy + 2, p.z, 42, 'rgba(150,220,220,1)', 2.4, 0.6, 1.4, 7, 6);
    return endFlight(false, 'You ditched in the river gorge. The mail is soggy.');
  }
  if (sink > 9.5 || Math.abs(p.roll) > 0.85 || p.pitch < -0.42) {
    puff(p.x, gy + 2, p.z, 46, 'rgba(255,150,80,1)', 2.6, 0.65, 1.6, 8, 5);
    puff(p.x, gy + 3, p.z, 30, 'rgba(70,56,60,1)', 3.0, 0.55, 2.4, 6, 4);
    sound.crash();
    G.shake = 1.4;
    return endFlight(false, sink > 9.5
      ? 'You arrived like a dropped piano. The depot crew winces.'
      : 'A wingtip caught and she cartwheeled.');
  }
  // a landing (possibly a rough one)
  const rough = !onStrip || !aligned;
  let damage = 0;
  if (sink > 4.2) damage += (sink - 4.2) * 6;
  if (rough) damage += 9 + p.speed * 0.14;
  if (p.speed > 58) damage += (p.speed - 58) * 0.5;
  G.hull -= damage;
  G.stats.landings++;
  p.onGround = true;
  p.pitch = 0.02;
  G.sinkRate = 0;
  puff(p.x, gy + 0.8, p.z, 22, 'rgba(232,196,150,1)', 2.0, 0.45, 1.3, 5, 2.4);
  if (damage > 16) { sound.scrape(); G.shake = 0.7; }
  else sound.missThud();

  if (G.hull <= 0) return endFlight(false, 'The airframe gave up on that arrival.');

  if (onStrip && aligned) {
    const grease = sink < 2.2 && p.speed < 46;
    const bonus = grease ? 450 : 180;
    G.score += bonus;
    toast(grease ? 'Greased it on!' : 'Down at the depot',
          `+${bonus} · roll to a stop to refuel, repair, reload`, 2.8);
    if (G.leg >= ROUTE.length) {
      // home: win once she rolls to a stop (checked in update)
      G.homeLanding = true;
    }
  } else if (onStrip) {
    toast('Across the strip!', 'Mind the lanterns — straighten her up', 2.6);
  } else {
    toast('Rough-field landing', `Hull −${Math.round(damage)} · throttle up to climb out, or the route ends here`, 3.0);
    if (G.fuel <= 0) return endFlight(false, 'Engine out and down in the desert. A long walk home.');
  }
}

// ---- route logic --------------------------------------------------------------
function updateRoute(dt) {
  const p = G.plane;
  const obj = objectiveOf(G);

  // parcel sight: where a parcel released now would land
  if (obj.kind === 'drop' && !p.onGround) {
    let sx = p.x, sy = p.y - 2, sz = p.z;
    let vx = Math.sin(p.heading) * p.speed, vy = G.sinkRate, vz = Math.cos(p.heading) * p.speed;
    for (let t = 0; t < 14; t += 0.12) {
      vy -= 13.5 * 0.12;
      const dragK = Math.exp(-0.55 * 0.12);
      vx = vx * dragK + G.wind.x * (1 - dragK);
      vz = vz * dragK + G.wind.z * (1 - dragK);
      vy = Math.max(vy, -11);
      sx += vx * 0.12; sy += vy * 0.12; sz += vz * 0.12;
      if (sy <= terrainHeight(sx, sz) + 0.5) break;
    }
    G.sight = { x: sx, y: terrainHeight(sx, sz) + 0.8, z: sz };
  } else {
    G.sight = null;
  }

  // arch threading: detect crossing the arch plane inside the ring
  if (obj.kind === 'arch' && !p.onGround) {
    const nx = Math.sin(obj.heading), nz = Math.cos(obj.heading);
    const side = (p.x - obj.x) * nx + (p.z - obj.z) * nz;
    if (G.prevArchSide !== null && Math.sign(side) !== Math.sign(G.prevArchSide) && Math.abs(side) < 90) {
      const radial = Math.hypot(
        (p.x - obj.x) * Math.cos(obj.heading) - (p.z - obj.z) * Math.sin(obj.heading),
        p.y - obj.y);
      if (radial < obj.r) {
        const centre = 1 - radial / obj.r;
        G.combo++;
        const points = Math.round((650 + centre * 750) * (1 + (G.combo - 1) * 0.25));
        G.score += points;
        G.stats.arches++;
        sound.archChime(G.combo);
        puff(obj.x, obj.y, obj.z, 26, 'rgba(255,214,130,1)', 1.5, 0.75, 1.2, obj.r * 1.2, 3);
        toast(centre > 0.78 ? 'Dead centre!' : 'Through the ' + obj.name,
              `+${points}${G.combo > 1 ? ' · combo ×' + G.combo : ''} · next: ${nextName()}`, 2.8);
        advanceLeg();
      } else if (radial < obj.r + 26) {
        toast('So close — outside the lanterns', 'Circle back and thread the ring', 2.4);
        G.combo = 0;
      }
    }
    G.prevArchSide = side;
  } else {
    G.prevArchSide = null;
  }

  // parcels in flight
  for (const parcel of G.parcelList) {
    parcel.vy = Math.max(parcel.vy - 13.5 * dt, -11);
    const dragK = Math.exp(-0.55 * dt);
    parcel.vx = parcel.vx * dragK + G.wind.x * (1 - dragK);
    parcel.vz = parcel.vz * dragK + G.wind.z * (1 - dragK);
    parcel.x += parcel.vx * dt;
    parcel.y += parcel.vy * dt;
    parcel.z += parcel.vz * dt;
    const gy = terrainHeight(parcel.x, parcel.z);
    if (parcel.y <= gy + 0.6) {
      parcel.landed = true;
      puff(parcel.x, gy + 1, parcel.z, 14, 'rgba(232,196,150,1)', 1.7, 0.5, 1.1, 4, 2);
      const target = objectiveOf(G);
      const dist = Math.hypot(parcel.x - target.x, parcel.z - target.z);
      if (target.kind === 'drop' && dist <= target.r) {
        const accuracy = 1 - dist / target.r;
        G.combo++;
        const points = Math.round((800 + accuracy * 900) * (1 + (G.combo - 1) * 0.25));
        G.score += points;
        G.stats.drops++;
        sound.deliveryBell(accuracy > 0.8);
        puff(target.x, target.y + 3, target.z, 30, 'rgba(170,240,190,1)', 1.6, 0.75, 1.3, target.r, 4);
        toast(accuracy > 0.8 ? 'Right in the lanterns!' : 'Delivered to ' + target.name,
              `+${points}${G.combo > 1 ? ' · combo ×' + G.combo : ''} · next: ${nextName()}`, 3.0);
        advanceLeg();
      } else {
        G.stats.misses++;
        G.combo = 0;
        sound.missThud();
        toast(target.kind === 'drop' ? 'Parcel in the scrub' : 'Parcel away',
              target.kind === 'drop'
                ? `${Math.round(dist)} m from the pad · ${G.parcels} parcel${G.parcels === 1 ? '' : 's'} left`
                : 'That one was not on tonight’s route', 2.8);
      }
    }
  }
  G.parcelList = G.parcelList.filter(parcel => !parcel.landed);

  // home and stopped: route complete
  if (G.homeLanding && p.onGround && p.speed < 2.5 && onRunway(p.x, p.z)) {
    const timeBonus = Math.round(G.sunset) * 6;
    const shipBonus = Math.round(G.fuel * 4 + G.hull * 6);
    G.score += timeBonus + shipBonus;
    endFlight(true,
      `Every letter home before dark. Daylight bonus +${timeBonus}, ship kept whole +${shipBonus}.`);
  }
}

function nextName() {
  const next = ROUTE[G.leg + 1];
  return next ? next.name : 'home to the depot';
}
function advanceLeg() {
  G.leg++;
  G.prevArchSide = null;
  if (G.leg >= ROUTE.length) {
    setTimeout(() => { if (G.mode === 'flying') toast('Route complete', 'Bring her home to the depot strip', 3.2); }, 2900);
  }
}

function dropParcel() {
  const p = G.plane;
  if (G.mode !== 'flying' || p.onGround) return;
  if (G.parcels <= 0) {
    toast('No parcels aboard', 'Land at the depot to reload', 2.4);
    return;
  }
  G.parcels--;
  G.parcelList.push({
    x: p.x, y: p.y - 2.2, z: p.z,
    vx: Math.sin(p.heading) * p.speed, vy: G.sinkRate - 1,
    vz: Math.cos(p.heading) * p.speed, landed: false,
  });
  sound.parcelDrop();
}

function endFlight(won, reason) {
  if (G.mode !== 'flying') return;
  G.mode = won ? 'won' : 'over';
  G.endReason = reason;
  G.homeLanding = false;
  sound.updateFlight(0, 0, false);
  if (won) sound.fanfare();
  if (G.score > G.best) {
    G.best = G.score;
    G.newBest = true;
    try { localStorage.setItem('emberline-best', String(G.best)); } catch { /* private mode */ }
  }
  if (statusEl) statusEl.textContent = (won ? 'Mail delivered. ' : 'Flight over. ') + reason;
}

// ---- input ---------------------------------------------------------------------
function startFlight() {
  sound.unlock();
  resetRun();
  G.mode = 'flying';
  toast('Throttle up — rotate at 55 kt', 'Wheel or Shift for power, pull back (S / mouse down) to lift off', 3.6);
}
function toMenu() {
  G.mode = 'menu';
  G.plane = freshPlane();
  G.plane.x = WORLD.depot.x + 26;
  G.plane.z = WORLD.depot.z - 60;
  G.plane.heading = 0.5;
  sound.updateFlight(0, 0, false);
}
toMenu();

canvas.addEventListener('pointermove', e => {
  const rect = canvas.getBoundingClientRect();
  G.mouse.x = (e.clientX - rect.left) / rect.width * G.W;
  G.mouse.y = (e.clientY - rect.top) / rect.height * G.H;
  if (e.pointerType === 'mouse') G.mouse.active = true;
});
canvas.addEventListener('pointerdown', e => {
  sound.unlock();
  const rect = canvas.getBoundingClientRect();
  const mx = (e.clientX - rect.left) / rect.width * G.W;
  const my = (e.clientY - rect.top) / rect.height * G.H;
  G.mouse.x = mx; G.mouse.y = my; G.mouse.active = true;
  for (const b of G.buttons) {
    if (mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) {
      sound.click();
      if (b.id === 'start' || b.id === 'restart') startFlight();
      else if (b.id === 'resume') G.mode = 'flying';
      else if (b.id === 'menu') toMenu();
      return;
    }
  }
});
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  if (G.mode === 'flying') {
    G.plane.throttle = clamp(G.plane.throttle - Math.sign(e.deltaY) * 0.07, 0, 1);
  }
}, { passive: false });

window.addEventListener('keydown', e => {
  const key = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) e.preventDefault();
  sound.unlock();
  if (key === 'enter') {
    if (G.mode === 'menu' || G.mode === 'over' || G.mode === 'won') startFlight();
    return;
  }
  if (key === 'p' || key === 'escape') {
    if (G.mode === 'flying') G.mode = 'paused';
    else if (G.mode === 'paused') G.mode = 'flying';
    return;
  }
  if (key === 'r' && (G.mode === 'flying' || G.mode === 'paused' || G.mode === 'over' || G.mode === 'won')) {
    startFlight();
    return;
  }
  if (key === 'm') {
    sound.setMuted(!sound.muted);
    toast(sound.muted ? 'Sound off' : 'Sound on', '', 1.2);
    return;
  }
  if (G.mode !== 'flying') return;
  if (key === ' ') { dropParcel(); return; }
  if (key === 'c' || key === 'v') {
    G.cam.mode = G.cam.mode === 'chase' ? 'cockpit' : 'chase';
    if (G.cam.mode === 'chase') snapCamera();
    toast(G.cam.mode === 'cockpit' ? 'Cockpit view' : 'Chase view', '', 1.2);
    return;
  }
  if (key === 'f') {
    G.plane.flaps = !G.plane.flaps;
    toast(G.plane.flaps ? 'Flaps down' : 'Flaps up',
          G.plane.flaps ? 'Slower stall, more drag — for landing' : '', 1.4);
    return;
  }
  G.keys.add(key);
});
window.addEventListener('keyup', e => G.keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => {
  G.keys.clear();
  if (G.mode === 'flying' && !SHOT) G.mode = 'paused';
});

// ---- screenshot scenes -----------------------------------------------------------
// ?shot=chase|cockpit|drop|menu freezes a composed, honest frame of the game.
function setupShot(name) {
  resetRun();
  const p = G.plane;
  G.time = 42;
  if (name === 'menu') {
    toMenu();
    G.time = 42;
    updateWind();
    updateCamera(0.016);
    return;
  }
  G.mode = 'flying';
  if (name === 'chase') {
    // threading toward the River Gate arch over the gorge
    G.leg = 2;
    p.x = 240 - Math.sin(0.55) * 285 + Math.cos(0.55) * 34;
    p.z = -260 - Math.cos(0.55) * 285 - Math.sin(0.55) * 34; p.y = 164;
    p.heading = 0.55;
    p.pitch = 0.02; p.roll = -0.30; p.speed = 57; p.throttle = 0.72;
    p.onGround = false;
    G.score = 2840; G.combo = 2; G.fuel = 81; G.hull = 100; G.parcels = 5;
    G.stats.arches = 1; G.stats.drops = 1;
    G.sunset = 298;
    toast('Through the First Arch', '+1,240 · combo ×2 · next: River Gate', 99);
  } else if (name === 'cockpit') {
    // final approach to the depot strip, route complete, flaps down
    G.leg = ROUTE.length;
    p.x = 12; p.z = -2840; p.y = 152;
    p.heading = Math.atan2(0 - p.x, WORLD.depot.z - p.z);
    p.pitch = -0.055; p.roll = 0.05; p.speed = 36; p.throttle = 0.34;
    p.onGround = false; p.flaps = true;
    G.cam.mode = 'cockpit';
    G.score = 9120; G.combo = 4; G.fuel = 38; G.hull = 92; G.parcels = 2;
    G.stats = { arches: 5, drops: 3, misses: 1, landings: 1 };
    G.sunset = 96;
    G.sinkRate = -2.6;
    toast('Route complete', 'Bring her home to the depot strip', 99);
  } else if (name === 'drop') {
    // parcel away over Coyote Wells, sight on the pad
    G.leg = 4;
    const pad = ROUTE[4];
    p.x = pad.x - 212; p.z = pad.z - 212; p.y = pad.y + 152;
    p.heading = Math.atan2(pad.x - p.x, pad.z - p.z);
    p.pitch = -0.17; p.roll = 0.20; p.speed = 49; p.throttle = 0.58;
    p.onGround = false;
    G.score = 5310; G.combo = 3; G.fuel = 63; G.hull = 100; G.parcels = 3;
    G.stats.arches = 3; G.stats.drops = 1;
    G.sunset = 224;
    G.parcelList.push({
      x: pad.x - 148, y: pad.y + 104, z: pad.z - 148,
      vx: 14, vy: -10.5, vz: 14, landed: false,
    });
    toast('Parcel away', 'Watch the sight — green means in the lanterns', 99);
  }
  updateWind();
  snapCamera();
  // settle the chase camera behind the plane
  for (let i = 0; i < 90; i++) updateCamera(1 / 30);
  G.sinkRate = name === 'cockpit' ? -2.6 : Math.sin(p.pitch) * p.speed;
  G.groundY = terrainHeight(p.x, p.z);
  updateRoute(0.0001);
  if (G.toast) G.toast.until -= 1;   // mid-toast, fully faded in
}
if (SHOT) setupShot(SHOT);

// ---- main loop ---------------------------------------------------------------------
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  G.W = window.innerWidth;
  G.H = window.innerHeight;
  canvas.width = Math.round(G.W * dpr);
  canvas.height = Math.round(G.H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();
if (SHOT) {
  G.W = 1280; G.H = 720; canvas.width = 1280; canvas.height = 720;
  canvas.style.width = '1280px'; canvas.style.height = '720px';
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  if (SHOT) dt = 0;                       // frozen composed frame
  G.buttons = [];

  if (dt > 0) {
    G.time += dt;
    updateWind();
    if (G.mode === 'flying') {
      G.sunset -= dt;
      if (G.sunset <= 0) {
        G.sunset = 0;
        if (!G.plane.onGround) endFlight(false, 'Dark caught you over the canyon. The lanterns below are not a runway.');
        else if (G.leg < ROUTE.length) endFlight(false, 'Night fell with mail still aboard.');
      }
      if (G.mode === 'flying') {
        updateFlight(dt);
        if (G.mode === 'flying') updateRoute(dt);
      }
    }
    updateParticles(dt);
    updateCamera(dt);
  }

  drawScene(ctx, G);
  if (G.mode === 'menu') drawMenu(ctx, G);
  else {
    drawHud(ctx, G);
    if (G.mode === 'paused') drawPause(ctx, G);
    if (G.mode === 'over' || G.mode === 'won') drawEnd(ctx, G);
  }
}
requestAnimationFrame(frame);
