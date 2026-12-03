// Real 3D karts for Neon Coast Grand Prix: a small hand-written WebGL
// renderer that draws low-poly 3D driver + kart models over the pseudo-3D
// road. No library, no network, no vendored engine — every line here is
// written for this game.
//
// Why a second canvas: the road is a classic segment renderer on a 2D
// canvas, and the karts are solid 3D models. They share one camera, so the
// karts sit exactly on the road: the projection below is the same one the
// 2D renderer uses (screen x = width/2 + scale * dx * width/2, with
// scale = CAMERA_DEPTH / dz), written as a 4x4 matrix so WebGL can use it.
// The GL canvas is layered transparently over the 2D canvas, pointer-events
// off, so the HUD and the mouse still belong to the 2D canvas underneath.
//
// The models are built from primitives (boxes, cylinders, cones, spheres,
// tubes) in code, flat-shaded with one baked directional light, and drawn
// with a depth test. A kart faces +z (away from the camera), its origin at
// ground level in its centre; the player kart is drawn big at the bottom,
// rivals at their track positions, scaled by distance.
import { CAMERA_DEPTH, FIELD, PLAYER_Z, ROAD_WIDTH } from './config.js';
import { PLAYER_CHAR, RIVALS } from './config.js';

/** The projection's focal length: 1 / tan(fov / 2). */
export const GL_FOCAL = CAMERA_DEPTH;

// ---------------------------------------------------------------------------
// Matrices, column-major Float32Arrays, the way WebGL wants them.
// ---------------------------------------------------------------------------

export function matIdentity() {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}

/** a * b (b applied first). */
export function matMul(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c += 1) {
    for (let r = 0; r < 4; r += 1) {
      let s = 0;
      for (let k = 0; k < 4; k += 1) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
  }
  return o;
}

export function matTranslate(x, y, z) {
  const m = matIdentity();
  m[12] = x; m[13] = y; m[14] = z;
  return m;
}

export function matScale(s) {
  const m = matIdentity();
  m[0] = m[5] = m[10] = s;
  return m;
}

export function matRotateY(a) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const m = matIdentity();
  m[0] = c; m[2] = -s; m[8] = s; m[10] = c;
  return m;
}

export function matRotateZ(a) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const m = matIdentity();
  m[0] = c; m[1] = s; m[4] = -s; m[5] = c;
  return m;
}

/**
 * The view-projection matrix for a camera at `camera` looking along +z:
 * clip.x = CAMERA_DEPTH * (x - camera.x), clip.y the same in y, clip.w is
 * the distance ahead — exactly the 2D renderer's projection, so a point's
 * screen position agrees with the road's to the pixel. Depth follows the
 * usual near/far mapping.
 */
export function projectionMatrix(camera, near = 1, far = 400000) {
  const A = (far + near) / (near - far);
  const B = (2 * far * near) / (near - far);
  const m = new Float32Array(16);
  m[0] = CAMERA_DEPTH;
  m[5] = CAMERA_DEPTH;
  m[10] = -A;
  m[11] = 1;
  m[12] = -CAMERA_DEPTH * camera.x;
  m[13] = -CAMERA_DEPTH * camera.y;
  m[14] = A * camera.z + B;
  m[15] = -camera.z;
  return m;
}

/** A kart's model matrix: scale, then yaw, then roll (lean), then place. */
export function modelMatrix(x, y, z, scale, roll, yaw) {
  return matMul(
    matTranslate(x, y, z),
    matMul(matRotateZ(roll), matMul(matRotateY(yaw), matScale(scale))),
  );
}

/**
 * Project a world point to logical screen coordinates (the 1280x720
 * playfield), the same formula track.js uses, or null when it is behind
 * the camera. Pure, so the Node tests can check it against the 2D path.
 */
export function projectPoint(camera, x, y, z) {
  const dz = z - camera.z;
  if (dz <= 0.001) return null;
  const s = CAMERA_DEPTH / dz;
  return {
    x: FIELD.width / 2 + s * (x - camera.x) * (FIELD.width / 2),
    y: FIELD.height / 2 - s * (y - camera.y) * (FIELD.height / 2),
    scale: s,
  };
}

