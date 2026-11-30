import type { AnimationParams, EasingParam } from 'animejs';
import { resolveEase } from './easing';
import type { AnimationDef, Keyframe, KeyframeValue, SlotEntryObject } from './types';
import { defaultUnit, isTransformProp, isToken, parseNumeric, toDegrees, type NumericValue } from './values';
import type { Channel } from './write-layer/channel';

/** What the element shows now, for `from: "current"`. */
export type CurrentValue = (prop: string) => NumericValue | string;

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
        if (!(prop in channel.units)) channel.units[prop] = raw.unit || defaultUnit(prop);
        return raw.num;
    }
    if (isToken(raw)) warnOnce(`Token ${raw} reached the runtime; tokens are resolved by the editor at build.`);

    const n = parseNumeric(raw);
    if (!n) return raw as string;

    let { num, unit } = n;
    if (prop === 'rotate') {
        num = toDegrees(num, unit);
        unit = 'deg';
    }
    unit = unit || defaultUnit(prop);
    if (!(prop in channel.units)) channel.units[prop] = unit;
    else if (channel.units[prop] !== unit && unit !== '') {
        warnOnce(`Track "${prop}" mixes units (${channel.units[prop]} and ${unit}); ${channel.units[prop]} is used.`);
    }
    return num;
}

/**
 * Builds the anime.js parameters that tween `channel.values` for one animation,
 * with a slot entry's overrides (§14.1, §14.2):
 *
 * - `at` times become keyframe segments; a segment's ease is the arriving
 *   keyframe's, else the entry's, else the animation's (F-213).
 * - `duration` on the entry stretches every `at` (F-214); `delay` shifts the start.
 * - The first keyframe is the start value; `from: "current"` reads the element (F-211).
 *
 * Sets the channel's start values so the first write shows the first frame.
 */
export function buildAnimation(def: AnimationDef, entry: SlotEntryObject, channel: Channel, current: CurrentValue): BuiltAnimation {
    const scale = entry.duration && def.duration ? entry.duration / def.duration : 1;
    const defaultEase = resolveEase(entry.ease ?? def.ease) ?? 'linear';
    const delay = entry.delay ?? 0;
    const params: Record<string, unknown> = {};

    for (const prop of Object.keys(def.tracks)) {
        const keyframes: Keyframe[] = def.tracks[prop].slice().sort((a, b) => a.at - b.at);
        if (!keyframes.length) continue;

        const first = keyframes[0];
        if (first.relative === false && isTransformProp(prop)) {
            warnOnce(`Absolute transform tracks ("${prop}") are not supported yet; played as relative.`);
        }

        const startRaw = first.from === 'current' || (first.from === undefined && first.to === undefined)
            ? current(prop)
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

        segments[0].from = start;
        segments[0].delay = first.at * scale + delay;
        params[prop] = segments;
    }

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
        const first = def.tracks[prop].slice().sort((a, b) => a.at - b.at)[0];
        return !!first && (first.from === 'current' || (first.from === undefined && first.to === undefined));
    });
