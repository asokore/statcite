// Published parameter ranges: static, cited figures transcribed from IMF
// publications for the lab tool published_parameter_ranges. Served only on
// /lab/mcp and /all/mcp. No upstream request is ever made from this file.
//
// Every figure was read from the rendered IMF page (PDF) or the IMF eLibrary
// HTML on 2026-12-12 and re-read by a second reader. value_text is the figure
// as printed, with "about" or "around", fractions such as "½", minus signs and
// ranges kept. Where the IMF eLibrary text read on 2026-12-12
// corrected the first reading notes, the eLibrary reading is used.
// low, high and point restate value_text as numbers only where the text is
// unambiguous. They are never rounded, averaged or widened into a range the
// IMF did not print. Where the two ever disagree, value_text governs.
//
// Do not add an entry without a source opened and read in full. Do not quote
// more than 15 words of any source in one string.

import { ToolError } from "./types.ts";

export const PARAMETER_FAMILIES = ["fiscal_multiplier", "tax_buoyancy", "exchange_rate_pass_through", "interest_growth_differential"] as const;
export type ParameterFamily = (typeof PARAMETER_FAMILIES)[number];

export const PARAMETER_SCOPES = ["general", "advanced", "emerging", "low_income", "caribbean", "eccu", "suriname", "asia", "latin_america", "europe"] as const;
export type ParameterScope = (typeof PARAMETER_SCOPES)[number];

export const PARAMETERS_READ_ON = "2026-12-12";

export interface ParameterSource {
  publisher: "International Monetary Fund";
  series: string;
  number: string | null;
  authors: string[];
  editors?: string[];
  title: string;
  book_title?: string;
  year: number;
  url: string;
  /** Page number printed on the page, as a string. Null where the source has none. */
  printed_page: string | null;
  /** Page of the PDF file, counted from 1. Null for an HTML source. */
  pdf_page: number | null;
  /** Where the figure sits when the source has no page numbers. */
  section: string | null;
  table_or_paragraph: string | null;
  read_on: string;
  basis: "imf_published";
  /** Set where the IMF document restates another study. */
  restates?: { study: string; opened_by_statcite: boolean };
  note?: string;
}

export interface PublishedParameter {
  id: string;
  family: ParameterFamily;
  parameter: string;
  unit: string;
  /** The figure as printed, never reformatted. */
  value_text: string;
  low: number | null;
  high: number | null;
  point: number | null;
  /** True where the source qualifies the figure with "about" or "around". */
  approximate: boolean;
  /** Statistical significance as the source states it. Null where not stated. */
  significant: boolean | null;
  interval?: { kind: string; text: string; low: number; high: number };
  horizon: string | null;
  /** stated: the source states it. believed: inferred from a figure, not stated. not_recorded: not taken from the source. */
  horizon_basis: "stated" | "believed" | "not_recorded";
  scope: ParameterScope[];
  scope_text: string;
  sample: string;
  method: string;
  conditions: string[];
  caveats: string[];
  /** Short verbatim phrases from the source, each 15 words or fewer. */
  quotes?: string[];
  source: ParameterSource;
}

// --- Sources ---

function batini(printedPage: string, pdfPage: number, where: string): ParameterSource {
  return {
    publisher: "International Monetary Fund",
    series: "IMF Technical Notes and Manuals",
    number: "14/04",
    authors: ["Batini", "Eyraud", "Forni", "Weber"],
    title: "Fiscal Multipliers: Size, Determinants, and Use in Macroeconomic Projections",
    year: 2014,
    url: "https://www.imf.org/external/pubs/ft/tnm/2014/tnm1404.pdf",
    printed_page: printedPage,
    pdf_page: pdfPage,
    section: null,
    table_or_paragraph: where,
    read_on: PARAMETERS_READ_ON,
    basis: "imf_published",
    note: "The PDF's metadata gives the number 14/03, an error in the file. The note is 14/04.",
  };
}

function eccu2013(printedPage: string, pdfPage: number, where: string): ParameterSource {
  return {
    publisher: "International Monetary Fund",
    series: "IMF Working Paper",
    number: "WP/13/117",
    authors: ["Gonzalez-Garcia", "Lemus", "Mrkaic"],
    title: "Fiscal Multipliers in the ECCU",
    year: 2013,
    url: "https://www.imf.org/external/pubs/ft/wp/2013/wp13117.pdf",
    printed_page: printedPage,
    pdf_page: pdfPage,
    section: null,
    table_or_paragraph: where,
    read_on: PARAMETERS_READ_ON,
    basis: "imf_published",
  };
}

const NARITA_2014: ParameterSource = {
  publisher: "International Monetary Fund",
  series: "IMF book chapter",
  number: null,
  authors: ["Machiko Narita"],
  editors: ["Yartey", "Turner-Jones"],
  title: "Fiscal Multipliers in the Caribbean",
  book_title: "Caribbean Renewal: Tackling Fiscal and Debt Challenges",
  year: 2014,
  url: "https://www.elibrary.imf.org/display/book/9781484369142/ch08.xml",
  printed_page: null,
  pdf_page: null,
  section: "Chapter 8, read as HTML on the IMF eLibrary, which shows no page numbers",
  table_or_paragraph: null,
  read_on: PARAMETERS_READ_ON,
  basis: "imf_published",
};

function dudineJalles(printedPage: string, pdfPage: number, where: string): ParameterSource {
  return {
    publisher: "International Monetary Fund",
    series: "IMF Working Paper",
    number: "WP/17/4",
    authors: ["Dudine", "Jalles"],
    title: "How Buoyant is the Tax System? New Evidence from a Large Heterogeneous Panel",
    year: 2017,
    url: "https://www.imf.org/-/media/files/publications/wp/wp1704.pdf",
    printed_page: printedPage,
    pdf_page: pdfPage,
    section: null,
    table_or_paragraph: where,
    read_on: PARAMETERS_READ_ON,
    basis: "imf_published",
  };
}

const SURINAME_2019: ParameterSource = {
  publisher: "International Monetary Fund",
  series: "IMF Country Report",
  number: "19/392",
  authors: ["Shibata"],
  title: "Suriname: Selected Issues",
  year: 2019,
  url: "https://www.imf.org/-/media/files/publications/cr/2019/1surea2019002.pdf",
  printed_page: "3",
  pdf_page: 4,
  section: null,
  table_or_paragraph: "Paragraph 6 (p.3, PDF p.4). The unit is in footnote 2 (p.2, PDF p.3).",
  read_on: PARAMETERS_READ_ON,
  basis: "imf_published",
};

