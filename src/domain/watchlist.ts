// The Watchlist aggregate: every company I own or consider, and everything I do about them.
// Pure: no clock, no ids minted, no I/O, no promises.
//
// Aggregate rules (the ones that define it):
//   1. a company is listed once
//   2. an order is completed, expired or cancelled only if it was requested and is still open
//   3. a closed review never changes
// Everything else is a suggestion: it goes through, and is marked.

import { z } from 'zod';
import { NewsItem, NewsItemSchema } from './news';
import { Result, Stored } from './result';
import { isDate, Now } from './time';

// ---- events: past-tense facts -------------------------------------------------------------------

const Base = z.object({ watchlistId: z.string(), at: z.string() });
const cents = z.number().int().positive();
const count = z.number().int().positive();
const SideSchema = z.enum(['buy', 'sell']);
const MoatSchema = z.enum(['holds', 'in doubt']);
const DecisionSchema = z.enum(['buy', 'sell', 'hold']);

export const WatchlistEventSchema = z.discriminatedUnion('type', [
    // following
    Base.extend({ type: z.literal('CompanyFollowed'), symbol: z.string(), name: z.string(), reason: z.string() }),
    Base.extend({ type: z.literal('TickerChanged'), symbol: z.string(), newSymbol: z.string(), newName: z.string() }),       // the company changed
    Base.extend({ type: z.literal('SymbolCorrected'), symbol: z.string(), rightSymbol: z.string(), rightName: z.string() }), // I had typed it wrong
    Base.extend({ type: z.literal('CompanyDropped'), symbol: z.string(), reason: z.string() }),
    // reviewing
    Base.extend({ type: z.literal('ReviewOpened'), reportDate: z.string() }),
    Base.extend({
        type: z.literal('CompanyReviewed'), symbol: z.string(), priceCents: cents, pe: z.number().nullable(),
        news: z.array(NewsItemSchema), moat: MoatSchema, decision: DecisionSchema,
    }),
    Base.extend({ type: z.literal('ReviewClosed') }),
    // funding
    Base.extend({ type: z.literal('MoneyForOrdersReceived'), amountCents: cents, receivedOn: z.string() }),
    Base.extend({ type: z.literal('DepositSeen'), amountCents: cents }),
    Base.extend({ type: z.literal('WithdrawalSeen'), amountCents: cents }),
    Base.extend({ type: z.literal('DividendNoted'), symbol: z.string(), amountCents: cents }),
    // ordering
    Base.extend({
        type: z.literal('OrderRequested'), orderId: z.string(), symbol: z.string(), side: SideSchema, quantity: count,
        limitCents: cents, priceSeenCents: cents, offList: z.boolean(), offCycle: z.boolean(),
    }),
    Base.extend({ type: z.literal('OrderCompleted'), orderId: z.string(), quantity: count, priceCents: cents }),
    Base.extend({ type: z.literal('OrderExpired'), orderId: z.string() }),
    Base.extend({ type: z.literal('OrderCancelled'), orderId: z.string() }),
    // checking
    Base.extend({ type: z.literal('SplitNoted'), symbol: z.string(), ratio: z.string(), brokerShares: z.number().int().nonnegative() }),
    Base.extend({ type: z.literal('DifferenceExplained'), symbol: z.string(), reason: z.string(), brokerShares: z.number().int().nonnegative() }),
]);

export type WatchlistEvent = z.infer<typeof WatchlistEventSchema>;

// Three facts were given names that say what I meant, on 2026-11-30. Facts recorded before that day
// stay as they were stored, under the older name; they are read under today's.
const OLDER_NAMES: Record<string, WatchlistEvent['type']> = {
    CompanyAdded: 'CompanyFollowed',
    CompanyRenamed: 'TickerChanged',
    BudgetSet: 'MoneyForOrdersReceived',
};

function underTodaysName(recorded: unknown): unknown {
    if (typeof recorded !== 'object' || recorded === null || !('type' in recorded) || typeof recorded.type !== 'string') return recorded;
    const today = OLDER_NAMES[recorded.type];
    return today ? { ...recorded, type: today } : recorded;
}

// What a store may hold: today's facts, and older ones under the name they were recorded with.
// A store reads with this schema; everything inside the program uses WatchlistEventSchema's names.
export const RecordedWatchlistEventSchema = z.preprocess(underTodaysName, WatchlistEventSchema);

export type Side = z.infer<typeof SideSchema>;
export type Moat = z.infer<typeof MoatSchema>;
export type Decision = z.infer<typeof DecisionSchema>;

// ---- the aggregate --------------------------------------------------------------------------------

