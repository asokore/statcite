// The IMF gives a fiscal year one calendar label, and the direction differs by
// economy. Barbados 2024 is FY2023/24 and Jamaica 2024 is FY2024/25. Both were
// served as plain "2024" until 2026-12-16. The same audit found three further
// gaps covered here: IMF groups refused as unpublished, snapshot rows called
// missing that get_indicator serves, and a citation to a discontinued dataset.

import { test } from "node:test";
import assert from "node:assert/strict";
import { _clearMemCache } from "../src/core/upstream.ts";
import { handleRequest } from "../src/index.ts";
import { IMF_YEAR_BASIS, imfFiscalYearOf, imfYearBasisNote } from "../src/core/imf-year-basis.ts";
import { IMF_VINTAGE_FLOWS, getIndicator } from "../src/core/series.ts";
import { countrySnapshot } from "../src/core/snapshot.ts";
import { verifyStat } from "../src/core/verify.ts";
import { INDICATORS } from "../src/core/indicators.ts";
import type { Ctx } from "../src/core/types.ts";
import { ToolError } from "../src/core/types.ts";
import { dmValuesBody, isDataMapperMetadataUrl, STANDARD_DM_METADATA } from "./dm-fixtures.ts";

const ctx = (): Ctx => ({ baseUrl: "https://statcite.test", now: () => new Date("2026-07-25T12:00:00Z") });
const WB_EMPTY = JSON.stringify([{ page: 0, pages: 0, per_page: 0, total: 0 }, null]);

const IMF: Record<string, Record<string, Record<string, number>>> = {
  GGXWDG_NGDP: {
    BRB: { "2023": 104.1, "2024": 98.9, "2026": 92.1, "2031": 70.2 },
    JAM: { "2023": 72.1, "2024": 65.2, "2026": 60.1, "2031": 50.2 },
    GUY: { "2023": 26.7, "2024": 24.3, "2026": 29.1, "2031": 33.2 },
    EURO: { "2023": 86.3, "2024": 86.3, "2026": 88, "2031": 90.1 },
    EU: { "2024": 81.6, "2031": 85.1 },
    WEOWORLD: { "2024": 91.9, "2031": 99.4 },
  },
  NGDP_RPCH: { EURO: { "2024": 0.9, "2031": 1.1 }, GRD: { "2024": 3.9, "2031": 2.7 }, TWN: { "2024": 5.3, "2025": 8.8, "2026": 4.1, "2031": 2.4 } },
  BCA_NGDPD: { TWN: { "2024": 14.1, "2025": 15.2, "2031": 12.2 }, BRB: { "2024": -6.1, "2025": -6.4, "2031": -5 } },
  GGR_G01_GDP_PT: { EURO: { "2024": 46.2, "2031": 46.1 } },
};

let calls: string[] = [];
function stub(opts: { imfDown?: boolean; wbDown?: boolean; dbnomics?: number } = {}) {
  _clearMemCache();
  calls = [];
  const h = { "content-type": "application/json" };
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
    calls.push(url);
    if (url.includes("api.worldbank.org")) return opts.wbDown ? new Response("down", { status: 503 }) : new Response(WB_EMPTY, { headers: h });
    if (url.includes("db.nomics.world")) return new Response("{}", { status: opts.dbnomics ?? 404, headers: h });
    if (url.includes("imf.org/external/datamapper")) {
      if (opts.imfDown) return new Response("down", { status: 503 });
      if (isDataMapperMetadataUrl(url)) return new Response(STANDARD_DM_METADATA, { headers: h });
      const code = url.split("/v1/")[1];
      return new Response(dmValuesBody(code, IMF[code] ?? {}), { headers: h });
    }
    return new Response("{}", { status: 599, headers: h });
  }) as typeof fetch;
}

test("the two directions give the two different fiscal years", () => {
  assert.equal(imfFiscalYearOf("imf/GGXWDG_NGDP", "BRB", "2024"), "FY2023/24");
  assert.equal(imfFiscalYearOf("imf/GGXWDG_NGDP", "JAM", "2024"), "FY2024/25");
  assert.equal(imfFiscalYearOf("imf/GGXWDG_NGDP", "TTO", "2000"), "FY1999/00");
  assert.equal(imfFiscalYearOf("imf/GGXWDG_NGDP", "IND", "1999"), "FY1999/00");
});

