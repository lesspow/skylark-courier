// main.js — Skylark Courier's conductor: screens, cameras, the sortie loop,
// ring judging, messages and the handoff between the 3D coast and the
// instrument overlay. The flight model, renderer and HUD each mind their
// own business; this file only introduces them to each other.

import { Renderer, buildRingMesh, buildPillarMesh, mat4Multiply, mat4Translate, mat4RotateY } from './render3d.js';
import { buildAircraftMeshes, drawAircraft, navLightPositions, aircraftMatrix } from './aircraft.js';
import { newFlightState, stepFlight, knots } from './flight.js';
import { MISSIONS, newSortie, startPosition, checkRing, sortieScore, sortieGrade, saveBest, loadBests } from './missions.js';
import { Input } from './input.js';
import { SoundBoard } from './audio.js';
import { drawHud } from './hud.js';
import { drawTitleBoard, drawBriefing, drawPause, drawDebrief, drawCountdownHint, missionCardAt } from './ui.js';
import { stageShot } from './shots.js';
import { drawRival, rivalState, rivalGap } from './traffic.js';
import { WORLD, terrainHeight } from './world.js';

const glCanvas = document.getElementById('gl');
const hudCanvas = document.getElementById('hud');
const hud = hudCanvas.getContext('2d');
const statusLine = document.getElementById('status');

const renderer = new Renderer(glCanvas);
renderer.aircraft = buildAircraftMeshes(renderer);
const input = new Input(glCanvas);
const sound = new SoundBoard();

const game = {
  screen: 'board',            // board | briefing | flying | paused | debrief
  selected: 0,
  mission: MISSIONS[0],
  sortie: null,
  plane: null,
  view: 'chase',              // chase | cockpit
  time: 0,
  propAngle: 0,
  camHeading: Math.PI / 2,
  camPitch: 0.06,
  camRoll: 0,
  camPos: { x: -1400, y: 320, z: 2100 },
  board: null,
  debrief: null,
  endTimer: 0,
  stallHornTimer: 0,
  shotMode: null,
  shotFrames: 0,
};

function announce(text) { statusLine.textContent = text; }

function message(text, tone = '#ffe9b0', seconds = 2.4) {
  if (!game.sortie) return;
  game.sortie.messages.push({ text, tone, until: game.time + seconds });
}

// The board's living backdrop: the Skylark circles the harbour on autopilot.
function boardAutopilot(dt) {
  const t = game.time * 0.055;
  const cx = -100, cz = 500, radius = 1650;
  const x = cx + Math.cos(t) * radius;
  const z = cz + Math.sin(t) * radius;
  const heading = Math.atan2(-Math.sin(t), -Math.cos(t)) + Math.PI;
  game.plane = {
    x, y: 400 + Math.sin(game.time * 0.21) * 36, z,
    heading, pitch: 0.03, roll: -0.34, speed: 58, vspeed: 0,
    throttle: 0.72, rpm: 0.78, flaps: false, brake: false,
    onGround: false, airborneOnce: true, fuel: 80, damage: 0,
    gLoad: 1.06, stalled: false, buffet: 0, engineOut: false,
    crashed: false, touchdown: null,
  };
  game.sortie = newSortie(MISSIONS[game.selected]);
  renderer.setPhase(MISSIONS[game.selected].phase);
}

function startSortie(mission) {
  game.mission = mission;
  game.sortie = newSortie(mission);
  game.plane = newFlightState(startPosition(mission));
  renderer.setPhase(mission.phase);
  game.screen = 'flying';
  game.endTimer = 0;
  game.debrief = null;
  game.camHeading = game.plane.heading;
  game.camPitch = 0.1;
  game.camRoll = 0;
  announce(mission.name + ' — ' + mission.subtitle);
}

function finishSortie() {
  const { sortie, plane: s } = game;
  const result = sortieScore(sortie, s);
  const gradeInfo = sortieGrade(sortie, s, result.score);
  const isBest = !s.crashed && sortie.mission.parTime > 0
    ? saveBest(sortie.mission.id, {
        score: result.score, grade: gradeInfo.grade,
        medal: gradeInfo.medal, time: Math.round(sortie.time),
      })
    : false;
  game.debrief = { result, gradeInfo, isBest };
  game.screen = 'debrief';
  sound.fanfare(!s.crashed && gradeInfo.grade !== 'D');
  announce('Sortie complete. Score ' + result.score + ', grade ' + gradeInfo.grade);
}

