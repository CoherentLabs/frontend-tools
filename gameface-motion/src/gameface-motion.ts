/**
 * gameface-motion: the animation runtime of the Coherent Editor (spec D-75).
 *
 * Plays declarative JSON animations (`src/assets/animations.json`,
 * `<Name>.motion.json`) with anime.js for timing and a write layer that writes
 * the values through the CSS Typed OM. Framework-free; GFUI's
 * `@components/Utility/Motion` adds the Solid bindings.
 */
export { createMotion, animate } from './motion';
export { defineLibrary, defineMotion, expandAnimation } from './define';
export { createTimelineRunner, type TimelineContext } from './timeline';
export { buildAnimation, type BuiltAnimation } from './animation';
export { resolveEase } from './easing';
export { getWriter, ElementWriter } from './write-layer/element-writer';
export { createChannel, type Channel } from './write-layer/channel';
export { flush } from './write-layer/scheduler';
export * from './types';
