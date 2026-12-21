// hud.js — the lit instruments: attitude ball, airspeed and altitude tapes,
// compass ribbon, engine cluster, minimap and the objective banner. Drawn
// on a 2D overlay above the WebGL scene; the cockpit view swaps the tapes
// for round steam gauges behind a glareshield.

import { WORLD, terrainHeight } from './world.js';
import { headingDeg, knots, feet, stallSpeedNow, PLANE } from './flight.js';
import { formatTime } from './missions.js';
import { projectPoint } from './render3d.js';

const AMBER = '#ffb84d';
const CYAN = '#6fe3ff';
const GREEN = '#7dff9a';
const RED = '#ff5a4d';
const PANEL = 'rgba(8, 16, 26, 0.62)';
const PANEL_EDGE = 'rgba(140, 200, 235, 0.35)';

function panel(g, x, y, w, h, r = 10) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fillStyle = PANEL;
  g.fill();
  g.strokeStyle = PANEL_EDGE;
  g.lineWidth = 1;
  g.stroke();
}

function label(g, text, x, y, size = 11, color = '#b9d6e8', align = 'center', weight = 600) {
  g.font = `${weight} ${size}px system-ui, sans-serif`;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.fillStyle = color;
  g.fillText(text, x, y);
}

export function drawHud(g, w, h, s, sortie, scene, view, time) {
  drawCompassRibbon(g, w, s, sortie);
  drawObjectiveBanner(g, w, s, sortie);
  if (view === 'cockpit') {
    drawCockpitFrame(g, w, h, s, time);
  } else {
    drawSpeedTape(g, 26, h / 2, s);
    drawAltitudeTape(g, w - 26, h / 2, s);
    drawAttitudeBall(g, 118, h - 108, 62, s);
    drawEngineCluster(g, w / 2, h - 46, s);
    drawMinimap(g, w - 118, h - 108, 62, s, sortie);
  }
  drawRingMarker(g, w, h, s, sortie, scene);
  drawGlidepath(g, w, h, s);
  drawWarnings(g, w, h, s, sortie, time);
  drawMessages(g, w, h, sortie, time);
}

function drawCompassRibbon(g, w, s, sortie) {
  const cx = w / 2, y = 30, halfW = Math.min(300, w * 0.3);
  panel(g, cx - halfW, 12, halfW * 2, 38, 8);
  const hdg = headingDeg(s);
  const pxPerDeg = halfW / 55;
  g.save();
  g.beginPath();
  g.rect(cx - halfW + 4, 14, halfW * 2 - 8, 34);
  g.clip();
  for (let d = -60; d <= 60; d += 5) {
    const deg = ((Math.round(hdg / 5) * 5 + d) % 360 + 360) % 360;
    const x = cx + (deg - hdg + (deg - hdg > 180 ? -360 : deg - hdg < -180 ? 360 : 0)) * pxPerDeg;
    if (x < cx - halfW || x > cx + halfW) continue;
    const major = deg % 30 === 0;
    g.strokeStyle = major ? '#e8f4ff' : 'rgba(185,214,232,0.55)';
    g.lineWidth = major ? 2 : 1;
    g.beginPath();
    g.moveTo(x, 40);
    g.lineTo(x, major ? 30 : 35);
    g.stroke();
    if (major) {
      const names = { 0: 'N', 30: '03', 60: '06', 90: 'E', 120: '12', 150: '15', 180: 'S', 210: '21', 240: '24', 270: 'W', 300: '30', 330: '33' };
      label(g, names[deg], x, 22, 12, deg === 0 ? AMBER : '#e8f4ff');
    }
  }
  // Objective bug on the ribbon.
  const target = sortie.rings[sortie.nextRing];
  if (target) {
    const bearing = (Math.atan2(target.x - s.x, -(target.z - s.z)) * 180 / Math.PI + 360) % 360;
    let rel = bearing - hdg;
    if (rel > 180) rel -= 360;
    if (rel < -180) rel += 360;
    const x = cx + Math.max(-halfW + 12, Math.min(halfW - 12, rel * pxPerDeg));
    g.fillStyle = '#ffd24d';
    g.beginPath();
    g.moveTo(x, 46); g.lineTo(x - 6, 36); g.lineTo(x + 6, 36);
    g.closePath(); g.fill();
  }
  g.restore();
  g.fillStyle = AMBER;
  g.beginPath();
  g.moveTo(cx, 48); g.lineTo(cx - 7, 38); g.lineTo(cx + 7, 38);
  g.closePath(); g.fill();
  label(g, String(Math.round(hdg)).padStart(3, '0') + '°', cx, 62, 13, AMBER);
}

