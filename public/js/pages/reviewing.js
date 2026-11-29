// @ts-check
// Reviewing: look at each company (price, P/E, news), conclude (moat, decision), close. A closed review never changes.

import { closeReview, openReview, recordReview } from '../actions.js';
import { button, decisionBadge, empty, meter, moatBadge, newsList, newsTally, note, pageHead, sectionHead, segmented, stageBadge } from '../components.js';
import { h, icon } from '../dom.js';
import { change, day, money, plural, ratio, time } from '../format.js';
import { go, look, redraw, state } from '../store.js';
import { delta, fact } from './following.js';

/** @typedef {import('../store.js').CompanyRow} CompanyRow */
/** @typedef {import('../../../src/projections/watchlistView').ReviewRecord} ReviewRecord */
/** @typedef {import('../../../src/projections/watchlistView').ReviewLine} ReviewLine */

/** Reviews I have unfolded, by the moment they were opened. @type {Set<string>} */
const unfolded = new Set();

/** Looks at the market for every company still to review. Called after the page is drawn. */
export function prepare() {
    const view = state.view;
    if (!view?.openReview) return;
    const reviewed = new Set(view.openReview.reviewed);
    for (const c of view.companies) {
        if ((!reviewed.has(c.symbol) || state.reopened.has(c.symbol)) && !state.looks.has(c.symbol)) look(c.symbol);
    }
}

export function render() {
    const view = state.view;
    if (!view) return [];
    const past = view.reviews.filter((r) => r.closedAt).reverse();
    const history = past.length
        ? h('div', { class: 'section' }, sectionHead('Closed reviews', past.length), past.map(record))
        : null;

    const open = view.openReview;
    if (!open) {
        const head = pageHead('Reviewing', 'A review looks at every company: its price, its P/E, the news and the moat, and ends with a decision. Once closed, it never changes.',
            button('Open a review', { variant: 'primary', icon: 'reviewing', onClick: openReview, disabled: view.companies.length === 0 }));
        if (view.companies.length === 0) {
            return [head, empty({ icon: 'reviewing', title: 'Nothing to review yet', text: 'A review goes through the companies I follow. Add one first.', action: button('Go to Following', { onClick: () => go('following') }) }), history];
        }
        if (!past.length) {
            return [head, empty({
                icon: 'reviewing', title: 'No review yet',
                text: `Opening one starts a pass over ${plural(view.companies.length, 'company', 'companies')}. For each I see what the market says, then record whether the moat holds and what I decide.`,
                action: button('Open a review', { variant: 'primary', icon: 'reviewing', onClick: openReview }),
            })];
        }
        return [head, note('info', 'No review is open. The decisions of the last one stand until the next one opens.'), history];
    }

    const reviewed = new Set(open.reviewed);
    const current = view.reviews[view.reviews.length - 1];
    const toDo = view.companies.filter((c) => !reviewed.has(c.symbol));
    const finished = view.companies.filter((c) => reviewed.has(c.symbol));
    const total = view.companies.length;

    return [
        pageHead(`Review of ${day(open.reportDate)}`, 'For each company: see what the market says, then record whether the moat holds and what I decide.',
            button('Close the review', { variant: toDo.length ? undefined : 'primary', icon: 'check', onClick: closeReview })),

        h('div', { class: 'card review-bar' },
            h('span', { class: 'badge open' }, h('span', { class: 'dot' }), 'Open'),
            h('div', { class: 'progress' },
                h('div', { class: 'progress-text' },
                    h('strong', null, `${finished.length} of ${total} reviewed`),
                    h('span', { class: 'muted' }, toDo.length ? `${toDo.map((c) => c.symbol).slice(0, 6).join(', ')}${toDo.length > 6 ? '…' : ''} to go` : 'Nothing left to review')),
                meter(finished.length, total))),

        total === 0 ? note('info', 'Nothing is followed, so there is nothing to review.') : null,
        toDo.map((c) => reviewCard(c, undefined)),
        finished.length ? h('div', { class: 'section' },
            sectionHead('Reviewed', finished.length),
            finished.map((c) => {
                const line = current?.lines.find((l) => l.symbol === c.symbol);
                return state.reopened.has(c.symbol) || !line ? reviewCard(c, line) : doneCard(c, line);
            })) : null,
        history,
    ];
}

