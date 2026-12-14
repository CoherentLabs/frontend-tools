/* global gamefaceMotion */
/* eslint-disable no-unused-vars */

// Fixtures: an animation library and motion data (slots, states, timelines).
const library = {
    schemaVersion: 1,
    animations: {
        'slide-up': {
            duration: 300, ease: 'linear', repeat: 0, alternate: false,
            tracks: {
                y: [{ at: 0, to: '20px' }, { at: 300, to: '0px' }],
                opacity: [{ at: 0, to: 0 }, { at: 300, to: 1 }],
            },
        },
        'fade-out': {
            duration: 200, ease: 'linear',
            tracks: { opacity: [{ at: 0, from: 'current' }, { at: 200, to: 0 }] },
        },
        'spin': {
            duration: 400, ease: 'linear',
            tracks: { rotate: [{ at: 0, to: '0deg' }, { at: 400, to: '90deg' }] },
        },
        'pop': {
            duration: 200, ease: 'linear',
            tracks: { scale: [{ at: 0, to: 1 }, { at: 100, to: 1.5 }, { at: 200, to: 1 }] },
        },
        'move-right': {
            duration: 200, ease: 'linear',
            tracks: { x: [{ at: 0, to: '0px' }, { at: 200, to: '40px' }] },
        },
        'move-left': {
            duration: 200, ease: 'linear',
            tracks: { x: [{ at: 0, to: '0px' }, { at: 200, to: '-40px' }] },
        },
        'x-home': {
            duration: 200, ease: 'linear',
            tracks: { x: [{ at: 0, from: 'current' }, { at: 200, to: '0px' }] },
        },
        // Absolute tracks: final values, whatever the element's base.
        'straighten': {
            duration: 200, ease: 'linear',
            tracks: { rotate: { absolute: true, keyframes: [{ at: 0, from: 'current' }, { at: 200, to: '0deg' }] } },
        },
        // The keyframe form: relative: false on the first keyframe.
        'straighten-spec': {
            duration: 200, ease: 'linear',
            tracks: { rotate: [{ at: 0, from: 'current', relative: false }, { at: 200, to: '0deg' }] },
        },
        'grow-to-1': {
            duration: 200, ease: 'linear',
            tracks: { scale: { absolute: true, keyframes: [{ at: 0, to: 0.5 }, { at: 200, to: 1 }] } },
        },
    },
};

const data = {
    schemaVersion: 1,
    outroTimeout: 1000,
    // d1: a skewed base, which can't be split into parts: a CSSMatrixComponent.
    base: { a1: { rotate: '12deg' }, d1: { matrix: 'matrix(1, 0, 0.364, 1, 0, 0)' }, e1: { scale: 0.8 } },
    elements: {
        a1: { show: ['slide-up'], hide: ['fade-out'], custom: { onDamage: ['pop'] } },
        b1: { timeline: ['spin'] },
        c1: { timeline: ['move-right'] },
        // Timelines in slots: the element waits for the whole timeline.
        h1: { show: [{ timeline: 'h1-in' }], hide: [{ timeline: 'h1-out' }] },
    },
    states: {
        Tabs: {
            duration: 200, ease: 'linear',
            values: { b1: { x: { Audio: '0px', Video: '-40px' }, opacity: { Audio: 1, Video: 0.5 } } },
        },
    },
    timelines: {
        // Three clips on three tracks.
        'three-clips': {
            tracks: [
                { target: 'a1', clips: [{ id: 'c1', animation: 'slide-up', start: 0, hold: 'after' }] },
                { target: 'b1', clips: [{ id: 'c2', animation: 'spin', start: 300, hold: 'both' }] },
                { target: 'c1', clips: [{ id: 'c3', animation: 'move-right', start: 500, hold: 'after' }] },
            ],
        },
        // Trim: only 0–100 ms of move-right plays; hold after keeps the value at the cut.
        'trim-end': {
            tracks: [{ target: 'c1', clips: [{ id: 't1', animation: 'move-right', start: 0, trim: { end: 100 }, hold: 'after' }] }],
        },
        // Split at playhead at 100 ms, with the second half moved to 300 ms.
        'split': {
            tracks: [{
                target: 'c1', clips: [
                    { id: 'a', animation: 'move-right', start: 0, trim: { end: 100 }, hold: 'after' },
                    { id: 'b', animation: 'move-right', start: 300, trim: { start: 100 }, hold: 'after' },
                ],
            }],
        },
        // Trim on a stretched clip: trim is in the animation's own ms.
        'trim-stretched': {
            tracks: [{ target: 'c1', clips: [{ id: 't1', animation: 'move-right', start: 0, duration: 400, trim: { start: 100 }, hold: 'after' }] }],
        },
        // The newer clip is listed first: the clip that started most recently still wins.
        'newest-wins': {
            tracks: [{
                target: 'c1', clips: [
                    { id: 'late', animation: 'move-right', start: 300, hold: 'after' },
                    { id: 'early', animation: 'move-left', start: 0, hold: 'after' },
                ],
            }],
        },
        // x-home starts from where move-right left the element at 300 ms, not from 0.
        'from-current': {
            tracks: [{
                target: 'c1', clips: [
                    { id: 'out', animation: 'move-right', start: 0, hold: 'after' },
                    { id: 'back', animation: 'x-home', start: 300, hold: 'after' },
                ],
            }],
        },
        'h1-in': { tracks: [{ target: 'h1', clips: [{ id: 'i1', animation: 'move-right', start: 0, duration: 300 }] }] },
        'h1-out': { tracks: [{ target: 'h1', clips: [{ id: 'o1', animation: 'move-left', start: 0, duration: 300 }] }] },
        'stagger': {
            tracks: [
                { target: 'g1', clips: [{ id: 's1', animation: 'move-right', start: 0, stagger: { each: 50, from: 'first' } }] },
            ],
        },
        // Children that haven't started hold the first frame (y 20px, opacity 0).
        'stagger-hold': {
            tracks: [
                { target: 'g1', clips: [{ id: 's2', animation: 'slide-up', start: 100, hold: 'before', stagger: { each: 100, from: 'first' } }] },
            ],
        },
    },
};

