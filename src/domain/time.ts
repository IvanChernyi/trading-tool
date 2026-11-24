// Time as the domain sees it: handed in, never read from a clock.

export interface Now {
    at: string;      // ISO-8601 UTC: when it happened, stamped on events
    today: string;   // YYYY-MM-DD: my calendar date
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

// A real calendar date in YYYY-MM-DD form. '2026-02-30' is refused.
export function isDate(value: string): boolean {
    if (!DATE.test(value)) return false;
    const [y, m, d] = value.split('-').map(Number);
    const back = new Date(Date.UTC(y, m - 1, d));
    return back.getUTCFullYear() === y && back.getUTCMonth() === m - 1 && back.getUTCDate() === d;
}
