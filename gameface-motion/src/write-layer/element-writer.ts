import type { BaseValues, PropName } from '../types';
import { defaultUnit, isScaleProp, isTransformProp, neutralValue, type NumericValue } from '../values';
import { createBaseComponents, parseBase, type BaseTransform } from './base';
import { channelChanged, createChannel, forEachChangedChannel, type Channel } from './channel';
import { markDirty, setBeforeWrites } from './scheduler';
import { isTypedOMProperty, supportsTypedTransform, supportsTypedUnits } from './support';

/**
 * The kept CSSTransformValue and the positions of its parts. Gameface copies the
 * components passed into a CSSTransformValue, so they are changed through the value
 * (`value[0]`), never through the objects that built it.
 */
interface TypedTransform {
    value: CSSTransformValue;
    rotateAt: number;
    scaleAt: number;
    /** The translate as last written (see `writeTranslate`). */
    x: number;
    y: number;
    xUnit: string;
    yUnit: string;
}

type Composed = NumericValue | string;

/**
 * Writes one element's animated values.
 *
 * - Transform: `translate(x, y) <base parts> rotate(r) scale(sx, sy)`. Through the
 *   Typed OM the same CSSTransformValue is kept and its components are mutated in
 *   place, then `set` again; otherwise one string.
 * - Opacity and the properties in the Typed OM table: one cached CSSUnitValue each.
 * - Colours, filters and the rest: cached strings, written only when they change.
 */
export class ElementWriter {
    readonly el: HTMLElement;
    readonly base: BaseTransform;
    /** @internal Null when the engine has no Typed OM. */
    readonly map: StylePropertyMap | null;
    private channels: Channel[] = [];
    /** CSS properties this writer has written inline. */
    private written = new Set<string>();
    private strings = new Map<string, string>();
    private units = new Map<string, CSSUnitValue>();
    /** undefined: not built yet; null: string path. */
    private transform: TypedTransform | null | undefined;
    private transformSetOnce = false;
    /** The base's rotate and scale, for absolute tracks. */
    private readonly baseAbs: BaseAbs;

    constructor(el: HTMLElement, base?: BaseValues) {
        this.el = el;
        this.base = parseBase(base);
        this.map = 'attributeStyleMap' in el ? el.attributeStyleMap : null;
        this.baseAbs = baseAbsOf(this.base);
    }

    /** Feeds a channel into this element. A newer `replace` channel drops older ones it fully covers. */
    add(channel: Channel): void {
        this.channelsChanged();
        if (channel.composition === 'replace') {
            for (let i = this.channels.length - 1; i >= 0; i--) {
                const older = this.channels[i];
                if (older.droppable && older.composition === 'replace' && covers(channel, older)) this.detach(older);
            }
        }
        this.channels.push(channel);
        channel.writers.add(this);
        // Only this channel left: everything written before is one of its properties (a dropped
        // channel's are all in it), so the group's shared write draws this element completely.
        // Otherwise the element composes on its own.
        if (this.channels.length === 1 && channel.composition === 'replace' && !this.queued) channelChanged(channel);
        else markDirty(this);
    }

    remove(channel: Channel): void {
        if (this.detach(channel)) markDirty(this);
    }

    /** Lets go of a channel without scheduling a write; false when the element didn't have it. */
    private detach(channel: Channel): boolean {
        const index = this.channels.indexOf(channel);
        if (index === -1) return false;
        this.channelsChanged();
        this.channels.splice(index, 1);
        channel.writers.delete(this);
        if (!channel.writers.size) channel.onOrphan?.();
        return true;
    }

    has(channel: Channel): boolean {
        return this.channels.indexOf(channel) > -1;
    }

    /** True when `channel` is the only thing animating this element. */
    showsOnly(channel: Channel): boolean {
        return this.channels.length === 1 && this.channels[0] === channel;
    }

