# Animation bench run, 2026-11-26

`gameface-motion` 0.1 measured in the Gameface animation bench next to the ways it was chosen against. Player 3.2.0.12, 1920×1080, vsync on, 132 runs (3 repeats), 0 failed.

The original bench numbers came from cohtml 3.2.0.2 on another machine, so they can't be compared directly with these. Every way of animating in this run was measured on the same machine and Player, so they compare fairly with each other.

| File | What it is |
| --- | --- |
| `results.md` | The bench's report: per scenario and element count, ms per frame by phase, trigger cost, GC and allocations |
| `summary.json` | The same numbers as data |
| `adapter-gameface-motion.js` | The bench adapter for `gameface-motion` (goes in `bench/adapters/`) |
| `sweep.log` | The run log |

## How to run it again

1. Copy the bench: the animations folder from the perf-lab author.
2. Extract the perf lab next to it: `git archive origin/performance-lab gameface-performance-lab | tar -x`, then run `npm i --omit=dev` inside it.
3. Point the bench's `lib/lab.js` at the extracted lab. It is hard-coded to `D:/repos/...`.
4. Set up the adapter:
   - copy `adapter-gameface-motion.js` to `bench/adapters/gameface-motion.js`;
   - copy `dist/gameface-motion.js` to `vendor/`;
   - add the candidate to `CANDIDATES` in `bench/scenarios.js`: `"gameface-motion": { label: "gameface-motion 0.1", libs: ["../vendor/gameface-motion.js"] }`.
5. Run it:

   ```
   node tools/smoke.js gameface-motion raf-tom
   node run.js --c gameface-motion,anime-tom,raf-tom,css-keyframes,anime --s xform,multitrack,interrupt,concurrent,color --n 100,500 --repeats 3 --player <Player.exe>
   node tools/report.js
   ```
