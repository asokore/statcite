// The Workers Free plan allows one request 50 subrequests, and a Cache API call is
// one like any fetch. Past that the platform refuses, and a claim that had an
// answer becomes an error. verify_claims is the largest consumer: 15 claims, each
// with a fallback chain, and for a mismatch the previous IMF edition as well.
//
// This walks the combinations of source states for the batches listed in BATCHES.
// Three reviews of 1.18.0 each found one that went over, two of them in the live
// version as well. What it does not cover: as_of, strict_source, slow sources.

import { test } from "node:test";
import assert from "node:assert/strict";
import { handleRequest, type Env } from "../src/index.ts";
import { _clearMemCache } from "../src/core/upstream.ts";
import { cacheCopyStore } from "../src/core/copies.ts";
import { dmMetadataBody, dmValuesBody, isDataMapperMetadataUrl } from "./dm-fixtures.ts";

const LIMIT = 50;
const env = { ASSETS: { fetch: async () => new Response("") }, BASE_URL: "https://statcite.test" } as unknown as Env;
const ISOS = ["USA", "GBR", "CAN", "AUS", "JPN", "CHE", "SWE", "NOR", "DNK", "NZL", "BRA", "MEX", "IND", "ZAF", "KOR"];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const YEARS = ["2022", "2023", "2024"];
const series = (values: unknown[], periods: string[]) => ({
  dataSets: [{ series: { "0:0:0": { observations: Object.fromEntries(values.map((v, i) => [i, [v]])) } } }],
  structures: [{ dimensions: { observation: [{ values: periods.map((p) => ({ id: p, value: p })) }] } }],
});
const DM = ["NGDP_RPCH", "GGXWDG_NGDP"];
const DM_META = dmMetadataBody(Object.fromEntries(DM.map((c) => [c, { label: c, source: "World Economic Outlook (October 2026)", dataset: "WEO" as const }])));
const DM_VALUES = Object.fromEntries(DM.map((c) => [c, dmValuesBody(c, Object.fromEntries(ISOS.map((i) => [i, { "2023": 3, "2024": 4, "2031": 5 }])))]));
// One table for all: the row the claims name, and the five a snapshot reads.
const ROWS = ["Row", "Central Government Debt", "Inflation Rate - end of period", "Total Revenue and Grants", "Central Government Debt to GDP", "Total Visitor Arrivals"];
const SOURCES = {
  wb: (u: string) => {
    const m = /\/country\/([^/]+)\/indicator\/([^?]+)/.exec(u)!;
    return json([{ page: 1 }, YEARS.map((date, i) => ({ indicator: { id: m[2], value: m[2] }, country: { id: "X", value: m[1] }, countryiso3code: m[1], date, value: 2 + i }))]);
  },
  dm: (u: string) => new Response(isDataMapperMetadataUrl(u) ? DM_META : DM_VALUES[u.split("/").pop()!]),
  imf: () => json({ data: series([2, 3, 4], YEARS) }),
  dbn: (u: string) => {
    const [dataset, code] = decodeURIComponent(new URL(u).pathname).split("/").slice(-2);
    return json({ provider: { name: "IMF" }, dataset: { code: dataset, name: "WEO" }, series: { docs: [{ dataset_code: dataset, dataset_name: "WEO", provider_code: "IMF", series_code: code, series_name: code, period: YEARS, value: [2, 3, 4] }] } });
  },
  carib: () => json({
    source: "Eastern Caribbean Central Bank", source_id: "eccb", source_url: "https://www.eccb-centralbank.org/statistics", table_id: "t", table_title: "T",
    country: { iso3: "AIA", name: "Anguilla" }, frequency: "a", periods: YEARS, series: ROWS.map((label) => ({ label, unit: "EC$M", observations: YEARS.map((period, i) => ({ period, value: 2 + i })) })), retrieved_at: "2026-11-06T00:00:00Z",
  }),
  bis: () => json({ data: { ...series(["4", "4.25"], ["2026-11", "2026-12"]), structure: { name: "Rates", dimensions: { observation: [{ values: [{ id: "2026-11" }, { id: "2026-12" }] }] } } } }),
};
type Source = keyof typeof SOURCES;
const hostOf = (u: string): Source | undefined =>
  u.includes("worldbank.org") ? "wb" : u.includes("imf.org/external/datamapper") ? "dm" : u.includes("api.imf.org") ? "imf" : u.includes("db.nomics.world") ? "dbn" : u.includes("stats.bis.org") ? "bis" : u.includes("github.io/caribstat") ? "carib" : undefined;

