import type {
    AnimationDef, AnimationInput, Keyframe, Library, MotionData, PropName, ShorthandValue, Track, TrackInput,
} from './types';
import { isScaleProp, isTransformProp, parseNumeric } from './values';

/** A track as the runtime plays it: full keyframes in time order, and whether it is absolute. */
export interface NormalizedTrack {
    keyframes: Keyframe[];
    absolute: boolean;
}

const hasAt = (v: unknown): v is Keyframe => typeof v === 'object' && v !== null && typeof (v as Keyframe).at === 'number';

/**
 * Shorthand values spread evenly over the duration: `[0, 1]` over 300 ms is keyframes at 0 and
 * 300; `'current'` first starts from what the element shows; an object is a keyframe without `at`.
 * A list where every item has `at` is already full keyframes.
 */
function expandList(list: Keyframe[] | ShorthandValue[], duration: number): Keyframe[] {
    if (!list.length) return [];
    if ((list as unknown[]).every(hasAt)) return (list as Keyframe[]).slice().sort((a, b) => a.at - b.at);

    const last = list.length - 1;
    return (list as ShorthandValue[]).map((value, i) => {
        const at = last > 0 ? Math.round((i * duration) / last) : 0;
        if (value === 'current') return i === 0 ? { at, from: 'current' } : { at };
        if (typeof value === 'object' && value !== null) return { ...value, at: hasAt(value) ? value.at : at };
        return { at, to: value };
    });
}

/** Absolute matters only for rotate and scale: x / y have no base, opacity and colours are always absolute. */
const canBeAbsolute = (prop: PropName): boolean => prop === 'rotate' || isScaleProp(prop);

const cache = new WeakMap<object, { duration: number; prop: string; track: NormalizedTrack }>();

/** What a property left out of `tracks` (or set to undefined) normalizes to: nothing to animate. */
const EMPTY_TRACK: NormalizedTrack = Object.freeze({ keyframes: Object.freeze([]) as unknown as NormalizedTrack['keyframes'], absolute: false });

/** Reads one track in any of its forms (full keyframes, shorthand, `{ absolute, keyframes }`). */
export function normalizeTrack(prop: PropName, track: Track | TrackInput | undefined, duration: number): NormalizedTrack {
    if (!track) return EMPTY_TRACK;
    const hit = cache.get(track);
    if (hit && hit.duration === duration && hit.prop === prop) return hit.track;

    const list = Array.isArray(track) ? track : track.keyframes;
    const keyframes = expandList(list, duration);
    const flagged = !Array.isArray(track) && !!track.absolute;
    // The keyframe form: `relative: false` on the first keyframe.
    const absolute = canBeAbsolute(prop) && (flagged || keyframes[0]?.relative === false);

    const out = { keyframes, absolute };
    cache.set(track, { duration, prop, track: out });
    return out;
}

/** An animation with every track in the full form: full keyframes, `{ absolute: true, keyframes }` when absolute. */
export function expandAnimation(input: AnimationInput | AnimationDef): AnimationDef {
    const tracks: Record<string, Track> = {};
    for (const prop of Object.keys(input.tracks)) {
        if (!input.tracks[prop]) continue;
        const { keyframes, absolute } = normalizeTrack(prop, input.tracks[prop], input.duration);
        tracks[prop] = absolute ? { absolute: true, keyframes } : keyframes;
    }
    const out: AnimationDef = { duration: input.duration, tracks };
    if (input.ease !== undefined) out.ease = input.ease;
    if (input.repeat !== undefined) out.repeat = input.repeat;
    if (input.alternate !== undefined) out.alternate = input.alternate;
    return out;
}

/** CSS properties written without a dash that an animation may use. Others are likely typos. */
const PLAIN_CSS = new Set([
    'opacity', 'width', 'height', 'left', 'top', 'right', 'bottom', 'color', 'filter', 'margin', 'padding',
    'background', 'border', 'outline', 'perspective', 'transform', 'clip', 'gap', 'flex', 'order', 'inset',
]);
const LENGTH_UNITS = new Set(['', 'px', '%', 'vh', 'vw', 'vmin', 'vmax', 'em', 'rem']);
const ANGLE_UNITS = new Set(['', 'deg', 'rad', 'grad', 'turn']);

