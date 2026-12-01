// Read-side tests: the view the screen is built from, and the stream told as sentences.
// Pure: events in, something to show out.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NewsItem } from '../src/domain/news';
import { Stored } from '../src/domain/result';
import * as W from '../src/domain/watchlist';
import { timeline } from '../src/projections/timeline';
import { watchlistView } from '../src/projections/watchlistView';
import { after, now, nowOn, ok } from './support';

const stored = (events: W.WatchlistEvent[]): Stored<W.WatchlistEvent>[] => events.map((event, i) => ({ ...event, seq: i + 1 }));
const view = (...steps: Parameters<typeof after>) => ok(watchlistView(stored(after(...steps).events)));
const told = (...steps: Parameters<typeof after>) => timeline(stored(after(...steps).events));

const news: NewsItem[] = [{ name: 'beats earnings', positive: true, impact: 'high', date: '2026-11-20' }];
const addApple = (w: W.Watchlist) => W.followCompany(w, { symbol: 'AAPL', name: 'Apple', reason: 'the ecosystem' }, now);
const open = (date: string) => (w: W.Watchlist) => W.openReview(w, date, nowOn(date));
const reviewApple = (decision: W.Decision, priceCents = 19_000) => (w: W.Watchlist) =>
    W.reviewCompany(w, { symbol: 'AAPL', priceCents, pe: 28.5, news, moat: 'holds', decision }, now);
const close = (w: W.Watchlist) => W.closeReview(w, now);
const buyApple = (orderId: string) => (w: W.Watchlist) =>
    W.requestOrder(w, { orderId, symbol: 'AAPL', side: 'buy', quantity: 10, limitCents: 19_500, priceSeenCents: 19_000 }, now);

describe('the view of an empty watchlist', () => {
    it('is empty, not an error', () => {
        const empty = ok(watchlistView([]));
        assert.deepEqual([empty.companies, empty.reviews, empty.orders, empty.funding, empty.openReview, empty.eventCount], [[], [], [], [], undefined, 0]);
    });
});

describe('reviews in the view', () => {
    it('keeps every review as its own record, and a company keeps one line per review', () => {
        const v = view(addApple, open('2026-11-08'), reviewApple('hold', 18_000), close, open('2026-11-22'), reviewApple('buy'));

        assert.deepEqual(v.reviews.map((r) => [r.reportDate, r.closedAt !== undefined, r.lines.map((l) => l.decision)]), [
            ['2026-11-08', true, ['hold']],
            ['2026-11-22', false, ['buy']],
        ]);
        const apple = v.companies[0];
        assert.deepEqual(apple.reviews.map((l) => [l.reportDate, l.priceCents, l.decision]), [['2026-11-08', 18_000, 'hold'], ['2026-11-22', 19_000, 'buy']]);
        assert.deepEqual([apple.lastReview?.decision, apple.decision], ['buy', 'buy']);
        assert.deepEqual(v.openReview, { reportDate: '2026-11-22', reviewed: ['AAPL'] });
    });

    it('reviewing a company again in the same review replaces its line: the later one counts', () => {
        const v = view(addApple, open('2026-11-22'), reviewApple('hold'), reviewApple('sell'));
        assert.deepEqual(v.reviews[0].lines.map((l) => l.decision), ['sell']);
        assert.deepEqual(v.companies[0].reviews.map((l) => l.decision), ['sell']);
    });

    it('a company that changed its ticker keeps its history; a closed review keeps the name it was written with', () => {
        const v = view(addApple, open('2026-11-08'), reviewApple('hold'), close,
            (w) => W.noteTickerChange(w, { symbol: 'AAPL', newSymbol: 'APPL', newName: 'Apple Inc' }, now));
        assert.deepEqual(v.companies.map((c) => [c.symbol, c.reviews.length, c.decision]), [['APPL', 1, 'hold']]);
        assert.deepEqual(v.reviews[0].lines.map((l) => l.symbol), ['AAPL']);
    });

    it('a corrected symbol is corrected everywhere: the company was never called the wrong one', () => {
        const v = view(addApple, open('2026-11-08'), reviewApple('hold'), close,
            (w) => W.noteDividend(w, 'AAPL', 240, now),
            (w) => W.correctSymbol(w, { symbol: 'AAPL', rightSymbol: 'APPL', rightName: 'Apple Inc' }, now));
        assert.deepEqual(v.companies.map((c) => [c.symbol, c.reviews.map((l) => l.symbol), c.decision, c.dividendsCents]), [['APPL', ['APPL'], 'hold', 240]]);
        assert.deepEqual(v.reviews[0].lines.map((l) => l.symbol), ['APPL'], 'the closed review too');
        assert.deepEqual(v.funding.map((f) => f.symbol), ['APPL'], 'and the dividend in the ledger');
    });
});

