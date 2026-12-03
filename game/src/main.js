// Neon Coast Grand Prix: the game loop. A fixed 60 Hz simulation, a canvas scaled
// to the window, and the screens: title, countdown, play, pause, finish.
// With ?shot=start|play|twisty|end in the URL the game stages that screenshot scene
// instead of waiting for input.
import { FIELD, STEP } from './config.js';
import { attachInput, consumeClick, consumePress, makeInput, mouseIn, readDrive } from './input.js';
import { render, buttonsFor } from './render.js';
import { makeWorld, startRace, stepWorld, SCREEN_COUNTDOWN, SCREEN_FINISH, SCREEN_PAUSE, SCREEN_PLAY, SCREEN_TITLE } from './world.js';
import { ensureSound, engineSound, countdownBeep, finishFanfare, lapChime, makeSound } from './sound.js';
import { shotFromUrl, stageShot } from './shots.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const glCanvas = document.getElementById('gl');
const statusEl = document.getElementById('status');

const input = makeInput();
attachInput(input, canvas);
const sound = makeSound();

let world = makeWorld(1);
let shotMode = false;

/** Fit the fixed 1280x720 playfield to the window, letterboxed. */
function resize() {
  const scale = Math.min(window.innerWidth / FIELD.width, window.innerHeight / FIELD.height);
  canvas.width = Math.round(FIELD.width * scale);
  canvas.height = Math.round(FIELD.height * scale);
  canvas.style.width = `${canvas.width}px`;
  canvas.style.height = `${canvas.height}px`;
  // The WebGL kart layer is the same size and position as the road canvas.
  if (glCanvas) {
    glCanvas.width = canvas.width;
    glCanvas.height = canvas.height;
    glCanvas.style.width = canvas.style.width;
    glCanvas.style.height = canvas.style.height;
  }
}

function setStatus(text) {
  if (statusEl) statusEl.textContent = text;
}

function resetRace() {
  startRace(world);
  lastCount = 4;
  lastLap = 1;
}

/** One frame: input, simulation, sound, render. */
let last = performance.now();
let acc = 0;
let lastCount = 4;
let lastLap = 1;

function frame(now) {
  requestAnimationFrame(frame);
  if (shotMode) {
    // A staged screenshot scene: the frame is already set, so hold it still.
    ctx.setTransform(canvas.width / FIELD.width, 0, 0, canvas.height / FIELD.height, 0, 0);
    render(ctx, world);
    return;
  }
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.25) dt = 0.25;
  acc += dt;
  while (acc >= STEP) {
    acc -= STEP;
    tick();
  }
  ctx.setTransform(canvas.width / FIELD.width, 0, 0, canvas.height / FIELD.height, 0, 0);
  render(ctx, world);
}

function tick() {
  const drive = readDrive(input);
  // Countdown beeps.
  if (world.screen === SCREEN_COUNTDOWN) {
    const n = Math.ceil(world.countdown);
    if (n !== lastCount) {
      lastCount = n;
      countdownBeep(sound, n <= 0);
    }
  }
  // Lap chime and finish fanfare.
  if (world.screen === SCREEN_PLAY && world.lap !== lastLap) {
    lastLap = world.lap;
    lapChime(sound);
  }
  if (world.screen === SCREEN_FINISH && !world.fanfarePlayed) {
    world.fanfarePlayed = true;
    finishFanfare(sound);
    try {
      const best = Number(localStorage.getItem('neon-coast-grand-prix.best') ?? Infinity);
      if (world.totalTime < best) localStorage.setItem('neon-coast-grand-prix.best', String(world.totalTime));
    } catch {
      // Private browsing: no best time kept.
    }
  }
  engineSound(sound, world.player.speed * 0.02, world.player.offRoad, world.player.boost);
  // The renderer leans the kart with the steering and lights the brakes.
  world.steerVisual = drive.steer;
  world.braking = drive.brake > 0;
  // Buttons and keys, by screen.
  if (world.screen === SCREEN_TITLE) {
    const clicked = consumeClick(input);
    if (consumePress(input, 'enter') || (clicked && buttonsFor(world).some((b) => mouseIn(input, b.x, b.y, b.w, b.h)))) {
      ensureSound(sound);
      resetRace();
      setStatus('Race started. Three laps of the Neon Coast kart circuit.');
    }
  } else if (world.screen === SCREEN_PLAY) {
    if (consumePress(input, 'pause')) {
      world.screen = SCREEN_PAUSE;
      setStatus('Paused.');
    } else if (consumePress(input, 'reset')) {
      resetRace();
    } else if (consumeClick(input) && buttonsFor(world).some((b) => b.name === 'pause' && mouseIn(input, b.x, b.y, b.w, b.h))) {
      world.screen = SCREEN_PAUSE;
    } else {
      stepWorld(world, drive, STEP);
    }
  } else if (world.screen === SCREEN_PAUSE) {
    if (consumePress(input, 'pause') || consumePress(input, 'enter')) world.screen = SCREEN_PLAY;
    else if (consumePress(input, 'reset')) resetRace();
  } else if (world.screen === SCREEN_FINISH) {
    const clicked = consumeClick(input);
    if (consumePress(input, 'reset') || consumePress(input, 'enter') || (clicked && buttonsFor(world).some((b) => mouseIn(input, b.x, b.y, b.w, b.h)))) {
      resetRace();
      setStatus('Race started. Three laps of the Neon Coast kart circuit.');
    }
  } else if (world.screen === SCREEN_COUNTDOWN) {
    stepWorld(world, { steer: 0, throttle: 0, brake: 0, boost: false }, STEP);
  }
}

function boot() {
  resize();
  window.addEventListener('resize', resize);
  try {
    const best = Number(localStorage.getItem('neon-coast-grand-prix.best') ?? NaN);
    if (Number.isFinite(best)) world.bestTotal = best;
  } catch {
    // Private browsing: no best time kept.
  }
  const shot = shotFromUrl();
  if (shot.name) {
    shotMode = true;
    world = makeWorld(shot.seed);
    stageShot(shot.name, world);
    setStatus(`Screenshot scene: ${shot.name}. Neon Coast Grand Prix.`);
  }
  requestAnimationFrame(frame);
}

boot();
