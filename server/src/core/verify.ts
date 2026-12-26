// verify_stat — check a claimed economic figure against the official series.
// The differentiating tool: verdict + diagnosis + canonical citation.

import type { Citation, Ctx, Observation } from "./types.ts";
import { ToolError, isBankFutureNote } from "./types.ts";
import { findPeriod, getIndicator, getIndicatorAsOf, indicatorFromDataMapper, previousEditionObservations, requireCountry, servedWeoEdition, wbIsPrimarySource } from "./series.ts";
import { isTransientUpstreamError, UpstreamError } from "./upstream.ts";
import { formatNumber } from "./text.ts";
import { getSeries } from "./series.ts";
import { SDMX_RECENT } from "../adapters/sdmx.ts";
import { getIndicatorDef } from "./indicators.ts";
import { imfFiscalYearOf } from "./imf-year-basis.ts";
import { expectedWeoEdition, previousWeoEdition, nextExpectedWeoEditionLabel } from "./weo-calendar.ts";

export type Verdict = "match" | "close" | "mismatch" | "cannot_verify";

/**
 * Honest classification of the matched official observation.
 * - "actual": the series is one StatCite classifies as outturn data (registry
 *   WB indicators not flagged as modeled, explicit worldbank/ WDI ids) — still
 *   subject to routine revision.
 * - "modeled_estimate": the registry flags this indicator as a modeled series
 *   (e.g. the World Bank's ILO-modeled unemployment and labor-force-participation
 *   estimates) — a published figure, but a model output, never a directly
 *   measured outturn. Added in 1.4.1 (additive enum extension): "actual" was too
 *   strong a claim for these.
 * - "estimate_or_actual": IMF WEO/Fiscal Monitor observation BEFORE the projection
 *   boundary — the IMF's true "latest actual" year varies by country and series, so
 *   recent pre-boundary values may be IMF staff estimates rather than confirmed
 *   outturns. Only the IMF's dated vintage flows state that year, and there the
 *   result's notes quote it. Never read this as "confirmed actual".
 * - "projection": at/after the heuristic boundary — an IMF estimate/projection.
 * - "unknown": no observation matched the claimed period, OR the series is an
 *   explicit id outside StatCite's classification (arbitrary DBnomics series
 *   can be forecast datasets) — consult the source's own documentation.
 */
export type ObservationStatus = "actual" | "modeled_estimate" | "estimate_or_actual" | "projection" | "unknown";

export interface VerifyResult {
  verdict: Verdict;
  claimed_value: number;
  official_value: number | null;
  /** True when the matched official observation is an IMF WEO/Fiscal Monitor
   * estimate/projection, or a period the ECCB shades as future data, not a
   * final outturn. Kept for compatibility;
   * observation_status carries the finer-grained classification. */
  is_projection: boolean;
  /** See ObservationStatus. is_projection === (observation_status === "projection"). */
  observation_status: ObservationStatus;
  /** How observation_status was determined: "horizon_heuristic" for IMF WEO/Fiscal
   * Monitor series (boundary derived from the response's own data — the payload's
   * projection horizon on the DataMapper channel, the dataset-code vintage year on
   * the DBnomics channel, the edition year on the IMF's dated vintage flows; a
   * heuristic, not IMF per-country metadata),
   * "as_published" otherwise (World Bank, FRED — or "unknown" status for
   * unclassified explicit series ids). */
  status_method: "horizon_heuristic" | "as_published";
  period: string;
  difference: number | null;
  relative_difference_pct: number | null;
  explanation: string;
  diagnostics: string[];
  series: { id: string; name: string; unit?: string };
  country?: { iso3: string; name: string };
  citation: Citation;
  notes: string[];
  /** Present on MISMATCH verdicts for indicators with a dated IMF WEO source:
   * the claim is re-judged against the PREVIOUS WEO edition. A claim that
   * matches the previous vintage, where the official figure is itself from the
   * WEO, was likely accurate when written and has
   * since been revised — a revision event, not necessarily an author error
   * (the same courtesy this project's own benchmark methodology extends to
   * models). status "unavailable" means the probe could not retrieve the
   * previous edition and no judgment is offered — never a guess. Where the
   * official figure comes from another dataset the note says the gap may be a
   * difference between datasets. Absent for aggregates. */
  revision_check?: {
    status: "checked" | "unavailable";
    previous_edition?: string;
    previous_value?: number | null;
    matches_previous_vintage?: boolean;
    /** "Expected" phrasing only — the calendar rule, not an announced date. */
    next_edition_expected: string;
    note?: string;
  };
  /** Present and true when the official value came from a fallback source because
   * the primary failed. A TRANSIENT primary failure demotes the verdict to
   * cannot_verify (with the fallback value reported as indicative) — a substitute
   * source can differ by definition or vintage far beyond the verdict bands, and
   * the primary may recover and serve a different number for the same query. When
   * the primary permanently lacks the series/country (e.g. Taiwan in WDI), the
   * fallback is that country's stable serving source and the verdict is judged
   * normally with disclosure. The same holds where the World Bank answered but has
   * no figure for the claimed year and the IMF has one. Absent otherwise. */
  fallback_used?: boolean;
  /** Present and true when no figure was found and a source that may hold one did
   * not answer. The same request can get a verdict later, so it is never cached. */
  source_unavailable?: boolean;
  /** Present and true when the source did not answer and the claim was judged
   * against StatCite's last copy, read on citation.retrieved_at. */
  stored_copy?: boolean;
  /** Present when `as_of` was requested: historical IMF-VINTAGE verification —
   * the verdict was checked against a dated IMF WEO edition, not today's live
   * data. `resolution` is honest about precision: the vintage is resolved with a
   * conservative month calendar (editions flip May 1 / Nov 1), NOT the IMF's
   * exact release days, so a date late in a release month resolves to the
   * previous edition even if the new one already existed (a note says so).
   * `source_changed_for_as_of` is true when the indicator's live primary is a
   * different source (World Bank WDI) or IMF database (Fiscal Monitor) than the
   * WEO archive this verdict was judged against. */
  as_of?: {
    requested: string;
    resolved_vintage: string;
    resolution: "conservative_month_calendar";
    verification_scope: "imf_weo_historical_vintage";
    normal_primary_source: string;
    source_changed_for_as_of: boolean;
  };
}

