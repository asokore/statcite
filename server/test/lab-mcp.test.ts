// Lab routes: /lab/mcp (lab tools only) and /all/mcp (core tools plus lab).
// forecast_track_record's tests are at the end of the file.
//
// What these tests hold, each one a property a mutation run has to break:
//   - /mcp is byte-identical to the capture taken before the lab routes existed
//     (tools/list, initialize, GET descriptor), so no lab tool can leak onto it.
//   - revision_records gives every value its own citation, naming the edition.
//   - every record's source resolves to a sources block carrying the licence,
//     printed once per source, and lab citations match the core builders.
//   - an edition the archive lacks stays missing, never filled from a neighbour,
//     and the newest calendar edition says only what StatCite knows of it.
//   - some economies and every aggregate are refused on every lab tool and on
//     both lab routes, by code and by name, before any upstream call.
//   - method_rules returns its text with citations.
//   - a batch cannot push revision_records past the per-request work budget.
//   - /lab/mcp serves no core resources.
// Self-contained fetch stub, in the style of imf-vintage.test.ts.

import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { handleRequest, type Env } from "../src/index.ts";
import { _clearMemCache } from "../src/core/upstream.ts";
import { IMF_VINTAGE_FLOWS, dbnomicsCodeForEdition, imfVintageCitation } from "../src/core/series.ts";
import { TOOLS } from "../src/tools.ts";
import { LAB_TOOLS } from "../src/lab-tools.ts";
import { weoEditionsBetween, API_URL_FROM_SOURCE_URL, newestEditionDetail, datasetWithEditionInWords, editionInWords, decimalsOf, exactDifference, errorStatistics, lastTargetYear } from "../src/core/lab.ts";
import { IMF_LICENSE, dbnomicsCitation } from "../src/core/citations.ts";
import { dbnomicsSeriesApiUrl } from "../src/adapters/dbnomics.ts";
import { expectedWeoEdition } from "../src/core/weo-calendar.ts";
import { resolveCountry } from "../src/core/countries.ts";

// The clock is fixed. Several tests name the newest editions, 2025-10 and
// 2026-04, and began failing on their own when the next edition came due.
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-15T12:00:00Z") });

const env: Env = {
  ASSETS: { fetch: async () => new Response("site") },
  BASE_URL: "https://statcite.test",
} as unknown as Env;

// --- Upstream stub ---

/** Distinct value per edition for 2023, so a filled gap is detectable. */
function editionValue(edition: string): number {
  const [y, m] = edition.split("-").map(Number);
  return Math.round(((y - 2000) * 0.1 + (m === 10 ? 0.05 : 0)) * 1000) / 1000;
}

/** Editions the stubbed DBnomics archive lacks, beyond its real gap. */
let dbnAbsent = new Set<string>(["2011-10"]);
let calls: string[] = [];

/** When set, every stubbed DBnomics series carries the years 2008 to 2027,
 * with this value for (edition, year), or "NA" where it gives null. Off by
 * default, so every other test sees the stub exactly as before. */
let trackFixture: ((edition: string, year: number) => number | null) | null = null;
/** When set, every IMF vintage answers 200 with no series. */
let imfNoSeries = false;
/** When set, every IMF vintage request answers with this HTTP status. */
let imfFailStatus: number | null = null;
/** When set, the October 2025 vintage states this LATEST_ACTUAL_ANNUAL_DATA. */
let octLatestActual: string | null = null;
const FIXTURE_YEARS = Array.from({ length: 20 }, (_, i) => 2008 + i);

/** Fiscal subject codes the pre-2010 DBnomics editions do not carry (checked
 * live 2026-11-28: those editions file gross debt as GGD_NGDP). */
const PRE_2010_ABSENT = /\.(GGXWDG_NGDP|GGXCNL_NGDP|GGR_NGDP|GGX_NGDP)\.pcent_gdp$/;

function dbnomicsMultiBody(url: string): string {
  const params = new URL(url).searchParams;
  const ids = (params.get("series_ids") ?? "").split(",").filter(Boolean);
  const docs: unknown[] = [];
  const errors: unknown[] = [];
  const datasets: Record<string, unknown> = {};
  for (const id of ids) {
    const [provider, dataset, series] = id.split("/");
    const edition = dataset.replace(/^WEO:/, "");
    if (dbnAbsent.has(edition)) {
      errors.push({ cause: 'Could not load "dataset.json"', dataset_code: dataset, message: "Could not load dataset", provider_code: provider, series_code: null });
      continue;
    }
    if (edition < "2010-04" && PRE_2010_ABSENT.test(series)) {
      errors.push({ dataset_code: dataset, message: "Could not load series", provider_code: provider, series_code: series });
      continue;
    }
    // The names DBnomics gives (live 2026-11-28): "WEO by countries
    // (2008-04 release)" up to WEO:2021-10, and the generic "World Economic
    // Outlook by countries" from WEO:2022-04. Neither names the edition in
    // words, so a citation that relies on the dataset name alone fails the
    // edition-in-words check.
    const name = edition < "2022-04" ? `WEO by countries (${edition} release)` : "World Economic Outlook by countries";
    datasets[`${provider}/${dataset}`] = { code: dataset, name };
    docs.push({
      "@frequency": "annual",
      provider_code: provider,
      dataset_code: dataset,
      dataset_name: name,
      series_code: series,
      series_name: `${series.split(".")[0]} – Gross domestic product, constant prices`,
      ...(trackFixture
        ? { period: FIXTURE_YEARS.map(String), value: FIXTURE_YEARS.map((y) => trackFixture!(edition, y) ?? "NA") }
        : { period: ["2022", "2023", "2024"], value: [1.5, editionValue(edition), "NA"] }),
    });
  }
  // metadata=false drops the datasets and providers blocks, as it does live.
  const meta = params.get("metadata") !== "false";
  return JSON.stringify({
    _meta: { version: "22.1.17" },
    ...(meta ? { datasets } : {}),
    errors,
    ...(meta ? { providers: { IMF: { code: "IMF", name: "International Monetary Fund" } } } : {}),
    series: { docs, limit: 1000, num_found: docs.length, offset: 0 },
  });
}

/** IMF SDMX 3.0 vintage body with the dimension-group attributes the real
 * payload carries under attributes=all (verified live 2026-11-28). */
function imfVintageBody(flow: string): string {
  const april = flow.includes("2026_APR");
  const groupDefs = Array.from({ length: 26 }, (_, i) => ({ id: `ATTR_${i}` }));
  groupDefs[23] = { id: "LATEST_ACTUAL_ANNUAL_DATA" };
  groupDefs[25] = { id: "BASE_YEAR" };
  const groupValues: unknown[] = Array(26).fill(null);
  groupValues[23] = [april ? "2025" : (octLatestActual ?? "2024")];
  groupValues[25] = [april ? "2017" : "2012"];
  // Other dimension groups come first, each with its own values, so a reader
  // that takes the first entry holding a value reads the wrong series. The
  // live payload carries an INDICATOR-only group (":0::") beside "0:0::".
  const indicatorOnly: unknown[] = Array(26).fill(null);
  indicatorOnly[23] = ["1999"];
  indicatorOnly[25] = ["1990"];
  const otherCountry: unknown[] = Array(26).fill(null);
  otherCountry[23] = ["2001"];
  otherCountry[25] = ["2000"];
  return JSON.stringify({
    meta: {},
    data: {
      dataSets: [
        {
          structure: 0,
          action: "Replace",
          series: { "0:0:0": { attributes: [0, 0, 0, "3/30/2026"], observations: { "0": ["1.9"], "1": [april ? "2.934535" : "2.935"], "2": ["2.8"] } } },
          dimensionGroupAttributes: { ":0::": indicatorOnly, "1:0::": otherCountry, "0:0::": groupValues },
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
            observation: [{ id: "TIME_PERIOD", keyPosition: 3, values: [{ value: "2022" }, { value: "2023" }, { value: "2024" }] }],
          },
          attributes: { dimensionGroup: groupDefs, series: [], observation: [] },
          measures: { observation: [{ id: "OBS_VALUE" }] },
        },
      ],
    },
  });
}

