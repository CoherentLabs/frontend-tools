/**
 * gameface-motion: an animation library for Gameface.
 *
 * Plays declarative animations (a library of named animations plus each screen's
 * motion data) with anime.js for timing and a write layer that writes the values
 * through the CSS Typed OM. Framework-free.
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