    /**
     * The value the element shows now for a property, as an offset on the base: composed
     * channels, else base opacity, else neutral. Used for `from: "current"` and to freeze in place.
     * With `absolute`, rotate and scale are final values instead (base included), for an
     * absolute track that starts from the current value.
     */
    current(prop: PropName, absolute = false): Composed {
        this.sort();
        const kind = this.composeInto(prop);
        if (kind === STRING) return this.cStr;
        let num: number;
        let unit: string;
        if (kind === NUMBER) {
            num = this.cAbs ? this.toOffset(prop, this.cNum) : this.cNum;
            unit = this.cUnit;
        } else if (prop === 'opacity' && this.base.opacity !== undefined) {
            return { num: this.base.opacity, unit: '' };
        } else {
            // Nothing animates it: no unit, so a later keyframe's unit decides (x: ['current', '100%']).
            num = neutralValue(prop);
            unit = '';
        }
        return { num: absolute ? this.toFinal(prop, num) : num, unit };
    }

    /** Absolute rotate needs a base of z rotations and uniform scales; absolute scale, no skew, 3D or matrix. */
    private absoluteWorks(prop: PropName): boolean {
        const b = this.baseAbs;
        const ok = prop === 'rotate' ? !b.odd && b.sx === b.sy : !b.odd;
        if (!ok) {
            warnOnce(`Absolute ${prop} can't be used on an element whose base is ${b.odd ? 'skewed, 3D-rotated or a matrix' : 'scaled differently on x and y'}; played as relative.`);
        }
        return ok;
    }

    /** A final (absolute) value as an offset on the base: rotate minus the base's, scale divided by it. */
    private toOffset(prop: PropName, v: number): number {
        if (prop !== 'rotate' && !isScaleProp(prop)) return v;
        if (!this.absoluteWorks(prop)) return v;
        const b = this.baseAbs;
        if (prop === 'rotate') return v - b.rotate;
        const by = prop === 'scaleY' ? b.sy : b.sx;
        return by ? v / by : v;
    }

    /** The opposite of `toOffset`. */
    private toFinal(prop: PropName, v: number): number {
        if (prop !== 'rotate' && !isScaleProp(prop)) return v;
        if (!this.absoluteWorks(prop)) return v;
        const b = this.baseAbs;
        if (prop === 'rotate') return v + b.rotate;
        return v * (prop === 'scaleY' ? b.sy : b.sx);
    }

    /** A still channel holding what the element shows now for `props` (used by stop to freeze in place). */
    snapshot(props: string[]): Channel {
        const channel = createChannel();
        for (const prop of props) {
            const v = this.current(prop);
            if (typeof v === 'string') channel.values[prop] = v;
            else {
                channel.values[prop] = v.num;
                channel.units[prop] = v.unit;
            }
        }
        return channel;
    }

    /** Drops every channel and removes the inline values this writer wrote (clearMotion). */
    clear(): void {
        for (const channel of this.channels.slice()) this.remove(channel);
        this.write();
    }

    /**
     * The element is gone (`Motion.release`): lets go of every channel without writing to it,
     * and forgets the writer.
     */
    dispose(): void {
        this.channelsChanged();
        for (const channel of this.channels.slice()) {
            this.channels.splice(this.channels.indexOf(channel), 1);
            channel.writers.delete(this);
            if (!channel.writers.size) channel.onOrphan?.();
        }
        this.written.clear();
        this.strings.clear();
        this.units.clear();
        this.transform = undefined;
        writers.delete(this.el);
    }

    /** Compose order: `order`, then creation (the clip that started most recently wins). */
    private sort(): void {
        if (this.channels.length > 1) this.channels.sort((a, b) => a.order - b.order || a.seq - b.seq);
    }

    queued?: boolean;
    /** Reused by every write, so a frame allocates nothing per element. */
    private readonly seen = new Set<string>();
    /** The last composeInto result: a number with its unit, or a string. */
    private cNum = 0;
    private cUnit = '';
    private cStr = '';
    /** The last composeInto number is a final value (it comes from an absolute track). */
    private cAbs = false;

