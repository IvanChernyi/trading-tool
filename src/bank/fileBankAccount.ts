// infrastructure: the bank account, played by a file. Edit outside/bank.json to change what the bank sent.
// The app never logs in to a real bank and never moves money.

import fs from 'node:fs';
import { z } from 'zod';
import { BankAccount } from '../domain/bankAccount';
import { Result } from '../domain/result';
import { MoneyForOrders } from '../domain/watchlist';

const MoneySchema = z.object({
    amountCents: z.number().int().positive(),
    receivedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export class FileBankAccount implements BankAccount {
    constructor(private readonly file: string) {}

    async moneyForOrders(): Promise<Result<MoneyForOrders>> {
        try {
            const parsed = MoneySchema.safeParse(JSON.parse(fs.readFileSync(this.file, 'utf8')));
            if (!parsed.success) return { ok: false, error: `the bank file ${this.file} is not in the expected shape` };
            return { ok: true, value: parsed.data };
        } catch {
            return { ok: false, error: `could not read the bank file ${this.file}` };
        }
    }
}
