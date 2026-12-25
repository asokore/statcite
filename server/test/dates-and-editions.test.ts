// Dates ahead of the data, and the edition a revision check compares with.
// Found by the audit of 2026-12-16: a near future FX date came back as an old
// rate, a further one as an outage to retry, the year in progress as an annual
// average, and inside an IMF release month the revision check probed the
// edition two steps back.

import { test } from "node:test";
import assert from "node:assert/strict";
import { handleRequest, type Env } from "../src/index.ts";
import { _clearMemCache } from "../src/core/upstream.ts";
import { fxConvert } from "../src/core/fx.ts";
import { verifyStat } from "../src/core/verify.ts";
import { runVerifyClaims } from "../src/tools.ts";
import { nextExpectedWeoEditionLabel } from "../src/core/weo-calendar.ts";
import { ToolError } from "../src/core/types.ts";
import type { Ctx } from "../src/core/types.ts";
import { dmMetadataBody, dmValuesBody, isDataMapperMetadataUrl, isDataMapperValuesUrl } from "./dm-fixtures.ts";

const at = (iso: string): Ctx => ({ baseUrl: "https://statcite.test", now: () => new Date(iso) });
const env = {
  ASSETS: { fetch: async () => new Response("<!doctype html>", { headers: { "content-type": "text/html" } }) },
  BASE_URL: "https://statcite.test",
} as unknown as Env;
const h = { "content-type": "application/json" };

let calls: string[] = [];
function stub(route: (url: string) => Response | undefined) {
  _clearMemCache();
  calls = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
    calls.push(url);
    return route(url) ?? new Response("{}", { status: 404, headers: h });
  }) as typeof fetch;
}

// ——— currency ———

const CURRENCIES = JSON.stringify({ USD: "US Dollar", EUR: "Euro", GBP: "Pound" });
// Frankfurter moves a range that starts on 1 January back to the last rate
// before it and answers 200, so every fixture here opens with that day.
function stubFx(rates: Record<string, Record<string, number>> = { "2025-12-31": { USD: 9 }, "2026-01-02": { USD: 1.1 }, "2026-12-14": { USD: 1.3 } }) {
  stub((url) => {
    if (url.endsWith("/currencies")) return new Response(CURRENCIES, { headers: h });
    if (url.includes("..")) return new Response(JSON.stringify({ rates }), { headers: h });
    if (url.includes("frankfurter")) return new Response(JSON.stringify({ base: "EUR", date: "2026-12-14", rates: { USD: 1.3 } }), { headers: h });
    return undefined;
  });
}
const isFuture = (e: unknown) => e instanceof ToolError && e.code === "out_of_range" && /is in the future/.test(e.message);

test("a future day is refused, near or far, before any rate is fetched", async () => {
  for (const date of ["2026-12-17", "2026-12-31", "2027"]) {
    stubFx();
    await assert.rejects(() => fxConvert(at("2026-12-16T01:00:00Z"), 100, "EUR", "USD", date), isFuture, date);
    assert.equal(calls.filter((u) => !u.endsWith("/currencies")).length, 0, "no rate may be fetched for a future date");
  }
});

test("a future day with an ECB leg and a pegged leg is refused and still names the peg", async () => {
  stubFx();
  await assert.rejects(
    () => fxConvert(at("2026-12-16T01:00:00Z"), 100, "EUR", "BBD", "2026-12-31"),
    (e: unknown) => isFuture(e) && /BBD is fixed to the US dollar/.test((e as Error).message),
  );
});

test("REST answers a future date 422, never as an upstream fault", async () => {
  stubFx();
  const year = new Date().getUTCFullYear() + 1;
  const res = await handleRequest(new Request(`https://statcite.test/v1/fx?amount=100&from=EUR&to=USD&date=${year}`), env);
  assert.equal(res.status, 422);
  assert.equal(((await res.json()) as { error: { code: string } }).error.code, "out_of_range");
});

