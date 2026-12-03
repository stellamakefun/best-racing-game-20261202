// Every tuning number and colour for Neon Coast Grand Prix, in one place.
// The playfield is a fixed 1280x720 logical area; the renderer scales it to the
// window, so no rule below depends on the screen size.
export const FIELD = { width: 1280, height: 720 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** Laps in a race. */
export const LAPS = 3;

/** Half the road's width, in pixels. */
export const ROAD_HALF = 46;

/** The circuit's centreline, as control points for a closed Catmull-Rom spline.
 * A proper road course, not an oval: a long start straight, a fast cliff-side
 * sweeper up the right, a tight hairpin at the top, S-curves across the middle,
 * a sharp left-hander, and a sweeping final corner back onto the straight.
 * Checked with a geometry script: the closest two non-adjacent pieces of road
 * sit 216 px apart (the road is 92 px wide plus kerbs), and the sharpest bend
 * the autopilot meets is the left-hander at fraction 0.75. */
export const TRACK_POINTS = [
  [380, 640], [650, 645], [900, 610], [1010, 520], [1060, 410], [1045, 290],
  [950, 210], [830, 180], [700, 225], [600, 315], [470, 275], [350, 350],
  [250, 285], [155, 395], [140, 510], [230, 590],
];

/** Where the boost pads sit, as fractions of a lap along the centreline:
 * one on the start straight, one on the hairpin exit. */
export const BOOST_PADS = [0.06, 0.5];

/** The player's car. */
export const PLAYER = {
  number: 7,
  accel: 360,
  brake: 560,
  reverseMax: 80,
  maxSpeed: 215,
  steer: 3.4,
  grip: 3.4,
  offRoadDrag: 0.42,
  boostAdd: 110,
  boostSeconds: 1.4,
  boostCooldown: 5,
  length: 34,
  width: 18,
};

/** The three rival cars: name, number, colour, target speed and how far off the
 * racing line they sit. Distinct speeds and lines, so the field spreads out
 * instead of running in a train. */
export const RIVALS = [
  { name: 'MARA', number: 2, color: '#ff5d73', speed: 188, offset: -18 },
  { name: 'JUNO', number: 3, color: '#ffb02e', speed: 179, offset: 16 },
  { name: 'KIP', number: 4, color: '#9d7bff', speed: 171, offset: 0 },
];

export const PALETTE = {
  night: '#0b1026',
  sea: '#0e2a3d',
  seaLight: '#16425e',
  land: '#101d33',
  grass: '#122b22',
  sand: '#3a3226',
  rock: '#39415a',
  asphalt: '#2e3340',
  asphaltEdge: '#454b5e',
  kerbRed: '#e63946',
  kerbWhite: '#f1faee',
  line: '#ffd166',
  neonCyan: '#22d3ee',
  neonPink: '#f472b6',
  neonLime: '#a3e635',
  text: '#f4f6fb',
  muted: '#9aa3b8',
  panel: 'rgba(10, 14, 32, 0.78)',
  panelEdge: 'rgba(148, 163, 184, 0.35)',
  gold: '#ffd166',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best total time is kept between visits (this browser only). */
export const BEST_KEY = 'neon-coast-grand-prix.best';
