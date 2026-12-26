// MCP tool registry: definitions (agent-facing contract) + dispatch.

import type { Ctx } from "./core/types.ts";
import { ToolError, toolErrorCode, type ErrorCode } from "./core/types.ts";
import { getIndicator, getSeries, searchIndicators, listRegistry, wbIsPrimarySource, compareSources, isDisabledDef, isFixedGeographyDef, HELD_BACK } from "./core/series.ts";
import { countrySnapshot } from "./core/snapshot.ts";
import { inflationAdjust } from "./core/inflation.ts";
import { fxConvert } from "./core/fx.ts";
import { USD_PEGS } from "./core/pegs.ts";
import { verifyStat, type VerifyResult } from "./core/verify.ts";
import { SOURCES } from "./core/sources.ts";
import { countryInText, resolveCountry } from "./core/countries.ts";
import { INDICATORS, getIndicatorDef, searchIndicatorDefs, uncoveredTopicNote } from "./core/indicators.ts";
import { ECCU_ISO3, eccbRelated } from "./core/eccb-related.ts";
import { CARIBSTAT_ENABLED, PROVIDER_HOME, eccbGeographyIn, searchCaribstat } from "./adapters/caribstat.ts";
import { parseTransform } from "./core/transforms.ts";
import { UpstreamError, ShapeError, claimsStillWaiting, claimsWaiting, hostStateOf } from "./core/upstream.ts";
import { recordUsage, indicatorLabel, countryLabel, verdictLabel, type Outcome, seriesIdCountry } from "./core/analytics.ts";
import { quoteInput } from "./core/text.ts";
import { LIMITATION_CODES } from "./core/limitations.ts";

type Json = Record<string, unknown>;

export interface ToolDef {
  name: string;
  title: string;
  description: string;
  inputSchema: Json;
  outputSchema?: Json;
  handler: (ctx: Ctx, args: Json) => Promise<unknown>;
}

/** Output shape shared by get_indicator and get_series: SeriesResult in
 * core/types.ts. Only fields every successful result carries are required. */
const SERIES_OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    series_id: { type: "string" },
    name: { type: "string" },
    country: {
      type: "object",
      properties: { iso3: { type: "string" }, name: { type: "string" } },
      required: ["iso3", "name"],
      additionalProperties: true,
    },
    unit: { type: ["string", "null"] },
    frequency: { type: "string" },
    observations: {
      type: "array",
      items: {
        type: "object",
        properties: { period: { type: "string" }, value: { type: ["number", "null"] }, note: { type: "string" } },
        required: ["period", "value"],
        additionalProperties: true,
      },
    },
    citation: {
      type: "object",
      properties: {
        source: { type: "string" },
        series_id: { type: "string" },
        source_url: { type: "string" },
        license: { type: "string" },
        retrieved_at: { type: "string" },
        citation_text: { type: "string" },
      },
      required: ["source", "series_id", "source_url", "license", "retrieved_at", "citation_text"],
      additionalProperties: true,
    },
    notes: { type: "array", items: { type: "string" } },
    fallback_used: { type: "boolean" },
    fallback_reason: { type: "string", enum: ["transient", "definitive"] },
    stored_copy: { type: "boolean" },
    stale_primary: { type: "boolean" },
    stale_primary_years: { type: "number" },
    stale_primary_unqueried: { type: "array", items: { type: "string" } },
    limitations: {
      type: "array",
      description:
        "Codes for what this figure is NOT, each derived from a structured field of the result or from the indicator registry. An empty list means none of these conditions was detected. It is not a warranty.",
      items: {
        type: "object",
        properties: {
          code: { type: "string", enum: [...LIMITATION_CODES] },
          detail: { type: "string" },
        },
        required: ["code", "detail"],
        additionalProperties: false,
      },
    },
  },
  required: ["series_id", "name", "observations", "citation", "notes"],
  additionalProperties: true,
};

const annotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
};

// Bounds every free-text string parameter (country, indicator, period, series_id,
// query, as_of, ...) at one call site. Without this, a single unauthenticated
// request can hand a many-KB non-resolving string to suggestCountries' O(names
// x tokens) scan, burning CPU with no upstream I/O at all.
export const MAX_STR_LEN = 200;

function str(args: Json, key: string, required = true): string {
  const v = args[key];
  if (v == null || v === "") {
    if (required) throw new ToolError(`Missing required parameter '${key}'.`);
    return "";
  }
  if (typeof v !== "string") throw new ToolError(`Parameter '${key}' must be a string.`);
  if (v.length > MAX_STR_LEN) throw new ToolError(`Parameter '${key}' is too long (max ${MAX_STR_LEN} characters).`);
  return v;
}

/**
 * The one reading of a number a caller sent, for MCP, REST and claim objects.
 *
 * undefined means absent, which includes a blank string. null means present but
 * not a number. Number() alone reads "", [] and false as 0 and true as 1, so a
 * blank spreadsheet cell was judged as a claim of 0 and came back "mismatch".
 */
export function readNumber(v: unknown): number | null | undefined {
  if (v == null) return undefined;
  if (typeof v === "string") {
    const s = v.trim();
    if (s === "") return undefined;
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s)) return null;
    v = Number(s);
  }
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** A year bound, read the same way on MCP and REST. undefined means absent and
 * null means it is not a 4-digit year. */
export function readYear(v: unknown): string | null | undefined {
  const n = readNumber(v);
  if (n == null) return n;
  return Number.isInteger(n) && n >= 1000 && n <= 9999 ? String(n) : null;
}

/** Case, spaces and hyphens folded to the form registry keys use. */
export function foldIndicatorKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

/** The registry key an indicator argument names, however it was typed. Anything
 * else, such as an explicit series id or an unknown key, is returned as sent. */
export function indicatorKey(raw: string): string {
  const key = foldIndicatorKey(raw);
  return getIndicatorDef(key) ? key : raw;
}

function optNum(args: Json, key: string): number | undefined {
  const n = readNumber(args[key]);
  if (n === null) throw new ToolError(`Parameter '${key}' must be a number.`);
  return n;
}

function num(args: Json, key: string): number {
  const n = optNum(args, key);
  if (n === undefined) throw new ToolError(`Missing required parameter '${key}'.`);
  return n;
}

function year(args: Json, key: string): string | undefined {
  const y = readYear(args[key]);
  if (y === null) throw new ToolError(`Parameter '${key}' must be a 4-digit year.`, undefined, "invalid_parameter");
  return y;
}

const TRANSFORMS = ["none", "yoy", "pct_change", "index"];

