// read side: what the screen shows. Pure: events in, view out.
// It folds the same events as the aggregate, and adds what only a reader needs: the history of
// reviews, when each order was asked for and answered, and the money facts as a ledger.

import { NewsItem } from '../domain/news';
import { Result, Stored } from '../domain/result';
import { Decision, emptyWatchlist, foldWatchlist, Moat, Order, plannedBuyCents, Stage, stageOf, WatchlistEvent } from '../domain/watchlist';

// What one review said about one company.
export interface ReviewLine {
    symbol: string;         // as the company was called at the time; a symbol I typed wrong is put right
    reportDate: string;     // the review it belongs to
    at: string;
    priceCents: number;
    pe: number | null;
    news: NewsItem[];
    moat: Moat;
    decision: Decision;
}

export interface CompanyRow {
    symbol: string;
    name: string;
    reason: string;
    stage: Stage;
    shares: number;
    since: string;                         // when I started following it
    decision: Decision | undefined;        // what the latest review decided; an order on another side is marked "between reviews"
    lastReview: ReviewLine | undefined;
    reviews: ReviewLine[];                 // one line per review, oldest first, following the company through renames
    dividendsCents: number;
}

// One review, from opening to closing. Reviewing a company again replaces its line: the later one counts.
export interface ReviewRecord {
    reportDate: string;
    openedAt: string;
    closedAt: string | undefined;          // undefined: still open
    lines: ReviewLine[];
}

export interface OrderRow extends Order {
    requestedAt: string;
    closedAt: string | undefined;          // when it was completed, expired or cancelled
    completedPriceCents: number | undefined;
}

export type FundingKind = 'budget' | 'deposit' | 'withdrawal' | 'dividend';

export interface FundingLine {
    seq: number;
    at: string;
    kind: FundingKind;
    amountCents: number;
    symbol: string | undefined;            // dividends only
    receivedOn: string | undefined;        // budgets only: the day the bank sent the money
}

export interface WatchlistView {
    companies: CompanyRow[];
    openReview: { reportDate: string; reviewed: string[] } | undefined;
    reviews: ReviewRecord[];               // oldest first; the last one may still be open
    orders: OrderRow[];
    funding: FundingLine[];
    budgetCents: number;
    budgetReceivedOn: string | undefined;
    plannedBuyCents: number;
    overBudgetCents: number;               // a suggestion, not a rule: shown, never refused
    eventCount: number;
}

