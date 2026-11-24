// read side: what the screen shows. Pure: events in, view out.
// It folds the same events as the aggregate, and adds what only a reader needs: the last review of each company.

import { NewsItem } from '../domain/news';
import { Result, Stored } from '../domain/result';
import { Decision, emptyWatchlist, foldWatchlist, Moat, Order, plannedBuyCents, Stage, stageOf, WatchlistEvent } from '../domain/watchlist';

export interface LastReview {
    reportDate: string;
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
    lastReview: LastReview | undefined;
}

export interface WatchlistView {
    companies: CompanyRow[];
    openReview: { reportDate: string; reviewed: string[] } | undefined;
    orders: Order[];
    budgetCents: number;
    plannedBuyCents: number;
    overBudgetCents: number;   // a suggestion, not a rule: shown, never refused
    events: Stored<WatchlistEvent>[];
}

export function watchlistView(events: Stored<WatchlistEvent>[]): Result<WatchlistView> {
    const folded = events.length ? foldWatchlist(events) : { ok: true as const, value: emptyWatchlist('watchlist') };
    if (!folded.ok) return folded;
    const watchlist = folded.value;

    // the last review of each company, and who has been reviewed in the open one
    const lastReview = new Map<string, LastReview>();
    let reportDate = '';
    let reviewed: string[] = [];
    for (const event of events) {
        if (event.type === 'ReviewOpened') { reportDate = event.reportDate; reviewed = []; }
        if (event.type === 'CompanyReviewed') {
            lastReview.set(event.symbol, { reportDate, priceCents: event.priceCents, pe: event.pe, news: event.news, moat: event.moat, decision: event.decision });
            if (!reviewed.includes(event.symbol)) reviewed.push(event.symbol);
        }
        if (event.type === 'CompanyRenamed') {
            const kept = lastReview.get(event.symbol);
            if (kept) { lastReview.delete(event.symbol); lastReview.set(event.newSymbol, kept); }
            reviewed = reviewed.map((s) => (s === event.symbol ? event.newSymbol : s));
        }
    }

    const planned = plannedBuyCents(watchlist);
    return {
        ok: true,
        value: {
            companies: watchlist.companies.map((c) => ({
                symbol: c.symbol, name: c.name, reason: c.reason, stage: stageOf(c), shares: c.shares, lastReview: lastReview.get(c.symbol),
            })),
            openReview: watchlist.review ? { reportDate: watchlist.review.reportDate, reviewed } : undefined,
            orders: watchlist.orders,
            budgetCents: watchlist.budgetCents,
            plannedBuyCents: planned,
            overBudgetCents: Math.max(0, planned - watchlist.budgetCents),
            events,
        },
    };
}
