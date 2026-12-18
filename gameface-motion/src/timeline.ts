import { createTimer } from 'animejs/timer';
import { stagger } from 'animejs/utils';
import type { JSAnimation, Timer } from 'animejs';
import { buildAnimation, createAnimation, readsCurrent, seekAnimation } from './animation';
import { toAnimationDef } from './define';
import type {
    AnimationDef, AnimationInput, ElementId, Hold, Library, Timeline, TimelineClip, TimelineDef, TimelineTarget,
} from './types';
import { createChannel, channelChanged, type Channel } from './write-layer/channel';
import type { ElementWriter } from './write-layer/element-writer';
import { flush } from './write-layer/scheduler';

/** A clip as the runner reads it: from motion data, or from `createTimeline()` (an inline animation). */
export type RunnerClip = Omit<TimelineClip, 'animation'> & { animation: string | AnimationInput };

/** A timeline as the runner reads it: from motion data, or one built in code (element targets allowed). */
export interface RunnerDef {
    tracks: { target: TimelineTarget; clips: RunnerClip[] }[];
}

/** What a timeline needs from its motion instance. */
export interface TimelineContext {
    library: Library;
    resolve(id: ElementId): HTMLElement[];
    writerFor(el: HTMLElement): ElementWriter;
    /**
     * Stops other animations on the element and blocks its slots while the timeline plays.
     * `owner` is the timeline taking the element, so finished timelines can let go of it.
     */
    lock(el: HTMLElement, owner: TimelineRunner): void;
    unlock(el: HTMLElement): void;
    emitEnd(name: string): void;
}

/** The runner as the motion instance sees it: a Timeline plus `release`. */
export interface TimelineRunner extends Timeline {
    /** Cancels the element's clips; the rest keeps playing (`Motion.release`). */
    release(el: HTMLElement): void;
    /** True from `play()` until the play ends, is stopped or is undone (paused counts as playing). */
    readonly playing: boolean;
    /** True while it has clips on any element, held values included. */
    readonly holding: boolean;
}

/** One clip on one element (a staggered clip makes one per child). */
interface ClipRun {
    el: HTMLElement;
    writer: ElementWriter;
    channel: Channel;
    def: AnimationDef;
    clip: RunnerClip;
    /** Position in the file, the tie-break when two clips start together. */
    index: number;
    /** Start on the timeline, in ms. */
    start: number;
    /** The played range in the animation's local time (after stretch): the trim. */
    from: number;
    to: number;
    hold: Hold;
    anim: JSAnimation | null;
    /** Last local time the animation was seeked to; NaN before the first. */
    local: number;
    started: boolean;
}

/** Default when a clip has no `hold`: its last values stay after it ends, as anime.js leaves them. */
const DEFAULT_HOLD: Hold = 'after';
/** Timeline channels compose above slot animations (order 0). */
const TIMELINE_ORDER = 1;

const end = (c: ClipRun): number => c.start + c.to - c.from;

const warned = new Set<string>();
function warnOnce(message: string): void {
    if (warned.has(message)) return;
    warned.add(message);
    console.warn(`[gameface-motion] ${message}`);
}

/** Children taken in stagger order (the children are taken when the timeline starts). */
function staggerTargets(targets: HTMLElement[], clip: RunnerClip): HTMLElement[] {
    if (!clip.stagger) return targets;
    const children: HTMLElement[] = [];
    for (const target of targets) {
        for (let i = 0; i < target.children.length; i++) children.push(target.children[i] as HTMLElement);
    }
    return children;
}

/**
 * The played range of a clip, in its local time: `trim` is in the animation's own ms, so it is
 * scaled by the clip's stretch. A plain number is the end (the older form).
 */
export function trimRange(def: AnimationDef, clip: Pick<TimelineClip, 'duration' | 'trim'>): { from: number; to: number; stretch: number; passes: number } {
    const stretch = clip.duration && def.duration ? clip.duration / def.duration : 1;
    const repeat = def.repeat ?? 0;
    if (repeat === 'infinite') warnOnce(`Animation repeats forever; a timeline clip plays it once.`);
    const passes = repeat === 'infinite' ? 1 : repeat + 1;
    const total = def.duration * passes;
    const trim = typeof clip.trim === 'number' ? { end: clip.trim } : clip.trim ?? {};
    const start = Math.min(Math.max(trim.start ?? 0, 0), total);
    const stop = Math.min(Math.max(trim.end ?? total, start), total);
    return { from: start * stretch, to: stop * stretch, stretch, passes };
}

