// Socket: the bank account. Outside: it sends me money to spend on orders.

import { Result } from './result';
import { MoneyForOrders } from './watchlist';

export interface BankAccount {
    moneyForOrders(): Promise<Result<MoneyForOrders>>;
}