function installStub(): void {
  _clearMemCache();
  calls = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push(url);
    if (url.includes("api.db.nomics.world/v22/series?")) {
      return new Response(dbnomicsMultiBody(url), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (url.includes("api.imf.org")) {
      if (imfFailStatus !== null) return new Response(JSON.stringify({ error: "stubbed failure" }), { status: imfFailStatus });
      const flow = Object.values(IMF_VINTAGE_FLOWS).find((f) => url.includes(f)) ?? "";
      if (imfNoSeries) {
        const body = JSON.parse(imfVintageBody(flow));
        delete body.data.dataSets[0].series;
        return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(imfVintageBody(flow), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response(JSON.stringify({ error: "unstubbed " + url }), { status: 599 });
  }) as typeof fetch;
}

async function rpc(path: string, body: unknown): Promise<{ status: number; text: string; json: any }> {
  const res = await handleRequest(
    new Request(`https://statcite.test${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify(body),
    }),
    env,
  );
  const text = await res.text();
  return { status: res.status, text, json: JSON.parse(text) };
}

async function tool(path: string, name: string, args: Record<string, unknown>): Promise<{ payload: any; isError: boolean; rpc: any }> {
  const r = await rpc(path, { jsonrpc: "2.0", id: 7, method: "tools/call", params: { name, arguments: args } });
  const t = r.json?.result?.content?.[0]?.text;
  return { payload: t ? JSON.parse(t) : undefined, isError: Boolean(r.json?.result?.isError), rpc: r.json };
}

async function toolNames(path: string): Promise<string[]> {
  const r = await rpc(path, { jsonrpc: "2.0", id: 1, method: "tools/list" });
  return r.json.result.tools.map((t: { name: string }) => t.name);
}

const LAB_ROUTES = ["/lab/mcp", "/all/mcp"];
const CORE_NAMES = TOOLS.map((t) => t.name);

// --- /mcp unchanged ---

const capture = JSON.parse(
  readFileSync(fileURLToPath(new URL("./fixtures/mcp-main-surface.json", import.meta.url)), "utf8"),
) as { tools_list_response: string; initialize_response: string; get_status: number; get_body: string };

test("/mcp tools/list is byte-identical to the capture taken before the lab routes", async () => {
  installStub();
  const r = await rpc("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" });
  assert.equal(r.text, capture.tools_list_response);
  assert.equal(r.json.result.tools.length, 12);
  for (const n of ["revision_records", "method_rules"]) assert.ok(!r.text.includes(n), `${n} leaked onto /mcp`);
});

test("/mcp initialize (instructions and server info) is byte-identical to the capture", async () => {
  const r = await rpc("/mcp", { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25" } });
  assert.equal(r.text, capture.initialize_response);
});

test("/mcp GET descriptor is byte-identical to the capture", async () => {
  const res = await handleRequest(new Request("https://statcite.test/mcp", { method: "GET" }), env);
  assert.equal(res.status, capture.get_status);
  assert.equal(await res.text(), capture.get_body);
});

test("/mcp does not serve the lab tools", async () => {
  installStub();
  const r = await rpc("/mcp", {
    jsonrpc: "2.0", id: 3, method: "tools/call",
    params: { name: "revision_records", arguments: { indicator: "gdp_growth", country: "USA", year: "2023" } },
  });
  assert.equal(r.json.error?.code, -32602, r.text);
  assert.equal(calls.length, 0, "an unknown tool on /mcp must reach no upstream");
});

// --- Lab and combined routes ---

test("/lab/mcp lists only the lab tools, /all/mcp lists the 12 core tools plus the lab tools", async () => {
  const lab = ["revision_records", "forecast_track_record", "method_rules", "published_parameter_ranges"];
  assert.deepEqual(await toolNames("/lab/mcp"), lab);
  assert.deepEqual(await toolNames("/all/mcp"), [...CORE_NAMES, ...lab]);
  assert.equal(CORE_NAMES.length, 12);
});

test("each route has its own instructions, server name and GET description", async () => {
  const seen = new Map<string, { instructions: string; name: string; get: string }>();
  for (const path of ["/mcp", "/lab/mcp", "/all/mcp"]) {
    const init = await rpc(path, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25" } });
    const res = await handleRequest(new Request(`https://statcite.test${path}`, { method: "GET" }), env);
    assert.equal(res.status, 405);
    seen.set(path, { instructions: init.json.result.instructions, name: init.json.result.serverInfo.name, get: await res.text() });
  }
  const [main, lab, all] = ["/mcp", "/lab/mcp", "/all/mcp"].map((p) => seen.get(p)!);
  assert.equal(new Set([main.instructions, lab.instructions, all.instructions]).size, 3);
  assert.equal(new Set([main.name, lab.name, all.name]).size, 3);
  assert.equal(new Set([main.get, lab.get, all.get]).size, 3);
  assert.match(lab.instructions, /revision_records/);
  assert.ok(!/verify_claims/.test(lab.instructions), "lab instructions must not direct clients to tools the route does not serve");
  assert.ok(all.instructions.startsWith(main.instructions), "/all/mcp keeps the core instructions and adds the lab paragraph");
  assert.match(JSON.parse(lab.get).mcp.name, /statcite-lab/);
  // Every public lab text states the coverage the same way.
  for (const t of [lab.instructions, lab.get, all.get, all.instructions.slice(main.instructions.length)]) {
    assert.match(t, COVERAGE_SENTENCE);
  }
});

const COVERAGE_SENTENCE = /The lab tools cover the single economies in StatCite's country table\. Regional and income aggregates are not covered by the lab tools\./;

test("the lab tool descriptions state coverage the same way, and no public lab text says some jurisdictions are excluded", async () => {
  for (const path of LAB_ROUTES) {
    const list = await rpc(path, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    const rr = list.json.result.tools.find((t: { name: string }) => t.name === "revision_records");
    assert.ok(rr, `${path} lists no revision_records`);
    assert.match(rr.description, COVERAGE_SENTENCE);
    assert.doesNotMatch(list.text, /some jurisdictions/i, `${path} tools/list still says some jurisdictions are excluded`);
  }
});

test("modern-era results on /lab/mcp carry the lab identity in _meta", async () => {
  const res = await handleRequest(
    new Request("https://statcite.test/lab/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/list" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } } }),
    }),
    env,
  );
  const j: any = await res.json();
  assert.equal(j.result._meta["io.modelcontextprotocol/serverInfo"].name, "statcite-lab");
});

// --- revision_records ---

