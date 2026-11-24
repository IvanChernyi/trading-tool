// Socket: the broker. Outside, and the source of truth for my money and my shares.
// The watchlist never overrides it: when they differ, the broker's number is adopted.

import { Result } from './result';

export interface Position {
    symbol: string;
    shares: number;
}

export interface Holdings {
    cashCents: number;
    positions: Position[];
}

export interface Broker {
    holdings(): Promise<Result<Holdings>>;
}
