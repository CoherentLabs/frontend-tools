import { animate } from 'animejs/animation';
import type { AnimationParams, EasingParam, JSAnimation } from 'animejs';
import { normalizeTrack } from './define';
import { resolveEase } from './easing';
import type { AnimationDef, KeyframeValue, SlotEntryObject } from './types';
import { isToken, parseNumeric, toDegrees, type NumericValue } from './values';
import type { Channel } from './write-layer/channel';

/**
 * What the element shows now, for `from: "current"`. With `absolute`, rotate and scale include
 * the element's base (an absolute track starts from the final value, not the offset).
 */
export type CurrentValue = (prop: string, absolute?: boolean) => NumericValue | string;

interface Segment {
    from?: number | string;
    to: number | string;
    duration: number;
    delay?: number;
    ease: EasingParam;
}

export interface BuiltAnimation {
    /** Parameters for anime.js `animate(channel.values, params)` / `timeline.add(channel.values, params, at)`. */
    params: AnimationParams;
    /** Length of one iteration in ms, after the entry's duration override. */
    duration: number;
}

const warned = new Set<string>();
function warnOnce(message: string): void {
    if (warned.has(message)) return;
    warned.add(message);
    console.warn(`[gameface-motion] ${message}`);
}

/** Puts a keyframe value into the channel's form: a number in the track's unit, or a string. */
export function toChannelValue(prop: string, raw: KeyframeValue | NumericValue, channel: Channel): number | string {
    if (typeof raw === 'object') {
        // No unit (an idle element's neutral value): a later keyframe, else the default, decides.
        if (raw.unit && !(prop in channel.units)) channel.units[prop] = raw.unit;
        return raw.num;
    }
    if (isToken(raw)) warnOnce(`Token ${raw} reached the runtime; resolve tokens before passing motion data to the runtime.`);

    const n = parseNumeric(raw);
    if (!n) return raw as string;

    let { num, unit } = n;
    if (prop === 'rotate') {
        num = toDegrees(num, unit);
        unit = 'deg';
    }
    // A plain number takes the track's unit, so `[0, '100%']` is in %; the first value with a
    // unit decides it, and a track with none uses the property's default (px for x / y).
    if (!unit) return num;
    if (!(prop in channel.units)) channel.units[prop] = unit;
    else if (channel.units[prop] !== unit) {
        warnOnce(`Track "${prop}" mixes units (${channel.units[prop]} and ${unit}); ${channel.units[prop]} is used.`);
    }
    return num;
}

/**
 * Builds the anime.js parameters that tween `channel.values` for one animation,
 * with a slot entry's overrides:
 *
 * - `at` times become keyframe segments; a segment's ease is the arriving
 *   keyframe's, else the entry's, else the animation's.
 * - `duration` on the entry stretches every `at`; `delay` shifts the start.
 * - The first keyframe is the start value; `from: "current"` reads the element.
 *
 * Sets the channel's start values so the first write shows the first frame.
 */
export function buildAnimation(def: AnimationDef, entry: SlotEntryObject, channel: Channel, current: CurrentValue): BuiltAnimation {
    const scale = entry.duration && def.duration ? entry.duration / def.duration : 1;
    const defaultEase = resolveEase(entry.ease ?? def.ease) ?? 'linear';
    const delay = entry.delay ?? 0;
    const params: Record<string, unknown> = {};

    for (const prop of Object.keys(def.tracks)) {
        const { keyframes, absolute } = normalizeTrack(prop, def.tracks[prop], def.duration);
        if (!keyframes.length) continue;
        // The writer turns these into offsets on the element's base (rotate: minus, scale: divided).
        if (absolute) (channel.absolute ??= {})[prop] = true;

        const first = keyframes[0];
        const startRaw = first.from === 'current' || (first.from === undefined && first.to === undefined)
            ? current(prop, absolute)
            : (first.from ?? first.to) as KeyframeValue;
        const start = toChannelValue(prop, startRaw, channel);
        channel.values[prop] = start;

        const segments: Segment[] = [];
        let prevAt = first.at;
        for (let i = 1; i < keyframes.length; i++) {
            const k = keyframes[i];
            const target = k.to ?? k.from;
            if (target === undefined || target === 'current') continue;
            segments.push({
                to: toChannelValue(prop, target, channel),
                duration: Math.max((k.at - prevAt) * scale, 0),
                ease: resolveEase(k.ease) ?? defaultEase,
            });
            prevAt = k.at;
        }
        if (!segments.length) segments.push({ to: start, duration: def.duration * scale, ease: defaultEase });

        // The wait before the first keyframe is a segment that holds the start value, not a tween
        // delay: while the first tween waits out a delay, anime.js already shows the start of the
        // next one (with `y: ['0px', '-20px', '0px']` and a stagger, the elements still waiting
        // jumped to -20px). The entry's delay (and stagger offset) is not in it: see below.
        const wait = first.at * scale;
        if (wait > 0) segments.unshift({ to: start, duration: wait, ease: 'linear' });
        segments[0].from = start;
        params[prop] = segments;
    }

    // Every track's first tween gets the delay, so anime.js takes it out as one wait before the
    // first loop, not in every loop (staggered loops drifted apart by their offsets). It doesn't
    // count in `seek()`: callers that seek add it back (seekAnimation's `delay`).
    if (delay > 0) params.delay = delay;

    const repeat = entry.repeat ?? def.repeat ?? 0;
    params.loop = repeat === 'infinite' ? true : repeat;
    params.alternate = entry.alternate ?? def.alternate ?? false;
    // The write layer composes channels itself; anime.js must not compose the plain objects.
    params.composition = 'none';

    return { params: params as AnimationParams, duration: def.duration * scale + delay };
}

/** True when any track starts from the element's current value, so a group can't share one channel. */
export const readsCurrent = (def: AnimationDef): boolean =>
    Object.keys(def.tracks).some((prop) => {
        const first = normalizeTrack(prop, def.tracks[prop], def.duration).keyframes[0];
        return !!first && (first.from === 'current' || (first.from === undefined && first.to === undefined));
    });

/**
 * Creates the anime.js animation that tweens a channel. While anime.js builds keyframe tweens, it
 * writes the start value of the later keyframes into the object (`y: ['0px', '-20px', '0px']` left
 * `-20` in the channel), and the first write, which comes before anime.js renders a frame, showed
 * that for one frame. The values `buildAnimation` set are put back, so the first write shows the
 * first frame.
 */
export function createAnimation(values: Channel['values'], params: AnimationParams): JSAnimation {
    const first = { ...values };
    const anim = animate(values, params);
    Object.assign(values, first);
    return anim;
}

/**
 * Seeks an animation, also backwards. With `composition: 'none'` anime.js doesn't link the keyframes
 * of a track, so on a backward seek a later keyframe that has started still renders, and writes its
 * own start value over the earlier one's (pop seeked 150 then 25 showed scale 1.5, not 1.125).
 * Seeking to 0 first resets every keyframe; the forward seek then renders them in order.
 * `delay` is the animation's start delay: `t` counts from before it, as a playing animation does.
 */
export function seekAnimation(anim: JSAnimation, t: number, muteCallbacks = false, delay = 0): void {
    if (t - delay < anim.currentTime) anim.seek(0, true);
    anim.seek(t - delay, muteCallbacks);
}
