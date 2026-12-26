// Country / economy resolver: ISO2, ISO3, names, and common aliases.
// The World Bank API accepts ISO2 or ISO3 codes; we resolve free-text names to codes
// and pass unknown 2/3-letter codes through (the upstream validates them).

export interface Country {
  iso3: string;
  iso2: string;
  name: string;
  aggregate?: boolean;
  /**
   * True when this was NOT matched against the known-economy table and is only
   * a syntactically plausible three-letter code passed through for the upstream
   * to adjudicate. Downstream code must not describe such a code as an economy:
   * saying "the World Bank does not publish GDP growth for XYZ, some economies
   * are not reporting economies" asserts a coverage fact about a country that
   * does not exist, which is precisely the fabrication this service exists to
   * prevent.
   */
  unverified?: boolean;
}

/**
 * Economies that are constitutionally part of another state and are reported
 * inside that state's national accounts rather than under their own code.
 *
 * WHY THIS EXISTS. A Caribbean coverage check on 2026-08-14 found Guadeloupe
 * and Martinique returning a bare "No snapshot data available", which reads as
 * a lookup failure and invites the caller to retry with a different spelling.
 * The truth is more useful and more final: these are French overseas
 * departments, the World Bank and the IMF carry them inside France, and the
 * department-level figures exist but are published by the national statistical
 * institute. Saying so turns a dead end into a working referral.
 *
 * Every URL below was fetched on 2026-08-14 and confirmed to return that
 * department's own "Dossier complet" page rather than a generic search page.
 * An earlier candidate URL (insee.fr/fr/statistiques?geo=REG-nn) returned an
 * identical byte-for-byte page for four different regions, because the filter
 * is applied in the browser, so it was rejected.
 */
export interface IntegratedTerritory {
  parentIso3: string;
  parentName: string;
  /**
   * How the place relates to its parent, in its own correct terms. Not
   * cosmetic: the French departments and the Caribbean Netherlands have
   * genuinely different constitutional statuses, and calling the latter an
   * overseas department would be a fabricated fact of exactly the kind this
   * service exists to avoid.
   */
  relation: string;
  publisher: string;
  publisherUrl: string;
}

const INSEE = (dep: string): Pick<IntegratedTerritory, "publisher" | "publisherUrl"> => ({
  publisher: "INSEE, the French national statistical institute",
  publisherUrl: `https://www.insee.fr/fr/statistiques/2011101?geo=DEP-${dep}`,
});
const FRANCE = {
  parentIso3: "FRA",
  parentName: "France",
  relation: "an overseas department of France",
};

export const INTEGRATED_TERRITORIES: Record<string, IntegratedTerritory> = {
  GLP: { ...FRANCE, ...INSEE("971") },
  MTQ: { ...FRANCE, ...INSEE("972") },
  GUF: { ...FRANCE, ...INSEE("973") },
  REU: { ...FRANCE, ...INSEE("974") },
  MYT: { ...FRANCE, ...INSEE("976") },
  // Found 2026-08-14 by running the Caribbean sweep instead of restating an
  // earlier count. Bonaire, Sint Eustatius and Saba were falling through the
  // three-letter passthrough as an unknown code, which is the same defect the
  // 19 territories above were added to fix.
  BES: {
    parentIso3: "NLD",
    parentName: "the Netherlands",
    relation: "made up of three special municipalities of the Netherlands",
    publisher: "CBS, the Netherlands national statistical office",
    publisherUrl: "https://www.cbs.nl/en-gb/dossier/caribbean-netherlands",
  },
};

/**
 * One sentence explaining why an international source holds nothing for this
 * code, and where the figures actually live. Returns undefined for everywhere
 * else, so callers can append it without knowing the special cases.
 */
export function integratedTerritoryNote(iso3: string, name: string): string | undefined {
  const t = INTEGRATED_TERRITORIES[iso3.toUpperCase()];
  if (!t) return undefined;
  // Some names carry a leading article ("the Caribbean Netherlands"), which is
  // right mid-sentence and wrong at the start of one.
  const note =
    `${name} is ${t.relation}, so the international ` +
    `sources this service draws on report it inside ${t.parentName} rather than as a ` +
    `separate economy. This is a coverage fact, not a lookup failure. Figures for ` +
    `${name} itself are published by ${t.publisher}, at ${t.publisherUrl}. ` +
    `A snapshot for the parent state is available with country="${t.parentName}".`;
  return note.charAt(0).toUpperCase() + note.slice(1);
}

type Row = [string, string, string, ...string[]]; // iso3, iso2, name, aliases

