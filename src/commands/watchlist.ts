// commands (app layer): load -> domain function -> append at the version that was read.
// Feeds the deps, works only through interfaces, holds no business rules. Async stops here:
// anything from outside is fetched first, then handed to a pure function.

import { BankAccount } from '../domain/bankAccount';
import { Broker, Position } from '../domain/broker';
import { CONFLICT, EventStore } from '../domain/eventStore';
import { Market } from '../domain/market';
import { NewsItem } from '../domain/news';
import { NewsStructurer } from '../domain/newsStructurer';
import { Result } from '../domain/result';
import { Now } from '../domain/time';
import * as W from '../domain/watchlist';
import { compareWithBroker, ShareDifference } from '../projections/differences';

export interface Deps {
    store: EventStore<W.WatchlistEvent>;
    market: Market;
    news: NewsStructurer;
    broker: Broker;
    bank: BankAccount;
    newId: () => string;
    now: () => Now;
}

// One aggregate, one stream. The id is fixed: there is one watchlist, and it is mine.
export const STREAM = 'watchlist';
const WATCHLIST_ID = 'watchlist';

interface AsOf {
    state: W.Watchlist;
    version: number;   // the seq of the last event it was folded from
}

// A watchlist nobody has touched has no events yet: it is empty, not missing.
export function loadWatchlist(deps: Deps): Result<AsOf> {
    const events = deps.store.read(STREAM);
    const last = events[events.length - 1];
    if (!last) return { ok: true, value: { state: W.emptyWatchlist(WATCHLIST_ID), version: 0 } };
    const folded = W.foldWatchlist(events);
    if (!folded.ok) return folded;
    return { ok: true, value: { state: folded.value, version: last.seq } };
}

type Verb = (watchlist: W.Watchlist, now: Now) => Result<W.WatchlistEvent[]>;

// The shape of every command. A write based on an old read is refused instead of silently overwriting.
function onWatchlist(deps: Deps, verb: Verb): Result<void> {
    const loaded = loadWatchlist(deps);
    if (!loaded.ok) return loaded;
    const happened = verb(loaded.value.state, deps.now());
    if (!happened.ok) return happened;
    const appended = deps.store.append(STREAM, loaded.value.version, happened.value);
    if (!appended.ok && appended.error === CONFLICT) return { ok: false, error: 'the watchlist changed in another window; reload and try again' };
    return appended;
}

// ---- following ------------------------------------------------------------------------------------

export function followCompany(deps: Deps, toFollow: W.CompanyToFollow): Result<void> {
    return onWatchlist(deps, (w, now) => W.followCompany(w, toFollow, now));
}

export function noteTickerChange(deps: Deps, change: W.TickerChange): Result<void> {
    return onWatchlist(deps, (w, now) => W.noteTickerChange(w, change, now));
}

export function correctSymbol(deps: Deps, correction: W.Correction): Result<void> {
    return onWatchlist(deps, (w, now) => W.correctSymbol(w, correction, now));
}

export function stopFollowing(deps: Deps, symbol: string, reason: string): Result<void> {
    return onWatchlist(deps, (w, now) => W.stopFollowing(w, symbol, reason, now));
}

// ---- reviewing ------------------------------------------------------------------------------------

export function openReview(deps: Deps): Result<void> {
    return onWatchlist(deps, (w, now) => W.openReview(w, now.today, now));
}

export interface MyConclusion {
    symbol: string;
    moat: W.Moat;
    decision: W.Decision;
}

// What the market says about a company right now: its numbers, and its news given structure.
export interface Look {
    priceCents: number;
    pe: number | null;
    news: NewsItem[];
}

// A read, not a command: nothing is recorded. It is what I look at before I conclude anything.
export async function lookAt(deps: Deps, symbol: string): Promise<Result<Look>> {
    const quote = await deps.market.quote(symbol);
    if (!quote.ok) return quote;
    const raw = await deps.market.rawNews(symbol);
    if (!raw.ok) return raw;
    const news = await deps.news.structure(symbol, raw.value);
    if (!news.ok) return news;
    return { ok: true, value: { priceCents: quote.value.priceCents, pe: quote.value.pe, news: news.value } };
}

// Fetch the numbers and the news (slow, unreliable), then let the watchlist decide.
// The look is taken again here: what goes on the fact is what the market said when I concluded.
export async function reviewCompany(deps: Deps, conclusion: MyConclusion): Promise<Result<void>> {
    const look = await lookAt(deps, conclusion.symbol);
    if (!look.ok) return look;
    const review: W.CompanyReview = { ...conclusion, ...look.value };
    return onWatchlist(deps, (w, now) => W.reviewCompany(w, review, now));
}

