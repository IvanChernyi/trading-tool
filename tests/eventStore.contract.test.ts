// Contract test: one suite, every implementation of the store. The SQL store runs on an in-memory database.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { CONFLICT, EventStore } from '../src/domain/eventStore';
import { WatchlistEvent, WatchlistEventSchema } from '../src/domain/watchlist';
import { InMemoryEventStore } from '../src/storage/inMemoryEventStore';
import { SqlEventStore } from '../src/storage/sqlEventStore';

const implementations: Array<[string, () => EventStore<WatchlistEvent>]> = [
    ['sql', () => new SqlEventStore<WatchlistEvent>(new DatabaseSync(':memory:'), 'watchlist_events', WatchlistEventSchema)],
    ['memory', () => new InMemoryEventStore<WatchlistEvent>()],
];

const at = '2026-11-22T12:00:00.000Z';
const added = (symbol: string): WatchlistEvent => ({ type: 'CompanyAdded', watchlistId: 'w', at, symbol, name: symbol, reason: 'r' });
const reviewed: WatchlistEvent = {
    type: 'CompanyReviewed', watchlistId: 'w', at, symbol: 'AAPL', priceCents: 19_000, pe: null,
    news: [{ name: 'beats earnings', positive: true, impact: 'high', date: '2026-11-20' }], moat: 'holds', decision: 'buy',
};

for (const [name, make] of implementations) {
    describe(`EventStore contract (${name})`, () => {
        it('an unknown stream reads as empty', () => {
            assert.deepEqual(make().read('nobody'), []);
        });

        it('appends at the expected version and reads back with seq from 1', () => {
            const store = make();
            assert.deepEqual(store.append('watchlist', 0, [added('AAPL'), added('MSFT')]), { ok: true, value: undefined });
            assert.deepEqual(store.read('watchlist'), [{ ...added('AAPL'), seq: 1 }, { ...added('MSFT'), seq: 2 }]);
        });

        it('refuses a stale expected version and writes nothing', () => {
            const store = make();
            store.append('watchlist', 0, [added('AAPL')]);
            assert.deepEqual(store.append('watchlist', 0, [added('MSFT')]), { ok: false, error: CONFLICT });
            assert.deepEqual(store.append('watchlist', 5, [added('MSFT')]), { ok: false, error: CONFLICT });
            assert.equal(store.read('watchlist').length, 1);
        });

        it('an event with nested news and a null P/E comes back exactly as it went in', () => {
            const store = make();
            store.append('watchlist', 0, [reviewed]);
            assert.deepEqual(store.read('watchlist'), [{ ...reviewed, seq: 1 }]);
        });
    });
}