const ROWS: Row[] = [
  // Small territories and non-UN-member economies. Added 2026-08-13 after a
  // check found 19 REAL places falling through the three-letter passthrough,
  // including Montserrat and Anguilla, which are this service's own headline
  // example of coverage the World Bank does not provide. While they were
  // absent, the passthrough could not distinguish "a genuine economy the
  // source does not cover" from "not a country at all", so the honest-absence
  // contract rested on a table that did not know these places existed.
  ["MSR", "MS", "Montserrat"],
  ["AIA", "AI", "Anguilla"],
  ["VGB", "VG", "British Virgin Islands", "bvi", "virgin islands british"],
  // Missing until 2026-09-12: "US Virgin Islands" resolved to nothing and a
  // bare "Virgin Islands" was silently given the British territory.
  ["VIR", "VI", "Virgin Islands (U.S.)", "us virgin islands", "u s virgin islands", "united states virgin islands", "usvi"],
  ["TCA", "TC", "Turks and Caicos Islands", "turks and caicos"],
  ["GIB", "GI", "Gibraltar"],
  ["FLK", "FK", "Falkland Islands", "malvinas"],
  ["SHN", "SH", "Saint Helena", "st helena"],
  ["GRL", "GL", "Greenland"],
  ["FRO", "FO", "Faroe Islands", "faroes"],
  ["IMN", "IM", "Isle of Man"],
  ["JEY", "JE", "Jersey"],
  ["GGY", "GG", "Guernsey"],
  ["NIU", "NU", "Niue"],
  ["COK", "CK", "Cook Islands"],
  ["REU", "RE", "Reunion", "réunion"],
  ["GLP", "GP", "Guadeloupe"],
  ["MTQ", "MQ", "Martinique"],
  ["GUF", "GF", "French Guiana", "guyane"],
  ["MYT", "YT", "Mayotte"],
  ["BES", "BQ", "the Caribbean Netherlands", "bonaire", "sint eustatius", "saba", "bes islands", "caribbean netherlands"],
  ["ESH", "EH", "Western Sahara"],
  ["TWN", "TW", "Taiwan", "chinese taipei", "taiwan province of china"],
  ["AFG", "AF", "Afghanistan"],
  ["ALB", "AL", "Albania"],
  ["DZA", "DZ", "Algeria"],
  ["AND", "AD", "Andorra"],
  ["AGO", "AO", "Angola"],
  ["ATG", "AG", "Antigua and Barbuda", "antigua"],
  ["ARG", "AR", "Argentina"],
  ["ARM", "AM", "Armenia"],
  ["ABW", "AW", "Aruba"],
  ["AUS", "AU", "Australia"],
  ["AUT", "AT", "Austria"],
  ["AZE", "AZ", "Azerbaijan"],
  ["BHS", "BS", "Bahamas", "the bahamas"],
  ["BHR", "BH", "Bahrain"],
  ["BGD", "BD", "Bangladesh"],
  ["BRB", "BB", "Barbados"],
  ["BLR", "BY", "Belarus"],
  ["BEL", "BE", "Belgium"],
  ["BLZ", "BZ", "Belize"],
  ["BEN", "BJ", "Benin"],
  ["BMU", "BM", "Bermuda"],
  ["BTN", "BT", "Bhutan"],
  ["BOL", "BO", "Bolivia"],
  ["BIH", "BA", "Bosnia and Herzegovina", "bosnia"],
  ["BWA", "BW", "Botswana"],
  ["BRA", "BR", "Brazil"],
  ["BRN", "BN", "Brunei Darussalam", "brunei"],
  ["BGR", "BG", "Bulgaria"],
  ["BFA", "BF", "Burkina Faso"],
  ["BDI", "BI", "Burundi"],
  ["CPV", "CV", "Cabo Verde", "cape verde"],
  ["KHM", "KH", "Cambodia"],
  ["CMR", "CM", "Cameroon"],
  ["CAN", "CA", "Canada"],
  ["CYM", "KY", "Cayman Islands"],
  ["CAF", "CF", "Central African Republic"],
  ["TCD", "TD", "Chad"],
  ["CHL", "CL", "Chile"],
  ["CHN", "CN", "China", "prc", "people's republic of china"],
  ["COL", "CO", "Colombia"],
  ["COM", "KM", "Comoros"],
  ["COD", "CD", "Congo, Dem. Rep.", "democratic republic of the congo", "dr congo", "drc", "congo-kinshasa"],
  ["COG", "CG", "Congo, Rep.", "republic of the congo", "congo-brazzaville", "congo"],
  ["CRI", "CR", "Costa Rica"],
  ["CIV", "CI", "Cote d'Ivoire", "ivory coast", "côte d'ivoire"],
  ["HRV", "HR", "Croatia"],
  ["CUB", "CU", "Cuba"],
  ["CUW", "CW", "Curacao", "curaçao"],
  ["CYP", "CY", "Cyprus"],
  ["CZE", "CZ", "Czechia", "czech republic"],
  ["DNK", "DK", "Denmark"],
  ["DJI", "DJ", "Djibouti"],
  ["DMA", "DM", "Dominica"],
  ["DOM", "DO", "Dominican Republic"],
  ["ECU", "EC", "Ecuador"],
  ["EGY", "EG", "Egypt", "arab republic of egypt"],
  ["SLV", "SV", "El Salvador"],
  ["GNQ", "GQ", "Equatorial Guinea"],
  ["ERI", "ER", "Eritrea"],
  ["EST", "EE", "Estonia"],
  ["SWZ", "SZ", "Eswatini", "swaziland"],
  ["ETH", "ET", "Ethiopia"],
  ["FJI", "FJ", "Fiji"],
  ["FIN", "FI", "Finland"],
  ["FRA", "FR", "France"],
  ["PYF", "PF", "French Polynesia"],
  ["GAB", "GA", "Gabon"],
  ["GMB", "GM", "Gambia", "the gambia"],
  ["GEO", "GE", "Georgia"],
  ["DEU", "DE", "Germany"],
  ["GHA", "GH", "Ghana"],
  ["GRC", "GR", "Greece"],
  ["GRD", "GD", "Grenada"],
  ["GTM", "GT", "Guatemala"],
  ["GIN", "GN", "Guinea"],
  ["GNB", "GW", "Guinea-Bissau"],
  ["GUY", "GY", "Guyana"],
  ["HTI", "HT", "Haiti"],
  ["HND", "HN", "Honduras"],
  ["HKG", "HK", "Hong Kong SAR, China", "hong kong"],
  ["HUN", "HU", "Hungary"],
  ["ISL", "IS", "Iceland"],
  ["IND", "IN", "India"],
  ["IDN", "ID", "Indonesia"],
  ["IRN", "IR", "Iran, Islamic Rep.", "iran"],
  ["IRQ", "IQ", "Iraq"],
  ["IRL", "IE", "Ireland"],
  ["ISR", "IL", "Israel"],
  ["ITA", "IT", "Italy"],
  ["JAM", "JM", "Jamaica"],
  ["JPN", "JP", "Japan"],
  ["JOR", "JO", "Jordan"],
  ["KAZ", "KZ", "Kazakhstan"],
  ["KEN", "KE", "Kenya"],
  ["KIR", "KI", "Kiribati"],
  ["PRK", "KP", "Korea, Dem. People's Rep.", "north korea"],
  ["KOR", "KR", "Korea, Rep.", "south korea", "korea", "republic of korea"],
  ["XKX", "XK", "Kosovo"],
  ["KWT", "KW", "Kuwait"],
  ["KGZ", "KG", "Kyrgyz Republic", "kyrgyzstan"],
  ["LAO", "LA", "Lao PDR", "laos"],
  ["LVA", "LV", "Latvia"],
  ["LBN", "LB", "Lebanon"],
  ["LSO", "LS", "Lesotho"],
  ["LBR", "LR", "Liberia"],
  ["LBY", "LY", "Libya"],
  ["LIE", "LI", "Liechtenstein"],
  ["LTU", "LT", "Lithuania"],
  ["LUX", "LU", "Luxembourg"],
  ["MAC", "MO", "Macao SAR, China", "macau", "macao"],
  ["MDG", "MG", "Madagascar"],
  ["MWI", "MW", "Malawi"],
  ["MYS", "MY", "Malaysia"],
  ["MDV", "MV", "Maldives"],
  ["MLI", "ML", "Mali"],
  ["MLT", "MT", "Malta"],
  ["MHL", "MH", "Marshall Islands"],
  ["MRT", "MR", "Mauritania"],
  ["MUS", "MU", "Mauritius"],
  ["MEX", "MX", "Mexico"],
  ["FSM", "FM", "Micronesia, Fed. Sts.", "micronesia"],
  ["MDA", "MD", "Moldova"],
  ["MCO", "MC", "Monaco"],
  ["MNG", "MN", "Mongolia"],
  ["MNE", "ME", "Montenegro"],
  ["MAR", "MA", "Morocco"],
  ["MOZ", "MZ", "Mozambique"],
  ["MMR", "MM", "Myanmar", "burma"],
  ["NAM", "NA", "Namibia"],
  ["NRU", "NR", "Nauru"],
  ["NPL", "NP", "Nepal"],
  ["NLD", "NL", "Netherlands", "the netherlands", "holland"],
  ["NCL", "NC", "New Caledonia"],
  ["NZL", "NZ", "New Zealand"],
  ["NIC", "NI", "Nicaragua"],
  ["NER", "NE", "Niger"],
  ["NGA", "NG", "Nigeria"],
  ["MKD", "MK", "North Macedonia", "macedonia"],
  ["NOR", "NO", "Norway"],
  ["OMN", "OM", "Oman"],
  ["PAK", "PK", "Pakistan"],
  ["PLW", "PW", "Palau"],
  ["PAN", "PA", "Panama"],
  ["PNG", "PG", "Papua New Guinea"],
  ["PRY", "PY", "Paraguay"],
  ["PER", "PE", "Peru"],
  ["PHL", "PH", "Philippines", "the philippines"],
  ["POL", "PL", "Poland"],
  ["PRT", "PT", "Portugal"],
  ["PRI", "PR", "Puerto Rico"],
  ["QAT", "QA", "Qatar"],
  ["ROU", "RO", "Romania"],
  ["RUS", "RU", "Russian Federation", "russia"],
  ["RWA", "RW", "Rwanda"],
  ["WSM", "WS", "Samoa"],
  // A US territory, not Samoa. Missing until 2026-09-12, so "American Samoa"
  // fell through to the substring step and was served Samoa's statistics.
  ["ASM", "AS", "American Samoa"],
  ["SMR", "SM", "San Marino"],
  ["STP", "ST", "Sao Tome and Principe", "são tomé and príncipe"],
  ["SAU", "SA", "Saudi Arabia"],
  ["SEN", "SN", "Senegal"],
  ["SRB", "RS", "Serbia"],
  ["SYC", "SC", "Seychelles"],
  ["SLE", "SL", "Sierra Leone"],
  ["SGP", "SG", "Singapore"],
  ["SXM", "SX", "Sint Maarten (Dutch part)", "sint maarten"],
  ["MAF", "MF", "St. Martin (French part)", "saint martin (french part)", "st martin french"],
  ["SVK", "SK", "Slovak Republic", "slovakia"],
  ["SVN", "SI", "Slovenia"],
  ["SLB", "SB", "Solomon Islands"],
  ["SOM", "SO", "Somalia"],
  ["ZAF", "ZA", "South Africa"],
  ["SSD", "SS", "South Sudan"],
  ["ESP", "ES", "Spain"],
  ["LKA", "LK", "Sri Lanka"],
  ["KNA", "KN", "St. Kitts and Nevis", "saint kitts and nevis", "st kitts"],
  ["LCA", "LC", "St. Lucia", "saint lucia"],
  ["VCT", "VC", "St. Vincent and the Grenadines", "saint vincent and the grenadines", "st vincent"],
  ["SDN", "SD", "Sudan"],
  ["SUR", "SR", "Suriname"],
  ["SWE", "SE", "Sweden"],
  ["CHE", "CH", "Switzerland"],
  ["SYR", "SY", "Syrian Arab Republic", "syria"],
  ["TJK", "TJ", "Tajikistan"],
  ["TZA", "TZ", "Tanzania"],
  ["THA", "TH", "Thailand"],
  ["TLS", "TL", "Timor-Leste", "east timor"],
  ["TGO", "TG", "Togo"],
  ["TON", "TO", "Tonga"],
  ["TTO", "TT", "Trinidad and Tobago", "trinidad"],
  ["TUN", "TN", "Tunisia"],
  ["TUR", "TR", "Turkiye", "turkey", "türkiye"],
  ["TKM", "TM", "Turkmenistan"],
  ["TUV", "TV", "Tuvalu"],
  ["UGA", "UG", "Uganda"],
  ["UKR", "UA", "Ukraine"],
  ["ARE", "AE", "United Arab Emirates", "uae", "emirates"],
  ["GBR", "GB", "United Kingdom", "uk", "great britain", "britain", "england"],
  ["USA", "US", "United States", "usa", "america", "united states of america", "u.s.", "u.s.a."],
  ["URY", "UY", "Uruguay"],
  ["UZB", "UZ", "Uzbekistan"],
  ["VUT", "VU", "Vanuatu"],
  ["VEN", "VE", "Venezuela, RB", "venezuela"],
  ["VNM", "VN", "Viet Nam", "vietnam"],
  ["PSE", "PS", "West Bank and Gaza", "palestine", "palestinian territories"],
  ["YEM", "YE", "Yemen, Rep.", "yemen"],
  ["ZMB", "ZM", "Zambia"],
  ["ZWE", "ZW", "Zimbabwe"],
];

