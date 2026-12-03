// Everything on screen: a bright pseudo-3D kart racer. The road is drawn the
// classic segment way — each segment projected from world space with
// perspective, near to far with hill clipping, grass and kerbs on both sides —
// then the sprites (trees, balloons, item boxes, karts) far to near, the
// player's kart fixed at the bottom, and the HUD and screens on top.
// The playfield is a fixed 1280x720 logical area.
import {
  CAMERA_DEPTH, CAMERA_HEIGHT, DRAW_DISTANCE, FIELD, FONT, LAPS, MAX_SPEED,
  PALETTE, PLAYER_Z, ROAD_WIDTH, SEGMENT_LENGTH,
} from './config.js';
import { MINIMAP, TRACK, findSegment, fogFactor, minimapPoint, project } from './track.js';
import { drawKartsGL, glAvailable, PLAYER_KART_SCALE, PLAYER_KART_Z, projectPoint, titlePlacements } from './gl3d.js';
import { formatTime, playerPlace, SCREEN_COUNTDOWN, SCREEN_FINISH, SCREEN_PAUSE, SCREEN_PLAY, SCREEN_TITLE } from './world.js';
import { mulberry32 } from './world.js';

const CLOUDS = (() => {
  const rng = mulberry32(99);
  const clouds = [];
  for (let i = 0; i < 7; i += 1) clouds.push({ x: rng() * 1400, y: 30 + rng() * 120, s: 0.7 + rng() * 0.9 });
  return clouds;
})();

const MINIMAP_BOUNDS = (() => {
  let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
  for (const [x, y] of MINIMAP) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  return { minX, maxX, minY, maxY };
})();

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function polygon(ctx, x1, y1, x2, y2, x3, y3, x4, y4, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x3, y3);
  ctx.lineTo(x4, y4);
  ctx.closePath();
  ctx.fill();
}

function lerp(a, b, t) { return a + (b - a) * t; }

function drawSky(ctx, world) {
  const g = ctx.createLinearGradient(0, 0, 0, 460);
  g.addColorStop(0, PALETTE.skyTop);
  g.addColorStop(0.6, PALETTE.skyMid);
  g.addColorStop(1, PALETTE.skyBottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, FIELD.width, FIELD.height);
  // Sun, top right, with a soft glow.
  const sun = ctx.createRadialGradient(1080, 86, 8, 1080, 86, 90);
  sun.addColorStop(0, 'rgba(255, 243, 163, 0.95)');
  sun.addColorStop(0.35, 'rgba(255, 243, 163, 0.55)');
  sun.addColorStop(1, 'rgba(255, 243, 163, 0)');
  ctx.fillStyle = sun;
  ctx.fillRect(980, -14, 200, 200);
  ctx.fillStyle = PALETTE.sun;
  ctx.beginPath();
  ctx.arc(1080, 86, 34, 0, Math.PI * 2);
  ctx.fill();
  // Clouds drift slowly as the race goes on.
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  for (const c of CLOUDS) {
    const cx = ((c.x + world.time * 6) % 1500) - 110;
    ctx.beginPath();
    ctx.ellipse(cx, c.y, 52 * c.s, 18 * c.s, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 34 * c.s, c.y + 6 * c.s, 36 * c.s, 14 * c.s, 0, 0, Math.PI * 2);
    ctx.ellipse(cx - 36 * c.s, c.y + 7 * c.s, 30 * c.s, 12 * c.s, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Distant green hills, parallaxed by how far along the track the player is.
  // They fill only down to the horizon band: the road's grass covers below.
  const phase = findSegment(world.player.z).index * 0.9;
  for (const [base, amp, color] of [[330, 26, PALETTE.hillFar], [352, 20, PALETTE.hillNear]]) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, 400);
    for (let x = 0; x <= FIELD.width; x += 16) {
      ctx.lineTo(x, base + Math.sin((x + phase * 6) * 0.008) * amp + Math.sin((x + phase * 3) * 0.02) * 8);
    }
    ctx.lineTo(FIELD.width, 400);
    ctx.closePath();
    ctx.fill();
  }
}

// --- Sprites: every roadside object and kart is drawn with canvas paths,
// scaled by the segment's perspective scale. `u` is pixels per world unit. ---

