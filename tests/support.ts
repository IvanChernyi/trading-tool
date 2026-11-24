// Shared by the tests: a fixed clock, and a way to build a watchlist by doing things to it.

import assert from 'node:assert/strict';
import { Result } from '../src/domain/result';
import { Now } from '../src/domain/time';
import { emptyWatchlist, foldWatchlist, Watchlist, WatchlistEvent } from '../src/domain/watchlist';

export const nowOn = (today: string): Now => ({ at: `${today}T12:00:00.000Z`, today });
export const now = nowOn('2026-11-22');

export function ok<T>(result: Result<T>): T {
    assert.ok(result.ok, result.ok ? '' : result.error);
    return result.value;
}

export function refused(result: Result<unknown>): string {
    assert.equal(result.ok, false, 'expected a refusal');
    return result.ok ? '' : result.error;
}

type Step = (watchlist: Watchlist) => Result<WatchlistEvent[]>;

// Starts empty, applies each step in order the way the app layer does (fold, decide, append), and returns the result.
export function after(...steps: Step[]): { watchlist: Watchlist; events: WatchlistEvent[] } {
    let events: WatchlistEvent[] = [];
    let watchlist = emptyWatchlist('w');
    for (const step of steps) {
        events = [...events, ...ok(step(watchlist))];
        watchlist = ok(foldWatchlist(events.map((event, i) => ({ ...event, seq: i + 1 }))));
    }
    return { watchlist, events };
}