const CARRIERE_SWALLOW_2016: ParameterSource = {
  publisher: "International Monetary Fund",
  series: "IMF Working Paper",
  number: "WP/16/240",
  authors: ["Carrière-Swallow", "Gruss", "Magud", "Valencia"],
  title: "Monetary Policy Credibility and Exchange Rate Pass-Through",
  year: 2016,
  url: "https://www.imf.org/external/pubs/ft/wp/2016/wp16240.pdf",
  printed_page: "12",
  pdf_page: 12,
  section: null,
  table_or_paragraph: "Text on page 12, with Figure 3A",
  read_on: PARAMETERS_READ_ON,
  basis: "imf_published",
};

function morenoBadia(printedPage: string, pdfPage: number, where: string): ParameterSource {
  return {
    publisher: "International Monetary Fund",
    series: "IMF Working Paper",
    number: "WP/21/229",
    authors: ["Moreno Badia", "Gamboa Arbelaez", "Xiang"],
    title: "Debt Dynamics in Emerging and Developing Economies: Is R-G a Red Herring?",
    year: 2021,
    url: "https://www.imf.org/-/media/files/publications/wp/2021/english/wpiea2021229-print-pdf.pdf",
    printed_page: printedPage,
    pdf_page: pdfPage,
    section: null,
    table_or_paragraph: where,
    read_on: PARAMETERS_READ_ON,
    basis: "imf_published",
  };
}

// --- Shared conditions and caveats ---

const BATINI_CRITERIA: string[] = [
  "The note scores a country on six criteria (p.11, PDF p.13).",
  "Imports below 30 per cent of domestic demand, as a five-year average.",
  "A labour market rigidity index of 0.8–1, from Botero and others.",
  "Public spending below 0.40 of GDP.",
  "A fixed or quasi-fixed exchange rate regime, by the IMF classification.",
  "Debt below 100 per cent of GDP for advanced economies, and below 40 per cent for emerging market economies.",
  "Effective public financial management and revenue administration.",
  "Score bands (p.12, PDF p.14): 0–3 low, 3 or 4 medium, 4–6 large. Totals of 3 or 4 overlap on purpose, and judgement decides between them. Table 6 labels the top bucket High.",
  "Members of a currency union, such as the ECCU, would in general score 1 on the exchange rate criterion.",
];

const BATINI_CAVEATS: string[] = [
  "The calibration rests on studies of advanced economies (p.14, PDF p.16).",
  "The note says emerging and low-income countries would generally go in the low-multiplier bucket (p.14, PDF p.16).",
  "These are first-year overall multipliers for normal times. The note scales them for the cycle and for monetary conditions, in the entries batini2014_cycle_adjustment and batini2014_monetary_adjustment.",
];

const BATINI_QUOTES = ["would, in general, receive a score of 1", "would generally be placed in the low-multiplier bucket"];

const BATINI_SCALING_METHOD =
  "M = M_NT × (1+Cycle) × (1+Mon), where M_NT is the normal-times multiplier from the score bands. Footnote 22 on p.13 gives an additive variant.";

const ECCU_SAMPLE =
  "Eight ECCU members, quarterly data, 1994:Q1 to 2009:Q4 (p.5, PDF p.6). Quarterly real GDP is interpolated from annual data by the Chow-Lin method.";
const ECCU_DIRECT_METHOD = "Bivariate panel VARs. The paper calls these estimates direct effects.";
const ECCU_FOUR_VARIABLE_METHOD = "Four-variable panel VAR.";
const ECCU_FED_FUNDS_METHOD = "Panel VAR in which the US federal funds rate replaces the central bank's monetary policy rate.";
const ECCU_POINT_CAVEAT = "The paper prints these figures as point estimates. StatCite builds no range from them.";
const ECCU_ONLY_INVESTMENT = "Only the public investment multiplier is significant in these models.";
const ECCU_NO_HORIZON = "The paper gives no horizon for this figure.";
const ECCU_INVESTMENT_SIGNIFICANCE =
  "The paper gives one statement of significance for the public investment figures. StatCite reads it as covering the four-quarter and four-year figures, and states none for the figure on impact.";

const NARITA_SAMPLE =
  "14 countries, quarterly data. The samples are short and uneven. Barbados covers 2003–07, and most countries about 2000–11.";
const NARITA_METHOD = "Panel structural VAR (SVAR) on quarterly data.";
const NARITA_SUMMARY_CAVEAT =
  "The chapter also summarises Gonzalez-Garcia, Lemus and Mrkaic (2013). That summary does not match the figures in their IMF WP/13/117, so StatCite serves the working paper's figures in the eccu2013 entries and does not use the summary.";
const NARITA_TAX_CAVEAT = "The chapter treats the tax multiplier as an upper bound, because it uses the US elasticity of 2.08.";
const NARITA_TAX_SIGN = "The chapter prints the impact figure as −0.51 in its results and as 0.51 in its conclusion, beside 0.62 for the long run. All describe a tax cut raising output, so the sign change is one of presentation.";

const DJ_SAMPLE = "107 countries, 1980–2014. Data for emerging and low-income countries start in the 1990s.";
const DJ_METHOD = "Long run: FMOLS and pooled mean group. Short run: OLS on an error-correction model.";
const DJ_NOT_ONE = "For most countries short-run buoyancy is not significantly different from one.";
const DJ_TABLE3 = "Table 3 leaves out estimates not significantly different from zero, and outliers.";
const DJ_TABLE3_WHERE = "Table 3, Summary Statistics of FMOLS Estimates of Short-Run Buoyancies";

const SUR_METHOD =
  "Monthly VAR, January 1980 to February 2019, 12 lags, year-on-year log differences, using the parallel-market SRD/USD rate.";
const SUR_UNIT = "per cent change in inflation for one per cent depreciation of the exchange rate (footnote 2, p.2, PDF p.3)";
const SUR_QUOTE = "percent change in inflation for one percent depreciation in the exchange rate";
const SUR_CAVEATS = [
  "Pass-through was weaker in the 1980s. Recent windows show it declining, with large standard errors.",
  "The sentence puts around before the six-month figures. StatCite reads around as carrying to the one-year figures in the same sentence.",
];

const CS_SAMPLE = "31 advanced and 31 emerging economies, monthly, January 2000 to December 2015. The sample has no Caribbean economies.";
const CS_METHOD = "Local projections.";
const CS_UNIT = "cumulative response of headline CPI to the nominal effective exchange rate";
const CS_REGION_CAVEAT = "The sentence that gives the regional figures states no horizon. Figure 3A matches 24 months, so the horizon is believed, not stated.";