function handleFlightEvents(events) {
  const { sortie, plane: s } = game;
  for (const e of events) {
    if (e === 'liftoff' && !sortie.started) {
      sortie.started = true;
      message('AIRBORNE — ' + (sortie.rings.length ? 'follow the gold marker' : 'the coast is yours'), '#7dff9a');
    } else if (e === 'touchdown' && s.touchdown) {
      sound.touchdown(s.touchdown.sink);
      message(s.touchdown.grade + ' TOUCHDOWN', s.touchdown.damage > 15 ? '#ff9a8a' : '#7dff9a');
      if (s.touchdown.onStrip && sortie.nextRing >= sortie.rings.length && sortie.started) {
        sortie.landedHome = true;
      }
    } else if (e === 'engine-out') {
      sound.engineSputter();
      message('ENGINE OUT — glide her home', '#ff5a4d', 3.4);
    } else if (e === 'crash') {
      sound.crash();
      game.endTimer = 1.7;
    }
  }
}

function updateFlying(dt) {
  const { sortie, plane: s } = game;
  const stick = input.read();
  s.throttle = Math.max(0, Math.min(1, s.throttle + input.takeWheelThrottle()));
  if (input.wasPressed('KeyF')) { s.flaps = !s.flaps; message(s.flaps ? 'FLAPS DOWN' : 'FLAPS UP', '#6fe3ff', 1.4); }
  s.brake = input.keys.has('KeyB');
  if (input.wasPressed('KeyC')) game.view = game.view === 'chase' ? 'cockpit' : 'chase';
  if (input.wasPressed('KeyI')) input.invertPitch = !input.invertPitch;
  if (input.wasPressed('KeyM')) message(sound.toggleMute() ? 'SOUND OFF' : 'SOUND ON', '#6fe3ff', 1.2);
  if (input.wasPressed('KeyR')) { startSortie(game.mission); return; }
  if (input.wasPressed('KeyP') || input.wasPressed('Escape')) {
    if (!sortie.mission.parTime && input.wasPressed('Escape') && sortie.started) {
      sortie.finished = true;
      sortie.landedHome = s.onGround && Math.abs(s.z - WORLD.runway.z) < 30;
      finishSortie();
      return;
    }
    game.screen = 'paused';
    return;
  }

  const prev = { x: s.x, y: s.y, z: s.z };
  const weather = {
    windX: sortie.mission.wind.x, windZ: sortie.mission.wind.z,
    gust: sortie.mission.wind.gust,
  };
  const events = stepFlight(s, stick, dt, weather);
  handleFlightEvents(events);
  if (sortie.started && !sortie.finished) sortie.time += dt;

  // Ring judging.
  const ringResult = checkRing(sortie, s, prev);
  if (ringResult) {
    if (ringResult.hit) {
      sound.ringChime(ringResult.centred, sortie.streak);
      message(ringResult.centred ? 'DEAD CENTRE +' + ringResult.points : 'RING +' + ringResult.points,
        ringResult.centred ? '#ffd24d' : '#7dff9a');
      if (sortie.nextRing >= sortie.rings.length) {
        message('ALL RINGS — bring her home to runway 09', '#ffd24d', 3.2);
      }
    } else {
      sound.ringMiss();
      message('RING MISSED', '#ff9a8a');
    }
  }

  // Ceiling discipline on the canyon run.
  if (sortie.mission.ceiling && !s.onGround && s.y > sortie.mission.ceiling) {
    sortie.ceilingTimer += dt;
    if (sortie.ceilingTimer > 3) {
      sortie.ceilingTimer = 0;
      sortie.ceilingBusts++;
      message('CEILING BUST −120', '#ffb84d');
    }
  } else {
    sortie.ceilingTimer = Math.max(0, sortie.ceilingTimer - dt);
  }

  // Stall horn, politely throttled.
  game.stallHornTimer -= dt;
  if (s.stalled && game.stallHornTimer <= 0) {
    sound.stallHorn();
    game.stallHornTimer = 0.55;
  }

  // Sortie end: home and stopped, or crashed and settled.
  if (s.crashed) {
    game.endTimer -= dt;
    if (game.endTimer <= 0) { sortie.finished = true; finishSortie(); }
  } else if (sortie.started && s.onGround && s.speed < 2.5 && sortie.mission.parTime) {
    if (sortie.nextRing >= sortie.rings.length) {
      sortie.finished = true;
      sortie.landedHome = Math.abs(s.z - WORLD.runway.z) < 34 &&
        s.x > WORLD.runway.thresholdX - 60 && s.x < WORLD.runway.endX + 60;
      finishSortie();
    } else if (s.fuel <= 0 || s.damage > 70) {
      sortie.finished = true;
      finishSortie();
    }
  }
  sound.update(s, true);
}

