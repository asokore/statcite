// IMF first-party dated WEO vintages (api.imf.org, SDMX 3.0).
//
// This source exists to close a live degradation: on 2026-08-10 the revision
// probe reported status "unavailable" for the WEO 2025-10 edition purely
// because DBnomics had not ingested it, while the IMF served that exact
// vintage directly. So the dated-vintage chain is IMF-first, DBnomics-second.
//
// The two tests that matter most here are the SILENT-FAILURE guards. Both
// failure modes were observed live on the real endpoint, and both produce a
// wrong-but-plausible answer rather than an error:
//
//   1. Dimension values carry `value`, not `id`. Reading `id` yields undefined
//      for every period, the period filter drops them all, and a 200 carrying
//      51 real observations becomes a silently EMPTY series.
//   2. A well-formed key in the WRONG dimension order returns HTTP 200 with no
//      `series` key at all — no 404, no error. Left unguarded that becomes an
//      honest-looking "the IMF publishes nothing for this country".
//
// Fixture bodies are abridged copies of real responses captured 2026-08-10,
// preserving the `data` envelope, the `structures` ARRAY, the string values
// and the `value`-keyed periods. Self-contained stub, like sdmx.test.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import { handleRequest, type Env } from "../src/index.ts";
import { _clearMemCache } from "../src/core/upstream.ts";
import { IMF_VINTAGE_FLOWS, imfLatestActualNote, previousEditionObservations, requireCountry, weoCountryCode } from "../src/core/series.ts";
import { getIndicatorDef } from "../src/core/indicators.ts";

/** Real IMF SDMX 3.0 shape: `data` envelope, `structures` array, string obs
 * values, and periods keyed by `value` (NOT `id`). */
function imfVintageBody(periods: string[], values: string[], latestActual?: string): string {
  return JSON.stringify({
    meta: {},
    data: {
      dataSets: [
        {
          structure: 0,
          action: "Replace",
          series: {
            "0:0:0": {
              attributes: [0, 0, 0, "9/30/2025"],
              observations: Object.fromEntries(values.map((v, i) => [String(i), [v]])),
            },
          },
          // COUNTRY x INDICATOR group, as `attributes=all` returns it.
          ...(latestActual ? { dimensionGroupAttributes: { "0:0::": [[latestActual]] } } : {}),
        },
      ],
      structures: [
        {
          dataSets: [0],
          dimensions: {
            series: [
              { id: "COUNTRY", keyPosition: 0, values: [{ id: "USA" }] },
              { id: "INDICATOR", keyPosition: 1, values: [{ id: "NGDP_RPCH" }] },
              { id: "FREQUENCY", keyPosition: 2, values: [{ id: "A" }] },
            ],
            // The whole point: `value`, not `id`.
            observation: [{ id: "TIME_PERIOD", keyPosition: 3, values: periods.map((p) => ({ value: p })) }],
          },
          measures: { observation: [{ id: "OBS_VALUE" }] },
          ...(latestActual ? { attributes: { dimensionGroup: [{ id: "LATEST_ACTUAL_ANNUAL_DATA" }] } } : {}),
        },
      ],
    },
  });
}

/** The wrong-key-order response, verified live: 200, dataSets present, NO
 * series key, and every dimension value list empty. */
function imfEmptyBody(): string {
  return JSON.stringify({
    meta: {},
    data: {
      dataSets: [{ structure: 0, action: "Replace" }],
      structures: [
        {
          dataSets: [0],
          dimensions: {
            series: [
              { id: "COUNTRY", keyPosition: 0, values: [] },
              { id: "INDICATOR", keyPosition: 1, values: [] },
              { id: "FREQUENCY", keyPosition: 2, values: [] },
            ],
            observation: [{ id: "TIME_PERIOD", keyPosition: 3, values: [] }],
          },
          measures: { observation: [{ id: "OBS_VALUE" }] },
        },
      ],
    },
  });
}

/** A DBnomics dated-WEO body, so the fallback leg can be exercised. */
function dbnomicsBody(periods: string[], values: number[]): string {
  return JSON.stringify({
    series: {
      docs: [
        {
          provider_code: "IMF",
          dataset_code: "WEO:2025-10",
          dataset_name: "World Economic Outlook",
          series_code: "USA.NGDP_RPCH.pcent_change",
          series_name: "United States – Real GDP growth",
          period: periods,
          value: values,
        },
      ],
    },
  });
}

