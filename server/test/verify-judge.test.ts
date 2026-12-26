// verify_stat verdict engine: judge() bands, projection flagging, diagnostics, period normalization.

import test from "node:test";
import assert from "node:assert/strict";
import type { Ctx } from "../src/core/types.ts";
import { verifyStat, judge, normalizePeriod } from "../src/core/verify.ts";
import { _clearMemCache } from "../src/core/upstream.ts";
import { dmValuesBody, isDataMapperValuesUrl, isDataMapperMetadataUrl, STANDARD_DM_METADATA, DM_CODES } from "./dm-fixtures.ts";

const ctx: Ctx = { baseUrl: "https://statcite.test" };

function dbnBody(datasetCode: string, seriesCode: string, seriesName: string, periods: string[], values: Array<number | null>, frequency = "annual"): string {
  return JSON.stringify({
    provider: { name: "International Monetary Fund" },
    dataset: { code: datasetCode, name: "Test dataset" },
    series: {
      docs: [
        {
          "@frequency": frequency,
          dataset_code: datasetCode,
          dataset_name: "Test dataset",
          provider_code: "IMF",
          series_code: seriesCode,
          series_name: seriesName,
          period: periods,
          value: values,
        },
      ],
    },
  });
}

type Route = { test: (url: string) => boolean; body: () => string };

const routes: Route[] = [
  {
    test: (u) => u.includes("api.db.nomics.world") && u.includes("GGXWDG_NGDP"),
    body: () =>
      dbnBody(
        "WEO:2025-04",
        "BRB.GGXWDG_NGDP.pcent_gdp",
        "Barbados – General government gross debt (GGXWDG_NGDP) – Percent of GDP",
        ["2022", "2023", "2024", "2025", "2026", "2027"],
        [122.5, 115.3, 105.9, 101.4, 98.0, 95.2],
      ),
  },
  { test: (u) => isDataMapperMetadataUrl(u), body: () => STANDARD_DM_METADATA },
  {
    test: (u) => isDataMapperValuesUrl(u, DM_CODES.govt_debt_gdp),
    body: () =>
      // Current-vintage (April 2026 edition, horizon 2031 -> boundary 2026):
      // govt_debt_gdp is now DataMapper-primary, so this is what verify_stat
      // actually serves against, not the DBnomics fixture above.
      dmValuesBody(DM_CODES.govt_debt_gdp, {
        // Horizon through 2031 (edition year 2026 + 5) so the projection boundary
        // is 2026 without relying on the calendar-clamp fallback.
        BRB: {
          "2022": 122.5, "2023": 115.3, "2024": 105.9, "2025": 101.4,
          "2026": 98.0, "2027": 95.2, "2028": 93.0, "2029": 91.5, "2030": 90.2, "2031": 89.0,
        },
      }),
  },
  {
    test: (u) => u.includes("api.db.nomics.world") && u.includes("TESTQ"),
    body: () => dbnBody("TESTQ", "USA.GDP", "Test quarterly level series", ["2023-Q4", "2024-Q1", "2024-Q2"], [100.0, 105.5, 107.0], "quarterly"),
  },
  {
    test: (u) => u.includes("api.db.nomics.world") && u.includes("TESTM"),
    body: () => dbnBody("TESTM", "USA.CPI", "Test monthly index series", ["2024-04", "2024-05"], [3.2, 3.4], "monthly"),
  },
  {
    test: (u) => u.includes("api.db.nomics.world") && u.includes("TESTL"),
    body: () => dbnBody("TESTL", "USA.NGDPD", "Gross domestic product, current prices – U.S. dollars", ["2024"], [1.85]),
  },
  {
    test: (u) => u.includes("api.db.nomics.world") && u.includes("TESTF"),
    body: () => dbnBody("TESTF", "USA.GGXCNL", "General government net lending/borrowing – Percent of GDP", ["2024"], [-4.5]),
  },
  {
    // Flat except for one year, so a correct claim also "matches" its
    // neighbours. The adjacent-year diagnostic must stay silent here.
    test: (u) => u.includes("api.db.nomics.world") && u.includes("FLAT"),
    body: () =>
      dbnBody("FLAT", "FLAT.Q", "Flat test rate – Percent", ["2020", "2021", "2022", "2023", "2024"], [2.0, 7.5, 2.0, 2.0, 2.0]),
  },
];