/** @param {CompanyRow} c */
const who = (c) => h('div', { class: 'who' },
    h('div', { class: 'line1' },
        h('a', { class: 'symbol', href: `#/following/${encodeURIComponent(c.symbol)}` }, c.symbol),
        c.name === c.symbol ? null : h('span', { class: 'muted' }, c.name),
        stageBadge(c.stage),
        c.shares ? h('span', { class: 'faint num', style: 'font-size: 13px' }, plural(c.shares, 'share')) : null),
    h('div', { class: 'reason' }, c.reason));

/**
 * A company still to review, or one I opened again.
 * @param {CompanyRow} c
 * @param {ReviewLine | undefined} already what this review already says about it
 */
function reviewCard(c, already) {
    const draft = state.drafts.get(c.symbol) ?? {};
    const seen = state.looks.get(c.symbol);
    // the review to compare with: the one before this review, not this review's own earlier line
    const before = already ? c.reviews[c.reviews.length - 2] : c.lastReview;
    const pick = (/** @type {Partial<typeof draft>} */ choice) => { state.drafts.set(c.symbol, { ...draft, ...choice }); redraw(); };

    return h('article', { class: 'card review-card', 'aria-label': `Review ${c.symbol}` },
        h('div', { class: 'review-head' }, who(c),
            already
                ? button('Keep what I recorded', { small: true, variant: 'ghost', onClick: () => { state.reopened.delete(c.symbol); state.drafts.delete(c.symbol); redraw(); } })
                : before ? h('span', { class: 'row muted', style: 'font-size: 13px' }, `Last time, ${day(before.reportDate, { year: false })}:`, decisionBadge(before.decision)) : h('span', { class: 'badge' }, 'First review')),

        lookBlock(c, seen, before),

        h('div', { class: 'conclude' },
            h('div', { class: 'field' }, h('span', { class: 'label' }, 'The moat'),
                segmented({ name: `moat-${c.symbol}`, label: `The moat of ${c.symbol}`, value: draft.moat, options: [{ value: 'holds', label: 'Holds' }, { value: 'in doubt', label: 'In doubt' }], onChange: (moat) => pick({ moat: /** @type {'holds' | 'in doubt'} */ (moat) }) })),
            h('div', { class: 'field' }, h('span', { class: 'label' }, 'My decision'),
                segmented({ name: `decision-${c.symbol}`, label: `My decision on ${c.symbol}`, value: draft.decision, options: [{ value: 'buy', label: 'Buy' }, { value: 'hold', label: 'Hold' }, { value: 'sell', label: 'Sell' }], onChange: (decision) => pick({ decision: /** @type {'buy' | 'sell' | 'hold'} */ (decision) }) })),
            button(already ? 'Record again' : 'Record the review', {
                variant: 'primary', key: `record:${c.symbol}`, disabled: !draft.moat || !draft.decision,
                title: !draft.moat || !draft.decision ? 'Pick the moat and the decision first' : undefined,
                onClick: (event) => { /** @type {HTMLElement} */ (event.currentTarget).classList.add('busy'); recordReview(c.symbol); },
            })));
}

/**
 * What the market says right now. Nothing here is recorded until I conclude.
 * @param {CompanyRow} c
 * @param {import('../store.js').LookState | undefined} seen
 * @param {ReviewLine | undefined} before
 */
function lookBlock(c, seen, before) {
    if (!seen || seen.status === 'loading') {
        return h('div', { class: 'look', 'aria-busy': 'true' },
            h('div', null, h('h3', null, 'The numbers'), h('div', { class: 'skeleton', style: 'height: 22px; width: 120px' }), h('div', { class: 'skeleton', style: 'height: 14px; width: 170px; margin-top: 10px' })),
            h('div', null, h('h3', null, 'The news'), h('div', { class: 'skeleton', style: 'height: 14px; width: 90%' }), h('div', { class: 'skeleton', style: 'height: 14px; width: 70%; margin-top: 10px' })));
    }
    if (seen.status === 'error') {
        return note('crit', h('strong', null, 'Could not look at the market. '), seen.error, ' ',
            h('button', { type: 'button', class: 'btn btn-sm', style: 'margin-left: 6px', onClick: () => look(c.symbol, true) }, 'Try again'));
    }
    const { priceCents, pe, news } = seen.value;
    const moved = change(priceCents, before?.priceCents);
    return h('div', { class: 'look' },
        h('div', null,
            h('h3', null, 'The numbers'),
            h('dl', { class: 'facts', style: 'grid-template-columns: 1fr 1fr' },
                fact('Price', money(priceCents), true),
                fact('P/E', pe === null ? h('span', { class: 'faint' }, 'none') : ratio(pe), true)),
            before ? h('p', { class: 'muted', style: 'font-size: 12.5px; margin-top: 8px' },
                `${day(before.reportDate, { year: false })}: ${money(before.priceCents)}, P/E ${before.pe === null ? 'none' : ratio(before.pe)}`,
                moved ? [' · ', delta(moved, 'since then')] : null) : null,
            h('div', { class: 'seen' }, icon('clock', 13), `Seen at ${time(seen.at.toISOString())}`,
                h('button', { type: 'button', onClick: () => look(c.symbol, true) }, 'Look again'))),
        h('div', null, h('h3', null, 'The news'), newsList(news)));
}

