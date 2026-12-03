// The screenshot scenes behind ?shot=start|play|end. Each one plays the real rules
// forward from a fresh world for a fixed number of steps, steered by a simple
// autopilot (pure pursuit of a point ahead on the racing line, braking for the
// hairpin), so the frame is what a short game really looks like and the same seed
// always gives the same frame.
import { STEP } from './config.js';
import { bendAhead, headingAt, pointAhead, TRACK } from './track.js';
import { startRace, stepWorld, SCREEN_FINISH, SCREEN_PLAY, SCREEN_TITLE } from './world.js';

const START_SECONDS = 4;
const END_LIMIT_SECONDS = 300;
/** The play and twisty scenes stop by lap progress, not by the clock, so the
 * frame lands on the same piece of road whatever the lap time is: play stops
 * a quarter of the way into lap 2 (the cliff sweeper), twisty halfway into
 * lap 2 (the S-curves). */
const PLAY_TARGET_LAPS = 1.25;
const TWISTY_TARGET_LAPS = 1.55;
const SCENE_LIMIT_SECONDS = 120;

/** Steer toward a point ahead on the centreline; brake when a sharp bend is coming.
 * `skill` 2 brakes later and boosts more: the finish scene's driver.
 * The bend is read over a short look-ahead (a curvature measure: on the cliff
 * sweeper it is ~0.34, in the hairpin ~1), and the driver only boosts when the
 * road ahead stays straight for 350 px, so it never carries boost speed into
 * a corner and runs wide off the road. */
export function autopilot(world, skill) {
  const car = world.player;
  const bendNear = bendAhead(car.s, 120);
  const bendFar = bendAhead(car.s, 350);
  // A short look-ahead in the bends: a long one aims across the infield and
  // the car cuts the corner (on the sweeper a 125 px look-ahead drifts the car
  // 100 px off the road). On the straights it can look further ahead.
  const look = pointAhead(car.s, bendNear > 0.25 ? 55 + car.speed * 0.06 : 90 + car.speed * 0.1, 0);
  const want = Math.atan2(look.y - car.y, look.x - car.x);
  let dh = want - car.heading;
  while (dh > Math.PI) dh -= 2 * Math.PI;
  while (dh < -Math.PI) dh += 2 * Math.PI;
  const cap = bendNear > 0.7 ? (skill === 2 ? 130 : 100)
    : bendNear > 0.45 ? (skill === 2 ? 155 : 130)
    : bendNear > 0.3 ? 165 : 215;
  const tooFast = car.speed > cap;
  return {
    steer: Math.max(-1, Math.min(1, dh * 3.5)),
    throttle: tooFast ? 0 : 1,
    brake: tooFast ? 1 : 0,
    boost: bendFar < (skill === 2 ? 0.45 : 0.35) && car.speed > 90 && car.speed < 200,
  };
}

/**
 * Set `world` to the named scene (start, play, twisty or end; any other name
 * is start) and return the screen to draw over it.
 */
export function stageShot(name, world) {
  if (name !== 'play' && name !== 'twisty' && name !== 'end') {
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
  if (name === 'end') {
    // The finish scene's driver brakes later: it wins a close race.
    for (let i = 0; i < END_LIMIT_SECONDS / STEP; i += 1) {
      stepWorld(world, autopilot(world, 2), STEP);
      if (world.screen === SCREEN_FINISH) break;
    }
    return world.screen === SCREEN_FINISH ? SCREEN_FINISH : SCREEN_PLAY;
  }
  const target = (name === 'twisty' ? TWISTY_TARGET_LAPS : PLAY_TARGET_LAPS) * TRACK.length;
  for (let i = 0; i < SCENE_LIMIT_SECONDS / STEP; i += 1) {
    stepWorld(world, autopilot(world, 1), STEP);
    if (world.player.s >= target) break;
  }
  return SCREEN_PLAY;
}

/** Read the ?shot= and ?seed= query parameters from the page's URL. */
export function shotFromUrl() {
  const params = new URLSearchParams(window.location.search);
  return {
    name: params.get('shot') ?? '',
    seed: Number(params.get('seed') ?? 1) || 1,
  };
}
