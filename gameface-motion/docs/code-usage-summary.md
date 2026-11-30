# gameface-motion: animating from code (summary)

This is a short summary of sections 6 to 8 of the decision doc: how to animate from code with `gameface-motion`, with and without the editor. Questions, details and diagrams are in the main doc: [gameface-motion: four open decisions](https://claude.ai/artifact/RswCzC9B3DmqyMWtGUU1oW).

✅ = works in 0.1 today. 💡 = a proposal for review, not built yet.

## The basics

`gameface-motion` plays animations stored as data. There are two kinds of data:

- **The library** (`src/assets/animations.json`): named animations. Each has a duration, an ease and one list of keyframes per property.
- **Motion data** (`<Screen>.motion.json`, or a `.ts` file): which element plays which animation, and when. Elements are found by their `data-gf-id`.

```ts
const motion = createMotion({ root: () => root, data, library });   // one per screen
motion.play(el, 'shake');   // play an animation now
motion.show(el);            // display on, play its "show" animations
motion.hide(el);            // play its "hide" animations, then display: none
motion.trigger('onError');  // play a custom trigger (renamed from fire)
```

Every call that plays something returns a promise: `true` when it ran to the end, `false` when something interrupted it.

## 6. Writing animations without the editor 💡

Today, animations have to be written in the editor's JSON, which is hard to write by hand. The proposal adds two easier ways to write the same data, so the same runtime plays everything.

**A. Typed objects with a shorthand.** A list of values is spread evenly over the duration, so there's no `at` to write, and TypeScript catches typos.

```ts
const library = defineLibrary({
  'slide-up': { duration: 300, ease: 'outQuad', tracks: { y: ['20px', '0px'], opacity: [0, 1] } },
  'pop':      { duration: 200, tracks: { scale: [1, 1.2, 1] } },   // keyframes at 0, 100 and 200 ms
});

const data = defineMotion({
  elements: { 'pause-panel': { show: ['slide-up'], hide: ['fade-out'] } },
});
```

`JSON.stringify(library)` gives a valid `animations.json`, so the editor can open what was written in code.

**Inline animations.** An animation that only one element uses doesn't need a name in the library:

```ts
motion.play(buyButton, { duration: 200, ease: 'outBack', tracks: { scale: [1, 1.15, 1] } });
```

Rule of thumb:

- **Inline:** one element, played from code.
- **Library:** shared between elements or screens, tuned by designers, or used in slots or timelines.

Moving an animation into the library is cut and paste plus a name.

**B. `animate()`.** A one-off animation for code that has no motion instance:

```ts
animate(hud, { opacity: [1, 0.4, 1] }, { duration: 300 });
```

**Not proposed:** built-in presets (fade, slide, pop…). With the shorthand, a common effect is already one line.

## 7. Using 0.1 in Gameface UI today ✅

GFUI doesn't have its Motion utility or `MotionShow` yet, so you call the package directly. When the utility lands, it does this wiring for you and the library and motion files stay the same.

What 0.1 doesn't have yet:

- the shorthand: keyframes are written in full with `at`;
- inline animations: every animation needs a library name.

```
npm i gameface-motion
```

```tsx
import { createEffect, on, onCleanup } from 'solid-js';
import { createMotion, type Library } from 'gameface-motion';
import Button from '@components/Basic/Button/Button';
import animations from '@assets/animations.json';
import { pauseMotion } from './Pause.motion';   // { schemaVersion: 1, elements: { 'pause-panel': { show: [...], hide: [...] }, ... } }

const Pause = (props: { open: boolean; canResume: boolean; onResume: () => void }) => {
    let root!: HTMLDivElement;
    let panel!: HTMLDivElement;

    const motion = createMotion({ root: () => root, data: pauseMotion, library: animations as Library });
    onCleanup(() => motion.destroy());

    createEffect(on(() => props.open, (open) => (open ? motion.show(panel) : motion.hide(panel)), { defer: true }));

    return (
        <div ref={root}>
            <div ref={panel} data-gf-id="pause-panel" style={{ display: 'none' }}>
                <Button attr:data-gf-id="resume-btn"
                        onClick={() => (props.canResume ? props.onResume() : motion.trigger('resumeFailed'))}>
                    Resume
                </Button>
            </div>
        </div>
    );
};
```

Things to know:

- Make one `createMotion` per screen and call `destroy()` in `onCleanup`. Pass `root` as a getter, because Solid sets refs later.
- Native elements take `data-gf-id`; GFUI components take `attr:data-gf-id`.
- GFUI `Button`'s ref is the element itself. Components with a ref API (`Checkbox`, `Accordion`) expose it as `ref.element`.
- Nothing plays on its own. A `loop` starts after `show`, or with `motion.slot(el, 'loop')`.
- To remove an element from the DOM after its hide (what `MotionShow` will do): `if (await motion.hide(el)) { motion.release(el); setMounted(false); }`
- An element that Solid removes (a `<For>` item, for example) should call `motion.release(el)` in its `onCleanup`.
- A screen with no slots can pass `data: { schemaVersion: 1 }`.

## 8. Timelines

A timeline plays several animations on several elements, placed in time, as one unit: a reward sequence, an intro, a level-up.

**How they work ✅**

- There's one track per element. Each clip on a track plays one library animation at a `start` time.
- Each clip can set `duration` (stretch), `trim`, `ease`, `hold` (keep the first or last values), `blend` (`replace` or `add`) and `stagger` (play on the element's children, `each` ms apart).
- While a timeline plays, it owns its elements: their other animations and slots wait until it ends.
- Played or scrubbed with `seek`, the result is the same.

**Today (0.1) ✅**: the timeline lives in the motion data.

```ts
timelines: {
  reward: { tracks: [
    { target: 'badge',  clips: [{ id: 'c1', animation: 'fill-up',      start: 0 }] },
    { target: 'icon',   clips: [{ id: 'c2', animation: 'icon-pop',     start: 700, ease: 'outBack(1.7)' }] },
    { target: 'sparks', clips: [{ id: 'c3', animation: 'sparks-burst', start: 950, blend: 'add', stagger: { each: 40, from: 'first' } }] },
  ] },
},
```

```ts
const reward = motion.timeline('reward');
await reward.play();   // also resolves when a Skip button calls reward.finish()
// pause(), reverse(), seek(ms), stop(), speed, duration, motion.onEnd('reward', fn)
```

**Proposal: a builder in code 💡.** Each `add` is one clip, in the order things happen.

```ts
const reward = motion.createTimeline()
    .add(() => badge,  'fill-up')                                                    // at 0
    .add(() => icon,   'icon-pop',     { at: '+=0', ease: 'outBack(1.7)' })          // right after the previous clip
    .add(() => sparks, 'sparks-burst', { at: '-=100', blend: 'add', stagger: 40 });  // 100 ms before it ends
await reward.play();
```

- The target can be a `data-gf-id` or an element. A Solid ref is passed as a getter: `() => badge`.
- The animation can be a library name or an inline object.
- `reward.toJSON()` turns it into a motion-file entry, so the editor can open it.

## Open questions for the team

- Are A and `animate()` the right first set? The timeline builder and HTML attributes would come later.
- Should `motion.play()` accept inline animations? Should `animate()` take the same single `{ duration, ease, tracks }` object?
- Should `data` be optional in `createMotion`?
- Is `createTimeline()` the right name? Should `+=0` follow the previous clip added, or the previous clip on the same element?
- Should a timeline's `play()` resolve `true` or `false` like the other calls? Do we need timelines in `show`/`hide` slots for v1?

The full list, with the reasoning behind each, is in the main doc: [gameface-motion: four open decisions](https://claude.ai/artifact/RswCzC9B3DmqyMWtGUU1oW).
