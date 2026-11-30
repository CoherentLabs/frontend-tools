import type { BaseValues } from '../types';
import { parseMatrix, toMatrix3dString, type Matrix4 } from '../matrix';
import { parseNumeric, toDegrees } from '../values';
import { supportsTypedMatrix } from './support';

export type BasePart =
    | { kind: 'rotate'; axis: [number, number, number]; deg: number }
    | { kind: 'scale'; x: number; y: number }
    | { kind: 'matrix'; m: Matrix4 };

/**
 * The element's own transform, which the wrapper can't read back (§14.2).
 * Written between the animated translate and the animated rotate / scale (§14.4).
 */
export interface BaseTransform {
    parts: BasePart[];
    /** The parts as a CSS string, for the string path. Empty when there is no base. */
    css: string;
    opacity?: number;
}

const AXES: Record<string, [number, number, number]> = {
    rotate: [0, 0, 1],
    rotateZ: [0, 0, 1],
    rotateX: [1, 0, 0],
    rotateY: [0, 1, 0],
};

function partToCss(part: BasePart): string {
    switch (part.kind) {
        case 'rotate': {
            const [x, , z] = part.axis;
            if (z === 1) return `rotate(${part.deg}deg)`;
            return x === 1 ? `rotateX(${part.deg}deg)` : `rotateY(${part.deg}deg)`;
        }
        case 'scale': return `scale(${part.x}, ${part.y})`;
        case 'matrix': return toMatrix3dString(part.m);
    }
}

/** Reads a `base` entry of `<Name>.motion.json`, keeping the key order the editor wrote. */
export function parseBase(values: BaseValues | undefined): BaseTransform {
    const parts: BasePart[] = [];
    let opacity: number | undefined;
    if (!values) return { parts, css: '' };

    for (const key of Object.keys(values)) {
        const raw = values[key];
        if (key === 'opacity') {
            opacity = Number(raw);
            continue;
        }
        if (key in AXES) {
            const n = parseNumeric(raw);
            if (n) parts.push({ kind: 'rotate', axis: AXES[key], deg: toDegrees(n.num, n.unit) });
            continue;
        }
        if (key === 'scaleX' || key === 'scaleY' || key === 'scale') {
            const v = Number(raw);
            parts.push({ kind: 'scale', x: key === 'scaleY' ? 1 : v, y: key === 'scaleX' ? 1 : v });
            continue;
        }
        if (key === 'matrix' || key === 'matrix3d') {
            const m = parseMatrix(String(raw).indexOf('(') > -1 ? String(raw) : `${key}(${raw})`);
            if (m) parts.push({ kind: 'matrix', m });
            continue;
        }
        console.warn(`[gameface-motion] Unknown base value "${key}", ignored.`);
    }

    return { parts, css: parts.map(partToCss).join(' '), opacity };
}

/**
 * Typed OM components for the base parts, or null when a part can't be written
 * through the Typed OM in this engine (then the element uses the string path).
 */
export function createBaseComponents(parts: BasePart[]): CSSTransformComponent[] | null {
    const out: CSSTransformComponent[] = [];
    for (const part of parts) {
        switch (part.kind) {
            case 'rotate': {
                const [x, y, z] = part.axis;
                out.push(new CSSRotate(x, y, z, new CSSUnitValue(part.deg, 'deg')));
                break;
            }
            case 'scale':
                out.push(new CSSScale(part.x, part.y));
                break;
            case 'matrix':
                // Fixed for the whole animation (§14.4). Needs a T-run on the target
                // version: DOMMatrix construction is only partly exposed in Gameface.
                if (!supportsTypedMatrix()) return null;
                try {
                    out.push(new CSSMatrixComponent(new DOMMatrix(part.m)));
                } catch {
                    return null;
                }
                break;
        }
    }
    return out;
}