// ---------------------------------------------------------------------------
// Mesh building: triangles with baked flat shading. A part is a list of
// triangles; each primitive fills its own part, and bakePart flips any
// triangle whose normal points at the part's own centroid (so winding
// mistakes in a primitive never show up as dark faces), shades it with
// one directional light, and appends it to the mesh arrays.
// ---------------------------------------------------------------------------

const LIGHT = (() => {
  const v = [-0.25, 0.85, -0.55];
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
})();

function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
}

function shadeHex(hex, f) {
  const [r, g, b] = hexRgb(hex);
  return [Math.min(1, r * f), Math.min(1, g * f), Math.min(1, b * f)];
}

function sub3(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function cross3(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

function newPart() { return []; }
function tri(part, a, b, c, color) { part.push({ a, b, c, color }); }
function quad(part, a, b, c, d, color) {
  tri(part, a, b, c, color);
  tri(part, a, c, d, color);
}

function bakePart(part, positions, colors) {
  let cx = 0;
  let cy = 0;
  let cz = 0;
  let n = 0;
  for (const t of part) {
    for (const p of [t.a, t.b, t.c]) { cx += p[0]; cy += p[1]; cz += p[2]; n += 1; }
  }
  cx /= n; cy /= n; cz /= n;
  for (const t of part) {
    let [a, b, c] = [t.a, t.b, t.c];
    const nrm = cross3(sub3(b, a), sub3(c, a));
    const mid = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
    if (dot3(nrm, [mid[0] - cx, mid[1] - cy, mid[2] - cz]) < 0) {
      const tmp = b; b = c; c = tmp;
    }
    const n2 = cross3(sub3(b, a), sub3(c, a));
    const len = Math.hypot(n2[0], n2[1], n2[2]) || 1;
    const f = 0.55 + 0.45 * Math.max(0, dot3([n2[0] / len, n2[1] / len, n2[2] / len], LIGHT));
    const col = shadeHex(t.color, f);
    for (const p of [a, b, c]) {
      positions.push(p[0], p[1], p[2]);
      colors.push(col[0], col[1], col[2]);
    }
  }
}

function rotXYZ(p, rx, ry, rz) {
  let [x, y, z] = p;
  if (rx) {
    const c = Math.cos(rx);
    const s = Math.sin(rx);
    [y, z] = [c * y - s * z, s * y + c * z];
  }
  if (ry) {
    const c = Math.cos(ry);
    const s = Math.sin(ry);
    [x, z] = [c * x + s * z, -s * x + c * z];
  }
  if (rz) {
    const c = Math.cos(rz);
    const s = Math.sin(rz);
    [x, y] = [c * x - s * y, s * x + c * y];
  }
  return [x, y, z];
}

/** A box, optionally rotated (rx/ry/rz in radians) about its centre. */
function addBox(positions, colors, cx, cy, cz, w, h, d, color, rx = 0, ry = 0, rz = 0) {
  const hw = w / 2;
  const hh = h / 2;
  const hd = d / 2;
  const corners = [
    [-hw, -hh, -hd], [hw, -hh, -hd], [hw, hh, -hd], [-hw, hh, -hd],
    [-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd],
  ].map((p) => {
    const q = rotXYZ(p, rx, ry, rz);
    return [q[0] + cx, q[1] + cy, q[2] + cz];
  });
  const [a, b, c, d2, e, f, g, h2] = corners;
  const part = newPart();
  quad(part, a, b, c, d2, color);
  quad(part, e, f, g, h2, color);
  quad(part, a, e, h2, d2, color);
  quad(part, b, f, g, c, color);
  quad(part, d2, c, g, h2, color);
  quad(part, a, b, f, e, color);
  bakePart(part, positions, colors);
}

/** A cylinder along one axis, with caps. */
function addCyl(positions, colors, axis, cx, cy, cz, r, len, sides, color) {
  const ring = (t) => {
    const pts = [];
    for (let i = 0; i < sides; i += 1) {
      const a = (i / sides) * Math.PI * 2;
      const u = Math.cos(a) * r;
      const v = Math.sin(a) * r;
      if (axis === 'x') pts.push([cx + (t - 0.5) * len, cy + u, cz + v]);
      else if (axis === 'y') pts.push([cx + u, cy + (t - 0.5) * len, cz + v]);
      else pts.push([cx + u, cy + v, cz + (t - 0.5) * len]);
    }
    return pts;
  };
  const part = newPart();
  const r0 = ring(0);
  const r1 = ring(1);
  for (let i = 0; i < sides; i += 1) {
    const j = (i + 1) % sides;
    quad(part, r0[i], r1[i], r1[j], r0[j], color);
  }
  const c0 = axis === 'x' ? [cx - len / 2, cy, cz] : axis === 'y' ? [cx, cy - len / 2, cz] : [cx, cy, cz - len / 2];
  const c1 = axis === 'x' ? [cx + len / 2, cy, cz] : axis === 'y' ? [cx, cy + len / 2, cz] : [cx, cy, cz + len / 2];
  for (let i = 0; i < sides; i += 1) {
    const j = (i + 1) % sides;
    tri(part, c0, r0[j], r0[i], color);
    tri(part, c1, r1[i], r1[j], color);
  }
  bakePart(part, positions, colors);
}

/** A tapered cylinder along Y (a ghost's sheet): different top/bottom radii. */
function addTaperedCyl(positions, colors, cx, cy, cz, rTop, rBottom, len, sides, color) {
  const ring = (t, r) => {
    const pts = [];
    for (let i = 0; i < sides; i += 1) {
      const a = (i / sides) * Math.PI * 2;
      pts.push([cx + Math.cos(a) * r, cy + (t - 0.5) * len, cz + Math.sin(a) * r]);
    }
    return pts;
  };
  const part = newPart();
  const r0 = ring(0, rBottom);
  const r1 = ring(1, rTop);
  for (let i = 0; i < sides; i += 1) {
    const j = (i + 1) % sides;
    quad(part, r0[i], r1[i], r1[j], r0[j], color);
  }
  const c0 = [cx, cy - len / 2, cz];
  const c1 = [cx, cy + len / 2, cz];
  for (let i = 0; i < sides; i += 1) {
    const j = (i + 1) % sides;
    tri(part, c0, r0[j], r0[i], color);
    tri(part, c1, r1[i], r1[j], color);
  }
  bakePart(part, positions, colors);
}

/** A low-poly sphere, optionally squashed per axis. */
function addSphere(positions, colors, cx, cy, cz, r, color, sx = 1, sy = 1, sz = 1, lat = 5, lon = 8) {
  const pt = (i, j) => {
    const th = (i / lat) * Math.PI;
    const ph = (j / lon) * Math.PI * 2;
    return [
      cx + r * sx * Math.sin(th) * Math.cos(ph),
      cy + r * sy * Math.cos(th),
      cz + r * sz * Math.sin(th) * Math.sin(ph),
    ];
  };
  const part = newPart();
  for (let i = 0; i < lat; i += 1) {
    for (let j = 0; j < lon; j += 1) {
      const a = pt(i, j);
      const b = pt(i + 1, j);
      const c = pt(i + 1, j + 1);
      const d = pt(i, j + 1);
      if (i === 0) tri(part, a, b, c, color);
      else if (i === lat - 1) tri(part, a, b, d, color);
      else quad(part, a, b, c, d, color);
    }
  }
  bakePart(part, positions, colors);
}

/** A cone pointing up (+y): base ring at (cx, cy, cz), apex h above it. */
function addCone(positions, colors, cx, cy, cz, r, h, color, sides = 8) {
  const part = newPart();
  const apex = [cx, cy + h, cz];
  const ring = [];
  for (let i = 0; i < sides; i += 1) {
    const a = (i / sides) * Math.PI * 2;
    ring.push([cx + Math.cos(a) * r, cy, cz + Math.sin(a) * r]);
  }
  for (let i = 0; i < sides; i += 1) {
    const j = (i + 1) % sides;
    tri(part, apex, ring[j], ring[i], color);
    tri(part, [cx, cy, cz], ring[i], ring[j], color);
  }
  bakePart(part, positions, colors);
}

/** A hexagonal tube between two points (arms, tails, whiskers). */
function addTube(positions, colors, p1, p2, r, color, sides = 6) {
  const axis = sub3(p2, p1);
  const alen = Math.hypot(axis[0], axis[1], axis[2]) || 1;
  const ax = [axis[0] / alen, axis[1] / alen, axis[2] / alen];
  const tmp = Math.abs(ax[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const u = cross3(ax, tmp);
  const ul = Math.hypot(u[0], u[1], u[2]) || 1;
  const uu = [u[0] / ul, u[1] / ul, u[2] / ul];
  const vv = cross3(ax, uu);
  const ring = (p) => {
    const pts = [];
    for (let i = 0; i < sides; i += 1) {
      const a = (i / sides) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      pts.push([
        p[0] + (uu[0] * ca + vv[0] * sa) * r,
        p[1] + (uu[1] * ca + vv[1] * sa) * r,
        p[2] + (uu[2] * ca + vv[2] * sa) * r,
      ]);
    }
    return pts;
  };
  const part = newPart();
  const r0 = ring(p1);
  const r1 = ring(p2);
  for (let i = 0; i < sides; i += 1) {
    const j = (i + 1) % sides;
    quad(part, r0[i], r1[i], r1[j], r0[j], color);
  }
  bakePart(part, positions, colors);
}

// Seven-segment digits, as thin boxes on a plane facing the camera (-z),
// for the number plate on the back of the kart.
const DIGIT_SEGMENTS = { 0: 'abcdef', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 7: 'abc' };

function addDigit(positions, colors, x, y, z, size, color, value) {
  const w = size * 0.62;
  const t = size * 0.11;
  const seg = (name) => {
    if (name === 'a') addBox(positions, colors, x, y + size / 2 - t / 2, z, w, t, 8, color);
    else if (name === 'g') addBox(positions, colors, x, y, z, w, t, 8, color);
    else if (name === 'd') addBox(positions, colors, x, y - size / 2 + t / 2, z, w, t, 8, color);
    else if (name === 'f') addBox(positions, colors, x - w / 2 + t / 2, y + size / 4, z, t, size / 2 - t, 8, color);
    else if (name === 'b') addBox(positions, colors, x + w / 2 - t / 2, y + size / 4, z, t, size / 2 - t, 8, color);
    else if (name === 'e') addBox(positions, colors, x - w / 2 + t / 2, y - size / 4, z, t, size / 2 - t, 8, color);
    else if (name === 'c') addBox(positions, colors, x + w / 2 - t / 2, y - size / 4, z, t, size / 2 - t, 8, color);
  };
  for (const s of DIGIT_SEGMENTS[value] ?? 'abcdef') seg(s);
}

// ---------------------------------------------------------------------------
// The kart model. Origin at ground level under the kart's centre; +z is
// forward (away from the camera), so the driver is seen from behind.
// A kart is about 900 wide, 820 tall to the top of the helmet and ears,
// and 1050 long, nose to rear wing. Dimensions are in the same world
// units as the road (the road is 2200 wide).
// ---------------------------------------------------------------------------

function addKartBody(positions, colors, car) {
  const K = car.kart;
  // Wheels: real cylinders, not flat circles, with a hub.
  for (const [wx, wz] of [[-330, 360], [330, 360], [-330, -360], [330, -360]]) {
    addCyl(positions, colors, 'x', wx, 85, wz, 85, 80, 10, '#1f2937');
    addCyl(positions, colors, 'x', wx, 85, wz, 42, 84, 8, '#9ca3af');
  }
  // Chassis, nose, side pods. The chassis is narrower than the wheel
  // track (520 vs wheels at ±330), so the wheels stand clear of the body
  // instead of the whole kart reading as one flat slab; a dark skirt
  // under the chassis gives the body a visible lower edge.
  addBox(positions, colors, 0, 150, 0, 520, 100, 980, K);
  addBox(positions, colors, 0, 95, 0, 500, 30, 900, '#1f2937');
  addBox(positions, colors, 0, 130, 430, 420, 70, 220, K, -0.28);
  addBox(positions, colors, -295, 140, 0, 80, 70, 520, K);
  addBox(positions, colors, 295, 140, 0, 80, 70, 520, K);
  // Seat and its back. Both are deliberately small and low: the seat is
  // 280 wide (narrower than the 360-wide torso) and its back only reaches
  // y 340, so from the chase camera the driver's orange torso is the back
  // you see — not a big dark slab. The first 3D version had a 380-wide
  // seat box and a 300-wide back reaching y 400, which merged into one
  // dark rectangle that hid the arms, gloves and steering wheel.
  addBox(positions, colors, 0, 280, -170, 280, 120, 100, '#374151');
  addBox(positions, colors, 0, 300, -235, 240, 80, 50, '#374151', 0.22);
  // Rear wing on two short struts, with a stripe in the kart colour.
  // The wing is a small spoiler, not a billboard: half the width it used
  // to be (420 vs 820) and mounted low, at y 265 — well below the
  // driver's shoulders (torso top ~490) — so from the chase camera it
  // sits under the seat back and above the number plate, and never hides
  // the torso, arms, gloves or steering wheel. The old 820-wide wing was
  // closer to the camera than the driver, so it projected wider than the
  // whole kart and read as one flat orange slab across the screen.
  addBox(positions, colors, -150, 220, -430, 30, 80, 30, '#1f2937');
  addBox(positions, colors, 150, 220, -430, 30, 80, 30, '#1f2937');
  addBox(positions, colors, 0, 265, -440, 420, 26, 90, '#1f2937');
  addBox(positions, colors, 0, 279, -440, 420, 10, 90, K);
  // Twin exhausts.
  addCyl(positions, colors, 'z', -120, 130, -470, 28, 90, 8, '#d1d5db');
  addCyl(positions, colors, 'z', 120, 130, -470, 28, 90, 8, '#d1d5db');
  addCyl(positions, colors, 'z', -120, 130, -472, 15, 94, 8, '#374151');
  addCyl(positions, colors, 'z', 120, 130, -472, 15, 94, 8, '#374151');
  // Number plate on the back, with the kart's number in seven segments.
  addBox(positions, colors, 0, 165, -492, 220, 150, 12, '#ffffff');
  addDigit(positions, colors, 0, 165, -500, 110, '#1f2937', car.number);
}

function addDriver(positions, colors, car) {
  const C = car.color;
  const K = car.kart;
  // Torso and a chest stripe in the kart colour. The driver sits 40
  // higher than the first 3D version, so the full upper body — helmet,
  // shoulders, arms, gloves on the wheel — shows above the kart body
  // from the chase camera instead of hiding behind the seat and wing.
  addBox(positions, colors, 0, 380, -30, 360, 220, 200, C);
  addBox(positions, colors, 0, 380, -135, 360, 42, 12, K);
  // Arms reaching forward to the steering wheel; gloves on the wheel.
  // From the chase camera the steering wheel itself is hidden behind the
  // driver's own body, so the arms have to read on their own: they start
  // at the shoulders and angle OUTWARD, past the torso's edge (±180), to
  // big white gloves at ±215 — visible as white blobs flanking the torso
  // instead of vanishing into it. The first 3D version ran the arms
  // straight to ±100, inside the torso silhouette, where they were
  // invisible against the same-coloured chest.
  const armColor = car.species === 'ghost' ? '#f3e8ff' : C;
  if (car.species === 'robot') {
    for (const side of [-1, 1]) {
      const elbow = [side * 185, 425, 90];
      addTube(positions, colors, [side * 160, 440, -40], elbow, 26, '#94a3b8');
      addSphere(positions, colors, elbow[0], elbow[1], elbow[2], 32, '#9ca3af');
      addTube(positions, colors, elbow, [side * 215, 405, 200], 26, '#94a3b8');
    }
  } else {
    for (const side of [-1, 1]) {
      addTube(positions, colors, [side * 160, 440, -40], [side * 215, 405, 200], 28, armColor);
    }
  }
  for (const side of [-1, 1]) {
    addSphere(positions, colors, side * 215, 405, 200, 44, '#ffffff');
  }
  // Steering wheel: a solid disc with a hub, held in the gloves. Mostly
  // hidden behind the driver from the chase camera, as in a real kart —
  // the gloves above are what show the driver is steering.
  addCyl(positions, colors, 'z', 0, 410, 265, 105, 16, 12, '#1f2937');
  addSphere(positions, colors, 0, 410, 258, 26, '#374151');
}

function addFoxCatHead(positions, colors, car) {
  const C = car.color;
  const K = car.kart;
  const isFox = car.species === 'fox';
  // Round head.
  addSphere(positions, colors, 0, 600, -20, 115, C);
  // Pointy ears poking through the helmet, with a pink inner ear on the
  // back face (the side the camera sees).
  const earR = isFox ? 55 : 50;
  const earH = isFox ? 140 : 100;
  const innerColor = isFox ? '#fda4af' : '#f472b6';
  for (const side of [-1, 1]) {
    addCone(positions, colors, side * 70, 680, -20, earR, earH, C);
    addCone(positions, colors, side * 70, 688, -34, earR * 0.5, earH * 0.6, innerColor);
  }
  // White helmet dome over the back and top of the head, with a stripe.
  addSphere(positions, colors, 0, 615, -45, 118, '#ffffff', 1, 0.78, 1);
  addBox(positions, colors, 0, 708, -45, 44, 12, 220, K);
  if (isFox) {
    // Bushy tail over the back of the kart, white tip. The spheres
    // overlap heavily so the tail reads as one continuous bush, not
    // separate balls floating beside the kart.
    addSphere(positions, colors, 310, 200, -320, 70, C);
    addSphere(positions, colors, 330, 290, -335, 62, C);
    addSphere(positions, colors, 330, 380, -340, 52, C);
    addSphere(positions, colors, 315, 450, -330, 32, '#ffffff');
  } else {
    // Bow on the helmet and whiskers sticking out sideways.
    addBox(positions, colors, 72, 708, -35, 70, 45, 25, '#dc2626', 0, 0, 0.5);
    addBox(positions, colors, 138, 708, -35, 70, 45, 25, '#dc2626', 0, 0, -0.5);
    addSphere(positions, colors, 105, 708, -35, 18, '#b91c1c');
    for (const side of [-1, 1]) {
      addTube(positions, colors, [side * 105, 585, -5], [side * 195, 600, 5], 4, '#1f2937');
      addTube(positions, colors, [side * 105, 615, -5], [side * 190, 628, 5], 4, '#1f2937');
    }
    // Tail curling up the back of the kart.
    addTube(positions, colors, [-300, 180, -300], [-385, 320, -330], 24, C);
    addTube(positions, colors, [-385, 320, -330], [-365, 455, -320], 24, C);
    addSphere(positions, colors, -365, 460, -320, 26, '#ffffff');
  }
}

function addRobotHead(positions, colors, car) {
  // Boxy metal head, antenna with a light, a cyan visor on the back, and
  // panel lines and rivets. The helmet is the head itself.
  addBox(positions, colors, 0, 600, -20, 230, 230, 230, '#cbd5e1');
  addCyl(positions, colors, 'y', 0, 775, -20, 10, 110, 8, '#94a3b8');
  addSphere(positions, colors, 0, 840, -20, 22, '#f59e0b');
  addBox(positions, colors, 0, 620, -140, 170, 40, 10, '#22d3ee');
  addBox(positions, colors, 0, 520, -138, 200, 8, 6, '#64748b');
  addBox(positions, colors, 0, 680, -138, 8, 70, 6, '#64748b');
  for (const [rx, ry] of [[-95, 520], [95, 520], [-95, 695], [95, 695]]) {
    addSphere(positions, colors, rx, ry, -138, 10, '#475569');
  }
  // Shoulder plates.
  addBox(positions, colors, -215, 460, -30, 100, 90, 120, '#94a3b8');
  addBox(positions, colors, 215, 460, -30, 100, 90, 120, '#94a3b8');
}

function addGhostHead(positions, colors, car) {
  const K = car.kart;
  // A wavy sheet body, wider at the hem, with a scalloped hem of bumps.
  addTaperedCyl(positions, colors, 0, 510, -20, 105, 150, 280, 12, '#f3e8ff');
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    addSphere(positions, colors, Math.cos(a) * 140, 375, -20 + Math.sin(a) * 140, 26, '#f3e8ff');
  }
  // Eyes and blush on the back of the sheet, a small helmet on top.
  addSphere(positions, colors, -42, 600, -122, 20, '#1f2937');
  addSphere(positions, colors, 42, 600, -122, 20, '#1f2937');
  addSphere(positions, colors, -78, 560, -118, 14, '#f9a8d4');
  addSphere(positions, colors, 78, 560, -118, 14, '#f9a8d4');
  addSphere(positions, colors, 55, 680, -30, 70, '#ffffff', 1, 0.65, 1);
  addBox(positions, colors, 55, 722, -30, 30, 8, 120, K);
}

/** Build one driver + kart as a single flat-shaded triangle mesh. */
export function buildKartMesh(car) {
  const positions = [];
  const colors = [];
  addKartBody(positions, colors, car);
  addDriver(positions, colors, car);
  if (car.species === 'fox' || car.species === 'cat') addFoxCatHead(positions, colors, car);
  else if (car.species === 'robot') addRobotHead(positions, colors, car);
  else addGhostHead(positions, colors, car);
  return {
    positions: new Float32Array(positions),
    colors: new Float32Array(colors),
    count: positions.length / 3,
  };
}

const meshCache = new Map();

export function kartMeshFor(car) {
  const key = `${car.species}|${car.kart}|${car.color}|${car.number}`;
  let mesh = meshCache.get(key);
  if (!mesh) {
    mesh = buildKartMesh(car);
    meshCache.set(key, mesh);
  }
  return mesh;
}

/**
 * The title screen: all four karts on the start straight, in a row, so
 * the player can see every 3D character at once. The camera is centred
 * on the road at the grid, so the karts sit on the road.
 */
export function titlePlacements(camera) {
  const chars = [PLAYER_CHAR, ...RIVALS];
  const offs = [-0.30, -0.10, 0.10, 0.30];
  return chars.map((c, i) => ({
    car: c,
    x: camera.x + offs[i] * ROAD_WIDTH,
    y: 0,
    z: camera.z + 2200,
    scale: 1,
    roll: 0,
    yaw: 0,
  }));
}

/**
 * The player kart does not sit at PLAYER_Z (882): a kart is 1050 long,
 * and at 882 the parts that stick out towards the camera — rear wing,
 * number plate, exhausts, rear wheels — are only ~390 away, so the
 * perspective blows them up off the bottom of the screen and the kart
 * reads as a flat slab. At 1700, scale 1.3, the whole kart fits with
 * margin (fox ears top ~357, plate bottom ~626 on the 720-tall frame),
 * the rear wing no longer crowds the bottom edge, and the driver — raised
 * 40 so the full upper body shows — is the biggest thing in frame.
 */
export const PLAYER_KART_Z = 1700;
export const PLAYER_KART_SCALE = 1.3;

// ---------------------------------------------------------------------------
// The WebGL layer. One tiny shader pair: vertex colours with a baked
// flat-shade value, and an alpha attribute (1 for a kart, 0.28 for its
// soft shadow). Backface culling is off on purpose — the mesh builder
// flips triangles by primitive centroid, and depth testing is what keeps
// the karts solid, so winding can never turn a face inside out.
// ---------------------------------------------------------------------------

const VERT_SHADER = `
attribute vec3 aPos;
attribute vec3 aColor;
attribute float aAlpha;
uniform mat4 uMVP;
varying vec3 vColor;
varying float vAlpha;
void main() {
  gl_Position = uMVP * vec4(aPos, 1.0);
  vColor = aColor;
  vAlpha = aAlpha;
}
`;

const FRAG_SHADER = `
precision mediump float;
varying vec3 vColor;
varying float vAlpha;
void main() {
  gl_FragColor = vec4(vColor, vAlpha);
}
`;

let glState = null;

function compileShader(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

function getGLState() {
  if (typeof document === 'undefined') return null;
  const canvas = document.getElementById('gl');
  if (!canvas) return null;
  if (glState && glState.canvas === canvas) return glState;
  const gl = canvas.getContext('webgl', { alpha: true, antialias: true, depth: true, stencil: false })
    || canvas.getContext('experimental-webgl', { alpha: true, antialias: true });
  if (!gl) {
    // So the headless tests can tell a missing context from a missing canvas.
    if (typeof window !== 'undefined') window.__gl3d = { ok: false, reason: 'no-context' };
    return null;
  }
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SHADER);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SHADER);
  if (!vs || !fs) return null;
  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  glState = {
    gl,
    canvas,
    program,
    aPos: gl.getAttribLocation(program, 'aPos'),
    aColor: gl.getAttribLocation(program, 'aColor'),
    aAlpha: gl.getAttribLocation(program, 'aAlpha'),
    uMVP: gl.getUniformLocation(program, 'uMVP'),
    meshes: new Map(),
    shadow: null,
  };
  return glState;
}

/** True when a WebGL context can be created; render.js uses it to fall back to the 2D sprites. */
export function glAvailable() {
  return getGLState() !== null;
}

function getGLMesh(st, car) {
  const key = `${car.species}|${car.kart}|${car.color}|${car.number}`;
  let mesh = st.meshes.get(key);
  if (mesh) return mesh;
  const data = kartMeshFor(car);
  const { gl } = st;
  const posBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
  gl.bufferData(gl.ARRAY_BUFFER, data.positions, gl.STATIC_DRAW);
  const colBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, colBuf);
  gl.bufferData(gl.ARRAY_BUFFER, data.colors, gl.STATIC_DRAW);
  const alpha = new Float32Array(data.count);
  alpha.fill(1);
  const alphaBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, alphaBuf);
  gl.bufferData(gl.ARRAY_BUFFER, alpha, gl.STATIC_DRAW);
  mesh = { posBuf, colBuf, alphaBuf, count: data.count };
  st.meshes.set(key, mesh);
  return mesh;
}