/** up, down (503), gone (404), blip (its first two requests fail) or once (the
 * first request for each URL fails and the next works). */
type State = "up" | "down" | "gone" | "blip" | "once";

function world(states: Partial<Record<Source, State>>, entries: Map<string, [string, HeadersInit]>) {
  // A refused save is caught and costs a reader nothing. A refused fetch or lookup
  // is a claim without its answer.
  const n = { fetch: 0, match: 0, put: 0, refused: 0 };
  const spend = (k: "fetch" | "match" | "put") => {
    if (n.fetch + n.match + n.put >= LIMIT) { if (k !== "put") n.refused++; throw new Error("Too many subrequests"); }
    n[k]++;
  };
  const seen: Partial<Record<Source, number>> = {};
  const asked = new Set<string>();
  _clearMemCache();
  globalThis.fetch = (async (input: string) => {
    spend("fetch");
    const s = hostOf(input);
    if (!s) return json({}, 404);
    const nth = (seen[s] = (seen[s] ?? 0) + 1);
    const state = states[s] ?? "up";
    const first = !asked.has(input);
    asked.add(input);
    if (state === "down" || (state === "blip" && nth <= 2) || (state === "once" && first)) return json({}, 503);
    return state === "gone" ? json({}, 404) : SOURCES[s](input);
  }) as unknown as typeof fetch;
  const pending: Promise<unknown>[] = [];
  const store = cacheCopyStore({
    async match(key) { spend("match"); const e = entries.get(key); return e && new Response(e[0], { headers: e[1] }); },
    async put(key, res) { spend("put"); entries.set(key, [await res.text(), Object.fromEntries(res.headers)]); },
  }, (p) => void pending.push(p));
  return { n, store, pending };
}

const batch = (claims: unknown[], states: Partial<Record<Source, State>>, entries: Map<string, [string, HeadersInit]>) => post("/v1/verify_claims", { claims }, states, entries);
const messages = (calls: Array<[string, object]>, states: Partial<Record<Source, State>>) =>
  post("/mcp", calls.map(([name, args], id) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } })), states, new Map());

async function post(path: string, body_: unknown, states: Partial<Record<Source, State>>, entries: Map<string, [string, HeadersInit]>) {
  const w = world(states, entries);
  const res = await handleRequest(new Request(`https://statcite.test${path}`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify(body_) }), env, w.store);
  const body = (await res.json()) as any;
  while (w.pending.length) await w.pending.shift();
  return { body, n: w.n };
}

const claim = (indicator: string, period: string, claimed_value: number) => ISOS.map((country) => ({ indicator, country, period, claimed_value }));
/** The source a claim is judged against. Two of them are never copied. */
const primaryOf = (indicator: string): Source =>
  indicator === "policy_rate" ? "bis" : indicator === "govt_debt_gdp" ? "dm" : indicator.startsWith("dbnomics/") ? "dbn" : indicator.startsWith("caribstat/") ? "carib" : "wb";

const copied = (s: Source) => s !== "dm" && s !== "carib";
const ALL: State[] = ["up", "down", "blip", "once"];
const PLAIN: State[] = ["up", "down", "blip"];
const TABLES = ["AIA", "MSR", "GRD", "DMA"].flatMap((c) => ["total-public-sector-debt", "public-sector-debt"].map((t) => `caribstat/ECCB/${t}/${c}.a#Row`));

const BATCHES: Record<string, { claims: { indicator: string }[]; sources: Partial<Record<Source, State[]>> }> = {
  "growth, all wrong": { claims: claim("gdp_growth", "2024", 90), sources: { wb: ALL, dm: ["up", "down", "gone"], imf: [...ALL, "gone"], dbn: ALL } },
  "debt, all wrong": { claims: claim("govt_debt_gdp", "2024", 90), sources: { dm: ["up", "down", "gone"], imf: [...ALL, "gone"], dbn: [...ALL, "gone"], wb: PLAIN } },
  "population": { claims: claim("population", "2024", 4), sources: { wb: ALL } },
  "raw World Bank ids": { claims: claim("worldbank/SP.POP.TOTL", "2024", 4), sources: { wb: ALL } },
  "policy rates": { claims: claim("policy_rate", "2026-12", 4.25), sources: { bis: ALL } },
  "raw DBnomics ids": { claims: ISOS.map((i) => ({ indicator: `dbnomics/IMF/WEO:2019-04/${i}.NGDP_RPCH.pcent_change`, period: "2024", claimed_value: 4 })), sources: { dbn: ALL } },
  "CaribStat, then growth": { claims: [...TABLES.map((indicator) => ({ indicator, period: "2024", claimed_value: 4 })), ...claim("gdp_growth", "2024", 90).slice(0, 7)], sources: { carib: PLAIN, wb: ALL, imf: ["up", "down", "gone"], dbn: ["up", "down"] } },
  "mixed": { claims: [...claim("gdp_growth", "2024", 90).slice(0, 5), ...claim("policy_rate", "2026-12", 4.25).slice(0, 5), ...claim("govt_debt_gdp", "2024", 90).slice(0, 5)], sources: { wb: PLAIN, dm: ["up", "down"], imf: ["up", "down", "gone", "blip"], dbn: PLAIN, bis: PLAIN } },
};

