// read side: where my record and the broker disagree. Pure: a watchlist and holdings in, differences out.
// The broker is the source of truth, so every line here is something to explain before deciding.

import { Holdings } from '../domain/broker';
import { Watchlist } from '../domain/watchlist';

export interface ShareDifference {
    symbol: string;
    mine: number;          // what the watchlist believes
    broker: number;        // what the broker says
    onWatchlist: boolean;  // false: the broker holds something I am not following
}

export function compareWithBroker(watchlist: Watchlist, holdings: Holdings): ShareDifference[] {
    const differences: ShareDifference[] = [];
    const atBroker = new Map(holdings.positions.map((p) => [p.symbol.toUpperCase(), p.shares]));

    for (const company of watchlist.companies) {
        const broker = atBroker.get(company.symbol) ?? 0;
        if (broker !== company.shares) differences.push({ symbol: company.symbol, mine: company.shares, broker, onWatchlist: true });
        atBroker.delete(company.symbol);
    }
    for (const [symbol, broker] of atBroker) {
        if (broker !== 0) differences.push({ symbol, mine: 0, broker, onWatchlist: false });
    }
    return differences;
}
