// Domain tests for the Watchlist aggregate: pure, no store, no network, no clock.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as W from '../src/domain/watchlist';
import { after, now, ok, refused } from './support';

const apple: W.CompanyToFollow = { symbol: 'aapl', name: 'Apple', reason: 'the ecosystem keeps customers in' };
const addApple = (w: W.Watchlist) => W.followCompany(w, apple, now);
const review = (symbol: string, decision: W.Decision): W.CompanyReview => ({ symbol, priceCents: 19_000, pe: 28.5, news: [], moat: 'holds', decision });
const order = (orderId: string, symbol: string, side: W.Side = 'buy', quantity = 10): W.OrderRequest => ({ orderId, symbol, side, quantity, limitCents: 19_500, priceSeenCents: 19_000 });

describe('following', () => {
    it('adds a company with its reason, and tidies the symbol', () => {
        assert.deepEqual(W.followCompany(W.emptyWatchlist('w'), apple, now), {
            ok: true,
            value: [{ type: 'CompanyFollowed', watchlistId: 'w', at: now.at, symbol: 'AAPL', name: 'Apple', reason: 'the ecosystem keeps customers in' }],
        });
    });

    it('needs a reason: why I follow it is part of the fact', () => {
        assert.match(refused(W.followCompany(W.emptyWatchlist('w'), { ...apple, reason: '  ' }, now)), /why/);
    });

    it('rule 1: a company is listed once, whatever the case of the symbol', () => {
        const { watchlist } = after(addApple);
        assert.equal(refused(W.followCompany(watchlist, { ...apple, symbol: 'AAPL' }, now)), 'AAPL is already on the watchlist');
    });

    it('a company that changes its ticker stays the same entry, and cannot take a symbol already listed', () => {
        const { watchlist } = after(addApple, (w) => W.followCompany(w, { symbol: 'MSFT', name: 'Microsoft', reason: 'office and cloud' }, now));
        assert.equal(refused(W.noteTickerChange(watchlist, { symbol: 'AAPL', newSymbol: 'MSFT', newName: 'x' }, now)), 'MSFT is already on the watchlist');

        assert.equal(refused(W.noteTickerChange(watchlist, { symbol: 'AAPL', newSymbol: 'aapl', newName: 'Apple' }, now)), 'nothing changed: the symbol and the name are the same');
        assert.equal(W.noteTickerChange(watchlist, { symbol: 'AAPL', newSymbol: 'AAPL', newName: 'Apple Inc' }, now).ok, true, 'a new name under the same symbol is a change');

        const changed = after(addApple, (w) => W.noteTickerChange(w, { symbol: 'AAPL', newSymbol: 'APPL', newName: 'Apple Inc' }, now));
        assert.deepEqual(changed.events.map((e) => e.type), ['CompanyFollowed', 'TickerChanged']);
        assert.deepEqual(changed.watchlist.companies.map((c) => [c.symbol, c.name, c.reason]), [['APPL', 'Apple Inc', 'the ecosystem keeps customers in']]);
    });

    it('a symbol I typed wrong is corrected: another intention, so another fact', () => {
        const typo = (w: W.Watchlist) => W.followCompany(w, { symbol: 'APPL', name: 'Aple', reason: 'the ecosystem keeps customers in' }, now);
        const corrected = after(typo, (w) => W.correctSymbol(w, { symbol: 'appl', rightSymbol: 'aapl', rightName: ' Apple ' }, now));

        assert.deepEqual(corrected.events[1], { type: 'SymbolCorrected', watchlistId: 'w', at: now.at, symbol: 'APPL', rightSymbol: 'AAPL', rightName: 'Apple' });
        assert.deepEqual(corrected.watchlist.companies.map((c) => [c.symbol, c.name, c.reason]), [['AAPL', 'Apple', 'the ecosystem keeps customers in']]);
    });

    it('a correction needs a company on the list, a free symbol, and something to correct', () => {
        const { watchlist } = after(addApple, (w) => W.followCompany(w, { symbol: 'MSFT', name: 'Microsoft', reason: 'office and cloud' }, now));
        assert.equal(refused(W.correctSymbol(watchlist, { symbol: 'NOPE', rightSymbol: 'X', rightName: 'x' }, now)), 'NOPE is not on the watchlist');
        assert.equal(refused(W.correctSymbol(watchlist, { symbol: 'AAPL', rightSymbol: 'MSFT', rightName: 'Apple' }, now)), 'MSFT is already on the watchlist');
        assert.equal(refused(W.correctSymbol(watchlist, { symbol: 'AAPL', rightSymbol: 'AAPL', rightName: 'Apple' }, now)), 'there is nothing to correct');
        assert.match(refused(W.correctSymbol(watchlist, { symbol: 'AAPL', rightSymbol: ' ', rightName: 'Apple' }, now)), /both needed/);
        assert.equal(W.correctSymbol(watchlist, { symbol: 'AAPL', rightSymbol: 'AAPL', rightName: 'Apple Inc' }, now).ok, true, 'only the name was wrong');
    });

    it('a correction takes the decision and the orders along, as a ticker change does', () => {
        const { watchlist } = after(
            addApple,
            (w) => W.openReview(w, now.today, now),
            (w) => W.reviewCompany(w, review('AAPL', 'buy'), now),
            (w) => W.requestOrder(w, order('o1', 'AAPL'), now),
            (w) => W.correctSymbol(w, { symbol: 'AAPL', rightSymbol: 'APPL', rightName: 'Apple' }, now),
        );
        assert.deepEqual([watchlist.decisions, watchlist.orders.map((o) => o.symbol)], [{ APPL: 'buy' }, ['APPL']]);
    });

    it('I can stop following a company, and follow it again later', () => {
        const { watchlist } = after(addApple, (w) => W.stopFollowing(w, 'AAPL', 'too expensive now', now));
        assert.deepEqual(watchlist.companies, []);
        assert.equal(W.followCompany(watchlist, apple, now).ok, true);
        assert.equal(refused(W.stopFollowing(watchlist, 'AAPL', 'again', now)), 'AAPL is not on the watchlist');
    });
});

