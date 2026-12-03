// Everything on screen: the night circuit, the cars, the HUD and the screens.
// The playfield is a fixed 1280x720 logical area; the canvas is scaled to fit.
import { BOOST_PADS, FIELD, FONT, LAPS, PALETTE, PLAYER } from './config.js';
import { TRACK, nearestSample, sampleAt, sampleIndexAt } from './track.js';
import { formatTime, playerPlace, SCREEN_COUNTDOWN, SCREEN_FINISH, SCREEN_PAUSE, SCREEN_PLAY, SCREEN_TITLE } from './world.js';
import { mulberry32 } from './world.js';

const STARS = (() => {
  const rng = mulberry32(7);
  const stars = [];
  for (let i = 0; i < 110; i += 1) stars.push({ x: rng() * FIELD.width, y: rng() * 300, r: 0.5 + rng() * 1.4, a: 0.3 + rng() * 0.7 });
  return stars;
})();

// The road's two edge polylines, built once from the centreline samples.
const EDGES = (() => {
  const left = [];
  const right = [];
  for (const s of TRACK.samples) {
    left.push([s.x + s.nx * TRACK.roadHalf, s.y + s.ny * TRACK.roadHalf]);
    right.push([s.x - s.nx * TRACK.roadHalf, s.y - s.ny * TRACK.roadHalf]);
  }
  return { left, right };
})();

function pathFrom(ctx, points, close) {
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i][0], points[i][1]);
  if (close) ctx.closePath();
}

