// @ts-check
// Talking to the server. Every answer is { ok: true, value } or { ok: false, error }.
// A refusal comes back as a thrown Error carrying the server's own words.

/**
 * @template T
 * @param {'GET' | 'POST'} method
 * @param {string} url
 * @param {unknown} [body]
 * @returns {Promise<T>}
 */
async function call(method, url, body) {
    /** @type {Response} */
    let response;
    try {
        response = await fetch(url, {
            method,
            headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
    } catch {
        throw new Error('The server is not answering. Is the app still running?');
    }
    const answer = await response.json().catch(() => null);
    if (!answer || typeof answer.ok !== 'boolean') throw new Error('The server did not answer in the expected shape.');
    if (!answer.ok) throw new Error(sentence(answer.error));
    return answer.value;
}

/** The server's refusals are lower-case fragments; on the screen they are sentences. @param {unknown} error */
function sentence(error) {
    const text = String(error || 'something went wrong').trim();
    const capitalised = text.charAt(0).toUpperCase() + text.slice(1);
    return /[.!?]$/.test(capitalised) ? capitalised : `${capitalised}.`;
}

/** @template T @param {string} url @returns {Promise<T>} */
export const get = (url) => call('GET', url);

/** @param {string} url @param {unknown} [body] @returns {Promise<any>} */
export const post = (url, body) => call('POST', url, body ?? {});

/** A symbol as part of a path. @param {string} symbol */
export const seg = (symbol) => encodeURIComponent(symbol.trim());
