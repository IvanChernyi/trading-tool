// @ts-check
// Following: every company I own or consider, and a panel with everything recorded about one of them.

import { changeSymbol, followCompany, noteDividend, requestOrder, stopFollowing } from '../actions.js';
import { button, decisionBadge, empty, markBadges, moatBadge, newsList, newsTally, pageHead, sideBadge, stageBadge, statusBadge } from '../components.js';
import { h, icon } from '../dom.js';
import { capital, change, day, money, ratio } from '../format.js';
import { company, go, redraw, state } from '../store.js';

/** @typedef {import('../store.js').CompanyRow} CompanyRow */

const STAGES = /** @type {const} */ (['all', 'owned', 'considered', 'sold']);

export function render() {
    const view = state.view;
    if (!view) return [];
    const all = view.companies;
    const query = state.companyQuery.trim().toLowerCase();
    const shown = all
        .filter((c) => state.stageFilter === 'all' || c.stage === state.stageFilter)
        .filter((c) => !query || `${c.symbol} ${c.name} ${c.reason}`.toLowerCase().includes(query));

    const head = pageHead('Following', 'Every company I own or consider, and why.',
        button('Add a company', { variant: 'primary', icon: 'plus', onClick: () => followCompany() }));

    if (all.length === 0) {
        return [head, empty({
            icon: 'following', title: 'Nothing followed yet',
            text: 'Add the first company I own or consider, with the reason I like it. Reviews, orders and dividends hang off it from then on.',
            action: button('Add a company', { variant: 'primary', icon: 'plus', onClick: () => followCompany() }),
        })];
    }

    const toolbar = h('div', { class: 'toolbar' },
        h('div', { class: 'chips', role: 'group', 'aria-label': 'Filter by stage' }, STAGES.map((stage) => h('button', {
            type: 'button', class: 'chip', 'aria-pressed': String(state.stageFilter === stage), dataset: { key: `stage:${stage}` },
            onClick: () => { state.stageFilter = stage; redraw(); },
        }, capital(stage), h('span', { class: 'tally' }, stage === 'all' ? all.length : all.filter((c) => c.stage === stage).length)))),
        h('label', { class: 'search' }, h('span', { class: 'sr' }, 'Search companies'), icon('search', 15),
            h('input', {
                class: 'input', type: 'search', placeholder: 'Search symbol, name or reason', value: state.companyQuery, dataset: { key: 'company-search' },
                onInput: (/** @type {Event} */ event) => { state.companyQuery = /** @type {HTMLInputElement} */ (event.target).value; redraw(); },
            })));

    const table = shown.length === 0
        ? h('div', { class: 'card empty' }, h('p', null, 'No company matches. '), button('Show all', { small: true, onClick: () => { state.stageFilter = 'all'; state.companyQuery = ''; redraw(); } }))
        : h('div', { class: 'card table-wrap' }, h('table', { class: 'table' },
            h('thead', null, h('tr', null,
                h('th', null, 'Company'), h('th', null, 'Stage'), h('th', { class: 'right' }, 'Shares'), h('th', null, 'Last review'),
                h('th', { class: 'right' }, 'Price'), h('th', { class: 'right' }, 'P/E'), h('th', null, 'Moat'), h('th', null, 'Decision'), h('th', null, 'News'))),
            h('tbody', null, shown.map(row))));

    return [head, toolbar, table];
}

/** @param {CompanyRow} c */
function row(c) {
    const review = c.lastReview;
    const open = () => go('following', c.symbol);
    return h('tr', { class: 'link', onClick: open },
        h('td', { class: 'fill' }, h('div', { class: 'company-cell' },
            h('div', { class: 'line1' },
                h('a', { class: 'symbol', href: `#/following/${encodeURIComponent(c.symbol)}`, onClick: (/** @type {Event} */ e) => e.stopPropagation() }, c.symbol),
                c.name === c.symbol ? null : h('span', { class: 'name' }, c.name)),
            h('div', { class: 'reason', title: c.reason }, c.reason))),
        h('td', { class: 'tight' }, stageBadge(c.stage)),
        h('td', { class: 'right' }, c.shares ? c.shares.toLocaleString('en-US') : h('span', { class: 'faint' }, '0')),
        ...(review
            ? [
                h('td', { class: 'nowrap' }, day(review.reportDate)),
                h('td', { class: 'right' }, money(review.priceCents)),
                h('td', { class: 'right' }, review.pe === null ? h('span', { class: 'faint' }, 'none') : ratio(review.pe)),
                h('td', { class: 'tight' }, moatBadge(review.moat, true)),
                h('td', { class: 'tight' }, decisionBadge(review.decision)),
                h('td', { class: 'tight' }, newsTally(review.news)),
            ]
            : [h('td', { class: 'faint', colspan: 6 }, 'Not reviewed yet')]));
}

// ---- the panel for one company ------------------------------------------------------------------

