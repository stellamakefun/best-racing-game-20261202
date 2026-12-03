// The screenshot scenes behind ?shot=start|play|twisty|end. Each one plays the
// real rules forward from a fresh world for a fixed distance, steered by a
// simple autopilot (hold the middle of the road, lean into the bend ahead,
// brake for the hairpin), so the frame is what a short game really looks like
// and the same seed always gives the same frame.
import { MAX_SPEED, PLAYER_Z, STEP } from './config.js';
import { TRACK, bendAhead, curveAt } from './track.js';
import { startRace, stepWorld, SCREEN_FINISH, SCREEN_PLAY, SCREEN_TITLE } from './world.js';

const START_SECONDS = 4;
const END_LIMIT_SECONDS = 300;
/** The play and twisty scenes stop by distance, not by the clock, so the
 * frame lands on the same piece of road whatever the lap time is: play stops
 * a quarter of the way into lap 2 (the cliff sweeper), twisty just past
 * halfway into lap 2 (the S-curves). */
const PLAY_TARGET_LAPS = 1.25;
const TWISTY_TARGET_LAPS = 1.62;
const SCENE_LIMIT_SECONDS = 120;

/** Steer toward the middle of the road, leaning into the bend ahead; brake
 * when a sharp bend is coming. `skill` 2 brakes later and boosts more: the
 * finish scene's driver. The driver only boosts when the road ahead stays
 * straight, so it never carries boost speed into a corner and runs wide. */
export function autopilot(world, skill) {
  const car = world.player;
  const curveNear = curveAt(car.z + PLAYER_Z + 1200);
  const curveFar = curveAt(car.z + PLAYER_Z + 6000);
  const bendFar = bendAhead(car.z + PLAYER_Z, 6000);
  const speedPercent = car.speed / MAX_SPEED;
  // Lean into the bend: aim a little to the inside of the curve ahead.
  const target = Math.max(-0.6, Math.min(0.6, -curveNear * 0.12));
  const steer = Math.max(-1, Math.min(1, (target - car.offset) * 2.2));
  const cap = Math.abs(curveNear) > 4 ? (skill === 2 ? 0.62 : 0.5)
    : Math.abs(curveNear) > 2.5 ? (skill === 2 ? 0.78 : 0.66)
    : Math.abs(curveNear) > 1 ? 0.88 : 1;
  const tooFast = speedPercent > cap;
  return {
    steer,
    throttle: tooFast ? 0 : 1,
    brake: tooFast ? 1 : 0,
    boost: bendFar < (skill === 2 ? 0.4 : 0.3) && Math.abs(curveFar) < 1 && speedPercent > 0.45 && speedPercent < 0.95,
  };
}

/**
 * Set `world` to the named scene (start, play, twisty or end; any other name
 * is start) and return the screen to draw over it.
 */
export function stageShot(name, world) {
  if (name !== 'play' && name !== 'twisty' && name !== 'end') {
    // Title screen, karts on the grid, a few seconds of the countdown already run.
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
    if (world.player.z >= target) break;
  }
  // One rival just ahead, to chase: by lap 2 the player has outrun them,
  // so the staging puts the nearest one back in view, on the inside of the
  // bend ahead (the road curves right here, so the inside is the left).
  const rival = world.rivals[0];
  rival.z = world.player.z + 1800;
  rival.offset = -0.15;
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