const AGGREGATES: Row[] = [
  ["WLD", "1W", "World", "global", "worldwide"],
  ["EUU", "EU", "European Union", "eu"],
  ["EMU", "XC", "Euro area", "eurozone", "euro zone"],
  ["OED", "OE", "OECD members", "oecd"],
  ["HIC", "XD", "High income countries", "high income"],
  ["LIC", "XM", "Low income countries", "low income"],
  ["LMC", "XN", "Lower middle income countries", "lower middle income"],
  ["UMC", "XT", "Upper middle income countries", "upper middle income"],
  ["LCN", "ZJ", "Latin America & Caribbean", "latin america", "lac"],
  ["SSF", "ZG", "Sub-Saharan Africa"],
  ["EAS", "Z4", "East Asia & Pacific"],
  ["ECS", "Z7", "Europe & Central Asia"],
  ["MEA", "ZQ", "Middle East & North Africa", "mena"],
  ["NAC", "XU", "North America"],
  ["SAS", "8S", "South Asia"],
  // The code StatCite's own ECCB series carry for the union. It has no ISO2
  // code. Until it was listed here it passed through as an unknown code, so
  // get_indicator called its absence an outage instead of naming the ECCB series.
  ["XCU", "", "Eastern Caribbean Currency Union", "eccu", "caribbean currency union"],
];