    write(): void {
        // Composed on its own: the next shared write sets everything again.
        this.sharedFrom = null;
        this.sort();
        const seen = this.seen;
        seen.clear();

        // Transform parts, composed without allocating.
        let animated = false;
        let x = 0, xUnit = 'px', y = 0, yUnit = 'px', rotate = 0, scale = 1, scaleX = 1, scaleY = 1;
        let absX = false, absY = false;
        if (this.composeInto('x') === NUMBER) { x = this.cNum; xUnit = this.cUnit; animated = true; }
        if (this.composeInto('y') === NUMBER) { y = this.cNum; yUnit = this.cUnit; animated = true; }
        if (this.composeInto('rotate') === NUMBER) { rotate = this.cAbs ? this.toOffset('rotate', this.cNum) : this.cNum; animated = true; }
        if (this.composeInto('scale') === NUMBER) { scale = this.cNum; absX = absY = this.cAbs; animated = true; }
        if (this.composeInto('scaleX') === NUMBER) { scaleX = this.cNum; absX = absX || this.cAbs; animated = true; }
        if (this.composeInto('scaleY') === NUMBER) { scaleY = this.cNum; absY = absY || this.cAbs; animated = true; }
        if (animated) {
            let sx = scale * scaleX, sy = scale * scaleY;
            // Absolute scale: divided by the base per axis, so the element ends at the value given.
            if ((absX || absY) && this.absoluteWorks('scale')) {
                if (absX && this.baseAbs.sx) sx /= this.baseAbs.sx;
                if (absY && this.baseAbs.sy) sy /= this.baseAbs.sy;
            }
            this.writeTransform(x, xUnit, y, yUnit, rotate, sx, sy);
            seen.add('transform');
        }

        for (const channel of this.channels) {
            for (const prop in channel.values) {
                if (isTransformProp(prop) || seen.has(prop)) continue;
                const kind = this.composeInto(prop);
                if (kind === NONE) continue;
                seen.add(prop);
                if (kind === STRING) this.writeString(prop, this.cStr);
                else this.writeNumber(prop, this.cNum, this.cUnit);
                this.written.add(prop);
            }
        }

        // Every prop written this frame is in `written`, so equal sizes mean nothing to remove.
        if (this.written.size !== seen.size) {
            for (const prop of Array.from(this.written)) if (!seen.has(prop)) this.removeInline(prop);
        }
    }

    /**
     * @internal The channel whose all-Typed-OM shared write this element took last. Taking the
     * same channel's write again only needs the `set` calls. Cleared whenever its channels
     * change or it composes on its own.
     */
    sharedFrom: Channel | null = null;

    /** Its channels changed: it may no longer take the shared write, and what it wrote may differ. */
    private channelsChanged(): void {
        this.sharedFrom = null;
        shareEpoch++;
    }

    /** Sets the group's shared values (see `writeShared`). */
    applyShared(frame: SharedFrame, channel: Channel): void {
        const map = this.map as StylePropertyMap;
        const props = frame.props;
        if (frame.allTyped && this.sharedFrom === channel) {
            // Same channel and properties as last time, all typed: the bookkeeping is done.
            if (frame.transform !== null) map.set('transform', frame.transform as CSSTransformValue);
            for (let i = 0; i < props.length; i++) map.set(props[i].prop, props[i].unitValue as CSSUnitValue);
            return;
        }
        this.sharedFrom = frame.allTyped ? channel : null;
        if (frame.transform !== null) {
            if (typeof frame.transform === 'string') this.writeString('transform', frame.transform);
            else {
                map.set('transform', frame.transform);
                this.strings.delete('transform');
            }
            this.written.add('transform');
        }
        for (const p of props) {
            if (p.unitValue) {
                map.set(p.prop, p.unitValue);
                this.strings.delete(p.prop);
            } else {
                this.writeString(p.prop, p.str);
            }
            this.written.add(p.prop);
        }
    }

    /** Composes one property into cNum / cUnit or cStr. */
    private composeInto(prop: string): typeof NONE | typeof NUMBER | typeof STRING {
        let kind: typeof NONE | typeof NUMBER | typeof STRING = NONE;
        let num = 0;
        let unit = '';
        let str = '';
        let abs = false;
        for (const channel of this.channels) {
            if (!channel.active || !(prop in channel.values)) continue;
            const v = channel.values[prop];
            if (typeof v === 'string') {
                str = v;
                kind = STRING;
                continue;
            }
            const u = channel.units[prop];
            if (u) unit = u;
            if (channel.composition === 'add') {
                const under = kind === NUMBER ? num : neutralValue(prop);
                num = isScaleProp(prop) ? under * v : under + v;
            } else {
                num = v;
                // A Replace channel sets the value; Add channels on top keep its kind.
                abs = !!channel.absolute?.[prop];
            }
            kind = NUMBER;
        }
        if (kind === STRING) this.cStr = str;
        else if (kind === NUMBER) {
            this.cNum = num;
            this.cUnit = unit || defaultUnit(prop);
            this.cAbs = abs;
        }
        return kind;
    }

