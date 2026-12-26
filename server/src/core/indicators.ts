// Curated indicator registry — the economist-maintained heart of StatCite.
// Each entry maps a friendly key to authoritative series, with fallbacks:
//   wb         World Bank WDI code (primary for cross-country annual data)
//   dbnomics   [provider, dataset, seriesTemplate] — {ISO3} substituted (IMF WEO etc.)
//   datamapper [code, "WEO"|"FM"] — IMF DataMapper primary (current vintage)
//   fred       INERT — FRED is permanently disabled (ToU, v1.3.2); these six
//              US-only keys stay recognized but always decline with an explanation
//   modeled    the source publishes this series as a modeled estimate (drives
//              observation_status "modeled_estimate" in verify results)

import type { IndicatorDef } from "./types.ts";

export const INDICATORS: IndicatorDef[] = [
  {
    key: "gdp_growth",
    label: "GDP growth (annual %)",
    unit: "% (annual, real)",
    kind: "percent",
    wb: "NY.GDP.MKTP.KD.ZG",
    datamapper: ["NGDP_RPCH", "WEO"],
    dbnomics: ["IMF", "WEO:latest", "{ISO3}.NGDP_RPCH.pcent_change"],
    synonyms: ["real gdp growth", "economic growth", "growth rate", "gdp growth rate", "recession"],
  },
  {
    key: "gdp_current_usd",
    label: "GDP (current US$)",
    unit: "current US$",
    kind: "level",
    wb: "NY.GDP.MKTP.CD",
    synonyms: ["gdp", "nominal gdp", "gross domestic product", "size of economy", "gdp in dollars"],
  },
  {
    key: "gdp_per_capita_usd",
    label: "GDP per capita (current US$)",
    unit: "current US$",
    kind: "level",
    wb: "NY.GDP.PCAP.CD",
    synonyms: ["gdp per capita", "income per person", "gdp per head", "gdp per capita in us dollars"],
  },
  {
    key: "gdp_per_capita_ppp",
    label: "GDP per capita, PPP (current international $)",
    unit: "current international $ (PPP)",
    kind: "level",
    wb: "NY.GDP.PCAP.PP.CD",
    synonyms: ["gdp per capita ppp", "ppp per capita", "purchasing power parity per capita"],
  },
  {
    key: "gni_per_capita_atlas",
    label: "GNI per capita, Atlas method (current US$)",
    unit: "current US$",
    kind: "level",
    wb: "NY.GNP.PCAP.CD",
    synonyms: ["gni per capita", "atlas method", "income classification"],
    notes: "The World Bank uses this series for its income-group classifications.",
  },
  {
    key: "inflation_cpi",
    label: "Inflation, consumer prices (annual %)",
    unit: "% (annual average)",
    kind: "percent",
    wb: "FP.CPI.TOTL.ZG",
    datamapper: ["PCPIPCH", "WEO"],
    fred: "CPIAUCSL",
    synonyms: ["inflation", "inflation rate", "cpi inflation", "consumer price inflation", "price growth", "cost of living", "deflation", "disinflation", "inflationary"],
    notes:
      "Annual-average CPI inflation. Note: year-end (Dec/Dec) inflation, used by some governments, can differ noticeably.",
  },
  {
    key: "cpi_index",
    label: "Consumer price index (2010 = 100)",
    unit: "index, 2010 = 100",
    kind: "index",
    wb: "FP.CPI.TOTL",
    fred: "CPIAUCSL",
    synonyms: ["cpi", "consumer price index", "price level", "price index"],
  },
  {
    key: "gdp_deflator_growth",
    label: "Inflation, GDP deflator (annual %)",
    unit: "%",
    kind: "percent",
    wb: "NY.GDP.DEFL.KD.ZG",
    synonyms: ["gdp deflator", "deflator inflation"],
  },
  {
    key: "unemployment_rate",
    label: "Unemployment, total (% of labor force, modeled ILO estimate)",
    unit: "% of labor force",
    kind: "percent",
    wb: "SL.UEM.TOTL.ZS",
    fred: "UNRATE",
    modeled: true,
    synonyms: ["unemployment", "unemployment rate", "jobless rate", "joblessness", "employment", "unemployed"],
    notes: "ILO modeled estimates; national definitions may differ from officially published national rates.",
  },
  {
    key: "labor_force_participation",
    label: "Labor force participation rate (% of population 15+, modeled ILO)",
    unit: "% of population ages 15+",
    kind: "percent",
    wb: "SL.TLF.CACT.ZS",
    modeled: true,
    synonyms: ["labor force participation", "labour force participation", "labour force", "participation rate", "workforce participation", "lfpr", "labor force", "labour force"],
  },
  {
    key: "population",
    label: "Population, total",
    unit: "people",
    kind: "level",
    wb: "SP.POP.TOTL",
    synonyms: ["population", "number of people", "inhabitants", "how many people", "people living"],
  },
  {
    key: "population_growth",
    label: "Population growth (annual %)",
    unit: "%",
    kind: "percent",
    wb: "SP.POP.GROW",
    synonyms: ["population growth", "population growth rate"],
  },
  {
    key: "current_account_gdp",
    label: "Current account balance (% of GDP)",
    unit: "% of GDP",
    kind: "percent",
    wb: "BN.CAB.XOKA.GD.ZS",
    datamapper: ["BCA_NGDPD", "WEO"],
    dbnomics: ["IMF", "WEO:latest", "{ISO3}.BCA_NGDPD.pcent_gdp"],
    synonyms: ["current account", "current account balance", "external balance", "bop current account"],
  },
  {
    key: "govt_debt_gdp",
    label: "General government gross debt (% of GDP)",
    unit: "% of GDP",
    kind: "percent",
    datamapper: ["GGXWDG_NGDP", "WEO"],
    dbnomics: ["IMF", "WEO:latest", "{ISO3}.GGXWDG_NGDP.pcent_gdp"],
    wb: "GC.DOD.TOTL.GD.ZS",
    synonyms: ["government debt", "public debt", "debt to gdp", "national debt", "sovereign debt", "debt ratio", "indebtedness"],
    notes:
      "Primary source is the IMF WEO general government gross debt series; the World Bank WDI series covers central government only and is patchier.",
  },
  {
    key: "fiscal_balance_gdp",
    label: "General government net lending/borrowing (% of GDP)",
    unit: "% of GDP",
    kind: "percent",
    datamapper: ["GGXCNL_NGDP", "WEO"],
    dbnomics: ["IMF", "WEO:latest", "{ISO3}.GGXCNL_NGDP.pcent_gdp"],
    synonyms: ["fiscal balance", "budget balance", "fiscal deficit", "budget deficit", "budget surplus", "government balance", "net lending", "public deficit", "primary balance"],
    notes: "Negative values indicate a fiscal deficit.",
  },
  {
    key: "govt_revenue_gdp",
    label: "General government revenue (% of GDP)",
    unit: "% of GDP",
    kind: "percent",
    datamapper: ["GGR_G01_GDP_PT", "FM"],
    dbnomics: ["IMF", "WEO:latest", "{ISO3}.GGR_NGDP.pcent_gdp"],
    synonyms: ["government revenue", "revenue to gdp", "fiscal revenue"],
  },
  {
    key: "govt_expenditure_gdp",
    label: "General government total expenditure (% of GDP)",
    unit: "% of GDP",
    kind: "percent",
    datamapper: ["G_X_G01_GDP_PT", "FM"],
    dbnomics: ["IMF", "WEO:latest", "{ISO3}.GGX_NGDP.pcent_gdp"],
    synonyms: ["government spending", "government expenditure", "public spending"],
  },
  {
    key: "tax_revenue_gdp",
    label: "Tax revenue (% of GDP)",
    unit: "% of GDP",
    kind: "percent",
    wb: "GC.TAX.TOTL.GD.ZS",
    synonyms: ["tax revenue", "tax to gdp", "tax burden", "taxation"],
  },
  {
    key: "trade_gdp",
    label: "Trade (% of GDP)",
    unit: "% of GDP",
    kind: "percent",
    wb: "NE.TRD.GNFS.ZS",
    synonyms: ["trade openness", "trade to gdp", "openness"],
    notes: "Sum of exports and imports of goods and services over GDP.",
  },
  {
    key: "exports_gdp",
    label: "Exports of goods and services (% of GDP)",
    unit: "% of GDP",
    kind: "percent",
    wb: "NE.EXP.GNFS.ZS",
    synonyms: ["exports", "export share", "exported", "exporting", "exporters"],
  },
  {
    key: "imports_gdp",
    label: "Imports of goods and services (% of GDP)",
    unit: "% of GDP",
    kind: "percent",
    wb: "NE.IMP.GNFS.ZS",
    synonyms: ["imports", "import share", "imported", "importing", "importers"],
  },
  {
    key: "fdi_inflows_gdp",
    label: "Foreign direct investment, net inflows (% of GDP)",
    unit: "% of GDP",
    kind: "percent",
    wb: "BX.KLT.DINV.WD.GD.ZS",
    synonyms: ["fdi", "foreign direct investment", "fdi inflows"],
  },
  // SDMX sources (BIS, ECB). Policy rates fill the hole left by FRED's
  // permanent disablement — BIS WS_CBPOL covers 49 economies in one
  // flow, licence-clean, no key. Licence ledger entries live in core/sources.ts.
  {
    key: "policy_rate",
    label: "Central bank policy rate",
    unit: "% per annum",
    kind: "percent",
    sdmx: {
      provider: "BIS",
      flow: "WS_CBPOL",
      key: "M.{ISO2}",
      sourceUrl: "https://data.bis.org/topics/CBPOL",
    },
    synonyms: ["policy rate", "interest rate", "central bank rate", "base rate", "fed funds", "bank rate", "monetary policy rate"],
    notes: "BIS central bank policy rates. The rate that best captures each monetary authority's policy stance. Monthly. Coverage is the 49 economies the BIS compiles (enumerated from the dataflow itself, including the euro area); economies outside that set return an honest no-published-data response rather than a substitute.",
  },
  {
    key: "euro_area_hicp",
    label: "Euro area HICP inflation (annual rate)",
    unit: "%",
    kind: "percent",
    sdmx: {
      provider: "ECB",
      flow: "HICP",
      key: "M.U2.N.000000.4D0.ANR",
      sourceUrl: "https://data.ecb.europa.eu/data/datasets/HICP/HICP.M.U2.N.000000.4D0.ANR",
    },
    synonyms: ["hicp", "euro area inflation", "eurozone inflation", "harmonised inflation", "eur inflation", "harmonised index of consumer prices"],
    notes: "Monthly euro-area harmonised inflation from the ECB's current HICP dataflow. Euro-area aggregate only (request with country=\"euro area\"); for national annual CPI use inflation_cpi.",
  },
  {
    key: "tourism_receipts_exports",
    label: "International tourism, receipts (% of total exports)",
    unit: "% of total exports",
    kind: "percent",
    wb: "ST.INT.RCPT.XP.ZS",
    synonyms: ["tourism receipts", "tourism exports", "tourism share of exports", "tourism dependence", "tourism revenue", "revenue from tourism", "tourism share"],
    notes:
      "A headline exposure measure for tourism-dependent economies (most small island developing states). Coverage is sparse and the World Bank series currently ends in 2020, with no value published for any economy after that, so latest_only returns each economy's own last reported year, which for some is over a decade old. Where that year is 2020, the value reflects the pandemic collapse in travel rather than a normal level.",
  },
  // External debt (World Bank International Debt Statistics — same
  // api.worldbank.org v2 endpoint and CC BY 4.0 summary terms as WDI; licence
  // ledger verdict recorded in docs/RESEARCH.md closed verdicts, 2026-08-07).
  // IDS covers low- and middle-income economies; high-income economies return
  // an honest no-published-data response rather than a guess.
  {
    key: "external_debt_stock_usd",
    label: "External debt stocks, total (DOD, current US$)",
    unit: "current US$",
    kind: "level",
    wb: "DT.DOD.DECT.CD",
    synonyms: ["external debt", "external debt stock", "total external debt", "foreign debt"],
    notes: "World Bank International Debt Statistics; reported for low- and middle-income economies (high-income economies are not covered by IDS).",
  },
  {
    key: "external_debt_service_usd",
    label: "Total debt service on external debt (TDS, current US$)",
    unit: "current US$",
    kind: "level",
    wb: "DT.TDS.DECT.CD",
    synonyms: ["debt service", "external debt service", "debt repayments"],
    notes: "World Bank International Debt Statistics; low- and middle-income economies only.",
  },
  {
    key: "debt_service_exports_pct",
    label: "Total debt service (% of exports of goods, services and primary income)",
    unit: "% of exports",
    kind: "percent",
    wb: "DT.TDS.DECT.EX.ZS",
    synonyms: ["debt service ratio", "debt service to exports", "debt burden", "debt servicing"],
    notes: "World Bank International Debt Statistics; the classic debt-burden ratio for low- and middle-income economies.",
  },
  {
    key: "remittances_gdp",
    label: "Personal remittances, received (% of GDP)",
    unit: "% of GDP",
    kind: "percent",
    wb: "BX.TRF.PWKR.DT.GD.ZS",
    synonyms: ["remittances", "remittance inflows"],
  },
  {
    key: "gross_capital_formation_gdp",
    label: "Gross capital formation (% of GDP)",
    unit: "% of GDP",
    kind: "percent",
    wb: "NE.GDI.TOTL.ZS",
    synonyms: ["investment rate", "capital formation", "gross investment"],
  },
  {
    key: "gross_savings_gdp",
    label: "Gross savings (% of GDP)",
    unit: "% of GDP",
    kind: "percent",
    wb: "NY.GNS.ICTR.ZS",
    synonyms: ["savings rate", "gross savings", "national savings"],
  },
  {
    key: "official_fx_rate",
    label: "Official exchange rate (LCU per US$, period average)",
    unit: "LCU per US$",
    kind: "rate",
    wb: "PA.NUS.FCRF",
    synonyms: ["exchange rate", "official exchange rate", "currency rate", "lcu per usd"],
  },
  {
    key: "reserves_months_imports",
    label: "Total reserves in months of imports",
    unit: "months of imports",
    kind: "level",
    wb: "FI.RES.TOTL.MO",
    synonyms: ["reserves", "import cover", "foreign reserves months"],
  },
  {
    key: "reserves_total_usd",
    label: "Total reserves (includes gold, current US$)",
    unit: "current US$",
    kind: "level",
    wb: "FI.RES.TOTL.CD",
    synonyms: ["total reserves", "foreign exchange reserves", "fx reserves"],
  },
  {
    key: "lending_rate",
    label: "Lending interest rate (%)",
    unit: "%",
    kind: "percent",
    wb: "FR.INR.LEND",
    synonyms: ["lending rate", "loan rate", "bank lending rate"],
  },
  {
    key: "deposit_rate",
    label: "Deposit interest rate (%)",
    unit: "%",
    kind: "percent",
    wb: "FR.INR.DPST",
    synonyms: ["deposit rate", "savings rate interest"],
  },
  {
    key: "real_interest_rate",
    label: "Real interest rate (%)",
    unit: "%",
    kind: "percent",
    wb: "FR.INR.RINR",
    synonyms: ["real interest rate"],
  },
  {
    key: "broad_money_gdp",
    label: "Broad money (% of GDP)",
    unit: "% of GDP",
    kind: "percent",
    wb: "FM.LBL.BMNY.GD.ZS",
    synonyms: ["broad money", "m2 to gdp", "money supply"],
  },
  {
    key: "gini",
    label: "Gini index",
    unit: "index (0–100)",
    kind: "index",
    wb: "SI.POV.GINI",
    synonyms: ["gini", "gini coefficient", "inequality", "income inequality"],
    notes: "Survey-based; available only for survey years, often with multi-year gaps.",
  },
  {
    key: "poverty_headcount_intl",
    label: "Poverty headcount ratio at $3.00 a day, 2021 PPP (% of population)",
    unit: "% of population",
    kind: "percent",
    wb: "SI.POV.DDAY",
    // "$2.15 a day" is a deliberate synonym, not a leftover. The tokenizer
    // strips "$" and ".", so while the label still said 2.15 a search for the
    // retired line matched it by accident. Correcting the label removed that
    // route, and an agent that knows the old line still needs to arrive here
    // and be told it was rebased.
    synonyms: ["poverty rate", "extreme poverty", "poor", "poverty headcount", "international poverty line", "$2.15 a day", "people living in poverty", "people living in extreme poverty", "people living below the poverty line"],
    notes:
      "Survey-based international poverty line, rebased by the World Bank to $3.00 a day in 2021 PPP. Rates on this line cannot be compared with rates published under the earlier $2.15 a day, 2017 PPP line. Sparse for many countries.",
  },
  {
    key: "life_expectancy",
    label: "Life expectancy at birth, total (years)",
    unit: "years",
    kind: "years",
    wb: "SP.DYN.LE00.IN",
    synonyms: ["life expectancy", "longevity", "lifespan"],
  },
  {
    key: "urban_population_share",
    label: "Urban population (% of total population)",
    unit: "% of population",
    kind: "percent",
    wb: "SP.URB.TOTL.IN.ZS",
    synonyms: ["urbanization", "urbanisation", "urban population", "urban share"],
  },
  // ——— US higher-frequency series (FRED; require FRED_API_KEY) ———
  {
    key: "us_fed_funds_rate",
    label: "US federal funds effective rate (monthly, %)",
    unit: "%",
    kind: "percent",
    fred: "FEDFUNDS",
    synonyms: ["fed funds", "federal funds rate", "us policy rate", "fed rate"],
  },
  {
    key: "us_10y_treasury",
    label: "US 10-year Treasury constant maturity yield (daily, %)",
    unit: "%",
    kind: "percent",
    fred: "DGS10",
    synonyms: ["10 year treasury", "10y yield", "treasury yield"],
  },
  {
    key: "us_cpi_monthly",
    label: "US CPI for all urban consumers (monthly index, 1982–84 = 100)",
    unit: "index, 1982–84 = 100",
    kind: "index",
    fred: "CPIAUCSL",
    synonyms: ["us cpi monthly", "cpiaucsl"],
  },
  {
    key: "us_unemployment_monthly",
    label: "US unemployment rate (monthly, %)",
    unit: "%",
    kind: "percent",
    fred: "UNRATE",
    synonyms: ["us unemployment monthly", "unrate"],
  },
  {
    key: "us_nonfarm_payrolls",
    label: "US total nonfarm payrolls (monthly, thousands of persons)",
    unit: "thousands of persons",
    kind: "level",
    fred: "PAYEMS",
    synonyms: ["nonfarm payrolls", "payrolls", "payems", "jobs report"],
  },
  {
    key: "us_real_gdp",
    label: "US real GDP (quarterly, chained 2017 dollars, SAAR)",
    unit: "billions of chained 2017 US$",
    kind: "level",
    fred: "GDPC1",
    synonyms: ["us real gdp quarterly", "gdpc1"],
  },
];

