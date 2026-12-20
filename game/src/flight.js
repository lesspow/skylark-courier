// flight.js — the Skylark's flight model: energy, stall, coordinated turns,
// fuel burn, damage and the landing judge. Arcade-true rather than sim-true:
// every number is chosen so throttle and turn discipline are rewarded and a
// greased landing feels earned.

import { terrainHeight, onRunway, runwayCentrelineOffset, WORLD } from './world.js';

export const PLANE = {
  name: 'Skylark Mk.IV mail plane',
  stallSpeed: 27,        // m/s, clean, wings level
  flapStallSpeed: 22,
  cruiseSpeed: 62,
  neverExceed: 118,
  maxThrustAccel: 7.4,   // m/s^2 at full throttle, sea level
  dragK: 0.00145,        // parasite drag coefficient
  inducedK: 0.0009,      // extra drag in a hard turn
  pitchRate: 0.62,       // rad/s at full stick, scaled by airspeed
  rollRate: 1.9,
  maxBank: 1.25,         // rad, ~72 degrees
  fuelCapacity: 100,     // litres on the gauge
  fuelBurnFull: 0.24,    // litres per second at full throttle
};

const G = 9.81;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function newFlightState(start) {
  return {
    x: start.x, y: start.y, z: start.z,
    heading: start.heading || 0,     // rad, 0 = north, clockwise
    pitch: start.pitch || 0,         // rad, nose up positive
    roll: start.roll || 0,           // rad, right bank positive
    speed: start.speed || 0,         // m/s true airspeed
    vspeed: 0,                       // m/s vertical
    throttle: start.throttle || 0,   // 0..1
    rpm: 0.18,
    flaps: false,
    brake: false,
    onGround: !!start.onGround,
    airborneOnce: !start.onGround,
    fuel: start.fuel ?? PLANE.fuelCapacity,
    damage: 0,                       // 0..100
    gLoad: 1,
    stalled: false,
    buffet: 0,                       // 0..1 shake amount
    engineOut: false,
    crashed: false,
    crashReason: '',
    touchdown: null,                 // filled by judgeTouchdown
    distanceFlown: 0,
    maxAltitude: start.y,
    windX: 0, windZ: 0,
  };
}

