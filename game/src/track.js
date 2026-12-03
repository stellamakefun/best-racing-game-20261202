// The circuit as a sequence of road segments: the classic pseudo-3D layout,
// built from sections with a curve and a hill each. Every segment is
// SEGMENT_LENGTH long; the road's x drifts by its curve, so a curve value of 2
// is a gentle sweeper and 5 is a hairpin. The sections keep the character of
// the old 2D course — long start straight, cliff-side sweeper, tight hairpin,
// S-curves, sharp left-hander, sweeping final corner — and the minimap is
// drawn from the same 2D centreline, so it matches the layout.
import {
  CAMERA_DEPTH, DRAW_DISTANCE, ITEM_BOX_FRACTIONS, MINIMAP_POINTS, ROAD_WIDTH, RUMBLE, SEGMENT_LENGTH,
} from './config.js';
import { mulberry32 } from './world.js';

function easeIn(a, b, t) { return a + (b - a) * t * t; }
function easeInOut(a, b, t) { return a + (b - a) * (-Math.cos(t * Math.PI) / 2 + 0.5); }

const segments = [];
let lastX = 0;
let lastY = 0;
let lastDx = 0;

/** One segment: its far end sits one drift step past its near end, and the
 * drift grows by the curve, so the road bends. The drift is a single running
 * sum of the curves — not a double sum — or the road would swing wildly. */
function addSegment(curve, y) {
  const n = segments.length;
  const p1x = lastX;
  const p2x = lastX + lastDx;
  segments.push({
    index: n,
    curve,
    p1: { world: { x: p1x, y: lastY, z: n * SEGMENT_LENGTH }, camera: {}, screen: {} },
    p2: { world: { x: p2x, y, z: (n + 1) * SEGMENT_LENGTH }, camera: {}, screen: {} },
    sprites: [],
    cars: [],
    color: Math.floor(n / RUMBLE) % 2 ? 'dark' : 'light',
    fog: 1,
    clip: 0,
    looped: false,
  });
  lastX = p2x;
  lastY = y;
  lastDx += curve;
}

/** A stretch of road: `enter` segments easing into the curve, `hold` at it,
 * `leave` easing out, rising or falling by `yDelta` over the whole stretch. */
function addRoad(enter, hold, leave, curve, yDelta) {
  const startY = lastY;
  const total = enter + hold + leave;
  for (let n = 0; n < enter; n += 1) addSegment(easeIn(0, curve, n / enter), easeInOut(startY, startY + yDelta, n / total));
  for (let n = 0; n < hold; n += 1) addSegment(curve, easeInOut(startY, startY + yDelta, (enter + n) / total));
  for (let n = 0; n < leave; n += 1) addSegment(easeInOut(curve, 0, n / leave), easeInOut(startY, startY + yDelta, (enter + hold + n) / total));
}

// The course: start straight, cliff sweeper, straight, hairpin, S-curves,
// sharp left-hander, sweeping final corner, final straight. 660 segments.
addRoad(30, 40, 30, 0, 0);     // start straight (0.00–0.15)
addRoad(40, 60, 40, 2, 30);    // cliff-side sweeper, rising (0.15–0.36)
addRoad(20, 20, 20, 0, 0);     // short straight (0.36–0.45)
addRoad(20, 30, 20, -5, -20);  // tight hairpin (0.45–0.56)
addRoad(15, 25, 15, 4, 10);    // S-curves, right (0.56–0.64)
addRoad(15, 25, 15, -4, -10);  // S-curves, left (0.64–0.73)
addRoad(20, 20, 20, -4, 20);   // sharp left-hander (0.73–0.82)
addRoad(30, 40, 30, 3, -20);   // sweeping final corner (0.82–0.97)
addRoad(20, 0, 0, 0, 0);       // final straight (0.97–1.00)

const N = segments.length;
const TRACK_LENGTH = N * SEGMENT_LENGTH;

// The start/finish arch, right over the line.
segments[2].sprites.push({ type: 'arch', offset: 0 });

// Item boxes: one row of three across the road at each fraction, so the
// player can always reach one. They reset every lap.
for (const f of ITEM_BOX_FRACTIONS) {
  const idx = Math.floor(f * N);
  for (const off of [-0.55, 0, 0.55]) {
    segments[idx].sprites.push({ type: 'item', offset: off, taken: false });
  }
}

