# DAWNLIGHT COURIER — thread 116 sky-rings over 8 waking villages: 24 sorties, mail drops, graded landings, 18 upgrades

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/iqbalrebel27/dawnlight-courier-24/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/iqbalrebel27/dawnlight-courier-24/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard)

You are the dawn post pilot of a river valley that is still half asleep.
Fly the red-and-cream biplane through the golden sky-rings: **every ring
you thread lights the lamps of the village below and pushes the sun up
the DAWN meter** — the whole valley visibly wakes as you fly.

## The valley, in honest numbers

- **8 named villages** — Emberford, Ternwick, Millow, Saffronby,
  Larkspur, Bellmarsh, Quillhaven, Dawnspire — each with a clock tower,
  lamplit windows and terracotta roofs along a bending river.
- **116 sky-rings** across **24 sorties** (8 villages × 3 mission types): **Ring Run** (thread
  the full hoop course), **Mail Drop** (parachute the sack onto the
  beacon, then land), **Dawn Landing** (three rings, then a graded
  touchdown). Sorties unlock in order; progress persists in
  `localStorage` and never resets.
- **18 upgrades** (6 parts × 3 tiers: engine, wings, fuel tank, hull,
  rudder, lamp), bought with stamps on the mission board. Every tier
  changes a real flight number — top speed, stall speed, fuel capacity,
  damage taken, turn rate, ring bonus.

## Flying

Real flight discipline, forgivingly tuned: throttle and pitch trade
speed for height, banking turns the nose, flying too slow stalls (with
a warning and a dropping nose), wind gusts push you off line, fuel
burns faster at full throttle, and clipping a hoop rim or a rooftop
bends the hull. Ring chains build a ×1–×5 combo. Landings are graded
S/A/B/C on glide softness, centreline and pace; arriving too fast, too
steep or off the strip ends the sortie in the terraces.

| Control | Action |
| --- | --- |
| Mouse | Steer (bank + pitch) |
| A/D or ←/→ | Roll |
| ↑/↓ | Pitch |
| W/S, Shift/Ctrl, wheel | Throttle |
| Space | Drop the mail sack |
| C | Chase / cockpit camera |
| 1–3 | Pick mission type |
| B | Mission board (click a part to upgrade) |
| P / M / R | Pause / mute / restart |
| Enter | Fly / next sortie |

The HUD always shows altitude, speed, heading, the active ring with
distance and an edge arrow when it is behind you, the DAWN meter,
fuel, hull and a parchment valley chart. The valley itself is layered
for depth: an offset chase camera flies the biplane on a diagonal
into each ring while rotated terrace plots, a ribbon river and the
villages converge past it; fogged snow ridges, crop rows and
hedgerows, poplar avenues, dirt roads, cloud shadows, a golden
course ribbon with a light beam from the active ring to the waking
village, and a home strip with threshold keys, a painted 24,
touchdown bars, approach lights, PAPI glide lights and a hangar. Press **B** for
the full-screen mission board — valley chart, all 24 sorties and the
18 upgrade cards. Sound is synthesized WebAudio — engine hum, ring
chimes, mail whistle, landing thud. No audio files, no network: open
`game/index.html` in desktop Chrome and fly.

## Structure

- `game/src/world.js` — villages, sorties, upgrades, ring courses, scenery
- `game/src/flight.js` — flight model: lift, stall, bank-to-turn, landing grades
- `game/src/render.js` — valley renderer, chase/cockpit cameras, HUD
- `game/src/audio.js` — synthesized engine and effects
- `game/src/main.js` — state, input, mission flow, screenshot staging
- `main.ts` — make.fun hand-in (Node 22, standard library only)
- `verify.mjs` — counts, physics simulation, dossier determinism,
  headless-browser input test and screenshot regeneration

Run the checks with `node verify.mjs`. MIT licensed.
