// The circuit: a closed Catmull-Rom spline through the control points, sampled into
// a dense polyline with a tangent and a normal at every sample, plus the helpers the
// race logic and the renderer need: nearest point on the centreline, lap progress,
// and the racing line a few pixels ahead.
import { ROAD_HALF, TRACK_POINTS } from './config.js';

const SAMPLES_PER_SEGMENT = 48;

/** One Catmull-Rom point between p1 and p2, with p0 and p3 as neighbours. */
function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

function buildSamples() {
  const points = TRACK_POINTS;
  const n = points.length;
  const raw = [];
  for (let i = 0; i < n; i += 1) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    for (let j = 0; j < SAMPLES_PER_SEGMENT; j += 1) {
      raw.push(catmullRom(p0, p1, p2, p3, j / SAMPLES_PER_SEGMENT));
    }
  }
  // Tangents, normals and cumulative length, from the raw points.
  const samples = [];
  let length = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const a = raw[(i - 1 + raw.length) % raw.length];
    const b = raw[(i + 1) % raw.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const d = Math.hypot(dx, dy) || 1;
    if (i > 0) length += Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]);
    samples.push({ x: raw[i][0], y: raw[i][1], tx: dx / d, ty: dy / d, nx: -dy / d, ny: dx / d, s: length });
  }
  // Close the loop: the last sample connects back to the first.
  length += Math.hypot(raw[0][0] - raw[raw.length - 1][0], raw[0][1] - raw[raw.length - 1][1]);
  return { samples, length };
}

const { samples, length } = buildSamples();

export const TRACK = {
  samples,
  length,
  count: samples.length,
  roadHalf: ROAD_HALF,
  /** Progress, in pixels along the centreline, of the start/finish line. */
  startS: 0,
};

/** The sample nearest to (x, y), with its index and distance. Linear scan over ~600 samples: cheap at 60 Hz. */
export function nearestSample(x, y) {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < samples.length; i += 1) {
    const dx = samples[i].x - x;
    const dy = samples[i].y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return { index: best, distance: Math.sqrt(bestD), sample: samples[best] };
}

/** Signed distance from the centreline: positive on the left of the driving direction. */
export function lateralOffset(x, y) {
  const { sample, distance } = nearestSample(x, y);
  const dx = x - sample.x;
  const dy = y - sample.y;
  const side = dx * sample.nx + dy * sample.ny >= 0 ? 1 : -1;
  return side * distance;
}

/** True when (x, y) is on the asphalt. */
export function onRoad(x, y) {
  return Math.abs(lateralOffset(x, y)) <= ROAD_HALF;
}

/** A point `ahead` pixels along the centreline from progress `s`, shifted `offset` sideways. */
export function pointAhead(s, ahead, offset) {
  const target = ((s + ahead) % length + length) % length;
  const index = Math.floor((target / length) * samples.length) % samples.length;
  const p = samples[index];
  return { x: p.x + p.nx * offset, y: p.y + p.ny * offset, tx: p.tx, ty: p.ty };
}

/** The heading of the centreline at progress `s`. */
export function headingAt(s) {
  const index = Math.floor((((s % length) + length) % length) / length * samples.length) % samples.length;
  return Math.atan2(samples[index].ty, samples[index].tx);
}

/** How sharply the road bends `ahead` pixels from progress `s`: 0 on a straight, near 1 in the hairpin. */
export function bendAhead(s, ahead) {
  const a = headingAt(s);
  const b = headingAt(s + ahead);
  let d = Math.abs(b - a);
  if (d > Math.PI) d = 2 * Math.PI - d;
  return Math.min(1, d / 1.1);
}