export interface Company {
    symbol: string;
    name: string;
    reason: string;
    shares: number;        // as I believe it: completed orders, replaced by the broker's count when it differs
    everOwned: boolean;
}

export type OrderStatus = 'open' | 'completed' | 'expired' | 'cancelled';

export interface Order {
    orderId: string;
    symbol: string;
    side: Side;
    quantity: number;
    limitCents: number;
    priceSeenCents: number;
    offList: boolean;      // the company was not on the watchlist when I asked
    offCycle: boolean;     // the latest review did not decide this
    status: OrderStatus;
    completedQuantity: number;
}

export interface Watchlist {
    id: string;
    companies: Company[];
    orders: Order[];
    review: { reportDate: string } | undefined;   // the open review, if there is one
    decisions: Record<string, Decision>;          // what the latest review decided, per company
    budgetCents: number;                          // the money the bank sent for orders
}

export function emptyWatchlist(id: string): Watchlist {
    return { id, companies: [], orders: [], review: undefined, decisions: {}, budgetCents: 0 };
}

// Left fold: events in, aggregate out. The id comes from the events.
export function foldWatchlist(events: Stored<WatchlistEvent>[]): Result<Watchlist> {
    const first = events[0];
    if (!first) return { ok: false, error: 'no events' };
    let watchlist = emptyWatchlist(first.watchlistId);
    for (const event of events) watchlist = apply(watchlist, event);
    return { ok: true, value: watchlist };
}

function apply(w: Watchlist, event: WatchlistEvent): Watchlist {
    switch (event.type) {
        case 'CompanyFollowed':
            return { ...w, companies: [...w.companies, { symbol: event.symbol, name: event.name, reason: event.reason, shares: 0, everOwned: false }] };
        case 'TickerChanged':
            return sameCompany(w, event.symbol, event.newSymbol, event.newName);
        case 'SymbolCorrected':
            return sameCompany(w, event.symbol, event.rightSymbol, event.rightName);
        case 'CompanyDropped':
            return { ...w, companies: w.companies.filter((c) => c.symbol !== event.symbol) };
        case 'ReviewOpened':
            return { ...w, review: { reportDate: event.reportDate }, decisions: {} };
        case 'CompanyReviewed':
            return { ...w, decisions: { ...w.decisions, [event.symbol]: event.decision } };
        case 'ReviewClosed':
            return { ...w, review: undefined };
        case 'MoneyForOrdersReceived':
            return { ...w, budgetCents: event.amountCents };
        case 'DepositSeen':
        case 'WithdrawalSeen':
        case 'DividendNoted':
            return w;   // facts for the views; no rule depends on them
        case 'OrderRequested':
            return {
                ...w,
                orders: [...w.orders, {
                    orderId: event.orderId, symbol: event.symbol, side: event.side, quantity: event.quantity, limitCents: event.limitCents,
                    priceSeenCents: event.priceSeenCents, offList: event.offList, offCycle: event.offCycle, status: 'open', completedQuantity: 0,
                }],
            };
        case 'OrderCompleted': {
            const order = w.orders.find((o) => o.orderId === event.orderId);
            if (!order) return w;
            const change = order.side === 'buy' ? event.quantity : -event.quantity;
            return {
                ...w,
                orders: w.orders.map((o) => (o.orderId === event.orderId ? { ...o, status: 'completed', completedQuantity: event.quantity } : o)),
                companies: w.companies.map((c) => (c.symbol === order.symbol ? withShares(c, c.shares + change) : c)),
            };
        }
        case 'OrderExpired':
            return { ...w, orders: w.orders.map((o) => (o.orderId === event.orderId ? { ...o, status: 'expired' } : o)) };
        case 'OrderCancelled':
            return { ...w, orders: w.orders.map((o) => (o.orderId === event.orderId ? { ...o, status: 'cancelled' } : o)) };
        case 'SplitNoted':
        case 'DifferenceExplained':
            // the broker's numbers win over mine
            return { ...w, companies: w.companies.map((c) => (c.symbol === event.symbol ? withShares(c, event.brokerShares) : c)) };
    }
}

// Whether the company changed its ticker or I had typed it wrong, it is the same entry on the list.
// Everything known under the old symbol goes with it: what the latest review decided, and its orders,
// open or answered.
function sameCompany(w: Watchlist, symbol: string, toSymbol: string, toName: string): Watchlist {
    const { [symbol]: decided, ...others } = w.decisions;
    return {
        ...w,
        companies: w.companies.map((c) => (c.symbol === symbol ? { ...c, symbol: toSymbol, name: toName } : c)),
        decisions: decided === undefined ? others : { ...others, [toSymbol]: decided },
        orders: w.orders.map((o) => (o.symbol === symbol ? { ...o, symbol: toSymbol } : o)),
    };
}

