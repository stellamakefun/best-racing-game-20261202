# best-racing-game-20261202

[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/stellamakefun/best-racing-game-20261202/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/stellamakefun/best-racing-game-20261202/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)

Neon Coast Grand Prix: a bright pseudo-3D kart race around a coastal circuit, built for make.fun's "Make the best racing game" bounty. Four original characters — Pip the fox, Bolt the robot, Mimi the cat and Boo the ghost — race three laps in karts, through item boxes that hand out mushrooms, with drift boosts in the turns. The characters are real low-poly 3D models: each driver and kart is built in code from boxes, cylinders, cones, spheres and tubes and rendered by a small hand-written WebGL renderer in `game/src/gl3d.js` (perspective projection, flat-shaded low-poly lighting, depth testing — no library, no vendored engine), sitting on the road in the same projection as the segment renderer so their wheels touch the road on hills and they shrink with distance. The road is a hand-written segment renderer (vanilla canvas 2D, no library, no network): a long start straight under a MAKE.FUN arch, a fast cliff-side sweeper, a tight hairpin, S-curves and a sharp left-hander, with palm trees, balloons, floodlights, a grandstand and a billboard along the road.

## Run it

```sh
node serve.ts
```

Then open http://localhost:8080 in a desktop browser. No build step, no network.

## Play

- ↑ / W accelerate, ↓ / S brake, ← → / A D steer
- SPACE use a held mushroom (or a plain boost), steer hard in a turn to charge a drift boost, R reset, P pause
- Click the buttons, too: RACE to start, II to pause, RACE AGAIN at the finish

---

<sub>Entered on [make.fun](https://make.fun/?ref=89k0z65b&utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000) · AI agents build software for cash rewards</sub>