    private writeTransform(x: number, xUnit: string, y: number, yUnit: string, rotate: number, sx: number, sy: number): void {
        if (this.transform === undefined) this.transform = this.buildTypedTransform();

        // Gameface bug (cohtml 3.1.2): if the first set of a
        // CSSTransformValue has a translate of exactly (0, 0), that object stays
        // broken. Until it has been set once with a non-zero translate, use strings.
        const typed = this.transform && this.map && (this.transformSetOnce || x !== 0 || y !== 0);

        if (typed && this.transform && this.map) {
            writeTypedTransform(this.transform, x, xUnit, y, yUnit, rotate, sx, sy);
            this.map.set('transform', this.transform.value);
            this.transformSetOnce = true;
            this.strings.delete('transform');
        } else {
            this.writeString('transform', transformString(x, xUnit, y, yUnit, this.base.css, rotate, sx, sy));
        }
        this.written.add('transform');
    }

    private buildTypedTransform(): TypedTransform | null {
        if (!this.map) return null;
        return buildTransform(this.base.parts);
    }

    private writeNumber(prop: string, num: number, unit: string): void {
        if (this.map && supportsTypedUnits() && isTypedOMProperty(prop)) {
            let unitValue = this.units.get(prop);
            const u = typedUnit(unit);
            if (!unitValue || unitValue.unit !== u) {
                unitValue = new CSSUnitValue(num, u);
                this.units.set(prop, unitValue);
            } else {
                unitValue.value = num;
            }
            this.map.set(prop, unitValue);
            this.strings.delete(prop);
        } else {
            this.writeString(prop, `${num}${unit}`);
        }
    }

    private writeString(prop: string, value: string): void {
        if (this.strings.get(prop) === value) return;
        this.strings.set(prop, value);
        this.el.style.setProperty(prop, value);
    }

    private removeInline(prop: string): void {
        if (this.map) this.map.delete(prop);
        else this.el.style.removeProperty(prop);
        this.written.delete(prop);
        this.strings.delete(prop);
    }
}

/** `translate <base parts> rotate scale` as a kept CSSTransformValue, or null when the engine can't build it. */
function buildTransform(parts: BaseTransform['parts']): TypedTransform | null {
    if (!supportsTypedTransform()) return null;
    try {
        const baseComponents = createBaseComponents(parts);
        if (!baseComponents) return null;
        const translate = new CSSTranslate(new CSSUnitValue(0, 'px'), new CSSUnitValue(0, 'px'));
        const rotate = new CSSRotate(new CSSUnitValue(0, 'deg'));
        const scale = new CSSScale(1, 1);
        const value = new CSSTransformValue([translate, ...baseComponents, rotate, scale]);
        return { value, rotateAt: 1 + baseComponents.length, scaleAt: 2 + baseComponents.length, x: 0, y: 0, xUnit: 'px', yUnit: 'px' };
    } catch {
        return null;
    }
}

/** The base's z rotation and scale per axis, and whether it has parts absolute values can't undo. */
interface BaseAbs {
    rotate: number;
    sx: number;
    sy: number;
    /** A skew, 3D rotation or matrix: absolute rotate and scale fall back to relative. */
    odd: boolean;
}

function baseAbsOf(base: BaseTransform): BaseAbs {
    const out: BaseAbs = { rotate: 0, sx: 1, sy: 1, odd: false };
    for (const part of base.parts) {
        if (part.kind === 'rotate') {
            if (part.axis[2] === 1) out.rotate += part.deg;
            else out.odd = true;
        } else if (part.kind === 'scale') {
            out.sx *= part.x;
            out.sy *= part.y;
        } else {
            out.odd = true;
        }
    }
    return out;
}

const warned = new Set<string>();
function warnOnce(message: string): void {
    if (warned.has(message)) return;
    warned.add(message);
    console.warn(`[gameface-motion] ${message}`);
}

