// @ts-check
// The small parts every page is built from: buttons, badges, news, dialogs, toasts.
// A status colour never stands alone: every badge carries an icon or a dot, and a word.

import { h, icon } from './dom.js';
import { capital, day } from './format.js';

/** @typedef {import('./dom.js').Child} Child */
/** @typedef {import('./dom.js').IconName} IconName */
/** @typedef {import('../../src/domain/news').NewsItem} NewsItem */
/** @typedef {import('../../src/projections/watchlistView').OrderRow} OrderRow */

/**
 * @param {Child} label
 * @param {{ variant?: 'primary' | 'ghost' | 'danger', icon?: IconName, small?: boolean, onClick?: (event: MouseEvent) => void,
 *           type?: 'button' | 'submit', key?: string, disabled?: boolean, title?: string, block?: boolean }} [options]
 */
export function button(label, options = {}) {
    const classes = ['btn', options.variant ? `btn-${options.variant}` : '', options.small ? 'btn-sm' : '', options.block ? 'btn-block' : ''];
    return h('button', {
        type: options.type ?? 'button', class: classes.filter(Boolean).join(' '), onClick: options.onClick,
        disabled: options.disabled, title: options.title, dataset: options.key ? { key: options.key } : undefined,
    }, options.icon ? icon(options.icon, options.small ? 14 : 16) : null, label);
}

/**
 * The top of a page: what it is, in a line, and the main thing to do there.
 * @param {string} title
 * @param {Child} text
 * @param {...Child} actions
 */
export const pageHead = (title, text, ...actions) => h('div', { class: 'page-head' },
    h('div', null, h('h1', null, title), h('p', null, text)),
    h('div', { class: 'page-actions' }, ...actions));

/**
 * @param {string} title
 * @param {Child} [tally]
 * @param {...Child} actions
 */
export const sectionHead = (title, tally, ...actions) => h('div', { class: 'section-head' },
    h('h2', null, title, tally === undefined || tally === null ? null : [' ', h('span', { class: 'tally' }, tally)]),
    actions.length ? h('div', { class: 'row' }, ...actions) : null);

/** @param {'owned' | 'considered' | 'sold'} stage */
export const stageBadge = (stage) => h('span', { class: `badge ${stage}` }, h('span', { class: 'dot' }), capital(stage));

/** @type {Record<'buy' | 'sell' | 'hold', IconName>} */
const DECISION_ICON = { buy: 'plus', sell: 'minus', hold: 'equal' };

/** @param {'buy' | 'sell' | 'hold'} decision */
export const decisionBadge = (decision) => h('span', { class: `badge ${decision}` }, icon(DECISION_ICON[decision], 13), capital(decision));

/** @param {'buy' | 'sell'} side */
export const sideBadge = (side) => h('span', { class: `badge ${side}` }, icon(DECISION_ICON[side], 13), capital(side));

/**
 * @param {'holds' | 'in doubt'} moat
 * @param {boolean} [short] under a column already headed "Moat"
 */
export const moatBadge = (moat, short = false) => moat === 'holds'
    ? h('span', { class: 'badge' }, icon('shield', 13), short ? 'Holds' : 'Moat holds')
    : h('span', { class: 'badge warn' }, icon('alert', 13), short ? 'In doubt' : 'Moat in doubt');

/** @param {OrderRow} order */
export function statusBadge(order) {
    if (order.status === 'open') return h('span', { class: 'badge open' }, h('span', { class: 'dot' }), 'Waiting for the broker');
    if (order.status === 'completed') {
        const inPart = order.completedQuantity < order.quantity;
        return h('span', { class: 'badge good' }, icon('check', 13), inPart ? 'Completed in part' : 'Completed');
    }
    return h('span', { class: 'badge' }, icon(order.status === 'expired' ? 'clock' : 'x', 13), capital(order.status));
}