function withShares(company: Company, shares: number): Company {
    const held = Math.max(0, shares);
    return { ...company, shares: held, everOwned: company.everOwned || held > 0 };
}

// ---- derived values: worked out, never stored ------------------------------------------------------

export type Stage = 'considered' | 'owned' | 'sold';

// A company's stage follows from its shares; no event records it.
export function stageOf(company: Company): Stage {
    if (company.shares > 0) return 'owned';
    return company.everOwned ? 'sold' : 'considered';
}

export function findCompany(watchlist: Watchlist, symbol: string): Company | undefined {
    const wanted = normalise(symbol);
    return watchlist.companies.find((c) => c.symbol === wanted);
}

// What the open buy orders would cost at their limits. Shown next to the budget; nothing blocks on it.
export function plannedBuyCents(watchlist: Watchlist): number {
    let total = 0;
    for (const order of watchlist.orders) if (order.status === 'open' && order.side === 'buy') total += order.quantity * order.limitCents;
    return total;
}

// ---- domain functions: (watchlist, input, now) -> the events that happened --------------------------

type Happened = Result<WatchlistEvent[]>;
const refuse = (error: string): Happened => ({ ok: false, error });
const normalise = (symbol: string): string => symbol.trim().toUpperCase();
const isPositiveInt = (n: number): boolean => Number.isSafeInteger(n) && n > 0;

// -- following --

export interface CompanyToFollow {
    symbol: string;
    name: string;
    reason: string;   // why I like it: the moat, in a sentence
}

export function followCompany(watchlist: Watchlist, toFollow: CompanyToFollow, now: Now): Happened {
    const symbol = normalise(toFollow.symbol);
    const name = toFollow.name.trim();
    const reason = toFollow.reason.trim();
    if (!symbol) return refuse('a company needs a symbol');
    if (!name) return refuse('a company needs a name');
    if (!reason) return refuse('say why you follow it: the reason is part of the fact');
    if (findCompany(watchlist, symbol)) return refuse(`${symbol} is already on the watchlist`);   // rule 1
    return { ok: true, value: [{ type: 'CompanyFollowed', watchlistId: watchlist.id, at: now.at, symbol, name, reason }] };
}

// One form, two intentions. The company itself changed its symbol or its name, and what was written
// before stays true for its time; or I typed it wrong, and it was never called that.

export interface TickerChange {
    symbol: string;
    newSymbol: string;
    newName: string;
}

export function noteTickerChange(watchlist: Watchlist, change: TickerChange, now: Now): Happened {
    const symbol = normalise(change.symbol);
    const newSymbol = normalise(change.newSymbol);
    const newName = change.newName.trim();
    const company = findCompany(watchlist, symbol);
    if (!company) return refuse(`${symbol} is not on the watchlist`);
    if (!newSymbol || !newName) return refuse('the new symbol and the new name are both needed');
    if (newSymbol !== symbol && findCompany(watchlist, newSymbol)) return refuse(`${newSymbol} is already on the watchlist`);   // rule 1
    if (newSymbol === symbol && newName === company.name) return refuse('nothing changed: the symbol and the name are the same');
    return { ok: true, value: [{ type: 'TickerChanged', watchlistId: watchlist.id, at: now.at, symbol, newSymbol, newName }] };
}

export interface Correction {
    symbol: string;        // as I typed it
    rightSymbol: string;   // as it should have been
    rightName: string;
}

export function correctSymbol(watchlist: Watchlist, correction: Correction, now: Now): Happened {
    const symbol = normalise(correction.symbol);
    const rightSymbol = normalise(correction.rightSymbol);
    const rightName = correction.rightName.trim();
    const company = findCompany(watchlist, symbol);
    if (!company) return refuse(`${symbol} is not on the watchlist`);
    if (!rightSymbol || !rightName) return refuse('the right symbol and the right name are both needed');
    if (rightSymbol !== symbol && findCompany(watchlist, rightSymbol)) return refuse(`${rightSymbol} is already on the watchlist`);   // rule 1
    if (rightSymbol === symbol && rightName === company.name) return refuse('there is nothing to correct');
    return { ok: true, value: [{ type: 'SymbolCorrected', watchlistId: watchlist.id, at: now.at, symbol, rightSymbol, rightName }] };
}

