// A news item with structure. News arrives as loose text from outside; this is the shape it is turned into.
// The schema lives here because the domain owns the structure of a news item, not its source.

import { z } from 'zod';

export const ImpactSchema = z.enum(['low', 'medium', 'high']);

export const NewsItemSchema = z.object({
    name: z.string().min(1),                           // what happened, in a line
    positive: z.boolean(),                             // good or bad for the company
    impact: ImpactSchema,                              // how much it affects the quality of the stock
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),     // when it was reported
});

export type Impact = z.infer<typeof ImpactSchema>;
export type NewsItem = z.infer<typeof NewsItemSchema>;
