// infrastructure: a market that answers what it was given. For tests and for working offline.

import { Market, Quote, RawNews } from '../domain/market';
import { Result } from '../domain/result';

export class FixedMarket implements Market {
    constructor(private readonly quotes: Record<string, Quote>, private readonly news: Record<string, RawNews[]> = {}) {}

    async quote(symbol: string): Promise<Result<Quote>> {
        const found = this.quotes[symbol.trim().toUpperCase()];
        if (!found) return { ok: false, error: `the market does not know ${symbol}` };
        return { ok: true, value: found };
    }

    async rawNews(symbol: string): Promise<Result<RawNews[]>> {
        return { ok: true, value: this.news[symbol.trim().toUpperCase()] ?? [] };
    }
}
