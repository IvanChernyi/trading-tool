// storage: a second plug for the same socket, over an array. Same contract, no database.
// Used by the command tests. Not a mock: a real implementation that forgets on exit.

import { CONFLICT, EventStore } from '../domain/eventStore';
import { Result, Stored } from '../domain/result';

export class InMemoryEventStore<E extends { type: string }> implements EventStore<E> {
    private readonly streams = new Map<string, E[]>();

    read(stream: string): Stored<E>[] {
        return (this.streams.get(stream) ?? []).map((event, i) => ({ ...event, seq: i + 1 }));
    }

    append(stream: string, expectedSeq: number, events: E[]): Result<void> {
        const existing = this.streams.get(stream) ?? [];
        if (existing.length !== expectedSeq) return { ok: false, error: CONFLICT };   // seq counts from 1 with no gaps
        this.streams.set(stream, [...existing, ...events.map((event) => ({ ...event }))]);
        return { ok: true, value: undefined };
    }
}