export function stopFollowing(watchlist: Watchlist, symbol: string, reason: string, now: Now): Happened {
    const wanted = normalise(symbol);
    if (!findCompany(watchlist, wanted)) return refuse(`${wanted} is not on the watchlist`);
    if (!reason.trim()) return refuse('say why you stopped following it');
    return { ok: true, value: [{ type: 'CompanyDropped', watchlistId: watchlist.id, at: now.at, symbol: wanted, reason: reason.trim() }] };
}

// -- reviewing --

export function openReview(watchlist: Watchlist, reportDate: string, now: Now): Happened {
    if (watchlist.review) return refuse(`the review of ${watchlist.review.reportDate} is still open; close it first`);
    if (!isDate(reportDate)) return refuse(`${reportDate} is not a date`);
    return { ok: true, value: [{ type: 'ReviewOpened', watchlistId: watchlist.id, at: now.at, reportDate }] };
}

// What I learned about a company and what I concluded. The numbers and the news were fetched before;
// they are copied onto the fact, so a later change outside does not change what I saw.
export interface CompanyReview {
    symbol: string;
    priceCents: number;
    pe: number | null;
    news: NewsItem[];
    moat: Moat;
    decision: Decision;
}

export function reviewCompany(watchlist: Watchlist, review: CompanyReview, now: Now): Happened {
    const symbol = normalise(review.symbol);
    if (!watchlist.review) return refuse('open a review first');   // rule 3: facts only go into an open review
    if (!findCompany(watchlist, symbol)) return refuse(`${symbol} is not on the watchlist`);
    if (!isPositiveInt(review.priceCents)) return refuse('the price must be a positive whole number of cents');
    return {
        ok: true,
        value: [{
            type: 'CompanyReviewed', watchlistId: watchlist.id, at: now.at, symbol,
            priceCents: review.priceCents, pe: review.pe, news: review.news, moat: review.moat, decision: review.decision,
        }],
    };
}

export function closeReview(watchlist: Watchlist, now: Now): Happened {
    if (!watchlist.review) return refuse('there is no open review to close');
    return { ok: true, value: [{ type: 'ReviewClosed', watchlistId: watchlist.id, at: now.at }] };
}

// -- funding --

// Money the bank sent me to spend on orders.
export interface MoneyForOrders {
    amountCents: number;
    receivedOn: string;
}

export function receiveMoneyForOrders(watchlist: Watchlist, money: MoneyForOrders, now: Now): Happened {
    if (!isPositiveInt(money.amountCents)) return refuse('the budget must be a positive whole number of cents');
    if (!isDate(money.receivedOn)) return refuse(`${money.receivedOn} is not a date`);
    return { ok: true, value: [{ type: 'MoneyForOrdersReceived', watchlistId: watchlist.id, at: now.at, amountCents: money.amountCents, receivedOn: money.receivedOn }] };
}

export function noteDeposit(watchlist: Watchlist, amountCents: number, now: Now): Happened {
    if (!isPositiveInt(amountCents)) return refuse('the amount must be a positive whole number of cents');
    return { ok: true, value: [{ type: 'DepositSeen', watchlistId: watchlist.id, at: now.at, amountCents }] };
}

export function noteWithdrawal(watchlist: Watchlist, amountCents: number, now: Now): Happened {
    if (!isPositiveInt(amountCents)) return refuse('the amount must be a positive whole number of cents');
    return { ok: true, value: [{ type: 'WithdrawalSeen', watchlistId: watchlist.id, at: now.at, amountCents }] };
}

export function noteDividend(watchlist: Watchlist, symbol: string, amountCents: number, now: Now): Happened {
    const wanted = normalise(symbol);
    if (!wanted) return refuse('a dividend needs the company it came from');
    if (!isPositiveInt(amountCents)) return refuse('the amount must be a positive whole number of cents');
    return { ok: true, value: [{ type: 'DividendNoted', watchlistId: watchlist.id, at: now.at, symbol: wanted, amountCents }] };
}

// -- ordering --

export interface OrderRequest {
    orderId: string;          // minted by the app layer
    symbol: string;
    side: Side;
    quantity: number;
    limitCents: number;
    priceSeenCents: number;   // the price I saw when I asked, copied onto the fact
}

