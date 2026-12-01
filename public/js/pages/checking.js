// @ts-check
// Checking: where my record and the broker disagree. The broker is the source of truth, so its count is adopted.

import { followCompany, explainDifference, noteSplit } from '../actions.js';
import { button, empty, note, pageHead, sectionHead } from '../components.js';
import { h, icon } from '../dom.js';
import { money, plural } from '../format.js';
import { refresh, state } from '../store.js';

/** @typedef {import('../../../src/projections/differences').ShareDifference} ShareDifference */

export function render() {
    const view = state.view;
    if (!view) return [];
    const head = pageHead('Checking', 'Where my record and the broker disagree. The broker is the source of truth: when they differ, I say why and adopt its count.',
        button('Check again', { icon: 'refresh', onClick: (event) => { /** @type {HTMLElement} */ (event.currentTarget).classList.add('busy'); refresh(); } }));

    const broker = state.broker;
    if (!broker) {
        return [head, note('crit', h('strong', null, 'The broker could not be read. '), state.brokerError ?? 'It has not answered yet.')];
    }

    const differing = new Set(broker.differences.map((d) => d.symbol));
    const mine = new Map(view.companies.map((c) => [c.symbol, c.shares]));
    const held = [...new Set([...broker.positions.map((p) => p.symbol.toUpperCase()), ...view.companies.filter((c) => c.shares > 0).map((c) => c.symbol)])].sort();
    const atBroker = new Map(broker.positions.map((p) => [p.symbol.toUpperCase(), p.shares]));

    return [
        head,
        broker.differences.length === 0
            ? note('good', h('strong', null, 'My record agrees with the broker. '), `Cash at the broker: ${money(broker.cashCents)}.`)
            : note('warn', h('strong', null, `${plural(broker.differences.length, 'difference')} to explain. `), 'Until then my share counts are not the broker\'s.'),

        broker.differences.length ? h('div', { class: 'section' }, sectionHead('Differences', broker.differences.length), broker.differences.map(differenceCard)) : null,

        h('div', { class: 'section' },
            sectionHead('Side by side', held.length || undefined),
            held.length === 0
                ? empty({ icon: 'checking', title: 'No shares on either side', text: 'Neither my record nor the broker holds anything yet.' })
                : h('div', { class: 'card table-wrap' }, h('table', { class: 'table' },
                    h('thead', null, h('tr', null, h('th', null, 'Company'), h('th', { class: 'right' }, 'My record'), h('th', { class: 'right' }, 'The broker'), h('th', null, ''))),
                    h('tbody', null, held.map((symbol) => h('tr', null,
                        h('td', null, mine.has(symbol) ? h('a', { class: 'symbol', href: `#/following/${encodeURIComponent(symbol)}` }, symbol) : h('span', { class: 'symbol' }, symbol)),
                        h('td', { class: 'right' }, mine.has(symbol) ? (mine.get(symbol) ?? 0).toLocaleString('en-US') : h('span', { class: 'faint' }, 'not followed')),
                        h('td', { class: 'right' }, (atBroker.get(symbol) ?? 0).toLocaleString('en-US')),
                        h('td', { class: 'tight' }, differing.has(symbol)
                            ? h('span', { class: 'badge warn' }, icon('alert', 13), 'Differs')
                            : h('span', { class: 'badge good' }, icon('check', 13), 'Agrees')))))))),
    ];
}

/** @param {ShareDifference} d */
function differenceCard(d) {
    return h('article', { class: 'card diff-card' },
        h('div', { class: 'counts' },
            h('span', { class: 'symbol', style: 'font-size: 16px; min-width: 64px' }, d.symbol),
            h('div', { class: 'count-box' }, h('span', null, 'My record'), h('b', null, d.onWatchlist ? d.mine.toLocaleString('en-US') : '–')),
            icon('arrow', 18, 'arrow'),
            h('div', { class: 'count-box' }, h('span', null, 'The broker'), h('b', null, d.broker.toLocaleString('en-US'))),
            d.onWatchlist ? null : h('span', { class: 'muted', style: 'font-size: 13px' }, 'Held at the broker, but I do not follow it.')),
        d.onWatchlist
            ? h('div', { class: 'row' },
                button('It was a split', { small: true, onClick: () => noteSplit(d) }),
                button('Explain and adopt', { small: true, variant: 'primary', onClick: () => explainDifference(d) }))
            : button(`Follow ${d.symbol}`, { small: true, icon: 'plus', onClick: () => followCompany({ symbol: d.symbol }) }));
}
