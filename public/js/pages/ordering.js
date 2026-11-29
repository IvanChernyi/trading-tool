// @ts-check
// Ordering: a record of what I asked the broker for, and what came back. Nothing here reaches the broker.

import { orderClosed, orderCompleted, requestOrder } from '../actions.js';
import { button, empty, markBadges, pageHead, sectionHead, sideBadge, statusBadge } from '../components.js';
import { h } from '../dom.js';
import { day, money, time } from '../format.js';
import { state } from '../store.js';

/** @typedef {import('../../../src/projections/watchlistView').OrderRow} OrderRow */

export function render() {
    const view = state.view;
    if (!view) return [];
    const waiting = view.orders.filter((o) => o.status === 'open').reverse();
    const answered = view.orders.filter((o) => o.status !== 'open').sort((a, b) => (b.closedAt ?? '').localeCompare(a.closedAt ?? ''));

    const head = pageHead('Ordering', 'A record of what I asked the broker for, and what came back. Nothing here reaches the broker: I place every order there myself.',
        button('Record an order request', { variant: 'primary', icon: 'plus', onClick: () => requestOrder() }));

    if (view.orders.length === 0) {
        return [head, empty({
            icon: 'ordering', title: 'No orders recorded yet',
            text: 'After I place an order at the broker, I record it here: the side, the quantity and the limit. When the broker answers, I record that too.',
            action: button('Record an order request', { variant: 'primary', icon: 'plus', onClick: () => requestOrder() }),
        })];
    }

    return [
        head,
        h('div', { class: 'section' },
            sectionHead('Waiting for the broker', waiting.length),
            waiting.length ? waiting.map(waitingCard) : h('div', { class: 'card card-pad muted' }, 'Every order has been answered.')),
        answered.length ? h('div', { class: 'section' },
            sectionHead('Answered', answered.length),
            h('div', { class: 'card table-wrap' }, h('table', { class: 'table' },
                h('thead', null, h('tr', null, h('th', null, 'Asked'), h('th', null, 'Order'), h('th', { class: 'right' }, 'Limit'), h('th', { class: 'right' }, 'Price seen'), h('th', null, 'Notes'), h('th', null, 'Outcome'), h('th', null, 'Answered'))),
                h('tbody', null, answered.map(answeredRow))))) : null,
    ];
}

/** @param {OrderRow} o */
const symbolLink = (o) => h('a', { class: 'symbol', href: `#/following/${encodeURIComponent(o.symbol)}` }, o.symbol);

/** @param {OrderRow} o */
function waitingCard(o) {
    return h('article', { class: 'card order-card' },
        h('div', { class: 'what' },
            h('div', { class: 'line1' }, sideBadge(o.side), h('span', { class: 'num' }, o.quantity.toLocaleString('en-US')), symbolLink(o), ...markBadges(o)),
            h('div', { class: 'line2' },
                h('span', null, 'Limit ', h('b', null, money(o.limitCents))),
                h('span', null, 'Saw ', h('b', null, money(o.priceSeenCents))),
                h('span', null, 'Up to ', h('b', null, money(o.quantity * o.limitCents))),
                h('span', null, `Asked ${day(o.requestedAt, { year: false })}, ${time(o.requestedAt)}`),
                h('span', { class: 'faint mono' }, `#${o.orderId}`))),
        h('div', { class: 'answers', role: 'group', 'aria-label': `What the broker answered for ${o.side} ${o.quantity} ${o.symbol}` },
            button('Completed', { small: true, icon: 'check', onClick: () => orderCompleted(o) }),
            button('Expired', { small: true, icon: 'clock', onClick: () => orderClosed(o, 'expire') }),
            button('I cancelled it', { small: true, variant: 'ghost', onClick: () => orderClosed(o, 'cancel') })));
}

/** @param {OrderRow} o */
function answeredRow(o) {
    return h('tr', null,
        h('td', { class: 'nowrap' }, day(o.requestedAt, { year: false })),
        h('td', null, h('div', { class: 'row', style: 'gap: 8px; flex-wrap: nowrap' }, sideBadge(o.side), h('span', { class: 'num' }, o.quantity.toLocaleString('en-US')), symbolLink(o))),
        h('td', { class: 'right' }, money(o.limitCents)),
        h('td', { class: 'right' }, money(o.priceSeenCents)),
        h('td', null, o.offList || o.offCycle ? h('div', { class: 'row', style: 'gap: 6px' }, ...markBadges(o)) : h('span', { class: 'faint' }, 'none')),
        h('td', null, h('div', { class: 'row', style: 'gap: 8px' }, statusBadge(o),
            o.status === 'completed' && o.completedPriceCents ? h('span', { class: 'num muted' }, `${o.completedQuantity.toLocaleString('en-US')} at ${money(o.completedPriceCents)}`) : null)),
        h('td', { class: 'nowrap muted' }, o.closedAt ? day(o.closedAt, { year: false }) : ''));
}
