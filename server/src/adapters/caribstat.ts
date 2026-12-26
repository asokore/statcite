// CaribStat adapter — regional central-bank series that no aggregator carries.
//
// ARCHITECTURE (caribstat SCOPING.md §3): scheduled ingestion lives in the
// separate caribstat repo, which publishes static JSON to a stable origin.
// This Worker treats that origin exactly as it treats api.worldbank.org — an
// upstream it fetches and edge-caches. Scraping and xlsx parsing cannot live
// in a zero-dependency 10ms Worker and should not; a broken scrape upstream
// must never be able to break statcite.com.
//
// LICENCE GATE. Ingestion is permitted because the operator obtained written
// permission from both source institutions (2026-08-10). SERVING was gated
// separately and deliberately: `caribstat` stayed absent from the served
// registry until each licence-ledger entry recorded the grant's scope verbatim
// (redistribution, derivative works, commercial use, required attribution)
// with a verification date, exactly as every other source in that ledger does.
// Both `eccb` and `cbb` entries record that grant as of 2026-08-14
// (server/src/core/sources.ts, license_verdict: "served"), and CARIBSTAT_ENABLED
// below has been true since the same date. This paragraph is deliberately kept
// past tense rather than deleted: the gate this section describes is a real
// constraint that will apply again to the next source, not a historical
// curiosity.
//
// WHY data_as_at MATTERS HERE MORE THAN ANYWHERE ELSE. The ECCB stamped every
// table with its own "Data as at" date, and the stamps genuinely differed per
// table and even per country (verified 2026-08-10: fiscal accounts 2026-07-28,
// public sector debt 2026-06-08, CPI varying by country). A citation that
// presented our retrieval time as the data's currency would be a lie by
// formatting, so both dates travel separately all the way into the citation.
//
// The ECCB stopped printing that stamp in late September 2026 (documents
// collected on 2026-09-20 still carry it, and it was gone live on 2026-09-30
// from the HTML, the rendered page and the CSV and Excel exports). Documents
// collected after the withdrawal omit data_as_at and data_as_at_raw entirely,
// and the ingest never borrows an earlier stamp or fills one with its own
// fetch time. For those, the citation says the bank makes no currency claim
// and names `retrieved_at` as the date StatCite collected the served copy,
// never the bank's (core/citations.ts, eccbStamplessNotice).

import { fetchJson } from "../core/upstream.ts";
import { byText, quoteInput, cleanLabel, httpsUrl } from "../core/text.ts";
import { ToolError, bankFutureNote } from "../core/types.ts";
import type { Observation } from "../core/types.ts";

/** Both providers served since 2026-08-14; each ledger entry in
 * server/src/core/sources.ts records the grant that permits it. CBB's
 * documents carry `published_at` rather than `data_as_at` and sit at a
 * different path shape (see caribstatUrl below), which the adapter has always
 * handled per-provider — there was never a second flag gating CBB separately,
 * only this one. A comment here previously said CBB needed "an adapter
 * change, not a flag" as if that change were still pending; the CBB branches
 * throughout this file (parseCaribstatId, caribstatUrl, CBB_TABLES) show the
 * change already landed, and server/test/caribstat.test.ts has asserted CBB
 * is served since 2026-08-14. Corrected 2026-08-15 after that staleness was
 * caught while investigating why a live CBB series still read the pre-fix
 * period labels — the code path was fine; only this comment was behind. */
export const CARIBSTAT_ENABLED = true;

/** Publishing origin for the ingested JSON. Overridable so the adapter can be
 * tested against a local corpus before any origin exists. */
export const CARIBSTAT_ORIGIN = "https://asokore.github.io/caribstat";

export interface CaribstatDoc {
  source: string;
  source_id: string;
  source_url: string;
  /** ECCB shape. CBB documents carry publication fields instead, below. */
  table_id?: string;
  table_title?: string;
  country: { iso3: string; name: string };
  /** Absent on CBB, where it is derived from the period format instead of
   * being asserted. A wrong frequency label is a quiet way to misdescribe a
   * series, so it is inferred from the data rather than defaulted. */
  frequency?: string;
  /** The BANK's own currency claim, ISO date. Absent on ECCB documents
   * collected after the bank withdrew its stamp in late September 2026. */
  data_as_at?: string;
  /** The bank's stamp exactly as printed, e.g. "08 June 2026". */
  data_as_at_raw?: string;
  /** CBB shape. It prints no currency stamp, so a document instead identifies
   * the publication it came from: these three fields make a figure checkable
   * against the exact workbook rather than against a date we invented. */
  publication_title?: string;
  published_at?: string;
  attachment_url?: string;
  category?: string;
  sheet?: string;
  /** OUR fetch time for the copy being served. Never presented as the data's
   * currency. It is not the collector's latest visit: the publish step
   * compares documents with retrieved_at stripped, so a run that changes only
   * this field is never published. On a stampless ECCB document it is stated
   * as StatCite's collection date, labelled as ours. */
  retrieved_at: string;
  periods: string[];
  periods_raw?: string[];
  /** Periods the bank shades as future data on its own table. */
  future_periods?: string[];
  series: Array<{ label: string; unit?: string; observations: Observation[] }>;
}

export interface CaribstatSeries {
  doc: CaribstatDoc;
  label: string;
  unit?: string;
  /** Set on a Barbados row whose unit the bank does not print. */
  unitNote?: string;
  observations: Observation[];
  apiUrl: string;
  /** Set when the id named no row and the table has several. The caller got
   * the first row, and `selector` is the '#...' suffix that reproduces it. */
  /** `repeated` is how many rows carry the served row's label, when several do. */
  defaultRow?: { selector: string; rows: string[]; repeated?: number };
  /** The canonical id without a row selector, built from the parsed parts. */
  canonicalBase: string;
  /** True when the id named a row. */
  rowSelected: boolean;
  /** The provider parsed from the id ("ECCB" or "CBB"), not from document
   * text. The citation reads it to tell a stampless ECCB table apart. */
  provider: string;
}

/** Row selectors are written by hand as often as they are URL-encoded, and
 * real labels contain '%' ("Inflation Rate %"). decodeURIComponent throws on a
 * bare '%', which surfaced as an internal error. Decode when the text is valid
 * percent-encoding, and otherwise take it literally. */
