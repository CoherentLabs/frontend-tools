/**
 * What the write layer may write through the Typed OM.
 *
 * The defaults are Gameface's documented CSSUnitValue properties
 * (content_development/csstypedobjectmodel), minus `font-size`, which the
 * benchmark found silently ignored when animated (§14.4). The Gameface support
 * list (D-83, `typed-om.*` items) decides the final set per version. Internal for now:
 * `setTypedOMProperties` is not exported from the package entry.
 */
const DEFAULT_TYPED_OM_PROPERTIES = [
    'opacity',
    'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height',
    'top', 'right', 'bottom', 'left',
    'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
    'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width',
    'flex-basis', 'flex-grow', 'flex-shrink',
    'letter-spacing', 'line-height',
    'text-decoration-thickness', 'text-stroke-width', 'text-underline-offset',
    'z-index',
];

let typedOMProperties: Set<string> = new Set(DEFAULT_TYPED_OM_PROPERTIES);

/** Replaces the list of CSS properties written as `CSSUnitValue`s. The rest use the string path. */
export function setTypedOMProperties(properties: Iterable<string>): void {
    typedOMProperties = new Set(properties);
}

export const isTypedOMProperty = (property: string): boolean => typedOMProperties.has(property);

const g = globalThis as Record<string, unknown>;
const has = (name: string): boolean => typeof g[name] !== 'undefined';

/** Typed OM transform classes exist (GFUI's runtime constructs them in Gameface). */
export const supportsTypedTransform = (): boolean =>
    has('CSSTransformValue') && has('CSSTranslate') && has('CSSRotate') && has('CSSScale') && has('CSSUnitValue');

export const supportsTypedUnits = (): boolean => has('CSSUnitValue');

/** A base with skew or perspective is a CSSMatrixComponent holding a DOMMatrix (§14.4). */
export const supportsTypedMatrix = (): boolean => has('CSSMatrixComponent') && has('DOMMatrix');