function* combos(sources: Array<[string, State[]]>): Generator<Partial<Record<Source, State>>> {
  if (!sources.length) { yield {}; return; }
  const [[s, states], ...rest] = sources;
  for (const tail of combos(rest)) for (const state of states) yield { ...tail, [s]: state };
}

for (const [name, { claims, sources }] of Object.entries(BATCHES)) {
  test(`${name}: 15 claims stay inside ${LIMIT} subrequests in every combination of these outages`, async () => {
    // Everything held: five are kept per request, so seed in fives.
    const held = new Map<string, [string, HeadersInit]>();
    for (let i = 0; i < claims.length; i += 5) await batch(claims.slice(i, i + 5), {}, held);
    const day = new Date(Date.now() - 86_400_000).toISOString();
    for (const e of held.values()) (e[1] as Record<string, string>)["x-statcite-saved-at"] = day;

    const over: string[] = [];
    for (const states of combos(Object.entries(sources))) {
      for (const copies of [held, new Map()]) {
        const label = `${JSON.stringify(states)} ${copies === held ? "held" : "none held"}`;
        const r = await batch(claims, states, new Map(copies));
        if (r.n.refused) over.push(`${label}: ${JSON.stringify(r.n)}`);
        r.body.results.forEach((x: any, i: number) => {
          const primary = primaryOf(claims[i].indicator);
          const verdict = x.ok ? x.verification.verdict : "error";
          // The point of a copy: with its source down, a claim still has a verdict.
          const answered = states[primary] === "up" || (copies === held && copied(primary));
          if (answered) assert.ok(["match", "mismatch"].includes(verdict), `${label}, claim ${i}: ${verdict} ${x.error ?? ""}`);
        });
      }
    }
    assert.ok(held.size >= claims.filter((c) => copied(primaryOf(c.indicator))).length, "every copy this rests on was held");
    assert.deepEqual(over, [], "calls were refused before the answer was ready");
  });
}

test("a year only the IMF has: 15 claims stay inside the limit in every combination of these outages", async () => {
  // The World Bank stops at 2024 here and the IMF runs to 2031, so each claim asks
  // the World Bank, then the IMF, then for the previous edition.
  const claims = claim("gdp_growth", "2031", 90);
  const held = new Map<string, [string, HeadersInit]>();
  for (let i = 0; i < claims.length; i += 5) await batch(claims.slice(i, i + 5), {}, held);
  for (const e of held.values()) (e[1] as Record<string, string>)["x-statcite-saved-at"] = new Date(Date.now() - 86_400_000).toISOString();
  assert.ok(held.size >= 15, "the World Bank answers are held");
  const over: string[] = [];
  for (const states of combos(Object.entries({ wb: ALL, dm: ["up", "down", "once"], imf: ["up", "down", "gone"], dbn: ["up", "down"] } as Record<string, State[]>) as Array<[string, State[]]>)) {
    for (const copies of [held, new Map()]) {
      const label = `${JSON.stringify(states)} ${copies === held ? "held" : "none held"}`;
      const r = await batch(claims, states, new Map(copies));
      if (r.n.refused) over.push(`${label}: ${JSON.stringify(r.n)}`);
      if (states.wb === "up") {
        assert.equal(r.body.summary.error, 0, label);
        assert.equal(r.body.summary[states.dm === "down" ? "cannot_verify" : "mismatch"], 15, `${label} ${JSON.stringify(r.body.summary)}`);
      }
    }
  }
  assert.deepEqual(over, [], "calls were refused before the answer was ready");
});

const checked = (r: any) => r.body.results.filter((x: any) => x.verification?.revision_check?.status === "checked").length;

