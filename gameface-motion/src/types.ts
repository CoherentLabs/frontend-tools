/**
 * Data formats the editor writes and the runtime reads.
 * Coherent Editor spec, 30 Output §14 (D-75): the library is `src/assets/animations.json`,
 * each screen or component has its own `<Name>.motion.json`.
 */

/** An element id: the `data-gf-id` (or, for instances, `data-gf-iid`) value in the file. */
export type ElementId = string;

/**
 * Animated property, using the editor's names for transform parts and
 * CSS names for everything else (`background-color`, `filter`…). §14.1
 */
export type PropName = 'x' | 'y' | 'rotate' | 'scale' | 'scaleX' | 'scaleY' | 'opacity' | (string & {});

/** A value with its unit (`"20px"`, `"2vh"`, `"12deg"`), a plain number, or a colour / filter string. */
export type KeyframeValue = string | number;

/** One keyframe of a track. §14.1 */
export interface Keyframe {
    /** Time in ms from the start of the animation. */
    at: number;
    to?: KeyframeValue;
    /** Only on the first keyframe: start from the element's current value (F-211). */
    from?: KeyframeValue | 'current';
    /** Easing of the segment arriving at this keyframe (F-213). */
    ease?: string;
    /**
     * The spec's per-keyframe switch (F-211). Only the first keyframe's counts: `false` there
     * makes the whole track absolute, like `{ absolute: true }` on the track.
     */
    relative?: boolean;
}

/**
 * A track with its options. `absolute: true` makes rotate and scale final values instead of
 * offsets on the element's base: "rotate to 0deg" straightens any tilted element. Move (x / y)
 * is the same either way; opacity and colours are always absolute. A plain keyframe list is
 * a relative track.
 */
export interface TrackObject {
    absolute?: boolean;
    keyframes: Keyframe[];
}

/** A track as the editor saves it. */
export type Track = Keyframe[] | TrackObject;

/** One animation in the library. §14.1 */
export interface AnimationDef {
    duration: number;
    /** anime.js easing name with modifiers: `outQuad`, `inOutBack(1.7)`, `steps(5)`, `cubicBezier(.2, .8, .2, 1)`, `spring({ … })`. */
    ease?: string;
    repeat?: number | 'infinite';
    alternate?: boolean;
    tracks: Record<PropName, Track>;
}

/**
 * One value of the shorthand: a value, `'current'` (first only: start from what the element
 * shows), or a keyframe without `at`. The values are spread evenly over the duration.
 */
export type ShorthandValue = KeyframeValue | 'current' | Omit<Keyframe, 'at'>;

/** A track written by hand: full keyframes, the shorthand list, or either with options. */
export type TrackInput = Keyframe[] | ShorthandValue[] | { absolute?: boolean; keyframes: Keyframe[] | ShorthandValue[] };

/** An animation written in code: a library entry whose tracks may use the shorthand. */
export interface AnimationInput {
    duration: number;
    ease?: string;
    repeat?: number | 'infinite';
    alternate?: boolean;
    tracks: Record<PropName, TrackInput>;
}

/** `src/assets/animations.json`. §14.1 */
export interface Library {
    schemaVersion: 1;
    animations: Record<string, AnimationDef>;
}

/** hold none / before / after / both (§16). */
export type Hold = 'none' | 'before' | 'after' | 'both';

/** A slot entry with per-use overrides. §14.2 */
export interface SlotEntryObject {
    animation: string;
    duration?: number;
    delay?: number;
    ease?: string;
    repeat?: number | 'infinite';
    alternate?: boolean;
}

/** An animation passed through a component prop (§12.1). */
export interface AnimationPropRef {
    prop: string;
}

/**
 * A timeline played from a slot or a custom trigger (§16). The slot's promise waits for the
 * whole timeline, so an element hides only when its On hide timeline has ended.
 */
export interface SlotTimelineRef {
    timeline: string;
}

/** A library name, an entry with overrides, a component animation prop, or a timeline. */
export type SlotEntry = string | SlotEntryObject | AnimationPropRef | SlotTimelineRef;

/** What `play` takes: a slot entry, or an inline animation (code only; never in a motion file). */
export type PlayEntry = SlotEntry | AnimationInput;

export type SlotName = 'show' | 'hide' | 'loop' | 'create' | 'destroy' | 'timeline';

