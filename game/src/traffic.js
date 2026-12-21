// traffic.js — the rival courier. Another Skylark flies every sortie a
// few wingspans ahead and to starboard, racing the same rings: a moving
// benchmark in the windscreen, a near-miss hazard if you cut across her,
// and proof the coast is a working air-mail route, not an empty diorama.

import { drawAircraft, navLightPositions } from './aircraft.js';

// The rival holds a loose echelon off the player's nose, weaving gently
// as if hunting the same gate. Pure function of player state + time, so
// screenshots and replays see her in the same place.
export function rivalState(player, time, missionPhase) {
  const ahead = 118 + Math.sin(time * 0.23) * 26;      // surges and falls back
  const right = 64 + Math.sin(time * 0.31 + 1.7) * 17;
  const above = 16 + Math.sin(time * 0.47) * 6;
  const fx = Math.sin(player.heading), fz = -Math.cos(player.heading);
  const rx = Math.cos(player.heading), rz = Math.sin(player.heading);
  return {
    x: player.x + fx * ahead + rx * right,
    y: player.y + above,
    z: player.z + fz * ahead + rz * right,
    heading: player.heading + Math.sin(time * 0.31 + 1.7) * 0.05,
    pitch: player.pitch * 0.8 + Math.sin(time * 0.47) * 0.02,
    roll: player.roll * 0.85 + Math.sin(time * 0.39) * 0.10,
    speed: player.speed, throttle: player.throttle, rpm: player.rpm,
    fuel: 50, damage: 0, flaps: player.flaps, onGround: false,
    airborneOnce: true, vspeed: 0, gLoad: 1, stalled: false, buffet: 0,
    engineOut: false, crashed: false, touchdown: null,
    phase: missionPhase,
  };
}

// Gap to the rival in metres, for the HUD race readout.
export function rivalGap(player, rival) {
  return Math.hypot(rival.x - player.x, rival.y - player.y, rival.z - player.z);
}

// Draw the rival into the lit pass and return her nav lights for sprites.
export function drawRival(renderer, scene, viewProj, player, time, propAngle) {
  if (!player || player.onGround) return [];
  const rival = rivalState(player, time);
  drawAircraft(renderer, scene, viewProj, rival,
    { pitch: 0.1, roll: rival.roll, rudder: 0 }, propAngle * 1.07, 'chase');
  return navLightPositions(rival, time + 0.4);
}