export function closeReview(deps: Deps): Result<void> {
    return onWatchlist(deps, (w, now) => W.closeReview(w, now));
}

// ---- funding --------------------------------------------------------------------------------------

// The bank sends me money to spend on orders; that amount becomes the budget.
export async function receiveMoneyForOrders(deps: Deps): Promise<Result<void>> {
    const money = await deps.bank.moneyForOrders();
    if (!money.ok) return money;
    return onWatchlist(deps, (w, now) => W.receiveMoneyForOrders(w, money.value, now));
}

export function noteDeposit(deps: Deps, amountCents: number): Result<void> {
    return onWatchlist(deps, (w, now) => W.noteDeposit(w, amountCents, now));
}

export function noteWithdrawal(deps: Deps, amountCents: number): Result<void> {
    return onWatchlist(deps, (w, now) => W.noteWithdrawal(w, amountCents, now));
}

export function noteDividend(deps: Deps, symbol: string, amountCents: number): Result<void> {
    return onWatchlist(deps, (w, now) => W.noteDividend(w, symbol, amountCents, now));
}

// ---- ordering -------------------------------------------------------------------------------------
// This records what I asked the broker for and what came back. It never places an order itself.

export interface OrderToRequest {
    symbol: string;
    side: W.Side;
    quantity: number;
    limitCents: number;
}

export async function requestOrder(deps: Deps, toRequest: OrderToRequest): Promise<Result<{ orderId: string }>> {
    const quote = await deps.market.quote(toRequest.symbol);
    if (!quote.ok) return quote;
    const orderId = deps.newId();
    const request: W.OrderRequest = { ...toRequest, orderId, priceSeenCents: quote.value.priceCents };
    const requested = onWatchlist(deps, (w, now) => W.requestOrder(w, request, now));
    if (!requested.ok) return requested;
    return { ok: true, value: { orderId } };
}

export function noteOrderCompleted(deps: Deps, completion: W.Completion): Result<void> {
    return onWatchlist(deps, (w, now) => W.noteOrderCompleted(w, completion, now));
}

export function noteOrderExpired(deps: Deps, orderId: string): Result<void> {
    return onWatchlist(deps, (w, now) => W.noteOrderExpired(w, orderId, now));
}

export function cancelOrder(deps: Deps, orderId: string): Result<void> {
    return onWatchlist(deps, (w, now) => W.cancelOrder(w, orderId, now));
}

// ---- checking -------------------------------------------------------------------------------------

async function brokerShares(deps: Deps, symbol: string): Promise<Result<number>> {
    const holdings = await deps.broker.holdings();
    if (!holdings.ok) return holdings;
    const wanted = symbol.trim().toUpperCase();
    return { ok: true, value: holdings.value.positions.find((p) => p.symbol.toUpperCase() === wanted)?.shares ?? 0 };
}

// A split changes my share count with no order. The broker's count is fetched and adopted.
export async function noteSplit(deps: Deps, symbol: string, ratio: string): Promise<Result<void>> {
    const shares = await brokerShares(deps, symbol);
    if (!shares.ok) return shares;
    return onWatchlist(deps, (w, now) => W.noteSplit(w, { symbol, ratio, brokerShares: shares.value }, now));
}

export async function explainDifference(deps: Deps, symbol: string, reason: string): Promise<Result<void>> {
    const shares = await brokerShares(deps, symbol);
    if (!shares.ok) return shares;
    return onWatchlist(deps, (w, now) => W.explainDifference(w, { symbol, reason, brokerShares: shares.value }, now));
}

// What the broker says right now, next to where my record disagrees with it.
export interface BrokerCheck {
    cashCents: number;
    positions: Position[];
    differences: ShareDifference[];
}

// A read, not a command.
export async function checkAgainstBroker(deps: Deps): Promise<Result<BrokerCheck>> {
    const loaded = loadWatchlist(deps);
    if (!loaded.ok) return loaded;
    const holdings = await deps.broker.holdings();
    if (!holdings.ok) return holdings;
    return {
        ok: true,
        value: { cashCents: holdings.value.cashCents, positions: holdings.value.positions, differences: compareWithBroker(loaded.value.state, holdings.value) },
    };
}
