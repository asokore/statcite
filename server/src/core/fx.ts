// FX conversion with three rails:
//   1. ECB reference rates (daily, ~30 currencies) via Frankfurter — precise dates.
//   2. Legal fixed US dollar pegs (core/pegs.ts) for currencies whose issuing
//      authority publishes a hard parity, such as BBD and XCD. The parity is the
//      rate, so this leg is exact and cites the authority, not the World Bank.
//   3. World Bank official annual-average rates (PA.NUS.FCRF) for everything else —
//      including most Caribbean, African, and Asian currencies the ECB set lacks,
//      and for a pegged currency on a date before its peg took effect.
// Mixed pairs bridge through USD with an explicit method note.
//
// Two tables below keep the unit right. WB_UNIT lists the currencies whose World
// Bank figures are not in the unit their ISO code means today. EURO_CONVERSION
// holds a currency the euro has replaced at a fixed rate.

import type { Citation, Ctx } from "./types.ts";
import { ToolError, today } from "./types.ts";
import { UpstreamError, isTransientUpstreamError } from "./upstream.ts";
import { getEcbRates, getEcbAnnualAverage, listEcbCurrencies } from "../adapters/frankfurter.ts";
import { fetchWbSeries, type WbSeries } from "../adapters/worldbank.ts";
import { ecbFxCitation, retrievedVia, usdPegCitation, withExports, worldBankCitation } from "./citations.ts";
import { pegDecision, pegSinceText, type PegDecision } from "./pegs.ts";
import { averageDecimal, bridgeDecimal, methodFigure, plainDecimal, roundFigure, type LegFigures } from "./rate-decimal.ts";

/** Currency → representative economy for World Bank official-rate lookups (LCU per USD). */
const CURRENCY_COUNTRY: Record<string, string> = {
  BBD: "BRB", XCD: "LCA", JMD: "JAM", TTD: "TTO", BSD: "BHS", GYD: "GUY", BZD: "BLZ", HTG: "HTI",
  DOP: "DOM", CUP: "CUB", AWG: "ABW", ANG: "CUW", KYD: "CYM", BMD: "BMU", SRD: "SUR",
  ARS: "ARG", CLP: "CHL", COP: "COL", PEN: "PER", UYU: "URY", BOB: "BOL", PYG: "PRY", CRC: "CRI",
  GTQ: "GTM", HNL: "HND", NIO: "NIC", PAB: "PAN", VES: "VEN",
  EGP: "EGY", NGN: "NGA", KES: "KEN", GHS: "GHA", XOF: "SEN", XAF: "CMR", MAD: "MAR", TND: "TUN",
  DZD: "DZA", ETB: "ETH", TZS: "TZA", UGX: "UGA", RWF: "RWA", ZMW: "ZMB", BWP: "BWA", NAD: "NAM",
  MUR: "MUS", SCR: "SYC", MZN: "MOZ", AOA: "AGO", CDF: "COD", GMD: "GMB", SLE: "SLE", SLL: "SLE", LRD: "LBR",
  LKR: "LKA", PKR: "PAK", BDT: "BGD", NPR: "NPL", VND: "VNM", KHR: "KHM", LAK: "LAO", MMK: "MMR",
  MNT: "MNG", KZT: "KAZ", UZS: "UZB", GEL: "GEO", AMD: "ARM", AZN: "AZE", TJS: "TJK", TMT: "TKM",
  ALL: "ALB", MKD: "MKD", RSD: "SRB", BAM: "BIH", MDL: "MDA", UAH: "UKR", BYN: "BLR", RUB: "RUS",
  SAR: "SAU", AED: "ARE", QAR: "QAT", KWD: "KWT", BHD: "BHR", OMR: "OMN", JOD: "JOR", ILS: "ISR",
  IQD: "IRQ", IRR: "IRN", LBP: "LBN", YER: "YEM", SYP: "SYR",
  FJD: "FJI", PGK: "PNG", WST: "WSM", TOP: "TON", SBD: "SLB", VUV: "VUT", XPF: "PYF",
  MVR: "MDV", BTN: "BTN", MOP: "MAC", BND: "BRN",
  // ECB-covered majors also get World Bank mappings so annual-average requests
  // (and pre-1999 history) work for them too.
  EUR: "EMU", GBP: "GBR", JPY: "JPN", CHF: "CHE", CAD: "CAN", AUD: "AUS", NZD: "NZL",
  CNY: "CHN", INR: "IND", BRL: "BRA", MXN: "MEX", KRW: "KOR", SEK: "SWE", NOK: "NOR",
  DKK: "DNK", PLN: "POL", CZK: "CZE", HUF: "HUN", RON: "ROU", BGN: "BGR", TRY: "TUR",
  ZAR: "ZAF", SGD: "SGP", HKD: "HKG", THB: "THA", MYR: "MYS", IDR: "IDN", PHP: "PHL",
  ISK: "ISL", USD: "USA",
};

