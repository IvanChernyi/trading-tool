// infrastructure: the broker, played by a file. Edit outside/broker.json to change what the broker says.
// The app never logs in to a real broker and never places an order.
// The file is outside the program, so zod checks it on every read.

import fs from 'node:fs';
import { z } from 'zod';
import { Broker, Holdings } from '../domain/broker';
import { Result } from '../domain/result';

const HoldingsSchema = z.object({
    cashCents: z.number().int().nonnegative(),
    positions: z.array(z.object({ symbol: z.string().min(1), shares: z.number().int().nonnegative() })),
});

export class FileBroker implements Broker {
    constructor(private readonly file: string) {}

    async holdings(): Promise<Result<Holdings>> {
        try {
            const parsed = HoldingsSchema.safeParse(JSON.parse(fs.readFileSync(this.file, 'utf8')));
            if (!parsed.success) return { ok: false, error: `the broker file ${this.file} is not in the expected shape` };
            return { ok: true, value: parsed.data };
        } catch {
            return { ok: false, error: `could not read the broker file ${this.file}` };
        }
    }
}
