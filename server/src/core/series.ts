// Series orchestration: friendly indicators with source fallback, raw series ids,
// and cross-source search.

import { citeCtx } from "./types.ts";
import { storedCopyNote } from "./copies.ts";
import type { Citation, Ctx, ErrorCode, IndicatorDef, Observation, SeriesResult } from "./types.ts";
import { ToolError, bankFutureNote, isBankFutureNote, nowIso } from "./types.ts";
import { countryInText, integratedTerritoryNote, INTEGRATED_TERRITORIES, resolveCountry, suggestCountries, type Country } from "./countries.ts";
import { getIndicatorDef, searchIndicatorDefs, INDICATORS } from "./indicators.ts";
import { applyTransform, filterPeriodRange, type Transform } from "./transforms.ts";
import { fetchWbSeries } from "../adapters/worldbank.ts";
import { fetchDbnomicsSeries, searchDbnomicsDatasets } from "../adapters/dbnomics.ts";
import { fetchFredSeries, fredAvailable } from "../adapters/fred.ts";
import { fetchDataMapperSeries, fetchDataMapperMetadata, computeBoundaryYear, parseEditionLabel } from "../adapters/datamapper.ts";
import { worldBankCitation, dbnomicsCitation, fredCitation, imfDataMapperCitation, sdmxCitation, caribstatCitation } from "./citations.ts";
import { fetchSdmxSeries, BIS_POLICY_RATE_AREAS, SDMX_RECENT } from "../adapters/sdmx.ts";
import { fetchBankReviews, fetchCaribstatSeries, inferFrequency, reviewNotice, searchCaribstat, searchUnctadGap, CARIBSTAT_ENABLED } from "../adapters/caribstat.ts";
import { copyFallsShort, isTransientUpstreamError, NoSeriesForKeyError, UpstreamError, hostStateOf } from "./upstream.ts";
import { eccbRelated } from "./eccb-related.ts";
export { expectedWeoEdition } from "./weo-calendar.ts";
import { expectedWeoEdition } from "./weo-calendar.ts";
import { imfYearBasisNote } from "./imf-year-basis.ts";
import { formatNumber, quoteInput } from "./text.ts";
import { withLimitations, STALE_YEARS } from "./limitations.ts";

/**
 * Refuse an inverted year window before any upstream fetch.
 *
 * Without this the request runs to completion and fails with the generic
 * out-of-window error, whose own evidence refutes its stated reason: it says
 * "no observations in the requested window 2024-2015 ... published data exists
 * for 1967-2025, adjust the year range" while returning an available_range
 * that CONTAINS both requested years. An agent checking whether its years fall
 * inside available_range gets true and is sent to fix the wrong thing. On a
 * multi-source indicator it also burns the whole fallback chain first and
 * concatenates three copies of the wrong message.
 */
function assertYearWindow(opts: SeriesOpts): void {
  const { start, end } = opts;
  if (!start || !end) return;
  if (Number(start) > Number(end)) {
    throw new ToolError(
      `start_year (${start}) is after end_year (${end}). Swap them: the window runs from the earlier year to the later one.`,
      { start_year: start, end_year: end },
    );
  }
}

export interface SeriesOpts {
  start?: string;
  end?: string;
  transform?: Transform;
  /** Trim to the most recent N non-trailing-null observations (after transform). */
  limit?: number;
  /** Reproducibility mode: never substitute the fallback source when the primary
   * fails — surface the primary's error instead. Two calls to the same query can
   * otherwise return different values from different statistical sources when the
   * primary has a transient outage. */
  strictSource?: boolean;
  /** What the caller will read out of the series. A stored copy without it is
   * passed over as the outage it is, so the next source is asked instead. A live
   * series is never judged by this: what it lacks, the source does not publish. */
  needs?: (obs: Observation[]) => boolean;
  /** The period `needs` looks for. Where a source is first read for its recent
   * months only, this says whether an older read could hold it. */
  period?: string;
  /** An extra the caller can do without, such as the previous edition behind a
   * mismatch: no stored copy, and no request to a source that has failed out.
   * Only previousEditionObservations sets it, because an IMF result read this
   * way carries no citation. */
  optional?: boolean;
}

/** The observation a period names: its own label, else the year for a plain year,
 * else the first of a finer label it begins ("2024-05" for "2024-05-01"). */
export function findPeriod(obs: Observation[], period: string, year: number): Observation | undefined {
  const at = (label: string) => obs.find((o) => o.period === label && o.value != null);
  return at(period) ?? (period.length > 4 ? undefined : at(String(year))) ??
    (period.length >= 6 ? obs.find((o) => o.period.startsWith(`${period}-`) && o.value != null) : undefined);
}

export function requireCountry(input: string): Country {
  const c = resolveCountry(input);
  if (!c) {
    const suggestions = suggestCountries(input);
    throw new ToolError(
      `Could not resolve country '${input}'. Use an ISO3 code (e.g. USA, BRB, DEU) or a standard English name.` +
        (suggestions.length ? ` Did you mean: ${suggestions.join(", ")}?` : ""),
      { input, suggestions },
      "unknown_country",
    );
  }
  return c;
}

/** The period a "latest" reader would quote: the last value that is not marked
 * as a projection, else the last value. */
function lastOutturnPeriod(obs: Observation[]): string | undefined {
  const nonNull = obs.filter((o) => o.value != null);
  return (nonNull.filter((o) => !/projection/i.test(o.note ?? "")).at(-1) ?? nonNull.at(-1))?.period;
}

/** How the note on a window that came back short begins. getIndicatorCore adds
 * the other listed sources to it. */
const SHORT_WINDOW = "You asked for years up to ";

/** Said when the caller named an end year and the values stop before it. Not for a
 * latest_only request, and not where `needs` is set, because then StatCite chose
 * the window and not the caller. */
function shortWindowNote(result: SeriesResult, served: Observation[], opts: SeriesOpts): string | undefined {
  if (!opts.end || opts.limit === 1 || opts.needs) return undefined;
  const last = served.filter((o) => o.value != null).at(-1)?.period;
  if (!last || Number(last.slice(0, 4)) >= Number(opts.end)) return undefined;
  // Nulls or a transform can end the window early while the source goes on.
  const isSourceEnd = result.observations.filter((o) => o.value != null).at(-1)?.period === last;
  const where = !isSourceEnd ? "in that range" : result.stored_copy ? "in the stored copy" : "from this source";
  return `${SHORT_WINDOW}${opts.end}. The last value ${where} is ${last}.`;
}

/** How the note on a list that was cut begins. compareSources leaves it out,
 * because it shows one value and no list. */
export const HELD_BACK = "Only the last ";

/** Said when the row limit cut the list. It names the first period held back and
 * the end_year that reaches the rest, with the start year left as it was. `more`
 * means the source may hold periods before the first one read. */
function heldBackNote(obs: Observation[], limit: number, more: boolean): string {
  const shown = obs[obs.length - limit].period;
  const lastHeld = obs[obs.length - limit - 1].period.slice(0, 4);
  const note = more
    ? `${HELD_BACK}${limit} periods are shown, from ${shown}. The first one held back is ${obs[0].period} or earlier.`
    : `${HELD_BACK}${limit} of ${obs.length} periods are shown, from ${shown}. The first one held back is ${obs[0].period}.`;
  // Years cannot split one year of daily values, so end_year would return these rows again.
  return obs[obs.length - 1].period.slice(0, 4) === lastHeld
    ? `${note} They are all at citation.api_url.`
    : `${note} Ask again with end_year=${lastHeld} to read the earlier ones.`;
}

/** `recentOnly` means the source was read for its last SDMX_RECENT months, so
 * where its published range starts is not known. */
function finishSeries(result: SeriesResult, opts: SeriesOpts, recentOnly = false): SeriesResult {
  const windowed = filterPeriodRange(result.observations, opts.start, opts.end);
  let obs = windowed;
  const transform = opts.transform ?? "none";
  const hadValuesBeforeTransform = windowed.some((o) => o.value != null);
  if (transform !== "none") {
    // yoy and pct_change need the period BEFORE the window, which was fetched
    // and then thrown away by the window filter. Computing on the full series
    // and re-windowing afterwards returns the first period the caller asked
    // for. A single-year window used to error out for a figure already in hand.
    // ADAPTERS MUST RETURN THE FULL SERIES: windowing happens here, so an
    // adapter that starts fetching only the requested years would silently
    // bring this back. "index" stays windowed-first, because rebasing the whole
    // series would move the base period and rewrite the unit the caller reads.
    const basis = transform === "index" ? windowed : result.observations;
    const t = applyTransform(basis, transform, { frequency: result.frequency });
    obs = transform === "index" ? t.observations : filterPeriodRange(t.observations, opts.start, opts.end);
    if (t.note) result.notes.push(t.note);
    // Carry the transformed unit onto the result. Without this the response
    // declares the SOURCE series' unit beside values that are no longer in it.
    if (t.unit) result.unit = t.unit;
    // The citation still names the source series, which is correct: that IS
    // where the inputs came from. But callers are told to reproduce
    // citation_text verbatim, and reproduced next to computed values it reads
    // as though the publisher published these numbers. Attach the derivation
    // to the citation itself, so the disclosure travels with the sentence
    // rather than sitting in a separate notes array the caller may drop.
    if (result.citation) {
      const derived = "Values shown are computed by StatCite from the cited series, not as published by the source.";
      result.citation.notices = [...(result.citation.notices ?? []), derived];
    }
  }
  // Drop leading/trailing all-null runs for readability, keep interior nulls.
  let a = 0;
  let b = obs.length;
  while (a < b && obs[a].value == null) a++;
  while (b > a && obs[b - 1].value == null) b--;
  obs = obs.slice(a, b);
  const yearBasis = imfYearBasisNote(result.series_id, result.country, lastOutturnPeriod(obs));
  if (yearBasis) result.notes.push(yearBasis);
  if (opts.limit === 1) {
    // "Latest" semantics: prefer the most recent published outturn over a
    // projection (e.g. IMF WEO forward years); fall back to any latest value.
    const nonNull = obs.filter((o) => o.value != null);
    const outturns = nonNull.filter((o) => !/projection/i.test(o.note ?? "") && !isBankFutureNote(o.note));
    if (outturns.length && nonNull.some((o) => isBankFutureNote(o.note))) {
      result.notes.push("Latest value before the periods the ECCB shades as future data shown.");
    } else if (outturns.length && nonNull.length > outturns.length) {
      // Deliberately NOT "latest published outturn": the IMF's true latest-actual
      // year varies by country/series and the boundary here is a heuristic, so
      // this value may itself be a staff estimate (design D11).
      result.notes.push("Latest value not marked as a projection shown; later IMF estimate/projection periods exist for this series.");
    }
    obs = (outturns.length ? outturns : nonNull).slice(-1);
  } else if (opts.limit && opts.limit > 0 && obs.length > opts.limit) {
    result.notes.push(heldBackNote(obs, opts.limit, recentOnly && !opts.start));
    obs = obs.slice(-opts.limit);
  } else if (recentOnly && !opts.start && !opts.needs && obs.length) {
    result.notes.push(`${HELD_BACK}${SDMX_RECENT} months were read, from ${result.observations[0].period}. Ask again with start_year to read any earlier ones.`);
  }
  // Every message below, and a caller's own "no figure for that year", says what
  // the source publishes. A copy cannot say that.
  if (result.stored_copy && (obs.length === 0 || opts.needs?.(obs) === false)) {
    throw copyFallsShort(result.series_id, result.citation.api_url ?? "");
  }
  if (obs.length === 0) {
    if (transform !== "none" && hadValuesBeforeTransform) {
      throw new ToolError(
        `The '${transform}' transform produced no observations for ${result.series_id}${result.country ? ` (${result.country.name})` : ""}: the series has data in the requested window, but not enough prior-period observations to compute changes. Try widening start_year to include earlier periods, or drop the transform.`,
        { series_id: result.series_id, transform },
      );
    }
    // Honest absence, machine-readably (GROWTH-PLAN Phase 1): distinguish
    // "the source publishes nothing for this series/country at all" from
    // "data exists but your window missed it" — and in the second case say
    // exactly where the data lives so an agent can retry correctly instead
    // of concluding the value does not exist.
    const allValued = result.observations.filter((o) => o.value != null);
    if (allValued.length === 0) {
      throw new ToolError(
        `${result.name ?? result.series_id} has no published values for ${result.country ? result.country.name : "this query"} at the source. This is a statement about what the source publishes, not a data error. Some economies are not covered by this series.`,
        { series_id: result.series_id, no_published_data: true },
      );
    }
    const availStart = allValued[0].period;
    const availEnd = allValued[allValued.length - 1].period;
    const available_range = recentOnly ? { end: availEnd } : { start: availStart, end: availEnd };
    // A window that sits INSIDE the published range found only nulls: the
    // source publishes those periods as missing. Telling the caller to adjust
    // the year range to a range that already contains their window sends them
    // round in a circle, so name the gap and the values either side instead.
    // It is a gap only when published values exist on BOTH sides of the
    // window. A one-sided window (start only, or end only) that came back empty
    // lies wholly outside the published range, which is the other message.
    const y = (p: string) => p.slice(0, 4);
    const before = opts.start ? [...allValued].reverse().find((o) => y(o.period) < opts.start!) : undefined;
    const after = opts.end ? allValued.find((o) => y(o.period) > opts.end!) : undefined;
    const insideRange = Boolean(before && after);
    if (insideRange) {
      const win = opts.start && opts.end && opts.start === opts.end ? opts.start : `${opts.start ?? "…"}–${opts.end ?? "…"}`;
      const near = [before, after].filter(Boolean).map((o) => `${o!.period} (${o!.value})`);
      throw new ToolError(
        `The source publishes ${win} as missing for ${result.series_id}${result.country ? ` (${result.country.name})` : ""}. ` +
          `This is a gap inside the published range ${recentOnly ? `that runs to ${availEnd}` : `${availStart}–${availEnd}`}, not a window outside it.` +
          (near.length ? ` Nearest published values: ${near.join(" and ")}.` : ""),
        {
          series_id: result.series_id,
          no_published_data: false,
          gap_in_published_range: true,
          available_range,
          ...(before ? { nearest_before: before } : {}),
          ...(after ? { nearest_after: after } : {}),
        },
      );
    }
    throw new ToolError(
      `No observations available for ${result.series_id}${result.country ? ` (${result.country.name})` : ""} in the requested window` +
        (opts.start || opts.end ? ` ${opts.start ?? "…"}–${opts.end ?? "…"}` : "") +
        `. Published data ${recentOnly ? `runs to ${availEnd}` : `exists for ${availStart}–${availEnd}`}, adjust the year range.`,
      { series_id: result.series_id, no_published_data: false, available_range },
    );
  }
  const shortNote = shortWindowNote(result, obs, opts);
  if (shortNote) result.notes.push(shortNote);
  result.observations = obs;
  return result;
}