/** Trigger slots of one element. §14.2 */
export interface ElementSlots {
    show?: SlotEntry[];
    hide?: SlotEntry[];
    loop?: SlotEntry[];
    create?: SlotEntry[];
    destroy?: SlotEntry[];
    /** Animations this element may use as timeline clips (F-208). */
    timeline?: SlotEntry[];
    /** Custom triggers by name (F-206). */
    custom?: Record<string, SlotEntry[]>;
}

/**
 * Starting values the wrapper needs, since it can't read a transform it didn't set.
 * Transform parts (`rotate`, `rotateX`, `rotateY`, `scaleX`, `scaleY`) or, only for skew or
 * perspective, `matrix` / `matrix3d`; plus `opacity`. §14.2, F-235
 */
export type BaseValues = Record<string, KeyframeValue>;

/** A Smart animate state group. §13.6, §14.2 */
export interface StateGroupMotion {
    duration: number;
    ease?: string;
    /** Per-pair overrides, keyed `"From>To"`. */
    pairs?: Record<string, { duration?: number; ease?: string }>;
    /** element id → property → state name → value */
    values: Record<ElementId, Record<PropName, Record<string, KeyframeValue>>>;
    onChange?: StateChangeEntry[];
}

/** On state change (F-209). */
export interface StateChangeEntry {
    from: string;
    to: string;
    mode: 'with' | 'instead';
    play: Record<ElementId, SlotEntry[]>;
}

/** A clip on a timeline track. §16 */
export interface TimelineClip {
    id: string;
    animation: string;
    start: number;
    /** Stretches the animation for this clip only (F-214). */
    duration?: number;
    /**
     * Plays only part of the animation, in the animation's own ms (before `duration` stretches it).
     * `start` cuts the beginning, `end` the end; with hold the element keeps the value at the cut.
     * Split at playhead makes two clips of one animation: `A { trim.end: t }`, `B { trim.start: t }`.
     * A plain number is read as `{ end }`.
     */
    trim?: ClipTrim | number;
    ease?: string;
    hold?: Hold;
    /**
     * Replace: where clips overlap on an element, the one that started most recently wins (the
     * order in `clips` breaks ties). Add: values add up (scale multiplies). Composed by the write layer.
     */
    blend?: 'replace' | 'add';
    stagger?: { each: number; from: 'first' | 'last' | 'center' | 'random' };
}

export interface ClipTrim {
    start?: number;
    end?: number;
}

export interface TimelineTrack {
    target: ElementId;
    clips: TimelineClip[];
}

export interface TimelineDef {
    tracks: TimelineTrack[];
}

/** `<Name>.motion.json`. §14.2 */
export interface MotionData {
    schemaVersion: 1;
    outroTimeout?: number;
    base?: Record<ElementId, BaseValues>;
    elements?: Record<ElementId, ElementSlots>;
    states?: Record<string, StateGroupMotion>;
    timelines?: Record<string, TimelineDef>;
}

/** §23.3 */
export interface Timeline {
    /**
     * Resolves `true` when it ran to its end (or `finish()` skipped there), `false` when it was
     * stopped, cleared or played again before it ended.
     */
    play(): Promise<boolean>;
    pause(): void;
    reverse(): void;
    /** Clears the inline values and resumes the slots on its elements. */
    stop(): void;
    /** Editor scrubbing. */
    seek(t: number): void;
    /** Skip to end, `seek(duration)`. */
    finish(): void;
    speed: number;
    readonly duration: number;
}

/** A timeline target in code: a `data-gf-id`, an element, or a getter read when it starts. */
export type TimelineTarget = ElementId | HTMLElement | (() => HTMLElement | null | undefined);

/** Where `add` places a clip: ms from the start, or `'+=N'` / `'-=N'` from the previous clip's end. */
export type TimelineAt = number | `+=${number}` | `-=${number}`;

/** Clip settings for `TimelineBuilder.add`. `stagger` as a number is `each`, from the first child. */
export interface TimelineAddOptions {
    at?: TimelineAt;
    duration?: number;
    trim?: ClipTrim | number;
    ease?: string;
    hold?: Hold;
    blend?: 'replace' | 'add';
    stagger?: number | { each: number; from: 'first' | 'last' | 'center' | 'random' };
}

/** A timeline written in code (`motion.createTimeline()`): plays like one from the motion file. */
export interface TimelineBuilder extends Timeline {
    /** Adds one clip. Without `at`, it starts where the previous clip added ends (the first at 0). */
    add(target: TimelineTarget, animation: string | AnimationInput, options?: TimelineAddOptions): TimelineBuilder;
    /**
     * The `timelines` entry for a motion file. Throws if a target has no `data-gf-id` or an
     * animation is inline, since a motion file names both.
     */
    toJSON(): TimelineDef;
}