// Buying off the list or between reviews is allowed. The order is marked, so the next review shows it.
export function requestOrder(watchlist: Watchlist, request: OrderRequest, now: Now): Happened {
    const symbol = normalise(request.symbol);
    if (!request.orderId) return refuse('an order needs an id');
    if (watchlist.orders.some((o) => o.orderId === request.orderId)) return refuse(`order ${request.orderId} already exists`);
    if (!symbol) return refuse('an order needs a symbol');
    if (!isPositiveInt(request.quantity)) return refuse('the quantity must be a positive whole number');
    if (!isPositiveInt(request.limitCents)) return refuse('the limit must be a positive whole number of cents');
    if (!isPositiveInt(request.priceSeenCents)) return refuse('the price seen must be a positive whole number of cents');
    return {
        ok: true,
        value: [{
            type: 'OrderRequested', watchlistId: watchlist.id, at: now.at, orderId: request.orderId, symbol, side: request.side,
            quantity: request.quantity, limitCents: request.limitCents, priceSeenCents: request.priceSeenCents,
            offList: findCompany(watchlist, symbol) === undefined,
            offCycle: watchlist.decisions[symbol] !== request.side,
        }],
    };
}

function openOrder(watchlist: Watchlist, orderId: string): Result<Order> {
    const order = watchlist.orders.find((o) => o.orderId === orderId);
    if (!order) return { ok: false, error: `there is no order ${orderId}` };
    if (order.status !== 'open') return { ok: false, error: `order ${orderId} is already ${order.status}` };   // rule 2
    return { ok: true, value: order };
}

export interface Completion {
    orderId: string;
    quantity: number;     // may be less than was asked: completed in part
    priceCents: number;
}

// Two facts can come from one decision: a buy off the list also puts the company on the list.
export function noteOrderCompleted(watchlist: Watchlist, completion: Completion, now: Now): Happened {
    const order = openOrder(watchlist, completion.orderId);
    if (!order.ok) return order;
    if (!isPositiveInt(completion.quantity)) return refuse('the completed quantity must be a positive whole number');
    if (completion.quantity > order.value.quantity) return refuse(`only ${order.value.quantity} were asked for`);
    if (!isPositiveInt(completion.priceCents)) return refuse('the price must be a positive whole number of cents');

    const completed: WatchlistEvent = {
        type: 'OrderCompleted', watchlistId: watchlist.id, at: now.at, orderId: completion.orderId, quantity: completion.quantity, priceCents: completion.priceCents,
    };
    const { symbol, side } = order.value;
    if (side === 'buy' && !findCompany(watchlist, symbol)) {
        const added: WatchlistEvent = { type: 'CompanyFollowed', watchlistId: watchlist.id, at: now.at, symbol, name: symbol, reason: 'bought off the list' };
        return { ok: true, value: [added, completed] };
    }
    return { ok: true, value: [completed] };
}

export function noteOrderExpired(watchlist: Watchlist, orderId: string, now: Now): Happened {
    const order = openOrder(watchlist, orderId);
    if (!order.ok) return order;
    return { ok: true, value: [{ type: 'OrderExpired', watchlistId: watchlist.id, at: now.at, orderId }] };
}

export function cancelOrder(watchlist: Watchlist, orderId: string, now: Now): Happened {
    const order = openOrder(watchlist, orderId);
    if (!order.ok) return order;
    return { ok: true, value: [{ type: 'OrderCancelled', watchlistId: watchlist.id, at: now.at, orderId }] };
}

// -- checking --

export interface Split {
    symbol: string;
    ratio: string;          // as the broker states it, for example 4:1
    brokerShares: number;   // the broker's count after the split
}

export function noteSplit(watchlist: Watchlist, split: Split, now: Now): Happened {
    const symbol = normalise(split.symbol);
    if (!findCompany(watchlist, symbol)) return refuse(`${symbol} is not on the watchlist`);
    if (!split.ratio.trim()) return refuse('a split needs its ratio, for example 4:1');
    if (!Number.isSafeInteger(split.brokerShares) || split.brokerShares < 0) return refuse("the broker's count must be a whole number, zero or more");
    return { ok: true, value: [{ type: 'SplitNoted', watchlistId: watchlist.id, at: now.at, symbol, ratio: split.ratio.trim(), brokerShares: split.brokerShares }] };
}

export interface Difference {
    symbol: string;
    reason: string;
    brokerShares: number;
}

export function explainDifference(watchlist: Watchlist, difference: Difference, now: Now): Happened {
    const symbol = normalise(difference.symbol);
    if (!findCompany(watchlist, symbol)) return refuse(`${symbol} is not on the watchlist`);
    if (!difference.reason.trim()) return refuse('a difference needs its reason');
    if (!Number.isSafeInteger(difference.brokerShares) || difference.brokerShares < 0) return refuse("the broker's count must be a whole number, zero or more");
    return {
        ok: true,
        value: [{ type: 'DifferenceExplained', watchlistId: watchlist.id, at: now.at, symbol, reason: difference.reason.trim(), brokerShares: difference.brokerShares }],
    };
}