/** Flag likely IMF projections (periods at/after the vintage/boundary year) for
 * both channels this server speaks: DBnomics-served WEO ("WEO:YYYY[-MM]", where
 * the embedded year IS the boundary) and DataMapper-served WEO/FM (where the
 * caller passes a synthesized "WEO:YYYY"/"FM:YYYY" tag whose year is the
 * *payload-anchored* boundary computed by computeBoundaryYear, decoupled from
 * the edition string — see design D3/D4). */
function weoProjectionNote(vintageTag: string, observations: { period: string }[]): string | undefined {
  const m = vintageTag.match(/^(WEO|FM):(\d{4})/);
  if (!m) return undefined;
  const kind = m[1] === "FM" ? "IMF Fiscal Monitor" : "IMF WEO";
  const vintage = parseInt(m[2], 10);
  const hasFuture = observations.some((o) => parseInt(o.period.slice(0, 4), 10) >= vintage);
  return hasFuture
    ? `Values for ${vintage} onward are ${kind} estimates/projections from the ${vintageTag.replace(/^(WEO|FM):/, "")} vintage, not final outturns. This boundary is a vintage-year heuristic: the IMF's "latest actual" year varies by country and series, so some observations before ${vintage} may also be IMF staff estimates rather than final outturns.`
    : undefined;
}

/** Stale-vintage disclosure when the resolved edition lags the IMF's release
 * calendar. `channel` selects the wording — the DBnomics path lags because the
 * aggregator hasn't ingested the newest WEO; the DataMapper path (when it lags,
 * which should be rare/brief) lags because the IMF's own site hasn't loaded it
 * yet, and blaming DBnomics there would be false (design D11/F7). */
export function weoVintageStaleNote(
  datasetCode: string,
  now: Date = new Date(),
  channel: "dbnomics" | "datamapper" = "dbnomics",
): string | undefined {
  const m = datasetCode.match(/(WEO|FM):(\d{4}-\d{2})/);
  if (!m) return undefined;
  const kind = m[1] === "FM" ? "IMF Fiscal Monitor" : "IMF WEO";
  const resolved = m[2];
  const expected = expectedWeoEdition(now);
  if (resolved >= expected) return undefined;
  if (channel === "datamapper") {
    return `${kind} vintage ${resolved} is the edition currently served via the IMF DataMapper API; the IMF has likely published a newer release (expected ${expected}) that the DataMapper API has not yet loaded. Values, estimates, and projections reflect the ${resolved} vintage, not necessarily the IMF's current release.`;
  }
  // Worded so it holds on both DBnomics paths: the live fallback (where the
  // aggregator trails the IMF) and a deliberately pinned older edition (where
  // newer editions certainly exist, some of them in the IMF's own vintage
  // dataflows). The earlier text called the resolved edition "the newest
  // edition available", which was false on the pinned path.
  return `IMF WEO vintage ${resolved} is the edition served here via DBnomics, this server's fallback path for dated IMF editions. Newer editions may exist: on the IMF's release calendar a newer WEO release is due by now (expected ${expected}), and DBnomics can trail that calendar. Values, estimates, and projections reflect the ${resolved} vintage, not necessarily the IMF's current release.`;
}

/** Mark per-observation projection notes. See weoProjectionNote for the tag format. */
function markWeoProjections(vintageTag: string, observations: Observation[]): void {
  const m = vintageTag.match(/^(WEO|FM):(\d{4})/);
  if (!m) return;
  const kind = m[1] === "FM" ? "IMF Fiscal Monitor" : "IMF WEO";
  const vintage = parseInt(m[2], 10);
  for (const o of observations) {
    if (parseInt(o.period.slice(0, 4), 10) >= vintage) o.note = `${kind} estimate/projection`;
  }
}

/** What a result served from a stored copy must carry. Empty when the source answered. */
const copyNotes = (source: string, at: Date | undefined): string[] => (at ? [storedCopyNote(source, at)] : []);
const copyFlag = (at: Date | undefined): { stored_copy?: true } => (at ? { stored_copy: true } : {});

async function indicatorFromWb(ctx: Ctx, def: IndicatorDef, country: Country, opts: SeriesOpts): Promise<SeriesResult> {
  const wb = await fetchWbSeries(country.iso3, def.wb!, { countryUnverified: country.unverified, hostState: hostStateOf(ctx), copies: ctx.copies });
  const citation = worldBankCitation(citeCtx(ctx, wb.copiedAt), {
    indicatorId: wb.indicatorId,
    indicatorName: wb.indicatorName,
    iso3: wb.countryIso3,
    apiUrl: wb.apiUrl,
    lastUpdated: wb.lastUpdated,
  });
  const result: SeriesResult = {
    series_id: `worldbank/${wb.indicatorId}`,
    name: wb.indicatorName,
    country: { iso3: wb.countryIso3, name: wb.countryName },
    unit: def.unit,
    frequency: "annual",
    observations: wb.observations,
    citation,
    notes: [...(def.notes ? [def.notes] : []), ...copyNotes("The World Bank", wb.copiedAt)],
    ...copyFlag(wb.copiedAt),
  };
  return finishSeries(result, opts);
}

export async function indicatorFromDbnomics(ctx: Ctx, def: IndicatorDef, country: Country, opts: SeriesOpts): Promise<SeriesResult> {
  const [provider, dataset, template] = def.dbnomics!;
  const code = template.replace("{ISO3}", provider === "IMF" && dataset.startsWith("WEO:") ? weoCountryCode(country.iso3, "dbnomics") : country.iso3);
  const s = await fetchDbnomicsSeries(provider, dataset, code, { hostState: hostStateOf(ctx), copies: opts.optional ? undefined : ctx.copies, skipSpent: opts.optional });
  const citation = dbnomicsCitation(citeCtx(ctx, s.copiedAt), {
    providerName: s.providerName,
    providerCode: s.providerCode,
    datasetCode: s.datasetCode,
    datasetName: s.datasetName,
    seriesCode: s.seriesCode,
    seriesName: s.seriesName,
    apiUrl: s.apiUrl,
  });
  const notes = [...(def.notes ? [def.notes] : []), ...copyNotes("DBnomics", s.copiedAt)];
  const projNote = weoProjectionNote(s.datasetCode, s.observations);
  if (projNote) notes.push(projNote);
  const staleNote = weoVintageStaleNote(s.datasetCode);
  if (staleNote) notes.push(staleNote);
  markWeoProjections(s.datasetCode, s.observations);
  const result: SeriesResult = {
    series_id: `dbnomics/${s.providerCode}/${s.datasetCode}/${s.seriesCode}`,
    name: s.seriesName,
    country: { iso3: country.iso3, name: country.name },
    unit: def.unit,
    frequency: s.frequency ?? "annual",
    observations: s.observations,
    citation,
    notes,
    ...copyFlag(s.copiedAt),
  };
  return finishSeries(result, opts);
}

/** Reference codes used only to cross-check whether the WEO and Fiscal Monitor
 * databases are currently at the same edition (design D11) — both are always
 * present in the metadata table regardless of which code triggered this call,
 * so the check costs zero extra subrequests. */
const REF_WEO_CODE = "NGDP_RPCH";
const REF_FM_CODE = "GGR_G01_GDP_PT";

function crossEditionMismatchNote(
  metaTable: Awaited<ReturnType<typeof fetchDataMapperMetadata>>,
  dataset: "WEO" | "FM",
  thisEdition: { label: string; year?: number; month?: number } | undefined,
): string | undefined {
  if (!metaTable || !thisEdition?.year || !thisEdition?.month) return undefined;
  const refCode = dataset === "FM" ? REF_WEO_CODE : REF_FM_CODE;
  const refKind = dataset === "FM" ? "WEO" : "Fiscal Monitor";
  const other = metaTable[refCode];
  if (!other) return undefined;
  const otherEd = parseEditionLabel(other.source);
  if (!otherEd || (otherEd.year === thisEdition.year && otherEd.month === thisEdition.month)) return undefined;
  return `The IMF's ${refKind} database is currently at a different edition (${other.source}) than this series' edition (${thisEdition.label}). Fiscal indicators drawn from the two databases (e.g. revenue/expenditure vs. debt/balance) may temporarily reflect different releases.`;
}

/** Said wherever an IMF group figure is served under a name the World Bank also uses. */
export function imfGroupNote(country: Country): string {
  return `This is the IMF's own figure for the group it names ${country.name}, with the IMF's membership and weighting. It can differ from the World Bank aggregate of the same name.`;
}

export async function indicatorFromDataMapper(ctx: Ctx, def: IndicatorDef, country: Country, opts: SeriesOpts): Promise<SeriesResult> {
  const [code, dataset] = def.datamapper!;
  const now = ctx.now ? ctx.now() : new Date();
  const s = await fetchDataMapperSeries(ctx, code, dataset, country.iso3, now);
  const { boundaryYear, clamped } = computeBoundaryYear(s.horizonYear, now, s.edition?.year);
  const kind = dataset === "FM" ? "IMF Fiscal Monitor" : "IMF WEO";

  const notes: string[] = def.notes ? [def.notes] : [];
  if (country.aggregate) notes.push(imfGroupNote(country));

  let editionLabel: string;
  if (s.edition?.year && s.edition?.month) {
    editionLabel = s.edition.label; // verbatim IMF string — never rephrase (design D2)
  } else {
    editionLabel = `${boundaryYear} vintage (April or October edition, edition metadata unavailable; a newer edition may exist)`;
    notes.push(
      "The IMF DataMapper edition-metadata endpoint was unavailable, or does not list this series; only the vintage year could be inferred from the data's own projection horizon, not the edition month.",
    );
  }

  // Sentinels (design D11) — all payload/metadata-derived, no extra subrequests.
  if (s.edition?.year && s.edition?.month) {
    const editionTag = `${dataset}:${s.edition.year}-${String(s.edition.month).padStart(2, "0")}`;
    const staleNote = weoVintageStaleNote(editionTag, now, "datamapper");
    if (staleNote) notes.push(staleNote);
    const gap = s.horizonYear - s.edition.year;
    if (gap !== 5) {
      notes.push(
        `This series' data horizon (through ${s.horizonYear}) is ${Math.abs(gap - 5)} year(s) off the usual edition-year-plus-5 pattern for the ${editionLabel} edition. The values and edition-label fetches may reflect slightly different load moments. The projection boundary used here (${boundaryYear}) is derived from the data's own horizon, not the label, so this does not affect which values are flagged as projections.`,
      );
    }
    if (s.edition.lastModified) {
      const lm = new Date(s.edition.lastModified.replace(" ", "T") + "Z");
      const editionLoadMs = Date.UTC(s.edition.year, s.edition.month - 1, 1);
      if (!Number.isNaN(lm.getTime())) {
        const daysSince = (lm.getTime() - editionLoadMs) / (24 * 3600 * 1000);
        if (daysSince > 40) {
          notes.push(
            `The IMF reloaded this series' data on ${s.edition.lastModified.slice(0, 10)}, ${Math.round(daysSince)} day(s) after the ${editionLabel} release. Values may include a post-release revision (e.g. a WEO Update) not contained in the originally-published ${editionLabel} database.`,
          );
        }
      }
    }
  }
  if (clamped) {
    notes.push(
      s.edition?.year != null
        ? `The data horizon implied a projection-boundary year that looked implausible against the IMF's release calendar, so it was clamped to ${boundaryYear} (the older of the payload's own edition year and the calendar-expected edition year). Consistent with the DataMapper serving a stale edition, or a truncated/mid-load payload.`
        : `The data horizon implied a projection-boundary year that looked implausible against the IMF's release calendar, so the calendar year (${boundaryYear}) was used instead. Possible if this payload is truncated or mid-load.`,
    );
  }
  if (DB_PRIMARY.has(def.key)) {
    const metaTable = await fetchDataMapperMetadata(ctx);
    const mismatch = crossEditionMismatchNote(metaTable, dataset, s.edition);
    if (mismatch) notes.push(mismatch);
  }
  if (dataset === "WEO") {
    notes.push(
      "IMF DataMapper serves WEO-database values rounded to one decimal place (Fiscal Monitor-sourced fiscal series are full precision); derived transforms (e.g. year-over-year change) computed from these values can carry up to ±0.1 of additional rounding error.",
    );
  }

  // Unconditional heuristic caveat (design D11): fires even when this country's
  // own series never reaches the boundary year (e.g. a series ending in 2010) —
  // silence there previously let a decade-old terminal value pass unqualified
  // as a confirmed outturn.
  const countryMaxYear = s.observations.reduce(
    (m, o) => (o.value != null ? Math.max(m, parseInt(o.period, 10) || 0) : m),
    0,
  );
  const base = `Values for ${boundaryYear} onward are ${kind} estimates/projections, not final outturns. This boundary is a vintage-year heuristic derived from the data's own projection horizon: the IMF's "latest actual" year varies by country and series, so some observations before ${boundaryYear} may also be IMF staff estimates rather than final outturns.`;
  notes.push(
    countryMaxYear > 0 && countryMaxYear < boundaryYear
      ? `${base} The IMF publishes no current-edition projections for ${country.name} on this series; it ends at ${countryMaxYear}. Treat recent values as unconfirmed estimates, not the IMF's current assessment.`
      : base,
  );

  const observations = s.observations.map((o) => ({ ...o }));
  for (const o of observations) {
    const y = parseInt(o.period.slice(0, 4), 10);
    if (Number.isFinite(y) && y >= boundaryYear) o.note = `${kind} estimate/projection`;
  }

  const citation = imfDataMapperCitation(ctx, {
    code: s.code,
    dataset,
    seriesName: def.label,
    editionLabel,
    sourceUrl: s.humanUrl,
    apiUrl: s.valuesApiUrl,
    lastModified: s.edition?.lastModified,
  });

  const result: SeriesResult = {
    series_id: `imf/${s.code}`,
    name: def.label,
    country: { iso3: country.iso3, name: country.name },
    unit: def.unit,
    frequency: "annual",
    observations,
    citation,
    notes,
  };
  return finishSeries(result, opts);
}

