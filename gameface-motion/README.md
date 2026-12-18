# gameface-motion

Library for playing UI animations in Gameface: keyframe animations, show and hide slots, timelines and state
transitions, written in code or loaded from JSON. anime.js supplies the timing, and a write layer
applies the values through the CSS Typed OM.

**Documentation:** <https://frontend-tools.coherent-labs.com/gameface-motion/getting-started/>
(source in [`docs/`](docs/)).

## Installation

```shell
npm i gameface-motion
```

## Usage

```ts
import { createMotion, defineLibrary } from 'gameface-motion';

const library = defineLibrary({
  'slide-up': { duration: 300, ease: 'outQuad', tracks: { y: ['20px', '0px'], opacity: [0, 1] } },
});

const motion = createMotion({ root: () => rootEl, library });
await motion.play(panel, 'slide-up');
```