/** The two suggestions an order can go against. They are notes, not errors. @param {OrderRow} order */
export function markBadges(order) {
    return [
        order.offList ? h('span', { class: 'badge warn', title: 'The company was not on the watchlist when I asked.' }, icon('flag', 13), 'Off the list') : null,
        order.offCycle ? h('span', { class: 'badge warn', title: 'The latest review did not decide this.' }, icon('flag', 13), 'Between reviews') : null,
    ];
}

/** @param {'low' | 'medium' | 'high'} level */
export function impact(level) {
    const lit = { low: 1, medium: 2, high: 3 }[level];
    return h('span', { class: 'impact', title: `How much it affects the quality of the stock: ${level}` },
        h('span', { class: 'bars' }, [1, 2, 3].map((n) => h('i', { class: n <= lit ? 'on' : '' }))),
        `${capital(level)} impact`);
}

/** @param {NewsItem[]} news */
export function newsList(news) {
    if (news.length === 0) return h('p', { class: 'faint' }, 'No news came with this look.');
    return h('ul', { class: 'news' }, news.map((item) => h('li', null,
        h('span', { class: `mark ${item.positive ? 'pos' : 'neg'}` }, icon(item.positive ? 'up' : 'down', 12), h('span', { class: 'sr' }, item.positive ? 'Good news: ' : 'Bad news: ')),
        h('div', { class: 'what' }, h('div', null, item.name), h('div', { class: 'when' }, day(item.date))),
        impact(item.impact))));
}

/** How many good and bad items, as two small counts. @param {NewsItem[]} news */
export function newsTally(news) {
    if (news.length === 0) return h('span', { class: 'faint' }, 'none');
    const good = news.filter((item) => item.positive).length;
    const bad = news.length - good;
    return h('span', { class: 'tones' },
        h('span', { class: 'tone pos', title: `${good} good` }, icon('up', 11), good, h('span', { class: 'sr' }, ' good')),
        h('span', { class: 'tone neg', title: `${bad} bad` }, icon('down', 11), bad, h('span', { class: 'sr' }, ' bad')));
}

/**
 * @param {{ icon: IconName, title: string, text: Child, action?: Child }} options
 */
export const empty = (options) => h('div', { class: 'card empty' },
    h('div', { class: 'empty-icon' }, icon(options.icon, 22)),
    h('h3', null, options.title),
    h('p', null, options.text),
    options.action ?? null);

/**
 * @param {'info' | 'warn' | 'good' | 'crit'} kind
 * @param {...Child} content
 */
export function note(kind, ...content) {
    /** @type {Record<typeof kind, IconName>} */
    const icons = { info: 'info', warn: 'alert', good: 'check-circle', crit: 'alert-circle' };
    return h('div', { class: `note ${kind === 'info' ? '' : kind}` }, icon(icons[kind], 16), h('div', null, ...content));
}

/**
 * A few choices where exactly one is picked: radios, drawn as one control.
 * @param {{ name: string, label: string, options: { value: string, label: string }[], value: string | undefined, onChange?: (value: string) => void }} config
 */
export function segmented(config) {
    return h('div', { class: 'seg', role: 'radiogroup', 'aria-label': config.label },
        config.options.map((option) => h('label', null,
            h('input', {
                type: 'radio', name: config.name, value: option.value, checked: option.value === config.value,
                dataset: { key: `${config.name}:${option.value}` },
                onChange: () => config.onChange?.(option.value),
            }),
            h('span', null, option.label))));
}

/**
 * @param {string} label
 * @param {HTMLElement} control
 * @param {string} [hint]
 */
export function field(label, control, hint) {
    const id = control.id || `f-${++fieldCount}`;
    const target = control.matches('input, select, textarea') ? control : control.querySelector('input, select, textarea');
    if (target && !target.id) target.id = id;
    return h('div', { class: 'field' }, h('label', { for: target?.id ?? id }, label), control, hint ? h('span', { class: 'hint' }, hint) : null);
}
let fieldCount = 0;