export const COUNTRIES: Country[] = [
  ...ROWS.map(([iso3, iso2, name]) => ({ iso3, iso2, name })),
  ...AGGREGATES.map(([iso3, iso2, name]) => ({ iso3, iso2, name, aggregate: true })),
];

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const byCode = new Map<string, Country>();
const byName = new Map<string, Country>();
for (const rows of [ROWS, AGGREGATES]) {
  const aggregate = rows === AGGREGATES;
  for (const [iso3, iso2, name, ...aliases] of rows) {
    const c: Country = aggregate ? { iso3, iso2, name, aggregate: true } : { iso3, iso2, name };
    byCode.set(iso3, c);
    if (iso2) byCode.set(iso2, c);
    byName.set(norm(name), c);
    // Name without parenthetical / comma qualifiers: "Korea, Rep." -> "korea rep", "Iran, Islamic Rep." etc.
    const short = norm(name.split(",")[0].split("(")[0]);
    if (short && !byName.has(short)) byName.set(short, c);
    for (const a of aliases) byName.set(norm(a), c);
  }
}

/**
 * HOW A NAME IS READ. resolveCountry below is the reader that has served since
 * 1.18: a code, an exact name, "&" for "and", a name inside the text or the
 * text inside a name, then one typo. countryInText reads a sentence with it,
 * longest phrase first. Everything changed since is data, in the four tables
 * here, or a check marked CHECK where it stands. To change what a text reads
 * as, add a row. A new rule has to pass test/audit-names.test.ts, which holds
 * every input a rule has broken before.
 */

/** Table 1. More ways of writing a name the tables above hold. Exact match only. */
const MORE_NAMES: Array<[iso3: string, ...names: string[]]> = [
  ["GBR", "u.k.", "united kingdom of great britain and northern ireland"],
  ["USA", "us's"],
  ["COD", "democratic republic of congo", "democratic republic congo", "dem rep congo", "dem rep of congo", "dem rep of the congo", "congo democratic republic", "congo democratic republic of", "congo democratic republic of the", "congo the democratic republic of the", "d.r. congo", "congo drc", "congo dr", "republic of congo kinshasa"],
  ["COG", "republic of congo", "rep of congo", "rep congo"],
  ["PRK", "korea north", "n korea", "dpr korea", "korea dpr", "dprk", "democratic people's republic of korea", "democratic peoples republic of korea", "democratic people's republic korea", "dem people's rep of korea", "korea democratic people's republic of", "korea d.p.r."],
  ["KOR", "korea south", "s korea", "korea republic of"],
  ["SSD", "s sudan"],
  ["ZAF", "s africa"],
  ["MKD", "n macedonia"],
  ["SAS", "s asia"],
  ["NAC", "n america", "north american"],
  ["LCN", "latin american", "latin america and the caribbean"],
  ["EGY", "egypt arab rep"],
  ["SOM", "somalia fed rep"],
  ["PRI", "puerto rico us"],
  ["NRU", "naoero"],
  ["HKG", "hong kong china", "hong kong sar", "china hong kong sar"],
  ["MAC", "macao china", "macau china", "macao sar", "macau sar", "china macao sar"],
  ["IRN", "islamic republic of iran", "iran islamic republic of"],
  ["TZA", "united republic of tanzania", "tanzania united republic of"],
  ["LAO", "lao people's democratic republic", "lao people's dem rep", "laos"],
  ["ASM", "am samoa"],
  ["FSM", "federated states of micronesia", "fed states of micronesia", "micronesia federated states of"],
  ["VGB", "british vi", "british v.i.", "uk virgin islands", "u.k. virgin islands", "virgin islands uk", "virgin islands british", "virgin is british"],
  ["VIR", "us vi", "american virgin islands", "virgin islands us", "virgin islands usa", "virgin islands of the united states", "us virgin is", "u.s. virgin is", "us virgin island", "u.s. virgin island", "virgin is u.s."],
  ["SXM", "st maarten", "saint maarten", "dutch st maarten", "dutch sint maarten", "dutch saint maarten", "st martin dutch part", "saint martin dutch part"],
  ["MAF", "french st martin", "french saint martin"],
  ["DOM", "dominican peso"],
  ["WSM", "western samoa"],
  ["GNQ", "eq guinea", "equator guinea"],
  ["ARE", "u.a.e.", "ua emirates"],
  ["RUS", "rus federation"],
  ["CHN", "pr china", "p.r. china"],
  ["MEX", "united mexican states"],
  ["TWN", "taiwan china"],
];

