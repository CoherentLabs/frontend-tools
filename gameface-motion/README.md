# gameface-motion

The animation runtime of the Coherent Editor (spec decision D-75). It plays animations saved as JSON. anime.js supplies the timing, and a write layer applies the values through the CSS Typed OM, which the benchmark measured as the cheapest path in Gameface.

It doesn't depend on any framework. GFUI's `@components/Utility/Motion` adds the Solid bindings (`createMotion`, `MotionShow`), and the editor's view agent calls `seek` on it directly for scrubbing.

Spec: Coherent Editor spec, 30 Output §13.6 (state transitions), §14 (animations, slots, write layer), §16 (timelines), §23.2–23.3 (runtime API); 20 View §5.7 (seek).

## Install

```
npm i gameface-motion
```

anime.js is a dependency. The ESM build leaves it external, so the app's bundler loads it only once. The UMD build in `dist/` includes it and exposes the global `gamefaceMotion`.

## Use

```ts
import { createMotion } from 'gameface-motion';
import library from '@assets/animations.json';      // §14.1
import motionData from './Pause.motion.json';       // §14.2

const motion = createMotion({ root: () => rootEl, data: motionData, library });

await motion.slot(el, 'show');          // plays On show, then starts the Loop slot
await motion.hide(el);                  // plays On hide, then display: none
await motion.trigger('onDamage');       // custom trigger on every element with that slot
await motion.transition('Tabs', 'Audio', 'Video'); // Smart animate; the caller switches the class
await motion.timeline('badge-unlock').play();

// Editor scrubbing
motion.seek({ timeline: 'badge-unlock' }, 350);
motion.seek({ animation: 'slide-up', el }, 120);
motion.clearMotion();

motion.release(el);                     // the element is being removed (GFUI calls this on cleanup)
motion.destroy();                       // on unmount
```

`play`, `slot`, `trigger`, `show`, `hide` and `transition` resolve to `true` when everything ran to its end and to `false` when something interrupted it (stopped, cleared, or a hide reversed by a show). `hide` sets `display: none` only on `true`, and `MotionShow` should unmount only on `true`.

`release(el)` cancels the element's clips in playing timelines (the rest keeps playing), stops its other animations and drops what the runtime keeps for it. GFUI's Motion bindings call it when Solid removes an element with a `data-gf-id`. An element removed some other way finishes its clips invisibly and is freed when the timeline ends.

By default, elements are found by `data-gf-id` / `data-gf-iid` inside the root. To find them in portal containers too, pass your own `resolve(id, root)`.

## How it works

| Part | File | Spec |
| --- | --- | --- |
| JSON formats as types | `src/types.ts` | §14.1, §14.2, §16 |
| Keyframes → anime.js segments: `at`, ease per keyframe, `from: "current"`, duration stretch, repeat, alternate | `src/animation.ts` | §14.1, F-211, F-213, F-214 |
| Ease strings, including `steps()`, `cubicBezier()` and `spring()`, which anime.js v4 no longer parses from strings | `src/easing.ts` | F-207 |
| Channels: one set of tweened values shared by a group of elements | `src/write-layer/channel.ts` | §14.4 |
| Writer per element: composes channels (replace / add) and writes through the Typed OM, with strings as the fallback | `src/write-layer/element-writer.ts` | §14.4 |
| Base transforms as parts, or a fixed matrix | `src/write-layer/base.ts`, `src/matrix.ts` | §14.2, F-235 |
| Which properties are written as Typed OM unit values | `src/write-layer/support.ts` | §14.4, D-83 |
| Slots, triggers, show/hide, state transitions, seek | `src/motion.ts` | §13.6, §14.3, §23.2 |
| Timelines: clips, trim, hold, blend, stagger, seek | `src/timeline.ts` | §16, §23.3 |

How values are written:

- **Transform:** one `CSSTransformValue` is kept per element, in the order `translate(x, y)`, then the base parts, then `rotate`, then `scale`. Its components are changed through the value (`value[i]`; the engine copies the objects it was built from) and `set` is called again. Transform values in the JSON are offsets on top of the base.
- **Opacity and the unit properties:** one cached `CSSUnitValue` each.
- **Colours, filters and everything else:** cached strings, written only when they change.
- **Batching:** every element is written at most once per anime.js tick, in a microtask.
- **Gameface bug (cohtml 3.1.2):** a `CSSTransformValue` whose first `set` has a translate of exactly (0, 0) stays broken. The writer uses strings until the element's first non-zero translate.
- **Gameface bug (cohtml 3.1.2 and 3.2.0):** changing a `CSSTranslate`'s `y` inside a `CSSTransformValue` writes `x` instead, and `y` is never drawn. The writer changes `x` in place and puts in a new `CSSTranslate` when `y` (or a unit) changes. Found by the animation bench; covered by a test that checks the drawn box.
- **Scale parts:** Gameface holds `CSSScale` parts as unit values, so they are mutated through `.value`.
- **Timelines:** the timeline is a clock; each clip on each element is a paused anime.js animation the clock seeks. A clip with `trim: { start, end }` plays only that range of its animation (in the animation's own ms), and with hold the element keeps the value at the cut. A clip starting `from: "current"` reads the element as the earlier clips leave it at the clip's start. Where clips overlap on Replace, the clip that started most recently wins, and the order in `clips` breaks ties.
- **Skewed base:** a base given as `matrix` / `matrix3d` is a `CSSMatrixComponent` holding a `DOMMatrix`. It's tested on cohtml 3.1.2.1 and 3.2.0.12 and draws the same as the transform string. Engines without these classes use the string path.

## Not done yet

- Absolute transform tracks (`relative: false` on `x` / `rotate` / `scale`). They play as relative, with a warning.
- Text tracks (counting numbers). Left for a separate task that designs them with the editor.
- Perf checks against the benchmark numbers (§14.4, perf-lab results).

## Develop

```
npm i
npm run build        # esm/ (bundlers) and dist/ (UMD + types)
npm run typecheck
npm test             # builds, serves on :54322 and runs tests/specs in Gameface
```

The tests use [gameface-e2e](../e2e) and need `GAMEFACE_PATH` (the Player.exe), set in the environment or in `frontend-tools/.env`.
