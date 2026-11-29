// @ts-check
// What stays on screen on every page: the way around, and the four numbers I look at first.

import { meter } from './components.js';
import { h, icon } from './dom.js';
import { day, money, plural } from './format.js';
import { state } from './store.js';

/** @typedef {import('./store.js').Page} Page */
/** @typedef {import('./dom.js').IconName} IconName */

/** @type {{ page: Page, label: string }[]} */
export const PAGES = [
    { page: 'following', label: 'Following' },
    { page: 'reviewing', label: 'Reviewing' },
    { page: 'funding', label: 'Funding' },
    { page: 'ordering', label: 'Ordering' },
    { page: 'checking', label: 'Checking' },
    { page: 'events', label: 'Events' },
];

export function nav() {
    const view = state.view;
    const openOrders = view?.orders.filter((o) => o.status === 'open').length ?? 0;
    const differences = state.broker?.differences.length ?? 0;

    /** @type {Record<Page, { text: string, attention?: boolean, label: string } | null>} */
    const counts = {
        following: view?.companies.length ? { text: String(view.companies.length), label: plural(view.companies.length, 'company', 'companies') } : null,
        reviewing: view?.openReview ? { text: `${view.openReview.reviewed.length}/${view.companies.length}`, label: 'a review is open', attention: true } : null,
        funding: null,
        ordering: openOrders ? { text: String(openOrders), label: `${plural(openOrders, 'order')} waiting for the broker` } : null,
        checking: differences ? { text: String(differences), label: `${plural(differences, 'difference')} with the broker`, attention: true } : null,
        events: null,
    };

    return PAGES.map(({ page, label }) => {
        const count = counts[page];
        return h('a', { href: `#/${page}`, 'aria-current': state.route.page === page ? 'page' : undefined, dataset: { key: `nav:${page}` } },
            icon(/** @type {IconName} */ (page), 18), label,
            count ? h('span', { class: `count ${count.attention ? 'attention' : ''}` }, h('span', { 'aria-hidden': 'true' }, count.text), h('span', { class: 'sr' }, `, ${count.label}`)) : null);
    });
}

/** Four stat tiles. Each is a way into the page that explains it. */
export function glance() {
    const view = state.view;
    if (!view) {
        return [0, 1, 2, 3].map(() => h('div', { class: 'kpi', 'aria-hidden': 'true' },
            h('div', { class: 'skeleton', style: 'height: 14px; width: 90px' }),
            h('div', { class: 'skeleton', style: 'height: 26px; width: 120px; margin-top: 8px' }),
            h('div', { class: 'skeleton', style: 'height: 12px; width: 150px; margin-top: auto' })));
    }

    const stages = { owned: 0, considered: 0, sold: 0 };
    for (const c of view.companies) stages[c.stage] += 1;
    const following = tile('following', 'Following', 'following',
        [String(view.companies.length), h('small', null, view.companies.length === 1 ? 'company' : 'companies')],
        null,
        view.companies.length ? `${stages.owned} owned · ${stages.considered} considered · ${stages.sold} sold` : 'Nothing followed yet');

    const lastClosed = view.reviews.filter((r) => r.closedAt).pop();
    const reviewing = view.openReview
        ? tile('reviewing', 'Review', 'reviewing',
            [`${view.openReview.reviewed.length} of ${view.companies.length}`, h('small', null, 'reviewed')],
            meter(view.openReview.reviewed.length, view.companies.length),
            `Open, as of ${day(view.openReview.reportDate)}`)
        : tile('reviewing', 'Review', 'reviewing',
            lastClosed ? day(lastClosed.reportDate, { year: false }) : 'None yet',
            null,
            lastClosed ? `Last review, closed. ${plural(lastClosed.lines.length, 'company', 'companies')} reviewed` : 'No review has been opened');

    const over = view.overBudgetCents > 0;
    const budget = view.budgetCents > 0 ? money(view.budgetCents) : 'Not set';
    const funding = tile('funding', 'Money for orders', 'funding',
        over ? [icon('alert', 20, 'warn-icon'), budget] : budget,
        meter(view.plannedBuyCents, view.budgetCents),
        over
            ? `Open buys ${money(view.plannedBuyCents)} · over by ${money(view.overBudgetCents)}`
            : `Open buys ${money(view.plannedBuyCents)} · ${money(Math.max(0, view.budgetCents - view.plannedBuyCents))} left`);

    const broker = state.broker;
    const differences = broker?.differences.length ?? 0;
    const checking = !broker
        ? tile('checking', 'Broker check', 'checking', [icon('alert-circle', 20, 'crit-icon'), 'Unreadable'], null, state.brokerError ?? 'The broker has not answered yet')
        : tile('checking', 'Broker check', 'checking',
            differences ? [icon('alert', 20, 'warn-icon'), plural(differences, 'difference')] : [icon('check-circle', 20, 'good-icon'), 'Agrees'],
            null,
            `Cash at the broker ${money(broker.cashCents)}`);

    return [following, reviewing, funding, checking];
}

/**
 * @param {Page} page
 * @param {string} label
 * @param {IconName} iconName
 * @param {import('./dom.js').Child} value
 * @param {import('./dom.js').Child} middle
 * @param {import('./dom.js').Child} sub
 */
const tile = (page, label, iconName, value, middle, sub) => h('a', { class: 'kpi', href: `#/${page}`, dataset: { key: `glance:${page}` } },
    h('div', { class: 'kpi-label' }, icon(iconName, 14), label),
    h('div', { class: 'kpi-value' }, value),
    middle,
    h('div', { class: 'kpi-sub', title: typeof sub === 'string' ? sub : undefined }, sub));

// ---- theme ------------------------------------------------------------------------------------------

const THEMES = /** @type {const} */ (['auto', 'light', 'dark']);

/** @returns {typeof THEMES[number]} */
function theme() {
    const stored = document.documentElement.dataset.theme;
    return stored === 'light' || stored === 'dark' ? stored : 'auto';
}

/** @param {HTMLElement} host */
export function themeButton(host) {
    const paint = () => {
        const now = theme();
        host.replaceChildren(icon(now === 'auto' ? 'auto' : now === 'light' ? 'sun' : 'moon', 15), `Theme: ${now}`);
    };
    host.addEventListener('click', () => {
        const next = THEMES[(THEMES.indexOf(theme()) + 1) % THEMES.length];
        if (next === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = next;
        try { if (next === 'auto') localStorage.removeItem('theme'); else localStorage.setItem('theme', next); } catch { /* private mode */ }
        paint();
    });
    paint();
}