// One physics step. `stick` is {pitch, roll, rudder, throttleDelta} in
// -1..1 (pitch +1 = pull, nose up). Returns events that happened this step.
export function stepFlight(s, stick, dt, weather) {
  const events = [];
  if (s.crashed) return events;
  dt = Math.min(dt, 0.05);

  // Throttle and engine spool.
  s.throttle = clamp(s.throttle + stick.throttleDelta * dt * 0.55, 0, 1);
  if (s.fuel <= 0 && !s.engineOut) {
    s.engineOut = true;
    events.push('engine-out');
  }
  const targetRpm = s.engineOut ? 0 : 0.18 + s.throttle * 0.82;
  s.rpm += (targetRpm - s.rpm) * Math.min(1, dt * (targetRpm > s.rpm ? 1.6 : 2.6));
  if (!s.engineOut) s.fuel = Math.max(0, s.fuel - dt * (0.04 + PLANE.fuelBurnFull * s.throttle * s.throttle));

  const speedFactor = clamp(s.speed / 45, 0.25, 1.25);
  const authority = s.onGround ? clamp(s.speed / 30, 0, 1) : clamp((s.speed - 12) / 26, 0.12, 1);

  // Roll toward the stick, with a gentle spiral-stability return to level.
  if (!s.onGround) {
    const rollTarget = stick.roll * PLANE.maxBank;
    const rollStep = PLANE.rollRate * authority * dt;
    s.roll += clamp(rollTarget - s.roll, -rollStep, rollStep);
    if (Math.abs(stick.roll) < 0.05) s.roll -= s.roll * dt * 0.55;
  } else {
    s.roll *= Math.max(0, 1 - dt * 6);
  }

  // Pitch: stick commands a pitch attitude, softened near the stall.
  const stallNow = stallSpeedNow(s);
  const nearStall = s.speed < stallNow * 1.18 && !s.onGround;
  if (!s.onGround) {
    const pitchTarget = clamp(stick.pitch, -1, 1) * (stick.pitch > 0 ? 0.52 : 0.62);
    const pitchStep = PLANE.pitchRate * authority * dt;
    s.pitch += clamp(pitchTarget - s.pitch, -pitchStep, pitchStep);
    if (Math.abs(stick.pitch) < 0.05) s.pitch -= s.pitch * dt * 0.35;
  } else if (s.speed > 24) {
    // Rotation on the take-off roll.
    s.pitch = clamp(s.pitch + stick.pitch * dt * 0.5, -0.02, 0.3);
  } else {
    s.pitch *= Math.max(0, 1 - dt * 5);
  }

  // Coordinated turn from bank; rudder yaws a little and steers on ground.
  if (!s.onGround && s.speed > 8) {
    const turnRate = G * Math.tan(clamp(s.roll, -1.2, 1.2)) / Math.max(s.speed, 18);
    s.heading += turnRate * dt;
  }
  s.heading += stick.rudder * dt * (s.onGround ? clamp(s.speed / 22, 0, 1) * 0.5 : 0.14);
  s.heading = ((s.heading % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);

  // G load from bank and pull.
  s.gLoad = 1 / Math.max(0.32, Math.cos(s.roll)) + Math.max(0, stick.pitch) * clamp(s.speed / 70, 0, 1) * 0.9;
  if (s.gLoad > 4.6 && !s.onGround) {
    s.damage = Math.min(100, s.damage + (s.gLoad - 4.6) * dt * 6);
    events.push('over-g');
  }

  // Energy: thrust - drag - gravity along the flight path.
  const pathAngle = flightPathAngle(s);
  const thrust = s.engineOut ? 0 : s.rpm * PLANE.maxThrustAccel * clamp(1 - s.y / 5200, 0.55, 1);
  const flapDrag = s.flaps ? 0.95 : 0;
  const brakeDrag = s.brake && !s.onGround ? 1.5 : 0;
  const drag = PLANE.dragK * s.speed * s.speed
    + PLANE.inducedK * s.speed * s.speed * Math.abs(Math.sin(s.roll))
    + flapDrag + brakeDrag;
  let accel = thrust - drag - G * Math.sin(pathAngle);
  if (s.onGround) {
    accel -= 0.55;                                   // rolling resistance
    if (s.brake) accel -= 3.4;
    if (s.speed <= 0.05 && s.throttle < 0.12) accel = Math.min(accel, 0);
  }
  s.speed = clamp(s.speed + accel * dt, 0, 150);
  if (s.speed > PLANE.neverExceed && !s.onGround) {
    s.buffet = Math.max(s.buffet, 0.45);
    s.damage = Math.min(100, s.damage + dt * 2.2);
    events.push('overspeed');
  }

  // Stall: below the wing's speed the nose drops and lift goes away.
  s.stalled = !s.onGround && s.speed < stallNow && s.airborneOnce;
  if (s.stalled) {
    s.pitch -= dt * 0.85;
    s.buffet = Math.min(1, s.buffet + dt * 3);
    events.push('stall');
  } else {
    s.buffet = Math.max(0, s.buffet - dt * (nearStall ? 0.4 : 2.4));
    if (nearStall) s.buffet = Math.max(s.buffet, 0.3);
  }

  // Velocity from heading + flight path, plus weather wind and gusts.
  const gust = weather ? weather.gust : 0;
  s.windX = weather ? weather.windX + Math.sin(performance.now() * 0.0007) * gust : 0;
  s.windZ = weather ? weather.windZ + Math.cos(performance.now() * 0.0009) * gust : 0;
  const horiz = s.speed * Math.cos(pathAngle);
  const vx = Math.sin(s.heading) * horiz + s.windX;
  const vz = -Math.cos(s.heading) * horiz + s.windZ;
  let vy = s.speed * Math.sin(pathAngle);
  if (s.stalled) vy -= (stallNow - s.speed) * 0.55;
  s.vspeed = vy;

  const prevY = s.y;
  s.x += vx * dt;
  s.z += vz * dt;
  s.y += vy * dt;
  s.distanceFlown += s.speed * dt;
  s.maxAltitude = Math.max(s.maxAltitude, s.y);

  // Keep the courier over the chart.
  const bound = WORLD.size / 2 - 120;
  s.x = clamp(s.x, -bound, bound);
  s.z = clamp(s.z, -bound, bound);

  // Ground contact.
  const ground = Math.max(terrainHeight(s.x, s.z), WORLD.seaLevel);
  const gearHeight = 2.0;
  if (s.y <= ground + gearHeight) {
    const sink = -vy;
    if (!s.onGround && s.airborneOnce && prevY > ground + gearHeight + 0.01) {
      s.touchdown = judgeTouchdown(s, sink, ground);
      events.push('touchdown');
      if (s.touchdown.fatal) {
        s.crashed = true;
        s.crashReason = s.touchdown.verdict;
        events.push('crash');
      } else {
        s.damage = Math.min(100, s.damage + s.touchdown.damage);
      }
    }
    s.y = ground + gearHeight;
    if (!s.onGround && !s.crashed) {
      s.onGround = true;
      s.pitch = Math.min(s.pitch, 0.06);
      s.roll = 0;
    }
    if (s.onGround && s.speed > 30 && stick.pitch > 0.35 && s.pitch > 0.12) {
      s.onGround = false;                            // lift off
      s.airborneOnce = true;
      events.push('liftoff');
    }
  } else if (s.y > ground + gearHeight + 2.5) {
    if (s.onGround) { s.onGround = false; s.airborneOnce = true; events.push('liftoff'); }
  }

  if (s.damage >= 100 && !s.crashed) {
    s.crashed = true;
    s.crashReason = 'The airframe gave up — too much damage.';
    events.push('crash');
  }
  return events;
}

export function stallSpeedNow(s) {
  const base = s.flaps ? PLANE.flapStallSpeed : PLANE.stallSpeed;
  return base * Math.sqrt(Math.max(1, s.gLoad));
}

// The flight-path angle lags the nose: pitch up first, climb after, and the
// difference is the angle of attack the HUD warns about.
export function flightPathAngle(s) {
  if (s.onGround) return 0;
  const lift = clamp((s.speed - stallSpeedNow(s) * 0.82) / 20, 0, 1);
  return s.pitch * (0.3 + 0.7 * lift) - (1 - lift) * 0.09;
}

export function angleOfAttack(s) {
  return s.pitch - flightPathAngle(s);
}

// The landing judge: sink rate, centreline, alignment and speed decide
// whether the mail arrives with a kiss or a crunch.
export function judgeTouchdown(s, sink, ground) {
  const overSea = ground <= WORLD.seaLevel + 0.5 && terrainHeight(s.x, s.z) < 1;
  const onStrip = onRunway(s.x, s.z);
  const offset = Math.abs(runwayCentrelineOffset(s.z));
  const headingErr = Math.abs(angleDiff(s.heading, Math.PI / 2));
  const headingErrRev = Math.abs(angleDiff(s.heading, -Math.PI / 2));
  const alignErr = Math.min(headingErr, headingErrRev);

  if (overSea) {
    return sink > 4.5 || s.speed > 52
      ? { verdict: 'Ditched hard in the harbour swell.', grade: 'CRASH', fatal: true, damage: 100, sink, onStrip }
      : { verdict: 'A gentle ditching — the mail is wet, the pilot is fine.', grade: 'DITCHED', fatal: false, damage: 45, sink, onStrip };
  }
  if (!onStrip && (sink > 5.2 || Math.abs(s.roll) > 0.85)) {
    return { verdict: 'Wheels caught the rough ground and flipped her.', grade: 'CRASH', fatal: true, damage: 100, sink, onStrip };
  }
  if (sink > 7.5) {
    return { verdict: 'Slammed in at ' + sink.toFixed(1) + ' m/s — gear collapsed.', grade: 'CRASH', fatal: true, damage: 100, sink, onStrip };
  }
  let grade, damage;
  if (sink < 0.9) { grade = 'GREASED'; damage = 0; }
  else if (sink < 1.9) { grade = 'SMOOTH'; damage = 1; }
  else if (sink < 3.2) { grade = 'FIRM'; damage = 6; }
  else if (sink < 5.0) { grade = 'HARD'; damage = 18; }
  else { grade = 'BRUTAL'; damage = 38; }
  if (!onStrip) { damage += 10; grade = grade === 'GREASED' ? 'ROUGH FIELD' : grade; }
  if (onStrip && offset > 16) damage += 4;
  if (alignErr > 0.35) damage += 8;
  if (Math.abs(s.roll) > 0.42) damage += 14;   // wingtip scrape
  const verdict = onStrip
    ? grade + ' touchdown on runway 09, ' + offset.toFixed(0) + ' m off centreline.'
    : grade + ' arrival off the strip — the farmer will have words.';
  return { verdict, grade, fatal: false, damage, sink, onStrip, offset, alignErr };
}

export function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function headingDeg(s) {
  return ((s.heading * 180 / Math.PI) % 360 + 360) % 360;
}

export function knots(ms) { return ms * 1.94384; }
export function feet(m) { return m * 3.28084; }