/** World Bank years whose figure is not in the unit the ISO code means today. */
interface UnitRule {
  /** First and last World Bank year the rule covers. Absent means no limit. */
  from?: number;
  through?: number;
  /** Units of this code in one unit of the published figure. The covered years
   * are then served, multiplied by it. Absent means they are refused. */
  scale?: number;
  /** The code meant the published unit in the covered years, so a request that
   * names one is served with `why` as a note. An undated one is refused. */
  ownYearsOnly?: true;
  why: string;
}

// Every currency in CURRENCY_COUNTRY was checked on 2026-12-26: its World Bank
// series year by year for a break, the ISO 4217 lists of current and withdrawn
// codes (SIX, published 2026-09-17), and its last figure against a market feed
// for order of magnitude. The bank restates most redenominated series in the
// new unit back to the first year. ARS, AOA, AZN, BGN, BRL, BYN, CDF, GHS, MXN,
// MZN, PEN, PLN, RON, RUB, TRY, UAH and UYU are all whole. These are not:
//   SLL  2023 is 21.30, a figure in SLE. ISO 4217 withdrew SLL in December 2023.
//   SYP  The bank's last year is 2022, at 2,506. Two zeros were removed on
//        1 January 2026 and ISO 4217 kept the code.
//   TMT  The series ends in 2001 at 5,200, in TMM.
//   VES  2017 is 9.975 and 2021 is 2,104,581. ISO 4217 amendment 170 keeps VES
//        for the unit worth 1,000,000 of the one before 1 October 2021.
//   ZMW  1971 is 0.714286 and 1972 is 0.000714317.
//   LAK  1979 is 367.5 and 1980 is 10.
//   BGN  From the year a country adopts the euro, the bank's figure is in euros
//        (HRV 2022 is 7.16 and 2023 is 0.925).
const WB_UNIT: Record<string, UnitRule> = {
  SLL: { scale: 1000, why: "The World Bank gives every year of this series in the new leone (SLE). 1 SLE is 1,000 SLL, so its figure is multiplied by 1,000." },
  SYP: { through: 2025, ownYearsOnly: true, why: "World Bank figures for Syria are in the pound used before 1 January 2026. 100 of those pounds are 1 pound today." },
  TMT: { through: 2008, why: "World Bank figures for Turkmenistan are in the old manat (TMM). The new manat (TMT) replaced it on 1 January 2009, at 5,000 TMM to 1 TMT." },
  VES: { through: 2021, why: "World Bank figures for Venezuela are in older bolivares. Venezuela removed five zeros on 20 August 2018 and six more on 1 October 2021." },
  ZMW: { through: 1971, why: "World Bank figures for Zambia up to 1971 are in the old kwacha (ZMK). 1,000 ZMK are 1 ZMW." },
  LAK: { through: 1979, why: "World Bank figures for Laos up to 1979 are in earlier kips, which the present kip replaced in December 1979." },
  BGN: { from: 2026, why: "World Bank figures for Bulgaria from 2026 are in euros." },
};

/** The rule covering a currency in a World Bank year, if any. */
function unitRule(currency: string, year: number): UnitRule | undefined {
  const r = WB_UNIT[currency];
  return r && year >= (r.from ?? 0) && year <= (r.through ?? 9999) ? r : undefined;
}

/** Currencies the ECB no longer quotes, with the first and last day it did
 * (Frankfurter, read 2026-12-26). Its currency list shows only today's set, so
 * without this their daily history was reported as unavailable. The last day is
 * enforced here, because Frankfurter answers the days just after it with the
 * last rate. */
const FORMER_ECB: Record<string, { first: string; last: string }> = {
  BGN: { first: "2000-07-19", last: "2025-12-31" },
  RUB: { first: "1999-01-04", last: "2022-03-01" },
};

/** True when the ECB quoted a former currency on that day, or for all of that year. */
function wasEcb(currency: string, date: string | undefined): boolean {
  const f = FORMER_ECB[currency];
  if (!f || !date) return false;
  return date.length === 10 ? date >= f.first && date <= f.last : `${date}-01-10` >= f.first && `${date}-12-31` <= f.last;
}

/** Currencies the euro has replaced, at the conversion rate EU law fixes. */
interface EuroConversion {
  perEuro: number;
  from: string;
  law: string;
  sourceUrl: string;
  sourceRead: string;
}
const EURO_CONVERSION: Record<string, EuroConversion> = {
  // Read 2026-12-26. Article 1 inserts "= 1,95583 Bulgarian lev" in Regulation
  // (EC) No 2866/98, and Article 2 puts it in force on 1 January 2026. The
  // ECB's Bulgaria page gives the same rate, "BGN 1.95583 = EUR 1".
  BGN: {
    perEuro: 1.95583,
    from: "2026-01-01",
    law: "Council Regulation (EU) 2025/1409",
    sourceUrl: "https://eur-lex.europa.eu/eli/reg/2025/1409/oj/eng",
    sourceRead: "2026-12-26",
  },
};

