// Upstream fetch with layered caching (per-isolate memory + Cloudflare edge cache),
// timeouts, retries, and a polite user agent.

import { ToolError } from "./types.ts";
import { markCopy, type CopyUse } from "./copies.ts";

const USER_AGENT = "StatCite/1.0 (+https://statcite.com; data API for AI agents)";

interface MemEntry {
  exp: number;
  data: unknown;
  bytes: number;
}
const mem = new Map<string, MemEntry>();
const MEM_MAX = 400;
// Entries are also bounded by size. A count alone let attacker-chosen URLs pin
// up to 400 large bodies in one isolate. Measured 2026-09-15: the largest
// legitimate upstream body is a 951 KB Central Bank of Barbados trade table.
const MEM_BYTES_MAX = 32 * 1024 * 1024;
const MEM_ENTRY_BYTES_MAX = 2 * 1024 * 1024;
let memBytes = 0;

/** Largest upstream response body read, in bytes. A body past this aborts. */
export const MAX_UPSTREAM_BYTES = 5 * 1024 * 1024;

/** Strip secrets from URLs before they can appear in any error/response path. */
export function redactUrl(url: string): string {
  return url.replace(/api_key=[^&]+/gi, "api_key=REDACTED");
}

export class UpstreamError extends Error {
  status?: number;
  /** Given up early because of what the asking request had already spent, so it
   * is no verdict on the source for anybody else. */
  cutShort?: boolean;
  url: string;
  constructor(message: string, url: string, status?: number) {
    super(redactUrl(message));
    this.name = "UpstreamError";
    this.url = redactUrl(url);
    this.status = status;
  }
}

/** The error when a copy holds no value for what was asked. Only the source can
 * say it publishes nothing, and it did not answer. No HTTP status, so callers
 * treat it as the outage it is and never as a coverage fact. */
export function copyFallsShort(name: string, url: string): UpstreamError {
  return new UpstreamError(`The source did not answer this request, and StatCite's stored copy does not hold what was asked (${name})`, url);
}

/** `fresh` goes past Cloudflare's cache, which keeps any 200, a broken one
 * included, and would hand the same one to every retry. */
function doFetch(url: string, signal: AbortSignal, ttlSeconds: number, accept?: string, fresh = false): Promise<Response> {
  return fetch(url, {
    // `accept` is overridable because some official APIs content-negotiate
    // JSON only via a vendor media type: BIS returns SDMX **XML** for a plain
    // `application/json` Accept, and 200-with-XML is a silent-corruption
    // class, not an error class.
    headers: { "user-agent": USER_AGENT, accept: accept ?? "application/json" },
    redirect: "follow",
    signal,
    // Cloudflare edge cache for upstream GETs (effective on custom domains; ignored elsewhere).
    ...(fresh ? { cache: "no-store" } : { cf: { cacheTtl: ttlSeconds, cacheEverything: true } }),
  } as RequestInit);
}

/**
 * Read a response body as text, refusing to buffer more than maxBytes.
 * Content-Length is checked first when present, but it can be missing or give
 * the compressed size, so the counting reader is what actually enforces it.
 */
async function readCapped(res: Response, maxBytes: number, url: string): Promise<string> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel();
    throw new UpstreamError(`Upstream response too large (${declared} bytes, limit ${maxBytes})`, url, res.status);
  }
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new UpstreamError(`Upstream response too large (over ${maxBytes} bytes)`, url, res.status);
    }
    chunks.push(value);
  }
  if (chunks.length === 1) return new TextDecoder().decode(chunks[0]);
  const buf = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.byteLength;
  }
  return new TextDecoder().decode(buf);
}

/** A short, safe excerpt of an upstream error body for the error message:
 * plain text only, control characters removed, at most 120 characters. JSON
 * and HTML bodies are dropped, because an agent reads this message and raw
 * third-party markup is neither useful nor safe to reflect. */