/**
 * Table 2. Adjectives that mean one economy and that the reader does not reach
 * by a typo of the name. "Jamaican" and "Nigerian" need no row. An adjective two
 * economies share ("Dominican", "Congolese") belongs in REFUSED.
 */
const DEMONYMS: Array<[iso3: string, ...words: string[]]> = [
  ["USA", "american", "americans"],
  ["GBR", "british", "briton", "britons"],
  ["NLD", "dutch"],
  ["OMN", "omani"],
  ["ARE", "emirati", "emiratis"],
  ["KOR", "korean", "south korean"],
  ["PRK", "north korean"],
];
for (const [iso3, ...names] of [...MORE_NAMES, ...DEMONYMS]) for (const a of names) byName.set(norm(a), byCode.get(iso3)!);

/**
 * Table 3. Texts that are refused, with the economies to suggest. Each names
 * two economies, or a place that is no economy here while one of its words is.
 * A text is refused only when it is the whole input, or the whole phrase read
 * out of a sentence: "Dominican Republic" and "Republic of Ireland" still read.
 * Do not add a name with one established meaning. "korea", "congo" and "guiana"
 * stay.
 */
const REFUSED = new Map<string, string[]>([
  ["virgin islands", ["VIR", "VGB"]],
  ["republic of china", ["TWN", "CHN"]],
  ["china republic of", ["TWN", "CHN"]],
  ["china republic", ["TWN", "CHN"]],
  ["dominican", ["DOM", "DMA"]],
  ["dominicans", ["DOM", "DMA"]],
  ["dominica republic", ["DMA", "DOM"]],
  ["st martin", ["MAF", "SXM"]],
  ["saint martin", ["MAF", "SXM"]],
  ["eastern caribbean", ["XCU"]],
  ["oecs", ["XCU"]],
  ["british guiana", ["GUY"]],
  ["dutch guiana", ["SUR"]],
  ["british honduras", ["BLZ"]],
  ["british west indies", ["LCN"]],
  ["british columbia", ["CAN"]],
  ["district of columbia", ["USA"]],
  ["dutch caribbean", ["ABW", "CUW", "SXM", "BES"]],
  ["dutch antilles", ["CUW", "SXM", "BES"]],
  ["netherlands antilles", ["CUW", "SXM", "BES"]],
  ["niger state", ["NER", "NGA"]],
  ["niger delta", ["NGA"]],
  ["new mexico", ["USA"]],
  ["new england", ["USA"]],
  ["new jersey", ["USA"]],
  ["jersey city", ["USA"]],
  ["new britain", ["PNG"]],
  ["northern ireland", ["GBR", "IRL"]],
  ["n ireland", ["GBR", "IRL"]],
  ["northern cyprus", ["CYP"]],
  ["n cyprus", ["CYP"]],
  ["n africa", ["MEA"]],
  ["western australia", ["AUS"]],
  ["south australia", ["AUS"]],
  ["south georgia", []],
  ["south china sea", []],
  ["east china sea", []],
  ["south america", ["LCN"]],
  ["south american", ["LCN"]],
  ["s america", ["LCN"]],
  ["central america", ["LCN"]],
  ["central american", ["LCN"]],
  ["african american", ["USA"]],
  ["caribbean american", ["USA"]],
  ["native american", ["USA"]],
  ["american indian", ["USA"]],
  ["west indian", ["LCN"]],
  ["west indies", ["LCN"]],
  ["british india", ["IND"]],
  ["british isles", ["GBR", "IRL"]],
  ["british empire", []],
  ["british somaliland", ["SOM"]],
  ["british malaya", ["MYS"]],
  ["british cameroons", ["CMR"]],
  ["british antarctic territory", []],
  ["british indian ocean territory", []],
  ["dutch east indies", ["IDN"]],
  ["korean peninsula", ["KOR", "PRK"]],
  ["korean war", ["KOR", "PRK"]],
  ["port of spain", ["TTO"]],
  ["pacific", ["EAS"]],
  ["caribbean", ["LCN"]],
  ["arab states", []],
  ["gulf states", []],
  ["island states", []],
  ["member states", []],
  ["independent states", []],
  ["indian ocean", []],
  ["gulf of mexico", []],
  ["gulf of guinea", []],
  ["gulf of oman", []],
]);
/** How REFUSED keys a text: without a leading "the" and without a possessive. */
const refusedKey = (n: string) => n.replace(/^the /, "").replace(/ s$/, "");