test("today's date before the ECB publishes gives the last rate and says which day", async () => {
  stubFx();
  const r = await fxConvert(at("2026-12-16T01:00:00Z"), 100, "EUR", "USD", "2026-12-16");
  assert.equal(r.rate_date, "2026-12-14");
  assert.ok(r.notes.some((n) => /which is today\. The latest published ECB reference rate is 2026-12-14/.test(n)), JSON.stringify(r.notes));
});

test("the year in progress is called a year-to-date average, with its dates", async () => {
  stubFx();
  const r = await fxConvert(at("2026-12-16T01:00:00Z"), 100, "EUR", "USD", "2026");
  assert.ok(Math.abs(r.rate - 1.2) < 1e-9);
  assert.match(r.method, /^Year-to-date average .*2 trading days, 2026-01-02 to 2026-12-14/);
  assert.match(r.notes[0], /2026 is not complete/);
  assert.match(r.citations[0].citation_text, /average of 2026-01-02 to 2026-12-14/);
});

test("CONTROL: a finished year is still an annual average with no note", async () => {
  stubFx({ "2024-12-31": { USD: 9 }, "2025-01-02": { USD: 1.0 }, "2025-12-31": { USD: 1.2 } });
  const r = await fxConvert(at("2026-12-16T01:00:00Z"), 100, "EUR", "USD", "2025");
  assert.match(r.method, /^Annual average/);
  assert.ok(Math.abs(r.rate - 1.1) < 1e-9, `a day of the year before got into the average: ${r.rate}`);
  assert.deepEqual(r.notes, []);
});

test("New Year's Day: the new year has no rate yet, and that is not an outage", async () => {
  stubFx({ "2026-12-31": { USD: 1.3 } });
  await assert.rejects(
    () => fxConvert(at("2027-01-01T09:00:00Z"), 100, "EUR", "USD", "2027"),
    (e: unknown) => e instanceof ToolError && e.code === "no_published_data" && /has not published a EUR\/USD reference rate for 2027 yet/.test(e.message),
  );
  // A finished year whose range comes back empty says nothing about "yet".
  stub((url) => new Response(url.endsWith("/currencies") ? CURRENCIES : JSON.stringify({ rates: {} }), { headers: h }));
  await assert.rejects(
    () => fxConvert(at("2027-01-01T09:00:00Z"), 100, "EUR", "USD", "2025"),
    (e: unknown) => e instanceof ToolError && /No ECB daily rates found for EUR\/USD in 2025/.test(e.message),
  );
});

test("no outage on the way to a future date tells the caller to retry", async () => {
  // Every source down. With an ECB pair the currency list fails first, and with
  // no ECB currency the World Bank leg does. Neither can ever have the rate.
  for (const [from, to, date] of [["EUR", "USD", "2027"], ["EUR", "USD", "2026-12-31"], ["JMD", "TTD", "2027"], ["JMD", "TTD", "2026-12-31"], ["BBD", "JMD", "2027"]]) {
    stub((url) => (url.endsWith("/currencies") && from !== "EUR" ? new Response(CURRENCIES, { headers: h }) : new Response("down", { status: 503 })));
    await assert.rejects(() => fxConvert(at("2026-12-16T01:00:00Z"), 1, from, to, date), isFuture, [from, to, date].join(" "));
  }
});

test("CONTROL: the same outage on a past or current date is still an outage", async () => {
  for (const date of ["2025", "2025-06-02", "2026-12-16", undefined]) {
    stub(() => new Response("down", { status: 503 }));
    await assert.rejects(() => fxConvert(at("2026-12-16T01:00:00Z"), 1, "EUR", "USD", date), (e: unknown) => !isFuture(e), String(date));
  }
});

// ——— revision check ———

