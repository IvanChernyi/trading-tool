// infrastructure: turns loose news text into NewsItems by looking for keywords.
// It stands in for a local language model: same socket, cruder judgement.
// Whatever produces the items, they come from outside the domain, so zod checks them before they go in.

import { RawNews } from '../domain/market';
import { Impact, NewsItem, NewsItemSchema } from '../domain/news';
import { NewsStructurer } from '../domain/newsStructurer';
import { Result } from '../domain/result';

const GOOD = ['beats', 'raises', 'record', 'growth', 'wins', 'launches', 'approval', 'upgrade', 'strong'];
const BAD = ['lawsuit', 'recall', 'misses', 'cuts', 'probe', 'loses', 'fine', 'downgrade', 'weak', 'defects'];
const HIGH = ['record', 'lawsuit', 'recall', 'guidance', 'dividend', 'contract'];
const LOW = ['minor', 'rumour', 'reshuffle'];

export class KeywordNewsStructurer implements NewsStructurer {
    async structure(_symbol: string, raw: RawNews[]): Promise<Result<NewsItem[]>> {
        const items: NewsItem[] = [];
        for (const piece of raw) {
            const text = piece.text.trim();
            const words = text.toLowerCase();
            const good = GOOD.filter((w) => words.includes(w)).length;
            const bad = BAD.filter((w) => words.includes(w)).length;
            const impact: Impact = HIGH.some((w) => words.includes(w)) ? 'high' : LOW.some((w) => words.includes(w)) ? 'low' : 'medium';
            const item = NewsItemSchema.safeParse({ name: text.slice(0, 120), positive: good >= bad, impact, date: piece.date });
            if (!item.success) return { ok: false, error: `could not give this news item a structure: "${text.slice(0, 60)}"` };
            items.push(item.data);
        }
        return { ok: true, value: items };
    }
}
