// Audit of 26 December 2026, the site, spec and publishing findings. Each test
// compares a public file with what the code does. No network.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { installFetchStub, call } from "./helpers.ts";
import { STANDARD_DM_METADATA, dmValuesBody, isDataMapperMetadataUrl, isDataMapperValuesUrl, DM_CODES } from "./dm-fixtures.ts";
import { _clearMemCache } from "../src/core/upstream.ts";
import { worldBankCitation } from "../src/core/citations.ts";

const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const SPEC = JSON.parse(read("site/openapi.json"));

// --- the spec describes what the service returns -----------------------------

/** Fields the answer has and the schema does not, and values of a type it refuses. */
function misfits(value: unknown, schema: any, at = "$"): string[] {
  if (schema?.$ref) schema = SPEC.components.schemas[schema.$ref.split("/").pop()];
  if (!schema) return [];
  const kind = value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
  const types: string[] = [schema.type ?? []].flat();
  if (types.length && !types.includes(kind) && !(kind === "number" && types.includes("integer"))) {
    return [`${at} is ${kind}, the spec says ${types.join(" or ")}`];
  }
  if (kind === "array") return (value as unknown[]).flatMap((v, i) => misfits(v, schema.items, `${at}[${i}]`));
  if (kind !== "object") return [];
  return Object.entries(value as object).flatMap(([k, v]) => {
    const sub = schema.properties?.[k];
    if (sub) return misfits(v, sub, `${at}.${k}`);
    if (typeof schema.additionalProperties === "object") return misfits(v, schema.additionalProperties, `${at}.${k}`);
    return schema.properties && schema.additionalProperties !== true ? [`${at}.${k} is not in the spec`] : [];
  });
}

const okSchema = (route: string, method = "get") => SPEC.paths[route][method].responses["200"].content["application/json"].schema;

const json = (body: unknown, status = 200) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function stub(route: (url: string) => Response): void {
  _clearMemCache();
  globalThis.fetch = (async (input: RequestInfo | URL) =>
    route(typeof input === "string" ? input : input instanceof URL ? input.href : input.url)) as typeof fetch;
}

test("a snapshot answer is described by the spec, and so is every field it can carry", async () => {
  installFetchStub();
  const res = await call("/v1/snapshot/USA");
  assert.equal(res.status, 200);
  const body = (await res.json()) as any;
  assert.ok(body.indicators.length > 0 && body.indicators[0].indicator, "expected indicator rows");
  assert.deepEqual(misfits(body, okSchema("/v1/snapshot/{country}")), []);

  const src = read("server/src/core/snapshot.ts");
  const fields = (name: string) => {
    const block = new RegExp(`export interface ${name} \\{\\n([\\s\\S]*?)\\n\\}`).exec(src)![1];
    return [...block.matchAll(/^ {2}(\w+)\??:/gm)].map((m) => m[1]);
  };
  const schema = okSchema("/v1/snapshot/{country}");
  assert.deepEqual(fields("Snapshot").filter((f) => !schema.properties[f]), []);
  assert.deepEqual(fields("SnapshotItem").filter((f) => !schema.properties.indicators.items.properties[f]), []);
});

test("a cached status probe and a series with no unit pass the spec's types", async () => {
  installFetchStub();
  await call("/v1/status");
  const body = (await (await call("/v1/status")).json()) as any;
  assert.ok(Object.values(body.upstreams).some((u: any) => u.ms === null && u.cached === true), "expected a cached probe");
  assert.deepEqual(misfits(body, okSchema("/v1/status")), []);
  assert.deepEqual(misfits({ unit: null }, SPEC.components.schemas.SeriesResult), []);
});

test("a mismatch with a revision check is described by the spec", async () => {
  stub((url) => {
    if (isDataMapperMetadataUrl(url)) return json(STANDARD_DM_METADATA);
    if (isDataMapperValuesUrl(url, DM_CODES.govt_debt_gdp)) {
      return json(dmValuesBody(DM_CODES.govt_debt_gdp, { USA: { "2023": 121.7, "2029": 135.5, "2031": 142.1 } }));
    }
    return json({ error: "no fixture" }, 404);
  });
  const body = (await (await call("/v1/verify?indicator=govt_debt_gdp&country=USA&period=2023&value=130")).json()) as any;
  assert.equal(body.verdict, "mismatch");
  assert.ok(body.revision_check, "expected a revision check");
  assert.deepEqual(misfits(body, okSchema("/v1/verify")), []);
});

test("an Anguilla absence and a failed batch claim are described by the spec", async () => {
  const eccb = {
    source: "Eastern Caribbean Central Bank", source_id: "eccb", source_url: "https://www.eccb-centralbank.org/",
    table_id: "debt-to-gdp", table_title: "Debt to Gross Domestic Product", country: { iso3: "AIA", name: "Anguilla" },
    frequency: "a", data_as_at: "2026-06-08", retrieved_at: "2026-09-01T00:00:00Z", periods: ["2024"],
    series: [
      { label: "Central Government Debt to GDP", unit: "%", observations: [{ period: "2024", value: 18.1 }] },
      { label: "Total Public Sector Debt to GDP", unit: "%", observations: [{ period: "2024", value: 21 }] },
    ],
  };
  stub((url) => {
    if (url.includes("/data/eccb/debt-to-gdp/a/AIA.json")) return json(eccb);
    if (url.includes("api.worldbank.org")) return json([{ page: 1, pages: 0, per_page: 1000, total: 0 }, null]);
    if (isDataMapperMetadataUrl(url)) return json(STANDARD_DM_METADATA);
    if (url.includes("datamapper")) return json(dmValuesBody(DM_CODES.govt_debt_gdp, { USA: { "2024": 120 } }));
    return json({ message: "Series not found" }, 404);
  });
  const one = (await (await call("/v1/verify?indicator=govt_debt_gdp&country=AIA&period=2024&value=30")).json()) as any;
  assert.equal(one.not_verified_because, "no_published_data", JSON.stringify(one).slice(0, 300));
  assert.deepEqual(misfits(one, okSchema("/v1/verify")), []);

  const res = await call("/v1/verify_claims", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ claims: [{ indicator: "govt_debt_gdp", country: "Nauru", period: "2024", claimed_value: 30 }] }),
  });
  const batch = (await res.json()) as any;
  assert.equal(batch.results[0].ok, false);
  assert.ok(batch.results[0].code && batch.results[0].details, "expected a code and details");
  assert.deepEqual(misfits(batch, okSchema("/v1/verify_claims", "post")), []);
});

