// Lab tools: WEO edition records (revision_records), the forecast errors of
// those editions against an outturn (forecast_track_record), and the cited
// definitions they rest on (method_rules). Served only on /lab/mcp and
// /all/mcp, never on /mcp, whose tool list stays exactly as it was. Both data
// tools read through readWeoEditions, so they make the same upstream requests.
//
// Three rules hold everywhere in this file:
//  1. Every value carries its own citation naming the edition, the series id
//     and the retrieval date. A value without one is never emitted.
//  2. An edition StatCite cannot reach is listed as missing, with the reason.
//     It is never filled from a neighbouring edition, never interpolated.
//  3. Coverage is checked before any upstream call, and the check fails
//     closed: an input it cannot place as a covered single economy is refused.
//
// Values are read live through the cached upstream layer, never from a stored
// archive. One DBnomics request carries every DBnomics-served edition, and one
// request per IMF dated vintage carries the rest, so a call costs
// 1 + (number of IMF vintage flows) upstream requests.
//
// Size. Each citation names its own edition's series and source URL, never
// the shared multi-series request URL. What is the same for every value from
// one source (publisher, licence, terms, attribution format, how to rebuild
// the API call) is printed once in the result's sources block, keyed by the
// source field every record already carries. Measured on 2026-11-28 for USA
// gdp_growth 2007: 330,888 bytes of MCP response before the DBnomics
// metadata=false request, 147,180 after it, with a 72,256-byte payload sent
// twice (text and structuredContent). The IMF licence alone, repeated in 36
// citations, was 26,280 bytes of each copy.

import type { Ctx } from "./types.ts";
import { ToolError, today } from "./types.ts";
import { resolveCountry, suggestCountries, type Country } from "./countries.ts";
import { getIndicatorDef } from "./indicators.ts";
import { asOfCapableIndicators, wbIsPrimarySource, dbnomicsCodeForEdition, olderSubjectCodeDetail, IMF_VINTAGE_FLOWS, imfVintageLabel, weoCountryCode } from "./series.ts";
import { retrievedVia } from "./citations.ts";
import { stripControls } from "./text.ts";
import { SOURCES } from "./sources.ts";
import { expectedWeoEdition } from "./weo-calendar.ts";
import { fetchDbnomicsMulti, type DbnMultiItem } from "../adapters/dbnomics.ts";
import { fetchSdmxSeries } from "../adapters/sdmx.ts";
import { hostStateOf, isTransientUpstreamError, NoSeriesForKeyError } from "./upstream.ts";

// --- Coverage ---

/** The one message every coverage refusal uses. */
export const LAB_NOT_COVERED_MESSAGE =
  "The lab tools cover the single economies in StatCite's country table. Regional and income aggregates, and codes StatCite cannot verify, are not covered.";

function refuseCoverage(): never {
  throw new ToolError(LAB_NOT_COVERED_MESSAGE, { not_covered: true }, "invalid_request");
}

/**
 * Resolve a country for a lab tool, failing closed. Refused: every aggregate,
 * because the lab maps single economies only, and any code the country table
 * does not know (an unverified pass-through could be anything).
 */
export function labCountry(input: string): Country {
  const c = resolveCountry(input);
  if (!c) {
    const suggestions = suggestCountries(input);
    throw new ToolError(
      `Could not resolve country '${input}'. Use an ISO3 code (e.g. USA, JAM, DEU) or a standard English name.` +
        (suggestions.length ? ` Did you mean: ${suggestions.join(", ")}?` : ""),
      { input, suggestions },
      "unknown_country",
    );
  }
  if (c.unverified || c.aggregate) refuseCoverage();
  return c;
}

// --- Editions ---

/** The first dated WEO edition StatCite can reach (DBnomics, verified
 * 2026-11-28: WEO:2008-04 is its oldest WEO dataset). */
export const FIRST_REACHABLE_EDITION = "2008-04";

/** Every April and October edition from `first` to `last` inclusive. The
 * calendar, not an archive listing: an edition the archive lacks still
 * appears, so its absence is shown rather than skipped. */
export function weoEditionsBetween(first: string, last: string): string[] {
  const out: string[] = [];
  let [y, m] = first.split("-").map(Number);
  const [ly, lm] = last.split("-").map(Number);
  while (y < ly || (y === ly && m <= lm)) {
    out.push(`${y}-${m === 4 ? "04" : "10"}`);
    if (m === 4) m = 10;
    else {
      m = 4;
      y += 1;
    }
  }
  return out;
}

export type MissingReason = "not_in_archive" | "subject_code_not_mapped" | "no_value_for_year" | "not_retrievable" | "upstream_unavailable";

const EDITION_MONTHS: Record<string, string> = { "04": "April", "10": "October" };

/** The edition in words, "April 2025 edition", so a citation names its
 * edition even where the upstream dataset name is generic (DBnomics names
 * WEO:2022-04 to WEO:2025-04 "World Economic Outlook by countries"). */
export function editionInWords(edition: string): string {
  const [y, m] = edition.split("-");
  return `${EDITION_MONTHS[m] ?? m} ${y} edition`;
}

// --- Sources block ---

/** The source a record was read from, which is also the key of its block in
 * the result's sources. Every record carries it, a missing one included, so
 * every value traces to its licence through the record that holds it. */
export type LabSourceKey = "imf_dated_vintage" | "dbnomics_dated_edition";

/** What every value from one source shares, printed once per result. */
export interface LabSource {
  publisher: string;
  delivered_by: string;
  license: string;
  terms_url: string;
  /** The attribution shape the publisher's terms require. */
  attribution_format: string;
  /** How a citation's own fields fill attribution_format. */
  attribution_fill: string;
  /** How a citation's source_url gives the API call that produced the value. */
  api_url_rule: string;
}

/** A lab citation: the fields that differ from value to value. The licence
 * and attribution format are in the record's source block. No
 * export_formats, no per-value licence or attribution, and no API URL, which
 * the block's api_url_rule rebuilds from source_url. */
export interface LabCitation {
  dataset: string;
  series_id: string;
  source_url: string;
  retrieved_at: string;
  citation_text: string;
}

/** Licence, terms and attribution format come from the licence ledger, so
 * the block cannot drift from /v1/sources. */
function ledgerEntry(id: string): { license: string; terms_url: string; attribution_required: string } {
  const s = (SOURCES as ReadonlyArray<{ id: string; license: string; terms_url: string; attribution_required: string }>).find((x) => x.id === id);
  if (!s) throw new Error(`the licence ledger has no entry '${id}'`);
  return s;
}

const ATTRIBUTION_FILL = "Fill <database name> with the citation's dataset and <link to the dataset> with its source_url.";

/** How each source's API call is rebuilt from a citation's source_url, the
 * rule each block's api_url_rule states in words. The IMF rule is checked on
 * every value at build time, against the URL the adapter actually called.
 * The DBnomics rule is checked in the tests against dbnomicsSeriesApiUrl,
 * because that URL is never requested and computing it per value cost time. */