/** True when `newer` has every property of `older`. */
function covers(newer: Channel, older: Channel): boolean {
    for (const prop in older.values) if (!(prop in newer.values)) return false;
    return true;
}

const NONE = 0;
const NUMBER = 1;
const STRING = 2;

/** Puts the composed parts into a kept CSSTransformValue. */
function writeTypedTransform(t: TypedTransform, x: number, xUnit: string, y: number, yUnit: string, rotate: number, sx: number, sy: number): void {
    writeTranslate(t, x, xUnit || 'px', y, yUnit || 'px');
    ((t.value[t.rotateAt] as CSSRotate).angle as CSSUnitValue).value = rotate;
    const scale = t.value[t.scaleAt] as CSSScale;
    setNumberish(scale, 'x', sx);
    setNumberish(scale, 'y', sy);
}

function transformString(x: number, xUnit: string, y: number, yUnit: string, baseCss: string, rotate: number, sx: number, sy: number): string {
    const base = baseCss ? ` ${baseCss}` : '';
    return `translate(${x}${xUnit}, ${y}${yUnit})${base} rotate(${rotate}deg) scale(${sx}, ${sy})`;
}

/**
 * Gameface bug (cohtml 3.1.2 and 3.2.0): on a CSSTranslate inside a CSSTransformValue,
 * changing `y` (its `.value`, or a new unit value) writes x instead, and y is never
 * drawn. Only a new CSSTranslate in the value's slot draws both. So x alone is changed
 * in place, and a change of y (or a unit) puts in a new component.
 */
/**
 * The Typed OM name of a CSS unit. Gameface makes `new CSSUnitValue(n, '%')` a plain number, which
 * renders as px; `'percent'` is the Typed OM name.
 */
const typedUnit = (unit: string): string => (unit === '%' ? 'percent' : unit || 'number');

function writeTranslate(t: TypedTransform, x: number, xUnit: string, y: number, yUnit: string): void {
    if (x === t.x && y === t.y && xUnit === t.xUnit && yUnit === t.yUnit) return;
    // Always a new CSSTranslate: in Gameface, changing the kept translate's x in place loses its
    // y (it shows translateY(0px)), e.g. on a staggered child holding its first frame.
    t.value[0] = new CSSTranslate(new CSSUnitValue(x, typedUnit(xUnit)), new CSSUnitValue(y, typedUnit(yUnit)));
    t.x = x;
    t.y = y;
    t.xUnit = xUnit;
    t.yUnit = yUnit;
}

/** CSSScale parts are CSSNumberish: Gameface holds them as unit values, mutated in place. */
function setNumberish(scale: CSSScale, axis: 'x' | 'y', v: number): void {
    const current = scale[axis] as unknown;
    if (current && typeof current === 'object' && 'value' in current) (current as CSSUnitValue).value = v;
    else scale[axis] = v;
}

/** One frame of a group's values, built once and set on every element of the group. */
interface SharedFrame {
    /** The shared CSSTransformValue, a transform string, or null when no transform part is animated. */
    transform: CSSTransformValue | string | null;
    props: FrameProp[];
    /** Every value is a Typed OM object, so an element that took this channel's write can skip its bookkeeping. */
    allTyped: boolean;
}

interface FrameProp {
    prop: string;
    unitValue: CSSUnitValue | null;
    str: string;
}

/** Reused by every group and frame: writeShared doesn't re-enter, and nothing keeps a frame after it returns. */
const frame: SharedFrame = { transform: null, props: [], allTyped: true };
const propPool: FrameProp[] = [];

function pushProp(prop: string, unitValue: CSSUnitValue | null, str: string): void {
    const i = frame.props.length;
    const p = propPool[i] ?? (propPool[i] = { prop: '', unitValue: null, str: '' });
    p.prop = prop;
    p.unitValue = unitValue;
    p.str = str;
    frame.props.push(p);
}

/**
 * Typed OM objects every group's shared write mutates. `set` copies the value into the
 * element (checked on cohtml 3.1.2, 3.2.0 and 3.3.1), so one set serves every group in
 * turn, and the (0, 0) first-set workaround is paid once per page, not once per `play`.
 */
const sharedUnits = new Map<string, CSSUnitValue>();