function drawObjectiveBanner(g, w, s, sortie) {
  const m = sortie.mission;
  const target = sortie.rings[sortie.nextRing];
  let text;
  if (sortie.finished) text = 'SORTIE COMPLETE';
  else if (target) {
    const dist = Math.hypot(target.x - s.x, target.y - s.y, target.z - s.z);
    text = `RING ${sortie.nextRing + 1} / ${sortie.rings.length}   ·   ${Math.round(dist)} m`;
  } else if (sortie.rings.length) text = 'ALL RINGS — LAND ON RUNWAY 09';
  else text = m.name.toUpperCase();
  panel(g, w / 2 - 190, 78, 380, 34, 8);
  label(g, text, w / 2, 91, 15, '#ffe9b0', 'center', 700);
  const rival = sortie.rivalGap ? `   ·   RIVAL ${Math.round(sortie.rivalGap)} m` : '';
  const clock = (m.parTime
    ? `${formatTime(sortie.time)}  /  par ${formatTime(m.parTime)}`
    : formatTime(sortie.time)) + rival;
  label(g, clock, w / 2, 106, 11, '#b9d6e8');
  // Ring pips.
  if (sortie.rings.length) {
    const totalW = sortie.rings.length * 18;
    sortie.rings.forEach((ring, i) => {
      const x = w / 2 - totalW / 2 + i * 18 + 9;
      g.beginPath();
      g.arc(x, 126, 5.5, 0, Math.PI * 2);
      g.fillStyle = ring.passed ? GREEN : ring.missed ? RED : i === sortie.nextRing ? '#ffd24d' : 'rgba(185,214,232,0.4)';
      g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.4)';
      g.stroke();
    });
  }
}

function tape(g, x, cy, value, step, majorEvery, format, title, unit, color, warnBelow = null) {
  const wT = 74, hT = 250;
  const left = x - wT / 2;
  panel(g, left, cy - hT / 2, wT, hT, 10);
  label(g, title, x, cy - hT / 2 + 15, 10, '#8fb8d4');
  label(g, unit, x, cy + hT / 2 - 13, 10, '#8fb8d4');
  const pxPerUnit = hT / (step * 9);
  g.save();
  g.beginPath();
  g.rect(left + 3, cy - hT / 2 + 24, wT - 6, hT - 48);
  g.clip();
  const base = Math.round(value / step) * step;
  for (let i = -6; i <= 6; i++) {
    const v = base + i * step;
    if (v < 0) continue;
    const y = cy - (v - value) * pxPerUnit;
    const major = Math.round(v / step) % majorEvery === 0;
    g.strokeStyle = warnBelow !== null && v < warnBelow ? RED : 'rgba(185,214,232,0.7)';
    g.lineWidth = major ? 2 : 1;
    g.beginPath();
    g.moveTo(left + 8, y);
    g.lineTo(left + (major ? 24 : 17), y);
    g.stroke();
    if (major) label(g, format(v), left + 50, y, 12, warnBelow !== null && v < warnBelow ? RED : '#e8f4ff');
  }
  g.restore();
  // Current value box.
  g.beginPath();
  g.roundRect(left + 6, cy - 16, wT - 12, 32, 6);
  g.fillStyle = 'rgba(4, 10, 18, 0.92)';
  g.fill();
  g.strokeStyle = color;
  g.lineWidth = 1.6;
  g.stroke();
  label(g, format(Math.round(value)), x, cy, 19, color, 'center', 800);
}

