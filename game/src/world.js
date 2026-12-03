// The race itself: laps, checkpoints, times, positions, items and the finish.
// A lap is distance travelled along the road, so the kart is always on the
// road and cutting is impossible; a lap still only counts after the kart has
// passed the quarter, half and three-quarter marks of that lap.
import { ITEM_BOX_FRACTIONS, LAPS, MAX_SPEED, PLAYER_CHAR, RIVALS } from './config.js';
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

/** A fresh race: the player on the grid, three rivals just ahead and behind. */
export function makeWorld(seed) {
  const player = makeCar(0, -0.4, PLAYER_CHAR.color, 'YOU', PLAYER_CHAR.number, PLAYER_CHAR.species, PLAYER_CHAR.kart);
  const rivals = RIVALS.map((r, i) => {
    const car = makeCar((i === 0 ? 700 : -700 - i * 300), r.offset, r.color, r.name, r.number, r.species, r.kart);
    car.targetSpeed = r.speed * MAX_SPEED;
    car.weavePhase = i * 2.1;
    car.baseOffset = r.offset;
    return car;
  });
  return {
    seed: seed ?? 1,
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
    finished: false,
    finishOrder: [],
    bestTotal: null,
    message: '',
    messageUntil: 0,
  };
}

function checkpointIndex(progress) {
  const f = progress / TRACK.length;
  if (f >= 0.75) return 2;
  if (f >= 0.5) return 1;
  if (f >= 0.25) return 0;
  return -1;
}

/** All the item boxes come back at the start of a lap. */
export function resetItemBoxes() {
  for (const seg of TRACK.segments) {
    for (const sprite of seg.sprites) {
      if (sprite.type === 'item') sprite.taken = false;
    }
  }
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
  resetItemBoxes();
  resetCar(world.player, 0, -0.4);
  const grid = [700, -700, -1000];
  world.rivals.forEach((car, i) => resetCar(car, grid[i], RIVALS[i].offset));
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
  const beforeZ = player.z;
  stepPlayerCar(player, drive, dt);
  // Item boxes: drive through one and it gives a mushroom. The box is a
  // sprite on a segment near the kart, on a matching line across the road.
  if (player.item === null) {
    for (const f of ITEM_BOX_FRACTIONS) {
      const boxZ = f * TRACK.length + Math.floor(player.z / TRACK.length) * TRACK.length;
      if (Math.abs(player.z - boxZ) < 500) {
        const seg = TRACK.segments[Math.floor(f * TRACK.count)];
        const box = seg.sprites.find((s) => s.type === 'item' && !s.taken && Math.abs(s.offset - player.offset) < 0.55);
        if (box) {
          box.taken = true;
          player.item = 'mushroom';
          player.itemFlash = 1.2;
          world.message = 'GOT A MUSHROOM!  SPACE TO USE IT';
          world.messageUntil = world.time + 1.4;
        }
      }
    }
  }
  // Checkpoints, then the line. The kart is always on the road, so a lap is
  // distance: crossing a whole lap with every checkpoint hit counts it.
  const lapProgress = ((player.z % TRACK.length) + TRACK.length) % TRACK.length;
  const cp = checkpointIndex(lapProgress);
  if (cp >= 0) world.checkpoints[cp] = true;
  const crossed = Math.floor(player.z / TRACK.length);
  const prevCrossed = Math.floor(beforeZ / TRACK.length);
  if (crossed > prevCrossed && crossed >= 1) {
    if (world.checkpoints.every(Boolean)) {
      const lapTime = world.time - world.lapStart;
      world.lapTimes.push(lapTime);
      if (world.bestLap === null || lapTime < world.bestLap) world.bestLap = lapTime;
      world.lap += 1;
      world.checkpoints = [false, false, false];
      resetItemBoxes();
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
  // Bump the karts apart when they overlap.
  const cars = [player, ...world.rivals];
  for (let i = 0; i < cars.length; i += 1) {
    for (let j = i + 1; j < cars.length; j += 1) separateCars(cars[i], cars[j]);
  }
  // A rival that finishes first still lets the player finish their race.
  if (world.rivals.some((car) => car.z >= TRACK.length * LAPS) && !world.finishOrder.includes('RIVAL')) {
    world.finishOrder.push('RIVAL');
  }
}

/** The running order, by total distance along the track. */
export function raceOrder(world) {
  const cars = [world.player, ...world.rivals];
  return [...cars].sort((a, b) => b.z - a.z);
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
