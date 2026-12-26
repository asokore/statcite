// Country names and search topics, from the audit of 2026-12-26. On 1.18.1 a
// search for Dutch GDP growth answered for Sint Maarten under a real citation.
//
// The reader in src/core/countries.ts is the one 1.18.1 served, with four
// tables and a few marked checks in front of it. Three rewrites before it each
// fixed some inputs and lost others, so this file holds the rule they broke:
// whatever 1.18.1 read correctly is still read correctly. The frozen copy of
// that reader is test/fixtures/countries-1.18.1.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { _clearMemCache } from "../src/core/upstream.ts";
import { COUNTRIES, countryInText, resolveCountry, suggestCountries } from "../src/core/countries.ts";
import * as LIVE from "./fixtures/countries-1.18.1.ts";
import { searchIndicatorDefs, uncoveredTopicNote } from "../src/core/indicators.ts";
import { getIndicator } from "../src/core/series.ts";
import { countrySnapshot } from "../src/core/snapshot.ts";
import { toolByName } from "../src/tools.ts";
import { handleRest } from "../src/rest.ts";
import { ToolError, type Ctx } from "../src/core/types.ts";
import { dmMetadataBody, dmValuesBody, isDataMapperMetadataUrl, isDataMapperValuesUrl } from "./dm-fixtures.ts";

const ctx: Ctx = { baseUrl: "https://statcite.test", now: () => new Date("2026-12-26T12:00:00Z") };
const h = { "content-type": "application/json" };
const ok = (b: unknown) => new Response(typeof b === "string" ? b : JSON.stringify(b), { headers: h });

function stub(route: (url: string) => Response | undefined = () => undefined) {
  _clearMemCache();
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
    return route(url) ?? new Response("{}", { status: 404, headers: h });
  }) as typeof fetch;
}

type Named = { iso3: string; unverified?: boolean } | null;
const code = (c: Named) => (c && !c.unverified ? c.iso3 : null);
/** The economy a name resolves to. A code passed through unchecked counts as none. */
const iso = (name: string, strict = false) => code(resolveCountry(name, { strict }));
/** The economy a sentence names. */
const named = (q: string) => code(countryInText(q));
type Hit = { id: string; title: string; url: string };
async function search(query: string): Promise<Hit[]> {
  stub();
  return ((await toolByName.get("search")!.handler(ctx, { query })) as { results: Hit[] }).results;
}
async function searchIndicators(query: string) {
  stub();
  return (await toolByName.get("search_indicators")!.handler(ctx, { query })) as { results: Array<{ id: string; type: string }>; note?: string };
}
const keys = (q: string) => searchIndicatorDefs(q, 99).map((m) => m.def.key);
/** The economy of the first search result, null for none and for the World default. */
async function firstEconomy(query: string): Promise<string | null> {
  for (const x of await search(query)) {
    const m = /^indicator\/([a-z0-9_]+)\/([A-Z0-9]{2,3})$/.exec(x.id);
    if (m) return m[2] === "WLD" && /no country recognised/.test(x.title) ? null : m[2];
    if (x.id.startsWith("help/")) return null;
    const cs = /^caribstat\/ECCB\/[^/]+\/([A-Z]{3})\./.exec(x.id);
    return cs ? cs[1] : /^caribstat\/CBB/.test(x.id) ? "BRB" : x.id;
  }
  return null;
}

// The reader of 1.18.1, from the frozen copy. Its sentence loop stood in
// tools.ts: the first 12 words, every run of up to four, longest first.

