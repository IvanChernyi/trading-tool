// @ts-check
// Everything I can do to the record. Each action asks the server; the server decides.
// The page checks only that what I typed can be read (a number is a number); the rules live in the domain.

import * as api from './api.js';
import { field, input, invalid, moneyInput, note, openDialog, segmented, sideBadge, toast } from './components.js';
import { h } from './dom.js';
import { day, money, plural, toCents, toCount } from './format.js';
import { company, go, redraw, refresh, run, state } from './store.js';

/** @typedef {import('./store.js').CompanyRow} CompanyRow */
/** @typedef {import('../../src/projections/watchlistView').OrderRow} OrderRow */
/** @typedef {import('../../src/projections/differences').ShareDifference} ShareDifference */

/** Says it worked, then reads everything again. @param {string} text */
async function done(text) {
    toast(text, 'good');
    await refresh();
}

/** @param {string} value @param {string} what */
function need(value, what) {
    const text = value.trim();
    if (!text) invalid(`${what} is missing.`);
    return text;
}

/** @param {string} value @param {string} what */
function needCents(value, what) {
    const cents = toCents(value);
    if (!Number.isFinite(cents) || cents <= 0) invalid(`${what} must be an amount above zero, like 1,250.00.`);
    return cents;
}

/** @param {string} value @param {string} what */
function needCount(value, what) {
    const count = toCount(value);
    if (!Number.isFinite(count) || count <= 0) invalid(`${what} must be a whole number above zero.`);
    return count;
}

const symbolInput = (/** @type {Record<string, any>} */ props) => input({ name: 'symbol', placeholder: 'NVDA', maxlength: 10, style: 'text-transform: uppercase', ...props });

/** The companies I follow, as suggestions while typing a symbol. */
function symbolChoices() {
    return h('datalist', { id: 'followed' }, (state.view?.companies ?? []).map((c) => h('option', { value: c.symbol }, c.name)));
}

// ---- following ------------------------------------------------------------------------------------

/** @param {{ symbol?: string }} [prefill] */
export function followCompany(prefill = {}) {
    openDialog({
        title: 'Add a company',
        lead: 'Something I own or consider. Why I like it is part of the fact.',
        body: h('div', { class: 'fields' },
            h('div', { class: 'fields two' },
                field('Symbol', symbolInput({ value: prefill.symbol ?? '', autofocus: !prefill.symbol })),
                field('Name', input({ name: 'name', placeholder: 'Nvidia', autofocus: Boolean(prefill.symbol) }))),
            field('Why I follow it', h('textarea', { class: 'textarea', name: 'reason', placeholder: 'Its moat, in a sentence' }))),
        submitLabel: 'Add to the watchlist',
        submit: async (values) => {
            const symbol = need(values.symbol, 'The symbol').toUpperCase();
            await api.post('/api/companies', { symbol, name: need(values.name, 'The name'), reason: need(values.reason, 'The reason') });
            await done(`${symbol} is on the watchlist.`);
        },
    });
}

/**
 * One form, two intentions: the company changed its symbol or its name, or I typed it wrong.
 * The form asks which, and each goes to its own route.
 * @param {CompanyRow} current
 */
