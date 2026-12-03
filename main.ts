// Neon Coast Grand Prix, a best-racing-game entry (Node 22, standard library only):
// the game is this directory's game/ folder, plain static files a desktop browser
// loads offline (game/index.html and its ES modules, no library and no network
// request), and this program hands it in. It copies game/ and screenshots/ from
// beside this file to /output and writes /output/dossier.json, the summary the
// judge reads, with the vendored make.fun library.
//
// The game: a bright pseudo-3D kart race around a coastal circuit, in the
// style of the classic arcade kart racers but with original characters — Pip
// the fox, Bolt the robot, Mimi the cat and Boo the ghost, each now a real
// low-poly 3D model: a solid driver and kart built in code from boxes,
// cylinders, cones, spheres and tubes, and rendered by a small hand-written
// WebGL renderer in game/src/gl3d.js (perspective projection, flat-shaded
// low-poly lighting, depth testing — no library, no vendored engine). Every
// kart has a body, seat, rear wing, four cylinder wheels, twin exhaust
// pipes and a number plate with its number; every driver has a torso,
// helmet with visor or dome, arms and white gloves on a steering wheel, and
// character features — Pip's pointy ears, snout-side whiskers and bushy
// tail, Bolt's boxy robot head with antenna, visor and shoulder plates,
// Mimi's cat ears, bow and whiskers, Boo's wavy ghost sheet and scalloped
// hem. The wing is a small low spoiler (420 wide, mounted at y 265, below
// the shoulders) and the driver sits raised, arms angled out to white
// gloves flanking the torso, so the full upper body shows from the chase
// camera and the whole kart fits in frame (ears top ~357, plate bottom
// ~626); the seat is small and low, so the driver's torso — not a dark
// slab — is the back you see. The karts sit on the road in the same
// renderer, so their wheels touch the road on hills and they shrink with
// distance; they lean when turning. The road itself stays the existing
// pseudo-3D segment renderer. Four karts, three laps, item boxes (mushroom
// lap and best times, and a finish screen. Keyboard and mouse. The road is a
// hand-written segment renderer (vanilla canvas 2D, no library, no network):
// a long start straight under a MAKE.FUN arch, a fast cliff-side sweeper, a
// tight hairpin, S-curves and a sharp left-hander, with palm trees, balloons,
// floodlights, a grandstand and a billboard along the road. The screenshots in
// screenshots/ are real renders of this game's own code: 1-start is the title
// screen, 2-play is lap 2 on the cliff sweeper, 3-twisty is lap 2 in the
// S-curves, 4-end is the finish screen after a won race (all staged with
// ?shot= in the page's URL).
//
// Serve it locally with `node serve.ts`, then open http://localhost:8080.
// Controls: arrows/WASD to drive, Space to use a held mushroom (or a plain
// boost), steer hard in a turn to charge a drift boost, R to restart, P to pause.
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, DOSSIER_MAX_BYTES, DOSSIER_MAX_IMAGES, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });

// The scorer's own caps: only text_max_bytes shapes the bytes; the others refuse an
// entry the scorer would refuse (more than 4 screenshots or one over 256 KiB; more
// than 993 files in game/ or 48 MiB of game files in all).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: DOSSIER_MAX_IMAGES, max_bytes: DOSSIER_MAX_BYTES },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};
try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`main.ts: no dossier.json written: ${err.message}`);
  process.exitCode = 1;
}