const durationProblem = (name: string, duration: unknown): string | null =>
    typeof duration === 'number' && duration > 0 ? null : `"${name}": duration ${JSON.stringify(duration)} is not a positive number of ms, so it plays nothing.`;

/** Warnings for what fails silently at runtime: no duration, an unknown property, a unit that isn't one. */
function check(name: string, def: AnimationDef): string[] {
    const problems: string[] = [];
    const duration = durationProblem(name, def.duration);
    if (duration) problems.push(duration);
    for (const prop of Object.keys(def.tracks)) {
        const known = isTransformProp(prop) || PLAIN_CSS.has(prop) || prop.indexOf('-') > 0 || prop.slice(0, 2) === '--';
        if (!known) problems.push(`"${name}": unknown property "${prop}".`);
        const units = prop === 'rotate' ? ANGLE_UNITS : prop === 'x' || prop === 'y' ? LENGTH_UNITS : null;
        if (!units) continue;
        const { keyframes } = normalizeTrack(prop, def.tracks[prop], def.duration);
        for (const k of keyframes) {
            for (const v of [k.to, k.from]) {
                if (v === undefined || v === 'current') continue;
                const n = parseNumeric(v);
                if (!n || (typeof v === 'string' && /\d\s+[a-z%]/i.test(v)) || !units.has(n.unit)) {
                    problems.push(`"${name}": "${prop}" value ${JSON.stringify(v)} is not a ${prop === 'rotate' ? 'angle' : 'length'}.`);
                }
            }
        }
    }
    return problems;
}

/**
 * An animation library written in code: adds `schemaVersion`, expands the shorthand into
 * full keyframes, and warns about unknown properties and bad units. The result is plain
 * data: `JSON.stringify(library)` gives a valid library JSON file.
 */
export function defineLibrary(animations: Record<string, AnimationInput | AnimationDef>): Library {
    const out: Library = { schemaVersion: 1, animations: {} };
    for (const name of Object.keys(animations)) {
        const def = expandAnimation(animations[name]);
        for (const problem of check(name, def)) console.warn(`[gameface-motion] ${problem}`);
        out.animations[name] = def;
    }
    checked.add(out);
    return out;
}

/** Libraries already checked (by defineLibrary), so createMotion doesn't warn twice. */
const checked = new WeakSet<object>();

/** Checks a library that didn't come from defineLibrary, such as a JSON file, which TypeScript never sees. */
/** The format version this package reads. */
const SCHEMA_VERSION = 1;
const versionChecked = new WeakSet<object>();

/**
 * Warns once per object when a library or motion data names a format version other than the one
 * this package reads (written by a newer or older editor). Missing means the current version.
 */
export function checkVersion(what: 'library' | 'motion data', source: { schemaVersion?: unknown }): void {
    if (versionChecked.has(source)) return;
    versionChecked.add(source);
    const version = source.schemaVersion;
    if (version === undefined || version === SCHEMA_VERSION) return;
    console.warn(`[gameface-motion] The ${what} has schemaVersion ${JSON.stringify(version)}, but this version of gameface-motion reads ${SCHEMA_VERSION}. Use a gameface-motion version that matches it.`);
}

export function checkLibrary(library: Library): void {
    if (checked.has(library)) return;
    checked.add(library);
    const animations = library.animations ?? {};
    for (const name of Object.keys(animations)) {
        for (const problem of check(name, animations[name])) console.warn(`[gameface-motion] ${problem}`);
    }
}

/** A screen's motion data written in code: adds `schemaVersion`. */
export function defineMotionData(data: MotionData): MotionData {
    return { ...data, schemaVersion: 1 };
}

const expanded = new WeakMap<object, AnimationDef>();

/** An inline animation as a library entry, expanded once per object. */
export function toAnimationDef(input: AnimationInput | AnimationDef): AnimationDef {
    let def = expanded.get(input);
    if (!def) {
        expanded.set(input, (def = expandAnimation(input)));
        const problem = durationProblem('inline animation', def.duration);
        if (problem) console.warn(`[gameface-motion] ${problem}`);
    }
    return def;
}