/** Options of `animate()`. */
export interface AnimateOptions {
    /** ms. Default 300. */
    duration?: number;
    /** Default `outQuad`. */
    ease?: string;
    delay?: number;
    repeat?: number | 'infinite';
    alternate?: boolean;
    /** ms between targets, or how to order them. */
    stagger?: number | { each: number; from?: 'first' | 'last' | 'center' | 'random' };
    /** `replace` (default): the newest wins. `add`: on top of what plays. */
    blend?: 'replace' | 'add';
    /** `false` to start it later with `play()`. */
    autoplay?: boolean;
}

/** `animate()` in one object: the tracks and the options together. */
export interface AnimateDef extends AnimateOptions {
    tracks: Record<PropName, TrackInput>;
}

/**
 * A running `animate()`. Await it like `play`: `true` when it ran to the end, `false` when
 * it was stopped or interrupted.
 */
export interface AnimateHandle extends PromiseLike<boolean> {
    play(): void;
    pause(): void;
    reverse(): void;
    seek(t: number): void;
    /** Stops it and clears the values it wrote. */
    stop(): void;
}

export type AnimateTargets = HTMLElement | ArrayLike<HTMLElement>;

export interface SeekTarget {
    animation?: string;
    timeline?: string;
    el?: HTMLElement;
}

/** §23.2, framework-free. GFUI's `createMotion` / `MotionShow` wrap this. */
export interface Motion {
    /**
     * The promises below resolve to `true` when every animation ran to its end, and to
     * `false` when one was interrupted (stopped, cleared, or a hide reversed by a show).
     * MotionShow unmounts only on `true`.
     */
    /** A library name, an entry with overrides, a timeline, or an inline animation (shorthand allowed). */
    play(el: HTMLElement | HTMLElement[], anim: PlayEntry | PlayEntry[]): Promise<boolean>;
    /** A one-off animation on these elements, cleared with this instance (`clearMotion`). */
    animate(targets: AnimateTargets, tracks: Record<PropName, TrackInput>, options?: AnimateOptions): AnimateHandle;
    animate(targets: AnimateTargets, def: AnimateDef): AnimateHandle;
    /** A timeline written in code. */
    createTimeline(): TimelineBuilder;
    stop(el: HTMLElement): void;
    reverse(el: HTMLElement): void;
    slot(el: HTMLElement, slot: SlotName): Promise<boolean>;
    /** Custom trigger; no id means every element with that slot. */
    trigger(name: string, elementId?: ElementId): Promise<boolean>;
    timeline(name: string): Timeline;
    /** Show step: becomes visible, plays On show. */
    show(el: HTMLElement): Promise<boolean>;
    /** Hide step: plays On hide, then hidden (only when it resolves `true`). */
    hide(el: HTMLElement): Promise<boolean>;
    /** Smart animate between two states of a group (§13.6). The caller switches the class. */
    transition(group: string, from: string, to: string): Promise<boolean>;
    /** Animation or timeline finished. Returns an unsubscribe function. */
    onEnd(name: string, fn: () => void): () => void;
    /** Editor previews only (20 View §5.7). */
    seek(target: SeekTarget, t: number): void;
    /**
     * The element is being removed: cancels its clips in playing timelines (the rest keeps
     * playing), stops its animations and drops what the runtime keeps for it. GFUI's Motion
     * bindings call this from the element's cleanup (§16).
     */
    release(el: HTMLElement): void;
    /** Stops everything and clears the inline values it wrote (20 View §5.7). */
    clearMotion(): void;
    /** clearMotion plus releases timelines; call on unmount. */
    destroy(): void;
}

export interface MotionOptions {
    /** The screen or component root, or a getter for it (Solid refs are set after mount). */
    root: HTMLElement | (() => HTMLElement);
    /** Slots, states, timelines. Leave it out for a screen that only plays animations. */
    data?: MotionData;
    library: Library;
    /**
     * Finds the elements of an id. Default: `[data-gf-id]` / `[data-gf-iid]` inside the root.
     * GFUI passes its own to include portal containers the screen owns (§23.1).
     */
    resolve?: (id: ElementId, root: HTMLElement) => HTMLElement[];
    /** Values of animation props (`{ "prop": "enterAnimation" }`, §12.1). */
    props?: () => Record<string, SlotEntry | SlotEntry[] | undefined>;
}