describe('the stage is worked out, never stored', () => {
    it('considered, then owned once a buy completes, then sold when the shares are gone', () => {
        const considered = after(addApple).watchlist;
        assert.equal(W.stageOf(W.findCompany(considered, 'AAPL')!), 'considered');

        const owned = after(addApple, (w) => W.requestOrder(w, order('o1', 'AAPL'), now), (w) => W.noteOrderCompleted(w, { orderId: 'o1', quantity: 10, priceCents: 19_100 }, now)).watchlist;
        assert.equal(W.stageOf(W.findCompany(owned, 'AAPL')!), 'owned');
        assert.equal(W.findCompany(owned, 'AAPL')!.shares, 10);

        const sold = after(
            addApple,
            (w) => W.requestOrder(w, order('o1', 'AAPL'), now),
            (w) => W.noteOrderCompleted(w, { orderId: 'o1', quantity: 10, priceCents: 19_100 }, now),
            (w) => W.requestOrder(w, order('o2', 'AAPL', 'sell'), now),
            (w) => W.noteOrderCompleted(w, { orderId: 'o2', quantity: 10, priceCents: 21_000 }, now),
        ).watchlist;
        assert.equal(W.stageOf(W.findCompany(sold, 'AAPL')!), 'sold');
    });
});

describe('reviewing', () => {
    it('a company is reviewed inside an open review, with the numbers and news copied onto the fact', () => {
        const { watchlist } = after(addApple, (w) => W.openReview(w, '2026-11-22', now));
        const news = [{ name: 'beats earnings', positive: true, impact: 'high' as const, date: '2026-11-20' }];
        assert.deepEqual(W.reviewCompany(watchlist, { ...review('aapl', 'buy'), news }, now), {
            ok: true,
            value: [{ type: 'CompanyReviewed', watchlistId: 'w', at: now.at, symbol: 'AAPL', priceCents: 19_000, pe: 28.5, news, moat: 'holds', decision: 'buy' }],
        });
    });

    it('refuses a review of a company that is not followed, and a second open review', () => {
        const { watchlist } = after(addApple, (w) => W.openReview(w, '2026-11-22', now));
        assert.equal(refused(W.reviewCompany(watchlist, review('MSFT', 'hold'), now)), 'MSFT is not on the watchlist');
        assert.match(refused(W.openReview(watchlist, '2026-11-23', now)), /still open/);
    });

    it('rule 3: a closed review never changes', () => {
        const { watchlist } = after(addApple, (w) => W.openReview(w, '2026-11-22', now), (w) => W.reviewCompany(w, review('AAPL', 'buy'), now), (w) => W.closeReview(w, now));
        assert.equal(refused(W.reviewCompany(watchlist, review('AAPL', 'sell'), now)), 'open a review first');
        assert.equal(refused(W.closeReview(watchlist, now)), 'there is no open review to close');
        assert.equal(watchlist.decisions.AAPL, 'buy', 'the decision stands');
    });

    it('refuses an impossible report date', () => {
        assert.equal(refused(W.openReview(W.emptyWatchlist('w'), '2026-02-30', now)), '2026-02-30 is not a date');
    });
});

