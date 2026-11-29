// @ts-check
// How things are written on the screen: money, dates, counts. No business rules here.

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const dayFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const shortDayFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const timeFormat = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });

/** @param {number} cents */
export const money = (cents) => usd.format(cents / 100);

/**
 * What I typed as dollars, in cents. NaN when it is not an amount.
 * @param {FormDataEntryValue | null | undefined} text
 */
export function toCents(text) {
    const cleaned = String(text ?? '').replace(/[$,\s]/g, '');
    if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return NaN;
    return Math.round(Number(cleaned) * 100);
}

/**
 * A whole number I typed. NaN when it is not one.
 * @param {FormDataEntryValue | null | undefined} text
 */
export function toCount(text) {
    const cleaned = String(text ?? '').replace(/[,\s]/g, '');
    return /^\d+$/.test(cleaned) ? Number(cleaned) : NaN;
}

/**
 * A calendar date (2026-11-22) or a moment (2026-11-22T20:31:00.000Z) as "Nov 22, 2026".
 * A calendar date is written as it is; a moment is written in this computer's time zone.
 * @param {string | undefined} value
 * @param {{ year?: boolean }} [options]
 */
export function day(value, options) {
    if (!value) return '';
    const date = toDate(value);
    if (!date) return value;
    return (options?.year === false ? shortDayFormat : dayFormat).format(date);
}

/** @param {string} moment */
export function time(moment) {
    const date = new Date(moment);
    return Number.isNaN(date.getTime()) ? '' : timeFormat.format(date);
}

/** The key that groups moments by local calendar day. @param {string} moment */
export function dayKey(moment) {
    const date = new Date(moment);
    if (Number.isNaN(date.getTime())) return moment;
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** @param {string} value @returns {Date | null} */
function toDate(value) {
    const calendar = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    const date = calendar ? new Date(Number(calendar[1]), Number(calendar[2]) - 1, Number(calendar[3])) : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}

/** @param {number} count @param {string} one @param {string} [many] */
export const plural = (count, one, many = `${one}s`) => `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;

/** @param {number | null} value */
export const ratio = (value) => (value === null ? 'none' : value.toFixed(1));

/**
 * How far a price moved from an earlier one, as "4.2%". Empty when there is nothing to compare.
 * @param {number} nowCents
 * @param {number | undefined} beforeCents
 * @returns {{ direction: 'up' | 'down' | 'flat'; text: string } | null}
 */
export function change(nowCents, beforeCents) {
    if (!beforeCents) return null;
    const percent = ((nowCents - beforeCents) / beforeCents) * 100;
    if (Math.abs(percent) < 0.05) return { direction: 'flat', text: 'unchanged' };
    return { direction: percent > 0 ? 'up' : 'down', text: `${Math.abs(percent).toFixed(1)}%` };
}

/** @param {string} text */
export const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
