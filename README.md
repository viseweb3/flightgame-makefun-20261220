# Emberline — Canyon Mail Run

[![make.fun](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/viseweb3/flightgame-makefun-20261220/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200/leaderboard)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/viseweb3/flightgame-makefun-20261220/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200)

An original arcade flight game for the Emberline Mail Co. Fly the last
mail run of the day over a desert canyon at dusk — flat-top mesas, a
river gorge, saguaro flats and one lamplit depot strip. Thread **five
lantern arches**, drop **three mail parcels** by parachute onto lit
pads (a live impact sight tells you when to let go), then bring the
cream-and-teal mailplane home and **land before dark**.

Fuel burns fast at full throttle, a gusting evening wind pushes you
sideways, stalls bite if you haul the nose up too slow, and hard
arrivals bend the hull. Land at the depot any time to refuel, repair
and reload parcels — but the daylight clock never stops. Dead-centre
arches, bullseye drops, combo streaks and a greased-on landing score
the most; a ditch in the river, a cartwheel or nightfall end the run.

## Play

Open `game/index.html` in desktop Chrome (it plays offline, no network
request), or serve it:

```sh
node serve.ts        # then open http://localhost:8080
```

| Control | Action |
|---|---|
| Mouse | Steer (bank and pitch follow the pointer) |
| Mouse wheel, Shift / Ctrl | Throttle |
| Arrows or WASD | Fly (Down/S pulls the nose up, like a stick) |
| Space | Drop a mail parcel |
| C or V | Chase view ⇄ cockpit view with lit instruments |
| F | Flaps (slower stall, more drag — for landing) |
| B | Wheel brakes on the ground |
| P / Esc | Pause |
| R | Restart the route |
| M | Sound on/off |
| Enter | Take off / fly again |

The HUD carries a compass ribbon with an objective bearing bug,
airspeed and altitude tapes (with the stall band painted on), a chart
of the canyon with the whole route, fuel/hull/parcel readouts, wind,
and a target diamond with range. The cockpit adds six lit gauges —
knots, altitude, artificial horizon, heading, climb, fuel and
throttle — plus stall, terrain, low-fuel and flap warning lamps and a
stick that tilts with your bank. Engine putter, slipstream, arch
chimes, the delivery bell and the home-before-dark fanfare are
synthesized live with WebAudio; there are no audio or image files and
no libraries.

## How it is built

- `game/` — the playable static game, split by job:
  `game/src/world.js` generates the deterministic canyon country
  (heightfield mesas and gorge, depot strip, arch/drop route, scenery),
  `game/src/render.js` is a hand-rolled 3D projection renderer
  (strata-shaded terrain, arches, drop pads, buildings, the mailplane,
  the lit cockpit), `game/src/hud.js` draws the instruments, chart,
  markers and screens, `game/src/main.js` holds the flight model,
  route logic and input, and `game/src/audio.js` is the synthesized
  sound.
- `main.ts` — Node 22 program that hands the entry in: copies `game/`
  and `screenshots/` to `/output` (or `$MAKEFUN_OUTPUT_DIR`) and writes
  `dossier.json` with `buildDossier` from `vendor/makefun-game.ts`.
- `screenshots/` — four real renders of the game's own code (chase
  view at the River Gate arch, cockpit on final approach, a parcel
  drop over Coyote Wells, the menu), reproducible from `shots.json`
  via the game's `?shot=` scenes.
- `vendor/makefun-game.ts` — the make.fun kit library, copied unchanged.

## License

MIT — see [LICENSE](LICENSE).