describe('funding', () => {
    it('the money the bank sent becomes the budget', () => {
        const { watchlist } = after((w) => W.receiveMoneyForOrders(w, { amountCents: 150_000, receivedOn: '2026-11-20' }, now));
        assert.equal(watchlist.budgetCents, 150_000);
    });

    it('amounts are positive whole cents', () => {
        const w = W.emptyWatchlist('w');
        assert.equal(W.receiveMoneyForOrders(w, { amountCents: 0, receivedOn: '2026-11-20' }, now).ok, false);
        assert.equal(W.noteDeposit(w, 12.5, now).ok, false);
        assert.equal(W.noteWithdrawal(w, -5, now).ok, false);
        assert.equal(W.noteDividend(w, 'AAPL', 240, now).ok, true);
    });
});

describe('ordering: suggestions go through and are marked', () => {
    const reviewedToBuy = [addApple, (w: W.Watchlist) => W.openReview(w, '2026-11-22', now), (w: W.Watchlist) => W.reviewCompany(w, review('AAPL', 'buy'), now), (w: W.Watchlist) => W.closeReview(w, now)];

    it('an order the review decided, for a followed company, carries no marks', () => {
        const { watchlist } = after(...reviewedToBuy);
        const [event] = ok(W.requestOrder(watchlist, order('o1', 'aapl'), now));
        assert.equal(event.type, 'OrderRequested');
        assert.deepEqual([event.type === 'OrderRequested' && event.offList, event.type === 'OrderRequested' && event.offCycle], [false, false]);
    });

    it('an order off the list goes through, marked off-list and off-cycle', () => {
        const { watchlist } = after(...reviewedToBuy);
        const [event] = ok(W.requestOrder(watchlist, order('o1', 'NEWCO'), now));
        assert.deepEqual([event.type === 'OrderRequested' && event.offList, event.type === 'OrderRequested' && event.offCycle], [true, true]);
    });

    it('an order the review did not decide goes through, marked off-cycle', () => {
        const held = after(addApple, (w) => W.openReview(w, '2026-11-22', now), (w) => W.reviewCompany(w, review('AAPL', 'hold'), now)).watchlist;
        const [event] = ok(W.requestOrder(held, order('o1', 'AAPL'), now));
        assert.deepEqual([event.type === 'OrderRequested' && event.offList, event.type === 'OrderRequested' && event.offCycle], [false, true]);
    });

    it('rule 2: only an open order can be completed, expired or cancelled', () => {
        const { watchlist } = after(addApple, (w) => W.requestOrder(w, order('o1', 'AAPL'), now), (w) => W.noteOrderExpired(w, 'o1', now));
        assert.equal(refused(W.noteOrderCompleted(watchlist, { orderId: 'o1', quantity: 10, priceCents: 19_000 }, now)), 'order o1 is already expired');
        assert.equal(refused(W.cancelOrder(watchlist, 'o1', now)), 'order o1 is already expired');
        assert.equal(refused(W.noteOrderExpired(watchlist, 'nope', now)), 'there is no order nope');
    });

    it('an order can complete in part, but not for more than was asked', () => {
        const { watchlist } = after(addApple, (w) => W.requestOrder(w, order('o1', 'AAPL'), now));
        assert.equal(refused(W.noteOrderCompleted(watchlist, { orderId: 'o1', quantity: 11, priceCents: 19_000 }, now)), 'only 10 were asked for');
        const part = after(addApple, (w) => W.requestOrder(w, order('o1', 'AAPL'), now), (w) => W.noteOrderCompleted(w, { orderId: 'o1', quantity: 4, priceCents: 19_000 }, now)).watchlist;
        assert.equal(W.findCompany(part, 'AAPL')!.shares, 4);
        assert.equal(part.orders[0].status, 'completed');
    });

    it('a completed buy off the list is two facts: the company joins the list, then the order completes', () => {
        const { watchlist } = after((w) => W.requestOrder(w, order('o1', 'NEWCO'), now));
        const events = ok(W.noteOrderCompleted(watchlist, { orderId: 'o1', quantity: 10, priceCents: 5_000 }, now));
        assert.deepEqual(events.map((e) => e.type), ['CompanyFollowed', 'OrderCompleted']);

        const owned = after((w) => W.requestOrder(w, order('o1', 'NEWCO'), now), (w) => W.noteOrderCompleted(w, { orderId: 'o1', quantity: 10, priceCents: 5_000 }, now)).watchlist;
        assert.deepEqual([W.findCompany(owned, 'NEWCO')!.reason, W.stageOf(W.findCompany(owned, 'NEWCO')!)], ['bought off the list', 'owned']);
    });

    it('an order follows its company through a rename: the answer lands on the renamed company', () => {
        const asked = (w: W.Watchlist) => W.requestOrder(w, order('o1', 'AAPL'), now);
        const rename = (w: W.Watchlist) => W.noteTickerChange(w, { symbol: 'AAPL', newSymbol: 'APPL', newName: 'Apple Inc' }, now);

        const renamed = after(addApple, asked, rename).watchlist;
        assert.equal(renamed.orders[0].symbol, 'APPL', 'the open order belongs to the renamed company');

        const events = ok(W.noteOrderCompleted(renamed, { orderId: 'o1', quantity: 10, priceCents: 19_000 }, now));
        assert.deepEqual(events.map((e) => e.type), ['OrderCompleted'], 'the company is on the list: this is not a buy off the list');

        const { watchlist } = after(addApple, asked, rename, (w) => W.noteOrderCompleted(w, { orderId: 'o1', quantity: 10, priceCents: 19_000 }, now));
        assert.deepEqual(watchlist.companies.map((c) => [c.symbol, c.shares]), [['APPL', 10]]);
    });

    it('a rename takes the answered orders along too, and leaves the orders of other companies alone', () => {
        const { watchlist } = after(
            addApple,
            (w) => W.followCompany(w, { symbol: 'MSFT', name: 'Microsoft', reason: 'office and cloud' }, now),
            (w) => W.requestOrder(w, order('o1', 'AAPL'), now),
            (w) => W.noteOrderExpired(w, 'o1', now),
            (w) => W.requestOrder(w, order('o2', 'MSFT'), now),
            (w) => W.noteTickerChange(w, { symbol: 'AAPL', newSymbol: 'APPL', newName: 'Apple Inc' }, now),
        );
        assert.deepEqual(watchlist.orders.map((o) => [o.orderId, o.symbol, o.status]), [['o1', 'APPL', 'expired'], ['o2', 'MSFT', 'open']]);
    });

    it('the same order id cannot be used twice', () => {
        const { watchlist } = after(addApple, (w) => W.requestOrder(w, order('o1', 'AAPL'), now));
        assert.equal(refused(W.requestOrder(watchlist, order('o1', 'AAPL'), now)), 'order o1 already exists');
    });

    it('open buys add up next to the budget; nothing blocks on it', () => {
        const { watchlist } = after(addApple, (w) => W.requestOrder(w, order('o1', 'AAPL'), now), (w) => W.requestOrder(w, order('o2', 'AAPL', 'buy', 5), now), (w) => W.cancelOrder(w, 'o2', now));
        assert.equal(W.plannedBuyCents(watchlist), 10 * 19_500);
    });
});

