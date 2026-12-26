# Changelog

Semantic versioning on the server (`server/src/mcp.ts` `SERVER_VERSION`).
Releases are tagged `v<version>` from this file's entries. History before
1.5.0 is reconstructed from HANDOFF.md and the git log, and dates are deploy
dates.

## 1.19.0

Deployed 26 December 2026.

Fixes from an audit of the live service. Some answers change, because some were
wrong. If you stored figures or verdicts from the cases below, ask again.

**Economies and series**

- `American` was read as American Samoa, `Dutch` as Sint Maarten, `British` as
  the British Virgin Islands and `Omani` as Romania. They now mean the economy a
  reader expects. An ambiguous name such as `Dominican` is refused with
  suggestions, and everyday words such as `rate` and `port` are no longer read as
  countries.
- `verify_stat` could return a verdict on the wrong country when a DBnomics or
  Caribbean central bank series id named one economy and `country` another. For
  Caribbean and IMF World Economic Outlook ids that is now refused. Other
  DBnomics answers say that the country was not applied.
- A DBnomics id that matches several series is refused with the missing parts.
  One of the matches used to be chosen for the caller. An id that does not exist
  is reported as unknown and no longer as an outage.
- A query typed all in capitals reads the country it names: `INFLATION IN JAMAICA`
  used to answer for India.
- Names printed by official sources, such as `U.K.` and `Egypt, Arab Rep.`, are
  recognised. So is the Eastern Caribbean Currency Union (`ECCU`, `XCU`).

**Currency conversion**

- The old Sierra Leonean leone (`SLL`) was 1,000 times out. It is right now, and
  the new leone (`SLE`) is covered.
- `VES` and `TMT` are refused, because the World Bank figures are in older units
  of those currencies. So are `SYP` without a date, `ZMW` up to 1971 and `LAK` up
  to 1979.
- The Bulgarian lev converts at the fixed legal rate of 1.95583 per euro from 1
  January 2026. The lev and the rouble use the ECB's daily rates for the days the
  ECB published them, and the average of those rates for a whole year. Some of
  their annual rates move by up to 3 per cent.
- A past year the ECB did not quote uses the World Bank annual average, so
  `EUR` to `ISK` for 2012 now has an answer.
- With no date, a pair that needs an annual average takes both sides from the
  latest year they share. A note says so when that rate is more than two years
  old.
- Very small rates and inflation factors keep eight significant digits. They used
  to lose most of them, or round to zero.

**Verdicts**

- When the World Bank has no figure for the claimed year and the IMF has one, the
  claim is checked against the IMF and the answer says so. United States
  inflation for 2025 can now be checked. `strict_source` turns this off.
- When the official figure is zero, the caller's absolute tolerance is used.
- A gap that falls exactly on a limit always gets the same verdict.
- Barbados interest and inflation rates are judged in percentage points.
- A claim is called a revision only when it matches the previous IMF edition.
- A blank or non-numeric number is refused by name. It used to be read as 0 or 1.
- `as_of` works for the current World Economic Outlook edition before an archive
  holds it.
- Policy rates and euro-area inflation can be checked for any month the BIS or
  the ECB publishes. Only the last five years could be read before. When a list
  is longer than one answer holds, a note names the first month shown and how to
  get the rest.
- When a source that may hold the figure does not answer, the reply carries
  `source_unavailable` and is not cached.

**Barbados tables**

- Rows carry the names printed in the central bank's workbooks. The men-only
  employment column can no longer be read as the total, imports are found as
  `Imports (CIF)` and not `G3A`, and interest rates say whether they are the
  minimum or the maximum.
- Figures state their unit. Where the bank prints none, the answer says so.
- Searches such as `Barbados unemployment` lead to the matching row, and a wrong
  sheet name gets the list of right ones.
- The rows of the Barbados domestic exports sheet (`g2b`) now start with
  `Domestic exports:`. The old row names still work.

**Search, sources and pages**

- Indicator search matches whole words. When it does not hold a topic it says so,
  and explains that `get_series` takes any World Bank code.
- An empty or cut-short World Bank reply is asked for again, past Cloudflare's
  cache, and is never read as "no data exists".
- The OpenAPI file matches the answers the service gives. The privacy page says
  that an indicator search with few local results is sent to DBnomics as typed.
- The install line for stdio-only clients pins `mcp-remote` 0.19.0.

## 1.18.1

Deployed 25 December 2026.

Less CPU time for each request, with the same verdicts, figures and citations
while the sources answer.
Measured on Cloudflare with `verify_claims` batches of 15 wrong claims, seven
batches for each indicator, each sent to both versions: government debt went from
a median of 40 ms to 20 ms, and GDP growth from 38 ms to 36 ms. Both are still
above the 10 ms the Workers Free plan states, and no request was cut off. What is
left is a little over 1 ms for each reply read from a source.

- Year labels were sorted with `localeCompare`, which loads the language
  collation tables on first use. They are now compared as plain text.
- Each number in an explanation built its own `Intl` formatter. `formatNumber`
  writes the same text without one. It gave the same characters as `Intl` for
  1.6 million numbers.
- The last year in an IMF DataMapper payload was worked out again for every
  claim, from every year of every economy. It is now worked out once for each
  payload.
- The check of a mismatch against the previous World Economic Outlook edition
  reads only the figures. It asked the IMF for attributes it did not use, over
  half of each reply, and built a citation that was thrown away. It no longer
  shares a cached IMF reply with an `as_of` claim, so while the IMF is failing
  either one can miss a reply the other had read.
- The deployed Worker is minified.

A dataset DBnomics lists without a series count is shown without one.

The Claude skill now names the BIS and the two Caribbean central banks, and says
how to report a stored copy. Its worked example gave the wrong verdict: 4.5
against 4.116 is a `mismatch`, so the example now uses 4.3, which is `close`. It
also explains the `cannot_verify` that points to a related central bank series.

## 1.18.0

Deployed 25 December 2026.

When a source does not answer, StatCite can serve the last copy it read from
it. The case was live: the BIS returned HTTP 503 to every check made on 25
December, and on 16 December World Bank series its own cache did not hold took
24 seconds or never came.

- A copy is served after two requests to the source failed (one, when a batch is
  short of calls), when it has not answered within 8 seconds, or when it has
  already failed three times in the same request. An answer in hand, a 404 included, is used instead. After a slow
  start the request can go on in the background, so the copy is refreshed when
  the source does answer.
- A copy that holds no figure for the period asked is treated as the outage it
  is. Nothing is said about what the source publishes, and the next source is
  asked where there is one.
- `strict_source` never uses another source, and it can still serve a stored copy
  of the source it names. The previous edition is not looked up for a claim
  judged on a copy, and `revision_check` says so.
- It is at most seven days old, and the citation's `retrieved_at` is the day it
  was read. The result carries `stored_copy: true` and says so in words, and
  the REST answer is sent `no-store`. `get_indicator` and `get_series` also carry
  the new `stored_copy` limitation. `fetch` carries the note and the dated
  citation in its text.
- `verify_stat` and `verify_claims` judge against a copy, and the explanation
  says so with the date. A copy is the same source's own figure. A substitute
  source's figure still demotes the verdict to `cannot_verify`.
- It covers World Bank, BIS, ECB and DBnomics series on `get_indicator`,
  `get_series`, `verify_stat`, `verify_claims`, `compare_sources`,
  `country_snapshot`, `inflation_adjust` and `fetch`. `fx_convert` and the lab
  tools do not use copies.
- Copies live in Cloudflare's Cache API, which is local to one data centre, so
  a copy may be missing. Lookups and saves share the 50 subrequests a Free plan
  request may make. A copy found takes the place of a request to the source, a
  request stops looking after 5 lookups that find nothing, and it saves at most
  5 copies once its answer is ready.

A World Bank request still unanswered after 8 seconds is left running, with
others beside it, for up to 25 seconds and three requests in all. It used to be
cut off and restarted. In a batch, a source that has already failed three times
is given one more retry for each later claim, and none after a timeout. Registry
indicators served by the World Bank or DBnomics gave it none, and BIS, ECB,
CaribStat and explicit series ids gave it two every time. The IMF DataMapper is
outside this rule: each indicator code is still asked up to three times, once per
request. A `verify_claims` call or a JSON-RPC batch now counts its calls. When it
nears the 50 a request may make, it stops asking a source that is down and puts
off the previous-edition check, so the claims still waiting are answered.
`verify_claims` makes a check it put off at the end, if calls are left and the
figure came from its primary source. The
`/v1/status` World Bank probe now asks for a data series, with a page size that
changes every two minutes so the World Bank's own cache cannot answer it. The
country page it asked for before stayed green through that outage.

Five CaribStat rows could not be selected by the name StatCite listed for them,
out of 12,642 in 335 collected tables. Four sit in a Barbados table that prints
the same words in two capitalisations, and one has no label. The exact spelling
now selects its own row, and the unlabelled row is `[1]`. A period written
`2026-1` was judged against October 2026 where the series had one, and now means
January. A year asked of a quarterly series is told to name a quarter, where it
was told to name a month. A `compare_sources`
note on fiscal years now names the year being compared.

The `country_snapshot` description now says the IMF supplies growth and the
current account where the World Bank publishes none, and the `fetch`
description names `caribstat/` ids. The `country_snapshot` description also
says that Eastern Caribbean economies get central bank figures. The
`strict_source` descriptions of `get_indicator` and `verify_stat` mention stored
copies, and the `limitations` codes gain `stored_copy`. These and the new output
field are the changes to the `/mcp` tool list since the capture below. The
OpenAPI schema for `/v1/inflation` now gives `country` and `index_used` as
objects, which is what the endpoint returns.

