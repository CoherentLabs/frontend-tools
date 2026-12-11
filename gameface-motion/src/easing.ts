import { cubicBezier, spring, steps } from 'animejs/easings';
import type { EasingFunction, EasingParam } from 'animejs';

const cache = new Map<string, EasingParam>();

const numbers = (args: string): number[] =>
    args.split(',').map((part) => part.trim()).filter(Boolean).map(Number);

/** `spring({ mass: 1, stiffness: 100, damping: 10, velocity: 0 })` → its params. */
function springParams(args: string): Record<string, number> {
    const params: Record<string, number> = {};
    const re = /(\w+)\s*:\s*(-?[\d.]+(?:e[+-]?\d+)?)/gi;
    let match: RegExpExecArray | null;
    while ((match = re.exec(args))) params[match[1]] = parseFloat(match[2]);
    return params;
}

/**
 * Turns an easing name from motion data into what anime.js v4 takes.
 * anime's own parser covers `outQuad`, `inOutBack(1.7)`, `outElastic(1, .5)`…;
 * v4 no longer parses `steps()`, `cubicBezier()` or `spring()` strings,
 * so those are turned into functions here.
 *
 * A spring is used for its easing curve only: the segment keeps the duration from
 * the keyframes, as a timeline shows it.
 */
export function resolveEase(name: string | undefined): EasingParam | undefined {
    if (!name) return undefined;
    const cached = cache.get(name);
    if (cached) return cached;

    const open = name.indexOf('(');
    const fn = open > -1 ? name.slice(0, open).trim() : name;
    const args = open > -1 ? name.slice(open + 1, name.lastIndexOf(')')) : '';
    let ease: EasingParam;

    switch (fn) {
        case 'steps': {
            // `steps(4, true)` or `steps(4, start)` jumps at the start of each step.
            const [count, from] = args.split(',').map((a) => a.trim());
            ease = steps(Number(count), /^(true|1|start|jump-start)$/.test(from ?? ''));
            break;
        }
        case 'cubicBezier': {
            const [x1, y1, x2, y2] = numbers(args);
            ease = cubicBezier(x1, y1, x2, y2);
            break;
        }
        case 'spring':
            ease = spring(springParams(args)).ease as EasingFunction;
            break;
        default:
            ease = name;
    }

    cache.set(name, ease);
    return ease;
}