// A kart drawn from directly behind, at ground level: rear wheels, exhaust
// pipes, a chunky body with a seat and a rear wing, and a driver with a
// helmet, shoulders, arms and gloved hands on a steering wheel. Each species
// has a strong silhouette (fox ears and bushy tail, robot antenna and square
// head, cat ears whiskers and bow, ghost sheet and wavy hem) so it still
// reads when a rival is a small sprite far ahead: bold outlines, solid
// shapes, no thin detail. `w` is the kart's screen width.
function drawKart(ctx, x, yBottom, w, car, braking) {
  const h = w * 0.62;
  const u = w / 900; // kart is ~900 world units wide
  const OUTLINE = '#20242e';
  const lw = Math.max(1.2, w * 0.016);
  const suit = car.suit ?? car.color;
  ctx.save();
  ctx.translate(x, yBottom);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const disc = (cx, cy, r, fill, stroke) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.lineWidth = lw; ctx.strokeStyle = stroke; ctx.stroke(); }
  };
  const rrect = (rx, ry, rw, rh, r, fill, stroke) => {
    roundRect(ctx, rx, ry, rw, rh, r);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.lineWidth = lw; ctx.strokeStyle = stroke; ctx.stroke(); }
  };
  const tri = (x1, y1, x2, y2, x3, y3, fill, stroke) => {
    ctx.beginPath();
    ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.lineWidth = lw; ctx.strokeStyle = stroke; ctx.stroke(); }
  };

  // Shadow.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.beginPath();
  ctx.ellipse(0, -h * 0.03, w * 0.46, h * 0.09, 0, 0, Math.PI * 2);
  ctx.fill();

  // --- Tails: species silhouette behind the kart body. ---
  if (car.species === 'fox') {
    // Bushy fox tail curling up the right side, white tip.
    ctx.save();
    ctx.translate(w * 0.34, -h * 0.16);
    ctx.rotate(-0.5);
    ctx.fillStyle = car.color;
    ctx.strokeStyle = OUTLINE; ctx.lineWidth = lw;
    ctx.beginPath(); ctx.ellipse(0, -h * 0.1, w * 0.075, h * 0.16, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.ellipse(0, -h * 0.22, w * 0.06, h * 0.07, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  } else if (car.species === 'cat') {
    // Thin cat tail curling up the left side, white tip.
    ctx.strokeStyle = car.color; ctx.lineWidth = w * 0.045;
    ctx.beginPath();
    ctx.moveTo(-w * 0.3, -h * 0.08);
    ctx.quadraticCurveTo(-w * 0.48, -h * 0.2, -w * 0.44, -h * 0.44);
    ctx.stroke();
    disc(-w * 0.44, -h * 0.46, w * 0.028, '#fff', null);
  }

  // --- Rear wheels with hubcaps. ---
  for (const s of [-1, 1]) {
    rrect(s * w * 0.47 - w * 0.07, -h * 0.36, w * 0.14, h * 0.32, w * 0.03, '#1f2937', OUTLINE);
    disc(s * w * 0.4, -h * 0.2, w * 0.035, '#9ca3af', OUTLINE);
    disc(s * w * 0.4, -h * 0.2, w * 0.014, '#374151', null);
  }

  // --- Exhaust pipes, chrome, sticking out the back. ---
  for (const s of [-1, 1]) {
    rrect(s * w * 0.16 - w * 0.035, -h * 0.14, w * 0.07, h * 0.12, w * 0.02, '#d1d5db', OUTLINE);
    disc(s * w * 0.16, -h * 0.045, w * 0.022, '#374151', null);
  }

  // --- Kart body: chunky chassis, side pods, nose stripe. ---
  ctx.fillStyle = car.kart;
  ctx.strokeStyle = OUTLINE; ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(-w * 0.34, -h * 0.3);
  ctx.lineTo(w * 0.34, -h * 0.3);
  ctx.lineTo(w * 0.44, -h * 0.04);
  ctx.lineTo(-w * 0.44, -h * 0.04);
  ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
  ctx.fillRect(-w * 0.44, -h * 0.12, w * 0.06, h * 0.08);
  ctx.fillRect(w * 0.38, -h * 0.12, w * 0.06, h * 0.08);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
  ctx.fillRect(-w * 0.045, -h * 0.3, w * 0.09, h * 0.22);

  // --- Seat back, framing the driver. ---
  rrect(-w * 0.23, -h * 0.62, w * 0.46, h * 0.34, w * 0.05, '#374151', OUTLINE);

  // --- Rear wing on struts, behind the driver: the bar is wider than the
  // head, so its tips stick out past the helmet on both sides. ---
  ctx.fillStyle = '#1f2937';
  ctx.fillRect(-w * 0.3, -h * 0.68, w * 0.045, h * 0.14);
  ctx.fillRect(w * 0.255, -h * 0.68, w * 0.045, h * 0.14);
  rrect(-w * 0.39, -h * 0.76, w * 0.78, h * 0.09, w * 0.02, '#1f2937', OUTLINE);
  ctx.fillStyle = car.kart;
  ctx.fillRect(-w * 0.39, -h * 0.74, w * 0.78, h * 0.03);
  rrect(-w * 0.41, -h * 0.78, w * 0.04, h * 0.13, w * 0.01, car.kart, OUTLINE);
  rrect(w * 0.37, -h * 0.78, w * 0.04, h * 0.13, w * 0.01, car.kart, OUTLINE);

  // --- Driver torso: shoulders in the racing suit, chest stripe, collar. ---
  rrect(-w * 0.21, -h * 0.6, w * 0.42, h * 0.28, w * 0.06, suit, OUTLINE);
  ctx.fillStyle = car.kart;
  ctx.fillRect(-w * 0.21, -h * 0.48, w * 0.42, h * 0.05);
  rrect(-w * 0.07, -h * 0.62, w * 0.14, h * 0.06, w * 0.02, '#1f2937', null);

  // --- Arms reaching forward to the steering wheel, gloved hands. ---
  const gripL = { x: -w * 0.095, y: -h * 0.44 };
  const gripR = { x: w * 0.095, y: -h * 0.44 };
  const arm = (sx, sy, gx, gy) => {
    ctx.strokeStyle = OUTLINE; ctx.lineWidth = w * 0.062;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(gx, gy); ctx.stroke();
    ctx.strokeStyle = suit; ctx.lineWidth = w * 0.042;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(gx, gy); ctx.stroke();
  };
  if (car.species === 'robot') {
    // Segmented metal arms: upper arm, elbow joint, forearm.
    for (const [sx, gx] of [[-w * 0.17, gripL.x], [w * 0.17, gripR.x]]) {
      const mx = (sx + gx) / 2; const my = (-h * 0.54 + gripL.y) / 2;
      ctx.strokeStyle = '#6b7280'; ctx.lineWidth = w * 0.055;
      ctx.beginPath(); ctx.moveTo(sx, -h * 0.54); ctx.lineTo(mx, my); ctx.lineTo(gx, gripL.y); ctx.stroke();
      disc(mx, my, w * 0.032, '#9ca3af', OUTLINE);
    }
  } else {
    arm(-w * 0.17, -h * 0.54, gripL.x, gripL.y);
    arm(w * 0.17, -h * 0.54, gripR.x, gripR.y);
  }

  // --- Steering wheel: dark ring, spokes, hub. ---
  ctx.strokeStyle = '#1f2937'; ctx.lineWidth = w * 0.028;
  ctx.beginPath(); ctx.arc(0, -h * 0.45, w * 0.1, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = w * 0.02;
  ctx.beginPath();
  ctx.moveTo(0, -h * 0.45); ctx.lineTo(0, -h * 0.45 - w * 0.09);
  ctx.moveTo(0, -h * 0.45); ctx.lineTo(-w * 0.08, -h * 0.45 + w * 0.05);
  ctx.moveTo(0, -h * 0.45); ctx.lineTo(w * 0.08, -h * 0.45 + w * 0.05);
  ctx.stroke();
  disc(0, -h * 0.45, w * 0.028, '#374151', null);
  // Gloves gripping the wheel.
  disc(gripL.x, gripL.y, w * 0.038, '#fff', OUTLINE);
  disc(gripR.x, gripR.y, w * 0.038, '#fff', OUTLINE);

  // --- Head, per species. Head centre (0, -0.70h), radius 0.15w. ---
  const headY = -h * 0.7;
  const headR = w * 0.15;
  const helmetCap = (stripe) => {
    // White helmet dome over the back of the head, with a centre stripe
    // carrying the driver's number.
    ctx.save();
    ctx.beginPath();
    ctx.rect(-headR, headY - headR * 1.05, headR * 2, headR * 0.95);
    ctx.clip();
    disc(0, headY, headR * 0.99, '#fff', null);
    ctx.restore();
    ctx.fillStyle = stripe;
    ctx.fillRect(-w * 0.026, headY - headR * 1.02, w * 0.052, headR * 0.95);
    ctx.fillStyle = '#1f2937';
    ctx.font = `bold ${Math.max(8, w * 0.075)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(car.number), 0, headY - headR * 0.55);
  };

  if (car.species === 'fox' || car.species === 'cat') {
    const isFox = car.species === 'fox';
    const earH = isFox ? headR * 1.05 : headR * 0.8;
    const earW = headR * 0.62;
    // Ears first, so their bases sit under the helmet.
    for (const s of [-1, 1]) {
      tri(s * headR * 0.85, headY - headR * 0.45,
        s * headR * 0.42, headY - headR * 0.6 - earH,
        s * headR * 0.08, headY - headR * 0.6, car.color, OUTLINE);
      tri(s * headR * 0.62, headY - headR * 0.5,
        s * headR * 0.42, headY - headR * 0.55 - earH * 0.62,
        s * headR * 0.18, headY - headR * 0.62, isFox ? '#fda4af' : '#f472b6', null);
    }
    // Head.
    disc(0, headY, headR, car.color, OUTLINE);
    // Cheek tufts and muzzle.
    tri(-headR * 1.02, headY + headR * 0.15, -headR * 0.72, headY + headR * 0.05, -headR * 0.78, headY + headR * 0.5, '#fff', null);
    tri(headR * 1.02, headY + headR * 0.15, headR * 0.72, headY + headR * 0.05, headR * 0.78, headY + headR * 0.5, '#fff', null);
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.ellipse(0, headY + headR * 0.62, headR * 0.5, headR * 0.32, 0, 0, Math.PI * 2); ctx.fill();
    disc(0, headY + headR * 0.52, headR * 0.16, '#1f2937', null);
    // Eyes (the driver glances back at the race behind).
    disc(-headR * 0.36, headY - headR * 0.05, headR * 0.15, '#fff', null);
    disc(headR * 0.36, headY - headR * 0.05, headR * 0.15, '#fff', null);
    disc(-headR * 0.36, headY - headR * 0.02, headR * 0.075, '#1f2937', null);
    disc(headR * 0.36, headY - headR * 0.02, headR * 0.075, '#1f2937', null);
    // Helmet dome over the back of the head, ears poking through.
    helmetCap(car.kart);
    if (car.species === 'cat') {
      // Whiskers sticking out past the head on both sides, and a red bow.
      ctx.strokeStyle = '#1f2937'; ctx.lineWidth = Math.max(1, w * 0.008);
      for (const s of [-1, 1]) {
        for (let i = 0; i < 3; i += 1) {
          ctx.beginPath();
          ctx.moveTo(s * headR * 0.8, headY + headR * (0.1 + i * 0.18));
          ctx.lineTo(s * headR * 1.55, headY + headR * (0.0 + i * 0.18));
          ctx.stroke();
        }
      }
      const bx = headR * 0.55; const by = headY - headR * 1.05;
      tri(bx - headR * 0.42, by - headR * 0.28, bx, by, bx - headR * 0.42, by + headR * 0.28, '#dc2626', OUTLINE);
      tri(bx + headR * 0.42, by - headR * 0.28, bx, by, bx + headR * 0.42, by + headR * 0.28, '#dc2626', OUTLINE);
      disc(bx, by, headR * 0.16, '#b91c1c', OUTLINE);
    }
  } else if (car.species === 'robot') {
    // Square steel head, antenna with a glowing ball, glowing visor slit on
    // the back, panel lines and rivets.
    ctx.strokeStyle = OUTLINE; ctx.lineWidth = lw;
    ctx.beginPath(); ctx.moveTo(0, headY - headR * 1.05); ctx.lineTo(0, headY - headR * 1.55); ctx.stroke();
    disc(0, headY - headR * 1.62, headR * 0.2, '#f59e0b', OUTLINE);
    rrect(-headR * 0.95, headY - headR * 0.95, headR * 1.9, headR * 1.85, headR * 0.25, '#cbd5e1', OUTLINE);
    // Shoulder plates.
    rrect(-w * 0.24, -h * 0.64, w * 0.1, h * 0.1, w * 0.02, '#94a3b8', OUTLINE);
    rrect(w * 0.14, -h * 0.64, w * 0.1, h * 0.1, w * 0.02, '#94a3b8', OUTLINE);
    // Glowing visor slit across the back of the head.
    ctx.fillStyle = '#22d3ee';
    if (true) { ctx.shadowColor = '#22d3ee'; ctx.shadowBlur = 10 * u + 2; }
    rrect(-headR * 0.72, headY - headR * 0.42, headR * 1.44, headR * 0.34, headR * 0.14, '#22d3ee', null);
    ctx.shadowBlur = 0;
    // Panel lines and rivets.
    ctx.strokeStyle = '#64748b'; ctx.lineWidth = Math.max(1, w * 0.008);
    ctx.beginPath(); ctx.moveTo(-headR * 0.95, headY + headR * 0.35); ctx.lineTo(headR * 0.95, headY + headR * 0.35); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, headY - headR * 0.95); ctx.lineTo(0, headY - headR * 0.6); ctx.stroke();
    for (const [rx, ry] of [[-0.78, -0.78], [0.78, -0.78], [-0.78, 0.55], [0.78, 0.55]]) {
      disc(rx * headR, headY + ry * headR, headR * 0.09, '#475569', null);
    }
  } else {
    // Ghost: a pale sheet with a wavy hem, big eyes looking back over its
    // shoulder, and a little helmet tilted on top.
    ctx.fillStyle = '#f3e8ff';
    ctx.strokeStyle = OUTLINE; ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(-headR, headY + headR * 0.55);
    ctx.lineTo(-headR, headY - headR * 0.35);
    ctx.arc(0, headY - headR * 0.35, headR, Math.PI, 0);
    ctx.lineTo(headR, headY + headR * 0.55);
    for (let i = 0; i < 3; i += 1) {
      ctx.quadraticCurveTo(
        headR - (i + 0.5) * (2 * headR / 3), headY + headR * 0.15,
        headR - (i + 1) * (2 * headR / 3), headY + headR * 0.55,
      );
    }
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    // Eyes and blush.
    ctx.fillStyle = '#1f2937';
    ctx.beginPath(); ctx.ellipse(-headR * 0.36, headY - headR * 0.3, headR * 0.14, headR * 0.22, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(headR * 0.36, headY - headR * 0.3, headR * 0.14, headR * 0.22, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    disc(-headR * 0.3, headY - headR * 0.4, headR * 0.05, '#fff', null);
    disc(headR * 0.42, headY - headR * 0.4, headR * 0.05, '#fff', null);
    disc(-headR * 0.55, headY + headR * 0.05, headR * 0.1, '#f9a8d4', null);
    disc(headR * 0.55, headY + headR * 0.05, headR * 0.1, '#f9a8d4', null);
    // Little helmet, tilted.
    ctx.save();
    ctx.translate(0, headY - headR * 1.0);
    ctx.rotate(0.35);
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(0, 0, headR * 0.55, Math.PI, 0); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = OUTLINE; ctx.lineWidth = lw; ctx.stroke();
    ctx.fillStyle = car.kart;
    ctx.fillRect(-w * 0.02, -headR * 0.55, w * 0.04, headR * 0.55);
    ctx.restore();
  }

  // Number plate on the back of the kart.
  rrect(-w * 0.11, -h * 0.27, w * 0.22, h * 0.19, w * 0.02, '#fff', OUTLINE);
  ctx.fillStyle = '#1f2937';
  ctx.font = `bold ${Math.max(8, w * 0.13)}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(car.number), 0, -h * 0.175);
  // Taillights, glowing when braking.
  ctx.fillStyle = braking ? '#ff1744' : '#ef4444';
  if (braking) { ctx.shadowColor = '#ff1744'; ctx.shadowBlur = 12 * u; }
  rrect(-w * 0.4, -h * 0.2, w * 0.1, h * 0.09, w * 0.02, braking ? '#ff1744' : '#ef4444', null);
  rrect(w * 0.3, -h * 0.2, w * 0.1, h * 0.09, w * 0.02, braking ? '#ff1744' : '#ef4444', null);
  ctx.shadowBlur = 0;
  ctx.restore();
}

function drawSprite(ctx, type, x, yGround, u, seed, time, segment) {
  ctx.save();
  ctx.translate(x, yGround);
  const s = (seed ?? 0.5);
  if (type === 'tree' || type === 'palm') {
    // Trunk and a round canopy; palms lean and spread fronds.
    ctx.strokeStyle = '#7c4a21';
    ctx.lineWidth = Math.max(2, 90 * u);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(120 * u * (type === 'palm' ? 1 : 0.2), -700 * u, 260 * u * (type === 'palm' ? 1 : 0.1), -1150 * u);
    ctx.stroke();
    const topX = 260 * u * (type === 'palm' ? 1 : 0.1);
    const topY = -1150 * u;
    if (type === 'palm') {
      ctx.strokeStyle = '#22a06b';
      ctx.lineWidth = Math.max(2, 70 * u);
      for (let i = 0; i < 6; i += 1) {
        const a = -Math.PI * 0.15 - i * Math.PI / 6;
        ctx.beginPath();
        ctx.moveTo(topX, topY);
        ctx.quadraticCurveTo(topX + Math.cos(a) * 500 * u, topY + Math.sin(a) * 300 * u - 150 * u, topX + Math.cos(a) * 850 * u, topY + Math.sin(a) * 500 * u + 250 * u);
        ctx.stroke();
      }
    } else {
      ctx.fillStyle = '#2f9e44';
      ctx.beginPath();
      ctx.arc(topX, topY, 620 * u, 0, Math.PI * 2);
      ctx.arc(topX - 380 * u, topY + 200 * u, 420 * u, 0, Math.PI * 2);
      ctx.arc(topX + 380 * u, topY + 200 * u, 420 * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#40c057';
      ctx.beginPath();
      ctx.arc(topX - 120 * u, topY - 160 * u, 380 * u, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (type === 'floodlight') {
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = Math.max(2, 80 * u);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -2100 * u);
    ctx.stroke();
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.arc(0, -2100 * u, 190 * u, 0, Math.PI * 2);
    ctx.fill();
    const glow = ctx.createRadialGradient(0, -2100 * u, 10, 0, -2100 * u, 900 * u);
    glow.addColorStop(0, 'rgba(255, 244, 190, 0.5)');
    glow.addColorStop(1, 'rgba(255, 244, 190, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, -2100 * u, 900 * u, 0, Math.PI * 2);
    ctx.fill();
  } else if (type === 'balloon') {
    const bob = Math.sin(time * 1.5 + s * 9) * 150 * u;
    ctx.fillStyle = ['#ef4444', '#f59e0b', '#22d3ee', '#ec4899'][Math.floor(s * 4) % 4];
    ctx.beginPath();
    ctx.ellipse(0, -2600 * u + bob, 420 * u, 520 * u, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath();
    ctx.ellipse(-120 * u, -2750 * u + bob, 120 * u, 180 * u, -0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = Math.max(1, 40 * u);
    ctx.beginPath();
    ctx.moveTo(-140 * u, -2150 * u + bob);
    ctx.lineTo(-100 * u, -1850 * u + bob);
    ctx.moveTo(140 * u, -2150 * u + bob);
    ctx.lineTo(100 * u, -1850 * u + bob);
    ctx.stroke();
    ctx.fillStyle = '#92400e';
    ctx.fillRect(-140 * u, -1850 * u + bob, 280 * u, 160 * u);
  } else if (type === 'flag') {
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = Math.max(2, 50 * u);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -1300 * u);
    ctx.stroke();
    ctx.fillStyle = ['#ef4444', '#f59e0b', '#22d3ee', '#a78bfa'][Math.floor(s * 4) % 4];
    ctx.beginPath();
    ctx.moveTo(0, -1300 * u);
    ctx.lineTo(650 * u, -1150 * u);
    ctx.lineTo(0, -1000 * u);
    ctx.closePath();
    ctx.fill();
  } else if (type === 'flowers') {
    const colors = ['#f472b6', '#fbbf24', '#fff', '#c084fc'];
    for (let i = 0; i < 6; i += 1) {
      ctx.fillStyle = colors[(i + Math.floor(s * 4)) % 4];
      ctx.beginPath();
      ctx.arc((Math.sin(s * 40 + i * 2.3) * 500) * u, -40 * u - (i % 3) * 60 * u, 55 * u, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (type === 'rock') {
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.moveTo(-380 * u, 0);
    ctx.lineTo(-120 * u, -520 * u);
    ctx.lineTo(240 * u, -420 * u);
    ctx.lineTo(400 * u, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.moveTo(-120 * u, -520 * u);
    ctx.lineTo(240 * u, -420 * u);
    ctx.lineTo(60 * u, -140 * u);
    ctx.closePath();
    ctx.fill();
  } else if (type === 'sand') {
    ctx.fillStyle = PALETTE.sand;
    ctx.beginPath();
    ctx.ellipse(0, -30 * u, 900 * u, 220 * u, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (type === 'billboard') {
    ctx.fillStyle = '#475569';
    ctx.fillRect(-120 * u, -1600 * u, 240 * u, 1600 * u);
    ctx.fillStyle = '#0f172a';
    roundRect(ctx, -1400 * u, -2900 * u, 2800 * u, 1300 * u, 120 * u);
    ctx.fill();
    ctx.strokeStyle = PALETTE.neonCyan;
    ctx.lineWidth = Math.max(2, 60 * u);
    ctx.stroke();
    ctx.fillStyle = PALETTE.neonCyan;
    ctx.font = `bold ${Math.round(560 * u)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('MAKE.FUN', 0, -2250 * u);
  } else if (type === 'grandstand') {
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.moveTo(-2200 * u, 0);
    ctx.lineTo(-2200 * u, -1500 * u);
    ctx.lineTo(2200 * u, -1500 * u);
    ctx.lineTo(2200 * u, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(-2200 * u, -1700 * u, 4400 * u, 220 * u);
    for (let row = 0; row < 3; row += 1) {
      for (let i = 0; i < 12; i += 1) {
        ctx.fillStyle = ['#fbbf24', '#f472b6', '#22d3ee', '#fff', '#a78bfa'][(i + row) % 5];
        ctx.beginPath();
        ctx.arc(-1900 * u + i * 340 * u, -1250 * u + row * 380 * u, 130 * u, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (type === 'arch') {
    // The start/finish arch: two posts and a banner across the whole road.
    // Local coordinates: the ground is y = 0 and up is negative.
    const half = 1.35 * ROAD_WIDTH * u;
    const top = -1500 * u;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-half - 120 * u, top, 240 * u, -top);
    ctx.fillRect(half - 120 * u, top, 240 * u, -top);
    ctx.fillStyle = '#ec4899';
    roundRect(ctx, -half, top - 420 * u, half * 2, 420 * u, 60 * u);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = `bold ${Math.round(300 * u)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('★ MAKE.FUN ★', 0, top - 210 * u);
  } else if (type === 'item') {
    // A floating spinning ?-box: the Mario Kart signature. It bobs and its
    // width breathes with a cosine, so it reads as spinning.
    if (segment.sprites) {
      const spin = Math.abs(Math.cos(time * 3 + segment.index * 0.7));
      const w = 620 * u * (0.35 + 0.65 * spin);
      const bob = Math.sin(time * 4 + segment.index) * 120 * u;
      const y = -900 * u + bob;
      ctx.shadowColor = '#22d3ee';
      ctx.shadowBlur = 30 * u;
      const g = ctx.createLinearGradient(0, y - 300 * u, 0, y + 300 * u);
      g.addColorStop(0, '#67e8f9');
      g.addColorStop(1, '#0891b2');
      ctx.fillStyle = g;
      roundRect(ctx, -w / 2, y - 300 * u, w, 600 * u, 90 * u);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = Math.max(2, 50 * u);
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = `bold ${Math.round(430 * u)}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('?', 0, y + 10 * u);
    }
  }
  ctx.restore();
}

function drawSegmentRoad(ctx, x1, y1, w1, x2, y2, w2, fog, color, segment) {
  const width = FIELD.width;
  // Grass on both sides.
  ctx.fillStyle = color === 'light' ? PALETTE.grassLight : PALETTE.grassDark;
  ctx.fillRect(0, y2, width, y1 - y2);
  // Kerbs.
  polygon(ctx, x1 - w1 * 1.18, y1, x1 - w1, y1, x2 - w2, y2, x2 - w2 * 1.18, y2, color === 'light' ? PALETTE.kerbRed : PALETTE.kerbWhite);
  polygon(ctx, x1 + w1, y1, x1 + w1 * 1.18, y1, x2 + w2 * 1.18, y2, x2 + w2, y2, color === 'light' ? PALETTE.kerbRed : PALETTE.kerbWhite);
  // Asphalt.
  polygon(ctx, x1 - w1, y1, x1 + w1, y1, x2 + w2, y2, x2 - w2, y2, color === 'light' ? PALETTE.asphaltLight : PALETTE.asphaltDark);
  // Lane markers on the light bands.
  if (color === 'light') {
    const lw1 = w1 * 0.02;
    const lw2 = w2 * 0.02;
    polygon(ctx, x1 - w1 / 3 - lw1, y1, x1 - w1 / 3 + lw1, y1, x2 - w2 / 3 + lw2, y2, x2 - w2 / 3 - lw2, y2, PALETTE.line);
    polygon(ctx, x1 + w1 / 3 - lw1, y1, x1 + w1 / 3 + lw1, y1, x2 + w2 / 3 + lw2, y2, x2 + w2 / 3 - lw2, y2, PALETTE.line);
  }
  // Start/finish line: a chequered band across the road.
  if (segment.index === 0) {
    for (let c = 0; c < 8; c += 1) {
      const f0 = c / 8;
      const f1 = (c + 1) / 8;
      polygon(ctx,
        lerp(x1 - w1, x1 + w1, f0), y1, lerp(x1 - w1, x1 + w1, f1), y1,
        lerp(x2 - w2, x2 + w2, f1), y2, lerp(x2 - w2, x2 + w2, f0), y2,
        c % 2 === 0 ? '#f8fafc' : '#0f172a');
    }
  }
  // Fog: the far road fades into the sky.
  if (fog < 1) {
    ctx.fillStyle = `rgba(216, 241, 255, ${1 - fog})`;
    ctx.fillRect(0, y2, width, y1 - y2);
  }
}

function panel(ctx, x, y, w, h) {
  ctx.fillStyle = PALETTE.panel;
  roundRect(ctx, x, y, w, h, 12);
  ctx.fill();
  ctx.strokeStyle = PALETTE.panelEdge;
  ctx.lineWidth = 1;
  ctx.stroke();
}

function ordinal(n) {
  return n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : '4th';
}

function drawMushroom(ctx, x, y, r) {
  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.arc(x, y - r * 0.15, r, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(x - r * 0.45, y - r * 0.5, r * 0.22, 0, Math.PI * 2);
  ctx.arc(x + r * 0.4, y - r * 0.35, r * 0.18, 0, Math.PI * 2);
  ctx.arc(x + r * 0.05, y - r * 0.75, r * 0.16, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fde68a';
  ctx.fillRect(x - r * 0.35, y - r * 0.15, r * 0.7, r * 0.55);
  ctx.fillStyle = '#1f2937';
  ctx.beginPath();
  ctx.arc(x - r * 0.15, y + r * 0.12, r * 0.07, 0, Math.PI * 2);
  ctx.arc(x + r * 0.15, y + r * 0.12, r * 0.07, 0, Math.PI * 2);
  ctx.fill();
}

function drawMinimap(ctx, world) {
  const x0 = 16;
  const y0 = 578;
  const w = 210;
  const h = 126;
  panel(ctx, x0, y0, w, h);
  const b = MINIMAP_BOUNDS;
  const sx = (w - 24) / (b.maxX - b.minX);
  const sy = (h - 24) / (b.maxY - b.minY);
  const s = Math.min(sx, sy);
  const ox = x0 + 12 + ((w - 24) - (b.maxX - b.minX) * s) / 2;
  const oy = y0 + 12 + ((h - 24) - (b.maxY - b.minY) * s) / 2;
  const px = (p) => ox + (p[0] - b.minX) * s;
  const py = (p) => oy + (p[1] - b.minY) * s;
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  MINIMAP.forEach(([mx, my], i) => { if (i === 0) ctx.moveTo(px([mx, my]), py([mx, my])); else ctx.lineTo(px([mx, my]), py([mx, my])); });
  ctx.closePath();
  ctx.stroke();
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  ctx.stroke();
  for (const car of [...world.rivals, world.player]) {
    const p = minimapPoint(car.z);
    ctx.fillStyle = car === world.player ? '#06b6d4' : car.color;
    ctx.beginPath();
    ctx.arc(px(p), py(p), car === world.player ? 6 : 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  ctx.fillStyle = PALETTE.text;
  ctx.font = `bold 11px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText('NEON COAST', x0 + 10, y0 + h - 8);
}

function drawHud(ctx, world) {
  const player = world.player;
  const speedKmh = Math.round((player.speed / MAX_SPEED) * 220);
  const place = playerPlace(world);
  // Top left: position, big and clear, with the lap under it.
  panel(ctx, 16, 14, 190, 104);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = place === 1 ? PALETTE.gold : PALETTE.text;
  ctx.font = `bold 52px ${FONT}`;
  ctx.fillText(ordinal(place), 32, 66);
  ctx.fillStyle = PALETTE.text;
  ctx.font = `bold 22px ${FONT}`;
  ctx.fillText(`LAP ${Math.min(world.lap, LAPS)}/${LAPS}`, 32, 98);
  // Top centre: lap and best times.
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(31, 41, 55, 0.85)';
  ctx.font = `bold 17px ${FONT}`;
  ctx.fillText(`LAP  ${formatTime(world.time - world.lapStart)}    BEST  ${formatTime(world.bestLap)}`, 640, 34);
  // Top right: the item slot, then the speed.
  panel(ctx, 1074, 14, 76, 76);
  if (player.item === 'mushroom') drawMushroom(ctx, 1112, 56, 24);
  else {
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.strokeRect(1090, 30, 44, 44);
    ctx.setLineDash([]);
    ctx.fillStyle = '#94a3b8';
    ctx.font = `bold 26px ${FONT}`;
    ctx.fillText('?', 1112, 62);
  }
  panel(ctx, 1160, 14, 104, 76);
  ctx.fillStyle = PALETTE.text;
  ctx.font = `bold 38px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText(`${speedKmh}`, 1232, 58);
  ctx.font = `14px ${FONT}`;
  ctx.fillStyle = '#64748b';
  ctx.fillText('km/h', 1252, 80);
  // Top centre, under the lap times: drift charge and boost readiness, then
  // the lap-progress bar with checkpoint ticks. (They used to sit at the
  // bottom, where they crossed the player's kart.)
  const bx = 470;
  const bw = 340;
  const by = 66;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
  roundRect(ctx, bx, by, bw, 14, 7);
  ctx.fill();
  const driftFrac = Math.min(1, player.drift / 0.7);
  if (player.driftBoost > 0) {
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(bx + 2, by + 2, bw - 4, 10);
  } else if (driftFrac > 0) {
    ctx.fillStyle = driftFrac >= 1 ? '#3b82f6' : '#fbbf24';
    ctx.fillRect(bx + 2, by + 2, (bw - 4) * driftFrac, 10);
  }
  ctx.strokeStyle = PALETTE.panelEdge;
  ctx.strokeRect(bx, by, bw, 14);
  ctx.fillStyle = '#475569';
  ctx.font = `bold 12px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText(player.driftBoost > 0 ? 'DRIFT BOOST!' : driftFrac >= 1 ? 'DRIFT READY — EASE OFF!' : player.item ? 'SPACE: USE MUSHROOM' : player.boostCooldown <= 0 ? 'DRIFT IN TURNS — SPACE TO BOOST' : 'BOOST RECHARGING', 640, 56);
  // Progress bar: lap progress with checkpoint ticks.
  const px = 470;
  const pw = 340;
  const py = 88;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
  roundRect(ctx, px, py, pw, 8, 4);
  ctx.fill();
  for (const f of [0.25, 0.5, 0.75]) {
    ctx.fillStyle = world.checkpoints[Math.round(f * 4) - 1] ? '#22c55e' : '#94a3b8';
    ctx.fillRect(px + pw * f - 2, py - 3, 4, 14);
  }
  const progress = Math.min(1, ((player.z % TRACK.length) + TRACK.length) % TRACK.length / TRACK.length);
  ctx.fillStyle = '#06b6d4';
  ctx.fillRect(px + 2, py + 2, (pw - 4) * progress, 4);
  // Warnings and timed centre message.
  ctx.textAlign = 'center';
  if (player.offRoad && world.screen === SCREEN_PLAY) {
    ctx.fillStyle = '#b45309';
    ctx.font = `bold 22px ${FONT}`;
    ctx.fillText('OFF TRACK — SLOWING', 640, 150);
  }
  // Timed centre message, only while racing: at the finish the clock stops,
  // so a message from the last item pickup would freeze over the panel.
  if (world.message && world.time < world.messageUntil && world.screen === SCREEN_PLAY) {
    ctx.fillStyle = '#1f2937';
    ctx.font = `bold 34px ${FONT}`;
    ctx.shadowColor = '#fff';
    ctx.shadowBlur = 12;
    ctx.fillText(world.message, 640, 320);
    ctx.shadowBlur = 0;
  }
  // Pause button, bottom right.
  ctx.fillStyle = PALETTE.panel;
  roundRect(ctx, 1232, 664, 32, 32, 8);
  ctx.fill();
  ctx.fillStyle = PALETTE.text;
  ctx.font = `bold 16px ${FONT}`;
  ctx.fillText('II', 1248, 686);
}

function drawTitle(ctx, world, titleScreens) {
  ctx.fillStyle = 'rgba(15, 60, 110, 0.55)';
  ctx.fillRect(0, 0, FIELD.width, FIELD.height);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.font = `bold 28px ${FONT}`;
  ctx.shadowColor = '#0ea5e9';
  ctx.shadowBlur = 16;
  ctx.fillText('MAKE.FUN  •  BEST RACING GAME', 640, 92);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#fff';
  ctx.font = `bold 78px ${FONT}`;
  ctx.shadowColor = '#f59e0b';
  ctx.shadowBlur = 26;
  ctx.fillText('NEON COAST', 640, 170);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#fde68a';
  ctx.font = `bold 42px ${FONT}`;
  ctx.fillText('KART GRAND PRIX', 640, 214);
  // The four racers, lined up on the start straight: Pip the fox, Bolt the
  // robot, Mimi the cat, Boo the ghost. In 3D they are real low-poly models
  // on the WebGL layer, at the screen positions the title screen computed
  // for them; the 2D sprites below are only the no-WebGL fallback.
  const chars = [
    { species: 'fox', kart: '#ff6b35', color: '#ff8c1a', number: 7, name: 'PIP' },
    { species: 'robot', kart: '#2563eb', color: '#3b82f6', number: 2, name: 'BOLT' },
    { species: 'cat', kart: '#db2777', color: '#ec4899', number: 3, name: 'MIMI' },
    { species: 'ghost', kart: '#7c3aed', color: '#a78bfa', number: 4, name: 'BOO' },
  ];
  const positions = titleScreens ?? chars.map((c, i) => ({ name: c.name, x: 479 + i * 107, y: 546 }));
  chars.forEach((c, i) => {
    if (!titleScreens) drawKart(ctx, positions[i].x, 536, 160, c, false);
    ctx.fillStyle = '#fff';
    ctx.font = `bold 18px ${FONT}`;
    ctx.fillText(c.name, positions[i].x, positions[i].y);
  });
  ctx.fillStyle = '#fff';
  ctx.font = `19px ${FONT}`;
  ctx.fillText('3 laps  •  item boxes  •  drift boosts  •  hairpin, S-curves and a cliff sweeper', 640, 578);
  ctx.font = `17px ${FONT}`;
  ctx.fillText('↑ / W  accelerate      ↓ / S  brake      ← → / A D  steer      SPACE  use item / boost', 640, 606);
  if (world.bestTotal) {
    ctx.fillStyle = '#fde68a';
    ctx.font = `bold 16px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(`YOUR BEST RACE: ${formatTime(world.bestTotal)}`, 16, 706);
    ctx.textAlign = 'center';
  }
  ctx.fillStyle = '#ec4899';
  roundRect(ctx, 490, 630, 300, 54, 12);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = `bold 26px ${FONT}`;
  ctx.fillText('RACE  ▶', 640, 667);
}

function drawCountdown(ctx, world) {
  const n = Math.ceil(world.countdown);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.font = `bold 120px ${FONT}`;
  ctx.shadowColor = '#f59e0b';
  ctx.shadowBlur = 40;
  ctx.fillText(n > 0 ? String(n) : 'GO!', 640, 380);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#fff';
  ctx.font = `20px ${FONT}`;
  ctx.fillText('Lights out in…', 640, 430);
}

function drawPause(ctx) {
  ctx.fillStyle = 'rgba(15, 60, 110, 0.6)';
  ctx.fillRect(0, 0, FIELD.width, FIELD.height);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.font = `bold 56px ${FONT}`;
  ctx.fillText('PAUSED', 640, 330);
  ctx.font = `20px ${FONT}`;
  ctx.fillText('P or ESC to resume  •  R to restart the race', 640, 375);
}

function drawFinish(ctx, world) {
  ctx.fillStyle = 'rgba(15, 60, 110, 0.62)';
  ctx.fillRect(0, 0, FIELD.width, FIELD.height);
  const place = playerPlace(world);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fde68a';
  ctx.font = `bold 64px ${FONT}`;
  ctx.shadowColor = '#f59e0b';
  ctx.shadowBlur = 30;
  ctx.fillText(place === 1 ? 'YOU WIN!' : 'FINISH!', 640, 200);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#fff';
  ctx.font = `bold 30px ${FONT}`;
  ctx.fillText(`${ordinal(place)} of 4  •  Total ${formatTime(world.totalTime)}`, 640, 255);
  ctx.font = `22px ${FONT}`;
  ctx.fillStyle = '#e0f2fe';
  ctx.fillText(`Best lap ${formatTime(world.bestLap)}`, 640, 295);
  ctx.font = `18px ${FONT}`;
  world.lapTimes.forEach((t, i) => {
    ctx.fillText(`Lap ${i + 1}: ${formatTime(t)}${t === world.bestLap ? '  ★ best' : ''}`, 640, 335 + i * 30);
  });
  ctx.fillStyle = '#ec4899';
  roundRect(ctx, 490, 480, 300, 56, 12);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = `bold 26px ${FONT}`;
  ctx.fillText('RACE AGAIN  ↻', 640, 517);
  ctx.font = `15px ${FONT}`;
  ctx.fillStyle = '#e0f2fe';
  ctx.fillText('or press R', 640, 566);
}

/** Draw the whole frame for `world` on `ctx`. */
export function render(ctx, world) {
  const player = world.player;
  // The camera's z wraps each lap: player.z is total distance travelled, but
  // the segments' world z runs 0..trackLength, so the camera must too, or
  // every segment projects behind it and the road collapses to the horizon.
  const pos = ((player.z % TRACK.length) + TRACK.length) % TRACK.length;
  const baseSegment = findSegment(pos);
  const basePercent = ((pos % SEGMENT_LENGTH) + SEGMENT_LENGTH) % SEGMENT_LENGTH / SEGMENT_LENGTH;
  const playerSegment = findSegment(pos + PLAYER_Z);
  const playerPercent = ((pos + PLAYER_Z) % SEGMENT_LENGTH + SEGMENT_LENGTH) % SEGMENT_LENGTH / SEGMENT_LENGTH;
  const playerY = lerp(playerSegment.p1.world.y, playerSegment.p2.world.y, playerPercent);
  // The camera sits on the road at the kart's z, at the kart's offset across it.
  const baseX = lerp(baseSegment.p1.world.x, baseSegment.p2.world.x, basePercent);
  const cameraX = baseX + player.offset * ROAD_WIDTH;
  const cameraY = playerY + CAMERA_HEIGHT;
  // The 3D karts share this camera (see gl3d.js: its projection is the same
  // one the road uses, so a kart's wheels land on the road surface). When
  // WebGL is unavailable the 2D sprites below take over instead.
  const camera = { x: cameraX, y: cameraY, z: pos };
  const useGL = glAvailable();

  ctx.save();
  drawSky(ctx, world);

  // The road, near to far, with hill clipping: a segment hidden behind a rise
  // is skipped, and maxy drops to the nearest drawn segment's top.
  let maxy = FIELD.height;
  for (let n = 0; n < DRAW_DISTANCE; n += 1) {
    const segment = TRACK.segments[(baseSegment.index + n) % TRACK.count];
    segment.looped = segment.index < baseSegment.index;
    segment.fog = fogFactor(n);
    segment.clip = maxy;
    const camZ = pos - (segment.looped ? TRACK.length : 0);
    project(segment.p1, cameraX, cameraY, camZ, FIELD.width, FIELD.height);
    project(segment.p2, cameraX, cameraY, camZ, FIELD.width, FIELD.height);
    if (segment.p1.camera.z <= CAMERA_DEPTH || segment.p2.screen.y >= segment.p1.screen.y || segment.p2.screen.y >= maxy) continue;
    drawSegmentRoad(ctx, segment.p1.screen.x, segment.p1.screen.y, segment.p1.screen.w, segment.p2.screen.x, segment.p2.screen.y, segment.p2.screen.w, segment.fog, segment.color, segment);
    maxy = segment.p1.screen.y;
  }

  // Karts and sprites, far to near, clipped at the hill line.
  for (const segment of TRACK.segments) segment.cars = [];
  const cars = [...world.rivals];
  for (const car of cars) {
    const relZ = car.z - player.z;
    if (relZ < 0 || relZ > DRAW_DISTANCE * SEGMENT_LENGTH) continue;
    findSegment(car.z).cars.push(car);
  }
  const rivalPlacements = [];
  for (let n = DRAW_DISTANCE - 1; n >= 0; n -= 1) {
    const segment = TRACK.segments[(baseSegment.index + n) % TRACK.count];
    if (segment.p1.camera.z <= CAMERA_DEPTH) continue;
    const u = segment.p1.screen.scale * FIELD.width / 2;
    if (u <= 0) continue;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, FIELD.width, segment.clip);
    ctx.clip();
    for (const sprite of segment.sprites) {
      if (sprite.type === 'item' && sprite.taken) continue;
      const sx = segment.p1.screen.x + u * sprite.offset * ROAD_WIDTH;
      drawSprite(ctx, sprite.type, sx, segment.p1.screen.y, u, sprite.seed ?? 0.5, world.time, segment);
    }
    for (const car of segment.cars) {
      if (useGL) {
        // A rival hidden behind a rise stays hidden in 3D: the 2D loop
        // would clip it at the hill line, so skip it here too.
        if (segment.p1.screen.y >= segment.clip) continue;
        const wrappedZ = ((car.z % TRACK.length) + TRACK.length) % TRACK.length;
        const pct = (wrappedZ - segment.p1.world.z) / SEGMENT_LENGTH;
        rivalPlacements.push({
          car,
          x: segment.p1.world.x + (segment.p2.world.x - segment.p1.world.x) * pct + car.offset * ROAD_WIDTH,
          y: segment.p1.world.y + (segment.p2.world.y - segment.p1.world.y) * pct,
          z: pos + (car.z - player.z),
          scale: 1,
          roll: -(car.steerVisual ?? 0) * 0.09,
          yaw: -(car.steerVisual ?? 0) * 0.05,
        });
        continue;
      }
      const cx = segment.p1.screen.x + u * car.offset * ROAD_WIDTH;
      drawKart(ctx, cx, segment.p1.screen.y, 900 * u, car, false);
    }
    ctx.restore();
  }

  // Where the player's 3D kart sits: further ahead than the road's player
  // point (see PLAYER_KART_Z in gl3d.js), on the road surface at that z,
  // leaning into the steering and bouncing a little with speed.
  const steerVisual = world.steerVisual ?? 0;
  const kartSegment = findSegment(pos + PLAYER_KART_Z);
  const kartPercent = ((pos + PLAYER_KART_Z) % SEGMENT_LENGTH + SEGMENT_LENGTH) % SEGMENT_LENGTH / SEGMENT_LENGTH;
  const kartY = lerp(kartSegment.p1.world.y, kartSegment.p2.world.y, kartPercent);
  const playerPlacement = {
    car: player,
    x: cameraX + steerVisual * 72,
    y: kartY + Math.sin(world.time * 28) * 7 * (player.speed / MAX_SPEED),
    z: pos + PLAYER_KART_Z,
    scale: PLAYER_KART_SCALE,
    roll: -steerVisual * 0.09,
    yaw: -steerVisual * 0.05,
  };

  // The player's kart, fixed at the bottom, leaning into the steering and
  // bouncing a little with speed; drift sparks fly from its rear wheels.
  // Not on the title or finish screens, where it would sit under the panels.
  // The kart itself is a real 3D model on the WebGL layer; the 2D sprite
  // is only the fallback when WebGL is unavailable. The sparks and flames
  // stay on this canvas: in 3D they are projected from the kart's rear
  // wheels and exhausts, so they sit on the model.
  if (world.screen !== SCREEN_TITLE && world.screen !== SCREEN_FINISH) {
    const speedPercent = player.speed / MAX_SPEED;
    const steerLean = steerVisual * 26;
    const bounce = Math.sin(world.time * 28) * 2.5 * speedPercent;
    const kx = FIELD.width / 2 + steerLean;
    const ky = FIELD.height - 6 + bounce;
    if (!useGL) drawKart(ctx, kx, ky, 430, player, world.braking ?? false);
    const wheelL = useGL
      ? projectPoint(camera, playerPlacement.x - 330 * PLAYER_KART_SCALE, playerPlacement.y + 85 * PLAYER_KART_SCALE, playerPlacement.z - 360 * PLAYER_KART_SCALE)
      : { x: kx - 150, y: ky - 40 };
    const wheelR = useGL
      ? projectPoint(camera, playerPlacement.x + 330 * PLAYER_KART_SCALE, playerPlacement.y + 85 * PLAYER_KART_SCALE, playerPlacement.z - 360 * PLAYER_KART_SCALE)
      : { x: kx + 150, y: ky - 40 };
    const exhaustL = useGL
      ? projectPoint(camera, playerPlacement.x - 120 * PLAYER_KART_SCALE, playerPlacement.y + 130 * PLAYER_KART_SCALE, playerPlacement.z - 470 * PLAYER_KART_SCALE)
      : { x: kx - 120, y: ky - 18 };
    const exhaustR = useGL
      ? projectPoint(camera, playerPlacement.x + 120 * PLAYER_KART_SCALE, playerPlacement.y + 130 * PLAYER_KART_SCALE, playerPlacement.z - 470 * PLAYER_KART_SCALE)
      : { x: kx + 120, y: ky - 18 };
    if (player.drift > 0.35) {
      const colors = player.drift >= 0.7 ? ['#60a5fa', '#93c5fd'] : ['#fbbf24', '#fde68a'];
      for (let i = 0; i < 8; i += 1) {
        const a = Math.PI + (Math.sin(world.time * 31 + i * 2.7) * 0.5);
        ctx.fillStyle = colors[i % 2];
        ctx.beginPath();
        ctx.arc(wheelL.x + Math.cos(a) * (30 + i * 9), wheelL.y - 8 + Math.sin(a) * 26, 4 + (i % 3), 0, Math.PI * 2);
        ctx.arc(wheelR.x + Math.cos(a) * (30 + i * 9), wheelR.y - 8 + Math.sin(a) * 26, 4 + (i % 3), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (player.boost > 0 || player.driftBoost > 0) {
      ctx.fillStyle = '#fb923c';
      ctx.beginPath();
      ctx.ellipse(exhaustL.x, exhaustL.y, 26, 14, 0, 0, Math.PI * 2);
      ctx.ellipse(exhaustR.x, exhaustR.y, 26, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.ellipse(exhaustL.x, exhaustL.y, 14, 8, 0, 0, Math.PI * 2);
      ctx.ellipse(exhaustR.x, exhaustR.y, 14, 8, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // The 3D karts, on the WebGL layer above this canvas. An empty list just
  // clears the layer, so nothing lingers on the finish screen. On the
  // title screen all four karts line up on the start straight; in a race
  // the player kart sits at the bottom centre and the rivals at their
  // track positions, scaled by distance.
  let titleScreens = null;
  if (useGL) {
    let placements = [];
    if (world.screen === SCREEN_TITLE) {
      placements = titlePlacements(camera);
      titleScreens = placements.map((p) => {
        const s = projectPoint(camera, p.x, p.y, p.z);
        // Below the karts' lowest point (the number plate hangs under the
        // ground line), so the label is never covered by the model.
        return { name: p.car.name, x: s ? s.x : 640, y: s ? s.y + 42 : 546 };
      });
    } else if (world.screen !== SCREEN_FINISH) {
      placements = [playerPlacement, ...rivalPlacements];
    }
    drawKartsGL(camera, placements);
  }

  if (world.screen === SCREEN_PLAY || world.screen === SCREEN_COUNTDOWN || world.screen === SCREEN_PAUSE) {
    drawMinimap(ctx, world);
    drawHud(ctx, world);
  }
  if (world.screen === SCREEN_TITLE) drawTitle(ctx, world, titleScreens);
  if (world.screen === SCREEN_COUNTDOWN) drawCountdown(ctx, world);
  if (world.screen === SCREEN_PAUSE) drawPause(ctx);
  if (world.screen === SCREEN_FINISH) {
    drawMinimap(ctx, world);
    drawHud(ctx, world);
    drawFinish(ctx, world);
  }
  ctx.restore();
}

/** The clickable rectangles on each screen, for the mouse. */
export function buttonsFor(world) {
  if (world.screen === SCREEN_TITLE) return [{ name: 'start', x: 490, y: 630, w: 300, h: 54 }];
  if (world.screen === SCREEN_FINISH) return [{ name: 'restart', x: 490, y: 480, w: 300, h: 56 }];
  if (world.screen === SCREEN_PLAY) return [{ name: 'pause', x: 1232, y: 664, w: 32, h: 32 }];
  if (world.screen === SCREEN_PAUSE) return [{ name: 'resume', x: 490, y: 420, w: 300, h: 56 }];
  return [];
}
