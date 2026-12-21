// shots.js — staged scenes for the entry screenshots (?shot=cover and
// friends). Each pose is a real moment of the game — same flight model,
// same renderer, same HUD, same rival courier — frozen at the instant
// that shows it best: the cover ring run at dawn with the golden gate
// filling the windscreen, a cockpit final with runway 09 dead ahead,
// the night mail sweeping past the lighthouse beam, and the board.

import { canyonCentreX } from './world.js';

export function stageShot(name, game, { startSortie, MISSIONS, newFlightState }) {
  const deg = Math.PI / 180;
  if (name === 'board') {
    game.screen = 'board';
    game.selected = 0;
    game.time = 16.5;
    return;
  }
  if (name === 'cover') {
    // 165 m short of ring 1, banked into it: aircraft large, golden
    // gate ahead, harbour town and coast road below, sea beyond.
    startSortie(MISSIONS[0]);
    const s = game.plane;
    Object.assign(s, {
      x: 352, y: 200, z: 1550, heading: 88 * deg, pitch: 0.04, roll: -0.38,
      speed: 62, throttle: 0.84, rpm: 0.88, fuel: 88, onGround: false,
      airborneOnce: true, vspeed: 1.6,
    });
    game.sortie.nextRing = 0;
    game.sortie.started = true;
    game.sortie.time = 24;
    game.view = 'chase';
  } else if (name === 'cockpit') {
    // Short final, 410 m from the threshold: runway 09, its numbers,
    // piano keys and edge lights centred in the windscreen.
    startSortie(MISSIONS[0]);
    const s = game.plane;
    Object.assign(s, {
      x: -1390, y: 32, z: 1556, heading: 90 * deg, pitch: -0.055, roll: 0.01,
      speed: 34, throttle: 0.36, rpm: 0.48, fuel: 57, flaps: true,
      onGround: false, airborneOnce: true, vspeed: -2.6,
    });
    game.sortie.rings.forEach((r) => { r.passed = true; });
    game.sortie.nextRing = game.sortie.rings.length;
    game.sortie.ringsHit = game.sortie.rings.length;
    game.sortie.started = true;
    game.sortie.time = 196;
    game.view = 'cockpit';
  } else if (name === 'night') {
    // Night mail bearing down on the lighthouse point, beam sweeping,
    // next lit ring beyond it and the rival's nav lights to starboard.
    startSortie(MISSIONS[2]);
    const s = game.plane;
    Object.assign(s, {
      x: 1020, y: 296, z: 1010, heading: 42 * deg, pitch: 0.03, roll: 0.30,
      speed: 56, throttle: 0.78, rpm: 0.82, fuel: 44, onGround: false,
      airborneOnce: true, vspeed: 0.8,
    });
    game.sortie.rings[0].passed = true;
    game.sortie.nextRing = 1;
    game.sortie.ringsHit = 1;
    game.sortie.started = true;
    game.sortie.time = 58;
    game.view = 'chase';
  } else if (name === 'canyon') {
    // Low in the gorge, walls either side, river below, gate ahead.
    startSortie(MISSIONS[1]);
    const s = game.plane;
    Object.assign(s, {
      x: canyonCentreX(485), y: 142, z: 485, heading: 356 * deg, pitch: 0.01, roll: -0.30,
      speed: 61, throttle: 0.85, rpm: 0.88, fuel: 71, onGround: false,
      airborneOnce: true, vspeed: 0.4,
    });
    game.sortie.rings[0].passed = true;
    game.sortie.rings[1].passed = true;
    game.sortie.nextRing = 2;
    game.sortie.ringsHit = 2;
    game.sortie.started = true;
    game.sortie.time = 84;
    game.view = 'chase';
  }
  game.camHeading = game.plane.heading;
  game.camPitch = game.plane.pitch * 0.72;
  game.camRoll = game.plane.roll * 0.55;
}
