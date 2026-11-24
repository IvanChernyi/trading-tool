// infrastructure: a bank account that answers what it was given. For tests.

import { BankAccount } from '../domain/bankAccount';
import { Result } from '../domain/result';
import { MoneyForOrders } from '../domain/watchlist';

export class FixedBankAccount implements BankAccount {
    constructor(private readonly answer: MoneyForOrders) {}

    async moneyForOrders(): Promise<Result<MoneyForOrders>> {
        return { ok: true, value: this.answer };
    }
}