describe("checking: the broker's numbers win", () => {
    it("a split changes my shares with no order, to the broker's count", () => {
        const { watchlist } = after(
            addApple,
            (w) => W.requestOrder(w, order('o1', 'AAPL'), now),
            (w) => W.noteOrderCompleted(w, { orderId: 'o1', quantity: 10, priceCents: 19_000 }, now),
            (w) => W.noteSplit(w, { symbol: 'AAPL', ratio: '4:1', brokerShares: 40 }, now),
        );
        assert.equal(W.findCompany(watchlist, 'AAPL')!.shares, 40);
    });

    it("an explained difference adopts the broker's count, and needs its reason", () => {
        const { watchlist } = after(addApple);
        assert.equal(refused(W.explainDifference(watchlist, { symbol: 'AAPL', reason: ' ', brokerShares: 3 }, now)), 'a difference needs its reason');
        const fixed = after(addApple, (w) => W.explainDifference(w, { symbol: 'AAPL', reason: 'bought before I kept this list', brokerShares: 3 }, now)).watchlist;
        assert.deepEqual([W.findCompany(fixed, 'AAPL')!.shares, W.stageOf(W.findCompany(fixed, 'AAPL')!)], [3, 'owned']);
    });

    it('refuses a split for a company that is not followed', () => {
        assert.equal(refused(W.noteSplit(W.emptyWatchlist('w'), { symbol: 'AAPL', ratio: '4:1', brokerShares: 40 }, now)), 'AAPL is not on the watchlist');
    });
});

describe('folding', () => {
    it('takes only events, and the id comes from them', () => {
        assert.equal(W.foldWatchlist([]).ok, false);
        const folded = ok(W.foldWatchlist([{ seq: 1, type: 'CompanyFollowed', watchlistId: 'mine', at: now.at, symbol: 'AAPL', name: 'Apple', reason: 'r' }]));
        assert.equal(folded.id, 'mine');
    });
});
