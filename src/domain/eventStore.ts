// The store's contract. A pure type: the domain names it, storage implements it.

import { Result, Stored } from './result';

// What append answers when the stream moved on since it was read.
export const CONFLICT = 'the stream changed since it was read';

export interface EventStore<E> {
    read(stream: string): Stored<E>[];
    // Appends only if the stream's last seq is still expectedSeq (0 for a new stream).
    append(stream: string, expectedSeq: number, events: E[]): Result<void>;
}