interface VerifyParams {
  indicator: string;
  country?: string;
  period: string; // "2024" (annual) — the dominant case for macro claims
  claimed_value: number;
  /** Absolute tolerance in the series' own units (e.g. percentage points for rates). */
  tolerance_abs?: number;
  /** Relative tolerance in percent (levels default: 0.5 match / 5 close). */
  tolerance_pct?: number;
  /** Reproducibility mode: never verify against a fallback source — error instead. */
  strict_source?: boolean;
  /** Historical IMF-vintage verification: judge the claim against the dated IMF
   * WEO edition resolved from this date — e.g. "2019-04", "2019", "2019-04-15" —
   * instead of today's live data. Resolution is a CONSERVATIVE month calendar
   * (editions flip May 1 / Nov 1), not the IMF's exact release days, and always
   * uses the WEO archive even for indicators whose live primary is another
   * source — both facts are disclosed in the response (as_of.resolution,
   * as_of.source_changed_for_as_of, and notes). Only registry indicators with a
   * dated IMF DBnomics definition support this (see asOfCapableIndicators in
   * series.ts); anything else rejects with advice. */
  as_of?: string;
}

/** Accepts "YYYY", "YYYY-MM", or "YYYY-MM-DD". A bare year resolves to 31 December
 * of that year — "as of the end of 2019" — so it picks up whichever WEO edition
 * (April or October) was the last one published that year. Impossible calendar
 * dates ("2019-02-31", "2019-13-05") are REJECTED, never silently normalized:
 * Date.UTC rolls them over to a different real date, which would resolve a
 * different vintage than the caller asked about. */
function parseAsOfDate(input: string): Date {
  const s = input.trim();
  const reject = (): never => {
    throw new ToolError(
      `'as_of' should be a real calendar date like '2019-04', '2019-04-15', or a bare year '2019', got '${input}'.`,
      { as_of: input },
    );
  };
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) {
    const [y, mo, d] = [+m[1], +m[2], +m[3]];
    const date = new Date(Date.UTC(y, mo - 1, d));
    if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) reject();
    return date;
  }
  m = /^(\d{4})-(\d{2})$/.exec(s);
  if (m) {
    const [y, mo] = [+m[1], +m[2]];
    if (mo < 1 || mo > 12) reject();
    return new Date(Date.UTC(y, mo - 1, 1));
  }
  m = /^(\d{4})$/.exec(s);
  if (m) return new Date(Date.UTC(+m[1], 11, 31));
  return reject();
}

/** First year of the IMF's WEO database. */
const WEO_FIRST_YEAR = 1980;

function isPercentKind(indicatorKey: string): boolean {
  const def = getIndicatorDef(indicatorKey);
  return def ? def.kind === "percent" : false;
}

/**
 * True when the figure is a rate in percent, so the percentage-point bands apply.
 *
 * For non-registry (explicit-id) series the unit field is often absent (the
 * DBnomics adapter carries no unit), so keying off the free-text series NAME
 * alone lets an upstream rename flip the tolerance model between
 * percentage-point and relative bands: identical numbers, opposite verdicts.
 * The series id itself is the stable signal: IMF WEO codes end in
 * pcent_gdp / pcent_change, so include id and unit alongside the name.
 *
 * A Central Bank of Barbados row that states its unit is judged by it. Where it
 * states none, the whole interest rate table is rates, and in the price tables the
 * row label tells an inflation rate from an index level. The table name cannot,
 * because it says "inflation" for both.
 */