/** A company this review has already covered. @param {CompanyRow} c @param {ReviewLine} line */
function doneCard(c, line) {
    return h('article', { class: 'card review-card done' },
        h('div', { class: 'review-head' }, who(c),
            h('div', { class: 'row' }, moatBadge(line.moat), decisionBadge(line.decision))),
        h('div', { class: 'row between' },
            h('div', { class: 'row muted', style: 'font-size: 13px; gap: 14px' },
                h('span', { class: 'num' }, money(line.priceCents)),
                h('span', { class: 'num' }, line.pe === null ? 'No P/E' : `P/E ${ratio(line.pe)}`),
                h('span', { class: 'row', style: 'gap: 6px' }, 'News', newsTally(line.news)),
                h('span', { class: 'faint' }, `recorded ${time(line.at)}`)),
            button('Review again', { small: true, variant: 'ghost', onClick: () => { state.reopened.add(c.symbol); redraw(); } })));
}

/** A closed review, folded until I open it. @param {ReviewRecord} review */
function record(review) {
    const tally = (/** @type {'buy' | 'sell' | 'hold'} */ decision) => review.lines.filter((l) => l.decision === decision).length;
    return h('details', {
        class: 'card disclosure', open: unfolded.has(review.openedAt),
        onToggle: (/** @type {Event} */ event) => { if (/** @type {HTMLDetailsElement} */ (event.currentTarget).open) unfolded.add(review.openedAt); else unfolded.delete(review.openedAt); },
    },
        h('summary', null,
            icon('chevron', 16, 'chev'),
            h('span', { class: 'title' }, day(review.reportDate)),
            h('span', { class: 'meta' }, `${plural(review.lines.length, 'company', 'companies')} reviewed`),
            h('span', { class: 'spacer' }),
            /** @type {const} */ (['buy', 'sell', 'hold']).filter((d) => tally(d) > 0).map((d) => h('span', { class: `badge ${d}` }, icon(d === 'buy' ? 'plus' : d === 'sell' ? 'minus' : 'equal', 13), `${tally(d)} ${d}`))),
        review.lines.length === 0
            ? h('p', { class: 'faint', style: 'padding: 14px 18px' }, 'Closed without reviewing a company.')
            : h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
                h('thead', null, h('tr', null, h('th', null, 'Company'), h('th', { class: 'right' }, 'Price'), h('th', { class: 'right' }, 'P/E'), h('th', null, 'Moat'), h('th', null, 'Decision'), h('th', null, 'News'))),
                h('tbody', null, review.lines.map((line) => h('tr', null,
                    h('td', null, h('span', { class: 'symbol' }, line.symbol)),
                    h('td', { class: 'right' }, money(line.priceCents)),
                    h('td', { class: 'right' }, line.pe === null ? h('span', { class: 'faint' }, 'none') : ratio(line.pe)),
                    h('td', { class: 'tight' }, moatBadge(line.moat, true)),
                    h('td', { class: 'tight' }, decisionBadge(line.decision)),
                    h('td', null, line.news.length ? h('ul', { class: 'stack', style: 'gap: 2px; font-size: 13px' }, line.news.map((item) => h('li', { class: 'row', style: 'gap: 6px; flex-wrap: nowrap' },
                        h('span', { class: `tone ${item.positive ? 'pos' : 'neg'}` }, icon(item.positive ? 'up' : 'down', 11)), h('span', null, item.name), h('span', { class: 'faint nowrap' }, `· ${item.impact}`)))) : h('span', { class: 'faint' }, 'none'))))))));
}