describe('orders in the view', () => {
    it('carry when they were asked for, when they were answered, and the price they completed at', () => {
        const v = view(addApple, buyApple('o1'), buyApple('o2'), buyApple('o3'),
            (w) => W.noteOrderCompleted(w, { orderId: 'o1', quantity: 4, priceCents: 19_100 }, now),
            (w) => W.noteOrderExpired(w, 'o2', now));
        assert.deepEqual(v.orders.map((o) => [o.orderId, o.status, o.completedQuantity, o.completedPriceCents, o.closedAt !== undefined]), [
            ['o1', 'completed', 4, 19_100, true],
            ['o2', 'expired', 0, undefined, true],
            ['o3', 'open', 0, undefined, false],
        ]);
        assert.equal(v.orders[0].requestedAt, now.at);
    });

    it('follow their company through a ticker change, so the company still shows its orders', () => {
        const v = view(addApple, buyApple('o1'), (w) => W.noteTickerChange(w, { symbol: 'AAPL', newSymbol: 'APPL', newName: 'Apple Inc' }, now));
        assert.deepEqual([v.companies[0].symbol, v.orders[0].symbol], ['APPL', 'APPL']);
    });

    it('open buys are added up at their limits and compared with the budget, as a suggestion', () => {
        const v = view(addApple, (w) => W.receiveMoneyForOrders(w, { amountCents: 150_000, receivedOn: '2026-11-20' }, now), buyApple('o1'));
        assert.deepEqual([v.budgetCents, v.budgetReceivedOn, v.plannedBuyCents, v.overBudgetCents], [150_000, '2026-11-20', 195_000, 45_000]);
    });
});

describe('funding in the view', () => {
    it('is a ledger of the money facts, in order, and adds up the dividends per company', () => {
        const v = view(addApple,
            (w) => W.receiveMoneyForOrders(w, { amountCents: 150_000, receivedOn: '2026-11-20' }, now),
            (w) => W.noteDeposit(w, 150_000, now),
            (w) => W.noteDividend(w, 'AAPL', 240, now),
            (w) => W.noteDividend(w, 'AAPL', 260, now),
            (w) => W.noteWithdrawal(w, 5_000, now));
        assert.deepEqual(v.funding.map((f) => [f.kind, f.amountCents, f.symbol]), [
            ['budget', 150_000, undefined], ['deposit', 150_000, undefined], ['dividend', 240, 'AAPL'], ['dividend', 260, 'AAPL'], ['withdrawal', 5_000, undefined],
        ]);
        assert.equal(v.companies[0].dividendsCents, 500);
    });
});

describe('the stream, told as sentences', () => {
    it('has a sentence for every event, in the words of the routine', () => {
        const entries = told(
            addApple,
            open('2026-11-22'), reviewApple('buy'), close,
            (w) => W.receiveMoneyForOrders(w, { amountCents: 150_000, receivedOn: '2026-11-20' }, now),
            buyApple('o1'),
            (w) => W.noteOrderCompleted(w, { orderId: 'o1', quantity: 4, priceCents: 19_100 }, now),
            (w) => W.noteSplit(w, { symbol: 'AAPL', ratio: '4:1', brokerShares: 16 }, now),
        );
        assert.deepEqual(entries.map((e) => [e.part, e.title, e.detail]), [
            ['following', 'Started following AAPL (Apple)', 'the ecosystem'],
            ['reviewing', 'Opened the review of 2026-11-22', ''],
            ['reviewing', 'Reviewed AAPL: buy', '$190.00 · P/E 28.5 · moat holds · 1 news item'],
            ['reviewing', 'Closed the review of 2026-11-22', ''],
            ['funding', 'Received $1,500.00 from the bank for orders', 'sent on 2026-11-20'],
            ['ordering', 'Asked the broker to buy 10 AAPL at up to $195.00', 'saw $190.00'],
            ['ordering', 'The broker completed the buy of 10 AAPL', '4 of the 10 asked for at $191.00'],
            ['checking', 'Noted a 4:1 split of AAPL', "the broker's count adopted: 16 shares"],
        ]);
        assert.deepEqual(entries.map((e) => e.seq), [1, 2, 3, 4, 5, 6, 7, 8]);
        assert.equal(entries[6].symbol, 'AAPL', 'an answer to an order carries the symbol of the order');
    });

    it('names an order by what its company is called when the answer comes', () => {
        const entries = told(
            addApple, buyApple('o1'),
            (w) => W.noteTickerChange(w, { symbol: 'AAPL', newSymbol: 'APPL', newName: 'Apple Inc' }, now),
            (w) => W.noteOrderCompleted(w, { orderId: 'o1', quantity: 10, priceCents: 19_100 }, now),
        );
        assert.deepEqual(entries.map((e) => [e.title, e.symbol]), [
            ['Started following AAPL (Apple)', 'AAPL'],
            ['Asked the broker to buy 10 AAPL at up to $195.00', 'AAPL'],
            ['AAPL is now APPL (Apple Inc)', 'APPL'],
            ['The broker completed the buy of 10 APPL', 'APPL'],
        ]);
    });

    it('tells a correction apart from a ticker change, and names a later answer by the corrected symbol', () => {
        const entries = told(
            addApple, buyApple('o1'),
            (w) => W.correctSymbol(w, { symbol: 'AAPL', rightSymbol: 'APPL', rightName: 'Apple Inc' }, now),
            (w) => W.noteOrderExpired(w, 'o1', now),
        );
        assert.deepEqual(entries.slice(2).map((e) => [e.part, e.title, e.symbol]), [
            ['following', 'Corrected AAPL to APPL (Apple Inc)', 'APPL'],
            ['ordering', 'The buy of 10 APPL expired', 'APPL'],
        ]);
    });

    it('says when an order was off the list or between reviews', () => {
        const [asked] = told((w) => W.requestOrder(w, { orderId: 'o1', symbol: 'NEWCO', side: 'buy', quantity: 3, limitCents: 5_200, priceSeenCents: 5_000 }, now));
        assert.equal(asked.detail, 'saw $50.00 · off the list · between reviews');
    });
});
