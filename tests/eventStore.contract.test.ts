// Contract test: one suite, every implementation of the store. The SQL store runs on an in-memory database.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { CONFLICT, EventStore } from '../src/domain/eventStore';
import { RecordedWatchlistEventSchema, WatchlistEvent, WatchlistEventSchema } from '../src/domain/watchlist';
import { InMemoryEventStore } from '../src/storage/inMemoryEventStore';
import { SqlEventStore } from '../src/storage/sqlEventStore';

const implementations: Array<[string, () => EventStore<WatchlistEvent>]> = [
    ['sql', () => new SqlEventStore<WatchlistEvent>(new DatabaseSync(':memory:'), 'watchlist_events', WatchlistEventSchema)],
    ['memory', () => new InMemoryEventStore<WatchlistEvent>()],
];

const at = '2026-11-22T12:00:00.000Z';
const added = (symbol: string): WatchlistEvent => ({ type: 'CompanyFollowed', watchlistId: 'w', at, symbol, name: symbol, reason: 'r' });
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

// Three facts were renamed on 2026-11-30. What was recorded before that day stays as it was stored.
describe('facts recorded under an older name', () => {
    const old = [
        { type: 'CompanyAdded', watchlistId: 'w', at, symbol: 'AAPL', name: 'Apple', reason: 'r' },
        { type: 'BudgetSet', watchlistId: 'w', at, amountCents: 150_000, receivedOn: '2026-11-20' },
        { type: 'CompanyRenamed', watchlistId: 'w', at, symbol: 'AAPL', newSymbol: 'APPL', newName: 'Apple Inc' },
    ];

    it("are read under today's name, with everything else on them unchanged", () => {
        assert.deepEqual(old.map((fact) => RecordedWatchlistEventSchema.parse(fact)), [
            { ...old[0], type: 'CompanyFollowed' }, { ...old[1], type: 'MoneyForOrdersReceived' }, { ...old[2], type: 'TickerChanged' },
        ]);
        assert.deepEqual(RecordedWatchlistEventSchema.parse(reviewed), reviewed, "a fact under today's name passes through");
    });

    it('stay in the store as they were written, and new facts go in after them', () => {
        const db = new DatabaseSync(':memory:');
        const store = new SqlEventStore<WatchlistEvent>(db, 'watchlist_events', RecordedWatchlistEventSchema);
        const insert = db.prepare('INSERT INTO watchlist_events (stream, seq, type, payload) VALUES (?, ?, ?, ?)');
        old.forEach((fact, i) => insert.run('watchlist', i + 1, fact.type, JSON.stringify(fact)));

        assert.deepEqual(store.read('watchlist').map((e) => [e.seq, e.type]), [[1, 'CompanyFollowed'], [2, 'MoneyForOrdersReceived'], [3, 'TickerChanged']]);
        assert.deepEqual(store.append('watchlist', 3, [added('MSFT')]), { ok: true, value: undefined });

        const rows = db.prepare('SELECT type, payload FROM watchlist_events ORDER BY seq').all() as unknown as { type: string; payload: string }[];
        assert.deepEqual(rows.map((r) => [r.type, JSON.parse(r.payload).type]), [
            ['CompanyAdded', 'CompanyAdded'], ['BudgetSet', 'BudgetSet'], ['CompanyRenamed', 'CompanyRenamed'], ['CompanyFollowed', 'CompanyFollowed'],
        ]);
    });
});