const byKey = new Map(INDICATORS.map((d) => [d.key, d]));

export function getIndicatorDef(key: string): IndicatorDef | undefined {
  return byKey.get(key.toLowerCase().trim());
}

export interface IndicatorMatch {
  def: IndicatorDef;
  score: number;
}

/** What each entry is searched on: its text, and that text as single words. */
const HAYS = INDICATORS.map((def) => {
  const hay = [def.key.replace(/_/g, " "), def.label.toLowerCase(), ...def.synonyms].join(" | ");
  return { def, hay: ` ${hay}`, words: hay.split(/[^a-z0-9%]+/).filter(Boolean) };
});

/** Words that name no topic. Several come from country names ("St Lucia",
 * "the Bahamas", "US"), and scoring them put GDP above the indicator asked for. */
const FILLER = new Set([
  "the", "and", "of", "to", "in", "for", "per", "on", "at", "by", "from", "is", "are", "was", "were", "what", "which", "how", "much", "many",
  "show", "me", "get", "find", "vs", "st", "us", "usa", "uk", "latest", "recent", "last", "current", "data", "statistics", "stats", "figure",
  "figures", "number", "country", "countries", "year", "years",
]);
/** Words that many labels share. They rank entries another word already
 * matched, and alone they match nothing: "fertility rate" is not GDP growth. */