test("every IMF id shape resolves, and the economy can come from the id alone", () => {
  for (const id of ["dbnomics/IMF/WEO:2026-04/BRB.GGXWDG_NGDP.pcent_gdp", "imf-sdmx/WEO_2026_APR_VINTAGE/BRB.GGXCNL_NGDP.A"]) {
    assert.equal(imfFiscalYearOf(id, undefined, "2024"), "FY2023/24", id);
  }
  assert.equal(imfFiscalYearOf("imf/GGR_G01_GDP_PT", "BRB", "2024"), "FY2023/24");
});

test("CONTROL: no fiscal year is claimed where the IMF does not state one", () => {
  // Calendar-year economies, other sources, and subjects filed by calendar year.
  assert.equal(imfFiscalYearOf("imf/GGXWDG_NGDP", "GUY", "2024"), undefined);
  assert.equal(imfFiscalYearOf("worldbank/GC.DOD.TOTL.GD.ZS", "BRB", "2024"), undefined);
  assert.equal(imfFiscalYearOf("imf/NGDP_RPCH", "BRB", "2024"), undefined, "Barbados growth is on calendar years");
  assert.equal(imfFiscalYearOf("imf/GGXWDG_NGDP", "BRB", "2024-Q1"), undefined);
  // Weighted averages of two fiscal years, or a mapping the IMF leaves unstated.
  for (const iso of ["ZAF", "SGP", "AFG", "HKG", "THA", "RWA"]) assert.equal(IMF_YEAR_BASIS[iso], undefined, iso);
});

test("a new dated edition forces a re-read of the year-basis table", () => {
  // The table was read from exactly these two editions. Adding a third to the
  // flows map fails here until the metadata has been read again.
  assert.deepEqual(Object.keys(IMF_VINTAGE_FLOWS).sort(), ["2025-10", "2026-04"]);
});