function updateBoard() {
  if (input.wasPressed('ArrowLeft') || input.wasPressed('KeyA')) {
    game.selected = (game.selected + MISSIONS.length - 1) % MISSIONS.length;
    sound.uiClick();
  }
  if (input.wasPressed('ArrowRight') || input.wasPressed('KeyD')) {
    game.selected = (game.selected + 1) % MISSIONS.length;
    sound.uiClick();
  }
  if (input.wasPressed('Enter') || input.wasPressed('Space')) {
    game.mission = MISSIONS[game.selected];
    game.screen = 'briefing';
    sound.uiClick();
  }
}

glCanvas.addEventListener('pointerdown', (e) => {
  sound.wake();
  if (game.screen === 'board') {
    const idx = missionCardAt(game.board, innerWidth, e.clientX, e.clientY);
    if (idx >= 0) {
      game.selected = idx;
      game.mission = MISSIONS[idx];
      game.screen = 'briefing';
      sound.uiClick();
    }
  } else if (game.screen === 'briefing') {
    startSortie(game.mission);
  } else if (game.screen === 'debrief') {
    game.screen = 'board';
  }
});
addEventListener('keydown', () => sound.wake());

// Ring meshes are cached per radius and state colour.
const ringMeshCache = new Map();
function ringMesh(radius, colorKey, color) {
  const key = radius + ':' + colorKey;
  if (!ringMeshCache.has(key)) {
    ringMeshCache.set(key, renderer.upload(
      new Float32Array(buildRingMesh(radius, color).data), 11));
  }
  return ringMeshCache.get(key);
}
let pillarMesh = null;

function drawRings(scene, viewProj) {
  const { sortie } = game;
  if (!sortie || !sortie.rings.length) return;
  if (!pillarMesh) {
    pillarMesh = renderer.upload(new Float32Array(buildPillarMesh(420, [1, 0.82, 0.3]).data), 11);
  }
  sortie.rings.forEach((ring, i) => {
    const isNext = i === sortie.nextRing;
    const color = ring.passed ? [0.3, 1, 0.45] : ring.missed ? [0.55, 0.2, 0.18]
        : isNext ? [0.98, 0.60, 0.07] : [0.35, 0.8, 0.95];
    const key = ring.passed ? 'done' : ring.missed ? 'miss' : isNext ? 'next' : 'wait';
    const model = mat4Multiply(mat4Translate(ring.x, ring.y, ring.z), mat4RotateY(-ring.heading));
    const pulse = isNext ? 1.08 + Math.sin(game.time * 5) * 0.22 : ring.passed ? 0.55 : 0.95;
    renderer.drawGlowMesh(ringMesh(ring.r, key, color), scene, viewProj, model,
      pulse, ring.passed || ring.missed ? 0.55 : 1.0);
    if (isNext) {
      renderer.drawGlowMesh(pillarMesh, scene, viewProj,
        mat4Translate(ring.x, ring.y, ring.z), 0.5 + Math.sin(game.time * 5) * 0.14, 0.10);
    }
  });
}

// Camera rig: chase with lag and speed-sensitive distance, or the pilot's
// eye in the cockpit. Buffet shake rides on top of both.
function updateCamera(dt) {
  const s = game.plane;
  const shake = (s.buffet || 0) * 0.05;
  const jitter = () => (Math.random() - 0.5) * shake;
  if (game.view === 'cockpit' && game.screen !== 'board') {
    const base = aircraftMatrix(s);
    const eye = {
      x: base[0] * 0 + base[4] * 1.02 + base[8] * -2.05 + base[12],
      y: base[1] * 0 + base[5] * 1.02 + base[9] * -2.05 + base[13],
      z: base[2] * 0 + base[6] * 1.02 + base[10] * -2.05 + base[14],
    };
    return {
      cam: eye,
      camHeading: s.heading + jitter(),
      camPitch: s.pitch - 0.035 + jitter(),
      camRoll: s.roll,
      fov: 1.12,
    };
  }
  // Chase: ease heading/pitch/roll toward the plane's, sit behind and above.
  const easeAngle = (cur, target, rate) => {
    let d = target - cur;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return cur + d * Math.min(1, rate * dt);
  };
  game.camHeading = easeAngle(game.camHeading, s.heading, 3.2);
  game.camPitch += ((s.pitch * 0.72) - game.camPitch) * Math.min(1, 3.6 * dt);
  game.camRoll += ((s.roll * 0.55) - game.camRoll) * Math.min(1, 3.2 * dt);
  const dist = 15.5 + s.speed * 0.038;
  const back = {
    x: Math.sin(game.camHeading), z: -Math.cos(game.camHeading),
  };
  const side = { x: Math.cos(game.camHeading), z: Math.sin(game.camHeading) };
  const cam = {
    x: s.x - back.x * dist * Math.cos(game.camPitch) + side.x * 2.4,
    y: s.y + 4.4 - Math.sin(game.camPitch) * dist * 0.55,
    z: s.z - back.z * dist * Math.cos(game.camPitch) + side.z * 2.4,
  };
  const floor = Math.max(terrainHeight(cam.x, cam.z), 0) + 2.2;
  if (cam.y < floor) cam.y = floor;
  return {
    cam,
    camHeading: game.camHeading + jitter(),
    camPitch: game.camPitch - 0.10 + jitter(),
    camRoll: game.camRoll,
    fov: 1.04 + Math.min(0.16, s.speed / 700),
  };
}

