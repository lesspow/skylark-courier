// aircraft.js — the Skylark Mk.IV mail plane, built from tapered prisms:
// cream-and-crimson fuselage, parasol wing with struts, glass canopy,
// spinning propeller, fixed gear with spats, and control surfaces that
// actually move with the stick. Local space: nose -z, right wing +x, up +y.

import { MeshBuilder, mat4Multiply, mat4Translate, mat4RotateX, mat4RotateY, mat4RotateZ } from './render3d.js';

const CREAM = [0.93, 0.88, 0.76];
const CRIMSON = [0.62, 0.14, 0.16];
const NAVY = [0.13, 0.20, 0.34];
const DARK = [0.16, 0.16, 0.18];
const GLASS = [0.10, 0.20, 0.30];
const METAL = [0.55, 0.57, 0.60];

// A tapered box segment between two stations along z: the fuselage loom.
function fuselageSegment(mb, z0, z1, w0, w1, h0, h1, cy0, cy1, color) {
  const ring = (z, w, h, cy) => [
    [-w, cy + h * 0.55, z], [w, cy + h * 0.55, z],
    [w, cy - h * 0.45, z], [-w, cy - h * 0.45, z],
  ];
  const A = ring(z0, w0, h0, cy0), B = ring(z1, w1, h1, cy1);
  const normals = [[0, 1, 0], [1, 0, 0], [0, -1, 0], [-1, 0, 0]];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const shade = [1.0, 0.86, 0.62, 0.86][i];
    const c = color.map((v) => v * shade);
    const V = (p) => [...p, ...normals[i], ...c, 0, 0];
    mb.quad(V(A[i]), V(A[j]), V(B[j]), V(B[i]));
  }
}

// A wing panel: tapered, slight dihedral, coloured top with crimson tips.
function wingPanel(mb, side, span, chordRoot, chordTip, y, zc, thickness) {
  const x0 = 0.4 * side, x1 = span * side;
  const y1 = y + Math.abs(span) * 0.055;
  const top = (x, yy, z) => [x, yy, z, 0, 1, 0, ...CREAM, 0, 0];
  const tip = (x, yy, z) => [x, yy, z, 0, 1, 0, ...CRIMSON, 0, 0];
  const under = (x, yy, z) => [x, yy, z, 0, -1, 0, 0.72, 0.68, 0.58, 0, 0];
  const xm = x0 + (x1 - x0) * 0.72;
  const ym = y + (y1 - y) * 0.72;
  const chordM = chordRoot + (chordTip - chordRoot) * 0.72;
  // Upper surface, cream inboard and crimson outboard.
  mb.quad(top(x0, y, zc - chordRoot / 2), top(xm, ym, zc - chordM / 2),
          top(xm, ym, zc + chordM / 2), top(x0, y, zc + chordRoot / 2));
  mb.quad(tip(xm, ym, zc - chordM / 2), tip(x1, y1, zc - chordTip / 2),
          tip(x1, y1, zc + chordTip / 2), tip(xm, ym, zc + chordM / 2));
  // Underside and leading edge.
  mb.quad(under(x0, y - thickness, zc + chordRoot / 2), under(xm, ym - thickness, zc + chordM / 2),
          under(xm, ym - thickness, zc - chordM / 2), under(x0, y - thickness, zc - chordRoot / 2));
  mb.quad(under(xm, ym - thickness, zc + chordM / 2), under(x1, y1 - thickness, zc + chordTip / 2),
          under(x1, y1 - thickness, zc - chordTip / 2), under(xm, ym - thickness, zc - chordM / 2));
  const le = (x, yy, z) => [x, yy, z, 0, 0.25, -1, ...CRIMSON, 0, 0];
  mb.quad(le(x0, y - thickness, zc - chordRoot / 2), le(x1, y1 - thickness, zc - chordTip / 2),
          le(x1, y1, zc - chordTip / 2), le(x0, y, zc - chordRoot / 2));
}