Fixed on 15 December 2026. A dated answer read from the IMF's own October 2025
or April 2026 edition labelled that edition's forecasts as actual figures. The
edition year onward is now marked as a projection, as it already was for
editions read through DBnomics. Earlier years in those two editions now read
`estimate_or_actual` with `status_method` `horizon_heuristic`, where they read
`actual` and `as_published` before. This affected `as_of` requests on every tool
that accepts them. Kosovo and West Bank and Gaza now resolve in the World
Economic Outlook editions that carry them, which file them under their own
codes. That includes the DBnomics fallback for current figures. The lab tools
no longer advise a retry for an economy the World Economic Outlook does not
carry, and `forecast_track_record` says why when it lists no years. In its
`latest` mode, an IMF edition that answers with no series is passed over for the
newest edition that has a value, and a note says so. Turks and Caicos
Islands was listed twice in the country table and is now listed once.

A dated answer from those two IMF editions now quotes the last year the IMF
states as actual data for that series, where it states one, so a past year the IMF still counts as
an estimate can be recognised. Fiscal-year labels are quoted as published. The
status fields do not change. World, Euro area and European Union now resolve in
those two editions for the indicators the IMF publishes for them, which for
World is GDP growth alone. They are the IMF's own group figures, and a note says
they can differ from the World Bank aggregates of the same name.

The revision check on a mismatch no longer calls a gap a revision when the
official figure comes from a different dataset than the World Economic Outlook.
GDP growth is served from the World Bank, so a claim that matched the previous
IMF edition could be told its figure had since been revised when the two sources
differ. The note now says the gap may be a difference between the datasets.
Aggregates no longer carry a revision check.

In `published_parameter_ranges`, four notes on the 2014 Caribbean chapter are
corrected. The low-debt multiplier of 0.77 now says it is the long-run cumulative
spending multiplier. The two tax multipliers now explain why one is printed
negative and the other positive. The import leakage figure names the seven
countries it covers. The note on an earlier paper no longer says the chapter
cites the working paper version.

Two new MCP endpoints serve the lab tools. `/lab/mcp` serves only the lab
tools, and `/all/mcp` serves the twelve core tools plus the lab tools. `/mcp`
keeps its tool list, instructions and server info byte for byte, and a test
compares them with a capture taken before the change. The first lab tool,
`revision_records`, lists the value of one indicator, country and year in
every IMF World Economic Outlook edition StatCite can reach, from 2008-04 to
the current edition, each value with its own citation naming the edition,
the series id and the retrieval date. Where the IMF's dated vintage states
them, a record carries `base_year` and `latest_actual_annual_data`, and a
change of base year between two editions is flagged. An edition StatCite
cannot reach is listed as missing with its reason, never filled. It covers
the six indicators with dated WEO editions and reads values live, with one
DBnomics request for every edition held there plus one request per IMF dated
vintage. The second, `method_rules`, returns static, cited definitions of
edition, first release, the actual or projection boundary, the base-year flag
and missing editions. The lab tools cover the single economies in
StatCite's country table. Regional and income aggregates are not covered by
the lab tools. `/lab/mcp` serves no prompts and no resources. Each lab
citation names its edition in words and points at
that edition's own DBnomics series or IMF vintage URL, and lab citations carry
no `export_formats`. The DBnomics request asks for `metadata=false`. Measured
live for USA `gdp_growth` 2007, the DBnomics body fell from 278,180 to 55,043
bytes and the MCP response from 330,888 to 147,180 bytes. A pre-2010 fiscal
edition, which files gross debt under the older subject code `GGD_NGDP`, is
listed as `subject_code_not_mapped` rather than as absent.

Each `revision_records` result now carries a `sources` block, keyed by the
`source` field every record already has (`dbnomics_dated_edition` or
`imf_dated_vintage`). A block gives the publisher, the licence, the terms URL,
the attribution format and the rule that rebuilds a value's API call from its
`source_url`, once for every value from that source. The licence, terms and
attribution format are read from the licence ledger behind `/v1/sources`. A
lab citation keeps what differs from value to value: dataset, series id,
source URL, retrieval date and `citation_text`, which names the edition in
words. It no longer repeats the licence, the attribution line, the publisher,
the series name or the API URL. A DBnomics dataset name states its edition
once, as in "WEO by countries, April 2019 edition", and DBnomics citations
use StatCite's series name, as the IMF vintage citations already did. The
tool fails closed if a record's source names no block that carries a licence.
When the newest edition on the April and October calendar is missing, its
`missing_detail` says that it is the current edition and that StatCite has no
dated vintage for it yet, and, when DBnomics reports the dataset unloadable,
that DBnomics has not loaded it. Replayed on upstream bodies captured live on
2026-11-28, the USA `gdp_growth` 2007 payload fell from 72,256 to 29,844
bytes and its MCP response from 147,180 to 61,562 bytes. On the deployed
Worker, read from `wrangler tail` on 2026-11-28, cold `gdp_growth` calls used
9 to 21 ms of CPU before this change (six countries) and 6 to 13 ms after it
(seven others), and a cached call used 1 ms. `/mcp` and the core tools are
unchanged.

A third lab tool, `forecast_track_record`, evaluates IMF WEO forecasts. For
one indicator and country it gives, for each target year y, the forecasts at
four horizons (the April and October editions of y - 1 and of y) and an
outturn for y. `outturn` is `first_autumn` by default, the value in the
October edition of y + 1, or `latest`, the value in the newest edition
StatCite reads from that October onward. If an edition newer than that one
could not be read, the latest outturn is missing as `upstream_unavailable`
and lists the unread editions, so an older edition never stands in. Each
error is forecast minus outturn, in percentage points for these indicators,
exact to the decimals the two published values carry up to 12 decimals, and
plain floating point past that. Per horizon the summary gives n, the mean
error, the mean absolute error, the root mean squared error and the number
of years over-predicted, counts the included years whose IMF-vintage outturn
is an estimate or projection, lists the years excluded with their reasons,
and notes a sample under five years. Every value names its edition, cited once
in an `editions` map in the shape `revision_records` uses, and its source,
whose licence is in the `sources` block. Missing editions are listed with
their reason and never filled. In `latest` mode a note says the outturn
edition may be on a newer base year than the forecasts. The tool reads the
same upstream requests as `revision_records`, through a reader the two now
share, and weighs the same in the batch work budget. Apart from the
reworded coverage refusal, `revision_records` output is unchanged, and its
tests pass unmodified. `method_rules` gains the
rule `outturn`, marked as a StatCite convention. The lab instructions no
longer say the lab carries no evaluation of forecasts. The lab coverage
refusal now opens with the coverage sentence the lab text uses. `/mcp` is
unchanged.

A fourth lab tool, `published_parameter_ranges`, lists 46 estimates and
ranges printed in seven IMF publications for fiscal multipliers, tax
buoyancy, exchange rate pass-through and the interest-growth differential,
among them studies of the ECCU, the Caribbean and Suriname. Each entry keeps
the figure as printed, with "about" or "around", fractions and minus signs, restates it
as numbers where the text is unambiguous, and carries its horizon, scope,
sample, method, the conditions and caveats its source states, and a citation
with the page, or the chapter for an HTML source. Point estimates stay point
estimates, and no range is built from them. A regional horizon that the
source does not state is marked as believed, and a horizon the source does
not give, or that StatCite's reading notes did not record, is null and
marked not_recorded. Where an IMF document restates
another study, the entry names that study. The tool filters by family, scope
or id and chooses no value for the user. Its data is static, read on
2026-12-12, so it makes no upstream request and weighs nothing in the batch
work budget. The lab instructions now say which lab tools read live and that
the country coverage applies to the lab tools that take a country. `/mcp` is
unchanged.

The IMF licence line and the `imf_weo` and `imf_sdmx_vintage` ledger notes now
say that commercial reuse of IMF data needs the IMF's permission, requested at
copyright@imf.org, as the Data section of the IMF's terms states. The
2026-08-10 wording had read that section as permitting commercial reuse.

The dated-vintage path behind `as_of` and the revision probe gains the IMF's
April 2026 vintage (`WEO_2026_APR_VINTAGE`, confirmed in the IMF's live
dataflow listing) beside October 2025. Growth editions before 2010-04 are now
read under DBnomics's older unit name, `annual_pcent_change`, so those four
editions resolve instead of failing as absent. The DBnomics stale-vintage
note no longer calls the edition it served the newest one available.

`fx_convert` now uses the legal US dollar peg for a currency whose issuing
authority publishes one, instead of the World Bank annual average. The table
in `core/pegs.ts` holds ten: BBD, XCD, BZD, AWG, BMD, BSD, KYD, SAR, QAR
and OMR, each read from the authority's own page or report and cited to it. BBD to XCD now comes
out at exactly 1.35. Until now it was the ratio of two World Bank annual
averages, which was close to the peg but carried their reporting noise.

A pegged leg is exact, has no publication period, and never decides
`rate_date` or counts as the stalest leg. A pair where every leg is USD or a
peg reports the new `precision` value `fixed_peg` and makes no upstream call.
With no date requested, its `rate_date` is the current UTC date. A peg paired
with an ECB daily rate stays `mixed`, and a peg paired with a World Bank leg
stays `annual_average`. Each note now says which kind of leg it describes.