// A big MAKE.FUN billboard on the start straight, and a grandstand on the
// sweeper's outside, where the screenshots will see them.
segments[40].sprites.push({ type: 'billboard', offset: -2.4 });
segments[150].sprites.push({ type: 'grandstand', offset: 2.6 });

// Roadside scenery from the seeded rng, so it is the same every run: palm
// trees, floodlights, balloons, flags, flowers, rocks and sand patches.
// Nothing is placed on the road (|offset| < 1.3 stays clear).
{
  const rng = mulberry32(20261203);
  const kinds = ['palm', 'palm', 'tree', 'floodlight', 'balloon', 'flag', 'flowers', 'rock', 'sand'];
  for (let i = 8; i < N; i += 1) {
    if (i % 3 !== 0) continue;
    const seg = segments[i];
    const side = rng() < 0.5 ? -1 : 1;
    const kind = kinds[Math.floor(rng() * kinds.length)];
    const offset = side * (1.6 + rng() * 2.6);
    seg.sprites.push({ type: kind, offset, seed: rng() });
    if (rng() < 0.35) {
      const kind2 = kinds[Math.floor(rng() * kinds.length)];
      seg.sprites.push({ type: kind2, offset: -side * (1.6 + rng() * 2.6), seed: rng() });
    }
  }
  // Floodlights ringing the hairpin and the final corner, for the night-race
  // feel in daylight: tall poles with bright heads.
  for (const i of [300, 315, 330, 560, 575, 590]) {
    segments[i].sprites.push({ type: 'floodlight', offset: 2.2, seed: rng() });
    segments[i + 6].sprites.push({ type: 'floodlight', offset: -2.2, seed: rng() });
  }
}

export const TRACK = {
  segments,
  count: N,
  /** The track's length in world units; one lap. */
  length: TRACK_LENGTH,
  segmentLength: SEGMENT_LENGTH,
  roadWidth: ROAD_WIDTH,
};

/** The segment a distance `z` along the track sits in (wraps past the line,
 * and behind it: the grid puts rivals at negative z). */
export function findSegment(z) {
  const idx = Math.floor(z / SEGMENT_LENGTH) % N;
  return segments[(idx + N) % N];
}

/** The curve of the road at distance `z` along the track. */
export function curveAt(z) {
  return findSegment(z).curve;
}

/** How sharply the road bends `ahead` units from `z`: 0 on a straight, near 1
 * in the hairpin. Read as the curve a little way ahead, so drivers brake in
 * time. */
export function bendAhead(z, ahead) {
  return Math.min(1, Math.abs(curveAt(z + ahead)) / 5);
}

/** Project a world point into screen space from the camera. */
export function project(p, cameraX, cameraY, cameraZ, width, height) {
  p.camera.x = p.world.x - cameraX;
  p.camera.y = p.world.y - cameraY;
  p.camera.z = p.world.z - cameraZ;
  p.screen.scale = CAMERA_DEPTH / p.camera.z;
  p.screen.x = Math.round(width / 2 + p.screen.scale * p.camera.x * width / 2);
  p.screen.y = Math.round(height / 2 - p.screen.scale * p.camera.y * height / 2);
  p.screen.w = Math.round(p.screen.scale * ROAD_WIDTH * width / 2);
}

/** Fog factor for a segment `n` steps ahead: 1 close, 0 at the draw distance. */
export function fogFactor(n) {
  const f = 1 - (n / DRAW_DISTANCE) ** 2;
  return f < 0 ? 0 : f;
}

// --- Minimap: the old 2D centreline sampled into points, so the map matches
// the layout the track was built from. ---
function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

export const MINIMAP = (() => {
  const points = MINIMAP_POINTS;
  const n = points.length;
  const raw = [];
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < 12; j += 1) {
      raw.push(catmullRom(points[(i - 1 + n) % n], points[i], points[(i + 1) % n], points[(i + 2) % n], j / 12));
    }
  }
  return raw;
})();

/** The minimap point for a distance `z` along the track. */
export function minimapPoint(z) {
  const f = ((z % TRACK_LENGTH) + TRACK_LENGTH) % TRACK_LENGTH / TRACK_LENGTH;
  return MINIMAP[Math.floor(f * MINIMAP.length) % MINIMAP.length];
}