/**
 * A playable timeline from the motion data's `timelines`.
 *
 * The timeline is a clock. Each clip on each element is its own paused anime.js animation
 * tweening a channel, and the clock seeks it to the clip's local time: clamped to the trim,
 * so with hold the element keeps the value at the cut. Clips that start `from: "current"`
 * read the element as it is at the clip's start, not when the timeline starts.
 */
export function createTimelineRunner(name: string, def: TimelineDef | RunnerDef, ctx: TimelineContext): TimelineRunner {
    let clock: Timer | null = null;
    let runs: ClipRun[] = [];
    let total = 0;
    let locked: HTMLElement[] = [];
    /** Set when a play ended and the clips went under slot animations; the next render restacks them. */
    let demoted = false;
    let speed = 1;
    let playing = false;
    let finish: ((completed: boolean) => void) | null = null;
    let pending: Promise<boolean> | null = null;

    /** A track's elements: by id, or the element / getter a code timeline gave. */
    function targetsOf(target: TimelineTarget): HTMLElement[] {
        if (typeof target === 'string') return ctx.resolve(target);
        const el = typeof target === 'function' ? target() : target;
        return el ? [el] : [];
    }

    /** A clip's animation: a library name, or an inline animation (expanded once). */
    function animationOf(clip: RunnerClip): AnimationDef | undefined {
        if (typeof clip.animation === 'string') return ctx.library.animations[clip.animation];
        return toAnimationDef(clip.animation);
    }

    /** Settles the pending `play()`, if any. */
    function settle(completed: boolean): void {
        const done = finish;
        finish = null;
        done?.(completed);
    }

    /** Looks the targets up now: an absent element gets no clips, the rest plays in sync. */
    function plan(): ClipRun[] {
        const out: ClipRun[] = [];
        let index = 0;
        for (const track of def.tracks as RunnerDef['tracks']) {
            const targets = targetsOf(track.target);
            if (!targets.length) continue;

            for (const clip of track.clips) {
                const animation = animationOf(clip);
                if (!animation) {
                    console.warn(`[gameface-motion] Timeline "${name}": animation "${clip.animation}" is not in the library.`);
                    continue;
                }
                const range = trimRange(animation, clip);
                const els = staggerTargets(targets, clip);
                const offset = clip.stagger ? stagger(clip.stagger.each, { from: clip.stagger.from }) : null;

                els.forEach((el, i) => {
                    const delay = offset ? Number(offset(el, i, els)) : 0;
                    out.push({
                        el, writer: ctx.writerFor(el), channel: createChannel(clip.blend === 'add' ? 'add' : 'replace'),
                        def: animation, clip, index: index++, start: clip.start + delay, from: range.from, to: range.to,
                        hold: clip.hold ?? DEFAULT_HOLD, anim: null, local: NaN, started: false,
                    });
                });
            }
        }
        return out;
    }

    /** Builds a clip's animation and puts its channel on the element. */
    function attach(c: ClipRun): void {
        c.channel.droppable = false;
        const built = buildAnimation(c.def, { animation: '', duration: c.clip.duration, ease: c.clip.ease }, c.channel, (p, abs) => c.writer.current(p, abs));
        const passes = trimRange(c.def, c.clip).passes;
        c.anim = createAnimation(c.channel.values, { ...built.params, loop: passes - 1, autoplay: false });
        c.writer.add(c.channel);
    }

    /**
     * Shows time `t`: each clip at its local time, active within its range and hold, and stacked
     * so the clip that started most recently is on top (`clips` order breaks ties).
     */
    function render(t: number): void {
        let restack = demoted;
        demoted = false;
        for (const c of runs) {
            const started = t >= c.start;
            if (started !== c.started) {
                c.started = started;
                restack = true;
            }
        }
        if (restack) {
            // Started clips above the ones still to come; among started, the latest start on top.
            const stack = runs.slice().sort((a, b) =>
                Number(a.started) - Number(b.started)
                || (a.started ? a.start - b.start : b.start - a.start)
                || a.index - b.index);
            stack.forEach((c, i) => (c.channel.order = TIMELINE_ORDER + i));
        }

        for (const c of runs) {
            if (!c.anim) continue;
            const before = c.hold === 'before' || c.hold === 'both';
            const after = c.hold === 'after' || c.hold === 'both';
            const active = (t >= c.start || before) && (t <= end(c) || after);
            const local = Math.min(Math.max(t - c.start + c.from, c.from), c.to);
            const changed = restack || active !== c.channel.active || local !== c.local;
            c.channel.active = active;
            if (local !== c.local) {
                seekAnimation(c.anim, local);
                c.local = local;
            }
            if (changed) channelChanged(c.channel);
        }
    }

    function detach(): void {
        for (const c of runs) {
            c.anim?.cancel();
            c.writer.remove(c.channel);
        }
        runs = [];
        clock?.cancel();
        clock = null;
    }

    /**
     * Builds every clip. Clips that don't read the element are built first; then the ones that
     * start `from: "current"`, in start order, each reading the element as the clips before it
     * leave it at its start (the same as motion data describes it).
     */
    function build(planned = plan()): Timer {
        detach();
        runs = planned;
        total = runs.reduce((max, c) => Math.max(max, end(c)), 0);

        const later: ClipRun[] = [];
        for (const c of runs) {
            if (readsCurrent(c.def)) later.push(c);
            else attach(c);
        }
        later.sort((a, b) => a.start - b.start || a.index - b.index);
        for (const c of later) {
            render(c.start);
            attach(c);
        }
        render(0);

        clock = createTimer({
            duration: total,
            autoplay: false,
            // Reversed, anime.js mirrors currentTime; iterationCurrentTime is the time shown.
            onUpdate: (timer) => render(timer.iterationCurrentTime),
            onComplete: () => {
                const reversed = !!clock?.reversed;
                render(reversed ? 0 : total);
                // Played back to its start: the play didn't end, it was undone.
                complete(!reversed);
            },
        });
        clock.speed = speed;
        return clock;
    }

    function release(): void {
        locked.forEach((el) => ctx.unlock(el));
        locked = [];
    }

    /**
     * After a play, the held values stay but go under slot animations, so a show, hide or loop on
     * the same properties plays again. The next play or seek puts the clips back on top.
     */
    function demote(): void {
        for (const c of runs) {
            c.channel.order -= runs.length + TIMELINE_ORDER;
            channelChanged(c.channel);
        }
        demoted = true;
    }

    /** Ends a play: unlocks the elements, resolves `play()` and, when it reached its end, tells `onEnd` listeners. */
    function complete(reachedEnd = true): void {
        playing = false;
        demote();
        release();
        settle(reachedEnd);
        if (reachedEnd && name) ctx.emitEnd(name);
    }

    function seekTo(t: number): void {
        const timer = clock ?? build();
        timer.seek(timer.reversed ? total - t : t, true);
        render(t);
        flush();
    }

    /** Seeks; the seek mutes the clock's onComplete, so a play seeked to its end ends here. */
    function seek(t: number): void {
        seekTo(t);
        if (playing && t >= total) {
            clock?.pause();
            complete();
        }
    }

    function play(): Promise<boolean> {
        // Resume after pause; otherwise look the targets up again and start over.
        const resume = playing && clock !== null && clock.paused && !clock.completed;
        if (!resume) {
            // Played again before it ended: the earlier play was interrupted.
            settle(false);
            const planned = plan();
            // Lock first, so the slot animations are frozen before the clips read the elements.
            release();
            locked = Array.from(new Set(planned.map((c) => c.el)));
            locked.forEach((el) => ctx.lock(el, runner));
            build(planned);
        }
        playing = true;
        // A resumed play keeps its promise; a new one gets a new promise.
        const done = resume && finish ? pending! : (pending = new Promise<boolean>((resolve) => (finish = resolve)));
        clock!.play();
        return done;
    }

    const runner: TimelineRunner = {
        play,
        pause() {
            clock?.pause();
        },
        reverse() {
            // Not playing (never played, stopped or ended): play it backwards from its end.
            if (!playing || !clock) {
                void play();
                clock!.pause();
                seekTo(total);
            }
            clock!.reverse();
        },
        stop() {
            playing = false;
            release();
            detach();
            settle(false);
            flush();
        },
        seek,
        finish() {
            seek(clock ? total : plan().reduce((max, c) => Math.max(max, end(c)), 0));
        },
        release(el: HTMLElement) {
            const gone = runs.filter((c) => c.el === el);
            if (gone.length) {
                for (const c of gone) {
                    c.anim?.cancel();
                    c.writer.remove(c.channel);
                }
                runs = runs.filter((c) => c.el !== el);
            }
            const i = locked.indexOf(el);
            if (i > -1) {
                locked.splice(i, 1);
                ctx.unlock(el);
            }
        },
        get speed() {
            return speed;
        },
        set speed(value: number) {
            speed = value;
            if (clock) clock.speed = value;
        },
        get duration() {
            // Without building: building writes the first frame to the elements.
            return clock ? total : plan().reduce((max, c) => Math.max(max, end(c)), 0);
        },
        get playing() {
            return playing;
        },
        get holding() {
            return runs.length > 0;
        },
    };
    return runner;
}
