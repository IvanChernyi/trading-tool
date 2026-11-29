// @ts-check
// Building blocks for the page: elements, icons, and a way to redraw without losing the cursor.

/** @typedef {string | number | Node | null | undefined | false | Child[]} Child */

/**
 * Makes an element. `on…` props are listeners, `class` and `dataset` are what they say,
 * a few props are set as properties, everything else is an attribute.
 * @param {string} tag
 * @param {Record<string, any> | null} [props]
 * @param {...Child} children
 * @returns {HTMLElement}
 */
export function h(tag, props, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props ?? {})) {
        if (value === false || value === null || value === undefined) continue;
        if (key === 'class') el.className = value;
        else if (key === 'dataset') Object.assign(el.dataset, value);
        else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
        else if (PROPERTIES.has(key)) /** @type {any} */ (el)[key] = value;
        else el.setAttribute(key, value === true ? '' : String(value));
    }
    append(el, children);
    return el;
}

const PROPERTIES = new Set(['value', 'checked', 'disabled', 'hidden', 'open', 'selected', 'textContent']);

/** @param {Element | DocumentFragment} parent @param {Child} child */
function append(parent, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) { for (const one of child) append(parent, one); return; }
    parent.append(child instanceof Node ? child : document.createTextNode(String(child)));
}

/**
 * Replaces what a container shows. If the cursor was inside, it goes back to the element with the same data-key.
 * @param {Element} container
 * @param {Child} content
 */
export function mount(container, content) {
    const active = document.activeElement;
    const key = active instanceof HTMLElement && container.contains(active) ? active.dataset.key : undefined;
    const caret = active instanceof HTMLInputElement && key ? [active.selectionStart, active.selectionEnd] : null;

    const fragment = document.createDocumentFragment();
    append(fragment, content);
    container.replaceChildren(fragment);

    const hadCursor = active instanceof HTMLElement && !active.isConnected;
    const next = key ? container.querySelector(`[data-key="${CSS.escape(key)}"]`) : null;
    if (!(next instanceof HTMLElement)) {
        // the element is gone: keep the cursor in the same region, so Tab carries on from there
        if (hadCursor && container instanceof HTMLElement && container.hasAttribute('tabindex')) container.focus({ preventScroll: true });
        return;
    }
    next.focus({ preventScroll: true });
    if (caret && next instanceof HTMLInputElement) {
        try { next.setSelectionRange(caret[0], caret[1]); } catch { /* not a text input */ }
    }
}

// Icons: 24 × 24, drawn with strokes. Each entry is the inside of an <svg>.
const ICONS = {
    following: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
    reviewing: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4.5V3h6v1.5M9 13l2.2 2.2L15.5 11"/>',
    funding: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 9.5v5M18 9.5v5"/>',
    ordering: '<path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4"/>',
    checking: '<path d="M5 9h14M5 15h14M15.5 5l-7 14"/>',
    events: '<path d="M6 4v16M10.5 7H20M10.5 12H20M10.5 17H17"/><circle cx="6" cy="7" r="1.6" fill="currentColor"/><circle cx="6" cy="12" r="1.6" fill="currentColor"/><circle cx="6" cy="17" r="1.6" fill="currentColor"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    equal: '<path d="M6 9.5h12M6 14.5h12"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    'check-circle': '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.8 2.8L16 9.8"/>',
    alert: '<path d="M12 4l9 15.5H3L12 4z"/><path d="M12 10v4.5M12 17.2v.3"/>',
    'alert-circle': '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16v.4"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.6v.4"/>',
    chevron: '<path d="M9 5.5l6.5 6.5L9 18.5"/>',
    arrow: '<path d="M4 12h16M14 6l6 6-6 6"/>',
    up: '<path d="M12 5.5l7 12H5l7-12z" fill="currentColor"/>',
    down: '<path d="M12 18.5l7-12H5l7 12z" fill="currentColor"/>',
    flag: '<path d="M5.5 21V4M5.5 5h11l-2.2 3.8L16.5 12.5h-11"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5.2l3.3 2"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.3-4.4L4 8.5M4 4.5v4h4M4 13a8 8 0 0 0 14.3 4.4L20 15.5M20 19.5v-4h-4"/>',
    shield: '<path d="M12 3.5l7.5 2.8v5.2c0 4.3-3 7.7-7.5 9-4.5-1.3-7.5-4.7-7.5-9V6.3L12 3.5z"/>',
    pen: '<path d="M4 20l1-4.5L15.5 5l3.5 3.5L8.5 19 4 20zM13.5 7l3.5 3.5"/>',
    bank: '<path d="M3.5 9.5L12 4l8.5 5.5M5 10v7.5M9.7 10v7.5M14.3 10v7.5M19 10v7.5M3.5 20h17"/>',
    coin: '<circle cx="12" cy="12" r="8.5"/><path d="M14.8 9.3c-.5-.9-1.5-1.4-2.8-1.4-1.7 0-2.9.8-2.9 2 0 2.9 5.9 1.3 5.9 4.2 0 1.2-1.2 2-3 2-1.4 0-2.5-.6-3-1.5M12 6.3v11.4"/>',
    in: '<path d="M12 4v12M7 11.5l5 5 5-5M5 20h14"/>',
    out: '<path d="M12 16.5V4.5M7 9l5-5 5 5M5 20h14"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3L7 7M17 17l1.7 1.7M18.7 5.3L17 7M7 17l-1.7 1.7"/>',
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
    auto: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17a8.5 8.5 0 0 0 0-17z" fill="currentColor"/>',
    logo: '<path d="M4 17l4.5-5 3.5 3 3.5-6L20 13" stroke-width="2.2"/><circle cx="20" cy="13" r="1" fill="currentColor"/>',
};

/**
 * @param {keyof typeof ICONS} name
 * @param {number} [size]
 * @param {string} [className]
 * @returns {SVGSVGElement}
 */
export function icon(name, size = 16, className = '') {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    if (className) svg.setAttribute('class', className);
    svg.innerHTML = ICONS[name];
    return svg;
}

/** @typedef {keyof typeof ICONS} IconName */