function decodeRow(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** Explicit series id: `caribstat/ECCB/{table}/{ISO3}.{freq}[#row label]`.
 * The optional row selector picks one line out of a multi-row table; without
 * it the caller gets the table's first row, which is the headline aggregate by
 * the banks' own ordering. */
export interface ParsedId {
  provider: string;
  table: string;
  iso3: string;
  freq: string;
  /** CBB only: the workbook sheet, which is that provider's varying axis. */
  sheet?: string;
  row?: string;
}

/**
 * One path segment of a CaribStat id: a table, category or sheet slug. Every
 * published slug fits (for example total-public-sector-debt, jul2001-eop-rw,
 * 1994-avg). Rejecting everything else, rather than normalising it, is what
 * stops '..', encoded dots, backslashes and '?' from walking the fetch URL to
 * another path on the mirror host, which was reproducible before 1.12.3.
 */
const ID_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
/** Longest accepted row selector. The longest real label is 129 characters. */
export const MAX_ROW_SELECTOR = 200;

function malformedId(id: string, why: string, example: string): ToolError {
  return new ToolError(`Malformed caribstat series id '${quoteInput(id, 120)}': ${why}. ${example} Add '#Row Label' (over HTTP, &row=<label>) to select one row.`, {
    series_id: quoteInput(id, 200),
  });
}

export function parseCaribstatId(id: string): ParsedId {
  const rest = id.replace(/^caribstat\//i, "");
  // Split on the FIRST '#', so a label that itself contains '#' survives.
  const hashAt = rest.indexOf("#");
  const pathPart = hashAt >= 0 ? rest.slice(0, hashAt) : rest;
  const rowPart = hashAt >= 0 ? rest.slice(hashAt + 1) : undefined;
  if (rowPart && rowPart.length > MAX_ROW_SELECTOR) {
    throw new ToolError(
      `The row selector in this caribstat id is ${rowPart.length} characters long. Row labels are at most ${MAX_ROW_SELECTOR} characters, so name the row as the table lists it.`,
      { series_id: quoteInput(id, 200) },
    );
  }
  const bits = pathPart.split("/");

  // CBB: `caribstat/CBB/{category}/{sheet}`. Every CBB series is Barbados, so
  // there is no country segment to carry and no frequency suffix: the axis
  // that varies is which workbook a figure was published in. Handled before
  // the ECCB parse rather than forced through it, because demanding an
  // `{ISO3}.{freq}` tail here would mean inventing both.
  if (bits[0]?.toLowerCase() === "cbb") {
    if (bits.length < 3) {
      throw new ToolError(
        `Malformed caribstat series id '${id}'. Central Bank of Barbados ids have the form 'caribstat/CBB/{category}/{sheet}', e.g. 'caribstat/CBB/balance-of-payments-reports/analytical-summary'. Add '#Row Label' (over HTTP, &row=<label>) to select one row.`,
        { series_id: id },
      );
    }
    const cbbSegments = bits.slice(1);
    if (!cbbSegments.every((seg) => ID_SEGMENT.test(seg))) {
      throw malformedId(id, "each part of the path must be a slug of letters, digits, '-' or '_'", "Example: 'caribstat/CBB/balance-of-payments-reports/analytical-summary'.");
    }
    return {
      provider: "CBB",
      table: bits.slice(1, -1).join("/"),
      sheet: bits[bits.length - 1],
      iso3: "BRB",
      freq: "a",
      ...(rowPart ? { row: decodeRow(rowPart) } : {}),
    };
  }

  if (bits.length < 3) {
    throw new ToolError(
      `Malformed caribstat series id '${id}'. Expected 'caribstat/{PROVIDER}/{table}/{ISO3}.{freq}', e.g. 'caribstat/ECCB/total-public-sector-debt/AIA.a'. Add '#Row Label' (over HTTP, &row=<label>) to select one row.`,
      { series_id: id },
    );
  }
  const provider = bits[0];
  if (provider.toLowerCase() !== "eccb") {
    throw malformedId(id, `unknown provider '${quoteInput(provider, 40)}'. The providers are ECCB and CBB`, "Example: 'caribstat/ECCB/total-public-sector-debt/AIA.a'.");
  }
  if (bits.length !== 3) {
    throw malformedId(id, "ECCB ids have exactly one table segment", "Example: 'caribstat/ECCB/total-public-sector-debt/AIA.a'.");
  }
  const last = bits[bits.length - 1];
  const table = bits[1];
  if (!ID_SEGMENT.test(table)) {
    throw malformedId(id, "the table must be a slug of letters, digits, '-' or '_'", "Example: 'caribstat/ECCB/total-public-sector-debt/AIA.a'.");
  }
  const dot = last.lastIndexOf(".");
  if (dot < 1) {
    throw new ToolError(
      `Malformed caribstat series id '${id}': the last segment must be '{ISO3}.{freq}' (frequency a, q or m), e.g. 'AIA.a'.`,
      { series_id: id },
    );
  }
  const iso3 = last.slice(0, dot).toUpperCase();
  const freq = last.slice(dot + 1).toLowerCase();
  if (!/^[A-Z]{3}$/.test(iso3)) {
    throw malformedId(id, "the country must be a three-letter ISO code", "Example: 'caribstat/ECCB/total-public-sector-debt/AIA.a'.");
  }
  if (!["a", "q", "m"].includes(freq)) {
    throw new ToolError(`Unsupported caribstat frequency '${freq}' in '${id}'. Use a (annual), q (quarterly) or m (monthly).`, {
      series_id: id,
    });
  }
  return { provider: provider.toUpperCase(), table, iso3, freq, row: rowPart?.trim() || undefined };
}

/**
 * Infer frequency from the period format. CBB does not state one, and guessing
 * "annual" would mislabel its monthly monetary survey. `2024` is annual,
 * `2024-Q1` quarterly, `2024-01` monthly.
 */
export function inferFrequency(periods: string[] | undefined): string {
  const p = (periods ?? []).find((x) => typeof x === "string");
  if (!p) return "a";
  if (/^\d{4}-Q[1-4]$/i.test(p)) return "q";
  if (/^\d{4}-\d{2}$/.test(p)) return "m";
  return "a";
}

/**
 * Cache epoch for the mirror.
 *
 * The mirror fetch is cached at Cloudflare's edge for six hours, and that URL
 * lives on asokore.github.io rather than in this zone, so it cannot be purged
 * through the zone API. That is fine for a monthly-updating corpus and NOT
 * fine when a document has been corrected: on 2026-08-15 a period-axis fix
 * went live on the mirror while StatCite kept serving the previous version,
 * with invented dates, for one series.
 *
 * Bumping this changes the cache key and the corrected data serves at once.
 * Bump it whenever published data is CORRECTED, not on ordinary refreshes,
 * which the six-hour TTL handles by itself.
 */
export const CARIBSTAT_CACHE_EPOCH = "2026-11-06a";

export function caribstatUrl(p: ParsedId, origin = CARIBSTAT_ORIGIN): string {
  // CBB is one geography and its axis is the PUBLICATION, not the country, so
  // its corpus is laid out per workbook sheet rather than per country and
  // frequency. Two providers, two shapes, one adapter.
  const v = `?v=${CARIBSTAT_CACHE_EPOCH}`;
  // Encoded per segment as defence in depth. parseCaribstatId already refuses
  // anything but slugs, so for a valid id this changes nothing.
  const enc = (path: string) => path.split("/").map(encodeURIComponent).join("/");
  if (p.provider.toLowerCase() === "cbb") {
    return `${origin}/data/cbb/${enc(p.table)}/${enc(p.sheet ?? "")}.json${v}`;
  }
  return `${origin}/data/${enc(p.provider.toLowerCase())}/${enc(p.table)}/${enc(p.freq)}/${enc(p.iso3)}.json${v}`;
}

/** The id that names exactly what was served, built from the parsed parts
 * rather than the caller's text, so series_id and the citation can never
 * carry a spelling that fetched something else. */
export function canonicalCaribstatBase(p: ParsedId): string {
  return p.provider === "CBB" ? `caribstat/CBB/${p.table}/${p.sheet}` : `caribstat/${p.provider}/${p.table}/${p.iso3}.${p.freq}`;
}

/**
 * Mark a row that shares its label with others, so the citation says WHICH one.
 *
 * Three rows all citing "Central Government Fiscal Accounts: Domestic" puts
 * the ambiguity straight back into the output the caller quotes, which is the
 * last place it can still do damage.
 */
function withOccurrence<T extends { label: string }>(row: T, n: number, total: number): T {
  return total > 1 || !row.label.trim() ? { ...row, label: `${row.label} [${n} of ${total}]` } : row;
}

/**
 * How a document names itself in an error. ECCB documents carry table_id. CBB
 * documents never do, because caribstat/tools/cbb/ingest.mjs writes category
 * and sheet instead, so every CBB row error read "No row 'x' in undefined/BRB"
 * and dropped `table` from details entirely, since JSON.stringify omits an
 * undefined value.
 *
 * `||` rather than `??` on purpose: an empty table_id has to fall through too,
 * and a document carrying neither category nor sheet must not produce a bare
 * "/BRB", which is the same defect with a different spelling.
 */
function docRef(d: CaribstatDoc): string {
  return d.table_id || [d.category, d.sheet].filter(Boolean).join("/") || d.source_id || "unknown table";
}

/** Labels shown in an error message. Trade in Services has 408 rows. REST and
 * MCP also carry the full list in the error's details. */
const ROW_LIST_LIMIT = 40;
function rowList(labels: string[], format: (l: string) => string = (l) => l, separator = " | "): string {
  const shown = labels.slice(0, ROW_LIST_LIMIT).map(format).join(separator);
  return labels.length > ROW_LIST_LIMIT ? `${shown}${separator}... and ${labels.length - ROW_LIST_LIMIT} more` : shown;
}

/** The last period a row has a value for, or "" when it has none. */
function lastValued(row: { observations: Observation[] }): string {
  return row.observations.reduce((last, o) => (o.value != null && o.period > last ? o.period : last), "");
}

/** "1974-12 to 2001-12", the span a row has values for. */
function rowSpan(row: { observations: Observation[] }): string {
  const first = row.observations.find((o) => o.value != null)?.period;
  return first ? `${first} to ${lastValued(row)}` : "no values";
}

/** Every row by the name that selects it. A repeated label carries its
 * position, since the bare label is refused, as does a row the source left
 * unlabelled ("[1]"), and its span where `spans` asks. */
export function rowNames(doc: CaribstatDoc, spans = false): string[] {
  const total = new Map<string, number>();
  for (const s of doc.series) total.set(s.label, (total.get(s.label) ?? 0) + 1);
  const seen = new Map<string, number>();
  return doc.series.map((s) => {
    if (total.get(s.label) === 1 && s.label.trim()) return s.label;
    const n = (seen.get(s.label) ?? 0) + 1;
    seen.set(s.label, n);
    return `${s.label}[${n}]${spans ? ` (${rowSpan(s)})` : ""}`;
  });
}

/** The row a table id with no selector serves: the first, unless that row is
 * discontinued and another under the same label carries on. The Barbados
 * inflation table opens with a base-year series ending in 2001 under the same
 * label as the current one, and the bare id served it. Two calendar years apart
 * is the test, because rows that share a label are often totals of different
 * sections (six TOTAL rows in one Barbados table), and one of those publishing
 * a month or two later must not change which series a bare id means. */
function defaultRowIndex(doc: CaribstatDoc): number {
  const endYear = (s: { observations: Observation[] }) => Number(lastValued(s).slice(0, 4));
  let best = 0;
  doc.series.forEach((s, i) => {
    if (s.label === doc.series[0].label && lastValued(s) > lastValued(doc.series[best])) best = i;
  });
  return endYear(doc.series[best]) - endYear(doc.series[0]) >= 2 ? best : 0;
}

/** Pick a row by label. Exact match first, then a case-insensitive prefix — a
 * prefix match must be UNIQUE, because silently picking the first of several
 * "Public Sector …" rows would serve a different series than the caller asked
 * for and look perfectly healthy doing it. */
export function selectRow(doc: CaribstatDoc, want?: string): { label: string; unit?: string; observations: Observation[] } {
  if (!doc.series?.length) {
    throw new ToolError(`caribstat document for ${docRef(doc)}/${doc.country.iso3} contains no series rows.`, {
      table: docRef(doc),
      country: doc.country.iso3,
      no_published_data: true,
    });
  }
  if (!want) {
    const i = defaultRowIndex(doc);
    const same = doc.series.filter((s) => s.label === doc.series[i].label);
    return withOccurrence(doc.series[i], same.indexOf(doc.series[i]) + 1, same.length);
  }

  // An occurrence selector, "Domestic[2]", picks the Nth row carrying a
  // repeated label. It exists because ECCB tables legitimately repeat a label
  // under different parent headings and we do not have the parent heading:
  // the ingest reads the rendered table, which carries the indentation
  // visually rather than structurally. Naming the row "Interest Payments:
  // Domestic" would be inventing a hierarchy we have not verified, so the
  // caller gets an exact, checkable position instead.
  // Accept both the compact selector "Domestic[2]" and the display form this
  // function returns, "Domestic [2 of 3]", so a label copied out of a previous
  // response can be pasted straight back in.
  // Parsed from the end rather than with a lazy leading group, whose
  // backtracking was quadratic on a long selector.
  // The row lists print a span after the position, "Domestic[2] (2001 to 2022)",
  // and that text pastes back too.
  const trimmed = want.trim().replace(/(\[\d+\]) \([^()]{1,40}\)$/, "$1");
  const occ = /\[(\d+)(?:\s+of\s+\d+)?\]$/i.exec(trimmed);
  const wantLabel = occ ? trimmed.slice(0, occ.index).trim() : want;
  // One Barbados table prints "Net acquisition of financial assets" and "Net
  // Acquisition of Financial Assets" in two sections. The exact spelling wins,
  // and a position counts within it, as the row lists do. A position past its
  // end is read across both spellings, which is how it was read before.
  const anyCase = doc.series.filter((s) => s.label.toLowerCase() === wantLabel.toLowerCase());
  const exact = anyCase.filter((s) => s.label === wantLabel);
  const matches = exact.length && (!occ || Number(occ[1]) <= exact.length) ? exact : anyCase;
  if (occ) {
    const n = Number(occ[1]);
    if (n >= 1 && n <= matches.length) return withOccurrence(matches[n - 1], n, matches.length);
    throw new ToolError(
      `Row '${wantLabel}' occurs ${matches.length} time(s) in ${docRef(doc)}/${doc.country.iso3}, so [${n}] is out of range.`,
      { table: docRef(doc), country: doc.country.iso3, occurrences: matches.length },
    );
  }
  // REPEATED EXACT LABELS. Taking the first was a real defect: the Anguilla
  // fiscal accounts carry "Domestic" three times, under Interest Payments,
  // under Financing and under Arrears, with completely different values, and
  // `#Domestic` silently served the first while hiding the other two. The
  // prefix branch below had guarded against exactly this and the exact branch
  // had not. Refusing is the only safe answer, and the message has to make
  // the alternatives selectable rather than merely naming the problem.
  if (matches.length > 1) {
    const first = (r: { observations: Observation[] }) =>
      r.observations.find((o) => o.value != null)?.value ?? "no values";
    throw new ToolError(
      `Row selector '${wantLabel}' matches ${matches.length} different rows in ${docRef(doc)}/${doc.country.iso3}, ` +
        `which the source repeats under different headings. They are distinct series: ` +
        matches.map((m, i) => `[${i + 1}] ${rowSpan(m)}, first value ${first(m)}`).join(", ") +
        `. Select one with '${wantLabel}[1]' … '${wantLabel}[${matches.length}]'.`,
      {
        table: docRef(doc),
        country: doc.country.iso3,
        ambiguous_label: wantLabel,
        occurrences: matches.length,
      },
    );
  }
  if (matches.length === 1) return matches[0];
  const prefixed = doc.series.filter((s) => s.label.toLowerCase().startsWith(want.toLowerCase()));
  if (prefixed.length === 1) return prefixed[0];
  if (prefixed.length > 1) {
    throw new ToolError(
      `Row selector '${want}' is ambiguous in ${docRef(doc)}/${doc.country.iso3}: it matches ${prefixed.length} rows (${rowList(
        prefixed.map((s) => s.label),
        (l) => `"${l}"`,
        ", ",
      )}). Use the exact label.`,
      { table: docRef(doc), country: doc.country.iso3, matches: prefixed.map((s) => s.label) },
    );
  }
  // A row can be named by the words inside its label: "Travel" for
  // "4. Travel: Exports: TOTAL". Never selected, because six rows carry that word.
  const near = doc.series.map((s) => s.label).filter((l) => l.toLowerCase().includes(want.toLowerCase()));
  throw new ToolError(
    near.length
      ? `No row '${want}' in ${docRef(doc)}/${doc.country.iso3}, but ${near.length} row(s) contain those words: ${rowList(near)}. Use the exact label.`
      : `No row '${want}' in ${docRef(doc)}/${doc.country.iso3}. Available rows: ${rowList(rowNames(doc, true))}`,
    { table: docRef(doc), country: doc.country.iso3, available_rows: rowNames(doc) },
  );
}

/** Fetch one CaribStat series. */
export async function fetchCaribstatSeries(id: string, opts: { origin?: string; ttlSeconds?: number; hostState?: Map<string, number> } = {}): Promise<CaribstatSeries> {
  const parsed = parseCaribstatId(id);
  const needsRow = !parsed.row && parsed.provider === "ECCB"
    ? CARIBSTAT_CATALOGUE.find((e) => e.provider === "ECCB" && e.table === parsed.table && e.rowRequired)
    : undefined;
  if (needsRow) {
    // The first row of this table is one direction and one partner. Serving it
    // to a bare id would judge an export claim against imports.
    throw new ToolError(
      `${needsRow.title} needs a row. ${needsRow.rowRequired} Add one to the id, e.g. '${canonicalCaribstatBase(parsed)}#${needsRow.sampleRow}'.`,
      { series_id: canonicalCaribstatBase(parsed), example_row: needsRow.sampleRow },
    );
  }
  const withheldBy = parsed.provider === "ECCB"
    ? CARIBSTAT_CATALOGUE.find((e) => e.provider === "ECCB" && e.table === parsed.table && e.withheld?.includes(parsed.iso3 ?? ""))
    : undefined;
  if (withheldBy) {
    throw new ToolError(
      `No CaribStat series '${canonicalCaribstatBase(parsed)}'. The ECCB publishes ${withheldBy.title} for ${withheldBy.geographies} of its nine geographies. For ${ECCB_GEOGRAPHIES[parsed.iso3 ?? ""] ?? parsed.iso3} its table shows no figures, so nothing is collected. Not covered: ${withheldBy.withheld!.join(", ")}.`,
      { series_id: canonicalCaribstatBase(parsed), no_published_data: true, not_covered: withheldBy.withheld },
    );
  }
  const apiUrl = caribstatUrl(parsed, opts.origin ?? CARIBSTAT_ORIGIN);
  // A 404 from the origin means THIS SERIES DOES NOT EXIST, not that the
  // upstream is broken. Letting it surface as a 502 "upstream data source
  // problem" (with a page of GitHub's 404 HTML attached) blames the origin for
  // the caller's request and tells them to retry something that can never
  // succeed. Not every table is collected at every frequency: CPI is annual
  // and quarterly only, so `consumer-price-index/GRD.m` is a real miss.
  let doc: CaribstatDoc;
  try {
    doc = (await fetchJson(apiUrl, {
    // Six hours: the banks publish monthly at best. A document carries the
    // bank's data_as_at where the bank printed one, and its retrieved_at
    // always, so a consumer can see which claim a date is.
      ttlSeconds: opts.ttlSeconds ?? 21600,
      timeoutMs: 8000,
      hostState: opts.hostState,
      validate: (d) => {
        const x = d as CaribstatDoc;
        return Boolean(x && typeof x === "object" && Array.isArray(x.series) && x.country?.iso3 && x.source);
      },
    })) as CaribstatDoc;
  } catch (e) {
    if (e instanceof Error && /HTTP 404/.test(e.message)) {
      const cbb = parsed.provider === "CBB" ? CARIBSTAT_CATALOGUE.filter((x) => x.provider === "CBB") : [];
      if (cbb.length) {
        const known = cbb.find((x) => x.table === parsed.table);
        throw new ToolError(
          `No CaribStat series '${canonicalCaribstatBase(parsed)}'. ` +
            (known
              ? `The Central Bank of Barbados table '${known.table}' has these sheets: ${known.sheets!.join(", ")}.`
              : `The Central Bank of Barbados tables are: ${cbb.map((x) => x.table).join(", ")}.`),
          { series_id: canonicalCaribstatBase(parsed), api_url: apiUrl, no_published_data: true, ...(known ? { available_sheets: known.sheets } : { available_tables: cbb.map((x) => x.table) }) },
        );
      }
      throw new ToolError(
        `No CaribStat series '${canonicalCaribstatBase(parsed)}'. That combination of table, country and frequency is not collected. Not every table exists at every frequency: consumer-price-index is annual and quarterly only, and public-sector-debt is annual only.`,
        { series_id: canonicalCaribstatBase(parsed), api_url: apiUrl, no_published_data: true },
      );
    }
    throw e;
  }

  doc = sanitiseDoc(doc);
  let want = parsed.row;
  if (parsed.provider === "CBB") {
    const named = nameCbbRows(doc, `${parsed.table}/${parsed.sheet}`);
    doc = named.doc;
    if (want) want = named.resolve(want);
  }
  const row = selectRow(doc, want);
  const unit = row.unit ?? (parsed.provider === "CBB" ? cbbUnit(`${parsed.table}/${parsed.sheet}`, row.label) : undefined);
  const future = new Set(Array.isArray(doc.future_periods) ? doc.future_periods : []);
  const observations = future.size
    ? row.observations.map((o) => (future.has(o.period) && o.value !== null ? { ...o, note: bankFutureNote(o.period) } : o))
    : row.observations;
  // No row named in a multi-row table. The first row is served, but the
  // caller must be told, because for debt-to-gdp the first row is central
  // government rather than the headline total, and for the Barbados RPI table
  // it is the Food index rather than inflation.
  let defaultRow: CaribstatSeries["defaultRow"];
  if (!parsed.row && doc.series.length > 1) {
    const i = defaultRowIndex(doc);
    const repeated = doc.series.filter((s) => s.label === doc.series[i].label).length;
    defaultRow = { selector: rowNames(doc)[i], rows: rowNames(doc, true), ...(i > 0 ? { repeated } : {}) };
  }
  return {
    doc,
    label: row.label,
    unit,
    ...(parsed.provider === "CBB" && !unit ? { unitNote: CBB_UNIT_NOTE } : {}),
    observations,
    apiUrl,
    canonicalBase: canonicalCaribstatBase(parsed),
    rowSelected: Boolean(parsed.row),
    provider: parsed.provider,
    ...(defaultRow ? { defaultRow } : {}),
  };
}

/** Provider homepages from the licence ledger, used when a document's own
 * source link is not https. A citation keeps a checkable link either way. */
export const PROVIDER_HOME: Record<string, string> = {
  eccb: "https://www.eccb-centralbank.org",
  cbb: "https://www.centralbank.org.bb",
};

/** One review or outlook from data/reviews.json. Holds no figures. */
export interface BankReview {
  bank: string;
  geography: string;
  kind: string;
  title: string;
  posted: string;
  /** The month the publication runs to, YYYY-MM. */
  covers_to: string;
  url: string;
}

/** A title and link reach text agents repeat, so each entry is checked here. */
function cleanReview(raw: unknown): BankReview[] {
  const r = (raw ?? {}) as Partial<Record<keyof BankReview, unknown>>;
  if (![r.bank, r.geography, r.kind, r.title, r.posted, r.covers_to, r.url].every((f) => typeof f === "string")) return [];
  const home = PROVIDER_HOME[(r.bank as string).toLowerCase()];
  const url = httpsUrl(r.url);
  // The notice quotes the title, so the title cannot close that quotation.
  const title = cleanLabel(r.title, 200).replace(/"/g, "'");
  const posted = r.posted as string;
  const covers = r.covers_to as string;
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const ok =
    home !== undefined && title.length > 0 && url?.startsWith(`${home}/`) &&
    /^[A-Z]{3}$/.test(r.geography as string) &&
    (r.kind === "review" || r.kind === "outlook") &&
    /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(posted) &&
    /^\d{4}-(0[1-9]|1[0-2])$/.test(covers) &&
    // A publication cannot run past the month it was posted, nor be posted in
    // the future. Checked here so one bad entry cannot flag every series.
    posted <= tomorrow &&
    covers <= posted.slice(0, 7);
  return ok ? [{ ...(r as BankReview), title, url: url as string }] : [];
}

// How long to stop asking after a failed read. Failures are not cached by
// fetchJson, and this runs on every CaribStat series, cached ones included.
const REVIEWS_BACKOFF_MS = 5 * 60 * 1000;
let reviewsBackoffUntil = 0;

/** Test hook. */
export function _clearReviewsBackoff(): void {
  reviewsBackoffUntil = 0;
}

/**
 * The reviews and outlooks the coverage watch last listed. Best effort: this
 * only feeds a notice, so a failure leaves the notice out and never fails the
 * series. One attempt, then a pause, so a dead file costs one short wait.
 */
export async function fetchBankReviews(opts: { origin?: string; countIn?: Map<string, number> } = {}): Promise<BankReview[]> {
  if (Date.now() < reviewsBackoffUntil) return [];
  try {
    const url = `${opts.origin ?? CARIBSTAT_ORIGIN}/data/reviews.json?v=${CARIBSTAT_CACHE_EPOCH}`;
    const doc = (await fetchJson(url, {
      ttlSeconds: 21600,
      timeoutMs: 2000,
      retry: false,
      countIn: opts.countIn,
      validate: (d) => Array.isArray((d as { reviews?: unknown } | null)?.reviews),
    })) as { reviews: unknown[] };
    return doc.reviews.flatMap(cleanReview);
  } catch (e) {
    reviewsBackoffUntil = Date.now() + REVIEWS_BACKOFF_MS;
    console.warn(`caribstat reviews unavailable, notices off for 5 minutes: ${e instanceof Error ? e.message : String(e)}`);
    return [];
  }
}

/** The month a CaribStat period ends: 2023, 2023-Q2 or 2023-06. */
function periodEnd(period: string): { month: string; annual: boolean } | undefined {
  const m = /^(\d{4})(?:-(\d{2})|-Q([1-4]))?$/.exec(period);
  if (!m) return undefined;
  if (m[3]) return { month: `${m[1]}-${String(Number(m[3]) * 3).padStart(2, "0")}`, annual: false };
  return { month: `${m[1]}-${m[2] ?? "12"}`, annual: !m[2] };
}

const monthCount = (ym: string) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7));

// A review reports the current economy. A table that stopped more than five
// years before it was discontinued, not overtaken: an October 1965 base index
// ending in 1980 cannot continue in a 2026 review. The slowest live tables this
// exists for ran about three years behind on 2026-11-03.
const REVIEW_REACH_MONTHS = 60;

/**
 * Tell the caller when the bank has posted a review or outlook running past
 * the end of this series. The figures in those PDFs are not served (see
 * docs/DECISION-pdf-review-figures-2026-11.md), so this says only that the
 * publication exists and may be newer, and makes no claim about any value.
 *
 * Compared on the month the publication runs to, not its posting date. A review
 * is posted weeks after its period closes, so a series current to that period
 * would otherwise be flagged. A last period that cannot be read gives no notice,
 * and nor does a table too old for a review to continue.
 */
export function reviewNotice(
  reviews: BankReview[],
  series: { provider: string; iso3: string; source: string; observations: Observation[] },
): string | undefined {
  let end: { month: string; annual: boolean } | undefined;
  let lastPeriod = "";
  for (const o of series.observations) {
    if (o.value === null) continue;
    const e = periodEnd(o.period);
    if (e === undefined) return undefined;
    if (end === undefined || e.month > end.month) {
      end = e;
      lastPeriod = o.period;
    }
  }
  if (end === undefined) return undefined;
  const { month, annual } = end;
  // A year's total stays current until a later whole year has closed, because
  // a review to June 2026 cannot extend an annual 2025 row.
  const answered = annual ? `${Number(month.slice(0, 4)) + 1}-11` : month;
  const newer = reviews
    .filter((r) => r.bank === series.provider && r.geography === series.iso3 && r.covers_to > answered)
    .filter((r) => monthCount(r.covers_to) - monthCount(month) <= REVIEW_REACH_MONTHS)
    .sort((a, b) => byText(b.kind, a.kind));
  if (newer.length === 0) return undefined;
  const named = newer.map((r) => `"${r.title}" (posted ${r.posted}, ${r.url})`).join(" and ");
  return `This series ends at ${lastPeriod}. ${series.source} has posted ${named}, which may hold newer figures. StatCite does not serve figures from ${newer.length > 1 ? "these publications" : "that publication"}.`;
}

/**
 * Third-party text from the mirror goes into citations that agents are told
 * to reproduce verbatim. Control characters and line breaks are removed and
 * lengths capped, and source links must be https or fall back to the
 * provider's homepage.
 */
function sanitiseDoc(doc: CaribstatDoc): CaribstatDoc {
  const home = PROVIDER_HOME[String(doc.source_id ?? "").toLowerCase()] ?? PROVIDER_HOME[doc.country?.iso3 === "BRB" ? "cbb" : "eccb"];
  return {
    ...doc,
    source: cleanLabel(doc.source, 120),
    source_url: httpsUrl(doc.source_url) ?? home,
    ...(doc.attachment_url !== undefined ? { attachment_url: httpsUrl(doc.attachment_url) } : {}),
    ...(doc.table_title !== undefined ? { table_title: cleanLabel(doc.table_title) } : {}),
    ...(doc.publication_title !== undefined ? { publication_title: cleanLabel(doc.publication_title) } : {}),
    ...(doc.sheet !== undefined ? { sheet: cleanLabel(doc.sheet, 120) } : {}),
    // The date stamps go into citation_text and notices too. An empty result
    // becomes undefined, so a stamp made only of control characters cannot
    // win the `data_as_at_raw ?? data_as_at` choice and hide the real date.
    ...(doc.data_as_at !== undefined ? { data_as_at: cleanLabel(doc.data_as_at, 60) || undefined } : {}),
    ...(doc.data_as_at_raw !== undefined ? { data_as_at_raw: cleanLabel(doc.data_as_at_raw, 60) || undefined } : {}),
    ...(doc.published_at !== undefined ? { published_at: cleanLabel(doc.published_at, 60) || undefined } : {}),
    // Our collection time reaches citation text on a stampless ECCB document,
    // so it is cleaned like the bank's dates. The citation then keeps only a
    // real calendar date from it (collectionDate in core/citations.ts).
    ...(doc.retrieved_at !== undefined ? { retrieved_at: cleanLabel(doc.retrieved_at, 60) } : {}),
    country: { ...doc.country, name: cleanLabel(doc.country?.name, 120) },
    series: doc.series.map((s) => ({ ...s, label: cleanLabel(s.label) })),
  };
}

/**
 * Barbados rows whose collected label is not what the bank's workbook prints.
 *
 * The workbooks print their headings over two or three rows, and the collected
 * file kept one of them. "Total" in table-i5d is the men alone, with the women
 * in a row that has no label, and "G3A" in g1 is imports. Each entry gives the
 * row's position, the label in the collected file and the label read from the
 * workbook, whose cells and sums were checked on 2026-12-26. Examples: men plus
 * women in table-i5d make the persons employed in table-i5, and exports less
 * imports in g1 make its balance of visible trade.
 *
 * A sheet is relabelled only when every entry matches, on its old or its new
 * label. So a file that is collected again with the right labels, or with rows
 * moved, is never given a wrong one. `misleading` marks the sheets whose old
 * labels name something else. If one of those stops matching, the rows still
 * carrying an old label are withheld.
 */
type CbbLabel = [index: number, collected: string, printed: string];
const split = (index: number, heading: string, first: string, second: string, collected = heading): CbbLabel[] => [
  [index, collected, `${heading}: ${first}`],
  [index + 1, "", `${heading}: ${second}`],
];
const DEPOSIT_LABELS: CbbLabel[] = ([
  [0, "Central Bank"], [2, "Other Depository Corporations"], [5, "Government"], [7, "Non-Residents"],
  [10, "Other Financial Corporations"], [12, "Public Non-Financial Corporations"],
  [14, "Private Non-Financial Corporations"], [16, "Other Resident Sectors"],
] as Array<[number, string]>).flatMap(([i, holder]) => split(i, holder, "Transferable", "Other"));
const CBB_LABELS: Record<string, { rows: CbbLabel[]; misleading?: true }> = {
  "trade-in-goods-barbados/g1": {
    misleading: true,
    rows: [
      [0, "G3A", "Imports (CIF)"], [1, "Total", "Exports (FOB): Total"],
      [2, "G2", "Exports (FOB): Domestic"], [3, "G4A", "Exports (FOB): Re-Exports"],
    ],
  },
  "labour-statistics/table-i5d": {
    misleading: true,
    rows: [
      "Employer", "Government Employee - Total", "Private Employee - Total", "Self Employed - Total",
      "Unpaid Family Worker - Total", "Apprentice - Total", "Other - Total", "Not Stated - Total", "Total",
    ].flatMap((status, i) => split(i * 2, status, "Male", "Female")),
  },
  "labour-statistics/table-i5e": {
    misleading: true,
    rows: ["1 Month or less", "Between 1 and 3 Months", "Between 3 Months and 1 Year", "Over 1 Year", "Not Stated"]
      .flatMap((length, i) => split(i * 2, length, "Male", "Female")),
  },
  "interest-rates/e1": {
    misleading: true,
    rows: [
      ...split(0, "Deposits: Savings", "Min", "Max"),
      ...split(2, "Deposits: Time: 3 Months", "Min", "Max", "Deposits: Time"),
      ...split(4, "Deposits: Time: 6 Months", "Min", "Max", "(Percentage Per Annum): (Percentage Per Annum)"),
      ...split(6, "Deposits: Time: 12 Months", "Min", "Max", ""),
      [8, "(Percentage Per Annum): Weighted Average", "Deposits: Weighted Average"],
      ...split(9, "Loans: Prime Lending", "Min", "Max"),
      ...split(12, "Loans: Weighted Average", "Total Loans", "Selected Loans"),
    ],
  },
  "commercial-banks-deposit-liabilities/bankdeptot": { misleading: true, rows: DEPOSIT_LABELS },
  "commercial-banks-deposit-liabilities/cudeposits": { misleading: true, rows: DEPOSIT_LABELS },
  "commercial-banks-deposit-liabilities/partiiideptot": { misleading: true, rows: DEPOSIT_LABELS },
  "commercial-banks-deposit-liabilities/b2c5": {
    rows: [
      [3, "TOTAL: TOTAL", "New Credit Extended: TOTAL"],
      [19, "PROVISIONAL: Platinum", "Total Number of Cards Issued: Platinum"],
      [20, "Other", "Total Number of Cards Issued: Other"],
    ],
  },
  "statistics/loans-deposits": {
    misleading: true,
    rows: [[8, "BD$Millions: FOREIGN CURRENCY", "LOAN/DEPOSIT RATIO (%): FOREIGN CURRENCY"]],
  },
  "statistics/b2f": { rows: [[14, "PROVISIONAL: Derivatives", "OTHER: Derivatives"]] },
  "statistics/b3f": {
    rows: [
      [4, "INVESTMENT PORTFOLIO BY COUNTRY - BOOK VALUE: Shares & Other Equity (Excl. Venture Capital)", "BARBADOS: Shares & Other Equity (Excl. Venture Capital)"],
      [5, "INVESTMENT PORTFOLIO BY COUNTRY - BOOK VALUE: Derivatives", "BARBADOS: Derivatives"],
      [14, "PROVISIONAL: Derivatives", "OTHER: Derivatives"],
    ],
  },
  "international-reserves/internationalreserves": {
    rows: [[2, "TOTAL: TOTAL", "GROSS FOREIGN ASSETS: TOTAL"], [17, "Other: Other", "RESERVE LIABILITIES: Other"]],
  },
  "depository-corporations-survey/dcs-broadmoney": { rows: [[5, "Total", "DOMESTIC CLAIMS: Total"]] },
  "tourism/h1-processing": { rows: [[11, "Total", "Total Long-Stay Arrivals: Total"]] },
};

/** What a whole sheet measures, where its rows do not say. The total of g2b is
 * the "Exports (FOB): Domestic" of g1 in every month checked on 2026-12-26, and
 * a bare "Sugar" was read as imports. */
const CBB_SHEET_FLOWS: Record<string, string> = { "trade-in-goods-barbados/g2b": "Domestic exports" };

/** A Barbados document under the bank's own row labels. A row with no label in
 * the file and none in the workbook is withheld, because nothing says what it
 * measures. `resolve` reads a selector written with an old label: one that named
 * a single row still finds it, and one that covered two is left to selectRow,
 * which refuses it and names both. */
function nameCbbRows(doc: CaribstatDoc, key: string): { doc: CaribstatDoc; resolve: (want: string) => string } {
  const plain = (label: string) => label.replace(/\s+/g, " ").trim().toLowerCase();
  const rule = CBB_LABELS[key];
  const rows = rule?.rows ?? [];
  const fits = rows.every(([i, collected, printed]) => {
    const label = doc.series[i] && plain(doc.series[i].label);
    return label === plain(collected) || label === plain(printed);
  });
  const printedAt = new Map(fits ? rows.map(([i, , printed]) => [i, printed]) : []);
  const stale = new Set(!fits && rule?.misleading ? rows.map(([, collected]) => plain(collected)) : []);
  const labelled = doc.series.map((s, i) => (printedAt.has(i) ? { ...s, label: printedAt.get(i)! } : s));
  const flow = CBB_SHEET_FLOWS[key];
  const series = labelled.filter((s) => plain(s.label) && !stale.has(plain(s.label))).map((s) => (flow ? { ...s, label: `${flow}: ${s.label}` } : s));
  const withheld = labelled.length - series.length;
  return {
    doc: { ...doc, series },
    resolve: (want) => {
      if (series.some((s) => s.label === want)) return want;
      // A label without its flow is the workbook's own, and earlier answers gave it.
      const full = `${flow}: ${want}`;
      if (flow && series.some((s) => plain(s.label).startsWith(plain(full.replace(/\s*\[\d+.*$/, ""))))) return full;
      // Some printed labels hold two spaces together, which a page or a
      // client may close up.
      const loose = series.filter((s) => plain(s.label) === plain(want));
      if (loose.length) return loose.length === 1 ? loose[0].label : want;
      const position = /^\s*\[(\d+)(?:\s+of\s+\d+)?\]/i.exec(want);
      const old = position
        ? rows.filter(([, collected]) => !collected)[Number(position[1]) - 1]
        : rows.find(([, collected], i) => collected && plain(collected) === plain(want) && rows[i + 1]?.[1] !== "");
      if (fits && old) return old[2];
      if (withheld && (position || stale.has(plain(want)))) {
        throw new ToolError(
          `StatCite does not serve row '${quoteInput(want, 80)}' of ${key}. ` +
            (stale.size
              ? "The sheet's layout has changed since its labels were checked against the bank's workbook, so what this row measures cannot be shown. "
              : "The bank's workbook prints no heading for that column, so what it measures cannot be shown. ") +
            `Available rows: ${rowList(rowNames({ ...doc, series }, true))}`,
          { table: key, country: doc.country.iso3, withheld_rows: withheld, available_rows: rowNames({ ...doc, series }) },
        );
      }
      return want;
    },
  };
}

/** Said in place of a unit the bank does not print. */
export const CBB_UNIT_NOTE = "The unit is not recorded here. Check the bank's table before quoting this value.";

/** The unit each Barbados sheet prints, read from its workbook on 2026-12-26.
 * The collected files carry none. Left out because their sheets print none:
 * tourism/h1-processing, labour-statistics/table-i5f, and b2c5, which mixes money
 * with card counts. Sheet e2 states its rates in per cent in its footnotes. */
const CBB_UNITS: Record<string, string> = Object.fromEntries(([
  ["BD$ millions", "balance-of-payments-reports", ["standard-summary", "financial-account-balances", "net-acquision-of-assets", "net-incurrence-of-liabilities", "financial-account-summary", "other-services", "primary-income", "secondary-income", "transport", "current-account", "analytical-summary", "capital-account", "travel", "government-nie"]],
  ["BD$ millions", "gross-domestic-product", ["real-gdp-2016-prices", "real-gdp-2010-prices"]],
  ["BD$ millions", "statistics", ["depositorycorporations", "monetaryauthorities", "loans-deposits"]],
  ["BD$000", "statistics", ["b2f", "b3f"]],
  ["BD$000", "commercial-banks-deposit-liabilities", ["bankdeptot", "cudeposits", "partiiideptot", "bankloantot", "culoans", "partiiiloantot", "b2c-expanded", "b2c1", "b2c2", "b2c3", "b2c4"]],
  ["BD$000", "commercial-banks-provisional-deposit-liabilities", ["b2e1a", "b2e", "b2e1", "b2e2", "b2e3", "b2e4"]],
  ["BD$000", "depository-corporations-survey", ["dcs-broadmoney", "dcs-domestic-claims-expanded"]],
  ["BD$000", "international-reserves", ["nda", "internationalreserves"]],
  ["BD$000", "trade-in-goods-barbados", ["g1", "g1a", "g2a", "g2b", "g3a", "g3b", "g4a", "g4b"]],
  ["BD$ per unit of the named currency", "exchange-rates-cbob", ["e3", "e4"]],
  ["%", "financial-soundness-indicators", ["core-fis-for-deposit-takers"]],
  ["%", "inflation-and-retail-price-index", ["inflation"]],
  ["% per annum", "interest-rates", ["e1"]],
  ["%", "interest-rates", ["e2"]],
  ["'000 persons", "labour-statistics", ["table-i5", "table-i5a", "table-i5b", "table-i5c1", "table-i5c2", "table-i5d", "table-i5e"]],
  ["Index (1982 = 100)", "index-of-industrial-production", ["1982-avg", "1982-eop"]],
  ["Index (1994 = 100)", "index-of-industrial-production", ["1994-avg", "1994-eop"]],
  ["Index (1980 = 100)", "the-wages-index", ["wagesindex"]],
  ["Index (October 1965 = 100)", "inflation-and-retail-price-index", ["oct1965-avg", "oct1965-eop"]],
  ["Index (March 1980 = 100)", "inflation-and-retail-price-index", ["mar1980-avg", "mar1980-eop"]],
  ["Index (May 1994 = 100)", "inflation-and-retail-price-index", ["may1994-avg", "may1994-eop"]],
  ["Index (July 2001 = 100)", "inflation-and-retail-price-index", ["jul2001-avg", "jul2001-eop", "jul2001-avg-rw", "jul2001-eop-rw"]],
  ["Index (July 2018 = 100)", "inflation-and-retail-price-index", ["jul2018-avg-rw", "jul2018-eop-rw"]],
] as Array<[string, string, string[]]>).flatMap(([unit, table, sheets]) => sheets.map((sheet) => [`${table}/${sheet}`, unit])));

/** Rows that do not share their sheet's unit. The two inflation rows equal the
 * rows of the sheet headed "INFLATION RATE %". GDP per head is not in BD$
 * millions, and the workbook does not say what it is in. */
const CBB_ROW_UNITS = new Map<string, string | undefined>([
  ["12-Month Inflation", "%"],
  ["Point-to-Point Inflation", "%"],
  ["Real Gross Domestic Product per Capita", undefined],
]);

/** The unit of one Barbados row. A mark in the row's own label wins. */
function cbbUnit(key: string, label: string): string | undefined {
  if (label.includes("%")) return "%";
  if (CBB_ROW_UNITS.has(label)) return CBB_ROW_UNITS.get(label);
  const unit = CBB_UNITS[key];
  return label.includes("(000)") && !unit?.startsWith("'000") ? "thousands" : unit;
}

/**
 * What CaribStat actually holds, for search.
 *
 * These are NOT registry indicator keys and are deliberately not modelled as
 * such. A registry key promises one concept across 200+ economies with a source
 * fallback chain behind it. These are regional tables: nine ECCB geographies in
 * EC$, or Barbados from a specific workbook. Giving them registry keys would
 * make them look universal in /v1/indicators and would let a EC$ figure answer
 * a question that expected the World Bank's definition in US$.
 *
 * So they stay explicit-id series and search points at the id. Derived from the
 * published corpus on 2026-08-14 rather than written by hand, so it says what
 * is actually there.
 */
export interface CaribstatTable {
  provider: "ECCB" | "CBB";
  table: string;
  title: string;
  /** ECCB: frequencies collected. CBB: the sheet names that exist. */
  freqs?: string[];
  sheets?: string[];
  /** Geographies, ECCB only. CBB is Barbados throughout. */
  geographies?: number;
  /** ECCB geographies the bank renders as an empty table, so no file exists.
   * Search never offers them, and a request for one says why. Mirrors
   * `withheld` in caribstat/tools/eccb/catalogue.mjs. */
  withheld?: string[];
  /** Set when no one row can stand for the table, so a bare id is refused. The
   * text tells the caller how the rows are named. */
  rowRequired?: string;
  /** Words a person would actually search for. */
  topics: string[];
  /** A row label that RESOLVES. search prints it inside a usage string an
   * agent copies verbatim, so a label that selectRow refuses is a 422 this
   * service handed out itself. Four of the 23 were wrong until 2026-09-19.
   * The guard in server/test/caribstat.test.ts runs every one of these through
   * the production selectRow against the real published labels. */
  sampleRow: string;
  /** The row, and for CBB the sheet, that answers a topic better than
   * sampleRow does. The longest topic in the query wins, then the first listed.
   * Each key is also in `topics`. */
  rows?: Record<string, { row: string; sheet?: string }>;
}

/** Grenada, St Kitts and Nevis and the ECCU aggregate: the 2018 base-year
 * national-accounts tables rendered empty for them on 2026-11-03. */
const NA_2018_WITHHELD = ["GRD", "KNA", "XCU"];

export const CARIBSTAT_CATALOGUE: CaribstatTable[] = [
  {
    provider: "ECCB", table: "total-public-sector-debt", title: "Total Public Sector Debt",
    freqs: ["a", "q"], geographies: 9, sampleRow: "Central Government Debt",
    topics: ["debt", "public sector debt", "government debt", "external debt", "domestic debt"],
    rows: {
      "public sector debt": { row: "Public Sector Debt" },
      "external debt": { row: "Public Sector External Debt" },
      "domestic debt": { row: "Public Sector Domestic Debt" },
    },
  },
  {
    provider: "ECCB", table: "debt-to-gdp", title: "Debt to GDP",
    freqs: ["a"], geographies: 9, sampleRow: "Total Public Sector Debt to GDP",
    // No bare "gdp": it led "anguilla gdp" with a debt ratio. Review of 2026-11-03.
    topics: ["debt to gdp", "debt ratio", "debt burden"],
  },
  {
    provider: "ECCB", table: "central-government-fiscal-accounts", title: "Central Government Fiscal Accounts",
    freqs: ["a", "q", "m"], geographies: 9, sampleRow: "Total Revenue and Grants",
    topics: ["fiscal", "revenue", "expenditure", "government spending", "budget", "deficit", "tax", "grants", "fiscal balance", "primary balance"],
    rows: {
      "fiscal balance": { row: "Overall Balance (after Grants)" },
      "primary balance": { row: "Primary Balance (after Grants)" },
      "deficit": { row: "Overall Balance (after Grants)" },
      "budget": { row: "Overall Balance (after Grants)" },
      "expenditure": { row: "Current Expenditure" },
      "government spending": { row: "Current Expenditure" },
      "tax": { row: "Tax Revenue" },
      "grants": { row: "Grants" },
    },
  },
  {
    provider: "ECCB", table: "consumer-price-index", title: "Consumer Price Index",
    freqs: ["a", "q"], geographies: 9, sampleRow: "Inflation Rate - end of period",
    topics: ["inflation", "cpi", "prices", "consumer price", "cost of living"],
  },
  {
    provider: "ECCB", table: "summarized-monetary-survey", title: "Summarized Monetary Survey",
    freqs: ["a", "q", "m"], geographies: 9, sampleRow: "Broad Money Liabilities (M2)",
    topics: ["money supply", "monetary", "m2", "credit", "deposits"],
    rows: { "credit": { row: "Claims On Private Sector" } },
  },
  {
    provider: "ECCB", table: "interest-rates-deposits-loans", title: "Interest Rates on Deposits and Loans",
    freqs: ["a", "q", "m"], geographies: 9, sampleRow: "Discount Rate",
    topics: ["interest rate", "lending rate", "deposit rate", "spread"],
    rows: { "lending rate": { row: "Banks Prime Loan Rate: Min." }, "deposit rate": { row: "Savings Deps.: Minimum NC" } },
  },
  {
    provider: "ECCB", table: "selected-tourism-statistics", title: "Selected Tourism Statistics",
    freqs: ["a", "q", "m"], geographies: 9, sampleRow: "Total Visitor Arrivals",
    topics: ["tourism", "tourist", "visitors", "arrivals", "cruise", "stayover", "stay over"],
    rows: { "cruise": { row: "Cruise Ship Passengers" }, "stayover": { row: "Stay-Over Arrivals" }, "stay over": { row: "Stay-Over Arrivals" } },
  },
  // Added 2026-11-03 (A-061). The three national-accounts tables are 2018
  // base-year and cover six geographies: Grenada, St Kitts and Nevis and the
  // ECCU aggregate render an empty table there.
  {
    provider: "ECCB", table: "gva-constant-prices", title: "Gross Value Added by Economic Activity, Constant Prices (2018)",
    freqs: ["a"], geographies: 6, withheld: NA_2018_WITHHELD, sampleRow: "Gross Domestic Product (GDP) at Market Prices",
    topics: ["gdp", "real gdp", "gross value added", "gva", "national accounts", "output", "sector"],
  },
  {
    provider: "ECCB", table: "gva-growth-constant-prices", title: "Growth Rate of Gross Value Added, Constant Prices (2018)",
    freqs: ["a"], geographies: 6, withheld: NA_2018_WITHHELD, sampleRow: "Gross Domestic Product at Market Prices",
    topics: ["gdp growth", "growth", "real growth", "economic growth", "sector growth", "national accounts"],
  },
  {
    provider: "ECCB", table: "gva-current-prices", title: "Gross Value Added by Economic Activity, Current Prices (2018)",
    freqs: ["a"], geographies: 6, withheld: NA_2018_WITHHELD, sampleRow: "Gross Domestic Product (GDP) at Market Prices",
    topics: ["nominal gdp", "gdp", "gross value added", "gva", "national accounts", "current prices"],
  },
  {
    provider: "ECCB", table: "balance-of-payments", title: "Balance of Payments (Analytic Presentation)",
    freqs: ["a"], geographies: 9, sampleRow: "Current Account as % of GDP",
    topics: ["balance of payments", "current account", "bop", "exports", "imports", "external balance"],
    rows: { "exports": { row: "Goods and Services Credit (Exports)" }, "imports": { row: "Goods and Services Debit (Imports)" } },
  },
  {
    provider: "ECCB", table: "international-investment-position", title: "International Investment Position (Summary)",
    freqs: ["a"], geographies: 9, sampleRow: "Net International Investment Position",
    topics: ["international investment position", "iip", "external assets", "external liabilities", "foreign investment", "reserves", "international reserves", "foreign reserves"],
    rows: { "reserves": { row: "Reserve assets" }, "international reserves": { row: "Reserve assets" }, "foreign reserves": { row: "Reserve assets" } },
  },
  {
    // Each source row publishes as six series, one per direction and partner,
    // so a row label reads "4. Travel: Exports: Of Which: ECCU".
    provider: "ECCB", table: "trade-in-services", title: "Trade in Services (TIS)",
    freqs: ["a"], geographies: 9, sampleRow: "Total EBOPS Services: Exports: TOTAL",
    rowRequired: "Each service has six rows, named '{service}: Imports|Exports: TOTAL', '...: Of Which: ECCU' or '...: Of Which: Other CARICOM Countries'.",
    topics: ["trade in services", "services exports", "services imports", "exports of services", "imports of services", "travel services", "travel exports", "travel imports", "transport services", "financial services", "ebops", "intra-regional trade"],
  },
  {
    provider: "ECCB", table: "trade-by-sitc", title: "Trade Statistics by SITC",
    freqs: ["a", "q", "m"], geographies: 9, sampleRow: "Trade Balance",
    topics: ["trade", "trade balance", "merchandise trade", "exports", "imports", "re-exports", "domestic exports", "sitc"],
    rows: {
      "exports": { row: "Total Exports" }, "imports": { row: "Total Imports" },
      "re-exports": { row: "Re-Exports" }, "domestic exports": { row: "Domestic Exports" },
    },
  },
  {
    provider: "ECCB", table: "real-effective-exchange-rate", title: "Real Effective Exchange Rate Index",
    freqs: ["a", "q", "m"], geographies: 9, sampleRow: "REER",
    topics: ["real effective exchange rate", "reer", "neer", "exchange rate", "competitiveness"],
  },
  // --- CBB ------------------------------------------------------------
  //
  // GENERATED. Run `node tools/cbb/catalogue.mjs` in caribstat/ and paste the
  // output here. Do not hand-edit the sheet lists.
  //
  // WHY GENERATED. Search builds a series id from the FIRST sheet listed:
  // `caribstat/CBB/{table}/{sheets[0]}`. These were written by hand and were
  // wrong -- `real-gdp`, `tourism` and `unemployment` against the real
  // `real-gdp-2010-prices`, `h1-processing` and `table-i5` -- so every CBB
  // suggestion search made returned 422 when followed. A recommendation that
  // cannot be fetched is worse than none, because the caller blames their own
  // request. The list also covered 5 of 16 categories, leaving eleven
  // unreachable by search.
  {
    provider: "CBB", table: "balance-of-payments-reports", title: "Balance of Payments (BOP)",
    sheets: ["standard-summary","financial-account-balances","net-acquision-of-assets","net-incurrence-of-liabilities","financial-account-summary","other-services","primary-income","secondary-income","transport","current-account","analytical-summary","capital-account","travel","government-nie"],
    sampleRow: "1. CURRENT ACCOUNT",
    topics: ["balance of payments","bop","current account","capital account"],
    rows: { "capital account": { sheet: "capital-account", row: "Capital Account Balance" } },
  },
  {
    provider: "CBB", table: "commercial-banks-deposit-liabilities", title: "Loan Assets And Deposit Liability",
    sheets: ["bankdeptot","cudeposits","partiiideptot","bankloantot","culoans","partiiiloantot"],
    sampleRow: "Total  Deposits",
    topics: ["deposit liabilities","commercial banks","loan assets","bank deposits"],
    rows: { "loan assets": { sheet: "bankloantot", row: "Total Loans" } },
  },
  {
    provider: "CBB", table: "commercial-banks-provisional-deposit-liabilities", title: "Commercial Banks' Provisional Deposit Liabilities",
    sheets: ["b2e1a","b2e","b2e1","b2e2","b2e3","b2e4"],
    sampleRow: "Agriculture",
    topics: ["provisional deposits","commercial banks","deposit liabilities"],
  },
  {
    provider: "CBB", table: "depository-corporations-survey", title: "Depository Corporation Survey",
    sheets: ["dcs-broadmoney","dcs-domestic-claims-expanded"],
    sampleRow: "Claims on Non Residents",
    topics: ["depository corporations","broad money","domestic claims","money supply"],
    rows: {
      "broad money": { sheet: "dcs-broadmoney", row: "Total Broad Money" },
      "money supply": { sheet: "dcs-broadmoney", row: "Total Broad Money" },
      "domestic claims": { sheet: "dcs-broadmoney", row: "DOMESTIC CLAIMS: Total" },
    },
  },
  {
    provider: "CBB", table: "exchange-rates-cbob", title: "Exchange Rates",
    sheets: ["e3","e4"],
    sampleRow: "US$",
    topics: ["exchange rate","currency","fx","barbados dollar"],
  },
  {
    provider: "CBB", table: "financial-soundness-indicators", title: "Core Financial Soundness Indicators for Deposit Takers",
    sheets: ["core-fis-for-deposit-takers"],
    sampleRow: "Regulatory capital to risk-weighted assets",
    topics: ["financial soundness","capital adequacy","fsi","deposit takers","bank stability","nonperforming loans","non-performing loans"],
    rows: {
      "nonperforming loans": { sheet: "core-fis-for-deposit-takers", row: "Nonperforming loans to total gross loans" },
      "non-performing loans": { sheet: "core-fis-for-deposit-takers", row: "Nonperforming loans to total gross loans" },
    },
  },
  {
    provider: "CBB", table: "gross-domestic-product", title: "Gross Domestic Product (GDP)",
    sheets: ["real-gdp-2016-prices","real-gdp-2010-prices"],
    sampleRow: "Gross Domestic Product at Constant Prices",
    topics: ["gdp","growth","output","sectors","real gdp"],
    rows: { "sectors": { sheet: "real-gdp-2016-prices", row: "Agriculture and Fishing" } },
  },
  {
    provider: "CBB", table: "index-of-industrial-production", title: "Index of Industrial Production",
    sheets: ["1994-avg","1994-eop","1982-avg","1982-eop"],
    sampleRow: "Total All Industries",
    topics: ["industrial production","manufacturing","output","iip"],
  },
  {
    provider: "CBB", table: "inflation-and-retail-price-index", title: "Retail Price Index (RPI) and Rate of Inflation",
    sheets: ["inflation","jul2001-eop-rw","jul2018-avg-rw","jul2018-eop-rw","jul2001-avg-rw","jul2001-eop","may1994-eop","jul2001-avg","mar1980-avg","mar1980-eop","may1994-avg","oct1965-avg","oct1965-eop"],
    sampleRow: "12 MONTH MOVING AVERAGE[4]",
    topics: ["inflation","retail price index","rpi","prices","cost of living"],
    rows: { "retail price index": { sheet: "jul2018-eop-rw", row: "All Items" }, "rpi": { sheet: "jul2018-eop-rw", row: "All Items" } },
  },
  {
    provider: "CBB", table: "interest-rates", title: "Selected Interest Rates, Comparative Treasury Bill Rates and Bank Rates",
    sheets: ["e1","e2"],
    sampleRow: "Loans: Weighted Average: Total Loans",
    topics: ["interest rate","treasury bill","bank rate","lending rate","deposit rate"],
    rows: {
      "treasury bill": { sheet: "e2", row: "Treasury Bill Rate - Barbados*" },
      "bank rate": { sheet: "e2", row: "Bank Rate - Barbados" },
      "deposit rate": { sheet: "e1", row: "Deposits: Weighted Average" },
    },
  },
  {
    provider: "CBB", table: "international-reserves", title: "Monetary Base and Net Domestic Assets",
    sheets: ["nda","internationalreserves"],
    sampleRow: "NIR",
    topics: ["international reserves","foreign reserves","monetary base","net domestic assets","reserves","net international reserves"],
    rows: {
      "net international reserves": { sheet: "internationalreserves", row: "NET INTL RESERVES: NET INTL RESERVES" },
      "international reserves": { sheet: "internationalreserves", row: "GROSS INTL RESERVES: GROSS INTL RESERVES" },
      "foreign reserves": { sheet: "internationalreserves", row: "GROSS INTL RESERVES: GROSS INTL RESERVES" },
      "reserves": { sheet: "internationalreserves", row: "GROSS INTL RESERVES: GROSS INTL RESERVES" },
      "monetary base": { sheet: "nda", row: "MB" },
      "net domestic assets": { sheet: "nda", row: "NDA" },
    },
  },
  {
    provider: "CBB", table: "labour-statistics", title: "Labour Statistics",
    // table-i5 is put first by hand: it holds the headline rates.
    sheets: ["table-i5","table-i5d","table-i5b","table-i5f","table-i5c2","table-i5a","table-i5c1","table-i5e"],
    sampleRow: "Unemployment Rates (%)",
    topics: ["labour","labor","unemployment","employment","jobs","labour force","labor force"],
    rows: {
      "unemployment": { sheet: "table-i5", row: "Unemployment Rates (%)" },
      "labour force": { sheet: "table-i5", row: "Total Labour Force (000)" },
      "labor force": { sheet: "table-i5", row: "Total Labour Force (000)" },
      "employment": { sheet: "table-i5", row: "No. of Persons Employed (000)" },
      "jobs": { sheet: "table-i5", row: "No. of Persons Employed (000)" },
    },
  },
  {
    provider: "CBB", table: "statistics", title: "Investments (Provisional)",
    sheets: ["b2f","b3f","depositorycorporations","monetaryauthorities","loans-deposits"],
    sampleRow: "TOTAL: Fixed Income Securities",
    topics: ["investments","depository corporations","monetary authorities","bank investments"],
  },
  {
    provider: "CBB", table: "the-wages-index", title: "Wages Index",
    sheets: ["wagesindex"],
    sampleRow: "Extrapolated WAGES INDEX",
    topics: ["wages","wage index","earnings","pay"],
  },
  {
    provider: "CBB", table: "tourism", title: "Long Stay & Cruise Arrivals",
    sheets: ["h1-processing"],
    sampleRow: "Total Long-Stay Arrivals: Total",
    topics: ["tourism","tourist","arrivals","visitors","cruise","long stay"],
    rows: { "cruise": { sheet: "h1-processing", row: "Passenger Arrivals/Intransits" } },
  },
  {
    provider: "CBB", table: "trade-in-goods-barbados", title: "Trade in Goods",
    // g1 is put first by hand: it holds the totals.
    sheets: ["g1","g2b","g3b","g4b","g1a","g2a","g3a","g4a"],
    sampleRow: "Balance of Visible Trade",
    topics: ["trade in goods","imports","sugar","rum","molasses","sugar exports","rum exports","molasses exports","exports","re-exports","domestic exports","merchandise trade","trade balance"],
    rows: {
      "imports": { sheet: "g1", row: "Imports (CIF)" },
      "sugar": { sheet: "g2b", row: "Domestic exports: FOOD AND BEVERAGES: Sugar" },
      "rum": { sheet: "g2b", row: "Domestic exports: FOOD AND BEVERAGES: Rum" },
      "molasses": { sheet: "g2b", row: "Domestic exports: FOOD AND BEVERAGES: Molasses" },
      "sugar exports": { sheet: "g2b", row: "Domestic exports: FOOD AND BEVERAGES: Sugar" },
      "rum exports": { sheet: "g2b", row: "Domestic exports: FOOD AND BEVERAGES: Rum" },
      "molasses exports": { sheet: "g2b", row: "Domestic exports: FOOD AND BEVERAGES: Molasses" },
      "exports": { sheet: "g1", row: "Exports (FOB): Total" },
      "re-exports": { sheet: "g1", row: "Exports (FOB): Re-Exports" },
      "domestic exports": { sheet: "g1", row: "Exports (FOB): Domestic" },
    },
  },
];

/** ECCB geographies, for matching a country name in a search query. */
export const ECCB_GEOGRAPHIES: Record<string, string> = {
  AIA: "Anguilla", ATG: "Antigua and Barbuda", DMA: "Dominica", GRD: "Grenada",
  KNA: "St. Kitts and Nevis", LCA: "St. Lucia", MSR: "Montserrat",
  VCT: "St. Vincent and the Grenadines", XCU: "ECCU (currency union aggregate)",
};

/**
 * Words that name each ECCB geography in a query, matched as whole words.
 * The display names alone missed "st kitts", "saint lucia" and "eccu", so a
 * question about a geography a table withholds got Anguilla's figures under
 * a title naming no country. Review of 2026-11-03. Demonyms count
 * ("nevisian", "vincentian"), except "dominican", which names the Dominican
 * Republic as often as Dominica. The region's own names ("eastern caribbean",
 * "eccb", "oecs") read as the union aggregate. A bare "currency union" does
 * not: it named the euro area. A three-letter code counts only in a query
 * that already reads as Caribbean, because GRD is also the drachma, VCT a
 * UK trust and MSR the EU carbon reserve. XCU names nothing else and always
 * counts. A second review, 2026-11-03.
 */
const ECCB_GEOGRAPHY_WORDS: Array<[string, RegExp]> = [
  ["AIA", /\b(anguill(a|ans?|ians?))\b/g],
  ["ATG", /\b(antiguans?|antigua|barbudans?|barbuda)\b/g],
  ["DMA", /\b(dominica)\b/g],
  ["GRD", /\b(grenada|grenadians?)\b/g],
  ["KNA", /\b(kitts|kittitians?|nevis|nevisians?)\b/g],
  ["LCA", /\b(lucia|lucians?)\b/g],
  ["MSR", /\b(montserrat|montserratians?)\b/g],
  ["VCT", /\b(vincent|vincentians?|grenadines)\b/g],
  ["XCU", /\b(eccu|xcu|eastern caribbean|eccb|oecs)\b/g],
];

/**
 * Barbados, in each spelling, for the intent, Barbados-only and ECCB-only
 * tests. The bank's own initials count too, since this service prints "CBB"
 * in its result titles.
 */
const BARBADOS_WORDS = /\b(barbados|bajans?|barbadians?|bdos|brb|cbb|cbob)\b/;

/**
 * A query as words: lower case, with separators such as "_" and "-" turned
 * into spaces, so "grenada_debt" reads as "grenada debt". Every geography
 * and intent test reads this one form.
 */
const queryWords = (query: string) => ` ${query.toLowerCase().replace(/[^a-z0-9.]+/g, " ")} `;

/** Every ECCB geography a query names, in the order the query names them. */
export function eccbGeographiesIn(query: string): string[] {
  const q = queryWords(query);
  const at: Array<[number, string]> = [];
  for (const [code, re] of ECCB_GEOGRAPHY_WORDS) {
    const first = [...q.matchAll(re)][0];
    if (first) at.push([first.index ?? 0, code]);
  }
  if (at.length || /\bcaribbean\b/.test(q) || BARBADOS_WORDS.test(q)) {
    for (const [code] of ECCB_GEOGRAPHY_WORDS) {
      if (at.some(([, c]) => c === code)) continue;
      const i = q.search(new RegExp(`\\b${code.toLowerCase()}\\b`));
      if (i >= 0) at.push([i, code]);
    }
  }
  const named = at.sort((a, b) => a[0] - b[0]).map(([, code]) => code);
  // "eccb" and "eastern caribbean" name the bank or the region, so a member
  // named beside them is the geography asked about: "eccb inflation for
  // grenada" is Grenada. "eccu", the code or "currency union" asks for
  // the aggregate.
  if (named.some((c) => c !== "XCU") && !/\b(eccu|xcu|currency union)\b/.test(q)) return named.filter((c) => c !== "XCU");
  return named;
}

/** The first ECCB geography a query names, or undefined. */
export function eccbGeographyIn(query: string): string | undefined {
  return eccbGeographiesIn(query)[0];
}

/** Score a catalogue entry against a free-text query. */
export function searchCaribstat(query: string, limit = 4): Array<{
  entry: CaribstatTable; iso3?: string; id: string; why: string;
  /** False when only the geography matched and no topic did. */
  topical: boolean;
}> {
  const q = query.toLowerCase().trim();
  if (!q) return [];
  const named = eccbGeographiesIn(q);
  // One reading of the query for both questions. A substring test here once
  // took "dominican republic" for Dominica while the geography test did not,
  // and the gap sent Anguilla's figures. Review of 2026-11-03.
  // "import", "imported" and "importing" all ask about imports.
  const words = queryWords(q).replace(/\bimport(ed|ing|ers?|ation|ations)?\b/g, "imports");
  const w = words.trim();
  if (!w) return [];
  // An export row never answers an import question.
  const importing = /\bimports\b/.test(words);
  const isExport = (row: string) => importing && /\bexports?\b/i.test(row);
  const caribbeanIntent = named.length > 0 || /\bcaribbean\b/.test(words) || BARBADOS_WORDS.test(words);
  // Barbados is not an ECCB member. A Barbados query that names no ECCB
  // geography gets the Central Bank of Barbados tables only, never an
  // Anguilla default.
  const barbadosOnly = BARBADOS_WORDS.test(words) && named.length === 0;
  // The mirror case: a query that names an ECCB geography and not Barbados
  // is not answered with Barbados figures, even when the ECCB withholds the
  // table it asked for. A third review, 2026-11-03.
  const eccbOnly = named.length > 0 && !BARBADOS_WORDS.test(words);
  const out: Array<{ entry: CaribstatTable; iso3?: string; id: string; why: string; score: number }> = [];
  for (const e of CARIBSTAT_CATALOGUE) {
    if (e.provider === "ECCB" && barbadosOnly) continue;
    if (e.provider === "CBB" && eccbOnly) continue;
    // No file exists for a withheld geography, so offering its id is a 404
    // this service would have handed out itself. A table is offered under the
    // first named geography it covers, and dropped when it covers none of
    // them, rather than answering with another country's figures.
    let iso3: string | undefined;
    if (e.provider === "ECCB") {
      const covered = named.filter((g) => !e.withheld?.includes(g));
      if (named.length && !covered.length) continue;
      iso3 = covered[0] ?? "AIA";
    }
    let score = 0;
    let best: { row: string; sheet?: string } | undefined;
    let bestWords = 0;
    const mapped = Object.keys(e.rows ?? {});
    for (const t of [...mapped, ...e.topics.filter((x) => !mapped.includes(x))]) {
      if (isExport(e.rows?.[t]?.row ?? "")) continue;
      // Topics and titles read the same normalised words as the geography
      // test, so "grenada_exchange_rate" scores like "grenada exchange rate".
      const tw = queryWords(t).trim();
      // Whole words, plural allowed: "pay" must not score inside "payments".
      // queryWords leaves only [a-z0-9. ], so "." is the one character to escape.
      if (tw && new RegExp(`\\b${tw.replace(/\./g, "\\.")}s?\\b`).test(words)) {
        score += t.split(" ").length * 2;
        const n = tw.split(" ").length;
        if (n > bestWords) {
          bestWords = n;
          best = e.rows?.[t];
        }
      }
    }
    // The query names the table only when it holds the whole title. Any
    // substring let "inflation" or "debt" alone past the intent gate.
    const namesTable = words.includes(queryWords(e.title));
    if (namesTable) score += 3;
    // A topic alone is not enough: "inflation" must not surface a nine-country
    // regional table above the global registry key. Regional intent is required
    // unless the query names the table itself.
    if (score > 0 && !caribbeanIntent && !namesTable) continue;
    if (score === 0 && caribbeanIntent) score = 1;
    if (score === 0) continue;
    // Trade in Services holds each service once in each direction.
    const row = (best?.row ?? e.sampleRow).replace(/: Exports:/, importing ? ": Imports:" : "$&");
    if (isExport(row)) continue;
    const id = e.provider === "ECCB"
      ? `caribstat/ECCB/${e.table}/${iso3}.${e.freqs?.[0] ?? "a"}`
      : `caribstat/CBB/${e.table}/${best?.sheet ?? e.sheets?.[0]}`;
    out.push({
      // The row that answers the query travels as sampleRow, so every caller
      // that prints a row prints the right one.
      entry: { ...e, sampleRow: row }, iso3, id, score,
      why: e.provider === "ECCB"
        ? `${e.title}, ${e.geographies} ECCB geographies${e.withheld?.length ? ` (not ${e.withheld.join(", ")})` : ""}, ${(e.freqs ?? []).join("/")}`
        : `${e.title}, Barbados, sheets: ${(e.sheets ?? []).join(", ")}`,
    });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit)
    .map(({ entry, iso3, id, why, score }) => ({ entry, iso3, id, why, topical: score > 1 }));
}

/**
 * Economies with no World Bank GDP series, where UNCTAD does hold one.
 *
 * Anguilla, Montserrat and the British Virgin Islands return nothing for
 * gdp_growth from any source in the main chain. UNCTAD carries 49 years for
 * each, 1971 to 2019, reachable today through the DBnomics adapter with no new
 * source. The only reason nobody found it is that you had to already know the
 * series code.
 *
 * It is surfaced through SEARCH rather than wired into the gdp_growth chain,
 * and that is deliberate. The series ends in 2019. Letting it answer
 * "what is Anguilla's GDP growth" would hand back a six-year-old figure to a
 * question that almost always means "now", which is the kind of quietly wrong
 * answer this service exists to prevent. Offered as history, labelled as
 * history, and the caller decides.
 */
export const UNCTAD_GDP_FALLBACK: Record<string, { name: string; slug: string }> = {
  AIA: { name: "Anguilla", slug: "anguilla" },
  MSR: { name: "Montserrat", slug: "montserrat" },
  VGB: { name: "British Virgin Islands", slug: "british-virgin-islands" },
};

/** Does this query ask about GDP for an economy the main chain cannot serve? */
export function searchUnctadGap(query: string): Array<{ iso3: string; name: string; id: string }> {
  const q = query.toLowerCase();
  if (!/\bgdp\b|growth|economy|output|national accounts/.test(q)) return [];
  const out: Array<{ iso3: string; name: string; id: string }> = [];
  for (const [iso3, v] of Object.entries(UNCTAD_GDP_FALLBACK)) {
    if (q.includes(v.name.toLowerCase()) || q.includes(iso3.toLowerCase())) {
      out.push({
        iso3,
        name: v.name,
        id: `dbnomics/UNCTAD/GDPTAPCGRA/A.annual-average-growth-rate.${v.slug}`,
      });
    }
  }
  return out;
}