A peg applies only from the date its source confirms it, and only to a whole
year it covered. It never applies to a future date or year. SAR, QAR, OMR
and BSD have a start year or month in their sources (1986, July 2001, 1986
and 1973), so the peg covers whole years from the first full year after it.
The BSD source is the Central Bank of The Bahamas 40th anniversary
supplement of 10 June 2014, whose chronology gives B$1 = US$1 from 1973.
Other periods fall back to the World Bank as before, with a note.

For KYD the source states the rate but no start date, so the peg is used
only from the start of the period the document covers (1 January 2003, in
CIMA's 18-month report to June 2004), and the note says the peg itself may be
older. The Monetary Authority Law (2020 Revision) leaves the rate to a
Cabinet Order and keeps the Cayman Islands Currency Order, 1974 in force,
but the text of that Order could not be found.

When a future period also has no World Bank data, the error now opens by
saying the peg exists and why it was not applied, and its details carry
`peg_not_applied`. BHD stays on the World Bank rail because the
Central Bank of Bahrain states its parity both as 1 BHD = 2.659 USD (0.376081
dinars per dollar) and as 0.376 dinars per dollar, and AED until a Central
Bank of the UAE page states the parity. HKD,
a band, and ANG, being replaced by the Caribbean guilder, stay there too.

The peg sources have their own entry in the licence ledger at `/v1/sources`.
A bridged pair with an ECB leg and a weekend or holiday date now carries the
same "nearest ECB working day" note the direct ECB path always gave. The old
note claiming an annual average "normally equals the peg" is gone.

`fx_convert` responses carry two new fields, and no existing field changes.
`rate_decimal` is the rate as a decimal string, in the same direction
as `rate`, with no sign, exponent or trailing zero, and never `"0"`. On a
direct ECB rate it is the upstream figure written out in plain notation, so a
rate of `6.5e-7` reads `0.00000065`. On a computed rate (an ECB annual
average, a peg or a USD bridge) it is the exact result of the figures as
received, rounded once, half to even, to 12 significant digits or 8 places,
whichever keeps more. A World Bank leg enters as 1 dollar over the published
local currency units per dollar, so USD to a currency published at 3 per
dollar gives `3` and the reverse gives `0.333333333333`. The field is left
out when a figure it needs is missing, infinite, or zero or less. Each leg of
a bridged rate now carries `kind`, one of `identity`, `peg`, `ecb` or `wb`,
which tells an ECB-plus-peg rate from an ECB-plus-World-Bank rate where both
report `precision` `mixed`.

When the ECB answers with no US dollar figure for a currency on a USD bridge,
`fx_convert` now returns an error saying the ECB rate is unavailable for that
date. It used to fail with an internal error. A World Bank figure of zero or
below now gives an error naming the currency and year. On a USD bridge, an ECB
figure of zero on the target side, or a negative one on either side, gives an
error naming the pair. Such a pair used to report an infinite, zero or negative
rate.

Copy edits across the site pages and the README, and in the licence wording
at `/v1/sources` and in the `license` field of ECB, BIS, DBnomics and peg
citations. No figure, identifier or behaviour changed.

Fixed on 16 December 2026, after an audit of the live service.

- IMF figures now say which fiscal year they mean, for the 28 economies whose
  IMF metadata states a fiscal-year basis. The IMF's 2024 is FY2023/24 for
  Barbados and FY2024/25 for Jamaica. The note appears on IMF series, on
  snapshots and in verification explanations.
- The euro area, the European Union and the world now resolve in the IMF's
  current data under the IMF's own group codes.
- `country_snapshot` fills growth and the current account from the IMF when the
  World Bank answers with no value, and says so. A World Bank outage is still
  reported as an outage.
- `fx_convert` refuses a future date that needs an ECB rate, with
  `out_of_range`. A near date used to return an old rate and a further one an
  error to retry. An outage met on the way to a future date is no longer
  reported as something to retry. The current year is labelled a year-to-date
  average with its first and last trading day.
- An annual average of ECB rates no longer includes the last rate of the year
  before. Every year since 2000 had carried one such day, so past annual
  averages move slightly. For 2025, EUR to USD goes from 1.12962734 to 1.12998314.
- The revision check on a World Economic Outlook figure compares with the edition
  before the one served. Inside an IMF release month it had looked one edition
  too far back. Years before 1980 are not checked, because the World Economic
  Outlook starts there.
- Country names written with "&" resolve, and a one-letter typo in a longer
  name lists the closest countries.
- GDP growth for Anguilla and Montserrat points at the Eastern Caribbean Central
  Bank's series. Neither is asked of the World Bank, which covers neither, so a
  World Bank outage no longer turns a known gap into a slow error.
- A Caribbean table id with no row skips a discontinued first row when a later
  one carries the same label. The Barbados inflation table had served a series
  that ends in 2001. Repeated rows are listed with their position and span.
- `search` returns Eastern Caribbean and Barbados central bank series, and
  `fetch` accepts their ids.
- `compare_sources` carries each source's own notes, names two WEO rows as one
  source, says when there is only one source, and refuses a period it cannot
  read, such as a fiscal year.
- The lab's `revision_records` names where each indicator's current edition is
  served.

## 1.17.0

`stale_primary` and `stale_latest` no longer repeat each other. Until now,
whenever `stale_primary` fired, `stale_latest` fired beside it with the same
gap. Syria's GDP growth came back with two codes that each said the 2022 value
was 4 years old. Each code now says one thing. `stale_latest` carries the age
of the value, as before. `stale_primary` names the other registry sources
StatCite did not query for the request, such as the IMF DataMapper API and IMF
WEO via DBnomics, and says that whether they publish a more recent period is
not known. It no longer states the gap.

Both codes still fire together. `stale_latest` marks every old latest-only
value whatever the source, as 1.16.0 promised, so a caller who filters on it
misses nothing. The names come from a new structured field,
`stale_primary_unqueried`, which lists the source labels in precedence order
and is set only with `stale_primary`. Prose in `notes` plays no part. The
field is in the MCP output schema. `openapi.json` now documents
`stale_primary`, `stale_primary_years` and `stale_primary_unqueried`, which it
had left out.

The IMF's own SDMX 3.0 WEO flow was measured as a replacement for the
DataMapper API, which rounds WEO values to one decimal place. It stays off the
live chain, because its payload carries no edition label and a single-economy
call cannot anchor the projection boundary. The measurements and the decision
are in `docs/IMF-SDMX-2026-10.md`.

A site design test now fails if the phone hero loses its overflow clip, which
keeps the orbit from widening the page into a sideways scroll.

## 1.16.0

Two codes join the `limitations` list:

| Code | Fires when |
|---|---|
| `stale_latest` | A latest-only value is more than 3 years older than the year it was retrieved |
| `outturn_unconfirmed` | IMF values fall before the projection boundary StatCite infers |

`stale_latest` fires whatever the source. Until now a latest-only value carried
a staleness code only when its indicator had a second registry source, so the
Barbados Gini index for 2016 came back with an empty list. It now carries
`stale_latest` with a gap of 10 years. `stale_primary` keeps its meaning and
still marks the case where other registry sources were left unqueried. The
threshold is the one `stale_primary` already used. Re-measured on the World
Bank API on 14 October 2026 for the series that have no other registry source,
it is passed by no economy's latest population figure, by 10 of 214 GDP per
capita figures and by 106 of 171 Gini figures. A gap of 1 or 2 years is an
ordinary publication lag and never fires. A full series and a request with a
pinned end year are left alone, because the caller can see the last period.

`outturn_unconfirmed` covers what the IMF data StatCite reads does not say. The DataMapper
API, DBnomics and the IMF's own SDMX 3.0 WEO flow carry no per-country year at
which estimates start. Each was checked on 14 October 2026. So StatCite cannot
tell an outturn from a staff estimate before the boundary it infers, and the
code states only that. It never calls a value an estimate. It fires on
DataMapper WEO and Fiscal Monitor codes and on dated DBnomics IMF vintages,
including the single value a latest-only request returns, which `projection`
never covers.

Both codes are read from structured fields: the citation's `retrieved_at`, the
latest-only request, the series id and the projection marker StatCite sets.
Each new branch has a test that fails when the branch is broken.

## 1.15.0

Every `get_indicator` and `get_series` result now carries a `limitations`
list, on MCP and REST alike. Each entry is a code and a one-line `detail`
saying what the figure is not:

| Code | Fires when |
|---|---|
| `projection` | A returned value falls in the source's estimate/projection period |
| `fallback_source` | A fallback source served the figure, with the reason |
| `stale_primary` | The primary's latest value is years behind the clock |
| `modeled_estimate` | The source publishes the series as a model output |
| `rounded_source` | The IMF DataMapper served WEO values rounded to one decimal |
| `computed_values` | StatCite computed the values with a transform |

Each code is read from a structured field of the result or from the indicator
registry. The prose in `notes` plays no part, so rewording a note cannot add or
remove one. An empty list means none of these conditions was detected. It is
not a warranty. The code list is declared once in `core/types.ts`, the type is
derived from it, and a test asserts the MCP output schema and `openapi.json`
carry the same list. Each rule has a test that fails when the rule is broken.

The README gains a side-effect table: what each kind of call reaches, what it
writes and where, and what StatCite records. The stdio install line on the
README, `llms-install.md`, the site and the docs page now pins
`mcp-remote@0.14.3` in place of `@latest`, so a client restart cannot pull a
new release. The pinned bridge was run against the live server before the
change.

## 1.14.2

The Eastern Caribbean Central Bank stopped printing its "Data as at" stamp on
its statistics tables in late September 2026. The collection of 2026-09-20 read
it on every table. By 2026-09-30 it was gone from the page, the rendered view
and both exports, and the collector's sentinel refused all 153 ECCB series,
although every table still parsed.

The collector now records an absent stamp as absent. It never borrows the last
stamp it saw, and it never puts its own retrieval time in its place. A stamp
printed in any shape it cannot read still fails loudly, so a restored stamp
cannot pass as missing. With no stamp to compare, a quiet-day skip rests on the
bank's live page agreeing cell for cell with the stored data. A full re-read is
forced whenever the last one is more than 7.5 days old.

Citations for ECCB figures collected since the withdrawal say the bank gave no
currency stamp, and give the date StatCite collected the copy being served,
labelled as StatCite's own. Stamped ECCB citations and Central Bank of Barbados
citations are unchanged byte for byte. The sources page, llms-full.txt and the
guide no longer promise that every ECCB value carries the bank's stamp, and a
test fails if that wording returns.

## 1.14.1

A World Bank outage now costs a country snapshot one retry ladder instead of
two. A snapshot calls the World Bank twice in sequence: once for the headline
indicators, then again at the end of the debt indicator's source chain. The
per-request host breaker exists so that a host which has already failed a full
series of attempts is asked once more, not three more times, but the first call
never reported to it. Measured with every upstream down: six World Bank fetches
per snapshot before, four after, which is about 1.2 seconds less waiting. A
single blip on the first call is still retried and recovered, and the other
sources still get their own full series.

The test suite also stopped sleeping through retry backoff. Every attempt still
happens in tests, only the wait is removed, and one test keeps the real
schedule to prove production still pauses. Wall time fell from 24.8 seconds to
7.4 seconds on CI. No behaviour change from that part.

## 1.14.0

A second improvement pass, on the same terms as the first: every change was
proposed by a review, then attacked by a second reviewer paid to knock it down,
and shipped with a test that fails without it. This one is mostly about the
service telling the truth when something has gone wrong, or when nobody has
checked.

**An outage is an outage.** A dead World Bank answered 422 on the four registry
routes, which says the request was wrong, while the adapter routes answered 502
for the identical failure and the docs published 502 all along. A client
branching on status retried one and permanently gave up on the other. Snapshots
were worse: a total outage came back either as "this economy publishes none of
these", cached for an hour, or as an error blaming the caller. A source that
could not be reached is now distinguished from a source that answered and holds
nothing, on the two legs that can tell the difference, and a shortened snapshot
is served no-store. A malformed upstream document, which had matched no branch
anywhere, is no longer reported as a StatCite crash.

**The registry says what it serves.** The World Bank rebased its international
poverty line to $3.00 a day in 2021 PPP and every discovery surface still
advertised $2.15 a day, 2017 PPP, while the served number was correct. Tourism
receipts are sold as a headline exposure measure for small island states and the
series has published nothing for any economy since 2020, with Barbados last
reporting 2016 and Jamaica 2011. Both notes now say so. A "latest" value more
than three years behind the clock discloses the gap and names the sources
StatCite did not consult, and says only that: for several economies no other
source is fresher.

**Prompts take arguments.** All three declared none, so a host had nothing to
collect and prompts/get discarded what a client sent. They are optional, an
unknown key is refused by name, and a draft over the cap is refused rather than
silently shortened. server/discover now carries identity at the top level as
well as in _meta, which hosts and proxies are free to strip. Tool results are no
longer pretty-printed on the wire, which was about 30% of each response.

**The site works on a phone and without JavaScript.** The mobile table rule had
never fired, so the indicator registry rendered 10,584px tall at 375px; it is
now 4,257px and scrolls. Seven of the eight Connect panels were invisible with
scripting off, and the live verifier form discarded what the visitor typed.

**CaribStat stops losing data without a warning.** A period label the parser could not
read deleted its observations and published clean, which had left three live
holes. Four of 23 catalogue sample rows did not exist, so search handed agents
selectors that answered 422. Every CBB row error read "undefined/BRB".

**Release engineering.** 1.13.0 was published from a tree whose equivalence job
was red, 21 seconds after it failed. The registry publish now runs behind a gate
that checks the tagged commit itself. The sitemap guard had skipped on every CI
run since it was written, because it refuses a shallow clone, and the twice-daily
live smoke never sent a request to statcite.com at all.

## 1.13.0

An improvement pass over the answers, the agent-facing surface and the cost of a
bad day upstream. Every change here was proposed by a review, checked by a second
pass that tried to refute it, and shipped with a test that fails without it.

**Verdicts say what they mean.** Near zero the percentage-point band straddled
zero, so a claimed 0.04% inflation was graded "match" against an official
-0.013%, in a payload that also reported a relative difference of 403%. Opposite
signs are now "close" at most, with the direction disagreement named. The
adjacent-year diagnostic accepted any near miss and never compared the
neighbour's fit against the matched year's, so it told exactly correct claims
that their year might be wrong: on three real World Bank series it fired on 36%
to 43% of correct claims. It now requires a real match and a strictly better fit.

**Anguilla and Montserrat get a verdict.** Neither is a World Bank or IMF
reporting economy, so verify_stat failed and verify_claims counted the claim as
an error, beside genuine outages. Such a claim now returns cannot_verify with
the ECCB's own related figures shown for orientation, the definition difference
stated, and official_value left null: the bank's measure is never served under
the registry key's label.

**Windowed growth rates keep their first year.** A year window was applied before
the transform, so a 2020 to 2024 yoy request returned 2021 to 2024, and a
single-year window errored out asking the caller to widen it. Growth transforms
now compute on the full series and re-window afterwards.

**A cross rate is dated to its stalest leg.** fx_convert stamped a bridged rate
with whichever leg resolved first, so a pair whose World Bank annual averages end
in different years looked current. rate_date is now the older leg, a note names
both periods, and the response carries a legs array. No converted amount changed.

**The agent surface keeps its promises.** search no longer emits ids fetch is
guaranteed to refuse: a euro-area-only series is searched under the euro area
rather than under whatever country the query named. Each failed claim in
verify_claims carries the same machine-readable code and details that verify_stat
returns, so a coverage gap can be told from an outage. Every /v1 body now names
an HTTP call rather than an MCP tool, including the usage field on search hits.
GET /v1/series accepts row= for Caribbean tables, because a '#' row selector
never survives a URL.

**Errors that cannot succeed no longer say "retry".** A euro-area aggregate asked
for with a national country is coded invalid_request rather than
upstream_unavailable.

**Cost on a bad day.** Identical in-flight upstream requests are shared, so five
concurrent callers cost one subrequest instead of five and five callers of a dead
URL cost one retry series instead of fifteen. Within one request, a host that has
spent a full retry series gets one attempt thereafter, so a single dead upstream
no longer starves the claims whose own source is healthy. country_snapshot
fetches the five ECCU tables together instead of one at a time.

**The privacy page describes the site that is served.** Cloudflare injects its
Web Analytics beacon into every page, including the page carrying the words "no analytics
scripts". The page now says what runs and names both beacon hosts, and a test
refuses any CSP host the page does not disclose.

**Guards.** /v1/status probes the two upstreams it had been silently omitting,
fx and the CaribStat origin, and its note names what it measures. The Apify
bundle guard rebuilds the bundle and compares bytes instead of grepping for two
sentinel strings. New tests cover the site-wide CSP, frame-ancestors, HSTS and
nosniff, and harvested bank data being force-added past .gitignore, which the
pre-push hook now refuses too.

## 1.12.3

A security pass over the Worker, the site and the repository. No verdict or
figure changes for any well-formed request.

**Transport.** The API, the MCP endpoint and /health answered plain HTTP with
data. They now answer it with a 308 redirect to HTTPS, which keeps the method
and body. Local development is not redirected. Every Worker response, errors
included, carries HSTS and `X-Content-Type-Options: nosniff`.

**Request limits.** Request bodies over 262,144 bytes are refused with a 413
before they are read in full, on /mcp and on /v1/verify_claims. REST query
values and path parameters are capped at 200 characters, as MCP arguments
already were. A JSON-RPC batch may ask for at most the upstream work of one
15-claim verify_claims call. Messages past that budget get an error telling the
caller to send them on their own. Caller text quoted back in an error is
shortened and escaped, and a query with thousands of parameter names is
refused in linear time.

**Upstream reads.** An upstream response over 5 MB is refused. The fetch
timeout now covers reading the body, not only the headers. The in-memory cache
is bounded by size as well as entry count. Upstream error bodies are reduced to
a short plain-text excerpt. A World Bank row missing its date or indicator no
longer causes a 500.

**Identifiers.** A caribstat series id can no longer use `..` or other path
tricks to reach other files on the mirror. Each part must be a plain slug. The
id served back in series_id and the citation is built from the parsed id, so
two spellings of one row get the same id and the same verdict. `worldbank/..`,
`dbnomics/` ids with dot segments, and a malformed percent escape in
/v1/snapshot now return advice instead of a 500.

**Citations.** Control characters and line breaks are stripped from every
citation's text, whichever source supplied it. CaribStat labels, date stamps and
links are cleaned before use, and a source link must be https. Runs of spaces in
Central Bank of Barbados row labels are kept, so those labels still work as row
selectors. The BibTeX export can no longer be broken by a brace or a newline.

**Site and repository.** The homepage verifier escapes quotes and links only
https sources. security.txt is served as UTF-8 and points to the security
policy. The registry publish workflow runs a pinned, checksum-verified
mcp-publisher, and every workflow token is read-only unless a job needs more.
wrangler runs at a pinned version. `.gitignore` covers more secret-bearing file
names. Two unused archive bundles are removed, and a test keeps archives out of
the tree.

## 1.12.2

One verdict-changing fix on the main transport, several Caribbean answers that
were incomplete without saying so, and a contract that now says what the service does.

**MCP tool arguments are held to the schema each tool publishes.** Every tool
has always declared that extra arguments are invalid, but nothing enforced it.
Verified live before the fix: verify_stat for US 2023 inflation, claimed 4.3,
returned "mismatch" with tolerance_abs 0.01 and "close" with the key spelled
tolerence_abs, because the misspelling was dropped and the lenient default
applied. strict_source sent as the string "true" was read as false. Unknown
argument names are now refused with the name you probably meant, and boolean
arguments must be JSON booleans. REST gained the same stance for repeated
query parameters, unknown verify_claims body keys, strict_source as a string,
and value sent together with claimed_value.

**Caribbean series answers say what they are.**

- A caribstat id with no row selected served the table's first row under the
  table's name. For the Barbados retail price table that is the Food index, not
  inflation. The response now names the row it served, lists the others, and
  carries the row in series_id and the citation.
- A row label containing a percent sign, such as "Inflation Rate %", crashed
  with an internal error. It now selects the row.
- get_indicator for Anguilla or Montserrat, which the World Bank and IMF do not
  report, answered with glued upstream errors including raw JSON. It now points
  at the Eastern Caribbean Central Bank series and states how its definition
  differs. Nothing is substituted under the registry key.
- compare_sources for ECCU members adds the ECCB's own rows, labelled with
  their definition and kept out of the comparison spread.

**Honest errors.** Every REST error and MCP tool error carries a code from one
closed list, documented in openapi.json. A year window inside a published gap
is named as a gap rather than told to adjust a range that already contains it.
A mistyped worldbank/ code is reported as an unknown code, not as a coverage
fact. An unrecognised series id suggests the worldbank/ form or the nearest
registry keys. /v1/indicator accepts keys as people type them, so
/v1/indicator/GDP-growth no longer returns "Unknown endpoint". /v1/fx refuses
impossible calendar dates instead of returning a 502. compare_sources no longer
labels an old outturn as a projection and says why it compared an early year.
The percent-versus-decimal diagnostic now catches a claim rounded to its own
precision.

**Protocol accuracy.** serverInfo carries a PNG icon, websiteUrl and a
description. An unsupported-version error echoes the request id. A JSON-RPC
batch that declares 2026-07-28 is refused. resources/templates/list answers. The
GET descriptor lists every accepted protocol version, newest first.
get_indicator and get_series declare an outputSchema, and a test validates the
real output of every tool that declares one.

**Contract and discovery.** openapi.json now matches the routes, checked by a
test that reads both: latest_only on /v1/series, the claimed_value alias on
/v1/verify, the verify_claims request schema, the compare response schema, and
the error envelope. list_sources and search_indicators name every served
source. /v1 JSON responses send x-robots-tag noindex. Caribbean, IMF, BIS and
ECB series calls are no longer logged as "other" in usage metrics.

**An absence is claimed only when every source says so.** "None of the sources
publishes it" now requires each source in the chain to report that itself, or
to return a 404 for the exact series. A declined request, a configuration error
or another source's data outside the window no longer produces that sentence,
and outages on registry indicators are coded upstream_unavailable so a client
knows to retry. These were found by an adversarial review of this release
before it shipped, along with a one-sided year window misread as a gap, codes
that differed between routes for the same unknown indicator, and a series_id
that could not be replayed after a trailing "#".

**Privacy and the website.** Cloudflare invocation logs, which recorded each
request URL and so the claimed values in it, are switched off. The privacy page
now describes exactly what the traffic analytics read, and those analytics
separate genuine crawling from vulnerability probes that borrow crawler names.
Every page shares one navigation with a Connect link, short paths such as
/benchmark and /changelog redirect, the Claude instructions lead with the
connector directory, broken sentences left by an earlier punctuation pass are
rewritten, the benchmark tables carry their run date, and the sitemap has a
check that fails when a lastmod date goes stale.

**Source integrity runs weekly.** A GitHub workflow re-derives served values
from the World Bank and IMF with a second implementation that shares no code
with the Worker, and reports coverage and skip reasons alongside mismatches. A
network fault or a stall now has its own exit code, and a crash another, so
neither can read as a data mismatch.

## 1.12.1

Three correctness fixes, a change to what agents are told, and the housekeeping
that makes the version honest.

**The country resolver no longer serves one country's statistics for another.**
Verified live before the fix: "American Samoa" was served Samoa's figures and
"Northern Ireland" was served Ireland's, each under a real citation. For a
service whose product is numbers you can cite, a wrong country is worse than no
answer. Two causes. American Samoa and the US Virgin Islands were missing from
the country list, so their names fell through to a substring match and landed
on a different economy that shares a word. And that substring match accepted
any input containing a known name, which is how "Northern Ireland" found
"Ireland". It now accepts the extra words only when every one is a same-state
qualifier such as "republic of", so "Republic of Ireland" still works and a
modifier naming a different place refuses instead. A bare "Virgin Islands",
which names both the US and the British territory, now refuses with suggestions
rather than guessing. All 245 official country names were re-checked and each
still resolves to itself.

**A misspelled tolerance in verify_claims no longer turns a mismatch into a
match.** 1.12.0 made GET /v1/verify refuse unknown query-parameter names for
exactly this reason, but the batch path was never given the same check: a claim
carrying "tolerence_abs" was dropped, the lenient default applied, and a strict
check came back as a pass. Claim objects now refuse unknown keys with a
suggestion for the one you meant, on both the REST route and the MCP tool.

**Series ids now work the way the service describes them.** search_indicators
told agents to call get_series(id=...), but the tool's parameter is series_id,
so following the instruction failed, and it failed on the Caribbean path in
particular. get_series also never mentioned that it accepts caribstat/ ids. And
the ids that policy_rate and euro_area_hicp return, beginning bis/ and ecb/,
were rejected with a bare error when passed back in. Those now name the call
that does serve them.

**Agents are now told when to call StatCite, not only how.** The instructions
served on every connection used to describe the tools and stop there. A model
that is confident about a number answers from memory, and recalled statistics
are routinely a vintage out of date or attached to the wrong year, so a server
that only explains itself is called when the model happens to think of it. The
instructions now lead with the case for calling: call StatCite whenever an
answer states or relies on a country-level economic figure, do it even for
figures you believe you already know, prefer it over web search for these
figures, and do not use it for company financials, stock or crypto prices,
commodity prices, or subnational and city data. They also name the sources,
including the two regional central banks, so an agent asked about Anguilla or
Montserrat learns that the figure it wants is here. That boundary was checked
against the live registry before it was written, so it excludes nothing the
server serves. The get_indicator and verify_stat descriptions carry the same
guidance, because not every client surfaces server instructions. A test now
asserts each clause by name, replacing a check that only required the
instructions to be longer than 50 characters.

**Every citation links back to statcite.com.** Shipped to production on
5 September and dated here. citation_text and the BibTeX note now end
"Retrieved <date> via StatCite (https://statcite.com).", and where data came
through an intermediary the chain is named, as in "via the IMF DataMapper API
and StatCite". The publisher is still named first and keeps its own URL. No
values, verdicts or response schema changed.

**Also in this release**

- A one-sentence rule users can paste into CLAUDE.md, AGENTS.md, Cursor Rules
  or ChatGPT project instructions so their agent calls StatCite unprompted,
  published in the README and at /docs#agent-rule.
- The Eastern Caribbean Central Bank and the Central Bank of Barbados are named
  on every agent-facing surface: the Gemini CLI extension, GEMINI.md and the
  skill. The ledger has served both for weeks and these surfaces had not caught
  up, the second time this list drifted, so a test now holds them to it.
- The README's Cursor install button used a cursor:// link, which GitHub
  strips, so it rendered as plain text. It now uses the https install route in
  the same format Exa's official server ships, and a test fails on any README
  link scheme GitHub would strip.
- The homepage lists where StatCite is independently listed, and the live audit
  re-checks every one of those links on each run.
- Everything served from site/ is pinned to LF line endings, after a branch
  switch reintroduced CRLF into llms.txt.
- A data-integrity check re-derives served values from the World Bank and IMF
  directly, resolving each series from StatCite's own citation. First full run:
  215 verified, 0 mismatches.
- SECURITY.md said production always runs the latest tagged release, which had
  stopped being true. It now says production runs the latest version recorded
  here, which /v1/status reports.

## 1.12.0

A 34-agent adversarial sweep of the live service found 30 confirmed defects.
Every one was re-verified against the running service before being acted on,
and two of the reported claims did not survive that check (a `displayName` key
said to fail plugin validation passes it, and the /sources evidence was a
methodology error). One defect the sweep missed was found while reading the
code it pointed at.

**Wrong answers, silently.** These are the ones that mattered.

- `GET /v1/verify` silently dropped unknown parameter NAMES, so a misspelled
  tolerance turned a mismatch into a match. Against the official Barbados 2024
  inflation figure of 1.4464366430616 and a claimed 1.4, `tolerance_abs=0.001`
  returns `mismatch`, while `tolerance=0.001`, `toleranceAbs=0.001` and
  `tolerence_abs=0.001` all returned `match` at HTTP 200 — falling back to the
  lenient rounding default rather than the stricter rule the caller asked for.
  That is the exact failure this service exists to prevent. Unknown parameter
  names are now refused with a closest-match suggestion, on every /v1 route.
- `strict_source` on `/v1/verify` used the raw `=== "true"` comparison that the
  `qBool` helper was written to replace, so `strict_source=1` did not fail, it
  SILENTLY DOWNGRADED: the caller asked for a primary-source-only guarantee and
  silently got a fallback value with a 200. The three sibling routes had been
  migrated and this one was missed. Found by reading the helper's own docstring
  against its call sites, not by the sweep.
- An inverted year window ran the full fetch and then failed with a message
  whose own evidence refuted it: "no observations in the requested window
  2024-2015 ... published data exists for 1967-2025, adjust the year range",
  while returning an `available_range` that CONTAINS both requested years. An
  agent checking its years against that range got `true` and was sent to fix
  the wrong thing. On a multi-source indicator it burned the whole fallback
  chain first. Now refused by name before any upstream fetch, on REST and MCP.
- `search` capped registry matches at 8 with no total and no flag. "gdp"
  matched 20 and served 8, and ranks 2-20 were ALL tied on score, so the 12
  dropped were excluded by declaration order rather than relevance. An agent
  concluded there was no `tax_revenue_gdp` indicator. The response now carries
  `total_indicator_matches` and `truncated`, and the geography filter runs
  BEFORE the cap so a dropped euro-area series no longer wastes a slot.
- The MCP instruction served to every connecting agent asserted "Every response
  includes a citation object", which was false for 7 of 12 tools: `fx_convert`
  returns a `citations` ARRAY (correct — a bridged rate cites one leg per
  currency), three tools nest it per result, three carry none. An agent
  following the instruction literally raised KeyError on every FX conversion.
- `GET /v1/verify` 400'd on `claimed_value`, the name both `verify_claims` and
  the `verify_stat` MCP tool require, and the name it returns in its own
  response body. It could not round-trip its own output. Now an alias.

**The guard that could not fail.** The live audit's indicator-count check read
`i.get("disabled")`, a key `/v1/indicators` has never emitted, so its "active"
count collapsed to the total and the PASS line printed "48 total / 48 active"
when 42 are active. Its regex also required the digits to be followed
immediately by "indicators", so it never matched the site's actual wording,
"42 active curated indicators" — mutating that to 99 left the check green. It
validated exactly one substring site-wide while stating a falsehood. Fixed, and
the harness grew three sections (157 checks, up from 124) covering every defect
in this release, each one confirmed to fail before the fix landed.

**Machine readability.**

- `llms.txt` crashed the reference llms.txt parser. The spec allows free prose
  only before the first H2; `## Reuse terms` was six paragraphs of it, and the
  parser raises rather than degrading, so the whole file was unreadable —
  including the correctly formatted Docs and Quick use lists. Restructured as a
  file list with the licence wording relocated above the first heading, verbatim
  and complete. Verified parsing with the reference implementation.
- `llms.txt` and `llms-full.txt` served as bare `text/plain`, and both carry
  multi-byte UTF-8. Under the RFC 2616 text/* default a client renders the
  documented tolerance "match ≤0.06pp" as mojibake. Both now declare charset.
- `/sources` rendered its entire licence ledger client-side, so the page
  carrying StatCite's whole licensing argument was blank to GPTBot, ClaudeBot
  and PerplexityBot — the audience robots.txt explicitly invites and that
  llms-full.txt points there. The ledger is now server-rendered by
  `tools/gen-sources-prerender.py`, with the existing fetch still overwriting
  it, so the page keeps the "cannot drift from the API" property it claims.
- Structured data on all six pages, not just the homepage: APIReference on
  /docs, Dataset on /bench, DataCatalog on /sources sharing the homepage's
  `@id`, WebPage on /privacy and /terms, plus WebSite and FAQPage nodes. Every
  node carries name and description explicitly, because a missing `description`
  is what Search Console rejected as CRITICAL two days ago.
- `sitemap.xml` carried no `lastmod` on any of its nine URLs. Now generated by
  `tools/gen-sitemap.py` from git history — not file mtime, which would have
  published a false date on its first run.
- 8 of 14 OpenAPI operations declared a bare `type: object` 200 schema, so a
  generated client learned nothing and the `citations` array on /v1/fx stayed
  hidden. All 14 now carry real schemas.
- `Vary: Accept-Encoding` and HSTS on API responses. Four content-codings were
  served from one URL under `public, max-age=3600` with no Vary, so a cache
  between a client and Cloudflare could replay the wrong one.

**Accuracy and discoverability of what already exists.**

- Docs §6 said "42 registry keys, of which 36 are active" while §5 of the same
  page said "48 keys, 42 active". The live registry is 48/42. Six active keys
  were missing from the table entirely, four of them the external-debt and
  tourism series a small-state analyst would search for. Rows are now generated
  from the live registry, and the audit asserts every key appears.
- The Caribbean central bank data — the one thing here not available from the
  World Bank API directly — appeared in no human-readable copy. The sources
  table showed FRED, which is refused, and omitted the ECCB and the Central
  Bank of Barbados, both served. Both now have rows, the `caribstat/` id form is
  documented, and the meta description (the string Google renders as the
  snippet) names them.
- The Claude Code plugin and Gemini CLI extension, both published and versioned
  in lockstep with the service, were advertised nowhere. The plugin does more
  than the documented `claude mcp add`: it also installs the verify-then-cite
  skill, which is what makes a model reach for `verify_stat` before publishing
  a number. Both now have install instructions on the homepage and in /docs.
- Three MCP prompts and three resources were live and undocumented for humans.
  Prompts appear as slash commands the moment a client connects.
- `export_formats` (paste-ready BibTeX and APA on every citation) was declared
  in openapi.json and absent from the human citation spec, which claimed to
  enumerate the payload. It is the strongest thing this product offers a
  researcher and it was mentioned only in a changelog line.
- /docs gained per-tool anchors, so the twelve homepage tool cards now link
  somewhere and a colleague can be sent "the verify_claims docs".
- The `policy_rate / euro_area_hicp` heading sat at tool level inside the tools
  reference while `tools/list` returns neither, inviting a `tools/call` that
  would fail. Retitled.
- /v1/status and /v1/compare, both live and both advertised by the service's own
  /v1 index, were missing from the human endpoint list.
- og.png shipped a fully opaque alpha channel: 37,359 bytes where a
  pixel-identical RGB re-encode is 27,000. Verified 0 of 756,000 pixels differ
  and the sRGB/gAMA/pHYs chunks survive. The regeneration note now says to
  convert, since a browser screenshot reintroduces the channel every time.
- HTML pages inherited `max-age=0, must-revalidate`, paying a blocking
  revalidation round trip on every repeat navigation. Now a short bounded
  window, per page rather than under `/*` so a stale 404 cannot be cached.

**Known defect, not fixed here.** Cloudflare returns 403 ("error code: 1010",
Browser Integrity Check) to any client whose user-agent matches
`Python-urllib/*` or `libwww-perl/*`, on every path including `/mcp` and
`/robots.txt`. Python's standard library sends that UA by default. The block is
a pure user-agent string match with no security value: wget, Go, Java, okhttp
and an EMPTY user-agent all pass. It is generated at the edge before the Worker
runs, so no code in this repo can clear it — it needs a WAF skip rule in the
Cloudflare dashboard. The audit now fails loudly on it rather than being blind
to it, which it was: every previous check set a custom user-agent.

## 1.11.3

Registry metadata only, no behaviour change. The MCP registry description, the
one line every registry consumer sees, said "World Bank, IMF, BIS, ECB" and
omitted the Caribbean central banks. The registry caps descriptions at 100
characters and rejects same-version republishes, so the corrected line ships
as a version: "Cited economic statistics: World Bank, IMF, BIS, ECB, Caribbean
central banks. Verify any figure."

## 1.11.2

Discovery pass: how agents find and start using the service.

- A bare `GET /mcp` stays 405 (stateless server, no SSE stream) but now carries
  a JSON discovery body: name, version, both protocol versions with the
  Mcp-Method note, docs, REST root, openapi and llms.txt links. Until now a
  sniffing agent got zero bytes and learned nothing.
- Homepage JSON-LD extended: the stale description that named only "World Bank,
  IMF, ECB" now includes BIS and both Caribbean central banks, a SearchAction
  entry point is declared, and a DataCatalog lists six datasets each attributed
  to its PUBLISHER with a live example URL. All six verified to resolve 200.
  No licence is stamped across publisher data and no person is named.
- `/.well-known/security.txt` published.
- The Apify actor bundle is rebuilt from current core. It predated the week's
  fixes, so the paid surface was still suggesting series ids that 422 and
  missing the French-territory explanations and the CBB catalogue.

## 1.11.1

Second audit pass, every finding verified against the live service.

- Search no longer recommends a series the caller cannot use. A query naming a
  country now drops fixed-geography series that cannot serve it, so
  `euro_area_hicp` stopped ranking third for "barbados inflation" and
  "jamaica inflation", both of which returned 422 when followed.
- `/docs` no longer scrolls sideways on a phone. Two inline code spans, an MCP
  config JSON and a long DBnomics series id, widened the page to 465px in a
  375px viewport. Inline code now wraps; `pre` still scrolls.
- `openapi.json` documents the `caribstat/` id form, the `#Row Label` selector
  and the `[n]` occurrence form. It had never mentioned caribstat at all, so
  the Caribbean corpus was invisible to generated clients.
- The licence ledger is stated correctly on `/docs` and in `llms-full.txt`.
  Both still listed ECCB and the Central Bank of Barbados as refused sources
  two days after they became served.
- `llms.txt` and `llms-full.txt` now state the real coverage: seven ECCB tables
  across nine geographies and sixteen Barbados tables.
- The country_snapshot description no longer claims a fixed indicator count.
  It varies from 5 to 11 by economy, and was overstated for exactly the small
  states this service exists to cover.

## 1.11.0 — 2026-08-13

Found by auditing the LIVE service rather than the repo, and each item verified
against the deployed site after the fix.

**A transform did not relabel its unit.** `transform=yoy` on Barbados GDP in
current US$ returned 5.18 while still declaring `unit: "current US$"`; the real
2024 figure is 7,597,571,450. An agent trusting the declared unit publishes a
number wrong by nine orders of magnitude, in the one field a consumer is meant
to rely on. `transform=index` was worse: rebasing `cpi_index` to 2018 kept the
source label "index, 2010 = 100" beside a note saying 2018, so one response
asserted two base years at once. Transforms now return their own unit, the
index rebase names the base period it actually used, and the citation carries a
notice that values are computed rather than as-published.

**A coverage fact is not the same as an unknown code.** `country=XYZ` returned
"The World Bank does not publish NY.GDP.MKTP.KD.ZG for XYZ … some economies are
not World Bank reporting economies", inventing a country and then reporting on
it. The cause was not the wording: the country table was missing 19 REAL
economies, including Montserrat and Anguilla, this service's own headline
coverage example, so the three-letter passthrough could not tell an uncovered
economy from a made-up code. Those economies are now in the table, and the
passthrough is marked `unverified` so only genuinely unknown codes take the new
branch.

**Query booleans were compared to the literal string "true".** `strict_source=1`
silently downgraded a reproducibility guarantee to permissive mode and returned
200; `latest_only=1` returned the full series. Both now accept true/1/yes/on and
reject anything unparseable with a 400.

**The sitemap listed URLs that all redirected.** Every content page was
submitted as `/docs.html`, which 307-redirects to `/docs`, and `/docs` declared
its canonical as `/docs.html`: a canonical loop on a temporary redirect. A
credible cause of the near-total absence of search crawling measured the same
day, Googlebot 3 visits per day against ~300 from AI crawlers.

Also: `compare_sources` widened from a 12-observation tail that could miss
overlaps spanning decades; `/v1/compare` no longer says "only one source
responded" when zero did; `/v1/fx` rejects future dates itself instead of
returning 502 and blaming the ECB; `/v1/status` distinguishes a cached probe
from a live one; HEAD is supported and every 405 carries `Allow`; deep-research
`search` no longer emits ids that the paired `fetch` is guaranteed to refuse;
the BIS coverage claim corrected from "~38 central banks" to the 49 economies
actually served; the privacy policy now names all seven upstream hosts rather
than three; and the site gained an og:image, favicon.ico and apple-touch-icon,
all of which were missing or 404.

Reuse terms are now declared machine-readably: robots.txt carries the Content
Signals Policy (`search=yes, ai-input=yes, ai-train=no, use=reference`) and
`/.well-known/tdmrep.json` carries a TDM reservation. Crawlers stay welcome;
the reservation is against training and wholesale reproduction, not reading.

## 1.10.1 — 2026-08-10

- **One honest-absence contract for both World Bank coverage shapes.** The
  World Bank signals "this economy is not one we report" two different ways:
  an empty result set (Anguilla) or a parameter-validation message
  ("Invalid value: The provided parameter value is not valid", Montserrat).
  The second was passed through raw as "World Bank API error — …", which reads
  as a StatCite fault rather than a coverage fact, and carried no
  machine-readable flag. Both now return the same message shape and
  `no_published_data: true`, so an agent deciding whether to look elsewhere
  branches on a field instead of parsing prose.
- A genuine upstream fault is still surfaced as an error — the guard matches
  only the validation-refusal wording, and a test asserts that a transient
  World Bank message is never disguised as absence. That distinction is the
  point: reporting a broken query as "this economy publishes nothing" would be
  a false claim about the world rather than about our request.
- Found by a live Caribbean coverage sweep, and the fix is mutation-verified.

## 1.10.0 — 2026-08-10

**MCP protocol revision 2026-07-28 support, served dual-era.**

The 2026-07-28 revision is breaking: it removes the `initialize` handshake,
protocol-level sessions, `ping`, the GET stream and SSE resumability, and
replaces them with per-request metadata. Rather than pick an era and strand
the other, StatCite now speaks both on the same endpoint, choosing per request
from the version the request itself declares.

- **Legacy clients are provably unaffected.** Everything from 2025-03-26 to
  2025-11-25 behaves exactly as it did in 1.9.1 — same handshake, same result
  shapes, no new required headers, unknown methods still HTTP 200,
  resource-not-found still -32002. This is asserted by its own regression
  tests and confirmed by mutation: leaking modern result-shaping into a legacy
  response fails the suite.
- **New in the modern era**: `server/discover` (mandatory in 2026-07-28 —
  advertises supported versions, capabilities and identity without a
  handshake); `resultType: "complete"` on every result; `ttlMs` + `cacheScope`
  on cacheable results (`server/discover`, `tools/list`, `prompts/list`,
  `resources/list`, `resources/read`); `_meta` server identity; and HTTP 404
  paired with -32601 for unknown methods.
- **Header/body agreement is enforced.** 2026-07-28 requires
  `MCP-Protocol-Version`, `Mcp-Method` and (for `tools/call`,
  `resources/read`, `prompts/get`) `Mcp-Name` on every POST, so intermediaries
  can route without parsing the body. StatCite validates that they match the
  body and refuses disagreement with -32020 `HeaderMismatch` + HTTP 400,
  including the Base64 sentinel (`=?base64?…?=`) form for non-ASCII names. A
  request that declares modern in one place and legacy in the other is treated
  as modern so it reaches this check, rather than being silently served under
  the older unvalidated rules.
- **Version errors are now the spec's**: an unsupported version returns -32022
  `UnsupportedProtocolVersion` with the supported list in `error.data`, in
  place of the old implementation-defined -32000. Both codes moved into the
  range 2026-07-28 reserves for the specification.
- `server/discover` deliberately answers a bare probe with no headers: it is
  the mechanism a dual-era client uses to discover what the server speaks, so
  refusing it for a missing header would break the negotiation it exists for.
- stdio transport is dual-era too, using the body `_meta` (and the
  `server/discover` probe) since stdio carries no headers.
- Not implemented, by design: `subscriptions/listen` (StatCite emits no change
  notifications — its lists change only on deploy, which `ttlMs` now
  communicates), and the MRTR input-request pattern (no tool ever needs
  sampling, elicitation or roots). Both are advertised accordingly rather than
  claimed.

## 1.9.1 — 2026-08-10

Correction release from a nine-dimension health audit of the live service.

Superseded on 2026-11-28: the Data section of the IMF terms ends by asking
anyone planning commercial reuse of IMF data to request permission at
copyright@imf.org. The licence reading in this entry and in 1.8.2 was wrong
on that point. See Unreleased.

- **The retired IMF licence wording survived on the prose surfaces.** v1.8.2
  corrected "commercial reuse may require IMF permission" in code, ledger and
  the Apify README — but the same claim stayed live on the site homepage
  (sources table + FAQ), the docs page's licensing section, and the repo
  README. All rewritten to the actual IMF Data terms. A regression test now
  sweeps every public prose surface (site HTML/txt/json, README, Apify README,
  distribution copy) for the retired wording, so prose can no longer silently
  contradict the served licence ledger.
- **Homepage said "Eleven tools" for a 12-tool server** and omitted
  compare_sources from the tools grid entirely; the static sources table
  listed 5 of 11 ledger sources and omitted BIS, the ECB Data Portal and the
  new IMF dated-vintage source. Fixed, with a pointer to the live ledger and a
  test asserting the homepage tool count against the TOOLS array.
- **as_of provenance is now truthful end-to-end**: the source-changed note
  hardcoded "(via DBnomics)" even when the IMF's own vintage dataflow served
  (observed live, contradicting the citation in the same response); it now
  names the source that actually served. Tool/OpenAPI/docs descriptions of
  as_of no longer describe the vintage path as DBnomics-only.
- **DBnomics ledger note corrected**: the curated registry routes only IMF
  through DBnomics, but the raw get_series dbnomics/PROVIDER/... escape hatch
  passes any hosted provider through on flow-through terms — the note claimed
  otherwise; it now describes the real behaviour and tells consumers of
  non-IMF raw series to check the named provider's terms.
- **docs page unstuck from v1.4.2**: changelog entries added for 1.5.0–1.9.0;
  llms-full.txt registry corrected (48 keys, six missing indicators added,
  current IMF attribution format, IMF-first vintage chain).
- Apify actor metadata: description count corrected (36 → 42 active
  indicators), actor versioning aligned.

## 1.9.0 — 2026-08-10

- **New source: the IMF's own dated WEO vintages** (`api.imf.org`, SDMX 3.0),
  inserted AHEAD of DBnomics in the dated-vintage chain used by `as_of`
  verification and the revision probe. No key and no account — the data is
  served anonymously; the sign-in wall on portal.api.imf.org guards the
  developer console, not the data.
- **Fixes a live degradation.** The revision probe re-checks a mismatched claim
  against the previous WEO edition. In production it was returning
  `status: "unavailable"` for WEO 2025-10 purely because DBnomics had not
  ingested that edition, while the IMF published it directly. It now returns
  `status: "checked"` with the IMF's own vintage value.
- This is an ADDITION, not a replacement: the IMF exposes only recent vintages,
  DBnomics carries the archive back to 2010-04 and remains the fallback. Only
  editions enumerated in `IMF_VINTAGE_FLOWS` from the live dataflow listing are
  attempted — never a guessed flow id.
- **Two silent-failure guards in the SDMX adapter**, both for behaviours
  verified live on the real endpoint:
  - IMF dimension values carry `value`, not `id`. Reading `id` yields undefined
    for every period, the period filter drops them all, and a 200 carrying 51
    real observations becomes a silently EMPTY series. Periods now read
    `value ?? id`.
  - A well-formed key in the WRONG dimension order returns HTTP 200 with no
    `series` key at all — no 404, no error. That is now raised as a
    malformed-key error and can never surface as `no_published_data`, which
    would have turned one transposed dimension into a confident false claim
    that the IMF publishes nothing for a country.
  Both guards are covered by mutation-verified regression tests.
- Licence ledger entry `imf_sdmx_vintage` added and verified 2026-08-10, per the
  house rule that a source serves only after its ledger entry exists.

## 1.8.2 — 2026-08-10

Superseded on 2026-11-28: see the note under 1.9.1 and Unreleased.

- **IMF licence text corrected against the verbatim terms.** The citation
  licence said commercial reuse "may require IMF permission". That is the rule
  for IMF *Content* (publications) and was wrongly applied to statistical
  *Data*, which the IMF governs under separate, far more permissive special
  terms opening "Notwithstanding the general prohibition on the commercial use
  of IMF Content...". The old wording both understated the permission and
  overstated the restriction. It now states the actual conditions: attribution,
  data integrity, the duty to communicate the terms downstream, and the
  sold-as-standalone disclosure.
- **IMF attribution now matches the format the terms specify** — "Source:
  International Monetary Fund, <database>, <link to the dataset>" — instead of
  a bare "Source: International Monetary Fund" that omitted both.
- Ledger entry re-verified 2026-08-10 and pointed at the current canonical
  terms URL (imf.org/en/About/copyright-and-terms; the old /external/terms.htm
  now redirects).
- **Apify actor**: added the disclosure the IMF terms require where data is
  sold as part of a product — that the underlying data is free from its
  publishers and from StatCite's own free API — and corrected a stale
  indicator count.

## 1.8.1 — 2026-08-08

- **Fixes wrong data served by 1.8.0.** `policy_rate` substituted a country's
  ISO2 code into the BIS series key, assuming the two coincide. They do not:
  BIS uses `XM` for the **euro area**, while StatCite's country table uses
  `XM` as the ISO2 of "Low income countries". The result was the ECB's policy
  rate returned under the label "Low income countries", while the genuinely
  useful euro-area query failed with a 404. Provider area codes now come from
  an **explicit allowlist enumerated from the dataflow itself** (49 economies),
  so an uncovered economy gets an honest no-published-data response instead of
  a coincidental hit on a different entity. Regression tests pin both
  directions.
- Coverage corrected in the docs: 49 economies, not "~38".
- `/v1/status` now probes BIS and the ECB Data Portal too — 1.8.0 added two
  serving upstreams without adding them to the health surface. The BIS probe
  uses GET with the vendor Accept header, never HEAD (BIS returns 500 to HEAD
  on URLs that serve 200 to GET).

## 1.8.0 — 2026-08-08

- **Two new official sources, both licence-ledgered before shipping**:
  **BIS** central bank policy rates (`policy_rate` — ~38 central banks in one
  flow, monthly) and the **ECB Data Portal** (`euro_area_hicp` — monthly
  euro-area harmonised inflation). Policy rates fill the gap FRED's permanent
  disablement left, with no key and a clean licence.
- **Upstream freshness is asserted, not assumed.** SDMX responses carry a
  disclosure note when the newest observation is older than the expectation for
  its frequency. This exists because the ECB's legacy `ICP` dataflow was found
  serving December-2025 inflation, with HTTP 200 and valid JSON, in August 2026
  — the registry uses the current `HICP` flow, and any future silent stall now
  announces itself instead of passing as current data.
- The adapter normalises the two SDMX-JSON generations these providers speak
  (BIS wraps in `data` and sends values as strings; the ECB does neither), and
  rejects a 200-with-XML body rather than parsing it — the ECB returns XML with
  a 200 when the format parameter is wrong.
- Registry now 48 keys / 42 active.

## 1.7.0 — 2026-08-08

- **Revision probe on verify mismatches**: for the six indicators with dated
  IMF WEO editions, a `mismatch` verdict now re-judges the claim against the
  PREVIOUS WEO edition. `revision_check.matches_previous_vintage: true` means
  the figure was likely right when written and has since been revised — a
  revision event, not necessarily an author error, the same courtesy this
  project's benchmark methodology extends to models. Degrades honestly to
  `status: "unavailable"`; never guesses. One extra fetch, mismatch path only;
  suppressed under `as_of` and `strict_source`.
- `revision_check.next_edition_expected` carries the calendar-expected next
  WEO release ("October 2026") — "expected" phrasing only.
- Internals: `previousWeoEdition`/`nextExpectedWeoEditionLabel` in the WEO
  calendar; `getIndicatorAtEdition` extracted so `as_of` and the probe share
  one dated-fetch path.

## 1.6.0 — 2026-08-08

- **`compare_sources` tool + `/v1/compare`**: one indicator, one country,
  fetched from EVERY source in its chain independently — per-source values,
  per-source citations, and the spread between them. Differences are framed as
  methodological or vintage differences between official sources, never as an
  error by a source. No other economic-data API surfaces this.
- **Licence ledger**: every source in `list_sources`//v1/sources now carries a
  licence verdict (served / flow-through / refused), the basis note, and the
  date it was verified — including REFUSED sources (FRED, UN Comtrade, ECCB,
  Central Bank of Barbados) with the reason each was declined.
- **Citation export formats**: every citation object now includes
  `export_formats.bibtex` and `export_formats.apa`, derived from the citation's
  own fields.
- **Honest absence, machine-readable**: an empty result now distinguishes
  `no_published_data: true` (the source publishes nothing for that
  series/country) from a wrong window (`available_range` says where the data
  actually is), and the details survive the fallback chain.
- **Typo-tolerant countries**: unique single-typo inputs resolve
  ("Jamiaca" → JAM); ambiguous ones still refuse to guess.
- **Registry +4**: external debt stocks, external debt service, debt
  service-to-exports (World Bank International Debt Statistics, same CC BY 4.0
  terms as WDI), and international tourism receipts (% of exports) — 46 keys,
  40 active.
- **SIDS resource**: `statcite://registry/sids` — the UN OHRLLS list of 39
  Small Island Developing States, a data-availability grouping for the
  small-economy coverage this service prioritizes.

## 1.5.0 — 2026-08-07

- **MCP prompts**: `fact_check`, `country_brief`, `cite_this_stat` — reusable
  workflow templates. `fact_check` turns any MCP client into a document
  fact-checker: the client model extracts the claims, `verify_claims`
  adjudicates them (no free-text parsing enters the server).
- **MCP resources**: `statcite://registry/indicators` and
  `statcite://registry/sources` — the indicator registry and the
  source/licence/attribution table, generated from the same constants the
  tools use so they cannot drift.
- **Structured output on the verify tools**: `verify_stat` and
  `verify_claims` now declare `outputSchema` and return
  `structuredContent` (previously only `search`/`fetch` did).
- **`/v1/status`**: merged status+health endpoint — server version plus live
  upstream probes (World Bank, IMF DataMapper, DBnomics), edge-cached 120s so
  pollers cannot relay load upstream.
- Tool descriptions now state the honesty contract explicitly: verdicts the
  official source cannot support come back `cannot_verify` with the reason —
  never a guess.
- Repo hygiene: CHANGELOG.md (this file), SECURITY.md, scheduled CI smoke
  run against production.

## 1.4.2 — 2026-07-27

- Fourth external-review response (website-focused). Machine-readable
  disabled-key disclosure (registry `active`/`disabled_reason`), doc drift
  fixes, ARIA tabs + skip link, JSON-LD, live verifier form on the homepage,
  per-connector test prompts. 173 tests.

## 1.4.1 — 2026-07-27

- `as_of` honesty pass: historical verification requalified as IMF-vintage
  verification with conservative month-calendar resolution disclosed;
  impossible dates rejected; `source_changed_for_as_of` disclosure;
  `modeled_estimate` observation status for ILO-modeled indicators.

## 1.4.0 — 2026-07-26

- `as_of` parameter on `verify_stat`/`verify_claims`: verify a claim against
  the dated IMF WEO edition in effect at a given date (editions verified back
  to 2010-04 via dated DBnomics series).

## 1.3.2 — 2026-07-26

- FRED permanently disabled after terms-of-use review (AI/ML-use and
  redistribution clauses); explicit disabled responses for `fred/*` ids.

## 1.3.1 — 2026-07-26

- Second external-review response: transient-fallback verifies demote to
  `cannot_verify`; `observation_status`/`status_method` fields;
  fallback_reason in OpenAPI; IMF licence caveat everywhere. 161 tests.

## 1.3.0 — 2026-07-25

- IMF DataMapper API becomes the primary source for the six IMF-backed
  indicators (current WEO/Fiscal Monitor edition, verbatim edition label);
  DBnomics demoted to fallback/vintage instrument. Payload-anchored
  projection boundary; `imf/{CODE}` explicit series ids; PSE/XKX aliases.

## 1.2.0 — 2026-07-25

- `strict_source` reproducibility mode; `fallback_used` disclosure served
  no-store; WEO stale-vintage disclosure; narrowed IMF licensing language;
  privacy page enumerates the closed analytics dimensions.

## 1.1.0 and earlier — 2026-07-24/25

- Initial public release: 11 MCP tools, REST API, registry of 43 indicators
  (World Bank WDI primary + IMF/DBnomics), citation objects with licence and
  required-attribution strings, aggregate-only usage analytics.