export function changeSymbol(current) {
    const CHANGED = 'What was written before keeps the old symbol: it was true then.';
    const TYPED_WRONG = 'The old symbol is put right everywhere: the company was never called that.';
    const consequence = h('span', { class: 'hint', role: 'status' }, CHANGED);
    const why = field('What happened', segmented({
        name: 'why', label: 'What happened', value: 'ticker',
        options: [{ value: 'ticker', label: 'The company changed it' }, { value: 'typo', label: 'I typed it wrong' }],
        onChange: (value) => { consequence.textContent = value === 'typo' ? TYPED_WRONG : CHANGED; },
    }));
    why.append(consequence);

    openDialog({
        title: `Rename ${current.symbol}`,
        lead: 'It stays the same entry on the list, with its reviews and its orders.',
        body: h('div', { class: 'fields' },
            why,
            h('div', { class: 'fields two' },
                field('Symbol', symbolInput({ name: 'toSymbol', value: current.symbol, autofocus: true })),
                field('Name', input({ name: 'toName', value: current.name })))),
        submitLabel: 'Record it',
        submit: async (values) => {
            const symbol = need(values.toSymbol, 'The symbol').toUpperCase();
            const name = need(values.toName, 'The name');
            const company = `/api/companies/${api.seg(current.symbol)}`;
            if (values.why === 'typo') await api.post(`${company}/correct`, { rightSymbol: symbol, rightName: name });
            else await api.post(`${company}/ticker`, { newSymbol: symbol, newName: name });
            const panelWasOpen = state.route.arg === current.symbol;
            await done(values.why === 'typo' ? `Corrected ${current.symbol} to ${symbol}.` : `${current.symbol} is now ${symbol}.`);
            if (panelWasOpen) go('following', symbol);   // its panel stays open, under the symbol it has now
        },
    });
}

/** @param {CompanyRow} current */
export function stopFollowing(current) {
    openDialog({
        title: `Stop following ${current.symbol}?`,
        lead: 'It leaves the list. Everything recorded about it stays in the events.',
        body: h('div', { class: 'fields' },
            current.shares > 0 ? note('warn', `My record says I still hold ${plural(current.shares, 'share')} of ${current.symbol}.`) : null,
            field('Why I stop', h('textarea', { class: 'textarea', name: 'reason', placeholder: 'What changed', autofocus: true }))),
        submitLabel: 'Stop following',
        danger: true,
        submit: async (values) => {
            await api.post(`/api/companies/${api.seg(current.symbol)}/drop`, { reason: need(values.reason, 'The reason') });
            if (state.route.arg === current.symbol) go('following');
            await done(`Stopped following ${current.symbol}.`);
        },
    });
}

// ---- reviewing ------------------------------------------------------------------------------------

export async function openReview() {
    if (await run(() => api.post('/api/review/open'), 'A review is open.')) go('reviewing');
}

export function closeReview() {
    const view = state.view;
    if (!view?.openReview) return;
    const reviewed = new Set(view.openReview.reviewed);
    const left = view.companies.filter((c) => !reviewed.has(c.symbol));
    openDialog({
        title: `Close the review of ${day(view.openReview.reportDate)}?`,
        lead: 'A closed review never changes.',
        body: left.length
            ? note('warn', h('strong', null, `${plural(left.length, 'company', 'companies')} not reviewed: `), left.map((c) => c.symbol).join(', '))
            : note('good', 'Every company on the list was reviewed.'),
        submitLabel: 'Close the review',
        submit: async () => {
            await api.post('/api/review/close');
            state.drafts.clear();
            state.reopened.clear();
            await done('The review is closed.');
        },
    });
}

/** Records what I concluded about a company. The server looks at the market again and copies what it says onto the fact. @param {string} symbol */
export async function recordReview(symbol) {
    const draft = state.drafts.get(symbol);
    if (!draft?.moat || !draft.decision) return;
    const recorded = await run(() => api.post(`/api/review/companies/${api.seg(symbol)}`, { moat: draft.moat, decision: draft.decision }), `${symbol} reviewed: ${draft.decision}.`);
    if (recorded) {
        state.drafts.delete(symbol);
        state.reopened.delete(symbol);
        redraw();
    }
}

// ---- funding --------------------------------------------------------------------------------------

export const receiveMoneyForOrders = () => run(() => api.post('/api/budget'), 'The budget is what the bank sent.');