/**
 * Table 4. Everyday English that never names an economy. Each of these was read
 * as one, because it sits at the start of a name ("port" in Portugal, "king" in
 * United Kingdom) or is one letter from a name ("would" and World, "woman" and
 * Oman). The table stops only the two loose steps of resolveCountry. A code and
 * an exact name still read.
 */
const NOT_NAMES = new Set([
  // The start of a name.
  ..."port cost king bank part area state stat people islamic federation union high lower upper member members micro western northern".split(" "),
  ..."saint roman romani african green cook mart martin martini mayo anti bang berm bots came equator poly germ germane hung indo".split(" "),
  ..."luxe malt malts malty mars marsh marshal micron mold zeal mace maced para tome sing sloven solo soma lank lest tong tongs emir".split(" "),
  // One letter from a name.
  ..."would while child chill chime chide chive chicle chard chads ching chink chino chins begin benign hungry woman tiger".split(" "),
  ..."nicer niter nigher nigger franc francs prance trance fiance sedan samba samosa belie reunions taipan angora scuba inland".split(" "),
  ..."fenland gambit grenadine indie libra manta medico sepal noway pajama slain stain swain sprain spavin spawn nevi".split(" "),
  ..."conga wester isle isles".split(" "),
  // Two words that are one letter from a name.
  "be in", "to go", "i ran", "no way", "nor way", "ice and", "roman a", "malt a", "chin a", "green and", "oecs members", "book islands", "cool islands", "look islands",
  // Two words that sit inside a name: "a new" in Papua New Guinea, "and the"
  // in St. Vincent and the Grenadines, "in a" in Latin America.
  "a new", "a car", "the car", "and the", "and to", "and is", "and island", "and bar", "and her", "in a", "in america", "per middle",
  "man is", "man island", "land is", "bank a", "bank and", "shall is", "all is", "all island", "high in", "low in", "east a",
  "east no", "east nor", "east north", "united a", "sao to", "tome a", "tome and", "on is", "on island", "on islands", "a pacific", "and islands", "man islands",
  "land island", "land islands", "shall island", "shall islands", "all islands", "isle of",
]);

// Precomputed normalized names (avoids re-normalizing 230+ names per lookup).
// `sp` is the name with a space in front, for the word-start test.
const NORM_NAMES: Array<{ c: Country; n: string; sp: string }> = COUNTRIES.map((c) => ({ c, n: norm(c.name), sp: ` ${norm(c.name)}` }));
/** CHECK. The two rows added since 1.18, the currency union and St. Martin, are
 * read by code and exact name only. Matched loosely, their ordinary words
 * ("eastern", "currency", "union", "french", "part") changed older readings. */
const LOOSE_NAMES = NORM_NAMES.filter(({ c }) => c.iso3 !== "XCU" && c.iso3 !== "MAF");

/**
 * Resolve free text or a code to a country. Returns null when unknown.
 * strict mode (used by free-text search): no unknown-code pass-through, and
 * code matching only for inputs the caller supplied in UPPERCASE — so English
 * words like "in", "was", "gdp" never resolve to India/WAS/GDP.
 */
/** Words that qualify a state without naming a different one. Anything else
 * added to a country's name ("northern", "american", "british") is treated
 * as naming a different place. An allowlist rather than a denylist, so an
 * unforeseen modifier refuses instead of silently matching. */
const SAME_STATE_QUALIFIERS = new Set([
  "the", "of", "and", "republic", "kingdom", "state", "states", "commonwealth",
  "federal", "federation", "democratic", "people", "peoples", "s", "islamic",
  "socialist", "plurinational", "bolivarian", "principality", "grand", "duchy",
  "sultanate", "independent", "union", "government", "country",
]);

