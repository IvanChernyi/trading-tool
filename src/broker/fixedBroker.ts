// infrastructure: a broker that answers what it was given. For tests.

import { Broker, Holdings } from '../domain/broker';
import { Result } from '../domain/result';

export class FixedBroker implements Broker {
    constructor(private readonly answer: Holdings) {}

    async holdings(): Promise<Result<Holdings>> {
        return { ok: true, value: this.answer };
    }
}