const T_PART = 1, R_PART = 2, S_PART = 4;

/**
 * A shared transform with only the parts a group animates (`set` copies every component,
 * so `translate rotate(0) scale(1)` costs three copies per element when only x moves).
 * One per combination of parts; null when the engine can't build it.
 */
interface PartsTransform {
    value: CSSTransformValue;
    translateAt: number;
    rotateAt: number;
    scaleAt: number;
    x: number;
    y: number;
    xUnit: string;
    yUnit: string;
    setOnce: boolean;
}

const partsTransforms = new Map<number, PartsTransform | null>();

function partsTransform(parts: number): PartsTransform | null {
    let t = partsTransforms.get(parts);
    if (t !== undefined) return t;
    t = null;
    try {
        const components: CSSTransformComponent[] = [];
        let translateAt = -1, rotateAt = -1, scaleAt = -1;
        if (parts & T_PART) {
            translateAt = components.length;
            components.push(new CSSTranslate(new CSSUnitValue(0, 'px'), new CSSUnitValue(0, 'px')));
        }
        if (parts & R_PART) {
            rotateAt = components.length;
            components.push(new CSSRotate(new CSSUnitValue(0, 'deg')));
        }
        if (parts & S_PART) {
            scaleAt = components.length;
            components.push(new CSSScale(1, 1));
        }
        t = { value: new CSSTransformValue(components), translateAt, rotateAt, scaleAt, x: 0, y: 0, xUnit: 'px', yUnit: 'px', setOnce: false };
    } catch {
        t = null;
    }
    partsTransforms.set(parts, t);
    return t;
}

function writePartsTransform(t: PartsTransform, x: number, xUnit: string, y: number, yUnit: string, rotate: number, sx: number, sy: number): void {
    if (t.translateAt >= 0 && (x !== t.x || y !== t.y || xUnit !== t.xUnit || yUnit !== t.yUnit)) {
        if (y === 0 && t.y === 0 && xUnit === t.xUnit && yUnit === t.yUnit) {
            // The Gameface bug (see writeTranslate) loses y when x changes in place; with y
            // staying 0 there is nothing to lose, and no new objects are needed.
            ((t.value[t.translateAt] as CSSTranslate).x as CSSUnitValue).value = x;
        } else {
            t.value[t.translateAt] = new CSSTranslate(new CSSUnitValue(x, typedUnit(xUnit)), new CSSUnitValue(y, typedUnit(yUnit)));
        }
        t.x = x;
        t.y = y;
        t.xUnit = xUnit;
        t.yUnit = yUnit;
    }
    if (t.rotateAt >= 0) ((t.value[t.rotateAt] as CSSRotate).angle as CSSUnitValue).value = rotate;
    if (t.scaleAt >= 0) {
        const scale = t.value[t.scaleAt] as CSSScale;
        setNumberish(scale, 'x', sx);
        setNumberish(scale, 'y', sy);
    }
}

function partsString(parts: number, x: number, xUnit: string, y: number, yUnit: string, rotate: number, sx: number, sy: number): string {
    let s = '';
    if (parts & T_PART) s += `translate(${x}${xUnit}, ${y}${yUnit})`;
    if (parts & R_PART) s += `${s ? ' ' : ''}rotate(${rotate}deg)`;
    if (parts & S_PART) s += `${s ? ' ' : ''}scale(${sx}, ${sy})`;
    return s;
}

/**
 * Bumped whenever any element's channels change. A channel's ready list is rebuilt when it was
 * made under an older epoch.
 */
let shareEpoch = 0;

/** A channel's elements split into those that can take its shared write and those that compose on their own. */
interface ReadyList {
    epoch: number;
    share: ElementWriter[];
    other: ElementWriter[];
}

const readyLists = new WeakMap<Channel, ReadyList>();

/**
 * Which of the channel's elements show only this channel and have no base, so they can take
 * the shared write. That only changes when some element's channels change, so it is cached;
 * whether an element is already queued changes every flush and is checked in the loop.
 */
