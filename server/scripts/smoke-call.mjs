// How the live smoke reaches StatCite: in process by default, over the wire
// when BASE is set.
//
// ci.yml has run `BASE=https://statcite.com npm run smoke` on a schedule since
// the workflow was written, and the README badge reports it as proof the
// service is alive. Nothing read BASE. Every assertion ran against the working
// tree's own handler with a stub ASSETS binding, so an expired domain, an
// unrouted Worker, a rolled-back deploy, a broken static-asset upload or a
// release where `npm run deploy` was simply never run all left the badge green.
// The only traffic that left the runner went to the upstream APIs.
//
// Split into its own module so it can be tested: smoke-live.mjs runs the whole
// suite at import time, so a test cannot import it to reach the mode switch.
// The deps argument exists for that test alone.

// A source's outage, in the exact words core/upstream.ts and the Workers runtime
// use: our deadline passed, the connection dropped, or a gateway answered for
// it. Nothing looser. A 429 or a 500 can be our own request's doing, a mistyped
// host reads "fetch failed" or 530, and a page that is not JSON quotes itself
// after "Failed to reach upstream:". Anchored, because an error can quote a page.
const OUTAGE = /^(Upstream data source problem: )?(Upstream returned HTTP 50[234]\b|Failed to reach upstream: (Th(e|is) operation was aborted|Network connection lost))/;
const PUBLISHERS = [
  [/nomics/i, "DBnomics"],
  [/world ?bank/i, "World Bank"],
  [/frankfurter/i, "Frankfurter"],
  [/\becb\b|ecb\.europa/i, "ECB"],
  [/\bbis\b/i, "BIS"],
  [/\bimf\b/i, "IMF"],
];
const publisher = (text) => PUBLISHERS.find(([re]) => re.test(String(text ?? "")))?.[1];
/** By host alone: a path can name one publisher on another's site. */
const publisherAt = (url) => (URL.canParse(url) ? publisher(new URL(url).host) : undefined);

/**
 * Which publishers were down, when that is the only reason a check failed.
 * Null for every other failure, which then counts against StatCite.
 *
 * The code `upstream_unavailable` is not enough by itself. StatCite also
 * answers with it when a source returns a 404 (we asked for the wrong thing, or
 * it moved), when the document changed shape, and when the Worker ran out of
 * subrequests. Those need someone to look, so they must stay red, and so does an
 * outage at a host we do not know. Read from the parsed payload: the line the
 * smoke prints is cut at 240 characters.
 *
 * What this cannot tell apart: one publisher timing out because it is down, and
 * timing out because our request to it became too heavy or waited too long
 * behind our others. Either way the run carries a warning. The same warning day
 * after day is a reason to look.
 *
 * @param {any} payload A tool's error result, or a REST error envelope.
 * @returns {string[]|null}
 */
export function outageOf(payload) {
  const body = payload?.error && typeof payload.error === "object" ? payload.error : payload;
  if (body?.code !== "upstream_unavailable") return null;
  const message = String(typeof body.error === "string" ? body.error : (body.message ?? ""));
  const url = body.upstream_url ?? body.details?.upstream_url;
  const listed = body.details?.sources;
  const faults = Array.isArray(listed) && listed.length
    ? listed.map((s) => ({ reason: String(s?.reason ?? ""), who: publisher(s?.source), absent: s?.no_published_data === true }))
    : [{ reason: message, who: publisherAt(url) }];
  const out = faults.filter((f) => f.who && OUTAGE.test(f.reason));
  // A second source that simply does not carry the series (StatCite flags it)
  // does not change why the check failed. Any other fault beside it does.
  if (!out.length || faults.some((f) => !out.includes(f) && !f.absent)) return null;
  return [...new Set(out.map((f) => f.who))];
}

// Upstream sources (World Bank, DBnomics, BIS) return occasional 502/timeout
// hiccups. Only failures that LOOK transient are retried: a logic failure
// (wrong verdict, missing field) fails fast.
function looksTransient(text) {
  return /upstream|reach upstream|aborted|transient|timeout|timed out|\b50[234]\b|\b599\b|ECONNRESET|fetch failed/i.test(String(text ?? ""));
}

/**
 * One check, tried up to three times. Returns the last attempt, with `ours` set
 * when any attempt failed for a reason outageOf does not excuse. A fault seen
 * once and then hidden by a source going down is still a fault.
 *
 * @param {() => Promise<{ok: boolean, detail?: string, payload?: unknown}>} attempt
 */
export async function withRetry(attempt, waitMs = 4000) {
  let ours = false;
  for (let i = 1; ; i++) {
    const last = await attempt();
    if (last.ok) return { ...last, retried: i > 1, ours: false };
    ours ||= !outageOf(last.payload);
    if (i === 3 || !looksTransient(last.detail)) return { ...last, retried: i > 1, ours };
    await new Promise((r) => setTimeout(r, waitMs));
  }
}

/** This many publishers down at once is more likely our own way out. */
export const TOO_MANY_DOWN = 3;

/**
 * The run's tally. A failed check counts against StatCite unless outageOf names
 * the publisher that was down. `strict` is for what StatCite answers alone, its
 * pages, status, search and protocol, where no publisher can be the excuse.
 */
export function makeTally() {
  let failures = 0;
  let skipped = 0;
  const down = new Set();
  return {
    /** Returns the word to print for this check. */
    record({ ok, payload, strict = false }) {
      if (ok) return "PASS";
      const who = strict ? null : outageOf(payload);
      if (!who) {
        failures++;
        return "FAIL";
      }
      skipped++;
      for (const w of who) down.add(w);
      return "DOWN";
    },
    /** The closing lines and the exit code. */
    result() {
      const names = [...down].sort().join(", ");
      const tooMany = down.size >= TOO_MANY_DOWN;
      const lines = [];
      if (skipped) lines.push(`::warning title=Source outage::${skipped} check(s) could not be made because a source was down: ${names}. StatCite itself answered.`);
      if (tooMany) lines.push(`::error title=Too many sources down::${down.size} sources unreachable at once (${names}). That points at StatCite's own outbound path.`);
      const failed = failures > 0 || tooMany;
      lines.push(
        failures ? `SMOKE: ${failures} FAILURES`
        : tooMany ? "SMOKE: FAILED, too many sources down at once"
        : skipped ? `SMOKE: PASS, with ${skipped} check(s) not made`
        : "SMOKE: ALL PASS",
      );
      return { lines, exitCode: failed ? 1 : 0 };
    },
  };
}

/**
 * @param {unknown} env Worker env, used only in the in-process branch.
 * @param {string|undefined} base Origin to send real requests to, e.g.
 *   https://statcite.com. Falsy means in process.
 * @param {{fetch: typeof fetch, handleRequest: Function}} deps injection seam.
 */
export function makeCall(env, base, deps) {
  const { fetch: doFetch, handleRequest } = deps;
  if (!base) return (path, init) => handleRequest(new Request(`https://statcite.com${path}`, init), env);
  return async (path, init) => {
    try {
      return await doFetch(new URL(path, base), { ...init, signal: AbortSignal.timeout(30000) });
    } catch (e) {
      // A DNS, TLS or connection failure has no Response at all, and a raw
      // throw would escape withRetry and end the run in an unhandled rejection
      // rather than on the FAILURES line. 599 and this wording are both already
      // matched by looksTransient, so a blip retries and a dead origin reports.
      return new Response(
        JSON.stringify({ error: { code: "unreachable", message: `fetch failed: ${e?.message ?? e}` } }),
        { status: 599, headers: { "content-type": "application/json" } },
      );
    }
  };
}
