// The screenshot scenes behind ?shot=start|play|end. Each one plays the real rules
// forward from a fresh world for a fixed number of steps, steered by a simple
// autopilot (pure pursuit of a point ahead on the racing line, braking for the
// hairpin), so the frame is what a short game really looks like and the same seed
// always gives the same frame.
import { STEP } from './config.js';
import { bendAhead, headingAt, pointAhead, TRACK } from './track.js';
import { startRace, stepWorld, SCREEN_FINISH, SCREEN_PLAY, SCREEN_TITLE } from './world.js';

const START_SECONDS = 4;
const PLAY_SECONDS = 21;
const END_LIMIT_SECONDS = 300;

/** Steer toward a point ahead on the centreline; brake when a sharp bend is coming.
 * `skill` 2 brakes later and boosts more: the finish scene's driver. */
export function autopilot(world, skill) {
  const car = world.player;
  const bend = bendAhead(car.s, 170);
  // Shorten the look-ahead in the bends so the car turns in instead of running wide.
  const look = pointAhead(car.s, bend > 0.45 ? 80 + car.speed * 0.1 : 110 + car.speed * 0.15, 0);
  const want = Math.atan2(look.y - car.y, look.x - car.x);
  let dh = want - car.heading;
  while (dh > Math.PI) dh -= 2 * Math.PI;
  while (dh < -Math.PI) dh += 2 * Math.PI;
  const tooFast = bend > 0.45 && car.speed > (skill === 2 ? 115 : 95);
  return {
    steer: Math.max(-1, Math.min(1, dh * 2.6)),
    throttle: tooFast ? 0 : 1,
    brake: tooFast ? 1 : 0,
    boost: bend < (skill === 2 ? 0.3 : 0.25) && car.speed > 90,
  };
}

/**
 * Set `world` to the named scene (start, play or end; any other name is start) and
 * return the screen to draw over it.
 */
export function stageShot(name, world) {
  if (name !== 'play' && name !== 'end') {
    // Title screen, cars on the grid, a few seconds of the countdown already run.
    startRace(world);
    world.screen = SCREEN_TITLE;
    world.time = 0;
    for (let i = 0; i < START_SECONDS / STEP; i += 1) {
      stepWorld(world, { steer: 0, throttle: 0, brake: 0, boost: false }, STEP);
    }
    world.screen = SCREEN_TITLE;
    return SCREEN_TITLE;
  }
  startRace(world);
  // Skip the countdown: the race starts the moment the scene begins.
  world.screen = SCREEN_PLAY;
  world.countdown = 0;
  const limit = name === 'end' ? END_LIMIT_SECONDS : PLAY_SECONDS;
  // The finish scene's driver brakes later: it wins a close race.
  const skill = name === 'end' ? 2 : 1;
  for (let i = 0; i < limit / STEP; i += 1) {
    stepWorld(world, autopilot(world, skill), STEP);
    if (world.screen === SCREEN_FINISH) break;
  }
  return world.screen === SCREEN_FINISH ? SCREEN_FINISH : SCREEN_PLAY;
}

/** Read the ?shot= and ?seed= query parameters from the page's URL. */
export function shotFromUrl() {
  const params = new URLSearchParams(window.location.search);
  return {
    name: params.get('shot') ?? '',
    seed: Number(params.get('seed') ?? 1) || 1,
  };
}
