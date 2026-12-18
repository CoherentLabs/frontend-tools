import { stagger as animeStagger } from 'animejs/utils';
import type { AnimationParams, JSAnimation } from 'animejs';
import { buildAnimation, createAnimation, readsCurrent, seekAnimation, toChannelValue } from './animation';
import { checkLibrary, checkVersion, toAnimationDef } from './define';
import { resolveEase } from './easing';
import { createTimelineRunner, trimRange, type RunnerClip, type RunnerDef, type TimelineContext, type TimelineRunner } from './timeline';
import type {
    AnimateDef, AnimateHandle, AnimateOptions, AnimateTargets, AnimationDef, AnimationInput, ElementId, ElementSlots,
    KeyframeValue, Library, Motion, MotionData, MotionOptions, PlayEntry, PropName, SeekTarget, SlotEntryObject, SlotName,
    Timeline, TimelineBuilder, TimelineDef, TimelineTarget, TrackInput,
} from './types';
import { channelChanged, createChannel, type Channel } from './write-layer/channel';
import { getWriter, peekWriter, type ElementWriter } from './write-layer/element-writer';
import { flush } from './write-layer/scheduler';

type PlayKind = SlotName | 'custom' | 'state' | 'play' | 'preview' | 'animate';

interface Playback {
    /** The library name; empty for an inline animation. */
    name: string;
    /** What plays: the same object for every play of a library animation. */
    def: AnimationDef | null;
    kind: PlayKind;
    anim: JSAnimation;
    channel: Channel;
    els: HTMLElement[];
    /** State tweens clear their inline values at the end so the class rules again. */
    clearOnEnd: boolean;
    ended: boolean;
    /** Set when a running hide was reversed into a show: its end is not the animation's end. */
    reversed: boolean;
    /** A reversed hide paused by a newer hide; it plays on once that hide is reversed. */
    suspended?: boolean;
    /** Turned back with `reverse()`: reaching its start is an interruption, not an end. */
    rewound?: boolean;
    /** Start delay (with the stagger offset), which anime.js leaves out of `currentTime` and `seek()`. */
    delay: number;
    /** true when it ran to the end, false when stopped or interrupted. */
    done: Promise<boolean>;
    settle: (completed: boolean) => void;
}

interface ResolvedEntry {
    name: string;
    def: AnimationDef;
    entry: SlotEntryObject;
}

const ID_ATTRIBUTES = ['data-gf-iid', 'data-gf-id'];

/** Slots that can be written in the markup: `data-motion-show="slide-up"` (names, comma or space separated). */
const ATTRIBUTE_SLOTS = ['show', 'hide', 'loop', 'create', 'destroy'] as const;

const EMPTY_DATA: MotionData = { schemaVersion: 1 };

/** How long a loop that a hide or a timeline stopped takes to ease back to the element's base. */
const LOOP_RETURN_MS = 150;

const isInline = (entry: unknown): entry is AnimationInput =>
    typeof entry === 'object' && entry !== null && 'tracks' in entry;

/** `[data-gf-id]` / `[data-gf-iid]` inside the root, the root included. */
function defaultResolve(id: ElementId, root: HTMLElement): HTMLElement[] {
    const found: HTMLElement[] = [];
    if (ID_ATTRIBUTES.some((attr) => root.getAttribute(attr) === id)) found.push(root);
    const list = root.querySelectorAll(`[data-gf-id="${id}"], [data-gf-iid="${id}"]`);
    for (let i = 0; i < list.length; i++) {
        const el = list[i] as HTMLElement;
        if (found.indexOf(el) === -1) found.push(el);
    }
    return found;
}

const isElement = (target: AnimateTargets): target is HTMLElement =>
    typeof (target as HTMLElement).nodeType === 'number';

function deferred(): { promise: Promise<boolean>; settle: (completed: boolean) => void } {
    let settle!: (completed: boolean) => void;
    const promise = new Promise<boolean>((resolve) => (settle = resolve));
    return { promise, settle };
}

/**
 * The motion runtime of one screen or component, without any framework.
 * Create it after the root is mounted and call `destroy()` on unmount.
 */