const MB_SAMPLE =
  "150 economies (92 EM, 58 LIDC), 1971–2018, unbalanced. Coverage reaches 90 per cent of GDP only from the mid-1990s.";
const MB_METHOD = "r−g is defined as (i−γ)/(1+γ), where i is the effective interest bill over average debt.";
const MB_CAVEATS = ["Debt is central government debt in about two-thirds of cases.", "Valuation effects are not captured."];

// --- Entries ---

export const PUBLISHED_PARAMETERS: readonly PublishedParameter[] = [
  // Batini, Eyraud, Forni and Weber (2014): first-year multiplier buckets.
  {
    id: "batini2014_low_bucket",
    family: "fiscal_multiplier",
    parameter: "First-year overall fiscal multiplier, low-multiplier bucket, normal times",
    unit: "multiplier, as the source defines it",
    value_text: "0.1–0.3",
    low: 0.1,
    high: 0.3,
    point: null,
    approximate: false,
    significant: null,
    horizon: "first year",
    horizon_basis: "stated",
    scope: ["general"],
    scope_text: "any country, placed in a bucket by its score on the six criteria",
    sample: "A calibration that rests on studies of advanced economies.",
    method: "A country is scored on six criteria, and the total places it in a bucket.",
    conditions: [...BATINI_CRITERIA],
    caveats: [...BATINI_CAVEATS],
    quotes: [...BATINI_QUOTES],
    source: batini("13", 15, "Table 6"),
  },
  {
    id: "batini2014_medium_bucket",
    family: "fiscal_multiplier",
    parameter: "First-year overall fiscal multiplier, medium-multiplier bucket, normal times",
    unit: "multiplier, as the source defines it",
    value_text: "0.4–0.6",
    low: 0.4,
    high: 0.6,
    point: null,
    approximate: false,
    significant: null,
    horizon: "first year",
    horizon_basis: "stated",
    scope: ["general"],
    scope_text: "any country, placed in a bucket by its score on the six criteria",
    sample: "A calibration that rests on studies of advanced economies.",
    method: "A country is scored on six criteria, and the total places it in a bucket.",
    conditions: [...BATINI_CRITERIA],
    caveats: [...BATINI_CAVEATS],
    quotes: [...BATINI_QUOTES],
    source: batini("13", 15, "Table 6"),
  },
  {
    id: "batini2014_high_bucket",
    family: "fiscal_multiplier",
    parameter: "First-year overall fiscal multiplier, High bucket in Table 6, normal times",
    unit: "multiplier, as the source defines it",
    value_text: "0.7–1.0",
    low: 0.7,
    high: 1.0,
    point: null,
    approximate: false,
    significant: null,
    horizon: "first year",
    horizon_basis: "stated",
    scope: ["general"],
    scope_text: "any country, placed in a bucket by its score on the six criteria",
    sample: "A calibration that rests on studies of advanced economies.",
    method: "A country is scored on six criteria, and the total places it in a bucket.",
    conditions: [...BATINI_CRITERIA],
    caveats: [...BATINI_CAVEATS, "Table 6 labels this bucket High. The score bands on p.12 (PDF p.14) call the same band large."],
    quotes: [...BATINI_QUOTES],
    source: batini("13", 15, "Table 6"),
  },
  // Same note: scaling for the cycle and monetary conditions.
  {
    id: "batini2014_cycle_adjustment",
    family: "fiscal_multiplier",
    parameter: "Business-cycle adjustment factor (Cycle) applied to the normal-times multiplier",
    unit: "adjustment factor, no unit",
    value_text: "−0.4 to +0.6",
    low: -0.4,
    high: 0.6,
    point: null,
    approximate: false,
    significant: null,
    horizon: "first year",
    horizon_basis: "stated",
    scope: ["general"],
    scope_text: "any country",
    sample: "A calibration that rests on studies of advanced economies.",
    method: BATINI_SCALING_METHOD,
    conditions: [],
    caveats: ["The calibration rests on studies of advanced economies (p.14, PDF p.16)."],
    source: batini("14", 16, "Text on page 14, with footnote 22 on page 13"),
  },
  {
    id: "batini2014_monetary_adjustment",
    family: "fiscal_multiplier",
    parameter: "Monetary conditions adjustment factor (Mon) applied to the normal-times multiplier",
    unit: "adjustment factor, no unit",
    value_text: "0 to 0.3",
    low: 0,
    high: 0.3,
    point: null,
    approximate: false,
    significant: null,
    horizon: "first year",
    horizon_basis: "stated",
    scope: ["general"],
    scope_text: "any country",
    sample: "A calibration that rests on studies of advanced economies.",
    method: BATINI_SCALING_METHOD,
    conditions: [],
    caveats: ["The calibration rests on studies of advanced economies (p.14, PDF p.16)."],
    source: batini("14", 16, "Text on page 14, with footnote 22 on page 13"),
  },
  {
    id: "batini2014_scaled_range",
    family: "fiscal_multiplier",
    parameter: "First-year fiscal multiplier after scaling for the cycle and monetary conditions",
    unit: "multiplier, as the source defines it",
    value_text: "about 0 to 2",
    low: 0,
    high: 2,
    point: null,
    approximate: true,
    significant: null,
    horizon: "first year",
    horizon_basis: "stated",
    scope: ["general"],
    scope_text: "any country",
    sample: "A calibration that rests on studies of advanced economies.",
    method: BATINI_SCALING_METHOD,
    conditions: [],
    caveats: ["The calibration rests on studies of advanced economies (p.14, PDF p.16)."],
    quotes: ["may vary from about 0 to 2"],
    source: batini("14", 16, "Text on page 14"),
  },
  // Same note: emerging market short-term multipliers, restating Ilzetzki (2011).
  {
    id: "batini2014_eme_spending",
    family: "fiscal_multiplier",
    parameter: "Short-term government spending multiplier, emerging market economies",
    unit: "multiplier, as the source defines it",
    value_text: "0.1 to 0.3",
    low: 0.1,
    high: 0.3,
    point: null,
    approximate: false,
    significant: null,
    horizon: "short term",
    horizon_basis: "stated",
    scope: ["emerging"],
    scope_text: "emerging market economies",
    sample: "Ilzetzki (2011), as restated in the note.",
    method: "As in Ilzetzki (2011). StatCite has not opened that study.",
    conditions: [],
    caveats: ["The note restates Ilzetzki (2011). StatCite has not opened that study."],
    source: { ...batini("6", 8, "Text on page 6"), restates: { study: "Ilzetzki (2011)", opened_by_statcite: false } },
  },
  {
    id: "batini2014_eme_revenue",
    family: "fiscal_multiplier",
    parameter: "Short-term revenue multiplier, emerging market economies",
    unit: "multiplier, as the source defines it",
    value_text: "0.2 to 0.4",
    low: 0.2,
    high: 0.4,
    point: null,
    approximate: false,
    significant: null,
    horizon: "short term",
    horizon_basis: "stated",
    scope: ["emerging"],
    scope_text: "emerging market economies",
    sample: "Ilzetzki (2011), as restated in the note.",
    method: "As in Ilzetzki (2011). StatCite has not opened that study.",
    conditions: [],
    caveats: ["The note restates Ilzetzki (2011). StatCite has not opened that study."],
    source: { ...batini("6", 8, "Text on page 6"), restates: { study: "Ilzetzki (2011)", opened_by_statcite: false } },
  },
  // Gonzalez-Garcia, Lemus and Mrkaic (2013): ECCU direct effects.
  {
    id: "eccu2013_consumption_impact",
    family: "fiscal_multiplier",
    parameter: "Government consumption multiplier, direct effect, on impact",
    unit: "multiplier, as the source defines it",
    value_text: "0.20",
    low: null,
    high: null,
    point: 0.2,
    approximate: false,
    significant: false,
    interval: { kind: "95 per cent confidence interval", text: "−0.13 to 0.54", low: -0.13, high: 0.54 },
    horizon: "on impact",
    horizon_basis: "stated",
    scope: ["caribbean", "eccu"],
    scope_text: "ECCU members",
    sample: ECCU_SAMPLE,
    method: ECCU_DIRECT_METHOD,
    conditions: [],
    caveats: ["Not significant."],
    source: eccu2013("11", 12, "Text on page 11"),
  },
  {
    id: "eccu2013_consumption_one_year",
    family: "fiscal_multiplier",
    parameter: "Government consumption multiplier, direct effect, after one year",
    unit: "multiplier, as the source defines it",
    value_text: "about 0.42",
    low: null,
    high: null,
    point: 0.42,
    approximate: true,
    significant: false,
    horizon: "after one year",
    horizon_basis: "stated",
    scope: ["caribbean", "eccu"],
    scope_text: "ECCU members",
    sample: ECCU_SAMPLE,
    method: ECCU_DIRECT_METHOD,
    conditions: [],
    caveats: ["Still not significant after one year."],
    source: eccu2013("11", 12, "Text on page 11"),
  },
  {
    id: "eccu2013_investment_impact",
    family: "fiscal_multiplier",
    parameter: "Public investment multiplier, direct effect, on impact",
    unit: "multiplier, as the source defines it",
    value_text: "0.12",
    low: null,
    high: null,
    point: 0.12,
    approximate: false,
    significant: null,
    horizon: "on impact",
    horizon_basis: "stated",
    scope: ["caribbean", "eccu"],
    scope_text: "ECCU members",
    sample: ECCU_SAMPLE,
    method: ECCU_DIRECT_METHOD,
    conditions: [],
    caveats: [ECCU_INVESTMENT_SIGNIFICANCE],
    source: eccu2013("11", 12, "Text on page 11"),
  },
  {
    id: "eccu2013_investment_four_quarters",
    family: "fiscal_multiplier",
    parameter: "Public investment multiplier, direct effect, after four quarters",
    unit: "multiplier, as the source defines it",
    value_text: "0.37",
    low: null,
    high: null,
    point: 0.37,
    approximate: false,
    significant: true,
    horizon: "after four quarters",
    horizon_basis: "stated",
    scope: ["caribbean", "eccu"],
    scope_text: "ECCU members",
    sample: ECCU_SAMPLE,
    method: ECCU_DIRECT_METHOD,
    conditions: [],
    caveats: [ECCU_INVESTMENT_SIGNIFICANCE],
    source: eccu2013("11", 12, "Text on page 11"),
  },
  {
    id: "eccu2013_investment_four_years",
    family: "fiscal_multiplier",
    parameter: "Public investment multiplier, direct effect, after four years",
    unit: "multiplier, as the source defines it",
    value_text: "about 0.44",
    low: null,
    high: null,
    point: 0.44,
    approximate: true,
    significant: true,
    horizon: "after four years",
    horizon_basis: "stated",
    scope: ["caribbean", "eccu"],
    scope_text: "ECCU members",
    sample: ECCU_SAMPLE,
    method: ECCU_DIRECT_METHOD,
    conditions: [],
    caveats: [ECCU_INVESTMENT_SIGNIFICANCE],
    source: eccu2013("11", 12, "Text on page 11"),
  },
  {
    id: "eccu2013_taxes_impact",
    family: "fiscal_multiplier",
    parameter: "Tax multiplier, direct effect, on impact",
    unit: "multiplier, as the source defines it",
    value_text: "about −0.5",
    low: null,
    high: null,
    point: -0.5,
    approximate: true,
    significant: true,
    horizon: "on impact",
    horizon_basis: "stated",
    scope: ["caribbean", "eccu"],
    scope_text: "ECCU members",
    sample: ECCU_SAMPLE,
    method: ECCU_DIRECT_METHOD,
    conditions: [],
    caveats: ["Significant on impact only. The multiplier turns positive afterwards and is not significant."],
    source: eccu2013("11", 12, "Text on page 11"),
  },
  // Same paper: the public investment multiplier in the multivariate models,
  // point estimates only.
  {
    id: "eccu2013_investment_model_baseline",
    family: "fiscal_multiplier",
    parameter: "Long-run public investment multiplier, baseline model",
    unit: "multiplier, as the source defines it",
    value_text: "0.62",
    low: null,
    high: null,
    point: 0.62,
    approximate: false,
    significant: true,
    horizon: "long run",
    horizon_basis: "stated",
    scope: ["caribbean", "eccu"],
    scope_text: "ECCU members",
    sample: ECCU_SAMPLE,
    method: ECCU_FOUR_VARIABLE_METHOD,
    conditions: [],
    caveats: [
      ECCU_ONLY_INVESTMENT,
      ECCU_POINT_CAVEAT,
      "The text calls this the long-run multiplier. Figure 2 shows the responses over 24 quarters, so StatCite believes the long run here means 24 quarters. The text does not say so.",
    ],
    source: eccu2013("13", 14, "Text on page 13"),
  },
  {
    id: "eccu2013_investment_model_taxes_first",
    family: "fiscal_multiplier",
    parameter: "Long-run public investment multiplier, robustness check with taxes ordered first",
    unit: "multiplier, as the source defines it",
    value_text: "0.63",
    low: null,
    high: null,
    point: 0.63,
    approximate: false,
    significant: true,
    horizon: "long run",
    horizon_basis: "stated",
    scope: ["caribbean", "eccu"],
    scope_text: "ECCU members",
    sample: ECCU_SAMPLE,
    method: ECCU_FOUR_VARIABLE_METHOD,
    conditions: [],
    caveats: [ECCU_ONLY_INVESTMENT, ECCU_POINT_CAVEAT],
    source: eccu2013("15", 16, "Robustness checks, page 15"),
  },
  {
    id: "eccu2013_investment_model_consumption_first",
    family: "fiscal_multiplier",
    parameter: "Public investment multiplier, robustness check with consumption ordered first",
    unit: "multiplier, as the source defines it",
    value_text: "0.59",
    low: null,
    high: null,
    point: 0.59,
    approximate: false,
    significant: true,
    horizon: null,
    horizon_basis: "not_recorded",
    scope: ["caribbean", "eccu"],
    scope_text: "ECCU members",
    sample: ECCU_SAMPLE,
    method: ECCU_FOUR_VARIABLE_METHOD,
    conditions: [],
    caveats: [ECCU_ONLY_INVESTMENT, ECCU_POINT_CAVEAT, ECCU_NO_HORIZON],
    source: eccu2013("15", 16, "Robustness checks, page 15"),
  },
  {
    id: "eccu2013_investment_model_fed_funds",
    family: "fiscal_multiplier",
    parameter: "Long-run public investment multiplier, robustness check with the US federal funds rate",
    unit: "multiplier, as the source defines it",
    value_text: "0.54",
    low: null,
    high: null,
    point: 0.54,
    approximate: false,
    significant: true,
    horizon: "long run",
    horizon_basis: "stated",
    scope: ["caribbean", "eccu"],
    scope_text: "ECCU members",
    sample: ECCU_SAMPLE,
    method: ECCU_FED_FUNDS_METHOD,
    conditions: [],
    caveats: [ECCU_ONLY_INVESTMENT, ECCU_POINT_CAVEAT],
    source: eccu2013("15", 16, "Robustness checks, page 15"),
  },
  {
    id: "eccu2013_investment_model_conclusion",
    family: "fiscal_multiplier",
    parameter: "Public investment multiplier, as given in the conclusion",
    unit: "multiplier, as the source defines it",
    value_text: "0.60",
    low: null,
    high: null,
    point: 0.6,
    approximate: false,
    significant: true,
    horizon: null,
    horizon_basis: "not_recorded",
    scope: ["caribbean", "eccu"],
    scope_text: "ECCU members",
    sample: ECCU_SAMPLE,
    method: ECCU_FOUR_VARIABLE_METHOD,
    conditions: [],
    caveats: [ECCU_ONLY_INVESTMENT, ECCU_POINT_CAVEAT, ECCU_NO_HORIZON],
    source: eccu2013("15", 16, "Conclusion, page 15"),
  },
  // Narita (2014): Caribbean multipliers.
  {
    id: "narita2014_spending_impact",
    family: "fiscal_multiplier",
    parameter: "Government spending multiplier, on impact",
    unit: "multiplier, as the source defines it",
    value_text: "0.13",
    low: null,
    high: null,
    point: 0.13,
    approximate: false,
    significant: null,
    horizon: "on impact",
    horizon_basis: "stated",
    scope: ["caribbean"],
    scope_text: "the chapter's 14 Caribbean countries",
    sample: NARITA_SAMPLE,
    method: NARITA_METHOD,
    conditions: [],
    caveats: ["The chapter puts imports leakage at 0.83 in the long run, for the seven countries with quarterly import data.", NARITA_SUMMARY_CAVEAT],
    source: NARITA_2014,
  },
  {
    id: "narita2014_spending_peak",
    family: "fiscal_multiplier",
    parameter: "Government spending multiplier, peak",
    unit: "multiplier, as the source defines it",
    value_text: "0.6",
    low: null,
    high: null,
    point: 0.6,
    approximate: false,
    significant: null,
    horizon: "peak, in the seventh quarter",
    horizon_basis: "stated",
    scope: ["caribbean"],
    scope_text: "the chapter's 14 Caribbean countries",
    sample: NARITA_SAMPLE,
    method: NARITA_METHOD,
    conditions: [],
    caveats: ["The chapter puts imports leakage at 0.83 in the long run, for the seven countries with quarterly import data.", NARITA_SUMMARY_CAVEAT],
    source: NARITA_2014,
  },
  {
    id: "narita2014_spending_24q",
    family: "fiscal_multiplier",
    parameter: "Government spending multiplier after 24 quarters",
    unit: "multiplier, as the source defines it",
    value_text: "0.53",
    low: null,
    high: null,
    point: 0.53,
    approximate: false,
    significant: null,
    horizon: "after 24 quarters",
    horizon_basis: "stated",
    scope: ["caribbean"],
    scope_text: "the chapter's 14 Caribbean countries",
    sample: NARITA_SAMPLE,
    method: NARITA_METHOD,
    conditions: [],
    caveats: ["The chapter puts imports leakage at 0.83 in the long run, for the seven countries with quarterly import data.", NARITA_SUMMARY_CAVEAT],
    source: NARITA_2014,
  },
  {
    id: "narita2014_tax_impact",
    family: "fiscal_multiplier",
    parameter: "Tax multiplier, on impact",
    unit: "multiplier, as the source defines it",
    value_text: "−0.51",
    low: null,
    high: null,
    point: -0.51,
    approximate: false,
    significant: true,
    horizon: "on impact",
    horizon_basis: "stated",
    scope: ["caribbean"],
    scope_text: "the chapter's 14 Caribbean countries",
    sample: NARITA_SAMPLE,
    method: NARITA_METHOD,
    conditions: [],
    caveats: [NARITA_TAX_CAVEAT, NARITA_TAX_SIGN, NARITA_SUMMARY_CAVEAT],
    source: NARITA_2014,
  },
  {
    id: "narita2014_tax_long_run",
    family: "fiscal_multiplier",
    parameter: "Tax multiplier, long run",
    unit: "multiplier, as the source defines it",
    value_text: "0.62",
    low: null,
    high: null,
    point: 0.62,
    approximate: false,
    significant: false,
    horizon: "long run, after 24 quarters",
    horizon_basis: "stated",
    scope: ["caribbean"],
    scope_text: "the chapter's 14 Caribbean countries",
    sample: NARITA_SAMPLE,
    method: NARITA_METHOD,
    conditions: [],
    caveats: [NARITA_TAX_CAVEAT, NARITA_TAX_SIGN, NARITA_SUMMARY_CAVEAT],
    source: NARITA_2014,
  },
  {
    id: "narita2014_low_debt",
    family: "fiscal_multiplier",
    parameter: "Cumulative government spending multiplier where average central government debt is below 65 per cent",
    unit: "multiplier, as the source defines it",
    value_text: "0.77",
    low: null,
    high: null,
    point: 0.77,
    approximate: false,
    significant: true,
    horizon: "long run",
    horizon_basis: "stated",
    scope: ["caribbean"],
    scope_text: "Caribbean countries whose average central government debt over their own sample is below 65 per cent",
    sample: NARITA_SAMPLE,
    method: NARITA_METHOD,
    conditions: ["Average central government debt over the country's own sample is below 65 per cent."],
    caveats: [
      "Above that threshold the multiplier is essentially zero after two years.",
      "0.77 is the value the cumulative spending multiplier converges to. The chapter's text gives no quarter for it.",
      NARITA_SUMMARY_CAVEAT,
    ],
    source: NARITA_2014,
  },
  // Dudine and Jalles (2017): tax buoyancy.
  {
    id: "dudine_jalles2017_short_run_range",
    family: "tax_buoyancy",
    parameter: "Short-run tax buoyancy",
    unit: "buoyancy, as the source defines it",
    value_text: "between 0.96 and 1.2",
    low: 0.96,
    high: 1.2,
    point: null,
    approximate: false,
    significant: null,
    horizon: "short run",
    horizon_basis: "stated",
    scope: ["general"],
    scope_text: "the paper's panel of 107 countries",
    sample: DJ_SAMPLE,
    method: DJ_METHOD,
    conditions: [],
    caveats: [DJ_NOT_ONE],
    quotes: ["between 0.96 and 1.2"],
    source: dudineJalles("10", 11, "Text on page 10, citing Table 3"),
  },
  {
    id: "dudine_jalles2017_long_run_advanced",
    family: "tax_buoyancy",
    parameter: "Long-run buoyancy of total revenue, advanced economies",
    unit: "buoyancy, as the source defines it",
    value_text: "1.06",
    low: null,
    high: null,
    point: 1.06,
    approximate: false,
    significant: null,
    horizon: "long run",
    horizon_basis: "stated",
    scope: ["advanced"],
    scope_text: "advanced economies",
    sample: DJ_SAMPLE,
    method: DJ_METHOD,
    conditions: [],
    caveats: [],
    source: dudineJalles("10", 11, "Text on page 10"),
  },
  {
    id: "dudine_jalles2017_long_run_emerging_low_income",
    family: "tax_buoyancy",
    parameter: "Long-run buoyancy of total revenue, emerging and low-income countries",
    unit: "buoyancy, as the source defines it",
    value_text: "1.15",
    low: null,
    high: null,
    point: 1.15,
    approximate: false,
    significant: null,
    horizon: "long run",
    horizon_basis: "stated",
    scope: ["emerging", "low_income"],
    scope_text: "emerging and low-income countries, as one group",
    sample: DJ_SAMPLE,
    method: DJ_METHOD,
    conditions: [],
    caveats: [],
    source: dudineJalles("10", 11, "Text on page 10"),
  },
  {
    id: "dudine_jalles2017_table3_advanced",
    family: "tax_buoyancy",
    parameter: "Mean short-run buoyancy of total tax revenue, advanced economies (Table 3)",
    unit: "buoyancy, as the source defines it",
    value_text: "1.06",
    low: null,
    high: null,
    point: 1.06,
    approximate: false,
    significant: null,
    horizon: "short run",
    horizon_basis: "stated",
    scope: ["advanced"],
    scope_text: "advanced economies",
    sample: DJ_SAMPLE,
    method: DJ_METHOD,
    conditions: [],
    caveats: [DJ_TABLE3],
    source: dudineJalles("12", 13, DJ_TABLE3_WHERE),
  },
  {
    id: "dudine_jalles2017_table3_emerging",
    family: "tax_buoyancy",
    parameter: "Mean short-run buoyancy of total tax revenue, emerging economies (Table 3)",
    unit: "buoyancy, as the source defines it",
    value_text: "1.21",
    low: null,
    high: null,
    point: 1.21,
    approximate: false,
    significant: null,
    horizon: "short run",
    horizon_basis: "stated",
    scope: ["emerging"],
    scope_text: "emerging economies",
    sample: DJ_SAMPLE,
    method: DJ_METHOD,
    conditions: [],
    caveats: [DJ_TABLE3],
    source: dudineJalles("12", 13, DJ_TABLE3_WHERE),
  },
  {
    id: "dudine_jalles2017_table3_low_income",
    family: "tax_buoyancy",
    parameter: "Mean short-run buoyancy of total tax revenue, low-income countries (Table 3)",
    unit: "buoyancy, as the source defines it",
    value_text: "0.96",
    low: null,
    high: null,
    point: 0.96,
    approximate: false,
    significant: null,
    horizon: "short run",
    horizon_basis: "stated",
    scope: ["low_income"],
    scope_text: "low-income countries",
    sample: DJ_SAMPLE,
    method: DJ_METHOD,
    conditions: [],
    caveats: [DJ_TABLE3],
    source: dudineJalles("12", 13, DJ_TABLE3_WHERE),
  },
  // Suriname Selected Issues (2019): exchange rate pass-through.
  {
    id: "suriname2019_six_months_1980_2019",
    family: "exchange_rate_pass_through",
    parameter: "Cumulative exchange rate pass-through to inflation over six months, 1980–2019",
    unit: SUR_UNIT,
    value_text: "around 0.4",
    low: null,
    high: null,
    point: 0.4,
    approximate: true,
    significant: null,
    horizon: "six months",
    horizon_basis: "stated",
    scope: ["caribbean", "suriname"],
    scope_text: "Suriname",
    sample: "Suriname, monthly, 1980–2019.",
    method: SUR_METHOD,
    conditions: [],
    caveats: [...SUR_CAVEATS],
    quotes: [SUR_QUOTE],
    source: SURINAME_2019,
  },
  {
    id: "suriname2019_one_year_1980_2019",
    family: "exchange_rate_pass_through",
    parameter: "Cumulative exchange rate pass-through to inflation over one year, 1980–2019",
    unit: SUR_UNIT,
    value_text: "0.6",
    low: null,
    high: null,
    point: 0.6,
    approximate: true,
    significant: null,
    horizon: "one year",
    horizon_basis: "stated",
    scope: ["caribbean", "suriname"],
    scope_text: "Suriname",
    sample: "Suriname, monthly, 1980–2019.",
    method: SUR_METHOD,
    conditions: [],
    caveats: [...SUR_CAVEATS],
    quotes: [SUR_QUOTE],
    source: SURINAME_2019,
  },
  {
    id: "suriname2019_six_months_2000_2019",
    family: "exchange_rate_pass_through",
    parameter: "Cumulative exchange rate pass-through to inflation over six months, 2000–19",
    unit: SUR_UNIT,
    value_text: "around 0.6",
    low: null,
    high: null,
    point: 0.6,
    approximate: true,
    significant: null,
    horizon: "six months",
    horizon_basis: "stated",
    scope: ["caribbean", "suriname"],
    scope_text: "Suriname",
    sample: "Suriname, monthly, 2000–19.",
    method: SUR_METHOD,
    conditions: [],
    caveats: [...SUR_CAVEATS],
    quotes: [SUR_QUOTE],
    source: SURINAME_2019,
  },
  {
    id: "suriname2019_one_year_2000_2019",
    family: "exchange_rate_pass_through",
    parameter: "Cumulative exchange rate pass-through to inflation over one year, 2000–19",
    unit: SUR_UNIT,
    value_text: "0.7",
    low: null,
    high: null,
    point: 0.7,
    approximate: true,
    significant: null,
    horizon: "one year",
    horizon_basis: "stated",
    scope: ["caribbean", "suriname"],
    scope_text: "Suriname",
    sample: "Suriname, monthly, 2000–19.",
    method: SUR_METHOD,
    conditions: [],
    caveats: [...SUR_CAVEATS],
    quotes: [SUR_QUOTE],
    source: SURINAME_2019,
  },
  // Carrière-Swallow, Gruss, Magud and Valencia (2016): pass-through by group.
  {
    id: "carriere_swallow2016_advanced",
    family: "exchange_rate_pass_through",
    parameter: "Two-year cumulative pass-through to headline CPI, advanced economies",
    unit: CS_UNIT,
    value_text: "0.13",
    low: null,
    high: null,
    point: 0.13,
    approximate: false,
    significant: null,
    horizon: "two years, cumulative",
    horizon_basis: "stated",
    scope: ["advanced"],
    scope_text: "advanced economies in the paper's sample",
    sample: CS_SAMPLE,
    method: CS_METHOD,
    conditions: [],
    caveats: [],
    source: CARRIERE_SWALLOW_2016,
  },
  {
    id: "carriere_swallow2016_emerging",
    family: "exchange_rate_pass_through",
    parameter: "Two-year cumulative pass-through to headline CPI, emerging economies",
    unit: CS_UNIT,
    value_text: "0.39",
    low: null,
    high: null,
    point: 0.39,
    approximate: false,
    significant: null,
    horizon: "two years, cumulative",
    horizon_basis: "stated",
    scope: ["emerging"],
    scope_text: "emerging economies in the paper's sample",
    sample: CS_SAMPLE,
    method: CS_METHOD,
    conditions: [],
    caveats: [],
    source: CARRIERE_SWALLOW_2016,
  },
  {
    id: "carriere_swallow2016_asia",
    family: "exchange_rate_pass_through",
    parameter: "Cumulative pass-through to headline CPI, emerging Asia",
    unit: CS_UNIT,
    value_text: "0.2",
    low: null,
    high: null,
    point: 0.2,
    approximate: false,
    significant: null,
    horizon: "24 months",
    horizon_basis: "believed",
    scope: ["emerging", "asia"],
    scope_text: "emerging Asia, among the emerging markets in the paper's sample",
    sample: CS_SAMPLE,
    method: CS_METHOD,
    conditions: [],
    caveats: [CS_REGION_CAVEAT],
    source: CARRIERE_SWALLOW_2016,
  },
  {
    id: "carriere_swallow2016_latin_america",
    family: "exchange_rate_pass_through",
    parameter: "Cumulative pass-through to headline CPI, emerging Latin America",
    unit: CS_UNIT,
    value_text: "0.28",
    low: null,
    high: null,
    point: 0.28,
    approximate: false,
    significant: null,
    horizon: "24 months",
    horizon_basis: "believed",
    scope: ["emerging", "latin_america"],
    scope_text: "emerging Latin America, among the emerging markets in the paper's sample",
    sample: CS_SAMPLE,
    method: CS_METHOD,
    conditions: [],
    caveats: [CS_REGION_CAVEAT],
    source: CARRIERE_SWALLOW_2016,
  },
  {
    id: "carriere_swallow2016_europe",
    family: "exchange_rate_pass_through",
    parameter: "Cumulative pass-through to headline CPI, emerging Europe",
    unit: CS_UNIT,
    value_text: "0.5",
    low: null,
    high: null,
    point: 0.5,
    approximate: false,
    significant: null,
    horizon: "24 months",
    horizon_basis: "believed",
    scope: ["emerging", "europe"],
    scope_text: "emerging Europe, among the emerging markets in the paper's sample",
    sample: CS_SAMPLE,
    method: CS_METHOD,
    conditions: [],
    caveats: [CS_REGION_CAVEAT],
    source: CARRIERE_SWALLOW_2016,
  },
  // Moreno Badia, Gamboa Arbelaez and Xiang (2021): the interest-growth differential.
  {
    id: "moreno_badia2021_average_em",
    family: "interest_growth_differential",
    parameter: "Interest-growth differential (r−g), full-sample average, emerging markets",
    unit: "per cent",
    value_text: "−8½",
    low: null,
    high: null,
    point: -8.5,
    approximate: false,
    significant: null,
    horizon: "full-sample average",
    horizon_basis: "stated",
    scope: ["emerging"],
    scope_text: "emerging markets (EMs)",
    sample: MB_SAMPLE,
    method: MB_METHOD,
    conditions: [],
    caveats: [...MB_CAVEATS],
    source: morenoBadia("10", 10, "Text on page 10"),
  },
  {
    id: "moreno_badia2021_average_lidc",
    family: "interest_growth_differential",
    parameter: "Interest-growth differential (r−g), full-sample average, low-income developing countries",
    unit: "per cent",
    value_text: "−9½",
    low: null,
    high: null,
    point: -9.5,
    approximate: false,
    significant: null,
    horizon: "full-sample average",
    horizon_basis: "stated",
    scope: ["low_income"],
    scope_text: "low-income developing countries (LIDCs)",
    sample: MB_SAMPLE,
    method: MB_METHOD,
    conditions: [],
    caveats: [...MB_CAVEATS],
    source: morenoBadia("10", 10, "Text on page 10"),
  },
  {
    id: "moreno_badia2021_iqr_pre_gfc",
    family: "interest_growth_differential",
    parameter: "Interquartile range of r−g across the sample, before the global financial crisis",
    unit: "percentage points",
    value_text: "about 11",
    low: null,
    high: null,
    point: 11,
    approximate: true,
    significant: null,
    horizon: "before the global financial crisis",
    horizon_basis: "stated",
    scope: ["emerging", "low_income"],
    scope_text: "emerging markets and low-income developing countries, as one sample",
    sample: MB_SAMPLE,
    method: MB_METHOD,
    conditions: [],
    caveats: [...MB_CAVEATS, "The figure measures a spread. StatCite gives it no low or high bound."],
    source: morenoBadia("11", 11, "Text on page 11"),
  },
  {
    id: "moreno_badia2021_iqr_post_gfc",
    family: "interest_growth_differential",
    parameter: "Interquartile range of r−g across the sample, after the global financial crisis",
    unit: "percentage points",
    value_text: "about 6½",
    low: null,
    high: null,
    point: 6.5,
    approximate: true,
    significant: null,
    horizon: "after the global financial crisis",
    horizon_basis: "stated",
    scope: ["emerging", "low_income"],
    scope_text: "emerging markets and low-income developing countries, as one sample",
    sample: MB_SAMPLE,
    method: MB_METHOD,
    conditions: [],
    caveats: [...MB_CAVEATS, "The figure measures a spread. StatCite gives it no low or high bound."],
    source: morenoBadia("11", 11, "Text on page 11"),
  },
  {
    id: "moreno_badia2021_persistence",
    family: "interest_growth_differential",
    parameter: "Persistence of r−g, AR(1) coefficient, on average",
    unit: "AR(1) coefficient",
    value_text: "0.3 to 0.4",
    low: 0.3,
    high: 0.4,
    point: null,
    approximate: false,
    significant: null,
    horizon: "on average",
    horizon_basis: "stated",
    scope: ["emerging", "low_income"],
    scope_text: "emerging markets and low-income developing countries, as one sample",
    sample: MB_SAMPLE,
    method: MB_METHOD,
    conditions: [],
    caveats: [...MB_CAVEATS],
    source: morenoBadia("12", 12, "Text on page 12"),
  },
  {
    id: "moreno_badia2021_within_country_sd",
    family: "interest_growth_differential",
    parameter: "Within-country standard deviation of r−g",
    unit: "percentage points",
    value_text: "about 10",
    low: null,
    high: null,
    point: 10,
    approximate: true,
    significant: null,
    horizon: null,
    horizon_basis: "not_recorded",
    scope: ["emerging", "low_income"],
    scope_text: "emerging markets and low-income developing countries, as one sample",
    sample: MB_SAMPLE,
    method: MB_METHOD,
    conditions: [],
    caveats: [...MB_CAVEATS],
    source: morenoBadia("12", 12, "Text on page 12"),
  },
];

