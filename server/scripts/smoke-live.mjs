// Live smoke test: exercises the real handler against real upstream APIs.
// Run: npm run smoke                     (in process, against the working tree)
//      BASE=https://statcite.com npm run smoke   (over the wire, against the
//                                                 deployed Worker)
// Network required either way; every call is a safe read-only one.
import { handleRequest } from "../src/index.ts";
import { makeCall, makeTally, withRetry } from "./smoke-call.mjs";

const env = {
  ASSETS: { fetch: async () => new Response("site", { headers: { "content-type": "text/html" } }) },
  BASE_URL: "https://statcite.com",
  FRED_API_KEY: process.env.FRED_API_KEY || undefined,
};

const BASE = process.env.BASE;
const call = makeCall(env, BASE, { fetch, handleRequest });
const mcp = (body) =>
  call("/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify(body),
  });

const tally = makeTally();
let id = 0;

// This smoke test hits ~20 live third-party endpoints. On the scheduled run a
// failure paints the badge red as the aliveness signal — so a single transient
// upstream blip (a World Bank/IMF/Frankfurter timeout at the wrong minute) must
// NOT be allowed to cry wolf, or the signal stops meaning "StatCite is broken".
// A genuine StatCite defect fails deterministically and survives a retry; an
// upstream hiccup passes on the next attempt. Same transient-retry posture the
// bench and the fetch layer already use. Only failures that LOOK transient are
// retried — a logic failure (wrong verdict, missing field) fails fast.
// An outage longer than the retries is printed DOWN and warned about, and does
// not fail the run: 5 of the 16 scheduled runs from 2 to 16 December 2026 were
// red for a World Bank, ECB or DBnomics outage while StatCite was answering.
// withRetry and makeTally in smoke-call.mjs decide which failures may be excused
// that way.

async function tool(name, args, check, { strict = false } = {}) {
  // The payload travels with its own attempt. Kept outside, the first attempt's
  // outage would still be in hand when the last one failed for another reason.
  const { ok, detail, retried, payload, ours } = await withRetry(async () => {
    const res = await mcp({ jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } });
    // Over the wire the body is not guaranteed to be JSON: an edge error page
    // is HTML, and res.json() would throw past withRetry. "non-JSON 502" is
    // matched by looksTransient, so it retries and then reports honestly.
    let rpc;
    try {
      rpc = await res.json();
    } catch {
      return { ok: false, detail: `non-JSON ${res.status} body` };
    }
    const isError = Boolean(rpc?.result?.isError);
    let payload;
    try { payload = JSON.parse(rpc?.result?.content?.[0]?.text ?? "null"); } catch { payload = rpc?.result?.content?.[0]?.text; }
    let ok = !isError;
    let detail = "";
    if (ok && check) {
      try { detail = check(payload) ?? ""; } catch (e) { ok = false; detail = e.message; }
    }
    if (!ok) detail = `${detail ? `${detail} ` : ""}${JSON.stringify(payload ?? rpc).slice(0, 240)}`;
    return { ok, detail, payload };
  });
  const word = tally.record({ ok, payload, strict: strict || ours });
  console.log(`${word}${retried ? " (after retries)" : ""} ${name}(${JSON.stringify(args).slice(0, 90)}) ${detail}`);
  return payload;
}

// Protocol
const init = await mcp({ jsonrpc: "2.0", id: ++id, method: "initialize", params: { protocolVersion: "2025-11-25" } });
console.log(`${tally.record({ ok: init.status === 200, strict: true })} initialize -> ${init.status}`);
const toolsList = await (await mcp({ jsonrpc: "2.0", id: ++id, method: "tools/list" })).json();
console.log(`PASS tools/list -> ${toolsList.result.tools.length} tools`);

// 2026-07-28 dual-era, live. Two things must BOTH hold on production: the
// modern era answers, and the legacy era is unchanged. Asserting only the
// first would let a regression that broke every existing client ship green.
{
  const disc = await (await call("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": "server/discover",
    },
    body: JSON.stringify({
      jsonrpc: "2.0", id: ++id, method: "server/discover",
      params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } },
    }),
  })).json();
  const r = disc?.result;
  const ok = r?.resultType === "complete" && Array.isArray(r?.supportedVersions) && r.supportedVersions.includes("2026-07-28");
  console.log(`${tally.record({ ok, strict: true })} server/discover (2026-07-28) -> versions=${r?.supportedVersions?.join(",")} serverInfo=${r?.serverInfo?.version ?? r?._meta?.["io.modelcontextprotocol/serverInfo"]?.version}`);

  // Header/body disagreement must be refused, not served.
  const bad = await call("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": "tools/call",
    },
    body: JSON.stringify({
      jsonrpc: "2.0", id: ++id, method: "tools/list",
      params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } },
    }),
  });
  const badBody = await bad.json();
  const refused = bad.status === 400 && badBody?.error?.code === -32020;
  console.log(`${tally.record({ ok: refused, strict: true })} header-mismatch must-refuse -> ${bad.status} code=${badBody?.error?.code}`);

  // And the legacy handshake still works, unshaped.
  const legacy = await (await mcp({ jsonrpc: "2.0", id: ++id, method: "initialize", params: { protocolVersion: "2025-06-18" } })).json();
  const legacyOk = legacy?.result?.protocolVersion === "2025-06-18" && legacy.result.resultType === undefined;
  console.log(`${tally.record({ ok: legacyOk, strict: true })} legacy initialize unchanged -> ${legacy?.result?.protocolVersion} (no modern shaping: ${legacy?.result?.resultType === undefined})`);
}

