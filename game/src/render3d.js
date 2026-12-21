// render3d.js — a hand-rolled WebGL1 engine for the Shattered Coast:
// heightfield island, specular sea with shore foam, gradient sky with sun
// and stars, billboard clouds, and one lambert+fog shader for everything
// solid. No library: every vertex is built by the mesh helpers below.

import { WORLD, terrainHeight, terrainSlope, scatterTrees, scatterTown, makeRng, canyonCentreX } from './world.js';

// ---------- small matrix kit (column-major, like WebGL wants) ----------
export function mat4Identity() { return [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]; }
export function mat4Multiply(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
    for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
export function mat4Perspective(fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY / 2), nf = 1 / (near - far);
  return [f / aspect,0,0,0, 0,f,0,0, 0,0,(far + near) * nf,-1, 0,0,2 * far * near * nf,0];
}
export function mat4Translate(x, y, z) { const m = mat4Identity(); m[12] = x; m[13] = y; m[14] = z; return m; }
export function mat4RotateX(a) { const c = Math.cos(a), s = Math.sin(a); return [1,0,0,0, 0,c,s,0, 0,-s,c,0, 0,0,0,1]; }
export function mat4RotateY(a) { const c = Math.cos(a), s = Math.sin(a); return [c,0,-s,0, 0,1,0,0, s,0,c,0, 0,0,0,1]; }
export function mat4RotateZ(a) { const c = Math.cos(a), s = Math.sin(a); return [c,s,0,0, -s,c,0,0, 0,0,1,0, 0,0,0,1]; }
export function mat4Scale(x, y, z) { return [x,0,0,0, 0,y,0,0, 0,0,z,0, 0,0,0,1]; }

// View matrix from a camera at `eye` flying with heading/pitch/roll.
// Heading 0 = north (-z), pitch up positive, roll right positive.
export function viewFromFlight(eye, heading, pitch, roll) {
  let m = mat4RotateZ(roll);
  m = mat4Multiply(m, mat4RotateX(-pitch));
  m = mat4Multiply(m, mat4RotateY(heading));
  m = mat4Multiply(m, mat4Translate(-eye.x, -eye.y, -eye.z));
  return m;
}

// Camera basis in world space, for the sky shader and billboards.
export function cameraBasis(heading, pitch, roll) {
  const ch = Math.cos(heading), sh = Math.sin(heading);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const forward = [sh * cp, sp, -ch * cp];
  const right0 = [ch, 0, sh];
  const up0 = [
    right0[1] * forward[2] - right0[2] * forward[1],
    right0[2] * forward[0] - right0[0] * forward[2],
    right0[0] * forward[1] - right0[1] * forward[0],
  ];
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const right = right0.map((v, i) => v * cr - up0[i] * sr);
  const up = right0.map((v, i) => v * sr + up0[i] * cr);
  return { forward, right, up };
}

export function projectPoint(mvp, p, w, h) {
  const x = mvp[0] * p.x + mvp[4] * p.y + mvp[8] * p.z + mvp[12];
  const y = mvp[1] * p.x + mvp[5] * p.y + mvp[9] * p.z + mvp[13];
  const z = mvp[2] * p.x + mvp[6] * p.y + mvp[10] * p.z + mvp[14];
  const ww = mvp[3] * p.x + mvp[7] * p.y + mvp[11] * p.z + mvp[15];
  if (ww <= 0.1) return null;
  return { x: (x / ww * 0.5 + 0.5) * w, y: (0.5 - y / ww * 0.5) * h, depth: z / ww, behind: false };
}

// ---------- time of day ----------
export const DAY_PHASES = {
  dawn: {
    sunDir: [0.86, 0.20, -0.30], sunColor: [1.08, 0.64, 0.38], ambient: [0.36, 0.40, 0.52],
    skyTop: [0.10, 0.26, 0.58], skyHorizon: [1.02, 0.60, 0.36], fog: [0.86, 0.63, 0.50],
    fogDensity: 0.00013, stars: 0.12, lamps: 0.55, cloudTint: [1.05, 0.80, 0.66],
  },
  midday: {
    sunDir: [0.35, 0.85, 0.25], sunColor: [1.05, 1.0, 0.92], ambient: [0.42, 0.48, 0.56],
    skyTop: [0.12, 0.36, 0.72], skyHorizon: [0.72, 0.84, 0.94], fog: [0.74, 0.84, 0.92],
    fogDensity: 0.00011, stars: 0, lamps: 0.05, cloudTint: [1.02, 1.02, 1.02],
  },
  dusk: {
    sunDir: [-0.88, 0.10, 0.22], sunColor: [1.0, 0.48, 0.28], ambient: [0.26, 0.28, 0.42],
    skyTop: [0.10, 0.16, 0.38], skyHorizon: [0.96, 0.50, 0.30], fog: [0.62, 0.44, 0.42],
    fogDensity: 0.00017, stars: 0.35, lamps: 0.9, cloudTint: [0.96, 0.62, 0.55],
  },
  night: {
    sunDir: [-0.4, 0.55, -0.6], sunColor: [0.38, 0.46, 0.64], ambient: [0.17, 0.20, 0.29],
    skyTop: [0.015, 0.03, 0.09], skyHorizon: [0.10, 0.14, 0.26], fog: [0.07, 0.10, 0.18],
    fogDensity: 0.00019, stars: 1, lamps: 1, cloudTint: [0.30, 0.34, 0.46],
  },
};