const container = () => document.querySelector('.container');

/** Fresh elements and a fresh motion instance for each test. */
function setupMotion() {
    container().innerHTML = `
        <div class="box" data-gf-id="a1"></div>
        <div class="box" data-gf-id="b1"></div>
        <div class="box" data-gf-id="c1"></div>
        <div class="box" data-gf-id="d1"></div>
        <div class="box" data-gf-id="e1"></div>
        <div class="box" data-gf-id="h1"></div>
        <div class="box" data-gf-id="m1" data-motion-show="slide-up" data-motion-hide="fade-out"></div>
        <div class="group" data-gf-id="g1"><div class="dot"></div><div class="dot"></div><div class="dot"></div></div>`;
    window.motion = gamefaceMotion.createMotion({ root: container(), data, library });
    return true;
}

function cleanTestPage() {
    if (window.motion) window.motion.destroy();
    window.motion = null;
    container().innerHTML = '';
}

const el = (id) => document.querySelector(`[data-gf-id="${id}"]`);

const round = (n) => Math.round(n * 1000) / 1000;

/** CSSNumberish: a number, or a CSSUnitValue in Gameface. */
const numberish = (v) => (typeof v === 'number' ? v : v.value);

/** What the write layer composes for the element (logic, independent of the engine). */
function composed(id) {
    const writer = gamefaceMotion.getWriter(el(id));
    const out = {};
    ['x', 'y', 'rotate', 'scale', 'opacity'].forEach((prop) => {
        const v = writer.current(prop);
        out[prop] = typeof v === 'string' ? v : round(v.num);
    });
    return out;
}

/** What is in the element's inline Typed OM styles (the engine side). */
function inline(id) {
    const map = el(id).attributeStyleMap;
    const out = { hasTransform: map.has('transform'), hasOpacity: map.has('opacity') };
    if (out.hasOpacity) out.opacity = round(map.get('opacity').value);
    if (out.hasTransform) {
        const t = map.get('transform');
        out.isTransformValue = typeof t.length === 'number';
        out.parts = [];
        for (let i = 0; i < t.length; i++) {
            const c = t[i];
            if (c instanceof CSSTranslate) out.parts.push(['translate', round(c.x.value), round(c.y.value)]);
            else if (c instanceof CSSRotate) out.parts.push(['rotate', round(c.angle.value)]);
            else if (c instanceof CSSScale) out.parts.push(['scale', round(numberish(c.x)), round(numberish(c.y))]);
            else if (typeof CSSMatrixComponent !== 'undefined' && c instanceof CSSMatrixComponent) out.parts.push(['matrix']);
            else out.parts.push(['other']);
        }
    }
    return out;
}

/** Rounded bounding box, to compare what the engine draws. */
function rect(id) {
    const r = el(id).getBoundingClientRect();
    return { left: round(r.left), top: round(r.top), width: round(r.width), height: round(r.height) };
}

function frames(count) {
    return new Promise((resolve) => {
        const tick = () => (count-- <= 0 ? resolve() : requestAnimationFrame(tick));
        tick();
    });
}