/** @param {'deposit' | 'withdrawal'} kind */
export function noteMoney(kind) {
    const deposit = kind === 'deposit';
    openDialog({
        title: deposit ? 'Note a deposit' : 'Note a withdrawal',
        lead: deposit ? 'Money I saw arrive at the broker.' : 'Money I saw leave the broker.',
        body: field('Amount', moneyInput({ name: 'amount', autofocus: true })),
        submitLabel: deposit ? 'Note the deposit' : 'Note the withdrawal',
        submit: async (values) => {
            const amountCents = needCents(values.amount, 'The amount');
            await api.post(deposit ? '/api/deposits' : '/api/withdrawals', { amountCents });
            await done(`${deposit ? 'Deposit' : 'Withdrawal'} of ${money(amountCents)} noted.`);
        },
    });
}

/** @param {string} [symbol] */
export function noteDividend(symbol = '') {
    openDialog({
        title: 'Note a dividend',
        lead: 'A dividend I saw arrive at the broker.',
        body: h('div', { class: 'fields two' },
            symbolChoices(),
            field('From', symbolInput({ value: symbol, list: 'followed', autofocus: !symbol })),
            field('Amount', moneyInput({ name: 'amount', autofocus: Boolean(symbol) }))),
        submitLabel: 'Note the dividend',
        submit: async (values) => {
            const from = need(values.symbol, 'The company').toUpperCase();
            const amountCents = needCents(values.amount, 'The amount');
            await api.post('/api/dividends', { symbol: from, amountCents });
            await done(`Dividend of ${money(amountCents)} from ${from} noted.`);
        },
    });
}

// ---- ordering -------------------------------------------------------------------------------------
// A record of what I asked the broker for, and what came back. Nothing here reaches the broker.

/** @param {{ symbol?: string, side?: 'buy' | 'sell' }} [prefill] */
export function requestOrder(prefill = {}) {
    const facts = h('div', { class: 'stack', 'aria-live': 'polite' });
    let side = prefill.side ?? 'buy';
    let asked = 0;

    /** Shows what I know about the company whose symbol is typed, and what the market says now. */
    const describe = async () => {
        const form = facts.closest('form');
        if (!form) return;
        const typed = String(new FormData(form).get('symbol') ?? '').trim().toUpperCase();
        const turn = ++asked;
        if (!typed) { facts.replaceChildren(); return; }

        const known = company(typed);
        const about = known
            ? note('info', h('strong', null, `${known.symbol} · ${known.name}. `),
                known.shares > 0 ? `I hold ${plural(known.shares, 'share')}. ` : 'I hold none. ',
                known.decision ? `The latest review decided: ${known.decision}.` : 'The latest review did not decide on it.')
            : note('warn', h('strong', null, `${typed} is not on the watchlist. `), 'The request is recorded anyway.');
        facts.replaceChildren(about);

        try {
            const seen = /** @type {import('./store.js').Look} */ (await api.get(`/api/look/${api.seg(typed)}`));
            if (turn === asked) facts.append(note('info', 'The market says ', h('strong', { class: 'num' }, money(seen.priceCents)), ' now. The price is copied onto the request when I record it.'));
        } catch (reason) {
            if (turn === asked) facts.append(note('crit', reason instanceof Error ? reason.message : String(reason)));
        }
    };
    let timer = 0;
    const describeSoon = () => { clearTimeout(timer); timer = window.setTimeout(describe, 300); };

    openDialog({
        title: 'Record an order request',
        lead: 'What I asked the broker for. This only records it: I place the real order at the broker myself.',
        body: h('div', { class: 'fields' },
            symbolChoices(),
            h('div', { class: 'fields two' },
                field('Symbol', symbolInput({ value: prefill.symbol ?? '', list: 'followed', autofocus: !prefill.symbol, onInput: describeSoon })),
                h('div', { class: 'field' }, h('span', { class: 'label' }, 'Side'),
                    segmented({ name: 'side', label: 'Side', value: side, options: [{ value: 'buy', label: 'Buy' }, { value: 'sell', label: 'Sell' }], onChange: (value) => { side = /** @type {'buy' | 'sell'} */ (value); } }))),
            h('div', { class: 'fields two' },
                field('Quantity', input({ name: 'quantity', inputmode: 'numeric', placeholder: '10', autofocus: Boolean(prefill.symbol) }), 'Whole shares'),
                field('Limit price', moneyInput({ name: 'limit' }), 'The most I pay, or the least I take, per share')),
            facts),
        submitLabel: 'Record the request',
        submit: async (values) => {
            const symbol = need(values.symbol, 'The symbol').toUpperCase();
            const quantity = needCount(values.quantity, 'The quantity');
            const limitCents = needCents(values.limit, 'The limit price');
            await api.post('/api/orders', { symbol, side, quantity, limitCents });
            await done(`Recorded: ${side} ${quantity} ${symbol} at up to ${money(limitCents)}. Place the real order at the broker yourself.`);
        },
    });
    if (prefill.symbol) describe();
}

