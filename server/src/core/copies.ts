// The last good copy of an upstream reply, for when the source is down.
//
// WHY: on 25 December 2026 (UTC) the BIS answered every check with HTTP 503, and
// on 16 December the World Bank took 24 seconds or never replied. All StatCite
// could say was that it had nothing. A figure read yesterday, dated as
// yesterday's, is a better answer than an error, and a better one than another
// source's different figure.
//
// WHAT IT PROMISES: a copy is served only after two requests failed (one, when a
// batch is short of calls), when the source has not answered inside one timeout,
// or when it has already failed out in the same request. An answer in hand is always used, a definitive 4xx
// included. A copy is never older than COPY_MAX_AGE_MS. Whoever
// serves it must say so, and dates the citation by the day the copy was read.
// fetchJson marks each body it takes from a copy, and copyDateOf reads the mark,
// so a joined flight or a shared body keeps it. A copy that holds no value for
// what was asked says nothing about the source, so copyFallsShort makes that the
// outage it is, never "the source publishes nothing".
//
// WHERE IT LIVES: the Cloudflare Cache API, which is free, holds only what the
// source published, and is local to one data centre. A copy can be missing, so
// this narrows an outage and does not remove it. Nothing here writes to KV.

/** Seven days. Long enough for a holiday outage, short enough that a figure a
 * source revises monthly is not served a revision behind for long. */
export const COPY_MAX_AGE_MS = 7 * 24 * 3600 * 1000;

/** Larger bodies are not kept. Encoding one costs CPU time on every fresh read,
 * and a registry series is well under this: 1,000 World Bank rows is about 200 KB. */
export const COPY_MAX_CHARS = 512 * 1024;

// WHAT IT MAY COST. The Free plan allows a request 50 subrequests, and every
// cache call is one. Copies must never take a call that a claim needs:
//   - a lookup that finds a copy takes the place of an attempt at the source
//   - lookups that find nothing stop at COPY_MISSES_PER_REQUEST
//   - every lookup is counted with the fetches (CALLS in upstream.ts)
//   - saves wait until the answer is ready, so nothing is left for them to starve
// test/subrequest-budget.test.ts lists the batches and outages this is tested on.

/** Lookups that find nothing, after which a request stops looking. */
export const COPY_MISSES_PER_REQUEST = 5;

/** Copies one request keeps. Each costs CPU time, of which there are 10 ms. */
export const COPY_SAVES_PER_REQUEST = 5;

/** Slow requests left running once a copy has been served in their place. Six
 * connections may wait for headers at once, cache lookups included, so a batch
 * that left one running for each claim would hold up its own later lookups. */
export const COPY_REFRESHES_PER_REQUEST = 2;

/** A lookup slower than this is given up. It is there to save time. */
const LOOKUP_MS = 2000;

export interface CopyStore {
  /** Cache lookups made so far. */
  readonly lookups: number;
  /** The stored body and when the source sent it, or undefined. Never throws. */
  read(url: string): Promise<{ text: string; savedAt: number } | undefined>;
  /** Keep this body once the answer is ready. Returns at once and never throws. */
  save(url: string, text: string, savedAt: number): void;
  /** Let this work go on after the response, if there is room. False if not. */
  refresh(work: () => Promise<unknown>): boolean;
  /** The answer is ready: write what was kept back. */
  flush(): void;
}

/** What an adapter hands fetchJson. `holds` says the body carries the data asked
 * for. A source can answer 200 with an error envelope or an empty list, and that
 * must never replace a good copy. */
export interface CopyUse {
  store: CopyStore;
  holds(data: unknown): boolean;
}

/** The parts of the Cache API used here, so core/ needs no Workers types. */
interface CacheLike {
  match(key: string): Promise<Response | undefined>;
  put(key: string, res: Response): Promise<void>;
}

const SAVED_AT = "x-statcite-saved-at";

/** A key on StatCite's own host, so it can never be mistaken for the live URL. */
const keyOf = (url: string) => `https://statcite.com/__copy/1?u=${encodeURIComponent(url)}`;

/** A URL carrying a secret is never stored, whatever adapter built it. */
const storable = (url: string) => !/api_key=/i.test(url);

/** One store per request: it carries that request's counts. */
export function cacheCopyStore(cache: CacheLike, waitUntil: (p: Promise<unknown>) => void): CopyStore {
  let lookups = 0;
  let misses = 0;
  let saves = 0;
  let refreshes = 0;
  let answered = false;
  const held: Array<() => void> = [];
  // A copy is a convenience, and failing to keep one must not fail the request.
  const behind = (work: () => Promise<unknown>) => {
    try {
      waitUntil(work().catch(() => {}));
    } catch {
      // see above
    }
  };
  const lookup = async (url: string) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    lookups++;
    // The body too, so a cache that stalls part way is given up like any other.
    const found = cache.match(keyOf(url)).then(async (res) => res && { savedAt: Date.parse(res.headers.get(SAVED_AT) ?? ""), text: await res.text() });
    found.catch(() => {}); // it may fail after it has been given up
    const late = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), LOOKUP_MS);
    });
    try {
      return await Promise.race([found, late]);
    } finally {
      clearTimeout(timer ?? null);
    }
  };
  return {
    get lookups() {
      return lookups;
    },
    async read(url) {
      if (!storable(url) || misses >= COPY_MISSES_PER_REQUEST) return undefined;
      // Counted before it is known, so lookups in the air at once cannot all pass.
      misses++;
      try {
        const entry = await lookup(url);
        if (!entry) return undefined;
        const age = Date.now() - entry.savedAt;
        // An unreadable date gives NaN, which passes neither test.
        if (!(age >= 0 && age <= COPY_MAX_AGE_MS)) return undefined;
        misses--;
        return entry;
      } catch {
        return undefined;
      }
    },
    save(url, text, savedAt) {
      if (!storable(url) || text.length > COPY_MAX_CHARS || saves >= COPY_SAVES_PER_REQUEST) return;
      saves++;
      const put = () =>
        behind(() =>
          cache.put(
            keyOf(url),
            new Response(text, {
              headers: {
                "content-type": "application/json",
                "cache-control": `public, max-age=${COPY_MAX_AGE_MS / 1000}`,
                [SAVED_AT]: new Date(savedAt).toISOString(),
              },
            }),
          ),
        );
      if (answered) put();
      else held.push(put);
    },
    refresh(work) {
      if (refreshes >= COPY_REFRESHES_PER_REQUEST) return false;
      refreshes++;
      behind(work);
      return true;
    },
    flush() {
      answered = true;
      for (const put of held.splice(0)) put();
    },
  };
}

/** Bodies served from a copy, by identity, with the time the source sent them. */
const copied = new WeakMap<object, number>();

export function markCopy(data: unknown, savedAt: number): void {
  if (data && typeof data === "object") copied.set(data, savedAt);
}

/** When the source sent this body, if it came from a stored copy. */
export function copyDateOf(data: unknown): Date | undefined {
  const at = data && typeof data === "object" ? copied.get(data) : undefined;
  return at === undefined ? undefined : new Date(at);
}

/** The note on a figure served from a copy. `source` is the publisher's name. */
export function storedCopyNote(source: string, copiedAt: Date): string {
  return (
    `${source} did not answer this request, so this is the copy StatCite read from it on ${copiedAt.toISOString().slice(0, 10)}. ` +
    "A later revision would not show here. Ask again once the source is back for its current figure."
  );
}