/** @param {Record<string, any>} props */
export const input = (props) => h('input', { class: 'input', autocomplete: 'off', ...props });

/** An amount in dollars. @param {Record<string, any>} props */
export const moneyInput = (props) => h('div', { class: 'input-money' }, input({ inputmode: 'decimal', placeholder: '0.00', ...props }));

/** A thin bar: how much of a limit is used. @param {number} used @param {number} limit */
export function meter(used, limit) {
    const over = used > limit;
    const share = limit > 0 ? Math.min(1, used / limit) : used > 0 ? 1 : 0;
    return h('div', { class: `meter ${over ? 'over' : ''} ${used === 0 ? 'zero' : ''}`, role: 'presentation' }, h('span', { style: `width: ${(share * 100).toFixed(1)}%` }));
}

// ---- toasts ---------------------------------------------------------------------------------------

/**
 * @param {string} text
 * @param {'good' | 'bad'} [kind]
 * @param {string} [title]
 */
export function toast(text, kind = 'good', title) {
    const host = document.getElementById('toasts');
    if (!host) return;
    const close = () => item.remove();
    const item = h('div', { class: `toast ${kind}`, role: kind === 'bad' ? 'alert' : 'status' },
        icon(kind === 'good' ? 'check-circle' : 'alert-circle', 18, 'kind'),
        h('div', { class: 'text' }, title ? h('b', null, title) : null, text),
        h('button', { type: 'button', 'aria-label': 'Dismiss', onClick: close }, icon('x', 14)));
    host.append(item);
    while (host.children.length > 4) host.firstElementChild?.remove();
    setTimeout(close, kind === 'good' ? 4500 : 9000);
}

// ---- dialogs --------------------------------------------------------------------------------------

/**
 * A dialog with a form. `submit` gets the form's values and does the work; if it throws, the dialog stays open
 * and shows the reason. If it returns, the dialog closes.
 * @param {{ title: string, lead?: Child, body?: Child, submitLabel: string, danger?: boolean,
 *           submit: (values: Record<string, string>) => Promise<void> }} config
 */
export function openDialog(config) {
    const error = h('div', { class: 'error', role: 'alert', hidden: true });
    const submitButton = button(config.submitLabel, { variant: config.danger ? 'danger' : 'primary', type: 'submit' });
    const cancelButton = button('Cancel', { variant: 'ghost', onClick: () => dialog.close() });

    const form = h('form', {
        method: 'dialog', novalidate: true,
        onSubmit: async (/** @type {SubmitEvent} */ event) => {
            event.preventDefault();
            const values = /** @type {Record<string, string>} */ (Object.fromEntries(new FormData(/** @type {HTMLFormElement} */ (form))));
            error.hidden = true;
            submitButton.classList.add('busy');
            try {
                await config.submit(values);
                dialog.close();
            } catch (reason) {
                error.replaceChildren(icon('alert-circle', 16), h('span', null, reason instanceof Error ? reason.message : String(reason)));
                error.hidden = false;
            } finally {
                submitButton.classList.remove('busy');
            }
        },
    },
        h('div', null, h('h2', null, config.title), config.lead ? h('p', { class: 'lead' }, config.lead) : null),
        config.body ?? null,
        error,
        h('div', { class: 'actions' }, cancelButton, submitButton));

    const dialog = /** @type {HTMLDialogElement} */ (h('dialog', { class: 'modal', onClose: () => dialog.remove() }, form));
    document.body.append(dialog);
    dialog.showModal();
    // With nothing to type, the cursor starts on the answer: the way out when the step cannot be taken back lightly.
    if (!form.querySelector('[autofocus]')) (config.danger ? cancelButton : submitButton).focus();
    return dialog;
}

/** Thrown by a form when what was typed cannot be used; the dialog shows it. @param {string} message @returns {never} */
export function invalid(message) {
    throw new Error(message);
}
