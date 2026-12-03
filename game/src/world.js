// The race itself: laps, checkpoints, times, positions and the finish.
// A lap only counts after the car has passed all three checkpoints, so cutting
// across the infield never counts.
import { LAPS, PLAYER, RIVALS } from './config.js';
import { TRACK } from './track.js';
import { makeCar, resetCar, separateCars, stepPlayerCar, stepRivalCar } from './car.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_COUNTDOWN = 'countdown';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSE = 'pause';
export const SCREEN_FINISH = 'finish';

/** A seeded random number generator, so the scenery is the same every run. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A fresh race: player on the grid, three rivals just ahead and behind. */
export function makeWorld(seed) {
  const rng = mulberry32(seed ?? 1);
  const grid = [
    { s: -14, offset: -20 },
    { s: -14, offset: 20 },
    { s: -54, offset: -20 },
    { s: -54, offset: 20 },
  ];
  const player = makeCar(grid[0].s, grid[0].offset, '#22d3ee', 'YOU', PLAYER.number);
  const rivals = RIVALS.map((r, i) => {
    const car = makeCar(grid[i + 1].s, grid[i + 1].offset, r.color, r.name, r.number);
    car.targetSpeed = r.speed;
    car.weavePhase = i * 2.1;
    car.offset = grid[i + 1].offset;
    return car;
  });
  return {
    seed: seed ?? 1,
    rng,
    screen: SCREEN_TITLE,
    countdown: 0,
    time: 0,
    lapStart: 0,
    lap: 1,
    lapTimes: [],
    bestLap: null,
    totalTime: null,
    checkpoints: [false, false, false],
    player,
    rivals,
    wrongWay: 0,
    finished: false,
    finishOrder: [],
    bestTotal: null,
    message: '',
    messageUntil: 0,
    scenery: makeScenery(rng),
  };
}

/** Trees, stands, lights and boats placed once, off the road, from the seeded rng. */
function makeScenery(rng) {
  const trees = [];
  const lights = [];
  const boats = [];
  for (let i = 0; i < 90; i += 1) {
    const x = rng() * 1280;
    const y = rng() * 720;
    if (y > 620 && x > 980) boats.push({ x, y, a: rng() * Math.PI * 2 });
    else if (rng() < 0.5) trees.push({ x, y, r: 7 + rng() * 9 });
    else lights.push({ x, y, r: 1 + rng() * 2 });
  }
  return { trees, lights, boats };
}

function checkpointIndex(progress) {
  const f = progress / TRACK.length;
  if (f >= 0.75) return 2;
  if (f >= 0.5) return 1;
  if (f >= 0.25) return 0;
  return -1;
}

/** Start the countdown, then the race. */
export function startRace(world) {
  world.screen = SCREEN_COUNTDOWN;
  world.countdown = 3.2;
  world.time = 0;
  world.lapStart = 0;
  world.lap = 1;
  world.lapTimes = [];
  world.bestLap = null;
  world.totalTime = null;
  world.checkpoints = [false, false, false];
  world.finished = false;
  world.finishOrder = [];
  world.wrongWay = 0;
  const grid = [
    { s: -14, offset: -20 },
    { s: -14, offset: 20 },
    { s: -54, offset: -20 },
    { s: -54, offset: 20 },
  ];
  resetCar(world.player, grid[0].s, grid[0].offset);
  world.rivals.forEach((car, i) => resetCar(car, grid[i + 1].s, grid[i + 1].offset));
}

/** One fixed step of the race. `drive` is the player's input; empty during the countdown. */
export function stepWorld(world, drive, dt) {
  if (world.screen === SCREEN_COUNTDOWN) {
    world.countdown -= dt;
    if (world.countdown <= 0) {
      world.screen = SCREEN_PLAY;
      world.message = 'GO!';
      world.messageUntil = world.time + 0.9;
    }
    return;
  }
  if (world.screen !== SCREEN_PLAY) return;
  world.time += dt;
  const player = world.player;
  const beforeS = player.s;
  stepPlayerCar(player, drive, dt);
  // Wrong way: progress shrinking for a while.
  if (player.s < beforeS - 0.5 && Math.abs(player.speed) > 30) world.wrongWay += dt;
  else world.wrongWay = Math.max(0, world.wrongWay - dt * 2);
  // Checkpoints, then the line.
  const lapProgress = ((player.s % TRACK.length) + TRACK.length) % TRACK.length;
  const cp = checkpointIndex(lapProgress);
  if (cp >= 0) world.checkpoints[cp] = true;
  const crossed = Math.floor(player.s / TRACK.length);
  const prevCrossed = Math.floor(beforeS / TRACK.length);
  // crossed >= 1: the first crossing (from the grid, behind the line, to lap 1) is
  // the race start, not a lap.
  if (crossed > prevCrossed && crossed >= 1) {
    if (world.checkpoints.every(Boolean)) {
      const lapTime = world.time - world.lapStart;
      world.lapTimes.push(lapTime);
      if (world.bestLap === null || lapTime < world.bestLap) world.bestLap = lapTime;
      world.lap += 1;
      world.checkpoints = [false, false, false];
      if (world.lap > LAPS) {
        world.totalTime = world.time;
        world.finished = true;
        world.screen = SCREEN_FINISH;
        world.finishOrder = raceOrder(world);
      } else {
        world.lapStart = world.time;
        world.message = `LAP ${world.lap}/${LAPS}`;
        world.messageUntil = world.time + 1.2;
      }
    } else {
      // Crossed the line without the checkpoints: the lap does not count, and the
      // driver has to go around again. Progress keeps running; only the lap is lost.
      world.message = 'MISSED A CHECKPOINT — LAP NOT COUNTED';
      world.messageUntil = world.time + 1.6;
      world.checkpoints = [false, false, false];
    }
  }
  // Rivals, with a little rubber-banding so the field stays close.
  const order = raceOrder(world);
  world.rivals.forEach((car) => {
    const place = order.indexOf(car) + 1;
    car.rubberBand = place >= 3 ? 1.06 : place === 1 ? 0.97 : 1;
    stepRivalCar(car, car.targetSpeed, dt, world.time);
  });
  // Bump the cars apart.
  const cars = [player, ...world.rivals];
  for (let i = 0; i < cars.length; i += 1) {
    for (let j = i + 1; j < cars.length; j += 1) separateCars(cars[i], cars[j]);
  }
  // A rival that finishes first still lets the player finish their race.
  if (world.rivals.some((car) => car.s >= TRACK.length * LAPS) && !world.finishOrder.includes('RIVAL')) {
    world.finishOrder.push('RIVAL');
  }
}

/** The running order, by total progress along the track. */
export function raceOrder(world) {
  const cars = [world.player, ...world.rivals];
  return [...cars].sort((a, b) => b.s - a.s);
}

/** The player's place, 1 to 4. */
export function playerPlace(world) {
  return raceOrder(world).indexOf(world.player) + 1;
}

/** Format seconds as M:SS.mmm. */
export function formatTime(t) {
  if (t === null || t === undefined) return '--:--.---';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}