export const PUBLISHED_PARAMETER_IDS: readonly string[] = PUBLISHED_PARAMETERS.map((p) => p.id);

export const PUBLISHED_PARAMETER_NOTES: readonly string[] = [
  "These are estimates and ranges published by the IMF, each with the conditions and caveats its source states. The tool chooses none of them for you.",
  "Entries from different studies use different samples, methods, horizons and definitions. Read their conditions before comparing them.",
  "value_text is the figure as printed. low, high and point restate it as numbers only where the text is unambiguous. Where the two differ in form, value_text governs.",
  "approximate is true where the source qualifies the figure with about or around. For the two Suriname one-year figures this is StatCite's reading, which their caveat states. A point estimate is never widened into a range, and no range is built from separate point estimates.",
  "Static data transcribed from the IMF documents and read on 2026-12-12. The tool makes no upstream request.",
  "This tool takes no country, so the lab's country coverage applies to the other lab tools only.",
];

function deepCopy(p: PublishedParameter): PublishedParameter {
  return JSON.parse(JSON.stringify(p)) as PublishedParameter;
}

export function publishedParameterRanges(family?: string, scope?: string, id?: string): {
  count: number;
  filters: { family: string | null; scope: string | null; id: string | null };
  entries: PublishedParameter[];
  notes: string[];
} {
  if (family && !(PARAMETER_FAMILIES as readonly string[]).includes(family)) {
    throw new ToolError(
      `Unknown family '${family.slice(0, 64)}'. Accepted: ${PARAMETER_FAMILIES.join(", ")}.`,
      { family: family.slice(0, 64), accepted: [...PARAMETER_FAMILIES] },
      "invalid_parameter",
    );
  }
  if (scope && !(PARAMETER_SCOPES as readonly string[]).includes(scope)) {
    throw new ToolError(
      `Unknown scope '${scope.slice(0, 64)}'. Accepted: ${PARAMETER_SCOPES.join(", ")}.`,
      { scope: scope.slice(0, 64), accepted: [...PARAMETER_SCOPES] },
      "invalid_parameter",
    );
  }
  if (id && !PUBLISHED_PARAMETER_IDS.includes(id)) {
    throw new ToolError(
      `Unknown id '${id.slice(0, 64)}'. Call published_parameter_ranges without 'id' to list every entry and its id.`,
      { id: id.slice(0, 64), accepted: [...PUBLISHED_PARAMETER_IDS] },
      "invalid_parameter",
    );
  }
  const entries = PUBLISHED_PARAMETERS.filter(
    (p) => (!family || p.family === family) && (!scope || (p.scope as string[]).includes(scope)) && (!id || p.id === id),
  ).map(deepCopy);
  const notes = [...PUBLISHED_PARAMETER_NOTES];
  if (entries.length === 0 && id) {
    const p = PUBLISHED_PARAMETERS.find((x) => x.id === id)!;
    notes.unshift(
      `Entry '${id}' exists but does not match the filters given. Its family is ${p.family} and its scope is ${p.scope.join(", ")}. Call again with the id alone to read it.`,
    );
  } else if (entries.length === 0) {
    const scopes =[...new Set(PUBLISHED_PARAMETERS.filter((p) => !family || p.family === family).flatMap((p) => p.scope))];
    notes.unshift(`No entry matches these filters. Scopes with entries${family ? ` for family '${family}'` : ""}: ${scopes.join(", ")}.`);
  }
  return { count: entries.length, filters: { family: family || null, scope: scope || null, id: id || null }, entries, notes };
}