function drawSpeedTape(g, x, cy, s) {
  const kt = knots(s.speed);
  const stallKt = knots(stallSpeedNow(s));
  tape(g, x + 37, cy, kt, 10, 2, (v) => String(v), 'AIRSPEED', 'knots',
    s.stalled ? RED : CYAN, stallKt);
  if (s.flaps) label(g, 'FLAPS', x + 37, cy + 148, 11, GREEN);
}

function drawAltitudeTape(g, x, cy, s) {
  const ft = feet(Math.max(0, s.y));
  tape(g, x - 37, cy, ft, 100, 5, (v) => v >= 1000 ? (v / 1000).toFixed(1) + 'k' : String(v),
    'ALTITUDE', 'feet', AMBER);
  const vsFpm = Math.round(s.vspeed * 196.85 / 10) * 10;
  label(g, (vsFpm >= 0 ? '▲ ' : '▼ ') + Math.abs(vsFpm) + ' fpm', x - 37, cy + 148, 11,
    vsFpm < -900 ? RED : '#b9d6e8');
}

export function drawAttitudeBall(g, cx, cy, r, s) {
  panel(g, cx - r - 12, cy - r - 12, (r + 12) * 2, (r + 12) * 2, 14);
  g.save();
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.clip();
  g.translate(cx, cy);
  g.rotate(-s.roll);
  const pitchPx = s.pitch * r * 1.15;
  const skyGrad = g.createLinearGradient(0, -r * 2, 0, pitchPx);
  skyGrad.addColorStop(0, '#2a6db4');
  skyGrad.addColorStop(1, '#7db8e8');
  g.fillStyle = skyGrad;
  g.fillRect(-r * 2, -r * 2, r * 4, r * 2 + pitchPx);
  const gndGrad = g.createLinearGradient(0, pitchPx, 0, r * 2);
  gndGrad.addColorStop(0, '#8a6a42');
  gndGrad.addColorStop(1, '#5c452a');
  g.fillStyle = gndGrad;
  g.fillRect(-r * 2, pitchPx, r * 4, r * 2 - pitchPx);
  g.fillStyle = '#ffffff';
  g.fillRect(-r * 2, pitchPx - 1.2, r * 4, 2.4);
  g.strokeStyle = 'rgba(255,255,255,0.85)';
  g.lineWidth = 1.6;
  for (const deg of [-20, -10, 10, 20]) {
    const y = pitchPx - deg * Math.PI / 180 * r * 1.15;
    const half = deg % 20 === 0 ? r * 0.34 : r * 0.2;
    g.beginPath();
    g.moveTo(-half, y); g.lineTo(half, y);
    g.stroke();
  }
  g.restore();
  // Fixed aircraft symbol.
  g.strokeStyle = '#ffd24d';
  g.lineWidth = 3.4;
  g.beginPath();
  g.moveTo(cx - r * 0.62, cy); g.lineTo(cx - r * 0.2, cy); g.lineTo(cx - r * 0.2, cy + 7);
  g.moveTo(cx + r * 0.62, cy); g.lineTo(cx + r * 0.2, cy); g.lineTo(cx + r * 0.2, cy + 7);
  g.stroke();
  g.fillStyle = '#ffd24d';
  g.beginPath(); g.arc(cx, cy, 3.4, 0, Math.PI * 2); g.fill();
  // Bank pointer.
  const bankA = -Math.PI / 2 + s.roll;
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.moveTo(cx + Math.cos(bankA) * (r - 2), cy + Math.sin(bankA) * (r - 2));
  g.lineTo(cx + Math.cos(bankA - 0.09) * (r - 13), cy + Math.sin(bankA - 0.09) * (r - 13));
  g.lineTo(cx + Math.cos(bankA + 0.09) * (r - 13), cy + Math.sin(bankA + 0.09) * (r - 13));
  g.closePath(); g.fill();
  label(g, 'ATTITUDE', cx, cy + r + 2, 9, '#8fb8d4');
}