let lastStamp = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - lastStamp) / 1000);
  lastStamp = now;
  if (game.shotMode && game.shotFrames > 40) dt = 0;   // frozen for the camera
  game.time += dt;
  const s = () => game.plane;

  if (game.screen === 'board') {
    boardAutopilot(dt);
    updateBoard();
    sound.update(s(), false);
  } else if (game.screen === 'briefing') {
    if (input.wasPressed('Enter') || input.wasPressed('Space')) startSortie(game.mission);
    if (input.wasPressed('Escape')) game.screen = 'board';
  } else if (game.screen === 'flying') {
    if (dt > 0) updateFlying(dt);
  } else if (game.screen === 'paused') {
    if (input.wasPressed('KeyP') || input.wasPressed('Escape')) game.screen = 'flying';
    if (input.wasPressed('KeyR')) startSortie(game.mission);
    if (input.wasPressed('KeyQ')) game.screen = 'board';
    if (input.wasPressed('KeyC')) game.view = game.view === 'chase' ? 'cockpit' : 'chase';
    if (input.wasPressed('KeyI')) input.invertPitch = !input.invertPitch;
    if (input.wasPressed('KeyM')) sound.toggleMute();
  } else if (game.screen === 'debrief') {
    if (input.wasPressed('Enter') || input.wasPressed('Escape')) game.screen = 'board';
    if (input.wasPressed('KeyR')) startSortie(game.mission);
  }

  if (!game.plane) boardAutopilot(0);
  game.propAngle += dt * (4 + s().rpm * 46);

  const stick = input.stick;
  const scene = updateCamera(dt || 0.016);
  // The rival courier races every airborne sortie (never on the board).
  const racing = game.screen !== 'board' && !s().onGround;
  if (game.sortie) {
    game.sortie.rivalGap = racing
      ? rivalGap(s(), rivalState(s(), game.time)) : 0;
  }
  scene.lights = navLightPositions(s(), game.time);
  scene.drawLit = (r, viewProj) => {
    if (racing) {
      const rivalLights = drawRival(r, scene, viewProj, s(), game.time, game.propAngle);
      scene.lights.push(...rivalLights);
    }
    drawAircraft(r, scene, viewProj, s(), stick, game.propAngle, game.view);
  };
  scene.drawGlow = (r, viewProj) => drawRings(scene, viewProj);
  renderer.draw(scene, dt);

  // Instrument overlay.
  const w = innerWidth, h = innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 1.6);
  if (hudCanvas.width !== Math.floor(w * dpr)) {
    hudCanvas.width = Math.floor(w * dpr);
    hudCanvas.height = Math.floor(h * dpr);
  }
  hud.setTransform(dpr, 0, 0, dpr, 0, 0);
  hud.clearRect(0, 0, w, h);

  if (game.screen === 'board') {
    game.board = drawTitleBoard(hud, w, h, game.selected, loadBests(), game.time);
  } else if (game.screen === 'briefing') {
    drawHud(hud, w, h, s(), game.sortie, scene, game.view, game.time);
    drawBriefing(hud, w, h, game.mission, game.time);
  } else if (game.screen === 'flying' || game.screen === 'paused') {
    drawHud(hud, w, h, s(), game.sortie, scene, game.view, game.time);
    if (game.screen === 'flying') drawCountdownHint(hud, w, h, s(), game.sortie);
    if (game.screen === 'paused') drawPause(hud, w, h);
  } else if (game.screen === 'debrief' && game.debrief) {
    drawHud(hud, w, h, s(), game.sortie, scene, game.view, game.time);
    drawDebrief(hud, w, h, game.sortie, s(),
      game.debrief.result, game.debrief.gradeInfo, game.debrief.isBest, game.time);
  }

  input.endFrame();
  if (game.shotMode) game.shotFrames++;
}

// Staged screenshot scenes (?shot=cover|cockpit|night|board): deterministic
// poses so the cover shows the game at its best, every render identical.
const shotParam = new URLSearchParams(location.search).get('shot');
if (shotParam) {
  game.shotMode = shotParam;
  stageShot(shotParam, game, { startSortie, MISSIONS, newFlightState });
}
boardAutopilot(0);
if (game.shotMode) stageShot(game.shotMode, game, { startSortie, MISSIONS, newFlightState });
requestAnimationFrame(frame);

export { game, knots };