// ---------- mesh builder ----------
export class MeshBuilder {
  constructor() { this.data = []; }
  vert(x, y, z, nx, ny, nz, r, g, b, u = 0, v = 0) {
    this.data.push(x, y, z, nx, ny, nz, r, g, b, u, v);
  }
  tri(a, b, c) { this.vert(...a); this.vert(...b); this.vert(...c); }
  quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }
  // Axis-aligned box with per-face shading baked into the normals.
  box(cx, cy, cz, w, h, d, color, rotY = 0) {
    const cos = Math.cos(rotY), sin = Math.sin(rotY);
    const P = (x, y, z, n) => {
      const rx = x * cos + z * sin, rz = -x * sin + z * cos;
      const nx = n[0] * cos + n[2] * sin, nz = -n[0] * sin + n[2] * cos;
      return [cx + rx, cy + y, cz + rz, nx, n[1], nz, color[0], color[1], color[2], 0, 0];
    };
    const x0 = -w / 2, x1 = w / 2, y0 = -h / 2, y1 = h / 2, z0 = -d / 2, z1 = d / 2;
    this.quad(P(x0,y1,z1,[0,1,0]), P(x1,y1,z1,[0,1,0]), P(x1,y1,z0,[0,1,0]), P(x0,y1,z0,[0,1,0]));
    this.quad(P(x0,y0,z0,[0,-1,0]), P(x1,y0,z0,[0,-1,0]), P(x1,y0,z1,[0,-1,0]), P(x0,y0,z1,[0,-1,0]));
    this.quad(P(x0,y0,z1,[0,0,1]), P(x1,y0,z1,[0,0,1]), P(x1,y1,z1,[0,0,1]), P(x0,y1,z1,[0,0,1]));
    this.quad(P(x1,y0,z0,[0,0,-1]), P(x0,y0,z0,[0,0,-1]), P(x0,y1,z0,[0,0,-1]), P(x1,y1,z0,[0,0,-1]));
    this.quad(P(x1,y0,z1,[1,0,0]), P(x1,y0,z0,[1,0,0]), P(x1,y1,z0,[1,0,0]), P(x1,y1,z1,[1,0,0]));
    this.quad(P(x0,y0,z0,[-1,0,0]), P(x0,y0,z1,[-1,0,0]), P(x0,y1,z1,[-1,0,0]), P(x0,y1,z0,[-1,0,0]));
  }
  cone(cx, cy, cz, radius, height, color, sides = 7) {
    for (let i = 0; i < sides; i++) {
      const a0 = i / sides * Math.PI * 2, a1 = (i + 1) / sides * Math.PI * 2;
      const x0 = cx + Math.cos(a0) * radius, z0 = cz + Math.sin(a0) * radius;
      const x1 = cx + Math.cos(a1) * radius, z1 = cz + Math.sin(a1) * radius;
      const nx = Math.cos((a0 + a1) / 2), nz = Math.sin((a0 + a1) / 2);
      const shade = 0.82 + 0.18 * Math.cos(a0 * 3);
      const c = [color[0] * shade, color[1] * shade, color[2] * shade];
      this.tri(
        [x0, cy, z0, nx, 0.45, nz, ...c, 0, 0],
        [x1, cy, z1, nx, 0.45, nz, ...c, 0, 0],
        [cx, cy + height, cz, nx, 0.45, nz, c[0] * 1.12, c[1] * 1.12, c[2] * 1.12, 0, 0]);
    }
  }
  cylinder(cx, cy, cz, radius, height, color, sides = 12, taper = 1) {
    for (let i = 0; i < sides; i++) {
      const a0 = i / sides * Math.PI * 2, a1 = (i + 1) / sides * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const V = (c, s, y, r) => [cx + c * r, y, cz + s * r, c, 0, s, ...color, 0, 0];
      this.quad(V(c0, s0, cy, radius), V(c1, s1, cy, radius),
                V(c1, s1, cy + height, radius * taper), V(c0, s0, cy + height, radius * taper));
    }
  }
  get count() { return this.data.length / 11; }
}

