import type { KeyframeValue, PropName } from './types';

export interface NumericValue {
    num: number;
    unit: string;
}

const NUMERIC_RE = /^\s*(-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-z%]*)\s*$/i;

/** `"20px"` → `{ num: 20, unit: 'px' }`, `0.5` → `{ num: 0.5, unit: '' }`; anything else → null. */
export function parseNumeric(value: KeyframeValue): NumericValue | null {
    if (typeof value === 'number') return { num: value, unit: '' };
    const match = NUMERIC_RE.exec(value);
    if (!match) return null;
    return { num: parseFloat(match[1]), unit: match[2].toLowerCase() };
}

/** Gameface has no `rad` / `grad` / `turn` units, so angles are always written in degrees. */
export function toDegrees(num: number, unit: string): number {
    switch (unit) {
        case 'rad': return num * 180 / Math.PI;
        case 'grad': return num * 0.9;
        case 'turn': return num * 360;
        default: return num;
    }
}

/** The transform parts the wrapper animates. They are offsets on top of the element's base (§14.4). */
export const TRANSFORM_PROPS: ReadonlySet<string> = new Set(['x', 'y', 'rotate', 'scale', 'scaleX', 'scaleY']);

export const isTransformProp = (prop: PropName): boolean => TRANSFORM_PROPS.has(prop);

/** Scale parts compose by multiplying; everything else by adding. */
export const isScaleProp = (prop: PropName): boolean => prop === 'scale' || prop === 'scaleX' || prop === 'scaleY';

/** Value of a property when nothing animates it. */
export function neutralValue(prop: PropName): number {
    return isScaleProp(prop) || prop === 'opacity' ? 1 : 0;
}

/** Unit used when a keyframe gives none. */
export function defaultUnit(prop: PropName): string {
    if (prop === 'x' || prop === 'y') return 'px';
    if (prop === 'rotate') return 'deg';
    return '';
}

/** `$token` values are resolved by the editor at build; the runtime never sees them in a release build. */
export const isToken = (value: KeyframeValue): boolean => typeof value === 'string' && value.charAt(0) === '$';