async function indicatorFromFred(ctx: Ctx, def: IndicatorDef, opts: SeriesOpts): Promise<SeriesResult> {
  const s = await fetchFredSeries(ctx, def.fred!, { start: opts.start, end: opts.end });
  const citation = fredCitation(ctx, { seriesId: s.seriesId, seriesName: s.seriesName, units: s.units, apiUrl: s.apiUrl });
  const result: SeriesResult = {
    series_id: `fred/${s.seriesId}`,
    name: s.seriesName,
    country: { iso3: "USA", name: "United States" },
    unit: s.units ?? def.unit,
    frequency: s.frequency?.toLowerCase(),
    observations: s.observations,
    citation,
    notes: def.notes ? [def.notes] : [],
  };
  return finishSeries(result, opts);
}

/** True when the years asked for start before the months a recent read holds. A
 * change needs the year before the first period too. */
function reachesBack(opts: SeriesOpts, now: Date): boolean {
  if (!opts.start) return Boolean(opts.end);
  const lead = opts.transform && opts.transform !== "none" ? 12 : 0;
  return now.getUTCFullYear() * 12 + now.getUTCMonth() - (Number(opts.start) * 12 - lead) >= SDMX_RECENT;
}

/**
 * Get a registry indicator for a country, using the definition's source order
 * (wb → dbnomics fallback, or dbnomics-primary where defined that way).
 */
async function indicatorFromSdmx(ctx: Ctx, def: IndicatorDef, country: Country, opts: SeriesOpts): Promise<SeriesResult> {
  const cfg = def.sdmx!;
  // {ISO2} keys are per-country; a key without the placeholder is a fixed
  // single-series flow (euro-area aggregates), which only answers for the
  // economy it actually covers rather than silently serving it for any input.
  const perCountry = cfg.key.includes("{ISO2}");
  if (!perCountry && country.iso3 !== "EMU" && country.iso3 !== "XM") {
    throw new ToolError(
      `'${def.key}' is a euro-area aggregate series and is only published for the euro area, request it with country="euro area".`,
      { indicator: def.key, country: country.iso3 },
      "invalid_request",
    );
  }
  // Resolve the provider's own area code from an explicit allowlist — never
  // by assuming it equals the country's ISO2 (see BIS_POLICY_RATE_AREAS).
  let areaCode: string | undefined;
  if (perCountry) {
    areaCode = cfg.provider === "BIS" ? BIS_POLICY_RATE_AREAS[country.iso3] : country.iso2;
    if (!areaCode) {
      throw new ToolError(
        `${cfg.provider} does not publish ${def.label} for ${country.name}. This is a coverage fact at the source, not a lookup failure. The BIS compiles policy rates for ${Object.keys(BIS_POLICY_RATE_AREAS).length} economies.`,
        { indicator: def.key, country: country.iso3, no_published_data: true },
      );
    }
  }
  const key = cfg.key.replace("{ISO2}", areaCode ?? "");
  const read = (full: boolean) =>
    fetchSdmxSeries(cfg.provider, cfg.flow, key, { full, now: ctx.now ? ctx.now() : undefined, hostState: hostStateOf(ctx), copies: ctx.copies });
  const back = reachesBack(opts, ctx.now ? ctx.now() : new Date());
  let s = await read(back);
  // The recent months may not hold what was asked. The whole history is read for
  // it only where it could: when what was asked is older than they are, or when
  // they came from a stored copy, which can stop short of a month since published.
  let full = back;
  if (!back && (opts.needs?.(s.observations) === false || !filterPeriodRange(s.observations, opts.start, opts.end).some((o) => o.value != null))) {
    const first = s.observations.find((o) => o.value != null)?.period;
    const asked = opts.period ?? opts.start;
    // A live reply shorter than was asked for is the whole series, and no month
    // answers a claim about a quarter, so neither is worth a second read.
    const allThereIs = !s.copiedAt && s.observations.length > 0 && s.observations.length < SDMX_RECENT;
    const quarterOfMonths = key.startsWith("M.") && /Q/i.test(opts.period ?? "");
    if (!allThereIs && !quarterOfMonths && (!first || !asked || asked < first || s.copiedAt)) {
      s = await read(true);
      full = true;
    }
  }
  if (s.observations.length === 0) {
    throw new ToolError(
      `${cfg.provider} publishes no ${def.label} series for ${country.name}. This is a coverage fact at the source, not a lookup failure.`,
      { indicator: def.key, country: country.iso3, no_published_data: true },
    );
  }
  const notes: string[] = copyNotes(cfg.provider === "BIS" ? "The BIS" : "The ECB", s.copiedAt);
  if (s.stalenessNote) notes.push(s.stalenessNote);
  return finishSeries(
    {
      series_id: `${cfg.provider.toLowerCase()}/${cfg.flow}/${key}`,
      name: def.label,
      country: { iso3: country.iso3, name: country.name },
      unit: def.unit,
      frequency: key.startsWith("D.") ? "daily" : key.startsWith("M.") ? "monthly" : undefined,
      observations: s.observations,
      ...copyFlag(s.copiedAt),
      citation: sdmxCitation(citeCtx(ctx, s.copiedAt), {
        provider: cfg.provider,
        flow: cfg.flow,
        key,
        seriesName: s.name ? `${s.name}, ${country.name}` : `${def.label}, ${country.name}`,
        sourceUrl: cfg.sourceUrl,
        apiUrl: s.apiUrl,
      }),
      notes,
    },
    opts,
    // Fewer than were asked for is all there is.
    !full && s.observations.length === SDMX_RECENT,
  );
}

/** Ordered per-source runners for a registry indicator — the ONE place source
 * precedence is encoded (extracted from getIndicator so compare_sources shares
 * it instead of re-deriving the chain). dbnomics-primary defs list dbnomics
 * before wb; wherever "IMF WEO (via DBnomics)" sits, the IMF DataMapper API
 * (current-vintage) is inserted immediately ahead of it (design D1) —
 * DataMapper and DBnomics are both "the IMF path", just at different
 * currency/reproducibility trade-offs. */
function buildSourceAttempts(
  ctx: Ctx,
  def: IndicatorDef,
  country: Country,
  opts: SeriesOpts,
): Array<{ label: string; run: () => Promise<SeriesResult> }> {
  const preferDbnomics = def.dbnomics && (!def.wb || DB_PRIMARY.has(def.key));
  const attempts: Array<{ label: string; run: () => Promise<SeriesResult> }> = [];
  // SDMX-sourced indicators (BIS policy rates, ECB monetary series) have no
  // World Bank/IMF equivalent — they are single-source by construction.
  if (def.sdmx) {
    attempts.push({
      label: def.sdmx.provider === "BIS" ? "BIS statistics" : "ECB Data Portal",
      run: () => indicatorFromSdmx(ctx, def, country, opts),
    });
    return attempts;
  }
  const pushImfChain = () => {
    if (def.datamapper) {
      attempts.push({ label: "IMF DataMapper API", run: () => indicatorFromDataMapper(ctx, def, country, opts) });
    }
    // DBnomics's WEO dataset holds no groups. Asking anyway meant a throttled
    // DBnomics turned "the IMF publishes no World figure" into "retry later".
    if (def.dbnomics && !country.aggregate) {
      attempts.push({ label: "IMF WEO (via DBnomics)", run: () => indicatorFromDbnomics(ctx, def, country, opts) });
    }
  };
  if (preferDbnomics) {
    pushImfChain();
    if (def.wb) attempts.push({ label: "World Bank WDI", run: () => indicatorFromWb(ctx, def, country, opts) });
  } else {
    if (def.wb) attempts.push({ label: "World Bank WDI", run: () => indicatorFromWb(ctx, def, country, opts) });
    pushImfChain();
  }
  if (def.fred && country.iso3 === "USA" && fredAvailable(ctx) && attempts.length === 0) {
    attempts.push({ label: "FRED", run: () => indicatorFromFred(ctx, def, opts) });
  }
  return attempts;
}

/**
 * How far behind the clock a primary's own latest observation may sit before it
 * is worth saying so. Measured on 2026-09-19 rather than picked: at a gap of
 * more than 3 years the note fires for 21 of 200 economies on BN.CAB.XOKA.GD.ZS
 * and 10 of 257 on NY.GDP.MKTP.KD.ZG, while the 14 economies sitting exactly 3
 * years back are ordinary slow refreshes rather than discontinued series. No
 * annual series publishes the current year, so a gap of 1 or 2 is normal and a
 * naive "clock minus period" would flag everything. If the World Bank ever
 * drops its nowcast years this has to be re-measured, not assumed. The value
 * lives in core/limitations.ts so the stale_latest code uses the same line.
 */
const STALE_PRIMARY_YEARS = STALE_YEARS;

/**
 * The disclosure for a "latest" value the primary source stopped updating.
 *
 * It says what StatCite knows and stops there: this source's horizon, and the
 * names of the sources it did not consult. It must never say the other source
 * is fresher. Syria is the case that makes the stronger sentence false, and a
 * note that asserted it would be inventing a fact to sound helpful.
 */
function stalePrimaryNote(
  ctx: Ctx,
  def: IndicatorDef,
  country: { iso3: string; name: string },
  result: SeriesResult,
  opts: SeriesOpts,
  attempts: Array<{ label: string }>,
  tried: Array<{ label: string }>,
): { gap: number; text: string; unqueried: string[] } | undefined {
  // Only where the caller cannot see the horizon for themselves. A full series
  // shows its own end year, and a caller who pinned end_year asked for the old
  // period, so neither needs telling.
  if (opts.limit !== 1 || opts.end) return undefined;
  // `attempts`, not `tried`: under strict_source the alternatives were not
  // consulted by the caller's own instruction, and naming them is the whole
  // content of the note.
  if (attempts.length < 2) return undefined;
  const latest = result.observations?.[result.observations.length - 1];
  const period = latest?.period;
  if (!period) return undefined;
  const periodYear = Number(String(period).slice(0, 4));
  if (!Number.isFinite(periodYear)) return undefined;
  // A copy is judged from the day it was read, as its citation and stale_latest are.
  const clockYear = result.stored_copy ? Number(result.citation.retrieved_at.slice(0, 4)) : new Date(nowIso(ctx)).getUTCFullYear();
  const gap = clockYear - periodYear;
  if (gap <= STALE_PRIMARY_YEARS) return undefined;
  const others = attempts.slice(1).map((a) => a.label);
  const plural = others.length > 1;
  const pointer =
    ctx.surface === "rest"
      ? `GET /v1/compare?indicator=${def.key}&country=${country.iso3}`
      : `compare_sources (indicator=${def.key}, country=${country.iso3})`;
  return {
    gap,
    unqueried: others,
    text:
      `${tried[0].label} is the primary source for '${def.key}' and ${result.stored_copy ? "the most recent observation in StatCite's copy of it" : "its most recent published observation"} for ${country.name} is ${period}, ${gap} years behind ${clockYear}. ` +
      `This registry entry also lists ${others.join(" and ")}. StatCite has not queried ${plural ? "them" : "it"} for this request, so whether ${plural ? "they publish" : "it publishes"} more recent periods is not known here. ` +
      `Use ${pointer} to see every source's published range before treating this as a current value.`,
  };
}

/** What the limitations deriver needs from the request. "Latest" is the
 * latest_only request (limit 1) with no end year pinned: a caller who pinned
 * end_year asked for that period, the same rule stalePrimaryNote follows. */
function limitationOpts(opts: SeriesOpts): { transform?: string; latestOnly: boolean } {
  return { transform: opts.transform, latestOnly: opts.limit === 1 && !opts.end };
}

/** Public entry: the served series plus its `limitations` (core/limitations.ts). */
export async function getIndicator(ctx: Ctx, key: string, countryInput: string, opts: SeriesOpts = {}): Promise<SeriesResult> {
  return withLimitations(await getIndicatorCore(ctx, key, countryInput, opts), limitationOpts(opts));
}