/** The fixed euro rate for a currency on a day, in a year, or now. */
function euroConversion(currency: string, date: string | undefined): EuroConversion | undefined {
  const e = EURO_CONVERSION[currency];
  return e && (!date || (date.length === 4 ? `${date}-01-01` : date) >= e.from) ? e : undefined;
}

function euroConversionCitation(currency: string, e: EuroConversion): Citation {
  return withExports({
    source: "Council of the European Union",
    dataset: "Fixed euro conversion rate",
    series_id: `euro-conversion/${currency}`,
    series_name: `${currency} fixed conversion rate, ${e.perEuro} per euro`,
    source_url: e.sourceUrl,
    license: "No dataset licence applies: a legal conversion rate is a published fact. Attribute the regulation",
    attribution: `Source: ${e.law}`,
    retrieved_at: e.sourceRead,
    citation_text: `Council of the European Union, ${e.law}: 1 euro = ${e.perEuro} ${currency}, in force since ${e.from}. ${retrievedVia(e.sourceRead)} ${e.sourceUrl}`,
    notices: [`StatCite read this source on ${e.sourceRead} and applies the rate as a fixed constant. It does not re-read the source on each request.`],
  });
}

const euroConversionNote = (currency: string, e: EuroConversion): string =>
  `The euro replaced ${currency} on ${e.from}. ${currency} is converted at the fixed rate of ${e.perEuro} per euro (${e.law}).`;

export type FxLegKind = "identity" | "peg" | "ecb" | "wb";

/** One side of a USD-bridged conversion, with the period its rate came from.
 * Present only on the bridge path, where the two legs can be dated differently. */
export interface FxLeg {
  currency: string;
  /** What the leg is: the US dollar itself, a legal fixed peg, an ECB daily
   * reference rate, or a World Bank annual average. */
  kind: FxLegKind;
  usd_per_unit: number;
  /** null for the USD identity leg, which has no published rate. On a fixed-peg
   * leg it is the date from which the cited source places the peg in force. A
   * peg has no publication period to go stale, so that date never decides
   * rate_date and never counts as the stalest leg. */
  period: string | null;
  source: string;
  /** Present only on a fixed-peg leg: the parity as the authority publishes it. */
  peg?: { parity: string; effective_from: string; authority: string; source_url: string };
}

export interface FxResult {
  amount: number;
  from: string;
  to: string;
  converted_amount: number;
  rate: number;
  /** The same rate as an exact decimal string, built by the rules in
   * core/rate-decimal.ts. Absent when an input it needs is missing, not
   * finite, or zero or less. */
  rate_decimal?: string;
  rate_date: string;
  method: string;
  /** fixed_peg: every leg is the US dollar itself or a legal fixed peg against
   * it, so the conversion is exact. */
  precision: "daily" | "annual_average" | "mixed" | "fixed_peg";
  citations: Citation[];
  notes: string[];
  /** The two sides of a bridged rate. Absent on direct ECB conversions. */
  legs?: FxLeg[];
}

interface WbRates {
  currency: string;
  wb: WbSeries;
  /** The years that hold a figure in a unit this currency can be converted in,
   * oldest first. */
  years: Map<number, number>;
}

/** The World Bank's official rates for a currency, without the years WB_UNIT
 * refuses. Throws when no year is left. `undated` also drops the years that
 * are right only for a request that names them. */
async function wbRates(currency: string, undated: boolean): Promise<WbRates> {
  const iso3 = CURRENCY_COUNTRY[currency];
  if (!iso3) {
    throw new ToolError(
      `Currency '${currency}' is not covered. ECB daily rates cover ~30 majors; StatCite's annual fallback covers ~120 currencies via World Bank official rates. ` +
        "Check the ISO 4217 code, or fetch a specific economy's rate with get_indicator(indicator='official_fx_rate', country=...).",
      { currency },
    );
  }
  const wb = await fetchWbSeries(iso3, "PA.NUS.FCRF");
  const usable = wb.observations.filter((o) => o.value != null);
  if (usable.length === 0) throw new ToolError(`No official exchange-rate data for ${currency} (${iso3}).`);
  const all = usable.map((o): [number, number] => [parseInt(o.period, 10), o.value as number]);
  const served = all.filter(([y]) => {
    const rule = unitRule(currency, y);
    return !rule || rule.scale !== undefined || (rule.ownYearsOnly && !undated);
  });
  if (served.length === 0) {
    const [min, max] = [String(all[0][0]), String(all[all.length - 1][0])];
    const rule = WB_UNIT[currency];
    throw rule.ownYearsOnly
      ? new ToolError(
          `No current rate for ${currency}. ${rule.why} The figures cover ${min}–${max}. Pass one of those years as 'date' for a rate in the old unit.`,
          { currency, redenominated: true, available_range: [min, max] },
        )
      : new ToolError(
          `No usable rate for ${currency}. ${rule.why} StatCite has no source that gives a rate in ${currency}.`,
          { currency, redenominated: true, no_published_data: true },
        );
  }
  return { currency, wb, years: new Map(served) };
}

