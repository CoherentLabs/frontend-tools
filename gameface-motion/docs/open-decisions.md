# gameface-motion: four open decisions

`gameface-motion` is the package that plays the editor's animations in Gameface (spec D-75). The animations are saved as JSON: an animation library in `src/assets/animations.json` and per-screen `<Name>.motion.json` files. Most of the package is built and tested. Four points need a decision from the team before they can be finished, because the spec either doesn't cover them or covers them in a way that doesn't quite work.

**What you need to do:** read the summary, then the section for any point you have an opinion on, and answer the question at the end of that section.

---

## Summary

| # | Topic | In one line | What the spec says | Recommendation |
| --- | --- | --- | --- | --- |
| 1 | [Text tracks (counting numbers)](#1-text-tracks-counting-numbers) | A number on screen that counts up or down, e.g. a score going 0 → 1500 | One line: "text is written only when it changes". No JSON format, no editor UI, no API. | Add a `text` track to the animation format, plus a binding handler `gf-count` that plays it when the data changes. |
| 2 | [Clip trim](#2-clip-trim-and-splitting-a-clip) | Cutting a clip short in the timeline editor | Alt-drag sets `trim`, which cuts the end of the clip. | Keep trim for the end, add a trim for the start, and add **Split at playhead**. Two small runtime fixes found along the way. |
| 3 | [Absolute transform values](#3-absolute-transform-values) | "Rotate *to* 0°" instead of "rotate *by* −12°" | Allowed per keyframe (`relative: false`). | Support it for rotate and scale, per property rather than per keyframe. The editor greys the option out on the few elements where it can't work. |
| 4 | [Element removed while a timeline plays](#4-element-removed-while-a-timeline-plays) | A star disappears in the middle of the reward animation | Only that element's clips are cancelled. | GFUI tells the runtime when it removes an element (`motion.release(el)`). Agreed already; listed so everyone knows what changes. |

A few terms used throughout:

- **Track (in an animation):** the keyframes of one property, e.g. all the `opacity` keyframes of "Fade in".
- **Timeline:** the video-editor-like view where several animations play on several elements at set times. Each element is a row (a *track*), and each animation on it is a block (a *clip*).
- **Base transform (`base`):** the rotate/scale/skew the element has in the design, before any animation. A card designed tilted at 12° has `base: { rotate: "12deg" }`.
- **Relative / absolute:** a relative value is added on top of the element's own value ("move 20px up from where you are"); an absolute value is the final value ("be at 0°").
- **Write layer:** the part of the runtime that writes the animated values to the elements, as cheaply as Gameface allows (spec §14.4).

---

## Contents

1. [Text tracks (counting numbers)](#1-text-tracks-counting-numbers)
2. [Clip trim and splitting a clip](#2-clip-trim-and-splitting-a-clip)
3. [Absolute transform values](#3-absolute-transform-values)
4. [Element removed while a timeline plays](#4-element-removed-while-a-timeline-plays)
5. [What changes where, at a glance](#5-what-changes-where-at-a-glance)

---

## 1. Text tracks (counting numbers)

### What it is

A number in the UI that animates by counting instead of jumping. Game UIs are full of these:

| Example | From → to | Format |
| --- | --- | --- |
| Score after a match | 0 → 15 230 | thousands separator: `15,230` |
| XP gained | +0 → +250 | prefix `+`, suffix ` XP`: `+250 XP` |
| Gold after a sale | 1 200 → 1 450 | thousands separator, coin icon next to it |
| Health dropping after a hit | 100 → 64 | integer |
| Loading screen | 0 → 100 | suffix `%`: `73%` |
| Match countdown | 10 → 0 | integer, linear ease, 10 s |
| Speedometer | 0 → 187.5 | one decimal: `187.5 km/h` |

### What the spec covers today

Only one line, in §14.4 (the write layer): "**Text** (counting numbers) is written only when it changes." Not covered:

- how a counting animation is described in the JSON;
- where the end number comes from;
- how the number is formatted;
- how the editor shows it, and what triggers it.

### Why it needs its own design

Two things make counting different from every other animated property:

1. **The end value usually isn't known when the animation is designed.** A designer makes "Score count-up" once. The score itself comes from the game at runtime: 15 230 in one match and 4 100 in the next. An opacity animation always ends at `1`; a score animation ends wherever the game says.
2. **The value is text, not a style.** It's written to the element's text, not to `transform` or `opacity`. In Gameface, the text is also often filled by data binding (`data-bind-value="{{player.score}}"`). If the animation and the data binding both write the text, they fight, and the binding wins on the next sync.

Why bother with a runtime feature instead of letting each developer write a counting loop: a hand-written loop sets the text on every frame, even when the shown number doesn't change (0.2 → 0.4 → 0.6 all show "0"). Changing text makes Gameface redo the text layout, so this costs time on every frame. The write layer writes only when the *formatted* string changes, and the result can also be previewed and scrubbed in the editor like every other animation.

### Proposal

**a) A `text` track in the animation format.** It uses normal keyframes, so eases, duration, stretch, seek and timelines all work as they do for other properties:

```json
"score-count-up": {
  "duration": 800,
  "ease": "outQuad",
  "tracks": {
    "text": [
      { "at": 0,   "from": "current" },
      { "at": 800, "to": "@value" }
    ]
  },
  "text": { "decimals": 0, "thousands": ",", "prefix": "", "suffix": "" }
}
```

- `from: "current"` starts from the number the element shows now. The runtime reads it from the text, ignoring the prefix, suffix and separators.
- `to` is a fixed number, or **`"@value"`**: a value given when the animation plays.
- The `text` block on the animation sets the format: decimals, thousands separator, prefix and suffix.

**b) Playing it from code** passes the value:

```ts
motion.play(scoreEl, 'score-count-up', { value: 15230 });
motion.fire('onScore', 'score01', { value: 15230 });   // custom trigger, same idea
```

**c) Playing it from data binding**, which is how most games would use it, through a custom binding handler like the existing `gf-visible`:

```html
<div data-gf-id="score01" data-bind-gf-count="{{player.score}}"></div>
```

When `player.score` changes, the handler plays the element's **On change** animation, counting from the shown number to the new value. The first time, it just writes the value. In the editor this would be a new slot, **On value change**, available on text elements bound to a number.

**More examples in this format:**

```json
"xp-gain":    { "duration": 600,   "ease": "outCubic", "tracks": { "text": [{ "at": 0, "to": 0 }, { "at": 600, "to": "@value" }] },
                "text": { "prefix": "+", "suffix": " XP" } }

"countdown":  { "duration": 10000, "ease": "linear",   "tracks": { "text": [{ "at": 0, "to": 10 }, { "at": 10000, "to": 0 }] },
                "text": { "decimals": 0 } }

"speed":      { "duration": 300,   "ease": "outQuad",  "tracks": { "text": [{ "at": 0, "from": "current" }, { "at": 300, "to": "@value" }] },
                "text": { "decimals": 1, "suffix": " km/h" } }
```

The countdown has no `@value`: it always counts 10 → 0, so it can be designed and previewed fully in the editor.

### Rules

- An element with `gf-count` must not also use `data-bind-value` for the same text. The editor offers one or the other: "Bound value" or "Bound value, counting".
- Rounding: the shown number is rounded to `decimals`; the text is written only when the rounded, formatted string changes.
- Interrupted counting: a new value while counting starts again from the number currently shown, so there's no jump.
- In the editor, an animation using `@value` previews with a sample value typed in the animation editor (default 1000).

### Differences from the spec

All of it is new. The spec has only the write rule in §14.4, which this follows. To add to the spec:

- the `text` track and the `text` format block (§14.1);
- `"@value"` and the extra argument to `play` / `fire` (§14.1, §23.2);
- the `gf-count` binding handler (§10.3, next to `gf-visible`);
- the **On value change** slot (§14.3, User Flow 4.7);
- the editor rule "Bound value, counting" (User Flow, Bindings).

### Questions for the team

1. Is a `text` track with `@value` the right shape, or should counting be only a binding option ("count when it changes", with a duration and ease) and not an animation at all?
2. Do we need formats beyond decimals, thousands, prefix and suffix, e.g. time (`01:23`) or localised separators?
3. Is the `gf-count` binding handler acceptable, or should the game send the trigger itself?

---

## 2. Clip trim and splitting a clip

### What the spec says

In the timeline editor, each animation on an element is a clip, a block on that element's row. The spec (§16, F-214) gives two ways to change its length:

```
Original clip, animation "sparks-burst" (600 ms):
|■■■■■■■■■■■■■■■■■■■■■■■■|              0 ……………………… 600 ms of the animation

Drag the right edge  → STRETCH (duration: 900)
|■ ■ ■ ■ ■ ■ ■ ■ ■ ■ ■ ■ ■ ■ ■ ■|        the whole animation, played slower

Alt-drag the right edge → TRIM (trim: 400)
|■■■■■■■■■■■■■■■■|                      0 ……… 400 ms of it, at normal speed; the rest is cut off
```

So in the spec, **trim only cuts the end**, like cutting the end off a video clip. Stretch works today; trim is stored in the JSON but the runtime ignores it.

### Does it switch animations?

This was the question raised: if you cut an animation in two and place the halves one after another, does the timeline switch between them while playing?

**Two different animations one after another already work.** Put "slide-in" from 0 to 300 ms and "wobble" from 300 to 700 ms on the same element. The element slides in, and at 300 ms it switches to the wobble:

```
element "badge"   |slide-in ■■■■■■|wobble ■■■■■■■■■■|
                  0               300               700 ms
```

**But trim on its own doesn't make two clips.** Trim shortens one clip. To get two halves, the editor needs a **Split** command, like the razor tool in a video editor. It doesn't exist in the spec. The spec also can't describe the second half, because the second half has to start in the *middle* of the animation, and the spec only has a way to cut the end, not the start.

```
Split "sparks-burst" at 250 ms:

before:  |■■■■■■■■■■■■■■■■■■■■■■■■|
after:   |■■■■■■■■■■|■■■■■■■■■■■■■■|
          clip A      clip B
          plays 0–250 plays 250–600 of the same animation
```

Played together, A and B look exactly like the uncut clip. After splitting, you can:

- move B later, leaving a pause in the middle ("burst, wait, finish");
- give B its own ease or stretch;
- delete B, which is the same as trimming the end;
- swap B's animation for another one, so the element switches animations at that point.

### Proposal

1. **Trim both ends.** Replace the single `trim` number with a start and an end, in the animation's own time:

   ```json
   { "id": "c3", "animation": "sparks-burst", "start": 1050, "trim": { "start": 0, "end": 400 } }
   ```

   Alt-drag the right edge sets `trim.end` (as the spec has now); Alt-drag the left edge sets `trim.start`.
2. **Split at playhead** (right-click a clip, or `S`): makes two clips of the same animation, `A { trim.end: t }` and `B { start: A.start + t, trim.start: t }`.
3. **After a trim, the element holds the value at the cut** (with Hold: After), like a paused video, not the animation's real last value. This answers the question the spec leaves open.

### Two runtime issues found while looking at this

These need fixing whatever is decided above:

- **"From current" in a timeline reads the value too early.** If clip B starts with `from: "current"`, the runtime takes "current" when the whole timeline starts, not when B starts. So B would start from the element's value at 0 ms instead of where A left it. Fix: take it at the clip's start. The editor can compute this because it knows every clip.
- **Which clip wins when two overlap on Replace.** The spec says "the top clip wins". The runtime currently takes "top" to mean *later in the track's list of clips* in the JSON. Example of the problem: A runs 0–300 with Hold: After, so its values stay until the end, and B runs 300–700. If B comes before A in the list, A keeps winning after 300 ms and B is invisible. Proposal: **the clip that started most recently wins**, and the list order breaks ties at the same start time. That's what users of video editors expect, and it makes split-and-swap work regardless of the order in the file.

### What changes

| Where | Change |
| --- | --- |
| Spec §16, F-214, `Clip` type, `Timelines.setClip` | `trim: number` becomes `trim: { start?, end? }`; add Split; define "which clip wins"; hold after a trim = value at the cut |
| Editor UI | Alt-drag on both edges; **Split at playhead** command; the clip draws its trimmed parts dimmed |
| Runtime (gameface-motion) | Play only the trimmed range; "from current" taken at the clip's start; newest clip wins |

### Questions for the team

1. Do we want Split, or is trimming the end (as in the spec) enough for now?
2. Is "the clip that started most recently wins" right, instead of list order?

---

## 3. Absolute transform values

### What it is

By default, move, rotate and scale in an animation are **relative**: added on top of what the element already has. Opacity and colours are always absolute. This is what makes one animation reusable on any element:

```
"slide-up": y from 20px to 0px, relative

element at the top of the screen     → starts 20px below its spot, ends on it
element at the bottom of the screen  → same, 20px below its own spot
```

An **absolute** value is the final value, whatever the element has: "end at exactly 0°", "end at exactly scale 1". The spec allows it per keyframe (`relative: false`, F-211), but there's no editor UI for it yet and the runtime plays it as relative, with a warning.

### When you'd want it

**Example 1: straighten tilted cards.** Three cards in a hand are designed tilted: −8°, 0° and 12°. Hovering one straightens it.

| Card | Design tilt | Relative "straighten" needs | Absolute "straighten" |
| --- | --- | --- | --- |
| Left | −8° | rotate **+8°** | rotate **to 0°** |
| Middle | 0° | rotate **0°** | rotate **to 0°** |
| Right | 12° | rotate **−12°** | rotate **to 0°** |

With relative values you need three animations, one per tilt. With absolute values one animation, "rotate to 0°", works for every card.

**Example 2: reset scale.** A button is designed at scale 0.9 so it looks pressed. "Pop to normal size" should end at scale 1. Relative: "×1.11". Absolute: "to 1".

**Example 3: move (x / y), where it makes no difference.** The design never has a translate: position comes from the layout, and only animations move elements. So "y to 0px absolute" and "y to 0px relative" are the same thing: the element's normal place. Absolute only matters for **rotate** and **scale**.

### Why it's tricky

The element's own tilt stays in place while the animation runs; the animation's rotate is added after it:

```
what Gameface draws =  [animation move] [element's own tilt] [animation rotate] [animation scale]
right card:            [ … ]            [ rotate 12° ]       [ rotate ? ]       [ … ]
```

To end at 0°, the runtime must play `rotate(−12°)`, so it subtracts the element's tilt. For scale it divides.

This works in all simple cases:

| Element's own transform | Absolute rotate | Absolute scale |
| --- | --- | --- |
| none | ✅ | ✅ |
| rotate | ✅ subtract | ✅ divide |
| uniform scale (same on x and y) | ✅ | ✅ divide |
| rotate + uniform scale | ✅ | ✅ |
| different scale on x and y | ⚠️ only if the animation doesn't rotate | ✅ divide per axis |
| skew, 3D rotate (rotateX / rotateY), or a matrix | ❌ | ❌ |

The last rows fail for a mathematical reason: a skewed or stretched element can't be "un-skewed" by adding a rotate or a scale. Cancelling it needs a matrix inverse, which Gameface's `DOMMatrix` doesn't have, and even then the result can't be written as "rotate + scale". These elements are rare in game UIs: an element designed skewed, or stretched and then rotated.

### Options

**A. Support absolute rotate and scale in the runtime; the editor blocks the rare cases.** *(recommended)*
- One "straighten" animation works on every card.
- On an element in the ❌ rows, the editor greys out **Absolute** with the reason ("This element is skewed; absolute rotate can't be used. Use a relative value.").
- If such an animation is still played on such an element (e.g. the element was skewed later), the runtime plays it as relative and logs a warning.

**B. No absolute values in the runtime; the editor converts them.** The editor shows "to 0°" but saves "−12°".
- The runtime stays simpler.
- But the saved value only fits the element it was authored on, so example 1 needs three animations again. That defeats the reason absolute exists.

**C. Drop absolute values from the spec.** Everything is relative and designers do the maths. Simplest, but the card example has no clean solution.

### One more change: per property, not per keyframe

The spec puts `relative` on each keyframe, so one track could mix them: "start relative at +10°, end at absolute 0°". That's hard to explain in the UI and hard to preview. Proposal: **one switch per property track** in the animation editor ("Rotate: Relative | Absolute"), stored on the track:

```json
"tracks": {
  "rotate": { "absolute": true, "keyframes": [{ "at": 0, "from": "current" }, { "at": 250, "to": "0deg" }] }
}
```

Plain arrays stay valid and mean relative, so existing files don't change.

### What changes

| Where | Change |
| --- | --- |
| Spec §14.1, F-211, `Keyframe` / `AnimationDef` types, `Animations.setKeyframe` | `relative` moves from the keyframe to the track (`absolute: true`); absolute only for rotate / scale (x / y are the same either way); list the element bases it can't work on |
| Editor UI (animation editor) | A **Relative / Absolute** switch on rotate and scale rows; greyed out with the reason on elements in the ❌ rows; **Used by** warns if the animation is used on such an element |
| Editor (recording) | Unchanged: recording keeps writing relative values (spec §20, F-146) |
| Runtime | Subtract / divide by the element's base for absolute tracks; warn and fall back to relative otherwise |

### Questions for the team

1. Option A, B or C?
2. Per property track (proposed) or per keyframe (spec)?

---

## 4. Element removed while a timeline plays

### What it is

A timeline animates several elements together. Example: the end-of-match reward screen, with the badge flying in, the title fading in and three stars popping one after another. While it plays, the game removes one of the elements: the third star, because the player earned only two.

```
badge   |fly-in ■■■■■■■■|
title         |fade ■■■■■■|
star 1              |pop ■■■|
star 2                  |pop ■■■|
star 3                      |pop ■■■|   ← removed at 500 ms
        0            500              1200 ms
```

### What the spec says, and what works today

The spec (§16, F-220): "an element removed while it plays has only its clips cancelled". Today:

- ✅ The timeline keeps playing; the badge, title and other stars are not affected.
- ✅ Nothing breaks or throws.
- ⚠️ The removed star's animation keeps being computed, invisibly, until the timeline ends. That's wasted work, though small, and it stops at the end of the timeline. The memory is freed afterwards.

### Why it isn't automatic

The runtime has to find out the element is gone. It could watch the whole page for removed elements (a `MutationObserver`), but that costs a little on every DOM change, all the time, to catch a rare case. In the editor's projects, GFUI (Solid) does almost all adding and removing of elements and already knows exactly when it removes one.

### What we agreed

- **gameface-motion** gets a new method, `motion.release(el)`. It stops that element's clips in any playing timeline, stops its other animations, and drops what the runtime keeps for it. The rest of the timeline continues.
- **GFUI's Motion bindings** (`@components/Utility/Motion`) call `motion.release(el)` when Solid removes an element with a `data-gf-id`, from the element's cleanup. Nobody has to write anything by hand.
- Elements removed by plain JS outside GFUI behave as today: the animation finishes invisibly, then everything is freed.
- An element **added** while the timeline plays joins on the next play (already so in the spec, and works).

### What changes

| Where | Change |
| --- | --- |
| gameface-motion | New `release(el)` on the Motion interface |
| GFUI | Motion bindings call `release` on element cleanup |
| Spec §16, §23.2 | Name `release(el)` and say GFUI calls it; elements removed outside GFUI finish their clips invisibly |

Nothing to decide here; it's listed so everyone knows.

---

## 5. What changes where, at a glance

| Topic | Spec | Editor UI | gameface-motion | GFUI |
| --- | --- | --- | --- | --- |
| 1. Text tracks | new format, `@value`, `gf-count`, On value change slot | On value change slot; "Bound value, counting"; sample value for preview | `text` track, formatting, write only on change, `play` / `fire` take values | `gf-count` binding handler |
| 2. Trim and split | `trim: { start, end }`, Split, newest clip wins, hold at the cut | Alt-drag both edges, Split at playhead | play trimmed ranges; "from current" at clip start; newest clip wins | — |
| 3. Absolute values | per-track `absolute`, rotate / scale only, unsupported bases listed | Relative / Absolute switch, greyed with reason | subtract / divide the base | — |
| 4. Removed elements | name `release(el)` | — | `release(el)` | call it on cleanup |
