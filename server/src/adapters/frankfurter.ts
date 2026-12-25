// Frankfurter adapter — ECB euro foreign exchange reference rates.
// Canonical host is api.frankfurter.dev (the .app host 301-redirects).

import { fetchJson } from "../core/upstream.ts";
import { byText } from "../core/text.ts";
import { ToolError } from "../core/types.ts";

const BASE = "https://api.frankfurter.dev/v1";

export interface EcbRateResult {
  base: string;
  date: string; // actual working day the rate refers to
  rates: Record<string, number>;
  apiUrl: string;
}

export async function listEcbCurrencies(): Promise<Record<string, string>> {
  return (await fetchJson(`${BASE}/currencies`, { ttlSeconds: 86400 })) as Record<string, string>;
}

/**
 * Rate(s) for a base currency. `date` = YYYY-MM-DD for historical (>= 1999-01-04),
 * otherwise latest. Frankfurter snaps to the nearest previous working day.
 * `todayUtc` keeps today's answer on the short cache: before the ECB publishes,
 * that answer is yesterday's rate, and a week is too long to hold it.
 */
export async function getEcbRates(base: string, symbols: string[], date?: string, todayUtc?: string): Promise<EcbRateResult> {
  if (date && date < "1999-01-04") {
    throw new ToolError(
      "ECB reference rates begin on 1999-01-04. For earlier periods use annual official rates (World Bank series PA.NUS.FCRF).",
      { requested_date: date },
    );
  }
  const path = date ? `/${date}` : "/latest";
  const apiUrl = `${BASE}${path}?base=${encodeURIComponent(base)}&symbols=${symbols.map(encodeURIComponent).join(",")}`;
  const data = (await fetchJson(apiUrl, { ttlSeconds: date && !(todayUtc && date >= todayUtc) ? 604800 : 1800 })) as {
    base?: string;
    date?: string;
    rates?: Record<string, number>;
  };
  if (!data.rates || !data.date) {
    throw new ToolError("Frankfurter returned an unexpected payload", { api_url: apiUrl });
  }
  return { base: data.base ?? base, date: data.date, rates: data.rates, apiUrl };
}

/** Average of ECB daily reference rates for one year (one range request).
 * `yearInProgress` marks the current year: the average still moves daily, so it
 * is cached for an hour, and a year with no rate yet is said to be just that. */
export async function getEcbAnnualAverage(
  base: string,
  symbol: string,
  year: number,
  yearInProgress = false,
): Promise<{ average: number; days: number; values: number[]; firstDate: string; lastDate: string; apiUrl: string }> {
  if (year < 1999) {
    throw new ToolError("ECB reference rates begin in 1999; earlier years use World Bank annual official rates.", { year });
  }
  const apiUrl = `${BASE}/${year}-01-01..${year}-12-31?base=${encodeURIComponent(base)}&symbols=${encodeURIComponent(symbol)}`;
  const data = (await fetchJson(apiUrl, { ttlSeconds: yearInProgress ? 3600 : 604800 })) as { rates?: Record<string, Record<string, number>> };
  // 1 January is never a working day, and Frankfurter answers such a start with
  // the last rate before it, so every range opens with a day of the year before
  // (2025-12-31 for 2026, measured 2026-12-16). In the first days of January
  // that day is all there is.
  const dated = Object.entries(data.rates ?? {})
    .filter(([day, d]) => day.startsWith(`${year}-`) && typeof d[symbol] === "number")
    .sort(([a], [b]) => byText(a, b));
  const values = dated.map(([, d]) => d[symbol]);
  if (values.length === 0) {
    throw new ToolError(
      yearInProgress
        ? `The ECB has not published a ${base}/${symbol} reference rate for ${year} yet. The first one comes on the year's first working day. Omit 'date' for the latest rate.`
        : `No ECB daily rates found for ${base}/${symbol} in ${year}.`,
      { year },
      "no_published_data",
    );
  }
  // values are the daily figures as received, kept so fx.ts can take their
  // exact decimal average for rate_decimal.
  return { average: values.reduce((a, b) => a + b, 0) / values.length, days: values.length, values, firstDate: dated[0][0], lastDate: dated[dated.length - 1][0], apiUrl };
}