function wbUsdPerUnit(
  ctx: Ctx,
  { currency, wb, years }: WbRates,
  year: number,
): { usdPerUnit: number; lcuPerUsd: number; scale?: number; note?: string; period: string; citation?: Citation } {
  const rule = unitRule(currency, year);
  const published = years.get(year);
  if (published === undefined) {
    const known = [...years.keys()];
    const [min, max] = [String(known[0]), String(known[known.length - 1])];
    throw new ToolError(`Official annual rate for ${currency} covers ${min}–${max}; no data for ${year}.${rule ? ` ${rule.why}` : ""}`, {
      currency,
      available_range: [min, max],
    });
  }
  if (!Number.isFinite(published) || published <= 0) {
    throw new ToolError(`No usable rate for ${currency}: the World Bank figure for ${year} is ${published}.`, {
      currency,
      period: String(year),
    });
  }
  // PA.NUS.FCRF is LCU per USD → USD per unit is the reciprocal. The published
  // figure is kept too, so rate_decimal can treat the leg as 1 dollar over
  // that many units rather than start from the binary reciprocal.
  return {
    usdPerUnit: 1 / (published * (rule?.scale ?? 1)),
    lcuPerUsd: published,
    ...(rule?.scale === undefined ? {} : { scale: rule.scale }),
    ...(rule ? { note: rule.why } : {}),
    period: String(year),
    citation: worldBankCitation(ctx, {
      indicatorId: wb.indicatorId,
      indicatorName: `${wb.indicatorName}, ${wb.countryName}`,
      iso3: wb.countryIso3,
      apiUrl: wb.apiUrl,
      lastUpdated: wb.lastUpdated,
    }),
  };
}

/** The average of a year's ECB rates for a pair, or undefined where the World
 * Bank's annual average serves the year better. */
async function ecbYear(base: string, quote: string, year: number, inProgress: boolean, former: boolean) {
  const r = await getEcbAnnualAverage(base, quote, year, inProgress).catch((e: unknown) => {
    // Frankfurter answers 404 for a past range with no rate in it, such as ISK
    // from 2009 to 2017. Any other failure is the source's own trouble.
    if (!inProgress && e instanceof UpstreamError && e.status === 404) return undefined;
    throw e;
  });
  if (!r) return undefined;
  // The ECB started or stopped quoting some currencies part way through a
  // year (ISK stopped on 2008-12-03), and an average over the days it did
  // quote is not that year's average.
  const partYear = !inProgress && (r.firstDate > `${year}-01-10` || r.lastDate < `${year}-12-20`);
  // The lev and the rouble had the World Bank's whole year before the ECB's days
  // were read for them, and part of a year is no better.
  return partYear && former ? undefined : { ...r, partYear };
}

/** Why an ECB rate is dated before the day asked for. */
function earlierRateNote(requested: string, served: string, todayUtc: string): string {
  return requested === todayUtc
    ? `Requested ${requested}, which is today. The latest published ECB reference rate is ${served}. The ECB publishes on working days, in the afternoon in Frankfurt.`
    : `Requested ${requested}; nearest ECB working day is ${served} (weekends/holidays have no reference rate).`;
}

/** The amount at the end of a method line. */
const methodAmount = (n: number): string => (n === 0 || Math.abs(n) >= 1 ? n.toFixed(4) : methodFigure(n));

