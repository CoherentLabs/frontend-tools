/**
 * gameface-motion: an animation library for Gameface.
 *
 * Plays declarative animations (a library of named animations plus each screen's
 * motion data) with anime.js for timing and a write layer that writes the values
 * through the CSS Typed OM. Framework-free.
 */
export { createMotion, animate } from './motion';
export { defineLibrary, defineMotionData, expandAnimation } from './define';
export * from './types';