function getGLShadow(st) {
  if (st.shadow) return st.shadow;
  const { gl } = st;
  // A flat quad under the kart, sized to the kart's footprint.
  const pos = new Float32Array([
    -340, 0, -380, 340, 0, -380, 340, 0, 380,
    -340, 0, -380, 340, 0, 380, -340, 0, 380,
  ]);
  const col = new Float32Array(18);
  const alpha = new Float32Array(6);
  alpha.fill(0.28);
  const posBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
  gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
  const colBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, colBuf);
  gl.bufferData(gl.ARRAY_BUFFER, col, gl.STATIC_DRAW);
  const alphaBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, alphaBuf);
  gl.bufferData(gl.ARRAY_BUFFER, alpha, gl.STATIC_DRAW);
  st.shadow = { posBuf, colBuf, alphaBuf, count: 6 };
  return st.shadow;
}

function bindMesh(st, mesh) {
  const { gl } = st;
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh.posBuf);
  gl.enableVertexAttribArray(st.aPos);
  gl.vertexAttribPointer(st.aPos, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh.colBuf);
  gl.enableVertexAttribArray(st.aColor);
  gl.vertexAttribPointer(st.aColor, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh.alphaBuf);
  gl.enableVertexAttribArray(st.aAlpha);
  gl.vertexAttribPointer(st.aAlpha, 1, gl.FLOAT, false, 0, 0);
}

