// infrastructure: a structurer that answers what it was given. For tests.

import { RawNews } from '../domain/market';
import { NewsItem } from '../domain/news';
import { NewsStructurer } from '../domain/newsStructurer';
import { Result } from '../domain/result';

export class FixedNewsStructurer implements NewsStructurer {
    constructor(private readonly items: NewsItem[]) {}

    async structure(_symbol: string, raw: RawNews[]): Promise<Result<NewsItem[]>> {
        return { ok: true, value: raw.length ? this.items : [] };
    }
}