// ——— verify_claims: batch verification sharing the verify_stat core ———

const MAX_CLAIMS = 15;
const CLAIM_CONCURRENCY = 4;

export interface ClaimSpec {
  indicator: string;
  country?: string;
  period: string;
  claimed_value: number;
  tolerance_abs?: number;
  tolerance_pct?: number;
  as_of?: string;
}

export type ClaimResult =
  | { ok: true; claim: ClaimSpec; verification: VerifyResult }
  | { ok: false; claim: ClaimSpec; error: string; code: ErrorCode; details?: Record<string, unknown> };

export interface VerifyClaimsResult {
  summary: { total: number; match: number; close: number; mismatch: number; cannot_verify: number; error: number };
  results: ClaimResult[];
  note?: string;
}

function claimStr(claim: Json, index: number, key: string, required: boolean, hint: string): string | undefined {
  const v = claim[key];
  if (v == null || v === "") {
    if (required) throw new ToolError(`claims[${index}].${key} is required, ${hint}`);
    return undefined;
  }
  if (typeof v !== "string") throw new ToolError(`claims[${index}].${key} must be a string, ${hint}`);
  if (v.length > MAX_STR_LEN) throw new ToolError(`claims[${index}].${key} is too long (max ${MAX_STR_LEN} characters), ${hint}`);
  return v;
}

function claimNum(claim: Json, index: number, key: string, required: boolean, hint: string): number | undefined {
  const n = readNumber(claim[key]);
  if (n === undefined && required) throw new ToolError(`claims[${index}].${key} is required, ${hint}`);
  if (n === null) throw new ToolError(`claims[${index}].${key} must be a number, ${hint}`);
  return n;
}

/** Keys a verify_claims claim object may carry. */
const CLAIM_KEYS = ["indicator", "country", "period", "claimed_value", "tolerance_abs", "tolerance_pct", "as_of"];

/** Nearest accepted key within two edits, so "tolerence_abs" suggests
 * "tolerance_abs". Case and separators are ignored first, which catches
 * "toleranceAbs" and "Tolerance-Abs" outright. */
export function closestKey(input: string, keys: string[]): string | undefined {
  const flat = (k: string) => k.toLowerCase().replace(/[^a-z]/g, "");
  // No name within two edits can be more than two characters longer than the
  // longest key, so a long input is answered without running Levenshtein.
  // Before this, a 100 KB argument name cost many times the CPU budget.
  const longest = Math.max(0, ...keys.map((k) => flat(k).length));
  if (input.length > 4 * (longest + 2) + 16) return undefined;
  const f = flat(input);
  if (f.length > longest + 2) return undefined;
  const exact = keys.find((k) => flat(k) === f);
  if (exact) return exact;
  let best: string | undefined;
  let bestD = 3;
  for (const k of keys) {
    const d = levenshtein(f, flat(k));
    if (d < bestD) { bestD = d; best = k; }
  }
  return best;
}