// ---------- shaders ----------
const LIT_VS = `
attribute vec3 aPos; attribute vec3 aNorm; attribute vec3 aColor; attribute vec2 aUv;
uniform mat4 uMvp; uniform mat4 uModel;
varying vec3 vColor; varying vec3 vNorm; varying vec3 vWorld; varying vec2 vUv;
void main(){
  vec4 w = uModel * vec4(aPos, 1.0);
  vWorld = w.xyz; vColor = aColor; vUv = aUv;
  vNorm = normalize(mat3(uModel[0].xyz, uModel[1].xyz, uModel[2].xyz) * aNorm);
  gl_Position = uMvp * vec4(aPos, 1.0);
}`;
const LIT_FS = `
precision mediump float;
varying vec3 vColor; varying vec3 vNorm; varying vec3 vWorld; varying vec2 vUv;
uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uAmbient;
uniform vec3 uFog; uniform float uFogDensity; uniform vec3 uCam;
uniform sampler2D uTex; uniform float uUseTex; uniform float uEmissive;
void main(){
  vec3 base = vColor;
  if (uUseTex > 0.5) base *= texture2D(uTex, vUv).rgb;
  float diff = max(dot(normalize(vNorm), normalize(uSunDir)), 0.0);
  vec3 col = base * (uAmbient + uSunColor * diff) + base * uEmissive;
  float dist = length(vWorld - uCam);
  float f = 1.0 - exp(-uFogDensity * dist);
  gl_FragColor = vec4(mix(col, uFog, clamp(f, 0.0, 1.0)), 1.0);
}`;
const SKY_VS = `
attribute vec2 aPos; varying vec2 vClip;
void main(){ vClip = aPos; gl_Position = vec4(aPos, 0.9999, 1.0); }`;
const SKY_FS = `
precision mediump float;
varying vec2 vClip;
uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSunDir; uniform vec3 uSunColor;
uniform vec3 uRight; uniform vec3 uUp; uniform vec3 uForward; uniform vec2 uTan;
uniform float uStars; uniform float uTime;
float hash(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,45.164))) * 43758.5453); }
void main(){
  vec3 dir = normalize(uForward + uRight * vClip.x * uTan.x + uUp * vClip.y * uTan.y);
  float t = clamp(dir.y * 1.6 + 0.12, 0.0, 1.0);
  vec3 col = mix(uHorizon, uTop, pow(t, 0.72));
  float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
  col += uSunColor * (pow(sunAmt, 1400.0) * 1.6 + pow(sunAmt, 90.0) * 0.50 + pow(sunAmt, 6.0) * 0.18);
  col += uHorizon * pow(1.0 - abs(dir.y), 9.0) * 0.22;
  if (uStars > 0.01 && dir.y > 0.02) {
    vec3 cell = floor(dir * 220.0);
    float s = hash(cell);
    float star = smoothstep(0.997, 1.0, s) * (0.55 + 0.45 * sin(uTime * 2.0 + s * 40.0));
    col += vec3(0.9, 0.94, 1.0) * star * uStars * smoothstep(0.02, 0.3, dir.y);
  }
  gl_FragColor = vec4(col, 1.0);
}`;
const SEA_VS = `
attribute vec3 aPos; uniform mat4 uMvp; varying vec3 vWorld;
void main(){ vWorld = aPos; gl_Position = uMvp * vec4(aPos, 1.0); }`;
const SEA_FS = `
precision mediump float;
varying vec3 vWorld;
uniform vec3 uCam; uniform vec3 uSunDir; uniform vec3 uSunColor;
uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uFog; uniform float uFogDensity;
uniform sampler2D uHeight; uniform float uTime; uniform float uWorldSize;
float wave(vec2 p){
  return sin(p.x * 0.11 + uTime * 1.1) * 0.5 + sin(p.y * 0.13 - uTime * 0.9) * 0.5
       + sin((p.x + p.y) * 0.045 + uTime * 0.6);
}
void main(){
  vec2 huv = vWorld.xz / uWorldSize + 0.5;
  float bed = texture2D(uHeight, huv).r * 900.0 - 60.0;
  float depth = clamp(-bed / 46.0, 0.0, 1.0);
  vec3 col = mix(uShallow, uDeep, depth);
  vec3 viewDir = normalize(vWorld - uCam);
  float e = 2.4;
  float hx = wave(vWorld.xz + vec2(e, 0.0)) - wave(vWorld.xz - vec2(e, 0.0));
  float hz = wave(vWorld.xz + vec2(0.0, e)) - wave(vWorld.xz - vec2(0.0, e));
  vec3 n = normalize(vec3(-hx * 0.16, 1.0, -hz * 0.16));
  vec3 refl = reflect(viewDir, n);
  float spec = pow(max(dot(refl, normalize(uSunDir)), 0.0), 240.0);
  col += uSunColor * spec * 1.5;
  float fres = pow(1.0 - max(dot(-viewDir, n), 0.0), 3.0);
  col += uFog * fres * 0.35;
  float foamBand = smoothstep(3.2, 0.4, -bed) * step(bed, 1.5);
  float foam = foamBand * (0.45 + 0.55 * sin(uTime * 1.6 + bed * 2.6 + wave(vWorld.xz * 0.4) * 2.0));
  col = mix(col, vec3(0.92, 0.96, 0.97), clamp(foam, 0.0, 0.75));
  float dist = length(vWorld - uCam);
  float f = 1.0 - exp(-uFogDensity * dist);
  gl_FragColor = vec4(mix(col, uFog, clamp(f, 0.0, 1.0)), 1.0);
}`;
const SPRITE_VS = `
attribute vec3 aPos; attribute vec2 aCorner; attribute vec4 aTint; attribute float aSize;
uniform mat4 uViewProj; uniform vec3 uRight; uniform vec3 uUp; uniform float uSquash;
varying vec2 vUv; varying vec4 vTint;
void main(){
  vUv = aCorner * 0.5 + 0.5; vTint = aTint;
  vec3 w = aPos + (uRight * aCorner.x + uUp * aCorner.y * uSquash) * aSize;
  gl_Position = uViewProj * vec4(w, 1.0);
}`;
const SPRITE_FS = `
precision mediump float;
varying vec2 vUv; varying vec4 vTint;
uniform sampler2D uTex;
void main(){
  vec4 t = texture2D(uTex, vUv);
  gl_FragColor = vec4(vTint.rgb, t.a * vTint.a);
}`;
const GLOW_VS = `
attribute vec3 aPos; attribute vec3 aNorm; attribute vec3 aColor; attribute vec2 aUv;
uniform mat4 uMvp; uniform mat4 uModel;
varying vec3 vColor; varying vec3 vWorld; varying vec3 vNorm;
void main(){
  vec4 w = uModel * vec4(aPos, 1.0);
  vWorld = w.xyz; vColor = aColor; vNorm = aNorm;
  gl_Position = uMvp * vec4(aPos, 1.0);
}`;
const GLOW_FS = `
precision mediump float;
varying vec3 vColor; varying vec3 vWorld; varying vec3 vNorm;
uniform vec3 uCam; uniform vec3 uFog; uniform float uFogDensity;
uniform float uPulse; uniform float uAlpha;
void main(){
  float dist = length(vWorld - uCam);
  float f = 1.0 - exp(-uFogDensity * dist);
  vec3 col = vColor * uPulse;
  gl_FragColor = vec4(mix(col, uFog, clamp(f, 0.0, 1.0)), uAlpha);
}`;

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
  return sh;
}
function program(gl, vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  const uniforms = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    uniforms[info.name] = gl.getUniformLocation(p, info.name);
  }
  const attribs = {};
  const m = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES);
  for (let i = 0; i < m; i++) {
    const info = gl.getActiveAttrib(p, i);
    attribs[info.name] = gl.getAttribLocation(p, info.name);
  }
  return { p, uniforms, attribs };
}

function canvasTexture(gl, canvas, repeat = false) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
  gl.generateMipmap(gl.TEXTURE_2D);
  return tex;
}

// ---------- procedural textures ----------
function makeRunwayTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 1024;
  const g = c.getContext('2d');
  g.fillStyle = '#33373d'; g.fillRect(0, 0, 256, 1024);
  const rng = makeRng(41);
  for (let i = 0; i < 5200; i++) {
    g.fillStyle = `rgba(${140 + rng() * 60},${145 + rng() * 55},${150 + rng() * 50},${0.05 + rng() * 0.08})`;
    g.fillRect(rng() * 256, rng() * 1024, 2, 2);
  }
  g.fillStyle = '#e8e6da';
  g.fillRect(8, 0, 5, 1024); g.fillRect(243, 0, 5, 1024);          // edge lines
  for (let y = 60; y < 1024; y += 128) g.fillRect(124, y, 8, 64);  // centreline
  for (let i = 0; i < 6; i++) {                                     // threshold piano keys
    g.fillRect(28 + i * 36, 14, 20, 92);
    g.fillRect(28 + i * 36, 918, 20, 92);
  }
  g.font = 'bold 74px system-ui, sans-serif';
  g.textAlign = 'center';
  g.fillText('09', 128, 225);
  g.save(); g.translate(128, 830); g.rotate(Math.PI); g.fillText('27', 0, 0); g.restore();
  g.fillStyle = 'rgba(240,200,90,0.85)';
  g.fillRect(30, 330, 34, 10); g.fillRect(192, 330, 34, 10);         // touchdown bars
  g.fillRect(30, 684, 34, 10); g.fillRect(192, 684, 34, 10);
  return c;
}

function makeWindowTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 128, 128);
  const rng = makeRng(97);
  for (let y = 8; y < 120; y += 18) for (let x = 8; x < 120; x += 18) {
    const lit = rng();
    g.fillStyle = lit > 0.45 ? '#ffd98a' : '#5a6a7a';
    g.fillRect(x, y, 10, 12);
  }
  return c;
}

function makeCloudTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  const rng = makeRng(7);
  for (let i = 0; i < 90; i++) {
    const x = 26 + rng() * 204, y = 38 + Math.pow(rng(), 1.6) * 52, r = 14 + rng() * 36;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, 'rgba(255,255,255,0.30)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  return c;
}

function makeGlowDotTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  return c;
}

