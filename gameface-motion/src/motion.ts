import { animate } from 'animejs/animation';
import type { AnimationParams, JSAnimation } from 'animejs';
import { buildAnimation, readsCurrent, toChannelValue } from './animation';
import { resolveEase } from './easing';
import { createTimelineRunner, type TimelineRunner } from './timeline';
import type {
    AnimationDef, ElementId, KeyframeValue, Motion, MotionOptions, SeekTarget,
    SlotEntry, SlotEntryObject, SlotName,
} from './types';
import { channelChanged, createChannel, type Channel } from './write-layer/channel';
import { getWriter, type ElementWriter } from './write-layer/element-writer';
import { flush } from './write-layer/scheduler';

type PlayKind = SlotName | 'custom' | 'state' | 'play' | 'preview';

interface Playback {
    name: string;
    kind: PlayKind;
    anim: JSAnimation;
    channel: Channel;
    els: HTMLElement[];
    /** State tweens clear their inline values at the end so the class rules again (§13.6). */
    clearOnEnd: boolean;
    ended: boolean;
    /** Set when a running hide was reversed into a show: its end is not the animation's end. */
    reversed: boolean;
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

/** `[data-gf-id]` / `[data-gf-iid]` inside the root, the root included (§23.1, D-57, D-58). */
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

function deferred(): { promise: Promise<boolean>; settle: (completed: boolean) => void } {
    let settle!: (completed: boolean) => void;
    const promise = new Promise<boolean>((resolve) => (settle = resolve));
    return { promise, settle };
}

/**
 * The motion runtime of one screen or component (§23.2), without any framework.
 * GFUI's `createMotion` / `MotionShow` (`@components/Utility/Motion`) call this
 * after mount and `destroy()` on unmount; the editor's view agent calls `seek`
 * and `clearMotion` on it directly (20 View §5.7).
 */
export function createMotion(options: MotionOptions): Motion {
    const { data, library } = options;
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
    const previews = new Map<HTMLElement, Playback>();
    const endListeners = new Map<string, Set<() => void>>();

    const idsOf = (el: HTMLElement): string[] =>
        ID_ATTRIBUTES.map((attr) => el.getAttribute(attr)).filter((id): id is string => !!id);

    function lookup<T>(table: Record<string, T> | undefined, el: HTMLElement): T | undefined {
        if (!table) return undefined;
        for (const id of idsOf(el)) if (id in table) return table[id];
        return undefined;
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

    function resolveEntries(entries: SlotEntry | SlotEntry[] | undefined, out: ResolvedEntry[] = [], depth = 0): ResolvedEntry[] {
        if (!entries) return out;
        for (const raw of Array.isArray(entries) ? entries : [entries]) {
            if (typeof raw === 'object' && 'prop' in raw) {
                if (depth < 4) resolveEntries(options.props?.()[raw.prop], out, depth + 1);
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
        if (completed && !pb.reversed) emitEnd(pb.name);
    }

    /**
     * The running playback of this animation on exactly these elements, when each of them shows
     * only its channel. Playing it again can then reuse the channel: a new channel would drop
     * this one from every element and end up in the same place, element by element.
     */
    function replayable(els: HTMLElement[], name: string, kind: PlayKind): Playback | undefined {
        for (const pb of active) {
            if (pb.name !== name || pb.kind !== kind || pb.clearOnEnd || pb.els.length !== els.length) continue;
            const channel = pb.channel;
            if (channel.composition !== 'replace' || !channel.droppable || channel.writers.size !== els.length) continue;
            let same = true;
            for (let i = 0; i < els.length && same; i++) same = pb.els[i] === els[i] && getWriter(els[i]).showsOnly(channel);
            if (same) return pb;
        }
        return undefined;
    }

    /** Starts one tween set on a group of elements sharing one channel (§14.4). */
    function start(els: HTMLElement[], name: string, kind: PlayKind, channel: Channel, params: AnimationParams, opts: { clearOnEnd?: boolean; autoplay?: boolean; attached?: boolean } = {}): Playback {
        const { promise, settle } = deferred();
        const pb: Playback = {
            name, kind, channel, els: els.slice(), clearOnEnd: !!opts.clearOnEnd,
            ended: false, reversed: false, done: promise, settle, anim: null as unknown as JSAnimation,
        };
        pb.anim = animate(channel.values, {
            ...params,
            autoplay: opts.autoplay ?? true,
            onRender: () => channelChanged(channel),
            onComplete: () => end(pb, true),
        });
        own(channel, () => {
            pb.anim.cancel();
            end(pb, false);
        });
        if (opts.attached) channelChanged(channel);
        else els.forEach((el) => writerFor(el).add(channel));
        active.add(pb);
        return pb;
    }

    function startEntry(els: HTMLElement[], r: ResolvedEntry, kind: PlayKind, autoplay = true): Playback {
        // Played again on the same group: restart on the same channel (no element changes).
        const again = autoplay && !readsCurrent(r.def) ? replayable(els, r.name, kind) : undefined;
        if (again) {
            again.anim.cancel();
            end(again, false);
            const built = buildAnimation(r.def, r.entry, again.channel, () => ({ num: 0, unit: '' }));
            return start(els, r.name, kind, again.channel, built.params, { autoplay, attached: true });
        }
        const writer = writerFor(els[0]);
        const channel = createChannel();
        const built = buildAnimation(r.def, r.entry, channel, (p) => writer.current(p));
        return start(els, r.name, kind, channel, built.params, { autoplay });
    }

    /** Plays entries on elements; entries of one slot play together. Elements in a playing timeline are skipped (§14.3). */
    function playOn(els: HTMLElement[], entries: SlotEntry | SlotEntry[] | undefined, kind: PlayKind): Promise<boolean> {
        const free = els.filter((el) => !isLocked(el));
        const resolved = resolveEntries(entries);
        if (!free.length || !resolved.length) return Promise.resolve(free.length > 0);

        const runs: Promise<boolean>[] = [];
        for (const r of resolved) {
            // `from: "current"` differs per element, so those can't share a channel.
            const groups = free.length > 1 && readsCurrent(r.def) ? free.map((el) => [el]) : [free];
            for (const group of groups) runs.push(startEntry(group, r, kind).done);
        }
        return Promise.all(runs).then((results) => results.every(Boolean));
    }

    /** Stops what plays on the element and freezes it where it is. */
    function stopEl(el: HTMLElement, kind?: PlayKind): void {
        for (const pb of playbacksOf(el, kind)) {
            pb.els = pb.els.filter((e) => e !== el);
            const writer = writerFor(el);
            if (!writer.has(pb.channel)) continue;
            const still = writer.snapshot(Object.keys(pb.channel.values));
            own(still);
            writer.remove(pb.channel);
            writer.add(still);
        }
    }

    /** Shown again while hiding: reverse the running hide from its current point (§14.3). */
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

    function startLoop(el: HTMLElement): void {
        const loop = lookup(data.elements, el)?.loop;
        if (loop?.length && !isLocked(el)) void playOn([el], loop, 'loop');
    }

    async function runSlot(el: HTMLElement, slot: SlotName): Promise<boolean> {
        if (isLocked(el)) return false;
        const slots = lookup(data.elements, el);

        switch (slot) {
            case 'show':
            case 'create': {
                const hiding = playbacksOf(el).find((pb) => pb.kind === 'hide' || pb.kind === 'destroy');
                // One change plays one set: create if set, otherwise show, never both (§14.3).
                const entries = slot === 'create' && slots?.create?.length ? slots.create : slots?.show;
                const shown = hiding ? await reverseInto(hiding, slot) : entries?.length ? await playOn([el], entries, slot) : true;
                if (shown) startLoop(el);
                return shown;
            }
            case 'hide':
            case 'destroy': {
                stopEl(el, 'loop');
                stopEl(el, 'show');
                stopEl(el, 'create');
                const entries = slot === 'destroy' && slots?.destroy?.length ? slots.destroy : slots?.hide;
                return entries?.length ? playOn([el], entries, slot) : true;
            }
            default:
                return playOn([el], slots?.[slot], slot);
        }
    }

    function tweenState(el: HTMLElement, group: string, props: Record<string, Record<string, KeyframeValue>>, from: string, to: string, duration: number, ease: string | undefined): Promise<boolean> {
        const writer = writerFor(el);
        // A change while a tween runs starts from the current inline values (§13.6).
        const running = playbacksOf(el, 'state').filter((pb) => pb.name === group);
        const channel = createChannel();
        const params: Record<string, unknown> = { composition: 'none' };
        const easing = resolveEase(ease) ?? 'linear';

        for (const prop of Object.keys(props)) {
            const target = props[prop][to];
            if (target === undefined) continue;
            const source = running.length || props[prop][from] === undefined ? writer.current(prop) : props[prop][from];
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
        if (!def) throw new Error(`[gameface-motion] Timeline "${name}" is not in this motion file.`);
        timeline = createTimelineRunner(name, def, {
            library,
            resolve,
            writerFor,
            lock(el) {
                stopEl(el);
                locks.set(el, (locks.get(el) ?? 0) + 1);
            },
            unlock(el) {
                const count = (locks.get(el) ?? 1) - 1;
                if (count > 0) locks.set(el, count);
                else locks.delete(el);
            },
            emitEnd,
        });
        timelines.set(name, timeline);
        return timeline;
    }

    function clearMotion(): void {
        timelines.forEach((timeline) => timeline.stop());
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

    return {
        play(el, anim) {
            return playOn(Array.isArray(el) ? el : [el], anim, 'play');
        },
        stop(el) {
            stopEl(el);
        },
        reverse(el) {
            playbacksOf(el).forEach((pb) => pb.anim.reverse());
        },
        slot(el, slot) {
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
        timeline: getTimeline,
        async show(el) {
            if (el.style.display === 'none') el.style.display = '';
            return runSlot(el, 'show');
        },
        async hide(el) {
            // Hidden only if the hide ran to its end; a show meanwhile reverses it (§14.3).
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
            pb.anim.seek(t);
            channelChanged(pb.channel);
            flush();
        },
        release(el) {
            timelines.forEach((timeline) => timeline.release(el));
            // Its playbacks lose the element; one left with no elements ends, as interrupted,
            // when the writer lets go of its channel.
            for (const pb of playbacksOf(el)) pb.els = pb.els.filter((e) => e !== el);
            previews.delete(el);
            locks.delete(el);
            getWriter(el).dispose();
        },
        clearMotion,
        destroy() {
            clearMotion();
            timelines.clear();
            endListeners.clear();
        },
    };
}