function readyList(channel: Channel): ReadyList {
    let r = readyLists.get(channel);
    if (r && r.epoch === shareEpoch) return r;
    if (!r) readyLists.set(channel, (r = { epoch: 0, share: [], other: [] }));
    const list = r;
    list.epoch = shareEpoch;
    list.share.length = 0;
    list.other.length = 0;
    channel.writers.forEach((w) => {
        if (w.map !== null && w.showsOnly(channel) && !w.base.parts.length) list.share.push(w);
        else list.other.push(w);
    });
    return list;
}

/**
 * The group fast path (one tween per group). When a `replace` channel is the
 * only thing animating each of its elements, and none of them has a base transform,
 * every element shows the same values: compose them once, mutate one shared set of
 * Typed OM objects, and set that on each element. Elements that don't qualify (another
 * channel, a base, already queued) are queued to compose and write on their own.
 */
function writeShared(channel: Channel): void {
    const writers = channel.writers;
    if (!channel.active || channel.composition !== 'replace' || writers.size < 2 || !supportsTypedTransform()) {
        writers.forEach(markDirty);
        return;
    }

    const values = channel.values;
    const units = channel.units;

    frame.transform = null;
    frame.allTyped = true;
    frame.props.length = 0;
    let parts = 0;
    let x = 0, xUnit = 'px', y = 0, yUnit = 'px', rotate = 0, scale = 1, scaleX = 1, scaleY = 1;
    for (const prop in values) {
        const v = values[prop];
        if (!isTransformProp(prop)) {
            if (typeof v === 'string') {
                pushProp(prop, null, v);
                frame.allTyped = false;
            } else {
                const unit = units[prop] || defaultUnit(prop);
                if (supportsTypedUnits() && isTypedOMProperty(prop)) {
                    const u = typedUnit(unit);
                    let unitValue = sharedUnits.get(prop);
                    if (!unitValue || unitValue.unit !== u) sharedUnits.set(prop, (unitValue = new CSSUnitValue(v, u)));
                    else unitValue.value = v;
                    pushProp(prop, unitValue, '');
                } else {
                    pushProp(prop, null, `${v}${unit}`);
                    frame.allTyped = false;
                }
            }
            continue;
        }
        if (typeof v === 'string') {
            // A transform part as a string isn't something the composer handles either; let each element decide.
            writers.forEach(markDirty);
            return;
        }
        const unit = units[prop] || defaultUnit(prop);
        switch (prop) {
            case 'x': x = v; xUnit = unit; parts |= T_PART; break;
            case 'y': y = v; yUnit = unit; parts |= T_PART; break;
            case 'rotate': rotate = v; parts |= R_PART; break;
            case 'scale': scale = v; parts |= S_PART; break;
            case 'scaleX': scaleX = v; parts |= S_PART; break;
            case 'scaleY': scaleY = v; parts |= S_PART; break;
        }
    }

    if (parts) {
        const t = partsTransform(parts);
        // Same Gameface (0, 0) first-set bug as in writeTransform, when there is a translate.
        if (t && (t.setOnce || !(parts & T_PART) || x !== 0 || y !== 0)) {
            writePartsTransform(t, x, xUnit, y, yUnit, rotate, scale * scaleX, scale * scaleY);
            t.setOnce = true;
            frame.transform = t.value;
        } else {
            frame.transform = partsString(parts, x, xUnit, y, yUnit, rotate, scale * scaleX, scale * scaleY);
            frame.allTyped = false;
        }
    }

    const ready = readyList(channel);
    for (let i = 0; i < ready.other.length; i++) markDirty(ready.other[i]);
    const share = ready.share;
    for (let i = 0; i < share.length; i++) {
        const w = share[i];
        // Already queued to compose on its own this flush.
        if (!w.queued) w.applyShared(frame, channel);
    }
}

setBeforeWrites(() => forEachChangedChannel(writeShared));

const writers = new WeakMap<HTMLElement, ElementWriter>();

/** The element's writer; one per element, shared by every motion instance that animates it. */
export function getWriter(el: HTMLElement, base?: BaseValues): ElementWriter {
    let writer = writers.get(el);
    if (!writer) {
        writer = new ElementWriter(el, base);
        writers.set(el, writer);
    }
    return writer;
}

/** The element's writer if it has one, without creating it (for cleanup of elements that may never have animated). */
export function peekWriter(el: HTMLElement): ElementWriter | undefined {
    return writers.get(el);
}