for (const path of LAB_ROUTES) {
  test(`${path} revision_records: one citation per value, each naming its edition`, async () => {
    installStub();
    dbnAbsent = new Set(["2011-10"]);
    const { payload, isError } = await tool(path, "revision_records", { indicator: "gdp_growth", country: "USA", year: "2023" });
    assert.equal(isError, false, JSON.stringify(payload));
    const values = payload.records.filter((r: any) => r.status === "value");
    assert.ok(values.length >= 30, `expected most editions to carry a value, got ${values.length}`);
    const ids = new Set<string>();
    for (const r of values) {
      assert.equal(typeof r.value, "number");
      assert.ok(r.citation, `edition ${r.edition} has a value without a citation`);
      assert.match(r.citation.retrieved_at, /^\d{4}-\d{2}-\d{2}/);
      assert.match(r.citation.citation_text, /\S/);
      const ed = r.edition;
      const named = r.citation.series_id.includes(`WEO:${ed}/`) ||
        r.citation.series_id.includes(IMF_VINTAGE_FLOWS[ed]?.split("/")[1] ?? "never");
      assert.ok(named, `citation for ${ed} does not name its edition: ${r.citation.series_id}`);
      // The edition in words in the sentence a reader pastes, even where the
      // upstream dataset name is the generic one.
      const [y, m] = ed.split("-");
      const words = `${m === "04" ? "April" : "October"} ${y}`;
      assert.ok(r.citation.citation_text.includes(words), `citation_text for ${ed} does not name "${words}": ${r.citation.citation_text}`);
      // Each citation points at its own edition, never at the shared request.
      assert.ok(!/series_ids=/.test(JSON.stringify(r.citation)), `citation for ${ed} carries the shared multi-series URL`);
      assert.ok(r.citation.source_url.length < 300, `citation source_url for ${ed} is ${r.citation.source_url.length} characters`);
      assert.ok(r.citation.source_url.includes(encodeURIComponent(ed)) || r.citation.source_url.includes(IMF_VINTAGE_FLOWS[ed] ?? "never"), `source_url for ${ed} is not its own: ${r.citation.source_url}`);
      // What is the same for every value lives in the sources block, once.
      for (const k of ["export_formats", "license", "attribution", "api_url", "source", "series_name"]) {
        assert.equal(r.citation[k], undefined, `citation for ${ed} still carries ${k}`);
      }
      // The edition is stated once in the dataset name, in words.
      assert.doesNotMatch(r.citation.dataset, /\d{4}-\d{2} release/, `dataset for ${ed} states the edition twice: ${r.citation.dataset}`);
      ids.add(r.citation.series_id);
    }
    assert.equal(ids.size, values.length, "each value must carry its own citation, not a shared one");
    // The DBnomics request asks for no dataset metadata, the bulk of the body.
    const dbnCall = calls.find((u) => u.includes("api.db.nomics.world")) ?? "";
    assert.match(dbnCall, /[?&]metadata=false(&|$)/, dbnCall);
    assert.equal(payload.editions_with_value, values.length);
    // The value is the one that edition published, not a neighbour's.
    const e2019 = payload.records.find((r: any) => r.edition === "2019-04");
    assert.equal(e2019.value, editionValue("2019-04"));
    const e2026 = payload.records.find((r: any) => r.edition === "2026-04");
    assert.equal(e2026.value, 2.934535);
    assert.equal(e2026.source, "imf_dated_vintage");
    // A handful of upstream calls: one DBnomics request plus one per IMF vintage.
    assert.equal(calls.length, 1 + Object.keys(IMF_VINTAGE_FLOWS).length, JSON.stringify(calls));
  });

  test(`${path} revision_records: every record's source resolves to a block that carries the licence`, async () => {
    installStub();
    dbnAbsent = new Set(["2011-10"]);
    const { payload, isError, rpc: raw } = await tool(path, "revision_records", { indicator: "gdp_growth", country: "USA", year: "2023" });
    assert.equal(isError, false, JSON.stringify(payload));
    assert.deepEqual(raw.result.structuredContent, payload, "structuredContent and the text copy must agree");
    const keys = Object.keys(payload.sources).sort();
    assert.deepEqual(keys, ["dbnomics_dated_edition", "imf_dated_vintage"]);
    for (const rec of payload.records) {
      const block = payload.sources[rec.source];
      assert.ok(block, `record ${rec.edition} names source '${rec.source}', which has no block`);
      assert.equal(block.license, IMF_LICENSE, `the ${rec.source} block does not carry the IMF licence`);
      assert.equal(block.publisher, "International Monetary Fund");
      assert.match(block.terms_url, /^https:\/\/www\.imf\.org\//);
      assert.equal(block.attribution_format, "Source: International Monetary Fund, <database name>, <link to the dataset>");
    }
    // The licence is printed once per source, never per value.
    const text = JSON.stringify(payload);
    assert.equal(text.split(IMF_LICENSE.slice(0, 60)).length - 1, keys.length, "the licence appears more often than once per source block");
    for (const rec of payload.records.filter((r: any) => r.status === "value")) {
      const block = payload.sources[rec.source];
      // Filling the block's attribution format with the citation's own fields
      // gives the attribution the core builders write for the same value.
      const filled = block.attribution_format.replace("<database name>", rec.citation.dataset).replace("<link to the dataset>", rec.citation.source_url);
      assert.equal(filled, `Source: International Monetary Fund, ${rec.citation.dataset}, ${rec.citation.source_url}`);
      // The block's api_url_rule rebuilds the API call for the value.
      const api = API_URL_FROM_SOURCE_URL[rec.source as keyof typeof API_URL_FROM_SOURCE_URL](rec.citation.source_url);
      if (rec.source === "dbnomics_dated_edition") {
        const [provider, dataset, series] = rec.citation.series_id.split("/");
        assert.equal(api, dbnomicsSeriesApiUrl(provider, dataset, series), `dbnomics api_url_rule fails for ${rec.edition}`);
      } else {
        assert.ok(calls.includes(api), `imf api_url_rule gives ${api}, which was never called`);
      }
    }
  });

  test(`${path} revision_records: lab citations match the core builders field for field`, async () => {
    installStub();
    dbnAbsent = new Set(["2011-10"]);
    const { payload } = await tool(path, "revision_records", { indicator: "gdp_growth", country: "USA", year: "2023" });
    const ctx = { now: () => new Date(`${payload.records.find((r: any) => r.citation).citation.retrieved_at}T12:00:00Z`) } as any;
    const seriesName = `${payload.label}, ${payload.country.name}`;
    const fields = ["dataset", "series_id", "source_url", "retrieved_at", "citation_text"] as const;
    const valued = payload.records.filter((r: any) => r.status === "value");
    assert.ok(valued.length > 0, "no value records, so the parity loop would test nothing");
    for (const rec of valued) {
      const core =
        rec.source === "dbnomics_dated_edition"
          ? (() => {
              const [providerCode, datasetCode, seriesCode] = rec.citation.series_id.split("/");
              // The raw name the stub served for this edition, built here
              // without reading the output, so the dataset field is tested.
              const raw = rec.edition < "2022-04" ? `WEO by countries (${rec.edition} release)` : "World Economic Outlook by countries";
              const expected = rec.edition < "2022-04" ? `WEO by countries, ${editionInWords(rec.edition)}` : `World Economic Outlook by countries, ${editionInWords(rec.edition)}`;
              assert.equal(datasetWithEditionInWords(raw, rec.edition), expected);
              return dbnomicsCitation(ctx, { providerName: "International Monetary Fund", providerCode, datasetCode, datasetName: expected, seriesCode, seriesName });
            })()
          : imfVintageCitation(ctx, { flow: IMF_VINTAGE_FLOWS[rec.edition], key: "USA.NGDP_RPCH.A", seriesName, apiUrl: "" });
      for (const f of fields) assert.equal(rec.citation[f], core[f], `${rec.edition} ${f} differs from the core builder`);
      assert.equal(payload.sources[rec.source].license, core.license, `${rec.edition}: the block licence differs from the core builder's`);
    }
  });

  test(`${path} revision_records: a missing edition stays missing`, async () => {
    installStub();
    dbnAbsent = new Set(["2011-10", "2016-04"]);
    const { payload, isError } = await tool(path, "revision_records", { indicator: "gdp_growth", country: "USA", year: "2023" });
    assert.equal(isError, false, JSON.stringify(payload));
    for (const ed of ["2011-10", "2016-04"]) {
      const r = payload.records.find((x: any) => x.edition === ed);
      assert.ok(r, `${ed} must be listed, not skipped`);
      assert.equal(r.status, "missing");
      assert.equal(r.value, null, `${ed} was filled`);
      assert.equal(r.citation, undefined);
      assert.equal(r.missing_reason, "not_in_archive");
    }
    // Neighbours keep their own values.
    assert.equal(payload.records.find((x: any) => x.edition === "2015-10").value, editionValue("2015-10"));
    assert.equal(payload.records.find((x: any) => x.edition === "2016-10").value, editionValue("2016-10"));
    // An edition before the newest keeps DBnomics's own report, with no
    // current-edition wording.
    assert.equal(payload.records.find((x: any) => x.edition === "2016-04").missing_detail, "DBnomics reported for WEO:2016-04: Could not load dataset");
    dbnAbsent = new Set(["2011-10"]);
  });

  test(`${path} revision_records: the newest calendar edition, when missing, says what StatCite knows and no more`, async () => {
    installStub();
    const newest = expectedWeoEdition(new Date());
    dbnAbsent = new Set(["2011-10", newest]);
    const { payload, isError } = await tool(path, "revision_records", { indicator: "gdp_growth", country: "USA", year: "2023" });
    assert.equal(isError, false, JSON.stringify(payload));
    const r = payload.records.at(-1);
    assert.equal(r.edition, newest, "the newest calendar edition must be the last record");
    assert.equal(r.status, "missing");
    assert.equal(r.value, null);
    assert.equal(r.missing_reason, "not_in_archive");
    const [y, m] = newest.split("-");
    assert.ok(r.missing_detail.includes(`${m === "04" ? "April" : "October"} ${y} edition`), r.missing_detail);
    assert.match(r.missing_detail, /is the current edition/);
    assert.match(r.missing_detail, /StatCite has no dated vintage for it yet/);
    assert.match(r.missing_detail, /DBnomics has not loaded it\.$/);
    assert.doesNotMatch(r.missing_detail, /Could not load/, "DBnomics's message repeats what the sentence already says");
    // Nothing about the IMF's own release of it, either way.
    assert.doesNotMatch(r.missing_detail, /publish|released|IMF has|not yet out/i, r.missing_detail);
    // The older gap keeps its plain wording.
    assert.doesNotMatch(payload.records.find((x: any) => x.edition === "2011-10").missing_detail, /current edition/);
    dbnAbsent = new Set(["2011-10"]);
  });
}

test("the newest-edition detail says DBnomics has not loaded it only when DBnomics reports the dataset unloadable", () => {
  const loaded = newestEditionDetail("2026-10", "Could not load series", "DBnomics reported for WEO:2026-10: Could not load series");
  assert.match(loaded, /^2026-10 \(October 2026 edition\) is the current edition/);
  assert.match(loaded, /StatCite has no dated vintage for it yet\./);
  assert.doesNotMatch(loaded, /has not loaded/);
  const none = newestEditionDetail("2026-10", undefined, "DBnomics holds no series USA.X in WEO:2026-10.");
  assert.doesNotMatch(none, /has not loaded/);
  assert.equal(
    newestEditionDetail("2026-10", "Could not load dataset", "DBnomics reported for WEO:2026-10: Could not load dataset"),
    "2026-10 (October 2026 edition) is the current edition on the April and October calendar. StatCite has no dated vintage for it yet, and DBnomics has not loaded it.",
  );
});

test("the dataset name states the edition once, in words", () => {
  assert.equal(datasetWithEditionInWords("WEO by countries (2019-04 release)", "2019-04"), "WEO by countries, April 2019 edition");
  assert.equal(datasetWithEditionInWords("World Economic Outlook by countries", "2024-10"), "World Economic Outlook by countries, October 2024 edition");
  // A parenthetical naming another edition is DBnomics's text and stays.
  assert.equal(datasetWithEditionInWords("WEO by countries (2019-10 release)", "2019-04"), "WEO by countries (2019-10 release), April 2019 edition");
});

test("the revision_records outputSchema requires a licence on every source block and a source on every record", () => {
  const schema: any = LAB_TOOLS.find((t) => t.name === "revision_records")!.outputSchema;
  assert.ok(schema.required.includes("sources"));
  assert.ok(schema.properties.sources.additionalProperties.required.includes("license"));
  assert.ok(schema.properties.records.items.required.includes("source"));
  assert.deepEqual(schema.properties.records.items.properties.source.enum.sort(), ["dbnomics_dated_edition", "imf_dated_vintage"]);
  assert.ok(!schema.properties.records.items.properties.citation.required.includes("license"), "the licence moved to the sources block");
});

test("revision_records carries BASE_YEAR and LATEST_ACTUAL_ANNUAL_DATA from the IMF vintage and flags a base-year change", async () => {
  installStub();
  const { payload } = await tool("/lab/mcp", "revision_records", { indicator: "gdp_growth", country: "USA", year: "2023" });
  const oct = payload.records.find((r: any) => r.edition === "2025-10");
  const apr = payload.records.find((r: any) => r.edition === "2026-04");
  assert.equal(oct.base_year, "2012");
  assert.equal(oct.latest_actual_annual_data, "2024");
  assert.equal(oct.period_status, "actual");
  assert.equal(oct.period_status_basis, "imf_latest_actual_annual_data");
  assert.equal(apr.base_year, "2017");
  assert.equal(apr.base_year_compared_with, "2025-10");
  assert.equal(apr.base_year_changed, true);
  // DBnomics editions state no base year, so nothing is flagged or inferred.
  const old = payload.records.find((r: any) => r.edition === "2019-04");
  assert.equal(old.base_year, undefined);
  assert.equal(old.base_year_changed, undefined);
  assert.equal(old.period_status_basis, "edition_year_heuristic");
  assert.ok(calls.filter((u) => u.includes("api.imf.org")).every((u) => u.includes("attributes=all")));
});

test("revision_records uses the pre-2010 DBnomics unit for growth editions before 2010-04", async () => {
  installStub();
  await tool("/lab/mcp", "revision_records", { indicator: "gdp_growth", country: "USA", year: "2008" });
  const dbn = decodeURIComponent(calls.find((u) => u.includes("api.db.nomics.world")) ?? "");
  assert.match(dbn, /IMF\/WEO:2008-04\/USA\.NGDP_RPCH\.annual_pcent_change/);
  assert.match(dbn, /IMF\/WEO:2010-04\/USA\.NGDP_RPCH\.pcent_change/);
  assert.equal(dbnomicsCodeForEdition("{ISO3}.NGDP_RPCH.pcent_change", "2009-10"), "{ISO3}.NGDP_RPCH.annual_pcent_change");
  assert.equal(dbnomicsCodeForEdition("{ISO3}.NGDP_RPCH.pcent_change", "2010-04"), "{ISO3}.NGDP_RPCH.pcent_change");
  assert.equal(dbnomicsCodeForEdition("{ISO3}.GGXWDG_NGDP.pcent_gdp", "2008-04"), "{ISO3}.GGXWDG_NGDP.pcent_gdp");
});

test("a pre-2010 fiscal edition is listed as an unmapped older subject code, never as an absence", async () => {
  installStub();
  const { payload, isError } = await tool("/lab/mcp", "revision_records", { indicator: "govt_debt_gdp", country: "USA", year: "2023" });
  assert.equal(isError, false, JSON.stringify(payload));
  for (const ed of ["2008-04", "2008-10", "2009-04", "2009-10"]) {
    const r = payload.records.find((x: any) => x.edition === ed);
    assert.equal(r.status, "missing");
    assert.equal(r.value, null);
    assert.equal(r.missing_reason, "subject_code_not_mapped", `${ed}: ${JSON.stringify(r)}`);
    assert.match(r.missing_detail, /older subject code GGD_NGDP/);
    assert.match(r.missing_detail, /not a claim that the edition lacks the figure/);
    assert.doesNotMatch(r.missing_detail, /holds no series|Could not load/);
  }
  // 2010-04 onward reads the mapped code as before.
  assert.equal(payload.records.find((x: any) => x.edition === "2010-04").status, "value");
});

test("revision_records is restricted to the as_of-capable indicators", async () => {
  installStub();
  const { payload, isError } = await tool("/lab/mcp", "revision_records", { indicator: "inflation_cpi", country: "USA", year: "2023" });
  assert.equal(isError, true);
  assert.match(payload.error, /covers only the indicators with dated WEO editions/);
  assert.equal(calls.length, 0);
});

test("the IMF vintage map carries the April 2026 edition beside October 2025", () => {
  assert.equal(IMF_VINTAGE_FLOWS["2025-10"], "IMF.RES/WEO_2025_OCT_VINTAGE/1.0.0");
  assert.equal(IMF_VINTAGE_FLOWS["2026-04"], "IMF.RES/WEO_2026_APR_VINTAGE/1.0.0");
  assert.deepEqual(weoEditionsBetween("2010-10", "2011-10"), ["2010-10", "2011-04", "2011-10"]);
});

// --- Coverage ---

/** Aggregates and codes the country table cannot verify are refused. */
const REFUSED_INPUTS = ["LCN", "Latin America & Caribbean", "World", "XYZ"];

for (const path of LAB_ROUTES) {
  for (const country of REFUSED_INPUTS) {
    test(`${path} revision_records refuses '${country}' before any upstream call`, async () => {
      installStub();
      const { payload, isError } = await tool(path, "revision_records", { indicator: "gdp_growth", country, year: "2023" });
      assert.equal(isError, true, JSON.stringify(payload));
      assert.equal(payload.details?.not_covered, true, JSON.stringify(payload));
      assert.equal(payload.code, "invalid_request");
      assert.equal(calls.length, 0, `refusal reached upstream: ${JSON.stringify(calls)}`);
    });
  }

  // Served since 12 December 2026. Every spelling the country table resolves
  // to BRB reaches the upstream calls and returns records.
  for (const country of ["BRB", "BB", "Barbados", "barbados", "Babados"]) {
    test(`${path} revision_records serves Barbados as '${country}'`, async () => {
      installStub();
      const { payload, isError } = await tool(path, "revision_records", { indicator: "gdp_growth", country, year: "2023" });
      assert.equal(isError, false, JSON.stringify(payload));
      assert.equal(payload.country.iso3, "BRB");
      assert.ok(calls.length > 0, "no upstream call was made");
      assert.ok(payload.records.some((r: any) => r.status === "value"), "no value was returned");
    });
  }
}

test("a covered economy is not refused", async () => {
  installStub();
  const { isError, payload } = await tool("/lab/mcp", "revision_records", { indicator: "gdp_growth", country: "Jamaica", year: "2023" });
  assert.equal(isError, false, JSON.stringify(payload));
  assert.equal(payload.country.iso3, "JAM");
});

// --- Batch work budget ---

for (const path of LAB_ROUTES) {
  test(`${path} a batch is refused the revision_records call that would pass the work budget`, async () => {
    installStub();
    // The budget is BATCH_WORK_BUDGET in mcp.ts (15 claim-equivalents), and
    // revision_records weighs what it reads: one DBnomics request plus one per
    // IMF dated vintage. So floor(15 / weight) calls fit and the next is refused.
    const budget = 15;
    const weight = 1 + Object.keys(IMF_VINTAGE_FLOWS).length;
    const fit = Math.floor(budget / weight);
    assert.ok(fit >= 1 && fit * weight <= budget && (fit + 1) * weight > budget);
    const batch = Array.from({ length: fit + 1 }, (_, i) => ({
      jsonrpc: "2.0", id: i + 1, method: "tools/call",
      params: { name: "revision_records", arguments: { indicator: "gdp_growth", country: "USA", year: String(2010 + i) } },
    }));
    const r = await rpc(path, batch);
    assert.equal(r.status, 200);
    const byId = new Map((r.json as any[]).map((b) => [b.id, b]));
    for (let i = 1; i <= fit; i++) {
      assert.equal(byId.get(i)?.result?.isError, false, `call ${i} of ${fit} should fit the budget: ${JSON.stringify(byId.get(i))}`);
    }
    const over = byId.get(fit + 1);
    assert.equal(over?.result?.isError, true, `call ${fit + 1} should be refused: ${JSON.stringify(over)}`);
    const text = over.result.content[0].text;
    assert.match(text, /more upstream work than one request may make/);
    assert.match(text, new RegExp(`a budget of ${budget} claim-equivalents`), "the budget in mcp.ts changed: update this test");
  });
}

// --- Resources ---

test("/lab/mcp serves no core resources, /all/mcp and /mcp still do", async () => {
  const lab = await rpc("/lab/mcp", { jsonrpc: "2.0", id: 1, method: "resources/list" });
  assert.deepEqual(lab.json.result.resources, []);
  for (const uri of ["statcite://registry/indicators", "statcite://registry/sources", "statcite://registry/sids"]) {
    const read = await rpc("/lab/mcp", { jsonrpc: "2.0", id: 2, method: "resources/read", params: { uri } });
    assert.ok(read.json.error, `/lab/mcp served ${uri}: ${read.text.slice(0, 200)}`);
  }
  for (const path of ["/all/mcp", "/mcp"]) {
    const list = await rpc(path, { jsonrpc: "2.0", id: 3, method: "resources/list" });
    const uris = list.json.result.resources.map((x: { uri: string }) => x.uri);
    assert.ok(uris.includes("statcite://registry/sources"), `${path} lost its core resources`);
    const read = await rpc(path, { jsonrpc: "2.0", id: 4, method: "resources/read", params: { uri: "statcite://registry/sources" } });
    assert.match(read.json.result.contents[0].text, /StatCite data sources/);
  }
});

// --- method_rules ---

for (const path of LAB_ROUTES) {
  test(`${path} method_rules returns its text with citations`, async () => {
    const { payload, isError } = await tool(path, "method_rules", {});
    assert.equal(isError, false, JSON.stringify(payload));
    const ids = payload.rules.map((r: any) => r.id);
    for (const id of ["edition", "first_release", "actual_or_projection", "base_year_change", "missing_editions"]) {
      assert.ok(ids.includes(id), `missing rule ${id}`);
    }
    for (const r of payload.rules) {
      assert.ok(r.text.length > 80, `rule ${r.id} has no text`);
      assert.ok(r.citations.length >= 1, `rule ${r.id} has no citation`);
      for (const c of r.citations) {
        assert.match(c.url, /^https:\/\//);
        assert.match(c.read_on, /^\d{4}-\d{2}-\d{2}$/);
        assert.ok(c.publisher && c.title);
      }
      assert.ok(["imf_published", "statcite_convention"].includes(r.basis));
    }
    const one = await tool(path, "method_rules", { rule: "first_release" });
    assert.equal(one.payload.rules.length, 1);
    assert.equal(one.payload.rules[0].id, "first_release");
  });
}

// --- forecast_track_record ---
//
// With the default stub, every DBnomics edition E publishes editionValue(E)
// for 2023 and 1.5 for 2022, and the IMF vintages publish 2.935 (2025-10) and
// 2.934535 (2026-04) for 2023. So for target year 2023 the horizons read
// 2022-04, 2022-10, 2023-04 and 2023-10, and the first-autumn outturn is
// 2024-10's 2.45.

const FTR = "forecast_track_record";
const HORIZON_IDS = ["april_year_before", "october_year_before", "april_same_year", "october_same_year"];

/** A small fixed fixture for the summary statistics, target years 2016 to
 * 2020. Every outturn is 1.25. The April-year-before forecasts give errors
 * 0.5, -0.2, 0.3, 1.1 and -0.7. The October-same-year forecasts give errors
 * 0, 0.25, -0.25 and 0.1, with 2019 missing. The other two horizons sit on the
 * outturn. Editions from April of y + 1 onward carry the outturn. */
const APRIL_BEFORE: Record<number, number> = { 2016: 1.75, 2017: 1.05, 2018: 1.55, 2019: 2.35, 2020: 0.55 };
const OCTOBER_SAME: Record<number, number | null> = { 2016: 1.25, 2017: 1.5, 2018: 1.0, 2019: null, 2020: 1.35 };
function summaryFixture(edition: string, y: number): number | null {
  if (edition === `${y - 1}-04`) return APRIL_BEFORE[y] ?? 1.25;
  if (edition === `${y}-10`) return y in OCTOBER_SAME ? OCTOBER_SAME[y] : 1.25;
  if (edition >= `${y - 1}-10`) return 1.25;
  return null;
}

async function withFixture<T>(fixture: typeof trackFixture, run: () => Promise<T>): Promise<T> {
  trackFixture = fixture;
  try {
    return await run();
  } finally {
    trackFixture = null;
  }
}

for (const path of LAB_ROUTES) {
  test(`${path} ${FTR}: the four horizons read the right editions and the first-autumn outturn is October of y + 1`, async () => {
    installStub();
    dbnAbsent = new Set(["2011-10"]);
    const { payload, isError } = await tool(path, FTR, { indicator: "gdp_growth", country: "USA", from_year: "2023", to_year: "2023" });
    assert.equal(isError, false, JSON.stringify(payload));
    assert.equal(payload.outturn, "first_autumn");
    assert.equal(payload.range, "requested");
    assert.equal(payload.years.length, 1);
    const y = payload.years[0];
    assert.equal(y.year, "2023");
    assert.deepEqual(Object.keys(y.forecasts), HORIZON_IDS);
    const expected: Record<string, string> = { april_year_before: "2022-04", october_year_before: "2022-10", april_same_year: "2023-04", october_same_year: "2023-10" };
    for (const h of HORIZON_IDS) {
      assert.equal(y.forecasts[h].edition, expected[h], h);
      assert.equal(y.forecasts[h].status, "value", h);
      assert.equal(y.forecasts[h].value, editionValue(expected[h]), `${h} carries another edition's value`);
    }
    assert.equal(y.outturn.edition, "2024-10");
    assert.equal(y.outturn.value, editionValue("2024-10"));
    assert.equal(payload.error_unit, "percentage points");
  });

  test(`${FTR} on ${path}: each error is forecast minus outturn, exact to the data's decimals`, async () => {
    installStub();
    dbnAbsent = new Set(["2011-10"]);
    const { payload } = await tool(path, FTR, { indicator: "gdp_growth", country: "USA", from_year: "2023", to_year: "2023" });
    const f = payload.years[0].forecasts;
    // 2.2 - 2.45, 2.25 - 2.45, 2.3 - 2.45, 2.35 - 2.45: forecasts below the
    // outturn give negative errors.
    assert.equal(f.april_year_before.error, -0.25);
    assert.equal(f.october_year_before.error, -0.2);
    assert.equal(f.april_same_year.error, -0.15);
    assert.equal(f.october_same_year.error, -0.1);
    // Plain subtraction would carry float noise the data does not.
    assert.notEqual(2.3 - 2.45, -0.15);
    const s = payload.summary.find((x: any) => x.horizon === "april_same_year");
    assert.equal(s.over_predicted, 0);
    assert.equal(s.mean_error, -0.15, "a forecast below the outturn must give a negative bias");
  });
}

test(`${FTR}: summary statistics match hand-computed values on a small fixed fixture`, async () => {
  installStub();
  dbnAbsent = new Set(["2011-10"]);
  const { payload, isError } = await withFixture(summaryFixture, () =>
    tool("/lab/mcp", FTR, { indicator: "gdp_growth", country: "USA", from_year: "2016", to_year: "2020" }),
  );
  assert.equal(isError, false, JSON.stringify(payload));
  const by = new Map(payload.summary.map((s: any) => [s.horizon, s]));
  // April of the year before: errors 0.5, -0.2, 0.3, 1.1, -0.7.
  const a: any = by.get("april_year_before");
  assert.deepEqual(payload.years.map((t: any) => t.forecasts.april_year_before.error), [0.5, -0.2, 0.3, 1.1, -0.7]);
  assert.equal(a.n, 5);
  assert.equal(a.mean_error, 0.2); // 1.0 / 5
  assert.equal(a.mean_absolute_error, 0.56); // 2.8 / 5
  assert.equal(a.root_mean_squared_error, Math.sqrt(0.416)); // (0.25 + 0.04 + 0.09 + 1.21 + 0.49) / 5
  assert.equal(a.over_predicted, 3);
  assert.deepEqual(a.excluded, []);
  assert.equal(a.note, undefined, "n = 5 is not under 5");
  // October of the target year: errors 0, 0.25, -0.25, 0.1, with 2019 missing.
  const o: any = by.get("october_same_year");
  assert.equal(o.n, 4);
  assert.equal(o.mean_error, 0.025); // 0.1 / 4
  assert.equal(o.mean_absolute_error, 0.15); // 0.6 / 4
  assert.equal(o.root_mean_squared_error, Math.sqrt(0.03375)); // (0 + 0.0625 + 0.0625 + 0.01) / 4
  assert.equal(o.over_predicted, 2);
  assert.deepEqual(o.years_used, ["2016", "2017", "2018", "2020"]);
  // The missing year is listed with its reason, never filled.
  assert.deepEqual(o.excluded, [{ year: "2019", forecast_missing_reason: "no_value_for_year" }]);
  const y2019 = payload.years.find((t: any) => t.year === "2019").forecasts.october_same_year;
  assert.equal(y2019.status, "missing");
  assert.equal(y2019.value, null);
  assert.equal(y2019.error, undefined);
  // The small-sample note, plain and only under 5.
  assert.match(o.note, /The sample is small\./);
  assert.doesNotMatch(o.note, /significan|reliab|good|poor|accura/i);
  // The horizons that sit on the outturn: bias 0, nothing over-predicted.
  for (const h of ["october_year_before", "april_same_year"]) {
    const s: any = by.get(h);
    assert.equal(s.n, 5);
    assert.equal(s.mean_error, 0);
    assert.equal(s.root_mean_squared_error, 0);
    assert.equal(s.over_predicted, 0);
  }
});

test(`${FTR}: the arithmetic helpers keep the data's decimals and never use toFixed`, () => {
  assert.equal(decimalsOf(2.45), 2);
  assert.equal(decimalsOf(2.934535), 6);
  assert.equal(decimalsOf(1.5e-7), 8);
  assert.equal(decimalsOf(12), 0);
  assert.equal(exactDifference(2.3, 2.45), -0.15);
  assert.equal(exactDifference(2.934535, 2.8), 0.134535);
  assert.equal(exactDifference(29.15, 29.1), 0.05);
  const s = errorStatistics([0.1, 0.2]);
  assert.equal(s.mean_error, 0.15, "0.1 + 0.2 must not carry float noise into the mean");
  assert.deepEqual(errorStatistics([]), { n: 0, mean_error: null, mean_absolute_error: null, root_mean_squared_error: null, over_predicted: 0 });
  // More than 12 decimals takes the floating-point path. Hand values:
  // errors 0.3000000000000004 and -0.5, so the mean is about -0.1, the MAE
  // about 0.4 and the RMSE sqrt((0.09 + 0.25) / 2) = sqrt(0.17).
  const f = errorStatistics([0.3000000000000004, -0.5]);
  assert.equal(f.n, 2);
  assert.equal(f.over_predicted, 1);
  assert.ok(Math.abs((f.mean_error as number) - -0.1) < 1e-12, String(f.mean_error));
  assert.ok(Math.abs((f.mean_absolute_error as number) - 0.4) < 1e-12, String(f.mean_absolute_error));
  assert.ok(Math.abs((f.root_mean_squared_error as number) - Math.sqrt(0.17)) < 1e-12, String(f.root_mean_squared_error));
  const src = readFileSync(fileURLToPath(new URL("../src/core/lab.ts", import.meta.url)), "utf8").replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(src, /\.toFixed\(/, "lab.ts must not round with toFixed");
});

test(`${FTR}: a missing outturn excludes the year at every horizon, and the year stays listed`, async () => {
  installStub();
  dbnAbsent = new Set(["2011-10"]);
  // 2010's first-autumn outturn is WEO:2011-10, which DBnomics cannot load.
  const { payload } = await withFixture(summaryFixture, () =>
    tool("/lab/mcp", FTR, { indicator: "gdp_growth", country: "USA", from_year: "2010", to_year: "2011" }),
  );
  const y2010 = payload.years.find((t: any) => t.year === "2010");
  assert.ok(y2010, "2010 must be listed, not skipped");
  assert.equal(y2010.outturn.edition, "2011-10");
  assert.equal(y2010.outturn.status, "missing");
  assert.equal(y2010.outturn.value, null);
  assert.equal(y2010.outturn.missing_reason, "not_in_archive");
  for (const h of HORIZON_IDS) {
    assert.equal(y2010.forecasts[h].error, undefined, `${h} has an error without an outturn`);
    const s = payload.summary.find((x: any) => x.horizon === h);
    assert.ok(s.excluded.some((e: any) => e.year === "2010" && e.outturn_missing_reason === "not_in_archive"), `${h} does not list 2010`);
    assert.ok(!s.years_used.includes("2010"));
  }
});

test(`${FTR}: the latest outturn is the newest edition with a value, names it, and carries its base year with a rebasing note`, async () => {
  installStub();
  const newest = expectedWeoEdition(new Date());
  // The newest calendar edition is unloadable, so the newest value is the
  // IMF April 2026 vintage's 2.934535 for 2023.
  dbnAbsent = new Set(["2011-10", newest]);
  const { payload, isError } = await tool("/lab/mcp", FTR, { indicator: "gdp_growth", country: "USA", from_year: "2023", to_year: "2023", outturn: "latest" });
  assert.equal(isError, false, JSON.stringify(payload));
  assert.equal(payload.outturn, "latest");
  const o = payload.years[0].outturn;
  assert.equal(o.edition, "2026-04");
  assert.equal(o.source, "imf_dated_vintage");
  assert.equal(o.value, 2.934535);
  assert.equal(o.base_year, "2017");
  assert.equal(o.period_status, "actual");
  assert.equal(payload.years[0].forecasts.april_same_year.error, exactDifference(2.3, 2.934535));
  assert.ok(payload.notes.some((n: string) => /newer base year/.test(n) && /base_year_change/.test(n)), "latest mode needs the rebasing note");
  // The same call in first_autumn mode names October 2024 and has no rebasing note.
  const fa = await tool("/lab/mcp", FTR, { indicator: "gdp_growth", country: "USA", from_year: "2023", to_year: "2023" });
  assert.equal(fa.payload.years[0].outturn.edition, "2024-10");
  assert.ok(!fa.payload.notes.some((n: string) => /newer base year/.test(n)));
  dbnAbsent = new Set(["2011-10"]);
});

test(`${FTR}: a latest outturn never comes from an edition before October of y + 1`, async () => {
  installStub();
  dbnAbsent = new Set(["2011-10"]);
  // Editions up to April 2021 publish a value for 2020. Every edition from
  // October 2021 publishes none, so there is no outturn, and the forecast
  // editions must not stand in for one.
  const floor = (edition: string, y: number) => (edition < `${y + 1}-10` ? 1.0 : null);
  const { payload } = await withFixture(floor, () =>
    tool("/lab/mcp", FTR, { indicator: "gdp_growth", country: "USA", from_year: "2020", to_year: "2020", outturn: "latest" }),
  );
  const o = payload.years[0].outturn;
  assert.equal(o.status, "missing", JSON.stringify(o));
  assert.equal(o.value, null);
  assert.equal(o.edition, null);
  assert.equal(o.missing_reason, "no_value_for_year");
  assert.match(o.missing_detail, /No edition from 2021-10 to /);
  for (const h of HORIZON_IDS) assert.equal(payload.years[0].forecasts[h].error, undefined);
});

test(`${FTR}: a latest outturn is missing, never an older edition's, when a newer edition could not be read`, async () => {
  installStub();
  const newest = expectedWeoEdition(new Date());
  // The newest calendar edition is not in the archive (read, no data), the
  // two IMF vintages fail, and WEO:2025-04 has 2023's value. Falling back to
  // 2025-04 would hide that the IMF vintages may hold a newer value.
  dbnAbsent = new Set(["2011-10", newest]);
  imfFailStatus = 503;
  try {
    const { payload, isError } = await tool("/lab/mcp", FTR, { indicator: "gdp_growth", country: "USA", from_year: "2023", to_year: "2023", outturn: "latest" });
    assert.equal(isError, false, JSON.stringify(payload));
    const o = payload.years[0].outturn;
    assert.equal(o.status, "missing", `fell back to ${o.edition}`);
    assert.equal(o.value, null);
    assert.equal(o.edition, null);
    assert.equal(o.missing_reason, "upstream_unavailable");
    assert.deepEqual(o.editions_not_read, ["2026-04", "2025-10"]);
    assert.match(o.missing_detail, /no older edition stands in/);
    for (const h of HORIZON_IDS) assert.equal(payload.years[0].forecasts[h].error, undefined);
    assert.equal(payload.editions["2025-04"], undefined, "2025-04 must not be cited as an outturn");
    assert.ok(payload.notes.some((n: string) => /1 outturn is missing because a newer edition could not be read/.test(n)), JSON.stringify(payload.notes));
  } finally {
    imfFailStatus = null;
    dbnAbsent = new Set(["2011-10"]);
  }
});

test("the lab asks each channel for Kosovo and West Bank and Gaza under the WEO's own codes", async () => {
  for (const [country, imf, dbn] of [["XKX", "KOS", "UVK"], ["PSE", "WBG", "WBG"], ["USA", "USA", "USA"]]) {
    installStub();
    await tool("/lab/mcp", "revision_records", { indicator: "gdp_growth", country, year: "2023" });
    const imfCalls = calls.filter((u) => u.includes("api.imf.org"));
    const dbnCalls = calls.filter((u) => u.includes("api.db.nomics.world")).map((u) => decodeURIComponent(u));
    assert.equal(imfCalls.length, Object.keys(IMF_VINTAGE_FLOWS).length);
    assert.ok(imfCalls.every((u) => u.includes(`/${imf}.NGDP_RPCH.A`)), `IMF code for ${country}: ${imfCalls[0]}`);
    assert.ok(dbnCalls.length > 0 && dbnCalls.every((u) => u.includes(`/${dbn}.NGDP_RPCH.`)), `DBnomics code for ${country}: ${dbnCalls[0]?.slice(0, 200)}`);
    if (dbn !== country) assert.ok(dbnCalls.every((u) => !u.includes(`/${country}.`)), `${country} still sent to DBnomics`);
  }
});

test("an economy no WEO edition carries gets its reasons, never advice to retry", async () => {
  installStub();
  const saved = dbnAbsent;
  dbnAbsent = new Set(weoEditionsBetween("2008-04", expectedWeoEdition(new Date())));
  imfNoSeries = true;
  try {
    for (const [name, args] of [
      ["revision_records", { indicator: "gdp_growth", country: "MSR", year: "2023" }],
      [FTR, { indicator: "gdp_growth", country: "MSR" }],
      [FTR, { indicator: "gdp_growth", country: "MSR", outturn: "latest" }],
    ] as Array<[string, Record<string, unknown>]>) {
      const { payload } = await tool("/lab/mcp", name, args);
      const text = JSON.stringify(payload);
      assert.doesNotMatch(text, /Retry shortly/, `${name}: ${text.slice(0, 300)}`);
      // The method note names every reason, so only the fields are checked.
      assert.doesNotMatch(text, /"(missing_reason|code)":"upstream_unavailable"/, `${name}: ${text.slice(0, 300)}`);
      assert.doesNotMatch(text, /"status":"value"/, name);
      // Every edition answered, so none may be called unread.
      assert.doesNotMatch(text, /"missing_reason":"not_retrievable"|editions_not_read":|no_published_data/, name);
      if (name === FTR) {
        assert.ok(payload.notes.some((n: string) => /^No WEO edition StatCite reads gave a value of 'gdp_growth' for Montserrat, so no years are listed/.test(n)), text.slice(0, 300));
      } else {
        const imf = payload.records.filter((r: any) => r.source === "imf_dated_vintage");
        assert.equal(imf.length, 2);
        assert.ok(imf.every((r: any) => r.missing_reason === "not_in_archive" && /answered and holds no series MSR\.NGDP_RPCH\.A/.test(r.missing_detail)), JSON.stringify(imf));
      }
    }
  } finally {
    imfNoSeries = false;
    dbnAbsent = saved;
  }
});

test("latest mode: an IMF vintage that answers with no series is passed over, and the result says so", async () => {
  installStub();
  imfNoSeries = true;
  dbnAbsent = new Set(["2011-10", "2026-10"]);
  try {
    const { payload } = await tool("/lab/mcp", FTR, { indicator: "gdp_growth", country: "USA", from_year: "2023", to_year: "2023", outturn: "latest" });
    const o = payload.years[0].outturn;
    assert.equal(o.status, "value", JSON.stringify(o));
    assert.equal(o.edition, "2025-04");
    assert.equal(o.value, editionValue("2025-04"));
    const text = JSON.stringify(payload.notes);
    assert.match(text, /The IMF dated vintages 2025-10 and 2026-04 answered with no series for United States, so an outturn here can come from an older edition/);
    assert.doesNotMatch(text, /Retry shortly|newer edition could not be read\./);
  } finally {
    imfNoSeries = false;
    dbnAbsent = new Set(["2011-10"]);
  }
});

test("no listed years is never reported as no value when editions do hold the series", async () => {
  installStub();
  // 2026-10 is absent, so 2025 has forecasts and no first-autumn outturn.
  dbnAbsent = new Set(["2011-10", "2026-10"]);
  trackFixture = (edition, year) => editionValue(edition) + year / 1000;
  try {
    const { payload, isError } = await tool("/lab/mcp", FTR, { indicator: "gdp_growth", country: "USA", from_year: "2025" });
    assert.equal(isError, false, JSON.stringify(payload));
    assert.deepEqual(payload.years, []);
    const text = JSON.stringify(payload.notes);
    assert.match(text, /No year in the range has both the chosen outturn and a forecast, so no years are listed/);
    assert.doesNotMatch(text, /gave a value of|may not cover it/);
  } finally {
    trackFixture = null;
    dbnAbsent = new Set(["2011-10"]);
  }
});

test("when some editions were read and the IMF is down, the error does not say none could be read", async () => {
  installStub();
  dbnAbsent = new Set(["2011-10", "2026-10"]);
  imfFailStatus = 503;
  try {
    const { payload, isError } = await tool("/lab/mcp", FTR, { indicator: "gdp_growth", country: "USA", outturn: "latest" });
    assert.equal(isError, true, JSON.stringify(payload).slice(0, 300));
    assert.match(payload.error, /^No year in the range has both an outturn and a forecast of 'gdp_growth' for United States\. At least one WEO edition could not be read/);
    assert.doesNotMatch(payload.error, /No WEO edition|because an upstream source failed/);
  } finally {
    imfFailStatus = null;
    dbnAbsent = new Set(["2011-10"]);
  }
});

test("latest mode: a permanent failure (404) of a newer edition is not_retrievable, with no retry advice", async () => {
  installStub();
  const newest = expectedWeoEdition(new Date());
  dbnAbsent = new Set(["2011-10", newest]);
  imfFailStatus = 404;
  try {
    const { payload, isError } = await tool("/lab/mcp", FTR, { indicator: "gdp_growth", country: "USA", from_year: "2023", to_year: "2023", outturn: "latest" });
    assert.equal(isError, false, JSON.stringify(payload));
    const o = payload.years[0].outturn;
    assert.equal(o.status, "missing", `fell back to ${o.edition}`);
    assert.equal(o.missing_reason, "not_retrievable");
    assert.deepEqual(o.editions_not_read, ["2026-04", "2025-10"]);
    assert.equal(payload.editions["2025-04"], undefined, "2025-04 must not be cited as an outturn");
    const note = payload.notes.find((n: string) => /missing because a newer edition could not be read/.test(n));
    assert.ok(note, JSON.stringify(payload.notes));
    assert.doesNotMatch(note, /Retry shortly/);
  } finally {
    imfFailStatus = null;
    dbnAbsent = new Set(["2011-10"]);
  }
});

test(`${FTR}: when no latest candidate gives a value, each candidate's own reason is reported`, async () => {
  installStub();
  const newest = expectedWeoEdition(new Date());
  dbnAbsent = new Set(["2011-10", newest]);
  const floor = (edition: string, y: number) => (edition < `${y + 1}-10` ? 1.0 : null);
  try {
    const { payload } = await withFixture(floor, () =>
      tool("/lab/mcp", FTR, { indicator: "gdp_growth", country: "USA", from_year: "2020", to_year: "2020", outturn: "latest" }),
    );
    const o = payload.years[0].outturn;
    assert.equal(o.status, "missing");
    // The newest candidate is not in the archive, which is the real reason.
    assert.equal(o.missing_reason, "not_in_archive");
    assert.deepEqual(o.candidate_reasons[0], { edition: newest, missing_reason: "not_in_archive" });
    assert.equal(o.candidate_reasons.at(-1).edition, "2021-10");
    assert.ok(o.candidate_reasons.slice(1).every((c: any) => c.missing_reason === "no_value_for_year"), JSON.stringify(o.candidate_reasons));
    assert.equal(o.editions_not_read, undefined);
  } finally {
    dbnAbsent = new Set(["2011-10"]);
  }
});

test(`${FTR}: a latest outturn can be the October y + 1 edition itself`, async () => {
  installStub();
  dbnAbsent = new Set(["2011-10"]);
  // Only editions up to October 2021 publish 2020, so the newest value for
  // 2020 is the first-autumn edition.
  const upToFirstAutumn = (edition: string, y: number) => (edition >= `${y - 1}-04` && edition <= `${y + 1}-10` ? 1.0 : null);
  const { payload } = await withFixture(upToFirstAutumn, () =>
    tool("/lab/mcp", FTR, { indicator: "gdp_growth", country: "USA", from_year: "2020", to_year: "2020", outturn: "latest" }),
  );
  const o = payload.years[0].outturn;
  assert.equal(o.status, "value", JSON.stringify(o));
  assert.equal(o.edition, "2021-10");
  assert.equal(o.value, 1.0);
});

test(`${FTR}: the default range keeps a year inside it that lacks an outturn`, async () => {
  installStub();
  dbnAbsent = new Set(["2011-10"]);
  const everywhere = (edition: string, y: number) => (edition >= `${y - 1}-04` ? 1.0 : null);
  const { payload } = await withFixture(everywhere, () => tool("/lab/mcp", FTR, { indicator: "gdp_growth", country: "USA" }));
  assert.equal(payload.range, "default");
  const listed = payload.years.map((t: any) => Number(t.year));
  // Contiguous from the first to the last year, 2010 included.
  assert.deepEqual(listed, Array.from({ length: listed.length }, (_, i) => listed[0] + i));
  assert.ok(listed[0] < 2010 && listed.at(-1) > 2010, `the range ${listed[0]} to ${listed.at(-1)} does not span 2010`);
  const y2010 = payload.years.find((t: any) => t.year === "2010");
  assert.equal(y2010.outturn.edition, "2011-10");
  assert.equal(y2010.outturn.missing_reason, "not_in_archive");
  for (const s of payload.summary) {
    assert.ok(s.excluded.some((e: any) => e.year === "2010" && e.outturn_missing_reason === "not_in_archive"), `${s.horizon} does not list 2010`);
  }
});

test(`${FTR}: the summary counts included years whose IMF-vintage outturn is an estimate or projection, and keeps them`, async () => {
  installStub();
  dbnAbsent = new Set(["2011-10"]);
  // 2024's first-autumn outturn is the IMF October 2025 vintage (2.8). With
  // LATEST_ACTUAL_ANNUAL_DATA 2023 that edition marks 2024 as an estimate or
  // projection. 2023's outturn is WEO:2024-10, read through DBnomics, which is
  // unclassified and is not counted.
  const fixture = (edition: string, y: number) => (y >= 2022 && edition >= `${y - 1}-04` ? 2.5 : null);
  octLatestActual = "2023";
  try {
    const { payload } = await withFixture(fixture, () =>
      tool("/lab/mcp", FTR, { indicator: "gdp_growth", country: "USA", from_year: "2023", to_year: "2024" }),
    );
    const o2024 = payload.years.find((t: any) => t.year === "2024").outturn;
    assert.equal(o2024.edition, "2025-10");
    assert.equal(o2024.period_status, "estimate_or_projection");
    assert.equal(payload.years.find((t: any) => t.year === "2023").outturn.period_status, "unclassified");
    for (const s of payload.summary) {
      assert.equal(s.n, 2, s.horizon);
      assert.ok(s.years_used.includes("2024"), `${s.horizon} dropped 2024 instead of counting it`);
      assert.equal(s.outturn_estimate_or_projection, 1, s.horizon);
    }
    assert.ok(payload.notes.some((n: string) => /can only see outturns from IMF dated vintages/.test(n)));
  } finally {
    octLatestActual = null;
  }
  // With 2024 actual in that vintage, nothing is counted.
  installStub();
  const { payload: actual } = await withFixture(fixture, () =>
    tool("/lab/mcp", FTR, { indicator: "gdp_growth", country: "USA", from_year: "2023", to_year: "2024" }),
  );
  for (const s of actual.summary) assert.equal(s.outturn_estimate_or_projection, 0, s.horizon);
});

test(`${FTR}: the first-autumn outturn carries the IMF vintage's base year where it states one`, async () => {
  installStub();
  dbnAbsent = new Set(["2011-10"]);
  // 2024's first-autumn outturn is the IMF October 2025 vintage (2.8, base 2012).
  const { payload } = await tool("/lab/mcp", FTR, { indicator: "gdp_growth", country: "USA", from_year: "2024", to_year: "2024" });
  const o = payload.years[0].outturn;
  assert.equal(o.edition, "2025-10");
  assert.equal(o.value, 2.8);
  assert.equal(o.base_year, "2012");
  assert.equal(o.latest_actual_annual_data, "2024");
});

test(`${FTR}: every value names an edition cited once in editions, with the citation revision_records gives`, async () => {
  installStub();
  dbnAbsent = new Set(["2011-10"]);
  const { payload, rpc: raw } = await tool("/lab/mcp", FTR, { indicator: "gdp_growth", country: "USA" });
  assert.deepEqual(raw.result.structuredContent, payload);
  const used = new Set<string>();
  for (const t of payload.years) {
    for (const v of [t.outturn, ...HORIZON_IDS.map((h) => t.forecasts[h])]) {
      assert.ok(payload.sources[v.source]?.license, `${t.year} ${v.edition}: source '${v.source}' has no licensed block`);
      if (v.status === "value") {
        assert.equal(typeof v.value, "number");
        assert.ok(payload.editions[v.edition], `${t.year}: value from ${v.edition} has no citation in editions`);
        assert.equal(v.citation, undefined, "citations live in editions, once each");
        used.add(v.edition);
      } else {
        assert.equal(v.value, null);
      }
    }
  }
  assert.deepEqual(Object.keys(payload.editions).sort(), [...used].sort(), "editions must hold exactly the editions that supply a value");
  // The licence is printed once per source block, never per value.
  const text = JSON.stringify(payload);
  assert.equal(text.split(IMF_LICENSE.slice(0, 60)).length - 1, Object.keys(payload.sources).length);
  // Each edition's citation is the one revision_records gives that edition.
  const rr = await tool("/lab/mcp", "revision_records", { indicator: "gdp_growth", country: "USA", year: "2023" });
  const shared = rr.payload.records.filter((r: any) => r.status === "value" && payload.editions[r.edition]);
  assert.ok(shared.length >= 4, `only ${shared.length} editions to compare, so the parity loop tests little`);
  for (const rec of shared) {
    assert.deepEqual(payload.editions[rec.edition], rec.citation, `${rec.edition}: citation differs from revision_records`);
  }
});

test(`${FTR}: the default range runs from the first to the last year with an outturn and a forecast`, async () => {
  installStub();
  dbnAbsent = new Set(["2011-10"]);
  const { payload } = await tool("/lab/mcp", FTR, { indicator: "gdp_growth", country: "USA" });
  // The stub carries values for 2022 and 2023 only (2024 has an outturn and
  // no forecast), so the default range is 2022 to 2023.
  assert.equal(payload.range, "default");
  assert.equal(payload.from_year, "2022");
  assert.equal(payload.to_year, "2023");
  assert.deepEqual(payload.years.map((t: any) => t.year), ["2022", "2023"]);
});

test(`${FTR}: a pre-2010 fiscal edition stays missing as an unmapped older subject code`, async () => {
  installStub();
  dbnAbsent = new Set(["2011-10"]);
  const { payload, isError } = await tool("/lab/mcp", FTR, { indicator: "govt_debt_gdp", country: "USA", from_year: "2009", to_year: "2009" });
  assert.equal(isError, false, JSON.stringify(payload));
  for (const h of HORIZON_IDS) {
    const f = payload.years[0].forecasts[h];
    assert.equal(f.status, "missing", h);
    assert.equal(f.value, null, h);
    assert.equal(f.missing_reason, "subject_code_not_mapped", h);
  }
});

test(`${FTR}: years are validated before any upstream call`, async () => {
  const last = lastTargetYear(expectedWeoEdition(new Date()));
  const bad: Array<[Record<string, string>, RegExp]> = [
    [{ from_year: "20x5" }, /'from_year' must be a four-digit year/],
    [{ to_year: "24" }, /'to_year' must be a four-digit year/],
    [{ from_year: "2007" }, /'from_year' must be from 2008 to /],
    [{ to_year: String(last + 1) }, new RegExp(`'to_year' must be from 2008 to ${last}`)],
    [{ from_year: "2020", to_year: "2015" }, /must not be after/],
    [{ outturn: "final" }, /'outturn' must be one of first_autumn, latest/],
  ];
  for (const [args, msg] of bad) {
    installStub();
    const { payload, isError } = await tool("/lab/mcp", FTR, { indicator: "gdp_growth", country: "USA", ...args });
    assert.equal(isError, true, JSON.stringify(args));
    assert.match(payload.error, msg, JSON.stringify(payload));
    assert.equal(payload.code, "invalid_parameter");
    assert.equal(calls.length, 0, `validation of ${JSON.stringify(args)} reached upstream`);
  }
  // The last covered year is accepted.
  installStub();
  const ok = await tool("/lab/mcp", FTR, { indicator: "gdp_growth", country: "USA", from_year: String(last), to_year: String(last) });
  assert.equal(ok.isError, false, JSON.stringify(ok.payload));
});

test(`${FTR}: makes the same upstream calls as revision_records, no more`, async () => {
  installStub();
  dbnAbsent = new Set(["2011-10"]);
  await tool("/lab/mcp", "revision_records", { indicator: "gdp_growth", country: "USA", year: "2023" });
  const rrCalls = [...calls].sort();
  installStub();
  await tool("/lab/mcp", FTR, { indicator: "gdp_growth", country: "USA", outturn: "latest" });
  assert.equal(calls.length, 1 + Object.keys(IMF_VINTAGE_FLOWS).length, JSON.stringify(calls));
  assert.deepEqual([...calls].sort(), rrCalls);
});

test(`${FTR} is restricted to the as_of-capable indicators`, async () => {
  installStub();
  const { payload, isError } = await tool("/lab/mcp", FTR, { indicator: "inflation_cpi", country: "USA" });
  assert.equal(isError, true);
  assert.match(payload.error, /forecast_track_record covers only the indicators with dated WEO editions/);
  assert.equal(calls.length, 0);
});

test(`/mcp does not list or serve ${FTR}`, async () => {
  installStub();
  const list = await rpc("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" });
  assert.ok(!list.text.includes(FTR), `${FTR} leaked onto /mcp`);
  const r = await rpc("/mcp", { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: FTR, arguments: { indicator: "gdp_growth", country: "USA" } } });
  assert.equal(r.json.error?.code, -32602, r.text);
  assert.equal(calls.length, 0);
  for (const path of LAB_ROUTES) {
    const l = await rpc(path, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    const t = l.json.result.tools.find((x: { name: string }) => x.name === FTR);
    assert.ok(t, `${path} does not list ${FTR}`);
    assert.match(t.description, COVERAGE_SENTENCE);
  }
});

test("the lab instructions no longer say the lab carries no evaluation of forecasts", async () => {
  for (const path of LAB_ROUTES) {
    const init = await rpc(path, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25" } });
    const text = init.json.result.instructions;
    assert.doesNotMatch(text, /no evaluation of forecasts/);
    assert.match(text, /forecast_track_record/);
    const res = await handleRequest(new Request(`https://statcite.test${path}`, { method: "GET" }), env);
    assert.ok(JSON.parse(await res.text()).tools.includes(FTR), `${path} GET descriptor does not list ${FTR}`);
  }
});

for (const path of LAB_ROUTES) {
  for (const country of REFUSED_INPUTS) {
    test(`${path} ${FTR} refuses '${country}' before any upstream call`, async () => {
      installStub();
      const { payload, isError } = await tool(path, FTR, { indicator: "gdp_growth", country });
      assert.equal(isError, true, JSON.stringify(payload));
      assert.equal(payload.details?.not_covered, true, JSON.stringify(payload));
      assert.equal(calls.length, 0, `refusal reached upstream: ${JSON.stringify(calls)}`);
    });
  }

  test(`${path} ${FTR} serves Barbados`, async () => {
    installStub();
    const { payload, isError } = await tool(path, FTR, { indicator: "gdp_growth", country: "Barbados" });
    assert.equal(isError, false, JSON.stringify(payload));
    assert.equal(payload.country.iso3, "BRB");
    assert.ok(calls.length > 0);
    assert.ok(payload.years.some((t: any) => t.outturn.status === "value"));
  });

  test(`${path} a batch is refused the ${FTR} call that would pass the work budget`, async () => {
    installStub();
    const budget = 15;
    const weight = 1 + Object.keys(IMF_VINTAGE_FLOWS).length;
    const fit = Math.floor(budget / weight);
    // A revision_records call and forecast_track_record calls weigh the same.
    const batch = Array.from({ length: fit + 1 }, (_, i) => ({
      jsonrpc: "2.0", id: i + 1, method: "tools/call",
      params: i === 0
        ? { name: "revision_records", arguments: { indicator: "gdp_growth", country: "USA", year: "2023" } }
        : { name: FTR, arguments: { indicator: "gdp_growth", country: "USA" } },
    }));
    const r = await rpc(path, batch);
    const byId = new Map((r.json as any[]).map((b) => [b.id, b]));
    for (let i = 1; i <= fit; i++) assert.equal(byId.get(i)?.result?.isError, false, `call ${i} should fit: ${JSON.stringify(byId.get(i))}`);
    const over = byId.get(fit + 1);
    assert.equal(over?.result?.isError, true, `call ${fit + 1} should be refused`);
    assert.match(over.result.content[0].text, /more upstream work than one request may make/);
  });
}

test("method_rules carries the outturn rule as a StatCite convention", async () => {
  const { payload } = await tool("/lab/mcp", "method_rules", { rule: "outturn" });
  const r = payload.rules[0];
  assert.equal(r.id, "outturn");
  assert.equal(r.basis, "statcite_convention");
  for (const s of ["first_autumn", "latest", "forecast minus the outturn", "positive error means the forecast was above the outturn", "mean absolute error", "root mean squared error", "over-predicted"]) {
    assert.ok(r.text.includes(s), `the outturn rule does not state '${s}'`);
  }
  assert.doesNotMatch(r.text, /\bstandard\b/i, "no claim the convention is standard without a source");
  assert.doesNotMatch(r.text, new RegExp(`[;${String.fromCharCode(0x2014)}]`), "house style: no semicolons or em dashes");
});
