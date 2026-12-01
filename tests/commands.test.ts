// Command tests: real implementations of every socket, no mocks.
// An in-memory store, a fixed market, a fixed structurer, a fixed broker, a fixed bank account, a fixed clock.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FixedBankAccount } from '../src/bank/fixedBankAccount';
import { FixedBroker } from '../src/broker/fixedBroker';
import * as C from '../src/commands/watchlist';
import { CONFLICT } from '../src/domain/eventStore';
import { NewsItem } from '../src/domain/news';
import { Result } from '../src/domain/result';
import { findCompany, stageOf, WatchlistEvent } from '../src/domain/watchlist';
import { FixedMarket } from '../src/market/fixedMarket';
import { FixedNewsStructurer } from '../src/news/fixedNewsStructurer';
import { InMemoryEventStore } from '../src/storage/inMemoryEventStore';
import { now, ok, refused } from './support';

const structured: NewsItem[] = [{ name: 'beats earnings', positive: true, impact: 'high', date: '2026-11-20' }];

function makeDeps(overrides: Partial<C.Deps> = {}): C.Deps {
    let next = 0;
    return {
        store: new InMemoryEventStore<WatchlistEvent>(),
        market: new FixedMarket({ AAPL: { priceCents: 19_000, pe: 28.5 }, NEWCO: { priceCents: 5_000, pe: null } }, { AAPL: [{ text: 'AAPL beats earnings', date: '2026-11-20' }] }),
        news: new FixedNewsStructurer(structured),
        broker: new FixedBroker({ cashCents: 250_000, positions: [{ symbol: 'AAPL', shares: 40 }, { symbol: 'MSFT', shares: 5 }] }),
        bank: new FixedBankAccount({ amountCents: 150_000, receivedOn: '2026-11-20' }),
        newId: () => `o${++next}`,
        now: () => now,
        ...overrides,
    };
}

const types = (deps: C.Deps): string[] => deps.store.read(C.STREAM).map((e) => e.type);
const apple = { symbol: 'AAPL', name: 'Apple', reason: 'the ecosystem' };

describe('a watchlist nobody has touched', () => {
    it('loads as empty at version 0, not as missing', () => {
        const loaded = ok(C.loadWatchlist(makeDeps()));
        assert.deepEqual([loaded.state.companies, loaded.version], [[], 0]);
    });
});

describe('reviewing fetches first, then decides', () => {
    it('copies the price, the P/E and the structured news onto the fact', async () => {
        const deps = makeDeps();
        ok(C.followCompany(deps, apple));
        ok(C.openReview(deps));
        ok(await C.reviewCompany(deps, { symbol: 'AAPL', moat: 'holds', decision: 'buy' }));

        const reviewed = deps.store.read(C.STREAM).find((e) => e.type === 'CompanyReviewed');
        assert.deepEqual(reviewed && reviewed.type === 'CompanyReviewed' && [reviewed.priceCents, reviewed.pe, reviewed.news, reviewed.decision], [19_000, 28.5, structured, 'buy']);
    });

    it('a symbol the market does not know fails with its message and records nothing', async () => {
        const deps = makeDeps();
        ok(C.openReview(deps));
        assert.equal(refused(await C.reviewCompany(deps, { symbol: 'ZZZZ', moat: 'holds', decision: 'hold' })), 'the market does not know ZZZZ');
        assert.deepEqual(types(deps), ['ReviewOpened']);
    });
});

describe('looking before concluding', () => {
    it('gives the numbers and the structured news, and records nothing', async () => {
        const deps = makeDeps();
        assert.deepEqual(ok(await C.lookAt(deps, 'AAPL')), { priceCents: 19_000, pe: 28.5, news: structured });
        assert.deepEqual(types(deps), []);
    });

    it('a symbol the market does not know fails with its message', async () => {
        assert.equal(refused(await C.lookAt(makeDeps(), 'ZZZZ')), 'the market does not know ZZZZ');
    });
});