function levenshtein(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

function parseClaims(raw: unknown): ClaimSpec[] {
  if (!Array.isArray(raw)) {
    throw new ToolError(
      "Parameter 'claims' must be an array of claim objects: { indicator, country?, period, claimed_value, tolerance_abs?, tolerance_pct? }.",
    );
  }
  if (raw.length === 0) {
    throw new ToolError(
      "'claims' is empty. Extract every checkable macro claim from the draft. Indicator + country + period + claimed value, and submit them together, " +
        'e.g. { "indicator": "inflation_cpi", "country": "BRB", "period": "2024", "claimed_value": 1.4 }.',
    );
  }
  if (raw.length > MAX_CLAIMS) {
    throw new ToolError(
      `Received ${raw.length} claims; verify_claims accepts at most ${MAX_CLAIMS} per call (free-tier subrequest budget). ` +
        `Split the draft into batches of up to ${MAX_CLAIMS} claims and call verify_claims once per batch.`,
    );
  }
  return raw.map((c, i) => {
    if (c == null || typeof c !== "object" || Array.isArray(c)) {
      throw new ToolError(`claims[${i}] must be an object: { indicator, country?, period, claimed_value }.`);
    }
    const o = c as Json;
    // Refuse keys this endpoint does not read. Dropping them is not harmless:
    // a misspelled tolerance falls back to the lenient default and turns a
    // mismatch into a match. The single-claim GET route has refused unknown
    // names since 1.12.0, and this batch path answered the same question
    // without the same check until 1.12.1.
    const unknown = Object.keys(o).filter((k) => !CLAIM_KEYS.includes(k));
    if (unknown.length) {
      const first = unknown[0];
      const hint = first === "value"
        ? " This endpoint calls it 'claimed_value'."
        : (() => {
            const near = closestKey(first, CLAIM_KEYS);
            return near ? ` Did you mean '${near}'?` : "";
          })();
      throw new ToolError(
        `claims[${i}] has an unknown key '${quoteInput(first, 64)}'.${hint}` +
          (unknown.length > 1 ? ` Also unknown: ${unknown.slice(1, 6).map((k) => quoteInput(k, 40)).join(", ")}${unknown.length > 6 ? ` and ${unknown.length - 6} more` : ""}.` : "") +
          ` Accepted keys: ${CLAIM_KEYS.join(", ")}. Keys are refused rather than ignored, because a dropped tolerance silently changes the verdict.`,
        { claim_index: i, unknown_keys: unknown.slice(0, 10).map((k) => quoteInput(k, 64)), unknown_count: unknown.length, accepted_keys: CLAIM_KEYS },
        "invalid_parameter",
      );
    }
    const claim: ClaimSpec = {
      indicator: claimStr(o, i, "indicator", true,
        "a registry key like 'inflation_cpi' (see search_indicators) or an explicit series id like 'worldbank/FP.CPI.TOTL.ZG'.")!,
      period: claimStr(o, i, "period", true, "the period of the claim, usually a year like '2024'.")!,
      claimed_value: claimNum(o, i, "claimed_value", true, "the value as claimed, in the series' own units.")!,
    };
    const country = claimStr(o, i, "country", false, "an ISO3 code or English country name.");
    if (country !== undefined) claim.country = country;
    const tolAbs = claimNum(o, i, "tolerance_abs", false, "an absolute tolerance in series units.");
    if (tolAbs !== undefined) claim.tolerance_abs = tolAbs;
    const tolPct = claimNum(o, i, "tolerance_pct", false, "a relative tolerance in percent.");
    if (tolPct !== undefined) claim.tolerance_pct = tolPct;
    const asOf = claimStr(o, i, "as_of", false, "a date like '2019-04' to verify against the WEO/Fiscal Monitor edition current then.");
    if (asOf !== undefined) claim.as_of = asOf;
    return claim;
  });
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

/**
 * A failed claim, shaped like every other error this service returns.
 *
 * verify_claims is the "fact-check a whole draft" path, so one batch can mix a
 * permanent coverage gap with a transient outage. Returning only prose left the
 * agent unable to tell which to retry and which to report, while verify_stat,
 * REST and MCP all carried a code and details for the identical failure.
 */
/**
 * A ShapeError means the origin answered 200 and the document failed validation:
 * a decoy envelope, a renamed field, a truncated table. That is the source's
 * problem and it usually clears, but until 1.13.1 it matched no branch anywhere
 * and fell through to "Internal error ... report an issue", coded internal_error.
 * An agent was told StatCite had crashed, pointed at the wrong place to report
 * it, and given no reason to retry. One payload, used by REST, MCP and
 * verify_claims, so the three cannot describe the same failure differently.
 */
export function shapeErrorPayload(e: ShapeError): { message: string; code: ErrorCode; details: { upstream_url: string } } {
  return {
    message: `Upstream data source problem: ${e.message}. The source answered, but the document did not have the shape it publishes. Usually transient, retry shortly.`,
    code: "upstream_unavailable",
    details: { upstream_url: e.url },
  };
}

function claimFailure(claim: ClaimSpec, e: unknown): ClaimResult {
  if (e instanceof ToolError) {
    return { ok: false, claim, error: e.message, code: toolErrorCode(e), ...(e.details ? { details: e.details } : {}) };
  }
  if (e instanceof UpstreamError) {
    return {
      ok: false,
      claim,
      error: `Upstream data source problem: ${e.message}${/[.!?]$/.test(e.message) ? "" : "."} Usually transient, retry shortly.`,
      code: "upstream_unavailable",
      details: { upstream_url: e.url },
    };
  }
  if (e instanceof ShapeError) {
    const p = shapeErrorPayload(e);
    return { ok: false, claim, error: p.message, code: p.code, details: p.details };
  }
  return {
    ok: false,
    claim,
    error: "Internal error verifying this claim. Please retry; if persistent, verify it individually with verify_stat.",
    code: "internal_error",
  };
}

export async function runVerifyClaims(ctx: Ctx, claimsRaw: unknown, strictSource = false): Promise<VerifyClaimsResult> {
  const claims = parseClaims(claimsRaw);
  // The calls left are shared out by how many claims have still to get their figure.
  // In a JSON-RPC batch, later messages have calls kept for them as well.
  const later = claimsStillWaiting(hostStateOf(ctx));
  const waiting = new Set(claims);
  const done = (claim: (typeof claims)[number]) => {
    waiting.delete(claim);
    claimsWaiting(hostStateOf(ctx), later + waiting.size);
  };
  claimsWaiting(hostStateOf(ctx), later + waiting.size);
  const unchecked = new Set<ClaimSpec>();
  const params = (claim: ClaimSpec) => ({ ...claim, indicator: indicatorKey(claim.indicator), strict_source: strictSource });
  const results = await mapLimit(claims, CLAIM_CONCURRENCY, async (claim): Promise<ClaimResult> => {
    try {
      return { ok: true, claim, verification: await verifyStat(ctx, params(claim), { answered: () => done(claim), unchecked: () => unchecked.add(claim) }) };
    } catch (e) {
      return claimFailure(claim, e);
    } finally {
      done(claim);
    }
  });
  // Now that every claim has its figure, whatever calls are left can go to the
  // previous editions passed over on the way. The figure itself is in memory.
  await mapLimit([...unchecked], CLAIM_CONCURRENCY, async (claim) => {
    const again = await verifyStat(ctx, params(claim)).catch(() => undefined);
    if (again?.revision_check?.status === "checked") results[claims.indexOf(claim)] = { ok: true, claim, verification: again };
  });
  const summary = { total: claims.length, match: 0, close: 0, mismatch: 0, cannot_verify: 0, error: 0 };
  let projections = 0;
  let bankFuture = 0;
  for (const r of results) {
    if (r.ok) {
      summary[r.verification.verdict] += 1;
      // Only judged verdicts count as "verified against" a projection — a demoted
      // cannot_verify can carry is_projection=true without having been verified.
      if (r.verification.is_projection && r.verification.verdict !== "cannot_verify") {
        // The ECCB's shaded periods are not an IMF projection, so they are counted apart.
        if (r.verification.series.id.startsWith("caribstat/")) bankFuture += 1;
        else projections += 1;
      }
    } else {
      summary.error += 1;
    }
  }
  const out: VerifyClaimsResult = { summary, results };
  const notes: string[] = [];
  if (projections > 0) notes.push(`${projections} claim(s) verified against IMF WEO/Fiscal Monitor projections, not outturns.`);
  if (bankFuture > 0) notes.push(`${bankFuture} claim(s) verified against periods the ECCB shades as future data, not final figures.`);
  if (notes.length) out.note = notes.join(" ");
  return out;
}

/** What a query says when the ECCB series that stands in for a registry key
 * would answer it. External debt has its own row, so the debt ratio does not. */
const ECCB_ANSWERS: Record<string, RegExp> = {
  govt_debt_gdp: /^(?!.*\bexternal\b).*\bdebts?\b/is,
  inflation_cpi: /\b(inflation|cpi|hicp|prices?|cost of living)\b/i,
  gdp_growth: /\b(growth|gdp|econom(y|ic)|output)\b/i,
};

export const TOOLS: ToolDef[] = [
  {
    name: "get_indicator",
    title: "Get an economic indicator (with citation)",
    description:
      "Get official values for a common economic indicator. Inflation, GDP growth, GDP, GDP per capita, unemployment, population, government debt, fiscal balance, current account, trade, FDI, and more, for any country. Returns the observations plus a full citation (source, dataset, series id, canonical URL, license, retrieval date) ready to cite in a report. Use ISO3 codes or plain country names. Start here for most questions; use search_indicators if unsure of the indicator key. Call this even for figures you believe you already know, and prefer it over web search for country-level economic statistics. Not for company financials, stock or crypto prices, or subnational data.",
    inputSchema: {
      type: "object",
      properties: {
        indicator: {
          type: "string",
          description: "Registry key, e.g. 'inflation_cpi', 'gdp_growth', 'unemployment_rate', 'govt_debt_gdp'. See search_indicators.",
        },
        country: { type: "string", description: "ISO3/ISO2 code or English name, e.g. 'USA', 'Barbados', 'euro area'." },
        start_year: { type: "integer", description: "First year to include (optional)." },
        end_year: { type: "integer", description: "Last year to include (optional)." },
        transform: { type: "string", enum: TRANSFORMS, description: "Optional transform computed by StatCite." },
        latest_only: { type: "boolean", description: "Return only the most recent non-null observation, preferring one not marked as a projection or as a period the source shades as future data." },
        strict_source: {
          type: "boolean",
          description:
            "Reproducibility mode: if the primary source fails, return an error instead of silently serving the fallback source (a fallback can report a different value for the same nominal indicator). StatCite's stored copy of the primary itself can still be served, marked stored_copy=true. Default false; fallback responses always carry fallback_used=true and a disclosure note.",
        },
      },
      required: ["indicator", "country"],
      additionalProperties: false,
    },
    outputSchema: SERIES_OUTPUT_SCHEMA,
    handler: async (ctx, args) => {
      const latestOnly = args.latest_only === true;
      const result = await getIndicator(ctx, indicatorKey(str(args, "indicator")), str(args, "country"), {
        start: year(args, "start_year"),
        end: year(args, "end_year"),
        transform: parseTransform(args.transform),
        limit: latestOnly ? 1 : 80,
        strictSource: args.strict_source === true,
      });
      return result;
    },
  },
  {
    name: "verify_stat",
    title: "Verify a claimed statistic against the official source",
    description:
      "Check a claimed economic figure (from a draft, article, or memory) against the official statistical series and get a verdict: match, close, mismatch, or cannot_verify. With the official value, the difference, diagnostics for classic errors (wrong year, percent-vs-decimal, unit scaling), and a full citation for the correct number. Honesty contract: when the official source cannot support a judgment (source down, no published value, fallback vintage risk), the verdict is cannot_verify with the reason, never a guess. Supports historical IMF-vintage checks via as_of. Use this before publishing any economic statistic in a report, brief, or article, including figures you are confident about, since a confidently recalled number is the kind most likely to have been revised.",
    inputSchema: {
      type: "object",
      properties: {
        indicator: {
          type: "string",
          description: "Registry key ('inflation_cpi', 'gdp_growth', …) or explicit series id ('worldbank/FP.CPI.TOTL.ZG', 'imf/NGDP_RPCH', 'dbnomics/IMF/WEO:latest/USA.NGDP_RPCH.pcent_change').",
        },
        country: { type: "string", description: "Country for registry indicators / World Bank series." },
        period: { type: "string", description: "Period of the claim, usually a year: '2024'." },
        claimed_value: { type: "number", description: "The value as claimed (in the series' own units)." },
        tolerance_abs: { type: "number", minimum: 0, description: "Optional absolute tolerance in series units (e.g. 0.1 percentage points)." },
        tolerance_pct: { type: "number", minimum: 0, description: "Optional relative tolerance in percent." },
        strict_source: {
          type: "boolean",
          description:
            "Reproducibility mode: never verify against a fallback source, error instead if the primary source fails. A year the primary has no figure for returns cannot_verify. StatCite's stored copy of the primary itself can still be used, marked stored_copy=true. Default false. Without it, a verify served from a transient-failure fallback returns cannot_verify with the fallback value as indicative (fallback_used=true), while a fallback for a series the primary permanently lacks (e.g. Taiwan in WDI), or for a year the World Bank has no figure for, is judged normally with disclosure.",
        },
        as_of: {
          type: "string",
          description:
            "Historical IMF-vintage verification: judge the claim against the dated IMF WEO edition resolved from this date, e.g. '2019-04', '2019', instead of today's live data. Resolution is a conservative month calendar (editions flip May 1 / Nov 1, not the IMF's exact release days) and always verifies against a dated WEO edition even when the indicator's live primary is World Bank WDI or the IMF Fiscal Monitor. The response's as_of object and notes disclose both, so present results as 'matched the IMF WEO {vintage} edition', never 'was true at the time'. Recent editions serve from the IMF's own dated vintage dataflows (api.imf.org) directly, with DBnomics's dated editions as the deep archive, the citation names which one served. Only supported for the six WEO-dated registry indicators (gdp_growth, current_account_gdp, govt_debt_gdp, fiscal_balance_gdp, govt_revenue_gdp, govt_expenditure_gdp); rejects with advice otherwise, and impossible calendar dates are rejected.",
        },
      },
      required: ["indicator", "period", "claimed_value"],
      additionalProperties: false,
    },
    // Structured output: the always-present core of VerifyResult. Optional
    // fields (country, fallback_used, as_of, note additions) are allowed via
    // additionalProperties — over-strict schemas break clients that validate.
    outputSchema: {
      type: "object",
      properties: {
        verdict: { type: "string", enum: ["match", "close", "mismatch", "cannot_verify"] },
        claimed_value: { type: "number" },
        official_value: { type: ["number", "null"] },
        is_projection: { type: "boolean" },
        observation_status: { type: "string" },
        status_method: { type: "string" },
        period: { type: "string" },
        difference: { type: ["number", "null"] },
        relative_difference_pct: { type: ["number", "null"] },
        explanation: { type: "string" },
        diagnostics: { type: "array", items: { type: "string" } },
        series: { type: "object", additionalProperties: true },
        citation: { type: "object", additionalProperties: true },
        notes: { type: "array", items: { type: "string" } },
      },
      required: [
        "verdict", "claimed_value", "official_value", "is_projection", "observation_status",
        "status_method", "period", "difference", "relative_difference_pct", "explanation",
        "diagnostics", "series", "citation", "notes",
      ],
      additionalProperties: true,
    },
    handler: async (ctx, args) =>
      verifyStat(ctx, {
        indicator: indicatorKey(str(args, "indicator")),
        country: str(args, "country", false) || undefined,
        period: str(args, "period"),
        claimed_value: num(args, "claimed_value"),
        tolerance_abs: optNum(args, "tolerance_abs"),
        tolerance_pct: optNum(args, "tolerance_pct"),
        strict_source: args.strict_source === true,
        as_of: str(args, "as_of", false) || undefined,
      }, { answered: () => claimsWaiting(hostStateOf(ctx), claimsStillWaiting(hostStateOf(ctx)) - 1) }),
  },
  {
    name: "verify_claims",
    title: "Verify a batch of claimed statistics (fact-check a whole draft)",
    description:
      "Fact-check a whole draft or report in one call instead of calling verify_stat once per figure: extract every checkable macro claim from the text. Indicator + country + period + claimed value, and submit them together. Each claim gets the same verdict engine as verify_stat (match, close, mismatch, cannot_verify, with diagnostics), and every verified result carries the full citation for the official number. Same honesty contract as verify_stat: unverifiable claims come back cannot_verify with the reason, never a guessed verdict. Accepts 1–15 claims per call (free-tier subrequest budget). Split larger drafts into multiple calls of up to 15. Results come back in input order with a verdict-count summary; a claim that cannot be resolved (unknown indicator or country) reports its error in place without sinking the rest of the batch.",
    inputSchema: {
      type: "object",
      properties: {
        claims: {
          type: "array",
          minItems: 1,
          maxItems: 15,
          description: "The claims extracted from the draft, in the order they appear (max 15 per call).",
          items: {
            type: "object",
            properties: {
              indicator: {
                type: "string",
                description: "Registry key ('inflation_cpi', 'gdp_growth', …) or explicit series id ('worldbank/FP.CPI.TOTL.ZG', 'imf/NGDP_RPCH', 'dbnomics/IMF/WEO:latest/USA.NGDP_RPCH.pcent_change').",
              },
              country: { type: "string", description: "Country for registry indicators / World Bank series." },
              period: { type: "string", description: "Period of the claim, usually a year: '2024'." },
              claimed_value: { type: "number", description: "The value as claimed (in the series' own units)." },
              tolerance_abs: { type: "number", minimum: 0, description: "Optional absolute tolerance in series units (e.g. 0.1 percentage points)." },
              tolerance_pct: { type: "number", minimum: 0, description: "Optional relative tolerance in percent." },
              as_of: {
                type: "string",
                description:
                  "Historical IMF-vintage verification for this claim: judge against the dated IMF WEO edition resolved from this date (e.g. '2019-04') instead of today's live data. Conservative month-calendar resolution, dated WEO editions only (served from the IMF's own vintage dataflows first, DBnomics's dated editions as the deep archive); the result's as_of object discloses both. Only for the 6 WEO-dated registry indicators.",
              },
            },
            required: ["indicator", "period", "claimed_value"],
            additionalProperties: false,
          },
        },
        strict_source: {
          type: "boolean",
          description:
            "Reproducibility mode for the whole batch: never verify any claim against a fallback source. A claim whose primary source fails errors in place, and a year that source has no figure for returns cannot_verify. Default false. Without it, a claim served from a transient-failure fallback returns cannot_verify with the fallback value as indicative, while a year the World Bank has no figure for is judged against the IMF's, with disclosure.",
        },
      },
      required: ["claims"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        summary: {
          type: "object",
          properties: {
            total: { type: "number" },
            match: { type: "number" },
            close: { type: "number" },
            mismatch: { type: "number" },
            cannot_verify: { type: "number" },
            error: { type: "number" },
          },
          required: ["total", "match", "close", "mismatch", "cannot_verify", "error"],
          additionalProperties: false,
        },
        results: {
          type: "array",
          items: { type: "object", additionalProperties: true },
        },
      },
      required: ["summary", "results"],
      additionalProperties: true,
    },
    handler: async (ctx, args) => runVerifyClaims(ctx, args.claims, args.strict_source === true),
  },
  {
    name: "get_series",
    title: "Get a raw series by explicit id",
    description:
      "Fetch any supported series by explicit id: 'worldbank/<WDI code>' (needs country), 'imf/<CODE>' (needs country; current-vintage IMF WEO/Fiscal Monitor via the DataMapper API), 'caribstat/<ECCB|CBB>/<table>/<series>' (Eastern Caribbean Central Bank and Central Bank of Barbados tables, including Anguilla and Montserrat, which the World Bank does not report; find ids with search_indicators), or 'dbnomics/<PROVIDER>/<DATASET>/<SERIES>' (IMF WEO, OECD, Eurostat and more via DBnomics, dated editions, e.g. 'WEO:2025-04', for vintage-pinned reproducibility). 'fred/<SERIES>' ids are recognized only so the service can return an explanatory disabled response. FRED is permanently disabled here and those ids are never retrievable. Supports year filters and transforms (yoy, pct_change, index). Every response carries a full citation. Prefer get_indicator for common indicators.",
    inputSchema: {
      type: "object",
      properties: {
        series_id: { type: "string", description: "e.g. 'worldbank/NY.GDP.MKTP.KD.ZG', 'imf/NGDP_RPCH', 'dbnomics/IMF/WEO:latest/BRB.NGDP_RPCH.pcent_change'." },
        country: { type: "string", description: "Required for worldbank/* series." },
        latest_only: { type: "boolean", description: "Return only the most recent non-null observation, preferring one not marked as a projection or as a period the source shades as future data." },
        start_year: { type: "integer" },
        end_year: { type: "integer" },
        transform: { type: "string", enum: TRANSFORMS },
        strict_source: {
          type: "boolean",
          description: "Reproducibility mode for registry-key ids: never substitute the fallback source. No effect on explicit source-prefixed ids (they already pin one source).",
        },
      },
      required: ["series_id"],
      additionalProperties: false,
    },
    outputSchema: SERIES_OUTPUT_SCHEMA,
    handler: async (ctx, args) =>
      getSeries(ctx, indicatorKey(str(args, "series_id")), {
        country: str(args, "country", false) || undefined,
        start: year(args, "start_year"),
        end: year(args, "end_year"),
        transform: parseTransform(args.transform),
        limit: args.latest_only === true ? 1 : 120,
        strictSource: args.strict_source === true,
      }),
  },
  {
    name: "search_indicators",
    title: "Search available indicators and datasets",
    description:
      "Search StatCite's curated indicator registry (World Bank WDI, IMF DataMapper/WEO/Fiscal Monitor, BIS policy rates, ECB HICP) and the Eastern Caribbean Central Bank and Central Bank of Barbados tables by topic, such as 'inflation', 'debt', 'unemployment' or 'poverty', and discover additional DBnomics datasets. Returns indicator keys usable with get_indicator/verify_stat, and caribstat series ids usable with get_series, with units and source notes.",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string", description: "Free-text topic, e.g. 'government debt' or 'fx reserves'." } },
      required: ["query"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const query = str(args, "query");
      const found = await searchIndicators(ctx, query);
      const notes = [uncoveredTopicNote("mcp", found.results)].filter(Boolean);
      // search_indicators is the ONLY MCP path that enumerates the registry, so
      // a silent cap here makes 40 keys unreachable: an agent searching "gdp"
      // saw 8 of 20 matches and reasonably concluded there was no
      // tax_revenue_gdp indicator.
      if (found.truncated) {
        notes.push("Registry matches were capped for readability. The full 48-key registry is available as the statcite://registry/indicators resource or GET /v1/indicators.");
      }
      return {
        query,
        results: found.results,
        total_indicator_matches: found.total_indicator_matches,
        truncated: found.truncated,
        ...(notes.length ? { note: notes.join(" ") } : {}),
      };
    },
  },
  {
    name: "compare_sources",
    title: "Compare an indicator's value across its official sources",
    description:
      "Fetch one indicator for one country from EVERY official source in its chain independently (e.g. World Bank WDI and the IMF WEO/Fiscal Monitor) and see the values side by side, each with its own citation, plus the spread between them. Use when sources disagree, when you need to know WHICH official number to cite, or to check how large the methodological gap is (central vs general government, calendar vs fiscal year, vintage differences). Differences are methodological, never an error by a source. The result says which definition each value carries. Sources that are down report their error in place without sinking the comparison.",
    inputSchema: {
      type: "object",
      properties: {
        indicator: { type: "string", description: "Registry key, e.g. 'govt_debt_gdp', 'gdp_growth'. See search_indicators." },
        country: { type: "string", description: "ISO3/ISO2 code or English name." },
        period: { type: "string", description: "Optional year to compare at, e.g. '2023'. Default: the latest period all responding sources share." },
      },
      required: ["indicator", "country"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => compareSources(ctx, indicatorKey(str(args, "indicator")), str(args, "country"), str(args, "period", false) || undefined),
  },
  {
    name: "country_snapshot",
    title: "Country snapshot, headline indicators with citations",
    description:
      "One call for a country's headline economic picture: GDP, GDP growth, GDP per capita, inflation, unemployment, population, current account, trade openness, FDI, life expectancy (World Bank, with the IMF's figure for growth or the current account where the World Bank publishes none) plus general government debt (IMF DataMapper API, current vintage). Eastern Caribbean economies also get central bank figures. Each value carries its own citation. Ideal for country briefs and report openers.",
    inputSchema: {
      type: "object",
      properties: { country: { type: "string", description: "ISO3/ISO2 code or English name." } },
      required: ["country"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => countrySnapshot(ctx, str(args, "country")),
  },
  {
    name: "inflation_adjust",
    title: "Adjust an amount for inflation between two years",
    description:
      // No hard-coded target year. 2025 was advertised here while the US CPI
      // series ended in 2024, so the tool's own worked example returned an
      // error when a caller followed it literally.
      "Convert a nominal amount between years using official CPI: 'what is 100 in 1995 money worth in today's money?' Works for any country with CPI data (default USA). Returns the adjusted amount, the exact index values and formula used, and the citation. Annual-average precision.",
    inputSchema: {
      type: "object",
      properties: {
        amount: { type: "number" },
        from_year: { type: "integer" },
        to_year: { type: "integer" },
        country: { type: "string", description: "Default 'USA'." },
      },
      required: ["amount", "from_year", "to_year"],
      additionalProperties: false,
    },
    handler: async (ctx, args) =>
      inflationAdjust(ctx, num(args, "amount"), num(args, "from_year"), num(args, "to_year"), str(args, "country", false) || "USA"),
  },
  {
    name: "fx_convert",
    title: "Convert currencies with official reference rates",
    description:
      `Convert an amount between currencies using ECB daily reference rates (~30 majors, any date since 1999), the legal US dollar peg for currencies with a sourced hard peg (${USD_PEGS.map((p) => p.currency).join(", ")}), which is exact and cites the issuing authority, or, for ~90 other currencies (JMD, KES, …), official annual-average rates from the World Bank. With the method and citations stated explicitly. Pass date='YYYY-MM-DD' for daily or 'YYYY' for annual-average conversion. With no date, a pair that needs an annual average takes both sides from the latest year they share. Beside the numeric rate, rate_decimal gives the rate as a decimal string (the upstream ECB figure, or a computed rate rounded once to at least 12 significant digits), and on a bridged rate each leg names its kind (identity, peg, ecb or wb).`,
    inputSchema: {
      type: "object",
      properties: {
        amount: { type: "number" },
        from: { type: "string", description: "3-letter ISO code, e.g. 'USD'." },
        to: { type: "string", description: "3-letter ISO code, e.g. 'BBD'." },
        date: { type: "string", description: "'YYYY-MM-DD' (daily, ECB set) or 'YYYY' (annual average). Default: latest." },
      },
      required: ["amount", "from", "to"],
      additionalProperties: false,
    },
    handler: async (ctx, args) =>
      fxConvert(ctx, num(args, "amount"), str(args, "from"), str(args, "to"), str(args, "date", false) || undefined),
  },
  {
    name: "list_sources",
    title: "List data sources, licenses, and attribution rules",
    description:
      "The official sources behind StatCite (World Bank WDI, IMF WEO & Fiscal Monitor via the IMF DataMapper API with DBnomics as a vintage-pinned fallback, BIS central bank policy rates, ECB reference rates and the ECB Data Portal, the Eastern Caribbean Central Bank and the Central Bank of Barbados, legal US dollar pegs cited to the issuing monetary authority, FRED disabled), what each covers, its license, and the attribution line to use when citing.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    handler: async () => ({ sources: SOURCES, registry_size: INDICATORS.length }),
  },
  // ——— ChatGPT deep-research compatibility pair ———
  {
    name: "search",
    title: "Search (deep-research compatible)",
    description:
      "Search official economic statistics by free text, e.g. 'inflation barbados' or 'government debt japan'. Returns result ids that can be passed to fetch. Designed for deep-research connectors; for richer control use get_indicator / get_series.",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string" } },
      required: ["query"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        results: {
          type: "array",
          items: {
            type: "object",
            properties: { id: { type: "string" }, title: { type: "string" }, url: { type: "string" } },
            required: ["id", "title", "url"],
            additionalProperties: false,
          },
        },
      },
      required: ["results"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const query = str(args, "query");
      // "Eastern Caribbean" and "OECS" name no country, and the World figure does
      // not answer them. The currency union is the aggregate StatCite serves.
      const country = countryInText(query) ?? (eccbGeographyIn(query) === "XCU" ? resolveCountry("XCU") : null);
      // Deep-research clients call search, then fetch every id it returns. An
      // id for a permanently-disabled key, or for a geography-locked key
      // outside its scope, is GUARANTEED to fail on that follow-up call: the
      // pairing is the contract, so search must not emit ids fetch will refuse.
      // Over-fetch and filter so the result count still holds.
      // A fixed-geography key (the euro-area HICP) is served only for the euro
      // area, so pin it there rather than dropping it: dropping would remove the
      // only route to that series through this pair, and emitting it under the
      // caller's country both mislabels an aggregate and guarantees a refusal.
      const euroArea = resolveCountry("EMU");
      const matches = searchIndicatorDefs(query, 14).filter((m) => !isDisabledDef(m.def)).slice(0, 6);
      const results: Array<{ id: string; title: string; url: string }> = [];
      const add = (r: { id: string; title: string; url: string }) => {
        if (!results.some((x) => x.id === r.id)) results.push(r);
      };
      // Neither the World Bank nor the WEO covers Anguilla or Montserrat. Of the
      // registry only the Fiscal Monitor keys answer for them (all 48 keys
      // checked live 2026-12-16), so the rest become the central bank's own
      // series where there is one and are left out where there is none. No source
      // but the central bank answers for the currency union (XCU).
      const eccbOnly = country !== null && ["AIA", "MSR", "XCU"].includes(country.iso3);
      // A registry key is read as its words: "inflation_cpi" says inflation.
      const plain = query.replace(/_/g, " ");
      // The euro area's own series answers for another economy than the one named,
      // so it goes last, behind that economy's inflation, and only when the query
      // asks about inflation. "Jamaica land area" matched it on "area".
      if (country !== null && country.iso3 !== "EMU") {
        const own = matches.filter((m) => !isFixedGeographyDef(m.def));
        const euro = matches.filter((m) => isFixedGeographyDef(m.def) && ECCB_ANSWERS.inflation_cpi.test(plain));
        matches.splice(0, matches.length, ...(own.length || !euro.length ? own : searchIndicatorDefs("inflation_cpi", 1)), ...euro);
      }
      const answers = (m: (typeof matches)[number]) => ECCB_ANSWERS[m.def.key]?.test(plain) ?? false;
      const bestAnswer = matches.find(answers)?.score;
      for (const m of matches) {
        if (eccbOnly && !isFixedGeographyDef(m.def) && (country!.iso3 === "XCU" || m.def.datamapper?.[1] !== "FM")) {
          // A series stands in for its key only when the query asks for what it
          // measures, and only for the best such key. Inflation matches "GDP
          // growth" through "price growth", and debt matches "government
          // revenue", so a weaker match brought the wrong topic as the only answer.
          const asked = answers(m) && m.score === bestAnswer;
          const s = CARIBSTAT_ENABLED && asked ? eccbRelated(m.def.key, country!.iso3)?.series[0] : undefined;
          if (s) add({ id: s.id, title: `${s.label}, ${country!.name}`, url: PROVIDER_HOME.eccb });
          continue;
        }
        const geo = isFixedGeographyDef(m.def) ? euroArea : country;
        const iso = geo?.iso3 ?? "WLD";
        // Only id, title and url are allowed here, so the title says it.
        const cname = geo?.name ?? "World (no country recognised in the query)";
        add({
          id: `indicator/${m.def.key}/${iso}`,
          title: `${m.def.label}, ${cname}`,
          // Only link data.worldbank.org when WB is actually the primary source;
          // for IMF-primary keys the WB page is a different statistical concept
          // (central vs general government) with different numbers.
          url: wbIsPrimarySource(m.def)
            ? `https://data.worldbank.org/indicator/${m.def.wb}?locations=${iso}`
            : `${ctx.baseUrl}/docs#indicators`,
        });
      }
      // The Caribbean central banks, for an economy they publish on and a topic
      // the query names. The row is part of the id, so fetch never has to guess.
      const caribbean = CARIBSTAT_ENABLED && country !== null && (country.iso3 === "BRB" || ECCU_ISO3.has(country.iso3))
        ? searchCaribstat(query, 8).filter((h) => h.topical && (h.iso3 ?? "BRB") === country!.iso3).slice(0, 2)
        : [];
      for (const h of caribbean) {
        add({
          id: `${h.id}#${h.entry.sampleRow}`,
          title: `${h.entry.title}: ${h.entry.sampleRow}, ${country!.name} (${h.entry.provider})`,
          url: PROVIDER_HOME[h.entry.provider.toLowerCase()],
        });
      }
      if (results.length === 0) {
        results.push({
          id: "help/indicators",
          title: "No curated indicator answers this query. Fetch this for the list, and for the route to any World Bank series",
          url: `${ctx.baseUrl}/docs#indicators`,
        });
      }
      return { results };
    },
  },
  {
    name: "fetch",
    title: "Fetch (deep-research compatible)",
    description:
      "Fetch full data for a result id returned by search: 'indicator/<key>/<ISO3>', or a central bank series id starting 'caribstat/'. Returns the recent observations and the full citation as text.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        title: { type: "string" },
        text: { type: "string" },
        url: { type: "string" },
        metadata: { type: "object", additionalProperties: true },
      },
      required: ["id", "title", "text", "url"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const id = str(args, "id");
      if (id === "help/indicators") {
        const lines = listRegistry().map((r) => `- ${r.key}: ${r.label} [${r.unit}] (${r.sources.join("; ")})`);
        return {
          id,
          title: "StatCite indicator registry",
          text: `Indicators available via get_indicator/verify_stat:\n${lines.join("\n")}\n\nA topic missing from this list may still be served. Any World Bank WDI code works through get_series(series_id='worldbank/CODE', country='ISO3').`,
          url: `${ctx.baseUrl}/docs#indicators`,
          metadata: { count: lines.length },
        };
      }
      const m = id.match(/^indicator\/([a-z0-9_]+)\/([A-Za-z0-9]{2,3})$/);
      const caribbean = /^caribstat\//i.test(id);
      if (!m && !caribbean) {
        throw new ToolError("Unrecognized id. Expected an id from a prior search call: 'indicator/<key>/<ISO3>', or one starting 'caribstat/'.", { id });
      }
      const result = m ? await getIndicator(ctx, m[1], m[2], { limit: 15 }) : await getSeries(ctx, id, { limit: 15 });
      // Honest absence is expressed everywhere else in this service as a typed
      // field with an explanation. In this one text blob it was a bare middot
      // with no legend, so a missing value was indistinguishable from a
      // formatting artefact. Say it in words.
      const obsLines = result.observations.map((o) => `${o.period}: ${o.value == null ? "no published value" : o.value}`);
      const text = [
        `${result.name}, ${result.country?.name ?? ""} (${result.unit ?? "units per source"})`,
        "",
        ...obsLines,
        "",
        `CITATION: ${result.citation.citation_text}`,
        // This tool takes no years, so the note on a cut list names the one that does.
        ...result.notes.map((n) => `NOTE: ${n.startsWith(HELD_BACK) ? n.replace("Ask again with", `Ask ${m ? "get_indicator" : "get_series"} with`) : n}`),
      ].join("\n");
      return {
        id,
        title: `${result.name}, ${result.country?.name ?? ""}`,
        text,
        url: result.citation.source_url,
        metadata: { citation: result.citation, series_id: result.series_id },
      };
    },
  },
];

export const toolByName = new Map(TOOLS.map((t) => [t.name, t]));

// ——— Usage analytics (aggregate only; see core/analytics.ts) ———

/** Pull the aggregate dimensions out of a call. Nothing free-text is kept. */
function describeCall(name: string, args: Json, result?: unknown): { indicator?: string; country?: string; verdict?: string } {
  const a = args as Record<string, any>;
  const r = (result ?? undefined) as Record<string, any> | undefined;
  let indicatorRaw: unknown = typeof a?.indicator === "string" ? a.indicator : a?.series_id;
  let countryRaw: unknown = r && typeof r === "object" ? r?.country?.iso3 : undefined;
  if (typeof countryRaw !== "string") countryRaw = a?.country;
  if (typeof countryRaw !== "string") countryRaw = seriesIdCountry(a?.series_id);
  // Deep-research `fetch` ids have the shape indicator/<key>/<ISO3>.
  if (name === "fetch" && typeof a?.id === "string") {
    const m = a.id.match(/^indicator\/([a-z0-9_]+)\/([A-Za-z0-9]{2,3})$/);
    if (m) {
      indicatorRaw = m[1];
      if (typeof countryRaw !== "string") countryRaw = m[2].toUpperCase();
    } else if (/^caribstat\//i.test(a.id)) {
      indicatorRaw = a.id;
      if (typeof countryRaw !== "string") countryRaw = seriesIdCountry(a.id);
    }
  }
  return {
    indicator: indicatorLabel(typeof indicatorRaw === "string" && indicatorRaw.length <= MAX_STR_LEN ? indicatorKey(indicatorRaw) : indicatorRaw),
    country: countryLabel(countryRaw),
    verdict: verdictLabel(r?.verdict),
  };
}

function outcomeOf(e: unknown): Outcome {
  if (e instanceof ToolError) return "tool_error";
  if (e instanceof UpstreamError || e instanceof ShapeError) return "upstream_error";
  return "crash";
}

/**
 * Run a tool and record one aggregate usage event. Behaviour is identical to
 * calling `tool.handler` directly — errors propagate unchanged, and analytics
 * failures are swallowed inside recordUsage().
 */
/**
 * Hold MCP arguments to the input schema each tool advertises.
 *
 * Every tool declares additionalProperties: false, but until 1.12.2 nothing
 * enforced it. A misspelled tolerance on verify_stat was dropped, the lenient
 * default applied, and a strict check came back "close" instead of "mismatch".
 * A string "true" for strict_source was read as false, which quietly withdrew
 * the primary-source guarantee the caller asked for. Both were live.
 *
 * Only names and boolean types are checked here. Handlers already validate
 * values, and duplicating that would let the two drift apart.
 */
export const CLIENT_TRANSPORT_KEYS = ["toolCallId"];

export function checkToolArgs(tool: ToolDef, args: unknown): void {
  if (args === null || typeof args !== "object" || Array.isArray(args)) {
    throw new ToolError(`Arguments for '${tool.name}' must be a JSON object.`);
  }
  const a = args as Json;
  // Keys some MCP clients inject into arguments for their own bookkeeping.
  // n8n's MCP Client Tool sent toolCallId on releases before 2.3.1. None of
  // them is any tool's parameter, so removing them cannot change an answer.
  for (const k of CLIENT_TRANSPORT_KEYS) if (Object.prototype.hasOwnProperty.call(a, k)) delete a[k];
  const schema = tool.inputSchema as { properties?: Record<string, { type?: unknown }>; additionalProperties?: unknown };
  const props = schema.properties ?? {};
  const names = Object.keys(props);
  const has = (k: string) => Object.prototype.hasOwnProperty.call(props, k);
  if (schema.additionalProperties === false) {
    const unknown = Object.keys(a).filter((k) => !has(k));
    if (unknown.length) {
      const first = unknown[0];
      const hint = first === "value" && has("claimed_value")
        ? " This tool calls it 'claimed_value'."
        : (() => {
            const near = names.length ? closestKey(first, names) : undefined;
            return near ? ` Did you mean '${near}'?` : "";
          })();
      throw new ToolError(
        `Unknown argument '${quoteInput(first, 64)}' for ${tool.name}.${hint}` +
          (unknown.length > 1 ? ` Also unknown: ${unknown.slice(1, 6).map((k) => quoteInput(k, 40)).join(", ")}${unknown.length > 6 ? ` and ${unknown.length - 6} more` : ""}.` : "") +
          ` Accepted: ${names.length ? names.join(", ") : "no arguments"}.` +
          " Arguments are refused rather than ignored, because a dropped tolerance or flag silently changes the answer.",
        { unknown_arguments: unknown.slice(0, 10).map((k) => quoteInput(k, 64)), unknown_count: unknown.length, accepted_arguments: names },
        "invalid_parameter",
      );
    }
  }
  for (const k of names) {
    // null means absent, as it does for every other optional argument.
    if (props[k]?.type === "boolean" && a[k] != null && typeof a[k] !== "boolean") {
      throw new ToolError(
        `Argument '${k}' for ${tool.name} must be a JSON boolean, true or false, not ${quoteInput(JSON.stringify(a[k]), 40)}.`,
        { argument: k, received_type: typeof a[k], received_preview: quoteInput(JSON.stringify(a[k]), 40) },
        "invalid_parameter",
      );
    }
  }
}

export async function callTool(ctx: Ctx, tool: ToolDef, args: Json): Promise<unknown> {
  const started = Date.now();
  try {
    checkToolArgs(tool, args);
    const result = await tool.handler(ctx, args);
    recordUsage(ctx.analytics, {
      transport: "mcp",
      op: tool.name,
      ...describeCall(tool.name, args, result),
      outcome: "ok",
      durationMs: Date.now() - started,
    });
    return result;
  } catch (e) {
    recordUsage(ctx.analytics, {
      transport: "mcp",
      op: tool.name,
      ...describeCall(tool.name, args),
      outcome: outcomeOf(e),
      durationMs: Date.now() - started,
    });
    throw e;
  }
}