function bar(g, x, y, w, frac, color, title, valueText) {
  label(g, title, x, y - 9, 9, '#8fb8d4', 'left');
  label(g, valueText, x + w, y - 9, 10, '#e8f4ff', 'right', 700);
  g.beginPath();
  g.roundRect(x, y, w, 9, 4);
  g.fillStyle = 'rgba(20, 36, 52, 0.9)';
  g.fill();
  g.beginPath();
  g.roundRect(x, y, Math.max(6, w * Math.max(0, Math.min(1, frac))), 9, 4);
  g.fillStyle = color;
  g.fill();
}

function drawEngineCluster(g, cx, cy, s) {
  const wP = 430, hP = 74;
  panel(g, cx - wP / 2, cy - hP / 2, wP, hP, 12);
  const x0 = cx - wP / 2 + 18;
  bar(g, x0, cy - 22, 180, s.throttle, AMBER, 'THROTTLE', Math.round(s.throttle * 100) + '%');
  bar(g, x0, cy + 12, 180, s.rpm, CYAN, 'RPM', Math.round(s.rpm * 2400) + '');
  bar(g, cx + 22, cy - 22, 180, s.fuel / PLANE.fuelCapacity,
    s.fuel < 18 ? RED : GREEN, 'FUEL', Math.round(s.fuel) + ' L');
  bar(g, cx + 22, cy + 12, 180, s.damage / 100,
    s.damage > 55 ? RED : '#e8a04d', 'DAMAGE', Math.round(s.damage) + '%');
  label(g, 'G ' + s.gLoad.toFixed(1), cx, cy - hP / 2 + 11, 10,
    s.gLoad > 3.6 ? RED : '#8fb8d4');
}