export function watchlistView(events: Stored<WatchlistEvent>[]): Result<WatchlistView> {
    const folded = events.length ? foldWatchlist(events) : { ok: true as const, value: emptyWatchlist('watchlist') };
    if (!folded.ok) return folded;
    const watchlist = folded.value;

    const history = new Map<string, { review: ReviewRecord; line: ReviewLine }[]>();   // per company, under its current symbol
    const since = new Map<string, string>();
    const dividends = new Map<string, number>();
    const reviews: ReviewRecord[] = [];
    const orderFacts = new Map<string, { requestedAt: string; closedAt: string | undefined; completedPriceCents: number | undefined }>();
    const funding: FundingLine[] = [];
    let budgetReceivedOn: string | undefined;

    for (const event of events) {
        const current = reviews[reviews.length - 1];
        switch (event.type) {
            case 'CompanyFollowed':
                since.set(event.symbol, event.at);
                break;
            case 'TickerChanged':
                move(history, event.symbol, event.newSymbol);
                move(since, event.symbol, event.newSymbol);
                move(dividends, event.symbol, event.newSymbol);
                // the open review follows the new name; a closed one keeps the name it was written with
                if (current && !current.closedAt) current.lines = current.lines.map((l) => (l.symbol === event.symbol ? { ...l, symbol: event.newSymbol } : l));
                break;
            case 'SymbolCorrected': {
                // the company was never called the wrong symbol, so it is put right everywhere it was written
                const right = <T extends { symbol: string | undefined }>(line: T): T => (line.symbol === event.symbol ? { ...line, symbol: event.rightSymbol } : line);
                history.set(event.symbol, (history.get(event.symbol) ?? []).map((h) => ({ review: h.review, line: right(h.line) })));
                move(history, event.symbol, event.rightSymbol);
                move(since, event.symbol, event.rightSymbol);
                move(dividends, event.symbol, event.rightSymbol);
                for (const review of reviews) review.lines = review.lines.map(right);
                for (let i = 0; i < funding.length; i++) funding[i] = right(funding[i]);
                break;
            }
            case 'ReviewOpened':
                reviews.push({ reportDate: event.reportDate, openedAt: event.at, closedAt: undefined, lines: [] });
                break;
            case 'CompanyReviewed': {
                if (!current) break;
                const line: ReviewLine = {
                    symbol: event.symbol, reportDate: current.reportDate, at: event.at,
                    priceCents: event.priceCents, pe: event.pe, news: event.news, moat: event.moat, decision: event.decision,
                };
                current.lines = [...current.lines.filter((l) => l.symbol !== event.symbol), line];
                const fromOtherReviews = (history.get(event.symbol) ?? []).filter((h) => h.review !== current);
                history.set(event.symbol, [...fromOtherReviews, { review: current, line }]);
                break;
            }
            case 'ReviewClosed':
                if (current) current.closedAt = event.at;
                break;
            case 'MoneyForOrdersReceived':
                budgetReceivedOn = event.receivedOn;
                funding.push({ seq: event.seq, at: event.at, kind: 'budget', amountCents: event.amountCents, symbol: undefined, receivedOn: event.receivedOn });
                break;
            case 'DepositSeen':
                funding.push({ seq: event.seq, at: event.at, kind: 'deposit', amountCents: event.amountCents, symbol: undefined, receivedOn: undefined });
                break;
            case 'WithdrawalSeen':
                funding.push({ seq: event.seq, at: event.at, kind: 'withdrawal', amountCents: event.amountCents, symbol: undefined, receivedOn: undefined });
                break;
            case 'DividendNoted':
                dividends.set(event.symbol, (dividends.get(event.symbol) ?? 0) + event.amountCents);
                funding.push({ seq: event.seq, at: event.at, kind: 'dividend', amountCents: event.amountCents, symbol: event.symbol, receivedOn: undefined });
                break;
            case 'OrderRequested':
                orderFacts.set(event.orderId, { requestedAt: event.at, closedAt: undefined, completedPriceCents: undefined });
                break;
            case 'OrderCompleted': {
                const facts = orderFacts.get(event.orderId);
                if (facts) { facts.closedAt = event.at; facts.completedPriceCents = event.priceCents; }
                break;
            }
            case 'OrderExpired':
            case 'OrderCancelled': {
                const facts = orderFacts.get(event.orderId);
                if (facts) facts.closedAt = event.at;
                break;
            }
            case 'CompanyDropped':
            case 'SplitNoted':
            case 'DifferenceExplained':
                break;   // the fold already has what the screen needs from these
        }
    }

    const open = watchlist.review ? reviews[reviews.length - 1] : undefined;
    const planned = plannedBuyCents(watchlist);
    return {
        ok: true,
        value: {
            companies: watchlist.companies.map((c) => {
                const lines = (history.get(c.symbol) ?? []).map((h) => h.line);
                return {
                    symbol: c.symbol, name: c.name, reason: c.reason, stage: stageOf(c), shares: c.shares,
                    since: since.get(c.symbol) ?? '',
                    decision: watchlist.decisions[c.symbol],
                    lastReview: lines[lines.length - 1],
                    reviews: lines,
                    dividendsCents: dividends.get(c.symbol) ?? 0,
                };
            }),
            openReview: watchlist.review ? { reportDate: watchlist.review.reportDate, reviewed: open ? open.lines.map((l) => l.symbol) : [] } : undefined,
            reviews,
            orders: watchlist.orders.map((o) => {
                const facts = orderFacts.get(o.orderId);
                return { ...o, requestedAt: facts?.requestedAt ?? '', closedAt: facts?.closedAt, completedPriceCents: facts?.completedPriceCents };
            }),
            funding,
            budgetCents: watchlist.budgetCents,
            budgetReceivedOn,
            plannedBuyCents: planned,
            overBudgetCents: Math.max(0, planned - watchlist.budgetCents),
            eventCount: events.length,
        },
    };
}

// A renamed company keeps what was known about it, under its new symbol.
function move<V>(map: Map<string, V>, from: string, to: string): void {
    const kept = map.get(from);
    if (kept === undefined) return;
    map.delete(from);
    map.set(to, kept);
}
