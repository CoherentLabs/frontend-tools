/**
 * 4×4 matrix helpers. Gameface's DOMMatrix has no maths methods (no multiply,
 * inverse, rotate…), so the wrapper computes the 16 numbers itself (§14.4, F-235).
 * Matrices are column-major, like CSS `matrix3d()`.
 */

export type Matrix4 = number[];

export const identity = (): Matrix4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** `matrix(a, b, c, d, e, f)` or `matrix3d(…16)` → 16 numbers. Null for anything else. */
export function parseMatrix(value: string): Matrix4 | null {
    const match = /^\s*(matrix3d|matrix)\(([^)]*)\)\s*$/i.exec(value);
    if (!match) return null;
    const n = match[2].split(',').map((part) => parseFloat(part));
    if (n.some(isNaN)) return null;

    if (match[1].toLowerCase() === 'matrix3d') return n.length === 16 ? n : null;
    if (n.length !== 6) return null;
    const [a, b, c, d, e, f] = n;
    return [a, b, 0, 0, c, d, 0, 0, 0, 0, 1, 0, e, f, 0, 1];
}

/** a × b */
export function multiply(a: Matrix4, b: Matrix4): Matrix4 {
    const out = new Array<number>(16);
    for (let col = 0; col < 4; col++) {
        for (let row = 0; row < 4; row++) {
            let sum = 0;
            for (let k = 0; k < 4; k++) sum += a[k * 4 + row] * b[col * 4 + k];
            out[col * 4 + row] = sum;
        }
    }
    return out;
}

/** Writes the 16 numbers into an existing matrix-like object, in place (replacing `comp.matrix` is ignored in Gameface). */
export function assignMatrix(target: Record<string, number>, m: Matrix4): void {
    const keys = ['m11', 'm12', 'm13', 'm14', 'm21', 'm22', 'm23', 'm24', 'm31', 'm32', 'm33', 'm34', 'm41', 'm42', 'm43', 'm44'];
    for (let i = 0; i < 16; i++) target[keys[i]] = m[i];
}

export const toMatrix3dString = (m: Matrix4): string => `matrix3d(${m.join(', ')})`;