export async function fxConvert(ctx: Ctx, amount: number, fromRaw: string, toRaw: string, date?: string): Promise<FxResult> {
  if (!Number.isFinite(amount)) throw new ToolError("'amount' must be a number.");
  const from = fromRaw.trim().toUpperCase();
  const to = toRaw.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) {
    throw new ToolError("Currencies must be 3-letter ISO codes, e.g. USD, EUR, BBD.", { from: fromRaw, to: toRaw });
  }
  if (date && !/^\d{4}(-\d{2}-\d{2})?$/.test(date)) {
    throw new ToolError("'date' must be YYYY-MM-DD (daily rates) or YYYY (annual-average rates).", { date });
  }
  if (date && date.length === 10) {
    // 2024-02-30 passes the pattern. Sent upstream it came back as a 502
    // "upstream problem" on ECB pairs and a silent 200 on pegged pairs.
    const [y, m, d] = date.split("-").map((x) => parseInt(x, 10));
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() + 1 !== m || dt.getUTCDate() !== d) {
      throw new ToolError(`'date' ${date} is not a real calendar date. Use YYYY-MM-DD or YYYY.`, { date });
    }
  }
  if (from === to) {
    return {
      amount, from, to, converted_amount: amount, rate: 1, rate_decimal: "1",
      rate_date: date || "n/a", method: "identical currencies", precision: "daily", citations: [], notes: [],
    };
  }

  const yearOnly = date && date.length === 4 ? parseInt(date, 10) : undefined;
  const dayDate = date && date.length === 10 ? date : undefined;

  const todayUtc = today(ctx);
  const fromPeg = pegDecision(from, date, todayUtc);
  const toPeg = pegDecision(to, date, todayUtc);
  const exactSide = (cur: string, d?: PegDecision) => cur === "USD" || d?.applies === true;
  // When both sides are the US dollar or an applicable peg, the answer needs no
  // upstream at all, so the ECB currency list is not fetched either.
  const thisYear = parseInt(todayUtc.slice(0, 4), 10);
  const isFuture = dayDate ? dayDate > todayUtc : yearOnly !== undefined && yearOnly > thisYear;
  const futureDateError = () =>
    new ToolError(
      `'${date}' is in the future (today is ${todayUtc}). Exchange rates are published only up to the present day, so there is no rate to convert at. Omit 'date' for the latest rate.` +
        [fromPeg, toPeg]
          .flatMap((d) => (d && !d.applies && d.why === "future" ? [d.peg] : []))
          .map((p) => ` ${p.currency} is fixed to the US dollar at ${p.parityAsPublished} by the ${p.authority}, and StatCite does not apply a peg to a future date.`)
          .join(""),
      { date, today: todayUtc },
      "out_of_range",
    );
  // An outage met on the way to a future date is not worth a retry: the date
  // has no rate whether or not the source comes back.
  const unlessFuture = (e: unknown) => (isFuture && isTransientUpstreamError(e) ? futureDateError() : e);

  // A currency the euro replaced is worth a fixed part of a euro, so it is
  // priced as the euro and scaled. Against the euro itself nothing is fetched.
  const fromEuro = euroConversion(from, date);
  const toEuro = euroConversion(to, date);
  const fromScale = fromEuro?.perEuro ?? 1;
  const toScale = toEuro?.perEuro ?? 1;
  const ecbFrom = fromEuro ? "EUR" : from;
  const ecbTo = toEuro ? "EUR" : to;
  const euroCitations = [
    ...(fromEuro ? [euroConversionCitation(from, fromEuro)] : []),
    ...(toEuro ? [euroConversionCitation(to, toEuro)] : []),
  ];
  const euroNotes = [
    ...(fromEuro ? [euroConversionNote(from, fromEuro)] : []),
    ...(toEuro ? [euroConversionNote(to, toEuro)] : []),
  ];
  if (ecbFrom === ecbTo) {
    if (isFuture) throw futureDateError();
    const rate = toScale / fromScale;
    return {
      amount, from, to,
      converted_amount: roundFigure(amount * rate, 6),
      rate: roundFigure(rate, 8),
      rate_decimal: bridgeDecimal({ usd: 1, units: 1, scale: fromScale }, { usd: 1, units: 1, scale: toScale }),
      rate_date: date || todayUtc,
      method: `Fixed euro conversion rate: ${amount} ${from} ${fromEuro ? "÷" : "×"} ${fromEuro ? fromScale : toScale} = ${methodAmount(amount * rate)} ${to}`,
      precision: "fixed_peg",
      citations: euroCitations,
      notes: [...euroNotes, "This conversion is exact. No market, reference or averaged rate is involved."],
    };
  }

  const ecbSet =
    exactSide(from, fromPeg) && exactSide(to, toPeg)
      ? new Set<string>()
      : new Set(Object.keys(await listEcbCurrencies().catch((e: unknown) => { throw unlessFuture(e); })));
  for (const c of [from, to]) if (euroConversion(c, date) || wasEcb(c, date)) ecbSet.add(c);
  const bothEcb = ecbSet.has(from) && ecbSet.has(to) && !fromPeg?.applies && !toPeg?.applies;

  // The ECB publishes nothing ahead of today. Sent upstream, a near future day
  // came back as the latest rate with a note about weekends, and a further one
  // as an outage to retry. Only ECB legs are refused: the World Bank path
  // already answers with the years it covers.
  const needsEcb = bothEcb || [from, to].some((c, i) => c !== "USD" && ecbSet.has(c) && !(i === 0 ? fromPeg : toPeg)?.applies);
  if (isFuture && needsEcb && (dayDate || bothEcb)) throw futureDateError();

  // Annual-average for ECB pairs: average of the year's daily reference rates.
  const partial = yearOnly === thisYear;
  const r = bothEcb && yearOnly && yearOnly >= 1999
    ? await ecbYear(ecbFrom, ecbTo, yearOnly, partial, wasEcb(from, date) || wasEcb(to, date))
    : undefined;
  if (r) {
    const { partYear } = r;
    const rateDecimal = averageDecimal(r.values, toScale, fromScale);
    const rate = (r.average * toScale) / fromScale;
    const span = `${r.firstDate} to ${r.lastDate}`;
    return {
      amount, from, to,
      converted_amount: roundFigure(amount * rate, 6),
      rate: roundFigure(rate, 8),
      ...(rateDecimal === undefined ? {} : { rate_decimal: rateDecimal }),
      rate_date: String(yearOnly),
      method: `${partial ? "Year-to-date average" : partYear ? "Part-year average" : "Annual average"} of ECB daily reference rates for ${yearOnly} (${r.days} trading days${partial || partYear ? `, ${span}` : ""}): ${amount} ${from}${fromEuro ? ` ÷ ${fromScale}` : ""} × ${methodFigure(r.average)}${toEuro ? ` × ${toScale}` : ""} = ${methodAmount(amount * rate)} ${to}`,
      precision: "annual_average",
      citations: [ecbFxCitation(ctx, { base: ecbFrom, quote: ecbTo, rateDate: partial || partYear ? `${yearOnly} (average of ${span})` : `${yearOnly} (annual average)`, apiUrl: r.apiUrl }), ...euroCitations],
      notes: [...(partial
        ? [`${yearOnly} is not complete. This is the average of the ${r.days} trading days from ${r.firstDate} to ${r.lastDate}, and it will change until the year ends. Describe it as a year-to-date average.`]
        : partYear
          ? [`For ${yearOnly} the ECB published this pair only from ${r.firstDate} to ${r.lastDate}. This is the average of those ${r.days} trading days, not of the whole year. Describe it as a part-year average.`]
          : []), ...euroNotes],
    };
  }

  if (bothEcb && !yearOnly) {
    const r = await getEcbRates(ecbFrom, [ecbTo], dayDate, todayUtc);
    const published = r.rates[ecbTo];
    if (typeof published !== "number" || !Number.isFinite(published)) throw new ToolError(`ECB rate ${from}→${to} unavailable.`, { from, to });
    const notes: string[] = [];
    if (dayDate && r.date !== dayDate) notes.push(earlierRateNote(dayDate, r.date, todayUtc));
    const scaled = fromEuro !== undefined || toEuro !== undefined;
    const rate = scaled ? (published * toScale) / fromScale : published;
    const rateDecimal = scaled
      ? bridgeDecimal({ usd: published, units: 1, scale: fromScale }, { usd: 1, units: 1, scale: toScale })
      : plainDecimal(published);
    return {
      amount, from, to,
      converted_amount: roundFigure(amount * rate, 6),
      rate: scaled ? roundFigure(rate, 8) : rate,
      ...(rateDecimal === undefined ? {} : { rate_decimal: rateDecimal }),
      rate_date: r.date,
      method: `ECB euro reference rates (cross-rate via EUR where needed): ${amount} ${from}${fromEuro ? ` ÷ ${fromScale}` : ""} × ${published}${toEuro ? ` × ${toScale}` : ""} = ${methodAmount(amount * rate)} ${to}`,
      precision: "daily",
      citations: [ecbFxCitation(ctx, { base: ecbFrom, quote: ecbTo, rateDate: r.date, apiUrl: r.apiUrl }), ...euroCitations],
      notes: [...notes, ...euroNotes],
    };
  }

  // Annual / exotic path: bridge through USD using legal pegs where they apply,
  // WB official annual averages otherwise (and ECB daily for the ECB-covered
  // leg when a day was asked for, or when neither leg needs the World Bank).
  const notes: string[] = [];
  const citations: Citation[] = [];
  let rateDate = "";
  const legs: FxLeg[] = [];
  const kinds: FxLegKind[] = [];

  // With no date, a World Bank leg fixes the year. Both sides are then taken
  // from the latest year they share, as a request for that year would do. An
  // annual average over today's ECB rate, or over another year's average, is a
  // rate for no period: 100 BGN came out at 53.89 euros, dated 2025, when the
  // 2025 figure was 51.00.
  let annualYear = yearOnly;
  const loaded = new Map<string, WbRates>();
  const ratesFor = async (cur: string): Promise<WbRates> => {
    const r = loaded.get(cur) ?? (await wbRates(cur, !date));
    loaded.set(cur, r);
    return r;
  };
  const published = [from, to].filter((c, i) => !exactSide(c, i === 0 ? fromPeg : toPeg));
  if (!date && published.some((c) => !ecbSet.has(c))) {
    const sides: { currency: string; years: number[] }[] = [];
    for (const c of published) {
      const years = [...(await ratesFor(c)).years.keys()];
      // From the year the euro replaced a currency, usdLeg prices it as the euro,
      // so the euro area's figures count as its own. The first is out a year later.
      if (euroConversion(c, String(thisYear - 1))) {
        years.push(...[...(await ratesFor("EUR")).years.keys()].filter((y) => euroConversion(c, String(y))));
      }
      sides.push({ currency: c, years });
    }
    const shared = sides[0].years.filter((y) => sides.every((s) => s.years.includes(y)));
    if (shared.length === 0) {
      const spans = sides.map((s) => `${s.currency} ${s.years[0]}–${s.years[s.years.length - 1]}`);
      throw new ToolError(`No rate for ${from}→${to}: the official annual rates share no year (${spans.join(", ")}), so the two sides cannot be put on one date.`, { from, to, no_published_data: true });
    }
    annualYear = shared[shared.length - 1];
  }
  const wbYear = annualYear ?? parseInt((dayDate ?? todayUtc).slice(0, 4), 10);

  // Each leg is a ratio, US dollars over local units. A pegged leg keeps the
  // two figures its authority publishes, so a pair of pegs divides those
  // figures directly and BBD to XCD comes out at 2.7 / 2 = 1.35 exactly,
  // rather than through two rounded reciprocals.
  // `figures` holds the leg as received, for rate_decimal: on a World Bank leg
  // it is 1 dollar over the published units, where `usd` and `units` carry the
  // binary reciprocal.
  type Ratio = { usd: number; units: number; text: string; figures: LegFigures };
  async function usdLeg(cur: string, decision?: PegDecision): Promise<Ratio> {
    if (cur === "USD") {
      legs.push({ currency: "USD", kind: "identity", usd_per_unit: 1, period: null, source: "identity (USD bridge base)" });
      kinds.push("identity");
      return { usd: 1, units: 1, text: "1", figures: { usd: 1, units: 1 } };
    }
    if (decision?.applies) {
      const p = decision.peg;
      citations.push(usdPegCitation(p));
      // No rateDate from a peg: it has no publication period to date the result.
      legs.push({
        currency: cur,
        kind: "peg",
        usd_per_unit: p.usd / p.lcu,
        period: p.effectiveFrom,
        source: `Legal fixed peg, ${p.parityAsPublished} (${p.authority})`,
        peg: { parity: p.parityAsPublished, effective_from: p.effectiveFrom, authority: p.authority, source_url: p.sourceUrl },
      });
      kinds.push("peg");
      notes.push(
        `${cur} is converted at its legal fixed parity against the US dollar, ${p.parityAsPublished}, published by the ${p.authority} and ${pegSinceText(p)}. This leg is exact.`,
      );
      return { usd: p.usd, units: p.lcu, text: `${p.usd}/${p.lcu}`, figures: { usd: p.usd, units: p.lcu } };
    }
    if (decision && !decision.applies) notes.push(decision.reason);
    // From the day the euro replaced it, the currency is priced as the euro.
    const euro = euroConversion(cur, annualYear === undefined ? date : String(annualYear));
    const source = euro ? "EUR" : cur;
    const scale = euro?.perEuro ?? 1;
    const viaEuro = euro ? `, over the fixed rate of ${scale} ${cur} per euro` : "";
    if (euro) {
      citations.push(euroConversionCitation(cur, euro));
      notes.push(euroConversionNote(cur, euro));
    }
    if (ecbSet.has(cur) && annualYear === undefined) {
      const r = await getEcbRates(source, ["USD"], dayDate, todayUtc);
      const usdRate = r.rates?.USD;
      if (typeof usdRate !== "number" || !Number.isFinite(usdRate)) {
        throw new ToolError(`ECB rate ${source}→USD unavailable${r.date ? ` for ${r.date}` : ""}, so the USD bridge cannot be built.`, r.date ? { currency: cur, date: r.date } : { currency: cur });
      }
      citations.push(ecbFxCitation(ctx, { base: source, quote: "USD", rateDate: r.date, apiUrl: r.apiUrl }));
      rateDate = rateDate || r.date;
      // Same disclosure as the direct ECB path: a weekend or holiday date is
      // answered with the nearest earlier working day's reference rate.
      if (dayDate && r.date !== dayDate) notes.push(earlierRateNote(dayDate, r.date, todayUtc));
      legs.push({ currency: cur, kind: "ecb", usd_per_unit: usdRate / scale, period: r.date, source: `ECB daily reference rate${viaEuro}` });
      kinds.push("ecb");
      return { usd: usdRate, units: scale, text: methodFigure(usdRate / scale), figures: { usd: usdRate, units: 1, scale } };
    }
    let wb: ReturnType<typeof wbUsdPerUnit>;
    try {
      wb = wbUsdPerUnit(ctx, await ratesFor(source), wbYear);
    } catch (e) {
      // A peg skipped because the period has not ended usually meets a World
      // Bank gap too, since that year is not published yet. Whatever the World
      // Bank error is, the notes are lost with the throw, so the error itself
      // says the peg exists and why it was not applied, then gives the World
      // Bank's own message, code and details unchanged.
      if (decision && !decision.applies && decision.why === "future" && e instanceof ToolError) {
        const wrapped = new ToolError(
          `${decision.reason} ${e.message}`,
          { ...e.details, peg_not_applied: { currency: cur, parity: decision.peg.parityAsPublished, authority: decision.peg.authority, why: "future" } },
          e.code,
        );
        wrapped.cause = e;
        throw wrapped;
      }
      // The caller named the old currency, so the refusal says why it speaks of
      // the euro.
      if (euro && e instanceof ToolError) {
        const wrapped = new ToolError(`${euroConversionNote(cur, euro)} ${e.message}`, { ...e.details, currency: cur }, e.code);
        wrapped.cause = e;
        throw wrapped;
      }
      throw unlessFuture(e);
    }
    if (wb.citation) citations.push(wb.citation);
    if (dayDate) {
      notes.push(
        `Requested ${dayDate}; daily precision is unavailable for ${cur}. Used the ${wb.period} annual-average official rate (World Bank PA.NUS.FCRF).`,
      );
    }
    if (wb.note) notes.push(wb.note);
    rateDate = rateDate || wb.period;
    legs.push({ currency: cur, kind: "wb", usd_per_unit: wb.usdPerUnit / scale, period: wb.period, source: `World Bank PA.NUS.FCRF annual average${wb.scale ? `, multiplied by ${wb.scale}` : ""}${viaEuro}` });
    kinds.push("wb");
    return { usd: wb.usdPerUnit, units: scale, text: methodFigure(wb.usdPerUnit / scale), figures: { usd: 1, units: wb.lcuPerUsd, scale: wb.scale ?? scale } };
  }

  const f = await usdLeg(from, fromPeg);
  const t = await usdLeg(to, toPeg);
  const fromUsd = f.usd / f.units;
  const toUsd = t.usd / t.units;
  // (f.usd / f.units) / (t.usd / t.units), rearranged to divide once.
  const rate = (f.usd * t.units) / (f.units * t.usd);
  // A source figure of zero or below makes a bridge meaningless: on the TO side
  // it divides by zero, and a World Bank zero gives an infinite leg.
  if (!Number.isFinite(rate) || rate < 0) {
    throw new ToolError(`No usable rate for ${from}→${to}: a source reported a zero or negative figure for one leg.`, { from, to });
  }
  const rateDecimal = bridgeDecimal(f.figures, t.figures);
  const hasEcb = kinds.includes("ecb");
  const hasWb = kinds.includes("wb");
  const hasPeg = kinds.includes("peg");
  const precision: FxResult["precision"] =
    hasEcb && (hasWb || hasPeg) ? "mixed" : hasWb ? "annual_average" : hasEcb ? "daily" : "fixed_peg";
  if (hasWb && yearOnly) {
    notes.push(
      `Annual-average official exchange rates for ${yearOnly} (World Bank PA.NUS.FCRF); daily precision is not available on this path.`,
    );
  } else if (hasWb && !dayDate) {
    notes.push(
      `One or both currencies are outside the ECB daily set and have no legal US dollar peg on record here, so the conversion bridges through USD using the latest annual-average official rate(s) from the World Bank, for ${wbYear}.${published.length > 1 ? ` Both sides are ${wbYear} figures, the latest year they share.` : ""}`,
    );
    // An average for a year is centred on 1 July.
    if (`${wbYear}-07-01` < `${thisYear - 2}${todayUtc.slice(4)}`) {
      notes.push(`That rate is more than two years old. Treat the result as a ${wbYear} rate, not a current one.`);
    }
  }
  if (precision === "mixed") {
    notes.push(
      hasWb
        ? "Mixed precision: one leg is a daily ECB rate, the other an annual average, treat the result as approximate."
        : "Mixed precision: one leg is a daily ECB reference rate and the other a legal fixed peg. The peg leg is exact, so the result is as precise as the ECB reference rate for that day.",
    );
  }
  if (precision === "fixed_peg") {
    notes.push(
      "This conversion uses the legal peg(s) and is exact. No market, reference or averaged rate is involved.",
    );
  }
  // A day at the very start of a year can be answered with the ECB's last rate
  // of the year before, beside a World Bank average for the year asked for.
  // rate_date takes the earlier of the two.
  // A pegged leg is excluded: its period is the date the peg took effect, not a
  // publication period, and a peg in force today is not stale.
  const dated = legs.filter((l): l is FxLeg & { period: string } => typeof l.period === "string" && !l.peg);
  if (new Set(dated.map((l) => l.period.slice(0, 4))).size > 1) {
    const stalest = dated.reduce((a, b) => (a.period <= b.period ? a : b));
    rateDate = stalest.period;
    notes.push(
      `Leg periods differ: ${dated.map((l) => `${l.currency} ${l.period}`).join(", ")}. A cross rate is only as current as its stalest leg, so rate_date is ${stalest.period}.`,
    );
  }

  return {
    amount, from, to,
    converted_amount: roundFigure(amount * rate, 6),
    rate: roundFigure(rate, 8),
    ...(rateDecimal === undefined ? {} : { rate_decimal: rateDecimal }),
    // With no ECB or World Bank leg there is no publication date. A requested
    // date dates the result, and with none the pegs are in force as of today.
    rate_date: rateDate || (yearOnly ? String(yearOnly) : (dayDate ?? todayUtc)),
    method: hasPeg
      ? `USD bridge: 1 ${from} = ${f.text} USD${fromPeg?.applies ? ` (legal peg, ${fromPeg.peg.parityAsPublished})` : ""}; 1 ${to} = ${t.text} USD${toPeg?.applies ? ` (legal peg, ${toPeg.peg.parityAsPublished})` : ""}; rate = (${f.text}) / (${t.text}) = ${methodFigure(roundFigure(rate, 8))}`
      : `USD bridge: 1 ${from} = ${methodFigure(fromUsd)} USD; 1 ${to} = ${methodFigure(toUsd)} USD; rate = ${methodFigure(fromUsd)}/${methodFigure(toUsd)} = ${methodFigure(roundFigure(rate, 8))}`,
    precision,
    citations,
    notes,
    legs,
  };
}
