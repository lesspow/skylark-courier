// missions.js — the courier's three sorties over the Shattered Coast,
// their briefings, scoring and the debrief grades. A sortie is a chain of
// golden rings, a fuel budget and a landing back on runway 09; the score
// rewards clean rings, a fast clock, fuel in the tank and a greased arrival.

import { freshCourse, WORLD } from './world.js';

export const MISSIONS = [
  {
    id: 'ring-runner',
    course: 'ringRunner',
    name: 'Ring Runner',
    subtitle: 'Dawn mail over the bay',
    phase: 'dawn',
    briefing: [
      'Eight golden rings loop the bay, past the lighthouse',
      'and home over the harbour. Thread every ring in order,',
      'then put her back on runway 09.',
    ],
    parTime: 210,
    fuel: 100,
    wind: { x: 1.6, z: -0.8, gust: 0.7 },
    ceiling: 0,                       // no altitude cap
    start: 'runway',
    medalTimes: [165, 195, 240],
  },
  {
    id: 'canyon-courier',
    course: 'canyonCourier',
    name: 'Canyon Courier',
    subtitle: 'Low through the river gorge',
    phase: 'midday',
    briefing: [
      'The gorge rings sit low between the walls. Stay under',
      'the 620 m ceiling for the low-level bonus, mind the',
      'gusts rolling off the ridge, and land back at the field.',
    ],
    parTime: 240,
    fuel: 88,
    wind: { x: -2.6, z: 1.4, gust: 2.4 },
    ceiling: 620,
    start: 'runway',
    medalTimes: [190, 225, 275],
  },
  {
    id: 'night-mail',
    course: 'nightMail',
    name: 'Night Mail',
    subtitle: 'Last post by lamplight',
    phase: 'night',
    briefing: [
      'Six lit rings over a sleeping coast, a short tank,',
      'and a runway you will find by its edge lights alone.',
      'The lighthouse beam is your friend. Land to finish.',
    ],
    parTime: 225,
    fuel: 62,
    wind: { x: 2.2, z: 2.0, gust: 1.1 },
    ceiling: 0,
    start: 'runway',
    medalTimes: [180, 210, 260],
  },
  {
    id: 'free-flight',
    course: null,
    name: 'Free Flight',
    subtitle: 'The whole coast, no clock',
    phase: 'dusk',
    briefing: [
      'No rings, no clock, a full tank. Buzz the lighthouse,',
      'follow the gorge, watch the sun go down — then bring',
      'her home whenever you like. Press Esc to end the sortie.',
    ],
    parTime: 0,
    fuel: 100,
    wind: { x: 1.2, z: 0.6, gust: 0.9 },
    ceiling: 0,
    start: 'runway',
    medalTimes: [0, 0, 0],
  },
];

export function startPosition(mission) {
  const r = WORLD.runway;
  return {
    x: r.thresholdX + 55, y: r.elev + 2.0, z: r.z,
    heading: Math.PI / 2, pitch: 0, roll: 0, speed: 0,
    throttle: 0, onGround: true, fuel: mission.fuel,
  };
}

export function newSortie(mission) {
  return {
    mission,
    rings: mission.course ? freshCourse(mission.course) : [],
    nextRing: 0,
    ringsHit: 0,
    ringsMissed: 0,
    time: 0,
    started: false,          // clock starts at liftoff
    finished: false,
    landedHome: false,
    ceilingBusts: 0,
    ceilingTimer: 0,
    bestStreak: 0,
    streak: 0,
    messages: [],            // {text, tone, until}
    scoreEvents: [],
  };
}

// Check the plane against the next ring: crossing its plane inside the
// hoop scores; crossing outside marks it missed and moves on.
export function checkRing(sortie, s, prev) {
  const ring = sortie.rings[sortie.nextRing];
  if (!ring) return null;
  const nx = Math.sin(ring.heading), nz = -Math.cos(ring.heading);
  const dPrev = (prev.x - ring.x) * nx + (prev.z - ring.z) * nz;
  const dNow = (s.x - ring.x) * nx + (s.z - ring.z) * nz;
  if (dPrev === 0 || Math.sign(dPrev) === Math.sign(dNow)) return null;
  const t = Math.abs(dPrev) / (Math.abs(dPrev) + Math.abs(dNow));
  const cx = prev.x + (s.x - prev.x) * t;
  const cy = prev.y + (s.y - prev.y) * t;
  const cz = prev.z + (s.z - prev.z) * t;
  const offCentre = Math.hypot(cx - ring.x, cy - ring.y, cz - ring.z);
  // Crossing the ring's plane far away (cutting a corner) does not burn
  // the ring: it stays live until you pass near it, hit or miss.
  if (offCentre > ring.r * 2.4) return null;
  const centred = offCentre < ring.r * 0.42;
  const hit = offCentre <= ring.r;
  ring.passed = hit;
  ring.missed = !hit;
  sortie.nextRing++;
  if (hit) {
    sortie.ringsHit++;
    sortie.streak++;
    sortie.bestStreak = Math.max(sortie.bestStreak, sortie.streak);
    const points = centred ? 300 : 200;
    sortie.scoreEvents.push({ label: centred ? 'Dead centre' : 'Ring', points });
    return { hit: true, centred, points, offCentre };
  }
  sortie.ringsMissed++;
  sortie.streak = 0;
  return { hit: false, centred: false, points: 0, offCentre };
}