export function createMotion(options: MotionOptions): Motion {
    // JSON imports are typed wide (LibraryJson / MotionDataJson); their contents are the same formats.
    const library = options.library as Library;
    checkVersion('library', library);
    checkLibrary(library);
    const data = (options.data ?? EMPTY_DATA) as MotionData;
    checkVersion('motion data', data);
    const getRoot = (): HTMLElement | null => (typeof options.root === 'function' ? options.root() : options.root) ?? null;
    const resolve = (id: ElementId): HTMLElement[] => {
        const root = getRoot();
        return root ? (options.resolve ?? defaultResolve)(id, root) : [];
    };

    const active = new Set<Playback>();
    /** Channels this instance attached (playbacks, held and frozen values), for clearMotion. */
    const owned = new Set<Channel>();
    const locks = new Map<HTMLElement, number>();
    const timelines = new Map<string, TimelineRunner>();
    /** Timelines built in code (`createTimeline`) that have drawn, stopped and released with the named ones. */
    const built = new Set<TimelineRunner>();
    /** Timelines an element's own slots started, so showing or hiding it again can stop them. */
    const slotTimelines = new Map<HTMLElement, TimelineRunner[]>();
    /** How far (ms) a show had played when a hide cut it short; a show after that hide finishes it. */
    const cutShows = new WeakMap<HTMLElement, number>();
    /** Elements whose loop a timeline stopped when it locked them. */
    const looping = new WeakSet<HTMLElement>();
    /** Reversed hides that a newer hide paused, one group per hide, oldest first. A show plays them on newest first. */
    const suspended = new WeakMap<HTMLElement, Playback[][]>();
    const previews = new Map<HTMLElement, Playback>();
    const endListeners = new Map<string, Set<() => void>>();
    /** Named timelines as handed out, so a handle taken before `destroy()` stops working too. */
    const timelineHandles = new Map<string, Timeline>();
    let destroyed = false;
    let warnedDestroyed = false;

    /** True after `destroy()`: the call does nothing. The first such call warns. */
    function dead(): boolean {
        if (!destroyed) return false;
        if (!warnedDestroyed) {
            warnedDestroyed = true;
            console.warn('[gameface-motion] This motion instance was destroyed, so calls to it do nothing. Create a new one with createMotion().');
        }
        return true;
    }

    /** A timeline handle that does nothing once the instance is destroyed. */
    function guardTimeline(runner: Timeline): Timeline {
        return {
            play: () => (dead() ? Promise.resolve(false) : runner.play()),
            pause() { if (!dead()) runner.pause(); },
            reverse() { if (!dead()) runner.reverse(); },
            stop() { if (!dead()) runner.stop(); },
            seek(t) { if (!dead()) runner.seek(t); },
            finish() { if (!dead()) runner.finish(); },
            get speed() { return runner.speed; },
            set speed(value: number) { if (!dead()) runner.speed = value; },
            get duration() { return runner.duration; },
        };
    }

    const idsOf = (el: HTMLElement): string[] =>
        ID_ATTRIBUTES.map((attr) => el.getAttribute(attr)).filter((id): id is string => !!id);

    function lookup<T>(table: Record<string, T> | undefined, el: HTMLElement): T | undefined {
        if (!table) return undefined;
        for (const id of idsOf(el)) if (id in table) return table[id];
        return undefined;
    }

    /** The element's slots: from the motion data, with `data-motion-*` attributes on top. */
    function slotsOf(el: HTMLElement): ElementSlots | undefined {
        const fromData = lookup(data.elements, el);
        let fromMarkup: ElementSlots | undefined;
        for (const slot of ATTRIBUTE_SLOTS) {
            const names = el.getAttribute(`data-motion-${slot}`);
            if (names) (fromMarkup ??= {})[slot] = names.split(/[\s,]+/).filter(Boolean);
        }
        return fromMarkup ? { ...fromData, ...fromMarkup } : fromData;
    }

    const writerFor = (el: HTMLElement): ElementWriter => getWriter(el, lookup(data.base, el));
    const isLocked = (el: HTMLElement): boolean => (locks.get(el) ?? 0) > 0;

    function own(channel: Channel, onOrphan?: () => void): void {
        owned.add(channel);
        channel.onOrphan = () => {
            owned.delete(channel);
            onOrphan?.();
        };
    }

    function emitEnd(name: string): void {
        endListeners.get(name)?.forEach((fn) => fn());
    }

    /** Library names, entries with overrides, props and inline animations; timelines go to `timelineNames`. */
    function resolveEntries(entries: PlayEntry | PlayEntry[] | undefined, out: ResolvedEntry[] = [], depth = 0, timelineNames?: string[]): ResolvedEntry[] {
        if (!entries) return out;
        for (const raw of Array.isArray(entries) ? entries : [entries]) {
            if (typeof raw === 'object' && 'prop' in raw) {
                if (depth < 4) resolveEntries(options.props?.()[raw.prop], out, depth + 1, timelineNames);
                continue;
            }
            if (typeof raw === 'object' && 'timeline' in raw) {
                if (timelineNames) timelineNames.push(raw.timeline);
                else console.warn(`[gameface-motion] Timeline "${raw.timeline}" can't be used here.`);
                continue;
            }
            if (isInline(raw)) {
                out.push({ name: '', def: toAnimationDef(raw), entry: { animation: '' } });
                continue;
            }
            const entry: SlotEntryObject = typeof raw === 'string' ? { animation: raw } : raw;
            const def = library.animations[entry.animation];
            if (!def) {
                console.warn(`[gameface-motion] Animation "${entry.animation}" is not in the library.`);
                continue;
            }
            out.push({ name: entry.animation, def, entry });
        }
        return out;
    }

    const playbacksOf = (el: HTMLElement, kind?: PlayKind): Playback[] =>
        Array.from(active).filter((pb) => pb.els.indexOf(el) > -1 && (!kind || pb.kind === kind));

    function end(pb: Playback, completed: boolean): void {
        if (pb.ended) return;
        pb.ended = true;
        active.delete(pb);
        if (pb.clearOnEnd) Array.from(pb.channel.writers).forEach((w) => w.remove(pb.channel));
        pb.settle(completed);
        if (completed && !pb.reversed && pb.name) emitEnd(pb.name);
    }

    /**
     * The running playback of this animation on exactly these elements, when each of them shows
     * only its channel. Playing it again can then reuse the channel: a new channel would drop
     * this one from every element and end up in the same place, element by element.
     */
    function replayable(els: HTMLElement[], def: AnimationDef, kind: PlayKind): Playback | undefined {
        for (const pb of active) {
            if (pb.def !== def || pb.kind !== kind || pb.clearOnEnd || pb.els.length !== els.length) continue;
            const channel = pb.channel;
            if (channel.composition !== 'replace' || !channel.droppable || channel.writers.size !== els.length) continue;
            let same = true;
            for (let i = 0; i < els.length && same; i++) same = pb.els[i] === els[i] && getWriter(els[i]).showsOnly(channel);
            if (same) return pb;
        }
        return undefined;
    }

    /** Starts one tween set on a group of elements sharing one channel. */
    function start(els: HTMLElement[], name: string, kind: PlayKind, channel: Channel, params: AnimationParams, opts: { clearOnEnd?: boolean; autoplay?: boolean; attached?: boolean; def?: AnimationDef; at?: number; delay?: number } = {}): Playback {
        const { promise, settle } = deferred();
        const pb: Playback = {
            name, def: opts.def ?? null, kind, channel, els: els.slice(), clearOnEnd: !!opts.clearOnEnd,
            ended: false, reversed: false, done: promise, settle, anim: null as unknown as JSAnimation, delay: opts.delay ?? 0,
        };
        pb.anim = createAnimation(channel.values, {
            ...params,
            autoplay: opts.autoplay ?? true,
            onRender: () => channelChanged(channel),
            onComplete: () => end(pb, !pb.rewound),
        });
        own(channel, () => {
            pb.anim.cancel();
            end(pb, false);
        });
        if (opts.attached) channelChanged(channel);
        else els.forEach((el) => writerFor(el).add(channel));
        active.add(pb);
        // `at` counts from before the delay. Past the end it completes it right here, and end()
        // takes it out of `active` again.
        if (opts.at) pb.anim.currentTime = opts.at - pb.delay;
        return pb;
    }

    function startEntry(els: HTMLElement[], r: ResolvedEntry, kind: PlayKind, autoplay = true, at?: number): Playback {
        // Played again on the same group: restart on the same channel (no element changes).
        const again = autoplay && !readsCurrent(r.def) ? replayable(els, r.def, kind) : undefined;
        if (again) {
            again.anim.cancel();
            end(again, false);
            const params = buildAnimation(r.def, r.entry, again.channel, () => ({ num: 0, unit: '' })).params;
            return start(els, r.name, kind, again.channel, params, { autoplay, attached: true, def: r.def, at, delay: r.entry.delay });
        }
        const writer = writerFor(els[0]);
        const channel = createChannel();
        const params = buildAnimation(r.def, r.entry, channel, (p, abs) => writer.current(p, abs)).params;
        return start(els, r.name, kind, channel, params, { autoplay, def: r.def, at, delay: r.entry.delay });
    }

    /**
     * Plays a timeline from a slot or trigger. The slot waits for the whole timeline; a
     * slot of the same element played later (show during a hide timeline) stops it.
     */
    function playSlotTimeline(els: HTMLElement[], name: string, kind: PlayKind): Promise<boolean> {
        let runner: TimelineRunner;
        try {
            runner = getTimeline(name);
        } catch (error) {
            console.warn((error as Error).message);
            return Promise.resolve(false);
        }
        const fromSlot = kind !== 'play' && kind !== 'custom';
        if (fromSlot) for (const el of els) slotTimelines.set(el, (slotTimelines.get(el) ?? []).concat(runner));
        return runner.play().then((completed) => {
            if (fromSlot) {
                for (const el of els) {
                    const left = (slotTimelines.get(el) ?? []).filter((r) => r !== runner);
                    if (left.length) slotTimelines.set(el, left);
                    else slotTimelines.delete(el);
                }
            }
            return completed;
        });
    }

    /** Stops the timelines the element's own slots started (it is shown or hidden again). */
    function stopSlotTimelines(el: HTMLElement): void {
        const running = slotTimelines.get(el);
        if (!running) return;
        slotTimelines.delete(el);
        running.forEach((runner) => runner.stop());
    }

    /**
     * Plays entries on elements; entries of one slot play together. Elements in a playing timeline
     * are skipped. Timelines in the entries start after the animations, so they win.
     * `at` starts the animations that many ms in.
     */
    function playOn(els: HTMLElement[], entries: PlayEntry | PlayEntry[] | undefined, kind: PlayKind, at?: number): Promise<boolean> {
        const free = els.filter((el) => !isLocked(el));
        const timelineNames: string[] = [];
        const resolved = resolveEntries(entries, [], 0, timelineNames);
        if (!free.length || (!resolved.length && !timelineNames.length)) return Promise.resolve(free.length > 0);

        const runs: Promise<boolean>[] = [];
        for (const r of resolved) {
            // `from: "current"` differs per element, so those can't share a channel.
            const groups = free.length > 1 && readsCurrent(r.def) ? free.map((el) => [el]) : [free];
            for (const group of groups) runs.push(startEntry(group, r, kind, true, at).done);
        }
        for (const name of timelineNames) runs.push(playSlotTimeline(free, name, kind));
        return Promise.all(runs).then((results) => results.every(Boolean));
    }

    /** Stops what plays on the element and freezes it where it is. Only a full stop ends suspended playbacks. */
    function stopEl(el: HTMLElement, kind?: PlayKind): void {
        for (const pb of playbacksOf(el, kind)) {
            if (kind && pb.suspended) continue;
            pb.els = pb.els.filter((e) => e !== el);
            const writer = writerFor(el);
            if (!writer.has(pb.channel)) continue;
            const still = writer.snapshot(Object.keys(pb.channel.values));
            own(still);
            writer.remove(pb.channel);
            writer.add(still);
        }
    }

    /**
     * A hide or a timeline stopped the loop: its properties ease back to what the element shows
     * without it, then its values go. Nothing frozen stays on the element, and a loop that starts
     * again starts where the element is.
     */
    function settleLoop(el: HTMLElement): void {
        for (const pb of playbacksOf(el, 'loop')) {
            pb.els = pb.els.filter((e) => e !== el);
            const writer = writerFor(el);
            if (!writer.has(pb.channel)) continue;
            const props = Object.keys(pb.channel.values);
            const back = writer.snapshot(props);
            writer.remove(pb.channel);
            // What the element shows without the loop.
            const to: Record<string, number> = {};
            for (const prop of props) {
                const under = writer.current(prop);
                if (typeof under !== 'string' && typeof back.values[prop] === 'number') to[prop] = under.num;
            }
            writer.add(back);
            const anim = createAnimation(back.values, {
                ...to,
                duration: LOOP_RETURN_MS,
                ease: 'outQuad',
                composition: 'none',
                onRender: () => channelChanged(back),
                onComplete: () => writer.remove(back),
            });
            // Covered by a newer animation (the loop started again) or cleared: stop easing.
            own(back, () => anim.cancel());
        }
    }

    /** Shown again while hiding: reverse the running hide from its current point. */
    function reverseInto(pb: Playback, kind: PlayKind): Promise<boolean> {
        pb.settle(false);
        const { promise, settle } = deferred();
        pb.done = promise;
        pb.settle = settle;
        pb.kind = kind;
        pb.reversed = true;
        pb.anim.reverse();
        return promise;
    }

    /** `reverse()` from the API: each call flips the direction, and a run that ends back at its start resolves false. */
    function rewind(pb: Playback): void {
        pb.rewound = !pb.rewound;
        pb.anim.reverse();
    }

    /** Pauses the reversed hides that a newer hide cuts short, keeping their channels under the new one. */
    function suspend(el: HTMLElement, pbs: Playback[]): void {
        for (const pb of pbs) {
            pb.anim.pause();
            pb.settle(false);
            pb.suspended = true;
            pb.channel.droppable = false;
        }
        suspended.set(el, (suspended.get(el) ?? []).concat([pbs]));
    }

    const removeChannel = (pb: Playback): void => Array.from(pb.channel.writers).forEach((w) => w.remove(pb.channel));

    /** Plays a suspended reversal on from where it was paused, once the channel above it is gone. */
    function resumeReversal(pb: Playback, kind: PlayKind): Promise<boolean> {
        const { promise, settle } = deferred();
        pb.done = promise;
        pb.settle = settle;
        pb.kind = kind;
        pb.suspended = false;
        pb.channel.droppable = true;
        pb.anim.resume();
        return promise;
    }

    /** The element ended up hidden (or shown afresh): the paused reversals are no longer needed. */
    function dropSuspended(el: HTMLElement): void {
        const waiting = suspended.get(el);
        if (!waiting) return;
        suspended.delete(el);
        for (const pb of ([] as Playback[]).concat(...waiting)) {
            if (pb.ended) continue;
            pb.anim.cancel();
            end(pb, false);
            removeChannel(pb);
        }
    }

    function startLoop(el: HTMLElement): void {
        const loop = slotsOf(el)?.loop;
        if (loop?.length && !isLocked(el)) void playOn([el], loop, 'loop');
    }

    async function runSlot(el: HTMLElement, slot: SlotName): Promise<boolean> {
        // Shown during its hide timeline, or hidden during its show timeline: that timeline stops.
        if (slot === 'show' || slot === 'create' || slot === 'hide' || slot === 'destroy') stopSlotTimelines(el);
        // A timeline owns the element: its slots don't play. A hide still hides it, right away.
        if (isLocked(el)) return slot === 'hide' || slot === 'destroy';
        const slots = slotsOf(el);

        switch (slot) {
            case 'show':
            case 'create': {
                const hiding = playbacksOf(el).filter((pb) => pb.kind === 'hide' || pb.kind === 'destroy');
                // One change plays one set: create if set, otherwise show, never both.
                const entries = slot === 'create' && slots?.create?.length ? slots.create : slots?.show;
                if (!hiding.length) {
                    dropSuspended(el);
                    cutShows.delete(el);
                    const shown = entries?.length ? await playOn([el], entries, slot) : true;
                    if (shown) startLoop(el);
                    return shown;
                }
                // Every animation of the hide reverses from where it is.
                let shown = (await Promise.all(hiding.map((pb) => reverseInto(pb, slot)))).every(Boolean);
                // That hide may have paused earlier reversals: play them on, newest first. Each ends
                // where the hide it reverses began, which is where the newer one started from.
                let above = hiding;
                const waiting = suspended.get(el) ?? [];
                while (shown && waiting.length) {
                    const group = waiting.pop()!.filter((pb) => !pb.ended);
                    if (!group.length) continue;
                    above.forEach(removeChannel);
                    shown = (await Promise.all(group.map((pb) => resumeReversal(pb, slot)))).every(Boolean);
                    above = group;
                }
                // A hide during the wait above stores a new list; keep that one.
                if (!waiting.length && suspended.get(el) === waiting) suspended.delete(el);
                // The first hide only returns to where it cut the show short: finish the show from there.
                const cut = cutShows.get(el);
                if (shown && cut !== undefined) {
                    cutShows.delete(el);
                    if (entries?.length) shown = await playOn([el], entries, slot, cut);
                }
                if (shown) startLoop(el);
                return shown;
            }
            case 'hide':
            case 'destroy': {
                const shows = playbacksOf(el).filter((pb) => (pb.kind === 'show' || pb.kind === 'create') && !pb.suspended);
                const showing = shows.filter((pb) => !pb.reversed);
                const reversing = shows.filter((pb) => pb.reversed);
                if (showing.length) {
                    // A show still playing is cut short: remember how far it got.
                    dropSuspended(el);
                    cutShows.set(el, Math.max(...showing.map((pb) => pb.anim.currentTime + pb.delay)));
                } else if (!reversing.length && !suspended.has(el)) {
                    cutShows.delete(el);
                }
                // A hide being reversed is paused, not frozen, so a later show can reverse it on.
                if (reversing.length) suspend(el, reversing);
                settleLoop(el);
                stopEl(el, 'show');
                stopEl(el, 'create');
                const entries = slot === 'destroy' && slots?.destroy?.length ? slots.destroy : slots?.hide;
                const hidden = entries?.length ? await playOn([el], entries, slot) : true;
                if (hidden) {
                    dropSuspended(el);
                    cutShows.delete(el);
                }
                return hidden;
            }
            default:
                return playOn([el], slots?.[slot], slot);
        }
    }

    function tweenState(el: HTMLElement, group: string, props: Partial<Record<string, Record<string, KeyframeValue>>>, from: string, to: string, duration: number, ease: string | undefined): Promise<boolean> {
        const writer = writerFor(el);
        // A change while a tween runs starts from the current inline values.
        const running = playbacksOf(el, 'state').filter((pb) => pb.name === group);
        const channel = createChannel();
        const params: Record<string, unknown> = { composition: 'none' };
        const easing = resolveEase(ease) ?? 'linear';

        for (const prop of Object.keys(props)) {
            const byState = props[prop];
            const target = byState?.[to];
            if (!byState || target === undefined) continue;
            const source = running.length || byState[from] === undefined ? writer.current(prop) : byState[from];
            const fromValue = toChannelValue(prop, source, channel);
            channel.values[prop] = fromValue;
            params[prop] = { from: fromValue, to: toChannelValue(prop, target, channel), duration, ease: easing };
        }

        running.forEach((pb) => writer.remove(pb.channel));
        if (!Object.keys(channel.values).length) return Promise.resolve(true);
        return start([el], group, 'state', channel, params as AnimationParams, { clearOnEnd: true }).done;
    }

    function getTimeline(name: string): TimelineRunner {
        let timeline = timelines.get(name);
        if (timeline) return timeline;
        const def = data.timelines?.[name];
        if (!def) throw new Error(`[gameface-motion] Timeline "${name}" is not in this motion data.`);
        timeline = createTimelineRunner(name, def, timelineContext);
        timelines.set(name, timeline);
        return timeline;
    }

    const timelineContext: TimelineContext = {
        library,
        resolve,
        writerFor,
        lock(el, owner) {
            // A newer timeline takes over the element: finished ones drop the values they hold on
            // it, as a timeline played again drops its own. Built ones that hold nothing are forgotten.
            for (const other of [...timelines.values(), ...built]) {
                if (other !== owner && !other.playing) other.release(el);
            }
            built.forEach((other) => other !== owner && !other.holding && built.delete(other));
            if (playbacksOf(el, 'loop').length) looping.add(el);
            settleLoop(el);
            stopEl(el);
            locks.set(el, (locks.get(el) ?? 0) + 1);
        },
        unlock(el) {
            const count = (locks.get(el) ?? 1) - 1;
            if (count > 0) return void locks.set(el, count);
            locks.delete(el);
            // A loop the timeline stopped plays again.
            if (looping.delete(el)) startLoop(el);
        },
        emitEnd,
    };

    /** `motion.createTimeline()`: clips added in the order they play, played by the same runner. */
    function createTimeline(): TimelineBuilder {
        const def: RunnerDef = { tracks: [] };
        const runner = createTimelineRunner('', def, timelineContext);
        const live = guardTimeline(runner);
        /** Tracked (for clearMotion, release and destroy) from when it first draws until a newer timeline takes all its elements. */
        const track = (): Timeline => {
            if (!destroyed) built.add(runner);
            return live;
        };
        let previousEnd = 0;
        let count = 0;

        const builder: TimelineBuilder = {
            add(target: TimelineTarget, animation: string | AnimationInput, opts = {}) {
                const anim = typeof animation === 'string' ? library.animations[animation] : toAnimationDef(animation);
                if (!anim) console.warn(`[gameface-motion] Animation "${animation}" is not in the library.`);
                const at = opts.at ?? '+=0';
                let start = previousEnd;
                if (typeof at === 'number') start = at;
                else if (/^[+-]=\d+(\.\d+)?$/.test(at)) start = previousEnd + (at.charAt(0) === '-' ? -1 : 1) * Number(at.slice(2));
                else console.warn(`[gameface-motion] at "${at}" is not a number, "+=N" or "-=N"; the clip starts where the previous one ends.`);
                start = Math.max(0, start);
                const clip: RunnerClip = { id: `c${++count}`, animation, start };
                if (opts.duration !== undefined) clip.duration = opts.duration;
                if (opts.trim !== undefined) clip.trim = opts.trim;
                if (opts.ease !== undefined) clip.ease = opts.ease;
                if (opts.hold !== undefined) clip.hold = opts.hold;
                if (opts.blend !== undefined) clip.blend = opts.blend;
                if (opts.stagger !== undefined) clip.stagger = typeof opts.stagger === 'number' ? { each: opts.stagger, from: 'first' } : opts.stagger;

                // One track per element.
                let track = def.tracks.find((t) => t.target === target);
                if (!track) def.tracks.push((track = { target, clips: [] }));
                track.clips.push(clip);

                const range = anim ? trimRange(anim, clip) : { from: 0, to: 0 };
                previousEnd = start + range.to - range.from;
                return builder;
            },
            toJSON(): TimelineDef {
                return {
                    tracks: def.tracks.map((track) => ({
                        target: idOf(track.target),
                        clips: track.clips.map((clip) => {
                            if (typeof clip.animation !== 'string') {
                                throw new Error(`[gameface-motion] Clip ${clip.id} plays an inline animation; motion data needs a library name.`);
                            }
                            return { ...clip, animation: clip.animation };
                        }),
                    })),
                };
            },
            play: () => track().play(),
            pause: () => live.pause(),
            reverse: () => track().reverse(),
            stop: () => live.stop(),
            seek: (t) => track().seek(t),
            finish: () => track().finish(),
            get speed() {
                return live.speed;
            },
            set speed(value: number) {
                live.speed = value;
            },
            get duration() {
                return live.duration;
            },
        };
        return builder;
    }

    /** A code timeline's target as motion data names it. */
    function idOf(target: TimelineTarget): string {
        if (typeof target === 'string') return target;
        const el = typeof target === 'function' ? target() : target;
        const id = el && (el.getAttribute('data-gf-id') ?? el.getAttribute('data-gf-iid'));
        if (!id) throw new Error('[gameface-motion] A timeline target has no data-gf-id; motion data needs one.');
        return id;
    }

    /** `motion.animate`: a one-off animation, through the same channels and write layer. */
    function animateEls(targets: AnimateTargets, a: Partial<Record<PropName, TrackInput>> | AnimateDef, b?: AnimateOptions): AnimateHandle {
        const opts: AnimateDef = 'tracks' in a && typeof a.tracks === 'object' && !Array.isArray(a.tracks)
            ? (a as AnimateDef)
            : { ...(b ?? {}), tracks: a as Partial<Record<PropName, TrackInput>> };
        const def = toAnimationDef({
            duration: opts.duration ?? 300, ease: opts.ease ?? 'outQuad',
            repeat: opts.repeat, alternate: opts.alternate, tracks: opts.tracks,
        });
        const all = isElement(targets) ? [targets] : Array.from(targets);
        const els = all.filter((el) => !isLocked(el));

        const each = typeof opts.stagger === 'number' ? opts.stagger : opts.stagger?.each;
        const order = typeof opts.stagger === 'object' ? opts.stagger.from ?? 'first' : 'first';
        const offset = each ? animeStagger(each, { from: order }) : null;
        // Staggered or `from: "current"`: each element starts differently, so one channel each.
        const groups = offset || (els.length > 1 && readsCurrent(def)) ? els.map((el) => [el]) : els.length ? [els] : [];
        const autoplay = opts.autoplay ?? true;

        const playbacks = groups.map((group, i) => {
            const channel = createChannel(opts.blend === 'add' ? 'add' : 'replace');
            const writer = writerFor(group[0]);
            const delay = (opts.delay ?? 0) + (offset ? Number(offset(group[0], i, els)) : 0);
            const params = buildAnimation(def, { animation: '', delay }, channel, (p, abs) => writer.current(p, abs)).params;
            return start(group, '', 'animate', channel, params, { autoplay, def, delay });
        });
        const done = Promise.all(playbacks.map((pb) => pb.done)).then((results) => results.every(Boolean));

        return {
            then: (onDone, onError) => done.then(onDone, onError),
            play() { if (!dead()) playbacks.forEach((pb) => pb.anim.play()); },
            pause() { if (!dead()) playbacks.forEach((pb) => pb.anim.pause()); },
            reverse() { if (!dead()) playbacks.forEach(rewind); },
            seek(t) {
                if (dead()) return;
                playbacks.forEach((pb) => {
                    seekAnimation(pb.anim, t, false, pb.delay);
                    channelChanged(pb.channel);
                });
                flush();
            },
            stop() {
                if (dead()) return;
                // Letting go of the channels cancels the tweens, ends them as interrupted and clears the values.
                playbacks.forEach((pb) => Array.from(pb.channel.writers).forEach((w) => w.remove(pb.channel)));
                flush();
            },
        };
    }

    function clearMotion(): void {
        timelines.forEach((timeline) => timeline.stop());
        built.forEach((timeline) => timeline.stop());
        slotTimelines.clear();
        Array.from(active).forEach((pb) => {
            pb.anim.cancel();
            end(pb, false);
        });
        previews.clear();
        Array.from(owned).forEach((channel) => Array.from(channel.writers).forEach((w) => w.remove(channel)));
        owned.clear();
        locks.clear();
        flush();
    }

    const instance: Motion = {
        play(el, anim) {
            return playOn(Array.isArray(el) ? el : [el], anim, 'play');
        },
        animate: animateEls as Motion['animate'],
        createTimeline,
        stop(el) {
            stopEl(el);
        },
        reverse(el) {
            playbacksOf(el).forEach(rewind);
        },
        playSlot(el, slot) {
            return runSlot(el, slot);
        },
        trigger(name, elementId) {
            const runs: Promise<boolean>[] = [];
            const elements = data.elements ?? {};
            for (const id of Object.keys(elements)) {
                if (elementId && id !== elementId) continue;
                const entries = elements[id].custom?.[name];
                if (entries?.length) runs.push(playOn(resolve(id), entries, 'custom'));
            }
            return Promise.all(runs).then((results) => results.every(Boolean));
        },
        timeline(name) {
            let handle = timelineHandles.get(name);
            if (!handle) timelineHandles.set(name, (handle = guardTimeline(getTimeline(name))));
            return handle;
        },
        async show(el) {
            if (el.style.display === 'none') el.style.display = '';
            return runSlot(el, 'show');
        },
        async hide(el) {
            // Hidden only if the hide ran to its end; a show meanwhile reverses it.
            const completed = await runSlot(el, 'hide');
            if (completed) el.style.display = 'none';
            return completed;
        },
        async transition(group, from, to) {
            const g = data.states?.[group];
            if (!g) return true;
            const pair = g.pairs?.[`${from}>${to}`];
            const duration = pair?.duration ?? g.duration;
            const ease = pair?.ease ?? g.ease;
            const changes = (g.onChange ?? []).filter((c) => c.from === from && c.to === to);
            const instead = new Set<string>();
            changes.forEach((c) => c.mode === 'instead' && Object.keys(c.play).forEach((id) => instead.add(id)));

            const runs: Promise<boolean>[] = [];
            for (const id of Object.keys(g.values)) {
                if (instead.has(id)) continue;
                for (const el of resolve(id)) {
                    if (!isLocked(el)) runs.push(tweenState(el, group, g.values[id], from, to, duration, ease));
                }
            }
            for (const change of changes) {
                for (const id of Object.keys(change.play)) runs.push(playOn(resolve(id), change.play[id], 'custom'));
            }
            return (await Promise.all(runs)).every(Boolean);
        },
        onEnd(name, fn) {
            let listeners = endListeners.get(name);
            if (!listeners) endListeners.set(name, (listeners = new Set()));
            listeners.add(fn);
            return () => listeners!.delete(fn);
        },
        seek(target: SeekTarget, t: number) {
            if (target.timeline) {
                getTimeline(target.timeline).seek(t);
                return;
            }
            const el = target.el;
            if (!target.animation || !el) return;

            let pb = previews.get(el);
            if (!pb || pb.ended || pb.name !== target.animation) {
                if (pb) {
                    pb.anim.cancel();
                    writerFor(el).remove(pb.channel);
                }
                const [r] = resolveEntries(target.animation);
                if (!r) return;
                pb = startEntry([el], r, 'preview', false);
                previews.set(el, pb);
            }
            // Muted: scrubbing a preview to its end is not the animation ending.
            seekAnimation(pb.anim, t, true, pb.delay);
            channelChanged(pb.channel);
            flush();
        },
        release(el) {
            timelines.forEach((timeline) => timeline.release(el));
            built.forEach((timeline) => timeline.release(el));
            slotTimelines.delete(el);
            // Its playbacks lose the element; one left with no elements ends, as interrupted,
            // when the writer lets go of its channel.
            for (const pb of playbacksOf(el)) pb.els = pb.els.filter((e) => e !== el);
            previews.delete(el);
            locks.delete(el);
            // Elements that never animated have no writer: don't create one just to dispose it.
            peekWriter(el)?.dispose();
        },
        clearMotion,
        destroy() {
            if (destroyed) return;
            clearMotion();
            timelines.clear();
            timelineHandles.clear();
            built.clear();
            endListeners.clear();
            destroyed = true;
        },
    };

    // After destroy() every call does nothing: promises resolve false (as if interrupted),
    // so a late timer or handler can't bring animations back onto a closed screen.
    const resolveFalse = () => Promise.resolve(false);
    const whenDestroyed: Partial<Record<keyof Motion, () => unknown>> = {
        play: resolveFalse, playSlot: resolveFalse, trigger: resolveFalse,
        show: resolveFalse, hide: resolveFalse, transition: resolveFalse,
        animate: deadAnimateHandle, createTimeline: deadTimeline, timeline: deadTimeline,
        onEnd: () => () => {},
    };
    for (const key of Object.keys(instance) as (keyof Motion)[]) {
        if (key === 'destroy') continue;
        const live = instance[key] as (...args: unknown[]) => unknown;
        (instance as unknown as Record<string, unknown>)[key] = (...args: unknown[]) => (dead() ? whenDestroyed[key]?.() : live(...args));
    }
    return instance;
}

