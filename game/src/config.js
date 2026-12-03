// Neon Coast Grand Prix, now a bright pseudo-3D kart racer: every tuning number
// and colour in one place. The playfield is a fixed 1280x720 logical area; the
// renderer scales it to the window, so no rule below depends on the screen size.
//
// The road is a sequence of segments (the classic segment-based pseudo-3D
// technique, all hand-written here): each segment is 200 world units long, the
// road is 2200 units wide, and the camera sits 1050 units above the road.
// Speeds are in world units per second; MAX_SPEED is 60 segments a second.
export const FIELD = { width: 1280, height: 720 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** Laps in a race. */
export const LAPS = 3;

/** One road segment's length, in world units. */
export const SEGMENT_LENGTH = 200;

/** The road's width, in world units. */
export const ROAD_WIDTH = 2200;

/** How high the camera sits above the road. */
export const CAMERA_HEIGHT = 1050;

/** 1 / tan(field of view / 2): a 100-degree field of view. */
export const CAMERA_DEPTH = 0.84;

/** How far ahead the road is drawn, in segments. */
export const DRAW_DISTANCE = 160;

/** Segments per alternating road/grass band. */
export const RUMBLE = 3;

/** How far in front of the player the camera looks, in world units. */
export const PLAYER_Z = CAMERA_HEIGHT * CAMERA_DEPTH;

/** How hard a curve throws the kart sideways. */
export const CENTRIFUGAL = 0.32;

/** Top speed, in world units per second (60 segments a second). */
export const MAX_SPEED = SEGMENT_LENGTH * 60;

/** Acceleration, braking and coasting, in world units per second squared. */
export const ACCEL = MAX_SPEED / 4.5;
export const BRAKE_DECEL = -MAX_SPEED * 1.4;
export const COAST_DECEL = -MAX_SPEED / 6;

/** Off the road the kart is dragged down hard and capped at a crawl. */
export const OFFROAD_DECEL = -MAX_SPEED / 1.1;
export const OFFROAD_LIMIT = MAX_SPEED / 4;

/** A mushroom (or a plain Space boost) adds this much speed while it lasts. */
export const BOOST_ADD = MAX_SPEED * 0.55;
export const MUSHROOM_SECONDS = 1.6;
export const SPACE_BOOST_SECONDS = 0.9;
export const SPACE_BOOST_COOLDOWN = 5;

/** Drifting: steer hard in a turn to charge, release for a mini-boost. */
export const DRIFT_CHARGE_SECONDS = 0.7;
export const DRIFT_BOOST_SECONDS = 0.9;

/** The four racers: all original characters, each with a kart colour and number.
// The player is Pip the fox; the rivals are Bolt the robot, Mimi the cat and
// Boo the ghost. No borrowed characters, names, art or music anywhere. */
export const PLAYER_CHAR = { name: 'PIP', species: 'fox', number: 7, color: '#ff8c1a', kart: '#ff6b35', suit: '#ffd166' };

export const RIVALS = [
  { name: 'BOLT', species: 'robot', number: 2, color: '#3b82f6', kart: '#2563eb', speed: 0.93, offset: 0.45 },
  { name: 'MIMI', species: 'cat', number: 3, color: '#ec4899', kart: '#db2777', speed: 0.89, offset: -0.4 },
  { name: 'BOO', species: 'ghost', number: 4, color: '#a78bfa', kart: '#7c3aed', speed: 0.85, offset: 0.1 },
];

/** Where the item boxes sit, as fractions of a lap along the track. */
export const ITEM_BOX_FRACTIONS = [0.08, 0.28, 0.45, 0.6, 0.75, 0.9];

/** Bright daytime palette: blue sky, green hills, colourful track. */
export const PALETTE = {
  skyTop: '#2f8fe8',
  skyMid: '#7ec8f7',
  skyBottom: '#d8f1ff',
  sun: '#fff3a3',
  hillFar: '#9ed184',
  hillNear: '#67bd63',
  grassLight: '#6ec850',
  grassDark: '#5cb844',
  sand: '#f2d492',
  asphaltLight: '#6d7482',
  asphaltDark: '#666d7b',
  kerbRed: '#ef4444',
  kerbWhite: '#ffffff',
  line: '#ffffff',
  text: '#1f2937',
  panel: 'rgba(255, 255, 255, 0.88)',
  panelEdge: 'rgba(31, 41, 55, 0.25)',
  gold: '#f59e0b',
  neonCyan: '#06b6d4',
  neonPink: '#ec4899',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best total time is kept between visits (this browser only). */
export const BEST_KEY = 'neon-coast-grand-prix.best';

/** The circuit's shape for the minimap only: the old 2D centreline, sampled
 * into points. The 3D track itself is built from sections in track.js with the
 * same character — long start straight, cliff-side sweeper, tight hairpin,
 * S-curves, sharp left-hander, sweeping final corner. */
export const MINIMAP_POINTS = [
  [380, 640], [650, 645], [900, 610], [1010, 520], [1060, 410], [1045, 290],
  [950, 210], [830, 180], [700, 225], [600, 315], [470, 275], [350, 350],
  [250, 285], [155, 395], [140, 510], [230, 590],
];