const GENERIC = new Set([
  "rate", "rates", "total", "annual", "capita", "index", "level", "levels", "ratio", "percent", "share", "value", "values",
  // "Euro area" names an economy. Scored as a topic, it put the inflation series first for every question about it.
  "euro", "area", "zone", "eurozone",
]);

/** The words of a query that could name a topic. A bare year never does. */
function topicWords(query: string): string[] {
  const tokens = query.toLowerCase().replace(/[^a-z0-9% ]+/g, " ").split(/\s+/);
  return tokens.filter((t) => t.length > 1 && !FILLER.has(t) && !/^(19|20)\d\d$/.test(t));
}

/** A whole word, or the start of one when four letters or more are given, with
 * a plural ignored: "exports", "taxes", "economies". "to" is inside "total" and
 * "st" inside "stock", which made both match. */
function hasWord(words: string[], token: string): boolean {
  let t = token;
  if (/(x|z|s|ch|sh)es$/.test(token)) t = token.slice(0, -2);
  else if (/[a-z]{3}ies$/.test(token)) t = `${token.slice(0, -3)}y`;
  else if (token.length > 4 && token.endsWith("s")) t = token.slice(0, -1);
  return words.some((w) => w === t || w === token || (t.length >= 4 && w.startsWith(t)));
}

