// infrastructure: a stand-in for a real market data service, until there is one.
// It behaves like one at the socket: async, a little latency, unknown symbols fail as values.
// The numbers are made up but stable: the same symbol always gives the same price and P/E.

import { Market, Quote, RawNews } from '../domain/market';
import { Result } from '../domain/result';

const HEADLINES = [
    'beats earnings expectations and raises full-year guidance',
    'faces a lawsuit over patent claims from a rival',
    'launches a new product line to strong early reviews',
    'recalls a product after reports of defects',
    'announces a minor reshuffle of its regional offices',
    'wins a large multi-year contract with a government agency',
    'cuts its dividend after a weak quarter',
    'reports record revenue growth in its cloud division',
];

export class FakeMarket implements Market {
    constructor(private readonly latencyMs: number = 120) {}

    async quote(symbol: string): Promise<Result<Quote>> {
        await this.wait();
        const s = normalise(symbol);
        if (!/^[A-Z.]{1,6}$/.test(s)) return { ok: false, error: `the market does not know ${symbol}` };
        const h = hash(s);
        return { ok: true, value: { priceCents: 2_000 + (h % 48_000), pe: h % 11 === 0 ? null : 8 + (h % 370) / 10 } };
    }

    async rawNews(symbol: string): Promise<Result<RawNews[]>> {
        await this.wait();
        const s = normalise(symbol);
        if (!/^[A-Z.]{1,6}$/.test(s)) return { ok: false, error: `the market does not know ${symbol}` };
        const h = hash(s);
        const today = new Date();
        const daysAgo = (n: number): string => new Date(today.getTime() - n * 86_400_000).toISOString().slice(0, 10);
        return {
            ok: true,
            value: [
                { text: `${s} ${HEADLINES[h % HEADLINES.length]}`, date: daysAgo(2) },
                { text: `${s} ${HEADLINES[(h >> 3) % HEADLINES.length]}`, date: daysAgo(9) },
            ],
        };
    }

    private wait(): Promise<void> {
        return new Promise((resolve) => setTimeout(resolve, this.latencyMs));
    }
}

const normalise = (symbol: string): string => symbol.trim().toUpperCase();

function hash(text: string): number {
    let h = 7;
    for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) % 1_000_003;
    return h;
}
