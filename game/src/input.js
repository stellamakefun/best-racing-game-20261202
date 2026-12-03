// Keyboard and mouse input, read once a frame as a drive command.
import { STEP } from './config.js';

/** The keys held down right now. */
export function makeInput() {
  return {
    up: false,
    down: false,
    left: false,
    right: false,
    boost: false,
    pressed: new Set(),
    mouse: { x: 0, y: 0, clicked: false },
  };
}

const KEYMAP = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
  Space: 'boost',
};

/** Wire the keyboard and mouse to `input`. `canvas` is the game's canvas element. */
export function attachInput(input, canvas) {
  const down = (event) => {
    const name = KEYMAP[event.code];
    if (name) {
      input[name] = true;
      event.preventDefault();
    }
    if (event.code === 'Enter') input.pressed.add('enter');
    if (event.code === 'KeyR') input.pressed.add('reset');
    if (event.code === 'KeyP' || event.code === 'Escape') input.pressed.add('pause');
  };
  const up = (event) => {
    const name = KEYMAP[event.code];
    if (name) input[name] = false;
  };
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', () => {
    input.up = input.down = input.left = input.right = input.boost = false;
  });
  canvas.addEventListener('pointermove', (event) => {
    const rect = canvas.getBoundingClientRect();
    input.mouse.x = (event.clientX - rect.left) * (canvas.width / rect.width);
    input.mouse.y = (event.clientY - rect.top) * (canvas.height / rect.height);
  });
  canvas.addEventListener('pointerdown', (event) => {
    const rect = canvas.getBoundingClientRect();
    input.mouse.x = (event.clientX - rect.left) * (canvas.width / rect.width);
    input.mouse.y = (event.clientY - rect.top) * (canvas.height / rect.height);
    input.mouse.clicked = true;
  });
  return () => {
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
  };
}

/** The drive command for this frame, from the keys held down. */
export function readDrive(input) {
  return {
    steer: (input.left ? -1 : 0) + (input.right ? 1 : 0),
    throttle: input.up ? 1 : 0,
    brake: input.down ? 1 : 0,
    boost: input.boost,
  };
}

/** True once when the named key was pressed since the last frame; consumes it. */
export function consumePress(input, name) {
  if (input.pressed.has(name)) {
    input.pressed.delete(name);
    return true;
  }
  return false;
}

/** True once when the mouse was clicked since the last frame; consumes it. */
export function consumeClick(input) {
  if (input.mouse.clicked) {
    input.mouse.clicked = false;
    return true;
  }
  return false;
}

/** True when the mouse is inside the rectangle (logical coordinates). */
export function mouseIn(input, x, y, w, h) {
  return input.mouse.x >= x && input.mouse.x <= x + w && input.mouse.y >= y && input.mouse.y <= y + h;
}

export { STEP };
