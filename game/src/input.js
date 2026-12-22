// input.js — keyboard and mouse. Held keys are polled each tick; taps queue as
// one-shot actions the main loop drains, so menus and racing share one path.

export class Input {
  constructor(canvas, toGameCoords) {
    this.keys = new Set();
    this.taps = [];
    this.mouse = { x: 0, y: 0, down: false, clicked: null };
    this.toGameCoords = toGameCoords;
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (!e.repeat) this.taps.push(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    canvas.addEventListener('pointermove', (e) => {
      const p = this.toGameCoords(e);
      this.mouse.x = p.x; this.mouse.y = p.y;
    });
    canvas.addEventListener('pointerdown', (e) => {
      const p = this.toGameCoords(e);
      this.mouse.x = p.x; this.mouse.y = p.y;
      this.mouse.down = true;
      this.mouse.clicked = { x: p.x, y: p.y };
      this.taps.push('PointerDown');
    });
    window.addEventListener('pointerup', () => { this.mouse.down = false; });
  }
  held(...codes) { return codes.some((c) => this.keys.has(c)); }
  drainTaps() { const t = this.taps; this.taps = []; return t; }
  takeClick() { const c = this.mouse.clicked; this.mouse.clicked = null; return c; }

  // One steering/throttle snapshot for the sim. Mouse steer: hold and drag
  // left/right of centre; on-screen pedals are handled by main via click zones.
  drive() {
    let steer = 0;
    if (this.held('ArrowLeft', 'KeyA')) steer -= 1;
    if (this.held('ArrowRight', 'KeyD')) steer += 1;
    return {
      steer,
      accelerate: this.held('ArrowUp', 'KeyW'),
      brake: this.held('ArrowDown', 'KeyS'),
      drift: this.held('ShiftLeft', 'ShiftRight', 'Space'),
    };
  }
}
