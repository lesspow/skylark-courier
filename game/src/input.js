// input.js — keyboard and mouse stick. Arrows or WASD fly, Shift/Ctrl work
// the throttle, the mouse drags a virtual stick, the wheel trims power.
// Every key the game listens to is named here so the help card and the
// handler can never drift apart.

export const KEY_HELP = [
  ['↑ ↓ / W S', 'pitch (I inverts)'],
  ['← → / A D', 'bank and turn'],
  ['Q E', 'rudder · ground steering'],
  ['Shift / Ctrl', 'throttle up / down'],
  ['Mouse drag', 'virtual stick'],
  ['Wheel', 'throttle trim'],
  ['F', 'flaps'],
  ['B', 'brake (hold)'],
  ['C', 'chase / cockpit camera'],
  ['P', 'pause'],
  ['R', 'restart sortie'],
  ['M', 'mute'],
  ['Esc', 'back to the board'],
];

export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.stick = { pitch: 0, roll: 0, rudder: 0, throttleDelta: 0 };
    this.invertPitch = false;
    this.mouseStick = null;      // {x, y} in -1..1 while dragging
    this.wheelThrottle = 0;
    this.pressed = new Set();    // edge-triggered, cleared each frame
    this.anyInput = false;

    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      this.pressed.add(e.code);
      this.anyInput = true;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.mouseStick = null; });

    let dragStart = null;
    canvas.addEventListener('pointerdown', (e) => {
      dragStart = { x: e.clientX, y: e.clientY };
      this.mouseStick = { x: 0, y: 0 };
      this.anyInput = true;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!dragStart) return;
      const dx = (e.clientX - dragStart.x) / 170;
      const dy = (e.clientY - dragStart.y) / 170;
      this.mouseStick = {
        x: Math.max(-1, Math.min(1, dx)),
        y: Math.max(-1, Math.min(1, dy)),
      };
    });
    const endDrag = () => { dragStart = null; this.mouseStick = null; };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.wheelThrottle += -Math.sign(e.deltaY) * 0.09;
      this.anyInput = true;
    }, { passive: false });
  }

  wasPressed(code) { return this.pressed.has(code); }
  endFrame() { this.pressed.clear(); }

  // Fold the raw keys into one stick reading for the flight model.
  read() {
    const k = this.keys;
    let pitch = 0, roll = 0, rudder = 0, throttleDelta = 0;
    if (k.has('ArrowUp') || k.has('KeyW')) pitch -= 1;        // push: nose down
    if (k.has('ArrowDown') || k.has('KeyS')) pitch += 1;      // pull: nose up
    if (this.invertPitch) pitch = -pitch;
    if (k.has('ArrowLeft') || k.has('KeyA')) roll -= 1;
    if (k.has('ArrowRight') || k.has('KeyD')) roll += 1;
    if (k.has('KeyQ')) rudder -= 1;
    if (k.has('KeyE')) rudder += 1;
    if (k.has('ShiftLeft') || k.has('ShiftRight') || k.has('Equal')) throttleDelta += 1;
    if (k.has('ControlLeft') || k.has('ControlRight') || k.has('Minus')) throttleDelta -= 1;
    if (this.mouseStick) {
      roll = this.mouseStick.x;
      pitch = this.invertPitch ? -this.mouseStick.y : this.mouseStick.y;
    }
    // Smooth the stick so taps feather rather than slam.
    const s = this.stick;
    const ease = (cur, target, rate) => cur + Math.max(-rate, Math.min(rate, target - cur));
    s.pitch = ease(s.pitch, pitch, 0.14);
    s.roll = ease(s.roll, roll, 0.16);
    s.rudder = ease(s.rudder, rudder, 0.2);
    s.throttleDelta = throttleDelta;
    return s;
  }

  takeWheelThrottle() {
    const w = this.wheelThrottle;
    this.wheelThrottle = 0;
    return w;
  }
}