export function buildAircraftMeshes(renderer) {
  const body = new MeshBuilder();
  // Fuselage stations, nose to tail.
  fuselageSegment(body, -4.3, -3.4, 0.30, 0.52, 0.62, 0.95, 0.10, 0.05, CRIMSON);   // cowling
  fuselageSegment(body, -3.4, -1.6, 0.52, 0.58, 0.95, 1.05, 0.05, 0.08, CREAM);
  fuselageSegment(body, -1.6, 0.6, 0.58, 0.52, 1.05, 0.95, 0.08, 0.10, CREAM);
  fuselageSegment(body, 0.6, 2.6, 0.52, 0.30, 0.95, 0.62, 0.10, 0.16, CREAM);
  fuselageSegment(body, 2.6, 4.2, 0.30, 0.10, 0.62, 0.34, 0.16, 0.24, CRIMSON);
  // Crimson cheatline along the cabin.
  body.box(0.585, 0.02, -0.5, 0.04, 0.42, 3.4, CRIMSON);
  body.box(-0.585, 0.02, -0.5, 0.04, 0.42, 3.4, CRIMSON);
  // Canopy glasshouse.
  fuselageSegment(body, -1.55, -0.2, 0.44, 0.46, 0.55, 0.62, 0.62, 0.66, GLASS);
  fuselageSegment(body, -0.2, 0.75, 0.46, 0.30, 0.62, 0.40, 0.66, 0.58, GLASS);
  body.box(0, 0.98, -0.55, 0.10, 0.10, 1.9, CRIMSON);                              // canopy spine
  // Parasol wing + cabane and lift struts.
  wingPanel(body, 1, 5.6, 1.85, 1.25, 1.18, -0.55, 0.21);
  wingPanel(body, -1, 5.6, 1.85, 1.25, 1.18, -0.55, 0.21);
  for (const side of [1, -1]) body.box(side * 2.95, 1.37, -0.55, 5.1, 0.035, 0.30, CRIMSON); // wing stripe
  body.box(0, 1.16, -0.55, 0.9, 0.14, 1.8, CREAM);
  for (const side of [1, -1]) {
    body.box(side * 0.42, 0.82, -1.05, 0.15, 0.85, 0.15, NAVY);
    body.box(side * 0.42, 0.82, -0.05, 0.15, 0.85, 0.15, NAVY);
    const strut = new MeshBuilder();
    strut.box(0, 0, 0, 0.14, 2.6, 0.14, NAVY);
    body.data.push(...transformBuilder(strut,
      mat4Multiply(mat4Translate(side * 1.55, 0.45, -0.85), mat4RotateZ(side * 0.98))));
    const strut2 = new MeshBuilder();
    strut2.box(0, 0, 0, 0.14, 2.6, 0.14, NAVY);
    body.data.push(...transformBuilder(strut2,
      mat4Multiply(mat4Translate(side * 1.55, 0.45, -0.25), mat4RotateZ(side * 0.98))));
  }
  // Tailplane and fin (fixed parts; elevator/rudder are separate).
  wingPanel(body, 1, 2.05, 1.05, 0.8, 0.34, 3.85, 0.09);
  wingPanel(body, -1, 2.05, 1.05, 0.8, 0.34, 3.85, 0.09);
  const fin = new MeshBuilder();
  const F = (y, z) => [0, y, z, 1, 0, 0, ...CRIMSON, 0, 0];
  const F2 = (y, z) => [0, y, z, -1, 0, 0, ...CRIMSON, 0, 0];
  fin.quad(F(0.35, 3.1), F(1.55, 3.75), F(1.55, 4.25), F(0.35, 4.3));
  fin.quad(F2(0.35, 4.3), F2(1.55, 4.25), F2(1.55, 3.75), F2(0.35, 3.1));
  body.data.push(...fin.data);
  body.box(0, 1.62, 4.0, 0.1, 0.16, 0.6, CREAM);
  // Fixed gear: legs, spats, wheels, tailwheel.
  for (const side of [1, -1]) {
    body.box(side * 0.95, -0.85, -1.15, 0.13, 1.15, 0.13, NAVY);
    body.box(side * 0.62, -0.62, -0.55, 0.10, 0.10, 1.3, NAVY);
    fuselageSegment(body, -1.75, -0.55, 0.16, 0.16, 0.62, 0.62, -1.42, -1.42, CRIMSON);
    // spat is centred on x=0 in the segment helper; shift it outboard:
    shiftLastVerts(body, 24, side * 1.02, 0, 0);
    body.cylinder(side * 1.02, -1.78, -1.15, 0.42, 0.30, DARK, 12);
    rotateLastVertsZ(body, 12 * 6, Math.PI / 2, side * 1.02, -1.63, -1.15);
    body.cylinder(side * 1.02, -1.78, -1.15, 0.20, 0.34, METAL, 10);
    rotateLastVertsZ(body, 10 * 6, Math.PI / 2, side * 1.02, -1.61, -1.15);
  }
  body.box(0, -0.28, 4.05, 0.09, 0.5, 0.09, NAVY);
  body.cylinder(0, -0.62, 4.05, 0.17, 0.12, DARK, 8);
  rotateLastVertsZ(body, 8 * 6, Math.PI / 2, 0, -0.56, 4.05);
  // Exhaust stubs and intake.
  body.box(0.45, -0.28, -3.7, 0.16, 0.16, 0.7, DARK);
  body.box(-0.45, -0.28, -3.7, 0.16, 0.16, 0.7, DARK);
  body.box(0, -0.42, -4.05, 0.5, 0.22, 0.4, DARK);

  // Propeller: two blades + spinner, spun around z at the nose.
  const prop = new MeshBuilder();
  for (const side of [1, -1]) {
    prop.box(side * 0.85, 0, 0, 1.55, 0.24, 0.07, [0.30, 0.20, 0.13]);
    prop.box(side * 1.52, 0, 0, 0.22, 0.26, 0.08, [0.95, 0.80, 0.25]);
  }
  prop.cylinder(0, -0.16, 0, 0.17, 0.34, CRIMSON, 10);
  rotateLastVertsX(prop, 10 * 6, Math.PI / 2, 0, 0, 0);
  const spinner = new MeshBuilder();
  spinner.cone(0, 0, 0, 0.30, 0.75, CRIMSON, 12);
  rotateLastVertsX(spinner, 12 * 3, -Math.PI / 2, 0, 0, 0);
  prop.data.push(...spinner.data);

  // Translucent prop disc for high rpm.
  const disc = new MeshBuilder();
  const seg = 28;
  for (let i = 0; i < seg; i++) {
    const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2;
    const P = (a, r) => [Math.cos(a) * r, Math.sin(a) * r, 0, 0, 0, -1, 0.85, 0.85, 0.88, 0, 0];
    disc.quad(P(a0, 0.25), P(a1, 0.25), P(a1, 1.72), P(a0, 1.72));
  }

  // Control surfaces, hinged at their leading edges (local origin = hinge).
  const aileronR = controlSurface(2.5, 0.52);
  const aileronL = controlSurface(2.5, 0.52);
  const elevator = controlSurface(3.7, 0.55);
  const rudder = new MeshBuilder();
  const R = (y, z, s) => [0, y, z, s, 0, 0, ...CREAM, 0, 0];
  rudder.quad(R(0, 0, 1), R(1.18, 0.02, 1), R(1.18, 0.62, 1), R(0, 0.66, 1));
  rudder.quad(R(0, 0.66, -1), R(1.18, 0.62, -1), R(1.18, 0.02, -1), R(0, 0, -1));
  rudder.box(0, 0.95, 0.34, 0.06, 0.30, 0.5, NAVY);

  return {
    body: renderer.upload(new Float32Array(body.data), 11),
    prop: renderer.upload(new Float32Array(prop.data), 11),
    disc: renderer.upload(new Float32Array(disc.data), 11),
    aileronR: renderer.upload(new Float32Array(aileronR.data), 11),
    aileronL: renderer.upload(new Float32Array(aileronL.data), 11),
    elevator: renderer.upload(new Float32Array(elevator.data), 11),
    rudder: renderer.upload(new Float32Array(rudder.data), 11),
  };
}

