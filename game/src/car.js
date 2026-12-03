// Car physics: one car, player or rival. The player steers with a heading and a
// speed; rivals follow the centreline with a lateral offset and a target speed.
import { PLAYER, STEP } from './config.js';
import { bendAhead, headingAt, lateralOffset, nearestSample, onRoad, pointAhead, TRACK } from './track.js';

/** A fresh car at progress `s` on the centreline, facing along it. */
export function makeCar(s, offset, color, name, number) {
  const p = pointAhead(s, 0, offset);
  return {
    x: p.x,
    y: p.y,
    heading: Math.atan2(p.ty, p.tx),
    speed: 0,
    s,
    offset,
    color,
    name: name ?? '',
    number: number ?? 0,
    boost: 0,
    boostCooldown: 0,
    offRoad: false,
    scrape: 0,
  };
}

/**
 * One physics step for the player's car.
 * `drive` is { steer: -1..1, throttle: 0..1, brake: 0..1, boost: boolean }.
 */
export function stepPlayerCar(car, drive, dt) {
  const road = onRoad(car.x, car.y);
  car.offRoad = !road;
  // Steering bites only when moving, and less at very high speed.
  const speedFactor = Math.min(1, Math.abs(car.speed) / 120);
  const steerRate = PLAYER.steer * speedFactor * (1 - 0.25 * Math.min(1, Math.abs(car.speed) / PLAYER.maxSpeed));
  car.heading += drive.steer * steerRate * dt * (car.speed >= 0 ? 1 : -1);
  if (drive.throttle > 0) car.speed += PLAYER.accel * drive.throttle * dt;
  if (drive.brake > 0) {
    if (car.speed > 5) car.speed -= PLAYER.brake * drive.brake * dt;
    else car.speed -= PLAYER.accel * 0.45 * drive.brake * dt; // reverse
  }
  // Rolling drag, and heavy drag off the road.
  car.speed -= car.speed * (road ? 0.22 : 1.6) * dt;
  if (!road) car.speed -= car.speed * PLAYER.offRoadDrag * dt;
  if (car.speed < -PLAYER.reverseMax) car.speed = -PLAYER.reverseMax;
  // Boost: a short shove, then a cooldown.
  car.boostCooldown = Math.max(0, car.boostCooldown - dt);
  if (drive.boost && car.boostCooldown <= 0 && car.boost <= 0 && car.speed > 20) {
    car.boost = PLAYER.boostSeconds;
    car.boostCooldown = PLAYER.boostCooldown;
  }
  if (car.boost > 0) {
    car.boost -= dt;
    car.speed += PLAYER.boostAdd * dt;
  }
  const top = PLAYER.maxSpeed + (car.boost > 0 ? PLAYER.boostAdd * 0.4 : 0);
  if (car.speed > top) car.speed = top;
  car.x += Math.cos(car.heading) * car.speed * dt;
  car.y += Math.sin(car.heading) * car.speed * dt;
  // The arena wall: a car that leaves the field stops dead against it.
  if (car.x < -60 || car.x > 1340 || car.y < -60 || car.y > 780) {
    car.x = Math.max(-60, Math.min(1340, car.x));
    car.y = Math.max(-60, Math.min(780, car.y));
    car.speed = 0;
  }
  // Scrape: how hard the car is rubbing the edge of the road, for the renderer.
  const lat = Math.abs(lateralOffset(car.x, car.y));
  car.scrape = Math.max(0, Math.min(1, (lat - (TRACK.roadHalf - 6)) / 10));
  // Lap progress: the nearest centreline sample, unwrapped against the car's
  // progress modulo one lap, so it only grows (or shrinks when reversing).
  // Clamped to what the car actually travelled, so a nearest-sample jump to a
  // parallel piece of road cannot teleport the car along the track.
  const near = nearestSample(car.x, car.y);
  const base = ((car.s % TRACK.length) + TRACK.length) % TRACK.length;
  let ds = near.sample.s - base;
  if (ds > TRACK.length / 2) ds -= TRACK.length;
  if (ds < -TRACK.length / 2) ds += TRACK.length;
  const maxDs = Math.abs(car.speed) * dt + 30;
  car.s += Math.max(-maxDs, Math.min(maxDs, ds));
  return car;
}

/** One step for a rival car: pure pursuit of a point ahead on the centreline. */
export function stepRivalCar(car, targetSpeed, dt, time) {
  // Rubber-banding: a rival a long way behind the player hurries a little.
  const bend = bendAhead(car.s, 140);
  let want = targetSpeed * (bend > 0.55 ? 0.72 : bend > 0.35 ? 0.85 : 1);
  if (car.rubberBand) want *= car.rubberBand;
  const accel = want > car.speed ? 400 : 700;
  car.speed += Math.max(-accel * dt, Math.min(accel * dt, want - car.speed));
  // Gentle weave so the three rivals do not sit in a line.
  const weave = Math.sin(time * 0.7 + car.weavePhase) * 6;
  // A short look-ahead in the bends, as for the autopilot: a long one aims
  // across the infield and the car cuts the corner off the road.
  const look = pointAhead(car.s, bend > 0.3 ? 60 + car.speed * 0.08 : 100 + car.speed * 0.15, car.offset + weave);
  const wantHeading = Math.atan2(look.y - car.y, look.x - car.x);
  let dh = wantHeading - car.heading;
  while (dh > Math.PI) dh -= 2 * Math.PI;
  while (dh < -Math.PI) dh += 2 * Math.PI;
  car.heading += Math.max(-3.2 * dt, Math.min(3.2 * dt, dh));
  car.x += Math.cos(car.heading) * car.speed * dt;
  car.y += Math.sin(car.heading) * car.speed * dt;
  // Lap progress from where the car actually is, as for the player: advancing
  // s blindly by speed lets a shoved car run ahead of its own position, and
  // its look-ahead point then jumps across the infield and it cuts the corner.
  const near = nearestSample(car.x, car.y);
  const base = ((car.s % TRACK.length) + TRACK.length) % TRACK.length;
  let ds = near.sample.s - base;
  if (ds > TRACK.length / 2) ds -= TRACK.length;
  if (ds < -TRACK.length / 2) ds += TRACK.length;
  const maxDs = Math.abs(car.speed) * dt + 30;
  car.s += Math.max(-maxDs, Math.min(maxDs, ds));
  return car;
}

/** Push two cars apart when they overlap, so the field stays honest. A bump costs
 * both cars a little speed, but never drags one along with the other. */
export function separateCars(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  const min = 30;
  if (d > 0.01 && d < min) {
    const push = (min - d) / 2;
    const nx = dx / d;
    const ny = dy / d;
    a.x -= nx * push;
    a.y -= ny * push;
    b.x += nx * push;
    b.y += ny * push;
    a.speed *= 0.97;
    b.speed *= 0.97;
  }
}

/** Reset a car to the start line, facing along the road. */
export function resetCar(car, s, offset) {
  const fresh = makeCar(s, offset, car.color, car.name, car.number);
  fresh.weavePhase = car.weavePhase ?? 0;
  fresh.rubberBand = car.rubberBand;
  Object.assign(car, fresh);
  return car;
}
