/** Anything that writes its element's values once per flush. */
export interface Writable {
    write(): void;
}

const dirty = new Set<Writable>();
let scheduled = false;

/**
 * Queues a write. Several channels may change the same element in one anime.js
 * tick; the element is written once, in a microtask right after the tick.
 */
export function markDirty(writer: Writable): void {
    dirty.add(writer);
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(flush);
}

/** Writes every pending element now. `seek` calls it so the frame is complete when it returns. */
export function flush(): void {
    scheduled = false;
    if (!dirty.size) return;
    const pending = Array.from(dirty);
    dirty.clear();
    for (const writer of pending) writer.write();
}