// Core tools against live data
await tool("get_indicator", { indicator: "inflation_cpi", country: "Barbados", latest_only: true },
  (p) => `latest ${p.observations[0].period}=${p.observations[0].value?.toFixed(2)} | ${p.citation.source}`);
await tool("get_indicator", { indicator: "gdp_growth", country: "world", start_year: 2020 },
  (p) => `world growth obs=${p.observations.length}`);
await tool("get_indicator", { indicator: "govt_debt_gdp", country: "Japan", latest_only: true },
  (p) => `JPN debt ${p.observations[0].period}=${p.observations[0].value?.toFixed(1)}% src=${p.citation.source}`);
// SDMX sources (BIS/ECB) — the newest, least-proven code paths.
await tool("get_indicator", { indicator: "policy_rate", country: "USA", latest_only: true },
  (p) => { if (p.citation.source !== "Bank for International Settlements") throw new Error(`wrong source ${p.citation.source}`); return `US policy rate ${p.observations[0].period}=${p.observations[0].value}%`; });
await tool("get_indicator", { indicator: "euro_area_hicp", country: "euro area", latest_only: true },
  (p) => `euro HICP ${p.observations[0].period}=${p.observations[0].value}%`);
// The XM-collision regression, live: "low income countries" must NOT return a
// policy rate (it shares the BIS euro-area code) — here a REFUSAL is the pass,
// so assert the negative inline rather than through tool() (which never
// counts an error as a pass).
{
  const rpc = await (await mcp({ jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name: "get_indicator", arguments: { indicator: "policy_rate", country: "LIC" } } })).json();
  // By its code, because an outage or a crash is an error too and proves nothing.
  const text = rpc?.result?.content?.[0]?.text ?? "";
  let code;
  try { code = JSON.parse(text).code; } catch { /* reported below */ }
  const refused = Boolean(rpc?.result?.isError) && code === "no_published_data";
  console.log(`${tally.record({ ok: refused, strict: true })} policy_rate(LIC) must-refuse (XM-collision guard) ${refused ? "" : `expected a no_published_data refusal, got ${text.slice(0, 200)}`}`);
}
// The IMF's own dated WEO vintage (api.imf.org, SDMX 3.0). Assert the SOURCE,
// not just a value: this path falls back to DBnomics on any failure, so a
// value-only check would stay green while the IMF leg was silently dead — and
// silently dead is exactly what its two guards exist to prevent. So this one
// check does go red when api.imf.org is down: the answer does not say why it
// fell back.
await tool("verify_stat", { indicator: "gdp_growth", country: "USA", period: "2023", claimed_value: 2.935, as_of: "2026-01-15" },
  (p) => {
    if (p.citation.source !== "International Monetary Fund") throw new Error(`wrong source ${p.citation.source}`);
    if (!/vintage/i.test(p.citation.dataset)) throw new Error(`not the vintage dataflow: ${p.citation.dataset}`);
    if (!/api\.imf\.org/.test(p.citation.api_url ?? "")) throw new Error(`fell back off api.imf.org: ${p.citation.api_url}`);
    return `WEO 2025-10 vintage USA 2023=${p.official_value} verdict=${p.verdict}`;
  });
await tool("compare_sources", { indicator: "govt_debt_gdp", country: "Barbados", period: "2023" },
  (p) => `sources=${p.results.length} spread=${p.comparison ? p.comparison.spread_abs?.toFixed(1) : "n/a"}`);
await tool("verify_stat", { indicator: "inflation_cpi", country: "USA", period: "2023", claimed_value: 4.1 },
  (p) => `verdict=${p.verdict} official=${p.official_value?.toFixed(3)}`);
await tool("verify_stat", { indicator: "gdp_growth", country: "Guyana", period: "2022", claimed_value: 62.3 },
  (p) => `verdict=${p.verdict} official=${p.official_value?.toFixed(2)}`);
await tool("country_snapshot", { country: "BRB" },
  (p) => `items=${p.indicators.length} missing=[${p.missing.join(",")}]`);