// --- public text -------------------------------------------------------------

test("the llms files give the HTTP spelling of a row selector", () => {
  for (const file of ["site/llms.txt", "site/llms-full.txt"]) {
    const lines = read(file).split("\n").filter((l) => /Add [`']#Row Label[`']/.test(l));
    assert.equal(lines.length, 1, file);
    assert.match(lines[0], /&row=/, file);
  }
});

test("/bench defines Within-Tolerance Rate over questions, with refusals counted", () => {
  const description = /"name": "Within-Tolerance Rate",\s*"description": "([^"]*)"/.exec(read("site/bench.html"))![1];
  assert.match(description, /scoreable questions/);
  assert.match(description, /refusal counts against/i);
  assert.doesNotMatch(description, /Share of answers/);
});

test("llms-full.txt lists every /v1/series parameter and no page promises a snapshot count", () => {
  const rest = read("server/src/rest.ts");
  const at = rest.indexOf('path === "/v1/series"');
  const accepted = /rejectUnknownParams\(q, \[([^\]]*)\]/.exec(rest.slice(at))![1].match(/[a-z_]+/g)!;
  const line = read("site/llms-full.txt").split("\n").find((l) => l.startsWith("- /v1/series?"))!;
  assert.deepEqual(accepted.filter((p) => !new RegExp(`[?&]${p}=`).test(line)), []);

  const site = readdirSync(new URL("../../site/", import.meta.url)).filter((f) => /\.(html|txt|json)$/.test(f));
  for (const file of [...site.map((f) => `site/${f}`), "README.md", "apify/README.md"]) {
    assert.doesNotMatch(read(file), /\b(11|eleven) headline indicators/i, file);
  }
});

test("the /docs export_formats sample is what the service builds", () => {
  const pre = /<pre>("export_formats": \{[\s\S]*?\})<\/pre>/.exec(read("site/docs.html"))![1];
  const shown = JSON.parse(`{${pre.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")}}`).export_formats;
  const built = worldBankCitation({ now: () => new Date("2026-12-26T00:00:00Z") } as any, {
    indicatorId: "FP.CPI.TOTL.ZG",
    indicatorName: "Inflation, consumer prices (annual %)",
    iso3: "BRB",
  }).export_formats;
  assert.deepEqual(shown, built);
});

test("/sources does not tell a reader without JavaScript that the ledger needs it", () => {
  const page = read("site/sources.html");
  assert.match(page, /ledger:prerender:start -->\s*<div/, "the prerendered ledger must be there");
  assert.doesNotMatch(page, /renders the ledger with JavaScript/);
});

const lastmods = () =>
  new Map([...read("site/sitemap.xml").matchAll(/<loc>https:\/\/statcite\.com([^<]*)<\/loc><lastmod>([^<]*)</g)].map((m) => [m[1], m[2]]));

test("every page's dateModified equals its sitemap lastmod", () => {
  const dates = lastmods();
  let seen = 0;
  for (const file of readdirSync(new URL("../../site/", import.meta.url)).filter((f) => f.endsWith(".html"))) {
    const modified = /"dateModified": "([^"]+)"/.exec(read(`site/${file}`))?.[1];
    if (!modified) continue;
    seen += 1;
    const route = file === "index.html" ? "/" : `/${file.replace(/\.html$/, "")}`;
    assert.equal(modified, dates.get(route), file);
  }
  assert.ok(seen >= 2, "expected /docs and /guide to carry dateModified");
});

test("every page in the sitemap has its own five-minute cache rule", () => {
  const headers = read("site/_headers");
  const pages = [...lastmods().keys()].filter((p) => !/\.\w+$/.test(p));
  assert.ok(pages.length >= 7);
  for (const page of pages) {
    assert.ok(headers.includes(`\n${page}\n  Cache-Control: public, max-age=300\n`), `${page} has no max-age=300 block`);
  }
});

test("/privacy says the search text goes to DBnomics, which is what a thin search does", async () => {
  const sent: string[] = [];
  stub((url) => {
    sent.push(url);
    return json({ results: { docs: [] } });
  });
  await call("/v1/search?q=zzqx%20private%20phrase");
  assert.ok(sent.some((u) => u.includes("api.db.nomics.world") && u.includes("zzqx%20private%20phrase")), sent.join("\n"));
  assert.match(read("site/privacy.html"), /search text itself is sent to DBnomics/);
});

test("the Apify README's inflation example asks for a year the US index covers", () => {
  assert.equal(/\(1995\) worth in (\d{4}) money/.exec(read("apify/README.md"))![1], "2024");
});

test("every action in the registry publishing workflow is pinned to a commit", () => {
  const uses = read(".github/workflows/publish-mcp.yml").split("\n").filter((l) => /^\s*(- )?uses:/.test(l));
  assert.ok(uses.length >= 3);
  for (const line of uses) assert.match(line, /uses: [\w./-]+@[0-9a-f]{40} # v\d+/);
});
