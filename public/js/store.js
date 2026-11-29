// @ts-check
// What the page knows right now, and how it finds out. Everything comes from the server's read side;
// the page keeps only what is being typed or looked at.

import * as api from './api.js';
import { toast } from './components.js';

/** @typedef {import('../../src/projections/watchlistView').WatchlistView} WatchlistView */
/** @typedef {import('../../src/projections/watchlistView').CompanyRow} CompanyRow */
/** @typedef {import('../../src/projections/timeline').TimelineEntry} TimelineEntry */
/** @typedef {import('../../src/commands/watchlist').BrokerCheck} BrokerCheck */
/** @typedef {import('../../src/commands/watchlist').Look} Look */

/** @typedef {{ status: 'loading' } | { status: 'ok', value: Look, at: Date } | { status: 'error', error: string }} LookState */
/** @typedef {'following' | 'reviewing' | 'funding' | 'ordering' | 'checking' | 'events'} Page */

export const state = {
    /** @type {WatchlistView | null} */
    view: null,
    /** @type {string | null} why the watchlist could not be read */
    viewError: null,
    /** @type {BrokerCheck | null} */
    broker: null,
    /** @type {string | null} why the broker could not be read */
    brokerError: null,
    /** @type {TimelineEntry[]} */
    entries: [],

    route: { page: /** @type {Page} */ ('following'), arg: '' },

    // what I am filtering by
    stageFilter: 'all',
    companyQuery: '',
    partFilter: 'all',
    eventQuery: '',

    // reviewing: what the market said when I looked, and what I have picked but not recorded yet
    /** @type {Map<string, LookState>} */
    looks: new Map(),
    /** @type {Map<string, { moat?: 'holds' | 'in doubt', decision?: 'buy' | 'sell' | 'hold' }>} */
    drafts: new Map(),
    /** @type {Set<string>} companies already reviewed that I opened again */
    reopened: new Set(),
};

let draw = () => {};
/** @param {() => void} listener */
export const onChange = (listener) => { draw = listener; };
export const redraw = () => draw();

/** Reads everything again. A part that fails keeps what it showed before and says why. */
export async function refresh() {
    const [view, broker, entries] = await Promise.allSettled([
        /** @type {Promise<WatchlistView>} */ (api.get('/api/watchlist')),
        /** @type {Promise<BrokerCheck>} */ (api.get('/api/broker')),
        /** @type {Promise<TimelineEntry[]>} */ (api.get('/api/events')),
    ]);
    if (view.status === 'fulfilled') { state.view = view.value; state.viewError = null; } else state.viewError = message(view.reason);
    if (broker.status === 'fulfilled') { state.broker = broker.value; state.brokerError = null; } else { state.broker = null; state.brokerError = message(broker.reason); }
    if (entries.status === 'fulfilled') state.entries = entries.value;
    redraw();
}

/**
 * Does something that changes the record, says how it went, and reads everything again.
 * @param {() => Promise<unknown>} work
 * @param {string} [done] what to say when it worked
 * @returns {Promise<boolean>}
 */
export async function run(work, done) {
    try {
        await work();
        if (done) toast(done, 'good');
        await refresh();
        return true;
    } catch (reason) {
        toast(message(reason), 'bad', 'Not recorded');
        await refresh();
        return false;
    }
}

/**
 * Looks at what the market says about a company. Nothing is recorded.
 * @param {string} symbol
 * @param {boolean} [again] look even if I already have
 */
export async function look(symbol, again = false) {
    const known = state.looks.get(symbol);
    if (known && !again && known.status !== 'error') return;
    state.looks.set(symbol, { status: 'loading' });
    redraw();
    try {
        const value = /** @type {Look} */ (await api.get(`/api/look/${api.seg(symbol)}`));
        state.looks.set(symbol, { status: 'ok', value, at: new Date() });
    } catch (reason) {
        state.looks.set(symbol, { status: 'error', error: message(reason) });
    }
    redraw();
}

/** @param {string} symbol @returns {CompanyRow | undefined} */
export const company = (symbol) => state.view?.companies.find((c) => c.symbol === symbol.trim().toUpperCase());

/** @param {unknown} reason */
export const message = (reason) => (reason instanceof Error ? reason.message : String(reason));

/** @param {Page} page @param {string} [arg] */
export function go(page, arg = '') {
    const target = `#/${page}${arg ? `/${encodeURIComponent(arg)}` : ''}`;
    if (location.hash === target) redraw(); else location.hash = target;
}
