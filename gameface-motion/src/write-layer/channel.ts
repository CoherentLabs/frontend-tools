import type { ElementWriter } from './element-writer';
import { schedule } from './scheduler';

/**
 * A set of plain values anime.js tweens (anime.js is used for timing only).
 * One channel feeds every element of a group, so starting an animation on N
 * elements creates one tween set, not N. Each element's writer composes
 * the channels that feed it and writes the result.
 */
export interface Channel {
    /** The object anime.js animates. Numbers, or strings for colours and filters. */
    values: Record<string, number | string>;
    /** Unit of each numeric value. */
    units: Record<string, string>;
    /** `replace`: the latest channel wins; `add`: values add up (timeline blend). */
    composition: 'replace' | 'add';
    /** Inactive channels are skipped when composing (timeline clips outside their window and hold). */
    active: boolean;
    /** A newer `replace` channel covering all of this one's properties may drop it. Timeline clips can't be dropped. */
    droppable: boolean;
    /**
     * Compose order on the element: higher goes on top. Slot animations are 0; timeline clips are
     * above them, the clip that started most recently highest.
     */
    order: number;
    /** Creation order, the tie-break for `order`: a newer channel goes on top. */
    seq: number;
    writers: Set<ElementWriter>;
    /** Called when the last writer lets go of the channel, so its tween can be cancelled. */
    onOrphan?: () => void;
    /** Set while the channel waits for the next flush. */
    queued?: boolean;
    /** Properties whose values are final values, not offsets on the base (absolute rotate / scale tracks). */
    absolute?: Record<string, boolean>;
}

let nextSeq = 0;

export function createChannel(composition: 'replace' | 'add' = 'replace'): Channel {
    return { values: {}, units: {}, composition, active: true, droppable: true, order: 0, seq: nextSeq++, writers: new Set() };
}

const changed: Channel[] = [];

/**
 * Schedules a write for every element the channel feeds. The flush decides whether
 * the group can share one write (one value set for all its elements) or each element
 * composes on its own.
 */
export function channelChanged(channel: Channel): void {
    if (channel.queued) return;
    channel.queued = true;
    changed.push(channel);
    schedule();
}

/**
 * Calls `fn` for each channel changed since the last flush, then empties the list, without
 * copying it. A channel that changes during the walk is appended and walked too.
 */
export function forEachChangedChannel(fn: (channel: Channel) => void): void {
    for (let i = 0; i < changed.length; i++) {
        const channel = changed[i];
        channel.queued = false;
        fn(channel);
    }
    changed.length = 0;
}