function controlSurface(span, chord) {
  const mb = new MeshBuilder();
  const T = (x, z) => [x, 0, z, 0, 1, 0, ...CREAM, 0, 0];
  const B = (x, z) => [x, -0.07, z, 0, -1, 0, 0.72, 0.68, 0.58, 0, 0];
  mb.quad(T(-span / 2, 0), T(span / 2, 0), T(span / 2, chord), T(-span / 2, chord));
  mb.quad(B(-span / 2, chord), B(span / 2, chord), B(span / 2, 0), B(-span / 2, 0));
  mb.box(0, -0.02, chord - 0.05, span, 0.09, 0.1, CRIMSON);
  return mb;
}

function transformBuilder(mb, m) {
  const out = [];
  for (let i = 0; i < mb.data.length; i += 11) {
    const [x, y, z, nx, ny, nz, r, g, b, u, v] = mb.data.slice(i, i + 11);
    out.push(
      m[0] * x + m[4] * y + m[8] * z + m[12],
      m[1] * x + m[5] * y + m[9] * z + m[13],
      m[2] * x + m[6] * y + m[10] * z + m[14],
      m[0] * nx + m[4] * ny + m[8] * nz,
      m[1] * nx + m[5] * ny + m[9] * nz,
      m[2] * nx + m[6] * ny + m[10] * nz,
      r, g, b, u, v);
  }
  return out;
}

function shiftLastVerts(mb, verts, dx, dy, dz) {
  for (let i = mb.data.length - verts * 11; i < mb.data.length; i += 11) {
    mb.data[i] += dx; mb.data[i + 1] += dy; mb.data[i + 2] += dz;
  }
}

