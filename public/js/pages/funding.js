// @ts-check
// Funding: the money the bank sent for orders, and the money facts I noted at the broker.

import { noteDividend, noteMoney, receiveMoneyForOrders } from '../actions.js';
import { button, empty, meter, note, pageHead, sectionHead } from '../components.js';
import { h, icon } from '../dom.js';
import { day, money, time } from '../format.js';
import { state } from '../store.js';

/** @typedef {import('../../../src/projections/watchlistView').FundingLine} FundingLine */
/** @typedef {import('../dom.js').IconName} IconName */

/** @type {Record<FundingLine['kind'], { label: string, icon: IconName }>} */
const KINDS = {
    budget: { label: 'Budget set', icon: 'bank' },
    deposit: { label: 'Deposit seen', icon: 'in' },
    withdrawal: { label: 'Withdrawal seen', icon: 'out' },
    dividend: { label: 'Dividend', icon: 'coin' },
};

export function render() {
    const view = state.view;
    if (!view) return [];
    const { budgetCents, plannedBuyCents, overBudgetCents } = view;
    const hasBudget = budgetCents > 0;
    const left = Math.max(0, budgetCents - plannedBuyCents);

    const budget = h('div', { class: 'card card-pad stack' },
        h('div', null,
            h('div', { class: 'figure-label' }, icon('bank', 15), 'Money for orders'),
            h('div', { class: 'figure-value' }, hasBudget ? money(budgetCents) : 'Not set'),
            h('div', { class: 'figure-sub' }, hasBudget
                ? `The bank sent it${view.budgetReceivedOn ? ` on ${day(view.budgetReceivedOn)}` : ''}.`
                : 'The budget is what the bank sends me to spend on orders.')),
        meter(plannedBuyCents, budgetCents),
        h('div', { class: 'legend' },
            h('span', null, 'Open buys, at their limits ', h('strong', null, money(plannedBuyCents))),
            overBudgetCents > 0
                ? h('span', null, 'Over by ', h('strong', null, money(overBudgetCents)))
                : h('span', null, 'Left ', h('strong', null, money(left)))),
        overBudgetCents > 0 ? note('warn', h('strong', null, 'The open buys go over the budget. '), 'Staying inside it is a suggestion: nothing is refused.') : null);

    const broker = h('div', { class: 'card card-pad stack' },
        h('div', null,
            h('div', { class: 'figure-label' }, icon('ordering', 15), 'Cash at the broker'),
            h('div', { class: 'figure-value' }, state.broker ? money(state.broker.cashCents) : 'Unknown'),
            h('div', { class: 'figure-sub' }, state.broker ? 'As the broker states it right now.' : state.brokerError ?? 'The broker has not answered yet.')),
        h('p', { class: 'faint', style: 'font-size: 12.5px; margin-top: auto' }, 'The broker is the source of truth for cash. This app never moves money.'));

    const ledger = view.funding.slice().reverse();

    return [
        pageHead('Funding', 'The bank sends money to spend on orders. Deposits, withdrawals and dividends are noted as I see them at the broker.',
            button('Set the budget from the bank', { variant: 'primary', icon: 'bank', onClick: (event) => { /** @type {HTMLElement} */ (event.currentTarget).classList.add('busy'); receiveMoneyForOrders(); } })),
        h('div', { class: 'split-2' }, budget, broker),
        h('div', { class: 'section' },
            sectionHead('What I noted', ledger.length || undefined,
                button('Deposit', { small: true, icon: 'in', onClick: () => noteMoney('deposit') }),
                button('Withdrawal', { small: true, icon: 'out', onClick: () => noteMoney('withdrawal') }),
                button('Dividend', { small: true, icon: 'coin', onClick: () => noteDividend() })),
            ledger.length === 0
                ? empty({ icon: 'funding', title: 'No money facts yet', text: 'Set the budget when the bank sends money, and note deposits, withdrawals and dividends as they show up at the broker.' })
                : h('div', { class: 'card table-wrap' }, h('table', { class: 'table' },
                    h('thead', null, h('tr', null, h('th', null, 'Noted'), h('th', null, 'What'), h('th', null, 'Detail'), h('th', { class: 'right' }, 'Amount'))),
                    h('tbody', null, ledger.map(line))))),
    ];
}

/** @param {FundingLine} entry */
function line(entry) {
    const kind = KINDS[entry.kind];
    const sign = entry.kind === 'withdrawal' ? '−' : entry.kind === 'budget' ? '' : '+';
    return h('tr', null,
        h('td', { class: 'nowrap' }, day(entry.at), h('span', { class: 'faint' }, ` · ${time(entry.at)}`)),
        h('td', null, h('span', { class: 'kind' }, icon(kind.icon, 15), kind.label)),
        h('td', { class: 'muted' }, entry.kind === 'dividend' ? h('a', { class: 'symbol', href: `#/following/${encodeURIComponent(entry.symbol ?? '')}` }, entry.symbol)
            : entry.kind === 'budget' ? `the bank sent it on ${day(entry.receivedOn)}` : 'at the broker'),
        h('td', { class: 'right' }, h('span', { class: 'amount' }, `${sign}${money(entry.amountCents)}`)));
}
