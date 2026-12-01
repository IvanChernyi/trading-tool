// @ts-check
// The entry: reads the address, draws the page for it, and draws again whenever something changes.

import { button, note } from './components.js';
import { h, mount } from './dom.js';
import * as checking from './pages/checking.js';
import * as events from './pages/events.js';
import * as following from './pages/following.js';
import * as funding from './pages/funding.js';
import * as ordering from './pages/ordering.js';
import * as reviewing from './pages/reviewing.js';
import { glance, nav, PAGES, themeButton } from './shell.js';
import { go, onChange, refresh, state } from './store.js';

/** @typedef {import('./store.js').Page} Page */

/** @type {Record<Page, { render: () => import('./dom.js').Child }>} */
const pages = { following, reviewing, funding, ordering, checking, events };

/** @param {string} id */
const el = (id) => /** @type {HTMLElement} */ (document.getElementById(id));
const main = el('main');
const panel = /** @type {HTMLDialogElement} */ (el('panel'));

/** The address is #/page or #/page/argument. */
function readAddress() {
    const [, page = '', arg = ''] = location.hash.split('/');
    const known = /** @type {Page} */ (page in pages ? page : 'following');
    const changedPage = known !== state.route.page;
    state.route = { page: known, arg: safeDecode(arg) };
    return changedPage;
}

/** @param {string} text */
function safeDecode(text) {
    try { return decodeURIComponent(text); } catch { return text; }
}

function draw() {
    mount(el('nav'), nav());
    mount(el('glance'), glance());

    if (!state.view) {
        mount(main, state.viewError
            ? note('crit', h('strong', null, 'The watchlist could not be read. '), state.viewError, ' ', button('Try again', { small: true, onClick: refresh }))
            : h('div', { class: 'card card-pad stack', 'aria-busy': 'true' }, [70, 90, 60].map((width) => h('div', { class: 'skeleton', style: `height: 16px; width: ${width}%` }))));
        return;
    }

    mount(main, [
        state.viewError ? note('crit', h('strong', null, 'The server is not answering. '), 'This is what was last read. ', button('Try again', { small: true, onClick: refresh })) : null,
        pages[state.route.page].render(),
    ]);
    drawPanel();
    document.title = `${PAGES.find((p) => p.page === state.route.page)?.label ?? 'Watchlist'} · Watchlist`;
    if (state.route.page === 'reviewing') reviewing.prepare();
}

/** The side panel is one dialog that stays in the page; it opens when the address names a company. */
function drawPanel() {
    const content = following.panel();
    if (content) {
        mount(panel, content);
        if (!panel.open) panel.showModal();
    } else if (panel.open) {
        panel.close();
    }
}

panel.addEventListener('close', () => panel.replaceChildren());
// Escape closes the panel, so the address stops naming the company. Only then: when the page itself closes
// the panel (a company that has just been renamed is gone under its old symbol), the address is left alone.
panel.addEventListener('cancel', () => go('following'));
panel.addEventListener('click', (event) => { if (event.target === panel) go('following'); });   // a click on the dimmed page behind

window.addEventListener('hashchange', () => {
    const changedPage = readAddress();
    draw();
    if (changedPage) { window.scrollTo({ top: 0 }); main.focus({ preventScroll: true }); }
});

// The outside world is two files I edit by hand, so coming back to the window is a reason to read again.
let lastRead = 0;
async function readAgain() {
    if (Date.now() - lastRead < 3000) return;
    lastRead = Date.now();
    await refresh();
}
window.addEventListener('focus', readAgain);

el('skip').addEventListener('click', (event) => { event.preventDefault(); main.focus(); });
themeButton(el('theme'));

onChange(draw);
readAddress();
draw();
readAgain();