const liveIso = (name: string, strict = false) => code(LIVE.resolveCountry(name, { strict }));
function liveNamed(query: string): string | null {
  const tokens = query.split(/\s+/).filter(Boolean).slice(0, 12);
  for (let n = Math.min(4, tokens.length); n >= 1; n--) {
    for (let i = 0; i + n <= tokens.length; i++) {
      const cand = tokens.slice(i, i + n).join(" ");
      const c = cand.length >= 2 ? LIVE.resolveCountry(cand, { strict: true }) : null;
      if (c) return code(c);
    }
  }
  return null;
}
/** Every row of the 1.18.1 tables: the code, the name and its aliases. */
const LIVE_ROWS: Array<{ iso3: string; names: string[] }> = [];
for (const line of readFileSync(new URL("./fixtures/countries-1.18.1.ts", import.meta.url), "utf8").split(/\r?\n/)) {
  const m = /^\s*\["([A-Z0-9]{3})", "[A-Z0-9]{0,2}", ((?:"[^"]+"(?:, )?)+)\],?$/.exec(line);
  if (m) LIVE_ROWS.push({ iso3: m[1], names: [...m[2].matchAll(/"([^"]+)"/g)].map((x) => x[1]) });
}

// THE RULE. What 1.18.1 read correctly is still read correctly.

/** The one loss accepted: a name that truly names two economies. 1.18.1 read
 * "Republic of China" as China, and it is the official name of Taiwan. Add to
 * this list only for a name of that kind. */
const TWO_MEANINGS = ["Republic of China: null for CHN", "Republic of China (strict): null for CHN"];

test("every name 1.18.1 resolved to its own economy still resolves to it", () => {
  assert.equal(LIVE_ROWS.length, LIVE.COUNTRIES.length, "the frozen tables were read in full");
  const lost: string[] = [];
  let checked = 0;
  for (const { iso3, names } of LIVE_ROWS) {
    const forms = new Set([iso3, ...names]);
    for (const name of names) {
      for (const f of [name.toLowerCase(), name.toUpperCase(), `${name}'s`, `${name}\u2019s`, `the ${name}`, `Government of ${name}`, `${name} government`, `Republic of ${name}`,
        name.replace(/\bIslands?\b/, "Is."), name.replace(/\bSt\. /, "Saint "), name.replace(/\bSt\. /, "St "), name.replace(/ and /g, " & "), name.replace(/ & /g, " and "), name.replace(/[.,()]/g, "")]) forms.add(f);
    }
    for (const f of forms) {
      for (const strict of [false, true]) {
        if (liveIso(f, strict) !== iso3) continue;
        checked++;
        if (iso(f, strict) !== iso3) lost.push(`${f}${strict ? " (strict)" : ""}: ${iso(f, strict)} for ${iso3}`);
      }
    }
  }
  assert.ok(checked > 5000, `only ${checked} readings compared`);
  assert.deepEqual(lost, TWO_MEANINGS, lost.join("\n"));
});

const SENTENCES: Array<(x: string) => string> = [
  (x) => `${x} inflation`,
  (x) => `inflation in ${x} 2023`,
  (x) => `${x}'s GDP growth`,
  (x) => `debt of the government of ${x}`,
  (x) => `what is the unemployment rate in ${x}`,
  (x) => `How much is government debt in ${x}?`,
  (x) => `${x}: current account balance`,
  (x) => `exports of ${x}, 2020`,
  (x) => `${x}-GDP`,
  (x) => `${x}\u2014GDP per capita`,
  (x) => `GDP (${x})`,
  (x) => `[${x}] inflation`,
  (x) => `${x}|GDP`,
  (x) => `inflation / ${x}`,
  (x) => `inflation - ${x} - 2023`,
  (x) => `"${x}" inflation`,
];

test("every name 1.18.1 read inside a sentence is still read there", () => {
  const lost: string[] = [];
  let checked = 0;
  for (const { iso3, names } of LIVE_ROWS) {
    for (const name of new Set([...names, names[0].toLowerCase(), names[0].toUpperCase()])) {
      for (const shape of SENTENCES) {
        const q = shape(name);
        if (liveNamed(q) !== iso3) continue;
        checked++;
        if (named(q) !== iso3) lost.push(`${q}: ${named(q)} for ${iso3}`);
      }
    }
  }
  assert.ok(checked > 5000, `only ${checked} readings compared`);
  assert.deepEqual(lost, [], lost.join("\n"));
});

test("the first of two economies is still the one read", () => {
  const lost: string[] = [];
  let checked = 0;
  const others = ["Jamaica", "France", "the United States", "South Africa", "China"];
  for (const [k, { iso3, names }] of LIVE_ROWS.entries()) {
    const b = others[k % others.length];
    for (const q of [`${names[0]} exports to ${b}`, `${names[0]} GDP vs ${b}`, `inflation in ${names[0]} and ${b}`, `${names[0]}-${b.replace(/^the /, "")} trade`, `compare inflation in ${names[0]} with ${b}`, `inflation - ${names[0]} - ${b}`]) {
      if (liveNamed(q) !== iso3) continue;
      checked++;
      if (named(q) !== iso3) lost.push(`${q}: ${named(q)} for ${iso3}`);
    }
  }
  assert.ok(checked > 500, `only ${checked} readings compared`);
  assert.deepEqual(lost, [], lost.join("\n"));
});

test("every economy leads its own search", async () => {
  // The first search result follows the sentence reader, so one query each.
  for (const c of COUNTRIES) {
    const q = `${c.name} inflation`;
    if (named(q) === c.iso3 && c.iso3 !== "WLD") assert.equal(await firstEconomy(q), c.iso3, q);
  }
});

// Every input the three reviews and the audit quoted. R is a name: it is read
// by resolveCountry and inside "X inflation 2023". Q is a query: it is read by
// the sentence reader and as the first search result. "-" means no economy may
// be given, and WLD means the World figure with its note.
const REVIEW: string[] = [
  "Q|COD|Dem. Rep. Congo - inflation",
  "Q|COD|inflation in Dem. Rep. Congo - 2023",
  "Q|COD|Dem. Rep. Congo & Rwanda trade",
  "Q|COD|Congo, Democratic Republic of the inflation",
  "Q|COD|Congo (Democratic Republic of the) inflation",
  "Q|PRK|Korea (Democratic People's Republic of) GDP",
  "Q|LAO|Lao People's Dem. Rep. inflation",
  "Q|VIR|U.S. Virgin Is. GDP",
  "Q|FSM|Fed. States of Micronesia inflation",
  "Q|ASM|Am. Samoa inflation",
  "Q|ARE|INFLATION RATE IN UAE",
  "Q|ARE|UNEMPLOYMENT RATE IN THE EMIRATES",
  "Q|ARE|POVERTY RATE AND POVERTY IN EMIRATES",
  "Q|DEU|HOW MANY PEOPLE LIVE IN GERMANY",
  "Q|IND|GDP GROWTH IN",
  "Q|IND|GDP IN 2023",
  "Q|CAN|GDP IN CAN",
  "Q|ITA|GDP IN IT",
  "Q|CAN|GDP PER CAPITA CAN",
  "Q|USA|DEBT TO GDP US",
  "Q|-|DEBT TO GDP",
  "Q|-|WHAT IS INFLATION",
  "Q|-|INFLATION IN LONDON",
  "Q|-|HOW MANY PEOPLE ARE UNEMPLOYED",
  "Q|USA|inflation in America's economy",
  "Q|USA|inflation in America",
  "Q|USA|What was inflation in America.",
  "Q|LCN|inflation in Latin America",
  "Q|NAC|inflation in North America",
  "Q|CHL|external debt in Chili",
  "Q|ARE|unemployment rate in Emirati",
  "Q|GRD|Grenade GDP growth",
  "Q|SUR|Surname GDP growth",
  "Q|BMU|Bermuda (UK)'s population",
  "Q|ABW|Aruba (Netherlands)'s population",
  "Q|DOM|Dominican Republic?GDP growth rate",
  "Q|EAS|country=East Asia and Pacific indicator=life expectancy",
  "Q|CHN|economic growth=People's Republic of China",
  "Q|VGB|British Virgin Islands-GDP",
  "Q|VGB|British Virgin Islands|GDP",
  "Q|VGB|British Virgin Islands[1] GDP",
  "Q|VGB|GDP of the British Virgin Islands—a UK territory—in 2020",
  "Q|ASM|American Samoa—GDP per capita",
  "Q|ASM|American Samoa[3] population",
  "Q|VGB|British VI GDP",
  "Q|VGB|British V.I. inflation",
  "Q|VGB|British Virgin Isles GDP",
  "Q|SXM|Dutch St. Maarten GDP",
  "Q|SXM|Dutch Saint Maarten GDP",
  "Q|SXM|Dutch St Maarten GDP",
  "Q|DEU|Germany-government debt",
  "Q|DOM|Dominican Republic-Haiti trade",
  "Q|CRI|Costa Rica—GDP",
  "Q|PNG|Papua New Guinea—GDP growth",
  "Q|MHL|Marshall Islands—GDP",
  "Q|ARE|United Arab Emirates—GDP growth",
  "Q|COD|Dem. Rep. Congo GDP",
  "Q|COD|Dem Rep Congo GDP",
  "Q|COD|inflation in Dem. Rep. Congo",
  "Q|COD|Dem. Rep. Congo's debt",
  "Q|COD|GDP growth in Dem. Rep. Congo",
  "Q|COD|debt of the government of Dem. Rep. Congo",
  "Q|PRK|Dem. People's Rep. Korea population",
  "Q|PRK|Democratic People's Republic Korea population",
  "Q|GNQ|Equat. Guinea GDP",
  "Q|PNG|Papua Guinea GDP",
  "Q|LCN|Lat. America & Caribbean GDP growth",
  "Q|MEX|what is the state of Mexico's economy",
  "Q|MEX|the state of Mexico's public debt",
  "Q|MEX|current state of Mexico GDP growth",
  "Q|MEX|Mexico state debt",
  "Q|MEX|Mexico state budget deficit 2023",
  "Q|GEO|the state of Georgia's economy",
  "Q|GEO|Georgia state budget deficit",
  "Q|DEU|GDP per capita in dollars Germany",
  "Q|HTI|GDP per capita Haiti in US dollars",
  "Q|HTI|Haiti GDP per capita US dollars",
  "Q|GBR|Utd Kingdom GDP",
  "Q|GBR|Un. Kingdom inflation",
  "Q|USA|Utd States GDP",
  "Q|USA|Utd. States inflation",
  "Q|USA|U. States inflation",
  "Q|USA|the States inflation",
  "Q|NZL|N. Zealand GDP",
  "Q|NZL|N. Zealand inflation",
  "Q|SAU|S. Arabia GDP",
  "Q|SLE|S. Leone GDP",
  "Q|LKA|S. Lanka GDP",
  "Q|PNG|Papua N. Guinea GDP",
  "Q|NCL|N. Caledonia GDP",
  "Q|STP|S. Tome and Principe inflation",
  "Q|VGB|Brit. Virgin Islands GDP",
  "Q|VGB|Brit. Virgin Is. GDP",
  "Q|CAF|Cent. African Rep. GDP",
  "Q|CAF|C. African Republic inflation",
  "Q|CAF|Central African debt",
  "Q|PYF|Fr. Polynesia GDP",
  "Q|GUF|Fr. Guiana GDP",
  "Q|LCN|Latin Am. & Caribbean GDP",
  "Q|TCA|Turks GDP",
  "Q|ITA|IT GDP",
  "Q|IND|IN GDP 2023",
  "Q|AUT|AT GDP",
  "Q|NOR|NO CPI 2023",
  "Q|DOM|DO GDP",
  "Q|MYS|MY GDP",
  "Q|DOM|Dominican peso exchange rate",
  "Q|-|Dominican GDP growth",
  "Q|-|Dominican inflation",
  "Q|JAM|important exports of Jamaica",
  "Q|BRB|importance of tourism to Barbados",
  "Q|BLZ|information about exports of Belize",
  "Q|BLZ|info on Belize debt",
  "Q|BRB|how much debt does Barbados owe",
  "Q|LCA|how many people live in St. Lucia",
  "Q|BRB|verify that Barbados inflation was 5% in 2022",
  "Q|MSR|According to the IMF, tax revenue in Montserrat was 5.3% in 2012.",
  "Q|JAM|Q3 2024 GDP Jamaica",
  "Q|LAO|Lao People's Democratic Republic GDP",
  "Q|DOM|Dominican Republic GDP vs Costa Rica",
  "Q|CZE|Czech Republic exports to South Africa",
  "Q|IRL|Republic of Ireland exports to South Africa",
  "Q|COD|Democratic Republic Congo GDP",
  "Q|COD|Congo DRC GDP",
  "Q|COD|D.R. Congo GDP",
  "Q|PRK|DPR Korea GDP",
  "Q|PRK|Korea DPR GDP",
  "Q|GNQ|Eq. Guinea GDP",
  "Q|VIR|debt of the government of the US Virgin Islands",
  "Q|VGB|debt of the government of the British Virgin Islands",
  "Q|BES|debt of the government of the Caribbean Netherlands",
  "Q|DOM|debt of the government of the Dominican Republic",
  "Q|VIR|debt of the government of the Virgin Islands (U.S.)",
  "Q|MSR|inflation_cpi Montserrat",
  "Q|AIA|inflation_cpi Anguilla",
  "Q|XCU|inflation_cpi ECCU",
  "Q|AIA|govt_debt_gdp Anguilla",
  "Q|XCU|govt_debt_gdp ECCU",
  "Q|AIA|Anguilla total debt",
  "Q|XCU|ECCU total debt",
  "Q|AIA|Anguilla debt stock",
  "Q|AIA|Anguilla debt service",
  "Q|MSR|Montserrat debt service",
  "R|-|S. America",
  "Q|-|South America inflation",
  "R|SSD|S. Sudan",
  "R|PRK|N. Korea",
  "R|RUS|Russian Fed.",
  "R|BIH|Bosnia and Herz.",
  "R|VCT|St. Vincent and the Gren.",
  "R|MHL|Republic of the Marshall Islands",
  "R|GBR|United Kingdom government",
  "R|GBR|Government of the United Kingdom",
  "R|USA|the United States government",
  "R|USA|United States Federal Government",
  "R|GBR|United Kingdom's",
  "R|USA|United States's",
  "R|EMU|Euro area's",
  "R|EUU|European Union's",
  "R|SAS|South Asia's",
  "R|ESH|Western Sahara's",
  "R|CAF|Central African Republic's",
  "Q|GBR|United Kingdom's inflation",
  "Q|GBR|united kingdom's debt",
  "Q|EUU|European Union's GDP growth",
  "R|SLB|Solomon Is.",
  "R|COK|Cook Is.",
  "R|MHL|Marshall Is.",
  "R|FRO|Faroe Is.",
  "R|VEN|Venezuela, R.B.",
  "R|HKG|Hong Kong's",
  "R|MAC|macao's",
  "Q|XCU|XCU debt",
  "Q|XCU|XCU inflation",
  "Q|BRB|Barbados sugar exports",
  "R|USA|American",
  "R|NLD|Dutch",
  "R|GBR|British",
  "R|OMN|Omani",
  "R|-|African",
  "R|-|Dominican",
  "R|-|Saint",
  "R|-|Republic of China",
  "R|-|Dominica Republic",
  "R|-|Åland",
  "R|KAZ|Kazakh",
  "R|IND|Indian",
  "R|NGA|Nigerian",
  "R|JAM|Jamaican",
  "R|TTO|Trinidad",
  "R|BIH|Bosnia",
  "R|TTO|Tobago",
  "Q|NLD|Dutch GDP growth",
  "Q|GBR|British unemployment",
  "Q|USA|American inflation",
  "Q|OMN|Omani inflation",
  "R|GBR|U.K.",
  "Q|GBR|U.K. inflation",
  "Q|KOR|Korean inflation",
  "R|EGY|Egypt, Arab Rep.",
  "R|SOM|Somalia, Fed. Rep.",
  "R|PRI|Puerto Rico (US)",
  "R|NRU|Naoero",
  "R|MAF|St. Martin (French part)",
  "R|COD|Democratic Republic of Congo",
  "R|KOR|Korea, South",
  "R|HKG|Hong Kong, China",
  "R|IRN|Islamic Republic of Iran",
  "R|TZA|United Republic of Tanzania",
  "R|USA|the US",
  "Q|-|xyzland inflation",
  "Q|WLD|access to electricity",
  "Q|WLD|fertility rate",
  "Q|JAM|homicide rate Jamaica",
  "Q|WLD|CO2 emissions per capita",
  "Q|WLD|military expenditure",
  "Q|LCA|St Lucia reserves",
  "Q|KNA|St Kitts and Nevis debt",
  "Q|LCA|St Lucia inflation",
  "Q|VCT|St Vincent and the Grenadines reserves",
  "R|XCU|ECCU",
  "R|XCU|XCU",
  "R|XCU|Eastern Caribbean Currency Union",
  "Q|XCU|ECCU inflation",
  "Q|XCU|Eastern Caribbean debt",
  "Q|XCU|ECCU tourism arrivals",
  "Q|-|Northern Ireland GDP",
  "Q|-|New Jersey GDP",
  "Q|-|New Mexico GDP",
  "Q|-|New England inflation",
  "Q|-|Niger State budget",
  "Q|-|what is the unemployment rate",
  "Q|-|port traffic",
  "Q|-|cost of living",
  "Q|-|how many people are unemployed",
  "Q|-|bank lending rate",
  "Q|-|man hours worked",
  "Q|JAM|what is the unemployment rate in Jamaica",
  "Q|JAM|interest rates Jamaica",
  "Q|BRB|port traffic Barbados",
  "Q|JAM|how many people live in Jamaica",
  "Q|JAM|bank lending rate Jamaica",
  "Q|JAM|the cost of living in Jamaica",
  "Q|IMN|Isle of Man GDP",
  "Q|JAM|Jamaica—GDP",
  "Q|USA|US inflation",
  "Q|GBR|UK inflation",
  "Q|JAM|GDP in US dollars, Jamaica",
  "Q|JAM|INFLATION IN JAMAICA",
  "Q|BRB|GDP PER CAPITA BARBADOS",
  "Q|JAM|Jamaica exports to Costa Rica",
  "Q|BRB|RE-EXPORTS BARBADOS",
  "Q|GUY|CO-OPERATIVE REPUBLIC OF GUYANA GDP",
  "R|TWN|Taiwan, China",
  "R|WSM|Western Samoa",
];

/** Review queries that 1.18.1 and this reader both get wrong, with what they
 * read. A fix for one of these has to keep the rule above. */
const STILL_WRONG_IN_TEXT: Record<string, string | null> = {
  "Eastern Caribbean debt": null, // search still answers it, through the ECCB route
  "GDP in US dollars, Jamaica": "USA",
  "Jamaica exports to Costa Rica": "CRI",
};
const STILL_WRONG_IN_SEARCH: Record<string, string | null> = {
  "homicide rate Jamaica": null, // no topic matched, so search points at the registry
  "port traffic Barbados": null,
  "GDP in US dollars, Jamaica": "USA",
  "Jamaica exports to Costa Rica": "CRI",
};

test("every input the reviews quoted reads as the review said it should", async () => {
  assert.ok(REVIEW.length > 200);
  for (const line of REVIEW) {
    const [kind, truth, ...rest] = line.split("|");
    const q = rest.join("|");
    const want = truth === "-" ? null : truth;
    if (kind === "R") {
      assert.equal(iso(q), want, q);
      assert.equal(named(`${q} inflation 2023`), want, `${q} in a sentence`);
      assert.equal(await firstEconomy(`${q} inflation 2023`), want, `${q} in a search`);
      continue;
    }
    assert.equal(named(q), q in STILL_WRONG_IN_TEXT ? STILL_WRONG_IN_TEXT[q] : want === "WLD" ? null : want, q);
    assert.equal(await firstEconomy(q), q in STILL_WRONG_IN_SEARCH ? STILL_WRONG_IN_SEARCH[q] : want === "WLD" ? null : want, `${q} in a search`);
  }
});

// THE TABLES, one test each.

test("table 1: the names official sources print resolve", () => {
  for (const [name, want] of [
    ["U.K.", "GBR"], ["Egypt, Arab Rep.", "EGY"], ["Somalia, Fed. Rep.", "SOM"], ["Puerto Rico (US)", "PRI"], ["Naoero", "NRU"], ["St. Martin (French part)", "MAF"],
    ["Democratic Republic of Congo", "COD"], ["D.R. Congo", "COD"], ["Congo DRC", "COD"], ["Republic of Congo", "COG"], ["Korea, South", "KOR"], ["Korea, North", "PRK"],
    ["DPR Korea", "PRK"], ["Democratic People's Republic of Korea", "PRK"], ["Hong Kong, China", "HKG"], ["Macao SAR", "MAC"], ["Islamic Republic of Iran", "IRN"],
    ["United Republic of Tanzania", "TZA"], ["Lao People's Democratic Republic", "LAO"], ["Federated States of Micronesia", "FSM"], ["United Mexican States", "MEX"],
    ["United Kingdom of Great Britain and Northern Ireland", "GBR"], ["Virgin Islands of the United States", "VIR"], ["British VI", "VGB"], ["US VI", "VIR"],
    ["Dutch St. Maarten", "SXM"], ["French St. Martin", "MAF"], ["Western Samoa", "WSM"], ["Eq. Guinea", "GNQ"], ["U.A.E.", "ARE"], ["P.R. China", "CHN"], ["Taiwan, China", "TWN"],
    ["S. Sudan", "SSD"], ["N. Korea", "PRK"], ["S. Korea", "KOR"], ["S. Africa", "ZAF"], ["N. Macedonia", "MKD"], ["S. Asia", "SAS"], ["N. America", "NAC"],
  ]) {
    assert.equal(iso(name), want, name);
    assert.equal(iso(name, true), want, `${name}, strict`);
    assert.equal(named(`${name} inflation`), want, `${name} in a sentence`);
  }
});

test("table 2: an adjective reads as the country a reader means", () => {
  for (const [name, want] of [["Dutch", "NLD"], ["American", "USA"], ["Americans", "USA"], ["British", "GBR"], ["Britons", "GBR"], ["Omani", "OMN"], ["Korean", "KOR"], ["South Korean", "KOR"], ["North Korean", "PRK"]]) {
    assert.equal(iso(name), want, name);
    assert.equal(iso(name.toLowerCase(), true), want, `${name}, strict`);
    assert.equal(named(`${name} inflation`), want, `${name} in a sentence`);
  }
  // The reader reaches these by itself, as 1.18.1 did.
  for (const [name, want] of [
    ["Latin American", "LCN"], ["Kazakh", "KAZ"], ["Uzbek", "UZB"], ["Tajik", "TJK"], ["Turkmen", "TKM"], ["Afghan", "AFG"], ["Thai", "THA"], ["Serb", "SRB"],
    ["Croat", "HRV"], ["Czech", "CZE"], ["German", "DEU"], ["Indian", "IND"], ["Nigerian", "NGA"], ["Jamaican", "JAM"],
  ]) {
    assert.equal(iso(name), want, name);
  }
  // A territory whose name starts with one of the adjectives is still itself.
  for (const [name, want] of [
    ["American Samoa", "ASM"], ["British Virgin Islands", "VGB"], ["Dutch Sint Maarten", "SXM"], ["Sint Maarten", "SXM"],
    ["Central African Republic", "CAF"], ["Korea, Rep.", "KOR"],
  ]) {
    assert.equal(iso(name), want, name);
    assert.equal(named(`${name} GDP`), want, `${name} in a sentence`);
  }
  assert.equal(named("Brit. Virgin Islands GDP"), "VGB");
  assert.equal(named("American Samoa-GDP"), "ASM");
});

test("table 3: a name for two economies, or for another place, is refused", () => {
  for (const name of [
    "Virgin Islands", "The Virgin Islands", "Republic of China", "China, Republic of", "Dominican", "Dominican's", "Dominica Republic", "St. Martin",
    "Saint Martin", "Eastern Caribbean", "OECS", "The Caribbean", "Pacific", "British Guiana", "British Columbia", "British India", "Netherlands Antilles", "Dutch East Indies",
    "Niger State", "Niger Delta", "New Mexico", "New England", "New Jersey", "Northern Ireland", "N. Ireland", "Northern Cyprus", "N. Cyprus", "N. Africa", "Western Australia", "South America",
    "S. America", "South American", "Central America", "African American", "West Indies", "Korean Peninsula", "Port of Spain", "Arab states", "member states", "Gulf of Mexico",
  ]) {
    assert.equal(iso(name), null, name);
    assert.equal(iso(name, true), null, `${name}, strict`);
    assert.equal(named(`${name} inflation`), null, `${name} in a sentence`);
  }
  assert.equal(iso("The Dominica Republic"), null);
  // Only as the whole text, or the whole phrase read out of a sentence.
  for (const [name, want] of [
    ["Dominican Republic", "DOM"], ["Dominican Rep.", "DOM"], ["the Dominican Republic", "DOM"], ["US Virgin Islands", "VIR"], ["British Virgin Islands", "VGB"],
    ["People's Republic of China", "CHN"], ["Republic of Ireland", "IRL"], ["St. Martin (French part)", "MAF"], ["Caribbean Netherlands", "BES"],
    ["Latin America & Caribbean", "LCN"], ["East Asia & Pacific", "EAS"], ["United States", "USA"], ["New Zealand", "NZL"],
    ["New Caledonia", "NCL"], ["South Africa", "ZAF"], ["South Korea", "KOR"], ["Papua New Guinea", "PNG"], ["Niger", "NER"],
    ["Mexico", "MEX"], ["Ireland", "IRL"], ["Jersey", "JEY"], ["Guinea", "GIN"], ["Oman", "OMN"],
  ]) {
    assert.equal(iso(name), want, name);
    assert.equal(named(`${name} inflation`), want, `${name} in a sentence`);
  }
});

test("table 3: a refusal suggests the economies the name could mean", () => {
  assert.deepEqual(suggestCountries("Republic of China"), ["Taiwan (TWN)", "China (CHN)"]);
  assert.deepEqual(suggestCountries("Dominican"), ["Dominican Republic (DOM)", "Dominica (DMA)"]);
  assert.deepEqual(suggestCountries("The Virgin Islands"), ["Virgin Islands (U.S.) (VIR)", "British Virgin Islands (VGB)"]);
  assert.deepEqual(suggestCountries("Northern Ireland"), ["United Kingdom (GBR)", "Ireland (IRL)"]);
  assert.deepEqual(suggestCountries("New Mexico"), ["United States (USA)"]);
  assert.deepEqual(suggestCountries("Dominican's"), ["Dominican Republic (DOM)", "Dominica (DMA)"]);
  // Filler words used to match on their own: "the" gave the Netherlands.
  assert.deepEqual(suggestCountries("the Republic of Narnia"), []);
});

test("table 4: everyday words are not read as countries", () => {
  // "port" starts Portugal, "cost" starts Costa Rica, and "woman", "while" and
  // "be in" are one letter from a name.
  for (const w of [
    "port", "cost", "bank", "area", "people", "high", "members", "part", "state", "king", "union", "western", "saint", "african", "roman", "cook", "isle",
    "woman", "while", "child", "would", "begin", "franc", "inland", "equator", "hungry", "spawn", "pajama", "sedan", "nicer", "fiance", "samba",
    "be in", "i ran", "no way", "a new", "and the", "in a", "high in", "low in", "the car", "man is", "all islands",
  ]) {
    assert.equal(iso(w, true), null, w);
    assert.equal(named(`${w} inflation`), null, `${w} in a sentence`);
  }
  for (const q of ["what is the unemployment rate", "port traffic", "cost of living", "how many people are unemployed", "bank lending rate", "man hours worked",
    "a new record for inflation", "inflation and the economy", "inflation in a recession", "what would inflation be in a bad year"]) {
    assert.equal(named(q), null, q);
  }
  for (const [q, want] of [["port traffic Barbados", "BRB"], ["unemployment is high in Jamaica", "JAM"], ["what would inflation be in Jamaica", "JAM"], ["the cost of living in Jamaica", "JAM"],
    ["how many people live in St. Lucia", "LCA"], ["bank lending rate Jamaica", "JAM"]]) {
    assert.equal(named(q), want, q);
  }
  // The table stops the two loose steps only. A name that holds one of its words still reads.
  for (const [name, want] of [
    ["Portugal", "PRT"], ["Costa Rica", "CRI"], ["West Bank and Gaza", "PSE"], ["Euro area", "EMU"], ["High income", "HIC"], ["Low income", "LIC"], ["OECD members", "OED"],
    ["European Union", "EUU"], ["Western Sahara", "ESH"], ["Cook Islands", "COK"], ["Cook Is.", "COK"], ["Isle of Man", "IMN"], ["Romania", "ROU"], ["Oman", "OMN"],
    ["Papua New Guinea", "PNG"], ["St. Vincent and the Grenadines", "VCT"], ["Latin America", "LCN"], ["Micronesia", "FSM"], ["Russian Federation", "RUS"],
  ]) {
    assert.equal(iso(name, true), want, name);
    assert.equal(named(`inflation in ${name}`), want, `${name} in a sentence`);
  }
});

// THE CHECKS, one test each. Each is marked CHECK in countries.ts.

test("check: a single word has to start a word of the name", () => {
  // "rate" sat inside "emirates", "many" inside "germany", "ratio" inside "federation".
  for (const w of ["rate", "rates", "many", "ratio", "mark", "pain", "land", "public", "income", "stan", "ates"]) assert.equal(iso(w, true), null, w);
  assert.equal(named("homicide rate Jamaica"), "JAM");
  assert.equal(named("interest rates Jamaica"), "JAM");
  for (const [name, want] of [["Emirates", "ARE"], ["Tobago", "TTO"], ["Nevis", "KNA"], ["Barbuda", "ATG"], ["Trinidad", "TTO"], ["Bosnia", "BIH"], ["Herzegovina", "BIH"], ["Gaza", "PSE"],
    ["Grenadines", "VCT"], ["Principe", "STP"], ["Kazakh", "KAZ"], ["Turks", "TCA"]]) {
    assert.equal(iso(name, true), want, name);
  }
  // A text of two words or more still reads wherever it sits in a name, as before.
  for (const [name, want] of [["Middle East", "MEA"], ["East Asia", "EAS"], ["West Bank", "PSE"], ["A. and Barbuda", "ATG"], ["Republic of Ireland", "IRL"],
    ["Commonwealth of Dominica", "DMA"], ["Kingdom of the Netherlands", "NLD"], ["Barbadoss", "BRB"], ["Jamiaca", "JAM"]]) {
    assert.equal(iso(name), want, name);
  }
});

test("check: the two rows added since 1.18.1 are read by code and exact name only", () => {
  for (const w of ["eastern", "currency", "currency union", "french", "French part", "union"]) assert.equal(iso(w, true), null, w);
  for (const [name, want] of [["XCU", "XCU"], ["ECCU", "XCU"], ["Eastern Caribbean Currency Union", "XCU"], ["St. Martin (French part)", "MAF"], ["MAF", "MAF"]]) assert.equal(iso(name), want, name);
});

test("check: a possessive is never the start of the next word of a name", () => {
  assert.equal(iso("People's", true), null);
  assert.equal(iso("People\u2019s", true), null);
  assert.equal(named("Samoa (Western)'s debt"), "WSM");
  assert.equal(named("People's Republic of China inflation"), "CHN");
});

test("check: an S straight before a name is an initial", () => {
  assert.equal(named("debt of S. Sudan"), "SSD");
  assert.equal(named("exports of S. Korea 2020"), "KOR");
  // A possessive after the name is still read.
  assert.equal(iso("Barbados s"), "BRB");
  assert.equal(iso("Sudan's"), "SDN");
});

test("check: an everyday phrase with a full stop in it is a name cut short", () => {
  assert.equal(named("GDP growth in High in. countries"), "HIC");
  assert.equal(named("East A. & Pacific inflation 2023"), "EAS");
  assert.equal(named("the Car. Netherlands inflation"), "BES");
  assert.equal(named("unemployment is high in Jamaica"), "JAM");
});

test("check: a possessive nothing else read is read without its ending", () => {
  for (const [name, want] of [["Cook Is.'s", "COK"], ["high income's", "HIC"], ["Bosnia's", "BIH"], ["United Kingdom's", "GBR"], ["Euro area's", "EMU"], ["St. Lucia\u2019s", "LCA"], ["macao's", "MAC"]]) {
    assert.equal(iso(name), want, name);
    assert.equal(iso(name, true), want, `${name}, strict`);
  }
  // The rest is tried as a name, never as a code.
  for (const name of ["can's", "per's", "and's"]) assert.equal(resolveCountry(name), null, name);
});

test("check: a leading 'the' is dropped from a whole input", () => {
  for (const [name, want] of [["the US", "USA"], ["the UK", "GBR"], ["the U.K.", "GBR"], ["the USA", "USA"], ["The Gambia", "GMB"], ["the Netherlands", "NLD"]]) assert.equal(iso(name), want, name);
  // Never as a code nobody checked, and never inside a sentence.
  assert.equal(resolveCountry("the abc"), null);
  assert.equal(resolveCountry("the us"), null);
  assert.equal(iso("the US", true), null);
  assert.equal(named("the US, 2023"), "USA");
  assert.equal(named("Jamaica exports to the UK"), "JAM");
  assert.equal(named("inflation | the US Virgin Islands"), "VIR");
});

test("check: a name ends at a dash, a slash, a pipe, a bracket, a quote or a comma", () => {
  for (const [q, want] of [
    ["Samoa\u2014GDP per capita", "WSM"], ["American Samoa\u2014GDP per capita", "ASM"], ["Jamaica\u2013GDP growth", "JAM"], ["British Virgin Islands|GDP", "VGB"],
    ["British Virgin Islands[1] GDP", "VGB"], ["GDP (Jamaica)", "JAM"], ["[Barbados] inflation", "BRB"], ["{Barbados} debt", "BRB"], ["Jamaica/GDP", "JAM"],
    ["inflation / Jamaica", "JAM"], ["\"Jamaica\" inflation", "JAM"], ["GDP of the British Virgin Islands\u2014a UK territory\u2014in 2020", "VGB"], ["US/UK inflation", "USA"],
    // The words are read whole first, so a mark inside a name is still part of it.
    ["Virgin Islands (U.S.) GDP", "VIR"], ["St. Martin (French part) GDP", "MAF"], ["Korea, Rep. inflation", "KOR"], ["Congo, Dem. Rep. debt", "COD"],
  ]) {
    assert.equal(named(q), want, q);
  }
});

test("check: the words are read whole before they are cut", () => {
  // A dash by itself still fills a place in the run, as it did in 1.18.1, so
  // the first of two names is the one read. A comma inside a name stays in it.
  for (const [q, want] of [
    ["inflation - Montserrat - Western Sahara", "MSR"], ["inflation - Cook Islands - Cayman Islands", "COK"], ["inflation - Saint Helena - Trinidad and Tobago", "SHN"],
    ["inflation | Egypt, Arab Republic of", "EGY"], ["inflation - Fed. States of Micronesia - 2023", "FSM"], ["inflation / Timor-Leste, Dem. Rep. of", "TLS"],
  ]) {
    assert.equal(named(q), want, q);
  }
});

test("check: a hyphen joins one name or parts two things", () => {
  for (const [q, want] of [
    ["Guinea-Bissau debt", "GNB"], ["Timor-Leste GDP", "TLS"], ["debt of the government of Guinea-B.", "GNB"], ["Montserrat-Jamaica trade", "MSR"],
    ["Dominican Republic-Haiti trade", "DOM"], ["Germany-government debt", "DEU"], ["British Virgin Islands-GDP", "VGB"], ["American Samoa-GDP", "ASM"],
    ["Dutch Sint Maarten-GDP", "SXM"], ["US-China trade", "USA"], ["inflation - Jamaica - 2023", "JAM"],
  ]) {
    assert.equal(named(q), want, q);
  }
});

test("check: a hyphenated word in capitals holds no code", () => {
  assert.equal(named("RE-EXPORTS BARBADOS"), "BRB");
  assert.equal(named("RE-EXPORTS of goods"), null);
  assert.equal(named("CO-OPERATIVE REPUBLIC OF GUYANA GDP"), "GUY");
  assert.equal(named("US-China trade"), "USA");
});

test("check: a refused phrase is not read again one word at a time", async () => {
  for (const q of ["Northern Ireland inflation", "Republic of China inflation", "Dominica Republic inflation", "New Mexico GDP", "New Jersey GDP", "South America inflation",
    "South American inflation", "Niger State budget", "British Columbia GDP", "the Virgin Islands debt", "Northern Ireland's inflation"]) {
    assert.equal(named(q), null, q);
  }
  assert.equal(await firstEconomy("Northern Ireland inflation"), null);
  // Only the refused words are set aside, so another economy in the query still counts.
  assert.equal(named("caribbean debt barbados"), "BRB");
  assert.equal(named("Northern Ireland and Jamaica inflation"), "JAM");
  assert.equal(named("grenada eastern caribbean inflation"), "GRD");
});

test("check: a run inside a longer name the text spells out reads as that name", () => {
  for (const [q, want] of [
    ["Democratic Republic of the Congo GDP", "COD"], ["Democratic Republic of the Congo inflation", "COD"], ["Democratic People's Republic of Korea GDP", "PRK"],
    ["Lao People's Democratic Republic GDP", "LAO"], ["United Kingdom of Great Britain and Northern Ireland GDP", "GBR"], ["Virgin Islands of the United States GDP", "VIR"],
    ["Republic of the Congo GDP", "COG"], ["Republic of Korea GDP", "KOR"],
  ]) {
    assert.equal(named(q), want, q);
  }
});

test("a long input is read in time that grows with its length and no faster", () => {
  // Tool inputs are capped at 200 characters. This is for any caller that is not.
  // Measured 2026-12-26: under 200 ms for each line below at 100,000 characters,
  // four times the time of 25,000. A reader that compared every word with every
  // other would take minutes.
  for (const unit of ["the ", "the s ", " s", "a-", "St. ", "(", "republic of ", "Jamaica's ", "x\u2014", "united states "]) {
    const text = unit.repeat(Math.ceil(100_000 / unit.length));
    const start = performance.now();
    resolveCountry(text);
    resolveCountry(text, { strict: true });
    countryInText(text);
    suggestCountries(text.slice(0, 10_000));
    const ms = performance.now() - start;
    assert.ok(ms < 5000, `${JSON.stringify(unit)} repeated to 100,000 characters took ${Math.round(ms)} ms`);
  }
});

// Search, as the audit found it.

test("words around a name never hide a longer name after them", async () => {
  // "of the government of the British" was read as the United Kingdom before
  // "British Virgin Islands" was looked at.
  for (const [name, want] of [
    ["US Virgin Islands", "VIR"], ["British Virgin Islands", "VGB"], ["Caribbean Netherlands", "BES"], ["Dominican Republic", "DOM"], ["Virgin Islands (U.S.)", "VIR"],
    ["Republic of Korea", "KOR"], ["Kingdom of the Netherlands", "NLD"], ["American Samoa", "ASM"], ["Republic of the Marshall Islands", "MHL"],
  ]) {
    assert.equal(named(`debt of the government of the ${name}`), want, name);
    assert.equal((await search(`debt of the government of the ${name}`))[0].id, `indicator/govt_debt_gdp/${want}`, name);
  }
});

test("another economy's series never leads when the named one has its own", async () => {
  for (const q of ["Jamaica harmonised inflation", "Jamaica HICP", "Jamaica euro inflation"]) {
    const ids = (await search(q)).map((r) => r.id);
    assert.equal(ids[0], "indicator/inflation_cpi/JAM", q);
    assert.equal(ids.at(-1), "indicator/euro_area_hicp/EMU", q);
  }
  assert.ok(!(await search("Jamaica land area")).some((r) => /EMU/.test(r.id)));
  for (const q of ["euro area HICP", "HICP"]) assert.equal((await search(q))[0].id, "indicator/euro_area_hicp/EMU", q);
});

test("search reads a possessive as the economy", async () => {
  for (const [q, id] of [
    ["United Kingdom's inflation", "inflation_cpi/GBR"], ["united kingdom's debt", "govt_debt_gdp/GBR"], ["European Union's GDP growth", "gdp_growth/EUU"],
  ]) {
    assert.equal((await search(q))[0].id, `indicator/${id}`, q);
    assert.doesNotMatch((await searchIndicators(q)).note ?? "", /No curated indicator/, q);
  }
});

test("search answers an adjective with its own country", async () => {
  for (const [q, want] of [
    ["Dutch GDP growth", "NLD"], ["British unemployment", "GBR"], ["American inflation", "USA"], ["Omani inflation", "OMN"], ["Korean inflation", "KOR"],
    ["U.K. inflation", "GBR"], ["what would inflation be in Jamaica", "JAM"],
  ]) {
    assert.match((await search(q))[0].id, new RegExp(`/${want}$`), q);
  }
});

// finding 24: a World figure that says why

test("a World figure offered for want of a country says so", async () => {
  for (const q of ["xyzland inflation", "French inflation", "inflation"]) {
    const [first] = await search(q);
    assert.equal(first.id, "indicator/inflation_cpi/WLD", q);
    assert.match(first.title, /World \(no country recognised in the query\)$/, q);
  }
  for (const q of ["world inflation", "global inflation"]) assert.match((await search(q))[0].title, /, World$/, q);
  for (const r of await search("Jamaica inflation")) assert.doesNotMatch(r.title, /no country/);
});

// findings 32 and 50: topics match on words

test("a topic the registry does not hold matches nothing", () => {
  for (const q of ["access to electricity", "fertility rate", "homicide rate Jamaica", "CO2 emissions per capita", "US homicide rate 2010", "rice", "rice production", "port traffic"]) {
    assert.deepEqual(keys(q), [], q);
  }
});

test("'St', 'and' and 'the' do not push the wanted indicator down", async () => {
  assert.deepEqual(keys("St Lucia reserves"), ["reserves_months_imports", "reserves_total_usd"]);
  assert.deepEqual(keys("St Vincent and the Grenadines reserves"), ["reserves_months_imports", "reserves_total_usd"]);
  assert.equal(keys("St Kitts and Nevis debt")[0], "govt_debt_gdp");
  assert.equal(keys("St Lucia inflation")[0], "inflation_cpi");
  assert.equal((await search("St Lucia reserves"))[0].id, "indicator/reserves_months_imports/LCA");
});

test("ordinary searches keep their results", () => {
  assert.equal(keys("rate").length, 16);
  assert.equal(keys("rates").length, 16);
  assert.deepEqual(keys("invest"), ["fdi_inflows_gdp", "gross_capital_formation_gdp"]);
  assert.ok(keys("export").includes("exports_gdp"));
  assert.equal(keys("government debt").length, 7);
  assert.equal(keys("tax revenue").length, 3);
  assert.equal(keys("gdp per capita barbados")[0], "gdp_per_capita_usd");
  assert.ok(keys("interest rates").includes("policy_rate"));
  // It used to match only as the tail of "unemployment".
  assert.deepEqual(keys("employment"), ["unemployment_rate"]);
});

test("GDP per capita in US dollars finds the dollar series for the country named", async () => {
  assert.equal(keys("gdp per capita in us dollars")[0], "gdp_per_capita_usd");
  for (const q of ["GDP per capita Haiti in US dollars", "Haiti GDP per capita US dollars"]) {
    assert.equal(keys(q)[0], "gdp_per_capita_usd", q);
    assert.equal(named(q), "HTI", q);
    assert.equal((await search(q))[0].id, "indicator/gdp_per_capita_usd/HTI", q);
  }
  assert.equal((await search("GDP per capita in dollars Germany"))[0].id, "indicator/gdp_per_capita_usd/DEU");
});

test("the not-covered note appears only when nothing answers", async () => {
  // Silent whenever the first result answers: an indicator or a central bank
  // table is listed only when a word of the query, or its economy, matched it.
  for (const q of [
    "inflation in Jamaica 2023", "important exports of Jamaica", "importance of tourism to Barbados", "information about exports of Belize", "info on Belize debt",
    "how much debt does Barbados owe", "how many people live in St. Lucia", "Q3 2024 GDP Jamaica", "French inflation", "Caribbean inflation", "OECS unemployment",
    "St Vincent and the Grenadines reserves", "ECCU tourism arrivals", "Jamaica and Barbados unemployment", "Barbados sugar exports", "Jamaica sugar exports",
    "female labour force participation", "average inflation over the last 10 years in Ghana", "which countries have the lowest unemployment", "usd to jmd exchange rate",
  ]) {
    assert.doesNotMatch((await searchIndicators(q)).note ?? "", /No curated indicator/, q);
  }
  for (const q of ["access to electricity", "homicide rate Jamaica", "fertility rate", "beekeeping hives"]) {
    const r = await searchIndicators(q);
    assert.deepEqual(r.results, [], q);
    assert.match(r.note ?? "", /^No curated indicator matched this query\. If the topic is missing here, any World Bank WDI code works through get_series\(series_id='worldbank\/CODE', country='ISO3'\)\./, q);
  }
  // The REST mirror gives the same note, with its own call.
  stub();
  const rest = async (q: string) => ((await (await handleRest(new Request(`https://statcite.test/v1/search?q=${encodeURIComponent(q)}`), {}))!.json()) as { note?: string }).note;
  assert.equal(await rest("Barbados sugar exports"), undefined);
  assert.match((await rest("access to electricity")) ?? "", /No curated indicator matched this query.*GET \/v1\/series\?id=worldbank\/CODE&country=ISO3/);
  // The rule itself.
  assert.equal(uncoveredTopicNote("mcp", [{ type: "indicator" }, { type: "dbnomics_dataset" }]), undefined);
  assert.equal(uncoveredTopicNote("mcp", [{ type: "caribstat_series" }]), undefined);
  assert.match(uncoveredTopicNote("mcp", [{ type: "dbnomics_dataset" }])!, /so the results listed are datasets to browse/);
  assert.match(uncoveredTopicNote("mcp", [{ type: "indicator", active: false }, { type: "dbnomics_dataset" }])!, /datasets to browse/);
  assert.doesNotMatch(uncoveredTopicNote("rest", [])!, /datasets to browse/);
});

test("British spellings and everyday words find the indicator", () => {
  assert.equal(keys("labour force participation")[0], "labor_force_participation");
  assert.equal(keys("labour force")[0], "labor_force_participation");
  assert.deepEqual(keys("taxes"), ["tax_revenue_gdp"]);
  assert.ok(keys("economies").every((k) => keys("economy").includes(k)));
  assert.equal(keys("budget surplus")[0], "fiscal_balance_gdp");
});

test("a topic held under another word finds its indicator, with no not-covered note", async () => {
  for (const [q, key] of [
    ["urbanisation", "urban_population_share"], ["deflation", "inflation_cpi"], ["urbanisation Jamaica", "urban_population_share"], ["deflation in Japan", "inflation_cpi"],
    ["indebtedness Jamaica", "govt_debt_gdp"], ["unemployed Jamaica", "unemployment_rate"], ["jobless Jamaica", "unemployment_rate"], ["recession Jamaica", "gdp_growth"],
    ["taxation Jamaica", "tax_revenue_gdp"], ["imported goods Jamaica", "imports_gdp"], ["exported goods Jamaica", "exports_gdp"], ["lifespan Jamaica", "life_expectancy"],
    ["inflationary Jamaica", "inflation_cpi"], ["poor Jamaica", "poverty_headcount_intl"],
  ]) {
    const r = await searchIndicators(q);
    assert.equal(r.results[0]?.id, key, q);
    assert.doesNotMatch(r.note ?? "", /No curated indicator/, q);
  }
});

test("the search and fetch pair points an unknown topic at the World Bank route", async () => {
  const r = await search("access to electricity haiti");
  assert.deepEqual(r.map((x) => x.id), ["help/indicators"]);
  assert.match(r[0].title, /No curated indicator answers this query/);
  const f = (await toolByName.get("fetch")!.handler(ctx, { id: r[0].id })) as { text: string };
  assert.match(f.text, /Any World Bank WDI code works through get_series/);
});

// findings 51 and 35: the Eastern Caribbean Currency Union

const DOC = {
  country: { iso3: "XCU", name: "ECCU (currency union aggregate)" }, source: "Eastern Caribbean Central Bank", source_url: "https://www.eccb-centralbank.org/x",
  table_title: "Consumer Price Index", sheet: "a", frequency: "a", retrieved_at: "2026-12-01", periods: ["2024", "2025"],
  series: [{ label: "Inflation Rate - end of period", observations: [{ period: "2024", value: 1.5 }, { period: "2025", value: 2.1 }] }],
};

test("a currency union question gets the union's series, never the World figure", async () => {
  for (const q of ["ECCU inflation", "Eastern Caribbean inflation", "OECS debt", "ECCU tourism arrivals", "Eastern Caribbean debt", "ECCU government revenue", "ECCU fiscal balance"]) {
    const r = await search(q);
    assert.ok(r.some((x) => /^caribstat\/ECCB\/[a-z-]+\/XCU\.[a-z]#/.test(x.id)), `${q}: ${JSON.stringify(r)}`);
    assert.ok(!r.some((x) => /\/(WLD|XCU)$/.test(x.id)), `${q}: no id fetch would refuse or answer for the world`);
  }
  assert.deepEqual((await search("ECCU population")).map((x) => x.id), ["help/indicators"]);
  assert.match((await search("world inflation"))[0].id, /\/WLD$/);
  assert.equal((await search("Barbados inflation"))[0].id, "indicator/inflation_cpi/BRB");
  assert.match((await search("grenada eastern caribbean inflation"))[0].id, /\/GRD$/);
});

test("a union series is offered only for the topic it measures", async () => {
  // Inflation matches "GDP growth" through "price growth", and debt matches
  // "government revenue", so each used to arrive as the answer to the other.
  for (const q of ["ECCU GDP growth", "Eastern Caribbean GDP growth", "OECS growth"]) assert.deepEqual((await search(q)).map((x) => x.id), ["help/indicators"], q);
  assert.equal((await search("ECCU government revenue"))[0].id, "caribstat/ECCB/central-government-fiscal-accounts/XCU.a#Total Revenue and Grants");
  for (const q of ["ECCU government revenue", "ECCU government spending", "ECCU fiscal balance", "Anguilla government revenue"]) {
    assert.ok(!(await search(q)).some((x) => /debt/.test(x.id)), q);
  }
  assert.ok(!(await search("Anguilla GDP growth")).some((x) => /consumer-price-index/.test(x.id)));
  assert.match((await search("ECCU debt"))[0].id, /debt-to-gdp\/XCU\.a#/);
  // A registry key says its topic too, and "total", "stock" and "service" suit
  // external debt better but do not ask for it.
  for (const [q, id] of [
    ["inflation_cpi Montserrat", "consumer-price-index/MSR"], ["inflation_cpi Anguilla", "consumer-price-index/AIA"], ["inflation_cpi ECCU", "consumer-price-index/XCU"],
    ["govt_debt_gdp Anguilla", "debt-to-gdp/AIA"], ["govt_debt_gdp ECCU", "debt-to-gdp/XCU"],
    ["Anguilla total debt", "debt-to-gdp/AIA"], ["ECCU total debt", "debt-to-gdp/XCU"], ["Montserrat total debt", "debt-to-gdp/MSR"], ["Anguilla debt stock", "debt-to-gdp/AIA"],
    ["Montserrat debt service", "debt-to-gdp/MSR"],
  ]) {
    assert.ok((await search(q))[0].id.startsWith(`caribstat/ECCB/${id}.a#`), q);
  }
  // Total debt holds the word, but external debt was asked for.
  assert.match((await search("ECCU external debt"))[0].id, /XCU\.a#Public Sector External Debt$/);
});

test("fetch accepts the union id search returns", async () => {
  const [first] = await search("ECCU inflation");
  stub((url) => (url.includes("consumer-price-index") ? ok(DOC) : undefined));
  const f = (await toolByName.get("fetch")!.handler(ctx, { id: first.id })) as { text: string };
  assert.match(f.text, /2025: 2\.1/);
});

test("the country tools know the union and name its series instead of an outage", async () => {
  for (const name of ["XCU", "ECCU", "eccu", "Eastern Caribbean Currency Union"]) assert.equal(iso(name), "XCU", name);
  assert.ok(!resolveCountry("XCU")!.unverified);
  for (const name of ["OECS", "Eastern Caribbean"]) assert.deepEqual(suggestCountries(name), ["Eastern Caribbean Currency Union (XCU)"], name);
  // The real World Bank answer for XCU, read 2026-12-26.
  const refused = [{ message: [{ id: "120", key: "Invalid value", value: "The provided parameter value is not valid" }] }];
  stub((url) => {
    if (url.includes("api.worldbank.org")) return ok(refused);
    if (isDataMapperMetadataUrl(url)) return ok(dmMetadataBody({ GGXWDG_NGDP: { label: "Debt", source: "World Economic Outlook (October 2026)", dataset: "WEO" } }));
    if (isDataMapperValuesUrl(url, "GGXWDG_NGDP")) return ok(dmValuesBody("GGXWDG_NGDP", { BRB: { "2023": 107, "2031": 70 } }));
    return undefined;
  });
  for (const [key, id] of [["govt_debt_gdp", "caribstat/ECCB/debt-to-gdp/XCU.a"], ["inflation_cpi", "caribstat/ECCB/consumer-price-index/XCU.a"]]) {
    for (const name of ["XCU", "ECCU"]) {
      await assert.rejects(getIndicator(ctx, key, name), (e: ToolError) => {
        assert.ok(e instanceof ToolError);
        assert.notEqual(e.code, "upstream_unavailable");
        assert.equal(e.details?.no_published_data, true);
        assert.ok(e.message.includes(id), e.message);
        return true;
      });
    }
  }
});

test("a snapshot of the union serves the central bank's rows", async () => {
  stub((url) => {
    if (url.includes("api.worldbank.org")) return ok([{ message: [{ id: "120", key: "Invalid value", value: "The provided parameter value is not valid" }] }]);
    return url.includes("consumer-price-index") ? ok(DOC) : undefined;
  });
  const s = await countrySnapshot(ctx, "ECCU");
  assert.deepEqual(s.country, { iso3: "XCU", name: "Eastern Caribbean Currency Union" });
  assert.ok(s.indicators.some((i) => i.value === 2.1 && /ECCB/.test(i.label)), JSON.stringify(s.indicators));
});

test("the entry a query names comes first when scores tie", () => {
  for (const [q, want] of [
    ["population in Jamaica", "population"], ["What is the population in Ghana?", "population"], ["Jamaica population", "population"],
    ["How many people are living in Jamaica?", "population"], ["people living in Jamaica", "population"],
    ["international reserves for Jamaica since 2010", "reserves_months_imports"], ["labor force participation in Jamaica", "labor_force_participation"],
    ["current account of the euro area", "current_account_gdp"], ["unemployment rate of the euro area", "unemployment_rate"], ["number of people in euro area", "population"],
    ["people living below the poverty line", "poverty_headcount_intl"], ["people living in extreme poverty", "poverty_headcount_intl"], ["people living in poverty in Ghana", "poverty_headcount_intl"],
    ["euro area harmonised index of consumer prices", "euro_area_hicp"], ["tourism share of gdp in Jamaica", "tourism_receipts_exports"], ["labor force in Germany", "labor_force_participation"],
    ["euro area inflation", "euro_area_hicp"], ["EUR inflation", "euro_area_hicp"],
    ["tourism revenue in Jamaica", "tourism_receipts_exports"], ["public deficit in Germany", "fiscal_balance_gdp"], ["debt servicing in Jamaica", "debt_service_exports_pct"],
  ]) assert.equal(searchIndicatorDefs(q)[0].def.key, want, q);
});

test("the euro area series is left out for an economy it cannot answer for", async () => {
  for (const q of ["T\u00fcrkiye inflation", "M\u00e9xico inflation", "Isle of Man inflation", "barbados inflation", "jam inflation"]) {
    const { results } = await searchIndicators(q);
    assert.ok(results.length > 0, q);
    assert.ok(!results.some((r) => r.id === "euro_area_hicp"), q);
  }
  const { results } = await searchIndicators("euro area inflation");
  assert.equal(results[0].id, "euro_area_hicp");
});