function makeHeightTexture(gl) {
  const N = 256;
  const c = document.createElement('canvas'); c.width = N; c.height = N;
  const g = c.getContext('2d');
  const img = g.createImageData(N, N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = (i / (N - 1) - 0.5) * WORLD.size;
    const z = (j / (N - 1) - 0.5) * WORLD.size;
    const h = terrainHeight(x, z);
    const v = Math.max(0, Math.min(255, (h + 60) / 900 * 255));
    const o = (j * N + i) * 4;
    img.data[o] = v; img.data[o + 1] = v; img.data[o + 2] = v; img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return canvasTexture(gl, c);
}

// ---------- terrain colouring ----------
function terrainColor(x, z, h, slope) {
  const n = Math.sin(x * 0.021 + z * 0.017) * 0.5 + Math.sin(x * 0.004 - z * 0.006) * 0.5
    + Math.sin(x * 0.11 + z * 0.073) * 0.22 + Math.sin(x * 0.013 - z * 0.019) * 0.3;
  let r, g, b;
  if (h < 2.2) { r = 0.82; g = 0.72; b = 0.50; }                                  // sand
  else if (h < 46) {
    // Patchwork farmland: each ~150 m cell takes a crop colour, so the
    // coastal shelf reads as worked fields, not one flat green carpet.
    const cell = Math.sin(Math.floor(x / 150) * 127.1 + Math.floor(z / 150) * 311.7) * 43758.5;
    const pick = cell - Math.floor(cell);
    if (pick < 0.3) { r = 0.62; g = 0.52; b = 0.24; }                             // wheat gold
    else if (pick < 0.55) { r = 0.34; g = 0.56; b = 0.26; }                       // pasture
    else if (pick < 0.8) { r = 0.24; g = 0.48; b = 0.30; }                        // deep green
    else { r = 0.50; g = 0.44; b = 0.28; }                                        // ploughed earth
    r += n * 0.04; g += n * 0.04;
  }
  else if (h < 170) { r = 0.22; g = 0.44 + n * 0.06; b = 0.22; }                 // pine hills
  else if (h < 360) { r = 0.38; g = 0.42; b = 0.28; }                            // moor
  else if (h < 520) {
    const strata = 0.5 + 0.5 * Math.sin(h * 0.11 + x * 0.002);                    // rock bands
    r = 0.40 + strata * 0.14; g = 0.36 + strata * 0.10; b = 0.32 + strata * 0.06;
  }
  else { r = 0.90; g = 0.92; b = 0.96; }                                         // snowcap
  const lift = 0.90 + Math.min(0.22, Math.max(0, h) * 0.00045) + n * 0.035;
  r *= lift; g *= lift; b *= lift;
  if (slope > 0.7 && h > 8) { const t = Math.min(1, (slope - 0.7) * 1.7);        // cliffs
    r = r * (1 - t) + 0.48 * t; g = g * (1 - t) + 0.40 * t; b = b * (1 - t) + 0.32 * t; }
  return [r, g, b];
}

export class Renderer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
    if (!gl) throw new Error('WebGL unavailable');
    this.gl = gl;
    this.canvas = canvas;
    this.lit = program(gl, LIT_VS, LIT_FS);
    this.sky = program(gl, SKY_VS, SKY_FS);
    this.sea = program(gl, SEA_VS, SEA_FS);
    this.sprite = program(gl, SPRITE_VS, SPRITE_FS);
    this.glow = program(gl, GLOW_VS, GLOW_FS);
    this.runwayTex = canvasTexture(gl, makeRunwayTexture());
    this.windowTex = canvasTexture(gl, makeWindowTexture(), true);
    this.cloudTex = canvasTexture(gl, makeCloudTexture());
    this.dotTex = canvasTexture(gl, makeGlowDotTexture());
    this.heightTex = makeHeightTexture(gl);
    this.buildStaticWorld();
    this.buildClouds();
    this.skyQuad = this.upload(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), 2);
    const sea = new MeshBuilder();
    const S = WORLD.size * 1.9;
    sea.vert(-S, 0, -S, 0, 1, 0, 1, 1, 1); sea.vert(S, 0, -S, 0, 1, 0, 1, 1, 1);
    sea.vert(-S, 0, S, 0, 1, 0, 1, 1, 1); sea.vert(S, 0, S, 0, 1, 0, 1, 1, 1);
    this.seaMesh = this.upload(new Float32Array(sea.data), 11);
    this.phase = DAY_PHASES.dawn;
    this.time = 0;
  }

  upload(data, stride) {
    const gl = this.gl;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    return { buf, count: data.length / stride, stride };
  }

  uploadDynamic(data, stride) {
    const gl = this.gl;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    return { buf, count: data.length / stride, stride };
  }

  buildStaticWorld() {
    const gl = this.gl;
    // Terrain heightfield.
    const N = 190, size = WORLD.size, step = size / N;
    const mb = new MeshBuilder();
    const heights = [];
    for (let j = 0; j <= N; j++) {
      heights.push([]);
      for (let i = 0; i <= N; i++) {
        heights[j].push(terrainHeight(-size / 2 + i * step, -size / 2 + j * step));
      }
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x0 = -size / 2 + i * step, z0 = -size / 2 + j * step;
      const x1 = x0 + step, z1 = z0 + step;
      const h00 = heights[j][i], h10 = heights[j][i + 1];
      const h01 = heights[j + 1][i], h11 = heights[j + 1][i + 1];
      const cx = x0 + step / 2, cz = z0 + step / 2;
      const hc = (h00 + h10 + h01 + h11) / 4;
      const slope = terrainSlope(cx, cz);
      
      const nx = (h00 + h01 - h10 - h11) / (2 * step);
      const nz = (h00 + h10 - h01 - h11) / (2 * step);
      const inv = 1 / Math.hypot(nx, 1, nz);
      const V = (x, h, z) => [x, h, z, -nx * inv, inv, -nz * inv, ...terrainColor(x, z, h, slope), 0, 0];
      mb.quad(V(x0, h00, z0), V(x0, h01, z1), V(x1, h11, z1), V(x1, h10, z0));
    }
    this.terrain = this.upload(new Float32Array(mb.data), 11);

    // Runway slab with painted markings, taxiway and apron.
    const r = WORLD.runway;
    const rb = new MeshBuilder();
    const y = r.elev + 0.35;
    const V = (x, z, u, v) => [x, y, z, 0, 1, 0, 1, 1, 1, u, v];
    rb.quad(V(r.thresholdX, r.z - r.width / 2, 0, 0), V(r.thresholdX, r.z + r.width / 2, 1, 0),
            V(r.endX, r.z + r.width / 2, 1, 1), V(r.endX, r.z - r.width / 2, 0, 1));
    this.runway = this.upload(new Float32Array(rb.data), 11);
    const ab = new MeshBuilder();
    ab.box(-620, r.elev + 0.2, r.z + 95, 300, 0.4, 90, [0.30, 0.31, 0.33]);        // apron
    ab.box(-620, r.elev + 0.2, r.z + 48, 60, 0.4, 60, [0.30, 0.31, 0.33]);         // taxiway
    ab.box(-760, r.elev + 9, r.z + 150, 90, 18, 46, [0.55, 0.30, 0.22]);           // hangar
    ab.box(-760, r.elev + 20, r.z + 150, 96, 5, 52, [0.36, 0.24, 0.20]);           // hangar roof
    ab.box(-500, r.elev + 7, r.z + 145, 44, 14, 34, [0.82, 0.78, 0.68]);           // terminal
    ab.box(-500, r.elev + 15.5, r.z + 145, 50, 3, 40, [0.45, 0.26, 0.20]);
    ab.cylinder(-430, r.elev, r.z + 130, 7, 34, [0.85, 0.84, 0.80], 10);           // tower shaft
    ab.box(-430, r.elev + 38, r.z + 130, 17, 8, 17, [0.16, 0.24, 0.32]);           // tower cab
    ab.box(-430, r.elev + 43.5, r.z + 130, 19, 2.5, 19, [0.30, 0.30, 0.32]);
    for (let i = 0; i < 9; i++) {                                                   // fuel drums
      ab.cylinder(-688 + (i % 3) * 7, r.elev, r.z + 108 + Math.floor(i / 3) * 7, 2.6, 6,
        i % 2 ? [0.62, 0.24, 0.16] : [0.20, 0.34, 0.48], 8);
    }
    // Windsock pole + cone (static; the sock itself is drawn dynamic).
    ab.cylinder(-360, r.elev, r.z - 62, 0.5, 15, [0.8, 0.8, 0.8], 6);
    this.airfield = this.upload(new Float32Array(ab.data), 11);

    // Harbour town with lit windows, church spire and a quay.
    const tb = new MeshBuilder();
    const wallTones = [[0.86,0.80,0.70],[0.78,0.62,0.50],[0.70,0.72,0.74],[0.84,0.70,0.58],[0.66,0.58,0.52]];
    for (const hse of scatterTown(1234)) {
      const tone = wallTones[Math.floor(hse.tone * wallTones.length) % wallTones.length];
      // Walls carry window UVs; roof is a plain prism cap.
      const cos = Math.cos(hse.rot), sin = Math.sin(hse.rot);
      const P = (x, y, z, n, u, v) => [hse.x + x * cos + z * sin, hse.h + y, hse.z - x * sin + z * cos,
        n[0] * cos + n[2] * sin, n[1], -n[0] * sin + n[2] * cos, ...tone, u, v];
      const w = hse.w / 2, d = hse.d / 2, t = hse.tall * 1.4;
      tb.quad(P(-w,0,d,[0,0,1],0,0), P(w,0,d,[0,0,1],1,0), P(w,t,d,[0,0,1],1,t/22), P(-w,t,d,[0,0,1],0,t/22));
      tb.quad(P(w,0,-d,[0,0,-1],0,0), P(-w,0,-d,[0,0,-1],1,0), P(-w,t,-d,[0,0,-1],1,t/22), P(w,t,-d,[0,0,-1],0,t/22));
      tb.quad(P(w,0,d,[1,0,0],0,0), P(w,0,-d,[1,0,0],1,0), P(w,t,-d,[1,0,0],1,t/22), P(w,t,d,[1,0,0],0,t/22));
      tb.quad(P(-w,0,-d,[-1,0,0],0,0), P(-w,0,d,[-1,0,0],1,0), P(-w,t,d,[-1,0,0],1,t/22), P(-w,t,-d,[-1,0,0],0,t/22));
      const roofTones = [[0.58, 0.26, 0.18], [0.30, 0.36, 0.42], [0.20, 0.42, 0.40],
        [0.66, 0.42, 0.22], [0.45, 0.30, 0.34]];
      const roof = roofTones[Math.floor(hse.tone * 17) % roofTones.length];
      const R = (x, y, z, n) => [hse.x + x * cos + z * sin, hse.h + y, hse.z - x * sin + z * cos,
        n[0] * cos + n[2] * sin, n[1], -n[0] * sin + n[2] * cos, ...roof, 0, 0];
      tb.quad(R(-w-2,t,d+2,[0,0.7,0.7]), R(w+2,t,d+2,[0,0.7,0.7]), R(w+2,t+8,0,[0,0.7,0.7]), R(-w-2,t+8,0,[0,0.7,0.7]));
      tb.quad(R(w+2,t,-d-2,[0,0.7,-0.7]), R(-w-2,t,-d-2,[0,0.7,-0.7]), R(-w-2,t+8,0,[0,0.7,-0.7]), R(w+2,t+8,0,[0,0.7,-0.7]));
    }
    const church = { x: WORLD.town.x + 40, z: WORLD.town.z - 60 };
    const ch = terrainHeight(church.x, church.z);
    tb.box(church.x, ch + 16, church.z, 30, 32, 52, [0.80, 0.76, 0.68]);
    tb.box(church.x, ch + 40, church.z - 18, 16, 48, 16, [0.76, 0.72, 0.64]);
    tb.cone(church.x, ch + 64, church.z - 18, 13, 30, [0.24, 0.34, 0.40], 4);
    tb.box(WORLD.town.x, 2.5, WORLD.town.z + 300, 760, 5, 46, [0.42, 0.40, 0.38]);  // quay
    for (let i = 0; i < 5; i++) {                                                    // fishing boats
      const bx = WORLD.town.x - 280 + i * 140, bz = WORLD.town.z + 356 + (i % 2) * 26;
      tb.box(bx, 2.2, bz, 34, 5, 11, [0.55, 0.30, 0.20]);
      tb.box(bx - 6, 7, bz, 12, 6, 9, [0.88, 0.86, 0.80]);
      tb.cylinder(bx + 6, 4, bz, 0.5, 22, [0.4, 0.3, 0.22], 5);
    }
    this.town = this.upload(new Float32Array(tb.data), 11);

    // Pine forest.
    const fb = new MeshBuilder();
    for (const t of scatterTrees(1600, 555)) {
      const green = [0.10 + t.tone * 0.08, 0.30 + t.tone * 0.13, 0.14 + t.tone * 0.05];
      fb.cylinder(t.x, t.h, t.z, 0.9 * t.s, 5 * t.s, [0.32, 0.22, 0.14], 5);
      fb.cone(t.x, t.h + 3.4 * t.s, t.z, 5.2 * t.s, 13 * t.s, green, 7);
      fb.cone(t.x, t.h + 9 * t.s, t.z, 3.6 * t.s, 10 * t.s,
        [green[0] * 1.15, green[1] * 1.15, green[2] * 1.15], 7);
    }
    this.forest = this.upload(new Float32Array(fb.data), 11);

    // Lighthouse: striped tower on the point.
    const lb = new MeshBuilder();
    const lh = WORLD.lighthouse, lhY = terrainHeight(lh.x, lh.z);
    for (let i = 0; i < 5; i++) {
      lb.cylinder(lh.x, lhY + i * 11, lh.z, 9 - i * 0.9, 11,
        i % 2 ? [0.88, 0.86, 0.82] : [0.72, 0.22, 0.16], 14, 0.9);
    }
    lb.cylinder(lh.x, lhY + 55, lh.z, 6.4, 7, [0.14, 0.18, 0.24], 10);
    lb.cone(lh.x, lhY + 62, lh.z, 7.6, 7, [0.20, 0.20, 0.22], 10);
    lb.box(lh.x + 26, lhY + 6, lh.z + 14, 30, 12, 22, [0.84, 0.80, 0.72]);
    this.lighthouse = this.upload(new Float32Array(lb.data), 11);
    this.lighthouseLamp = { x: lh.x, y: lhY + 58.5, z: lh.z };

    // River ribbon down the gorge floor, coast road airfield→town→point,
    // sailboats on the bay and wind turbines on the eastern ridge: the
    // landmarks a pilot actually navigates by.
    const sb = new MeshBuilder();
    const ribbon = (points, width, color, lift) => {
      for (let i = 0; i < points.length - 1; i++) {
        const [x0, z0] = points[i], [x1, z1] = points[i + 1];
        const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz) || 1;
        const px = -dz / len * width / 2, pz = dx / len * width / 2;
        const V = (x, z) => [x, terrainHeight(x, z) + lift, z, 0, 1, 0, ...color, 0, 0];
        sb.quad(V(x0 - px, z0 - pz), V(x0 + px, z0 + pz), V(x1 + px, z1 + pz), V(x1 - px, z1 - pz));
      }
    };
    const riverPts = [];
    for (let z = 1750; z >= -1950; z -= 110) riverPts.push([canyonCentreX(z), z]);
    ribbon(riverPts, 30, [0.10, 0.42, 0.55], 1.6);
    ribbon([[-150, 1560], [80, 1610], [260, 1660], [700, 1520], [1150, 1280], [1500, 1080], [1640, 1000]],
      11, [0.22, 0.22, 0.24], 1.1);
    ribbon([[-150, 1560], [80, 1610], [260, 1660], [700, 1520], [1150, 1280], [1500, 1080], [1640, 1000]],
      1.6, [0.92, 0.88, 0.72], 1.35);
    for (let i = 0; i < 7; i++) {                                                  // sailboats
      const bx = -500 + i * 330, bz = 2380 + (i % 3) * 190;
      sb.box(bx, 2.5, bz, 16, 3.5, 5, [0.88, 0.86, 0.82]);
      const S = (x, y, z) => [x, y, z, 1, 0, 0, 0.96, 0.95, 0.92, 0, 0];
      sb.tri(S(bx, 4, bz), S(bx, 26, bz), S(bx + 13, 5, bz));
    }
    this.scenery = this.upload(new Float32Array(sb.data), 11);

    // Turbine towers (static) and one shared rotor mesh, spun per frame.
    const tb2 = new MeshBuilder();
    this.turbines = [];
    const spots = [[1250, -650], [1420, -420], [1080, -880], [-1500, -700], [-1720, -420], [1750, 1150]];
    for (const [tx, tz] of spots) {
      const ty = terrainHeight(tx, tz);
      tb2.cylinder(tx, ty, tz, 3.2, 62, [0.90, 0.91, 0.92], 8, 0.55);
      tb2.box(tx, ty + 63, tz, 7, 6, 12, [0.88, 0.89, 0.90]);
      this.turbines.push({ x: tx, y: ty + 63, z: tz - 7, phase: tx * 0.01 });
    }
    this.turbineTowers = this.upload(new Float32Array(tb2.data), 11);
    const rotor = new MeshBuilder();
    for (let i = 0; i < 3; i++) {
      const a = i / 3 * Math.PI * 2;
      const B = (r, w) => [Math.cos(a) * r - Math.sin(a) * w, Math.sin(a) * r + Math.cos(a) * w, 0,
        0, 0, -1, 0.93, 0.94, 0.95, 0, 0];
      rotor.quad(B(3, -1.6), B(3, 1.6), B(30, 0.7), B(30, -0.7));
    }
    this.turbineRotor = this.upload(new Float32Array(rotor.data), 11);

    // Lighthouse beam: a long translucent cone, rotated in the glow pass.
    const beam = new MeshBuilder();
    const segB = 14;
    for (let i = 0; i < segB; i++) {
      const a0 = i / segB * Math.PI * 2, a1 = (i + 1) / segB * Math.PI * 2;
      const P = (a, x, r) => [x, Math.cos(a) * r, Math.sin(a) * r, 0, Math.cos(a), Math.sin(a),
        1.0, 0.88, 0.55, 0, 0];
      beam.quad(P(a0, 0, 3), P(a1, 0, 3), P(a1, 620, 48), P(a0, 620, 48));
    }
    this.beamMesh = this.upload(new Float32Array(beam.data), 11);
  }

  buildClouds() {
    const rng = makeRng(2024);
    this.clouds = [];
    for (let i = 0; i < 150; i++) {
      const low = i < 55;   // dawn bank layer the courier threads under
      this.clouds.push({
        x: (rng() - 0.5) * 9800,
        y: low ? 430 + rng() * 330 : 820 + rng() * 520,
        z: (rng() - 0.5) * 9800,
        size: (low ? 260 : 220) + rng() * 420,
        alpha: (low ? 0.34 : 0.26) + rng() * 0.34, drift: 2 + rng() * 3,
      });
    }
  }

  setPhase(name) { this.phase = DAY_PHASES[name] || DAY_PHASES.dawn; }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.6);
    const w = Math.floor(innerWidth * dpr), h = Math.floor(innerHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w; this.canvas.height = h;
    }
    return { w: innerWidth, h: innerHeight };
  }

  // Draw one frame. `scene` carries camera, plane draw callback, rings and
  // dynamic lights; main.js owns the game state, this owns the pixels.
  draw(scene, dt) {
    const gl = this.gl;
    this.time += dt;
    const { w, h } = this.resize();
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    const phase = this.phase;
    const aspect = this.canvas.width / this.canvas.height;
    const proj = mat4Perspective(scene.fov || 1.08, aspect, 0.6, 16000);
    const view = viewFromFlight(scene.cam, scene.camHeading, scene.camPitch, scene.camRoll);
    const viewProj = mat4Multiply(proj, view);
    scene.viewProj = viewProj;
    scene.viewport = { w, h };

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.BLEND);

    // Sky dome quad (depth pinned far).
    gl.depthMask(false);
    gl.useProgram(this.sky.p);
    this.bindAttribs(this.sky, this.skyQuad, [['aPos', 2, 0]]);
    const basis = cameraBasis(scene.camHeading, scene.camPitch, scene.camRoll);
    const tanY = Math.tan((scene.fov || 1.08) / 2);
    gl.uniform3fv(this.sky.uniforms.uRight, basis.right);
    gl.uniform3fv(this.sky.uniforms.uUp, basis.up);
    gl.uniform3fv(this.sky.uniforms.uForward, basis.forward);
    gl.uniform2f(this.sky.uniforms.uTan, tanY * aspect, tanY);
    gl.uniform3fv(this.sky.uniforms.uTop, phase.skyTop);
    gl.uniform3fv(this.sky.uniforms.uHorizon, phase.skyHorizon);
    gl.uniform3fv(this.sky.uniforms.uSunDir, phase.sunDir);
    gl.uniform3fv(this.sky.uniforms.uSunColor, phase.sunColor);
    gl.uniform1f(this.sky.uniforms.uStars, phase.stars);
    gl.uniform1f(this.sky.uniforms.uTime, this.time);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.depthMask(true);

    // Sea.
    gl.useProgram(this.sea.p);
    this.bindAttribs(this.sea, this.seaMesh, [['aPos', 3, 0]]);
    gl.uniformMatrix4fv(this.sea.uniforms.uMvp, false, viewProj);
    gl.uniform3f(this.sea.uniforms.uCam, scene.cam.x, scene.cam.y, scene.cam.z);
    gl.uniform3fv(this.sea.uniforms.uSunDir, phase.sunDir);
    gl.uniform3fv(this.sea.uniforms.uSunColor, phase.sunColor);
    const nightDim = 0.35 + phase.ambient[0];
    gl.uniform3f(this.sea.uniforms.uDeep, 0.03 * nightDim + 0.02, 0.16 * nightDim + 0.03, 0.30 * nightDim + 0.05);
    gl.uniform3f(this.sea.uniforms.uShallow, 0.16, 0.48, 0.52);
    gl.uniform3fv(this.sea.uniforms.uFog, phase.fog);
    gl.uniform1f(this.sea.uniforms.uFogDensity, phase.fogDensity);
    gl.uniform1f(this.sea.uniforms.uTime, this.time);
    gl.uniform1f(this.sea.uniforms.uWorldSize, WORLD.size);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.heightTex);
    gl.uniform1i(this.sea.uniforms.uHeight, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Solid world under the lit shader.
    gl.useProgram(this.lit.p);
    this.setLitUniforms(scene, viewProj, mat4Identity(), null, 0);
    this.drawLitMesh(this.terrain);
    this.setLitUniforms(scene, viewProj, mat4Identity(), this.runwayTex, 0);
    this.drawLitMesh(this.runway);
    this.setLitUniforms(scene, viewProj, mat4Identity(), null, 0);
    this.drawLitMesh(this.airfield);
    this.setLitUniforms(scene, viewProj, mat4Identity(), this.windowTex, phase.lamps * 0.55);
    this.drawLitMesh(this.town);
    this.setLitUniforms(scene, viewProj, mat4Identity(), null, 0);
    this.drawLitMesh(this.forest);
    this.drawLitMesh(this.lighthouse);
    this.drawLitMesh(this.scenery);
    this.drawLitMesh(this.turbineTowers);
    for (const t of this.turbines) {
      const m = mat4Multiply(mat4Translate(t.x, t.y, t.z),
        mat4RotateZ(this.time * 0.9 + t.phase));
      this.setLitUniforms(scene, viewProj, m, null, 0);
      this.drawLitMesh(this.turbineRotor);
    }
    this.setLitUniforms(scene, viewProj, mat4Identity(), null, 0);

    // The aircraft and anything else the game wants in the lit pass.
    if (scene.drawLit) scene.drawLit(this, viewProj);

    // Glowing rings, beacons and light cones (additive-ish, depth-tested).
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    if (phase.lamps > 0.3) {
      // The lighthouse beam sweeps the bay, strongest on the night mail.
      const lamp = this.lighthouseLamp;
      const beamM = mat4Multiply(mat4Translate(lamp.x, lamp.y, lamp.z),
        mat4RotateY(this.time * 0.45));
      this.drawGlowMesh(this.beamMesh, scene, viewProj, beamM,
        0.55, 0.08 * phase.lamps);
    }
    if (scene.drawGlow) scene.drawGlow(this, viewProj);
    gl.depthMask(true);
    gl.disable(gl.BLEND);

    // Clouds and point lights as billboards.
    this.drawSprites(scene, view, viewProj, dt);
  }

  setLitUniforms(scene, viewProj, model, texture, emissive) {
    const gl = this.gl, u = this.lit.uniforms, phase = this.phase;
    gl.uniformMatrix4fv(u.uMvp, false, mat4Multiply(viewProj, model));
    gl.uniformMatrix4fv(u.uModel, false, model);
    gl.uniform3fv(u.uSunDir, phase.sunDir);
    gl.uniform3fv(u.uSunColor, phase.sunColor);
    gl.uniform3fv(u.uAmbient, phase.ambient);
    gl.uniform3fv(u.uFog, phase.fog);
    gl.uniform1f(u.uFogDensity, phase.fogDensity);
    gl.uniform3f(u.uCam, scene.cam.x, scene.cam.y, scene.cam.z);
    gl.uniform1f(u.uUseTex, texture ? 1 : 0);
    gl.uniform1f(u.uEmissive, emissive || 0);
    if (texture) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(u.uTex, 0);
    }
  }

  drawLitMesh(mesh) {
    const gl = this.gl;
    this.bindAttribs(this.lit, mesh, [['aPos', 3, 0], ['aNorm', 3, 3], ['aColor', 3, 6], ['aUv', 2, 9]]);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
  }

  drawGlowMesh(mesh, scene, viewProj, model, pulse, alpha) {
    const gl = this.gl, u = this.glow.uniforms, phase = this.phase;
    gl.useProgram(this.glow.p);
    this.bindAttribs(this.glow, mesh, [['aPos', 3, 0], ['aNorm', 3, 3], ['aColor', 3, 6], ['aUv', 2, 9]]);
    gl.uniformMatrix4fv(u.uMvp, false, mat4Multiply(viewProj, model));
    gl.uniformMatrix4fv(u.uModel, false, model);
    gl.uniform3f(u.uCam, scene.cam.x, scene.cam.y, scene.cam.z);
    gl.uniform3fv(u.uFog, phase.fog);
    gl.uniform1f(u.uFogDensity, phase.fogDensity);
    gl.uniform1f(u.uPulse, pulse);
    gl.uniform1f(u.uAlpha, alpha);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    gl.useProgram(this.lit.p);
  }

  bindAttribs(prog, mesh, layout) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buf);
    const stride = mesh.stride * 4;
    // Disable every attribute array first: programs share location space,
    // and a stale enabled array (e.g. pointing at a deleted sprite buffer)
    // makes the next draw fail outright.
    for (let i = 0; i < 8; i++) gl.disableVertexAttribArray(i);
    for (const [name, size, offset] of layout) {
      const loc = prog.attribs[name];
      if (loc === undefined || loc < 0) continue;
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset * 4);
    }
  }

  drawSprites(scene, view, viewProj, dt) {
    const gl = this.gl, phase = this.phase;
    // Camera right/up from the view matrix rows.
    const right = [view[0], view[4], view[8]];
    const up = [view[1], view[5], view[9]];
    const items = [];
    for (const c of this.clouds) {
      c.x += c.drift * dt;
      if (c.x > 5200) c.x = -5200;
      const d = Math.hypot(c.x - scene.cam.x, c.z - scene.cam.z);
      if (d > 9000) continue;
      items.push({ x: c.x, y: c.y, z: c.z, size: c.size, tex: 0,
        tint: [...phase.cloudTint, c.alpha * Math.min(1, d / 900)] });
    }
    // Runway edge lights, PAPI and threshold greens.
    const r = WORLD.runway;
    const lampA = 0.25 + phase.lamps * 0.75;
    for (let x = r.thresholdX; x <= r.endX; x += 78) {
      items.push({ x, y: r.elev + 1.6, z: r.z - r.width / 2 - 3, size: 3.2, tex: 1, tint: [1, 0.92, 0.70, lampA] });
      items.push({ x, y: r.elev + 1.6, z: r.z + r.width / 2 + 3, size: 3.2, tex: 1, tint: [1, 0.92, 0.70, lampA] });
    }
    for (let i = 0; i < 6; i++) {
      const z = r.z - 20 + i * 8;
      items.push({ x: r.thresholdX - 4, y: r.elev + 1.6, z, size: 3.6, tex: 1, tint: [0.25, 1, 0.45, lampA] });
      items.push({ x: r.endX + 4, y: r.elev + 1.6, z, size: 3.6, tex: 1, tint: [1, 0.25, 0.2, lampA] });
    }
    // Lighthouse beam lamp, town street glow, tower beacon.
    const beamPulse = 0.55 + 0.45 * Math.sin(this.time * 1.4);
    items.push({ ...this.lighthouseLamp, size: 26, tex: 1, tint: [1, 0.9, 0.6, phase.lamps * beamPulse] });
    items.push({ x: WORLD.town.x, y: 46, z: WORLD.town.z, size: 340, tex: 1, tint: [1, 0.72, 0.4, phase.lamps * 0.16] });
    const beacon = (this.time % 1.6) < 0.18 ? 1 : 0.08;
    items.push({ x: -430, y: WORLD.runway.elev + 46, z: r.z + 130, size: 7, tex: 1, tint: [1, 0.2, 0.15, beacon] });
    if (scene.lights) for (const l of scene.lights) items.push({ ...l, tex: 1 });

    items.sort((a, b) => {
      const da = (a.x - scene.cam.x) ** 2 + (a.z - scene.cam.z) ** 2;
      const db = (b.x - scene.cam.x) ** 2 + (b.z - scene.cam.z) ** 2;
      return db - da;
    });

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.useProgram(this.sprite.p);
    gl.uniformMatrix4fv(this.sprite.uniforms.uViewProj, false, viewProj);
    gl.uniform3fv(this.sprite.uniforms.uRight, right);
    gl.uniform3fv(this.sprite.uniforms.uUp, up);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(this.sprite.uniforms.uTex, 0);

    for (const texId of [0, 1]) {
      const batch = items.filter((i) => i.tex === texId);
      if (!batch.length) continue;
      const data = new Float32Array(batch.length * 6 * 10);
      let o = 0;
      const corners = [[-1, -1], [1, -1], [-1, 1], [1, -1], [1, 1], [-1, 1]];
      for (const it of batch) {
        for (const [cx, cy] of corners) {
          data[o++] = it.x; data[o++] = it.y; data[o++] = it.z;
          data[o++] = cx; data[o++] = cy;
          data[o++] = it.tint[0]; data[o++] = it.tint[1]; data[o++] = it.tint[2]; data[o++] = it.tint[3];
          data[o++] = it.size;
        }
      }
      const mesh = this.uploadDynamic(data, 10);
      this.bindAttribs(this.sprite, mesh, [['aPos', 3, 0], ['aCorner', 2, 3], ['aTint', 4, 5], ['aSize', 1, 9]]);
      gl.uniform1f(this.sprite.uniforms.uSquash, texId === 0 ? 0.42 : 1.0);
      gl.bindTexture(gl.TEXTURE_2D, texId === 0 ? this.cloudTex : this.dotTex);
      gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
      gl.deleteBuffer(mesh.buf);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }
}

// A glowing target ring: torus tube facing the course heading, plus a
// light pillar so the next gate reads from kilometres away.
export function buildRingMesh(radius, color) {
  const mb = new MeshBuilder();
  const seg = 40, tube = 10, tr = Math.max(2.0, radius * 0.055);
  for (let i = 0; i < seg; i++) {
    const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2;
    for (let j = 0; j < tube; j++) {
      const b0 = j / tube * Math.PI * 2, b1 = (j + 1) / tube * Math.PI * 2;
      const P = (a, b) => {
        const cx = Math.cos(a) * radius, cy = Math.sin(a) * radius;
        return [cx + Math.cos(a) * Math.cos(b) * tr, cy + Math.sin(b) * tr, Math.sin(a) * Math.cos(b) * tr,
          Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b), ...color, 0, 0];
      };
      mb.quad(P(a0, b0), P(a1, b0), P(a1, b1), P(a0, b1));
    }
  }
  return mb;
}

export function buildPillarMesh(height, color) {
  const mb = new MeshBuilder();
  mb.cylinder(0, -height, 0, 2.2, height * 2, color, 8);
  return mb;
}