/**
 * Draw the 3D karts for this frame. `camera` is {x, y, z}; each kart is
 * {car, x, y, z, scale, roll, yaw}. An empty list just clears the layer,
 * so stale karts never linger on the finish screen. Returns false when
 * WebGL is unavailable (render.js then draws the 2D sprites instead).
 */
export function drawKartsGL(camera, karts) {
  const st = getGLState();
  if (!st) return false;
  const { gl, canvas } = st;
  const c2 = document.getElementById('game');
  if (c2 && (canvas.width !== c2.width || canvas.height !== c2.height)) {
    canvas.width = c2.width;
    canvas.height = c2.height;
  }
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  if (typeof window !== 'undefined') {
    window.__gl3d = { ok: true, karts: karts.length, meshes: st.meshes.size };
  }
  if (!karts.length) return true;
  const pv = projectionMatrix(camera);
  gl.useProgram(st.program);
  gl.enable(gl.DEPTH_TEST);
  gl.disable(gl.CULL_FACE);
  // Soft shadows first, blended, without writing depth, so the karts
  // draw cleanly over them.
  const shadow = getGLShadow(st);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.depthMask(false);
  bindMesh(st, shadow);
  for (const k of karts) {
    const m = matMul(pv, matMul(matTranslate(k.x, k.y + 3, k.z), matScale(k.scale)));
    gl.uniformMatrix4fv(st.uMVP, false, m);
    gl.drawArrays(gl.TRIANGLES, 0, shadow.count);
  }
  gl.depthMask(true);
  gl.disable(gl.BLEND);
  // The karts themselves, far to near is not needed: the depth test sorts.
  for (const k of karts) {
    const mesh = getGLMesh(st, k.car);
    bindMesh(st, mesh);
    const m = matMul(pv, modelMatrix(k.x, k.y, k.z, k.scale, k.roll, k.yaw));
    gl.uniformMatrix4fv(st.uMVP, false, m);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
  }
  return true;
}

// Re-exported so render.js can place the player kart at the same spot the
// 2D renderer used: just behind the camera, at the bottom centre.
export { PLAYER_Z };