export function sortieScore(sortie, s) {
  const m = sortie.mission;
  let score = sortie.scoreEvents.reduce((a, e) => a + e.points, 0);
  const lines = [];
  if (sortie.rings.length) {
    lines.push(['Rings threaded', `${sortie.ringsHit} / ${sortie.rings.length}`,
      sortie.scoreEvents.reduce((a, e) => a + e.points, 0)]);
  }
  if (m.parTime && sortie.finished) {
    const timeBonus = Math.max(0, Math.round((m.parTime - sortie.time) * 4));
    score += timeBonus;
    lines.push(['Clock vs par ' + formatTime(m.parTime), formatTime(sortie.time), timeBonus]);
  }
  if (sortie.landedHome && s.touchdown) {
    const landingPoints = { GREASED: 500, SMOOTH: 380, FIRM: 240, HARD: 110, BRUTAL: 40 }[s.touchdown.grade] || 60;
    score += landingPoints;
    lines.push(['Landing — ' + s.touchdown.grade.toLowerCase(), s.touchdown.sink.toFixed(1) + ' m/s sink', landingPoints]);
  }
  const fuelBonus = Math.round(s.fuel * 2.2);
  score += fuelBonus;
  lines.push(['Fuel remaining', Math.round(s.fuel) + ' L', fuelBonus]);
  if (s.damage > 0) {
    const penalty = -Math.round(s.damage * 6);
    score += penalty;
    lines.push(['Airframe damage', Math.round(s.damage) + '%', penalty]);
  }
  if (sortie.ceilingBusts > 0) {
    const penalty = -sortie.ceilingBusts * 120;
    score += penalty;
    lines.push(['Ceiling busts', String(sortie.ceilingBusts), penalty]);
  }
  if (sortie.bestStreak >= 4) {
    const bonus = (sortie.bestStreak - 3) * 60;
    score += bonus;
    lines.push(['Clean streak x' + sortie.bestStreak, '', bonus]);
  }
  return { score: Math.max(0, score), lines };
}

export function sortieGrade(sortie, s, score) {
  if (s.crashed) return { grade: '—', title: 'Sortie lost', medal: null };
  const m = sortie.mission;
  if (!m.parTime) return { grade: '✦', title: 'Home safe', medal: null };
  const allRings = sortie.ringsHit === sortie.rings.length;
  let medal = null;
  if (sortie.landedHome && sortie.time <= m.medalTimes[0]) medal = 'GOLD';
  else if (sortie.landedHome && sortie.time <= m.medalTimes[1]) medal = 'SILVER';
  else if (sortie.landedHome && sortie.time <= m.medalTimes[2]) medal = 'BRONZE';
  let grade, title;
  if (allRings && sortie.landedHome && score >= 2600) { grade = 'S'; title = 'Postmaster of the Coast'; }
  else if (allRings && sortie.landedHome) { grade = 'A'; title = 'First-class courier'; }
  else if (sortie.landedHome && sortie.ringsHit >= sortie.rings.length - 1) { grade = 'B'; title = 'Mail delivered'; }
  else if (sortie.landedHome) { grade = 'C'; title = 'Home, mostly intact'; }
  else { grade = 'D'; title = 'The mail walks from here'; }
  return { grade, title, medal };
}

export function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return m + ':' + String(s).padStart(2, '0');
}

// Best results persist between visits.
const STORE_KEY = 'skylark-courier-best-v1';
export function loadBests() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; }
  catch { return {}; }
}
export function saveBest(missionId, result) {
  const bests = loadBests();
  const prev = bests[missionId];
  if (!prev || result.score > prev.score) {
    bests[missionId] = result;
    try { localStorage.setItem(STORE_KEY, JSON.stringify(bests)); } catch { /* private mode */ }
    return true;
  }
  return false;
}