function installLocalFetchStub(): void {
  _clearMemCache();
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const route = routes.find((r) => r.test(url));
    if (!route) return new Response(JSON.stringify({ error: "no fixture for " + url }), { status: 599 });
    return new Response(route.body(), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}

installLocalFetchStub();

const noTol = {};

test("judge percent-kind: absolute band arms unchanged for small magnitudes", () => {
  assert.equal(judge(5, 5, true, noTol).verdict, "match");
  assert.equal(judge(5.05, 5, true, noTol).verdict, "match");
  assert.equal(judge(5.2, 5, true, noTol).verdict, "close");
  assert.equal(judge(5.5, 5, true, noTol).verdict, "mismatch");
  assert.equal(judge(2.55, 2.5, true, noTol).verdict, "match");
  assert.equal(judge(2.8, 2.5, true, noTol).verdict, "close");
  assert.equal(judge(3.5, 2.5, true, noTol).verdict, "mismatch");
});

test("judge percent-kind: relative band arms rescue large-magnitude ratios", () => {
  assert.equal(judge(252, 251.2, true, noTol).verdict, "match");
  assert.equal(judge(200.9, 200, true, noTol).verdict, "match");
  assert.equal(judge(203, 200, true, noTol).verdict, "close");
  assert.equal(judge(206, 200, true, noTol).verdict, "mismatch");
});

test("judge percent-kind: Japan debt 255 vs official 251.2 is close, not mismatch", () => {
  const r = judge(255, 251.2, true, noTol);
  assert.equal(r.verdict, "close");
  assert.match(r.why, /relative/);
});

test("judge: official = 0 uses the absolute guard only", () => {
  assert.equal(judge(0.03, 0, true, noTol).verdict, "close", "never a match without the caller's own tolerance");
  // The documented 0.3 pp band. 0.2 was a mismatch until 1.18.2.
  assert.equal(judge(0.2, 0, true, noTol).verdict, "close");
  assert.equal(judge(0.4, 0, true, noTol).verdict, "mismatch");
  assert.equal(judge(0.03, 0, false, noTol).verdict, "close");
});

test("judge level-kind: relative bands unchanged", () => {
  assert.equal(judge(1004, 1000, false, noTol).verdict, "match");
  assert.equal(judge(1030, 1000, false, noTol).verdict, "close");
  assert.equal(judge(1200, 1000, false, noTol).verdict, "mismatch");
});

test("judge: caller tolerances still override defaults", () => {
  assert.equal(judge(110, 100, false, { tolerance_pct: 15 }).verdict, "match");
  assert.equal(judge(105, 100, true, { tolerance_abs: 2 }).verdict, "close");
});

test("verify_stat flags WEO projection periods with is_projection + qualified explanation", async () => {
  // govt_debt_gdp is DataMapper-primary: boundary = payload horizon (2031) - 5 = 2026.
  const r = await verifyStat(ctx, { indicator: "govt_debt_gdp", country: "BRB", period: "2026", claimed_value: 98.0 });
  assert.equal(r.verdict, "match");
  assert.equal(r.is_projection, true);
  assert.match(r.explanation, /vs official \(IMF WEO projection\) 98/);
  assert.ok(r.citation.citation_text);
});

test("verify_stat leaves outturn periods unqualified", async () => {
  const r = await verifyStat(ctx, { indicator: "govt_debt_gdp", country: "BRB", period: "2023", claimed_value: 115.3 });
  assert.equal(r.verdict, "match");
  assert.equal(r.is_projection, false);
  assert.match(r.explanation, /vs official 115\.3/);
});

test("verify_stat diagnostics: trillions scale confusion", async () => {
  const r = await verifyStat(ctx, { indicator: "dbnomics/IMF/TESTL/USA.NGDPD", period: "2024", claimed_value: 1.85e12 });
  assert.equal(r.verdict, "mismatch");
  assert.ok(r.diagnostics.some((d) => /trillions/.test(d)), JSON.stringify(r.diagnostics));
});

test("verify_stat diagnostics: sign flip on fiscal balance", async () => {
  const r = await verifyStat(ctx, { indicator: "dbnomics/IMF/TESTF/USA.GGXCNL", period: "2024", claimed_value: 4.5 });
  assert.equal(r.verdict, "mismatch");
  assert.ok(r.diagnostics.some((d) => /opposite sign/.test(d)), JSON.stringify(r.diagnostics));
});

test("normalizePeriod: quarterly and monthly spellings", () => {
  assert.equal(normalizePeriod("2024Q1"), "2024-Q1");
  assert.equal(normalizePeriod("2024-Q1"), "2024-Q1");
  assert.equal(normalizePeriod("2024 Q1"), "2024-Q1");
  assert.equal(normalizePeriod("2024-1"), "2024-01");
  assert.equal(normalizePeriod("2024-0"), "2024-0");
  assert.equal(normalizePeriod("2024q3"), "2024-Q3");
  assert.equal(normalizePeriod("202405"), "2024-05");
  assert.equal(normalizePeriod("2024"), "2024");
  assert.equal(normalizePeriod("2024-05"), "2024-05");
});

test("verify_stat matches quarterly claims regardless of period spelling", async () => {
  for (const period of ["2024Q1", "2024-Q1", "2024 Q1"]) {
    const r = await verifyStat(ctx, { indicator: "dbnomics/IMF/TESTQ/USA.GDP", period, claimed_value: 105.5 });
    assert.equal(r.verdict, "match", `period spelling '${period}'`);
    assert.equal(r.official_value, 105.5);
    assert.equal(r.period, "2024-Q1");
  }
});

test("verify_stat matches YYYYMM claims against monthly labels", async () => {
  const r = await verifyStat(ctx, { indicator: "dbnomics/IMF/TESTM/USA.CPI", period: "202405", claimed_value: 3.4 });
  assert.equal(r.verdict, "match");
  assert.equal(r.official_value, 3.4);
  assert.equal(r.period, "2024-05");
});

test("judge: a sign-reversed percent claim is never a match", () => {
  // Near zero the absolute band straddles zero. Before this guard, a claimed
  // 0.04% inflation was graded "match" against an official -0.013%, in a payload
  // that also reported a relative difference of 403%.
  assert.notEqual(judge(0.03, -0.03, true, noTol).verdict, "match");
  assert.notEqual(judge(-0.02, 0.03, true, noTol).verdict, "match");
  assert.notEqual(judge(0.04, -0.0132025387515946, true, noTol).verdict, "match");
  assert.match(judge(0.03, -0.03, true, noTol).why, /signs disagree/);

  // The band itself is untouched for same-sign pairs.
  assert.equal(judge(0.2, 0.15, true, noTol).verdict, "match");
  assert.equal(judge(5.05, 5, true, noTol).verdict, "match");
  // A claim written as zero asserts no direction.
  assert.equal(judge(0, -0.03, true, noTol).verdict, "match");
  // Level kinds are judged relatively and are unaffected.
  assert.equal(judge(0.03, -0.03, false, noTol).verdict, "mismatch");
  // A caller who states a tolerance has stated their own band.
  assert.equal(judge(0.03, -0.03, true, { tolerance_abs: 2 }).verdict, "match");
});

test("the adjacent-year diagnostic only fires when the neighbour fits BETTER", async () => {
  _clearMemCache();
  // Every year is 2.0 except 2021, so a correct 2.0 claim for 2022 "matches" its
  // neighbours as well as its own year. Saying the year may be misattributed
  // there is wrong: on three real World Bank series this fired on 36% to 43% of
  // exactly-correct claims.
  const exact = await verifyStat(ctx, {
    indicator: "dbnomics/IMF/FLAT:latest/FLAT.Q",
    period: "2022",
    claimed_value: 2.0,
  });
  assert.equal(exact.verdict, "match");
  assert.deepEqual(exact.diagnostics.filter((d) => /may be misattributed/.test(d)), []);

  // A claim that really belongs to the neighbour still gets the diagnostic.
  const misfiled = await verifyStat(ctx, {
    indicator: "dbnomics/IMF/FLAT:latest/FLAT.Q",
    period: "2022",
    claimed_value: 7.5,
  });
  assert.ok(misfiled.diagnostics.some((d) => /matches the 2021 figure/.test(d)), JSON.stringify(misfiled.diagnostics));

  // Nearer to the neighbour, and still nowhere near it.
  const neither = await verifyStat(ctx, { indicator: "dbnomics/IMF/FLAT:latest/FLAT.Q", period: "2022", claimed_value: 20 });
  assert.equal(neither.verdict, "mismatch");
  assert.deepEqual(neither.diagnostics.filter((d) => /may be misattributed/.test(d)), []);
});