await tool("inflation_adjust", { amount: 100, from_year: 1995, to_year: 2024, country: "USA" },
  (p) => `$100 (1995) = $${p.adjusted_amount.toFixed(2)} (2024)`);
await tool("fx_convert", { amount: 100, from: "USD", to: "EUR" },
  (p) => `rate=${p.rate} date=${p.rate_date} precision=${p.precision}`);
await tool("fx_convert", { amount: 100, from: "USD", to: "BBD" },
  (p) => `rate=${p.rate} (${p.precision})`);
await tool("fx_convert", { amount: 100, from: "USD", to: "JMD", date: "2023" },
  (p) => `rate=${p.rate} (${p.rate_date})`);
await tool("fx_convert", { amount: 250, from: "GBP", to: "JPY", date: "2020-06-15" },
  (p) => `rate=${p.rate} date=${p.rate_date}`);
await tool("get_series", { series_id: "dbnomics/IMF/WEO:latest/USA.GGXWDG_NGDP", start_year: 2019 },
  (p) => `US WEO debt obs=${p.observations.length} last=${p.observations.at(-1).period}`);
await tool("get_series", { series_id: "worldbank/SP.POP.TOTL", country: "IND", start_year: 2020 },
  (p) => `India pop ${p.observations.at(-1).period}=${(p.observations.at(-1).value / 1e9).toFixed(3)}bn`);
await tool("search_indicators", { query: "reserves" }, (p) => `results=${p.results.length}`, { strict: true });
const s = await tool("search", { query: "unemployment jamaica" }, (p) => p.results[0].id, { strict: true });
await tool("fetch", { id: s?.results?.[0]?.id ?? "indicator/unemployment_rate/JAM" }, (p) => `title='${p.title}'`);
await tool("list_sources", {}, (p) => `sources=${p.sources.length}`, { strict: true });

// Is the thing we are talking to actually the thing this tree describes? In
// process this is trivially true; over the wire it is the assertion that catches
// a release nobody deployed. REVIEW-2026-09-12 row 14 records production serving
// untagged code as 1.12.0, which is this failure.
{
  const { SERVER_VERSION } = await import("../src/mcp.ts");
  const res = await call("/v1/status");
  const body = await res.json().catch(() => null);
  const ok = body?.version === SERVER_VERSION;
  console.log(`${tally.record({ ok, strict: true })} deployed version ${body?.version} === source ${SERVER_VERSION}`);
}

// The REST paths that read a publisher, which its outage may excuse. The rest
// are StatCite's own pages and stay strict.
const READS_A_SOURCE = /^\/v1\/(indicator|snapshot|verify|fx)\b/;

// REST
for (const path of [
  // "/" is the static site. In BASE mode it is the only assertion that sees a
  // broken asset upload; in process it hits the stub and proves routing only.
  "/",
  "/v1/status",
  "/v1",
  "/v1/indicator/unemployment_rate?country=CAN&latest_only=true",
  "/v1/snapshot/Trinidad%20and%20Tobago",
  "/v1/verify?indicator=population&country=NGA&period=2023&value=223800000",
  "/v1/fx?amount=1&from=EUR&to=XCD",
  "/health",
]) {
  const { ok, status, body, retried, payload, ours } = await withRetry(async () => {
    const res = await call(path);
    const body = await res.text();
    // A transient upstream failure surfaces as 502 (upstream_unavailable) or 500
    // (crash) with the transient hint in the body; retry those, not a 4xx.
    const ok = res.status === 200;
    let payload;
    try { payload = JSON.parse(body); } catch { /* an edge error page is HTML, and is a failure */ }
    return { ok, detail: ok ? "" : `${res.status} ${body}`, status: res.status, body, payload };
  });
  const word = tally.record({ ok, payload, strict: ours || !READS_A_SOURCE.test(path) });
  console.log(`${word}${retried ? " (after retries)" : ""} GET ${path} -> ${status} ${body.slice(0, 110).replace(/\s+/g, " ")}`);
}

// The review notice is best effort, so its file going missing is otherwise
// silent: series keep working and the notices just stop.
{
  const { ok, detail, retried } = await withRetry(async () => {
    try {
      const res = await fetch("https://asokore.github.io/caribstat/data/reviews.json");
      const list = res.ok ? (await res.json())?.reviews : null;
      const n = Array.isArray(list) ? list.filter((r) => r?.bank && r.url).length : 0;
      return { ok: n > 0, detail: `${res.status}, ${n} entries` };
    } catch (e) {
      return { ok: false, detail: e.message };
    }
  });
  console.log(`${tally.record({ ok, strict: true })}${retried ? " (after retries)" : ""} caribstat reviews.json ${detail}`);
}

const { lines, exitCode } = tally.result();
console.log(`\n${lines.join("\n")}`);
process.exit(exitCode);