/** Rank indicators by word overlap against a free-text query. */
export function searchIndicatorDefs(query: string, limit = 8): IndicatorMatch[] {
  const q = query.toLowerCase().replace(/[^a-z0-9% ]+/g, " ").trim();
  if (!q) return [];
  const topics = topicWords(q);
  const onlyGeneric = topics.every((t) => GENERIC.has(t));
  // Exports share "goods and services" with imports, and never answer for them.
  const importsOnly = topics.some((t) => t.startsWith("import")) && !topics.some((t) => t.startsWith("export"));
  const results: IndicatorMatch[] = [];
  for (const { def, hay, words } of HAYS) {
    if (importsOnly && def.key === "exports_gdp") continue;
    let score = 0, named = 0;
    if (def.key === q.replace(/\s+/g, "_")) score += 100;
    for (const syn of def.synonyms) if (syn === q) score += 60;
    if (hay.includes(` ${q}`)) score += 25;
    const hit = topics.filter((t) => hasWord(words, t));
    if (score > 0 || onlyGeneric || hit.some((t) => !GENERIC.has(t))) score += 8 * hit.length;
    if (score === 0) continue;
    // Equal scores used to fall to registry order, which put labour force
    // participation first for "population in Jamaica". The entry whose own name
    // stands in the query wins, and a longer name beats a shorter one.
    for (const name of [def.key.replace(/_/g, " "), ...def.synonyms]) {
      if (` ${q} `.includes(` ${name} `)) named = Math.max(named, name.split(" ").length);
    }
    results.push({ def, score: score + named });
  }
  return results.sort((a, b) => b.score - a.score).slice(0, limit);
}

/**
 * What to tell a caller when nothing here answers the search, or undefined.
 * Without it a search for a topic StatCite lacks never said that get_series
 * takes the World Bank's own codes.
 *
 * The rule is the simple one. The note is silent whenever the first result a
 * caller can use is a registry indicator or a central bank table, because each
 * of those is listed only when a word of the query, or the economy it names,
 * matched it. So the note appears only when nothing answers. An earlier rule
 * judged every word of the query, and it called "important", "how" and "Q3"
 * missing topics.
 */
export function uncoveredTopicNote(surface: "rest" | "mcp" | undefined, results: Array<{ type: string; active?: boolean }>): string | undefined {
  const first = results.find((r) => r.active !== false);
  if (first && first.type !== "dbnomics_dataset") return undefined;
  const call = surface === "rest" ? "GET /v1/series?id=worldbank/CODE&country=ISO3" : "get_series(series_id='worldbank/CODE', country='ISO3')";
  return `No curated indicator matched this query${first ? ", so the results listed are datasets to browse" : ""}. ` +
    `If the topic is missing here, any World Bank WDI code works through ${call}. EG.ELC.ACCS.ZS, for example, is access to electricity.`;
}