describe('following', () => {
    it('a ticker change and a correction are two commands, and each records its own fact', () => {
        const deps = makeDeps();
        ok(C.followCompany(deps, apple));
        ok(C.noteTickerChange(deps, { symbol: 'AAPL', newSymbol: 'APPL', newName: 'Apple Inc' }));
        ok(C.correctSymbol(deps, { symbol: 'APPL', rightSymbol: 'AAPL', rightName: 'Apple' }));
        assert.deepEqual(types(deps), ['CompanyFollowed', 'TickerChanged', 'SymbolCorrected']);
        assert.equal(findCompany(ok(C.loadWatchlist(deps)).state, 'AAPL')?.name, 'Apple');
    });
});

describe('funding', () => {
    it('the budget is what the bank sent, with the day it arrived', async () => {
        const deps = makeDeps();
        ok(await C.receiveMoneyForOrders(deps));
        const set = deps.store.read(C.STREAM)[0];
        assert.deepEqual(set.type === 'MoneyForOrdersReceived' && [set.amountCents, set.receivedOn], [150_000, '2026-11-20']);
    });
});

describe('a review, then an order, then what came back', () => {
    it('the order the review decided carries no marks, copies the price seen, and its completion makes the company owned', async () => {
        const deps = makeDeps();
        ok(C.followCompany(deps, apple));
        ok(C.openReview(deps));
        ok(await C.reviewCompany(deps, { symbol: 'AAPL', moat: 'holds', decision: 'buy' }));
        ok(C.closeReview(deps));

        const { orderId } = ok(await C.requestOrder(deps, { symbol: 'AAPL', side: 'buy', quantity: 10, limitCents: 19_500 }));
        const requested = deps.store.read(C.STREAM).find((e) => e.type === 'OrderRequested');
        assert.deepEqual(requested && requested.type === 'OrderRequested' && [requested.priceSeenCents, requested.offList, requested.offCycle], [19_000, false, false]);

        ok(C.noteOrderCompleted(deps, { orderId, quantity: 10, priceCents: 19_100 }));
        const company = findCompany(ok(C.loadWatchlist(deps)).state, 'AAPL')!;
        assert.deepEqual([company.shares, stageOf(company)], [10, 'owned']);
    });

    it('a buy off the list goes through, and puts the company on the list when it completes', async () => {
        const deps = makeDeps();
        const { orderId } = ok(await C.requestOrder(deps, { symbol: 'NEWCO', side: 'buy', quantity: 3, limitCents: 5_200 }));
        ok(C.noteOrderCompleted(deps, { orderId, quantity: 3, priceCents: 5_100 }));
        assert.deepEqual(types(deps), ['OrderRequested', 'CompanyFollowed', 'OrderCompleted']);
    });
});

describe("checking against the broker", () => {
    it("lists where my record and the broker disagree, and what the broker holds that I don't follow", async () => {
        const deps = makeDeps();
        ok(C.followCompany(deps, apple));
        assert.deepEqual(ok(await C.checkAgainstBroker(deps)).differences, [
            { symbol: 'AAPL', mine: 0, broker: 40, onWatchlist: true },
            { symbol: 'MSFT', mine: 0, broker: 5, onWatchlist: false },
        ]);
    });

    it("shows the broker's cash and positions as the broker states them", async () => {
        const check = ok(await C.checkAgainstBroker(makeDeps()));
        assert.deepEqual([check.cashCents, check.positions], [250_000, [{ symbol: 'AAPL', shares: 40 }, { symbol: 'MSFT', shares: 5 }]]);
    });

    it("a split adopts the broker's count, fetched from the broker", async () => {
        const deps = makeDeps();
        ok(C.followCompany(deps, apple));
        ok(await C.noteSplit(deps, 'AAPL', '4:1'));
        assert.equal(findCompany(ok(C.loadWatchlist(deps)).state, 'AAPL')!.shares, 40);
        assert.deepEqual(ok(await C.checkAgainstBroker(deps)).differences.map((d) => d.symbol), ['MSFT'], 'AAPL now agrees with the broker');
    });
});

describe('another window', () => {
    it('a write based on an old read is refused instead of overwriting', () => {
        // a store where someone else's write always lands first
        class AnotherWindow extends InMemoryEventStore<WatchlistEvent> {
            append(): Result<void> {
                return { ok: false, error: CONFLICT };
            }
        }
        const deps = makeDeps({ store: new AnotherWindow() });
        assert.equal(refused(C.followCompany(deps, apple)), 'the watchlist changed in another window; reload and try again');
    });
});