export function isPercentSeries(s: { series_id: string; name: string; unit?: string | null }): boolean {
  const cbb = /^caribstat\/CBB\/([^/]+)\/[^#]*#?(.*)$/i.exec(s.series_id);
  if (cbb && s.unit) return /%|percent/i.test(s.unit);
  if (cbb?.[1] === "interest-rates") return true;
  if (cbb?.[1] === "inflation-and-retail-price-index" && /inflation|point to point|moving average/i.test(cbb[2])) return true;
  return /%|percent|pcent/i.test([s.unit, s.series_id, s.name].filter(Boolean).join(" "));
}

/** What a batch needs to know to share out the calls one request may make. */
export interface VerifyEvents {
  /** The official figure is in hand, so only an optional lookup can follow. */
  answered?: () => void;
  /** The previous edition was wanted and could not be read this time. */
  unchecked?: () => void;
}

/** Every return path goes through here, so no verdict can rest on a stored copy
 * without its own sentence saying so. A copy is the same source's own figure and
 * at most seven days old, so it is judged. A substitute source is not. */
export async function verifyStat(ctx: Ctx, p: VerifyParams, on: VerifyEvents = {}): Promise<VerifyResult> {
  const seen: VerifyEvents & { stored?: boolean } = { ...on };
  const r = await verifyStatCore(ctx, p, seen);
  if (!seen.stored) return r;
  return {
    ...r,
    explanation: `${r.explanation} The source did not answer this request, so this rests on the copy StatCite read on ${r.citation.retrieved_at}.`,
    stored_copy: true,
  };
}

async function verifyStatCore(ctx: Ctx, p: VerifyParams, seen: VerifyEvents & { stored?: boolean }): Promise<VerifyResult> {
  if (!Number.isFinite(p.claimed_value)) throw new ToolError("'claimed_value' must be a number.");
  for (const name of ["tolerance_abs", "tolerance_pct"] as const) {
    // No gap can be inside a negative tolerance, so every claim would be a mismatch.
    if (p[name] != null && !(p[name]! >= 0)) throw new ToolError(`'${name}' must be 0 or more.`, { [name]: p[name] }, "invalid_parameter");
  }
  const period = normalizePeriod(p.period);
  if (!/^\d{4}(-Q[1-4]|-(0[1-9]|1[0-2]))?$/.test(period)) {
    throw new ToolError("'period' should be a year like '2024' (or a period label matching the series, e.g. '2024-05' or '2024-Q1').", {
      period: p.period,
    });
  }
  const year = parseInt(period.slice(0, 4), 10);

  // Resolve the official series (registry key or explicit series id).
  const isRegistry = Boolean(getIndicatorDef(p.indicator));
  if (isRegistry && !p.country) {
    throw new ToolError(`Indicator '${p.indicator}' needs a 'country' (ISO3 code or name) to verify against.`);
  }
  if (p.as_of && !isRegistry) {
    throw new ToolError(
      `'as_of' only applies to registry indicator keys (see search_indicators). For an explicit series id, address the dated edition directly, e.g. 'dbnomics/IMF/WEO:2019-04/${p.country ?? "USA"}.NGDP_RPCH.pcent_change'.`,
      { indicator: p.indicator },
    );
  }
  let asOfResolved: VerifyResult["as_of"];
  // "No figure for that year" is a statement about the source, so a stored copy
  // without the year is not an answer. One that holds months of the year asked is,
  // because the reply to it is to name a month. The BIS and ECB series are months
  // and nothing else, so for them any month will do, however old the year is.
  const monthsOnly = Boolean(getIndicatorDef(p.indicator)?.sdmx);
  const needs = (o: Observation[]) =>
    findPeriod(o, period, year) !== undefined ||
    (period.length === 4 && o.some((x) => x.period.length > 4 && (monthsOnly || x.period.startsWith(period)) && x.value != null));
  const resolveSeries = async () =>
    p.as_of
    ? await (async () => {
        const asOfDate = parseAsOfDate(p.as_of!);
        const { result: r, edition, sourceInfo } = await getIndicatorAsOf(ctx, p.indicator, p.country ?? "", asOfDate, {
          strictSource: p.strict_source,
          needs,
        });
        asOfResolved = {
          requested: p.as_of!,
          resolved_vintage: edition,
          resolution: "conservative_month_calendar",
          verification_scope: sourceInfo.verification_scope,
          normal_primary_source: sourceInfo.normal_primary_source,
          source_changed_for_as_of: sourceInfo.source_changed_for_as_of,
        };
        return r;
      })()
    : isRegistry
      ? await getIndicator(ctx, p.indicator, p.country ?? "", { strictSource: p.strict_source, needs, period })
      : await getSeries(ctx, p.indicator, { country: p.country, strictSource: p.strict_source, needs });

  let result: Awaited<ReturnType<typeof resolveSeries>>;
  try {
    result = await resolveSeries();
  } catch (e) {
    // A coverage gap that the publishing central bank can speak to is not a
    // failed verification, it is a verifiable "not this measure". Anguilla and
    // Montserrat are not World Bank or IMF reporting economies, so every claim
    // about them counted as an error in a verify_claims summary, indistinguish-
    // able from an outage, and the related_series the absence already carried
    // were thrown away. Keyed on related_series rather than on membership, so an
    // ordinary absence (Nauru) is untouched, and never for as_of, which asks
    // about a dated IMF vintage an ECCB series cannot answer.
    const details = e instanceof ToolError ? (e.details as Record<string, unknown> | undefined) : undefined;
    const related = Array.isArray(details?.related_series) ? (details!.related_series as Array<{ id: string; label: string }>) : [];
    // The as_of and empty-related clauses are defence in depth rather than the
    // load-bearing checks: today the as_of path's own absence carries no
    // related_series, and an empty list falls through to the rethrow inside
    // verifyAgainstRelated. Both are kept so a future pointer on those paths
    // cannot answer a dated-vintage question with a different measure.
    if (p.as_of || !(e instanceof ToolError) || details?.no_published_data !== true || related.length === 0) throw e;
    return await verifyAgainstRelated(ctx, p, e, related, details, period, year);
  }

  // The World Bank answered and has no figure for the claimed year. get_indicator
  // goes on to the IMF when it is asked for that year, so a claim must too, or
  // verify_stat denies a figure get_indicator serves. Asked directly rather than
  // through the whole chain, because the IMF payload holds every economy: a batch
  // pays for it once, where DBnomics would cost one call for each claim.
  let sourceSentence = "";
  let sourceUnavailable = false;
  if (isRegistry && !p.as_of && !p.strict_source && period.length === 4 && year >= WEO_FIRST_YEAR && result.series_id.startsWith("worldbank/") && !needs(result.observations)) {
    const def = getIndicatorDef(p.indicator)!;
    if (def.datamapper && wbIsPrimarySource(def)) {
      try {
        const imf = await indicatorFromDataMapper(ctx, def, requireCountry(p.country!), {});
        if (needs(imf.observations)) {
          imf.fallback_used = true;
          imf.fallback_reason = "definitive";
          imf.notes.push(
            `World Bank WDI does not have this indicator/country/period, so it is served from IMF DataMapper API instead. (${result.series_id} has no figure for ${period}.) The two sources can differ for the same year.`,
          );
          result = imf;
          sourceSentence = ` The World Bank has no figure for ${period}, so this is judged against the IMF's.`;
        } else {
          sourceSentence = ` The IMF's ${imf.series_id} has none either.`;
        }
      } catch (e) {
        sourceUnavailable = !(e instanceof ToolError);
        sourceSentence = !sourceUnavailable
          ? ` The IMF's imf/${def.datamapper[0]} has none either.`
          : " The IMF publishes this indicator too but did not answer this request, so it may hold a figure. Retry shortly.";
      }
    }
  }

  seen.stored = result.stored_copy;
  seen.answered?.();
  const obs = result.observations;
  const matched = findPeriod(obs, period, year);

  const diagnostics: string[] = [];
  const notes = [...result.notes];
  // Context-specific revision caveat: the generic "reflects the current published
  // figure" wording is TRUE for live verification but CONTRADICTS a historical
  // as_of result (which is pinned to an old edition precisely so it does NOT
  // reflect the current figure) — a response must never carry both claims.
  notes.push(
    asOfResolved && result.series_id.startsWith("imf/")
      ? `Historical-vintage verification: the official value reflects the IMF WEO ${asOfResolved.resolved_vintage} edition, which is the one the IMF serves today. It may differ from earlier vintages, and later editions may revise it.`
      : asOfResolved
      ? `Historical-vintage verification: the official value reflects the IMF WEO ${asOfResolved.resolved_vintage} edition, which may differ from both earlier vintages and the source's currently published figure.`
      : result.stored_copy
        ? "Macro data is revised: the official value is the figure the source published when the stored copy was read, and it may differ from the current figure and from what was published at the time of the claim."
        : "Macro data is revised: the official value reflects the source's current published figure, which may differ from what was published at the time of the claim.",
  );

  const percentKind = isRegistry ? isPercentKind(p.indicator) : isPercentSeries(result);

  // IMF WEO/Fiscal Monitor series are the only ones whose actual-vs-projection
  // status comes from the boundary heuristic (design D3); the colon keeps
  // WEO-prefixed sibling datasets (e.g. WEOAGG), whose projections are never
  // marked, from being misclassified as heuristic series. Pre-boundary IMF
  // observations carry no per-obs note, so this keys off the series identity,
  // never the note.
  const imfHeuristicSeries = /^imf\//.test(result.series_id) || /^imf-sdmx\/WEO_/.test(result.series_id) || /^dbnomics\/IMF\/(WEO|FM):/i.test(result.series_id);
  const statusMethod: VerifyResult["status_method"] = imfHeuristicSeries ? "horizon_heuristic" : "as_published";

  if (!matched) {
    // Look for nearby periods to explain what we *do* have (capped for readability).
    const near = obs.filter((o) => Math.abs(parseInt(o.period.slice(0, 4), 10) - year) <= 2 && o.value != null).slice(-6);
    const range = obs.length ? `${obs[0].period}–${obs[obs.length - 1].period}` : "none";
    // A read of the recent months does not say where the source's range starts.
    const extent = monthsOnly && obs.length > 0 && obs.length <= SDMX_RECENT ? `The latest value is for ${obs[obs.length - 1].period}.` : `Available range: ${range}.`;
    const freqHint =
      obs.some((o) => o.period.length > 4) && period.length === 4
        ? ` This series is higher-frequency, specify the period as ${obs.some((o) => /Q/i.test(o.period)) ? "YYYY-Qn" : "YYYY-MM"}.`
        : "";
    return {
      verdict: "cannot_verify",
      claimed_value: p.claimed_value,
      official_value: null,
      is_projection: false,
      observation_status: "unknown",
      status_method: statusMethod,
      period,
      difference: null,
      relative_difference_pct: null,
      explanation:
        `No official observation for ${period} in ${result.series_id}` +
        `${result.country ? ` (${result.country.name})` : ""}. ${extent}` +
        (near.length ? ` Nearby values: ${near.map((o) => `${o.period}: ${fmt(o.value!)}`).join(", ")}.` : "") +
        sourceSentence +
        freqHint,
      diagnostics,
      series: { id: result.series_id, name: result.name, unit: result.unit ?? undefined },
      country: result.country,
      citation: result.citation,
      notes,
      ...(result.fallback_used ? { fallback_used: true } : {}),
      ...(sourceUnavailable ? { source_unavailable: true } : {}),
      ...(asOfResolved ? { as_of: asOfResolved } : {}),
    };
  }

  const official = matched.value!;
  const bankFuture = isBankFutureNote(matched.note);
  const isProjection = bankFuture || (/WEO|Fiscal Monitor/i.test(matched.note ?? "") && /estimate|projection/i.test(matched.note ?? ""));
  // "actual" is asserted only for series StatCite curates or can classify (registry
  // WB outturn series, explicit worldbank/ WDI ids). Two carve-outs keep it honest:
  // registry indicators flagged `modeled` (ILO-modeled unemployment/participation —
  // published figures, but model outputs, not measured outturns) report
  // "modeled_estimate"; and arbitrary explicit ids can point at forecast datasets
  // (OECD Economic Outlook via DBnomics) whose values are NOT outturns — those
  // stay "unknown" rather than gaining a false positive "actual" label.
  const registryDef = isRegistry ? getIndicatorDef(p.indicator) : undefined;
  const observationStatus: ObservationStatus = bankFuture
    ? "projection"
    : imfHeuristicSeries
    ? isProjection
      ? "projection"
      : "estimate_or_actual"
    : registryDef?.modeled
      ? "modeled_estimate"
      : isRegistry || result.series_id.startsWith("worldbank/")
        ? "actual"
        : "unknown";

  const diff = p.claimed_value - official;
  const relPct = official !== 0 ? (diff / Math.abs(official)) * 100 : null;

  const { verdict, why } = judge(p.claimed_value, official, percentKind, p);

  // Diagnostics for classic errors.
  const ratio = official !== 0 ? p.claimed_value / official : null;
  diagnostics.push(...scaleDiagnostics(p.claimed_value, official));
  // Levels are judged relatively, so a small one quoted to one decimal can be
  // the official figure exactly as rounded and still fall outside the bands.
  if (!percentKind && verdict === "mismatch" && ratio != null && ratio > 0 && (decimalsOf(p.claimed_value) ?? 0) >= 1 && roundsTo(official, p.claimed_value)) {
    diagnostics.push("The official figure rounds to this at the precision given. Quote more decimals.");
  }
  // The rounding arm is for a claim like 1.2 against -1.2314, 2.5% apart. It stops at
  // 5%, because 1 is also -0.6 rounded, and that says nothing about a sign.
  if (ratio != null && ratio < 0 && (within(-ratio, 1, 0.02) || (within(-ratio, 1, 0.05) && roundsTo(official, p.claimed_value)))) {
    diagnostics.push(
      "The claimed value is approximately the official figure with the opposite sign, possibly a sign-convention mix-up (e.g. a fiscal deficit quoted as positive where the source reports net lending as negative).",
    );
  }
  // Adjacent-year check: does the claim match a neighbouring year BETTER than the
  // year it was filed under? Both clauses are load-bearing. The verdict must be a
  // real match, or the sentence's "matches" is false, and the fit must be
  // strictly better than the matched year's, or an exactly correct claim gets
  // told its year may be wrong. Measured on three real World Bank series before
  // this was tightened: 36% to 43% of exactly-correct claims drew this line.
  // Nor is a claim that already matches its own year asked about: a correct figure
  // rounded to one decimal is often nearer a neighbour (7.3 for 7.335, beside 7.303).
  for (const offset of verdict === "match" ? [] : [-2, -1, 1, 2]) {
    const v = obs.find((o) => o.period === String(year + offset))?.value;
    if (
      v != null &&
      Math.abs(p.claimed_value - v) < Math.abs(p.claimed_value - official) &&
      judge(p.claimed_value, v, percentKind, p).verdict === "match"
    ) {
      diagnostics.push(`The claimed value matches the ${year + offset} figure (${fmt(v)}), the year may be misattributed.`);
    }
  }

  // A verification verdict is a claim about THE primary official series. When a
  // registry indicator was served from a fallback because the primary failed
  // TRANSIENTLY, the number in hand can differ from what the primary will serve
  // once it recovers — by definition (World Bank vs IMF current account: 1.8pp
  // for the same country-year in this repo's own benchmark logs) or by vintage
  // (IMF rebasings move fiscal series by whole points for identical historical
  // years) — so both "match" and "mismatch" would be untrustworthy and the
  // verdict demotes to cannot_verify with the substitute's value as indicative.
  // A DEFINITIVE fallback (the primary permanently lacks this series/country,
  // e.g. Taiwan in WDI) has no such same-query-different-answer risk: the
  // fallback is that country's stable serving source, so it is judged normally
  // with the disclosure note. get_indicator serves both classes with disclosure
  // — retrieval and verification carry different promises. (Generalizes the
  // v1.3.0 DataMapper→DBnomics rule; diagnostics above still run so scale and
  // sign slips are diagnosed even on demoted results.)
  if (isRegistry && result.fallback_used === true && result.fallback_reason !== "definitive") {
    const vintageFlavor =
      Boolean(registryDef?.datamapper) && result.series_id.startsWith("dbnomics/")
        ? " IMF vintage revisions (e.g. GDP rebasing) can move WEO/Fiscal Monitor series by more than a percentage point for the same historical year."
        : " Substitute sources can use different statistical definitions and report materially different values for the same nominal indicator.";
    const projFlag = isProjection ? " (an IMF estimate/projection-period value)" : "";
    return {
      verdict: "cannot_verify",
      claimed_value: p.claimed_value,
      official_value: official,
      is_projection: isProjection,
      observation_status: observationStatus,
      status_method: statusMethod,
      period,
      difference: null,
      relative_difference_pct: null,
      explanation:
        `This indicator's primary source was transiently unavailable; the fallback (${result.citation.source}, ${result.series_id}) shows ${fmt(official)}${result.unit ? ` ${result.unit}` : ""}${projFlag} for ${period}. Indicative only, not a verification.${vintageFlavor} Retry when the primary source has recovered, or pass strict_source=true to fail hard instead.`,
      diagnostics,
      series: { id: result.series_id, name: result.name, unit: result.unit ?? undefined },
      country: result.country,
      citation: result.citation,
      notes,
      fallback_used: true,
      ...(asOfResolved ? { as_of: asOfResolved } : {}),
    };
  }

  // Revision probe (GROWTH-PLAN Phase 1b): a mismatch against today's data may
  // be a claim that was RIGHT against an earlier vintage. For the six
  // WEO-dated indicators, re-judge the claim against the previous edition —
  // one extra fetch, mismatch path only, advisory only, degrades honestly.
  // Skipped under as_of (the caller already pinned a vintage) and under
  // strict_source (the probe is by nature a different source path).
  // Skipped for aggregates too: the IMF's group and the World Bank's group of
  // the same name are different figures, so a match says nothing about revision.
  // Only a figure that is itself from the WEO can be called revised on this
  // evidence. For the others (World Bank, Fiscal Monitor) a match may equally be
  // the gap between two datasets, and the note says so.
  let revisionCheck: VerifyResult["revision_check"];
  if (verdict === "mismatch" && isRegistry && !p.as_of && !p.strict_source) {
    const def = getIndicatorDef(p.indicator);
    // WEO history starts in 1980, so for an earlier year there is no edition to
    // compare with, and a probe would only report a failure to be retried.
    if (def?.dbnomics && p.country && year >= WEO_FIRST_YEAR && !requireCountry(p.country).aggregate) {
      const nowDate = ctx.now ? ctx.now() : new Date();
      // The edition before the one actually served. The calendar alone is a
      // month behind inside a release window, so on 20 October it probed the
      // edition two steps back. It still decides when the figure is not the IMF's.
      const served = servedWeoEdition(result);
      const prevEdition = previousWeoEdition(served ?? expectedWeoEdition(nowDate));
      const nextLabel = nextExpectedWeoEditionLabel(nowDate, served);
      try {
        // Its own source is down, and the calls this would cost belong to the
        // other claims in the batch.
        if (result.stored_copy) throw new UpstreamError("Not looked up, because the official figure is a stored copy", "");
        const prev = await previousEditionObservations(ctx, def, requireCountry(p.country), prevEdition, {
          start: String(year - 1),
          end: String(year + 1),
        });
        const prevObs = prev.find((o) => o.period === period && o.value != null);
        const prevValue = prevObs ? prevObs.value : null;
        const servedFromWeo = imfHeuristicSeries && !/^dbnomics\/IMF\/FM:/i.test(result.series_id) && !(result.series_id.startsWith("imf/") && def.datamapper?.[1] === "FM");
        // A match and nothing less. Counting "close" excused an author's error as a
        // revision where the two editions agreed.
        const matches = prevValue != null && judge(p.claimed_value, prevValue, percentKind, p).verdict === "match";
        revisionCheck = {
          status: "checked",
          previous_edition: `WEO ${prevEdition}`,
          previous_value: prevValue,
          matches_previous_vintage: matches,
          next_edition_expected: nextLabel,
          note: matches && !servedFromWeo
            ? `The claimed value matches the previous IMF vintage (WEO ${prevEdition}: ${prevValue}). The official figure comes from a different dataset (${result.series_id}), so the gap may be a difference between the two datasets or a later revision. Cite the official value and name its source.`
            : matches
            ? `The claimed value matches the previous IMF vintage (WEO ${prevEdition}: ${prevValue}). The figure was likely accurate when written and has since been revised. Treat this as a revision event, not necessarily an author error. Cite the current official value going forward.`
            : `The claim does not match the previous IMF vintage either (WEO ${prevEdition}: ${prevValue ?? "no value for this period"}).`,
        };
        if (matches) diagnostics.push(revisionCheck.note!);
      } catch (e) {
        const transient = e instanceof ToolError ? e.code === "upstream_unavailable" : isTransientUpstreamError(e);
        // Not where a substitute supplied the figure. Its primary may have to be asked
        // again first, and a batch near its limit has no calls for that.
        if (transient && !result.stored_copy && !result.fallback_used) seen.unchecked?.();
        revisionCheck = {
          status: "unavailable",
          previous_edition: `WEO ${prevEdition}`,
          next_edition_expected: nextLabel,
          note: result.stored_copy
            ? "The official figure here is a stored copy, so StatCite did not look up the previous WEO edition. No revision judgment is offered."
            : transient
            ? "The previous WEO edition could not be retrieved right now, so no revision judgment is offered."
            : "StatCite found no figure for this series in the previous WEO edition, so no revision judgment is offered.",
        };
      }
    }
  }

  const unitText = result.unit ? ` ${result.unit}` : "";
  const projKind = /Fiscal Monitor/i.test(matched.note ?? "") ? "IMF Fiscal Monitor" : "IMF WEO";
  const officialLabel = bankFuture ? "official (a period the ECCB shades as future data)" : isProjection ? `official (${projKind} projection)` : "official";
  const explanation =
    verdict === "match"
      ? `Claimed ${fmt(p.claimed_value)} vs ${officialLabel} ${fmt(official)}${unitText} for ${period}, consistent (${why}).`
      : verdict === "close"
        ? `Claimed ${fmt(p.claimed_value)} vs ${officialLabel} ${fmt(official)}${unitText} for ${period}. In the right neighborhood but not exact (${why}). Cite the official value.`
        : `Claimed ${fmt(p.claimed_value)} vs ${officialLabel} ${fmt(official)}${unitText} for ${period}, materially different (${why}).` +
          (diagnostics.length ? " See diagnostics for likely causes." : "");
  // A match on the wrong fiscal year is still a wrong claim, so the year the
  // label stands for goes in the sentence people read, not only in the notes.
  const fiscalYear = imfFiscalYearOf(result.series_id, result.country?.iso3, matched.period);
  const yearSentence = fiscalYear ? ` The IMF's ${matched.period} here is fiscal year ${fiscalYear}.` : "";

  return {
    verdict,
    claimed_value: p.claimed_value,
    official_value: official,
    is_projection: isProjection,
    observation_status: observationStatus,
    status_method: statusMethod,
    period,
    difference: Number(diff.toFixed(6)),
    relative_difference_pct: relPct == null ? null : Number(relPct.toFixed(3)),
    explanation: explanation + yearSentence + sourceSentence,
    diagnostics,
    series: { id: result.series_id, name: result.name, unit: result.unit ?? undefined },
    country: result.country,
    citation: result.citation,
    notes,
    ...(revisionCheck ? { revision_check: revisionCheck } : {}),
    ...(result.fallback_used ? { fallback_used: true } : {}),
    ...(asOfResolved ? { as_of: asOfResolved } : {}),
  };
}

/** Decimal places a claim was written to, or null for exponent notation. */
function decimalsOf(x: number): number | null {
  const s = String(Math.abs(x));
  if (/e/i.test(s)) return null;
  const dot = s.indexOf(".");
  return dot < 0 ? 0 : s.length - dot - 1;
}

/** True when v, rounded to the claim's own decimal places, equals the claim. Signs are ignored. */
function roundsTo(v: number, claimed: number): boolean {
  const d = decimalsOf(claimed);
  if (d == null || d > 12) return false;
  const m = 10 ** d;
  const r = Math.round((Math.abs(v) + 1e-12) * m) / m;
  return Math.abs(r - Math.abs(claimed)) <= Math.abs(claimed) * 1e-9;
}

/** Significant digits in a claim as written. */
function sigDigitsOf(x: number): number {
  const s = String(Math.abs(x)).replace(/e.*$/i, "").replace(".", "").replace(/^0+/, "");
  return s.length;
}

/**
 * Scale mix-ups: percent written as a decimal, thousands, millions and so on.
 *
 * The ratio test alone allows +-2%, which misses a claim rounded to its own
 * precision. 0.014 for an official 1.37 is a ratio of 0.0102, outside 2%, yet
 * it is exactly the official figure written as a decimal and rounded to three
 * places. So a claim also counts when the official figure, rescaled and
 * rounded to the claim's own decimal places, equals it. That second test needs
 * at least two significant digits, because at one digit rounding is too coarse
 * to tell a scale slip from a coincidence.
 *
 * From a million up the ratio test allows 10%. A chance match is not realistic
 * there, and "4.2" for 4.38 trillion is a trillions claim that is also a little off.
 */
export function scaleDiagnostics(claimed: number, official: number): string[] {
  const out: string[] = [];
  if (official === 0) return out;
  const ratio = claimed / official;
  if (!(ratio > 0)) return out;
  const rescaled = (v: number) => sigDigitsOf(claimed) >= 2 && roundsTo(v, claimed);
  for (const [factor, label] of [
    [100, "a percent-vs-decimal mix-up (e.g. 0.05 vs 5%)"],
    [1000, "a thousands scaling difference"],
    [1e6, "a millions scaling difference"],
    [1e9, "a billions scaling difference"],
    [1e12, "a trillions scaling difference"],
  ] as Array<[number, string]>) {
    const tol = factor >= 1e6 ? 0.1 : 0.02;
    const larger = within(ratio, factor, tol) || rescaled(official * factor);
    const smaller = within(ratio, 1 / factor, tol) || rescaled(official / factor);
    if (larger || smaller) {
      out.push(`The claimed value is ~${formatNumber(factor, 0)}× ${larger ? "larger" : "smaller"} than the official figure, possibly ${label}.`);
    }
  }
  return out;
}

function within(x: number, target: number, tolFrac: number): boolean {
  return Math.abs(x - target) / target <= tolFrac;
}

/** Normalize claim-period spellings to source labels: "2024Q1"/"2024 Q1" → "2024-Q1", "202405"/"2024M05"/"2024M5" → "2024-05". */
export function normalizePeriod(input: string): string {
  const s = input.trim();
  const q = s.match(/^(\d{4})[\s-]?Q([1-4])$/i);
  if (q) return `${q[1]}-Q${q[2]}`;
  const m = s.match(/^(\d{4})(0[1-9]|1[0-2])$/);
  if (m) return `${m[1]}-${m[2]}`;
  const month = s.match(/^(\d{4})[\s-]?M(\d{1,2})$/i);
  if (month) return `${month[1]}-${month[2].padStart(2, "0")}`;
  const short = s.match(/^(\d{4})-([1-9])$/);
  if (short) return `${short[1]}-0${short[2]}`;
  return s;
}

/**
 * Build the cannot_verify answer for a coverage gap the publishing bank covers.
 *
 * It never sets official_value and never grades the claim. The ECCB measures
 * central government or total public sector debt, not IMF general government,
 * and reports inflation end of period rather than as an annual average, so
 * putting its number in the official slot would answer a different question
 * under the registry key's label. The related figures are shown for orientation,
 * each named with its own definition.
 */
async function verifyAgainstRelated(
  ctx: Ctx,
  p: VerifyParams,
  absence: ToolError,
  related: Array<{ id: string; label: string }>,
  details: Record<string, unknown> | undefined,
  period: string,
  year: number,
): Promise<VerifyResult> {
  const settled = await Promise.allSettled(related.map((r) => getSeries(ctx, r.id)));
  const resolved = settled
    .map((s, i) => (s.status === "fulfilled" ? { spec: related[i], series: s.value } : undefined))
    .filter((x): x is { spec: { id: string; label: string }; series: Awaited<ReturnType<typeof getSeries>> } => !!x);
  // If the mirror is down, the precise coverage statement is worth more than a
  // half-built orientation answer, so the original absence stands.
  if (resolved.length === 0) throw absence;

  const definition = typeof details?.definition_note === "string" ? details.definition_note : undefined;
  const diagnostics: string[] = [];
  for (const { spec, series } of resolved) {
    const hit = series.observations.find((o) => o.period === period || o.period === String(year));
    if (hit?.value == null) continue;
    const verdict = judge(p.claimed_value, hit.value, true, p).verdict;
    const relation = verdict === "match" ? "is the same figure to rounding" : verdict === "close" ? "is close to it" : "differs from it";
    diagnostics.push(
      `${spec.label} for ${hit.period} is ${hit.value}${series.unit ? ` ${series.unit}` : ""}, which ${relation}. Different measure, shown for orientation only.`,
    );
  }

  const first = resolved[0].series;
  // Under strict_source only the primary was asked, so nothing is said of the rest.
  const strict = details?.strict_source === true;
  const country = typeof details?.country === "string" ? details.country : p.country;
  return {
    verdict: "cannot_verify",
    claimed_value: p.claimed_value,
    official_value: null,
    is_projection: false,
    observation_status: "unknown",
    status_method: "as_published",
    period,
    difference: null,
    relative_difference_pct: null,
    explanation:
      `This is not a verification of ${p.indicator} for ${first.country?.name ?? country ?? "this economy"}. ${strict ? "Its primary source does not publish that series for this economy, and strict_source kept StatCite from asking another." : "No source StatCite uses publishes that series for this economy."}` +
      (definition ? ` ${definition}` : "") +
      " The related central bank figures below are a different measure, shown for orientation only.",
    diagnostics,
    series: { id: first.series_id, name: first.name, unit: first.unit },
    ...(first.country ? { country: first.country } : {}),
    citation: first.citation!,
    notes: [
      strict
        ? "No verdict was reached: the primary source does not publish the claimed indicator for this economy, and no other source was asked."
        : "No verdict was reached: the claimed indicator is not published for this economy by any source StatCite serves.",
      ...first.notes,
    ],
    not_verified_because: "no_published_data",
    related_series: related,
    ...(typeof details?.publisher === "string" ? { publisher: details.publisher } : {}),
  } as VerifyResult;
}

/** Binary arithmetic taken off a result, so -7.6 against -7.9 is 0.3 and not
 * 0.3000000000000007. Without it the same gap fell either side of a band edge,
 * depending on the pair. */
const tidy = (x: number): number => Number(x.toPrecision(12));

/** |a - b| to 14 significant digits of the larger, which is all the pair can carry. */
function gapBetween(a: number, b: number): number {
  const places = 13 - Math.floor(Math.log10(Math.max(Math.abs(a), Math.abs(b))));
  return a === b ? 0 : Number(Math.abs(a - b).toFixed(Math.min(100, Math.max(0, places))));
}

export function judge(
  claimed: number,
  official: number,
  percentKind: boolean,
  p: Pick<VerifyParams, "tolerance_abs" | "tolerance_pct">,
): { verdict: Exclude<Verdict, "cannot_verify">; why: string } {
  const absDiff = gapBetween(claimed, official);
  if (absDiff === 0) return { verdict: "match", why: "exact match" };
  if (official === 0 && p.tolerance_abs == null) {
    // No meaningful relative difference against a zero official value, so only the
    // absolute band applies. It is never a match, because a claim of something does
    // not agree with a zero. A caller's absolute tolerance is their own
    // band and is read below.
    const band = percentKind && p.tolerance_pct == null ? 0.3 : 0.05;
    return { verdict: absDiff <= band ? "close" : "mismatch", why: `official value is 0, claimed ${claimed}` };
  }
  const relDiff = official === 0 ? Infinity : tidy(absDiff / Math.abs(official));

  if (p.tolerance_abs != null || p.tolerance_pct != null) {
    const okAbs = p.tolerance_abs != null && absDiff <= p.tolerance_abs;
    const okRel = p.tolerance_pct != null && tidy(relDiff * 100) <= p.tolerance_pct;
    if (okAbs || okRel) return { verdict: "match", why: "within your specified tolerance" };
    const nearAbs = p.tolerance_abs != null && absDiff <= tidy(p.tolerance_abs * 3);
    const nearRel = p.tolerance_pct != null && tidy(relDiff * 100) <= tidy(p.tolerance_pct * 3);
    if (nearAbs || nearRel) return { verdict: "close", why: "within 3× your specified tolerance" };
    return { verdict: "mismatch", why: "outside your specified tolerance" };
  }

  if (percentKind) {
    // Rates in percentage points: rounding to 1 decimal is normal in prose,
    // and large ratios (e.g. debt at 250% of GDP) deserve a proportional band.
    if (absDiff <= 0.06 || relDiff <= 0.005) {
      // Near zero the absolute band straddles zero, so a claimed expansion could
      // be graded a match against an official contraction, and the payload then
      // read "match" beside a relative difference of several hundred percent.
      // The magnitudes do agree, so this is "close", not "mismatch". A claim
      // written as 0 asserts no direction and is left alone.
      if (claimed !== 0 && official !== 0 && Math.sign(claimed) !== Math.sign(official)) {
        return {
          verdict: "close",
          why: `the magnitudes agree to ${absDiff.toFixed(3)} pp but the signs disagree: claimed a ${claimed > 0 ? "positive" : "negative"} figure where the official value is ${official > 0 ? "positive" : "negative"}`,
        };
      }
      return {
        verdict: "match",
        why:
          absDiff <= 0.06
            ? `difference of ${absDiff.toFixed(3)} pp is within normal rounding`
            : `relative difference ${(relDiff * 100).toFixed(2)}% is within normal rounding`,
      };
    }
    if (absDiff <= 0.3 || relDiff <= 0.02) {
      return {
        verdict: "close",
        why:
          absDiff <= 0.3
            ? `difference of ${absDiff.toFixed(2)} pp`
            : `difference of ${absDiff.toFixed(2)} pp (${(relDiff * 100).toFixed(1)}% relative)`,
      };
    }
    return { verdict: "mismatch", why: `difference of ${absDiff.toFixed(2)} percentage points (${(relDiff * 100).toFixed(1)}% relative)` };
  }
  if (relDiff <= 0.005) return { verdict: "match", why: `relative difference ${(relDiff * 100).toFixed(2)}% is within normal rounding` };
  if (relDiff <= 0.05) return { verdict: "close", why: `relative difference ${(relDiff * 100).toFixed(1)}%` };
  return { verdict: "mismatch", why: `relative difference ${(relDiff * 100).toFixed(1)}%` };
}

function fmt(v: number): string {
  return formatNumber(v, Math.abs(v) >= 1e6 ? 0 : 4);
}