function errorSnippet(body: string): string {
  const t = body.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").trim();
  if (!t || /^[<{[]/.test(t)) return "";
  return t.length > 120 ? t.slice(0, 117) + "..." : t;
}

function memPut(url: string, entry: MemEntry): void {
  if (entry.bytes > MEM_ENTRY_BYTES_MAX) return;
  const old = mem.get(url);
  if (old) {
    memBytes -= old.bytes;
    mem.delete(url);
  }
  while (mem.size > 0 && (mem.size >= MEM_MAX || memBytes + entry.bytes > MEM_BYTES_MAX)) {
    const first = mem.keys().next().value;
    if (first === undefined) break;
    memBytes -= mem.get(first)?.bytes ?? 0;
    mem.delete(first);
  }
  mem.set(url, entry);
  memBytes += entry.bytes;
}

// Backoff schedule for retryable failures (429/5xx/network-level errors — timeouts,
// aborts, DNS/connection resets). A single 300ms retry only survives a sub-second
// blip; a real upstream wobble (rolling restarts, rate-limit windows) can last
// several seconds, and giving up too early routes the caller into series.ts's
// source fallback — which for indicators with a non-identical fallback source
// (e.g. World Bank WDI vs IMF WEO) silently swaps in a different statistical
// concept, not just a slower copy of the same number. Three attempts with rising
// backoff makes that misfire meaningfully less likely without materially
// changing latency on the common (first-attempt-succeeds) path.
const RETRY_DELAYS_MS = [300, 900];

/** Multiplies every retry wait. 1 in production and nowhere else. Tests set it
 * to 0 through _setRetryDelayScale, because an outage test has to walk the whole
 * ladder and the sleeps were most of the suite's time: the 502-on-every-route
 * test spent 15.6s of its 15.9s waiting. A SCALE, not a replacement array, so a
 * test cannot change the attempt count or HOST_FAILURE_LIMIT and stop proving
 * what production does. */
let retryDelayScale = 1;

function retryPause(attempt: number): Promise<void> {
  // A timer of 0 ms still costs up to 15 ms on Windows, and the tests take thousands.
  if (retryDelayScale === 0) return Promise.resolve();
  return new Promise((r) => setTimeout(r, RETRY_DELAYS_MS[attempt] * retryDelayScale));
}

/** One full attempt series. Past this, a host has stated its case for this request. */
const HOST_FAILURE_LIMIT = RETRY_DELAYS_MS.length + 1;

/** Per-request failure counts by host. A lone fetch never reaches the limit
 * before its own last attempt, so a single request's retry schedule is
 * unchanged. Request-scoped on purpose: module scope would let one request's
 * outage shorten another's retries. */
export function hostStateOf(ctx: { _hostState?: Map<string, number> }): Map<string, number> {
  return (ctx._hostState ??= new Map());
}

/** More counts kept in the same map, under names no host can have: the calls this
 * request has made, the attempts of any host that failed, and the claims still
 * without their figure. The Free plan stops a request at 50 subrequests, and a
 * claim refused there is lost whatever its source is doing. So calls that can be
 * spared give way once what is spent, and two for every claim waiting, come near
 * that. Once anything has failed an optional call leaves three, because a claim
 * may then need a retry and a lookup too. */
const CALLS = "*calls";
const FAILURES = "*failures";
const WAITING = "*waiting";
const CALL_LIMIT = 50;
/** What an optional call must leave free, for calls that other claims have decided
 * on and not yet made. A healthy batch of 15 wrong claims makes 45 calls, the last
 * decided at 44, so 6 keeps every one of its optional checks. */
const CALL_SLACK = 6;

/** Tell a request's budget how many claims it has still to finish. */
export function claimsWaiting(hostState: Map<string, number>, n: number): void {
  hostState.set(WAITING, Math.max(0, n));
}

/** How many it was last told of. */
export function claimsStillWaiting(hostState: Map<string, number>): number {
  return hostState.get(WAITING) ?? 0;
}

function hostKey(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** Thrown by fetchJson when a `validate` hook rejects an otherwise-2xx, parseable
 * body — e.g. an API that returns HTTP 200 for both real data and decoy/error
 * envelopes (see adapters/datamapper.ts). Distinct from UpstreamError so callers
 * can tell "the shape was wrong" apart from "the transport/status failed." */
export class ShapeError extends Error {
  /** Not a subclass of UpstreamError on purpose. The in-flight joiner at the
   * foot of this file rethrows only UpstreamError to a joining caller, and the
   * apify bundle is byte-compared against a fresh build of this graph, so the
   * hierarchy is load-bearing in two places. Callers branch on it explicitly. */
  url: string;
  constructor(message: string, url: string) {
    super(redactUrl(message));
    this.name = "ShapeError";
    this.url = redactUrl(url);
  }
}

/**
 * Fetch JSON with caching. ttlSeconds controls both the memory cache and the
 * edge cache hint. Retries on transient failures per RETRY_DELAYS_MS; a definitive
 * client error (4xx other than 429) fails immediately, never retried.
 *
 * `validate`, when given, is checked on every parsed 2xx body BEFORE it is
 * written to the cache — a body that fails validation is never cached (an API
 * that returns 200 for decoy/error envelopes must not poison the cache for
 * ttlSeconds with garbage). Validation failures are retried on the same
 * schedule as a 5xx, then surfaced as ShapeError so the caller can classify
 * "parseable but wrong shape" separately from a transport failure.
 */
/**
 * Is this URL already in the in-memory cache and still fresh?
 *
 * Exists for /v1/status. A probe wrapped around a cached fetchJson measures
 * ~0ms and reports ok:true without touching the upstream, so the status page
 * was reporting five green upstreams with ms:0 as though it had just checked
 * them. That is a health page asserting health it did not observe.
 */
export function isMemCached(url: string): boolean {
  const hit = mem.get(url);
  return !!hit && hit.exp > Date.now();
}

/** Flights in progress, keyed by everything that changes the bytes fetched. */
const inflight = new Map<string, { promise: Promise<unknown>; deadline: number; owner?: Map<string, number> }>();

/** Beyond the arithmetic below, so a flight on its last attempt is not cut off by a timer's rounding. */
const FLIGHT_SLACK_MS = 500;

/** How many flights one caller will wait on before fetching for itself. */
const MAX_FLIGHT_JOINS = 2;

/** The longest a live flight can run: every attempt timing out, plus every pause,
 * or the patience a slow source is given if that is longer. */
function flightLimitMs(timeoutMs: number, retry: boolean, patienceMs = 0): number {
  if (!retry) return timeoutMs + FLIGHT_SLACK_MS;
  const pauses = RETRY_DELAYS_MS.reduce((sum, ms) => sum + ms, 0) * retryDelayScale;
  return Math.max((RETRY_DELAYS_MS.length + 1) * timeoutMs + pauses, patienceMs) + FLIGHT_SLACK_MS;
}

/** Compared by identity, so no parsed body can be mistaken for it. */
const FLIGHT_ABANDONED = {};

/** The first timer went off and the source has not finished answering. */
const SLOW = "slow";

/**
 * A Worker tears down a request's pending work when it responds, so a flight
 * started there can stop with its promise unsettled. The joiner's own timer
 * still runs, which is why the wait lives here and not inside the attempt.
 */
async function joinFlight(promise: Promise<unknown>, leftMs: number): Promise<unknown> {
  if (leftMs <= 0) return FLIGHT_ABANDONED;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<typeof FLIGHT_ABANDONED>((resolve) => {
        timer = setTimeout(() => resolve(FLIGHT_ABANDONED), leftMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export interface FetchJsonOpts {
  ttlSeconds?: number;
  timeoutMs?: number;
  validate?: (data: unknown) => boolean;
  accept?: string;
  maxBytes?: number;
  hostState?: Map<string, number>;
  /** False for an optional extra a caller must not wait on: one attempt, no pauses. */
  retry?: boolean;
  /** For a source known to answer slowly rather than not at all. A request still
   * unanswered at timeoutMs is left running, with a second one beside it, until
   * this long after the fetch began. Cutting it off and starting again is what
   * lost the World Bank on 16 December 2026: it answered in 24 seconds, and
   * three attempts of 8 seconds each gave up on it three times. */
  patienceMs?: number;
  /** Where the last good copy lives. A caller that passes this MUST check
   * copyDateOf on what it gets back, and disclose a copy as one. */
  copies?: CopyUse;
  /** For an optional extra: a host that has already failed out in this request is
   * not asked again, because the answer is not worth a request the caller needs. */
  skipSpent?: boolean;
  /** For a caller with no `hostState`: count its calls in this map all the same. */
  countIn?: Map<string, number>;
}

/**
 * Fetch JSON, sharing an identical request that is already in the air.
 *
 * The memory cache can only see requests that have already SETTLED, so N
 * concurrent callers for one URL each used to issue their own subrequest, and a
 * failing URL was retried in full by every one of them. verify_claims runs four
 * claims at a time and country_snapshot fans out across tables, so that
 * multiplied the subrequest cost of an outage by the concurrency.
 *
 * Only parsed values are ever stored here, never a Response or a stream, so no
 * I/O object crosses a request boundary.
 */
export async function fetchJson(url: string, opts: FetchJsonOpts = {}): Promise<unknown> {
  const { ttlSeconds = 21600, timeoutMs = 8000, validate, accept, maxBytes = MAX_UPSTREAM_BYTES, retry = true, patienceMs = 0, copies, skipSpent = false } = opts;
  // `accept` and the timeouts are part of the key: BIS returns SDMX XML for a
  // plain application/json Accept, so sharing across accept values would be the
  // silent-corruption class the override exists to prevent, and a 5s status
  // probe must not inherit an adapter's 8s wait. `validate` is deliberately not
  // in the key: the body is the same, and each joiner re-checks it below.
  // `copies` is, so a caller that would not disclose a stored copy is never
  // handed one by joining a caller that would.
  // So is a host this request has given up on, since another request has not.
  const spent = (opts.hostState?.get(hostKey(url)) ?? 0) >= HOST_FAILURE_LIMIT;
  const key = JSON.stringify([ttlSeconds, timeoutMs, maxBytes, accept ?? "", patienceMs, copies ? 1 : 0, skipSpent ? 1 : 0, spent ? 1 : 0, url]);
  // A loop, so callers stuck on one dead flight share its replacement. The cap
  // stops a chain of dead flights holding one caller beyond two limits.
  for (let joins = 0, flight = inflight.get(key); flight && joins < MAX_FLIGHT_JOINS; joins++, flight = inflight.get(key)) {
    try {
      const data = await joinFlight(flight.promise, flight.deadline - Date.now());
      if (data === FLIGHT_ABANDONED) {
        if (inflight.get(key) === flight) inflight.delete(key);
        continue;
      }
      // Same body, this caller's own shape contract.
      if (!validate || validate(data)) return data;
    } catch (e) {
      // A transport verdict on the URL is caller-independent, so joiners may
      // share it. A shape failure belongs to the starter's validate hook, and a
      // cancellation says nothing about the upstream, so those fall through and
      // this caller makes its own attempt.
      // Nor may another request's caller be told no because this one ran short.
      if (e instanceof UpstreamError && e.cutShort && flight.owner !== opts.hostState) {
        if (inflight.get(key) === flight) inflight.delete(key);
        continue;
      }
      if (e instanceof UpstreamError) throw e;
    }
    break;
  }
  const started = {
    promise: attemptFetchJson(url, opts),
    deadline: Date.now() + flightLimitMs(timeoutMs, retry, patienceMs),
    owner: opts.hostState,
  };
  inflight.set(key, started);
  try {
    return await started.promise;
  } finally {
    // An abandoned flight that settles late must not take its successor's entry with it.
    if (inflight.get(key) === started) inflight.delete(key);
  }
}

/** One finished request. The text is the whole body of a 2xx, or the start of a refusal's. */
interface Reply {
  status: number;
  ok: boolean;
  text: string;
  sentAt: number;
}

/** 429 and 5xx: the source is struggling, and may answer if asked again. */
const isBusy = (r: Reply) => r.status === 429 || r.status >= 500;

/** One request, body included, so whatever deadline the caller holds covers the
 * body too. It once stopped at the headers, and a slow or endless body had no
 * deadline at all. */
async function requestOnce(url: string, signal: AbortSignal, ttlSeconds: number, accept: string | undefined, maxBytes: number, fresh: boolean): Promise<Reply> {
  const res = await doFetch(url, signal, ttlSeconds, accept, fresh);
  const reply = { status: res.status, ok: res.ok, text: "", sentAt: sentAt(res) };
  if (isBusy(reply)) await res.body?.cancel();
  else if (res.ok) reply.text = await readCapped(res, maxBytes, url);
  // An oversized or unreadable error body is not worth reporting.
  else reply.text = await readCapped(res, 1024, url).catch(() => "");
  return reply;
}

/** When the source sent this reply. An edge cache states how long it has held a
 * body in Age, so a copy made from one is not dated later than it was read. */
function sentAt(res: Response): number {
  const age = Number(res.headers.get("age"));
  return Date.now() - (Number.isFinite(age) && age > 0 ? age * 1000 : 0);
}

/** Longest a request may go on after its caller has been given a copy instead. */
const REFRESH_MS = 25_000;

const aborted = (url: string) => new UpstreamError("Failed to reach upstream: The operation was aborted", url);
const busyError = (r: Reply, url: string) => new UpstreamError(`Upstream returned HTTP ${r.status}`, url, r.status);

/** Wait on a slow request, with others beside it while `extra` lasts: one at
 * once, then one a pause after each quick failure, or after another `everyMs` of
 * silence. The first reply worth having wins. A quick 503, or a quick 200 with no
 * data in it, must not beat a slow good answer. If nothing better arrives, that
 * 200 is still what the source said. */
function hedge(
  first: Promise<Reply>,
  send: () => Promise<Reply>,
  extra: number,
  everyMs: number,
  ms: number,
  usable: (r: Reply) => boolean,
  url: string,
): Promise<Reply> {
  return new Promise((resolve, reject) => {
    let open = 0;
    let done = false;
    let spare: Reply | undefined;
    let err: unknown;
    let next: ReturnType<typeof setTimeout> | undefined;
    const end = (finish: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(limit);
      clearTimeout(next ?? null);
      finish();
    };
    const giveUp = () => end(() => (spare ? resolve(spare) : reject(err ?? aborted(url))));
    const limit = setTimeout(giveUp, ms);
    const another = () => {
      extra--;
      watch(send());
      schedule(everyMs);
    };
    const schedule = (inMs: number) => {
      clearTimeout(next ?? null);
      if (extra > 0) next = setTimeout(another, inMs);
    };
    const failed = (e: unknown) => {
      open--;
      if (done) return;
      err ??= e;
      if (extra > 0) schedule(RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1] * retryDelayScale);
      else if (open === 0) giveUp();
    };
    const watch = (request: Promise<Reply>) => {
      open++;
      request.then((r) => {
        if (isBusy(r)) return failed(busyError(r, url));
        if (!r.ok || usable(r)) return end(() => resolve(r));
        spare ??= r;
        failed(undefined);
      }, failed);
    };
    watch(first);
    if (extra > 0) another();
  });
}

async function attemptFetchJson(
  url: string,
  {
    ttlSeconds = 21600,
    timeoutMs = 8000,
    validate,
    accept,
    maxBytes = MAX_UPSTREAM_BYTES,
    hostState,
    retry = true,
    patienceMs = 0,
    copies,
    skipSpent = false,
    countIn = hostState,
  }: FetchJsonOpts = {},
): Promise<unknown> {
  const host = hostKey(url);
  // "This host has already failed a whole attempt series in this request."
  const hostSpent = () => hostState !== undefined && (hostState.get(host) ?? 0) >= HOST_FAILURE_LIMIT;
  const countCalls = (n: number) => countIn?.set(CALLS, (countIn.get(CALLS) ?? 0) + n);
  const countFailedAttempt = () => [host, FAILURES].forEach((k) => hostState?.set(k, (hostState.get(k) ?? 0) + 1));
  /** True when only calls that cannot be spared should be made. */
  const tight = () => {
    const count = (k: string) => hostState?.get(k) ?? 0;
    const each = skipSpent && count(FAILURES) > 0 ? 3 : 2;
    return count(CALLS) + each * count(WAITING) > CALL_LIMIT - (skipSpent ? CALL_SLACK : 0);
  };
  const hit = mem.get(url);
  const now = Date.now();
  // Re-validate on cache read, not only on write: today every URL with a
  // validate hook has exactly one call site, but the "never serve an
  // unvalidated body" guarantee must hold structurally, not by call-site
  // discipline — a future hookless caller for the same URL would otherwise
  // let an unvalidated body be served to a strict caller from cache.
  if (hit && hit.exp > now && (!validate || validate(hit.data))) return hit.data;

  /** The body of a reply, checked and kept, or the failure it amounts to. */
  const settle = (reply: Reply): unknown => {
    if (isBusy(reply)) throw busyError(reply, url);
    if (!reply.ok) {
      const snippet = errorSnippet(reply.text);
      throw new UpstreamError(`Upstream returned HTTP ${reply.status}${snippet ? `: ${snippet}` : ""}`, url, reply.status);
    }
    const data = JSON.parse(reply.text) as unknown;
    if (validate && !validate(data)) throw new ShapeError("Upstream returned a response that failed shape validation", url);
    memPut(url, { exp: now + ttlSeconds * 1000, data, bytes: reply.text.length });
    if (copies?.holds(data)) copies.store.save(url, reply.text, reply.sentAt);
    return data;
  };
  const usable = (reply: Reply): boolean => {
    try {
      const data = JSON.parse(reply.text) as unknown;
      return (!validate || validate(data)) && (!copies || copies.holds(data));
    } catch {
      return false;
    }
  };

  /** The stored copy, parsed, checked and marked, or undefined. Asked once. */
  let copyAsked = false;
  let cutShort = false;
  const fromCopy = async (): Promise<unknown> => {
    if (!copies || copyAsked) return undefined;
    copyAsked = true;
    const before = copies.store.lookups;
    const reading = copies.store.read(url);
    countCalls(copies.store.lookups - before);
    if (copies.store.lookups === before) cutShort = true; // this request may look no more
    const kept = await reading;
    if (!kept) return undefined;
    try {
      const data = JSON.parse(kept.text) as unknown;
      if ((validate && !validate(data)) || !copies.holds(data)) return undefined;
      markCopy(data, kept.savedAt);
      return data;
    } catch {
      return undefined;
    }
  };

  const refused = (why: string) => Object.assign(new UpstreamError(why, url), { cutShort: true });

  let lastErr: unknown;
  const spentAtStart = hostSpent();
  if (spentAtStart) {
    // The copy takes the place of the attempts a spent host is still given.
    const kept = await fromCopy();
    if (kept !== undefined) return kept;
    if (skipSpent || tight()) throw refused("This source has already failed to answer in this request, so it was not asked again");
  } else if (skipSpent && tight()) {
    throw refused("Not asked, because the rest of this request needs the calls it has left");
  }
  // A spent host is given one retry, because a source that drops one request in two
  // looks the same as one that is down. Not after a timeout, which would double a
  // wait that has already been long.
  const maxAttempts = !retry ? 1 : spentAtStart ? 2 : RETRY_DELAYS_MS.length + 1;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (attempt > 0 && tight()) {
      cutShort = true;
      break;
    }
    if (attempt > 0 && spentAtStart && Date.now() - now >= timeoutMs) break;
    const isLastAttempt = attempt === maxAttempts - 1;
    const controller = new AbortController();
    const unusable = lastErr instanceof ShapeError || lastErr instanceof SyntaxError;
    const send = () => {
      countCalls(1);
      return requestOnce(url, controller.signal, ttlSeconds, accept, maxBytes, unusable);
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Each attempt is counted once, wherever it fails.
    let counted = false;
    let waited = false;
    try {
      const first = send();
      const prompt = await Promise.race([
        first,
        new Promise<typeof SLOW>((resolve) => {
          // Every other caller keeps the plain cut-off.
          timer = setTimeout(() => (patienceMs || copies ? resolve(SLOW) : controller.abort()), timeoutMs);
        }),
      ]);
      if (prompt !== SLOW) {
        const data = settle(prompt);
        hostState?.set(host, 0);
        return data;
      }
      // A slow answer still counts against the host, even if it comes, so a
      // batch does not wait out a slow source again and again.
      countFailedAttempt();
      counted = true;
      let landed: Reply | undefined;
      first.then((r) => (landed = r), () => {});
      const kept = await fromCopy();
      if (landed && !isBusy(landed) && (!landed.ok || usable(landed))) return settle(landed);
      if (kept !== undefined) {
        // This caller gets the copy. The request goes on, so that a source that
        // is only slow refreshes the copy rather than being cut off every time.
        const goesOn = copies!.store.refresh(() => {
          const stop = setTimeout(() => controller.abort(), REFRESH_MS);
          (stop as { unref?: () => void }).unref?.();
          return first.then(settle).finally(() => clearTimeout(stop));
        });
        if (!goesOn) controller.abort();
        return kept;
      }
      const leftMs = patienceMs - (Date.now() - now);
      if (leftMs <= 0 || !retry || spentAtStart) {
        controller.abort();
        throw aborted(url);
      }
      waited = true;
      // Never more requests than the attempts this call may make.
      return settle(await hedge(first, send, maxAttempts - attempt - 1, timeoutMs, leftMs, usable, url));
    } catch (e) {
      lastErr = e;
      // A definitive 4xx is an answer, not a failure of the host: it must never
      // arm the breaker, or one 404 would shorten every later retry.
      if (e instanceof UpstreamError && e.status && e.status < 500 && e.status !== 429) throw e;
      if (!counted) countFailedAttempt();
      if (waited) {
        // The wait or the requests ran out, so later calls to this host get the short schedule.
        hostState?.set(host, Math.max(hostState.get(host) ?? 0, HOST_FAILURE_LIMIT));
        break;
      }
      if (isLastAttempt) break;
      // Two failures and the copy is served. Asking here rather than after the last
      // attempt means a copy found costs no more subrequests than the outage did.
      if (attempt > 0) {
        const kept = await fromCopy();
        if (kept !== undefined) return kept;
      }
      // Always, even when other calls have spent the host meanwhile. Four claims
      // failing together would otherwise use up every attempt inside a second, and
      // a source that is back a moment later would never be seen to answer.
      await retryPause(attempt);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      if (waited) controller.abort(); // the request that lost
    }
  }
  const kept = await fromCopy();
  if (kept !== undefined) return kept;
  if (lastErr instanceof ShapeError) throw lastErr;
  if (lastErr instanceof Error) {
    const failure = lastErr instanceof UpstreamError
      ? lastErr
      : new UpstreamError(`Failed to reach upstream: ${lastErr.message}`, url);
    if (cutShort) failure.cutShort = true;
    throw failure;
  }
  throw new UpstreamError("Failed to reach upstream", url);
}

/**
 * Request-scoped fetch memo: dedupes identical concurrent fetches AND memoizes
 * rejections for the life of the request. Without this, N concurrent callers
 * sharing one Ctx (e.g. verify_claims' 4-way concurrency) each independently
 * retry the same failing URL, multiplying an outage's subrequest cost by N.
 * Callers own the Map (typically stashed on Ctx) so scope matches one HTTP
 * request, never the isolate.
 */
export function memoFetchJson(
  memo: Map<string, Promise<unknown>>,
  url: string,
  opts?: { ttlSeconds?: number; timeoutMs?: number; validate?: (data: unknown) => boolean; countIn?: Map<string, number> },
): Promise<unknown> {
  let p = memo.get(url);
  if (!p) {
    p = fetchJson(url, opts);
    memo.set(url, p);
  }
  return p;
}

/** The source answered and holds no series under the key asked for. Asking again
 * returns the same answer, so it is never transient. It is not proof that the
 * source publishes nothing either, because a wrong key looks the same. */
export class NoSeriesForKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NoSeriesForKeyError";
  }
}

/** True for failure classes that are plausibly transient (worth flagging as such
 * in a fallback disclosure) rather than a definitive "this data doesn't exist". */
export function isTransientUpstreamError(e: unknown): boolean {
  if (e instanceof NoSeriesForKeyError) return false; // the source answered, a retry cannot help
  if (e instanceof ToolError) return false; // adapter-level "no data for this query" — definitive
  if (e instanceof UpstreamError) {
    if (e.status === 429 || (e.status && e.status >= 500)) return true;
    if (e.status === undefined) return true; // network/timeout failure, no HTTP status at all
    return false; // a definitive 4xx (other than 429)
  }
  return true; // unexpected exception shape (e.g. a raw parse error) — treat as transient
}

/** Test hook: clear the per-isolate memory cache. */
/** Test hook: shorten the retry backoff without changing how many attempts
 * are made. 0 in the suite's shared stub, 1 (the default) for the one test that
 * proves production really does pause between attempts. */
export function _setRetryDelayScale(scale: number): void {
  retryDelayScale = scale;
}

export function _clearMemCache(): void {
  mem.clear();
  memBytes = 0;
}

/** Test hook: current memory cache size in entries and approximate bytes. */
export function _memCacheStats(): { entries: number; bytes: number } {
  return { entries: mem.size, bytes: memBytes };
}
