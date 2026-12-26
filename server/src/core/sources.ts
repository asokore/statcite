// Static source metadata for the list_sources tool and /v1/sources.
//
// LICENCE LEDGER (GROWTH-PLAN Phase 1): every source carries an explicit
// licence verdict, the basis for it, and the date it was last verified against
// the source's own terms page. REFUSED sources are listed too — declining a
// source for licensing reasons is product information, not an internal detail,
// and it pre-answers the diligence questions grant/DPG reviewers ask. House
// rule this file encodes: a source enters the registry ONLY after its ledger
// entry exists with a "served" verdict.

import { IMF_LICENSE } from "./citations.ts";

/**
 * served      — StatCite serves this source's data under the stated licence.
 * flow_through— aggregator; the underlying provider's licence governs each series.
 * refused     — evaluated and deliberately NOT served; license_note says why.
 */
export type LicenseVerdict = "served" | "flow_through" | "refused";

export const SOURCES = [
  {
    id: "worldbank",
    name: "World Bank, World Development Indicators",
    coverage: "~1,400 annual indicators, 200+ economies, many from 1960",
    access: "No key. Queried live from api.worldbank.org v2",
    license: "CC BY 4.0",
    license_verdict: "served" as LicenseVerdict,
    license_note:
      "Summary Terms of Use license datasets under CC BY 4.0: free to copy, distribute, adapt and build upon, including commercially, with attribution.",
    license_verified_on: "2026-08-07",
    attribution_required: "The World Bank: World Development Indicators: <series name>",
    url: "https://data.worldbank.org",
    terms_url: "https://data.worldbank.org/summary-terms-of-use",
  },
  {
    id: "imf_weo",
    name: "IMF, World Economic Outlook & Fiscal Monitor (via the IMF DataMapper API, with DBnomics as fallback)",
    coverage:
      "Growth, fiscal and external indicators for 190+ economies, including estimates and projections, in twice-yearly vintages (April and October, plus interim Updates). The primary path is the IMF's own DataMapper API, which serves the current edition and passes its edition label through verbatim. If that path is unavailable, StatCite falls back to the newest edition DBnomics has ingested, which can lag the IMF's release calendar. Every response cites the resolved vintage, and a fallback that crosses editions is disclosed (verify_stat demotes such cases to cannot_verify rather than judging a claim against a superseded vintage). The actual/projection boundary is a heuristic derived from each response's own data horizon, not a per-country authoritative cutoff",
    access: "No key. Queried live from www.imf.org/external/datamapper (primary) and api.db.nomics.world v22 (fallback)",
    license: IMF_LICENSE,
    license_verdict: "served" as LicenseVerdict,
    license_note:
      "The Data section of the IMF's Copyright and Usage terms (effective 2024-10-11, read 2026-11-28) permits downloading, copying, derivative works, publishing and distribution of IMF Data with attribution. It ends: \"For any potential commercial reuse of IMF Data, please email copyright@imf.org to request permission.\" So reuse with attribution is permitted, and commercial reuse needs the IMF's permission. The general terms still apply alongside it, and they prohibit bulk downloading by automated technology without explicit permission. StatCite fetches only the series each request names. Named datasets include the WEO database, IFS, BOP, DOT, GFS, Primary Commodity Prices and data on the iData Portal. StatCite must attribute data in the IMF's format (database and link). It must never alter data in ways affecting accuracy, and must declare any material transformation. It must communicate these terms downstream to its own users, which it does through this ledger, /v1/sources and the licence field on every citation. Where data is sold as a standalone product, the seller must tell purchasers the data is free from the IMF, which the Apify actor listing does. Corrected 2026-11-28: the note of 2026-08-10 read the Data terms as permitting commercial reuse, which they do not without the IMF's permission.",
    license_verified_on: "2026-11-28",
    attribution_required: "Source: International Monetary Fund, <database name>, <link to the dataset>",
    url: "https://www.imf.org/en/Publications/WEO",
    terms_url: "https://www.imf.org/en/About/copyright-and-terms",
  },
  {
    id: "imf_sdmx_vintage",
    name: "IMF, dated World Economic Outlook vintages (api.imf.org, SDMX 3.0)",
    coverage:
      "Frozen dated WEO editions published as first-party SDMX 3.0 dataflows. StatCite uses them ONLY on the dated-vintage paths (as_of verification, the revision probe and the lab tools revision_records and forecast_track_record), never in the live chain, and only for editions enumerated in IMF_VINTAGE_FLOWS from the live dataflow listing. The IMF exposes a small number of recent vintages, not an archive. DBnomics remains the deep historical fallback back to 2008-04 (WEO:2011-10 is not loadable there), so this source narrows the newest-edition gap rather than replacing the aggregator",
    access: "No key and no account. The api.imf.org host serves this data anonymously (verified 2026-08-10). The sign-in wall on portal.api.imf.org guards the developer console, not the data. Rate limits are undocumented outside that console and no RateLimit/Retry-After headers are returned. A 31-request unpaced burst was accepted without throttling (2026-08-10), which establishes headroom rather than an absence of limits. StatCite issues one upstream call per vintage for each as_of, revision-probe, revision_records or forecast_track_record lookup, cached one hour",
    license: IMF_LICENSE,
    license_verdict: "served" as LicenseVerdict,
    license_note:
      "This source is governed by the same Data section of the IMF's terms as imf_weo: reuse with attribution is permitted, and commercial reuse needs the IMF's permission, requested at copyright@imf.org. The general terms' bar on automated bulk downloading applies here too, and StatCite fetches only the series each request names. The WEO database is named in the terms explicitly, and the delivery endpoint does not change the licence on the data. The api.imf.org service itself imposes no additional terms on anonymous use: the API-management terms sit behind the portal sign-in and govern subscription keys, which StatCite does not hold and does not need. This was verified by a direct anonymous call on 2026-08-10. The licence wording was corrected on 2026-11-28.",
    license_verified_on: "2026-11-28",
    attribution_required: "Source: International Monetary Fund, <database name>, <link to the dataset>",
    url: "https://data.imf.org/",
    terms_url: "https://www.imf.org/en/About/copyright-and-terms",
  },
  {
    id: "ecb_fx",
    name: "European Central Bank, euro foreign exchange reference rates (via Frankfurter)",
    coverage: "~30 major currencies, daily since 1999",
    access: "No key. Queried live from api.frankfurter.dev",
    license: "Published for information purposes and reusable with attribution. These are not transaction rates",
    license_verdict: "served" as LicenseVerdict,
    license_note:
      "ECB disclaimer permits reproduction with source attribution. The reference rates are explicitly informational, and StatCite labels them as reference (not transaction) rates.",
    license_verified_on: "2026-07-25",
    attribution_required: "Source: European Central Bank euro foreign exchange reference rates",
    url: "https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html",
    terms_url: "https://www.ecb.europa.eu/services/disclaimer/html/index.en.html",
  },
  {
    id: "dbnomics",
    name: "DBnomics (aggregator)",
    coverage: "Tens of millions of series from 90+ official providers (IMF, OECD, Eurostat, ECB, BIS, national statistical offices)",
    access: "No key. DBnomics is an open aggregator, and the upstream provider licences flow through",
    license: "Per underlying provider",
    license_verdict: "flow_through" as LicenseVerdict,
    license_note:
      "Aggregator: each served series inherits its underlying provider's licence, and the citation object names that provider. The CURATED registry routes only IMF series through DBnomics. The raw get_series escape hatch (dbnomics/PROVIDER/... ids) passes any DBnomics-hosted provider through on flow-through terms: the citation names the provider and states that its terms apply, and StatCite has NOT individually verified every provider's licence. Consumers of non-IMF dbnomics/ series must check the named provider's own terms before republishing. Corrected 2026-08-10: the previous note claimed only permitted providers were routed, which was true of the registry but overstated the raw-id path.",
    license_verified_on: "2026-07-25",
    attribution_required: "Cite the underlying provider (StatCite citations do this automatically)",
    url: "https://db.nomics.world",
    terms_url: "https://docs.db.nomics.world/",
  },
  {
    id: "bis",
    name: "Bank for International Settlements, central bank policy rates",
    coverage: "Policy rates for 49 economies (the rate that best captures each monetary authority's policy stance), monthly and daily, via the BIS SDMX API",
    access: "No key. Queried live from stats.bis.org/api/v2 (SDMX-JSON via Accept header)",
    license: "BIS statistics may be reproduced and redistributed with attribution (see the BIS terms and conditions for statistics)",
    license_verdict: "served" as LicenseVerdict,
    license_note:
      "The BIS terms for statistics permit reproduction and redistribution with attribution to the BIS. StatCite charges for the audit/convenience layer, never for BIS data standalone, and attributes the BIS on every response.",
    license_verified_on: "2026-08-08",
    attribution_required: "Source: Bank for International Settlements",
    url: "https://data.bis.org/topics/CBPOL",
    terms_url: "https://www.bis.org/terms_statistics.htm",
  },
  {
    id: "ecb_data",
    name: "European Central Bank, Data Portal (euro-area monetary statistics)",
    coverage: "Euro-area harmonised inflation (HICP) and related monetary series via the ECB Data Portal SDMX API",
    access: "No key. Queried live from data-api.ecb.europa.eu (SDMX-JSON)",
    license: "ECB content may be reproduced with attribution (see the ECB disclaimer and copyright notice)",
    license_verdict: "served" as LicenseVerdict,
    license_note:
      "The ECB's copyright notice permits reproduction of its published content with attribution to the ECB as source. This entry is distinct from ecb_fx, which covers the euro reference exchange rates served via Frankfurter.",
    license_verified_on: "2026-08-08",
    attribution_required: "Source: European Central Bank",
    url: "https://data.ecb.europa.eu",
    terms_url: "https://www.ecb.europa.eu/services/disclaimer/html/index.en.html",
  },
  // ------------------------------------------------------------------
  // REFUSED sources — evaluated, declined, and disclosed. These entries
  // exist so the refusal reasoning is public and machine-readable, and so
  // no future session re-litigates them without new terms to point at.
  // ------------------------------------------------------------------
  {
    id: "fred",
    name: "Federal Reserve Bank of St. Louis, FRED (permanently disabled)",
    coverage: "Not served. The FRED Services Terms of Use, clauses (p) and (q), reserve FRED content from use in connection with training or running AI/ML/LLM systems, and from storing, caching or archiving it.",
    access: "FRED is disabled. The six US-only registry keys and the fred/ series id are recognised but always decline.",
    license: "FRED Services Terms of Use, clauses (p) and (q), see https://fred.stlouisfed.org/legal/",
    license_verdict: "refused" as LicenseVerdict,
    license_note:
      "Clauses (p) and (q) of the FRED Services Terms of Use reserve FRED content from AI/ML/LLM-connected use and from storing, caching or archiving it. StatCite does not offer FRED, with or without an operator key: the six US-only registry keys and the fred/ series id are recognised and always decline, naming the reason.",
    license_verified_on: "2026-07-26",
    attribution_required: "Not applicable, no FRED content is served.",
    url: "https://fred.stlouisfed.org",
    terms_url: "https://fred.stlouisfed.org/legal/",
  },
  {
    id: "un_comtrade",
    name: "UN Comtrade (trade statistics), not served",
    coverage: "Not served. UN Comtrade's policy on use and re-dissemination requires an active premium subscription to re-disseminate its data, and licenses for-profit extraction or streaming applications for a fee.",
    access: "Not integrated. Evaluated and declined",
    license: "UN Comtrade policy on use and re-dissemination",
    license_verdict: "refused" as LicenseVerdict,
    license_note:
      'The policy states "To re-disseminate UN Comtrade data, a user must be an active premium subscriber" and prices "for-profit data extraction and/or streaming application[s]" under a licensing fee. StatCite offers a metered surface on Apify, which places it within that fee-bearing category.',
    license_verified_on: "2026-08-08",
    attribution_required: "Not applicable, no UN Comtrade content is served.",
    url: "https://comtradeplus.un.org",
    terms_url: "https://uncomtrade.org/docs/policy-on-use-and-re-dissemination/",
  },
  {
    id: "eccb",
    name: "Eastern Caribbean Central Bank statistics",
    coverage: "ECCU monetary, fiscal, debt, tourism, interest-rate, CPI, national-accounts, balance-of-payments, trade in goods and services and exchange-rate statistics for the eight ECCB member geographies and the currency union aggregate, annual, quarterly and monthly. The national accounts cover six of the nine geographies: for Grenada, St Kitts and Nevis and the union aggregate the bank's 2018 base-year tables showed no figures for any year from 2015 to 2026 when checked on 3 November 2026. It includes Anguilla and Montserrat, which are not World Bank reporting economies and appear in few other machine-readable sources. The figures are collected on a schedule from the ECCB's published tables. Figures collected while the bank printed its own \"data as at\" stamp carry it, kept separate from our retrieval time. The bank stopped printing that stamp in late September 2026, so figures collected since carry no currency claim from the bank, only the date StatCite collected them.",
    access: "Scheduled collection to static JSON at github.com/asokore/caribstat, fetched and edge-cached like any other upstream",
    license: "ECCB website terms of use",
    license_verdict: "served" as LicenseVerdict,
    license_note:
      "StatCite fetches the ECCB's published tables on a schedule, stores them, and serves each value with attribution and a link back to the source table.",
    license_verified_on: "2026-08-14",
    attribution_required: "Eastern Caribbean Central Bank, with a link to the source table. Every served value carries both. Values collected while the bank printed its \"data as at\" stamp also carry that stamp, and values collected after it withdrew the stamp in late September 2026 carry only the date StatCite collected them.",
    url: "https://www.eccb-centralbank.org",
    terms_url: "https://www.eccb-centralbank.org",
  },
  {
    id: "cbb",
    name: "Central Bank of Barbados statistics",
    coverage: "Barbados balance of payments back to 1967, GDP, inflation and retail prices, tourism, and the monetary survey, from the Bank's published workbooks. The Bank prints no \"data as at\" stamp, so every value instead names the publication it came from and links that workbook directly, which is a narrower claim than a currency stamp and one a reader can check.",
    access: "Scheduled collection to static JSON at github.com/asokore/caribstat, fetched and edge-cached like any other upstream",
    license: "Central Bank of Barbados website terms of use",
    license_verdict: "served" as LicenseVerdict,
    license_note:
      "StatCite serves each value from the Bank's published tables with attribution and a link back to the source table. The Bank publishes no currency stamp, so citations name the source publication and its date rather than asserting how current the Bank considers a figure.",
    license_verified_on: "2026-08-14",
    attribution_required: "Central Bank of Barbados, with a link to the source publication. Every served value carries both, and the publication date.",
    url: "https://www.centralbank.org.bb",
    terms_url: "https://www.centralbank.org.bb",
  },
  {
    id: "usd_pegs",
    name: "Legal US dollar pegs published by issuing monetary authorities",
    coverage:
      "The fixed US dollar parities fx_convert uses as exact legs: BBD (Central Bank of Barbados), XCD (Eastern Caribbean Central Bank), BZD (Central Bank of Belize), AWG (Centrale Bank van Aruba), BMD (Bermuda Monetary Authority), BSD (Central Bank of The Bahamas), KYD (Cayman Islands Monetary Authority), SAR (Saudi Central Bank), QAR (Qatar Central Bank) and OMR (Central Bank of Oman). Each parity is applied from the date its source confirms it and never to a future period. Other dates use the World Bank annual average. The Bulgarian lev is converted from 1 January 2026 at the fixed 1.95583 per euro set by Council Regulation (EU) 2025/1409, which its citation names and links.",
    access: "Held as constants in core/pegs.ts, each read from the authority's own published page or report on the date recorded with it. No upstream call is made at request time",
    license: "No dataset licence applies: a published legal exchange-rate parity is a fact",
    license_verdict: "served" as LicenseVerdict,
    license_note:
      "StatCite states each parity, which is a fact the issuing authority publishes, and cites that authority with a link to the page or report it was read from. Only the parity phrase and the publication's title are quoted, with attribution. No table or dataset is copied or redistributed. The authorities' own terms pages were not reviewed, because a parity is a fact, so the terms link points to StatCite's description of the method.",
    license_verified_on: "2026-11-15",
    attribution_required: "Source: <issuing authority>, with a link to the publication that states the parity. Every peg citation carries both.",
    url: "https://statcite.com/docs#fx_convert",
    terms_url: "https://statcite.com/docs#fx_convert",
  },
] as const;