function deadAnimateHandle(): AnimateHandle {
    return {
        then: (onDone, onError) => Promise.resolve(false).then(onDone, onError),
        play() {}, pause() {}, reverse() {}, seek() {}, stop() {},
    };
}

function deadTimeline(): TimelineBuilder {
    const timeline: TimelineBuilder = {
        add: () => timeline,
        toJSON: () => ({ tracks: [] }),
        play: () => Promise.resolve(false),
        pause() {}, reverse() {}, stop() {}, seek() {}, finish() {},
        speed: 1,
        duration: 0,
    };
    return timeline;
}

let shared: Motion | null = null;

/**
 * A one-off animation without a motion instance: `animate(panel, { y: ['20px', 0], opacity: [0, 1] },
 * { duration: 300 })`. Plays through the same write layer as everything else.
 */
export function animate(targets: AnimateTargets, tracks: Partial<Record<PropName, TrackInput>>, options?: AnimateOptions): AnimateHandle;
export function animate(targets: AnimateTargets, def: AnimateDef): AnimateHandle;
export function animate(targets: AnimateTargets, a: Partial<Record<PropName, TrackInput>> | AnimateDef, b?: AnimateOptions): AnimateHandle {
    shared ??= createMotion({ root: () => document.body, library: { schemaVersion: 1, animations: {} } });
    return (shared.animate as (t: AnimateTargets, a: unknown, b?: AnimateOptions) => AnimateHandle)(targets, a, b);
}