async function getIndicatorCore(ctx: Ctx, key: string, countryInput: string, opts: SeriesOpts = {}): Promise<SeriesResult> {
  assertYearWindow(opts);
  const def = getIndicatorDef(key);
  if (!def) {
    // Suggestions must be actionable. Offering a permanently-disabled
    // FRED-reserved key as a "closest match" sends the caller to a second
    // guaranteed failure and makes the recovery advice untrue.
    const near = searchIndicatorDefs(key, 8).filter((m) => !isDisabledDef(m.def)).slice(0, 5).map((m) => m.def.key);
    throw new ToolError(
      `Unknown indicator '${key}'.` +
        (near.length ? ` Closest matches: ${near.join(", ")}.` : "") +
        (ctx.surface === "rest"
          ? " Use GET /v1/indicators to list the registry, or pass an explicit series id like 'worldbank/NY.GDP.MKTP.KD.ZG'."
          : " Use search_indicators to browse the registry, or pass an explicit series id like 'worldbank/NY.GDP.MKTP.KD.ZG'."),
      { input: key, suggestions: near },
      "unknown_indicator",
    );
  }
  const country = requireCountry(countryInput);

  // FRED-only indicators (US high-frequency)
  if (!def.wb && !def.dbnomics && def.fred) {
    if (country.iso3 !== "USA") {
      throw new ToolError(`Indicator '${def.key}' is a US-specific series (FRED ${def.fred}).`, { indicator: def.key });
    }
    return indicatorFromFred(ctx, def, opts);
  }

  const attempts = buildSourceAttempts(ctx, def, country, opts);

  // Reproducibility mode: only the primary source is ever consulted.
  const tried = opts.strictSource ? attempts.slice(0, 1) : attempts;

  const errors: string[] = [];
  // Each tried source's structured details, in order, so the final answer can
  // be judged on every source rather than on the first one to report.
  const attemptDetails: Array<Record<string, unknown> | undefined> = [];
  // Whether each tried source positively reported that it publishes nothing:
  // its own no_published_data flag, or a 404 for the exact series requested.
  // A declined request (400, 401, 403) is not an absence.
  const attemptAbsent: boolean[] = [];
  // The code each source stated for itself. An adapter sets one only when its
  // refusal is deterministic for this query, such as a geography lock. An
  // upstream failure states nothing and stays judged by the rules below.
  const attemptCodes: Array<ErrorCode | undefined> = [];
  let absenceDetails: Record<string, unknown> | undefined;
  let firstErrorWasTransient = false;
  // A same-query-different-answer risk exists if ANY skipped source failed
  // transiently — e.g. primary permanently lacks the country but the secondary
  // only blipped: the secondary may recover and change which source serves.
  let anyErrorWasTransient = false;
  for (let i = 0; i < tried.length; i++) {
    try {
      const result = await tried[i].run();
      if (i > 0) {
        result.fallback_used = true;
        result.fallback_reason = anyErrorWasTransient ? "transient" : "definitive";
        const primaryLabel = tried[0].label;
        const servedLabel = tried[i].label;
        // Two distinct classes of fallback, disclosed differently: a transient
        // upstream failure (retries already exhausted in fetchJson) can recur on
        // a later call to the SAME query and get the primary source back — and
        // because the primary and fallback here are different statistical
        // sources (e.g. World Bank WDI vs IMF WEO), that isn't just a slower
        // path to the same number, it can be a materially different value for
        // the same nominal indicator. A hard failure (series/country genuinely
        // absent from the primary) doesn't carry that same-query-different-answer
        // risk, so it gets the plainer note it always had.
        // The note must agree with fallback_reason (which is keyed off ANY
        // transient failure, not just the primary's): a payload carrying
        // fallback_reason "transient" alongside a "primary does not have this"
        // note is self-contradictory. Three cases, one truth each.
        result.notes.push(
          firstErrorWasTransient
            ? `${primaryLabel} was transiently unavailable for this request; served from ${servedLabel} instead, which may use a different statistical definition and can report a different value for the same nominal indicator. If exact consistency with ${primaryLabel} matters, retry this query, the primary source may have recovered. (${errors[0]})`
            : anyErrorWasTransient
              ? `${primaryLabel} does not have this indicator/country/period, and an intermediate fallback source was transiently unavailable; served from ${servedLabel} instead. A skipped source may recover, so the serving source for this query can change on retry. (${errors[0]})`
              : `${primaryLabel} does not have this indicator/country/period; served from ${servedLabel} instead. (${errors[0]})`,
        );
      } else {
        // The primary served, so no fallback disclosure fires. That is right
        // when the primary is current and wrong when it stopped publishing
        // years ago: buildSourceAttempts orders sources by fixed precedence and
        // the loop takes the first that does not throw, so a World Bank series
        // discontinued in 2017 permanently outranks an IMF series running to
        // 2025 and the caller is handed the old number as "latest" with nothing
        // said. Note only, and only where the caller cannot see it for
        // themselves.
        const staleNote = stalePrimaryNote(ctx, def, country, result, opts, attempts, tried);
        if (staleNote) {
          result.stale_primary = true;
          result.stale_primary_years = staleNote.gap;
          result.stale_primary_unqueried = staleNote.unqueried;
          result.notes.push(staleNote.text);
        }
        const short = result.notes.findIndex((n) => n.startsWith(SHORT_WINDOW));
        if (short >= 0 && attempts.length > 1) {
          const call =
            ctx.surface === "rest"
              ? `GET /v1/compare?indicator=${def.key}&country=${country.iso3}&period=${opts.end}`
              : `compare_sources (indicator=${def.key}, country=${country.iso3}, period=${opts.end})`;
          result.notes[short] += ` '${def.key}' also lists ${attempts.slice(1).map((a) => a.label).join(" and ")}, not queried for this request. Use ${call} to see whether another source has ${opts.end}.`;
        }
      }
      return result;
    } catch (e) {
      const transient = isTransientUpstreamError(e);
      if (i === 0) firstErrorWasTransient = transient;
      if (transient) anyErrorWasTransient = true;
      errors.push(e instanceof Error ? e.message : String(e));
      attemptDetails.push(e instanceof ToolError && e.details && typeof e.details === "object" ? (e.details as Record<string, unknown>) : undefined);
      attemptAbsent.push(
        (e instanceof ToolError && (e.details as Record<string, unknown> | undefined)?.no_published_data === true) ||
          (e instanceof UpstreamError && e.status === 404),
      );
      attemptCodes.push(e instanceof ToolError ? e.code : undefined);
      // Preserve the structured honest-absence details through the fallback
      // loop: when every source ends up failing, the combined error should
      // still tell an agent machine-readably whether data exists elsewhere in
      // time (available_range) or not at all (no_published_data) — the first
      // attempt's verdict is the primary source's, which is the one to report.
      if (e instanceof ToolError && e.details && typeof e.details === "object" && "no_published_data" in (e.details as Record<string, unknown>)) {
        if (!absenceDetails) absenceDetails = e.details as Record<string, unknown>;
      }
    }
  }
  // Only the primary was asked. Where it said it publishes nothing here, that is an
  // absence like any other and is handled below. A window miss keeps its own range,
  // so that neither reads as a source that is down.
  const strictCut = opts.strictSource === true && attempts.length > tried.length;
  if (strictCut && !attemptAbsent[0]) {
    const miss = attemptDetails[0]?.no_published_data === false && attemptDetails[0].available_range ? attemptDetails[0] : {};
    throw new ToolError(
      `Could not retrieve '${def.key}' for ${country.name} from its primary source (${tried[0].label}): ${errors.join(" | ").replace(/\.$/, "")}. ` +
        `strict_source=true prevented fallback to ${attempts[1].label}` +
        (firstErrorWasTransient ? "; the failure looks transient. Retrying this query may succeed, or drop strict_source to accept the fallback source" : "") +
        ".",
      { ...miss, indicator: def.key, country: country.iso3, strict_source: true },
    );
  }
  // Where every source failed because the place is reported inside a parent
  // state, the useful answer is not the concatenated upstream errors. Say what
  // is true and point at who does publish it.
  const territory = integratedTerritoryNote(country.iso3, country.name);
  if (territory) {
    const t = INTEGRATED_TERRITORIES[country.iso3];
    throw new ToolError(`No '${def.key}' for ${country.name}. ${territory}`, {
      indicator: def.key,
      country: country.iso3,
      no_published_data: true,
      reported_under: t.parentIso3,
      publisher: t.publisher,
      publisher_url: t.publisherUrl,
    });
  }
  // Every source said definitively that it publishes nothing here. Say that
  // once, in plain words, and keep each source's reason in details rather than
  // gluing upstream error strings (one of them raw DBnomics JSON) into the
  // message an agent will quote.
  // Definitive only when EVERY tried source said so. One source's absence next
  // to another's window miss, 403 or config error is not "none publishes it".
  const definitiveAbsence = !anyErrorWasTransient && attemptAbsent.length === tried.length &&
    attemptAbsent.every(Boolean);
  if (definitiveAbsence) {
    const labels = tried.map((t) => t.label);
    const unasked = attempts.slice(1).map((a) => a.label).join(" and ");
    const nobody = strictCut
      ? `${labels[0]}, the primary source for '${def.key}', does not publish it for ${country.name}. strict_source=true kept StatCite from asking ${unasked}.`
      : `None of the sources for '${def.key}' (${labels.join(", ")}) publishes it for ${country.name}.`;
    const strict = strictCut ? { strict_source: true } : {};
    const sources = tried.map((t, i) => ({ source: t.label, no_published_data: true, reason: cleanReason(errors[i]) }));
    const related = eccbRelated(def.key, country.iso3);
    if (related) {
      throw new ToolError(
        `${nobody} ` +
          `The Eastern Caribbean Central Bank publishes a related series on its own definition: ` +
          related.series.map((s) => `'${s.id}'`).join(" and ") +
          `. ${related.definition} Fetch it with get_series and state that definition when you cite it. It is not substituted here because the measures differ.`,
        {
          ...absenceDetails,
          indicator: def.key,
          country: country.iso3,
          no_published_data: true,
          publisher: "Eastern Caribbean Central Bank",
          publisher_url: "https://www.eccb-centralbank.org/statistics",
          related_series: related.series,
          definition_note: related.definition,
          sources,
          ...strict,
        },
      );
    }
    throw new ToolError(
      `${nobody} This is a statement about what ${strictCut ? "that source publishes" : "those sources publish"}, not a lookup failure. Some economies are not covered by every series.`,
      { ...absenceDetails, indicator: def.key, country: country.iso3, no_published_data: true, sources, ...strict },
      "no_published_data",
    );
  }
  // Not a definitive absence. If a source failed transiently, the honest
  // advice is to retry. Otherwise carry the most useful structured answer a
  // source gave (a window miss or a gap), and never one source's absence flag,
  // which would tell the caller the data does not exist when another source
  // could not be read.
  const windowMiss = attemptDetails.find((d) => d?.no_published_data === false && d.available_range);
  // Every source refused with the same stated code: the refusal is a fact about
  // the request, not about the sources' health. Coding it upstream_unavailable
  // told a branching agent to retry a call that can never succeed.
  const statedCode = attemptCodes[0] && attemptCodes.every((c) => c === attemptCodes[0]) ? attemptCodes[0] : undefined;
  const code: ErrorCode = anyErrorWasTransient
    ? "upstream_unavailable"
    : windowMiss
      ? (windowMiss.gap_in_published_range ? "data_gap" : "out_of_range")
      : (statedCode ?? "upstream_unavailable");
  const related = anyErrorWasTransient && CARIBSTAT_ENABLED ? eccbRelated(def.key, country.iso3) : undefined;
  throw new ToolError(
    `Could not retrieve '${def.key}' for ${country.name}: ${errors.map(cleanReason).join(" | ")}` +
      (related
        ? `. The Eastern Caribbean Central Bank publishes a related series on its own definition: ${related.series.map((s) => `'${s.id}'`).join(" and ")}. ${related.definition}`
        : ""),
    {
      ...(anyErrorWasTransient ? {} : (windowMiss ?? {})),
      ...(related ? { related_series: related.series, definition_note: related.definition } : {}),
      indicator: def.key,
      country: country.iso3,
      sources: tried.map((t, i) => ({
        source: t.label,
        ...(attemptAbsent[i] ? { no_published_data: true } : {}),
        reason: cleanReason(errors[i]),
      })),
    },
    code,
  );
}

/** True when any '/'-separated part, after percent-decoding, is '.' or '..'. */
function hasDotSegment(path: string): boolean {
  return path.split("/").some((seg) => {
    let d = seg;
    try {
      d = decodeURIComponent(seg);
    } catch {
      // keep the raw segment
    }
    return d === "." || d === "..";
  });
}

/** An upstream reason fit to show a person: the HTTP status kept, a response
 * body that was pasted into the error dropped, and the length bounded. */