export const API_URL_FROM_SOURCE_URL: Record<LabSourceKey, (sourceUrl: string) => string> = {
  dbnomics_dated_edition: (u) => u.replace(/^https:\/\/db\.nomics\.world\//, "https://api.db.nomics.world/v22/series/") + "?observations=1",
  imf_dated_vintage: (u) => `${u}&attributes=all`,
};

export const LAB_SOURCES: Readonly<Record<LabSourceKey, LabSource>> = {
  dbnomics_dated_edition: {
    publisher: "International Monetary Fund",
    delivered_by: "DBnomics (https://db.nomics.world)",
    license: ledgerEntry("imf_weo").license,
    terms_url: ledgerEntry("imf_weo").terms_url,
    attribution_format: ledgerEntry("imf_weo").attribution_required,
    attribution_fill: ATTRIBUTION_FILL,
    api_url_rule: "Replace https://db.nomics.world/ at the start of source_url with https://api.db.nomics.world/v22/series/ and append ?observations=1.",
  },
  imf_dated_vintage: {
    publisher: "International Monetary Fund",
    delivered_by: "IMF dated vintage dataflows (https://api.imf.org, SDMX 3.0)",
    license: ledgerEntry("imf_sdmx_vintage").license,
    terms_url: ledgerEntry("imf_sdmx_vintage").terms_url,
    attribution_format: ledgerEntry("imf_sdmx_vintage").attribution_required,
    attribution_fill: ATTRIBUTION_FILL,
    api_url_rule: "Append &attributes=all to source_url.",
  },
};

// The two builders below write, field for field, what dbnomicsCitation and
// imfVintageCitation write for the same fields (lab-mcp.test.ts holds them
// equal on every value). They are built here because the core builders also
// render the BibTeX and APA strings the lab drops, which was the largest cost
// in the handler that this file controls. Free text passes stripControls, as
// it does in the core builders.

/** A DBnomics-delivered value's citation. Fails closed on any provider other
 * than the IMF, because the block's licence is the IMF's. */
function dbnomicsLabCitation(
  date: string,
  o: { providerCode: string; providerName: string; datasetCode: string; datasetName: string; seriesCode: string; seriesName: string },
): LabCitation {
  if (o.providerCode !== "IMF" || o.providerName !== LAB_SOURCES.dbnomics_dated_edition.publisher) {
    throw new Error(`revision_records: a DBnomics series from '${o.providerCode}' is not covered by the IMF licence in its source block`);
  }
  const sourceUrl = `https://db.nomics.world/${o.providerCode}/${encodeURIComponent(o.datasetCode)}/${encodeURIComponent(o.seriesCode)}`;
  return {
    dataset: stripControls(o.datasetName),
    series_id: `${o.providerCode}/${o.datasetCode}/${o.seriesCode}`,
    source_url: sourceUrl,
    retrieved_at: date,
    citation_text: stripControls(`${o.providerName}, ${o.datasetName}, series ${o.seriesCode} (${o.seriesName}). ${retrievedVia(date, "DBnomics")} ${sourceUrl}`),
  };
}

/** An IMF dated vintage value's citation. Fails closed if the block's
 * api_url_rule does not rebuild the URL the adapter actually called. */
function imfVintageLabCitation(date: string, o: { flow: string; key: string; seriesName: string; apiUrl: string }): LabCitation {
  const { flowId, label } = imfVintageLabel(o.flow);
  const sourceUrl = `https://api.imf.org/external/sdmx/3.0/data/dataflow/${o.flow}/${o.key}?format=sdmx-json`;
  if (API_URL_FROM_SOURCE_URL.imf_dated_vintage(sourceUrl) !== o.apiUrl) {
    throw new Error(`revision_records: the imf_dated_vintage api_url_rule does not rebuild ${o.apiUrl}`);
  }
  return {
    dataset: stripControls(label),
    series_id: `imf/${flowId}/${o.key}`,
    source_url: sourceUrl,
    retrieved_at: date,
    citation_text: stripControls(`${LAB_SOURCES.imf_dated_vintage.publisher}, ${label}, series ${o.key} (${o.seriesName}). ${retrievedVia(date)} ${sourceUrl}`),
  };
}

export interface EditionRecord {
  edition: string;
  status: "value" | "missing";
  /** The value exactly as that edition published it. null when missing. */
  value: number | null;
  source: LabSourceKey;
  /** Present with every value, and only with a value. */
  citation?: LabCitation;
  period_status?: "actual" | "estimate_or_projection" | "unclassified";
  period_status_basis?: "imf_latest_actual_annual_data" | "edition_year_heuristic";
  base_year?: string;
  latest_actual_annual_data?: string;
  /** Set when this edition and the nearest earlier edition in the record both
   * state BASE_YEAR. */
  base_year_compared_with?: string;
  base_year_changed?: boolean;
  missing_reason?: MissingReason;
  missing_detail?: string;
}

export interface RevisionRecordsResult {
  indicator: string;
  label: string;
  unit: string;
  country: { iso3: string; name: string };
  year: string;
  editions_listed: number;
  editions_with_value: number;
  editions_missing: number;
  /** One block per source key a record names, carrying its licence. */
  sources: Partial<Record<LabSourceKey, LabSource>>;
  records: EditionRecord[];
  notes: string[];
}

function valueAt(obs: Array<{ period: string; value: number | null }>, year: string): number | null {
  const o = obs.find((x) => x.period === year);
  return o && typeof o.value === "number" && Number.isFinite(o.value) ? o.value : null;
}

function heuristicStatus(edition: string, year: string): EditionRecord["period_status"] {
  return Number(year) >= Number(edition.slice(0, 4)) ? "estimate_or_projection" : "unclassified";
}

/** DBnomics's dataset name with the edition in words. Names up to WEO:2021-10
 * read "WEO by countries (2008-04 release)", so that edition's own
 * "(2008-04 release)" gives way to the words rather than stating the edition
 * twice. A parenthetical naming any other edition is left as it is. */
export function datasetWithEditionInWords(datasetName: string, edition: string): string {
  const own = ` (${edition} release)`;
  const base = datasetName.endsWith(own) ? datasetName.slice(0, -own.length) : datasetName;
  return `${base}, ${editionInWords(edition)}`;
}

/** missing_detail for the newest calendar edition when DBnomics does not
 * hold it. It says what StatCite knows: the edition is the current one on the
 * calendar, StatCite has no dated vintage for it, and DBnomics has not loaded
 * it. It says nothing about whether the IMF has published it. "Has not loaded
 * it" is said only when DBnomics reports the whole dataset unloadable, and
 * then DBnomics's own message is left out, because it says the same thing. */
export function newestEditionDetail(edition: string, dbnomicsError: string | undefined, reported: string): string {
  const head = `${edition} (${editionInWords(edition)}) is the current edition on the April and October calendar. StatCite has no dated vintage for it yet`;
  return dbnomicsError && /could not load dataset/i.test(dbnomicsError)
    ? `${head}, and DBnomics has not loaded it.`
    : `${head}. ${reported}`;
}

function parseYear(input: string, now: Date): string {
  const y = input.trim();
  const max = now.getUTCFullYear() + 6;
  if (!/^\d{4}$/.test(y) || Number(y) < 1980 || Number(y) > max) {
    throw new ToolError(`'year' must be a four-digit year from 1980 to ${max}, got '${input}'.`, { year: input }, "invalid_parameter");
  }
  return y;
}

/** A registry indicator with a dated WEO definition, as the lab tools use it. */
type LabIndicator = NonNullable<ReturnType<typeof getIndicatorDef>> & { dbnomics: [string, string, string] };

/** The indicator for a lab tool, refused unless it has dated WEO editions. */
function labIndicator(tool: string, indicatorInput: string): LabIndicator {
  const capable = asOfCapableIndicators();
  const def = getIndicatorDef(indicatorInput);
  if (!def || !def.dbnomics || !capable.includes(def.key)) {
    throw new ToolError(
      `${tool} covers only the indicators with dated WEO editions: ${capable.join(", ")}. Got '${indicatorInput}'.`,
      { indicator: indicatorInput, accepted: capable },
      def ? "invalid_parameter" : "unknown_indicator",
    );
  }
  return def as LabIndicator;
}

/** Where the current WEO edition is served. Only two of the six indicators are
 * WEO first in get_indicator, so one sentence for all of them sent agents to a
 * World Bank or Fiscal Monitor figure. */
export function currentEditionNote(def: LabIndicator): string {
  const [code, dataset] = def.datamapper ?? [];
  if (dataset === "FM") {
    return "get_indicator on /mcp serves the IMF Fiscal Monitor for this indicator, a different IMF database, so its figure can differ from the WEO editions listed here.";
  }
  if (wbIsPrimarySource(def) && code) {
    return `The current edition is served by get_series on /mcp with series_id 'imf/${code}' and the country. get_indicator answers with the World Bank first.`;
  }
  return "The current edition is also served live by get_indicator on /mcp.";
}

/** What one edition's upstream read gave: its series, or why it has none.
 * The series holds every year that edition publishes, so one read serves
 * every target year. Nothing here depends on the year asked for. */
interface EditionRead {
  edition: string;
  source: LabSourceKey;
  /** Set when the edition gave no usable series at all. */
  missing?: { reason: MissingReason; detail: string };
  observations?: Array<{ period: string; value: number | null }>;
  /** IMF dated vintages only: the dimension-group attributes. */
  attrs?: Record<string, string>;
  /** The no_value_for_year detail, for a year the series does not carry. */
  noValueDetail: (year: string) => string;
  /** The edition's citation, built once on first use. */
  citation: () => LabCitation;
}

/** Every reachable WEO edition of one indicator and country, read once. */
interface WeoEditionReads {
  newest: string;
  editions: string[];
  reads: Map<string, EditionRead>;
}

function once<T>(build: () => T): () => T {
  let v: T | undefined;
  return () => (v ??= build());
}

/**
 * Read every WEO edition from FIRST_REACHABLE_EDITION to the newest calendar
 * edition: one DBnomics multi-series request for the DBnomics editions and one
 * request per IMF dated vintage. Shared by revision_records and
 * forecast_track_record, so both cost the same upstream requests and describe
 * a missing edition the same way.
 */
async function readWeoEditions(ctx: Ctx, def: LabIndicator, country: Country, now: Date): Promise<WeoEditionReads> {
  const newest = expectedWeoEdition(now);
  const editions = weoEditionsBetween(FIRST_REACHABLE_EDITION, newest);
  const [, datasetTemplate, codeTemplate] = def.dbnomics;
  const imfCode = codeTemplate.split(".")[1];
  const dbnEditions = editions.filter((e) => !IMF_VINTAGE_FLOWS[e]);
  const imfEditions = editions.filter((e) => IMF_VINTAGE_FLOWS[e]);
  const dbnIds = dbnEditions.map((e) => ({
    edition: e,
    datasetCode: datasetTemplate.replace(/:latest$/, `:${e}`),
    seriesCode: dbnomicsCodeForEdition(codeTemplate, e).replace("{ISO3}", weoCountryCode(country.iso3, "dbnomics")),
  }));

  const dbnCall = dbnIds.length
    ? fetchDbnomicsMulti("IMF", dbnIds.map(({ datasetCode, seriesCode }) => ({ datasetCode, seriesCode })), {
        hostState: hostStateOf(ctx),
        // The metadata=false body carries no provider block, so the name is
        // given here. It is the name DBnomics's own provider record gives.
        providerName: "International Monetary Fund",
      }).then(
        (r) => ({ ok: true as const, ...r }),
        (e: unknown) => ({ ok: false as const, error: e }),
      )
    : Promise.resolve({ ok: true as const, items: [] as DbnMultiItem[], apiUrl: "" });
  const key = `${weoCountryCode(country.iso3, "imf_vintage")}.${imfCode}.A`;
  const imfCalls = imfEditions.map((e) =>
    fetchSdmxSeries("IMF", IMF_VINTAGE_FLOWS[e], key, { now, attributes: true, countIn: hostStateOf(ctx) }).then(
      (s) => ({ edition: e, ok: true as const, s }),
      (err: unknown) => ({ edition: e, ok: false as const, error: err }),
    ),
  );
  const [dbn, ...imf] = await Promise.all([dbnCall, ...imfCalls]);

  const reads = new Map<string, EditionRead>();
  const seriesName = `${def.label}, ${country.name}`;
  const date = today(ctx);

  dbnIds.forEach((id, i) => {
    const base = {
      edition: id.edition,
      source: "dbnomics_dated_edition" as const,
      noValueDetail: (year: string) => `${id.datasetCode} carries ${id.seriesCode} but publishes no value for ${year}.`,
    };
    const never = () => {
      throw new Error(`no citation for the missing edition ${id.edition}`);
    };
    if (!dbn.ok) {
      reads.set(id.edition, {
        ...base,
        citation: never,
        missing: {
          reason: isTransientUpstreamError(dbn.error) ? "upstream_unavailable" : "not_retrievable",
          detail: "The DBnomics request for the dated editions failed.",
        },
      });
      return;
    }
    const item = dbn.items[i];
    if (!item?.series) {
      // A pre-2010 edition that files the figure under an older subject code
      // is not an absence, so it is not reported as one.
      const older = olderSubjectCodeDetail(codeTemplate, id.edition);
      if (older) {
        reads.set(id.edition, { ...base, citation: never, missing: { reason: "subject_code_not_mapped", detail: older } });
        return;
      }
      const reported = item?.error
        ? `DBnomics reported for ${id.datasetCode}: ${item.error}`
        : `DBnomics holds no series ${id.seriesCode} in ${id.datasetCode}.`;
      reads.set(id.edition, {
        ...base,
        citation: never,
        missing: { reason: "not_in_archive", detail: id.edition === newest ? newestEditionDetail(id.edition, item?.error, reported) : reported },
      });
      return;
    }
    const series = item.series;
    reads.set(id.edition, {
      ...base,
      observations: series.observations,
      // This edition's own single-series URL, never the shared request URL,
      // and the edition in words beside DBnomics's dataset name.
      citation: once(() =>
        dbnomicsLabCitation(date, {
          providerName: series.providerName,
          providerCode: series.providerCode,
          datasetCode: series.datasetCode,
          datasetName: datasetWithEditionInWords(series.datasetName, id.edition),
          seriesCode: series.seriesCode,
          // StatCite's own name for the series, as the IMF vintage citations
          // use. DBnomics's subject descriptor ran to 90 characters and the
          // series code beside it already identifies the series exactly.
          seriesName,
        }),
      ),
    });
  });

  for (const r of imf) {
    const base = {
      edition: r.edition,
      source: "imf_dated_vintage" as const,
      noValueDetail: (year: string) => `The IMF dated vintage ${IMF_VINTAGE_FLOWS[r.edition]} publishes no value for ${year}.`,
    };
    if (!r.ok) {
      reads.set(r.edition, {
        ...base,
        citation: () => {
          throw new Error(`no citation for the missing edition ${r.edition}`);
        },
        // An answer with no series means the same here as on the DBnomics
        // leg: that edition's archive holds nothing under the key asked for.
        missing: r.error instanceof NoSeriesForKeyError
          ? { reason: "not_in_archive", detail: `The IMF dated vintage ${IMF_VINTAGE_FLOWS[r.edition]} answered and holds no series ${key}.` }
          : {
              reason: isTransientUpstreamError(r.error) ? "upstream_unavailable" : "not_retrievable",
              detail: `The IMF dated vintage ${IMF_VINTAGE_FLOWS[r.edition]} returned no usable series for ${key}.`,
            },
      });
      continue;
    }
    const s = r.s;
    reads.set(r.edition, {
      ...base,
      observations: s.observations,
      attrs: s.groupAttributes ?? {},
      citation: once(() => imfVintageLabCitation(date, { flow: IMF_VINTAGE_FLOWS[r.edition], key, seriesName, apiUrl: s.apiUrl })),
    });
  }

  return { newest, editions, reads };
}

/** One edition's record for one year, exactly as revision_records lists it. */
function editionRecord(read: EditionRead, year: string): EditionRecord {
  const base = { edition: read.edition, source: read.source };
  if (read.missing || !read.observations) {
    return {
      ...base,
      status: "missing",
      value: null,
      missing_reason: read.missing?.reason ?? "not_retrievable",
      missing_detail: read.missing?.detail ?? `${read.edition} gave no series.`,
    };
  }
  const v = valueAt(read.observations, year);
  if (read.source === "dbnomics_dated_edition") {
    if (v === null) {
      return { ...base, status: "missing", value: null, missing_reason: "no_value_for_year", missing_detail: read.noValueDetail(year) };
    }
    return {
      ...base,
      status: "value",
      value: v,
      citation: read.citation(),
      period_status: heuristicStatus(read.edition, year),
      period_status_basis: "edition_year_heuristic",
    };
  }
  const attrs = read.attrs ?? {};
  if (v === null) {
    return {
      ...base,
      status: "missing",
      value: null,
      missing_reason: "no_value_for_year",
      missing_detail: read.noValueDetail(year),
      ...(attrs.BASE_YEAR ? { base_year: attrs.BASE_YEAR } : {}),
      ...(attrs.LATEST_ACTUAL_ANNUAL_DATA ? { latest_actual_annual_data: attrs.LATEST_ACTUAL_ANNUAL_DATA } : {}),
    };
  }
  const la = attrs.LATEST_ACTUAL_ANNUAL_DATA;
  const laYear = la && /^\d{4}$/.test(la) ? Number(la) : undefined;
  return {
    ...base,
    status: "value",
    value: v,
    citation: read.citation(),
    ...(laYear !== undefined
      ? { period_status: Number(year) <= laYear ? ("actual" as const) : ("estimate_or_projection" as const), period_status_basis: "imf_latest_actual_annual_data" as const }
      : { period_status: heuristicStatus(read.edition, year), period_status_basis: "edition_year_heuristic" as const }),
    ...(attrs.BASE_YEAR ? { base_year: attrs.BASE_YEAR } : {}),
    ...(la ? { latest_actual_annual_data: la } : {}),
  };
}

export async function revisionRecords(ctx: Ctx, indicatorInput: string, countryInput: string, yearInput: string): Promise<RevisionRecordsResult> {
  // Coverage first, before anything else can reach an upstream.
  const country = labCountry(countryInput);
  const def = labIndicator("revision_records", indicatorInput);
  const now = ctx.now ? ctx.now() : new Date();
  const year = parseYear(yearInput, now);

  const { newest, editions, reads } = await readWeoEditions(ctx, def, country, now);

  // The listing, in edition order, with base-year comparisons between
  // editions that both state one. A comparison is a fact about two published
  // attributes, never a judgement about the values.
  const records = editions.map((e) => editionRecord(reads.get(e)!, year));
  let lastBase: { edition: string; base: string } | undefined;
  for (const rec of records) {
    if (!rec.base_year) continue;
    if (lastBase) {
      rec.base_year_compared_with = lastBase.edition;
      rec.base_year_changed = rec.base_year !== lastBase.base;
    }
    lastBase = { edition: rec.edition, base: rec.base_year };
  }

  // The sources block: one entry per source a record names.
  const sources: Partial<Record<LabSourceKey, LabSource>> = {};
  for (const rec of records) sources[rec.source] ??= { ...LAB_SOURCES[rec.source] };

  // A value never travels without its citation, and no record without a
  // licence: its source must name a block in this result that carries one.
  // This is the last line, so a future edit that drops either cannot ship a
  // bare number or an unlicensed one.
  for (const rec of records) {
    if (rec.status === "value" && (!rec.citation || rec.value === null)) {
      throw new Error(`revision_records built a value for ${rec.edition} without a citation`);
    }
    if (!sources[rec.source]?.license) {
      throw new Error(`revision_records built a record for ${rec.edition} whose source names no licensed source block`);
    }
    if (rec.status === "missing" && (rec.value !== null || rec.citation)) {
      throw new Error(`revision_records filled the missing edition ${rec.edition}`);
    }
  }

  const withValue = records.filter((r) => r.status === "value").length;
  if (withValue === 0 && records.some((r) => r.missing_reason === "upstream_unavailable")) {
    throw new ToolError(
      `No WEO edition that answered gave a value of '${def.key}' for ${country.name}, and at least one could not be read because its source failed. Retry shortly.`,
      { indicator: def.key, country: country.iso3, year },
      "upstream_unavailable",
    );
  }

  return {
    indicator: def.key,
    label: def.label,
    unit: def.unit,
    country: { iso3: country.iso3, name: country.name },
    year,
    editions_listed: records.length,
    editions_with_value: withValue,
    editions_missing: records.length - withValue,
    sources,
    records,
    notes: [
      `One record per April and October WEO edition from ${FIRST_REACHABLE_EDITION} to ${newest}. Each value is as that edition published it, with its own citation. Missing editions are listed with the reason and are never filled from another edition.`,
      "The record lists published values and carries no score. method_rules defines edition, first release, the actual or projection boundary and the base-year flag used here.",
      `${currentEditionNote(def)} An edition with no dated vintage StatCite can reach is listed as missing here.`,
      "Each record's source names its block in sources, which states the licence, terms and attribution format once for every value from that source. Citations carry no export_formats.",
    ],
  };
}

// --- Forecast track record ---

/** The four WEO forecasts of a target year y, oldest first: April and October
 * of y - 1 (next-year forecasts), then April and October of y (current-year
 * forecasts). */
export const HORIZONS = [
  { id: "april_year_before", yearOffset: -1, month: "04", forecast: "next-year forecast", text: "the April edition of the year before the target year" },
  { id: "october_year_before", yearOffset: -1, month: "10", forecast: "next-year forecast", text: "the October edition of the year before the target year" },
  { id: "april_same_year", yearOffset: 0, month: "04", forecast: "current-year forecast", text: "the April edition of the target year" },
  { id: "october_same_year", yearOffset: 0, month: "10", forecast: "current-year forecast", text: "the October edition of the target year" },
] as const;
export type HorizonId = (typeof HORIZONS)[number]["id"];

export const OUTTURN_MODES = ["first_autumn", "latest"] as const;
export type OutturnMode = (typeof OUTTURN_MODES)[number];

/** The first target year any reachable edition forecasts: the April 2008
 * edition's current-year forecast of 2008. */
export const FIRST_TARGET_YEAR = Number(FIRST_REACHABLE_EDITION.slice(0, 4));

/** The last target year whose first-autumn outturn edition (October of y + 1)
 * is on the April and October calendar at `newest`. */
export function lastTargetYear(newest: string): number {
  const [y, m] = newest.split("-").map(Number);
  return m === 10 ? y - 1 : y - 2;
}

/** One published value, or its absence, as the track record shows it. The
 * edition names the key of the result's editions map, which holds its
 * citation, and the source names the result's sources block. */
export interface TrackValue {
  /** null only for a "latest" outturn no edition supplies. */
  edition: string | null;
  source: LabSourceKey;
  status: "value" | "missing";
  value: number | null;
  missing_reason?: MissingReason;
  missing_detail?: string;
  base_year?: string;
}

export interface TrackForecast extends TrackValue {
  /** Forecast minus outturn, present when both are values. */
  error?: number;
}

export interface TrackOutturn extends TrackValue {
  period_status?: EditionRecord["period_status"];
  period_status_basis?: EditionRecord["period_status_basis"];
  latest_actual_annual_data?: string;
  /** latest mode: editions newer than any value found that could not be
   * read. The outturn is then missing, never taken from an older edition. */
  editions_not_read?: string[];
  /** latest mode, when no edition gives a value: each candidate edition's
   * missing reason, newest first. */
  candidate_reasons?: Array<{ edition: string; missing_reason: MissingReason }>;
}

/** A candidate edition that could not be read, as distinct from one that
 * was read and holds no value. */
function couldNotRead(rec: EditionRecord): boolean {
  return rec.missing_reason === "upstream_unavailable" || rec.missing_reason === "not_retrievable";
}

/** The reason an outturn carries when newer editions could not be read:
 * upstream_unavailable if any failure was transient, so a retry may help,
 * otherwise not_retrievable. */
function unreadReason(unread: EditionRecord[]): MissingReason {
  return unread.some((r) => r.missing_reason === "upstream_unavailable") ? "upstream_unavailable" : "not_retrievable";
}

export interface TrackYear {
  year: string;
  outturn: TrackOutturn;
  forecasts: Record<HorizonId, TrackForecast>;
}

export interface HorizonSummary {
  horizon: HorizonId;
  /** Years with both a forecast and an outturn. */
  n: number;
  /** Mean of forecast minus outturn. Positive means forecasts were too high. */
  mean_error: number | null;
  mean_absolute_error: number | null;
  root_mean_squared_error: number | null;
  /** Years whose forecast was above the outturn. */
  over_predicted: number;
  /** Included years whose outturn edition marks the target year as an
   * estimate or projection against its LATEST_ACTUAL_ANNUAL_DATA. They stay
   * in the statistics. DBnomics-read outturns state no such attribute, so
   * only IMF dated-vintage outturns can be counted here. */
  outturn_estimate_or_projection: number;
  years_used: string[];
  excluded: Array<{ year: string; forecast_missing_reason?: MissingReason; outturn_missing_reason?: MissingReason }>;
  note?: string;
}

export interface ForecastTrackRecordResult {
  indicator: string;
  label: string;
  unit: string;
  error_unit: string;
  country: { iso3: string; name: string };
  outturn: OutturnMode;
  from_year: string | null;
  to_year: string | null;
  range: "requested" | "default";
  horizons: Array<{ id: HorizonId; edition: string; forecast: string }>;
  sources: Partial<Record<LabSourceKey, LabSource>>;
  /** One citation per edition that supplies a value shown in years. */
  editions: Record<string, LabCitation>;
  years: TrackYear[];
  summary: HorizonSummary[];
  notes: string[];
}

/** Decimal places a number carries in its shortest round-trip form,
 * exponent forms included ("1.5e-7" carries 8). */
export function decimalsOf(x: number): number {
  const m = /^-?\d+(?:\.(\d+))?(?:e([+-]\d+))?$/i.exec(String(x));
  if (!m) return 0;
  return Math.max(0, (m[1]?.length ?? 0) - (m[2] ? Number(m[2]) : 0));
}

/** Past this many decimals the scaled-integer arithmetic below could lose
 * exactness, so plain floating point is used instead. */
const MAX_EXACT_DECIMALS = 12;

/** a - b, exact to the decimals the two values carry, up to
 * MAX_EXACT_DECIMALS. Past that it is plain floating-point subtraction. Plain
 * subtraction gives 2.3 - 2.45 = -0.15000000000000036, which the data does
 * not say. No rounding beyond the data's own decimals, and no toFixed. */
export function exactDifference(a: number, b: number): number {
  const d = Math.max(decimalsOf(a), decimalsOf(b));
  if (d > MAX_EXACT_DECIMALS) return a - b;
  const scale = 10 ** d;
  return (Math.round(a * scale) - Math.round(b * scale)) / scale;
}

/** n, bias, mean absolute error and root mean squared error of a set of
 * errors, carried unrounded. Up to MAX_EXACT_DECIMALS the sums run over
 * scaled integers. While a sum stays below 2^53 it is exact, and the
 * rounding is in the final division and square root. A sum of scaled
 * squares can pass 2^53 (large errors with many decimals), and then it
 * rounds too. Past MAX_EXACT_DECIMALS plain floating point is used. */
export function errorStatistics(errors: number[]): { n: number; mean_error: number | null; mean_absolute_error: number | null; root_mean_squared_error: number | null; over_predicted: number } {
  const n = errors.length;
  const over = errors.filter((e) => e > 0).length;
  if (n === 0) return { n, mean_error: null, mean_absolute_error: null, root_mean_squared_error: null, over_predicted: over };
  const d = Math.max(...errors.map(decimalsOf));
  if (d > MAX_EXACT_DECIMALS) {
    const sum = errors.reduce((s, e) => s + e, 0);
    const abs = errors.reduce((s, e) => s + Math.abs(e), 0);
    const sq = errors.reduce((s, e) => s + e * e, 0);
    return { n, mean_error: sum / n, mean_absolute_error: abs / n, root_mean_squared_error: Math.sqrt(sq / n), over_predicted: over };
  }
  const scale = 10 ** d;
  const ints = errors.map((e) => Math.round(e * scale));
  const sum = ints.reduce((s, k) => s + k, 0);
  const abs = ints.reduce((s, k) => s + Math.abs(k), 0);
  const sq = ints.reduce((s, k) => s + k * k, 0);
  return {
    n,
    mean_error: sum / (n * scale),
    mean_absolute_error: abs / (n * scale),
    root_mean_squared_error: Math.sqrt(sq / (n * scale * scale)),
    over_predicted: over,
  };
}

/** The sample size under which a horizon's summary carries a note. */
export const SMALL_SAMPLE = 5;

function parseTargetYear(name: string, input: string, first: number, last: number): number {
  const y = input.trim();
  if (!/^\d{4}$/.test(y)) {
    throw new ToolError(`'${name}' must be a four-digit year, got '${input}'.`, { [name]: input }, "invalid_parameter");
  }
  const n = Number(y);
  if (n < first || n > last) {
    throw new ToolError(
      `'${name}' must be from ${first} to ${last}, the target years the reachable WEO editions cover. ${first} is the first year the April ${first} edition forecasts. ${last} is the last year whose first-autumn outturn edition, October ${last + 1}, is on the April and October calendar. Got '${input}'.`,
      { [name]: input, first_year: first, last_year: last },
      "invalid_parameter",
    );
  }
  return n;
}

function trackValue(rec: EditionRecord): TrackValue {
  return {
    edition: rec.edition,
    source: rec.source,
    status: rec.status,
    value: rec.value,
    ...(rec.missing_reason ? { missing_reason: rec.missing_reason } : {}),
    ...(rec.missing_detail ? { missing_detail: rec.missing_detail } : {}),
    ...(rec.base_year ? { base_year: rec.base_year } : {}),
  };
}

/** An edition outside the reachable calendar, before 2008-04. */
function unreachableEdition(edition: string): EditionRecord {
  return {
    edition,
    source: "dbnomics_dated_edition",
    status: "missing",
    value: null,
    missing_reason: "not_in_archive",
    missing_detail: `${edition} is before ${FIRST_REACHABLE_EDITION}, the oldest dated WEO edition StatCite can reach.`,
  };
}

export async function forecastTrackRecord(
  ctx: Ctx,
  indicatorInput: string,
  countryInput: string,
  fromInput: string,
  toInput: string,
  outturnInput: string,
): Promise<ForecastTrackRecordResult> {
  // Coverage first, then every parameter, all before any upstream call.
  const country = labCountry(countryInput);
  const def = labIndicator("forecast_track_record", indicatorInput);
  const mode = (outturnInput.trim() || "first_autumn") as OutturnMode;
  if (!OUTTURN_MODES.includes(mode)) {
    throw new ToolError(
      `'outturn' must be one of ${OUTTURN_MODES.join(", ")}, got '${outturnInput}'.`,
      { outturn: outturnInput, accepted: OUTTURN_MODES },
      "invalid_parameter",
    );
  }
  const now = ctx.now ? ctx.now() : new Date();
  const newestOnCalendar = expectedWeoEdition(now);
  const last = lastTargetYear(newestOnCalendar);
  const fromGiven = fromInput.trim() !== "";
  const toGiven = toInput.trim() !== "";
  const from = fromGiven ? parseTargetYear("from_year", fromInput, FIRST_TARGET_YEAR, last) : FIRST_TARGET_YEAR;
  const to = toGiven ? parseTargetYear("to_year", toInput, FIRST_TARGET_YEAR, last) : last;
  if (from > to) {
    throw new ToolError(`'from_year' (${from}) must not be after 'to_year' (${to}).`, { from_year: fromInput, to_year: toInput }, "invalid_parameter");
  }

  const { newest, editions, reads } = await readWeoEditions(ctx, def, country, now);
  const recordAt = (edition: string, year: string): EditionRecord => {
    const read = reads.get(edition);
    return read ? editionRecord(read, year) : unreachableEdition(edition);
  };

  type Outturn = Omit<EditionRecord, "edition"> & Pick<TrackOutturn, "edition" | "editions_not_read" | "candidate_reasons">;
  /** latest mode: the newer IMF vintages that answered with no series, by year. */
  const emptyVintages = new Map<string, string[]>();
  const outturnFor = (y: number): Outturn => {
    const year = String(y);
    const firstAutumn = `${y + 1}-10`;
    if (mode === "first_autumn") return recordAt(firstAutumn, year);
    // latest: the newest edition from the first-autumn one onward that
    // publishes a value for y. Never an edition before October of y + 1, so
    // the outturn is never an edition's forecast of its own year. An edition
    // newer than the value found that could not be read may hold a newer
    // value, so the outturn is then missing, never an older edition's value.
    const candidates = editions.filter((e) => e >= firstAutumn);
    const checked: EditionRecord[] = [];
    for (let i = candidates.length - 1; i >= 0; i--) {
      const rec = recordAt(candidates[i], year);
      if (rec.status === "value") {
        const unread = checked.filter(couldNotRead);
        if (unread.length === 0) {
          // An IMF vintage that answers with no series does not block an
          // older edition, but a wrong key looks the same, so it is disclosed.
          const empty = checked.filter((r) => r.source === "imf_dated_vintage" && r.missing_reason === "not_in_archive");
          if (empty.length) emptyVintages.set(year, empty.map((r) => r.edition));
          return rec;
        }
        return {
          edition: null,
          source: unread[0].source,
          status: "missing",
          value: null,
          missing_reason: unreadReason(unread),
          missing_detail: `${unread.map((r) => r.edition).join(", ")} could not be read, and ${unread.length === 1 ? "it is" : "they are"} newer than ${rec.edition}, the newest edition that gave a value for ${year}. The latest outturn is unknown until ${unread.length === 1 ? "it can" : "they can"} be read, so no older edition stands in.`,
          editions_not_read: unread.map((r) => r.edition),
        };
      }
      checked.push(rec);
    }
    // No candidate gives a value: report each one's own reason, newest first.
    const unread = checked.filter(couldNotRead);
    const newestReason = checked[0]?.missing_reason ?? "not_in_archive";
    return {
      edition: null,
      source: checked[0]?.source ?? "dbnomics_dated_edition",
      status: "missing",
      value: null,
      missing_reason: unread.length ? unreadReason(unread) : newestReason,
      missing_detail: `No edition from ${firstAutumn} to ${newest} gave a value for ${year}. candidate_reasons gives each edition's reason, newest first.`,
      ...(unread.length ? { editions_not_read: unread.map((r) => r.edition) } : {}),
      candidate_reasons: checked.map((r) => ({ edition: r.edition, missing_reason: r.missing_reason! })),
    };
  };

  const allYears: TrackYear[] = [];
  for (let y = from; y <= to; y++) {
    const year = String(y);
    const o = outturnFor(y);
    const outturn: TrackOutturn = {
      ...trackValue({ ...o, edition: o.edition ?? "" }),
      edition: o.edition,
      ...(o.status === "value" && o.period_status ? { period_status: o.period_status, period_status_basis: o.period_status_basis } : {}),
      ...(o.latest_actual_annual_data ? { latest_actual_annual_data: o.latest_actual_annual_data } : {}),
      ...(o.editions_not_read ? { editions_not_read: o.editions_not_read } : {}),
      ...(o.candidate_reasons ? { candidate_reasons: o.candidate_reasons } : {}),
    };
    const forecasts = {} as Record<HorizonId, TrackForecast>;
    for (const h of HORIZONS) {
      const f: TrackForecast = trackValue(recordAt(`${y + h.yearOffset}-${h.month}`, year));
      if (f.status === "value" && outturn.status === "value") f.error = exactDifference(f.value!, outturn.value!);
      forecasts[h.id] = f;
    }
    allYears.push({ year, outturn, forecasts });
  }

  // The default range runs from the first to the last year that has the
  // chosen outturn and at least one forecast. Years between them that lack
  // either stay listed, with their reasons, and are never skipped.
  const qualifies = (t: TrackYear) => t.outturn.status === "value" && HORIZONS.some((h) => t.forecasts[h.id].status === "value");
  let years = allYears;
  if (!fromGiven || !toGiven) {
    const firstQ = allYears.findIndex(qualifies);
    let lastQ = -1;
    for (let i = allYears.length - 1; i >= 0; i--) if (qualifies(allYears[i])) { lastQ = i; break; }
    if (firstQ === -1) years = [];
    else years = allYears.slice(fromGiven ? 0 : firstQ, toGiven ? allYears.length : lastQ + 1);
  }

  const anyValue = years.some((t) => t.outturn.status === "value" || HORIZONS.some((h) => t.forecasts[h.id].status === "value"));
  const upstreamDown = allYears.some((t) => t.outturn.missing_reason === "upstream_unavailable" || HORIZONS.some((h) => t.forecasts[h.id].missing_reason === "upstream_unavailable"));
  // Whether any edition read holds the series at all, whatever the range kept.
  const anyObservation = [...reads.values()].some((r) => (r.observations ?? []).some((o) => o.value !== null));
  if (!anyValue && upstreamDown) {
    throw new ToolError(
      anyObservation
        ? `No year in the range has both an outturn and a forecast of '${def.key}' for ${country.name}. At least one WEO edition could not be read because its source failed, so a retry may fill the gap. Retry shortly.`
        : `No WEO edition that answered gave a value of '${def.key}' for ${country.name}, and at least one could not be read because its source failed. Retry shortly.`,
      { indicator: def.key, country: country.iso3 },
      "upstream_unavailable",
    );
  }

  // Summary per horizon over the years with both values.
  const summary: HorizonSummary[] = HORIZONS.map((h) => {
    const used: string[] = [];
    const errors: number[] = [];
    const excluded: HorizonSummary["excluded"] = [];
    let outturnEstimate = 0;
    for (const t of years) {
      const f = t.forecasts[h.id];
      if (f.error !== undefined) {
        used.push(t.year);
        errors.push(f.error);
        if (t.outturn.period_status === "estimate_or_projection" && t.outturn.period_status_basis === "imf_latest_actual_annual_data") outturnEstimate++;
        continue;
      }
      excluded.push({
        year: t.year,
        ...(f.status === "missing" ? { forecast_missing_reason: f.missing_reason } : {}),
        ...(t.outturn.status === "missing" ? { outturn_missing_reason: t.outturn.missing_reason } : {}),
      });
    }
    const stats = errorStatistics(errors);
    return {
      horizon: h.id,
      ...stats,
      outturn_estimate_or_projection: outturnEstimate,
      years_used: used,
      excluded,
      ...(stats.n < SMALL_SAMPLE
        ? { note: `Only ${stats.n} ${stats.n === 1 ? "year has" : "years have"} both a forecast and an outturn at this horizon. The sample is small.` }
        : {}),
    };
  });

  // Citations: one per edition that supplies a shown value, and every value
  // names an edition in that map.
  const editionsUsed: Record<string, LabCitation> = {};
  const sources: Partial<Record<LabSourceKey, LabSource>> = {};
  const shown: TrackValue[] = years.flatMap((t) => [t.outturn, ...HORIZONS.map((h) => t.forecasts[h.id])]);
  for (const v of shown) {
    sources[v.source] ??= { ...LAB_SOURCES[v.source] };
    if (v.status !== "value") continue;
    editionsUsed[v.edition!] ??= reads.get(v.edition!)!.citation();
  }

  // The last line. A value never travels without a cited edition, no entry
  // without a licensed source block, no missing entry carries a value, and
  // the editions map holds nothing that no value uses.
  const cited = new Set<string>();
  for (const v of shown) {
    if (v.status === "value") {
      if (v.value === null || !v.edition || !editionsUsed[v.edition]) {
        throw new Error(`forecast_track_record built a value for ${v.edition} without a cited edition`);
      }
      cited.add(v.edition);
    } else if (v.value !== null) {
      throw new Error(`forecast_track_record filled the missing edition ${v.edition}`);
    }
    if (!sources[v.source]?.license) {
      throw new Error(`forecast_track_record built an entry for ${v.edition} whose source names no licensed source block`);
    }
  }
  for (const e of Object.keys(editionsUsed)) {
    if (!cited.has(e)) throw new Error(`forecast_track_record cites ${e}, which supplies no value shown`);
  }

  const errorUnit = def.kind === "percent" ? "percentage points" : def.unit;
  const range: ForecastTrackRecordResult["range"] = fromGiven && toGiven ? "requested" : "default";
  const skipped = [...new Set(years.flatMap((t) => emptyVintages.get(t.year) ?? []))].sort();
  const noValueNotes = anyObservation
    ? years.length
      ? []
      : ["No year in the range has both the chosen outturn and a forecast, so no years are listed. Give both from_year and to_year to see each year's forecasts and missing reasons."]
    : [
        `No WEO edition StatCite reads gave a value of '${def.key}' for ${country.name}${years.length ? "" : ", so no years are listed"}. ${
          [...reads.values()].some((r) => r.missing?.reason === "not_retrievable" || r.missing?.reason === "upstream_unavailable") ? "At least one edition could not be read." : "The World Economic Outlook may not cover it."
        } revision_records lists each edition's own reason.`,
      ];
  const notes = [
    `For each target year y: the forecasts of y in four WEO editions (April and October of y - 1, April and October of y) and the outturn for y. ${
      mode === "first_autumn"
        ? "The outturn is the value for y in the October edition of y + 1."
        : "The outturn is the value for y in the newest edition StatCite reads, from October of y + 1 onward, that publishes one. If an edition newer than that one could not be read, the outturn is missing as upstream_unavailable or not_retrievable and editions_not_read lists the editions, because an older edition never stands in."
    } Each value is as its edition published it. Each names its edition, whose citation is in editions, and its source, whose licence is in sources.`,
    `Each error is forecast minus outturn, in ${errorUnit}${def.kind === "percent" ? ", because the indicator is a percentage" : ""}. A positive error means the forecast was above the outturn. Errors are exact to the decimals the two published values carry, up to ${MAX_EXACT_DECIMALS} decimals. Past ${MAX_EXACT_DECIMALS} decimals plain floating-point arithmetic is used. Summary statistics are not rounded.`,
    `The summary for each horizon covers the years with both a forecast and an outturn. It gives n, the mean error (positive means forecasts were too high on average), the mean absolute error, the root mean squared error and the number of years over-predicted. Years without both are listed in excluded with the missing reason. A horizon with fewer than ${SMALL_SAMPLE} years carries a note that the sample is small.`,
    "outturn_estimate_or_projection counts the included years whose outturn edition marks the target year as an estimate or projection against its LATEST_ACTUAL_ANNUAL_DATA. Those years stay in the statistics. Outturns read through DBnomics state no such attribute and are unclassified, so the count can only see outturns from IMF dated vintages.",
    ...(years.some((t) => t.outturn.editions_not_read)
      ? [((k, transient) => `${k} ${k === 1 ? "outturn is" : "outturns are"} missing because a newer edition could not be read.${transient ? " Retry shortly." : " The failure was not a transient one, so a retry may not help."}`)(years.filter((t) => t.outturn.editions_not_read).length, years.some((t) => t.outturn.editions_not_read && t.outturn.missing_reason === "upstream_unavailable"))]
      : []),
    ...noValueNotes,
    ...(skipped.length
      ? [`The IMF dated vintage${skipped.length === 1 ? "" : "s"} ${skipped.join(" and ")} answered with no series for ${country.name}, so an outturn here can come from an older edition. Each outturn names its edition.`]
      : []),
    range === "requested"
      ? "The years are the range requested. A year without an outturn or a forecast is listed and excluded from the summary."
      : "A bound not given defaults to the first or last target year that has the chosen outturn and at least one forecast. A year inside the range without both is listed and excluded from the summary.",
    "An edition StatCite cannot reach, or one that publishes no value for the year, is listed as missing with the reason, never filled from another edition. A pre-2010 fiscal edition that files the figure under an older subject code is missing as subject_code_not_mapped.",
    "The outturn is itself the value one edition published, which later editions may revise. Where the outturn edition states LATEST_ACTUAL_ANNUAL_DATA, period_status says whether the year is actual data in that edition.",
    ...(mode === "latest"
      ? [
          "The latest edition may state a newer base year than the editions that made the forecasts, so an error can include the effect of rebasing as well as forecast error. Where an edition states BASE_YEAR, the entry carries base_year. method_rules rule base_year_change explains the flag.",
        ]
      : []),
    "The result ranks nothing and runs no significance test. method_rules rule outturn defines the horizons, the outturn modes, the error sign and the summary statistics.",
  ];

  return {
    indicator: def.key,
    label: def.label,
    unit: def.unit,
    error_unit: errorUnit,
    country: { iso3: country.iso3, name: country.name },
    outturn: mode,
    from_year: years[0]?.year ?? null,
    to_year: years.at(-1)?.year ?? null,
    range,
    horizons: HORIZONS.map((h) => ({ id: h.id, edition: h.text, forecast: h.forecast })),
    sources,
    editions: editionsUsed,
    years,
    summary,
    notes,
  };
}

// --- Method rules (static, cited) ---

export interface MethodSource {
  publisher: string;
  title: string;
  url: string;
  read_on: string;
}

export interface MethodRule {
  id: string;
  title: string;
  basis: "imf_published" | "statcite_convention";
  text: string;
  citations: MethodSource[];
}

const READ_ON = "2026-11-28";

const SRC_IMF_WEO_DESCRIPTION: MethodSource = {
  publisher: "International Monetary Fund",
  title: "World Economic Outlook (WEO) 2026 April vintage, dataset-level FULL_DESCRIPTION attribute returned with a series request",
  url: "https://api.imf.org/external/sdmx/3.0/data/dataflow/IMF.RES/WEO_2026_APR_VINTAGE/1.0.0/USA.NGDP_RPCH.A?format=sdmx-json&attributes=all",
  read_on: READ_ON,
};
const SRC_IMF_VINTAGE_ATTRIBUTES: MethodSource = {
  publisher: "International Monetary Fund",
  title: "WEO dated vintage dataflow, dimension-group attributes LATEST_ACTUAL_ANNUAL_DATA and BASE_YEAR (COUNTRY x INDICATOR)",
  url: "https://api.imf.org/external/sdmx/3.0/data/dataflow/IMF.RES/WEO_2026_APR_VINTAGE/1.0.0/USA.NGDP_RPCH.A?format=sdmx-json&attributes=all",
  read_on: READ_ON,
};
const SRC_IMF_VINTAGE_LISTING: MethodSource = {
  publisher: "International Monetary Fund",
  title: "IMF.RES dataflow listing (WEO_2025_OCT_VINTAGE and WEO_2026_APR_VINTAGE)",
  url: "https://api.imf.org/external/sdmx/3.0/structure/dataflow/IMF.RES/*/+?format=sdmx-json",
  read_on: READ_ON,
};
const SRC_DBNOMICS_EDITIONS: MethodSource = {
  publisher: "DBnomics",
  title: "IMF datasets on DBnomics, dated WEO editions WEO:2008-04 to WEO:2025-04 (WEO:2011-10 not loadable)",
  url: "https://api.db.nomics.world/v22/datasets/IMF",
  read_on: READ_ON,
};

export const METHOD_RULES: readonly MethodRule[] = [
  {
    id: "edition",
    title: "What an edition is",
    basis: "imf_published",
    text:
      "An edition is one release of the IMF World Economic Outlook database. The IMF describes the WEO as released in April and in September or October each year. StatCite names editions by year and month on that calendar, 2019-04 or 2019-10. Interim WEO Updates (January and July) are not editions in these records. Older editions are read from the dated WEO datasets DBnomics holds, and the newest from the IMF's own dated vintage dataflows.",
    citations: [SRC_IMF_WEO_DESCRIPTION, SRC_IMF_VINTAGE_LISTING, SRC_DBNOMICS_EDITIONS],
  },
  {
    id: "actual_or_projection",
    title: "The actual or projection boundary",
    basis: "imf_published",
    text:
      "In its dated vintages the IMF states LATEST_ACTUAL_ANNUAL_DATA for each country and indicator: the last year for which that edition holds actual data. A later year in that edition is an IMF staff estimate or projection. Where an edition states it, revision_records classifies the requested year against it. Where it does not, as in the editions read through DBnomics, a year on or after the edition's own year is marked as an estimate or projection, and an earlier year is left unclassified, because some earlier years are also staff estimates.",
    citations: [SRC_IMF_VINTAGE_ATTRIBUTES],
  },
  {
    id: "first_release",
    title: "What first release means here",
    basis: "statcite_convention",
    text:
      "In these records the first release of a value is the earliest edition in which the requested year is at or before that edition's LATEST_ACTUAL_ANNUAL_DATA, so the edition publishes it as actual data. Earlier editions that carry the year hold it as an estimate or projection. Where the attribute is missing, the first release cannot be read from the record, and StatCite does not infer it.",
    citations: [SRC_IMF_VINTAGE_ATTRIBUTES],
  },
  {
    id: "base_year_change",
    title: "How a base-year change is flagged",
    basis: "statcite_convention",
    text:
      "BASE_YEAR is the base year the IMF states for the series in that edition. When an edition and the nearest earlier edition in the record both state it, the later record carries base_year_compared_with and base_year_changed. A change of base year can move a whole series, so part or all of a revision across that pair may come from the new base. Where an edition does not state a base year, no change is flagged or inferred.",
    citations: [SRC_IMF_VINTAGE_ATTRIBUTES],
  },
  {
    id: "missing_editions",
    title: "Missing editions",
    basis: "statcite_convention",
    text:
      "Every April and October edition in the covered range is listed, including those StatCite cannot reach. A missing edition carries a reason (not_in_archive, subject_code_not_mapped, no_value_for_year, not_retrievable or upstream_unavailable) and a null value. subject_code_not_mapped marks an edition before 2010-04 that files, or may file, the figure under an older subject code StatCite does not map. It says nothing about whether the edition holds the figure. A missing edition is never filled from a neighbouring edition or interpolated.",
    citations: [SRC_DBNOMICS_EDITIONS],
  },
  {
    id: "outturn",
    title: "Horizons, outturns and errors in the forecast track record",
    basis: "statcite_convention",
    text:
      "forecast_track_record compares four WEO forecasts of a target year y with an outturn for y. The four horizons are the April and October editions of y - 1, which forecast the next year, and the April and October editions of y, which forecast the current year. The outturn has two modes. first_autumn, the default, takes the value for y in the October edition of y + 1. latest takes the value for y in the newest edition StatCite reads, from October of y + 1 onward, that publishes one. If an edition newer than that one could not be read, the latest outturn is missing as upstream_unavailable or not_retrievable, with the unread editions listed, and no older edition stands in. When no candidate edition gives a value, each one's own missing reason is listed. The error is the forecast minus the outturn, in the indicator's units. For the six lab indicators these are percentage points. A positive error means the forecast was above the outturn. Each error is exact to the decimals the two published values carry, up to 12 decimals. Past 12 decimals plain floating-point arithmetic is used. For each horizon the summary covers only the years with both a forecast and an outturn. It gives n, the mean error, the mean absolute error, the root mean squared error and the number of years over-predicted, unrounded. Years without both are listed with the missing reason. A summary on fewer than five years carries a note that the sample is small. The outturn is one edition's published value, and later editions may revise it. The summary also counts the included years whose outturn edition marks the target year as an estimate or projection against its LATEST_ACTUAL_ANNUAL_DATA. Those years stay in the statistics. Outturns read through DBnomics state no such attribute and are unclassified, so this count can only see outturns from IMF dated vintages. In latest mode the outturn edition may state a newer base year than the forecast editions, so an error can include the effect of rebasing. These are StatCite's choices. StatCite has not matched them against a published evaluation of WEO forecasts. The citations below support the April and October edition calendar only, not this method.",
    citations: [SRC_IMF_WEO_DESCRIPTION, SRC_IMF_VINTAGE_LISTING, SRC_DBNOMICS_EDITIONS],
  },
];

export const METHOD_RULE_IDS = METHOD_RULES.map((r) => r.id);

export function methodRules(ruleId?: string): { rules: MethodRule[]; note: string } {
  const rules = ruleId ? METHOD_RULES.filter((r) => r.id === ruleId) : [...METHOD_RULES];
  if (ruleId && rules.length === 0) {
    throw new ToolError(`Unknown rule '${ruleId}'. Accepted: ${METHOD_RULE_IDS.join(", ")}.`, { rule: ruleId, accepted: METHOD_RULE_IDS }, "invalid_parameter");
  }
  return {
    rules: rules.map((r) => ({ ...r, citations: r.citations.map((c) => ({ ...c })) })),
    note: "Static text. basis 'imf_published' restates what the cited IMF source states. basis 'statcite_convention' is how these records apply it.",
  };
}