export function resolveCountry(input: string, opts: { strict?: boolean } = {}): Country | null {
  const raw = input.trim();
  if (!raw) return null;
  const upper = raw.toUpperCase();
  const codeAllowed = !opts.strict || raw === upper;
  if (codeAllowed && /^[A-Z0-9]{2,3}$/.test(upper) && byCode.has(upper)) return byCode.get(upper)!;
  const n = norm(raw);
  // Table 3. A text that names two economies, or another place, names none.
  if (REFUSED.has(refusedKey(n))) return null;
  if (byName.has(n)) return byName.get(n)!;
  // "Antigua & Barbuda" for "Antigua and Barbuda", and "Latin America and
  // Caribbean" for the World Bank's "Latin America & Caribbean". Tried only
  // after the plain reading misses, and only as a whole name.
  for (const alt of [norm(raw.replace(/&/g, " and ")), n.replace(/ and /g, " ")]) {
    if (byName.has(alt)) return byName.get(alt)!;
  }
  // Table 4. An everyday word skips the two loose steps below.
  // CHECK. A phrase with a full stop in it is a name cut short and is still
  // read: "High in. countries", "East A. & Pacific". One that ends on a whole
  // name was not cut: "in America." closes a sentence.
  const loose = !NOT_NAMES.has(n) || (n.includes(" ") && raw.includes(".") && !byName.has(n.slice(n.lastIndexOf(" ") + 1)));
  // Unambiguous substring match ("republic of ireland" -> ireland).
  //
  // Two directions, and they are not equally safe. A known name containing
  // the input ("ireland" inside "republic of ireland") only ever narrows. The
  // input containing a known name is where the damage was: "northern ireland"
  // contains "ireland" and "american samoa" contains "samoa", and both were
  // served the wrong country's official statistics under a real citation.
  // So that direction now requires every extra word to be a same-state
  // qualifier. A modifier naming a different place rejects the match and the
  // caller gets suggestions instead of a confident wrong answer.
  if (loose && n.length >= 4) {
    // CHECK. A single word has to start a word of the name. Anywhere inside it
    // was too loose: "rate" sat in "emirates", "omani" in "romania" and "many"
    // in "germany". "Kazakh" and "Emirates" still read, and so does a text of
    // two words or more wherever it sits, as before.
    const part = n.includes(" ") ? n : ` ${n}`;
    // CHECK. A possessive is never the start of the next word of a name:
    // "People's" is no reading of "Korea, Dem. People's Rep.".
    const owned = /['\u2019]s$/i.test(raw);
    const hits = LOOSE_NAMES.filter(({ n: cn, sp }) => {
      if (!owned && sp.includes(part)) return true;
      if (!n.includes(cn)) return false;
      // CHECK. An "s" straight before the name is an initial and never a
      // possessive: "debt of S. Sudan" is no reading of Sudan.
      if (` ${n}`.includes(` s ${cn}`)) return false;
      const known = new Set(cn.split(" "));
      const extra = n.split(" ").filter((t) => t && !known.has(t));
      return extra.every((t) => SAME_STATE_QUALIFIERS.has(t));
    });
    const uniq = [...new Set(hits.map((h) => h.c.iso3))];
    if (uniq.length === 1) return hits[0].c;
  }
  // Single-typo tolerance (edit distance 1, unique hit only): catches
  // "Jamiaca"/"Barbadoss" without ever guessing between near-neighbours —
  // an ambiguous fuzzy match returns null and the caller's error path
  // surfaces suggestCountries instead. Only runs after every exact route
  // failed, and only for inputs long enough that one edit is a typo rather
  // than a different word (>= 5 chars).
  if (loose && n.length >= 5) {
    const hits = LOOSE_NAMES.filter(({ n: cn }) => Math.abs(cn.length - n.length) <= 1 && editDistanceLeq1(n, cn));
    const uniq = [...new Set(hits.map((h) => h.c.iso3))];
    if (uniq.length === 1) return hits[0].c;
  }
  // CHECK. A possessive that nothing above read is read without its ending,
  // once: "Bosnia's", "Cook Is.'s". The rest is tried as a name, never as a code.
  if (n.endsWith(" s") && !n.endsWith(" s s")) return resolveCountry(n.slice(0, -2), { strict: true });
  // CHECK. So is a leading "the": "the US", "the U.K.". Only for a whole input.
  // In a sentence "the UK" would be read two words at a time, ahead of a name
  // before it, and the loop below reads "UK" by itself anyway.
  if (!opts.strict && /^the\s+\S/i.test(raw)) return resolveCountry(raw.replace(/^the\s+/i, ""), { strict: true });
  // Pass through plausible ISO codes the map may not know — the upstream validates.
  if (!opts.strict && /^[A-Z]{3}$/.test(upper)) {
    return { iso3: upper, iso2: upper.slice(0, 2), name: upper, unverified: true };
  }
  return null;
}

/** Names of five words or more, which the four-word run below cannot hold. */
const LONG_NAMES = [...byName].filter(([n]) => n.split(" ").length > 4).map(([n, c]) => ({ words: n.split(" "), c }));

/** The long name that holds pieces i to i+n-1, if the text spells one out. */
function longNameAround(pieces: string[], i: number, n: number): Country | null {
  const words: string[] = [];
  const from: number[] = [];
  pieces.forEach((p, k) => { for (const w of norm(p).split(" ")) if (w) { words.push(w); from.push(k); } });
  for (const { words: name, c } of LONG_NAMES) {
    for (let s = 0; s + name.length <= words.length && from[s] <= i; s++) {
      if (from[s + name.length - 1] >= i + n - 1 && name.every((w, k) => words[s + k] === w)) return c;
    }
  }
  return null;
}

/** Marks that end one name and start the next thing: dashes, slashes, a pipe,
 * brackets, double quotes, a comma, a colon, a semicolon, "=" and a question
 * mark with text after it. A dot, an apostrophe and "&" sit inside names
 * ("U.S.", "Cote d'Ivoire") and stay. */
const NAME_BREAKS = /[\u2014\u2013\/\\|()[\]{}<>"\u201c\u201d,:;=]+|\?+(?=[^\s?])/;

/** Codes that are also plain English. */
const CODE_WORDS = /\b(?:AM|AND|ARE|AS|AT|BE|BY|CAN|DO|IN|IS|IT|ME|MY|NO|PER|SO|TO)\b/g;

/** A hyphen joins one name ("Guinea-Bissau", "Timor-L.") or parts two things
 * ("US-China", "Samoa-GDP"). It joins when the hyphenated text is a name the
 * tables hold, whole or cut short. */
function oneName(text: string): boolean {
  const c = resolveCountry(text, { strict: true });
  const n = norm(text);
  return !!c && (byName.get(n) === c || norm(c.name).includes(n));
}

/**
 * The economy a sentence names, or null. This is the search loop of 1.18: the
 * first 12 words, every run of up to four of them, longest run first and
 * leftmost first, each read by resolveCountry in strict mode. The checks added
 * since are marked.
 */
export function countryInText(query: string): Country | null {
  // CHECK. In a query typed all in capitals, "IN" is a word before it is India:
  // "INFLATION IN JAMAICA", "GDP PER CAPITA BARBADOS". When nothing else in it
  // names an economy, such a word is a code only where a code would stand, first
  // or last: "GDP IN CAN" is Canada, and "DEBT TO GDP" is not Tonga.
  if (/[a-z]/.test(query)) return readText(query);
  const plain = readText(query.replace(CODE_WORDS, (w) => w.toLowerCase()));
  if (plain) return plain;
  const words = query.split(/\s+/).filter((w) => w && !/^\W*(19|20)\d\d\W*$/.test(w));
  return readText(words.map((w, i) => (i === 0 || i === words.length - 1 ? w : w.replace(CODE_WORDS, (x) => x.toLowerCase()))).join(" "));
}

function readText(query: string): Country | null {
  const words = query.split(/\s+/).filter(Boolean).slice(0, 12);
  // CHECK. At each length the words are read whole, as before, and then cut at
  // NAME_BREAKS and at a hyphen that parts two things, so "Samoa—GDP",
  // "Montserrat-Jamaica trade" and "Islands[1]" end where the name ends. A
  // hyphenated word in capitals is lowered first, so "RE-EXPORTS" holds no code
  // for Reunion. "US-China" keeps its code.
  const pieces: string[] = [];
  for (const word of words) {
    const shouted = word.includes("-") && word === word.toUpperCase();
    for (const part of word.split(NAME_BREAKS)) {
      const cut = part.includes("-") && !oneName(part) ? part.split("-") : [part];
      for (const p of cut) if (p && !/^['\u2019]s$/i.test(p) && pieces.length < 16) pieces.push(shouted ? p.toLowerCase() : p);
    }
  }
  const lists = pieces.join(" ") === words.join(" ") ? [words] : [words, pieces];
  const dead = lists.map((list) => list.map(() => false));
  for (let n = 4; n >= 1; n--) {
    for (const [l, list] of lists.entries()) {
      for (let i = 0; i + n <= list.length; i++) {
        if (dead[l].slice(i, i + n).includes(true)) continue;
        const cand = list.slice(i, i + n).join(" ");
        if (cand.length < 2) continue;
        // CHECK. A refused phrase is not read again one word at a time, or
        // "Northern Ireland" would come back as Ireland.
        if (n > 1 && REFUSED.has(norm(cand).replace(/ s$/, ""))) { dead[l].fill(true, i, i + n); continue; }
        const c = resolveCountry(cand, { strict: true });
        // CHECK. A run inside a longer name the text spells out reads as that
        // name: "Republic of the Congo" in "Democratic Republic of the Congo".
        if (c) return longNameAround(list, i, n) ?? c;
      }
    }
  }
  return null;
}

/** True when a and b are within one insertion, deletion, substitution, or
 * adjacent transposition of each other (Damerau-Levenshtein <= 1), without
 * building a full DP matrix — O(n) for the only case we need. */
function editDistanceLeq1(a: string, b: string): boolean {
  if (a === b) return true;
  const [s, t] = a.length <= b.length ? [a, b] : [b, a];
  if (t.length - s.length > 1) return false;
  if (s.length === t.length) {
    // substitution or adjacent transposition
    let i = 0;
    while (i < s.length && s[i] === t[i]) i++;
    if (i === s.length) return true;
    if (s.slice(i + 1) === t.slice(i + 1)) return true; // one substitution
    return s[i] === t[i + 1] && s[i + 1] === t[i] && s.slice(i + 2) === t.slice(i + 2); // transposition
  }
  // one insertion in t
  let i = 0;
  while (i < s.length && s[i] === t[i]) i++;
  return s.slice(i) === t.slice(i + 1);
}

/** The UN OHRLLS Small Island Developing States list (39 states, as published
 * at un.org/ohrlls/content/small-island-developing-states; verified 2026-08-08).
 * StatCite groups these for the SIDS coverage surfaces — a data-availability
 * grouping only, never a ranking. Note Cook Islands and Niue appear on the
 * OHRLLS list; upstream data coverage varies by source. */
export const SIDS_ISO3: ReadonlySet<string> = new Set([
  "ATG", "BHS", "BRB", "BLZ", "CPV", "COM", "COK", "CUB", "DMA", "DOM",
  "FJI", "GRD", "GNB", "GUY", "HTI", "JAM", "KIR", "MDV", "MHL", "FSM",
  "MUS", "NRU", "NIU", "PLW", "PNG", "WSM", "STP", "SGP", "KNA", "LCA",
  "VCT", "SYC", "SLB", "SUR", "TLS", "TON", "TTO", "TUV", "VUT",
]);

/** SIDS members that resolve in the country table, with names — powers the
 * statcite://registry/sids resource and the site's coverage page build. */
export function sidsCountries(): Country[] {
  return [...SIDS_ISO3].map((iso3) => byCode.get(iso3)).filter((c): c is Country => Boolean(c));
}

/** Suggestions for error messages when a country string fails to resolve. */
export function suggestCountries(input: string, limit = 5): string[] {
  const whole = norm(input);
  if (!whole) return [];
  const label = (c: Country) => `${c.name} (${c.iso3})`;
  // Table 3 says which economies a refused text could mean.
  const meant = REFUSED.get(refusedKey(whole));
  if (meant?.length) return meant.slice(0, limit).map((iso3) => label(byCode.get(iso3)!));
  // Words most names share say nothing: "the" alone matched the Netherlands.
  const n = whole.split(" ").filter((t) => !["the", "and", "of", "republic"].includes(t)).join(" ") || whole;
  const scored = NORM_NAMES.map(({ c, n: cn }) => {
    let score = 0;
    // One typo away from the whole name beats a shared prefix, so "Austrlia"
    // offers Australia and Austria rather than one of them.
    if (n.length >= 5 && Math.abs(cn.length - n.length) <= 1 && editDistanceLeq1(n, cn)) score = 4;
    else if (cn.startsWith(n) || n.startsWith(cn)) score = 3;
    else if (cn.includes(n) || n.includes(cn)) score = 2;
    else {
      const tokens = n.split(" ");
      score = tokens.some((t) => t.length > 2 && cn.includes(t)) ? 1 : 0;
    }
    return { c, score };
  })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  return scored.map((x) => label(x.c));
}