function rotateLastVertsZ(mb, verts, angle, cx, cy, cz) {
  const c = Math.cos(angle), s = Math.sin(angle);
  for (let i = mb.data.length - verts * 11; i < mb.data.length; i += 11) {
    const x = mb.data[i] - cx, y = mb.data[i + 1] - cy;
    mb.data[i] = cx + x * c - y * s;
    mb.data[i + 1] = cy + x * s + y * c;
    const nx = mb.data[i + 3], ny = mb.data[i + 4];
    mb.data[i + 3] = nx * c - ny * s;
    mb.data[i + 4] = nx * s + ny * c;
  }
}

function rotateLastVertsX(mb, verts, angle, cx, cy, cz) {
  const c = Math.cos(angle), s = Math.sin(angle);
  for (let i = mb.data.length - verts * 11; i < mb.data.length; i += 11) {
    const y = mb.data[i + 1] - cy, z = mb.data[i + 2] - cz;
    mb.data[i + 1] = cy + y * c - z * s;
    mb.data[i + 2] = cz + y * s + z * c;
    const ny = mb.data[i + 4], nz = mb.data[i + 5];
    mb.data[i + 4] = ny * c - nz * s;
    mb.data[i + 5] = ny * s + nz * c;
  }
}

// Model matrix for the whole aircraft from flight state.
export function aircraftMatrix(s) {
  let m = mat4Translate(s.x, s.y, s.z);
  m = mat4Multiply(m, mat4RotateY(-s.heading));
  m = mat4Multiply(m, mat4RotateX(s.pitch));
  m = mat4Multiply(m, mat4RotateZ(-s.roll));
  return m;
}

// Draw the plane (and moving surfaces) into the renderer's lit pass.
// `view` is 'chase' (whole plane) or 'cockpit' (nose and prop only,
// the rest is hidden by the 2D cockpit frame drawn over it).
export function drawAircraft(renderer, scene, viewProj, s, stick, propAngle, view) {
  const base = aircraftMatrix(s);
  renderer.setLitUniforms(scene, viewProj, base, null, 0);
  renderer.drawLitMesh(renderer.aircraft.body);
  // Ailerons deflect opposite, elevator with pitch stick, rudder with yaw.
  const ail = stick.roll * 0.42;
  const drawPart = (mesh, hinge, rot) => {
    const m = mat4Multiply(base, mat4Multiply(mat4Translate(...hinge), rot));
    renderer.setLitUniforms(scene, viewProj, m, null, 0);
    renderer.drawLitMesh(mesh);
  };
  drawPart(renderer.aircraft.aileronR, [3.9, 1.44, 0.18], mat4RotateX(ail));
  drawPart(renderer.aircraft.aileronL, [-3.9, 1.44, 0.18], mat4RotateX(-ail));
  drawPart(renderer.aircraft.elevator, [0, 0.36, 4.28], mat4RotateX(-stick.pitch * 0.45));
  drawPart(renderer.aircraft.rudder, [0, 0.38, 4.28], mat4RotateY(stick.rudder * 0.5));
  // Propeller: solid blades only from outside. From the pilot's seat a
  // frozen blade is a pillar across the windscreen, so the cockpit sees
  // the translucent blur disc and spinner alone, as a real prop reads.
  if (view !== 'cockpit') {
    const propM = mat4Multiply(base,
      mat4Multiply(mat4Translate(0, 0.10, -4.42), mat4RotateZ(propAngle)));
    renderer.setLitUniforms(scene, viewProj, propM, null, 0);
    renderer.drawLitMesh(renderer.aircraft.prop);
  }
  if (s.rpm > 0.2) {
    const discM = mat4Multiply(base, mat4Translate(0, 0.10, -4.40));
    const gl = renderer.gl;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    renderer.drawGlowMesh(renderer.aircraft.disc, scene, viewProj, discM,
      0.42, (view === 'cockpit' ? 0.5 : 1) * (0.06 + s.rpm * 0.10));
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }
  return base;
}

// World positions of the nav lights, for the sprite pass.
export function navLightPositions(s, time) {
  const base = aircraftMatrix(s);
  const at = (x, y, z) => ({
    x: base[0] * x + base[4] * y + base[8] * z + base[12],
    y: base[1] * x + base[5] * y + base[9] * z + base[13],
    z: base[2] * x + base[6] * y + base[10] * z + base[14],
  });
  const strobe = (time % 1.1) < 0.07 ? 1 : 0.12;
  return [
    { ...at(5.62, 1.5, -0.55), size: 0.65, tint: [0.2, 1, 0.35, 0.9] },   // starboard green
    { ...at(-5.62, 1.5, -0.55), size: 0.65, tint: [1, 0.18, 0.14, 0.9] }, // port red
    { ...at(0, 0.4, 4.45), size: 0.8, tint: [1, 1, 1, strobe] },         // tail strobe
    { ...at(0, 1.72, 4.0), size: 0.6, tint: [1, 0.2, 0.15, 0.8] },       // fin beacon
  ];
}
