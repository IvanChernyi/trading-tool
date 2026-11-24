// The news item's schema, and the keyword plug that gives loose text a structure.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NewsItemSchema } from '../src/domain/news';
import { KeywordNewsStructurer } from '../src/news/keywordNewsStructurer';
import { ok } from './support';

describe('the news item schema', () => {
    const item = { name: 'beats earnings', positive: true, impact: 'high', date: '2026-11-20' };

    it('accepts a name, a positive flag, an impact and a date', () => {
        assert.equal(NewsItemSchema.safeParse(item).success, true);
    });

    it('refuses an unknown impact, a missing flag, or a date in another form', () => {
        assert.equal(NewsItemSchema.safeParse({ ...item, impact: 'huge' }).success, false);
        assert.equal(NewsItemSchema.safeParse({ name: 'x', impact: 'low', date: '2026-11-20' }).success, false);
        assert.equal(NewsItemSchema.safeParse({ ...item, date: '20 Nov 2026' }).success, false);
    });
});

describe('giving news a structure, by keywords', () => {
    const structurer = new KeywordNewsStructurer();

    it('good news with a strong word is positive and high', async () => {
        const [first] = ok(await structurer.structure('AAPL', [{ text: 'AAPL reports record revenue growth', date: '2026-11-20' }]));
        assert.deepEqual(first, { name: 'AAPL reports record revenue growth', positive: true, impact: 'high', date: '2026-11-20' });
    });

    it('bad news is negative; a minor item is low; anything else is medium', async () => {
        const items = ok(await structurer.structure('AAPL', [
            { text: 'AAPL faces a lawsuit over patents', date: '2026-11-18' },
            { text: 'AAPL announces a minor reshuffle of offices', date: '2026-11-17' },
            { text: 'AAPL misses delivery targets', date: '2026-11-16' },
        ]));
        assert.deepEqual(items.map((i) => [i.positive, i.impact]), [[false, 'high'], [true, 'low'], [false, 'medium']]);
    });

    it('a piece whose date is not a date fails as a value, not a crash', async () => {
        const result = await structurer.structure('AAPL', [{ text: 'AAPL wins a contract', date: 'yesterday' }]);
        assert.equal(result.ok, false);
    });
});