/** What the side panel shows, or null when no company is picked. */
export function panel() {
    const view = state.view;
    const c = state.route.page === 'following' && state.route.arg ? company(state.route.arg) : undefined;
    if (!view || !c) return null;

    const review = c.lastReview;
    const before = c.reviews.length > 1 ? c.reviews[c.reviews.length - 2] : undefined;
    const moved = review ? change(review.priceCents, before?.priceCents) : null;
    const orders = view.orders.filter((o) => o.symbol === c.symbol).reverse();
    const waiting = orders.filter((o) => o.status === 'open').length;
    const close = () => go('following');

    return [
        h('div', { class: 'drawer-head' },
            h('div', { class: 'stack', style: 'gap: 6px' },
                h('div', { class: 'row' }, h('h2', { class: 'symbol' }, c.symbol), stageBadge(c.stage)),
                c.name === c.symbol ? null : h('div', { class: 'muted' }, c.name)),
            h('button', { type: 'button', class: 'btn btn-ghost btn-icon', 'aria-label': 'Close', onClick: close }, icon('x', 18))),

        h('div', { class: 'drawer-body' },
            h('section', null,
                h('h3', null, 'Why I follow it'),
                h('p', null, c.reason),
                c.since ? h('p', { class: 'faint', style: 'margin-top: 4px; font-size: 12.5px' }, `Following since ${day(c.since)}`) : null),

            h('section', null, h('dl', { class: 'facts' },
                fact('Shares, by my record', c.shares.toLocaleString('en-US'), true),
                fact('Dividends noted', c.dividendsCents ? money(c.dividendsCents) : h('span', { class: 'faint' }, 'none'), true),
                fact('Orders waiting', waiting ? String(waiting) : h('span', { class: 'faint' }, 'none'), true))),

            review
                ? h('section', null,
                    h('h3', null, `Last review · ${day(review.reportDate)}`),
                    h('dl', { class: 'facts', style: 'margin-bottom: 12px' },
                        fact('Price', [money(review.priceCents), moved && before ? delta(moved, `since ${day(before.reportDate, { year: false })}`) : null], true),
                        fact('P/E', review.pe === null ? h('span', { class: 'faint' }, 'none') : ratio(review.pe), true),
                        fact('Moat', moatBadge(review.moat, true)),
                        fact('Decision', decisionBadge(review.decision))),
                    newsList(review.news))
                : h('section', null, h('h3', null, 'Reviews'), h('p', { class: 'faint' }, 'Not reviewed yet. Open a review to look at its numbers and news.')),

            c.reviews.length > 1 ? h('section', null,
                h('h3', null, 'Every review'),
                h('table', { class: 'mini' },
                    h('thead', null, h('tr', null, h('th', null, 'Review'), h('th', { class: 'right' }, 'Price'), h('th', { class: 'right' }, 'P/E'), h('th', null, 'Moat'), h('th', null, 'Decision'))),
                    h('tbody', null, c.reviews.slice().reverse().map((line) => h('tr', null,
                        h('td', null, day(line.reportDate)),
                        h('td', { class: 'right' }, money(line.priceCents)),
                        h('td', { class: 'right' }, line.pe === null ? 'none' : ratio(line.pe)),
                        h('td', null, line.moat === 'holds' ? 'Holds' : 'In doubt'),
                        h('td', null, decisionBadge(line.decision))))))) : null,

            orders.length ? h('section', null,
                h('h3', null, 'Orders'),
                h('table', { class: 'mini' },
                    h('thead', null, h('tr', null, h('th', null, 'Asked'), h('th', null, 'Order'), h('th', null, 'Outcome'))),
                    h('tbody', null, orders.map((o) => h('tr', null,
                        h('td', { class: 'nowrap' }, day(o.requestedAt, { year: false })),
                        h('td', null, h('div', { class: 'row', style: 'gap: 6px' }, sideBadge(o.side), h('span', { class: 'num' }, `${o.quantity} at up to ${money(o.limitCents)}`), ...markBadges(o))),
                        h('td', null, h('div', { class: 'row', style: 'gap: 6px' }, statusBadge(o),
                            o.status === 'completed' && o.completedPriceCents ? h('span', { class: 'num muted' }, `${o.completedQuantity} at ${money(o.completedPriceCents)}`) : null))))))) : null),

        h('div', { class: 'drawer-foot' },
            button('Record an order', { icon: 'ordering', small: true, onClick: () => requestOrder({ symbol: c.symbol }) }),
            button('Note a dividend', { icon: 'coin', small: true, onClick: () => noteDividend(c.symbol) }),
            h('span', { class: 'spacer' }),
            button('Rename', { variant: 'ghost', small: true, onClick: () => changeSymbol(c) }),
            button('Stop following', { variant: 'ghost', small: true, onClick: () => stopFollowing(c) })),
    ];
}

/**
 * @param {string} label
 * @param {import('../dom.js').Child} value
 * @param {boolean} [numeric]
 */
export const fact = (label, value, numeric = false) => h('div', { class: 'fact' }, h('dt', null, label), h('dd', { class: numeric ? 'num' : '' }, value));

/**
 * A price move, in plain ink: whether up is good depends on which side I am on.
 * @param {{ direction: 'up' | 'down' | 'flat', text: string }} moved
 * @param {string} since
 */
export const delta = (moved, since) => h('span', { class: 'delta' },
    moved.direction === 'flat' ? null : icon(moved.direction, 10),
    h('span', { class: 'sr' }, moved.direction === 'flat' ? '' : `${moved.direction} `),
    `${moved.direction === 'flat' ? 'Unchanged' : moved.text} ${since}`);