export function cleanReason(msg: string | undefined): string {
  const m = String(msg ?? "").replace(/(Upstream returned HTTP \d+):\s*[\[{][\s\S]*$/, "$1");
  return m.length > 300 ? m.slice(0, 297) + "..." : m;
}

/** Registry keys with a dated IMF WEO/Fiscal Monitor DBnomics definition — the
 * only ones `getIndicatorAsOf` can pin to a historical vintage. */
export function asOfCapableIndicators(): string[] {
  return INDICATORS.filter((d) => d.dbnomics).map((d) => d.key);
}

/** How an as_of vintage bypass relates to the indicator's normal serving chain —
 * returned alongside the pinned result so the verifier can DISCLOSE (not hide)
 * that historical verification may judge against a different statistical source
 * than the live path would have served. */
export interface AsOfSourceInfo {
  /** What this feature actually verifies against. Constant today: the IMF WEO
   * historical archive is the only dated-vintage source this server has. */
  verification_scope: "imf_weo_historical_vintage";
  /** The source the LIVE (non-as_of) path serves this indicator from first. */
  normal_primary_source: string;
  /** The source the as_of path actually used. */
  historical_source: string;
  /** True when those differ by statistical source or database — a claim
   * originally made from the normal primary can legitimately differ from the
   * WEO edition by methodology, not just by revision. */
  source_changed_for_as_of: boolean;
}

/**
 * Fetch a registry indicator pinned to a dated IMF WEO edition — historical
 * IMF-VINTAGE verification, not general "truth at the time" verification.
 * Two honesty bounds, both disclosed to the caller:
 *
 * 1. RESOLUTION IS A CONSERVATIVE MONTH CALENDAR, not the IMF's actual release
 *    days. expectedWeoEdition flips editions on May 1 / Nov 1, but the IMF
 *    publishes in early-to-mid April and October (April 2019 WEO: released
 *    9 April 2019, verified) — so an as_of date late in a release month
 *    resolves to the PREVIOUS edition even when the new one already existed.
 *    Conservative is the right default (never claims an edition existed when
 *    it might not have), but it must be labeled as month-precision, and dates
 *    inside a release month get an explicit note with the exact-pinning escape
 *    hatch (get_series with a dated dbnomics/IMF/WEO:YYYY-MM id).
 *
 * 2. THE SOURCE MAY CHANGE. The live chain serves e.g. gdp_growth from World
 *    Bank WDI first; only the IMF WEO archive has dated vintages, so as_of
 *    always verifies against WEO. For govt_revenue/expenditure the live
 *    primary is even a different IMF database (Fiscal Monitor) than the WEO
 *    codes the archive carries. AsOfSourceInfo carries this to the response.
 *
 * DBnomics carries dated WEO editions back to at least 2010-04 (verified
 * live). Bypasses the normal WB/DataMapper fallback chain entirely — there is
 * no sensible fallback for "the archive as it stood", only the one dated
 * source that has it.
 */
/** Fetch a registry indicator pinned to one dated IMF WEO edition via
 * DBnomics. Shared by getIndicatorAsOf (edition resolved from a date) and the
 * verify-time revision probe (edition = previous on the calendar). Throws a
 * ToolError naming the edition when that vintage is not retrievable. */
export async function getIndicatorAtEdition(
  ctx: Ctx,
  def: IndicatorDef,
  country: Country,
  edition: string,
  opts: SeriesOpts = {},
): Promise<SeriesResult> {
  if (!def.dbnomics) {
    throw new ToolError(`'${def.key}' has no dated IMF WEO source; editions cannot be pinned.`, { indicator: def.key });
  }
  const [provider, datasetTemplate, rawCodeTemplate] = def.dbnomics;
  const dataset = datasetTemplate.replace(/:latest$/, `:${edition}`);
  const codeTemplate = dbnomicsCodeForEdition(rawCodeTemplate, edition);

  // FIRST-PARTY vintage before the aggregator. The IMF publishes a handful of
  // dated WEO vintage dataflows on api.imf.org, and it publishes them as soon
  // as the edition exists; DBnomics ingests the long archive but lags the
  // newest edition. On 2026-08-10 that lag was live-visible: the revision
  // probe reported status "unavailable" for WEO 2025-10 purely because
  // DBnomics had not ingested it, while the IMF served it directly. So the
  // order is IMF-first, DBnomics as the deep-archive fallback, and a failure
  // at the IMF is never fatal — it falls through with the DBnomics error as
  // the reported one, since DBnomics covers far more editions.
  const imfVintage = IMF_VINTAGE_FLOWS[edition];
  let imfAnswer = "";
  let imfUnreachable = false;
  if (imfVintage) {
    try {
      return await indicatorFromImfVintage(ctx, def, country, edition, imfVintage, codeTemplate, opts);
    } catch (e) {
      // Fall through to DBnomics. If that fails too, the caller is told the
      // IMF answered, because an edition that is not ingested at DBnomics is
      // then not the whole story.
      if (e instanceof NoSeriesForKeyError) {
        imfAnswer = `The IMF's own ${edition} dataflow answered and holds no series for ${country.name} on this indicator, so that edition may not cover it. `;
      } else {
        imfUnreachable = isTransientUpstreamError(e);
      }
    }
  }

  const pinnedDef: IndicatorDef = { ...def, dbnomics: [provider, dataset, codeTemplate] };
  try {
    return await indicatorFromDbnomics(ctx, pinnedDef, country, opts);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new ToolError(
      `Could not retrieve the ${dataset} vintage of '${def.key}' for ${country.name}. ${imfAnswer}DBnomics: ${/[.!?]$/.test(msg) ? msg : `${msg}.`} ` +
        `DBnomics's dated WEO editions have been confirmed to exist back to 2008-04 (2011-10 is not loadable there). A date far outside that range, or a future date past the current edition, may not have a matching edition ingested.`,
      { indicator: def.key, country: country.iso3, edition },
      // DBnomics not holding an edition says nothing while the IMF, which
      // does, could not be reached.
      imfUnreachable || isTransientUpstreamError(e) ? "upstream_unavailable" : undefined,
    );
  }
}

/** Economies the WEO files under a code other than ISO3. The IMF's dated vintage
 * dataflows and DBnomics's WEO datasets differ on Kosovo. Checked live
 * 2026-12-15 on WEO_2026_APR_VINTAGE and WEO:2025-04. */
const WEO_COUNTRY_CODES: Readonly<Record<string, { imf_vintage: string; dbnomics?: string }>> = {
  PSE: { imf_vintage: "WBG", dbnomics: "WBG" },
  XKX: { imf_vintage: "KOS", dbnomics: "UVK" },
  // Groups, by name in the IMF's own CL_WEO_COUNTRY codelist (read
  // 2026-12-15): "World", "Euro Area (EA)", "European Union (EU)". DBnomics's
  // WEO dataset carries no groups, so there they stay unmapped and fail. The
  // World Bank's income groups and regions have no IMF group with the same
  // name and membership, so they are never mapped.
  WLD: { imf_vintage: "G001" },
  EMU: { imf_vintage: "G163" },
  EUU: { imf_vintage: "G998" },
};

/** The code a WEO series id uses for this economy on the given channel. */
export function weoCountryCode(iso3: string, channel: "imf_vintage" | "dbnomics"): string {
  return WEO_COUNTRY_CODES[iso3]?.[channel] ?? iso3;
}

/**
 * Dated WEO vintages the IMF itself publishes as SDMX 3.0 dataflows, keyed by
 * StatCite's edition string. ENUMERATED from the live `/structure/dataflow`
 * listing (2026-08-10), never derived by pattern — the same discipline as
 * BIS_POLICY_RATE_AREAS. Only editions actually present here are attempted;
 * everything else goes straight to DBnomics rather than guessing a flow id
 * and taking a 404 (or worse, a 200-with-no-series) on the way past.
 *
 * The value is the agency/flow/version path segment: vintage flows are
 * versioned 1.0.0, the live WEO flow is 9.0.0.
 */
export const IMF_VINTAGE_FLOWS: Readonly<Record<string, string>> = {
  "2025-10": "IMF.RES/WEO_2025_OCT_VINTAGE/1.0.0",
  // Present in the live IMF.RES dataflow listing on 2026-11-28 as
  // "World Economic Outlook (WEO) 2026 April", version 1.0.0.
  "2026-04": "IMF.RES/WEO_2026_APR_VINTAGE/1.0.0",
};

/** DBnomics's dated WEO editions before 2010-04 name the growth unit
 * `annual_pcent_change`, where 2010-04 onward name it `pcent_change`. Verified
 * live 2026-11-28 on every pre-2010 edition (2008-04, 2008-10, 2009-04,
 * 2009-10) and on 2010-04. Without this, every pre-2010 edition of gdp_growth
 * failed as if the archive held nothing. Only the unit is renamed here.
 *
 * The fiscal ratios are a different case. The pre-2010 editions do hold
 * `pcent_gdp` fiscal series, under older subject codes: WEO:2008-04, 2008-10,
 * 2009-04 and 2009-10 carry gross debt as USA.GGD_NGDP.pcent_gdp and hold no
 * USA.GGXWDG_NGDP, USA.GGXCNL_NGDP, USA.GGR_NGDP or USA.GGX_NGDP (checked live
 * 2026-11-28). An older subject code is a different series code, so mapping it
 * is a decision of its own and it is not made here. See olderSubjectCodeDetail. */
export function dbnomicsCodeForEdition(codeTemplate: string, edition: string): string {
  if (isPre2010Edition(edition)) {
    return codeTemplate.replace(/\.pcent_change$/, ".annual_pcent_change");
  }
  return codeTemplate;
}

function isPre2010Edition(edition: string): boolean {
  return /^\d{4}-\d{2}$/.test(edition) && edition < "2010-04";
}

/** Subject codes the fiscal ratios use from 2010-04, and the older code a
 * pre-2010 edition uses where one has been checked. */
const PRE_2010_SUBJECT_CODES: Readonly<Record<string, { label: string; older?: string }>> = {
  GGXWDG_NGDP: { label: "general government gross debt", older: "GGD_NGDP" },
  GGXCNL_NGDP: { label: "general government net lending or borrowing" },
  GGR_NGDP: { label: "general government revenue" },
  GGX_NGDP: { label: "general government total expenditure" },
};

/** Why a pre-2010 DBnomics edition returned no series under a fiscal code
 * StatCite maps, worded so it never claims the edition lacks the figure.
 * Undefined for any other code or edition. */
export function olderSubjectCodeDetail(codeTemplate: string, edition: string): string | undefined {
  if (!isPre2010Edition(edition)) return undefined;
  const subject = /\.([A-Z_]+)\.pcent_gdp$/.exec(codeTemplate)?.[1];
  const entry = subject ? PRE_2010_SUBJECT_CODES[subject] : undefined;
  if (!subject || !entry) return undefined;
  const filed = entry.older
    ? `WEO editions before 2010-04 file ${entry.label} under the older subject code ${entry.older}, not ${subject}.`
    : `WEO editions before 2010-04 use older subject codes, and this one returned no series under ${subject}. It may file ${entry.label} under an older code.`;
  return `${filed} StatCite does not map an older subject code, because it is a different series code, so WEO:${edition} is listed without a value. This is not a claim that the edition lacks the figure.`;
}

/** The WEO edition a served IMF figure came from ("2026-10"), read from the
 * IMF's own edition label or the DBnomics dataset code. Undefined for any other
 * source, for the Fiscal Monitor, which is another IMF database released in the
 * same months, and for an interim Update, which is not an edition here. */
export function servedWeoEdition(result: SeriesResult): string | undefined {
  const dated = /^dbnomics\/IMF\/WEO:(\d{4}-(?:04|10))\//.exec(result.series_id);
  if (dated) return dated[1];
  if (!result.series_id.startsWith("imf/") || /^Fiscal Monitor/i.test(result.citation.dataset)) return undefined;
  const ed = parseEditionLabel(result.citation.dataset);
  return ed && (ed.month === 4 || ed.month === 10) ? `${ed.year}-${String(ed.month).padStart(2, "0")}` : undefined;
}

/** The human label and citation for one IMF dated-vintage series. Shared by
 * the as_of path below and the lab revision records, so the two can never
 * describe the same IMF series differently. */
export function imfVintageLabel(flow: string): { flowId: string; label: string } {
  const [, flowId] = flow.split("/");
  const m = /^WEO_(\d{4})_([A-Z]{3})_VINTAGE$/.exec(flowId ?? "");
  // No "IMF" prefix: the attribution string is built as "Source: International
  // Monetary Fund, <dataset>, <link>", so a prefixed label reads "International
  // Monetary Fund, IMF World Economic Outlook" (observed live 2026-08-10).
  const label = m
    ? `World Economic Outlook, ${m[2] === "APR" ? "April" : m[2] === "OCT" ? "October" : m[2]} ${m[1]} vintage`
    : (flowId ?? flow);
  return { flowId: flowId ?? flow, label };
}

export function imfVintageCitation(
  ctx: Ctx,
  opts: { flow: string; key: string; seriesName: string; apiUrl: string },
): Citation {
  const { flowId, label } = imfVintageLabel(opts.flow);
  const sourceUrl = `https://api.imf.org/external/sdmx/3.0/data/dataflow/${opts.flow}/${opts.key}?format=sdmx-json`;
  return sdmxCitation(ctx, {
    provider: "IMF",
    flow: flowId,
    key: opts.key,
    seriesName: opts.seriesName,
    sourceUrl,
    apiUrl: opts.apiUrl,
    datasetLabel: label,
  });
}

/** The IMF's own statement of the last actual year for one series in a dated
 * vintage. It is quoted beside the edition-year label and never replaces it.
 * Measured 2026-12-15 over six indicators in both vintages: no economy with a
 * calendar-year marker had an edition-year projection the IMF counts as actual,
 * while up to 115 of 196 had an earlier year the IMF still counts as an
 * estimate. Some markers are fiscal years ("FY2024/25"). Which WEO year that
 * fills varies by country, so the label is quoted and never converted. */
export function imfLatestActualNote(value: string | undefined, edition: string): string | undefined {
  if (!value) return undefined;
  const stated = `The IMF states ${value} as the latest actual annual data for this series in its ${edition} edition.`;
  if (!/^\d{4}$/.test(value)) return `${stated} StatCite quotes that label as published and does not convert it to a calendar year.`;
  // A marker at or past the edition year would contradict the projection label,
  // so then it is only quoted. None was found on 2026-12-15.
  return Number(value) < Number(edition.slice(0, 4)) ? `${stated} Any later year in that edition is an IMF estimate or projection.` : stated;
}

/** Fetch one dated WEO vintage straight from api.imf.org (SDMX 3.0). */
async function indicatorFromImfVintage(
  ctx: Ctx,
  def: IndicatorDef,
  country: Country,
  edition: string,
  flow: string,
  codeTemplate: string,
  opts: SeriesOpts,
): Promise<SeriesResult> {
  // DBnomics codes are "{ISO3}.NGDP_RPCH.pcent_change"; the IMF's own code is
  // the middle token, and its key order is COUNTRY.INDICATOR.FREQUENCY.
  const imfCode = codeTemplate.split(".")[1];
  if (!imfCode) throw new Error(`cannot derive an IMF indicator code from '${codeTemplate}'`);
  const key = `${weoCountryCode(country.iso3, "imf_vintage")}.${imfCode}.A`;
  const s = await fetchSdmxSeries("IMF", flow, key, { now: ctx.now ? ctx.now() : undefined, attributes: !opts.optional, hostState: hostStateOf(ctx), skipSpent: opts.optional });
  if (s.observations.length === 0) {
    throw new Error(`IMF vintage ${flow} returned no observations for ${key}`);
  }
  const { flowId } = imfVintageLabel(flow);
  const bare = {
    series_id: `imf-sdmx/${flowId}/${key}`,
    name: def.label,
    country: { iso3: country.iso3, name: country.name },
    unit: def.unit,
    observations: s.observations,
    notes: [],
  };
  if (opts.optional) return finishSeries(bare as Omit<SeriesResult, "citation"> as SeriesResult, opts);
  // The flow carries no per-observation status, so the edition year is the
  // boundary, exactly as on the DBnomics path. Without this the edition's
  // forecasts were returned as actuals.
  const projNote = weoProjectionNote(`WEO:${edition}`, s.observations);
  markWeoProjections(`WEO:${edition}`, s.observations);
  const latestActualNote = imfLatestActualNote(s.groupAttributes?.LATEST_ACTUAL_ANNUAL_DATA, edition);
  return finishSeries(
    {
      ...bare,
      citation: imfVintageCitation(ctx, { flow, key, seriesName: `${def.label}, ${country.name}`, apiUrl: s.apiUrl }),
      notes: [
        `Served from the IMF's own dated vintage dataflow (${flowId}) rather than an aggregator, so it reflects the ${edition} edition exactly as the IMF published it.`,
        ...(projNote ? [projNote] : []),
        ...(latestActualNote ? [latestActualNote] : []),
        ...(country.aggregate ? [imfGroupNote(country)] : []),
      ],
    },
    opts,
  );
}

/** One dated edition's figures and nothing else, for the revision check behind a
 * mismatch. A batch can ask fifteen times, and it reads only the numbers, so on
 * the IMF path no citation or notes are built and the attributes, over half of
 * the reply, are not asked for. An `as_of` lookup of the same series does ask
 * for them, so the two do not share a cached reply. */
export async function previousEditionObservations(
  ctx: Ctx,
  def: IndicatorDef,
  country: Country,
  edition: string,
  opts: Pick<SeriesOpts, "start" | "end">,
): Promise<Observation[]> {
  return (await getIndicatorAtEdition(ctx, def, country, edition, { ...opts, optional: true })).observations;
}

/** The live DataMapper series, when it is the very edition an `as_of` date asked
 * for. The IMF opens a dated flow, and DBnomics loads the edition, some time after
 * the release, and until then no archive holds the current edition although it is
 * being served live (seen 2026-12-26 for October 2026). Undefined whenever that
 * cannot be shown from the IMF's own edition label. Fiscal Monitor keys are left
 * out, because that database carries no WEO edition. Where the edition is the one
 * current today and the IMF did not answer, the live series would have settled it,
 * so that is an outage and never a fault in the caller's date. */
async function currentEditionFromLive(ctx: Ctx, def: IndicatorDef, country: Country, edition: string, opts: SeriesOpts): Promise<SeriesResult | undefined> {
  if (opts.strictSource || IMF_VINTAGE_FLOWS[edition] || def.datamapper?.[1] !== "WEO") return undefined;
  let down = false;
  const live = await indicatorFromDataMapper(ctx, def, country, opts).catch((e: unknown) => {
    down = isTransientUpstreamError(e);
    return undefined;
  });
  if (live && /edition metadata unavailable/.test(live.citation.dataset)) down = true;
  if (down && edition === expectedWeoEdition(ctx.now ? ctx.now() : new Date())) {
    throw new ToolError(
      `WEO ${edition} is the IMF's current edition. No dated archive of it could be read, and the IMF's live series for '${def.key}' did not answer or did not name its edition. Retry shortly.`,
      { indicator: def.key, country: country.iso3, edition },
      "upstream_unavailable",
    );
  }
  if (!live || servedWeoEdition(live) !== edition) return undefined;
  live.notes.push(
    `WEO ${edition} is the IMF's current edition, and StatCite could not read a dated archive of it. This is the live series the IMF labels with that edition, rounded to one decimal place.`,
  );
  return live;
}

export async function getIndicatorAsOf(
  ctx: Ctx,
  key: string,
  countryInput: string,
  asOfDate: Date,
  opts: SeriesOpts = {},
): Promise<{ result: SeriesResult; edition: string; sourceInfo: AsOfSourceInfo }> {
  const def = getIndicatorDef(key);
  if (!def) {
    // Suggestions must be actionable. Offering a permanently-disabled
    // FRED-reserved key as a "closest match" sends the caller to a second
    // guaranteed failure and makes the recovery advice untrue.
    const near = searchIndicatorDefs(key, 8).filter((m) => !isDisabledDef(m.def)).slice(0, 5).map((m) => m.def.key);
    throw new ToolError(
      `Unknown indicator '${key}'.` + (near.length ? ` Closest matches: ${near.join(", ")}.` : ""),
      { input: key, suggestions: near },
      "unknown_indicator",
    );
  }
  if (!def.dbnomics) {
    throw new ToolError(
      `'as_of' is only supported for indicators with a dated IMF WEO edition: ${asOfCapableIndicators().join(", ")}. ` +
        `'${key}' has no dated-vintage source (World Bank does not expose historical editions here).`,
      { indicator: key },
    );
  }
  const country = requireCountry(countryInput);
  const edition = expectedWeoEdition(asOfDate);
  const result = await getIndicatorAtEdition(ctx, def, country, edition, opts).catch(async (e: unknown) => {
    const live = await currentEditionFromLive(ctx, def, country, edition, opts);
    if (live) return live;
    throw e;
  });

  const isFmPrimary = key === "govt_revenue_gdp" || key === "govt_expenditure_gdp";
  const wbPrimary = Boolean(def.wb) && !DB_PRIMARY.has(key);
  const sourceInfo: AsOfSourceInfo = {
    verification_scope: "imf_weo_historical_vintage",
    normal_primary_source: wbPrimary
      ? "World Bank WDI"
      : isFmPrimary
        ? "IMF Fiscal Monitor (via the DataMapper API)"
        : "IMF WEO (via the DataMapper API)",
    // Name the source that ACTUALLY served — the chain is IMF-first with a
    // DBnomics fallback, and hardcoding "(via DBnomics)" here misattributed
    // provenance whenever the IMF's own vintage dataflow served (observed live
    // 2026-08-10, contradicting the citation in the same response).
    historical_source: result.series_id.startsWith("imf-sdmx/")
      ? `IMF WEO ${edition} dated edition (first-party, api.imf.org)`
      : result.series_id.startsWith("imf/")
      ? `IMF WEO ${edition} current edition (via the DataMapper API)`
      : `IMF WEO ${edition} dated edition (via DBnomics)`,
    source_changed_for_as_of: wbPrimary || isFmPrimary,
  };

  const dateStr = asOfDate.toISOString().slice(0, 10);
  result.notes.push(
    `Pinned to the WEO:${edition} vintage, resolved conservatively from ${dateStr} using the IMF's April/October publication calendar (month precision, this is historical IMF-vintage verification, not exact release-date resolution). The value reflects that edition and may differ from ${result.series_id.startsWith("imf/") ? "earlier vintages." : "both earlier vintages and the currently published figure."}`,
  );
  const month = asOfDate.getUTCMonth() + 1;
  if (month === 4 || month === 10) {
    const inMonthEdition = `${asOfDate.getUTCFullYear()}-${month === 4 ? "04" : "10"}`;
    result.notes.push(
      `The IMF typically publishes the ${month === 4 ? "April" : "October"} WEO edition during that month, so the ${inMonthEdition} edition may already have been available on ${dateStr}; this resolver conservatively selects the previous edition for dates inside a release month. To verify against ${inMonthEdition} explicitly, use get_series with 'dbnomics/IMF/WEO:${inMonthEdition}/…' or an as_of date in the following month.`,
    );
  }
  if (sourceInfo.source_changed_for_as_of) {
    result.notes.push(
      `Source note: this indicator's live primary source is ${sourceInfo.normal_primary_source}, but only the IMF WEO archive carries dated historical editions, so this verdict is against ${sourceInfo.historical_source}. A claim originally based on ${sourceInfo.normal_primary_source} can legitimately differ from the WEO edition for methodological reasons, not only because of revisions.`,
    );
  }
  return { result, edition, sourceInfo };
}

const DB_PRIMARY = new Set(["govt_debt_gdp", "fiscal_balance_gdp", "govt_revenue_gdp", "govt_expenditure_gdp"]);

/** True when World Bank WDI is the PRIMARY source for this def — the only case
 * where a data.worldbank.org link matches the data actually served. The search
 * url builders previously linked WB unconditionally, which for IMF-primary keys
 * (e.g. govt_debt_gdp) sent users to the central-government debt page while the
 * served values are IMF general-government — a different statistical concept. */
export function wbIsPrimarySource(def: IndicatorDef): boolean {
  return Boolean(def.wb) && !(def.dbnomics && DB_PRIMARY.has(def.key));
}

/** Reverse lookup for the `imf/{CODE}` explicit series id (design D9). */
const DM_CODE_INFO = new Map<string, { dataset: "WEO" | "FM"; def: IndicatorDef }>();
for (const d of INDICATORS) {
  if (d.datamapper) DM_CODE_INFO.set(d.datamapper[0], { dataset: d.datamapper[1], def: d });
}

/** Get a raw series by explicit id: worldbank/CODE, fred/ID, dbnomics/PROVIDER/DATASET/SERIES, or a registry key. */
/** Public entry: the served series plus its `limitations` (core/limitations.ts). */
export async function getSeries(
  ctx: Ctx,
  seriesId: string,
  opts: SeriesOpts & { country?: string } = {},
): Promise<SeriesResult> {
  return withLimitations(await getSeriesCore(ctx, seriesId, opts), limitationOpts(opts));
}

/** Refuse a country that contradicts the one a series id names. It used to be
 * dropped, so a claim about Germany was graded against the United States. */
function assertSameCountry(input: string | undefined, seriesId: string, of: { code: string; name: string }, codeFor: (iso3: string) => string = (iso3) => iso3): void {
  if (!input || input.trim().toLowerCase() === of.name.toLowerCase()) return;
  const asked = requireCountry(input);
  if (codeFor(asked.iso3) === of.code) return;
  throw new ToolError(
    `'${seriesId}' is a series for ${of.name}, and this request names ${asked.name} as the country. Use the series id for ${asked.name}, or leave 'country' out.`,
    { series_id: seriesId, series_country: of.code, country: asked.iso3 },
    "invalid_parameter",
  );
}

async function getSeriesCore(
  ctx: Ctx,
  seriesId: string,
  opts: SeriesOpts & { country?: string } = {},
): Promise<SeriesResult> {
  assertYearWindow(opts);
  const id = seriesId.trim();
  const lower = id.toLowerCase();

  if (lower.startsWith("worldbank/") || lower.startsWith("wb/")) {
    const code = id.slice(id.indexOf("/") + 1);
    // A bare dot segment is never a World Bank code. encodeURIComponent leaves
    // '.' and '..' alone, so they walked the request path and returned a 500.
    if (hasDotSegment(code)) {
      throw new ToolError(`'${quoteInput(id, 80)}' is not a World Bank series id. Use the form worldbank/CODE, e.g. worldbank/NY.GDP.MKTP.KD.ZG.`, { series_id: quoteInput(id, 200) }, "unknown_indicator");
    }
    if (!opts.country) {
      throw new ToolError("World Bank series require a 'country' parameter (ISO3 code or name).", { series_id: id });
    }
    const country = requireCountry(opts.country);
    const wb = await fetchWbSeries(country.iso3, code, { countryUnverified: country.unverified, checkIndicatorOnRefusal: !country.unverified, hostState: hostStateOf(ctx), copies: ctx.copies });
    const citation = worldBankCitation(citeCtx(ctx, wb.copiedAt), {
      indicatorId: wb.indicatorId,
      indicatorName: wb.indicatorName,
      iso3: wb.countryIso3,
      apiUrl: wb.apiUrl,
      lastUpdated: wb.lastUpdated,
    });
    // /v1/indicator returns `unit` for this exact series while /v1/series
    // omitted the key entirely, so the same numbers arrived labelled on one
    // route and unlabelled on the other. Where the explicit id maps to a
    // registry key, reuse the curated unit; otherwise emit null EXPLICITLY so a
    // client can tell "no unit is known" from "the field was forgotten".
    const wbDef = Object.values(INDICATORS).find((d) => d.wb === wb.indicatorId);
    return finishSeries(
      {
        series_id: `worldbank/${wb.indicatorId}`,
        name: wb.indicatorName,
        country: { iso3: wb.countryIso3, name: wb.countryName },
        unit: wbDef?.unit ?? null,
        frequency: "annual",
        observations: wb.observations,
        citation,
        notes: copyNotes("The World Bank", wb.copiedAt),
        ...copyFlag(wb.copiedAt),
      },
      opts,
    );
  }

  if (lower.startsWith("imf/")) {
    const code = id.slice(4);
    const info = DM_CODE_INFO.get(code);
    if (!info) {
      throw new ToolError(
        `Unrecognized IMF DataMapper code '${code}'. Known codes: ${[...DM_CODE_INFO.keys()].join(", ")}.`,
        { series_id: id },
        "unknown_indicator",
      );
    }
    if (!opts.country) {
      throw new ToolError("IMF DataMapper series require a 'country' parameter (ISO3 code or name).", { series_id: id });
    }
    const country = requireCountry(opts.country);
    return indicatorFromDataMapper(ctx, info.def, country, opts);
  }

  if (lower.startsWith("fred/")) {
    const code = id.slice(5);
    const s = await fetchFredSeries(ctx, code, { start: opts.start, end: opts.end });
    const citation = fredCitation(ctx, { seriesId: s.seriesId, seriesName: s.seriesName, units: s.units, apiUrl: s.apiUrl });
    return finishSeries(
      {
        series_id: `fred/${s.seriesId}`,
        name: s.seriesName,
        country: { iso3: "USA", name: "United States" },
        unit: s.units,
        frequency: s.frequency?.toLowerCase(),
        observations: s.observations,
        citation,
        notes: [],
      },
      opts,
    );
  }

  if (lower.startsWith("caribstat/")) {
    if (!CARIBSTAT_ENABLED) {
      throw new ToolError(
        "caribstat series are not served on this deployment.",
        { series_id: id },
      );
    }
    const c = await fetchCaribstatSeries(id, { hostState: hostStateOf(ctx) });
    assertSameCountry(opts.country, c.canonicalBase, { code: c.doc.country.iso3, name: c.doc.country.name });
    const freq = c.doc.frequency ?? inferFrequency(c.doc.periods);
    // When no row was named, the id that reproduces this answer includes the
    // row, so the citation and series_id carry it rather than the bare table.
    // Built from the parsed parts and the row actually served, never from the
    // caller's text. A traversal or odd spelling can then no longer name one
    // table in series_id and the citation while serving another, and verify's
    // percent-kind decision reads this canonical id, not caller-typed text.
    const resolvedId = c.defaultRow
      ? `${c.canonicalBase}#${c.defaultRow.selector}`
      : c.rowSelected
        ? `${c.canonicalBase}#${c.label}`
        : c.canonicalBase;
    const caribNotes: string[] = [];
    if (c.defaultRow) {
      const shown = c.defaultRow.rows.slice(0, 12);
      caribNotes.push(
        (c.defaultRow.repeated
          ? `No row was named, so this is '${c.defaultRow.selector}', the most recent of the ${c.defaultRow.repeated} rows the source gives that label. `
          : `No row was named, so this is the table's first row, '${c.defaultRow.selector}'. `) +
          `The table has ${c.defaultRow.rows.length} rows: ` +
          shown.join(" | ") + (c.defaultRow.rows.length > shown.length ? " | ..." : "") +
          // A raw '#' never leaves an HTTP client, so over REST that advice
          // returned the first row again.
          (ctx.surface === "rest" ? ". Add &row=<label> to the request to choose one." : ". Add '#Row Label' to the series id to choose one."),
      );
    }
    // Read only after the series has succeeded, never alongside it. A refused
    // series would answer while this read was in flight, workerd would tear the
    // read down, and its in-flight entry would hang every later caller in the
    // isolate. Reproduced under workerd in review, 2026-11-05.
    const notice = reviewNotice(await fetchBankReviews({ countIn: hostStateOf(ctx) }), {
      provider: c.provider,
      iso3: c.doc.country.iso3,
      source: c.doc.source,
      observations: c.observations,
    });
    if (notice) caribNotes.push(notice);
    if (c.unitNote) caribNotes.push(c.unitNote);
    const shaded = c.observations.filter((o) => isBankFutureNote(o.note)).map((o) => o.period);
    if (shaded.length) caribNotes.push(bankFutureNote(shaded.join(", ")));
    // The bank's own currency stamp, where it printed one, travels separately
    // from our retrieval time all the way into the citation. These two dates
    // differ by weeks and presenting ours as the data's currency would
    // misstate the source.
    const citation = caribstatCitation(ctx, {
      source: c.doc.source,
      sourceUrl: c.doc.source_url,
      tableTitle: c.doc.table_title ?? c.doc.sheet,
      rowLabel: c.label,
      countryName: c.doc.country.name,
      frequency: freq,
      dataAsAt: c.doc.data_as_at,
      dataAsAtRaw: c.doc.data_as_at_raw,
      // At most one of these pairs is present. ECCB documents collected
      // while the bank printed its "Data as at" stamp carry it. The bank
      // withdrew the stamp in late September 2026, so ECCB documents collected
      // after that carry neither pair, and the citation then states
      // collectedAt as the date StatCite collected the served copy. CBB never
      // printed a stamp and names the publication.
      publicationTitle: c.doc.publication_title,
      publishedAt: c.doc.published_at,
      attachmentUrl: c.doc.attachment_url,
      apiUrl: c.apiUrl,
      seriesId: resolvedId,
      provider: c.provider,
      collectedAt: c.doc.retrieved_at,
    });
    return finishSeries(
      {
        series_id: resolvedId,
        name: `${c.doc.table_title ?? c.doc.publication_title ?? c.doc.sheet ?? "CaribStat"}: ${c.label}`,
        country: { iso3: c.doc.country.iso3, name: c.doc.country.name },
        unit: c.unit ?? null,
        frequency: freq,
        observations: c.observations,
        citation,
        notes: caribNotes,
      },
      opts,
    );
  }

  if (lower.startsWith("dbnomics/")) {
    const parts = id.split("/");
    if (hasDotSegment(parts.slice(1).join("/"))) {
      throw new ToolError(`'${quoteInput(id, 80)}' is not a DBnomics series id. Use dbnomics/PROVIDER/DATASET/SERIES, e.g. dbnomics/IMF/WEO:latest/USA.NGDP_RPCH.pcent_change.`, { series_id: quoteInput(id, 200) }, "unknown_indicator");
    }
    if (parts.length < 4) {
      throw new ToolError(
        "DBnomics series ids have the form dbnomics/PROVIDER/DATASET/SERIES (e.g. dbnomics/IMF/WEO:latest/USA.NGDP_RPCH.pcent_change).",
        { series_id: id },
      );
    }
    const [, provider, dataset, ...rest] = parts;
    const s = await fetchDbnomicsSeries(provider, dataset, rest.join("/"), { hostState: hostStateOf(ctx), copies: ctx.copies }).catch((e: unknown) => {
      // DBnomics answered, and asking again cannot help. Only here: the registry
      // chain reads a raw 404 as "this source publishes nothing".
      if (!(e instanceof UpstreamError) || (e.status !== 404 && e.status !== 400)) throw e;
      throw new ToolError(
        `No DBnomics series found for '${quoteInput(parts.slice(1).join("/"), 120)}'. Check the provider, dataset and series codes, which are case-sensitive (browse at https://db.nomics.world).`,
        { series_id: quoteInput(id, 200), unknown_indicator: true },
        "unknown_indicator",
      );
    });
    const isWeo = s.providerCode === "IMF" && s.datasetCode.startsWith("WEO:");
    if (isWeo) {
      const code = s.seriesCode.split(".")[0];
      assertSameCountry(opts.country, `dbnomics/IMF/${s.datasetCode}/${s.seriesCode}`, { code, name: code }, (iso3) => weoCountryCode(iso3, "dbnomics"));
    }
    const citation = dbnomicsCitation(citeCtx(ctx, s.copiedAt), {
      providerName: s.providerName,
      providerCode: s.providerCode,
      datasetCode: s.datasetCode,
      datasetName: s.datasetName,
      seriesCode: s.seriesCode,
      seriesName: s.seriesName,
      apiUrl: s.apiUrl,
    });
    const notes: string[] = copyNotes("DBnomics", s.copiedAt);
    if (opts.country && !isWeo) {
      notes.push(`The country '${quoteInput(opts.country, 60)}' was not applied. A DBnomics id names its own economy, so check that this series is the one you want.`);
    }
    const projNote = weoProjectionNote(s.datasetCode, s.observations);
    if (projNote) notes.push(projNote);
    const staleNote = weoVintageStaleNote(s.datasetCode);
    if (staleNote) notes.push(staleNote);
    markWeoProjections(s.datasetCode, s.observations);
    return finishSeries(
      {
        series_id: `dbnomics/${s.providerCode}/${s.datasetCode}/${s.seriesCode}`,
        name: s.seriesName,
        frequency: s.frequency,
        observations: s.observations,
        citation,
        notes,
        ...copyFlag(s.copiedAt),
      },
      opts,
    );
  }

  // Fall back to registry keys ("gdp_growth") when a country is provided.
  if (getIndicatorDef(id)) {
    if (!opts.country) {
      throw new ToolError(
        ctx.surface === "rest"
          ? `'${id}' is a registry indicator. Pass a 'country' as well, or call GET /v1/indicator/${id}?country=<ISO3 or name>.`
          : `'${id}' is a registry indicator. Pass a 'country' as well, or use the get_indicator tool.`,
      );
    }
    return getIndicator(ctx, id, opts.country, opts);
  }

  // bis/ and ecb/ ids are EMITTED by the policy_rate and euro_area_hicp
  // registry keys, so an agent can reasonably pass one back here. They are
  // served through get_indicator, not this route. Say which call works rather
  // than returning a bare rejection of an id the service itself handed out.
  if (lower.startsWith("bis/")) {
    throw new ToolError(
      `'${id}' is a BIS policy-rate series, served through get_indicator rather than get_series. Call get_indicator with indicator 'policy_rate' and the country.`,
      { series_id: id, use_instead: { tool: "get_indicator", indicator: "policy_rate" } },
    );
  }
  if (lower.startsWith("ecb/")) {
    throw new ToolError(
      `'${id}' is an ECB Data Portal series, served through get_indicator rather than get_series. Call get_indicator with indicator 'euro_area_hicp' and country 'euro area'.`,
      { series_id: id, use_instead: { tool: "get_indicator", indicator: "euro_area_hicp" } },
    );
  }

  // Point at what the caller most likely meant. A bare World Bank code is the
  // commonest miss, and a near registry key the next.
  const hints: string[] = [];
  if (/^[A-Z]{2,}(\.[A-Z0-9]+)+$/i.test(id)) hints.push(`Did you mean 'worldbank/${id.toUpperCase()}'?`);
  const near = id.length <= 80
    ? searchIndicatorDefs(id.replace(/[^A-Za-z0-9]+/g, " "), 8).filter((m) => !isDisabledDef(m.def)).slice(0, 5).map((m) => m.def.key)
    : [];
  if (near.length) hints.push(`Registry keys that may match: ${near.join(", ")}.`);
  throw new ToolError(
    `Unrecognized series id '${id}'. Expected 'worldbank/CODE', 'imf/CODE', 'caribstat/BANK/TABLE/SERIES', 'dbnomics/PROVIDER/DATASET/SERIES', or a registry indicator key (${ctx.surface === "rest" ? "list them with GET /v1/indicators" : "see search_indicators"}). 'fred/' ids are recognised but permanently disabled.` +
      (hints.length ? " " + hints.join(" ") : ""),
    { series_id: id, ...(near.length ? { suggestions: near } : {}) },
    "unknown_indicator",
  );
}

export interface SearchResultItem {
  type: "indicator" | "dbnomics_dataset" | "caribstat_series";
  id: string;
  title: string;
  description?: string;
  url?: string;
  /** For indicator results: how to fetch it. */
  usage?: string;
  /** For indicator results: false when the key is permanently disabled (FRED-reserved) and always declines. */
  active?: boolean;
}

/** A registry key with no servable source def (FRED-only) is permanently disabled — it always declines. */
export function isDisabledDef(d: IndicatorDef): boolean {
  // "Disabled" means the def has NO servable source left — in practice the six
  // FRED-reserved keys. An sdmx-backed def is servable and must never be
  // reported inactive.
  return !d.wb && !d.dbnomics && !d.datamapper && !d.sdmx;
}

const FRED_DISABLED_REASON =
  "FRED is permanently disabled on this service (FRED's terms of use prohibit AI/ML use and redistribution of its content). This key always declines; use an active World Bank/IMF-backed key instead.";

/** Search the curated registry (primary) and DBnomics datasets (secondary). */
/**
 * A series published for ONE fixed geography, not per country.
 *
 * The signal is structural rather than a new field: a SDMX config whose key has
 * no `{ISO2}` placeholder has nowhere to put a country, which is exactly the
 * condition getIndicator uses at the serving end to refuse anything but the
 * euro area. Deriving it the same way means search and serving cannot drift.
 */
export function isFixedGeographyDef(def: IndicatorDef): boolean {
  return Boolean(def.sdmx && !def.sdmx.key.includes("{ISO2}"));
}

/**
 * The country a free-text query names, if it names one unambiguously.
 *
 * Only VERIFIED matches count. resolveCountry passes any plausible
 * three-letter string through as `unverified`, so without that filter "cpi"
 * and "gdp" would each resolve to an imaginary country and suppress results.
 * Two-letter tokens are skipped for the same reason in reverse: "in" is India
 * and would wreck "inflation in europe".
 */
function countryNamedIn(query: string): Country | undefined {
  const named = countryInText(query);
  if (named) return named;
  // A code in lower case, which a sentence is not read for.
  const tokens = query.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((t) => t.length >= 3);
  // Longest phrases first: "saint kitts and nevis" must beat "saint".
  for (let n = Math.min(4, tokens.length); n >= 1; n--) {
    for (let i = 0; i + n <= tokens.length; i++) {
      const phrase = tokens.slice(i, i + n).join(" ");
      const c = resolveCountry(phrase);
      if (c && !c.unverified) return c;
    }
  }
  return undefined;
}

export interface SearchResults {
  results: SearchResultItem[];
  /** Registry indicators matching the query BEFORE the display cap. */
  total_indicator_matches: number;
  /** True when the registry matches were cut; the caller is told where to get the rest. */
  truncated: boolean;
}

const INDICATOR_RESULT_CAP = 8;

export async function searchIndicators(ctx: Ctx, query: string, opts: { includeDbnomics?: boolean } = {}): Promise<SearchResults> {
  // Filter BEFORE the cap, then cap. The other order let a fixed-geography
  // series that was going to be dropped consume one of the eight slots, so
  // "rate" returned seven results while four equally-scored registry keys
  // (lending_rate, deposit_rate, real_interest_rate, official_fx_rate) went
  // unreturned.
  const eligible = searchIndicatorDefs(query, Number.MAX_SAFE_INTEGER)
    // Drop a fixed-geography series when the query names a country it cannot
    // serve. "barbados inflation" ranked euro_area_hicp third, and following
    // that suggestion returns 422, because the series is euro-area only. A
    // recommendation the caller cannot use is worse than one fewer result.
    .filter((m) => {
      if (!isFixedGeographyDef(m.def)) return true;
      const c = countryNamedIn(query);
      if (!c) return true;
      return c.iso3 === "EMU" || c.iso3 === "XM";
    });
  const matches = eligible.slice(0, INDICATOR_RESULT_CAP);
  const truncated = eligible.length > matches.length;
  const items: SearchResultItem[] = matches.map((m) => {
    const disabled = isDisabledDef(m.def);
    return {
      type: "indicator",
      id: m.def.key,
      title: m.def.label,
      description: disabled
        ? `DISABLED, ${m.def.unit}. ${FRED_DISABLED_REASON}`
        : `${m.def.unit}${m.def.notes ? ` — ${m.def.notes}` : ""}`,
      url: wbIsPrimarySource(m.def) ? `https://data.worldbank.org/indicator/${m.def.wb}` : undefined,
      usage: disabled
        ? "Do not call: this key always declines. Search again for an active alternative (e.g. unemployment_rate, inflation_cpi, gdp_growth)."
        : ctx.surface === "rest"
          ? `GET /v1/indicator/${m.def.key}?country=<ISO3 or name>`
          : `get_indicator(indicator="${m.def.key}", country="<ISO3 or name>")`,
      active: !disabled,
    };
  });
  // Regional series, surfaced before the DBnomics fallback. A query naming a
  // Caribbean economy should find the central bank that actually publishes it
  // rather than an unrelated Eurostat dataset, which is what "anguilla"
  // returned before this existed.
  if (CARIBSTAT_ENABLED) {
    // A table that matched only on the country fills space, so it is listed
    // only when no table matched the topic. "Barbados reserves" listed four
    // deposit tables beside nothing about reserves.
    const hits = searchCaribstat(query, 4);
    const topical = hits.filter((h) => h.topical);
    for (const hit of topical.length ? topical : hits) {
      items.push({
        type: "caribstat_series",
        id: hit.id,
        title: `${hit.entry.provider}: ${hit.entry.title}${hit.iso3 ? `, ${hit.iso3}` : ""}`,
        description: `${hit.why}. Regional central bank data, not a registry indicator: values are on the publishing bank's own definitions.`,
        usage: ctx.surface === "rest"
          ? `GET /v1/series?id=${hit.id}&row=${encodeURIComponent(hit.entry.sampleRow)} (or percent-encode the '#' row selector as %23)`
          : hit.entry.rowRequired
            ? `get_series(series_id="${hit.id}#${hit.entry.sampleRow}"). This table needs a row: ${hit.entry.rowRequired}`
            : `get_series(series_id="${hit.id}#${hit.entry.sampleRow}"). Change the text after '#' to pick another row`,
      });
    }
  }

  // Economies the main chain cannot serve GDP for at all. Surfaced with the
  // range stated, because the series stops in 2019 and a caller asking about
  // GDP today must not be handed a six-year-old number without being told.
  for (const g of searchUnctadGap(query)) {
    items.push({
      type: "dbnomics_dataset",
      id: g.id,
      title: `UNCTAD: GDP growth, ${g.name} (1971-2019)`,
      description: `The World Bank and IMF publish no GDP series for ${g.name}. UNCTAD does, annually from 1971, but it ENDS IN 2019, so it is history rather than a current figure.`,
      usage: ctx.surface === "rest" ? `GET /v1/series?id=${g.id}` : `get_series(series_id="${g.id}")`,
    });
  }

  if (opts.includeDbnomics !== false && items.length < 5) {
    try {
      const ds = await searchDbnomicsDatasets(query, 4);
      for (const d of ds) {
        items.push({
          type: "dbnomics_dataset",
          id: `dbnomics/${d.providerCode}/${d.datasetCode}`,
          title: `${d.providerName}: ${d.datasetName}`,
          description:
            (typeof d.nbSeries === "number" ? `${formatNumber(d.nbSeries, 0)} series. ` : "") +
            "Browse, then fetch one with " +
            (ctx.surface === "rest"
              ? `GET /v1/series?id=dbnomics/${d.providerCode}/${d.datasetCode}/SERIES_CODE`
              : `get_series('dbnomics/${d.providerCode}/${d.datasetCode}/SERIES_CODE')`),
          url: d.url,
        });
      }
    } catch {
      // Secondary search is best-effort.
    }
  }
  return { results: items, total_indicator_matches: eligible.length, truncated };
}

export function listRegistry(): Array<{
  key: string;
  label: string;
  unit: string;
  sources: string[];
  active: boolean;
  disabled_reason?: string;
  notes?: string;
}> {
  return INDICATORS.map((d) => {
    // Source order mirrors the actual resolution order in getIndicator: for
    // DB_PRIMARY keys (and dbnomics-only defs) the IMF path is primary, not a
    // fallback, and within the IMF path DataMapper (current vintage) precedes
    // DBnomics (design D1) — the docs table is generated from this list, so any
    // mismatch here previously contradicted the served behavior.
    const dmLabel = d.datamapper ? "IMF DataMapper API (current WEO/Fiscal Monitor)" : undefined;
    const dbLabel = d.dbnomics ? `${d.dbnomics[0]} ${d.dbnomics[1].replace(":latest", "")} (via DBnomics)` : undefined;
    const wbLabel = d.wb ? "World Bank WDI" : undefined;
    const sdmxLabel = d.sdmx ? (d.sdmx.provider === "BIS" ? "BIS statistics" : "ECB Data Portal") : undefined;
    const dbFirst = d.dbnomics && (!d.wb || DB_PRIMARY.has(d.key));
    const imfChain = [...(dmLabel ? [dmLabel] : []), ...(dbLabel ? [dbLabel] : [])];
    const disabled = isDisabledDef(d);
    return {
      key: d.key,
      label: d.label,
      unit: d.unit,
      sources: [
        ...(sdmxLabel ? [sdmxLabel] : []),
        ...(dbFirst ? [...imfChain, ...(wbLabel ? [wbLabel] : [])] : [...(wbLabel ? [wbLabel] : []), ...imfChain]),
        // For active keys a fred field is INERT (never served); only surface the
        // FRED label on the disabled keys, where it explains why they decline.
        ...(disabled ? ["FRED (US), disabled"] : []),
      ],
      active: !disabled,
      ...(disabled ? { disabled_reason: FRED_DISABLED_REASON } : {}),
      notes: d.notes,
    };
  });
}

// ---------------------------------------------------------------------------
// compare_sources (GROWTH-PLAN Phase 1): fetch one indicator for one country
// from EVERY source in its chain independently and report the values side by
// side. Divergence phrasing is fixed house style: differences are
// methodological or vintage differences between official sources, never
// "source X is wrong" — cross-source divergence is exactly the real-world
// condition users hit (pandas-datareader #624) and no competitor surfaces it.
// ---------------------------------------------------------------------------

export interface CompareSourcesResult {
  indicator: string;
  label: string;
  country: { iso3: string; name: string };
  /** The period compared: the requested one, else the latest period every
   * responding source has a value for (undefined when sources share none). */
  period?: string;
  results: Array<{
    source: string;
    ok: boolean;
    period?: string;
    value?: number | null;
    unit?: string | null;
    citation?: Citation;
    note?: string;
    error?: string;
    /** The source did not answer and this is StatCite's last copy, read on the
     * citation's retrieved_at. A note says so. */
    stored_copy?: boolean;
    /** The source answered and publishes nothing here, so this is not an outage. */
    no_published_data?: boolean;
    /** A related series on a different definition, shown for context and not
     * counted in the comparison spread. */
    excluded_from_comparison?: boolean;
  }>;
  comparison?: {
    period: string;
    n_sources: number;
    min: number;
    max: number;
    spread_abs: number;
    /** Spread as a percent of the mid-point (absolute values); null when the
     * mid-point is ~0, where a relative spread is meaningless. */
    spread_pct: number | null;
  };
  notes: string[];
}

export async function compareSources(ctx: Ctx, key: string, countryInput: string, period?: string): Promise<CompareSourcesResult> {
  const def = getIndicatorDef(key);
  if (!def) {
    // Suggestions must be actionable. Offering a permanently-disabled
    // FRED-reserved key as a "closest match" sends the caller to a second
    // guaranteed failure and makes the recovery advice untrue.
    const near = searchIndicatorDefs(key, 8).filter((m) => !isDisabledDef(m.def)).slice(0, 5).map((m) => m.def.key);
    throw new ToolError(
      `Unknown indicator '${key}'.` + (near.length ? ` Closest matches: ${near.join(", ")}.` : ""),
      { input: key, suggestions: near },
      "unknown_indicator",
    );
  }
  const country = requireCountry(countryInput);
  // An unreadable period used to be dropped, so "FY2023" was answered with the
  // latest shared year and nothing said so.
  // "2023-24" was read as 2023, which for Barbados is the year before it. A
  // month, a date and a quarter still name one calendar year, except that
  // "2010-11" is far likelier to be a fiscal year than November 2010 here.
  const fy = /^(\d{4})-(\d{2})$/.exec(period?.trim() ?? "");
  const isFiscalYear = fy !== null && Number(fy[2]) === (Number(fy[1]) + 1) % 100;
  if (period && (isFiscalYear || !/^\d{4}(?:-(?:0[1-9]|1[0-2])(?:-\d{2})?|-?Q[1-4])?$/i.test(period.trim()))) {
    throw new ToolError(`Period must be one year, e.g. '2023'. Got '${quoteInput(period)}'. For a fiscal year, give the single year the source files it under.`, { period: quoteInput(period) }, "invalid_parameter");
  }
  const year = period ? parseInt(period.trim().slice(0, 4), 10) : undefined;
  // Window the fetch around the requested year (some cushion for latest-common
  // resolution); default window pulls recent history only.
  // With no period given, a 12-observation tail is too narrow to find a shared
  // period: sources publish to different horizons, so IMF projections running
  // to 2030 and a World Bank series ending 2024 can have NO overlap inside
  // twelve observations each, and the comparison reported "no common period"
  // for a pair that overlaps for decades. Pull real history instead and let
  // the intersection logic below choose the latest genuinely shared period.
  const opts: SeriesOpts = year
    ? { start: String(year - 1), end: String(year + 1), needs: (obs) => obs.some((o) => o.value != null && o.period.startsWith(String(year))) }
    : { limit: 60 };
  const attempts = buildSourceAttempts(ctx, def, country, opts);
  if (attempts.length === 0) {
    throw new ToolError(`Indicator '${def.key}' has no comparable sources for ${country.name}.`, { indicator: def.key });
  }

  const settled = await Promise.allSettled(attempts.map((a) => a.run()));
  const results: CompareSourcesResult["results"] = settled.map((s, i) => {
    if (s.status === "rejected") {
      const msg = s.reason instanceof Error ? s.reason.message : String(s.reason);
      const absent = s.reason instanceof ToolError && s.reason.details?.no_published_data === true;
      return { source: attempts[i].label, ok: false, error: msg, ...(absent ? { no_published_data: true } : {}) };
    }
    const r = s.value;
    const valued = r.observations.filter((o) => o.value != null);
    const pick = year
      ? valued.find((o) => o.period.startsWith(String(year)))
      : valued[valued.length - 1];
    return {
      source: attempts[i].label,
      ok: true,
      period: pick?.period,
      value: pick ? pick.value : null,
      unit: r.unit,
      citation: r.citation,
      ...(r.stored_copy ? { stored_copy: true } : {}),
      ...(pick?.note ? { note: pick.note } : {}),
    };
  });

  const anyCopy = results.some((r) => r.stored_copy);
  const notes: string[] = [
    "Differences between sources typically reflect methodological or vintage differences (e.g. central vs general government coverage, calendar vs fiscal years, an IMF WEO vintage vs a later World Bank revision), they are not an error by either source. Cite the source whose definition matches your claim.",
  ];

  // Comparison period: requested year, else the latest period shared by every
  // ok-source that returned any value at all.
  let comparePeriod: string | undefined = year ? String(year) : undefined;
  if (!comparePeriod) {
    const okResults = settled
      .map((s, i) => (s.status === "fulfilled" ? { i, r: s.value } : null))
      .filter((x): x is { i: number; r: SeriesResult } => x !== null);
    const periodSets = okResults.map(({ r }) => new Set(r.observations.filter((o) => o.value != null).map((o) => o.period)));
    if (periodSets.length >= 2) {
      const shared = [...periodSets[0]].filter((p) => periodSets.every((set) => set.has(p))).sort();
      if (shared.length) {
        comparePeriod = shared[shared.length - 1];
        // Re-pick each ok result's value AT the shared period for a fair comparison.
        for (const { i, r } of okResults) {
          const at = r.observations.find((o) => o.period === comparePeriod && o.value != null);
          if (at) {
            results[i].period = at.period;
            results[i].value = at.value;
            // The note belongs to the observation. Keeping the latest-period
            // note labelled a 2016 outturn "IMF WEO estimate/projection".
            if (at.note) results[i].note = at.note;
            else delete results[i].note;
          }
        }
        // Say why the comparison sits where it does when a source runs later.
        // Otherwise an old default year reads as the latest data available.
        const later = okResults
          .map(({ i, r }) => {
            const outturns = r.observations.filter((o) => o.value != null && !/projection/i.test(o.note ?? ""));
            return { source: r.stored_copy ? `StatCite's copy of ${results[i].source}` : results[i].source, last: outturns.length ? outturns[outturns.length - 1].period : undefined };
          })
          .filter((x) => x.last && x.last > comparePeriod!);
        if (later.length) {
          const latestYear = later.map((x) => x.last!).sort().at(-1)!.slice(0, 4);
          notes.push(
            `Compared at ${comparePeriod}, the latest period ${anyCopy ? "every answer and stored copy here holds" : "every responding source publishes"}. ` +
              later.map((x) => `${x.source} ${x.source.startsWith("StatCite's copy") ? "runs" : "publishes"} to ${x.last}`).join(", ") +
              `. Pass period=${latestYear} to compare a later year across the sources that have it.`,
          );
        }
      } else {
        notes.push(
          anyCopy
            ? "The sources here share no common period with values, so per-source latest values are shown and no numeric comparison is made. At least one is a stored copy, and the source may since have published more."
            : "The responding sources share no common period with published values, so per-source latest values are shown and no numeric comparison is made. This reflects the sources' own published ranges, not a truncated lookup.",
        );
      }
    }
  }

  const comparable = results.filter((r) => r.ok && r.period === comparePeriod && typeof r.value === "number");
  let comparison: CompareSourcesResult["comparison"];
  if (comparePeriod && comparable.length >= 2) {
    const vals = comparable.map((r) => r.value as number);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const mid = (Math.abs(min) + Math.abs(max)) / 2;
    comparison = {
      period: comparePeriod,
      n_sources: comparable.length,
      min,
      max,
      spread_abs: max - min,
      spread_pct: mid > 1e-9 ? Math.round(((max - min) / mid) * 10000) / 100 : null,
    };
  } else {
    // "Only one" when the true count is ZERO is not a rounding error in the
    // prose: an agent reads it as evidence that a figure was at least
    // partially corroborated, when in fact nothing was returned at all.
    const responded = results.filter((r) => r.ok).length;
    if (responded === 1) {
      notes.push(
        results.length === 1
          ? "StatCite has one source for this indicator and economy, so there is nothing to compare it with."
          : anyCopy
          ? "The only figure here is a stored copy, and no other source returned one, so no cross-source comparison is possible right now. The per-source error fields say why."
          : "Only one source responded, so no cross-source comparison is possible right now. The per-source error fields say why.",
      );
    } else if (responded === 0) {
      notes.push("No source returned a value for this indicator and country, so nothing here is corroborated. The per-source error fields say why.");
    }
  }

  // Two rows can both be the WEO, read through the IMF and through DBnomics.
  // They are one source, and when the editions differ the gap is a revision.
  const weo = settled.flatMap((s, i) => {
    const edition = s.status === "fulfilled" ? servedWeoEdition(s.value) : undefined;
    return edition ? [{ source: results[i].source, edition }] : [];
  });
  if (weo.length > 1) {
    const editions = new Set(weo.map((w) => w.edition));
    notes.push(
      `${weo.map((w) => `${w.source} is WEO ${w.edition}`).join(", ")}. Both are the IMF's World Economic Outlook, so ` +
        (editions.size > 1 ? "a gap between them is the IMF's own revision and neither confirms the other." : "their agreement is not a second confirmation."),
    );
  }
  // What each source says about its own figure: a fiscal-year basis, a group
  // definition, a projection boundary.
  settled.forEach((s, i) => {
    if (s.status !== "fulfilled") return;
    // The fiscal-year sentence gives the latest year in the window as its
    // example. The figure in this row is another year's, so name that one.
    const basis = imfYearBasisNote(s.value.series_id, s.value.country, results[i].period);
    for (const n of s.value.notes) if (!n.startsWith(HELD_BACK)) notes.push(`${results[i].source}: ${basis && n.startsWith("The IMF files ") ? basis : n}`);
  });

  // ECCU members: the Eastern Caribbean Central Bank publishes its own debt
  // and inflation series. For Anguilla and Montserrat they are the only
  // figures that exist, and for the other members they are what a local
  // reader will have seen. Shown with their definition, never in the spread.
  const related = CARIBSTAT_ENABLED ? eccbRelated(def.key, country.iso3) : undefined;
  if (related) {
    const extra = await Promise.allSettled(related.series.map((s) => getSeries(ctx, s.id, { limit: 60 })));
    extra.forEach((x, k) => {
      const s = related.series[k];
      if (x.status === "rejected") {
        const msg = x.reason instanceof Error ? x.reason.message : String(x.reason);
        results.push({ source: s.label, ok: false, error: msg, excluded_from_comparison: true });
        return;
      }
      const valued = x.value.observations.filter((o) => o.value != null);
      const atCompared = comparePeriod ? valued.find((o) => o.period === comparePeriod) : undefined;
      const pick = atCompared ?? valued[valued.length - 1];
      // When the compared year is missing from the ECCB series, show its latest
      // year and say so, rather than letting it read as the comparator for a
      // year it does not cover.
      const offPeriod = comparePeriod && pick && !atCompared
        ? ` The ECCB does not publish ${comparePeriod} in this series, so its latest year, ${pick.period}, is shown.`
        : "";
      results.push({
        source: s.label,
        ok: true,
        period: pick?.period,
        value: pick ? pick.value : null,
        unit: x.value.unit,
        citation: x.value.citation,
        note: related.definition + offPeriod,
        excluded_from_comparison: true,
      });
    });
    notes.push(
      "Rows marked excluded_from_comparison come from the Eastern Caribbean Central Bank on its own definition. They are shown for context and are not part of the comparison spread.",
    );
  }

  return { indicator: def.key, label: def.label, country: { iso3: country.iso3, name: country.name }, period: comparePeriod, results, comparison, notes };
}