test("a previous edition put off during a fault is looked up at the end", async () => {
  const wrong = BATCHES["growth, all wrong"].claims, debt = BATCHES["debt, all wrong"].claims;
  for (const [claims, states] of [[wrong, {}], [wrong, { wb: "once" }], [wrong, { wb: "blip" }], [wrong, { imf: "blip" }], [debt, { imf: "down" }]] as const) {
    const r = await batch([...claims], states, new Map());
    assert.equal(checked(r), 15, `${JSON.stringify(states)} ${JSON.stringify(r.n)}`);
    assert.equal(r.body.summary.mismatch, 15);
    assert.deepEqual(r.body.results.map((x: any) => x.claim.country), ISOS, "in input order");
    assert.equal(r.n.refused, 0);
  }
});

test("single-figure calls in one JSON-RPC batch are all answered", async () => {
  const each = (name: string, indicator: string) => ISOS.map((country): [string, object] => [name, { indicator, country, ...(name === "verify_stat" ? { period: "2024", claimed_value: 90 } : {}) }]);
  const ok = (r: any) => r.body.filter((m: any) => m.result && !m.result.isError).length;
  for (const name of ["get_indicator", "verify_stat"]) {
    for (const [indicator, states] of [["gdp_growth", { wb: "down", dm: "down" }], ["govt_debt_gdp", { dm: "down", dbn: "down" }]] as const) {
      const r = await messages(each(name, indicator), states);
      assert.equal(ok(r), 15, `${name} ${indicator} ${JSON.stringify(r.n)}`);
      assert.equal(r.n.refused, 0);
    }
  }
  const well = await messages(each("verify_stat", "gdp_growth"), {});
  assert.equal(well.body.filter((m: any) => m.result.structuredContent.revision_check.status === "checked").length, 15, "with nothing wrong, nothing is left out");
  const once = await messages(each("verify_stat", "gdp_growth"), { wb: "once" });
  assert.equal(once.body.filter((m: any) => m.result.structuredContent.revision_check.status === "checked").length, 15, JSON.stringify(once.n));
  assert.equal(once.n.refused, 0);
  // A draft sent as a batch of one is treated as it is on its own.
  const draft = await messages([["verify_claims", { claims: claim("gdp_growth", "2024", 90) }]], {});
  assert.equal(checked({ body: draft.body[0].result.structuredContent }), 15, JSON.stringify(draft.n));
  // A draft leaves enough for the messages after it.
  for (const n of [5, 8, 11]) for (const states of [{ wb: "down", dm: "down" }, { wb: "once", dm: "down", imf: "down", dbn: "once" }] as const) {
    const mix = await messages([["verify_claims", { claims: claim("gdp_growth", "2024", 90).slice(0, n) }], ...each("get_indicator", "gdp_growth").slice(n)], states);
    assert.equal(ok(mix), 16 - n, `${n} claims ${JSON.stringify(states)} ${JSON.stringify(mix.n)}`);
    assert.equal(mix.n.refused, 0, `${n} claims`);
  }
  // A snapshot does not hold calls back from itself.
  const snap = await messages([["verify_claims", { claims: claim("gdp_growth", "2024", 90).slice(0, 10) }], ["country_snapshot", { country: "GRD" }]], { wb: "down", carib: "once" });
  assert.equal(snap.body[1].result.structuredContent.indicators.length, 6, JSON.stringify(snap.n));
  assert.equal(snap.n.refused, 0);
  // Two snapshots with CaribStat down, then five claims. They used to go uncounted.
  const claims = claim("gdp_growth", "2024", 90).slice(0, 5);
  const r = await messages([["country_snapshot", { country: "GRD" }], ["country_snapshot", { country: "LCA" }], ["verify_claims", { claims }]], { wb: "down", carib: "down" });
  assert.equal(r.n.refused, 0, JSON.stringify(r.n));
  assert.equal(r.body[2].result.structuredContent.summary.error, 0);
});

test("live claims in a draft never cost a dead source its copies", async () => {
  // Reads and saves once shared one count, so five live answers left none.
  const rates = claim("policy_rate", "2026-12", 4.25).slice(0, 10);
  const growth = claim("gdp_growth", "2024", 4).slice(0, 5);
  const held = new Map<string, [string, HeadersInit]>();
  for (let i = 0; i < 10; i += 5) await batch(rates.slice(i, i + 5), {}, held);
  assert.equal(held.size, 10);
  for (const claims of [[...growth, ...rates], [...rates, ...growth]]) {
    const r = await batch(claims, { bis: "down" }, new Map(held));
    assert.equal(r.body.summary.match, 15, JSON.stringify(r.body.summary));
    assert.equal(r.body.results.filter((x: any) => x.verification.stored_copy).length, 10);
  }
});