function centrelinePath(ctx) {
  ctx.beginPath();
  ctx.moveTo(TRACK.samples[0].x, TRACK.samples[0].y);
  for (let i = 1; i < TRACK.samples.length; i += 1) ctx.lineTo(TRACK.samples[i].x, TRACK.samples[i].y);
  ctx.closePath();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawBackground(ctx) {
  const g = ctx.createLinearGradient(0, 0, 0, FIELD.height);
  g.addColorStop(0, '#0a0f24');
  g.addColorStop(0.55, PALETTE.night);
  g.addColorStop(1, '#0d1a2e');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, FIELD.width, FIELD.height);
  for (const s of STARS) {
    ctx.globalAlpha = s.a;
    ctx.fillStyle = '#dbeafe';
    ctx.fillRect(s.x, s.y, s.r, s.r);
  }
  ctx.globalAlpha = 1;
  // The sea, bottom right: a dark bay with moonlight ripples. A sand crescent
  // sits between the bay and the cliff-side sweeper.
  ctx.fillStyle = PALETTE.sand;
  ctx.beginPath();
  ctx.ellipse(1150, 640, 150, 105, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = PALETTE.sea;
  ctx.beginPath();
  ctx.moveTo(980, 720);
  ctx.lineTo(1280, 720);
  ctx.lineTo(1280, 470);
  ctx.quadraticCurveTo(1180, 540, 1120, 640);
  ctx.quadraticCurveTo(1060, 700, 980, 720);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = PALETTE.seaLight;
  ctx.lineWidth = 2;
  for (let i = 0; i < 5; i += 1) {
    ctx.beginPath();
    ctx.moveTo(1080 + i * 36, 690 - i * 8);
    ctx.quadraticCurveTo(1140 + i * 30, 676 - i * 10, 1210 + i * 12, 684 - i * 12);
    ctx.stroke();
  }
  // The infield grass.
  ctx.fillStyle = PALETTE.grass;
  ctx.beginPath();
  ctx.ellipse(640, 380, 330, 190, -0.12, 0, Math.PI * 2);
  ctx.fill();
  // A low hill in the infield, drawn as contour rings, so the middle of the
  // circuit reads as raised ground instead of flat lawn.
  ctx.strokeStyle = 'rgba(23, 80, 60, 0.55)';
  ctx.lineWidth = 2;
  for (const r of [64, 44, 24]) {
    ctx.beginPath();
    ctx.ellipse(800, 450, r, r * 0.62, -0.2, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Rocks on the cliff edge beside the sweeper.
  ctx.fillStyle = PALETTE.rock;
  for (const [rx, ry, rr] of [[1120, 480, 15], [1152, 432, 11], [1082, 556, 12], [1168, 540, 9]]) {
    ctx.beginPath();
    ctx.arc(rx, ry, rr, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#4b5266';
    ctx.beginPath();
    ctx.arc(rx - rr * 0.25, ry - rr * 0.3, rr * 0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.rock;
  }
}

function drawScenery(ctx, world) {
  // City lights, top left.
  for (const l of world.scenery.lights) {
    ctx.globalAlpha = 0.5 + 0.4 * Math.sin(l.x * 0.7 + l.y);
    ctx.fillStyle = '#fde68a';
    ctx.beginPath();
    ctx.arc(l.x, l.y, l.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Trees around the infield and the outside.
  for (const t of world.scenery.trees) {
    ctx.fillStyle = '#0d3327';
    ctx.beginPath();
    ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#17503c';
    ctx.beginPath();
    ctx.arc(t.x - t.r * 0.2, t.y - t.r * 0.2, t.r * 0.6, 0, Math.PI * 2);
    ctx.fill();
  }
  // Boats in the bay.
  for (const b of world.scenery.boats) {
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.a);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(-12, -3, 24, 6);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(-2, -8, 4, 6);
    ctx.restore();
  }
  // Palm trees on the beach and one by the top of the circuit.
  for (const [px, py] of [[1060, 690], [1120, 705], [700, 80]]) {
    ctx.strokeStyle = '#5b4632';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.quadraticCurveTo(px + 4, py - 12, px + 8, py - 18);
    ctx.stroke();
    ctx.strokeStyle = '#1d7a4d';
    ctx.lineWidth = 3;
    for (const a of [-2.4, -1.2, 0, 1.2, 2.4]) {
      ctx.beginPath();
      ctx.moveTo(px + 8, py - 18);
      ctx.quadraticCurveTo(px + 8 + Math.cos(a) * 12, py - 18 + Math.sin(a) * 8, px + 8 + Math.cos(a) * 20, py - 18 + Math.sin(a) * 14);
      ctx.stroke();
    }
  }
  // Floodlight poles around the outside of the circuit. Their glow is drawn
  // over the track in drawFloodlightGlow, below.
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 4;
  for (const [fx, fy] of FLOODLIGHTS) {
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(fx, fy - 26);
    ctx.stroke();
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.arc(fx, fy - 28, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  // A neon billboard in the infield, between the S-curves and the sweeper.
  ctx.fillStyle = '#0f172a';
  roundRect(ctx, 775, 398, 150, 44, 8);
  ctx.fill();
  ctx.strokeStyle = PALETTE.neonCyan;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = PALETTE.neonCyan;
  ctx.font = `bold 22px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('MAKE.FUN', 850, 427);
  // Grandstand in the infield, facing the start straight.
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(550, 470, 180, 28);
  ctx.fillStyle = '#334155';
  for (let i = 0; i < 9; i += 1) ctx.fillRect(556 + i * 19, 474, 14, 8);
  ctx.fillStyle = PALETTE.neonPink;
  ctx.font = `bold 13px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('NEON COAST', 640, 492);
}

/** Floodlight positions, kept beside the road but never on it. */
const FLOODLIGHTS = [[110, 560], [950, 120], [60, 300], [1150, 250]];

/** Soft pools of floodlight over the road, drawn after the track. */
function drawFloodlightGlow(ctx) {
  for (const [fx, fy] of FLOODLIGHTS) {
    const g = ctx.createRadialGradient(fx, fy - 10, 6, fx, fy - 10, 150);
    g.addColorStop(0, 'rgba(255, 244, 190, 0.10)');
    g.addColorStop(1, 'rgba(255, 244, 190, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(fx - 150, fy - 160, 300, 300);
  }
}

function drawTrack(ctx) {
  // Kerbs: red underlay, then a dashed white overlay so the edge reads red/white.
  centrelinePath(ctx);
  ctx.strokeStyle = PALETTE.kerbRed;
  ctx.lineWidth = TRACK.roadHalf * 2 + 12;
  ctx.lineJoin = 'round';
  ctx.stroke();
  centrelinePath(ctx);
  ctx.strokeStyle = PALETTE.kerbWhite;
  ctx.lineWidth = TRACK.roadHalf * 2 + 12;
  ctx.setLineDash([26, 26]);
  ctx.stroke();
  ctx.setLineDash([]);
  // Asphalt.
  centrelinePath(ctx);
  ctx.strokeStyle = PALETTE.asphalt;
  ctx.lineWidth = TRACK.roadHalf * 2;
  ctx.stroke();
  // Edge lines.
  ctx.strokeStyle = PALETTE.asphaltEdge;
  ctx.lineWidth = 2;
  pathFrom(ctx, EDGES.left, true);
  ctx.stroke();
  pathFrom(ctx, EDGES.right, true);
  ctx.stroke();
  // Centre dashes.
  centrelinePath(ctx);
  ctx.strokeStyle = 'rgba(255, 209, 102, 0.55)';
  ctx.lineWidth = 3;
  ctx.setLineDash([18, 26]);
  ctx.stroke();
  ctx.setLineDash([]);
  // Skid marks where drivers brake and turn in: dark arcs at the hairpin
  // entry, through the S-curves, and at the final corner.
  ctx.strokeStyle = 'rgba(8, 10, 18, 0.4)';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  for (const [f0, f1] of [[0.42, 0.47], [0.58, 0.64], [0.86, 0.92]]) {
    for (const off of [-17, 17]) {
      ctx.beginPath();
      const i0 = sampleIndexAt(f0 * TRACK.length);
      const i1 = sampleIndexAt(f1 * TRACK.length);
      for (let i = i0; i <= i1; i += 1) {
        const s = TRACK.samples[i % TRACK.samples.length];
        const x = s.x + s.nx * off;
        const y = s.y + s.ny * off;
        if (i === i0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }
  // Corner names, set along the road so the track reads at a glance. When the
  // road heads left, the text is flipped upright instead of upside down.
  for (const [lx, ly, text] of [[830, 180, 'HAIRPIN'], [535, 300, 'S-CURVES'], [1030, 470, 'CLIFF SWEEPER']]) {
    const near = nearestSample(lx, ly);
    const s = near.sample;
    let angle = Math.atan2(s.ty, s.tx);
    if (Math.cos(angle) < 0) angle += Math.PI;
    if (Math.abs(Math.sin(angle)) > 0.7) angle = 0; // near-vertical stretches read better flat
    ctx.save();
    ctx.translate(s.x + s.nx * (TRACK.roadHalf + 20), s.y + s.ny * (TRACK.roadHalf + 20));
    ctx.rotate(angle);
    ctx.fillStyle = 'rgba(244, 246, 251, 0.75)';
    ctx.font = `bold 15px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }
  // Boost pads: glowing strips across the road.
  for (const f of BOOST_PADS) {
    const s = sampleAt(f * TRACK.length);
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(Math.atan2(s.ty, s.tx));
    ctx.fillStyle = 'rgba(34, 211, 238, 0.85)';
    ctx.shadowColor = PALETTE.neonCyan;
    ctx.shadowBlur = 14;
    ctx.fillRect(-8, -TRACK.roadHalf + 6, 16, (TRACK.roadHalf - 6) * 2);
    ctx.restore();
  }
  // Start/finish: a chequered band across the road.
  const s0 = TRACK.samples[0];
  ctx.save();
  ctx.translate(s0.x, s0.y);
  ctx.rotate(Math.atan2(s0.ty, s0.tx));
  const cell = 9;
  const rows = 2;
  const cols = Math.ceil((TRACK.roadHalf * 2) / cell);
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#f8fafc' : '#0f172a';
      ctx.fillRect(-cell + r * cell, -TRACK.roadHalf + c * cell, cell, cell);
    }
  }
  ctx.restore();
}

function drawCar(ctx, car, isPlayer) {
  ctx.save();
  ctx.translate(car.x, car.y);
  // Neon underglow.
  ctx.shadowColor = car.color;
  ctx.shadowBlur = isPlayer ? 18 : 10;
  ctx.rotate(car.heading);
  // Headlight beams.
  const beam = ctx.createLinearGradient(PLAYER.length / 2, 0, PLAYER.length / 2 + 90, 0);
  beam.addColorStop(0, 'rgba(255, 244, 190, 0.28)');
  beam.addColorStop(1, 'rgba(255, 244, 190, 0)');
  ctx.fillStyle = beam;
  ctx.shadowBlur = 0;
  ctx.beginPath();
  ctx.moveTo(PLAYER.length / 2, -7);
  ctx.lineTo(PLAYER.length / 2 + 90, -26);
  ctx.lineTo(PLAYER.length / 2 + 90, 26);
  ctx.lineTo(PLAYER.length / 2, 7);
  ctx.closePath();
  ctx.fill();
  // Wheels.
  ctx.fillStyle = '#0b0f19';
  for (const [wx, wy] of [[-11, -11], [11, -11], [-11, 11], [11, 11]]) ctx.fillRect(wx - 5, wy - 3.5, 10, 7);
  // Body.
  ctx.shadowBlur = isPlayer ? 18 : 10;
  ctx.fillStyle = car.color;
  roundRect(ctx, -PLAYER.length / 2, -PLAYER.width / 2, PLAYER.length, PLAYER.width, 6);
  ctx.fill();
  ctx.shadowBlur = 0;
  // Nose stripe and cockpit.
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(PLAYER.length / 2 - 8, -2, 8, 4);
  ctx.fillStyle = '#0f172a';
  roundRect(ctx, -4, -6, 12, 12, 4);
  ctx.fill();
  // Spoiler.
  ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
  ctx.fillRect(-PLAYER.length / 2 - 2, -PLAYER.width / 2 - 1, 4, PLAYER.width + 2);
  // Number on the roof: the player's 7 in white, the rivals' numbers in dark.
  if (car.number) {
    ctx.fillStyle = isPlayer ? '#f8fafc' : '#0f172a';
    ctx.font = `bold 10px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(car.number), 2, 0);
  }
  // Scrape sparks when the player rubs the edge.
  if (isPlayer && car.scrape > 0.25) {
    ctx.fillStyle = '#fbbf24';
    for (let i = 0; i < 4; i += 1) {
      const a = Math.random() * Math.PI * 2;
      ctx.fillRect(Math.cos(a) * 16, Math.sin(a) * 12, 3, 3);
    }
  }
  ctx.restore();
}

function panel(ctx, x, y, w, h) {
  ctx.fillStyle = PALETTE.panel;
  roundRect(ctx, x, y, w, h, 10);
  ctx.fill();
  ctx.strokeStyle = PALETTE.panelEdge;
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawHud(ctx, world) {
  const player = world.player;
  const speedKmh = Math.round(Math.abs(player.speed) * 0.92);
  // Top left: lap and times.
  panel(ctx, 16, 14, 296, 96);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = PALETTE.text;
  ctx.font = `bold 34px ${FONT}`;
  ctx.fillText(`LAP ${Math.min(world.lap, LAPS)}/${LAPS}`, 32, 52);
  ctx.fillStyle = PALETTE.muted;
  ctx.font = `15px ${FONT}`;
  ctx.fillText(`LAP  ${formatTime(world.time - world.lapStart)}`, 32, 78);
  ctx.fillText(`BEST  ${formatTime(world.bestLap)}`, 176, 78);
  // Top right: speed and boost.
  panel(ctx, 968, 14, 296, 96);
  ctx.fillStyle = PALETTE.text;
  ctx.font = `bold 40px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText(`${speedKmh}`, 1180, 58);
  ctx.font = `15px ${FONT}`;
  ctx.fillStyle = PALETTE.muted;
  ctx.fillText('km/h', 1248, 58);
  const boostReady = player.boostCooldown <= 0;
  ctx.fillStyle = boostReady ? PALETTE.neonCyan : '#475569';
  ctx.fillRect(984, 78, 264 * (boostReady ? 1 : 1 - player.boostCooldown / PLAYER.boostCooldown), 10);
  ctx.strokeStyle = PALETTE.panelEdge;
  ctx.strokeRect(984, 78, 264, 10);
  ctx.fillStyle = PALETTE.muted;
  ctx.font = `12px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText(boostReady ? 'BOOST READY — SPACE' : 'BOOST RECHARGING', 984, 104);
  // Position badge, top centre.
  const place = playerPlace(world);
  panel(ctx, 588, 14, 104, 44);
  ctx.fillStyle = place === 1 ? PALETTE.gold : PALETTE.text;
  ctx.font = `bold 24px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText(`P${place}/4`, 640, 45);
  // Progress bar along the bottom.
  const bx = 440;
  const bw = 400;
  const by = 690;
  ctx.fillStyle = 'rgba(10, 14, 32, 0.7)';
  roundRect(ctx, bx, by, bw, 12, 6);
  ctx.fill();
  for (const f of [0.25, 0.5, 0.75]) {
    ctx.fillStyle = world.checkpoints[Math.round(f * 4) - 1] ? PALETTE.neonLime : '#64748b';
    ctx.fillRect(bx + bw * f - 2, by - 2, 4, 16);
  }
  const progress = Math.min(1, ((player.s % TRACK.length) + TRACK.length) % TRACK.length / TRACK.length);
  ctx.fillStyle = PLAYER.boostCooldown <= 0 ? PALETTE.neonCyan : '#22d3ee';
  ctx.fillRect(bx + 2, by + 2, (bw - 4) * progress, 8);
  ctx.fillStyle = PALETTE.muted;
  ctx.font = `12px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('LAP PROGRESS', 640, 678);
  // Off-road and wrong-way warnings.
  if (player.offRoad && world.screen === SCREEN_PLAY) {
    ctx.fillStyle = '#fbbf24';
    ctx.font = `bold 20px ${FONT}`;
    ctx.fillText('OFF TRACK — SLOWING', 640, 150);
  }
  if (world.wrongWay > 0.8 && world.screen === SCREEN_PLAY) {
    ctx.fillStyle = '#f87171';
    ctx.font = `bold 26px ${FONT}`;
    ctx.fillText('WRONG WAY!', 640, 180);
  }
  // Timed centre message.
  if (world.message && world.time < world.messageUntil) {
    ctx.fillStyle = PALETTE.text;
    ctx.font = `bold 34px ${FONT}`;
    ctx.fillText(world.message, 640, 320);
  }
  // Pause button, bottom right.
  ctx.fillStyle = PALETTE.panel;
  roundRect(ctx, 1232, 664, 32, 32, 8);
  ctx.fill();
  ctx.fillStyle = PALETTE.text;
  ctx.font = `bold 16px ${FONT}`;
  ctx.fillText('II', 1248, 686);
}

function drawTitle(ctx, world) {
  ctx.fillStyle = 'rgba(5, 8, 20, 0.86)';
  ctx.fillRect(0, 0, FIELD.width, FIELD.height);
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.neonCyan;
  ctx.font = `bold 30px ${FONT}`;
  ctx.fillText('MAKE.FUN  •  BEST RACING GAME', 640, 150);
  ctx.fillStyle = PALETTE.text;
  ctx.font = `bold 84px ${FONT}`;
  ctx.shadowColor = PALETTE.neonPink;
  ctx.shadowBlur = 30;
  ctx.fillText('NEON COAST', 640, 250);
  ctx.shadowBlur = 0;
  ctx.fillStyle = PALETTE.neonPink;
  ctx.font = `bold 44px ${FONT}`;
  ctx.fillText('GRAND PRIX', 640, 305);
  ctx.fillStyle = PALETTE.muted;
  ctx.font = `20px ${FONT}`;
  ctx.fillText('3 laps  •  hairpin, S-curves and a cliff-side sweeper  •  4 cars  •  boost pads', 640, 350);
  ctx.fillStyle = PALETTE.text;
  ctx.font = `18px ${FONT}`;
  ctx.fillText('↑ / W  accelerate      ↓ / S  brake & reverse      ← → / A D  steer', 640, 405);
  ctx.fillText('SPACE  boost      R  reset      P  pause      Click the buttons, too', 640, 433);
  if (world.bestTotal) {
    ctx.fillStyle = PALETTE.gold;
    ctx.font = `bold 20px ${FONT}`;
    ctx.fillText(`YOUR BEST RACE: ${formatTime(world.bestTotal)}`, 640, 478);
  }
  // Start button.
  ctx.fillStyle = PALETTE.neonPink;
  roundRect(ctx, 490, 510, 300, 56, 12);
  ctx.fill();
  ctx.fillStyle = '#1e0a14';
  ctx.font = `bold 26px ${FONT}`;
  ctx.fillText('RACE  ▶', 640, 547);
  ctx.fillStyle = PALETTE.muted;
  ctx.font = `15px ${FONT}`;
  ctx.fillText('or press ENTER', 640, 596);
}

function drawCountdown(ctx, world) {
  const n = Math.ceil(world.countdown);
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.text;
  ctx.font = `bold 120px ${FONT}`;
  ctx.shadowColor = PALETTE.neonCyan;
  ctx.shadowBlur = 40;
  ctx.fillText(n > 0 ? String(n) : 'GO!', 640, 380);
  ctx.shadowBlur = 0;
  ctx.fillStyle = PALETTE.muted;
  ctx.font = `20px ${FONT}`;
  ctx.fillText('Lights out in…', 640, 430);
}

function drawPause(ctx) {
  ctx.fillStyle = 'rgba(5, 8, 20, 0.66)';
  ctx.fillRect(0, 0, FIELD.width, FIELD.height);
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.text;
  ctx.font = `bold 56px ${FONT}`;
  ctx.fillText('PAUSED', 640, 330);
  ctx.fillStyle = PALETTE.muted;
  ctx.font = `20px ${FONT}`;
  ctx.fillText('P or ESC to resume  •  R to restart the race', 640, 375);
}

function drawFinish(ctx, world) {
  ctx.fillStyle = 'rgba(5, 8, 20, 0.72)';
  ctx.fillRect(0, 0, FIELD.width, FIELD.height);
  const place = playerPlace(world);
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.gold;
  ctx.font = `bold 64px ${FONT}`;
  ctx.shadowColor = PALETTE.gold;
  ctx.shadowBlur = 30;
  ctx.fillText(place === 1 ? 'YOU WIN!' : 'FINISH!', 640, 200);
  ctx.shadowBlur = 0;
  ctx.fillStyle = PALETTE.text;
  ctx.font = `bold 30px ${FONT}`;
  ctx.fillText(`P${place} of 4  •  Total ${formatTime(world.totalTime)}`, 640, 255);
  ctx.font = `22px ${FONT}`;
  ctx.fillStyle = PALETTE.muted;
  ctx.fillText(`Best lap ${formatTime(world.bestLap)}`, 640, 295);
  ctx.fillStyle = PALETTE.text;
  ctx.font = `18px ${FONT}`;
  world.lapTimes.forEach((t, i) => {
    ctx.fillText(`Lap ${i + 1}: ${formatTime(t)}${t === world.bestLap ? '  ★ best' : ''}`, 640, 335 + i * 30);
  });
  ctx.fillStyle = PALETTE.neonPink;
  roundRect(ctx, 490, 480, 300, 56, 12);
  ctx.fill();
  ctx.fillStyle = '#1e0a14';
  ctx.font = `bold 26px ${FONT}`;
  ctx.fillText('RACE AGAIN  ↻', 640, 517);
  ctx.fillStyle = PALETTE.muted;
  ctx.font = `15px ${FONT}`;
  ctx.fillText('or press R', 640, 566);
}

/** Draw the whole frame for `world` on `ctx`. */
export function render(ctx, world) {
  ctx.save();
  drawBackground(ctx);
  drawScenery(ctx, world);
  drawTrack(ctx);
  drawFloodlightGlow(ctx);
  for (const car of world.rivals) drawCar(ctx, car, false);
  drawCar(ctx, world.player, true);
  if (world.screen === SCREEN_PLAY || world.screen === SCREEN_COUNTDOWN || world.screen === SCREEN_PAUSE) drawHud(ctx, world);
  if (world.screen === SCREEN_TITLE) drawTitle(ctx, world);
  if (world.screen === SCREEN_COUNTDOWN) drawCountdown(ctx, world);
  if (world.screen === SCREEN_PAUSE) drawPause(ctx);
  if (world.screen === SCREEN_FINISH) {
    drawHud(ctx, world);
    drawFinish(ctx, world);
  }
  ctx.restore();
}

/** The clickable rectangles on each screen, for the mouse. */
export function buttonsFor(world) {
  if (world.screen === SCREEN_TITLE) return [{ name: 'start', x: 490, y: 510, w: 300, h: 56 }];
  if (world.screen === SCREEN_FINISH) return [{ name: 'restart', x: 490, y: 480, w: 300, h: 56 }];
  if (world.screen === SCREEN_PLAY) return [{ name: 'pause', x: 1232, y: 664, w: 32, h: 32 }];
  if (world.screen === SCREEN_PAUSE) return [{ name: 'resume', x: 490, y: 420, w: 300, h: 56 }];
  return [];
}