test("get_indicator and verify say which fiscal year a Barbados figure covers", async () => {
  stub();
  const s = await getIndicator(ctx(), "govt_debt_gdp", "BRB", { limit: 1 });
  const note = s.notes.find((n) => /by fiscal year/.test(n));
  assert.match(note ?? "", /Barbados by fiscal year \(April to March\) and labels each with the year it ends\. Here 2024 is FY2023\/24\./);
  const v = await verifyStat(ctx(), { indicator: "govt_debt_gdp", country: "BRB", period: "2024", claimed_value: 98.9 });
  assert.equal(v.verdict, "match");
  assert.match(v.explanation, /The IMF's 2024 here is fiscal year FY2023\/24\.$/);
  const j = await verifyStat(ctx(), { indicator: "govt_debt_gdp", country: "JAM", period: "2024", claimed_value: 65.2 });
  assert.match(j.explanation, /fiscal year FY2024\/25\.$/);
});

test("CONTROL: a calendar-year economy gets no fiscal-year wording", async () => {
  stub();
  const v = await verifyStat(ctx(), { indicator: "govt_debt_gdp", country: "GUY", period: "2024", claimed_value: 24.3 });
  assert.equal(v.verdict, "match");
  assert.doesNotMatch(JSON.stringify(v), /fiscal year/i);
});

test("the IMF's euro area, European Union and World fiscal figures are served, and named as the IMF's group", async () => {
  stub();
  for (const [name, value] of [["euro area", 86.3], ["European Union", 81.6], ["World", 91.9]] as const) {
    const s = await getIndicator(ctx(), "govt_debt_gdp", name, { limit: 1 });
    assert.equal(s.observations.at(-1)!.value, value, name);
    assert.ok(s.notes.some((n) => /IMF's own figure for the group it names/.test(n)), name);
  }
  assert.equal((await getIndicator(ctx(), "govt_revenue_gdp", "euro area", { limit: 1 })).observations.at(-1)!.value, 46.2);
});

test("a group the IMF does not publish is an absence even while DBnomics is throttled", async () => {
  stub({ dbnomics: 429 });
  await assert.rejects(
    () => getIndicator(ctx(), "govt_revenue_gdp", "World"),
    (e: unknown) => e instanceof ToolError && e.code !== "upstream_unavailable" && (e.details as { no_published_data?: boolean })?.no_published_data === true,
  );
  assert.equal(calls.filter((u) => u.includes("db.nomics.world")).length, 0, "DBnomics holds no WEO groups, so it is not asked");
});

test("CONTROL: a World Bank region never borrows an IMF group", async () => {
  stub();
  await assert.rejects(() => getIndicator(ctx(), "govt_debt_gdp", "LCN"), ToolError);
});

test("country_snapshot serves the IMF growth and current account get_indicator serves", async () => {
  stub();
  const snap = await countrySnapshot(ctx(), "TWN");
  const growth = snap.indicators.find((i) => i.indicator === "gdp_growth");
  const direct = await getIndicator(ctx(), "gdp_growth", "TWN", { limit: 1 });
  assert.deepEqual([growth?.period, growth?.value], [direct.observations.at(-1)!.period, direct.observations.at(-1)!.value]);
  assert.match(growth!.citation.source, /International Monetary Fund/);
  assert.ok(!snap.missing.includes("gdp_growth") && !snap.missing.includes("current_account_gdp"));
  assert.ok(snap.missing.includes("population"), "a key with no IMF source stays missing");
  assert.ok(snap.fallback_indicators?.includes("gdp_growth"));
  assert.ok(snap.notes.some((n) => /so the IMF's is shown, as in get_indicator/.test(n)));
  assert.ok(!snap.notes.some((n) => /IMF's own figure for the group/.test(n)), "Taiwan is not a group");
});

test("an IMF group figure in a snapshot keeps the group caveat", async () => {
  stub();
  const snap = await countrySnapshot(ctx(), "EMU");
  assert.equal(snap.indicators.find((i) => i.indicator === "gdp_growth")?.value, 0.9);
  assert.equal(snap.notes.filter((n) => /IMF's own figure for the group/.test(n)).length, 1);
});

test("a snapshot with IMF rows never says everything came from the regional central bank", async () => {
  stub();
  const snap = await countrySnapshot(ctx(), "GRD");
  assert.equal(snap.indicators.find((i) => i.indicator === "gdp_growth")?.value, 3.9);
  assert.ok(!snap.notes.some((n) => /everything here comes from the regional central bank/.test(n)), snap.notes.join("\n"));
});

test("an IMF figure standing where the World Bank holds nothing is cacheable", async () => {
  // The World Bank answered, so nothing is expected to come back later.
  stub();
  const res = await handleRequest(new Request("https://statcite.test/v1/snapshot/TWN"), { BASE_URL: "https://statcite.test" } as never);
  const body = (await res.json()) as { fallback_indicators?: string[]; sources_unavailable?: unknown };
  assert.equal(body.sources_unavailable, undefined);
  assert.ok(body.fallback_indicators?.includes("gdp_growth"), "still disclosed");
  assert.ok(!body.fallback_indicators?.includes("govt_debt_gdp"));
  assert.match(res.headers.get("cache-control") ?? "", /max-age=3600/);
});

test("an IMF outage leaves the snapshot rows missing and says why", async () => {
  stub({ imfDown: true });
  await assert.rejects(() => countrySnapshot(ctx(), "TWN"), (e: unknown) => e instanceof ToolError && e.code === "upstream_unavailable");
});

test("after a World Bank outage the IMF does not stand in", async () => {
  stub({ wbDown: true });
  const snap = await countrySnapshot(ctx(), "BRB");
  assert.ok(snap.missing.includes("current_account_gdp"));
  assert.ok(!calls.some((u) => u.endsWith("/BCA_NGDPD")));
});

test("an SDMX indicator's human link names the dataset its values come from", () => {
  // euro_area_hicp read the HICP flow and cited the discontinued ICP page,
  // which shows a different December 2025 figure and nothing for 2026.
  const ecb = INDICATORS.filter((d) => d.sdmx?.provider === "ECB");
  assert.ok(ecb.length > 0);
  for (const d of ecb) assert.ok(d.sdmx!.sourceUrl.includes(`/datasets/${d.sdmx!.flow}/`), `${d.key}: ${d.sdmx!.sourceUrl}`);
});

test("the note is silent about months where the reporting year moved", () => {
  const n = imfYearBasisNote("imf/GGXWDG_NGDP", { iso3: "MMR", name: "Myanmar" }, "2024");
  assert.match(n ?? "", /Myanmar by fiscal year and labels each with the year it ends\. Here 2024 is FY2023\/24\./);
});
