// Socket: the market. Outside, and not in my control. I don't own prices or news: I record what I saw.
// The domain knows the structure of a quote, not where it comes from.

import { Result } from './result';

export interface Quote {
    priceCents: number;
    pe: number | null;   // no P/E when the company has no earnings
}

// News as it arrives: loose text and the day it was reported. No structure yet.
export interface RawNews {
    text: string;
    date: string;
}

export interface Market {
    quote(symbol: string): Promise<Result<Quote>>;
    rawNews(symbol: string): Promise<Result<RawNews[]>>;
}
