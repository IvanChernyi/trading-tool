// http, the thin edge: check the body's shape with zod (it comes from outside), call a command, reply.
// No business rules here: a refusal from the domain becomes a 400 with its message.

import express, { Express, Response } from 'express';
import { z } from 'zod';
import * as C from '../commands/watchlist';
import { Result } from '../domain/result';
import { timeline } from '../projections/timeline';
import { watchlistView } from '../projections/watchlistView';

const text = z.string().trim().min(1);
const cents = z.number().int().positive();

const CompanyBody = z.object({ symbol: text, name: text, reason: text });
const TickerBody = z.object({ newSymbol: text, newName: text });
const CorrectionBody = z.object({ rightSymbol: text, rightName: text });
const ReasonBody = z.object({ reason: text });
const ReviewBody = z.object({ moat: z.enum(['holds', 'in doubt']), decision: z.enum(['buy', 'sell', 'hold']) });
const AmountBody = z.object({ amountCents: cents });
const DividendBody = z.object({ symbol: text, amountCents: cents });
const OrderBody = z.object({ symbol: text, side: z.enum(['buy', 'sell']), quantity: z.number().int().positive(), limitCents: cents });
const CompletionBody = z.object({ quantity: z.number().int().positive(), priceCents: cents });
const SplitBody = z.object({ symbol: text, ratio: text });
const ExplainBody = z.object({ symbol: text, reason: text });

// One place turns a Result, or a throw, into a response.
async function reply<T>(res: Response, work: () => Result<T> | Promise<Result<T>>): Promise<void> {
    try {
        const result = await work();
        if (result.ok) res.json({ ok: true, value: result.value ?? null });
        else res.status(400).json({ ok: false, error: result.error });
    } catch (err) {
        console.error(err);
        res.status(500).json({ ok: false, error: 'something went wrong on the server' });
    }
}

// Runs the command only if the body has the expected shape.
function withBody<S extends z.ZodType, T>(schema: S, body: unknown, res: Response, work: (input: z.infer<S>) => Result<T> | Promise<Result<T>>): Promise<void> {
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
        res.status(400).json({ ok: false, error: 'the request is missing something or has the wrong shape' });
        return Promise.resolve();
    }
    return reply(res, () => work(parsed.data));
}

export function createApp(deps: C.Deps): Express {
    const app = express();
    app.use(express.json());

    // following
    app.post('/api/companies', (req, res) => withBody(CompanyBody, req.body, res, (b) => C.followCompany(deps, b)));
    // one form on the page, two intentions: the page says which, and each has its own route
    app.post('/api/companies/:symbol/ticker', (req, res) => withBody(TickerBody, req.body, res, (b) => C.noteTickerChange(deps, { symbol: req.params.symbol, ...b })));
    app.post('/api/companies/:symbol/correct', (req, res) => withBody(CorrectionBody, req.body, res, (b) => C.correctSymbol(deps, { symbol: req.params.symbol, ...b })));
    app.post('/api/companies/:symbol/drop', (req, res) => withBody(ReasonBody, req.body, res, (b) => C.stopFollowing(deps, req.params.symbol, b.reason)));

    // reviewing
    app.post('/api/review/open', (_req, res) => reply(res, () => C.openReview(deps)));
    app.post('/api/review/companies/:symbol', (req, res) => withBody(ReviewBody, req.body, res, (b) => C.reviewCompany(deps, { symbol: req.params.symbol, ...b })));
    app.post('/api/review/close', (_req, res) => reply(res, () => C.closeReview(deps)));

    // funding
    app.post('/api/budget', (_req, res) => reply(res, () => C.receiveMoneyForOrders(deps)));
    app.post('/api/deposits', (req, res) => withBody(AmountBody, req.body, res, (b) => C.noteDeposit(deps, b.amountCents)));
    app.post('/api/withdrawals', (req, res) => withBody(AmountBody, req.body, res, (b) => C.noteWithdrawal(deps, b.amountCents)));
    app.post('/api/dividends', (req, res) => withBody(DividendBody, req.body, res, (b) => C.noteDividend(deps, b.symbol, b.amountCents)));

    // ordering: a record of what I asked the broker for. Nothing here reaches a broker.
    app.post('/api/orders', (req, res) => withBody(OrderBody, req.body, res, (b) => C.requestOrder(deps, b)));
    app.post('/api/orders/:id/complete', (req, res) => withBody(CompletionBody, req.body, res, (b) => C.noteOrderCompleted(deps, { orderId: req.params.id, ...b })));
    app.post('/api/orders/:id/expire', (req, res) => reply(res, () => C.noteOrderExpired(deps, req.params.id)));
    app.post('/api/orders/:id/cancel', (req, res) => reply(res, () => C.cancelOrder(deps, req.params.id)));

    // checking
    app.post('/api/splits', (req, res) => withBody(SplitBody, req.body, res, (b) => C.noteSplit(deps, b.symbol, b.ratio)));
    app.post('/api/differences/explain', (req, res) => withBody(ExplainBody, req.body, res, (b) => C.explainDifference(deps, b.symbol, b.reason)));

    // reads: nothing below records anything
    app.get('/api/watchlist', (_req, res) => reply(res, () => watchlistView(deps.store.read(C.STREAM))));
    app.get('/api/events', (_req, res) => reply(res, () => ({ ok: true as const, value: timeline(deps.store.read(C.STREAM)) })));
    app.get('/api/broker', (_req, res) => reply(res, () => C.checkAgainstBroker(deps)));
    app.get('/api/look/:symbol', (req, res) => reply(res, () => C.lookAt(deps, req.params.symbol)));

    return app;
}
