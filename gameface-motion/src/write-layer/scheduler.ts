/** Anything that writes its element's values once per flush. */
export interface Writable {
    write(): void;
    /** Set while the writer waits in the queue, so it is queued once per flush. */
    queued?: boolean;
}

const pending: Writable[] = [];
let scheduled = false;

/**
 * Queues a write. Several channels may change the same element in one anime.js
 * tick; the element is written once, in a microtask right after the tick.
 */
export function markDirty(writer: Writable): void {
    if (writer.queued) return;
    writer.queued = true;
    pending.push(writer);
    schedule();
}

/** Work that runs at the start of every flush, before the queued writers (shared group writes). */
let beforeWrites: (() => void) | null = null;

export function setBeforeWrites(fn: () => void): void {
    beforeWrites = fn;
}

export function schedule(): void {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(flush);
}

/** Writes every pending element now. `seek` calls it so the frame is complete when it returns. */
export function flush(): void {
    scheduled = false;
    beforeWrites?.();
    // A write can't queue more writers, but an index loop is safe if one does.
    for (let i = 0; i < pending.length; i++) {
        const writer = pending[i];
        writer.queued = false;
        writer.write();
    }
    pending.length = 0;
}