let minimapCache = null;
function minimapImage() {
  if (minimapCache) return minimapCache;
  const N = 144;
  const c = document.createElement('canvas');
  c.width = N; c.height = N;
  const g = c.getContext('2d');
  const img = g.createImageData(N, N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = (i / (N - 1) - 0.5) * WORLD.size;
    const z = (j / (N - 1) - 0.5) * WORLD.size;
    const hgt = terrainHeight(x, z);
    let r, gg, b;
    if (hgt < 0) { r = 16; gg = 52; b = 92; }
    else if (hgt < 3) { r = 196; gg = 178; b = 128; }
    else if (hgt < 90) { r = 62; gg = 116; b = 62; }
    else if (hgt < 260) { r = 92; gg = 112; b = 66; }
    else if (hgt < 560) { r = 128; gg = 116; b = 100; }
    else { r = 232; gg = 236; b = 242; }
    const o = (j * N + i) * 4;
    img.data[o] = r; img.data[o + 1] = gg; img.data[o + 2] = b; img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  minimapCache = c;
  return c;
}

function drawMinimap(g, cx, cy, r, s, sortie) {
  panel(g, cx - r - 12, cy - r - 12, (r + 12) * 2, (r + 12) * 2, 14);
  g.save();
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.clip();
  g.drawImage(minimapImage(), cx - r, cy - r, r * 2, r * 2);
  const toMap = (x, z) => [cx + x / WORLD.size * r * 2, cy + z / WORLD.size * r * 2];
  // Runway.
  const [rx0, ry0] = toMap(WORLD.runway.thresholdX, WORLD.runway.z);
  const [rx1, ry1] = toMap(WORLD.runway.endX, WORLD.runway.z);
  g.strokeStyle = '#ffffff';
  g.lineWidth = 3;
  g.beginPath(); g.moveTo(rx0, ry0); g.lineTo(rx1, ry1); g.stroke();
  // Course line and rings.
  if (sortie.rings.length) {
    g.strokeStyle = 'rgba(255, 210, 77, 0.75)';
    g.lineWidth = 1.6;
    g.setLineDash([4, 4]);
    g.beginPath();
    sortie.rings.forEach((ring, i) => {
      const [mx, my] = toMap(ring.x, ring.z);
      if (i === 0) g.moveTo(mx, my); else g.lineTo(mx, my);
    });
    g.stroke();
    g.setLineDash([]);
    sortie.rings.forEach((ring, i) => {
      const [mx, my] = toMap(ring.x, ring.z);
      g.beginPath();
      g.arc(mx, my, i === sortie.nextRing ? 5 : 3.4, 0, Math.PI * 2);
      g.fillStyle = ring.passed ? GREEN : ring.missed ? RED : i === sortie.nextRing ? '#ffd24d' : '#cfe8ff';
      g.fill();
    });
  }
  // The Skylark herself.
  const [px, py] = toMap(s.x, s.z);
  g.save();
  g.translate(px, py);
  g.rotate(s.heading);
  g.fillStyle = '#ffffff';
  g.strokeStyle = '#123';
  g.beginPath();
  g.moveTo(0, -8); g.lineTo(5, 6); g.lineTo(0, 3); g.lineTo(-5, 6);
  g.closePath(); g.fill(); g.stroke();
  g.restore();
  g.restore();
  label(g, 'N', cx, cy - r - 4, 10, AMBER);
  label(g, 'SHATTERED COAST', cx, cy + r + 2, 9, '#8fb8d4');
}

function drawRingMarker(g, w, h, s, sortie, scene) {
  const target = sortie.rings[sortie.nextRing];
  if (!target || !scene.viewProj) return;
  const p = projectPoint(scene.viewProj, target, w, h);
  const dist = Math.hypot(target.x - s.x, target.y - s.y, target.z - s.z);
  let x, y, offscreen = false;
  if (!p) { offscreen = true; x = w / 2; y = h - 160; }
  else {
    x = p.x; y = p.y;
    if (x < 40 || x > w - 40 || y < 90 || y > h - 130) offscreen = true;
    x = Math.max(46, Math.min(w - 46, x));
    y = Math.max(140, Math.min(h - 140, y));
  }
  g.save();
  g.translate(x, y);
  g.strokeStyle = '#ffd24d';
  g.lineWidth = 2.4;
  g.beginPath();
  g.arc(0, 0, offscreen ? 15 : 19, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  g.moveTo(0, -26); g.lineTo(0, -12);
  g.moveTo(0, 12); g.lineTo(0, 26);
  g.moveTo(-26, 0); g.lineTo(-12, 0);
  g.moveTo(12, 0); g.lineTo(26, 0);
  g.stroke();
  if (offscreen && p) {
    const ang = Math.atan2(p.y - y, p.x - x);
    g.rotate(ang);
    g.fillStyle = '#ffd24d';
    g.beginPath();
    g.moveTo(30, 0); g.lineTo(19, -7); g.lineTo(19, 7);
    g.closePath(); g.fill();
    g.rotate(-ang);
  }
  label(g, Math.round(dist) + ' m', 0, 40, 12, '#ffd24d', 'center', 700);
  g.restore();
}

// PAPI-style glidepath chevrons when lined up on final for runway 09/27:
// two white over two red means you are on the slope.
function drawGlidepath(g, w, h, s) {
  if (s.onGround || !s.airborneOnce) return;
  const r = WORLD.runway;
  const eastbound = Math.cos(s.heading) < 0.45 && Math.sin(s.heading) > 0.8;
  const westbound = Math.sin(s.heading) < -0.8;
  if (!eastbound && !westbound) return;
  const thresholdX = eastbound ? r.thresholdX : r.endX;
  const dist = eastbound ? thresholdX - s.x : s.x - thresholdX;
  if (dist < 120 || dist > 3200 || Math.abs(s.z - r.z) > 420) return;
  const idealY = r.elev + dist * 0.052;
  const err = s.y - idealY;                       // + high, - low
  const cx = w / 2 + 150, cy = h / 2;
  panel(g, cx - 34, cy - 58, 68, 116, 10);
  label(g, 'PAPI', cx, cy - 44, 10, '#8fb8d4');
  const lit = err > 26 ? 4 : err > 9 ? 3 : err > -9 ? 2 : err > -26 ? 1 : 0;
  for (let i = 0; i < 4; i++) {
    const y = cy - 24 + i * 19;
    g.beginPath();
    g.arc(cx - 13, y, 7, 0, Math.PI * 2);
    g.fillStyle = i < lit ? '#ffffff' : 'rgba(120,140,160,0.35)';
    g.fill();
    g.beginPath();
    g.arc(cx + 13, y, 7, 0, Math.PI * 2);
    g.fillStyle = i >= lit ? '#ff4438' : 'rgba(120,140,160,0.35)';
    g.fill();
  }
  label(g, err > 9 ? 'HIGH' : err < -9 ? 'LOW' : 'ON SLOPE', cx, cy + 48, 10,
    Math.abs(err) <= 9 ? GREEN : AMBER, 'center', 700);
}

function drawWarnings(g, w, h, s, sortie, time) {
  const blink = Math.floor(time * 2.4) % 2 === 0;
  let y = h * 0.30;
  const warn = (text, color) => {
    if (!blink) { y += 40; return; }
    panel(g, w / 2 - 130, y - 17, 260, 34, 8);
    label(g, text, w / 2, y, 17, color, 'center', 800);
    y += 40;
  };
  if (s.stalled) warn('⚠ STALL', RED);
  else if (!s.onGround && s.speed < stallSpeedNow(s) * 1.12 && s.airborneOnce) warn('STALL WARNING', AMBER);
  if (s.engineOut) warn('ENGINE OUT — GLIDE', RED);
  else if (s.fuel < 15) warn('LOW FUEL', AMBER);
  if (s.damage > 65) warn('AIRFRAME CRITICAL', RED);
  if (sortie.mission.ceiling && s.y > sortie.mission.ceiling && !s.onGround) {
    warn('ABOVE CEILING ' + sortie.mission.ceiling + ' m', AMBER);
  }
  if (!s.onGround && s.y - Math.max(terrainHeight(s.x, s.z), 0) < 26 && s.vspeed < -4) {
    warn('PULL UP', RED);
  }
}

function drawMessages(g, w, h, sortie, time) {
  sortie.messages = sortie.messages.filter((m) => m.until > time);
  let y = h * 0.42;
  for (const m of sortie.messages) {
    const fade = Math.min(1, (m.until - time) / 0.5);
    g.globalAlpha = fade;
    label(g, m.text, w / 2, y, 26, m.tone || '#ffe9b0', 'center', 800);
    g.globalAlpha = 1;
    y += 34;
  }
}

// ---------- cockpit view: glareshield, pillars, round gauges ----------
function roundGauge(g, cx, cy, r, title, frac, text, color, redFrom = null) {
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.fillStyle = '#10161e';
  g.fill();
  g.strokeStyle = '#3d4c5c';
  g.lineWidth = 3;
  g.stroke();
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + i / 10 * Math.PI * 1.5;
    const inner = i % 5 === 0 ? r - 13 : r - 9;
    g.strokeStyle = redFrom !== null && i / 10 >= redFrom ? RED : '#cfe0ee';
    g.lineWidth = i % 5 === 0 ? 2.4 : 1.4;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    g.lineTo(cx + Math.cos(a) * (r - 4), cy + Math.sin(a) * (r - 4));
    g.stroke();
  }
  const a = Math.PI * 0.75 + Math.max(0, Math.min(1, frac)) * Math.PI * 1.5;
  g.strokeStyle = color;
  g.lineWidth = 3.4;
  g.beginPath();
  g.moveTo(cx, cy);
  g.lineTo(cx + Math.cos(a) * (r - 9), cy + Math.sin(a) * (r - 9));
  g.stroke();
  g.fillStyle = '#e8f4ff';
  g.beginPath(); g.arc(cx, cy, 4, 0, Math.PI * 2); g.fill();
  label(g, title, cx, cy + r * 0.48, 9, '#8fb8d4');
  label(g, text, cx, cy + r * 0.72, 12, color, 'center', 700);
}

function drawCockpitFrame(g, w, h, s, time) {
  const panelTop = h - Math.min(230, h * 0.32);
  // Glareshield and panel.
  const grad = g.createLinearGradient(0, panelTop, 0, h);
  grad.addColorStop(0, '#232a33');
  grad.addColorStop(0.12, '#171d26');
  grad.addColorStop(1, '#0d1219');
  g.fillStyle = grad;
  g.beginPath();
  g.moveTo(0, h);
  g.lineTo(0, panelTop + 46);
  g.quadraticCurveTo(w / 2, panelTop - 26, w, panelTop + 46);
  g.lineTo(w, h);
  g.closePath();
  g.fill();
  g.strokeStyle = 'rgba(255,184,77,0.35)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(0, panelTop + 46);
  g.quadraticCurveTo(w / 2, panelTop - 26, w, panelTop + 46);
  g.stroke();
  // Windscreen pillars.
  g.fillStyle = '#141a22';
  for (const side of [0, 1]) {
    g.beginPath();
    const x0 = side ? w : 0;
    const x1 = side ? w - w * 0.085 : w * 0.085;
    g.moveTo(x0, 0);
    g.lineTo(x1, 0);
    g.lineTo(side ? w - w * 0.16 : w * 0.16, panelTop + 40);
    g.lineTo(x0, panelTop + 60);
    g.closePath();
    g.fill();
  }
  g.fillRect(0, 0, w, 26);
  // Gauges row.
  const cy = panelTop + Math.min(118, h * 0.17);
  const r = Math.min(56, h * 0.078);
  const cx = w / 2;
  drawAttitudeBall(g, cx - r * 2.35, cy, r * 0.94, s);
  roundGauge(g, cx - r * 4.5, cy, r, 'AIRSPEED kt', knots(s.speed) / 230,
    String(Math.round(knots(s.speed))), CYAN);
  roundGauge(g, cx, cy, r, 'ALTITUDE ft', (feet(Math.max(0, s.y)) % 10000) / 10000,
    String(Math.round(feet(Math.max(0, s.y)))), AMBER);
  roundGauge(g, cx + r * 2.35, cy, r, 'RPM x100', s.rpm, String(Math.round(s.rpm * 24)), CYAN, 0.92);
  roundGauge(g, cx + r * 4.5, cy, r, 'FUEL L', s.fuel / PLANE.fuelCapacity,
    String(Math.round(s.fuel)), s.fuel < 18 ? RED : GREEN);
  // Throttle quadrant and annunciators.
  const qx = cx + r * 6.4;
  if (qx < w - 60) {
    panel(g, qx - 26, cy - r, 52, r * 2, 10);
    label(g, 'THR', qx, cy - r + 14, 10, '#8fb8d4');
    g.fillStyle = '#0a0f16';
    g.fillRect(qx - 5, cy - r + 26, 10, r * 2 - 52);
    const ty = cy + r - 26 - s.throttle * (r * 2 - 52);
    g.fillStyle = AMBER;
    g.beginPath();
    g.roundRect(qx - 17, ty - 8, 34, 16, 6);
    g.fill();
  }
  const lamps = [
    ['STALL', s.stalled, RED],
    ['FLAPS', s.flaps, GREEN],
    ['FUEL', s.fuel < 15, AMBER],
    ['DMG', s.damage > 40, RED],
  ];
  lamps.forEach(([name, on, color], i) => {
    const lx = cx - r * 6.4;
    if (lx < 60) return;
    const ly = cy - r + 16 + i * 30;
    g.beginPath();
    g.roundRect(lx - 30, ly - 11, 60, 22, 5);
    g.fillStyle = on ? color : 'rgba(30,42,56,0.9)';
    g.fill();
    label(g, name, lx, ly, 10, on ? '#10161e' : '#5c7488', 'center', 800);
  });
  // Compass card on the glareshield.
  label(g, 'HDG ' + String(Math.round(headingDeg(s))).padStart(3, '0') + '°',
    cx, panelTop + 16, 14, AMBER, 'center', 800);
}