const MANY = ["BRB", "JAM", "TTO", "GUY", "SUR", "BLZ", "LCA", "GRD", "DMA", "ATG", "VCT", "KNA", "BHS", "HTI", "DOM"];
function stubWeo(opts: { edition: string; imf?: number; dbnomics?: number } = { edition: "October 2026" }) {
  stub((url) => {
    if (isDataMapperMetadataUrl(url)) {
      return new Response(dmMetadataBody({ GGXWDG_NGDP: { label: "Debt", source: `World Economic Outlook (${opts.edition})`, dataset: "WEO" } }), { headers: h });
    }
    if (isDataMapperValuesUrl(url, "GGXWDG_NGDP")) {
      return new Response(dmValuesBody("GGXWDG_NGDP", { ...Object.fromEntries(MANY.map((c) => [c, { "2023": 100, "2031": 80 }])), USA: { "1979": 30, "2023": 121.7, "2024": 122.3, "2031": 142.1 } }), { headers: h });
    }
    if (url.includes("api.imf.org")) return new Response("{}", { status: opts.imf ?? 404, headers: h });
    if (url.includes("db.nomics.world")) return new Response("{}", { status: opts.dbnomics ?? 404, headers: h });
    return undefined;
  });
}
const claim = { indicator: "govt_debt_gdp", country: "USA", period: "2023", claimed_value: 50 };

test("inside a release month the check compares with the edition before the one served", async () => {
  stubWeo({ edition: "October 2026" });
  const v = await verifyStat(at("2026-10-20T12:00:00Z"), claim);
  assert.equal(v.revision_check?.previous_edition, "WEO 2026-04");
  assert.equal(v.revision_check?.next_edition_expected, "April 2027");
  assert.ok(calls.some((u) => u.includes("WEO_2026_APR_VINTAGE")));
});

test("before the new edition is served, the same day compares one step further back", async () => {
  stubWeo({ edition: "April 2026" });
  const v = await verifyStat(at("2026-10-20T12:00:00Z"), claim);
  assert.equal(v.revision_check?.previous_edition, "WEO 2025-10");
  assert.equal(v.revision_check?.next_edition_expected, "October 2026");
});

test("a stale served edition never makes a past month the next release", () => {
  assert.equal(nextExpectedWeoEditionLabel(new Date("2026-12-16T00:00:00Z"), "2026-04"), "April 2027");
  assert.equal(nextExpectedWeoEditionLabel(new Date("2026-12-16T00:00:00Z")), "April 2027");
});

test("a year before WEO history starts is not probed at all", async () => {
  stubWeo();
  const v = await verifyStat(at("2026-12-16T12:00:00Z"), { ...claim, period: "1979" });
  assert.equal(v.verdict, "mismatch");
  assert.equal(v.revision_check, undefined);
  assert.ok(!calls.some((u) => u.includes("api.imf.org") || u.includes("db.nomics.world")));
});

test("only an outage is described as one", async () => {
  stubWeo({ edition: "October 2026", imf: 404, dbnomics: 404 });
  const gone = await verifyStat(at("2026-12-16T12:00:00Z"), claim);
  assert.match(gone.revision_check!.note!, /found no figure for this series/);
  stubWeo({ edition: "October 2026", imf: 503, dbnomics: 404 });
  const down = await verifyStat(at("2026-12-16T12:00:00Z"), claim);
  assert.match(down.revision_check!.note!, /right now/, "the IMF holds the edition and was unreachable, so a retry can help");
});

test("a dead IMF host costs a batch at most four attempt series, because the edition check is optional", async () => {
  stubWeo({ edition: "October 2026", imf: 503, dbnomics: 404 });
  const claims = MANY.map((country) => ({ ...claim, country }));
  await runVerifyClaims(at("2026-12-16T12:00:00Z"), claims);
  const imf = calls.filter((u) => u.includes("api.imf.org")).length;
  assert.ok(imf >= 3 && imf <= 12, `${imf} IMF requests for 15 claims`);
  assert.ok(calls.length < 50, `${calls.length} subrequests, the Workers Free limit is 50`);
});

test("REST does not cache a verdict whose revision check hit an outage", async () => {
  stubWeo({ edition: "October 2026", imf: 503, dbnomics: 503 });
  const q = "https://statcite.test/v1/verify?indicator=govt_debt_gdp&country=USA&period=2023&value=50";
  assert.match((await handleRequest(new Request(q), env)).headers.get("cache-control") ?? "", /no-store/);
  const ok = await handleRequest(new Request(q.replace("value=50", "value=121.7")), env);
  assert.match(ok.headers.get("cache-control") ?? "", /max-age/);
});
