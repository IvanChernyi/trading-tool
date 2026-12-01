// read side: the watchlist's one stream, told as sentences. Pure: events in, entries out.
// Every event type has a sentence; a new event type does not compile until it has one.

import { Stored } from '../domain/result';
import { Side, WatchlistEvent } from '../domain/watchlist';

export type Part = 'following' | 'reviewing' | 'funding' | 'ordering' | 'checking';

export interface TimelineEntry {
    seq: number;
    at: string;
    part: Part;
    symbol: string | undefined;
    title: string;                    // what happened, in my words
    detail: string;                   // the rest of the fact, or ''
    event: Stored<WatchlistEvent>;    // the stored fact itself
}

export const dollars = (cents: number): string =>
    (cents < 0 ? '-$' : '$') + (Math.abs(cents) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function timeline(events: Stored<WatchlistEvent>[]): TimelineEntry[] {
    const orders = new Map<string, { symbol: string; side: Side; quantity: number }>();
    let reportDate = '';

    return events.map((event): TimelineEntry => {
        const entry = (part: Part, symbol: string | undefined, title: string, detail = ''): TimelineEntry =>
            ({ seq: event.seq, at: event.at, part, symbol, title, detail, event });
        const order = 'orderId' in event ? orders.get(event.orderId) : undefined;
        const asked = order ? `${order.side} of ${order.quantity} ${order.symbol}` : 'order';

        switch (event.type) {
            case 'CompanyFollowed':
                return entry('following', event.symbol, `Started following ${event.symbol}${event.name === event.symbol ? '' : ` (${event.name})`}`, event.reason);
            case 'TickerChanged':
                // its orders go with it: a later answer names the company as it is called by then
                for (const asked of orders.values()) if (asked.symbol === event.symbol) asked.symbol = event.newSymbol;
                return entry('following', event.newSymbol, `${event.symbol} is now ${event.newSymbol} (${event.newName})`);
            case 'SymbolCorrected':
                for (const asked of orders.values()) if (asked.symbol === event.symbol) asked.symbol = event.rightSymbol;
                return entry('following', event.rightSymbol, `Corrected ${event.symbol} to ${event.rightSymbol} (${event.rightName})`);
            case 'CompanyDropped':
                return entry('following', event.symbol, `Stopped following ${event.symbol}`, event.reason);

            case 'ReviewOpened':
                reportDate = event.reportDate;
                return entry('reviewing', undefined, `Opened the review of ${event.reportDate}`);
            case 'CompanyReviewed': {
                const news = event.news.length === 1 ? '1 news item' : `${event.news.length} news items`;
                return entry('reviewing', event.symbol, `Reviewed ${event.symbol}: ${event.decision}`,
                    `${dollars(event.priceCents)} · ${event.pe === null ? 'no P/E' : `P/E ${event.pe}`} · moat ${event.moat} · ${news}`);
            }
            case 'ReviewClosed':
                return entry('reviewing', undefined, `Closed the review of ${reportDate}`);

            case 'MoneyForOrdersReceived':
                return entry('funding', undefined, `Received ${dollars(event.amountCents)} from the bank for orders`, `sent on ${event.receivedOn}`);
            case 'DepositSeen':
                return entry('funding', undefined, `Saw a deposit of ${dollars(event.amountCents)} at the broker`);
            case 'WithdrawalSeen':
                return entry('funding', undefined, `Saw a withdrawal of ${dollars(event.amountCents)} at the broker`);
            case 'DividendNoted':
                return entry('funding', event.symbol, `Noted a dividend of ${dollars(event.amountCents)} from ${event.symbol}`);

            case 'OrderRequested': {
                orders.set(event.orderId, { symbol: event.symbol, side: event.side, quantity: event.quantity });
                const marks = [event.offList ? 'off the list' : '', event.offCycle ? 'between reviews' : ''].filter(Boolean);
                return entry('ordering', event.symbol, `Asked the broker to ${event.side} ${event.quantity} ${event.symbol} at up to ${dollars(event.limitCents)}`,
                    [`saw ${dollars(event.priceSeenCents)}`, ...marks].join(' · '));
            }
            case 'OrderCompleted': {
                const inPart = order && event.quantity < order.quantity ? ` of the ${order.quantity} asked for` : '';
                return entry('ordering', order?.symbol, `The broker completed the ${asked}`, `${event.quantity}${inPart} at ${dollars(event.priceCents)}`);
            }
            case 'OrderExpired':
                return entry('ordering', order?.symbol, `The ${asked} expired`);
            case 'OrderCancelled':
                return entry('ordering', order?.symbol, `Cancelled the ${asked}`);

            case 'SplitNoted':
                return entry('checking', event.symbol, `Noted a ${event.ratio} split of ${event.symbol}`, `the broker's count adopted: ${shares(event.brokerShares)}`);
            case 'DifferenceExplained':
                return entry('checking', event.symbol, `Explained a difference for ${event.symbol}`, `${event.reason} · the broker's count adopted: ${shares(event.brokerShares)}`);
        }
    });
}

const shares = (count: number): string => (count === 1 ? '1 share' : `${count} shares`);
