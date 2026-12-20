// shots.js — staged scenes for the entry screenshots (?shot=cover and
// friends). Each pose is a real moment of the game — same flight model,
// same renderer, same HUD — frozen at the instant that shows it best:
// the cover ring run at dawn, a cockpit final approach, the night mail
// over the lit harbour, and the mission board.

export function stageShot(name, game, { startSortie, MISSIONS, newFlightState }) {
  const deg = Math.PI / 180;
  if (name === 'board') {
    game.screen = 'board';
    game.selected = 0;
    game.time = 16.5;
    return;
  }
  if (name === 'cover') {
    startSortie(MISSIONS[0]);
    const s = game.plane;
    Object.assign(s, {
      x: 40, y: 278, z: 1800, heading: 61 * deg, pitch: 0.02, roll: -0.14,
      speed: 59, throttle: 0.82, rpm: 0.86, fuel: 84, onGround: false,
      airborneOnce: true, vspeed: 1.2,
    });
    game.sortie.nextRing = 0;
    game.sortie.started = true;
    game.sortie.time = 38;
    game.view = 'chase';
  } else if (name === 'cockpit') {
    startSortie(MISSIONS[0]);
    const s = game.plane;
    Object.assign(s, {
      x: -1830, y: 118, z: 1548, heading: 90 * deg, pitch: -0.045, roll: 0.03,
      speed: 35, throttle: 0.34, rpm: 0.46, fuel: 57, flaps: true,
      onGround: false, airborneOnce: true, vspeed: -2.4,
    });
    game.sortie.rings.forEach((r) => { r.passed = true; });
    game.sortie.nextRing = game.sortie.rings.length;
    game.sortie.ringsHit = game.sortie.rings.length;
    game.sortie.started = true;
    game.sortie.time = 196;
    game.view = 'cockpit';
  } else if (name === 'night') {
    startSortie(MISSIONS[2]);
    const s = game.plane;
    Object.assign(s, {
      x: 740, y: 335, z: 1100, heading: 50 * deg, pitch: 0.03, roll: 0.14,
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
    startSortie(MISSIONS[1]);
    const s = game.plane;
    Object.assign(s, {
      x: 905, y: 150, z: 560, heading: 358 * deg, pitch: 0.01, roll: -0.22,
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