const env: Env = {
  ASSETS: { fetch: async () => new Response("site") },
  BASE_URL: "https://statcite.com",
} as unknown as Env;

let calls: string[] = [];

function installStub(opts: { imf?: string; imfStatus?: number; dbnomics?: string; dbnomicsStatus?: number } = {}): void {
  _clearMemCache();
  calls = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push(url);
    if (url.includes("api.imf.org")) {
      return new Response(
        opts.imf ?? imfVintageBody(["2022", "2023", "2024"], ["2.524", "2.935", "2.793"]),
        { status: opts.imfStatus ?? 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.includes("api.db.nomics.world")) {
      return new Response(opts.dbnomics ?? dbnomicsBody(["2022", "2023", "2024"], [1.94, 2.89, 2.8]), {
        status: opts.dbnomicsStatus ?? 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ error: "unstubbed " + url }), { status: 599 });
  }) as typeof fetch;
}

async function mcpTool(name: string, args: Record<string, unknown>): Promise<{ payload: any; isError: boolean }> {
  const res = await handleRequest(
    new Request("https://statcite.com/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    }),
    env,
  );
  const rpc: any = await res.json();
  let payload: any;
  try {
    payload = JSON.parse(rpc?.result?.content?.[0]?.text ?? "null");
  } catch {
    payload = rpc?.result?.content?.[0]?.text;
  }
  return { payload, isError: Boolean(rpc?.result?.isError) };
}

// An as_of date inside 2026-01 resolves to the WEO 2025-10 edition on the
// conservative May 1 / Nov 1 calendar. Pinning the edition through as_of keeps
// every test below independent of the wall clock — deriving it from "today"
// would make these tests start exercising a different edition in November 2026
// and quietly stop testing the IMF leg at all.
const AS_OF_2025_10 = "2026-01-15";

test("the pinned edition these tests exercise is one the IMF vintage map covers", () => {
  assert.ok(
    IMF_VINTAGE_FLOWS["2025-10"],
    "IMF_VINTAGE_FLOWS lost its 2025-10 entry — the tests below would silently fall through to DBnomics and stop testing the IMF leg",
  );
});

test("dated vintage is served from the IMF first, and DBnomics is never called", async () => {
  installStub();
  const { payload, isError } = await mcpTool("verify_stat", {
    indicator: "gdp_growth",
    country: "USA",
    period: "2023",
    claimed_value: 2.935,
    as_of: AS_OF_2025_10,
  });
  assert.equal(isError, false, JSON.stringify(payload));
  assert.equal(payload.official_value, 2.935, "should be the IMF's own vintage value, not DBnomics's 2.89");
  assert.ok(
    calls.some((u) => u.includes("api.imf.org")),
    `expected an api.imf.org call, got: ${JSON.stringify(calls)}`,
  );
  assert.ok(
    !calls.some((u) => u.includes("api.db.nomics.world")),
    `DBnomics must not be called when the IMF serves the vintage, got: ${JSON.stringify(calls)}`,
  );
  assert.equal(payload.citation.source, "International Monetary Fund");
  assert.match(payload.citation.dataset, /World Economic Outlook, October 2025 vintage/);
  // The IMF's terms specify the attribution shape: database name AND link.
  assert.match(payload.citation.attribution, /^Source: International Monetary Fund, .+, https?:\/\//);
  // Provenance note must name the source that ACTUALLY served. gdp_growth's
  // live primary is World Bank, so the source-changed note fires — and it must
  // say first-party api.imf.org here, not the hardcoded "(via DBnomics)" that
  // misattributed provenance in production on 2026-08-10.
  const notes = JSON.stringify(payload.notes ?? []);
  assert.match(notes, /first-party, api\.imf\.org/);
  assert.ok(!notes.includes("via DBnomics"), `note still misattributes to DBnomics: ${notes}`);
});

test("GUARD: `value`-keyed periods parse — an id-only reader would return a silently empty series", async () => {
  // Assert PERIOD ALIGNMENT, not observation count. An id-only reader empties
  // the IMF series, the chain falls back to DBnomics, and DBnomics returns the
  // same three periods — so a count-only assertion passes while the guard is
  // broken (verified by mutation, 2026-08-10). The two fixtures deliberately
  // disagree per period (IMF 2022 = 2.524, DBnomics 2022 = 1.94), so pinning
  // one year proves the right periods were bound to the right values.
  installStub();
  const { payload, isError } = await mcpTool("verify_stat", {
    indicator: "gdp_growth",
    country: "USA",
    period: "2022",
    claimed_value: 2.524,
    as_of: AS_OF_2025_10,
  });
  assert.equal(isError, false, JSON.stringify(payload));
  assert.equal(
    payload.official_value,
    2.524,
    "the 2022 observation did not carry the IMF's 2022 value — periods failed to bind, so the adapter is reading `id` instead of `value`",
  );
  assert.equal(payload.citation.source, "International Monetary Fund");
  assert.match(payload.citation.dataset, /October 2025 vintage/);
  assert.ok(
    !calls.some((u) => u.includes("api.db.nomics.world")),
    "fell through to DBnomics — the IMF series parsed empty",
  );
});

test("GUARD: 200-with-no-series is a malformed key, never an absence of published data", async () => {
  // The IMF returns this for a wrong dimension order. If it were reported as
  // no_published_data, one transposed key would become a confident false claim
  // that the IMF publishes nothing for the country.
  installStub({ imf: imfEmptyBody() });
  const { payload, isError } = await mcpTool("verify_stat", {
    indicator: "gdp_growth",
    country: "USA",
    period: "2023",
    claimed_value: 2.89,
    as_of: AS_OF_2025_10,
  });
  // It must fall through to DBnomics rather than claim absence...
  assert.ok(
    calls.some((u) => u.includes("api.db.nomics.world")),
    "an empty IMF response must fall through to DBnomics, not end the chain",
  );
  assert.equal(isError, false, JSON.stringify(payload));
  assert.equal(payload.official_value, 2.89, "should now be DBnomics's value");
  // ...and nothing anywhere in the response may call this a coverage fact.
  assert.ok(
    !/no_published_data/.test(JSON.stringify(payload)),
    "an empty-series response was reported as a no-published-data coverage fact",
  );
});

// Each edition's own year is the first projection year, on both dated flows.
for (const [asOf, edition] of [["2026-01-15", "2025-10"], ["2026-05-15", "2026-04"]] as const) {
  const boundary = Number(edition.slice(0, 4));
  const at = (y: number) => String(y);
  const body = () => imfVintageBody([at(boundary - 1), at(boundary), at(boundary + 1)], ["2.1", "2.2", "2.3"]);

  test(`WEO ${edition} from the IMF: the edition year onward is a projection, never an actual`, async () => {
    for (const [year, value, projection] of [[boundary - 1, 2.1, false], [boundary, 2.2, true], [boundary + 1, 2.3, true]] as const) {
      installStub({ imf: body() });
      const { payload, isError } = await mcpTool("verify_stat", {
        indicator: "gdp_growth", country: "USA", period: at(year), claimed_value: value, as_of: asOf,
      });
      assert.equal(isError, false, JSON.stringify(payload));
      assert.ok(payload.series.id.startsWith("imf-sdmx/"), `${year} was not served by the IMF flow: ${payload.series.id}`);
      assert.equal(payload.official_value, value);
      assert.equal(payload.is_projection, projection, `is_projection for ${year}`);
      assert.equal(payload.observation_status, projection ? "projection" : "estimate_or_actual", `status for ${year}`);
      assert.equal(payload.status_method, "horizon_heuristic");
      assert.match(JSON.stringify(payload), new RegExp(`Values for ${boundary} onward are IMF WEO estimates/projections`));
    }
  });

  test(`WEO ${edition} from the IMF: verify_claims labels the projection too`, async () => {
    installStub({ imf: body() });
    const { payload, isError } = await mcpTool("verify_claims", {
      claims: [{ indicator: "gdp_growth", country: "USA", period: at(boundary + 1), claimed_value: 2.3, as_of: asOf }],
    });
    assert.equal(isError, false, JSON.stringify(payload));
    assert.match(JSON.stringify(payload), /"is_projection":true/);
    assert.doesNotMatch(JSON.stringify(payload), /"observation_status":"actual"/);
  });
}

test("when neither source holds the economy, the error says the IMF answered, and claims no absence", async () => {
  installStub({ imf: imfEmptyBody(), dbnomicsStatus: 404 });
  const { payload, isError } = await mcpTool("verify_stat", { indicator: "gdp_growth", country: "MSR", period: "2023", claimed_value: 1, as_of: AS_OF_2025_10 });
  assert.equal(isError, true);
  assert.match(payload.error, /The IMF's own 2025-10 dataflow answered and holds no series for Montserrat/);
  assert.doesNotMatch(JSON.stringify(payload), /no_published_data/);
  // An outage at the IMF is not an answer, so the sentence must not appear.
  installStub({ imfStatus: 503, dbnomicsStatus: 404 });
  const down = await mcpTool("verify_stat", { indicator: "gdp_growth", country: "MSR", period: "2023", claimed_value: 1, as_of: AS_OF_2025_10 });
  assert.equal(down.isError, true);
  assert.doesNotMatch(down.payload.error, /answered and holds no series/);
});

test("Kosovo and West Bank and Gaza are asked for under the WEO's own codes on each channel", async () => {
  for (const [country, imf, dbn] of [["XKX", "KOS", "UVK"], ["PSE", "WBG", "WBG"], ["BRB", "BRB", "BRB"]]) {
    installStub({ imf: imfEmptyBody() });
    await mcpTool("verify_stat", { indicator: "gdp_growth", country, period: "2023", claimed_value: 2.89, as_of: AS_OF_2025_10 });
    assert.ok(calls.some((u) => u.includes("api.imf.org") && u.includes(`/${imf}.NGDP_RPCH.A`)), `IMF code for ${country}: ${JSON.stringify(calls)}`);
    assert.ok(calls.some((u) => u.includes("api.db.nomics.world") && u.includes(`${dbn}.NGDP_RPCH.pcent_change`)), `DBnomics code for ${country}: ${JSON.stringify(calls)}`);
  }
});

test("an IMF outage falls back to the DBnomics archive rather than failing the request", async () => {
  installStub({ imfStatus: 503 });
  const { payload, isError } = await mcpTool("verify_stat", {
    indicator: "gdp_growth",
    country: "USA",
    period: "2023",
    claimed_value: 2.89,
    as_of: AS_OF_2025_10,
  });
  assert.equal(isError, false, JSON.stringify(payload));
  assert.equal(payload.official_value, 2.89);
  assert.ok(calls.some((u) => u.includes("api.db.nomics.world")));
});

test("an edition with no IMF vintage flow goes straight to DBnomics without probing the IMF", async () => {
  installStub({ dbnomics: dbnomicsBody(["2018", "2019"], [2.9, 2.3]) });
  const { isError } = await mcpTool("verify_stat", {
    indicator: "gdp_growth",
    country: "USA",
    period: "2019",
    claimed_value: 2.3,
    as_of: "2019-06-01",
  });
  assert.equal(isError, false);
  assert.ok(
    !calls.some((u) => u.includes("api.imf.org")),
    "the IMF must only be attempted for editions enumerated in IMF_VINTAGE_FLOWS — never by guessing a flow id",
  );
});

test("the IMF's own last actual year is quoted, and the edition-year labels do not move", async () => {
  const calls: string[] = [];
  const notesFor = async (latestActual?: string) => {
    calls.length = 0;
    _clearMemCache();
    const prev = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      calls.push(url);
      if (url.includes("api.imf.org")) return new Response(imfVintageBody(["2023", "2024", "2025"], ["2.9", "2.8", "2.0"], latestActual), { status: 200 });
      return new Response("not found", { status: 404 });
    }) as typeof fetch;
    try {
      const res = await handleRequest(
        new Request("https://statcite.com/v1/verify?indicator=gdp_growth&country=USA&period=2024&value=2.8&as_of=2026-01-15"),
        {} as Env,
      );
      return (await res.json()) as any;
    } finally {
      globalThis.fetch = prev;
      _clearMemCache();
    }
  };

  const calendar = await notesFor("2023");
  assert.ok(calls.some((u) => u.includes("api.imf.org") && u.includes("attributes=all")), calls.join(" "));
  assert.ok(
    calendar.notes.includes(
      "The IMF states 2023 as the latest actual annual data for this series in its 2025-10 edition. Any later year in that edition is an IMF estimate or projection.",
    ),
    JSON.stringify(calendar.notes),
  );
  // 2024 is before the edition year, so the label stays the hedged one.
  assert.equal(calendar.observation_status, "estimate_or_actual");
  assert.equal(calendar.is_projection, false);

  const fiscal = await notesFor("FY2024/25");
  const line = fiscal.notes.find((n: string) => n.startsWith("The IMF states"));
  assert.match(line, /^The IMF states FY2024\/25 as the latest actual annual data/);
  assert.match(line, /quotes that label as published and does not convert it/);
  assert.doesNotMatch(line, /later year/, "a fiscal-year label is quoted, never read as a calendar year");

  const none = await notesFor(undefined);
  assert.ok(!none.notes.some((n: string) => n.startsWith("The IMF states")), "no attribute, no statement");
  assert.equal(imfLatestActualNote("", "2025-10"), undefined);
  assert.doesNotMatch(imfLatestActualNote("2025", "2025-10")!, /later year/, "a marker at the edition year is only quoted");
});

test("World, Euro area and European Union use the IMF's group codes, and no other group is mapped", () => {
  assert.equal(weoCountryCode("WLD", "imf_vintage"), "G001");
  assert.equal(weoCountryCode("EMU", "imf_vintage"), "G163");
  assert.equal(weoCountryCode("EUU", "imf_vintage"), "G998");
  for (const iso3 of ["WLD", "EMU", "EUU"]) assert.equal(weoCountryCode(iso3, "dbnomics"), iso3);
  for (const iso3 of ["HIC", "LIC", "LMC", "UMC", "LCN", "SSF", "EAS", "ECS", "MEA", "NAC", "SAS"]) {
    assert.equal(weoCountryCode(iso3, "imf_vintage"), iso3, `${iso3} has no IMF group with the same membership`);
  }
});

test("a dated group figure is requested under the IMF code and says whose aggregate it is", async () => {
  _clearMemCache();
  const prev = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push(url);
    return url.includes("/G163.NGDP_RPCH.A")
      ? new Response(imfVintageBody(["2023", "2024"], ["0.4", "0.9"], "2024"), { status: 200 })
      : new Response("not found", { status: 404 });
  }) as typeof fetch;
  try {
    const res = await handleRequest(
      new Request("https://statcite.com/v1/verify?indicator=gdp_growth&country=EMU&period=2023&value=0.4&as_of=2026-01-15"),
      {} as Env,
    );
    const body = (await res.json()) as any;
    assert.equal(body.verdict, "match", JSON.stringify(body));
    assert.ok(calls.some((u) => u.includes("/G163.NGDP_RPCH.A")), calls.join(" "));
    assert.ok(body.notes.some((n: string) => /^This is the IMF's own figure for the group it names Euro area/.test(n)), JSON.stringify(body.notes));
  } finally {
    globalThis.fetch = prev;
    _clearMemCache();
  }
});

test("the revision check asks the IMF for figures only, in the window it needs", async () => {
  const calls: string[] = [];
  const prev = globalThis.fetch;
  _clearMemCache();
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls.push(String(input instanceof Request ? input.url : input));
    return new Response(imfVintageBody(["2021", "2022", "2023", "2024", "2025"], ["5.8", "1.9", "2.9", "2.8", "2.0"]), { status: 200 });
  }) as typeof fetch;
  try {
    const obs = await previousEditionObservations({ baseUrl: "https://statcite.test" }, getIndicatorDef("gdp_growth")!, requireCountry("USA"), "2025-10", { start: "2022", end: "2024" });
    assert.deepEqual(obs.map((o) => [o.period, o.value]), [["2022", 1.9], ["2023", 2.9], ["2024", 2.8]]);
    assert.equal(calls.length, 1);
    assert.match(calls[0], /WEO_2025_OCT_VINTAGE\/1\.0\.0\/USA\.NGDP_RPCH\.A\?format=sdmx-json$/);
  } finally {
    globalThis.fetch = prev;
    _clearMemCache();
  }
});
