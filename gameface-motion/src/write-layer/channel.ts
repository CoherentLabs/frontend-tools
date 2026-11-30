import type { ElementWriter } from './element-writer';
import { markDirty } from './scheduler';

/**
 * A set of plain values anime.js tweens (anime.js is used for timing only, F-223).
 * One channel feeds every element of a group, so starting an animation on N
 * elements creates one tween set, not N (§14.4). Each element's writer composes
 * the channels that feed it and writes the result.
 */
export interface Channel {
    /** The object anime.js animates. Numbers, or strings for colours and filters. */
    values: Record<string, number | string>;
    /** Unit of each numeric value. */
    units: Record<string, string>;
    /** `replace`: the latest channel wins; `add`: values add up (timeline Blend, F-215). */
    composition: 'replace' | 'add';
    /** Inactive channels are skipped when composing (timeline clips outside their window and hold). */
    active: boolean;
    /** A newer `replace` channel covering all of this one's properties may drop it. Timeline clips can't be dropped. */
    droppable: boolean;
    /**
     * Compose order on the element: higher goes on top. Slot animations are 0; timeline clips are
     * above them, the clip that started most recently highest (§16).
     */
    order: number;
    /** Creation order, the tie-break for `order`: a newer channel goes on top. */
    seq: number;
    writers: Set<ElementWriter>;
    /** Called when the last writer lets go of the channel, so its tween can be cancelled. */
    onOrphan?: () => void;
}

let nextSeq = 0;

export function createChannel(composition: 'replace' | 'add' = 'replace'): Channel {
    return { values: {}, units: {}, composition, active: true, droppable: true, order: 0, seq: nextSeq++, writers: new Set() };
}

/** Schedules a write for every element the channel feeds. */
export function channelChanged(channel: Channel): void {
    channel.writers.forEach(markDirty);
}
