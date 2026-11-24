// Socket: turning news without structure into news with structure.
// The domain defines the shape (NewsItem); how the text becomes that shape is a plug's business:
// keywords today, a local language model tomorrow.

import { RawNews } from './market';
import { NewsItem } from './news';
import { Result } from './result';

export interface NewsStructurer {
    structure(symbol: string, raw: RawNews[]): Promise<Result<NewsItem[]>>;
}
