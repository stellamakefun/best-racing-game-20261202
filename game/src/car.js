// Kart physics: one kart, player or rival. A kart lives on the road, not in
// free space: `z` is its total distance along the track (it only grows, so a
// lap is distance travelled and cutting is impossible), and `offset` is where
// it sits across the road in road widths (-1 is the left edge, +1 the right;
// past that is off the road, on the grass). Speed is in world units a second.
import {
  ACCEL, BRAKE_DECEL, CENTRIFUGAL, COAST_DECEL, DRIFT_BOOST_SECONDS,
  DRIFT_CHARGE_SECONDS, MAX_SPEED, MUSHROOM_SECONDS, OFFROAD_DECEL,
  OFFROAD_LIMIT, SPACE_BOOST_COOLDOWN, SPACE_BOOST_SECONDS, BOOST_ADD,
} from './config.js';
import { curveAt } from './track.js';

/** A fresh kart at distance `z` along the track, at `offset` across the road. */
export function makeCar(z, offset, color, name, number, species, kart) {
  return {
    z,
    offset,
    speed: 0,
    color,
    kart: kart ?? color,
    name: name ?? '',
    number: number ?? 0,
    species: species ?? 'fox',
    boost: 0,
    boostCooldown: 0,
    drift: 0,
    driftBoost: 0,
    driftDir: 0,
    offRoad: false,
    item: null,
    itemFlash: 0,
    bump: 0,
  };
}

/** One physics step for the player's kart. `drive` is
 * { steer: -1..1, throttle: 0..1, brake: 0..1, boost: boolean }. */
export function stepPlayerCar(car, drive, dt) {
  const segCurve = curveAt(car.z);
  const speedPercent = car.speed / MAX_SPEED;
  car.offRoad = Math.abs(car.offset) > 1;
  // Steering: the kart moves across the road, faster when it is going faster.
  // A curve throws it outward, so the driver has to steer into the bend.
  const dx = dt * 2.2 * speedPercent;
  car.offset += drive.steer * dx;
  car.offset -= dx * speedPercent * segCurve * CENTRIFUGAL;
  // Off the road the kart can run onto the grass, but only so far, and it
  // crawls there.
  if (car.offset < -2.2) car.offset = -2.2;
  if (car.offset > 2.2) car.offset = 2.2;
  // Speed: throttle, brake, coasting, and the off-road drag.
  if (drive.throttle > 0) car.speed += ACCEL * drive.throttle * dt;
  else car.speed += COAST_DECEL * dt;
  if (drive.brake > 0) car.speed += BRAKE_DECEL * drive.brake * dt;
  if (car.offRoad && car.speed > OFFROAD_LIMIT) car.speed += OFFROAD_DECEL * dt;
  // Drifting: steering hard in a turn charges a boost; easing off the wheel
  // with a full charge fires a mini-boost, with sparks while it charges.
  const steeringHard = Math.abs(drive.steer) > 0.6 && speedPercent > 0.45;
  if (steeringHard) {
    if (car.driftDir === 0) car.driftDir = Math.sign(drive.steer);
    car.drift = Math.min(DRIFT_CHARGE_SECONDS + 0.4, car.drift + dt);
  } else if (car.drift >= DRIFT_CHARGE_SECONDS && car.driftDir !== 0) {
    car.driftBoost = DRIFT_BOOST_SECONDS;
    car.drift = 0;
    car.driftDir = 0;
  } else {
    car.drift = Math.max(0, car.drift - dt * 2);
    car.driftDir = 0;
  }
  if (car.driftBoost > 0) {
    car.driftBoost -= dt;
    car.speed += BOOST_ADD * 0.7 * dt;
  }
  // Boost: Space spends a held mushroom for a big shove, or, with no item, a
  // small one on a cooldown.
  car.boostCooldown = Math.max(0, car.boostCooldown - dt);
  if (drive.boost && car.boost <= 0 && car.speed > MAX_SPEED * 0.1) {
    if (car.item === 'mushroom') {
      car.item = null;
      car.boost = MUSHROOM_SECONDS;
    } else if (car.boostCooldown <= 0) {
      car.boost = SPACE_BOOST_SECONDS;
      car.boostCooldown = SPACE_BOOST_COOLDOWN;
    }
  }
  if (car.boost > 0) {
    car.boost -= dt;
    car.speed += BOOST_ADD * dt;
  }
  const top = MAX_SPEED + (car.boost > 0 || car.driftBoost > 0 ? BOOST_ADD * 0.5 : 0);
  if (car.speed > top) car.speed = top;
  if (car.speed < 0) car.speed = 0;
  car.bump = Math.max(0, car.bump - dt * 3);
  car.itemFlash = Math.max(0, car.itemFlash - dt);
  car.z += car.speed * dt;
  return car;
}

/** One step for a rival kart: it chases its target speed, slows for bends,
 * weaves gently, and never leaves the road. */
export function stepRivalCar(car, targetSpeed, dt, time) {
  const bend = Math.abs(curveAt(car.z));
  let want = targetSpeed * (bend > 4 ? 0.62 : bend > 2.5 ? 0.8 : bend > 1 ? 0.92 : 1);
  if (car.rubberBand) want *= car.rubberBand;
  const accel = want > car.speed ? ACCEL * 0.9 : BRAKE_DECEL * 0.5;
  car.speed += Math.max(accel * dt, Math.min(-accel * dt, want - car.speed));
  if (car.speed < 0) car.speed = 0;
  // Weave toward a racing line that leans into the bend.
  const lean = -curveAt(car.z) * 0.09;
  const weave = Math.sin(time * 0.6 + car.weavePhase) * 0.18;
  const wantOffset = Math.max(-0.8, Math.min(0.8, (car.baseOffset ?? 0) + lean + weave));
  car.offset += Math.max(-1.6 * dt, Math.min(1.6 * dt, wantOffset - car.offset));
  car.z += car.speed * dt;
  return car;
}

/** Push two karts apart when they overlap: a bump costs speed, and the
 * shoved kart is pushed sideways, never dragged along. */
export function separateCars(a, b) {
  const dz = b.z - a.z;
  if (Math.abs(dz) > 700) return;
  const dOff = b.offset - a.offset;
  if (Math.abs(dOff) > 0.42) return;
  const push = dOff >= 0 ? 0.25 : -0.25;
  a.offset -= push;
  b.offset += push;
  a.speed *= 0.94;
  b.speed *= 0.94;
  a.bump = 0.4;
  b.bump = 0.4;
}

/** Reset a kart to the start line. */
export function resetCar(car, z, offset) {
  const fresh = makeCar(z, offset, car.color, car.name, car.number, car.species, car.kart);
  fresh.weavePhase = car.weavePhase ?? 0;
  fresh.rubberBand = car.rubberBand;
  fresh.baseOffset = car.baseOffset;
  Object.assign(car, fresh);
  return car;
}
