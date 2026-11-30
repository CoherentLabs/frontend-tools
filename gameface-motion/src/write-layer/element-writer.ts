import type { BaseValues, PropName } from '../types';
import { defaultUnit, isScaleProp, isTransformProp, neutralValue, TRANSFORM_PROPS, type NumericValue } from '../values';
import { createBaseComponents, parseBase, type BaseTransform } from './base';
import { createChannel, type Channel } from './channel';
import { markDirty } from './scheduler';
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
    /** The translate's y as last written, and both units (see `writeTranslate`). */
    y: number;
    xUnit: string;
    yUnit: string;
}

type Composed = NumericValue | string;

/**
 * Writes one element's animated values (§14.4).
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
    private readonly map: StylePropertyMap | null;
    private channels: Channel[] = [];
    /** CSS properties this writer has written inline. */
    private written = new Set<string>();
    private strings = new Map<string, string>();
    private units = new Map<string, CSSUnitValue>();
    /** undefined: not built yet; null: string path. */
    private transform: TypedTransform | null | undefined;
    private transformSetOnce = false;

    constructor(el: HTMLElement, base?: BaseValues) {
        this.el = el;
        this.base = parseBase(base);
        this.map = 'attributeStyleMap' in el ? el.attributeStyleMap : null;
    }

    /** Feeds a channel into this element. A newer `replace` channel drops older ones it fully covers. */
    add(channel: Channel): void {
        if (channel.composition === 'replace') {
            const props = Object.keys(channel.values);
            for (const older of this.channels.slice()) {
                if (!older.droppable || older.composition !== 'replace') continue;
                if (Object.keys(older.values).every((p) => props.indexOf(p) > -1)) this.remove(older);
            }
        }
        this.channels.push(channel);
        channel.writers.add(this);
        markDirty(this);
    }

    remove(channel: Channel): void {
        const index = this.channels.indexOf(channel);
        if (index === -1) return;
        this.channels.splice(index, 1);
        channel.writers.delete(this);
        if (!channel.writers.size) channel.onOrphan?.();
        markDirty(this);
    }

    has(channel: Channel): boolean {
        return this.channels.indexOf(channel) > -1;
    }

    /** The value the element shows now for a property: composed channels, else base, else neutral. Used for `from: "current"`. */
    current(prop: PropName): Composed {
        this.sort();
        const v = this.compose(prop);
        if (v !== undefined) return v;
        if (prop === 'opacity' && this.base.opacity !== undefined) return { num: this.base.opacity, unit: '' };
        return { num: neutralValue(prop), unit: defaultUnit(prop) };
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

    /** Compose order: `order`, then creation (§16: the clip that started most recently wins). */
    private sort(): void {
        this.channels.sort((a, b) => a.order - b.order || a.seq - b.seq);
    }

    write(): void {
        this.sort();
        const seen = new Set<string>();

        let transformAnimated = false;
        TRANSFORM_PROPS.forEach((prop) => {
            if (this.compose(prop) !== undefined) transformAnimated = true;
        });
        if (transformAnimated) {
            this.writeTransform();
            seen.add('transform');
        }

        for (const channel of this.channels) {
            for (const prop of Object.keys(channel.values)) {
                if (isTransformProp(prop) || seen.has(prop)) continue;
                const v = this.compose(prop);
                if (v === undefined) continue;
                seen.add(prop);
                this.writeProperty(prop, v);
            }
        }

        this.written.forEach((prop) => {
            if (!seen.has(prop)) this.removeInline(prop);
        });
    }

    private compose(prop: string): Composed | undefined {
        let num: number | undefined;
        let unit = defaultUnit(prop);
        let str: string | undefined;

        for (const channel of this.channels) {
            if (!channel.active || !(prop in channel.values)) continue;
            const v = channel.values[prop];
            if (typeof v === 'string') {
                str = v;
                num = undefined;
                continue;
            }
            if (channel.units[prop]) unit = channel.units[prop];
            if (channel.composition === 'add') {
                const under = num ?? neutralValue(prop);
                num = isScaleProp(prop) ? under * v : under + v;
            } else {
                num = v;
            }
            str = undefined;
        }

        if (str !== undefined) return str;
        return num === undefined ? undefined : { num, unit };
    }

    private numeric(prop: string): NumericValue {
        const v = this.compose(prop);
        if (v === undefined || typeof v === 'string') return { num: neutralValue(prop), unit: defaultUnit(prop) };
        return v;
    }

    private writeTransform(): void {
        const x = this.numeric('x');
        const y = this.numeric('y');
        const rotate = this.numeric('rotate').num;
        const scale = this.numeric('scale').num;
        const sx = scale * this.numeric('scaleX').num;
        const sy = scale * this.numeric('scaleY').num;

        if (this.transform === undefined) this.transform = this.buildTypedTransform();

        // Gameface bug (cohtml 3.1.2, found by GFUI): if the first set of a
        // CSSTransformValue has a translate of exactly (0, 0), that object stays
        // broken. Until it has been set once with a non-zero translate, use strings.
        const typed = this.transform && this.map && (this.transformSetOnce || x.num !== 0 || y.num !== 0);

        if (typed && this.transform && this.map) {
            const t = this.transform;
            const scaleComponent = t.value[t.scaleAt] as CSSScale;
            writeTranslate(t, x, y);
            ((t.value[t.rotateAt] as CSSRotate).angle as CSSUnitValue).value = rotate;
            setNumberish(scaleComponent, 'x', sx);
            setNumberish(scaleComponent, 'y', sy);
            this.map.set('transform', t.value);
            this.transformSetOnce = true;
            this.strings.delete('transform');
        } else {
            const base = this.base.css ? ` ${this.base.css}` : '';
            this.writeString('transform', `translate(${x.num}${x.unit}, ${y.num}${y.unit})${base} rotate(${rotate}deg) scale(${sx}, ${sy})`);
        }
        this.written.add('transform');
    }

    private buildTypedTransform(): TypedTransform | null {
        if (!this.map || !supportsTypedTransform()) return null;
        try {
            const baseComponents = createBaseComponents(this.base.parts);
            if (!baseComponents) return null;
            const translate = new CSSTranslate(new CSSUnitValue(0, 'px'), new CSSUnitValue(0, 'px'));
            const rotate = new CSSRotate(new CSSUnitValue(0, 'deg'));
            const scale = new CSSScale(1, 1);
            const value = new CSSTransformValue([translate, ...baseComponents, rotate, scale]);
            return { value, rotateAt: 1 + baseComponents.length, scaleAt: 2 + baseComponents.length, y: 0, xUnit: 'px', yUnit: 'px' };
        } catch {
            return null;
        }
    }

    private writeProperty(prop: string, v: Composed): void {
        if (typeof v !== 'string' && this.map && supportsTypedUnits() && isTypedOMProperty(prop)) {
            let unitValue = this.units.get(prop);
            const unit = v.unit || 'number';
            if (!unitValue || unitValue.unit !== unit) {
                unitValue = new CSSUnitValue(v.num, unit);
                this.units.set(prop, unitValue);
            } else {
                unitValue.value = v.num;
            }
            this.map.set(prop, unitValue);
            this.strings.delete(prop);
        } else {
            this.writeString(prop, typeof v === 'string' ? v : `${v.num}${v.unit}`);
        }
        this.written.add(prop);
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

/**
 * Gameface bug (cohtml 3.1.2 and 3.2.0): on a CSSTranslate inside a CSSTransformValue,
 * changing `y` (its `.value`, or a new unit value) writes x instead, and y is never
 * drawn. Only a new CSSTranslate in the value's slot draws both. So x alone is changed
 * in place, and a change of y (or a unit) puts in a new component.
 */
function writeTranslate(t: TypedTransform, x: NumericValue, y: NumericValue): void {
    const xUnit = x.unit || 'px';
    const yUnit = y.unit || 'px';
    if (y.num === t.y && yUnit === t.yUnit && xUnit === t.xUnit) {
        ((t.value[0] as CSSTranslate).x as CSSUnitValue).value = x.num;
        return;
    }
    t.value[0] = new CSSTranslate(new CSSUnitValue(x.num, xUnit), new CSSUnitValue(y.num, yUnit));
    t.y = y.num;
    t.xUnit = xUnit;
    t.yUnit = yUnit;
}

/** CSSScale parts are CSSNumberish: Gameface holds them as unit values, mutated in place. */
function setNumberish(scale: CSSScale, axis: 'x' | 'y', v: number): void {
    const current = scale[axis] as unknown;
    if (current && typeof current === 'object' && 'value' in current) (current as CSSUnitValue).value = v;
    else scale[axis] = v;
}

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