/** @param {OrderRow} order */
const summary = (order) => h('div', { class: 'row' }, sideBadge(order.side), h('strong', null, `${order.quantity} ${order.symbol}`), h('span', { class: 'muted' }, `at up to ${money(order.limitCents)}`));

/** @param {OrderRow} order */
export function orderCompleted(order) {
    openDialog({
        title: 'The broker completed it',
        lead: summary(order),
        body: h('div', { class: 'fields two' },
            field('Quantity completed', input({ name: 'quantity', inputmode: 'numeric', value: String(order.quantity) }), `Fewer than ${order.quantity} means in part. One answer closes the order.`),
            field('Price per share', moneyInput({ name: 'price', autofocus: true }), 'What the broker reports')),
        submitLabel: 'Record the completion',
        submit: async (values) => {
            const quantity = needCount(values.quantity, 'The quantity');
            const priceCents = needCents(values.price, 'The price');
            await api.post(`/api/orders/${api.seg(order.orderId)}/complete`, { quantity, priceCents });
            await done(`Completion recorded: ${quantity} ${order.symbol} at ${money(priceCents)}.`);
        },
    });
}

/** @param {OrderRow} order @param {'expire' | 'cancel'} answer */
export function orderClosed(order, answer) {
    const expired = answer === 'expire';
    openDialog({
        title: expired ? 'The order expired?' : 'I cancelled the order?',
        lead: summary(order),
        body: note('info', 'This closes the order in my record. A closed order is not opened again.'),
        submitLabel: expired ? 'Record as expired' : 'Record as cancelled',
        submit: async () => {
            await api.post(`/api/orders/${api.seg(order.orderId)}/${answer}`);
            await done(expired ? 'Recorded as expired.' : 'Recorded as cancelled.');
        },
    });
}

// ---- checking -------------------------------------------------------------------------------------

/** @param {ShareDifference} difference */
const counts = (difference) => `My record says ${plural(difference.mine, 'share')} of ${difference.symbol}; the broker says ${difference.broker.toLocaleString('en-US')}. The broker's count is adopted.`;

/** @param {ShareDifference} difference */
export function noteSplit(difference) {
    openDialog({
        title: `${difference.symbol} was split`,
        lead: counts(difference),
        body: field('Ratio', input({ name: 'ratio', placeholder: '4:1', autofocus: true }), 'As the broker states it'),
        submitLabel: 'Note the split',
        submit: async (values) => {
            await api.post('/api/splits', { symbol: difference.symbol, ratio: need(values.ratio, 'The ratio') });
            await done(`Split noted. ${difference.symbol} now agrees with the broker.`);
        },
    });
}

/** @param {ShareDifference} difference */
export function explainDifference(difference) {
    openDialog({
        title: `Explain the difference for ${difference.symbol}`,
        lead: counts(difference),
        body: field('What happened', h('textarea', { class: 'textarea', name: 'reason', placeholder: 'For example: an order I forgot to record', autofocus: true })),
        submitLabel: 'Explain and adopt',
        submit: async (values) => {
            await api.post('/api/differences/explain', { symbol: difference.symbol, reason: need(values.reason, 'The reason') });
            await done(`Explained. ${difference.symbol} now agrees with the broker.`);
        },
    });
}
