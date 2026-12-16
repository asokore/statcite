// One request to a bank, tried again only when the network or a gateway dropped it.
//
// On 6 December 2026 two of 254 ECCB reads failed with "fetch failed". A failed
// series holds back the whole publish, so one dropped connection cost three
// days. A dropped connection says nothing about the source, so it is tried
// again here. Everything else is an answer and is returned or thrown the first
// time: a sentinel or parse failure means the source changed shape, and a 419,
// another 4xx or a 500 means the request was refused (the ECCB answers a
// malformed form with a bare 500).

/** Waits before the second and third attempts. */
const WAITS_MS = [5000, 20000];
let waits = WAITS_MS;

const RETRY_STATUS = new Set([502, 503, 504]);

/**
 * A host that used up every attempt on this many requests in a row gets one
 * attempt per request until it answers again. Reads and form posts are counted
 * apart, because a bank's pages can load while its form is down. Without this a
 * bank that is down for the day would turn a 15-minute run into one of many
 * hours: 254 series at three 60-second timeouts each.
 */
export const HOST_GIVES_UP_AFTER = 2;
const spent = new Map();

/** The fault underneath, which undici files as the cause of a bare TypeError
 * ("fetch failed" before the headers, "terminated" while the body is read). */
const codeOf = (e) => String(e?.cause?.code ?? e?.code ?? "");

/**
 * Did the connection fail, as opposed to our code or the source's answer?
 *
 * Only a connection fault by name counts. "fetch failed" alone is not enough:
 * Node says it for a redirect loop, a bad certificate and a reply that is not
 * HTTP as well, and those are changes at the source that a retry would mislabel.
 */
export function isNetworkError(e) {
  if (e?.name === "TimeoutError") return true;
  return /^(ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EPIPE|EHOST(UNREACH|DOWN)|ENET(UNREACH|DOWN|RESET)|ENOBUFS|UND_ERR_SOCKET$|UND_ERR_(CONNECT|HEADERS|BODY)_TIMEOUT$)/.test(codeOf(e));
}

/**
 * fetch, with the body read inside the attempt so a connection lost half way
 * through a page is retried too. Returns { res, body }. A 502, 503 or 504 that
 * survives every attempt is returned for the caller to report with its own
 * message, like any other status.
 *
 * `read` takes the body off the response. It must not parse it: a parse error
 * is the source's answer and belongs to the caller.
 */
export async function fetchWithRetry(url, { timeoutMs, ...init }, read = (res) => res.text()) {
  const host = `${init.method ?? "GET"} ${new URL(url).host}`;
  const attempts = (spent.get(host) ?? 0) >= HOST_GIVES_UP_AFTER ? 1 : waits.length + 1;
  for (let attempt = 1; ; attempt++) {
    const last = attempt === attempts;
    try {
      // A fresh deadline each time. One signal shared by all three would
      // already have fired by the second.
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      const body = await read(res);
      if (!RETRY_STATUS.has(res.status)) {
        spent.delete(host);
        return { res, body };
      }
      if (last) {
        spent.set(host, (spent.get(host) ?? 0) + 1);
        return { res, body };
      }
    } catch (e) {
      if (!isNetworkError(e)) {
        // Say what happened: the callers print only the message, and undici's
        // is "fetch failed" whatever went wrong.
        if (e instanceof TypeError && e.cause?.message) throw new Error(`${e.message}: ${e.cause.message}`, { cause: e });
        throw e;
      }
      if (last) {
        spent.set(host, (spent.get(host) ?? 0) + 1);
        const code = /^[A-Z]/.test(codeOf(e)) ? ` (${codeOf(e)})` : "";
        throw new Error(`network error after ${attempts} attempt${attempts === 1 ? "" : "s"}: ${e.message}${code}`, { cause: e });
      }
    }
    await new Promise((r) => setTimeout(r, waits[attempt - 1]));
  }
}

/** Test hook: no real waiting, and no memory of the last test's failures. The
 * number of attempts cannot be changed from here. */
export function _resetRetry({ wait = true } = {}) {
  waits = wait ? WAITS_MS : WAITS_MS.map(() => 0);
  spent.clear();
}
