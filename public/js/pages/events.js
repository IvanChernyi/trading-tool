// @ts-check
// Events: the watchlist's one stream, newest first. Every line is a stored fact; none is ever edited.

import { empty, pageHead } from '../components.js';
import { h, icon } from '../dom.js';
import { capital, day, dayKey, time } from '../format.js';
import { redraw, state } from '../store.js';

/** @typedef {import('../store.js').TimelineEntry} TimelineEntry */

const PARTS = /** @type {const} */ (['all', 'following', 'reviewing', 'funding', 'ordering', 'checking']);

/** Facts I have unfolded, by their place in the stream. @type {Set<number>} */
const unfolded = new Set();

export function render() {
    const all = state.entries;
    const query = state.eventQuery.trim().toLowerCase();
    const shown = all
        .filter((e) => state.partFilter === 'all' || e.part === state.partFilter)
        .filter((e) => !query || `${e.title} ${e.detail} ${e.symbol ?? ''} ${e.event.type}`.toLowerCase().includes(query))
        .slice().reverse();

    const head = pageHead('Events', 'The watchlist\'s one stream: every fact, in the order it was recorded. Nothing is edited or deleted; a correction is another fact.');
    if (all.length === 0) {
        return [head, empty({ icon: 'events', title: 'Nothing has happened yet', text: 'Every company added, review recorded, order requested and difference explained shows up here as a fact.' })];
    }

    const toolbar = h('div', { class: 'toolbar' },
        h('div', { class: 'chips', role: 'group', 'aria-label': 'Filter by part' }, PARTS.map((part) => h('button', {
            type: 'button', class: 'chip', 'aria-pressed': String(state.partFilter === part), dataset: { key: `part:${part}` },
            onClick: () => { state.partFilter = part; redraw(); },
        }, capital(part), h('span', { class: 'tally' }, part === 'all' ? all.length : all.filter((e) => e.part === part).length)))),
        h('label', { class: 'search' }, h('span', { class: 'sr' }, 'Search events'), icon('search', 15),
            h('input', {
                class: 'input', type: 'search', placeholder: 'Search a symbol or a word', value: state.eventQuery, dataset: { key: 'event-search' },
                onInput: (/** @type {Event} */ event) => { state.eventQuery = /** @type {HTMLInputElement} */ (event.target).value; redraw(); },
            })));

    if (shown.length === 0) return [head, toolbar, h('div', { class: 'card empty' }, h('p', null, 'No event matches.'))];

    /** @type {import('../dom.js').Child[]} */
    const lines = [];
    let current = '';
    for (const e of shown) {
        const key = dayKey(e.at);
        if (key !== current) { current = key; lines.push(h('div', { class: 'day' }, day(key))); }
        lines.push(entry(e));
    }
    return [head, toolbar, h('div', { class: 'card' }, lines)];
}

/** @param {TimelineEntry} e */
function entry(e) {
    return h('details', {
        class: 'entry', open: unfolded.has(e.seq),
        onToggle: (/** @type {Event} */ event) => { if (/** @type {HTMLDetailsElement} */ (event.currentTarget).open) unfolded.add(e.seq); else unfolded.delete(e.seq); },
    },
        h('summary', null,
            h('span', { class: 'seq' }, `#${e.seq}`),
            h('span', { class: 'time' }, time(e.at)),
            h('span', { class: 'part-cell' }, h('span', { class: 'badge part' }, capital(e.part))),
            h('span', null, h('span', { class: 'title' }, e.title), e.detail ? h('span', { class: 'detail' }, ` · ${e.detail}`) : null),
            icon('chevron', 14, 'chev')),
        h('div', { class: 'fact-label' }, `The stored fact · ${e.event.type}`),
        h('pre', null, JSON.stringify(e.event, null, 2)));
}
