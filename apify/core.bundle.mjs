// ../server/src/core/types.ts
var bankFutureNote = (period) => `The ECCB shades ${period} as future data on this table and does not define the term, so do not treat it as a final figure.`;
var isBankFutureNote = (note) => /^The ECCB shades \S+ as future data/.test(note ?? "");
var ToolError = class extends Error {
  details;
  code;
  constructor(message, details, code) {
    super(message);
    this.name = "ToolError";
    this.details = details;
    this.code = code;
  }
};
function nowIso(ctx) {
  return (ctx.now ? ctx.now() : /* @__PURE__ */ new Date()).toISOString();
}
function citeCtx(ctx, copiedAt) {
  return copiedAt ? { ...ctx, now: () => copiedAt } : ctx;
}
function today(ctx) {
  return nowIso(ctx).slice(0, 10);
}

// ../server/src/core/copies.ts
var COPY_MAX_AGE_MS = 7 * 24 * 3600 * 1e3;
var COPY_MAX_CHARS = 512 * 1024;
var copied = /* @__PURE__ */ new WeakMap();
function markCopy(data, savedAt) {
  if (data && typeof data === "object") copied.set(data, savedAt);
}
function copyDateOf(data) {
  const at = data && typeof data === "object" ? copied.get(data) : void 0;
  return at === void 0 ? void 0 : new Date(at);
}
function storedCopyNote(source, copiedAt) {
  return `${source} did not answer this request, so this is the copy StatCite read from it on ${copiedAt.toISOString().slice(0, 10)}. A later revision would not show here. Ask again once the source is back for its current figure.`;
}

// ../server/src/core/countries.ts
var INSEE = (dep) => ({
  publisher: "INSEE, the French national statistical institute",
  publisherUrl: `https://www.insee.fr/fr/statistiques/2011101?geo=DEP-${dep}`
});
var FRANCE = {
  parentIso3: "FRA",
  parentName: "France",
  relation: "an overseas department of France"
};
var INTEGRATED_TERRITORIES = {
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
    publisherUrl: "https://www.cbs.nl/en-gb/dossier/caribbean-netherlands"
  }
};
function integratedTerritoryNote(iso3, name) {
  const t = INTEGRATED_TERRITORIES[iso3.toUpperCase()];
  if (!t) return void 0;
  const note = `${name} is ${t.relation}, so the international sources this service draws on report it inside ${t.parentName} rather than as a separate economy. This is a coverage fact, not a lookup failure. Figures for ${name} itself are published by ${t.publisher}, at ${t.publisherUrl}. A snapshot for the parent state is available with country="${t.parentName}".`;
  return note.charAt(0).toUpperCase() + note.slice(1);
}
var ROWS = [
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
  ["REU", "RE", "Reunion", "r\xE9union"],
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
  ["CIV", "CI", "Cote d'Ivoire", "ivory coast", "c\xF4te d'ivoire"],
  ["HRV", "HR", "Croatia"],
  ["CUB", "CU", "Cuba"],
  ["CUW", "CW", "Curacao", "cura\xE7ao"],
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
  ["STP", "ST", "Sao Tome and Principe", "s\xE3o tom\xE9 and pr\xEDncipe"],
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
  ["TUR", "TR", "Turkiye", "turkey", "t\xFCrkiye"],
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
  ["ZWE", "ZW", "Zimbabwe"]
];
var AGGREGATES = [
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
  ["XCU", "", "Eastern Caribbean Currency Union", "eccu", "caribbean currency union"]
];
var COUNTRIES = [
  ...ROWS.map(([iso3, iso2, name]) => ({ iso3, iso2, name })),
  ...AGGREGATES.map(([iso3, iso2, name]) => ({ iso3, iso2, name, aggregate: true }))
];
var norm = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
var byCode = /* @__PURE__ */ new Map();
var byName = /* @__PURE__ */ new Map();
for (const rows of [ROWS, AGGREGATES]) {
  const aggregate = rows === AGGREGATES;
  for (const [iso3, iso2, name, ...aliases] of rows) {
    const c = aggregate ? { iso3, iso2, name, aggregate: true } : { iso3, iso2, name };
    byCode.set(iso3, c);
    if (iso2) byCode.set(iso2, c);
    byName.set(norm(name), c);
    const short = norm(name.split(",")[0].split("(")[0]);
    if (short && !byName.has(short)) byName.set(short, c);
    for (const a of aliases) byName.set(norm(a), c);
  }
}
var MORE_NAMES = [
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
  ["TWN", "taiwan china"]
];
var DEMONYMS = [
  ["USA", "american", "americans"],
  ["GBR", "british", "briton", "britons"],
  ["NLD", "dutch"],
  ["OMN", "omani"],
  ["ARE", "emirati", "emiratis"],
  ["KOR", "korean", "south korean"],
  ["PRK", "north korean"]
];
for (const [iso3, ...names] of [...MORE_NAMES, ...DEMONYMS]) for (const a of names) byName.set(norm(a), byCode.get(iso3));
var REFUSED = /* @__PURE__ */ new Map([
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
  ["gulf of oman", []]
]);
var refusedKey = (n) => n.replace(/^the /, "").replace(/ s$/, "");
var NOT_NAMES = /* @__PURE__ */ new Set([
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
  "be in",
  "to go",
  "i ran",
  "no way",
  "nor way",
  "ice and",
  "roman a",
  "malt a",
  "chin a",
  "green and",
  "oecs members",
  "book islands",
  "cool islands",
  "look islands",
  // Two words that sit inside a name: "a new" in Papua New Guinea, "and the"
  // in St. Vincent and the Grenadines, "in a" in Latin America.
  "a new",
  "a car",
  "the car",
  "and the",
  "and to",
  "and is",
  "and island",
  "and bar",
  "and her",
  "in a",
  "in america",
  "per middle",
  "man is",
  "man island",
  "land is",
  "bank a",
  "bank and",
  "shall is",
  "all is",
  "all island",
  "high in",
  "low in",
  "east a",
  "east no",
  "east nor",
  "east north",
  "united a",
  "sao to",
  "tome a",
  "tome and",
  "on is",
  "on island",
  "on islands",
  "a pacific",
  "and islands",
  "man islands",
  "land island",
  "land islands",
  "shall island",
  "shall islands",
  "all islands",
  "isle of"
]);
var NORM_NAMES = COUNTRIES.map((c) => ({ c, n: norm(c.name), sp: ` ${norm(c.name)}` }));
var LOOSE_NAMES = NORM_NAMES.filter(({ c }) => c.iso3 !== "XCU" && c.iso3 !== "MAF");
var SAME_STATE_QUALIFIERS = /* @__PURE__ */ new Set([
  "the",
  "of",
  "and",
  "republic",
  "kingdom",
  "state",
  "states",
  "commonwealth",
  "federal",
  "federation",
  "democratic",
  "people",
  "peoples",
  "s",
  "islamic",
  "socialist",
  "plurinational",
  "bolivarian",
  "principality",
  "grand",
  "duchy",
  "sultanate",
  "independent",
  "union",
  "government",
  "country"
]);
function resolveCountry(input, opts = {}) {
  const raw = input.trim();
  if (!raw) return null;
  const upper = raw.toUpperCase();
  const codeAllowed = !opts.strict || raw === upper;
  if (codeAllowed && /^[A-Z0-9]{2,3}$/.test(upper) && byCode.has(upper)) return byCode.get(upper);
  const n = norm(raw);
  if (REFUSED.has(refusedKey(n))) return null;
  if (byName.has(n)) return byName.get(n);
  for (const alt of [norm(raw.replace(/&/g, " and ")), n.replace(/ and /g, " ")]) {
    if (byName.has(alt)) return byName.get(alt);
  }
  const loose = !NOT_NAMES.has(n) || n.includes(" ") && raw.includes(".") && !byName.has(n.slice(n.lastIndexOf(" ") + 1));
  if (loose && n.length >= 4) {
    const part = n.includes(" ") ? n : ` ${n}`;
    const owned = /['\u2019]s$/i.test(raw);
    const hits = LOOSE_NAMES.filter(({ n: cn, sp }) => {
      if (!owned && sp.includes(part)) return true;
      if (!n.includes(cn)) return false;
      if (` ${n}`.includes(` s ${cn}`)) return false;
      const known = new Set(cn.split(" "));
      const extra = n.split(" ").filter((t) => t && !known.has(t));
      return extra.every((t) => SAME_STATE_QUALIFIERS.has(t));
    });
    const uniq = [...new Set(hits.map((h) => h.c.iso3))];
    if (uniq.length === 1) return hits[0].c;
  }
  if (loose && n.length >= 5) {
    const hits = LOOSE_NAMES.filter(({ n: cn }) => Math.abs(cn.length - n.length) <= 1 && editDistanceLeq1(n, cn));
    const uniq = [...new Set(hits.map((h) => h.c.iso3))];
    if (uniq.length === 1) return hits[0].c;
  }
  if (n.endsWith(" s") && !n.endsWith(" s s")) return resolveCountry(n.slice(0, -2), { strict: true });
  if (!opts.strict && /^the\s+\S/i.test(raw)) return resolveCountry(raw.replace(/^the\s+/i, ""), { strict: true });
  if (!opts.strict && /^[A-Z]{3}$/.test(upper)) {
    return { iso3: upper, iso2: upper.slice(0, 2), name: upper, unverified: true };
  }
  return null;
}
var LONG_NAMES = [...byName].filter(([n]) => n.split(" ").length > 4).map(([n, c]) => ({ words: n.split(" "), c }));
function longNameAround(pieces, i, n) {
  const words = [];
  const from = [];
  pieces.forEach((p, k) => {
    for (const w of norm(p).split(" ")) if (w) {
      words.push(w);
      from.push(k);
    }
  });
  for (const { words: name, c } of LONG_NAMES) {
    for (let s = 0; s + name.length <= words.length && from[s] <= i; s++) {
      if (from[s + name.length - 1] >= i + n - 1 && name.every((w, k) => words[s + k] === w)) return c;
    }
  }
  return null;
}
var NAME_BREAKS = /[\u2014\u2013\/\\|()[\]{}<>"\u201c\u201d,:;=]+|\?+(?=[^\s?])/;
var CODE_WORDS = /\b(?:AM|AND|ARE|AS|AT|BE|BY|CAN|DO|IN|IS|IT|ME|MY|NO|PER|SO|TO)\b/g;
function oneName(text) {
  const c = resolveCountry(text, { strict: true });
  const n = norm(text);
  return !!c && (byName.get(n) === c || norm(c.name).includes(n));
}
function countryInText(query) {
  if (/[a-z]/.test(query)) return readText(query);
  const plain = readText(query.replace(CODE_WORDS, (w) => w.toLowerCase()));
  if (plain) return plain;
  const words = query.split(/\s+/).filter((w) => w && !/^\W*(19|20)\d\d\W*$/.test(w));
  return readText(words.map((w, i) => i === 0 || i === words.length - 1 ? w : w.replace(CODE_WORDS, (x) => x.toLowerCase())).join(" "));
}
function readText(query) {
  const words = query.split(/\s+/).filter(Boolean).slice(0, 12);
  const pieces = [];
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
        if (n > 1 && REFUSED.has(norm(cand).replace(/ s$/, ""))) {
          dead[l].fill(true, i, i + n);
          continue;
        }
        const c = resolveCountry(cand, { strict: true });
        if (c) return longNameAround(list, i, n) ?? c;
      }
    }
  }
  return null;
}
function editDistanceLeq1(a, b) {
  if (a === b) return true;
  const [s, t] = a.length <= b.length ? [a, b] : [b, a];
  if (t.length - s.length > 1) return false;
  if (s.length === t.length) {
    let i2 = 0;
    while (i2 < s.length && s[i2] === t[i2]) i2++;
    if (i2 === s.length) return true;
    if (s.slice(i2 + 1) === t.slice(i2 + 1)) return true;
    return s[i2] === t[i2 + 1] && s[i2 + 1] === t[i2] && s.slice(i2 + 2) === t.slice(i2 + 2);
  }
  let i = 0;
  while (i < s.length && s[i] === t[i]) i++;
  return s.slice(i) === t.slice(i + 1);
}
function suggestCountries(input, limit = 5) {
  const whole = norm(input);
  if (!whole) return [];
  const label = (c) => `${c.name} (${c.iso3})`;
  const meant = REFUSED.get(refusedKey(whole));
  if (meant?.length) return meant.slice(0, limit).map((iso3) => label(byCode.get(iso3)));
  const n = whole.split(" ").filter((t) => !["the", "and", "of", "republic"].includes(t)).join(" ") || whole;
  const scored = NORM_NAMES.map(({ c, n: cn }) => {
    let score = 0;
    if (n.length >= 5 && Math.abs(cn.length - n.length) <= 1 && editDistanceLeq1(n, cn)) score = 4;
    else if (cn.startsWith(n) || n.startsWith(cn)) score = 3;
    else if (cn.includes(n) || n.includes(cn)) score = 2;
    else {
      const tokens = n.split(" ");
      score = tokens.some((t) => t.length > 2 && cn.includes(t)) ? 1 : 0;
    }
    return { c, score };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, limit);
  return scored.map((x) => label(x.c));
}

// ../server/src/core/indicators.ts
var INDICATORS = [
  {
    key: "gdp_growth",
    label: "GDP growth (annual %)",
    unit: "% (annual, real)",
    kind: "percent",
    wb: "NY.GDP.MKTP.KD.ZG",
    datamapper: ["NGDP_RPCH", "WEO"],
    dbnomics: ["IMF", "WEO:latest", "{ISO3}.NGDP_RPCH.pcent_change"],
    synonyms: ["real gdp growth", "economic growth", "growth rate", "gdp growth rate", "recession"]
  },
  {
    key: "gdp_current_usd",
    label: "GDP (current US$)",
    unit: "current US$",
    kind: "level",
    wb: "NY.GDP.MKTP.CD",
    synonyms: ["gdp", "nominal gdp", "gross domestic product", "size of economy", "gdp in dollars"]
  },
  {
    key: "gdp_per_capita_usd",
    label: "GDP per capita (current US$)",
    unit: "current US$",
    kind: "level",
    wb: "NY.GDP.PCAP.CD",
    synonyms: ["gdp per capita", "income per person", "gdp per head", "gdp per capita in us dollars"]
  },
  {
    key: "gdp_per_capita_ppp",
    label: "GDP per capita, PPP (current international $)",
    unit: "current international $ (PPP)",
    kind: "level",
    wb: "NY.GDP.PCAP.PP.CD",
    synonyms: ["gdp per capita ppp", "ppp per capita", "purchasing power parity per capita"]
  },
  {
    key: "gni_per_capita_atlas",
    label: "GNI per capita, Atlas method (current US$)",
    unit: "current US$",
    kind: "level",
    wb: "NY.GNP.PCAP.CD",
    synonyms: ["gni per capita", "atlas method", "income classification"],
    notes: "The World Bank uses this series for its income-group classifications."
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
    notes: "Annual-average CPI inflation. Note: year-end (Dec/Dec) inflation, used by some governments, can differ noticeably."
  },
  {
    key: "cpi_index",
    label: "Consumer price index (2010 = 100)",
    unit: "index, 2010 = 100",
    kind: "index",
    wb: "FP.CPI.TOTL",
    fred: "CPIAUCSL",
    synonyms: ["cpi", "consumer price index", "price level", "price index"]
  },
  {
    key: "gdp_deflator_growth",
    label: "Inflation, GDP deflator (annual %)",
    unit: "%",
    kind: "percent",
    wb: "NY.GDP.DEFL.KD.ZG",
    synonyms: ["gdp deflator", "deflator inflation"]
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
    notes: "ILO modeled estimates; national definitions may differ from officially published national rates."
  },
  {
    key: "labor_force_participation",
    label: "Labor force participation rate (% of population 15+, modeled ILO)",
    unit: "% of population ages 15+",
    kind: "percent",
    wb: "SL.TLF.CACT.ZS",
    modeled: true,
    synonyms: ["labor force participation", "labour force participation", "labour force", "participation rate", "workforce participation", "lfpr", "labor force", "labour force"]
  },
  {
    key: "population",
    label: "Population, total",
    unit: "people",
    kind: "level",
    wb: "SP.POP.TOTL",
    synonyms: ["population", "number of people", "inhabitants", "how many people", "people living"]
  },
  {
    key: "population_growth",
    label: "Population growth (annual %)",
    unit: "%",
    kind: "percent",
    wb: "SP.POP.GROW",
    synonyms: ["population growth", "population growth rate"]
  },
  {
    key: "current_account_gdp",
    label: "Current account balance (% of GDP)",
    unit: "% of GDP",
    kind: "percent",
    wb: "BN.CAB.XOKA.GD.ZS",
    datamapper: ["BCA_NGDPD", "WEO"],
    dbnomics: ["IMF", "WEO:latest", "{ISO3}.BCA_NGDPD.pcent_gdp"],
    synonyms: ["current account", "current account balance", "external balance", "bop current account"]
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
    notes: "Primary source is the IMF WEO general government gross debt series; the World Bank WDI series covers central government only and is patchier."
  },
  {
    key: "fiscal_balance_gdp",
    label: "General government net lending/borrowing (% of GDP)",
    unit: "% of GDP",
    kind: "percent",
    datamapper: ["GGXCNL_NGDP", "WEO"],
    dbnomics: ["IMF", "WEO:latest", "{ISO3}.GGXCNL_NGDP.pcent_gdp"],
    synonyms: ["fiscal balance", "budget balance", "fiscal deficit", "budget deficit", "budget surplus", "government balance", "net lending", "public deficit", "primary balance"],
    notes: "Negative values indicate a fiscal deficit."
  },
  {
    key: "govt_revenue_gdp",
    label: "General government revenue (% of GDP)",
    unit: "% of GDP",
    kind: "percent",
    datamapper: ["GGR_G01_GDP_PT", "FM"],
    dbnomics: ["IMF", "WEO:latest", "{ISO3}.GGR_NGDP.pcent_gdp"],
    synonyms: ["government revenue", "revenue to gdp", "fiscal revenue"]
  },
  {
    key: "govt_expenditure_gdp",
    label: "General government total expenditure (% of GDP)",
    unit: "% of GDP",
    kind: "percent",
    datamapper: ["G_X_G01_GDP_PT", "FM"],
    dbnomics: ["IMF", "WEO:latest", "{ISO3}.GGX_NGDP.pcent_gdp"],
    synonyms: ["government spending", "government expenditure", "public spending"]
  },
  {
    key: "tax_revenue_gdp",
    label: "Tax revenue (% of GDP)",
    unit: "% of GDP",
    kind: "percent",
    wb: "GC.TAX.TOTL.GD.ZS",
    synonyms: ["tax revenue", "tax to gdp", "tax burden", "taxation"]
  },
  {
    key: "trade_gdp",
    label: "Trade (% of GDP)",
    unit: "% of GDP",
    kind: "percent",
    wb: "NE.TRD.GNFS.ZS",
    synonyms: ["trade openness", "trade to gdp", "openness"],
    notes: "Sum of exports and imports of goods and services over GDP."
  },
  {
    key: "exports_gdp",
    label: "Exports of goods and services (% of GDP)",
    unit: "% of GDP",
    kind: "percent",
    wb: "NE.EXP.GNFS.ZS",
    synonyms: ["exports", "export share", "exported", "exporting", "exporters"]
  },
  {
    key: "imports_gdp",
    label: "Imports of goods and services (% of GDP)",
    unit: "% of GDP",
    kind: "percent",
    wb: "NE.IMP.GNFS.ZS",
    synonyms: ["imports", "import share", "imported", "importing", "importers"]
  },
  {
    key: "fdi_inflows_gdp",
    label: "Foreign direct investment, net inflows (% of GDP)",
    unit: "% of GDP",
    kind: "percent",
    wb: "BX.KLT.DINV.WD.GD.ZS",
    synonyms: ["fdi", "foreign direct investment", "fdi inflows"]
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
      sourceUrl: "https://data.bis.org/topics/CBPOL"
    },
    synonyms: ["policy rate", "interest rate", "central bank rate", "base rate", "fed funds", "bank rate", "monetary policy rate"],
    notes: "BIS central bank policy rates. The rate that best captures each monetary authority's policy stance. Monthly. Coverage is the 49 economies the BIS compiles (enumerated from the dataflow itself, including the euro area); economies outside that set return an honest no-published-data response rather than a substitute."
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
      sourceUrl: "https://data.ecb.europa.eu/data/datasets/HICP/HICP.M.U2.N.000000.4D0.ANR"
    },
    synonyms: ["hicp", "euro area inflation", "eurozone inflation", "harmonised inflation", "eur inflation", "harmonised index of consumer prices"],
    notes: `Monthly euro-area harmonised inflation from the ECB's current HICP dataflow. Euro-area aggregate only (request with country="euro area"); for national annual CPI use inflation_cpi.`
  },
  {
    key: "tourism_receipts_exports",
    label: "International tourism, receipts (% of total exports)",
    unit: "% of total exports",
    kind: "percent",
    wb: "ST.INT.RCPT.XP.ZS",
    synonyms: ["tourism receipts", "tourism exports", "tourism share of exports", "tourism dependence", "tourism revenue", "revenue from tourism", "tourism share"],
    notes: "A headline exposure measure for tourism-dependent economies (most small island developing states). Coverage is sparse and the World Bank series currently ends in 2020, with no value published for any economy after that, so latest_only returns each economy's own last reported year, which for some is over a decade old. Where that year is 2020, the value reflects the pandemic collapse in travel rather than a normal level."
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
    notes: "World Bank International Debt Statistics; reported for low- and middle-income economies (high-income economies are not covered by IDS)."
  },
  {
    key: "external_debt_service_usd",
    label: "Total debt service on external debt (TDS, current US$)",
    unit: "current US$",
    kind: "level",
    wb: "DT.TDS.DECT.CD",
    synonyms: ["debt service", "external debt service", "debt repayments"],
    notes: "World Bank International Debt Statistics; low- and middle-income economies only."
  },
  {
    key: "debt_service_exports_pct",
    label: "Total debt service (% of exports of goods, services and primary income)",
    unit: "% of exports",
    kind: "percent",
    wb: "DT.TDS.DECT.EX.ZS",
    synonyms: ["debt service ratio", "debt service to exports", "debt burden", "debt servicing"],
    notes: "World Bank International Debt Statistics; the classic debt-burden ratio for low- and middle-income economies."
  },
  {
    key: "remittances_gdp",
    label: "Personal remittances, received (% of GDP)",
    unit: "% of GDP",
    kind: "percent",
    wb: "BX.TRF.PWKR.DT.GD.ZS",
    synonyms: ["remittances", "remittance inflows"]
  },
  {
    key: "gross_capital_formation_gdp",
    label: "Gross capital formation (% of GDP)",
    unit: "% of GDP",
    kind: "percent",
    wb: "NE.GDI.TOTL.ZS",
    synonyms: ["investment rate", "capital formation", "gross investment"]
  },
  {
    key: "gross_savings_gdp",
    label: "Gross savings (% of GDP)",
    unit: "% of GDP",
    kind: "percent",
    wb: "NY.GNS.ICTR.ZS",
    synonyms: ["savings rate", "gross savings", "national savings"]
  },
  {
    key: "official_fx_rate",
    label: "Official exchange rate (LCU per US$, period average)",
    unit: "LCU per US$",
    kind: "rate",
    wb: "PA.NUS.FCRF",
    synonyms: ["exchange rate", "official exchange rate", "currency rate", "lcu per usd"]
  },
  {
    key: "reserves_months_imports",
    label: "Total reserves in months of imports",
    unit: "months of imports",
    kind: "level",
    wb: "FI.RES.TOTL.MO",
    synonyms: ["reserves", "import cover", "foreign reserves months"]
  },
  {
    key: "reserves_total_usd",
    label: "Total reserves (includes gold, current US$)",
    unit: "current US$",
    kind: "level",
    wb: "FI.RES.TOTL.CD",
    synonyms: ["total reserves", "foreign exchange reserves", "fx reserves"]
  },
  {
    key: "lending_rate",
    label: "Lending interest rate (%)",
    unit: "%",
    kind: "percent",
    wb: "FR.INR.LEND",
    synonyms: ["lending rate", "loan rate", "bank lending rate"]
  },
  {
    key: "deposit_rate",
    label: "Deposit interest rate (%)",
    unit: "%",
    kind: "percent",
    wb: "FR.INR.DPST",
    synonyms: ["deposit rate", "savings rate interest"]
  },
  {
    key: "real_interest_rate",
    label: "Real interest rate (%)",
    unit: "%",
    kind: "percent",
    wb: "FR.INR.RINR",
    synonyms: ["real interest rate"]
  },
  {
    key: "broad_money_gdp",
    label: "Broad money (% of GDP)",
    unit: "% of GDP",
    kind: "percent",
    wb: "FM.LBL.BMNY.GD.ZS",
    synonyms: ["broad money", "m2 to gdp", "money supply"]
  },
  {
    key: "gini",
    label: "Gini index",
    unit: "index (0\u2013100)",
    kind: "index",
    wb: "SI.POV.GINI",
    synonyms: ["gini", "gini coefficient", "inequality", "income inequality"],
    notes: "Survey-based; available only for survey years, often with multi-year gaps."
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
    notes: "Survey-based international poverty line, rebased by the World Bank to $3.00 a day in 2021 PPP. Rates on this line cannot be compared with rates published under the earlier $2.15 a day, 2017 PPP line. Sparse for many countries."
  },
  {
    key: "life_expectancy",
    label: "Life expectancy at birth, total (years)",
    unit: "years",
    kind: "years",
    wb: "SP.DYN.LE00.IN",
    synonyms: ["life expectancy", "longevity", "lifespan"]
  },
  {
    key: "urban_population_share",
    label: "Urban population (% of total population)",
    unit: "% of population",
    kind: "percent",
    wb: "SP.URB.TOTL.IN.ZS",
    synonyms: ["urbanization", "urbanisation", "urban population", "urban share"]
  },
  // ——— US higher-frequency series (FRED; require FRED_API_KEY) ———
  {
    key: "us_fed_funds_rate",
    label: "US federal funds effective rate (monthly, %)",
    unit: "%",
    kind: "percent",
    fred: "FEDFUNDS",
    synonyms: ["fed funds", "federal funds rate", "us policy rate", "fed rate"]
  },
  {
    key: "us_10y_treasury",
    label: "US 10-year Treasury constant maturity yield (daily, %)",
    unit: "%",
    kind: "percent",
    fred: "DGS10",
    synonyms: ["10 year treasury", "10y yield", "treasury yield"]
  },
  {
    key: "us_cpi_monthly",
    label: "US CPI for all urban consumers (monthly index, 1982\u201384 = 100)",
    unit: "index, 1982\u201384 = 100",
    kind: "index",
    fred: "CPIAUCSL",
    synonyms: ["us cpi monthly", "cpiaucsl"]
  },
  {
    key: "us_unemployment_monthly",
    label: "US unemployment rate (monthly, %)",
    unit: "%",
    kind: "percent",
    fred: "UNRATE",
    synonyms: ["us unemployment monthly", "unrate"]
  },
  {
    key: "us_nonfarm_payrolls",
    label: "US total nonfarm payrolls (monthly, thousands of persons)",
    unit: "thousands of persons",
    kind: "level",
    fred: "PAYEMS",
    synonyms: ["nonfarm payrolls", "payrolls", "payems", "jobs report"]
  },
  {
    key: "us_real_gdp",
    label: "US real GDP (quarterly, chained 2017 dollars, SAAR)",
    unit: "billions of chained 2017 US$",
    kind: "level",
    fred: "GDPC1",
    synonyms: ["us real gdp quarterly", "gdpc1"]
  }
];
var byKey = new Map(INDICATORS.map((d) => [d.key, d]));
function getIndicatorDef(key) {
  return byKey.get(key.toLowerCase().trim());
}
var HAYS = INDICATORS.map((def) => {
  const hay = [def.key.replace(/_/g, " "), def.label.toLowerCase(), ...def.synonyms].join(" | ");
  return { def, hay: ` ${hay}`, words: hay.split(/[^a-z0-9%]+/).filter(Boolean) };
});
var FILLER = /* @__PURE__ */ new Set([
  "the",
  "and",
  "of",
  "to",
  "in",
  "for",
  "per",
  "on",
  "at",
  "by",
  "from",
  "is",
  "are",
  "was",
  "were",
  "what",
  "which",
  "how",
  "much",
  "many",
  "show",
  "me",
  "get",
  "find",
  "vs",
  "st",
  "us",
  "usa",
  "uk",
  "latest",
  "recent",
  "last",
  "current",
  "data",
  "statistics",
  "stats",
  "figure",
  "figures",
  "number",
  "country",
  "countries",
  "year",
  "years"
]);
var GENERIC = /* @__PURE__ */ new Set([
  "rate",
  "rates",
  "total",
  "annual",
  "capita",
  "index",
  "level",
  "levels",
  "ratio",
  "percent",
  "share",
  "value",
  "values",
  // "Euro area" names an economy. Scored as a topic, it put the inflation series first for every question about it.
  "euro",
  "area",
  "zone",
  "eurozone"
]);
function topicWords(query) {
  const tokens = query.toLowerCase().replace(/[^a-z0-9% ]+/g, " ").split(/\s+/);
  return tokens.filter((t) => t.length > 1 && !FILLER.has(t) && !/^(19|20)\d\d$/.test(t));
}
function hasWord(words, token) {
  let t = token;
  if (/(x|z|s|ch|sh)es$/.test(token)) t = token.slice(0, -2);
  else if (/[a-z]{3}ies$/.test(token)) t = `${token.slice(0, -3)}y`;
  else if (token.length > 4 && token.endsWith("s")) t = token.slice(0, -1);
  return words.some((w) => w === t || w === token || t.length >= 4 && w.startsWith(t));
}
function searchIndicatorDefs(query, limit = 8) {
  const q = query.toLowerCase().replace(/[^a-z0-9% ]+/g, " ").trim();
  if (!q) return [];
  const topics = topicWords(q);
  const onlyGeneric = topics.every((t) => GENERIC.has(t));
  const importsOnly = topics.some((t) => t.startsWith("import")) && !topics.some((t) => t.startsWith("export"));
  const results = [];
  for (const { def, hay, words } of HAYS) {
    if (importsOnly && def.key === "exports_gdp") continue;
    let score = 0, named = 0;
    if (def.key === q.replace(/\s+/g, "_")) score += 100;
    for (const syn of def.synonyms) if (syn === q) score += 60;
    if (hay.includes(` ${q}`)) score += 25;
    const hit = topics.filter((t) => hasWord(words, t));
    if (score > 0 || onlyGeneric || hit.some((t) => !GENERIC.has(t))) score += 8 * hit.length;
    if (score === 0) continue;
    for (const name of [def.key.replace(/_/g, " "), ...def.synonyms]) {
      if (` ${q} `.includes(` ${name} `)) named = Math.max(named, name.split(" ").length);
    }
    results.push({ def, score: score + named });
  }
  return results.sort((a, b) => b.score - a.score).slice(0, limit);
}

// ../server/src/core/transforms.ts
var TRANSFORM_VALUES = ["none", "yoy", "pct_change", "index"];
function parseTransform(v) {
  if (v == null || v === "") return "none";
  const s = String(v).toLowerCase().trim();
  if (TRANSFORM_VALUES.includes(s)) return s;
  throw new ToolError(`Unknown transform '${String(v)}'. Valid: ${TRANSFORM_VALUES.join(", ")}.`);
}
function yoyLag(frequency) {
  switch ((frequency || "annual").toLowerCase()) {
    case "monthly":
      return 12;
    case "quarterly":
      return 4;
    case "daily":
      return 0;
    // not meaningful — treated as unsupported
    default:
      return 1;
  }
}
function parsePeriodParts(period) {
  let m = /^(\d{4})$/.exec(period);
  if (m) return { year: parseInt(m[1], 10) };
  m = /^(\d{4})-?[Qq]([1-4])$/.exec(period);
  if (m) return { year: parseInt(m[1], 10), quarter: parseInt(m[2], 10) };
  m = /^(\d{4})-(\d{2})$/.exec(period);
  if (m) return { year: parseInt(m[1], 10), month: parseInt(m[2], 10) };
  return null;
}
function periodKey(p) {
  return `${p.year}:${p.quarter ?? ""}:${p.month ?? ""}`;
}
function yearEarlier(p) {
  return { ...p, year: p.year - 1 };
}
function periodEarlier(p) {
  if (p.quarter != null) return p.quarter > 1 ? { year: p.year, quarter: p.quarter - 1 } : { year: p.year - 1, quarter: 4 };
  if (p.month != null) return p.month > 1 ? { year: p.year, month: p.month - 1 } : { year: p.year - 1, month: 12 };
  return { year: p.year - 1 };
}
function applyTransform(observations, transform, opts = {}) {
  if (transform === "none") return { observations };
  const obs = observations;
  if (transform === "yoy" || transform === "pct_change") {
    const lag = transform === "yoy" ? yoyLag(opts.frequency) : 1;
    if (lag === 0) throw new ToolError("year-over-year transform is not supported for daily series");
    const byPeriod = /* @__PURE__ */ new Map();
    for (const o of obs) {
      const p = parsePeriodParts(o.period);
      if (p) byPeriod.set(periodKey(p), o);
    }
    const out = [];
    for (let i = 0; i < obs.length; i++) {
      const p = parsePeriodParts(obs[i].period);
      const prevObs = p ? byPeriod.get(periodKey(transform === "yoy" ? yearEarlier(p) : periodEarlier(p))) : i >= lag ? obs[i - lag] : void 0;
      if (!prevObs) continue;
      const cur = obs[i].value;
      const prev = prevObs.value;
      out.push({
        ...obs[i],
        value: cur == null || prev == null || prev === 0 ? null : (cur - prev) / Math.abs(prev) * 100
      });
    }
    return {
      observations: out,
      // The unit MUST change with the values. A yoy transform of GDP in current
      // US$ returns 5.18, and leaving `unit` as "current US$" tells an agent to
      // publish "GDP was 5.18 current US$" when the real figure is 7.6 billion:
      // wrong by nine orders of magnitude, and wrong in the one field a
      // consumer is meant to trust. The note alone cannot carry this, because
      // notes are prose and `unit` is a typed field clients read directly.
      unit: transform === "yoy" ? "% change (year-over-year)" : "% change (period-over-period)",
      note: transform === "yoy" ? `Computed by StatCite: year-over-year % change (lag ${lag} period${lag > 1 ? "s" : ""}).` : "Computed by StatCite: period-over-period % change."
    };
  }
  if (transform !== "index") {
    throw new ToolError(`Unknown transform '${String(transform)}'. Valid: ${TRANSFORM_VALUES.join(", ")}.`);
  }
  let base = obs.find((o) => o.period === opts.indexBasePeriod);
  if (!base) base = obs.find((o) => o.value != null);
  if (!base || base.value == null || base.value === 0) {
    throw new ToolError("cannot rebase to an index: no usable base observation", {
      requested_base: opts.indexBasePeriod ?? null
    });
  }
  const b = base.value;
  return {
    observations: obs.map((o) => ({ ...o, value: o.value == null ? null : o.value / b * 100 })),
    // Naming the rebase period here is what stops a response asserting two
    // different base years at once. cpi_index arrives as "index, 2010 = 100";
    // rebased to 2018 it kept that label while its own note said 2018, so the
    // payload contradicted itself about what the numbers meant.
    unit: `index, ${base.period} = 100`,
    note: `Computed by StatCite: rebased to index, ${base.period} = 100.`
  };
}
function filterPeriodRange(observations, start, end) {
  if (!start && !end) return observations;
  const startY = start ? parseInt(start, 10) : -Infinity;
  const endY = end ? parseInt(end, 10) : Infinity;
  return observations.filter((o) => {
    const y = parseInt(o.period.slice(0, 4), 10);
    return !Number.isNaN(y) && y >= startY && y <= endY;
  });
}
function latestNonNull(observations) {
  for (let i = observations.length - 1; i >= 0; i--) {
    if (observations[i].value != null) return observations[i];
  }
  return void 0;
}

// ../server/src/core/upstream.ts
var USER_AGENT = "StatCite/1.0 (+https://statcite.com; data API for AI agents)";
var mem = /* @__PURE__ */ new Map();
var MEM_MAX = 400;
var MEM_BYTES_MAX = 32 * 1024 * 1024;
var MEM_ENTRY_BYTES_MAX = 2 * 1024 * 1024;
var memBytes = 0;
var MAX_UPSTREAM_BYTES = 5 * 1024 * 1024;
function redactUrl(url) {
  return url.replace(/api_key=[^&]+/gi, "api_key=REDACTED");
}
var UpstreamError = class extends Error {
  status;
  /** Given up early because of what the asking request had already spent, so it
   * is no verdict on the source for anybody else. */
  cutShort;
  url;
  constructor(message, url, status) {
    super(redactUrl(message));
    this.name = "UpstreamError";
    this.url = redactUrl(url);
    this.status = status;
  }
};
function copyFallsShort(name, url) {
  return new UpstreamError(`The source did not answer this request, and StatCite's stored copy does not hold what was asked (${name})`, url);
}
function doFetch(url, signal, ttlSeconds, accept, fresh = false) {
  return fetch(url, {
    // `accept` is overridable because some official APIs content-negotiate
    // JSON only via a vendor media type: BIS returns SDMX **XML** for a plain
    // `application/json` Accept, and 200-with-XML is a silent-corruption
    // class, not an error class.
    headers: { "user-agent": USER_AGENT, accept: accept ?? "application/json" },
    redirect: "follow",
    signal,
    // Cloudflare edge cache for upstream GETs (effective on custom domains; ignored elsewhere).
    ...fresh ? { cache: "no-store" } : { cf: { cacheTtl: ttlSeconds, cacheEverything: true } }
  });
}
async function readCapped(res, maxBytes, url) {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel();
    throw new UpstreamError(`Upstream response too large (${declared} bytes, limit ${maxBytes})`, url, res.status);
  }
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  for (; ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new UpstreamError(`Upstream response too large (over ${maxBytes} bytes)`, url, res.status);
    }
    chunks.push(value);
  }
  if (chunks.length === 1) return new TextDecoder().decode(chunks[0]);
  const buf = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.byteLength;
  }
  return new TextDecoder().decode(buf);
}
function errorSnippet(body) {
  const t = body.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").trim();
  if (!t || /^[<{[]/.test(t)) return "";
  return t.length > 120 ? t.slice(0, 117) + "..." : t;
}
function memPut(url, entry) {
  if (entry.bytes > MEM_ENTRY_BYTES_MAX) return;
  const old = mem.get(url);
  if (old) {
    memBytes -= old.bytes;
    mem.delete(url);
  }
  while (mem.size > 0 && (mem.size >= MEM_MAX || memBytes + entry.bytes > MEM_BYTES_MAX)) {
    const first = mem.keys().next().value;
    if (first === void 0) break;
    memBytes -= mem.get(first)?.bytes ?? 0;
    mem.delete(first);
  }
  mem.set(url, entry);
  memBytes += entry.bytes;
}
var RETRY_DELAYS_MS = [300, 900];
var retryDelayScale = 1;
function retryPause(attempt) {
  if (retryDelayScale === 0) return Promise.resolve();
  return new Promise((r) => setTimeout(r, RETRY_DELAYS_MS[attempt] * retryDelayScale));
}
var HOST_FAILURE_LIMIT = RETRY_DELAYS_MS.length + 1;
function hostStateOf(ctx) {
  return ctx._hostState ??= /* @__PURE__ */ new Map();
}
var CALLS = "*calls";
var FAILURES = "*failures";
var WAITING = "*waiting";
var CALL_LIMIT = 50;
var CALL_SLACK = 6;
function hostKey(url) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
var ShapeError = class extends Error {
  /** Not a subclass of UpstreamError on purpose. The in-flight joiner at the
   * foot of this file rethrows only UpstreamError to a joining caller, and the
   * apify bundle is byte-compared against a fresh build of this graph, so the
   * hierarchy is load-bearing in two places. Callers branch on it explicitly. */
  url;
  constructor(message, url) {
    super(redactUrl(message));
    this.name = "ShapeError";
    this.url = redactUrl(url);
  }
};
var inflight = /* @__PURE__ */ new Map();
var FLIGHT_SLACK_MS = 500;
var MAX_FLIGHT_JOINS = 2;
function flightLimitMs(timeoutMs, retry, patienceMs = 0) {
  if (!retry) return timeoutMs + FLIGHT_SLACK_MS;
  const pauses = RETRY_DELAYS_MS.reduce((sum, ms) => sum + ms, 0) * retryDelayScale;
  return Math.max((RETRY_DELAYS_MS.length + 1) * timeoutMs + pauses, patienceMs) + FLIGHT_SLACK_MS;
}
var FLIGHT_ABANDONED = {};
var SLOW = "slow";
async function joinFlight(promise, leftMs) {
  if (leftMs <= 0) return FLIGHT_ABANDONED;
  let timer = null;
  try {
    return await Promise.race([
      promise,
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(FLIGHT_ABANDONED), leftMs);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}
async function fetchJson(url, opts = {}) {
  const { ttlSeconds = 21600, timeoutMs = 8e3, validate, accept, maxBytes = MAX_UPSTREAM_BYTES, retry = true, patienceMs = 0, copies, skipSpent = false } = opts;
  const spent = (opts.hostState?.get(hostKey(url)) ?? 0) >= HOST_FAILURE_LIMIT;
  const key = JSON.stringify([ttlSeconds, timeoutMs, maxBytes, accept ?? "", patienceMs, copies ? 1 : 0, skipSpent ? 1 : 0, spent ? 1 : 0, url]);
  for (let joins = 0, flight = inflight.get(key); flight && joins < MAX_FLIGHT_JOINS; joins++, flight = inflight.get(key)) {
    try {
      const data = await joinFlight(flight.promise, flight.deadline - Date.now());
      if (data === FLIGHT_ABANDONED) {
        if (inflight.get(key) === flight) inflight.delete(key);
        continue;
      }
      if (!validate || validate(data)) return data;
    } catch (e) {
      if (e instanceof UpstreamError && e.cutShort && flight.owner !== opts.hostState) {
        if (inflight.get(key) === flight) inflight.delete(key);
        continue;
      }
      if (e instanceof UpstreamError) throw e;
    }
    break;
  }
  const started = {
    promise: attemptFetchJson(url, opts),
    deadline: Date.now() + flightLimitMs(timeoutMs, retry, patienceMs),
    owner: opts.hostState
  };
  inflight.set(key, started);
  try {
    return await started.promise;
  } finally {
    if (inflight.get(key) === started) inflight.delete(key);
  }
}
var isBusy = (r) => r.status === 429 || r.status >= 500;
async function requestOnce(url, signal, ttlSeconds, accept, maxBytes, fresh) {
  const res = await doFetch(url, signal, ttlSeconds, accept, fresh);
  const reply = { status: res.status, ok: res.ok, text: "", sentAt: sentAt(res) };
  if (isBusy(reply)) await res.body?.cancel();
  else if (res.ok) reply.text = await readCapped(res, maxBytes, url);
  else reply.text = await readCapped(res, 1024, url).catch(() => "");
  return reply;
}
function sentAt(res) {
  const age = Number(res.headers.get("age"));
  return Date.now() - (Number.isFinite(age) && age > 0 ? age * 1e3 : 0);
}
var REFRESH_MS = 25e3;
var aborted = (url) => new UpstreamError("Failed to reach upstream: The operation was aborted", url);
var busyError = (r, url) => new UpstreamError(`Upstream returned HTTP ${r.status}`, url, r.status);
function hedge(first, send, extra, everyMs, ms, usable, url) {
  return new Promise((resolve, reject) => {
    let open = 0;
    let done = false;
    let spare;
    let err;
    let next;
    const end = (finish) => {
      if (done) return;
      done = true;
      clearTimeout(limit);
      clearTimeout(next ?? null);
      finish();
    };
    const giveUp = () => end(() => spare ? resolve(spare) : reject(err ?? aborted(url)));
    const limit = setTimeout(giveUp, ms);
    const another = () => {
      extra--;
      watch(send());
      schedule(everyMs);
    };
    const schedule = (inMs) => {
      clearTimeout(next ?? null);
      if (extra > 0) next = setTimeout(another, inMs);
    };
    const failed = (e) => {
      open--;
      if (done) return;
      err ??= e;
      if (extra > 0) schedule(RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1] * retryDelayScale);
      else if (open === 0) giveUp();
    };
    const watch = (request) => {
      open++;
      request.then((r) => {
        if (isBusy(r)) return failed(busyError(r, url));
        if (!r.ok || usable(r)) return end(() => resolve(r));
        spare ??= r;
        failed(void 0);
      }, failed);
    };
    watch(first);
    if (extra > 0) another();
  });
}
async function attemptFetchJson(url, {
  ttlSeconds = 21600,
  timeoutMs = 8e3,
  validate,
  accept,
  maxBytes = MAX_UPSTREAM_BYTES,
  hostState,
  retry = true,
  patienceMs = 0,
  copies,
  skipSpent = false,
  countIn = hostState
} = {}) {
  const host = hostKey(url);
  const hostSpent = () => hostState !== void 0 && (hostState.get(host) ?? 0) >= HOST_FAILURE_LIMIT;
  const countCalls = (n) => countIn?.set(CALLS, (countIn.get(CALLS) ?? 0) + n);
  const countFailedAttempt = () => [host, FAILURES].forEach((k) => hostState?.set(k, (hostState.get(k) ?? 0) + 1));
  const tight = () => {
    const count = (k) => hostState?.get(k) ?? 0;
    const each = skipSpent && count(FAILURES) > 0 ? 3 : 2;
    return count(CALLS) + each * count(WAITING) > CALL_LIMIT - (skipSpent ? CALL_SLACK : 0);
  };
  const hit = mem.get(url);
  const now = Date.now();
  if (hit && hit.exp > now && (!validate || validate(hit.data))) return hit.data;
  const settle = (reply) => {
    if (isBusy(reply)) throw busyError(reply, url);
    if (!reply.ok) {
      const snippet = errorSnippet(reply.text);
      throw new UpstreamError(`Upstream returned HTTP ${reply.status}${snippet ? `: ${snippet}` : ""}`, url, reply.status);
    }
    const data = JSON.parse(reply.text);
    if (validate && !validate(data)) throw new ShapeError("Upstream returned a response that failed shape validation", url);
    memPut(url, { exp: now + ttlSeconds * 1e3, data, bytes: reply.text.length });
    if (copies?.holds(data)) copies.store.save(url, reply.text, reply.sentAt);
    return data;
  };
  const usable = (reply) => {
    try {
      const data = JSON.parse(reply.text);
      return (!validate || validate(data)) && (!copies || copies.holds(data));
    } catch {
      return false;
    }
  };
  let copyAsked = false;
  let cutShort = false;
  const fromCopy = async () => {
    if (!copies || copyAsked) return void 0;
    copyAsked = true;
    const before = copies.store.lookups;
    const reading = copies.store.read(url);
    countCalls(copies.store.lookups - before);
    if (copies.store.lookups === before) cutShort = true;
    const kept2 = await reading;
    if (!kept2) return void 0;
    try {
      const data = JSON.parse(kept2.text);
      if (validate && !validate(data) || !copies.holds(data)) return void 0;
      markCopy(data, kept2.savedAt);
      return data;
    } catch {
      return void 0;
    }
  };
  const refused = (why) => Object.assign(new UpstreamError(why, url), { cutShort: true });
  let lastErr;
  const spentAtStart = hostSpent();
  if (spentAtStart) {
    const kept2 = await fromCopy();
    if (kept2 !== void 0) return kept2;
    if (skipSpent || tight()) throw refused("This source has already failed to answer in this request, so it was not asked again");
  } else if (skipSpent && tight()) {
    throw refused("Not asked, because the rest of this request needs the calls it has left");
  }
  const maxAttempts = !retry ? 1 : spentAtStart ? 2 : RETRY_DELAYS_MS.length + 1;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (attempt > 0 && tight()) {
      cutShort = true;
      break;
    }
    if (attempt > 0 && spentAtStart && Date.now() - now >= timeoutMs) break;
    const isLastAttempt = attempt === maxAttempts - 1;
    const controller = new AbortController();
    const unusable = lastErr instanceof ShapeError || lastErr instanceof SyntaxError;
    const send = () => {
      countCalls(1);
      return requestOnce(url, controller.signal, ttlSeconds, accept, maxBytes, unusable);
    };
    let timer;
    let counted = false;
    let waited = false;
    try {
      const first = send();
      const prompt = await Promise.race([
        first,
        new Promise((resolve) => {
          timer = setTimeout(() => patienceMs || copies ? resolve(SLOW) : controller.abort(), timeoutMs);
        })
      ]);
      if (prompt !== SLOW) {
        const data = settle(prompt);
        hostState?.set(host, 0);
        return data;
      }
      countFailedAttempt();
      counted = true;
      let landed;
      first.then((r) => landed = r, () => {
      });
      const kept2 = await fromCopy();
      if (landed && !isBusy(landed) && (!landed.ok || usable(landed))) return settle(landed);
      if (kept2 !== void 0) {
        const goesOn = copies.store.refresh(() => {
          const stop = setTimeout(() => controller.abort(), REFRESH_MS);
          stop.unref?.();
          return first.then(settle).finally(() => clearTimeout(stop));
        });
        if (!goesOn) controller.abort();
        return kept2;
      }
      const leftMs = patienceMs - (Date.now() - now);
      if (leftMs <= 0 || !retry || spentAtStart) {
        controller.abort();
        throw aborted(url);
      }
      waited = true;
      return settle(await hedge(first, send, maxAttempts - attempt - 1, timeoutMs, leftMs, usable, url));
    } catch (e) {
      lastErr = e;
      if (e instanceof UpstreamError && e.status && e.status < 500 && e.status !== 429) throw e;
      if (!counted) countFailedAttempt();
      if (waited) {
        hostState?.set(host, Math.max(hostState.get(host) ?? 0, HOST_FAILURE_LIMIT));
        break;
      }
      if (isLastAttempt) break;
      if (attempt > 0) {
        const kept2 = await fromCopy();
        if (kept2 !== void 0) return kept2;
      }
      await retryPause(attempt);
    } finally {
      if (timer !== void 0) clearTimeout(timer);
      if (waited) controller.abort();
    }
  }
  const kept = await fromCopy();
  if (kept !== void 0) return kept;
  if (lastErr instanceof ShapeError) throw lastErr;
  if (lastErr instanceof Error) {
    const failure = lastErr instanceof UpstreamError ? lastErr : new UpstreamError(`Failed to reach upstream: ${lastErr.message}`, url);
    if (cutShort) failure.cutShort = true;
    throw failure;
  }
  throw new UpstreamError("Failed to reach upstream", url);
}
function memoFetchJson(memo2, url, opts) {
  let p = memo2.get(url);
  if (!p) {
    p = fetchJson(url, opts);
    memo2.set(url, p);
  }
  return p;
}
var NoSeriesForKeyError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "NoSeriesForKeyError";
  }
};
function isTransientUpstreamError(e) {
  if (e instanceof NoSeriesForKeyError) return false;
  if (e instanceof ToolError) return false;
  if (e instanceof UpstreamError) {
    if (e.status === 429 || e.status && e.status >= 500) return true;
    if (e.status === void 0) return true;
    return false;
  }
  return true;
}

// ../server/src/core/text.ts
function quoteInput(value, max = 80) {
  const s = String(value ?? "");
  const cut = s.length > max ? s.slice(0, max) : s;
  const escaped = JSON.stringify(cut).slice(1, -1);
  return s.length > max ? `${escaped}...` : escaped;
}
var CONTROL_RUN = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g;
function stripControls(value) {
  return typeof value === "string" ? value.replace(CONTROL_RUN, " ") : value;
}
function cleanLabel(value, max = 300) {
  const s = stripControls(String(value ?? "")).trim();
  return s.length > max ? `${s.slice(0, max - 3)}...` : s;
}
function byText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}
function formatNumber(v, maxDecimals) {
  const size = Math.abs(v);
  let digits = String(size);
  if (size < 1e-6 && maxDecimals <= 5) digits = "0";
  else if (!/^[\d.]+$/.test(digits)) return v.toLocaleString("en-US", { maximumFractionDigits: maxDecimals });
  let [whole, part = ""] = digits.split(".");
  if (part.length > maxDecimals) {
    const kept = BigInt(whole + part.slice(0, maxDecimals)) + (part[maxDecimals] >= "5" ? 1n : 0n);
    const s = String(kept).padStart(maxDecimals + 1, "0");
    whole = s.slice(0, s.length - maxDecimals);
    part = s.slice(s.length - maxDecimals);
  }
  part = part.replace(/0+$/, "");
  const sign = v < 0 || Object.is(v, -0) ? "-" : "";
  return sign + whole.replace(/\B(?=(\d{3})+$)/g, ",") + (part && `.${part}`);
}
function httpsUrl(value) {
  if (typeof value !== "string") return void 0;
  try {
    const u = new URL(value);
    return u.protocol === "https:" ? u.href : void 0;
  } catch {
    return void 0;
  }
}

// ../server/src/adapters/worldbank.ts
var BASE = "https://api.worldbank.org/v2";
var NOT_WB_ECONOMIES = /* @__PURE__ */ new Set(["AIA", "MSR"]);
function notPublishedError(apiUrl, countryCode, indicatorId) {
  const err = new ToolError(
    `The World Bank does not publish indicator ${indicatorId ?? "(unknown)"} for '${countryCode ?? "(unknown)"}'. This is a coverage fact at the source, not a lookup failure, some economies (e.g. Anguilla, Montserrat) are not World Bank reporting economies at all.`,
    { api_url: apiUrl, no_published_data: true, country: countryCode, indicator: indicatorId }
  );
  err.wbParameterRefusal = true;
  return err;
}
var PATIENCE_MS = 25e3;
var hasRows = (d) => Array.isArray(d) && Array.isArray(d[1]) && d[1].some((r) => r?.value != null);
function isWholeAnswer(d) {
  if (!Array.isArray(d)) return false;
  const head = d[0];
  if (!head || typeof head !== "object") return false;
  if (Array.isArray(head.message)) return !head.message.some((m) => /unavailable/i.test(`${m?.key ?? ""} ${m?.value ?? ""}`));
  const rows = Array.isArray(d[1]) ? d[1].length : 0;
  if (head.total == null) return rows > 0;
  const total = Number(head.total);
  return rows >= (head.per_page == null ? total : Math.min(total, Number(head.per_page)));
}
var copyUse = (store) => store ? { store, holds: hasRows } : void 0;
function parseEnvelope(data, apiUrl, ctx = {}) {
  if (!Array.isArray(data)) throw new ToolError("World Bank API returned an unexpected payload", { api_url: apiUrl });
  const first = data[0];
  if (first && Array.isArray(first.message)) {
    const msgs = first.message;
    const text = msgs.map((m) => `${m.key ?? ""}: ${m.value ?? ""}`).join("; ");
    if (/invalid value/i.test(text) || /not valid/i.test(text)) {
      if (ctx.countryUnverified) {
        throw new ToolError(
          `'${ctx.countryCode ?? "(unknown)"}' was not recognised as a country or economy, and the World Bank rejected it as an unknown code. Use an ISO3 code (e.g. USA, BRB, DEU) or a standard English name.`,
          { api_url: apiUrl, country: ctx.countryCode, unknown_country: true }
        );
      }
      throw notPublishedError(apiUrl, ctx.countryCode, ctx.indicatorId);
    }
    throw new ToolError(`World Bank API error, ${text}`, { api_url: apiUrl });
  }
  const rows = data[1] ?? [];
  const usable = Array.isArray(rows) ? rows.filter((r) => r && typeof r === "object" && typeof r.date === "string" && typeof r.indicator?.id === "string" && r.country && typeof r.country === "object") : [];
  return { meta: first ?? {}, rows: usable };
}
async function wbIndicatorIsUnknown(indicatorId, countIn) {
  try {
    const d = await fetchJson(`${BASE}/indicator/${encodeURIComponent(indicatorId)}?format=json`, { ttlSeconds: 86400, countIn });
    const first = Array.isArray(d) ? d[0] : void 0;
    return Boolean(first?.message?.some((m) => m.id === "120" || /invalid value/i.test(m.key ?? "")));
  } catch {
    return false;
  }
}
async function fetchWbSeries(countryCode, indicatorId, opts = {}) {
  const params = new URLSearchParams({ format: "json", per_page: String(opts.perPage ?? 1e3) });
  if (opts.mrv) params.set("mrv", String(opts.mrv));
  const apiUrl = `${BASE}/country/${encodeURIComponent(countryCode)}/indicator/${encodeURIComponent(indicatorId)}?${params}`;
  let parsed;
  const known = NOT_WB_ECONOMIES.has(countryCode.toUpperCase());
  const data = known ? void 0 : await fetchJson(apiUrl, { ttlSeconds: 21600, hostState: opts.hostState, patienceMs: PATIENCE_MS, copies: copyUse(opts.copies), validate: isWholeAnswer });
  try {
    if (known) throw notPublishedError(apiUrl, countryCode, indicatorId);
    parsed = parseEnvelope(data, apiUrl, { countryCode, indicatorId, countryUnverified: opts.countryUnverified });
  } catch (e) {
    if (opts.checkIndicatorOnRefusal && e.wbParameterRefusal) {
      if (await wbIndicatorIsUnknown(indicatorId, opts.hostState)) {
        throw new ToolError(
          `Unknown World Bank indicator code '${indicatorId}'. The World Bank does not recognise it, so this is not a coverage gap. Check the code at https://data.worldbank.org/indicator, or find a registry key with search_indicators.`,
          { indicator: indicatorId, unknown_indicator: true, api_url: `${BASE}/indicator/${encodeURIComponent(indicatorId)}?format=json` }
        );
      }
    }
    throw e;
  }
  const { meta, rows } = parsed;
  if (rows.length === 0) {
    throw new ToolError(
      `No World Bank data found for indicator ${indicatorId}, country ${countryCode}. The indicator code or country may be wrong, or the series may not be reported for this economy.`,
      // Same honest-absence contract as the parameter-validation path above:
      // both mean "the source publishes nothing here", and a caller must not
      // have to parse prose to tell them apart.
      { indicator: indicatorId, country: countryCode, no_published_data: true }
    );
  }
  const sorted = [...rows].sort((a, b) => byText(a.date, b.date));
  return {
    indicatorId: sorted[0].indicator.id,
    indicatorName: sorted[0].indicator.value,
    countryIso3: sorted[0].countryiso3code || countryCode.toUpperCase(),
    countryName: sorted[0].country.value,
    observations: sorted.map((r) => ({ period: r.date, value: r.value })),
    copiedAt: copyDateOf(data),
    lastUpdated: typeof meta.lastupdated === "string" ? meta.lastupdated : void 0,
    apiUrl
  };
}
async function fetchWbMulti(countryCode, indicatorIds, opts = {}) {
  if (NOT_WB_ECONOMIES.has(countryCode.toUpperCase())) return /* @__PURE__ */ new Map();
  const params = new URLSearchParams({ format: "json", source: "2", per_page: "2000" });
  if (opts.mrv) params.set("mrv", String(opts.mrv));
  const joined = indicatorIds.map(encodeURIComponent).join(";");
  const apiUrl = `${BASE}/country/${encodeURIComponent(countryCode)}/indicator/${joined}?${params}`;
  const data = await fetchJson(apiUrl, { ttlSeconds: 21600, hostState: opts.hostState, patienceMs: PATIENCE_MS, copies: copyUse(opts.copies), validate: isWholeAnswer });
  const { meta, rows } = parseEnvelope(data, apiUrl, { countryCode, indicatorId: indicatorIds.join(";") });
  const out = /* @__PURE__ */ new Map();
  for (const r of rows) {
    const id = r.indicator.id;
    let s = out.get(id);
    if (!s) {
      s = {
        indicatorId: id,
        indicatorName: r.indicator.value,
        countryIso3: r.countryiso3code || countryCode.toUpperCase(),
        countryName: r.country.value,
        observations: [],
        copiedAt: copyDateOf(data),
        lastUpdated: typeof meta.lastupdated === "string" ? meta.lastupdated : void 0,
        apiUrl
      };
      out.set(id, s);
    }
    s.observations.push({ period: r.date, value: r.value });
  }
  for (const s of out.values()) s.observations.sort((a, b) => byText(a.period, b.period));
  return out;
}

// ../server/src/adapters/dbnomics.ts
var BASE2 = "https://api.db.nomics.world/v22";
var hasValue = (d) => d?.series?.docs?.some((doc) => doc.value?.some((v) => v != null && v !== "" && Number.isFinite(Number(v)))) ?? false;
function dbnomicsSeriesApiUrl(providerCode, datasetCode, seriesCode) {
  return `${BASE2}/series/${encodeURIComponent(providerCode)}/${encodeURIComponent(datasetCode)}/${encodeURIComponent(seriesCode)}?observations=1`;
}
async function fetchDbnomicsSeries(providerCode, datasetCode, seriesCode, opts = {}) {
  const apiUrl = dbnomicsSeriesApiUrl(providerCode, datasetCode, seriesCode);
  const data = await fetchJson(apiUrl, {
    ttlSeconds: 21600,
    hostState: opts.hostState,
    copies: opts.copies && { store: opts.copies, holds: hasValue },
    skipSpent: opts.skipSpent
  });
  const docs = data.series?.docs ?? [];
  if (docs.length === 0) {
    throw new ToolError(
      `No DBnomics series found for ${providerCode}/${datasetCode}/${seriesCode}. Check the series code (browse at https://db.nomics.world/${providerCode}).`,
      { provider: providerCode, dataset: datasetCode, series: seriesCode }
    );
  }
  const exact = docs.find((d) => d.series_code === seriesCode);
  const found = Math.max(data.series?.num_found ?? 0, docs.length);
  if (!exact && found > 1) {
    throw incompleteCodeError(providerCode, datasetCode, seriesCode, found, docs, data.dataset?.dimensions_codes_order ?? []);
  }
  const doc = exact ?? docs[0];
  const observations = doc.period.map((p, i) => {
    const raw = doc.value[i];
    const v = typeof raw === "number" ? raw : raw == null || raw === "NA" || typeof raw === "string" && raw.trim() === "" ? null : Number(raw);
    return { period: p, value: v == null || Number.isNaN(v) ? null : v };
  });
  return {
    providerCode: doc.provider_code,
    providerName: data.provider?.name ?? doc.provider_code,
    datasetCode: data.dataset?.code ?? doc.dataset_code,
    datasetName: data.dataset?.name ?? doc.dataset_name,
    seriesCode: doc.series_code,
    seriesName: doc.series_name,
    frequency: doc["@frequency"],
    observations,
    apiUrl,
    copiedAt: copyDateOf(data)
  };
}
function incompleteCodeError(provider, dataset, code, found, docs, dims) {
  const parts = code.split(".");
  const missing = docs[0].series_code.split(".").length === dims.length ? dims.filter((_, i) => !parts[i]) : [];
  const examples = docs.slice(0, 5).map((d) => d.series_code);
  return new ToolError(
    `'${quoteInput(code, 80)}' does not name one series in DBnomics dataset ${quoteInput(`${provider}/${dataset}`, 80)}. ${found} series match it. ` + (missing.length ? `A full code there has ${dims.length} parts (${dims.join(", ")}), and this one leaves out: ${missing.join(", ")}. ` : "") + `Give one code in full, for example: ${examples.join(", ")}.`,
    { provider, dataset, series: code, num_found: found, matches: examples, ...missing.length ? { missing_parts: missing } : {} },
    "invalid_parameter"
  );
}
async function searchDbnomicsDatasets(query, limit = 5) {
  const apiUrl = `${BASE2}/search?q=${encodeURIComponent(query)}&limit=${limit}`;
  const data = await fetchJson(apiUrl, { ttlSeconds: 86400 });
  return (data.results?.docs ?? []).map((d) => ({
    providerCode: d.provider_code,
    providerName: d.provider_name,
    datasetCode: d.code,
    datasetName: d.name,
    nbSeries: d.nb_series,
    url: `https://db.nomics.world/${d.provider_code}/${encodeURIComponent(d.code)}`
  }));
}

// ../server/src/adapters/fred.ts
var BASE3 = "https://api.stlouisfed.org/fred";
function fredAvailable(_ctx) {
  return false;
}
function requireKey(_ctx) {
  throw new ToolError(
    "FRED series are disabled on this server: FRED's terms of use prohibit AI/ML use and caching/redistribution of its content, which conflicts with how StatCite serves data. Cross-country equivalents are available without FRED: try the `worldbank/...` series or a registry indicator key instead."
  );
}
async function fetchFredSeries(ctx, seriesId, opts = {}) {
  const key = requireKey(ctx);
  const id = seriesId.toUpperCase();
  const metaUrl = `${BASE3}/series?series_id=${encodeURIComponent(id)}&api_key=${key}&file_type=json`;
  const meta = await fetchJson(metaUrl, { ttlSeconds: 86400 });
  const info = meta.seriess?.[0];
  if (!info) {
    throw new ToolError(`FRED series '${id}' not found${meta.error_message ? ` (${meta.error_message})` : ""}.`, {
      series: id
    });
  }
  const params = new URLSearchParams({ series_id: id, api_key: key, file_type: "json" });
  if (opts.start) params.set("observation_start", opts.start.length === 4 ? `${opts.start}-01-01` : opts.start);
  if (opts.end) params.set("observation_end", opts.end.length === 4 ? `${opts.end}-12-31` : opts.end);
  const obsUrl = `${BASE3}/series/observations?${params}`;
  const data = await fetchJson(obsUrl, { ttlSeconds: 21600 });
  const observations = (data.observations ?? []).map((o) => ({
    period: o.date,
    value: o.value === "." ? null : Number(o.value)
  }));
  return {
    seriesId: info.id,
    seriesName: info.title,
    units: info.units,
    frequency: info.frequency,
    observations,
    apiUrl: obsUrl
  };
}

// ../server/src/core/weo-calendar.ts
function expectedWeoEdition(now = /* @__PURE__ */ new Date()) {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth() + 1;
  if (m >= 11) return `${y}-10`;
  if (m >= 5) return `${y}-04`;
  return `${y - 1}-10`;
}
function previousWeoEdition(edition) {
  const m = edition.match(/^(\d{4})-(04|10)$/);
  if (!m) throw new Error(`not a WEO edition: '${edition}'`);
  return m[2] === "10" ? `${m[1]}-04` : `${parseInt(m[1], 10) - 1}-10`;
}
function nextExpectedWeoEditionLabel(now = /* @__PURE__ */ new Date(), served) {
  const expected = expectedWeoEdition(now);
  const cur = served && served > expected ? served : expected;
  const m = cur.match(/^(\d{4})-(04|10)$/);
  return m[2] === "10" ? `April ${parseInt(m[1], 10) + 1}` : `October ${m[1]}`;
}

// ../server/src/adapters/datamapper.ts
var BASE4 = "https://www.imf.org/external/datamapper/api/v1";
var METADATA_URL = `${BASE4}/indicators`;
var VALUES_TTL_SECONDS = 3600;
var RELEASE_WINDOW_TTL_SECONDS = 300;
var METADATA_TTL_SECONDS = 3600;
var MIN_COUNTRY_KEYS = 150;
var COUNTRY_ALIASES = {
  PSE: "WBG",
  // West Bank and Gaza
  XKX: "UVK",
  // Kosovo
  EMU: "EURO",
  EUU: "EU",
  WLD: "WEOWORLD"
};
var MONTHS = {
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12
};
function isWithinReleaseWindow(now) {
  const year = now.getUTCFullYear();
  const windowMs = 10 * 24 * 3600 * 1e3;
  for (const month of [4, 10]) {
    for (const y of [year, year - 1, year + 1]) {
      if (Math.abs(now.getTime() - Date.UTC(y, month - 1, 15)) <= windowMs) return true;
    }
  }
  return false;
}
function isValuesEnvelope(data, code) {
  if (!data || typeof data !== "object") return false;
  const values = data.values;
  if (!values || typeof values !== "object") return false;
  const inner = values[code];
  if (!inner || typeof inner !== "object") return false;
  const countryKeys = Object.keys(inner).filter(Boolean);
  return countryKeys.length >= MIN_COUNTRY_KEYS;
}
function isIndicatorsEnvelope(data) {
  if (!data || typeof data !== "object") return false;
  const indicators = data.indicators;
  return Boolean(indicators && typeof indicators === "object" && Object.keys(indicators).length > 50);
}
function parseEditionLabel(label) {
  if (!label) return void 0;
  const m = label.match(/\(([A-Za-z]+)\s+(\d{4})\)\s*$/);
  if (!m) return void 0;
  const month = MONTHS[m[1].toLowerCase()];
  const year = parseInt(m[2], 10);
  if (!month || !Number.isFinite(year)) return void 0;
  return { year, month };
}
function computeBoundaryYear(horizonYear, now = /* @__PURE__ */ new Date(), editionYear) {
  const naive = horizonYear - 5;
  const calendarYear = parseInt(expectedWeoEdition(now).slice(0, 4), 10);
  if (Math.abs(naive - calendarYear) > 1) {
    const target = editionYear != null && Number.isFinite(editionYear) ? Math.min(editionYear, calendarYear) : calendarYear;
    return { boundaryYear: target, clamped: true };
  }
  return { boundaryYear: naive, clamped: false };
}
function memo(ctx) {
  if (!ctx._dmMemo) ctx._dmMemo = /* @__PURE__ */ new Map();
  return ctx._dmMemo;
}
async function fetchDataMapperMetadata(ctx) {
  try {
    const data = await memoFetchJson(memo(ctx), METADATA_URL, {
      ttlSeconds: METADATA_TTL_SECONDS,
      validate: isIndicatorsEnvelope,
      countIn: hostStateOf(ctx)
    });
    return data.indicators;
  } catch {
    return void 0;
  }
}
var horizons = /* @__PURE__ */ new WeakMap();
function horizonOf(values) {
  const known = horizons.get(values);
  if (known !== void 0) return known;
  let horizonYear = 0;
  for (const iso of Object.keys(values)) {
    if (!iso) continue;
    for (const y of Object.keys(values[iso])) {
      const n = parseInt(y, 10);
      if (Number.isFinite(n) && n > horizonYear) horizonYear = n;
    }
  }
  horizons.set(values, horizonYear);
  return horizonYear;
}
async function fetchDataMapperSeries(ctx, code, dataset, countryIso3, now = /* @__PURE__ */ new Date()) {
  const url = `${BASE4}/${encodeURIComponent(code)}`;
  const ttl = isWithinReleaseWindow(now) ? RELEASE_WINDOW_TTL_SECONDS : VALUES_TTL_SECONDS;
  let data;
  try {
    data = await memoFetchJson(memo(ctx), url, { ttlSeconds: ttl, validate: (d) => isValuesEnvelope(d, code), countIn: hostStateOf(ctx) });
  } catch (e) {
    if (e instanceof ShapeError) {
      const meta = await fetchDataMapperMetadata(ctx);
      if (meta && !meta[code]) {
        throw new ToolError(
          `IMF DataMapper has no series for code '${code}' (confirmed absent from the live /indicators registry).`,
          { code }
        );
      }
      throw new UpstreamError(`IMF DataMapper returned no usable data for series '${code}' (decoy/empty envelope)`, url);
    }
    throw e;
  }
  const values = data.values[code];
  const horizonYear = horizonOf(values);
  const dmCountry = COUNTRY_ALIASES[countryIso3] ?? countryIso3;
  const countrySeries = values[dmCountry];
  if (!countrySeries) {
    throw new ToolError(
      `Country '${countryIso3}' is not present in the IMF DataMapper ${dataset} payload for series '${code}'.`,
      // The payload lists every economy the IMF publishes for this series, so
      // a missing country is a coverage fact, not a lookup failure.
      { code, country: countryIso3, no_published_data: true }
    );
  }
  const observations = Object.entries(countrySeries).map(([period, value]) => ({ period, value: typeof value === "number" ? value : null })).sort((a, b) => byText(a.period, b.period));
  const metaTable = await fetchDataMapperMetadata(ctx);
  const entry = metaTable?.[code];
  let edition;
  if (entry) {
    const parsed = parseEditionLabel(entry.source);
    edition = { label: entry.source, year: parsed?.year, month: parsed?.month, lastModified: entry["last-modified"] };
  }
  return {
    code,
    dataset,
    countryIso3,
    observations,
    edition,
    horizonYear,
    valuesApiUrl: url,
    metaApiUrl: METADATA_URL,
    humanUrl: `https://www.imf.org/external/datamapper/${encodeURIComponent(code)}@${dataset}/${encodeURIComponent(dmCountry)}`
  };
}

// ../server/src/core/citations.ts
var FRED_NOTICE = "This product uses the FRED\xAE API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.";
var IMF_LICENSE = `Published IMF statistical data may be downloaded, copied, used in derivative works, published and distributed with attribution to the IMF as source. Commercial reuse needs the IMF's permission, requested at copyright@imf.org. Conditions: attribute as "Source: International Monetary Fund, <database>, <link>". Do not alter the data in ways affecting its accuracy, and state explicitly if it is materially transformed. Anyone redistributing it downstream must take reasonable efforts to communicate these terms to their own users. If it is sold as a standalone product, purchasers must be told the data is available free of charge from the IMF. Some statistical products incorporate third-party information under separate terms`;
var STATCITE_URL = "https://statcite.com";
function retrievedVia(date, through) {
  const chain = through ? `${through} and StatCite` : "StatCite";
  return `Retrieved ${date} via ${chain} (${STATCITE_URL}).`;
}
function bibtexEscape(s) {
  return s.replace(/[\r\n]+/g, " ").replace(/[{}\\]/g, "").replace(/([&%$#_])/g, "\\$1");
}
function bibtexUrl(u) {
  return u.replace(/[\r\n]+/g, "").replace(/\{/g, "%7B").replace(/\}/g, "%7D");
}
function withExports(raw) {
  const c = {
    ...raw,
    source: stripControls(raw.source),
    dataset: stripControls(raw.dataset),
    series_name: stripControls(raw.series_name),
    attribution: stripControls(raw.attribution),
    citation_text: stripControls(raw.citation_text),
    ...raw.notices ? { notices: raw.notices.map(stripControls) } : {}
  };
  const year = c.retrieved_at.slice(0, 4);
  const key = `${c.source.split(/[^A-Za-z]/)[0].toLowerCase() || "statcite"}_${c.series_id.replace(/[^A-Za-z0-9]+/g, "_")}_${year}`;
  const bibtex = `@misc{${key},
  author = {{${bibtexEscape(c.source)}}},
  title = {{${bibtexEscape(c.dataset)}: ${bibtexEscape(c.series_name)}}},
  year = {${year}},
  url = {${bibtexUrl(c.source_url)}},
  note = {Series ${bibtexEscape(c.series_id)}. ${retrievedVia(c.retrieved_at)} ${bibtexEscape(c.attribution)}}
}`;
  const apa = `${c.source}. (n.d.). ${c.series_name} [Data set]. ${c.dataset}. Retrieved ${c.retrieved_at}, from ${c.source_url}`;
  return { ...c, export_formats: { bibtex, apa } };
}
function worldBankCitation(ctx, opts) {
  const loc = opts.iso3 ? `?locations=${opts.iso3}` : "";
  const sourceUrl = `https://data.worldbank.org/indicator/${opts.indicatorId}${loc}`;
  const date = today(ctx);
  return withExports({
    source: "World Bank",
    dataset: "World Development Indicators",
    series_id: opts.indicatorId,
    series_name: opts.indicatorName,
    source_url: sourceUrl,
    api_url: opts.apiUrl,
    license: "CC BY 4.0",
    attribution: `The World Bank: World Development Indicators: ${opts.indicatorName}`,
    retrieved_at: date,
    citation_text: `World Bank, World Development Indicators, series ${opts.indicatorId} (${opts.indicatorName})${opts.lastUpdated ? `, data last updated ${opts.lastUpdated}` : ""}. ${retrievedVia(date)} ${sourceUrl}`
  });
}
function dbnomicsCitation(ctx, opts) {
  const sourceUrl = `https://db.nomics.world/${opts.providerCode}/${encodeURIComponent(opts.datasetCode)}/${encodeURIComponent(opts.seriesCode)}`;
  const date = today(ctx);
  const isImf = opts.providerCode === "IMF";
  return withExports({
    source: opts.providerName,
    dataset: opts.datasetName,
    series_id: `${opts.providerCode}/${opts.datasetCode}/${opts.seriesCode}`,
    series_name: opts.seriesName,
    source_url: sourceUrl,
    api_url: opts.apiUrl,
    license: isImf ? IMF_LICENSE : `${opts.providerName} terms apply. Retrieved via DBnomics (open aggregator)`,
    attribution: isImf ? `Source: International Monetary Fund, ${opts.datasetName}, ${sourceUrl}` : `Source: ${opts.providerName} (via DBnomics)`,
    retrieved_at: date,
    citation_text: `${opts.providerName}, ${opts.datasetName}, series ${opts.seriesCode} (${opts.seriesName}). ${retrievedVia(date, "DBnomics")} ${sourceUrl}`
  });
}
function imfDataMapperCitation(ctx, opts) {
  const date = today(ctx);
  const datasetName = opts.dataset === "FM" ? "IMF Fiscal Monitor" : "IMF World Economic Outlook";
  const alreadyNamed = /world economic outlook|fiscal monitor/i.test(opts.editionLabel);
  const datasetSuffix = alreadyNamed ? "" : ` (${datasetName})`;
  return withExports({
    source: "International Monetary Fund",
    dataset: opts.editionLabel,
    series_id: `imf/${opts.code}`,
    series_name: opts.seriesName,
    source_url: opts.sourceUrl,
    api_url: opts.apiUrl,
    license: IMF_LICENSE,
    // The IMF's terms specify this exact attribution shape: "Source:
    // International Monetary Fund, Database Name, <<link to the dataset>>."
    // A bare "Source: IMF" omits the database and link the terms ask for.
    attribution: `Source: International Monetary Fund, ${opts.editionLabel}, ${opts.sourceUrl}`,
    retrieved_at: date,
    citation_text: `International Monetary Fund, ${opts.editionLabel}${datasetSuffix}, ${opts.seriesName}, series ${opts.code}. ${retrievedVia(date, "the IMF DataMapper API")} ${opts.sourceUrl}`,
    ...opts.lastModified ? { notices: [`IMF data load timestamp: ${opts.lastModified} UTC.`] } : {}
  });
}
function fredCitation(ctx, opts) {
  const sourceUrl = `https://fred.stlouisfed.org/series/${opts.seriesId}`;
  const date = today(ctx);
  return withExports({
    source: "Federal Reserve Bank of St. Louis (FRED)",
    dataset: "FRED, Federal Reserve Economic Data",
    series_id: opts.seriesId,
    series_name: opts.seriesName,
    source_url: sourceUrl,
    api_url: opts.apiUrl ? opts.apiUrl.replace(/api_key=[^&]+/, "api_key=REDACTED") : void 0,
    license: "FRED\xAE API Terms of Use; check series page for third-party data owners",
    attribution: `Federal Reserve Bank of St. Louis, FRED series ${opts.seriesId}`,
    retrieved_at: date,
    citation_text: `Federal Reserve Bank of St. Louis, FRED, series ${opts.seriesId} (${opts.seriesName}). ${retrievedVia(date)} ${sourceUrl}`,
    notices: [FRED_NOTICE]
  });
}
function ecbFxCitation(ctx, opts) {
  const date = today(ctx);
  const sourceUrl = "https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html";
  return withExports({
    source: "European Central Bank",
    dataset: "Euro foreign exchange reference rates (via Frankfurter)",
    series_id: `ECB/${opts.base}${opts.quote}`,
    series_name: `${opts.base}/${opts.quote} reference exchange rate`,
    source_url: sourceUrl,
    api_url: opts.apiUrl,
    license: "ECB reference rates are published for information purposes and may be reused with attribution",
    attribution: "Source: European Central Bank euro foreign exchange reference rates",
    retrieved_at: date,
    citation_text: `European Central Bank, euro foreign exchange reference rates, ${opts.base}/${opts.quote} as of ${opts.rateDate} (via Frankfurter). ${retrievedVia(date)} ${sourceUrl}`,
    notices: [
      "ECB reference rates are indicative and 'for information purposes'. They are not transaction rates."
    ]
  });
}
function usdPegCitation(peg) {
  const date = peg.sourceRead;
  return withExports({
    source: peg.authority,
    dataset: "Official fixed exchange rate (US dollar peg)",
    series_id: `peg/${peg.currency}USD`,
    series_name: `${peg.currency} fixed parity against the US dollar, ${peg.parityAsPublished}`,
    source_url: peg.sourceUrl,
    license: "No dataset licence applies: a legal exchange-rate parity is a published fact. Attribute the issuing authority",
    attribution: `Source: ${peg.authority}`,
    retrieved_at: date,
    citation_text: `${peg.authority}, ${peg.sourceTitle}: ${peg.currency} fixed to the US dollar at ${peg.parityAsPublished}, ${peg.effectiveFromAsPublished ? `in force since ${peg.effectiveFromAsPublished}` : `confirmed by this source from ${peg.effectiveFrom}`}. ${retrievedVia(date)} ${peg.sourceUrl}`,
    notices: [
      `StatCite read this source on ${peg.sourceRead} and applies the parity as a fixed constant. It does not re-read the source on each request.`
    ]
  });
}
function sdmxCitation(ctx, opts) {
  const date = today(ctx);
  const source = opts.provider === "BIS" ? "Bank for International Settlements" : opts.provider === "IMF" ? "International Monetary Fund" : "European Central Bank";
  const dataset = opts.provider === "BIS" ? `BIS ${opts.flow}` : opts.provider === "IMF" ? opts.datasetLabel ?? opts.flow : `ECB Data Portal ${opts.flow}`;
  return withExports({
    source,
    dataset,
    series_id: `${opts.provider.toLowerCase()}/${opts.flow}/${opts.key}`,
    series_name: opts.seriesName,
    source_url: opts.sourceUrl,
    api_url: opts.apiUrl,
    license: opts.provider === "BIS" ? "BIS statistics may be reproduced and redistributed with attribution (see the BIS terms and conditions for statistics)" : opts.provider === "IMF" ? IMF_LICENSE : "ECB content may be reproduced with attribution (see the ECB disclaimer and copyright notice)",
    attribution: opts.provider === "BIS" ? "Source: Bank for International Settlements" : opts.provider === "IMF" ? (
      // Same shape the IMF's terms specify for every IMF citation here.
      `Source: International Monetary Fund, ${dataset}, ${opts.sourceUrl}`
    ) : "Source: European Central Bank",
    retrieved_at: date,
    citation_text: `${source}, ${dataset}, series ${opts.key} (${opts.seriesName}). ${retrievedVia(date)} ${opts.sourceUrl}`
  });
}
var ECCB_STAMP_WITHDRAWN = 'The Eastern Caribbean Central Bank stopped printing a "Data as at" stamp on its statistics tables in late September 2026, so this figure carries no currency claim from the bank.';
function eccbStamplessNotice(collected) {
  return collected ? `${ECCB_STAMP_WITHDRAWN} StatCite collected the copy served here from the bank on ${collected}. That is StatCite's collection date, and it says nothing about how current the bank considers the figure.` : ECCB_STAMP_WITHDRAWN;
}
function collectionDate(raw) {
  if (typeof raw !== "string") return void 0;
  const s = raw.trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})(T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?)?$/.exec(s);
  if (!m) return void 0;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const cal = new Date(Date.UTC(y, mo - 1, d));
  if (cal.getUTCFullYear() !== y || cal.getUTCMonth() !== mo - 1 || cal.getUTCDate() !== d) return void 0;
  const written = `${m[1]}-${m[2]}-${m[3]}`;
  if (!m[4]) return written;
  const t = Date.parse(s);
  if (Number.isNaN(t)) return void 0;
  return m[5] ? new Date(t).toISOString().slice(0, 10) : written;
}
function caribstatCitation(ctx, opts) {
  const date = today(ctx);
  const freqWord = opts.frequency === "m" ? "monthly" : opts.frequency === "q" ? "quarterly" : "annual";
  const asAt = opts.dataAsAtRaw ?? opts.dataAsAt;
  const stampless = !asAt && !opts.publishedAt && opts.provider?.toUpperCase() === "ECCB";
  const collected = stampless ? collectionDate(opts.collectedAt) : void 0;
  return withExports({
    source: opts.source,
    dataset: opts.publicationTitle ?? opts.tableTitle ?? "",
    series_id: opts.seriesId,
    series_name: `${opts.rowLabel}, ${opts.countryName} (${freqWord})`,
    source_url: opts.sourceUrl,
    api_url: opts.apiUrl,
    license: "See the source entry in /v1/sources for the licence terms",
    attribution: `Source: ${opts.source}`,
    retrieved_at: date,
    citation_text: `${opts.source}, ${opts.publicationTitle ?? opts.tableTitle}, ${opts.rowLabel}, ${opts.countryName} (${freqWord})` + (asAt ? `, data as at ${asAt}` : opts.publishedAt ? `, published ${opts.publishedAt}` : stampless ? `, no currency stamp from the bank${collected ? `, collected by StatCite on ${collected}` : ""}` : "") + `. ${retrievedVia(date)} ${opts.attachmentUrl ?? opts.sourceUrl}`,
    ...asAt ? {
      notices: [
        `The publishing bank stamps this table "Data as at ${asAt}". That is the source's own currency claim and is not the same as the retrieval date above.`
      ]
    } : opts.publishedAt ? {
      notices: [
        `This source publishes no "data as at" stamp. ${opts.publishedAt} is the date of the publication these figures were taken from, which is a weaker claim: it says when the document appeared, not how current the bank considers the figures. Neither is the retrieval date above.`
      ]
    } : stampless ? { notices: [eccbStamplessNotice(collected)] } : {}
  });
}

// ../server/src/adapters/sdmx.ts
var BIS_POLICY_RATE_AREAS = {
  ARG: "AR",
  AUS: "AU",
  AUT: "AT",
  BEL: "BE",
  BRA: "BR",
  CAN: "CA",
  CHE: "CH",
  CHL: "CL",
  CHN: "CN",
  COL: "CO",
  CZE: "CZ",
  DEU: "DE",
  DNK: "DK",
  ESP: "ES",
  FRA: "FR",
  GBR: "GB",
  GRC: "GR",
  HKG: "HK",
  HRV: "HR",
  HUN: "HU",
  IDN: "ID",
  IND: "IN",
  ISL: "IS",
  ISR: "IL",
  ITA: "IT",
  JPN: "JP",
  KOR: "KR",
  KWT: "KW",
  MAR: "MA",
  MEX: "MX",
  MKD: "MK",
  MYS: "MY",
  NLD: "NL",
  NOR: "NO",
  NZL: "NZ",
  PER: "PE",
  PHL: "PH",
  POL: "PL",
  PRT: "PT",
  ROU: "RO",
  RUS: "RU",
  SAU: "SA",
  SRB: "RS",
  SWE: "SE",
  THA: "TH",
  TUR: "TR",
  USA: "US",
  ZAF: "ZA",
  // The euro area: BIS "XM", StatCite ISO3 "EMU". This single line is the bug fix.
  EMU: "XM"
};
var IMF_GROUP_ATTRIBUTES = ["BASE_YEAR", "LATEST_ACTUAL_ANNUAL_DATA"];
function countryIndicatorGroupKey(structure, seriesKey) {
  const seriesDims = structure?.dimensions?.series ?? [];
  const obsDims = structure?.dimensions?.observation ?? [];
  const all = [...seriesDims, ...obsDims];
  const posOf = (d, i) => typeof d.keyPosition === "number" ? d.keyPosition : i;
  const seriesParts = seriesKey.split(":");
  const parts = Array(all.length).fill("");
  let found = 0;
  seriesDims.forEach((d, i) => {
    if (d?.id === "COUNTRY" || d?.id === "INDICATOR") {
      const part = seriesParts[i];
      if (part === void 0 || part === "") return;
      parts[posOf(d, i)] = part;
      found += 1;
    }
  });
  return found === 2 ? parts.join(":") : void 0;
}
function readGroupAttributes(root, structure, seriesKey) {
  const out = {};
  const defs = structure?.attributes?.dimensionGroup ?? [];
  const groups = root?.dataSets?.[0]?.dimensionGroupAttributes ?? {};
  const groupKey = countryIndicatorGroupKey(structure, seriesKey);
  const entry = groupKey === void 0 ? void 0 : groups[groupKey];
  if (!Array.isArray(entry)) return out;
  for (const id of IMF_GROUP_ATTRIBUTES) {
    const idx = defs.findIndex((d) => d?.id === id);
    if (idx < 0) continue;
    const raw = entry[idx];
    let v;
    if (Array.isArray(raw)) v = raw[0];
    else if (typeof raw === "number") v = defs[idx]?.values?.[raw]?.id ?? defs[idx]?.values?.[raw]?.value;
    else v = raw;
    if (typeof v === "string" && v.trim() !== "") out[id] = v.trim();
  }
  return out;
}
function buildUrl(provider, flow, key, lastN, attributes = false) {
  if (provider === "BIS") {
    return `https://stats.bis.org/api/v2/data/dataflow/BIS/${flow}/1.0/${key}?${lastN ? `lastNObservations=${lastN}&` : ""}format=sdmx-json`;
  }
  if (provider === "IMF") {
    return `https://api.imf.org/external/sdmx/3.0/data/dataflow/${flow}/${key}?format=sdmx-json${attributes ? "&attributes=all" : ""}`;
  }
  return `https://data-api.ecb.europa.eu/service/data/${flow}/${key}?format=jsondata${lastN ? `&lastNObservations=${lastN}` : ""}`;
}
function stalenessBudgetMonths(freq) {
  return freq === "D" ? 2 : freq === "M" ? 4 : 18;
}
function monthsBetween(latestPeriod, now) {
  const m = latestPeriod.match(/^(\d{4})-?(\d{2})?/);
  if (!m) return 0;
  const y = parseInt(m[1], 10);
  const mo = m[2] ? parseInt(m[2], 10) : 12;
  return (now.getUTCFullYear() - y) * 12 + (now.getUTCMonth() + 1 - mo);
}
var hasValue2 = (d) => {
  const first = Object.values(pickRoot(d)?.dataSets?.[0]?.series ?? {})[0];
  return Object.values(first?.observations ?? {}).some((o) => Array.isArray(o) && o[0] != null && o[0] !== "");
};
var SDMX_RECENT = 60;
async function fetchSdmxSeries(provider, flow, key, opts = {}) {
  const withAttributes = provider === "IMF" && opts.attributes === true;
  const apiUrl = buildUrl(provider, flow, key, opts.full ? void 0 : SDMX_RECENT, withAttributes);
  const body = await fetchJson(apiUrl, {
    ttlSeconds: opts.ttlSeconds ?? 3600,
    timeoutMs: 8e3,
    ...opts.hostState ? { hostState: opts.hostState } : {},
    ...opts.countIn ? { countIn: opts.countIn } : {},
    skipSpent: opts.skipSpent,
    // BIS content-negotiates SDMX-JSON ONLY via this vendor media type; with a
    // plain application/json Accept it returns XML with a 200. The URL also
    // carries ?format=sdmx-json, which works but is absent from the published
    // OpenAPI spec — the header is the contractual path, the param the belt.
    ...provider === "BIS" ? { accept: "application/vnd.sdmx.data+json" } : {},
    copies: opts.copies && { store: opts.copies, holds: hasValue2 },
    // Shape validation doubles as the XML guard: an XML body never parses to
    // an object carrying these keys, and a 200-with-XML would otherwise be
    // cached and reparsed forever.
    validate: (d) => {
      const root2 = pickRoot(d);
      return Boolean(root2 && root2.dataSets && structureOf(root2));
    }
  });
  const root = pickRoot(body);
  if (!root) throw new Error(`${provider} returned an unexpected SDMX payload shape for ${flow}/${key}`);
  const structure = structureOf(root);
  const periods = structure?.dimensions?.observation?.[0]?.values ?? [];
  const seriesMap = root.dataSets?.[0]?.series ?? {};
  if (Object.keys(seriesMap).length === 0) {
    throw new NoSeriesForKeyError(
      `${provider} returned 200 but no series for ${flow}/${key}. The series key is not valid for this dataflow (usually a wrong dimension order or an unknown code). Treated as a request error, not as an absence of published data.`
    );
  }
  const first = Object.values(seriesMap)[0];
  const obsMap = first?.observations ?? {};
  const observations = Object.entries(obsMap).map(([idx, tuple]) => {
    const p = periods[Number(idx)];
    const period = p?.value ?? p?.id;
    const raw = Array.isArray(tuple) ? tuple[0] : void 0;
    const value = raw == null || raw === "" ? null : Number(raw);
    return { period: period ?? "", value: value != null && Number.isFinite(value) ? value : null };
  }).filter((o) => o.period).sort((a, b) => a.period < b.period ? -1 : a.period > b.period ? 1 : 0);
  const out = {
    observations,
    name: structure?.name,
    apiUrl,
    copiedAt: copyDateOf(body),
    // The attributes belong to the same series the observations were read from.
    ...withAttributes ? { groupAttributes: readGroupAttributes(root, structure, Object.keys(seriesMap)[0] ?? "") } : {}
  };
  const latest = provider === "IMF" ? void 0 : observations.filter((o) => o.value != null).at(-1);
  if (latest) {
    const lag = monthsBetween(latest.period, out.copiedAt ?? opts.now ?? /* @__PURE__ */ new Date());
    const budget = stalenessBudgetMonths(key.split(".")[0] ?? "M");
    if (lag > budget) {
      out.stalenessNote = `Upstream freshness warning: the newest published observation for this ${provider} series ${out.copiedAt ? "in the stored copy " : ""}is ${latest.period}, about ${lag} months old${out.copiedAt ? " when the copy was read" : ""}, beyond the ${budget}-month expectation for its frequency. ` + (out.copiedAt ? "The source may have stopped updating this flow. " : "The source is returning data successfully but may have stopped updating this flow. ") + "Treat the latest value as possibly superseded and check the provider directly.";
    }
  }
  return out;
}
function structureOf(root) {
  return root?.structure ?? (Array.isArray(root?.structures) ? root.structures[0] : void 0);
}
function pickRoot(d) {
  if (!d || typeof d !== "object") return void 0;
  const any = d;
  if (any.data && any.data.dataSets) return any.data;
  if (any.dataSets) return any;
  return void 0;
}

// ../server/src/adapters/caribstat.ts
var CARIBSTAT_ENABLED = true;
var CARIBSTAT_ORIGIN = "https://asokore.github.io/caribstat";
function decodeRow(raw) {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}
var ID_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
var MAX_ROW_SELECTOR = 200;
function malformedId(id, why, example) {
  return new ToolError(`Malformed caribstat series id '${quoteInput(id, 120)}': ${why}. ${example} Add '#Row Label' (over HTTP, &row=<label>) to select one row.`, {
    series_id: quoteInput(id, 200)
  });
}
function parseCaribstatId(id) {
  const rest = id.replace(/^caribstat\//i, "");
  const hashAt = rest.indexOf("#");
  const pathPart = hashAt >= 0 ? rest.slice(0, hashAt) : rest;
  const rowPart = hashAt >= 0 ? rest.slice(hashAt + 1) : void 0;
  if (rowPart && rowPart.length > MAX_ROW_SELECTOR) {
    throw new ToolError(
      `The row selector in this caribstat id is ${rowPart.length} characters long. Row labels are at most ${MAX_ROW_SELECTOR} characters, so name the row as the table lists it.`,
      { series_id: quoteInput(id, 200) }
    );
  }
  const bits = pathPart.split("/");
  if (bits[0]?.toLowerCase() === "cbb") {
    if (bits.length < 3) {
      throw new ToolError(
        `Malformed caribstat series id '${id}'. Central Bank of Barbados ids have the form 'caribstat/CBB/{category}/{sheet}', e.g. 'caribstat/CBB/balance-of-payments-reports/analytical-summary'. Add '#Row Label' (over HTTP, &row=<label>) to select one row.`,
        { series_id: id }
      );
    }
    const cbbSegments = bits.slice(1);
    if (!cbbSegments.every((seg) => ID_SEGMENT.test(seg))) {
      throw malformedId(id, "each part of the path must be a slug of letters, digits, '-' or '_'", "Example: 'caribstat/CBB/balance-of-payments-reports/analytical-summary'.");
    }
    return {
      provider: "CBB",
      table: bits.slice(1, -1).join("/"),
      sheet: bits[bits.length - 1],
      iso3: "BRB",
      freq: "a",
      ...rowPart ? { row: decodeRow(rowPart) } : {}
    };
  }
  if (bits.length < 3) {
    throw new ToolError(
      `Malformed caribstat series id '${id}'. Expected 'caribstat/{PROVIDER}/{table}/{ISO3}.{freq}', e.g. 'caribstat/ECCB/total-public-sector-debt/AIA.a'. Add '#Row Label' (over HTTP, &row=<label>) to select one row.`,
      { series_id: id }
    );
  }
  const provider = bits[0];
  if (provider.toLowerCase() !== "eccb") {
    throw malformedId(id, `unknown provider '${quoteInput(provider, 40)}'. The providers are ECCB and CBB`, "Example: 'caribstat/ECCB/total-public-sector-debt/AIA.a'.");
  }
  if (bits.length !== 3) {
    throw malformedId(id, "ECCB ids have exactly one table segment", "Example: 'caribstat/ECCB/total-public-sector-debt/AIA.a'.");
  }
  const last = bits[bits.length - 1];
  const table = bits[1];
  if (!ID_SEGMENT.test(table)) {
    throw malformedId(id, "the table must be a slug of letters, digits, '-' or '_'", "Example: 'caribstat/ECCB/total-public-sector-debt/AIA.a'.");
  }
  const dot = last.lastIndexOf(".");
  if (dot < 1) {
    throw new ToolError(
      `Malformed caribstat series id '${id}': the last segment must be '{ISO3}.{freq}' (frequency a, q or m), e.g. 'AIA.a'.`,
      { series_id: id }
    );
  }
  const iso3 = last.slice(0, dot).toUpperCase();
  const freq = last.slice(dot + 1).toLowerCase();
  if (!/^[A-Z]{3}$/.test(iso3)) {
    throw malformedId(id, "the country must be a three-letter ISO code", "Example: 'caribstat/ECCB/total-public-sector-debt/AIA.a'.");
  }
  if (!["a", "q", "m"].includes(freq)) {
    throw new ToolError(`Unsupported caribstat frequency '${freq}' in '${id}'. Use a (annual), q (quarterly) or m (monthly).`, {
      series_id: id
    });
  }
  return { provider: provider.toUpperCase(), table, iso3, freq, row: rowPart?.trim() || void 0 };
}
function inferFrequency(periods) {
  const p = (periods ?? []).find((x) => typeof x === "string");
  if (!p) return "a";
  if (/^\d{4}-Q[1-4]$/i.test(p)) return "q";
  if (/^\d{4}-\d{2}$/.test(p)) return "m";
  return "a";
}
var CARIBSTAT_CACHE_EPOCH = "2026-11-06a";
function caribstatUrl(p, origin = CARIBSTAT_ORIGIN) {
  const v = `?v=${CARIBSTAT_CACHE_EPOCH}`;
  const enc = (path) => path.split("/").map(encodeURIComponent).join("/");
  if (p.provider.toLowerCase() === "cbb") {
    return `${origin}/data/cbb/${enc(p.table)}/${enc(p.sheet ?? "")}.json${v}`;
  }
  return `${origin}/data/${enc(p.provider.toLowerCase())}/${enc(p.table)}/${enc(p.freq)}/${enc(p.iso3)}.json${v}`;
}
function canonicalCaribstatBase(p) {
  return p.provider === "CBB" ? `caribstat/CBB/${p.table}/${p.sheet}` : `caribstat/${p.provider}/${p.table}/${p.iso3}.${p.freq}`;
}
function withOccurrence(row, n, total) {
  return total > 1 || !row.label.trim() ? { ...row, label: `${row.label} [${n} of ${total}]` } : row;
}
function docRef(d) {
  return d.table_id || [d.category, d.sheet].filter(Boolean).join("/") || d.source_id || "unknown table";
}
var ROW_LIST_LIMIT = 40;
function rowList(labels, format = (l) => l, separator = " | ") {
  const shown = labels.slice(0, ROW_LIST_LIMIT).map(format).join(separator);
  return labels.length > ROW_LIST_LIMIT ? `${shown}${separator}... and ${labels.length - ROW_LIST_LIMIT} more` : shown;
}
function lastValued(row) {
  return row.observations.reduce((last, o) => o.value != null && o.period > last ? o.period : last, "");
}
function rowSpan(row) {
  const first = row.observations.find((o) => o.value != null)?.period;
  return first ? `${first} to ${lastValued(row)}` : "no values";
}
function rowNames(doc, spans = false) {
  const total = /* @__PURE__ */ new Map();
  for (const s of doc.series) total.set(s.label, (total.get(s.label) ?? 0) + 1);
  const seen = /* @__PURE__ */ new Map();
  return doc.series.map((s) => {
    if (total.get(s.label) === 1 && s.label.trim()) return s.label;
    const n = (seen.get(s.label) ?? 0) + 1;
    seen.set(s.label, n);
    return `${s.label}[${n}]${spans ? ` (${rowSpan(s)})` : ""}`;
  });
}
function defaultRowIndex(doc) {
  const endYear = (s) => Number(lastValued(s).slice(0, 4));
  let best = 0;
  doc.series.forEach((s, i) => {
    if (s.label === doc.series[0].label && lastValued(s) > lastValued(doc.series[best])) best = i;
  });
  return endYear(doc.series[best]) - endYear(doc.series[0]) >= 2 ? best : 0;
}
function selectRow(doc, want) {
  if (!doc.series?.length) {
    throw new ToolError(`caribstat document for ${docRef(doc)}/${doc.country.iso3} contains no series rows.`, {
      table: docRef(doc),
      country: doc.country.iso3,
      no_published_data: true
    });
  }
  if (!want) {
    const i = defaultRowIndex(doc);
    const same = doc.series.filter((s) => s.label === doc.series[i].label);
    return withOccurrence(doc.series[i], same.indexOf(doc.series[i]) + 1, same.length);
  }
  const trimmed = want.trim().replace(/(\[\d+\]) \([^()]{1,40}\)$/, "$1");
  const occ = /\[(\d+)(?:\s+of\s+\d+)?\]$/i.exec(trimmed);
  const wantLabel = occ ? trimmed.slice(0, occ.index).trim() : want;
  const anyCase = doc.series.filter((s) => s.label.toLowerCase() === wantLabel.toLowerCase());
  const exact = anyCase.filter((s) => s.label === wantLabel);
  const matches = exact.length && (!occ || Number(occ[1]) <= exact.length) ? exact : anyCase;
  if (occ) {
    const n = Number(occ[1]);
    if (n >= 1 && n <= matches.length) return withOccurrence(matches[n - 1], n, matches.length);
    throw new ToolError(
      `Row '${wantLabel}' occurs ${matches.length} time(s) in ${docRef(doc)}/${doc.country.iso3}, so [${n}] is out of range.`,
      { table: docRef(doc), country: doc.country.iso3, occurrences: matches.length }
    );
  }
  if (matches.length > 1) {
    const first = (r) => r.observations.find((o) => o.value != null)?.value ?? "no values";
    throw new ToolError(
      `Row selector '${wantLabel}' matches ${matches.length} different rows in ${docRef(doc)}/${doc.country.iso3}, which the source repeats under different headings. They are distinct series: ` + matches.map((m, i) => `[${i + 1}] ${rowSpan(m)}, first value ${first(m)}`).join(", ") + `. Select one with '${wantLabel}[1]' \u2026 '${wantLabel}[${matches.length}]'.`,
      {
        table: docRef(doc),
        country: doc.country.iso3,
        ambiguous_label: wantLabel,
        occurrences: matches.length
      }
    );
  }
  if (matches.length === 1) return matches[0];
  const prefixed = doc.series.filter((s) => s.label.toLowerCase().startsWith(want.toLowerCase()));
  if (prefixed.length === 1) return prefixed[0];
  if (prefixed.length > 1) {
    throw new ToolError(
      `Row selector '${want}' is ambiguous in ${docRef(doc)}/${doc.country.iso3}: it matches ${prefixed.length} rows (${rowList(
        prefixed.map((s) => s.label),
        (l) => `"${l}"`,
        ", "
      )}). Use the exact label.`,
      { table: docRef(doc), country: doc.country.iso3, matches: prefixed.map((s) => s.label) }
    );
  }
  const near = doc.series.map((s) => s.label).filter((l) => l.toLowerCase().includes(want.toLowerCase()));
  throw new ToolError(
    near.length ? `No row '${want}' in ${docRef(doc)}/${doc.country.iso3}, but ${near.length} row(s) contain those words: ${rowList(near)}. Use the exact label.` : `No row '${want}' in ${docRef(doc)}/${doc.country.iso3}. Available rows: ${rowList(rowNames(doc, true))}`,
    { table: docRef(doc), country: doc.country.iso3, available_rows: rowNames(doc) }
  );
}
async function fetchCaribstatSeries(id, opts = {}) {
  const parsed = parseCaribstatId(id);
  const needsRow = !parsed.row && parsed.provider === "ECCB" ? CARIBSTAT_CATALOGUE.find((e) => e.provider === "ECCB" && e.table === parsed.table && e.rowRequired) : void 0;
  if (needsRow) {
    throw new ToolError(
      `${needsRow.title} needs a row. ${needsRow.rowRequired} Add one to the id, e.g. '${canonicalCaribstatBase(parsed)}#${needsRow.sampleRow}'.`,
      { series_id: canonicalCaribstatBase(parsed), example_row: needsRow.sampleRow }
    );
  }
  const withheldBy = parsed.provider === "ECCB" ? CARIBSTAT_CATALOGUE.find((e) => e.provider === "ECCB" && e.table === parsed.table && e.withheld?.includes(parsed.iso3 ?? "")) : void 0;
  if (withheldBy) {
    throw new ToolError(
      `No CaribStat series '${canonicalCaribstatBase(parsed)}'. The ECCB publishes ${withheldBy.title} for ${withheldBy.geographies} of its nine geographies. For ${ECCB_GEOGRAPHIES[parsed.iso3 ?? ""] ?? parsed.iso3} its table shows no figures, so nothing is collected. Not covered: ${withheldBy.withheld.join(", ")}.`,
      { series_id: canonicalCaribstatBase(parsed), no_published_data: true, not_covered: withheldBy.withheld }
    );
  }
  const apiUrl = caribstatUrl(parsed, opts.origin ?? CARIBSTAT_ORIGIN);
  let doc;
  try {
    doc = await fetchJson(apiUrl, {
      // Six hours: the banks publish monthly at best. A document carries the
      // bank's data_as_at where the bank printed one, and its retrieved_at
      // always, so a consumer can see which claim a date is.
      ttlSeconds: opts.ttlSeconds ?? 21600,
      timeoutMs: 8e3,
      hostState: opts.hostState,
      validate: (d) => {
        const x = d;
        return Boolean(x && typeof x === "object" && Array.isArray(x.series) && x.country?.iso3 && x.source);
      }
    });
  } catch (e) {
    if (e instanceof Error && /HTTP 404/.test(e.message)) {
      const cbb = parsed.provider === "CBB" ? CARIBSTAT_CATALOGUE.filter((x) => x.provider === "CBB") : [];
      if (cbb.length) {
        const known = cbb.find((x) => x.table === parsed.table);
        throw new ToolError(
          `No CaribStat series '${canonicalCaribstatBase(parsed)}'. ` + (known ? `The Central Bank of Barbados table '${known.table}' has these sheets: ${known.sheets.join(", ")}.` : `The Central Bank of Barbados tables are: ${cbb.map((x) => x.table).join(", ")}.`),
          { series_id: canonicalCaribstatBase(parsed), api_url: apiUrl, no_published_data: true, ...known ? { available_sheets: known.sheets } : { available_tables: cbb.map((x) => x.table) } }
        );
      }
      throw new ToolError(
        `No CaribStat series '${canonicalCaribstatBase(parsed)}'. That combination of table, country and frequency is not collected. Not every table exists at every frequency: consumer-price-index is annual and quarterly only, and public-sector-debt is annual only.`,
        { series_id: canonicalCaribstatBase(parsed), api_url: apiUrl, no_published_data: true }
      );
    }
    throw e;
  }
  doc = sanitiseDoc(doc);
  let want = parsed.row;
  if (parsed.provider === "CBB") {
    const named = nameCbbRows(doc, `${parsed.table}/${parsed.sheet}`);
    doc = named.doc;
    if (want) want = named.resolve(want);
  }
  const row = selectRow(doc, want);
  const unit = row.unit ?? (parsed.provider === "CBB" ? cbbUnit(`${parsed.table}/${parsed.sheet}`, row.label) : void 0);
  const future = new Set(Array.isArray(doc.future_periods) ? doc.future_periods : []);
  const observations = future.size ? row.observations.map((o) => future.has(o.period) && o.value !== null ? { ...o, note: bankFutureNote(o.period) } : o) : row.observations;
  let defaultRow;
  if (!parsed.row && doc.series.length > 1) {
    const i = defaultRowIndex(doc);
    const repeated = doc.series.filter((s) => s.label === doc.series[i].label).length;
    defaultRow = { selector: rowNames(doc)[i], rows: rowNames(doc, true), ...i > 0 ? { repeated } : {} };
  }
  return {
    doc,
    label: row.label,
    unit,
    ...parsed.provider === "CBB" && !unit ? { unitNote: CBB_UNIT_NOTE } : {},
    observations,
    apiUrl,
    canonicalBase: canonicalCaribstatBase(parsed),
    rowSelected: Boolean(parsed.row),
    provider: parsed.provider,
    ...defaultRow ? { defaultRow } : {}
  };
}
var PROVIDER_HOME = {
  eccb: "https://www.eccb-centralbank.org",
  cbb: "https://www.centralbank.org.bb"
};
function cleanReview(raw) {
  const r = raw ?? {};
  if (![r.bank, r.geography, r.kind, r.title, r.posted, r.covers_to, r.url].every((f) => typeof f === "string")) return [];
  const home = PROVIDER_HOME[r.bank.toLowerCase()];
  const url = httpsUrl(r.url);
  const title = cleanLabel(r.title, 200).replace(/"/g, "'");
  const posted = r.posted;
  const covers = r.covers_to;
  const tomorrow = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  const ok = home !== void 0 && title.length > 0 && url?.startsWith(`${home}/`) && /^[A-Z]{3}$/.test(r.geography) && (r.kind === "review" || r.kind === "outlook") && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(posted) && /^\d{4}-(0[1-9]|1[0-2])$/.test(covers) && // A publication cannot run past the month it was posted, nor be posted in
  // the future. Checked here so one bad entry cannot flag every series.
  posted <= tomorrow && covers <= posted.slice(0, 7);
  return ok ? [{ ...r, title, url }] : [];
}
var REVIEWS_BACKOFF_MS = 5 * 60 * 1e3;
var reviewsBackoffUntil = 0;
async function fetchBankReviews(opts = {}) {
  if (Date.now() < reviewsBackoffUntil) return [];
  try {
    const url = `${opts.origin ?? CARIBSTAT_ORIGIN}/data/reviews.json?v=${CARIBSTAT_CACHE_EPOCH}`;
    const doc = await fetchJson(url, {
      ttlSeconds: 21600,
      timeoutMs: 2e3,
      retry: false,
      countIn: opts.countIn,
      validate: (d) => Array.isArray(d?.reviews)
    });
    return doc.reviews.flatMap(cleanReview);
  } catch (e) {
    reviewsBackoffUntil = Date.now() + REVIEWS_BACKOFF_MS;
    console.warn(`caribstat reviews unavailable, notices off for 5 minutes: ${e instanceof Error ? e.message : String(e)}`);
    return [];
  }
}
function periodEnd(period) {
  const m = /^(\d{4})(?:-(\d{2})|-Q([1-4]))?$/.exec(period);
  if (!m) return void 0;
  if (m[3]) return { month: `${m[1]}-${String(Number(m[3]) * 3).padStart(2, "0")}`, annual: false };
  return { month: `${m[1]}-${m[2] ?? "12"}`, annual: !m[2] };
}
var monthCount = (ym) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7));
var REVIEW_REACH_MONTHS = 60;
function reviewNotice(reviews, series) {
  let end;
  let lastPeriod = "";
  for (const o of series.observations) {
    if (o.value === null) continue;
    const e = periodEnd(o.period);
    if (e === void 0) return void 0;
    if (end === void 0 || e.month > end.month) {
      end = e;
      lastPeriod = o.period;
    }
  }
  if (end === void 0) return void 0;
  const { month, annual } = end;
  const answered = annual ? `${Number(month.slice(0, 4)) + 1}-11` : month;
  const newer = reviews.filter((r) => r.bank === series.provider && r.geography === series.iso3 && r.covers_to > answered).filter((r) => monthCount(r.covers_to) - monthCount(month) <= REVIEW_REACH_MONTHS).sort((a, b) => byText(b.kind, a.kind));
  if (newer.length === 0) return void 0;
  const named = newer.map((r) => `"${r.title}" (posted ${r.posted}, ${r.url})`).join(" and ");
  return `This series ends at ${lastPeriod}. ${series.source} has posted ${named}, which may hold newer figures. StatCite does not serve figures from ${newer.length > 1 ? "these publications" : "that publication"}.`;
}
function sanitiseDoc(doc) {
  const home = PROVIDER_HOME[String(doc.source_id ?? "").toLowerCase()] ?? PROVIDER_HOME[doc.country?.iso3 === "BRB" ? "cbb" : "eccb"];
  return {
    ...doc,
    source: cleanLabel(doc.source, 120),
    source_url: httpsUrl(doc.source_url) ?? home,
    ...doc.attachment_url !== void 0 ? { attachment_url: httpsUrl(doc.attachment_url) } : {},
    ...doc.table_title !== void 0 ? { table_title: cleanLabel(doc.table_title) } : {},
    ...doc.publication_title !== void 0 ? { publication_title: cleanLabel(doc.publication_title) } : {},
    ...doc.sheet !== void 0 ? { sheet: cleanLabel(doc.sheet, 120) } : {},
    // The date stamps go into citation_text and notices too. An empty result
    // becomes undefined, so a stamp made only of control characters cannot
    // win the `data_as_at_raw ?? data_as_at` choice and hide the real date.
    ...doc.data_as_at !== void 0 ? { data_as_at: cleanLabel(doc.data_as_at, 60) || void 0 } : {},
    ...doc.data_as_at_raw !== void 0 ? { data_as_at_raw: cleanLabel(doc.data_as_at_raw, 60) || void 0 } : {},
    ...doc.published_at !== void 0 ? { published_at: cleanLabel(doc.published_at, 60) || void 0 } : {},
    // Our collection time reaches citation text on a stampless ECCB document,
    // so it is cleaned like the bank's dates. The citation then keeps only a
    // real calendar date from it (collectionDate in core/citations.ts).
    ...doc.retrieved_at !== void 0 ? { retrieved_at: cleanLabel(doc.retrieved_at, 60) } : {},
    country: { ...doc.country, name: cleanLabel(doc.country?.name, 120) },
    series: doc.series.map((s) => ({ ...s, label: cleanLabel(s.label) }))
  };
}
var split = (index, heading, first, second, collected = heading) => [
  [index, collected, `${heading}: ${first}`],
  [index + 1, "", `${heading}: ${second}`]
];
var DEPOSIT_LABELS = [
  [0, "Central Bank"],
  [2, "Other Depository Corporations"],
  [5, "Government"],
  [7, "Non-Residents"],
  [10, "Other Financial Corporations"],
  [12, "Public Non-Financial Corporations"],
  [14, "Private Non-Financial Corporations"],
  [16, "Other Resident Sectors"]
].flatMap(([i, holder]) => split(i, holder, "Transferable", "Other"));
var CBB_LABELS = {
  "trade-in-goods-barbados/g1": {
    misleading: true,
    rows: [
      [0, "G3A", "Imports (CIF)"],
      [1, "Total", "Exports (FOB): Total"],
      [2, "G2", "Exports (FOB): Domestic"],
      [3, "G4A", "Exports (FOB): Re-Exports"]
    ]
  },
  "labour-statistics/table-i5d": {
    misleading: true,
    rows: [
      "Employer",
      "Government Employee - Total",
      "Private Employee - Total",
      "Self Employed - Total",
      "Unpaid Family Worker - Total",
      "Apprentice - Total",
      "Other - Total",
      "Not Stated - Total",
      "Total"
    ].flatMap((status, i) => split(i * 2, status, "Male", "Female"))
  },
  "labour-statistics/table-i5e": {
    misleading: true,
    rows: ["1 Month or less", "Between 1 and 3 Months", "Between 3 Months and 1 Year", "Over 1 Year", "Not Stated"].flatMap((length, i) => split(i * 2, length, "Male", "Female"))
  },
  "interest-rates/e1": {
    misleading: true,
    rows: [
      ...split(0, "Deposits: Savings", "Min", "Max"),
      ...split(2, "Deposits: Time: 3 Months", "Min", "Max", "Deposits: Time"),
      ...split(4, "Deposits: Time: 6 Months", "Min", "Max", "(Percentage Per Annum): (Percentage Per Annum)"),
      ...split(6, "Deposits: Time: 12 Months", "Min", "Max", ""),
      [8, "(Percentage Per Annum): Weighted Average", "Deposits: Weighted Average"],
      ...split(9, "Loans: Prime Lending", "Min", "Max"),
      ...split(12, "Loans: Weighted Average", "Total Loans", "Selected Loans")
    ]
  },
  "commercial-banks-deposit-liabilities/bankdeptot": { misleading: true, rows: DEPOSIT_LABELS },
  "commercial-banks-deposit-liabilities/cudeposits": { misleading: true, rows: DEPOSIT_LABELS },
  "commercial-banks-deposit-liabilities/partiiideptot": { misleading: true, rows: DEPOSIT_LABELS },
  "commercial-banks-deposit-liabilities/b2c5": {
    rows: [
      [3, "TOTAL: TOTAL", "New Credit Extended: TOTAL"],
      [19, "PROVISIONAL: Platinum", "Total Number of Cards Issued: Platinum"],
      [20, "Other", "Total Number of Cards Issued: Other"]
    ]
  },
  "statistics/loans-deposits": {
    misleading: true,
    rows: [[8, "BD$Millions: FOREIGN CURRENCY", "LOAN/DEPOSIT RATIO (%): FOREIGN CURRENCY"]]
  },
  "statistics/b2f": { rows: [[14, "PROVISIONAL: Derivatives", "OTHER: Derivatives"]] },
  "statistics/b3f": {
    rows: [
      [4, "INVESTMENT PORTFOLIO BY COUNTRY - BOOK VALUE: Shares & Other Equity (Excl. Venture Capital)", "BARBADOS: Shares & Other Equity (Excl. Venture Capital)"],
      [5, "INVESTMENT PORTFOLIO BY COUNTRY - BOOK VALUE: Derivatives", "BARBADOS: Derivatives"],
      [14, "PROVISIONAL: Derivatives", "OTHER: Derivatives"]
    ]
  },
  "international-reserves/internationalreserves": {
    rows: [[2, "TOTAL: TOTAL", "GROSS FOREIGN ASSETS: TOTAL"], [17, "Other: Other", "RESERVE LIABILITIES: Other"]]
  },
  "depository-corporations-survey/dcs-broadmoney": { rows: [[5, "Total", "DOMESTIC CLAIMS: Total"]] },
  "tourism/h1-processing": { rows: [[11, "Total", "Total Long-Stay Arrivals: Total"]] }
};
var CBB_SHEET_FLOWS = { "trade-in-goods-barbados/g2b": "Domestic exports" };
function nameCbbRows(doc, key) {
  const plain = (label) => label.replace(/\s+/g, " ").trim().toLowerCase();
  const rule = CBB_LABELS[key];
  const rows = rule?.rows ?? [];
  const fits = rows.every(([i, collected, printed]) => {
    const label = doc.series[i] && plain(doc.series[i].label);
    return label === plain(collected) || label === plain(printed);
  });
  const printedAt = new Map(fits ? rows.map(([i, , printed]) => [i, printed]) : []);
  const stale = new Set(!fits && rule?.misleading ? rows.map(([, collected]) => plain(collected)) : []);
  const labelled = doc.series.map((s, i) => printedAt.has(i) ? { ...s, label: printedAt.get(i) } : s);
  const flow = CBB_SHEET_FLOWS[key];
  const series = labelled.filter((s) => plain(s.label) && !stale.has(plain(s.label))).map((s) => flow ? { ...s, label: `${flow}: ${s.label}` } : s);
  const withheld = labelled.length - series.length;
  return {
    doc: { ...doc, series },
    resolve: (want) => {
      if (series.some((s) => s.label === want)) return want;
      const full = `${flow}: ${want}`;
      if (flow && series.some((s) => plain(s.label).startsWith(plain(full.replace(/\s*\[\d+.*$/, ""))))) return full;
      const loose = series.filter((s) => plain(s.label) === plain(want));
      if (loose.length) return loose.length === 1 ? loose[0].label : want;
      const position = /^\s*\[(\d+)(?:\s+of\s+\d+)?\]/i.exec(want);
      const old = position ? rows.filter(([, collected]) => !collected)[Number(position[1]) - 1] : rows.find(([, collected], i) => collected && plain(collected) === plain(want) && rows[i + 1]?.[1] !== "");
      if (fits && old) return old[2];
      if (withheld && (position || stale.has(plain(want)))) {
        throw new ToolError(
          `StatCite does not serve row '${quoteInput(want, 80)}' of ${key}. ` + (stale.size ? "The sheet's layout has changed since its labels were checked against the bank's workbook, so what this row measures cannot be shown. " : "The bank's workbook prints no heading for that column, so what it measures cannot be shown. ") + `Available rows: ${rowList(rowNames({ ...doc, series }, true))}`,
          { table: key, country: doc.country.iso3, withheld_rows: withheld, available_rows: rowNames({ ...doc, series }) }
        );
      }
      return want;
    }
  };
}
var CBB_UNIT_NOTE = "The unit is not recorded here. Check the bank's table before quoting this value.";
var CBB_UNITS = Object.fromEntries([
  ["BD$ millions", "balance-of-payments-reports", ["standard-summary", "financial-account-balances", "net-acquision-of-assets", "net-incurrence-of-liabilities", "financial-account-summary", "other-services", "primary-income", "secondary-income", "transport", "current-account", "analytical-summary", "capital-account", "travel", "government-nie"]],
  ["BD$ millions", "gross-domestic-product", ["real-gdp-2016-prices", "real-gdp-2010-prices"]],
  ["BD$ millions", "statistics", ["depositorycorporations", "monetaryauthorities", "loans-deposits"]],
  ["BD$000", "statistics", ["b2f", "b3f"]],
  ["BD$000", "commercial-banks-deposit-liabilities", ["bankdeptot", "cudeposits", "partiiideptot", "bankloantot", "culoans", "partiiiloantot", "b2c-expanded", "b2c1", "b2c2", "b2c3", "b2c4"]],
  ["BD$000", "commercial-banks-provisional-deposit-liabilities", ["b2e1a", "b2e", "b2e1", "b2e2", "b2e3", "b2e4"]],
  ["BD$000", "depository-corporations-survey", ["dcs-broadmoney", "dcs-domestic-claims-expanded"]],
  ["BD$000", "international-reserves", ["nda", "internationalreserves"]],
  ["BD$000", "trade-in-goods-barbados", ["g1", "g1a", "g2a", "g2b", "g3a", "g3b", "g4a", "g4b"]],
  ["BD$ per unit of the named currency", "exchange-rates-cbob", ["e3", "e4"]],
  ["%", "financial-soundness-indicators", ["core-fis-for-deposit-takers"]],
  ["%", "inflation-and-retail-price-index", ["inflation"]],
  ["% per annum", "interest-rates", ["e1"]],
  ["%", "interest-rates", ["e2"]],
  ["'000 persons", "labour-statistics", ["table-i5", "table-i5a", "table-i5b", "table-i5c1", "table-i5c2", "table-i5d", "table-i5e"]],
  ["Index (1982 = 100)", "index-of-industrial-production", ["1982-avg", "1982-eop"]],
  ["Index (1994 = 100)", "index-of-industrial-production", ["1994-avg", "1994-eop"]],
  ["Index (1980 = 100)", "the-wages-index", ["wagesindex"]],
  ["Index (October 1965 = 100)", "inflation-and-retail-price-index", ["oct1965-avg", "oct1965-eop"]],
  ["Index (March 1980 = 100)", "inflation-and-retail-price-index", ["mar1980-avg", "mar1980-eop"]],
  ["Index (May 1994 = 100)", "inflation-and-retail-price-index", ["may1994-avg", "may1994-eop"]],
  ["Index (July 2001 = 100)", "inflation-and-retail-price-index", ["jul2001-avg", "jul2001-eop", "jul2001-avg-rw", "jul2001-eop-rw"]],
  ["Index (July 2018 = 100)", "inflation-and-retail-price-index", ["jul2018-avg-rw", "jul2018-eop-rw"]]
].flatMap(([unit, table, sheets]) => sheets.map((sheet) => [`${table}/${sheet}`, unit])));
var CBB_ROW_UNITS = /* @__PURE__ */ new Map([
  ["12-Month Inflation", "%"],
  ["Point-to-Point Inflation", "%"],
  ["Real Gross Domestic Product per Capita", void 0]
]);
function cbbUnit(key, label) {
  if (label.includes("%")) return "%";
  if (CBB_ROW_UNITS.has(label)) return CBB_ROW_UNITS.get(label);
  const unit = CBB_UNITS[key];
  return label.includes("(000)") && !unit?.startsWith("'000") ? "thousands" : unit;
}
var NA_2018_WITHHELD = ["GRD", "KNA", "XCU"];
var CARIBSTAT_CATALOGUE = [
  {
    provider: "ECCB",
    table: "total-public-sector-debt",
    title: "Total Public Sector Debt",
    freqs: ["a", "q"],
    geographies: 9,
    sampleRow: "Central Government Debt",
    topics: ["debt", "public sector debt", "government debt", "external debt", "domestic debt"],
    rows: {
      "public sector debt": { row: "Public Sector Debt" },
      "external debt": { row: "Public Sector External Debt" },
      "domestic debt": { row: "Public Sector Domestic Debt" }
    }
  },
  {
    provider: "ECCB",
    table: "debt-to-gdp",
    title: "Debt to GDP",
    freqs: ["a"],
    geographies: 9,
    sampleRow: "Total Public Sector Debt to GDP",
    // No bare "gdp": it led "anguilla gdp" with a debt ratio. Review of 2026-11-03.
    topics: ["debt to gdp", "debt ratio", "debt burden"]
  },
  {
    provider: "ECCB",
    table: "central-government-fiscal-accounts",
    title: "Central Government Fiscal Accounts",
    freqs: ["a", "q", "m"],
    geographies: 9,
    sampleRow: "Total Revenue and Grants",
    topics: ["fiscal", "revenue", "expenditure", "government spending", "budget", "deficit", "tax", "grants", "fiscal balance", "primary balance"],
    rows: {
      "fiscal balance": { row: "Overall Balance (after Grants)" },
      "primary balance": { row: "Primary Balance (after Grants)" },
      "deficit": { row: "Overall Balance (after Grants)" },
      "budget": { row: "Overall Balance (after Grants)" },
      "expenditure": { row: "Current Expenditure" },
      "government spending": { row: "Current Expenditure" },
      "tax": { row: "Tax Revenue" },
      "grants": { row: "Grants" }
    }
  },
  {
    provider: "ECCB",
    table: "consumer-price-index",
    title: "Consumer Price Index",
    freqs: ["a", "q"],
    geographies: 9,
    sampleRow: "Inflation Rate - end of period",
    topics: ["inflation", "cpi", "prices", "consumer price", "cost of living"]
  },
  {
    provider: "ECCB",
    table: "summarized-monetary-survey",
    title: "Summarized Monetary Survey",
    freqs: ["a", "q", "m"],
    geographies: 9,
    sampleRow: "Broad Money Liabilities (M2)",
    topics: ["money supply", "monetary", "m2", "credit", "deposits"],
    rows: { "credit": { row: "Claims On Private Sector" } }
  },
  {
    provider: "ECCB",
    table: "interest-rates-deposits-loans",
    title: "Interest Rates on Deposits and Loans",
    freqs: ["a", "q", "m"],
    geographies: 9,
    sampleRow: "Discount Rate",
    topics: ["interest rate", "lending rate", "deposit rate", "spread"],
    rows: { "lending rate": { row: "Banks Prime Loan Rate: Min." }, "deposit rate": { row: "Savings Deps.: Minimum NC" } }
  },
  {
    provider: "ECCB",
    table: "selected-tourism-statistics",
    title: "Selected Tourism Statistics",
    freqs: ["a", "q", "m"],
    geographies: 9,
    sampleRow: "Total Visitor Arrivals",
    topics: ["tourism", "tourist", "visitors", "arrivals", "cruise", "stayover", "stay over"],
    rows: { "cruise": { row: "Cruise Ship Passengers" }, "stayover": { row: "Stay-Over Arrivals" }, "stay over": { row: "Stay-Over Arrivals" } }
  },
  // Added 2026-11-03 (A-061). The three national-accounts tables are 2018
  // base-year and cover six geographies: Grenada, St Kitts and Nevis and the
  // ECCU aggregate render an empty table there.
  {
    provider: "ECCB",
    table: "gva-constant-prices",
    title: "Gross Value Added by Economic Activity, Constant Prices (2018)",
    freqs: ["a"],
    geographies: 6,
    withheld: NA_2018_WITHHELD,
    sampleRow: "Gross Domestic Product (GDP) at Market Prices",
    topics: ["gdp", "real gdp", "gross value added", "gva", "national accounts", "output", "sector"]
  },
  {
    provider: "ECCB",
    table: "gva-growth-constant-prices",
    title: "Growth Rate of Gross Value Added, Constant Prices (2018)",
    freqs: ["a"],
    geographies: 6,
    withheld: NA_2018_WITHHELD,
    sampleRow: "Gross Domestic Product at Market Prices",
    topics: ["gdp growth", "growth", "real growth", "economic growth", "sector growth", "national accounts"]
  },
  {
    provider: "ECCB",
    table: "gva-current-prices",
    title: "Gross Value Added by Economic Activity, Current Prices (2018)",
    freqs: ["a"],
    geographies: 6,
    withheld: NA_2018_WITHHELD,
    sampleRow: "Gross Domestic Product (GDP) at Market Prices",
    topics: ["nominal gdp", "gdp", "gross value added", "gva", "national accounts", "current prices"]
  },
  {
    provider: "ECCB",
    table: "balance-of-payments",
    title: "Balance of Payments (Analytic Presentation)",
    freqs: ["a"],
    geographies: 9,
    sampleRow: "Current Account as % of GDP",
    topics: ["balance of payments", "current account", "bop", "exports", "imports", "external balance"],
    rows: { "exports": { row: "Goods and Services Credit (Exports)" }, "imports": { row: "Goods and Services Debit (Imports)" } }
  },
  {
    provider: "ECCB",
    table: "international-investment-position",
    title: "International Investment Position (Summary)",
    freqs: ["a"],
    geographies: 9,
    sampleRow: "Net International Investment Position",
    topics: ["international investment position", "iip", "external assets", "external liabilities", "foreign investment", "reserves", "international reserves", "foreign reserves"],
    rows: { "reserves": { row: "Reserve assets" }, "international reserves": { row: "Reserve assets" }, "foreign reserves": { row: "Reserve assets" } }
  },
  {
    // Each source row publishes as six series, one per direction and partner,
    // so a row label reads "4. Travel: Exports: Of Which: ECCU".
    provider: "ECCB",
    table: "trade-in-services",
    title: "Trade in Services (TIS)",
    freqs: ["a"],
    geographies: 9,
    sampleRow: "Total EBOPS Services: Exports: TOTAL",
    rowRequired: "Each service has six rows, named '{service}: Imports|Exports: TOTAL', '...: Of Which: ECCU' or '...: Of Which: Other CARICOM Countries'.",
    topics: ["trade in services", "services exports", "services imports", "exports of services", "imports of services", "travel services", "travel exports", "travel imports", "transport services", "financial services", "ebops", "intra-regional trade"]
  },
  {
    provider: "ECCB",
    table: "trade-by-sitc",
    title: "Trade Statistics by SITC",
    freqs: ["a", "q", "m"],
    geographies: 9,
    sampleRow: "Trade Balance",
    topics: ["trade", "trade balance", "merchandise trade", "exports", "imports", "re-exports", "domestic exports", "sitc"],
    rows: {
      "exports": { row: "Total Exports" },
      "imports": { row: "Total Imports" },
      "re-exports": { row: "Re-Exports" },
      "domestic exports": { row: "Domestic Exports" }
    }
  },
  {
    provider: "ECCB",
    table: "real-effective-exchange-rate",
    title: "Real Effective Exchange Rate Index",
    freqs: ["a", "q", "m"],
    geographies: 9,
    sampleRow: "REER",
    topics: ["real effective exchange rate", "reer", "neer", "exchange rate", "competitiveness"]
  },
  // --- CBB ------------------------------------------------------------
  //
  // GENERATED. Run `node tools/cbb/catalogue.mjs` in caribstat/ and paste the
  // output here. Do not hand-edit the sheet lists.
  //
  // WHY GENERATED. Search builds a series id from the FIRST sheet listed:
  // `caribstat/CBB/{table}/{sheets[0]}`. These were written by hand and were
  // wrong -- `real-gdp`, `tourism` and `unemployment` against the real
  // `real-gdp-2010-prices`, `h1-processing` and `table-i5` -- so every CBB
  // suggestion search made returned 422 when followed. A recommendation that
  // cannot be fetched is worse than none, because the caller blames their own
  // request. The list also covered 5 of 16 categories, leaving eleven
  // unreachable by search.
  {
    provider: "CBB",
    table: "balance-of-payments-reports",
    title: "Balance of Payments (BOP)",
    sheets: ["standard-summary", "financial-account-balances", "net-acquision-of-assets", "net-incurrence-of-liabilities", "financial-account-summary", "other-services", "primary-income", "secondary-income", "transport", "current-account", "analytical-summary", "capital-account", "travel", "government-nie"],
    sampleRow: "1. CURRENT ACCOUNT",
    topics: ["balance of payments", "bop", "current account", "capital account"],
    rows: { "capital account": { sheet: "capital-account", row: "Capital Account Balance" } }
  },
  {
    provider: "CBB",
    table: "commercial-banks-deposit-liabilities",
    title: "Loan Assets And Deposit Liability",
    sheets: ["bankdeptot", "cudeposits", "partiiideptot", "bankloantot", "culoans", "partiiiloantot"],
    sampleRow: "Total  Deposits",
    topics: ["deposit liabilities", "commercial banks", "loan assets", "bank deposits"],
    rows: { "loan assets": { sheet: "bankloantot", row: "Total Loans" } }
  },
  {
    provider: "CBB",
    table: "commercial-banks-provisional-deposit-liabilities",
    title: "Commercial Banks' Provisional Deposit Liabilities",
    sheets: ["b2e1a", "b2e", "b2e1", "b2e2", "b2e3", "b2e4"],
    sampleRow: "Agriculture",
    topics: ["provisional deposits", "commercial banks", "deposit liabilities"]
  },
  {
    provider: "CBB",
    table: "depository-corporations-survey",
    title: "Depository Corporation Survey",
    sheets: ["dcs-broadmoney", "dcs-domestic-claims-expanded"],
    sampleRow: "Claims on Non Residents",
    topics: ["depository corporations", "broad money", "domestic claims", "money supply"],
    rows: {
      "broad money": { sheet: "dcs-broadmoney", row: "Total Broad Money" },
      "money supply": { sheet: "dcs-broadmoney", row: "Total Broad Money" },
      "domestic claims": { sheet: "dcs-broadmoney", row: "DOMESTIC CLAIMS: Total" }
    }
  },
  {
    provider: "CBB",
    table: "exchange-rates-cbob",
    title: "Exchange Rates",
    sheets: ["e3", "e4"],
    sampleRow: "US$",
    topics: ["exchange rate", "currency", "fx", "barbados dollar"]
  },
  {
    provider: "CBB",
    table: "financial-soundness-indicators",
    title: "Core Financial Soundness Indicators for Deposit Takers",
    sheets: ["core-fis-for-deposit-takers"],
    sampleRow: "Regulatory capital to risk-weighted assets",
    topics: ["financial soundness", "capital adequacy", "fsi", "deposit takers", "bank stability", "nonperforming loans", "non-performing loans"],
    rows: {
      "nonperforming loans": { sheet: "core-fis-for-deposit-takers", row: "Nonperforming loans to total gross loans" },
      "non-performing loans": { sheet: "core-fis-for-deposit-takers", row: "Nonperforming loans to total gross loans" }
    }
  },
  {
    provider: "CBB",
    table: "gross-domestic-product",
    title: "Gross Domestic Product (GDP)",
    sheets: ["real-gdp-2016-prices", "real-gdp-2010-prices"],
    sampleRow: "Gross Domestic Product at Constant Prices",
    topics: ["gdp", "growth", "output", "sectors", "real gdp"],
    rows: { "sectors": { sheet: "real-gdp-2016-prices", row: "Agriculture and Fishing" } }
  },
  {
    provider: "CBB",
    table: "index-of-industrial-production",
    title: "Index of Industrial Production",
    sheets: ["1994-avg", "1994-eop", "1982-avg", "1982-eop"],
    sampleRow: "Total All Industries",
    topics: ["industrial production", "manufacturing", "output", "iip"]
  },
  {
    provider: "CBB",
    table: "inflation-and-retail-price-index",
    title: "Retail Price Index (RPI) and Rate of Inflation",
    sheets: ["inflation", "jul2001-eop-rw", "jul2018-avg-rw", "jul2018-eop-rw", "jul2001-avg-rw", "jul2001-eop", "may1994-eop", "jul2001-avg", "mar1980-avg", "mar1980-eop", "may1994-avg", "oct1965-avg", "oct1965-eop"],
    sampleRow: "12 MONTH MOVING AVERAGE[4]",
    topics: ["inflation", "retail price index", "rpi", "prices", "cost of living"],
    rows: { "retail price index": { sheet: "jul2018-eop-rw", row: "All Items" }, "rpi": { sheet: "jul2018-eop-rw", row: "All Items" } }
  },
  {
    provider: "CBB",
    table: "interest-rates",
    title: "Selected Interest Rates, Comparative Treasury Bill Rates and Bank Rates",
    sheets: ["e1", "e2"],
    sampleRow: "Loans: Weighted Average: Total Loans",
    topics: ["interest rate", "treasury bill", "bank rate", "lending rate", "deposit rate"],
    rows: {
      "treasury bill": { sheet: "e2", row: "Treasury Bill Rate - Barbados*" },
      "bank rate": { sheet: "e2", row: "Bank Rate - Barbados" },
      "deposit rate": { sheet: "e1", row: "Deposits: Weighted Average" }
    }
  },
  {
    provider: "CBB",
    table: "international-reserves",
    title: "Monetary Base and Net Domestic Assets",
    sheets: ["nda", "internationalreserves"],
    sampleRow: "NIR",
    topics: ["international reserves", "foreign reserves", "monetary base", "net domestic assets", "reserves", "net international reserves"],
    rows: {
      "net international reserves": { sheet: "internationalreserves", row: "NET INTL RESERVES: NET INTL RESERVES" },
      "international reserves": { sheet: "internationalreserves", row: "GROSS INTL RESERVES: GROSS INTL RESERVES" },
      "foreign reserves": { sheet: "internationalreserves", row: "GROSS INTL RESERVES: GROSS INTL RESERVES" },
      "reserves": { sheet: "internationalreserves", row: "GROSS INTL RESERVES: GROSS INTL RESERVES" },
      "monetary base": { sheet: "nda", row: "MB" },
      "net domestic assets": { sheet: "nda", row: "NDA" }
    }
  },
  {
    provider: "CBB",
    table: "labour-statistics",
    title: "Labour Statistics",
    // table-i5 is put first by hand: it holds the headline rates.
    sheets: ["table-i5", "table-i5d", "table-i5b", "table-i5f", "table-i5c2", "table-i5a", "table-i5c1", "table-i5e"],
    sampleRow: "Unemployment Rates (%)",
    topics: ["labour", "labor", "unemployment", "employment", "jobs", "labour force", "labor force"],
    rows: {
      "unemployment": { sheet: "table-i5", row: "Unemployment Rates (%)" },
      "labour force": { sheet: "table-i5", row: "Total Labour Force (000)" },
      "labor force": { sheet: "table-i5", row: "Total Labour Force (000)" },
      "employment": { sheet: "table-i5", row: "No. of Persons Employed (000)" },
      "jobs": { sheet: "table-i5", row: "No. of Persons Employed (000)" }
    }
  },
  {
    provider: "CBB",
    table: "statistics",
    title: "Investments (Provisional)",
    sheets: ["b2f", "b3f", "depositorycorporations", "monetaryauthorities", "loans-deposits"],
    sampleRow: "TOTAL: Fixed Income Securities",
    topics: ["investments", "depository corporations", "monetary authorities", "bank investments"]
  },
  {
    provider: "CBB",
    table: "the-wages-index",
    title: "Wages Index",
    sheets: ["wagesindex"],
    sampleRow: "Extrapolated WAGES INDEX",
    topics: ["wages", "wage index", "earnings", "pay"]
  },
  {
    provider: "CBB",
    table: "tourism",
    title: "Long Stay & Cruise Arrivals",
    sheets: ["h1-processing"],
    sampleRow: "Total Long-Stay Arrivals: Total",
    topics: ["tourism", "tourist", "arrivals", "visitors", "cruise", "long stay"],
    rows: { "cruise": { sheet: "h1-processing", row: "Passenger Arrivals/Intransits" } }
  },
  {
    provider: "CBB",
    table: "trade-in-goods-barbados",
    title: "Trade in Goods",
    // g1 is put first by hand: it holds the totals.
    sheets: ["g1", "g2b", "g3b", "g4b", "g1a", "g2a", "g3a", "g4a"],
    sampleRow: "Balance of Visible Trade",
    topics: ["trade in goods", "imports", "sugar", "rum", "molasses", "sugar exports", "rum exports", "molasses exports", "exports", "re-exports", "domestic exports", "merchandise trade", "trade balance"],
    rows: {
      "imports": { sheet: "g1", row: "Imports (CIF)" },
      "sugar": { sheet: "g2b", row: "Domestic exports: FOOD AND BEVERAGES: Sugar" },
      "rum": { sheet: "g2b", row: "Domestic exports: FOOD AND BEVERAGES: Rum" },
      "molasses": { sheet: "g2b", row: "Domestic exports: FOOD AND BEVERAGES: Molasses" },
      "sugar exports": { sheet: "g2b", row: "Domestic exports: FOOD AND BEVERAGES: Sugar" },
      "rum exports": { sheet: "g2b", row: "Domestic exports: FOOD AND BEVERAGES: Rum" },
      "molasses exports": { sheet: "g2b", row: "Domestic exports: FOOD AND BEVERAGES: Molasses" },
      "exports": { sheet: "g1", row: "Exports (FOB): Total" },
      "re-exports": { sheet: "g1", row: "Exports (FOB): Re-Exports" },
      "domestic exports": { sheet: "g1", row: "Exports (FOB): Domestic" }
    }
  }
];
var ECCB_GEOGRAPHIES = {
  AIA: "Anguilla",
  ATG: "Antigua and Barbuda",
  DMA: "Dominica",
  GRD: "Grenada",
  KNA: "St. Kitts and Nevis",
  LCA: "St. Lucia",
  MSR: "Montserrat",
  VCT: "St. Vincent and the Grenadines",
  XCU: "ECCU (currency union aggregate)"
};
var ECCB_GEOGRAPHY_WORDS = [
  ["AIA", /\b(anguill(a|ans?|ians?))\b/g],
  ["ATG", /\b(antiguans?|antigua|barbudans?|barbuda)\b/g],
  ["DMA", /\b(dominica)\b/g],
  ["GRD", /\b(grenada|grenadians?)\b/g],
  ["KNA", /\b(kitts|kittitians?|nevis|nevisians?)\b/g],
  ["LCA", /\b(lucia|lucians?)\b/g],
  ["MSR", /\b(montserrat|montserratians?)\b/g],
  ["VCT", /\b(vincent|vincentians?|grenadines)\b/g],
  ["XCU", /\b(eccu|xcu|eastern caribbean|eccb|oecs)\b/g]
];
var BARBADOS_WORDS = /\b(barbados|bajans?|barbadians?|bdos|brb|cbb|cbob)\b/;
var queryWords = (query) => ` ${query.toLowerCase().replace(/[^a-z0-9.]+/g, " ")} `;
function eccbGeographiesIn(query) {
  const q = queryWords(query);
  const at = [];
  for (const [code, re] of ECCB_GEOGRAPHY_WORDS) {
    const first = [...q.matchAll(re)][0];
    if (first) at.push([first.index ?? 0, code]);
  }
  if (at.length || /\bcaribbean\b/.test(q) || BARBADOS_WORDS.test(q)) {
    for (const [code] of ECCB_GEOGRAPHY_WORDS) {
      if (at.some(([, c]) => c === code)) continue;
      const i = q.search(new RegExp(`\\b${code.toLowerCase()}\\b`));
      if (i >= 0) at.push([i, code]);
    }
  }
  const named = at.sort((a, b) => a[0] - b[0]).map(([, code]) => code);
  if (named.some((c) => c !== "XCU") && !/\b(eccu|xcu|currency union)\b/.test(q)) return named.filter((c) => c !== "XCU");
  return named;
}
function searchCaribstat(query, limit = 4) {
  const q = query.toLowerCase().trim();
  if (!q) return [];
  const named = eccbGeographiesIn(q);
  const words = queryWords(q).replace(/\bimport(ed|ing|ers?|ation|ations)?\b/g, "imports");
  const w = words.trim();
  if (!w) return [];
  const importing = /\bimports\b/.test(words);
  const isExport = (row) => importing && /\bexports?\b/i.test(row);
  const caribbeanIntent = named.length > 0 || /\bcaribbean\b/.test(words) || BARBADOS_WORDS.test(words);
  const barbadosOnly = BARBADOS_WORDS.test(words) && named.length === 0;
  const eccbOnly = named.length > 0 && !BARBADOS_WORDS.test(words);
  const out = [];
  for (const e of CARIBSTAT_CATALOGUE) {
    if (e.provider === "ECCB" && barbadosOnly) continue;
    if (e.provider === "CBB" && eccbOnly) continue;
    let iso3;
    if (e.provider === "ECCB") {
      const covered = named.filter((g) => !e.withheld?.includes(g));
      if (named.length && !covered.length) continue;
      iso3 = covered[0] ?? "AIA";
    }
    let score = 0;
    let best;
    let bestWords = 0;
    const mapped = Object.keys(e.rows ?? {});
    for (const t of [...mapped, ...e.topics.filter((x) => !mapped.includes(x))]) {
      if (isExport(e.rows?.[t]?.row ?? "")) continue;
      const tw = queryWords(t).trim();
      if (tw && new RegExp(`\\b${tw.replace(/\./g, "\\.")}s?\\b`).test(words)) {
        score += t.split(" ").length * 2;
        const n = tw.split(" ").length;
        if (n > bestWords) {
          bestWords = n;
          best = e.rows?.[t];
        }
      }
    }
    const namesTable = words.includes(queryWords(e.title));
    if (namesTable) score += 3;
    if (score > 0 && !caribbeanIntent && !namesTable) continue;
    if (score === 0 && caribbeanIntent) score = 1;
    if (score === 0) continue;
    const row = (best?.row ?? e.sampleRow).replace(/: Exports:/, importing ? ": Imports:" : "$&");
    if (isExport(row)) continue;
    const id = e.provider === "ECCB" ? `caribstat/ECCB/${e.table}/${iso3}.${e.freqs?.[0] ?? "a"}` : `caribstat/CBB/${e.table}/${best?.sheet ?? e.sheets?.[0]}`;
    out.push({
      // The row that answers the query travels as sampleRow, so every caller
      // that prints a row prints the right one.
      entry: { ...e, sampleRow: row },
      iso3,
      id,
      score,
      why: e.provider === "ECCB" ? `${e.title}, ${e.geographies} ECCB geographies${e.withheld?.length ? ` (not ${e.withheld.join(", ")})` : ""}, ${(e.freqs ?? []).join("/")}` : `${e.title}, Barbados, sheets: ${(e.sheets ?? []).join(", ")}`
    });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit).map(({ entry, iso3, id, why, score }) => ({ entry, iso3, id, why, topical: score > 1 }));
}
var UNCTAD_GDP_FALLBACK = {
  AIA: { name: "Anguilla", slug: "anguilla" },
  MSR: { name: "Montserrat", slug: "montserrat" },
  VGB: { name: "British Virgin Islands", slug: "british-virgin-islands" }
};
function searchUnctadGap(query) {
  const q = query.toLowerCase();
  if (!/\bgdp\b|growth|economy|output|national accounts/.test(q)) return [];
  const out = [];
  for (const [iso3, v] of Object.entries(UNCTAD_GDP_FALLBACK)) {
    if (q.includes(v.name.toLowerCase()) || q.includes(iso3.toLowerCase())) {
      out.push({
        iso3,
        name: v.name,
        id: `dbnomics/UNCTAD/GDPTAPCGRA/A.annual-average-growth-rate.${v.slug}`
      });
    }
  }
  return out;
}

// ../server/src/core/eccb-related.ts
var ECCU_ISO3 = /* @__PURE__ */ new Set(["AIA", "ATG", "DMA", "GRD", "KNA", "LCA", "MSR", "VCT", "XCU"]);
var RELATED = {
  govt_debt_gdp: (iso3) => ({
    series: [
      { id: `caribstat/ECCB/debt-to-gdp/${iso3}.a#Total Public Sector Debt to GDP`, label: "Total public sector debt to GDP (ECCB)" },
      { id: `caribstat/ECCB/debt-to-gdp/${iso3}.a#Central Government Debt to GDP`, label: "Central government debt to GDP (ECCB)" }
    ],
    definition: "The ECCB reports central government and total public sector debt, not the IMF's general government gross debt, so the figures are related but not the same measure."
  }),
  inflation_cpi: (iso3) => ({
    series: [
      { id: `caribstat/ECCB/consumer-price-index/${iso3}.a#Inflation Rate - end of period`, label: "Inflation, end of period (ECCB)" }
    ],
    definition: "The ECCB reports inflation end of period, the change to December, not the annual-average change the World Bank series measures."
  }),
  gdp_growth: (iso3) => ({
    series: [
      { id: `caribstat/ECCB/gva-growth-constant-prices/${iso3}.a#Gross Domestic Product at Market Prices`, label: "Real GDP growth at market prices (ECCB)" }
    ],
    definition: "The ECCB reports growth in GDP at market prices in constant 2018 prices, from its own national accounts table. The World Bank and the IMF compile their own growth series, so the figures can differ."
  })
};
var NOT_PUBLISHED = {
  gdp_growth: /* @__PURE__ */ new Set(["GRD", "KNA", "XCU"])
};
function eccbRelated(key, iso3) {
  if (!ECCU_ISO3.has(iso3) || NOT_PUBLISHED[key]?.has(iso3)) return void 0;
  const f = RELATED[key];
  return f ? f(iso3) : void 0;
}

// ../server/src/core/imf-year-basis.ts
var F = ["fiscal"];
var FG = ["fiscal", "growth"];
var FC = ["fiscal", "current_account"];
var FGC = ["fiscal", "growth", "current_account"];
var FGCI = ["fiscal", "growth", "current_account", "inflation"];
var JUL = "July to June";
var APR = "April to March";
var OCT = "October to September";
var AUG = "August to July";
var IMF_YEAR_BASIS = {
  BGD: { labelled: "end", months: JUL, subjects: FGCI },
  BHS: { labelled: "end", months: JUL, subjects: F },
  BRB: { labelled: "end", months: APR, subjects: F },
  BTN: { labelled: "end", months: JUL, subjects: FC },
  BWA: { labelled: "start", months: APR, subjects: F },
  DMA: { labelled: "start", months: JUL, subjects: F },
  EGY: { labelled: "end", months: JUL, subjects: FGCI },
  ETH: { labelled: "end", months: JUL, subjects: FGC },
  FJI: { labelled: "start", months: AUG, subjects: F },
  FSM: { labelled: "end", months: OCT, subjects: FGCI },
  HTI: { labelled: "end", months: OCT, subjects: FGCI },
  IND: { labelled: "start", months: APR, subjects: FGCI },
  IRN: { labelled: "start", months: "21 March to 20 March", subjects: FGCI },
  JAM: { labelled: "start", months: APR, subjects: F },
  LCA: { labelled: "end", months: APR, subjects: F },
  LSO: { labelled: "start", months: APR, subjects: FGC },
  MHL: { labelled: "end", months: OCT, subjects: FGCI },
  MMR: { labelled: "end", subjects: FGCI },
  MUS: { labelled: "start", months: JUL, subjects: F },
  NPL: { labelled: "end", months: AUG, subjects: FGCI },
  NRU: { labelled: "end", months: JUL, subjects: FGCI },
  PAK: { labelled: "end", months: JUL, subjects: FGCI },
  PLW: { labelled: "end", months: OCT, subjects: FGCI },
  PRI: { labelled: "end", months: JUL, subjects: FG },
  SWZ: { labelled: "start", months: APR, subjects: F },
  TON: { labelled: "end", months: JUL, subjects: FGCI },
  TTO: { labelled: "end", months: OCT, subjects: F },
  WSM: { labelled: "end", months: JUL, subjects: FGCI }
};
var SUBJECTS = {
  GGXWDG_NGDP: "fiscal",
  GGXCNL_NGDP: "fiscal",
  GGR_NGDP: "fiscal",
  GGX_NGDP: "fiscal",
  GGR_G01_GDP_PT: "fiscal",
  G_X_G01_GDP_PT: "fiscal",
  NGDP_RPCH: "growth",
  PCPIPCH: "inflation",
  BCA_NGDPD: "current_account"
};
var SUBJECT_WORDS = {
  fiscal: "fiscal data",
  growth: "GDP growth",
  inflation: "inflation",
  current_account: "current account data"
};
function parseImfSeriesId(seriesId) {
  let m = /^imf\/([A-Z0-9_]+)$/.exec(seriesId);
  if (m) return { code: m[1] };
  m = /^(?:imf-sdmx\/WEO_[^/]+|dbnomics\/IMF\/WEO:[^/]+)\/([A-Z0-9]+)\.([A-Z0-9_]+)\./.exec(seriesId);
  return m ? { iso3: m[1], code: m[2] } : void 0;
}
function basisFor(seriesId, iso3) {
  const id = parseImfSeriesId(seriesId);
  const subject = id && SUBJECTS[id.code];
  const basis = IMF_YEAR_BASIS[iso3 ?? id?.iso3 ?? ""];
  return subject && basis?.subjects.includes(subject) ? { basis, subject } : void 0;
}
function fiscalYearLabel(basis, year) {
  const first = basis.labelled === "end" ? year - 1 : year;
  return `FY${first}/${String((first + 1) % 100).padStart(2, "0")}`;
}
function imfFiscalYearOf(seriesId, iso3, period) {
  const found = /^\d{4}$/.test(period) ? basisFor(seriesId, iso3) : void 0;
  return found ? fiscalYearLabel(found.basis, Number(period)) : void 0;
}
function imfYearBasisNote(seriesId, country, examplePeriod) {
  const found = basisFor(seriesId, country?.iso3);
  if (!found) return void 0;
  const { basis, subject } = found;
  const example = examplePeriod && /^\d{4}$/.test(examplePeriod) ? ` Here ${examplePeriod} is ${fiscalYearLabel(basis, Number(examplePeriod))}.` : "";
  return `The IMF files ${SUBJECT_WORDS[subject]} for ${country?.name ?? "this economy"} by fiscal year${basis.months ? ` (${basis.months})` : ""} and labels each with the year it ${basis.labelled === "end" ? "ends" : "begins"}.${example} Source: the metadata of the IMF's dated WEO editions of October 2025 and April 2026.`;
}

// ../server/src/core/limitations.ts
var PROJECTION_MARK = / estimate\/projection$/;
function wdiDefFor(seriesId) {
  const m = /^worldbank\/(.+)$/i.exec(seriesId);
  return m ? INDICATORS.find((d) => d.wb === m[1]) : void 0;
}
function dataMapperDataset(seriesId) {
  const m = /^imf\/([A-Z0-9_]+)$/i.exec(seriesId);
  if (!m) return void 0;
  return INDICATORS.find((d) => d.datamapper?.[0] === m[1].toUpperCase())?.datamapper?.[1];
}
var STALE_YEARS = 3;
function imfInferredBoundary(seriesId) {
  return dataMapperDataset(seriesId) !== void 0 || /^imf-sdmx\/WEO_/.test(seriesId) || /^dbnomics\/IMF\/(WEO|FM):\d{4}/i.test(seriesId);
}
function deriveLimitations(r, opts = {}) {
  const out = [];
  const valued = r.observations.filter((o) => o.value != null);
  const transformed = !!opts.transform && opts.transform !== "none";
  const projected = valued.filter((o) => PROJECTION_MARK.test(o.note ?? ""));
  if (projected.length) {
    out.push({
      code: "projection",
      detail: `${projected.length} of ${valued.length} returned value(s) fall in the source's estimate/projection period (${projected[0].period}${projected.length > 1 ? ` to ${projected[projected.length - 1].period}` : ""}). The boundary is a heuristic, so earlier values may also be staff estimates.`
    });
  }
  const shaded = valued.filter((o) => isBankFutureNote(o.note));
  if (shaded.length) {
    out.push({
      code: "projection",
      detail: `${shaded.length} of ${valued.length} returned value(s) fall in a period the ECCB shades as future data (${shaded.map((o) => o.period).join(", ")}). The bank does not define the term.`
    });
  }
  const unmarked = valued.length - projected.length;
  if (unmarked > 0 && imfInferredBoundary(r.series_id)) {
    out.push({
      code: "outturn_unconfirmed",
      detail: `${unmarked} of ${valued.length} returned value(s) fall before the projection boundary StatCite infers. The IMF data StatCite reads does not mark which years are outturns and which are staff estimates, so any of these values may be a staff estimate.`
    });
  }
  if (r.fallback_used) {
    out.push({
      code: "fallback_source",
      detail: r.fallback_reason === "transient" ? "Served by a fallback source because a source ranked above it failed for this request. The same query can return a different source's value once that source recovers." : "Served by a fallback source because the primary had no data for this series, country or period. The fallback may use a different statistical definition."
    });
  }
  if (r.stored_copy) {
    out.push({
      code: "stored_copy",
      detail: `The source did not answer this request, so these values are the copy StatCite read on ${r.citation?.retrieved_at}. A later revision would not show here.`
    });
  }
  if (r.stale_primary) {
    const names = (r.stale_primary_unqueried ?? []).filter((s) => typeof s === "string" && s.length > 0);
    const many = names.length > 1;
    const why = r.stored_copy ? "StatCite held a copy of the primary source" : "The primary source answered";
    out.push({
      code: "stale_primary",
      detail: names.length ? `${why}, so StatCite did not query the other registry source${many ? "s" : ""} for this indicator: ${names.join(" and ")}. Whether ${many ? "they publish" : "it publishes"} a more recent period is not known here. Comparing sources shows each one's published range.` : `${why}, so StatCite did not query the other registry sources for this indicator. Whether they publish a more recent period is not known here. Comparing sources shows each one's published range.`
    });
  }
  if (opts.latestOnly && valued.length) {
    const latest = valued[valued.length - 1];
    const periodYear = Number(String(latest.period).slice(0, 4));
    const retrievedYear = Number(String(r.citation?.retrieved_at ?? "").slice(0, 4));
    const gap = retrievedYear - periodYear;
    if (periodYear > 0 && gap > STALE_YEARS) {
      out.push({
        code: "stale_latest",
        detail: `The latest value returned is for ${latest.period}, ${gap} years before ${retrievedYear}, the year it was retrieved. This fires only past ${STALE_YEARS} years, so an ordinary publication lag of 1 or 2 years never triggers it.`
      });
    }
  }
  if (wdiDefFor(r.series_id)?.modeled) {
    out.push({
      code: "modeled_estimate",
      detail: "The source publishes this series as a modelled estimate, the output of a model."
    });
  }
  if (dataMapperDataset(r.series_id) === "WEO") {
    out.push({
      code: "rounded_source",
      detail: transformed ? "The IMF DataMapper serves WEO values rounded to one decimal place, and the values here are computed from those rounded inputs, so their rounding error can exceed 0.05 by a wide margin on small bases." : "The IMF DataMapper serves WEO values rounded to one decimal place, so a value can differ from the unrounded figure by up to 0.05."
    });
  }
  if (transformed) {
    out.push({
      code: "computed_values",
      detail: `StatCite computed these values (${opts.transform}) from the cited series. The source published the inputs.`
    });
  }
  return out;
}
function withLimitations(r, opts = {}) {
  r.limitations = deriveLimitations(r, opts);
  return r;
}

// ../server/src/core/series.ts
function assertYearWindow(opts) {
  const { start, end } = opts;
  if (!start || !end) return;
  if (Number(start) > Number(end)) {
    throw new ToolError(
      `start_year (${start}) is after end_year (${end}). Swap them: the window runs from the earlier year to the later one.`,
      { start_year: start, end_year: end }
    );
  }
}
function findPeriod(obs, period, year) {
  const at = (label) => obs.find((o) => o.period === label && o.value != null);
  return at(period) ?? (period.length > 4 ? void 0 : at(String(year))) ?? (period.length >= 6 ? obs.find((o) => o.period.startsWith(`${period}-`) && o.value != null) : void 0);
}
function requireCountry(input) {
  const c = resolveCountry(input);
  if (!c) {
    const suggestions = suggestCountries(input);
    throw new ToolError(
      `Could not resolve country '${input}'. Use an ISO3 code (e.g. USA, BRB, DEU) or a standard English name.` + (suggestions.length ? ` Did you mean: ${suggestions.join(", ")}?` : ""),
      { input, suggestions },
      "unknown_country"
    );
  }
  return c;
}
function lastOutturnPeriod(obs) {
  const nonNull = obs.filter((o) => o.value != null);
  return (nonNull.filter((o) => !/projection/i.test(o.note ?? "")).at(-1) ?? nonNull.at(-1))?.period;
}
var SHORT_WINDOW = "You asked for years up to ";
function shortWindowNote(result, served, opts) {
  if (!opts.end || opts.limit === 1 || opts.needs) return void 0;
  const last = served.filter((o) => o.value != null).at(-1)?.period;
  if (!last || Number(last.slice(0, 4)) >= Number(opts.end)) return void 0;
  const isSourceEnd = result.observations.filter((o) => o.value != null).at(-1)?.period === last;
  const where = !isSourceEnd ? "in that range" : result.stored_copy ? "in the stored copy" : "from this source";
  return `${SHORT_WINDOW}${opts.end}. The last value ${where} is ${last}.`;
}
var HELD_BACK = "Only the last ";
function heldBackNote(obs, limit, more) {
  const shown = obs[obs.length - limit].period;
  const lastHeld = obs[obs.length - limit - 1].period.slice(0, 4);
  const note = more ? `${HELD_BACK}${limit} periods are shown, from ${shown}. The first one held back is ${obs[0].period} or earlier.` : `${HELD_BACK}${limit} of ${obs.length} periods are shown, from ${shown}. The first one held back is ${obs[0].period}.`;
  return obs[obs.length - 1].period.slice(0, 4) === lastHeld ? `${note} They are all at citation.api_url.` : `${note} Ask again with end_year=${lastHeld} to read the earlier ones.`;
}
function finishSeries(result, opts, recentOnly = false) {
  const windowed = filterPeriodRange(result.observations, opts.start, opts.end);
  let obs = windowed;
  const transform = opts.transform ?? "none";
  const hadValuesBeforeTransform = windowed.some((o) => o.value != null);
  if (transform !== "none") {
    const basis = transform === "index" ? windowed : result.observations;
    const t = applyTransform(basis, transform, { frequency: result.frequency });
    obs = transform === "index" ? t.observations : filterPeriodRange(t.observations, opts.start, opts.end);
    if (t.note) result.notes.push(t.note);
    if (t.unit) result.unit = t.unit;
    if (result.citation) {
      const derived = "Values shown are computed by StatCite from the cited series, not as published by the source.";
      result.citation.notices = [...result.citation.notices ?? [], derived];
    }
  }
  let a = 0;
  let b = obs.length;
  while (a < b && obs[a].value == null) a++;
  while (b > a && obs[b - 1].value == null) b--;
  obs = obs.slice(a, b);
  const yearBasis = imfYearBasisNote(result.series_id, result.country, lastOutturnPeriod(obs));
  if (yearBasis) result.notes.push(yearBasis);
  if (opts.limit === 1) {
    const nonNull = obs.filter((o) => o.value != null);
    const outturns = nonNull.filter((o) => !/projection/i.test(o.note ?? "") && !isBankFutureNote(o.note));
    if (outturns.length && nonNull.some((o) => isBankFutureNote(o.note))) {
      result.notes.push("Latest value before the periods the ECCB shades as future data shown.");
    } else if (outturns.length && nonNull.length > outturns.length) {
      result.notes.push("Latest value not marked as a projection shown; later IMF estimate/projection periods exist for this series.");
    }
    obs = (outturns.length ? outturns : nonNull).slice(-1);
  } else if (opts.limit && opts.limit > 0 && obs.length > opts.limit) {
    result.notes.push(heldBackNote(obs, opts.limit, recentOnly && !opts.start));
    obs = obs.slice(-opts.limit);
  } else if (recentOnly && !opts.start && !opts.needs && obs.length) {
    result.notes.push(`${HELD_BACK}${SDMX_RECENT} months were read, from ${result.observations[0].period}. Ask again with start_year to read any earlier ones.`);
  }
  if (result.stored_copy && (obs.length === 0 || opts.needs?.(obs) === false)) {
    throw copyFallsShort(result.series_id, result.citation.api_url ?? "");
  }
  if (obs.length === 0) {
    if (transform !== "none" && hadValuesBeforeTransform) {
      throw new ToolError(
        `The '${transform}' transform produced no observations for ${result.series_id}${result.country ? ` (${result.country.name})` : ""}: the series has data in the requested window, but not enough prior-period observations to compute changes. Try widening start_year to include earlier periods, or drop the transform.`,
        { series_id: result.series_id, transform }
      );
    }
    const allValued = result.observations.filter((o) => o.value != null);
    if (allValued.length === 0) {
      throw new ToolError(
        `${result.name ?? result.series_id} has no published values for ${result.country ? result.country.name : "this query"} at the source. This is a statement about what the source publishes, not a data error. Some economies are not covered by this series.`,
        { series_id: result.series_id, no_published_data: true }
      );
    }
    const availStart = allValued[0].period;
    const availEnd = allValued[allValued.length - 1].period;
    const available_range = recentOnly ? { end: availEnd } : { start: availStart, end: availEnd };
    const y = (p) => p.slice(0, 4);
    const before = opts.start ? [...allValued].reverse().find((o) => y(o.period) < opts.start) : void 0;
    const after = opts.end ? allValued.find((o) => y(o.period) > opts.end) : void 0;
    const insideRange = Boolean(before && after);
    if (insideRange) {
      const win = opts.start && opts.end && opts.start === opts.end ? opts.start : `${opts.start ?? "\u2026"}\u2013${opts.end ?? "\u2026"}`;
      const near = [before, after].filter(Boolean).map((o) => `${o.period} (${o.value})`);
      throw new ToolError(
        `The source publishes ${win} as missing for ${result.series_id}${result.country ? ` (${result.country.name})` : ""}. This is a gap inside the published range ${recentOnly ? `that runs to ${availEnd}` : `${availStart}\u2013${availEnd}`}, not a window outside it.` + (near.length ? ` Nearest published values: ${near.join(" and ")}.` : ""),
        {
          series_id: result.series_id,
          no_published_data: false,
          gap_in_published_range: true,
          available_range,
          ...before ? { nearest_before: before } : {},
          ...after ? { nearest_after: after } : {}
        }
      );
    }
    throw new ToolError(
      `No observations available for ${result.series_id}${result.country ? ` (${result.country.name})` : ""} in the requested window` + (opts.start || opts.end ? ` ${opts.start ?? "\u2026"}\u2013${opts.end ?? "\u2026"}` : "") + `. Published data ${recentOnly ? `runs to ${availEnd}` : `exists for ${availStart}\u2013${availEnd}`}, adjust the year range.`,
      { series_id: result.series_id, no_published_data: false, available_range }
    );
  }
  const shortNote = shortWindowNote(result, obs, opts);
  if (shortNote) result.notes.push(shortNote);
  result.observations = obs;
  return result;
}
function weoProjectionNote(vintageTag, observations) {
  const m = vintageTag.match(/^(WEO|FM):(\d{4})/);
  if (!m) return void 0;
  const kind = m[1] === "FM" ? "IMF Fiscal Monitor" : "IMF WEO";
  const vintage = parseInt(m[2], 10);
  const hasFuture = observations.some((o) => parseInt(o.period.slice(0, 4), 10) >= vintage);
  return hasFuture ? `Values for ${vintage} onward are ${kind} estimates/projections from the ${vintageTag.replace(/^(WEO|FM):/, "")} vintage, not final outturns. This boundary is a vintage-year heuristic: the IMF's "latest actual" year varies by country and series, so some observations before ${vintage} may also be IMF staff estimates rather than final outturns.` : void 0;
}
function weoVintageStaleNote(datasetCode, now = /* @__PURE__ */ new Date(), channel = "dbnomics") {
  const m = datasetCode.match(/(WEO|FM):(\d{4}-\d{2})/);
  if (!m) return void 0;
  const kind = m[1] === "FM" ? "IMF Fiscal Monitor" : "IMF WEO";
  const resolved = m[2];
  const expected = expectedWeoEdition(now);
  if (resolved >= expected) return void 0;
  if (channel === "datamapper") {
    return `${kind} vintage ${resolved} is the edition currently served via the IMF DataMapper API; the IMF has likely published a newer release (expected ${expected}) that the DataMapper API has not yet loaded. Values, estimates, and projections reflect the ${resolved} vintage, not necessarily the IMF's current release.`;
  }
  return `IMF WEO vintage ${resolved} is the edition served here via DBnomics, this server's fallback path for dated IMF editions. Newer editions may exist: on the IMF's release calendar a newer WEO release is due by now (expected ${expected}), and DBnomics can trail that calendar. Values, estimates, and projections reflect the ${resolved} vintage, not necessarily the IMF's current release.`;
}
function markWeoProjections(vintageTag, observations) {
  const m = vintageTag.match(/^(WEO|FM):(\d{4})/);
  if (!m) return;
  const kind = m[1] === "FM" ? "IMF Fiscal Monitor" : "IMF WEO";
  const vintage = parseInt(m[2], 10);
  for (const o of observations) {
    if (parseInt(o.period.slice(0, 4), 10) >= vintage) o.note = `${kind} estimate/projection`;
  }
}
var copyNotes = (source, at) => at ? [storedCopyNote(source, at)] : [];
var copyFlag = (at) => at ? { stored_copy: true } : {};
async function indicatorFromWb(ctx, def, country, opts) {
  const wb = await fetchWbSeries(country.iso3, def.wb, { countryUnverified: country.unverified, hostState: hostStateOf(ctx), copies: ctx.copies });
  const citation = worldBankCitation(citeCtx(ctx, wb.copiedAt), {
    indicatorId: wb.indicatorId,
    indicatorName: wb.indicatorName,
    iso3: wb.countryIso3,
    apiUrl: wb.apiUrl,
    lastUpdated: wb.lastUpdated
  });
  const result = {
    series_id: `worldbank/${wb.indicatorId}`,
    name: wb.indicatorName,
    country: { iso3: wb.countryIso3, name: wb.countryName },
    unit: def.unit,
    frequency: "annual",
    observations: wb.observations,
    citation,
    notes: [...def.notes ? [def.notes] : [], ...copyNotes("The World Bank", wb.copiedAt)],
    ...copyFlag(wb.copiedAt)
  };
  return finishSeries(result, opts);
}
async function indicatorFromDbnomics(ctx, def, country, opts) {
  const [provider, dataset, template] = def.dbnomics;
  const code = template.replace("{ISO3}", provider === "IMF" && dataset.startsWith("WEO:") ? weoCountryCode(country.iso3, "dbnomics") : country.iso3);
  const s = await fetchDbnomicsSeries(provider, dataset, code, { hostState: hostStateOf(ctx), copies: opts.optional ? void 0 : ctx.copies, skipSpent: opts.optional });
  const citation = dbnomicsCitation(citeCtx(ctx, s.copiedAt), {
    providerName: s.providerName,
    providerCode: s.providerCode,
    datasetCode: s.datasetCode,
    datasetName: s.datasetName,
    seriesCode: s.seriesCode,
    seriesName: s.seriesName,
    apiUrl: s.apiUrl
  });
  const notes = [...def.notes ? [def.notes] : [], ...copyNotes("DBnomics", s.copiedAt)];
  const projNote = weoProjectionNote(s.datasetCode, s.observations);
  if (projNote) notes.push(projNote);
  const staleNote = weoVintageStaleNote(s.datasetCode);
  if (staleNote) notes.push(staleNote);
  markWeoProjections(s.datasetCode, s.observations);
  const result = {
    series_id: `dbnomics/${s.providerCode}/${s.datasetCode}/${s.seriesCode}`,
    name: s.seriesName,
    country: { iso3: country.iso3, name: country.name },
    unit: def.unit,
    frequency: s.frequency ?? "annual",
    observations: s.observations,
    citation,
    notes,
    ...copyFlag(s.copiedAt)
  };
  return finishSeries(result, opts);
}
var REF_WEO_CODE = "NGDP_RPCH";
var REF_FM_CODE = "GGR_G01_GDP_PT";
function crossEditionMismatchNote(metaTable, dataset, thisEdition) {
  if (!metaTable || !thisEdition?.year || !thisEdition?.month) return void 0;
  const refCode = dataset === "FM" ? REF_WEO_CODE : REF_FM_CODE;
  const refKind = dataset === "FM" ? "WEO" : "Fiscal Monitor";
  const other = metaTable[refCode];
  if (!other) return void 0;
  const otherEd = parseEditionLabel(other.source);
  if (!otherEd || otherEd.year === thisEdition.year && otherEd.month === thisEdition.month) return void 0;
  return `The IMF's ${refKind} database is currently at a different edition (${other.source}) than this series' edition (${thisEdition.label}). Fiscal indicators drawn from the two databases (e.g. revenue/expenditure vs. debt/balance) may temporarily reflect different releases.`;
}
function imfGroupNote(country) {
  return `This is the IMF's own figure for the group it names ${country.name}, with the IMF's membership and weighting. It can differ from the World Bank aggregate of the same name.`;
}
async function indicatorFromDataMapper(ctx, def, country, opts) {
  const [code, dataset] = def.datamapper;
  const now = ctx.now ? ctx.now() : /* @__PURE__ */ new Date();
  const s = await fetchDataMapperSeries(ctx, code, dataset, country.iso3, now);
  const { boundaryYear, clamped } = computeBoundaryYear(s.horizonYear, now, s.edition?.year);
  const kind = dataset === "FM" ? "IMF Fiscal Monitor" : "IMF WEO";
  const notes = def.notes ? [def.notes] : [];
  if (country.aggregate) notes.push(imfGroupNote(country));
  let editionLabel;
  if (s.edition?.year && s.edition?.month) {
    editionLabel = s.edition.label;
  } else {
    editionLabel = `${boundaryYear} vintage (April or October edition, edition metadata unavailable; a newer edition may exist)`;
    notes.push(
      "The IMF DataMapper edition-metadata endpoint was unavailable, or does not list this series; only the vintage year could be inferred from the data's own projection horizon, not the edition month."
    );
  }
  if (s.edition?.year && s.edition?.month) {
    const editionTag = `${dataset}:${s.edition.year}-${String(s.edition.month).padStart(2, "0")}`;
    const staleNote = weoVintageStaleNote(editionTag, now, "datamapper");
    if (staleNote) notes.push(staleNote);
    const gap = s.horizonYear - s.edition.year;
    if (gap !== 5) {
      notes.push(
        `This series' data horizon (through ${s.horizonYear}) is ${Math.abs(gap - 5)} year(s) off the usual edition-year-plus-5 pattern for the ${editionLabel} edition. The values and edition-label fetches may reflect slightly different load moments. The projection boundary used here (${boundaryYear}) is derived from the data's own horizon, not the label, so this does not affect which values are flagged as projections.`
      );
    }
    if (s.edition.lastModified) {
      const lm = /* @__PURE__ */ new Date(s.edition.lastModified.replace(" ", "T") + "Z");
      const editionLoadMs = Date.UTC(s.edition.year, s.edition.month - 1, 1);
      if (!Number.isNaN(lm.getTime())) {
        const daysSince = (lm.getTime() - editionLoadMs) / (24 * 3600 * 1e3);
        if (daysSince > 40) {
          notes.push(
            `The IMF reloaded this series' data on ${s.edition.lastModified.slice(0, 10)}, ${Math.round(daysSince)} day(s) after the ${editionLabel} release. Values may include a post-release revision (e.g. a WEO Update) not contained in the originally-published ${editionLabel} database.`
          );
        }
      }
    }
  }
  if (clamped) {
    notes.push(
      s.edition?.year != null ? `The data horizon implied a projection-boundary year that looked implausible against the IMF's release calendar, so it was clamped to ${boundaryYear} (the older of the payload's own edition year and the calendar-expected edition year). Consistent with the DataMapper serving a stale edition, or a truncated/mid-load payload.` : `The data horizon implied a projection-boundary year that looked implausible against the IMF's release calendar, so the calendar year (${boundaryYear}) was used instead. Possible if this payload is truncated or mid-load.`
    );
  }
  if (DB_PRIMARY.has(def.key)) {
    const metaTable = await fetchDataMapperMetadata(ctx);
    const mismatch = crossEditionMismatchNote(metaTable, dataset, s.edition);
    if (mismatch) notes.push(mismatch);
  }
  if (dataset === "WEO") {
    notes.push(
      "IMF DataMapper serves WEO-database values rounded to one decimal place (Fiscal Monitor-sourced fiscal series are full precision); derived transforms (e.g. year-over-year change) computed from these values can carry up to \xB10.1 of additional rounding error."
    );
  }
  const countryMaxYear = s.observations.reduce(
    (m, o) => o.value != null ? Math.max(m, parseInt(o.period, 10) || 0) : m,
    0
  );
  const base = `Values for ${boundaryYear} onward are ${kind} estimates/projections, not final outturns. This boundary is a vintage-year heuristic derived from the data's own projection horizon: the IMF's "latest actual" year varies by country and series, so some observations before ${boundaryYear} may also be IMF staff estimates rather than final outturns.`;
  notes.push(
    countryMaxYear > 0 && countryMaxYear < boundaryYear ? `${base} The IMF publishes no current-edition projections for ${country.name} on this series; it ends at ${countryMaxYear}. Treat recent values as unconfirmed estimates, not the IMF's current assessment.` : base
  );
  const observations = s.observations.map((o) => ({ ...o }));
  for (const o of observations) {
    const y = parseInt(o.period.slice(0, 4), 10);
    if (Number.isFinite(y) && y >= boundaryYear) o.note = `${kind} estimate/projection`;
  }
  const citation = imfDataMapperCitation(ctx, {
    code: s.code,
    dataset,
    seriesName: def.label,
    editionLabel,
    sourceUrl: s.humanUrl,
    apiUrl: s.valuesApiUrl,
    lastModified: s.edition?.lastModified
  });
  const result = {
    series_id: `imf/${s.code}`,
    name: def.label,
    country: { iso3: country.iso3, name: country.name },
    unit: def.unit,
    frequency: "annual",
    observations,
    citation,
    notes
  };
  return finishSeries(result, opts);
}
async function indicatorFromFred(ctx, def, opts) {
  const s = await fetchFredSeries(ctx, def.fred, { start: opts.start, end: opts.end });
  const citation = fredCitation(ctx, { seriesId: s.seriesId, seriesName: s.seriesName, units: s.units, apiUrl: s.apiUrl });
  const result = {
    series_id: `fred/${s.seriesId}`,
    name: s.seriesName,
    country: { iso3: "USA", name: "United States" },
    unit: s.units ?? def.unit,
    frequency: s.frequency?.toLowerCase(),
    observations: s.observations,
    citation,
    notes: def.notes ? [def.notes] : []
  };
  return finishSeries(result, opts);
}
function reachesBack(opts, now) {
  if (!opts.start) return Boolean(opts.end);
  const lead = opts.transform && opts.transform !== "none" ? 12 : 0;
  return now.getUTCFullYear() * 12 + now.getUTCMonth() - (Number(opts.start) * 12 - lead) >= SDMX_RECENT;
}
async function indicatorFromSdmx(ctx, def, country, opts) {
  const cfg = def.sdmx;
  const perCountry = cfg.key.includes("{ISO2}");
  if (!perCountry && country.iso3 !== "EMU" && country.iso3 !== "XM") {
    throw new ToolError(
      `'${def.key}' is a euro-area aggregate series and is only published for the euro area, request it with country="euro area".`,
      { indicator: def.key, country: country.iso3 },
      "invalid_request"
    );
  }
  let areaCode;
  if (perCountry) {
    areaCode = cfg.provider === "BIS" ? BIS_POLICY_RATE_AREAS[country.iso3] : country.iso2;
    if (!areaCode) {
      throw new ToolError(
        `${cfg.provider} does not publish ${def.label} for ${country.name}. This is a coverage fact at the source, not a lookup failure. The BIS compiles policy rates for ${Object.keys(BIS_POLICY_RATE_AREAS).length} economies.`,
        { indicator: def.key, country: country.iso3, no_published_data: true }
      );
    }
  }
  const key = cfg.key.replace("{ISO2}", areaCode ?? "");
  const read = (full2) => fetchSdmxSeries(cfg.provider, cfg.flow, key, { full: full2, now: ctx.now ? ctx.now() : void 0, hostState: hostStateOf(ctx), copies: ctx.copies });
  const back = reachesBack(opts, ctx.now ? ctx.now() : /* @__PURE__ */ new Date());
  let s = await read(back);
  let full = back;
  if (!back && (opts.needs?.(s.observations) === false || !filterPeriodRange(s.observations, opts.start, opts.end).some((o) => o.value != null))) {
    const first = s.observations.find((o) => o.value != null)?.period;
    const asked = opts.period ?? opts.start;
    const allThereIs = !s.copiedAt && s.observations.length > 0 && s.observations.length < SDMX_RECENT;
    const quarterOfMonths = key.startsWith("M.") && /Q/i.test(opts.period ?? "");
    if (!allThereIs && !quarterOfMonths && (!first || !asked || asked < first || s.copiedAt)) {
      s = await read(true);
      full = true;
    }
  }
  if (s.observations.length === 0) {
    throw new ToolError(
      `${cfg.provider} publishes no ${def.label} series for ${country.name}. This is a coverage fact at the source, not a lookup failure.`,
      { indicator: def.key, country: country.iso3, no_published_data: true }
    );
  }
  const notes = copyNotes(cfg.provider === "BIS" ? "The BIS" : "The ECB", s.copiedAt);
  if (s.stalenessNote) notes.push(s.stalenessNote);
  return finishSeries(
    {
      series_id: `${cfg.provider.toLowerCase()}/${cfg.flow}/${key}`,
      name: def.label,
      country: { iso3: country.iso3, name: country.name },
      unit: def.unit,
      frequency: key.startsWith("D.") ? "daily" : key.startsWith("M.") ? "monthly" : void 0,
      observations: s.observations,
      ...copyFlag(s.copiedAt),
      citation: sdmxCitation(citeCtx(ctx, s.copiedAt), {
        provider: cfg.provider,
        flow: cfg.flow,
        key,
        seriesName: s.name ? `${s.name}, ${country.name}` : `${def.label}, ${country.name}`,
        sourceUrl: cfg.sourceUrl,
        apiUrl: s.apiUrl
      }),
      notes
    },
    opts,
    // Fewer than were asked for is all there is.
    !full && s.observations.length === SDMX_RECENT
  );
}
function buildSourceAttempts(ctx, def, country, opts) {
  const preferDbnomics = def.dbnomics && (!def.wb || DB_PRIMARY.has(def.key));
  const attempts = [];
  if (def.sdmx) {
    attempts.push({
      label: def.sdmx.provider === "BIS" ? "BIS statistics" : "ECB Data Portal",
      run: () => indicatorFromSdmx(ctx, def, country, opts)
    });
    return attempts;
  }
  const pushImfChain = () => {
    if (def.datamapper) {
      attempts.push({ label: "IMF DataMapper API", run: () => indicatorFromDataMapper(ctx, def, country, opts) });
    }
    if (def.dbnomics && !country.aggregate) {
      attempts.push({ label: "IMF WEO (via DBnomics)", run: () => indicatorFromDbnomics(ctx, def, country, opts) });
    }
  };
  if (preferDbnomics) {
    pushImfChain();
    if (def.wb) attempts.push({ label: "World Bank WDI", run: () => indicatorFromWb(ctx, def, country, opts) });
  } else {
    if (def.wb) attempts.push({ label: "World Bank WDI", run: () => indicatorFromWb(ctx, def, country, opts) });
    pushImfChain();
  }
  if (def.fred && country.iso3 === "USA" && fredAvailable(ctx) && attempts.length === 0) {
    attempts.push({ label: "FRED", run: () => indicatorFromFred(ctx, def, opts) });
  }
  return attempts;
}
var STALE_PRIMARY_YEARS = STALE_YEARS;
function stalePrimaryNote(ctx, def, country, result, opts, attempts, tried) {
  if (opts.limit !== 1 || opts.end) return void 0;
  if (attempts.length < 2) return void 0;
  const latest = result.observations?.[result.observations.length - 1];
  const period = latest?.period;
  if (!period) return void 0;
  const periodYear = Number(String(period).slice(0, 4));
  if (!Number.isFinite(periodYear)) return void 0;
  const clockYear = result.stored_copy ? Number(result.citation.retrieved_at.slice(0, 4)) : new Date(nowIso(ctx)).getUTCFullYear();
  const gap = clockYear - periodYear;
  if (gap <= STALE_PRIMARY_YEARS) return void 0;
  const others = attempts.slice(1).map((a) => a.label);
  const plural = others.length > 1;
  const pointer = ctx.surface === "rest" ? `GET /v1/compare?indicator=${def.key}&country=${country.iso3}` : `compare_sources (indicator=${def.key}, country=${country.iso3})`;
  return {
    gap,
    unqueried: others,
    text: `${tried[0].label} is the primary source for '${def.key}' and ${result.stored_copy ? "the most recent observation in StatCite's copy of it" : "its most recent published observation"} for ${country.name} is ${period}, ${gap} years behind ${clockYear}. This registry entry also lists ${others.join(" and ")}. StatCite has not queried ${plural ? "them" : "it"} for this request, so whether ${plural ? "they publish" : "it publishes"} more recent periods is not known here. Use ${pointer} to see every source's published range before treating this as a current value.`
  };
}
function limitationOpts(opts) {
  return { transform: opts.transform, latestOnly: opts.limit === 1 && !opts.end };
}
async function getIndicator(ctx, key, countryInput, opts = {}) {
  return withLimitations(await getIndicatorCore(ctx, key, countryInput, opts), limitationOpts(opts));
}
async function getIndicatorCore(ctx, key, countryInput, opts = {}) {
  assertYearWindow(opts);
  const def = getIndicatorDef(key);
  if (!def) {
    const near = searchIndicatorDefs(key, 8).filter((m) => !isDisabledDef(m.def)).slice(0, 5).map((m) => m.def.key);
    throw new ToolError(
      `Unknown indicator '${key}'.` + (near.length ? ` Closest matches: ${near.join(", ")}.` : "") + (ctx.surface === "rest" ? " Use GET /v1/indicators to list the registry, or pass an explicit series id like 'worldbank/NY.GDP.MKTP.KD.ZG'." : " Use search_indicators to browse the registry, or pass an explicit series id like 'worldbank/NY.GDP.MKTP.KD.ZG'."),
      { input: key, suggestions: near },
      "unknown_indicator"
    );
  }
  const country = requireCountry(countryInput);
  if (!def.wb && !def.dbnomics && def.fred) {
    if (country.iso3 !== "USA") {
      throw new ToolError(`Indicator '${def.key}' is a US-specific series (FRED ${def.fred}).`, { indicator: def.key });
    }
    return indicatorFromFred(ctx, def, opts);
  }
  const attempts = buildSourceAttempts(ctx, def, country, opts);
  const tried = opts.strictSource ? attempts.slice(0, 1) : attempts;
  const errors = [];
  const attemptDetails = [];
  const attemptAbsent = [];
  const attemptCodes = [];
  let absenceDetails;
  let firstErrorWasTransient = false;
  let anyErrorWasTransient = false;
  for (let i = 0; i < tried.length; i++) {
    try {
      const result = await tried[i].run();
      if (i > 0) {
        result.fallback_used = true;
        result.fallback_reason = anyErrorWasTransient ? "transient" : "definitive";
        const primaryLabel = tried[0].label;
        const servedLabel = tried[i].label;
        result.notes.push(
          firstErrorWasTransient ? `${primaryLabel} was transiently unavailable for this request; served from ${servedLabel} instead, which may use a different statistical definition and can report a different value for the same nominal indicator. If exact consistency with ${primaryLabel} matters, retry this query, the primary source may have recovered. (${errors[0]})` : anyErrorWasTransient ? `${primaryLabel} does not have this indicator/country/period, and an intermediate fallback source was transiently unavailable; served from ${servedLabel} instead. A skipped source may recover, so the serving source for this query can change on retry. (${errors[0]})` : `${primaryLabel} does not have this indicator/country/period; served from ${servedLabel} instead. (${errors[0]})`
        );
      } else {
        const staleNote = stalePrimaryNote(ctx, def, country, result, opts, attempts, tried);
        if (staleNote) {
          result.stale_primary = true;
          result.stale_primary_years = staleNote.gap;
          result.stale_primary_unqueried = staleNote.unqueried;
          result.notes.push(staleNote.text);
        }
        const short = result.notes.findIndex((n) => n.startsWith(SHORT_WINDOW));
        if (short >= 0 && attempts.length > 1) {
          const call = ctx.surface === "rest" ? `GET /v1/compare?indicator=${def.key}&country=${country.iso3}&period=${opts.end}` : `compare_sources (indicator=${def.key}, country=${country.iso3}, period=${opts.end})`;
          result.notes[short] += ` '${def.key}' also lists ${attempts.slice(1).map((a) => a.label).join(" and ")}, not queried for this request. Use ${call} to see whether another source has ${opts.end}.`;
        }
      }
      return result;
    } catch (e) {
      const transient = isTransientUpstreamError(e);
      if (i === 0) firstErrorWasTransient = transient;
      if (transient) anyErrorWasTransient = true;
      errors.push(e instanceof Error ? e.message : String(e));
      attemptDetails.push(e instanceof ToolError && e.details && typeof e.details === "object" ? e.details : void 0);
      attemptAbsent.push(
        e instanceof ToolError && e.details?.no_published_data === true || e instanceof UpstreamError && e.status === 404
      );
      attemptCodes.push(e instanceof ToolError ? e.code : void 0);
      if (e instanceof ToolError && e.details && typeof e.details === "object" && "no_published_data" in e.details) {
        if (!absenceDetails) absenceDetails = e.details;
      }
    }
  }
  const strictCut = opts.strictSource === true && attempts.length > tried.length;
  if (strictCut && !attemptAbsent[0]) {
    const miss = attemptDetails[0]?.no_published_data === false && attemptDetails[0].available_range ? attemptDetails[0] : {};
    throw new ToolError(
      `Could not retrieve '${def.key}' for ${country.name} from its primary source (${tried[0].label}): ${errors.join(" | ").replace(/\.$/, "")}. strict_source=true prevented fallback to ${attempts[1].label}` + (firstErrorWasTransient ? "; the failure looks transient. Retrying this query may succeed, or drop strict_source to accept the fallback source" : "") + ".",
      { ...miss, indicator: def.key, country: country.iso3, strict_source: true }
    );
  }
  const territory = integratedTerritoryNote(country.iso3, country.name);
  if (territory) {
    const t = INTEGRATED_TERRITORIES[country.iso3];
    throw new ToolError(`No '${def.key}' for ${country.name}. ${territory}`, {
      indicator: def.key,
      country: country.iso3,
      no_published_data: true,
      reported_under: t.parentIso3,
      publisher: t.publisher,
      publisher_url: t.publisherUrl
    });
  }
  const definitiveAbsence = !anyErrorWasTransient && attemptAbsent.length === tried.length && attemptAbsent.every(Boolean);
  if (definitiveAbsence) {
    const labels = tried.map((t) => t.label);
    const unasked = attempts.slice(1).map((a) => a.label).join(" and ");
    const nobody = strictCut ? `${labels[0]}, the primary source for '${def.key}', does not publish it for ${country.name}. strict_source=true kept StatCite from asking ${unasked}.` : `None of the sources for '${def.key}' (${labels.join(", ")}) publishes it for ${country.name}.`;
    const strict = strictCut ? { strict_source: true } : {};
    const sources = tried.map((t, i) => ({ source: t.label, no_published_data: true, reason: cleanReason(errors[i]) }));
    const related2 = eccbRelated(def.key, country.iso3);
    if (related2) {
      throw new ToolError(
        `${nobody} The Eastern Caribbean Central Bank publishes a related series on its own definition: ` + related2.series.map((s) => `'${s.id}'`).join(" and ") + `. ${related2.definition} Fetch it with get_series and state that definition when you cite it. It is not substituted here because the measures differ.`,
        {
          ...absenceDetails,
          indicator: def.key,
          country: country.iso3,
          no_published_data: true,
          publisher: "Eastern Caribbean Central Bank",
          publisher_url: "https://www.eccb-centralbank.org/statistics",
          related_series: related2.series,
          definition_note: related2.definition,
          sources,
          ...strict
        }
      );
    }
    throw new ToolError(
      `${nobody} This is a statement about what ${strictCut ? "that source publishes" : "those sources publish"}, not a lookup failure. Some economies are not covered by every series.`,
      { ...absenceDetails, indicator: def.key, country: country.iso3, no_published_data: true, sources, ...strict },
      "no_published_data"
    );
  }
  const windowMiss = attemptDetails.find((d) => d?.no_published_data === false && d.available_range);
  const statedCode = attemptCodes[0] && attemptCodes.every((c) => c === attemptCodes[0]) ? attemptCodes[0] : void 0;
  const code = anyErrorWasTransient ? "upstream_unavailable" : windowMiss ? windowMiss.gap_in_published_range ? "data_gap" : "out_of_range" : statedCode ?? "upstream_unavailable";
  const related = anyErrorWasTransient && CARIBSTAT_ENABLED ? eccbRelated(def.key, country.iso3) : void 0;
  throw new ToolError(
    `Could not retrieve '${def.key}' for ${country.name}: ${errors.map(cleanReason).join(" | ")}` + (related ? `. The Eastern Caribbean Central Bank publishes a related series on its own definition: ${related.series.map((s) => `'${s.id}'`).join(" and ")}. ${related.definition}` : ""),
    {
      ...anyErrorWasTransient ? {} : windowMiss ?? {},
      ...related ? { related_series: related.series, definition_note: related.definition } : {},
      indicator: def.key,
      country: country.iso3,
      sources: tried.map((t, i) => ({
        source: t.label,
        ...attemptAbsent[i] ? { no_published_data: true } : {},
        reason: cleanReason(errors[i])
      }))
    },
    code
  );
}
function hasDotSegment(path) {
  return path.split("/").some((seg) => {
    let d = seg;
    try {
      d = decodeURIComponent(seg);
    } catch {
    }
    return d === "." || d === "..";
  });
}
function cleanReason(msg) {
  const m = String(msg ?? "").replace(/(Upstream returned HTTP \d+):\s*[\[{][\s\S]*$/, "$1");
  return m.length > 300 ? m.slice(0, 297) + "..." : m;
}
function asOfCapableIndicators() {
  return INDICATORS.filter((d) => d.dbnomics).map((d) => d.key);
}
async function getIndicatorAtEdition(ctx, def, country, edition, opts = {}) {
  if (!def.dbnomics) {
    throw new ToolError(`'${def.key}' has no dated IMF WEO source; editions cannot be pinned.`, { indicator: def.key });
  }
  const [provider, datasetTemplate, rawCodeTemplate] = def.dbnomics;
  const dataset = datasetTemplate.replace(/:latest$/, `:${edition}`);
  const codeTemplate = dbnomicsCodeForEdition(rawCodeTemplate, edition);
  const imfVintage = IMF_VINTAGE_FLOWS[edition];
  let imfAnswer = "";
  let imfUnreachable = false;
  if (imfVintage) {
    try {
      return await indicatorFromImfVintage(ctx, def, country, edition, imfVintage, codeTemplate, opts);
    } catch (e) {
      if (e instanceof NoSeriesForKeyError) {
        imfAnswer = `The IMF's own ${edition} dataflow answered and holds no series for ${country.name} on this indicator, so that edition may not cover it. `;
      } else {
        imfUnreachable = isTransientUpstreamError(e);
      }
    }
  }
  const pinnedDef = { ...def, dbnomics: [provider, dataset, codeTemplate] };
  try {
    return await indicatorFromDbnomics(ctx, pinnedDef, country, opts);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new ToolError(
      `Could not retrieve the ${dataset} vintage of '${def.key}' for ${country.name}. ${imfAnswer}DBnomics: ${/[.!?]$/.test(msg) ? msg : `${msg}.`} DBnomics's dated WEO editions have been confirmed to exist back to 2008-04 (2011-10 is not loadable there). A date far outside that range, or a future date past the current edition, may not have a matching edition ingested.`,
      { indicator: def.key, country: country.iso3, edition },
      // DBnomics not holding an edition says nothing while the IMF, which
      // does, could not be reached.
      imfUnreachable || isTransientUpstreamError(e) ? "upstream_unavailable" : void 0
    );
  }
}
var WEO_COUNTRY_CODES = {
  PSE: { imf_vintage: "WBG", dbnomics: "WBG" },
  XKX: { imf_vintage: "KOS", dbnomics: "UVK" },
  // Groups, by name in the IMF's own CL_WEO_COUNTRY codelist (read
  // 2026-12-15): "World", "Euro Area (EA)", "European Union (EU)". DBnomics's
  // WEO dataset carries no groups, so there they stay unmapped and fail. The
  // World Bank's income groups and regions have no IMF group with the same
  // name and membership, so they are never mapped.
  WLD: { imf_vintage: "G001" },
  EMU: { imf_vintage: "G163" },
  EUU: { imf_vintage: "G998" }
};
function weoCountryCode(iso3, channel) {
  return WEO_COUNTRY_CODES[iso3]?.[channel] ?? iso3;
}
var IMF_VINTAGE_FLOWS = {
  "2025-10": "IMF.RES/WEO_2025_OCT_VINTAGE/1.0.0",
  // Present in the live IMF.RES dataflow listing on 2026-11-28 as
  // "World Economic Outlook (WEO) 2026 April", version 1.0.0.
  "2026-04": "IMF.RES/WEO_2026_APR_VINTAGE/1.0.0"
};
function dbnomicsCodeForEdition(codeTemplate, edition) {
  if (isPre2010Edition(edition)) {
    return codeTemplate.replace(/\.pcent_change$/, ".annual_pcent_change");
  }
  return codeTemplate;
}
function isPre2010Edition(edition) {
  return /^\d{4}-\d{2}$/.test(edition) && edition < "2010-04";
}
function servedWeoEdition(result) {
  const dated = /^dbnomics\/IMF\/WEO:(\d{4}-(?:04|10))\//.exec(result.series_id);
  if (dated) return dated[1];
  if (!result.series_id.startsWith("imf/") || /^Fiscal Monitor/i.test(result.citation.dataset)) return void 0;
  const ed = parseEditionLabel(result.citation.dataset);
  return ed && (ed.month === 4 || ed.month === 10) ? `${ed.year}-${String(ed.month).padStart(2, "0")}` : void 0;
}
function imfVintageLabel(flow) {
  const [, flowId] = flow.split("/");
  const m = /^WEO_(\d{4})_([A-Z]{3})_VINTAGE$/.exec(flowId ?? "");
  const label = m ? `World Economic Outlook, ${m[2] === "APR" ? "April" : m[2] === "OCT" ? "October" : m[2]} ${m[1]} vintage` : flowId ?? flow;
  return { flowId: flowId ?? flow, label };
}
function imfVintageCitation(ctx, opts) {
  const { flowId, label } = imfVintageLabel(opts.flow);
  const sourceUrl = `https://api.imf.org/external/sdmx/3.0/data/dataflow/${opts.flow}/${opts.key}?format=sdmx-json`;
  return sdmxCitation(ctx, {
    provider: "IMF",
    flow: flowId,
    key: opts.key,
    seriesName: opts.seriesName,
    sourceUrl,
    apiUrl: opts.apiUrl,
    datasetLabel: label
  });
}
function imfLatestActualNote(value, edition) {
  if (!value) return void 0;
  const stated = `The IMF states ${value} as the latest actual annual data for this series in its ${edition} edition.`;
  if (!/^\d{4}$/.test(value)) return `${stated} StatCite quotes that label as published and does not convert it to a calendar year.`;
  return Number(value) < Number(edition.slice(0, 4)) ? `${stated} Any later year in that edition is an IMF estimate or projection.` : stated;
}
async function indicatorFromImfVintage(ctx, def, country, edition, flow, codeTemplate, opts) {
  const imfCode = codeTemplate.split(".")[1];
  if (!imfCode) throw new Error(`cannot derive an IMF indicator code from '${codeTemplate}'`);
  const key = `${weoCountryCode(country.iso3, "imf_vintage")}.${imfCode}.A`;
  const s = await fetchSdmxSeries("IMF", flow, key, { now: ctx.now ? ctx.now() : void 0, attributes: !opts.optional, hostState: hostStateOf(ctx), skipSpent: opts.optional });
  if (s.observations.length === 0) {
    throw new Error(`IMF vintage ${flow} returned no observations for ${key}`);
  }
  const { flowId } = imfVintageLabel(flow);
  const bare = {
    series_id: `imf-sdmx/${flowId}/${key}`,
    name: def.label,
    country: { iso3: country.iso3, name: country.name },
    unit: def.unit,
    observations: s.observations,
    notes: []
  };
  if (opts.optional) return finishSeries(bare, opts);
  const projNote = weoProjectionNote(`WEO:${edition}`, s.observations);
  markWeoProjections(`WEO:${edition}`, s.observations);
  const latestActualNote = imfLatestActualNote(s.groupAttributes?.LATEST_ACTUAL_ANNUAL_DATA, edition);
  return finishSeries(
    {
      ...bare,
      citation: imfVintageCitation(ctx, { flow, key, seriesName: `${def.label}, ${country.name}`, apiUrl: s.apiUrl }),
      notes: [
        `Served from the IMF's own dated vintage dataflow (${flowId}) rather than an aggregator, so it reflects the ${edition} edition exactly as the IMF published it.`,
        ...projNote ? [projNote] : [],
        ...latestActualNote ? [latestActualNote] : [],
        ...country.aggregate ? [imfGroupNote(country)] : []
      ]
    },
    opts
  );
}
async function previousEditionObservations(ctx, def, country, edition, opts) {
  return (await getIndicatorAtEdition(ctx, def, country, edition, { ...opts, optional: true })).observations;
}
async function currentEditionFromLive(ctx, def, country, edition, opts) {
  if (opts.strictSource || IMF_VINTAGE_FLOWS[edition] || def.datamapper?.[1] !== "WEO") return void 0;
  let down = false;
  const live = await indicatorFromDataMapper(ctx, def, country, opts).catch((e) => {
    down = isTransientUpstreamError(e);
    return void 0;
  });
  if (live && /edition metadata unavailable/.test(live.citation.dataset)) down = true;
  if (down && edition === expectedWeoEdition(ctx.now ? ctx.now() : /* @__PURE__ */ new Date())) {
    throw new ToolError(
      `WEO ${edition} is the IMF's current edition. No dated archive of it could be read, and the IMF's live series for '${def.key}' did not answer or did not name its edition. Retry shortly.`,
      { indicator: def.key, country: country.iso3, edition },
      "upstream_unavailable"
    );
  }
  if (!live || servedWeoEdition(live) !== edition) return void 0;
  live.notes.push(
    `WEO ${edition} is the IMF's current edition, and StatCite could not read a dated archive of it. This is the live series the IMF labels with that edition, rounded to one decimal place.`
  );
  return live;
}
async function getIndicatorAsOf(ctx, key, countryInput, asOfDate, opts = {}) {
  const def = getIndicatorDef(key);
  if (!def) {
    const near = searchIndicatorDefs(key, 8).filter((m) => !isDisabledDef(m.def)).slice(0, 5).map((m) => m.def.key);
    throw new ToolError(
      `Unknown indicator '${key}'.` + (near.length ? ` Closest matches: ${near.join(", ")}.` : ""),
      { input: key, suggestions: near },
      "unknown_indicator"
    );
  }
  if (!def.dbnomics) {
    throw new ToolError(
      `'as_of' is only supported for indicators with a dated IMF WEO edition: ${asOfCapableIndicators().join(", ")}. '${key}' has no dated-vintage source (World Bank does not expose historical editions here).`,
      { indicator: key }
    );
  }
  const country = requireCountry(countryInput);
  const edition = expectedWeoEdition(asOfDate);
  const result = await getIndicatorAtEdition(ctx, def, country, edition, opts).catch(async (e) => {
    const live = await currentEditionFromLive(ctx, def, country, edition, opts);
    if (live) return live;
    throw e;
  });
  const isFmPrimary = key === "govt_revenue_gdp" || key === "govt_expenditure_gdp";
  const wbPrimary = Boolean(def.wb) && !DB_PRIMARY.has(key);
  const sourceInfo = {
    verification_scope: "imf_weo_historical_vintage",
    normal_primary_source: wbPrimary ? "World Bank WDI" : isFmPrimary ? "IMF Fiscal Monitor (via the DataMapper API)" : "IMF WEO (via the DataMapper API)",
    // Name the source that ACTUALLY served — the chain is IMF-first with a
    // DBnomics fallback, and hardcoding "(via DBnomics)" here misattributed
    // provenance whenever the IMF's own vintage dataflow served (observed live
    // 2026-08-10, contradicting the citation in the same response).
    historical_source: result.series_id.startsWith("imf-sdmx/") ? `IMF WEO ${edition} dated edition (first-party, api.imf.org)` : result.series_id.startsWith("imf/") ? `IMF WEO ${edition} current edition (via the DataMapper API)` : `IMF WEO ${edition} dated edition (via DBnomics)`,
    source_changed_for_as_of: wbPrimary || isFmPrimary
  };
  const dateStr = asOfDate.toISOString().slice(0, 10);
  result.notes.push(
    `Pinned to the WEO:${edition} vintage, resolved conservatively from ${dateStr} using the IMF's April/October publication calendar (month precision, this is historical IMF-vintage verification, not exact release-date resolution). The value reflects that edition and may differ from ${result.series_id.startsWith("imf/") ? "earlier vintages." : "both earlier vintages and the currently published figure."}`
  );
  const month = asOfDate.getUTCMonth() + 1;
  if (month === 4 || month === 10) {
    const inMonthEdition = `${asOfDate.getUTCFullYear()}-${month === 4 ? "04" : "10"}`;
    result.notes.push(
      `The IMF typically publishes the ${month === 4 ? "April" : "October"} WEO edition during that month, so the ${inMonthEdition} edition may already have been available on ${dateStr}; this resolver conservatively selects the previous edition for dates inside a release month. To verify against ${inMonthEdition} explicitly, use get_series with 'dbnomics/IMF/WEO:${inMonthEdition}/\u2026' or an as_of date in the following month.`
    );
  }
  if (sourceInfo.source_changed_for_as_of) {
    result.notes.push(
      `Source note: this indicator's live primary source is ${sourceInfo.normal_primary_source}, but only the IMF WEO archive carries dated historical editions, so this verdict is against ${sourceInfo.historical_source}. A claim originally based on ${sourceInfo.normal_primary_source} can legitimately differ from the WEO edition for methodological reasons, not only because of revisions.`
    );
  }
  return { result, edition, sourceInfo };
}
var DB_PRIMARY = /* @__PURE__ */ new Set(["govt_debt_gdp", "fiscal_balance_gdp", "govt_revenue_gdp", "govt_expenditure_gdp"]);
function wbIsPrimarySource(def) {
  return Boolean(def.wb) && !(def.dbnomics && DB_PRIMARY.has(def.key));
}
var DM_CODE_INFO = /* @__PURE__ */ new Map();
for (const d of INDICATORS) {
  if (d.datamapper) DM_CODE_INFO.set(d.datamapper[0], { dataset: d.datamapper[1], def: d });
}
async function getSeries(ctx, seriesId, opts = {}) {
  return withLimitations(await getSeriesCore(ctx, seriesId, opts), limitationOpts(opts));
}
function assertSameCountry(input, seriesId, of, codeFor = (iso3) => iso3) {
  if (!input || input.trim().toLowerCase() === of.name.toLowerCase()) return;
  const asked = requireCountry(input);
  if (codeFor(asked.iso3) === of.code) return;
  throw new ToolError(
    `'${seriesId}' is a series for ${of.name}, and this request names ${asked.name} as the country. Use the series id for ${asked.name}, or leave 'country' out.`,
    { series_id: seriesId, series_country: of.code, country: asked.iso3 },
    "invalid_parameter"
  );
}
async function getSeriesCore(ctx, seriesId, opts = {}) {
  assertYearWindow(opts);
  const id = seriesId.trim();
  const lower = id.toLowerCase();
  if (lower.startsWith("worldbank/") || lower.startsWith("wb/")) {
    const code = id.slice(id.indexOf("/") + 1);
    if (hasDotSegment(code)) {
      throw new ToolError(`'${quoteInput(id, 80)}' is not a World Bank series id. Use the form worldbank/CODE, e.g. worldbank/NY.GDP.MKTP.KD.ZG.`, { series_id: quoteInput(id, 200) }, "unknown_indicator");
    }
    if (!opts.country) {
      throw new ToolError("World Bank series require a 'country' parameter (ISO3 code or name).", { series_id: id });
    }
    const country = requireCountry(opts.country);
    const wb = await fetchWbSeries(country.iso3, code, { countryUnverified: country.unverified, checkIndicatorOnRefusal: !country.unverified, hostState: hostStateOf(ctx), copies: ctx.copies });
    const citation = worldBankCitation(citeCtx(ctx, wb.copiedAt), {
      indicatorId: wb.indicatorId,
      indicatorName: wb.indicatorName,
      iso3: wb.countryIso3,
      apiUrl: wb.apiUrl,
      lastUpdated: wb.lastUpdated
    });
    const wbDef = Object.values(INDICATORS).find((d) => d.wb === wb.indicatorId);
    return finishSeries(
      {
        series_id: `worldbank/${wb.indicatorId}`,
        name: wb.indicatorName,
        country: { iso3: wb.countryIso3, name: wb.countryName },
        unit: wbDef?.unit ?? null,
        frequency: "annual",
        observations: wb.observations,
        citation,
        notes: copyNotes("The World Bank", wb.copiedAt),
        ...copyFlag(wb.copiedAt)
      },
      opts
    );
  }
  if (lower.startsWith("imf/")) {
    const code = id.slice(4);
    const info = DM_CODE_INFO.get(code);
    if (!info) {
      throw new ToolError(
        `Unrecognized IMF DataMapper code '${code}'. Known codes: ${[...DM_CODE_INFO.keys()].join(", ")}.`,
        { series_id: id },
        "unknown_indicator"
      );
    }
    if (!opts.country) {
      throw new ToolError("IMF DataMapper series require a 'country' parameter (ISO3 code or name).", { series_id: id });
    }
    const country = requireCountry(opts.country);
    return indicatorFromDataMapper(ctx, info.def, country, opts);
  }
  if (lower.startsWith("fred/")) {
    const code = id.slice(5);
    const s = await fetchFredSeries(ctx, code, { start: opts.start, end: opts.end });
    const citation = fredCitation(ctx, { seriesId: s.seriesId, seriesName: s.seriesName, units: s.units, apiUrl: s.apiUrl });
    return finishSeries(
      {
        series_id: `fred/${s.seriesId}`,
        name: s.seriesName,
        country: { iso3: "USA", name: "United States" },
        unit: s.units,
        frequency: s.frequency?.toLowerCase(),
        observations: s.observations,
        citation,
        notes: []
      },
      opts
    );
  }
  if (lower.startsWith("caribstat/")) {
    if (!CARIBSTAT_ENABLED) {
      throw new ToolError(
        "caribstat series are not served on this deployment.",
        { series_id: id }
      );
    }
    const c = await fetchCaribstatSeries(id, { hostState: hostStateOf(ctx) });
    assertSameCountry(opts.country, c.canonicalBase, { code: c.doc.country.iso3, name: c.doc.country.name });
    const freq = c.doc.frequency ?? inferFrequency(c.doc.periods);
    const resolvedId = c.defaultRow ? `${c.canonicalBase}#${c.defaultRow.selector}` : c.rowSelected ? `${c.canonicalBase}#${c.label}` : c.canonicalBase;
    const caribNotes = [];
    if (c.defaultRow) {
      const shown = c.defaultRow.rows.slice(0, 12);
      caribNotes.push(
        (c.defaultRow.repeated ? `No row was named, so this is '${c.defaultRow.selector}', the most recent of the ${c.defaultRow.repeated} rows the source gives that label. ` : `No row was named, so this is the table's first row, '${c.defaultRow.selector}'. `) + `The table has ${c.defaultRow.rows.length} rows: ` + shown.join(" | ") + (c.defaultRow.rows.length > shown.length ? " | ..." : "") + // A raw '#' never leaves an HTTP client, so over REST that advice
        // returned the first row again.
        (ctx.surface === "rest" ? ". Add &row=<label> to the request to choose one." : ". Add '#Row Label' to the series id to choose one.")
      );
    }
    const notice = reviewNotice(await fetchBankReviews({ countIn: hostStateOf(ctx) }), {
      provider: c.provider,
      iso3: c.doc.country.iso3,
      source: c.doc.source,
      observations: c.observations
    });
    if (notice) caribNotes.push(notice);
    if (c.unitNote) caribNotes.push(c.unitNote);
    const shaded = c.observations.filter((o) => isBankFutureNote(o.note)).map((o) => o.period);
    if (shaded.length) caribNotes.push(bankFutureNote(shaded.join(", ")));
    const citation = caribstatCitation(ctx, {
      source: c.doc.source,
      sourceUrl: c.doc.source_url,
      tableTitle: c.doc.table_title ?? c.doc.sheet,
      rowLabel: c.label,
      countryName: c.doc.country.name,
      frequency: freq,
      dataAsAt: c.doc.data_as_at,
      dataAsAtRaw: c.doc.data_as_at_raw,
      // At most one of these pairs is present. ECCB documents collected
      // while the bank printed its "Data as at" stamp carry it. The bank
      // withdrew the stamp in late September 2026, so ECCB documents collected
      // after that carry neither pair, and the citation then states
      // collectedAt as the date StatCite collected the served copy. CBB never
      // printed a stamp and names the publication.
      publicationTitle: c.doc.publication_title,
      publishedAt: c.doc.published_at,
      attachmentUrl: c.doc.attachment_url,
      apiUrl: c.apiUrl,
      seriesId: resolvedId,
      provider: c.provider,
      collectedAt: c.doc.retrieved_at
    });
    return finishSeries(
      {
        series_id: resolvedId,
        name: `${c.doc.table_title ?? c.doc.publication_title ?? c.doc.sheet ?? "CaribStat"}: ${c.label}`,
        country: { iso3: c.doc.country.iso3, name: c.doc.country.name },
        unit: c.unit ?? null,
        frequency: freq,
        observations: c.observations,
        citation,
        notes: caribNotes
      },
      opts
    );
  }
  if (lower.startsWith("dbnomics/")) {
    const parts = id.split("/");
    if (hasDotSegment(parts.slice(1).join("/"))) {
      throw new ToolError(`'${quoteInput(id, 80)}' is not a DBnomics series id. Use dbnomics/PROVIDER/DATASET/SERIES, e.g. dbnomics/IMF/WEO:latest/USA.NGDP_RPCH.pcent_change.`, { series_id: quoteInput(id, 200) }, "unknown_indicator");
    }
    if (parts.length < 4) {
      throw new ToolError(
        "DBnomics series ids have the form dbnomics/PROVIDER/DATASET/SERIES (e.g. dbnomics/IMF/WEO:latest/USA.NGDP_RPCH.pcent_change).",
        { series_id: id }
      );
    }
    const [, provider, dataset, ...rest] = parts;
    const s = await fetchDbnomicsSeries(provider, dataset, rest.join("/"), { hostState: hostStateOf(ctx), copies: ctx.copies }).catch((e) => {
      if (!(e instanceof UpstreamError) || e.status !== 404 && e.status !== 400) throw e;
      throw new ToolError(
        `No DBnomics series found for '${quoteInput(parts.slice(1).join("/"), 120)}'. Check the provider, dataset and series codes, which are case-sensitive (browse at https://db.nomics.world).`,
        { series_id: quoteInput(id, 200), unknown_indicator: true },
        "unknown_indicator"
      );
    });
    const isWeo = s.providerCode === "IMF" && s.datasetCode.startsWith("WEO:");
    if (isWeo) {
      const code = s.seriesCode.split(".")[0];
      assertSameCountry(opts.country, `dbnomics/IMF/${s.datasetCode}/${s.seriesCode}`, { code, name: code }, (iso3) => weoCountryCode(iso3, "dbnomics"));
    }
    const citation = dbnomicsCitation(citeCtx(ctx, s.copiedAt), {
      providerName: s.providerName,
      providerCode: s.providerCode,
      datasetCode: s.datasetCode,
      datasetName: s.datasetName,
      seriesCode: s.seriesCode,
      seriesName: s.seriesName,
      apiUrl: s.apiUrl
    });
    const notes = copyNotes("DBnomics", s.copiedAt);
    if (opts.country && !isWeo) {
      notes.push(`The country '${quoteInput(opts.country, 60)}' was not applied. A DBnomics id names its own economy, so check that this series is the one you want.`);
    }
    const projNote = weoProjectionNote(s.datasetCode, s.observations);
    if (projNote) notes.push(projNote);
    const staleNote = weoVintageStaleNote(s.datasetCode);
    if (staleNote) notes.push(staleNote);
    markWeoProjections(s.datasetCode, s.observations);
    return finishSeries(
      {
        series_id: `dbnomics/${s.providerCode}/${s.datasetCode}/${s.seriesCode}`,
        name: s.seriesName,
        frequency: s.frequency,
        observations: s.observations,
        citation,
        notes,
        ...copyFlag(s.copiedAt)
      },
      opts
    );
  }
  if (getIndicatorDef(id)) {
    if (!opts.country) {
      throw new ToolError(
        ctx.surface === "rest" ? `'${id}' is a registry indicator. Pass a 'country' as well, or call GET /v1/indicator/${id}?country=<ISO3 or name>.` : `'${id}' is a registry indicator. Pass a 'country' as well, or use the get_indicator tool.`
      );
    }
    return getIndicator(ctx, id, opts.country, opts);
  }
  if (lower.startsWith("bis/")) {
    throw new ToolError(
      `'${id}' is a BIS policy-rate series, served through get_indicator rather than get_series. Call get_indicator with indicator 'policy_rate' and the country.`,
      { series_id: id, use_instead: { tool: "get_indicator", indicator: "policy_rate" } }
    );
  }
  if (lower.startsWith("ecb/")) {
    throw new ToolError(
      `'${id}' is an ECB Data Portal series, served through get_indicator rather than get_series. Call get_indicator with indicator 'euro_area_hicp' and country 'euro area'.`,
      { series_id: id, use_instead: { tool: "get_indicator", indicator: "euro_area_hicp" } }
    );
  }
  const hints = [];
  if (/^[A-Z]{2,}(\.[A-Z0-9]+)+$/i.test(id)) hints.push(`Did you mean 'worldbank/${id.toUpperCase()}'?`);
  const near = id.length <= 80 ? searchIndicatorDefs(id.replace(/[^A-Za-z0-9]+/g, " "), 8).filter((m) => !isDisabledDef(m.def)).slice(0, 5).map((m) => m.def.key) : [];
  if (near.length) hints.push(`Registry keys that may match: ${near.join(", ")}.`);
  throw new ToolError(
    `Unrecognized series id '${id}'. Expected 'worldbank/CODE', 'imf/CODE', 'caribstat/BANK/TABLE/SERIES', 'dbnomics/PROVIDER/DATASET/SERIES', or a registry indicator key (${ctx.surface === "rest" ? "list them with GET /v1/indicators" : "see search_indicators"}). 'fred/' ids are recognised but permanently disabled.` + (hints.length ? " " + hints.join(" ") : ""),
    { series_id: id, ...near.length ? { suggestions: near } : {} },
    "unknown_indicator"
  );
}
function isDisabledDef(d) {
  return !d.wb && !d.dbnomics && !d.datamapper && !d.sdmx;
}
var FRED_DISABLED_REASON = "FRED is permanently disabled on this service (FRED's terms of use prohibit AI/ML use and redistribution of its content). This key always declines; use an active World Bank/IMF-backed key instead.";
function isFixedGeographyDef(def) {
  return Boolean(def.sdmx && !def.sdmx.key.includes("{ISO2}"));
}
function countryNamedIn(query) {
  const named = countryInText(query);
  if (named) return named;
  const tokens = query.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((t) => t.length >= 3);
  for (let n = Math.min(4, tokens.length); n >= 1; n--) {
    for (let i = 0; i + n <= tokens.length; i++) {
      const phrase = tokens.slice(i, i + n).join(" ");
      const c = resolveCountry(phrase);
      if (c && !c.unverified) return c;
    }
  }
  return void 0;
}
var INDICATOR_RESULT_CAP = 8;
async function searchIndicators(ctx, query, opts = {}) {
  const eligible = searchIndicatorDefs(query, Number.MAX_SAFE_INTEGER).filter((m) => {
    if (!isFixedGeographyDef(m.def)) return true;
    const c = countryNamedIn(query);
    if (!c) return true;
    return c.iso3 === "EMU" || c.iso3 === "XM";
  });
  const matches = eligible.slice(0, INDICATOR_RESULT_CAP);
  const truncated = eligible.length > matches.length;
  const items = matches.map((m) => {
    const disabled = isDisabledDef(m.def);
    return {
      type: "indicator",
      id: m.def.key,
      title: m.def.label,
      description: disabled ? `DISABLED, ${m.def.unit}. ${FRED_DISABLED_REASON}` : `${m.def.unit}${m.def.notes ? ` \u2014 ${m.def.notes}` : ""}`,
      url: wbIsPrimarySource(m.def) ? `https://data.worldbank.org/indicator/${m.def.wb}` : void 0,
      usage: disabled ? "Do not call: this key always declines. Search again for an active alternative (e.g. unemployment_rate, inflation_cpi, gdp_growth)." : ctx.surface === "rest" ? `GET /v1/indicator/${m.def.key}?country=<ISO3 or name>` : `get_indicator(indicator="${m.def.key}", country="<ISO3 or name>")`,
      active: !disabled
    };
  });
  if (CARIBSTAT_ENABLED) {
    const hits = searchCaribstat(query, 4);
    const topical = hits.filter((h) => h.topical);
    for (const hit of topical.length ? topical : hits) {
      items.push({
        type: "caribstat_series",
        id: hit.id,
        title: `${hit.entry.provider}: ${hit.entry.title}${hit.iso3 ? `, ${hit.iso3}` : ""}`,
        description: `${hit.why}. Regional central bank data, not a registry indicator: values are on the publishing bank's own definitions.`,
        usage: ctx.surface === "rest" ? `GET /v1/series?id=${hit.id}&row=${encodeURIComponent(hit.entry.sampleRow)} (or percent-encode the '#' row selector as %23)` : hit.entry.rowRequired ? `get_series(series_id="${hit.id}#${hit.entry.sampleRow}"). This table needs a row: ${hit.entry.rowRequired}` : `get_series(series_id="${hit.id}#${hit.entry.sampleRow}"). Change the text after '#' to pick another row`
      });
    }
  }
  for (const g of searchUnctadGap(query)) {
    items.push({
      type: "dbnomics_dataset",
      id: g.id,
      title: `UNCTAD: GDP growth, ${g.name} (1971-2019)`,
      description: `The World Bank and IMF publish no GDP series for ${g.name}. UNCTAD does, annually from 1971, but it ENDS IN 2019, so it is history rather than a current figure.`,
      usage: ctx.surface === "rest" ? `GET /v1/series?id=${g.id}` : `get_series(series_id="${g.id}")`
    });
  }
  if (opts.includeDbnomics !== false && items.length < 5) {
    try {
      const ds = await searchDbnomicsDatasets(query, 4);
      for (const d of ds) {
        items.push({
          type: "dbnomics_dataset",
          id: `dbnomics/${d.providerCode}/${d.datasetCode}`,
          title: `${d.providerName}: ${d.datasetName}`,
          description: (typeof d.nbSeries === "number" ? `${formatNumber(d.nbSeries, 0)} series. ` : "") + "Browse, then fetch one with " + (ctx.surface === "rest" ? `GET /v1/series?id=dbnomics/${d.providerCode}/${d.datasetCode}/SERIES_CODE` : `get_series('dbnomics/${d.providerCode}/${d.datasetCode}/SERIES_CODE')`),
          url: d.url
        });
      }
    } catch {
    }
  }
  return { results: items, total_indicator_matches: eligible.length, truncated };
}
function listRegistry() {
  return INDICATORS.map((d) => {
    const dmLabel = d.datamapper ? "IMF DataMapper API (current WEO/Fiscal Monitor)" : void 0;
    const dbLabel = d.dbnomics ? `${d.dbnomics[0]} ${d.dbnomics[1].replace(":latest", "")} (via DBnomics)` : void 0;
    const wbLabel = d.wb ? "World Bank WDI" : void 0;
    const sdmxLabel = d.sdmx ? d.sdmx.provider === "BIS" ? "BIS statistics" : "ECB Data Portal" : void 0;
    const dbFirst = d.dbnomics && (!d.wb || DB_PRIMARY.has(d.key));
    const imfChain = [...dmLabel ? [dmLabel] : [], ...dbLabel ? [dbLabel] : []];
    const disabled = isDisabledDef(d);
    return {
      key: d.key,
      label: d.label,
      unit: d.unit,
      sources: [
        ...sdmxLabel ? [sdmxLabel] : [],
        ...dbFirst ? [...imfChain, ...wbLabel ? [wbLabel] : []] : [...wbLabel ? [wbLabel] : [], ...imfChain],
        // For active keys a fred field is INERT (never served); only surface the
        // FRED label on the disabled keys, where it explains why they decline.
        ...disabled ? ["FRED (US), disabled"] : []
      ],
      active: !disabled,
      ...disabled ? { disabled_reason: FRED_DISABLED_REASON } : {},
      notes: d.notes
    };
  });
}

// ../server/src/core/snapshot.ts
var SNAPSHOT_WB_KEYS = [
  "gdp_current_usd",
  "gdp_growth",
  "gdp_per_capita_usd",
  "inflation_cpi",
  "unemployment_rate",
  "population",
  "current_account_gdp",
  "trade_gdp",
  "fdi_inflows_gdp",
  "life_expectancy"
];
var ECCU_SUPPLEMENT = [
  {
    key: "public_sector_debt_ec",
    label: "Central government debt (ECCB)",
    id: (iso3) => `caribstat/ECCB/total-public-sector-debt/${iso3}.a#Central Government Debt`
  },
  {
    key: "inflation_cpi_eccb",
    label: "Inflation, end of period (ECCB)",
    id: (iso3) => `caribstat/ECCB/consumer-price-index/${iso3}.a#Inflation Rate - end of period`
  },
  {
    key: "govt_revenue_ec",
    label: "Total revenue and grants (ECCB)",
    id: (iso3) => `caribstat/ECCB/central-government-fiscal-accounts/${iso3}.a#Total Revenue and Grants`
  },
  {
    // The one directly comparable to the global govt_debt_gdp concept, and a
    // ratio rather than an EC$ level, so it is readable without knowing the
    // currency or the size of the economy.
    key: "govt_debt_gdp_eccb",
    label: "Central government debt to GDP (ECCB)",
    id: (iso3) => `caribstat/ECCB/debt-to-gdp/${iso3}.a#Central Government Debt to GDP`
  },
  {
    // Tourism is the dominant sector in most of these economies, so a snapshot
    // that omits it describes them poorly however many other rows it carries.
    key: "visitor_arrivals_eccb",
    label: "Total visitor arrivals (ECCB)",
    id: (iso3) => `caribstat/ECCB/selected-tourism-statistics/${iso3}.a#Total Visitor Arrivals`
  }
];
async function countrySnapshot(ctx, countryInput) {
  const country = requireCountry(countryInput);
  const defs = SNAPSHOT_WB_KEYS.map((k) => getIndicatorDef(k));
  const codes = defs.map((d) => d.wb);
  let byCode2 = /* @__PURE__ */ new Map();
  let wbFailed;
  let wbUnreachable = false;
  try {
    byCode2 = await fetchWbMulti(country.iso3, codes, { mrv: 8, hostState: hostStateOf(ctx), copies: ctx.copies });
  } catch (e) {
    wbFailed = e instanceof Error ? e.message : String(e);
    wbUnreachable = isTransientUpstreamError(e);
  }
  const unavailable = [];
  if (wbUnreachable) unavailable.push({ source: "World Bank WDI", reason: cleanReason(wbFailed) });
  const items = [];
  const missing = [];
  const notes = [
    "Latest available observation per indicator; periods differ because sources update on different schedules."
  ];
  const imfByKey = /* @__PURE__ */ new Map();
  if (!wbUnreachable && !NOT_WB_ECONOMIES.has(country.iso3)) {
    for (const def of defs) {
      const s = byCode2.get(def.wb);
      if (!def.datamapper || s && latestNonNull(s.observations)?.value != null) continue;
      imfByKey.set(
        def.key,
        indicatorFromDataMapper(ctx, def, country, { limit: 1 }).catch((e) => {
          if (isTransientUpstreamError(e)) unavailable.push({ source: "IMF DataMapper", reason: cleanReason(e?.message) });
          return void 0;
        })
      );
    }
  }
  const wbCopiedAt = [...byCode2.values()][0]?.copiedAt;
  if (wbCopiedAt) notes.push(storedCopyNote("The World Bank", wbCopiedAt));
  let storedCopy = Boolean(wbCopiedAt);
  const fromImf = [];
  let countryName = country.name;
  for (const def of defs) {
    const s = byCode2.get(def.wb);
    const latest = s ? latestNonNull(s.observations) : void 0;
    if (!s || !latest || latest.value == null) {
      const imf = def.datamapper && !wbUnreachable ? await imfByKey.get(def.key) : void 0;
      const imfLatest = imf ? latestNonNull(imf.observations) : void 0;
      if (imf && imfLatest?.value != null) {
        items.push({ indicator: def.key, label: imf.name, period: imfLatest.period, value: imfLatest.value, unit: def.unit, citation: imf.citation });
        fromImf.push({ key: def.key, label: def.label, projection: /projection/i.test(imfLatest.note ?? "") });
        const basis = imfYearBasisNote(imf.series_id, imf.country, imfLatest.period);
        if (basis) notes.push(basis);
        continue;
      }
      missing.push(def.key);
      continue;
    }
    countryName = s.countryName;
    items.push({
      indicator: def.key,
      label: s.indicatorName,
      period: latest.period,
      value: latest.value,
      unit: def.unit,
      citation: worldBankCitation(citeCtx(ctx, s.copiedAt), {
        indicatorId: s.indicatorId,
        indicatorName: s.indicatorName,
        iso3: s.countryIso3,
        apiUrl: s.apiUrl,
        lastUpdated: s.lastUpdated
      })
    });
  }
  if (fromImf.length) {
    const projected = fromImf.filter((x) => x.projection).map((x) => x.label);
    notes.push(
      `${wbCopiedAt ? "StatCite's stored copy of the World Bank holds" : "The World Bank publishes"} no figure here for ${fromImf.map((x) => x.label).join(" or ")}, so the IMF's is shown, as in get_indicator.` + (projected.length ? ` An IMF estimate or projection: ${projected.join(", ")}.` : "")
    );
    if (country.aggregate) notes.push(imfGroupNote(country));
  }
  const fallbackIndicators = fromImf.map((x) => x.key);
  try {
    const debtDef = getIndicatorDef("govt_debt_gdp");
    const s = await getIndicator(ctx, "govt_debt_gdp", country.iso3, { limit: 1 });
    const latest = latestNonNull(s.observations);
    if (latest && latest.value != null) {
      items.push({
        indicator: debtDef.key,
        label: s.name,
        period: latest.period,
        value: latest.value,
        unit: debtDef.unit,
        citation: s.citation
      });
      const basis = imfYearBasisNote(s.series_id, s.country, latest.period);
      if (basis) notes.push(`Government debt: ${basis}`);
      if (s.stored_copy) {
        storedCopy = true;
        const copyNote = s.limitations?.find((l) => l.code === "stored_copy");
        if (copyNote) notes.push(`Government debt: ${copyNote.detail}`);
      }
      if (s.fallback_used) {
        fallbackIndicators.push("govt_debt_gdp");
        notes.push(`Government debt: ${s.notes[s.notes.length - 1] ?? "served from a fallback source."}`);
      }
    } else {
      missing.push("govt_debt_gdp");
    }
  } catch {
    missing.push("govt_debt_gdp");
  }
  if (CARIBSTAT_ENABLED && ECCU_ISO3.has(country.iso3)) {
    const settled = await Promise.allSettled(ECCU_SUPPLEMENT.map((spec) => fetchCaribstatSeries(spec.id(country.iso3), { hostState: hostStateOf(ctx) })));
    for (const [i, spec] of ECCU_SUPPLEMENT.entries()) {
      try {
        const outcome = settled[i];
        if (outcome.status === "rejected") throw outcome.reason;
        const c = outcome.value;
        const latest = latestNonNull(c.observations);
        if (!latest) continue;
        items.push({
          indicator: spec.key,
          label: spec.label,
          period: latest.period,
          value: latest.value,
          unit: c.unit ?? "",
          citation: caribstatCitation(ctx, {
            source: c.doc.source,
            sourceUrl: c.doc.source_url,
            tableTitle: c.doc.table_title ?? c.doc.sheet,
            rowLabel: c.label,
            countryName: c.doc.country.name,
            frequency: c.doc.frequency ?? "a",
            dataAsAt: c.doc.data_as_at,
            dataAsAtRaw: c.doc.data_as_at_raw,
            publicationTitle: c.doc.publication_title,
            publishedAt: c.doc.published_at,
            attachmentUrl: c.doc.attachment_url,
            apiUrl: c.apiUrl,
            seriesId: spec.id(country.iso3),
            provider: c.provider,
            collectedAt: c.doc.retrieved_at
          })
        });
      } catch (e) {
        missing.push(spec.key);
        if (isTransientUpstreamError(e)) {
          unavailable.push({ source: "Eastern Caribbean Central Bank (CaribStat)", reason: cleanReason(e?.message) });
        }
      }
    }
    if (items.length) {
      if (byCode2.size === 0 && !wbUnreachable && !fromImf.length) {
        notes.push(
          "The World Bank publishes none of its headline indicators for this economy, so everything here comes from the regional central bank."
        );
      } else if (wbUnreachable) {
        notes.push(
          "The World Bank could not be reached for this request, so its headline indicators are absent from this snapshot rather than unpublished. Retrying may return a fuller snapshot."
        );
      }
      notes.push(
        "Items marked (ECCB) come from the Eastern Caribbean Central Bank, not the World Bank. They are stated in EC$ and on the ECCB's own definitions, so they are not interchangeable with the World Bank series above."
      );
    }
  }
  if (items.length === 0) {
    const territory = integratedTerritoryNote(country.iso3, countryName);
    const t = INTEGRATED_TERRITORIES[country.iso3];
    if (!territory && unavailable.length) {
      throw new ToolError(
        `Could not build a snapshot for ${countryName}: ${unavailable.map((u) => u.source).join(", ")} could not be reached. This is an upstream outage, not a statement that ${countryName} publishes no data. Retrying shortly may succeed.`,
        { country: country.iso3, sources: unavailable },
        "upstream_unavailable"
      );
    }
    const label = countryInput.trim().toUpperCase() === country.iso3 ? `'${country.iso3}'` : `'${countryInput}' (${country.iso3})`;
    throw new ToolError(
      territory ?? `No snapshot data available for ${label}.`,
      {
        country: country.iso3,
        ...t ? {
          no_published_data: true,
          reported_under: t.parentIso3,
          publisher: t.publisher,
          publisher_url: t.publisherUrl
        } : {}
      }
    );
  }
  return {
    country: { iso3: country.iso3, name: countryName },
    as_of: new Date(ctx.now ? ctx.now() : /* @__PURE__ */ new Date()).toISOString().slice(0, 10),
    indicators: items,
    missing,
    notes,
    ...fallbackIndicators.length ? { fallback_used: true, fallback_indicators: fallbackIndicators } : {},
    ...unavailable.length ? { sources_unavailable: unavailable } : {},
    ...storedCopy ? { stored_copy: true } : {}
  };
}

// ../server/src/core/rate-decimal.ts
function plainDecimal(n) {
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return void 0;
  const s = String(n);
  const m = /^(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(s);
  if (!m) return void 0;
  if (m[3] === void 0) return s;
  const digits = m[1] + (m[2] ?? "");
  const point = m[1].length + Number(m[3]);
  let out;
  if (point <= 0) out = `0.${"0".repeat(-point)}${digits}`;
  else if (point >= digits.length) out = digits + "0".repeat(point - digits.length);
  else out = `${digits.slice(0, point)}.${digits.slice(point)}`;
  out = out.replace(/^0+(?=\d)/, "");
  return out.includes(".") ? out.replace(/0+$/, "").replace(/\.$/, "") : out;
}
function fractionOf(n) {
  const text = plainDecimal(n);
  if (text === void 0) return void 0;
  const [int, frac = ""] = text.split(".");
  return { num: BigInt(int + frac), den: 10n ** BigInt(frac.length) };
}
function leadingExponent(num, den) {
  const e = num.toString().length - den.toString().length;
  const atLeast = (k) => k >= 0 ? num >= den * 10n ** BigInt(k) : num * 10n ** BigInt(-k) >= den;
  return atLeast(e) ? e : e - 1;
}
function decimalFromFraction(num, den) {
  if (num <= 0n || den <= 0n) return void 0;
  const places = Math.max(8, 11 - leadingExponent(num, den));
  const scaled = num * 10n ** BigInt(places);
  let q = scaled / den;
  const twiceRem = 2n * (scaled % den);
  if (twiceRem > den || twiceRem === den && q % 2n === 1n) q += 1n;
  const digits = q.toString().padStart(places + 1, "0");
  const int = digits.slice(0, digits.length - places);
  const frac = digits.slice(digits.length - places).replace(/0+$/, "");
  return frac ? `${int}.${frac}` : int;
}
function bridgeDecimal(from, to) {
  const parts = [from.usd, to.units, to.scale ?? 1, from.units, from.scale ?? 1, to.usd].map(fractionOf);
  if (parts.some((p) => p === void 0)) return void 0;
  const [a, b, bs, c, cs, d] = parts;
  return decimalFromFraction(a.num * b.num * bs.num * c.den * cs.den * d.den, a.den * b.den * bs.den * c.num * cs.num * d.num);
}
function roundFigure(n, places) {
  return n !== 0 && Math.abs(n) < 10 ** (5 - places) ? Number(n.toPrecision(8)) : Number(n.toFixed(places));
}
function methodFigure(n) {
  const r = Number(n.toPrecision(10));
  return plainDecimal(r) ?? String(r);
}
function averageDecimal(values, times = 1, over = 1) {
  if (values.length === 0) return void 0;
  const parts = [times, over, ...values].map(fractionOf);
  if (parts.some((p) => p === void 0)) return void 0;
  const [t, o, ...fr] = parts;
  const den = fr.reduce((m, p) => p.den > m ? p.den : m, 1n);
  const sum = fr.reduce((s, p) => s + p.num * (den / p.den), 0n);
  return decimalFromFraction(sum * t.num * o.den, den * BigInt(values.length) * t.den * o.num);
}

// ../server/src/core/inflation.ts
async function inflationAdjust(ctx, amount, fromYear, toYear, countryInput = "USA") {
  if (!Number.isFinite(amount)) throw new ToolError("'amount' must be a number.");
  if (!Number.isInteger(fromYear) || !Number.isInteger(toYear)) {
    throw new ToolError("'from_year' and 'to_year' must be integer years, e.g. 1995 and 2025.");
  }
  const country = requireCountry(countryInput);
  const wb = await fetchWbSeries(country.iso3, "FP.CPI.TOTL", { countryUnverified: country.unverified, copies: ctx.copies });
  const byYear = new Map(wb.observations.filter((o) => o.value != null).map((o) => [parseInt(o.period, 10), o.value]));
  const years = [...byYear.keys()].sort((a, b) => a - b);
  if (years.length === 0) {
    throw new ToolError(`No CPI index data available for ${country.name}.`, { country: country.iso3 });
  }
  const min = years[0];
  const max = years[years.length - 1];
  const from = byYear.get(fromYear);
  const to = byYear.get(toYear);
  if (from == null || to == null) {
    if (wb.copiedAt) throw copyFallsShort("worldbank/FP.CPI.TOTL", wb.apiUrl);
    throw new ToolError(
      `CPI index for ${country.name} covers ${min}\u2013${max}; requested ${fromYear}\u2192${toYear}. Missing: ${[from == null ? fromYear : null, to == null ? toYear : null].filter(Boolean).join(", ")}.`,
      { available_range: [min, max] }
    );
  }
  const factor = to / from;
  const adjusted = amount * factor;
  const notes = [
    "Annual-average CPI; sub-year precision is not represented.",
    "CPI measures consumer prices. For comparing incomes or output across years, a GDP deflator may be more appropriate."
  ];
  if (wb.copiedAt) notes.push(storedCopyNote("The World Bank", wb.copiedAt));
  if (country.iso3 === "USA") {
    notes.push("This calculation uses World Bank annual-average CPI; US monthly-frequency CPI (FRED's CPIAUCSL) is not available. FRED is permanently disabled on this deployment per its terms of use.");
  }
  return {
    original_amount: amount,
    from_year: fromYear,
    to_year: toYear,
    adjusted_amount: roundFigure(adjusted, 6),
    factor: roundFigure(factor, 6),
    country: { iso3: wb.countryIso3, name: wb.countryName },
    index_used: { series: "worldbank/FP.CPI.TOTL", from_value: from, to_value: to, base: "2010 = 100" },
    method: `adjusted = amount \xD7 CPI(${toYear}) / CPI(${fromYear}) = ${amount} \xD7 ${to} / ${from}`,
    ...wb.copiedAt ? { stored_copy: true } : {},
    citation: worldBankCitation(citeCtx(ctx, wb.copiedAt), {
      indicatorId: wb.indicatorId,
      indicatorName: wb.indicatorName,
      iso3: wb.countryIso3,
      apiUrl: wb.apiUrl,
      lastUpdated: wb.lastUpdated
    }),
    notes
  };
}

// ../server/src/adapters/frankfurter.ts
var BASE5 = "https://api.frankfurter.dev/v1";
async function listEcbCurrencies() {
  return await fetchJson(`${BASE5}/currencies`, { ttlSeconds: 86400 });
}
async function getEcbRates(base, symbols, date, todayUtc) {
  if (date && date < "1999-01-04") {
    throw new ToolError(
      "ECB reference rates begin on 1999-01-04. For earlier periods use annual official rates (World Bank series PA.NUS.FCRF).",
      { requested_date: date }
    );
  }
  const path = date ? `/${date}` : "/latest";
  const apiUrl = `${BASE5}${path}?base=${encodeURIComponent(base)}&symbols=${symbols.map(encodeURIComponent).join(",")}`;
  const data = await fetchJson(apiUrl, { ttlSeconds: date && !(todayUtc && date >= todayUtc) ? 604800 : 1800 });
  if (!data.rates || !data.date) {
    throw new ToolError("Frankfurter returned an unexpected payload", { api_url: apiUrl });
  }
  return { base: data.base ?? base, date: data.date, rates: data.rates, apiUrl };
}
async function getEcbAnnualAverage(base, symbol, year, yearInProgress = false) {
  if (year < 1999) {
    throw new ToolError("ECB reference rates begin in 1999; earlier years use World Bank annual official rates.", { year });
  }
  const apiUrl = `${BASE5}/${year}-01-01..${year}-12-31?base=${encodeURIComponent(base)}&symbols=${encodeURIComponent(symbol)}`;
  const data = await fetchJson(apiUrl, { ttlSeconds: yearInProgress ? 3600 : 604800 });
  const dated = Object.entries(data.rates ?? {}).filter(([day, d]) => day.startsWith(`${year}-`) && typeof d[symbol] === "number").sort(([a], [b]) => byText(a, b));
  const values = dated.map(([, d]) => d[symbol]);
  if (values.length === 0) {
    throw new ToolError(
      yearInProgress ? `The ECB has not published a ${base}/${symbol} reference rate for ${year} yet. The first one comes on the year's first working day. Omit 'date' for the latest rate.` : `No ECB daily rates found for ${base}/${symbol} in ${year}.`,
      { year },
      "no_published_data"
    );
  }
  return { average: values.reduce((a, b) => a + b, 0) / values.length, days: values.length, values, firstDate: dated[0][0], lastDate: dated[dated.length - 1][0], apiUrl };
}

// ../server/src/core/pegs.ts
var USD_PEGS = [
  {
    // Read 2026-11-15. "...fixed to the US dollar at a rate of USD1.00 to
    // BBD2.00." The page is dated 5 July 2016 and says "it was on this day in
    // 1975" that the change was announced.
    currency: "BBD",
    lcu: 2,
    usd: 1,
    parityAsPublished: "USD1.00 to BBD2.00",
    effectiveFrom: "1975-07-05",
    effectiveFromAsPublished: "5 July 1975",
    authority: "Central Bank of Barbados",
    sourceTitle: "Fixed for Forty-One Years, press release of 5 July 2016",
    sourceUrl: "https://www.centralbank.org.bb/news/general-press-release/fixed-for-forty-one-years",
    sourceRead: "2026-11-15"
  },
  {
    // Read 2026-11-15. "On 7 July 1976 ... the governments of the Eastern
    // Caribbean Currency Union fixed the value of the Eastern Caribbean dollar
    // at EC$2.70 to US$1.00".
    currency: "XCD",
    lcu: 2.7,
    usd: 1,
    parityAsPublished: "EC$2.70 to US$1.00",
    effectiveFrom: "1976-07-07",
    effectiveFromAsPublished: "7 July 1976",
    authority: "Eastern Caribbean Central Bank",
    sourceTitle: "50 Years of the EC Dollar's Peg",
    sourceUrl: "https://www.eccb-centralbank.org/50-years-of-the-ec-dollar-s-peg",
    sourceRead: "2026-11-15"
  },
  {
    // Read 2026-11-15. "Since May 1976, Belize has maintained a fixed exchange
    // rate of BZ$2.00 to US$1.00." The source names the month only.
    currency: "BZD",
    lcu: 2,
    usd: 1,
    parityAsPublished: "BZ$2.00 to US$1.00",
    effectiveFrom: "1976-06-01",
    effectiveFromAsPublished: "May 1976",
    authority: "Central Bank of Belize",
    sourceTitle: "Monetary Policy",
    sourceUrl: "https://www.centralbank.org.bz/home/core-functions/monetary-policy",
    sourceRead: "2026-11-15"
  },
  {
    // Read 2026-11-15. The bank "started its operations on January 1, 1986"
    // and "the Aruban florin was brought into circulation, pegged to the U.S.
    // dollar at a rate of Afl. 1.79 = US$ 1.00. This exchange rate has remained
    // unchanged since then."
    currency: "AWG",
    lcu: 1.79,
    usd: 1,
    parityAsPublished: "Afl. 1.79 = US$ 1.00",
    effectiveFrom: "1986-01-01",
    effectiveFromAsPublished: "January 1, 1986",
    authority: "Centrale Bank van Aruba",
    sourceTitle: "A brief history",
    sourceUrl: "https://www.cbaruba.org/about-us-a-brief-history-of-the-bank/",
    sourceRead: "2026-11-15"
  },
  {
    // Read 2026-11-15. "On 31 July 1972, the Bermuda dollar exchange was fixed
    // on par with the United States dollar". Page dated 20 February 2019.
    currency: "BMD",
    lcu: 1,
    usd: 1,
    parityAsPublished: "on par with the United States dollar",
    effectiveFrom: "1972-07-31",
    effectiveFromAsPublished: "31 July 1972",
    authority: "Bermuda Monetary Authority",
    sourceTitle: "Bermuda Monetary Authority Celebrating 50 Years",
    sourceUrl: "https://www.bma.bm/documents-centre/documents-news-and-press-releases/general-all-sectors/bermuda-monetary-authority-celebrating-50-years",
    sourceRead: "2026-11-15"
  },
  {
    // Read 2026-11-27. The bank's 40th anniversary newspaper supplement, dated
    // 10 June 2014 and linked from its news page of 20 June 2019, has a table
    // "A Chronology of Currency Developments in The Bahamas" whose 1973 row
    // reads "Devaluation of Bahamian Dollar to B$1 = US$1." (read from the
    // rendered page 7). Page 6 of the same document speaks of "the fixed
    // parity between The Bahamian and United States dollars that has
    // prevailed since 1973". The source names the year only. The bank's web
    // chronology dates the devaluation to February 1973 but does not restate
    // the rate there, so this row cites the supplement.
    currency: "BSD",
    lcu: 1,
    usd: 1,
    parityAsPublished: "B$1 = US$1",
    effectiveFrom: "1974-01-01",
    effectiveFromAsPublished: "1973",
    authority: "Central Bank of The Bahamas",
    sourceTitle: "40th Anniversary Newspaper Supplement, 10 June 2014",
    sourceUrl: "https://cdn.centralbankbahamas.com/tenantcbob_prod/assets/documents/2019-06-20-05-41-37-CBOBs-40th-Anniversary-Newspaper-Supplement-3-1776210645-o8XX3l.pdf",
    sourceRead: "2026-11-27"
  },
  {
    // Read 2026-11-27, rendered, printed page 46 under Currency Operations:
    // "at the rate of one Cayman Islands dollar per 1.20 U.S. dollars". The
    // report gives no start date, so effectiveFrom is the first day of the
    // period it covers (1 January 2003 to 30 June 2004). Earlier periods stay
    // on the World Bank rail. CIMA's annual reports for 1997 to 2002, read the
    // same day, describe currency issued against the US dollar and give no
    // rate. The reports for 2004-05, 2005-06, 2006-07 and 2011-12 state the
    // same rate. Read 2026-11-27, the Monetary Authority Law (2020 Revision),
    // section 22, leaves the value of the Cayman dollar to an Order of the
    // Cabinet, and section 53 keeps the Cayman Islands Currency Order, 1974 in
    // force. The text of that Order was not found on legislation.gov.ky or
    // cima.ky, and CIMA's live currency page gives no rate or start date. A
    // 2014 web.archive.org copy of CIMA's former currency page dates the
    // Currency Law of 1974 to 1 April 1974 but not the parity itself, and it is
    // an archive copy, not a page on CIMA's live site, so this row does not
    // cite it.
    currency: "KYD",
    lcu: 1,
    usd: 1.2,
    parityAsPublished: "one Cayman Islands dollar per 1.20 U.S. dollars",
    effectiveFrom: "2003-01-01",
    effectiveFromAsPublished: null,
    authority: "Cayman Islands Monetary Authority",
    sourceTitle: "18-Month Report, January 1, 2003 to June 30, 2004",
    sourceUrl: "https://www.cima.ky/upimages/publicationdoc/AnnualReport-18M_1499165425.pdf",
    sourceRead: "2026-11-27"
  },
  {
    // Read 2026-11-22. A paper by the Governor, published on SAMA's site:
    // "Riyal has remained fixed to the American Dollar, which is the
    // intervention currency, at Rls 3.75 per U.S. Dollar, since 1986." The
    // source names the year only. SAMA's statement of 4 May 2020 ("the official
    // rate of 3.75 riyals to the dollar", news-557) confirms the same rate
    // later but gives no start, so this row cites the paper.
    currency: "SAR",
    lcu: 3.75,
    usd: 1,
    parityAsPublished: "Rls 3.75 per U.S. Dollar",
    effectiveFrom: "1987-01-01",
    effectiveFromAsPublished: "1986",
    authority: "Saudi Central Bank",
    sourceTitle: "Monetary and Banking Developments in the Kingdom of Saudi Arabia, a paper by the Governor for the Symposium on the Saudi Economy, September 2003",
    sourceUrl: "https://www.sama.gov.sa/en-US/MediaCenter/News/Pages/News20031004.aspx",
    sourceRead: "2026-11-22"
  },
  {
    // Read 2026-11-22. "a fixed parity between the Qatari riyal (QR) and the
    // United States dollar (USD) at QR 3.64 per USD", "officially authorized by
    // Amiri Decree No. 34 of 2001 issued in July". The page's table reads "From
    // July 2001 till date". The source names the month only.
    currency: "QAR",
    lcu: 3.64,
    usd: 1,
    parityAsPublished: "QR 3.64 per USD",
    effectiveFrom: "2001-08-01",
    effectiveFromAsPublished: "July 2001",
    authority: "Qatar Central Bank",
    sourceTitle: "Monetary Policy Tools",
    sourceUrl: "https://www.qcb.gov.qa/en/Pages/MonetaryPolicyTools.aspx",
    sourceRead: "2026-11-22"
  },
  {
    // Read 2026-11-22. "Since the last change in parity in 1986, the fixed peg
    // has remained unchanged at USD 2.6008 per RO." The source names the year
    // only. The parity is printed in US dollars per rial and is kept that way.
    currency: "OMR",
    lcu: 1,
    usd: 2.6008,
    parityAsPublished: "USD 2.6008 per RO",
    effectiveFrom: "1987-01-01",
    effectiveFromAsPublished: "1986",
    authority: "Central Bank of Oman",
    sourceTitle: "The Fixed Peg of the RO to the US Dollar",
    sourceUrl: "https://cbo.gov.om/Pages/FixedPeg.aspx",
    sourceRead: "2026-11-22"
  }
];
var BY_CODE = new Map(USD_PEGS.map((p) => [p.currency, p]));
function usdPeg(currency) {
  return BY_CODE.get(currency);
}
function pegSinceText(p) {
  return p.effectiveFromAsPublished ? `in force since ${p.effectiveFromAsPublished}` : `confirmed by the cited source only from ${p.effectiveFrom}. The source gives no start date, so the peg itself may be older, and earlier dates use the World Bank rate`;
}
function pegDecision(currency, date, todayUtc) {
  const peg = usdPeg(currency);
  if (!peg) return void 0;
  if (!date) return { peg, applies: true };
  const yearOnly = date.length === 4;
  const future = yearOnly ? date >= todayUtc.slice(0, 4) : date > todayUtc;
  if (future) {
    const when = yearOnly && date === todayUtc.slice(0, 4) ? `${date} is the current year and not yet complete (today is ${todayUtc})` : `${date} is after today's date, ${todayUtc}`;
    return {
      peg,
      applies: false,
      why: "future",
      reason: `${currency} is fixed to the US dollar at ${peg.parityAsPublished} by the ${peg.authority}, but ${when}. The source shows the peg in force only up to the day it was read, so the peg is not applied to a period that has not yet ended. Tried the World Bank annual-average official rate for this leg instead.`
    };
  }
  const inForce = yearOnly ? `${date}-01-01` >= peg.effectiveFrom : date >= peg.effectiveFrom;
  if (inForce) return { peg, applies: true };
  return {
    peg,
    applies: false,
    why: "before",
    reason: `${currency} is fixed to the US dollar at ${peg.parityAsPublished} by the ${peg.authority}, ${pegSinceText(peg)}. So the peg is not applied to ${yearOnly ? `the whole of ${date}` : date}. Used the World Bank annual-average official rate for this leg instead.`
  };
}

// ../server/src/core/fx.ts
var CURRENCY_COUNTRY = {
  BBD: "BRB",
  XCD: "LCA",
  JMD: "JAM",
  TTD: "TTO",
  BSD: "BHS",
  GYD: "GUY",
  BZD: "BLZ",
  HTG: "HTI",
  DOP: "DOM",
  CUP: "CUB",
  AWG: "ABW",
  ANG: "CUW",
  KYD: "CYM",
  BMD: "BMU",
  SRD: "SUR",
  ARS: "ARG",
  CLP: "CHL",
  COP: "COL",
  PEN: "PER",
  UYU: "URY",
  BOB: "BOL",
  PYG: "PRY",
  CRC: "CRI",
  GTQ: "GTM",
  HNL: "HND",
  NIO: "NIC",
  PAB: "PAN",
  VES: "VEN",
  EGP: "EGY",
  NGN: "NGA",
  KES: "KEN",
  GHS: "GHA",
  XOF: "SEN",
  XAF: "CMR",
  MAD: "MAR",
  TND: "TUN",
  DZD: "DZA",
  ETB: "ETH",
  TZS: "TZA",
  UGX: "UGA",
  RWF: "RWA",
  ZMW: "ZMB",
  BWP: "BWA",
  NAD: "NAM",
  MUR: "MUS",
  SCR: "SYC",
  MZN: "MOZ",
  AOA: "AGO",
  CDF: "COD",
  GMD: "GMB",
  SLE: "SLE",
  SLL: "SLE",
  LRD: "LBR",
  LKR: "LKA",
  PKR: "PAK",
  BDT: "BGD",
  NPR: "NPL",
  VND: "VNM",
  KHR: "KHM",
  LAK: "LAO",
  MMK: "MMR",
  MNT: "MNG",
  KZT: "KAZ",
  UZS: "UZB",
  GEL: "GEO",
  AMD: "ARM",
  AZN: "AZE",
  TJS: "TJK",
  TMT: "TKM",
  ALL: "ALB",
  MKD: "MKD",
  RSD: "SRB",
  BAM: "BIH",
  MDL: "MDA",
  UAH: "UKR",
  BYN: "BLR",
  RUB: "RUS",
  SAR: "SAU",
  AED: "ARE",
  QAR: "QAT",
  KWD: "KWT",
  BHD: "BHR",
  OMR: "OMN",
  JOD: "JOR",
  ILS: "ISR",
  IQD: "IRQ",
  IRR: "IRN",
  LBP: "LBN",
  YER: "YEM",
  SYP: "SYR",
  FJD: "FJI",
  PGK: "PNG",
  WST: "WSM",
  TOP: "TON",
  SBD: "SLB",
  VUV: "VUT",
  XPF: "PYF",
  MVR: "MDV",
  BTN: "BTN",
  MOP: "MAC",
  BND: "BRN",
  // ECB-covered majors also get World Bank mappings so annual-average requests
  // (and pre-1999 history) work for them too.
  EUR: "EMU",
  GBP: "GBR",
  JPY: "JPN",
  CHF: "CHE",
  CAD: "CAN",
  AUD: "AUS",
  NZD: "NZL",
  CNY: "CHN",
  INR: "IND",
  BRL: "BRA",
  MXN: "MEX",
  KRW: "KOR",
  SEK: "SWE",
  NOK: "NOR",
  DKK: "DNK",
  PLN: "POL",
  CZK: "CZE",
  HUF: "HUN",
  RON: "ROU",
  BGN: "BGR",
  TRY: "TUR",
  ZAR: "ZAF",
  SGD: "SGP",
  HKD: "HKG",
  THB: "THA",
  MYR: "MYS",
  IDR: "IDN",
  PHP: "PHL",
  ISK: "ISL",
  USD: "USA"
};
var WB_UNIT = {
  SLL: { scale: 1e3, why: "The World Bank gives every year of this series in the new leone (SLE). 1 SLE is 1,000 SLL, so its figure is multiplied by 1,000." },
  SYP: { through: 2025, ownYearsOnly: true, why: "World Bank figures for Syria are in the pound used before 1 January 2026. 100 of those pounds are 1 pound today." },
  TMT: { through: 2008, why: "World Bank figures for Turkmenistan are in the old manat (TMM). The new manat (TMT) replaced it on 1 January 2009, at 5,000 TMM to 1 TMT." },
  VES: { through: 2021, why: "World Bank figures for Venezuela are in older bolivares. Venezuela removed five zeros on 20 August 2018 and six more on 1 October 2021." },
  ZMW: { through: 1971, why: "World Bank figures for Zambia up to 1971 are in the old kwacha (ZMK). 1,000 ZMK are 1 ZMW." },
  LAK: { through: 1979, why: "World Bank figures for Laos up to 1979 are in earlier kips, which the present kip replaced in December 1979." },
  BGN: { from: 2026, why: "World Bank figures for Bulgaria from 2026 are in euros." }
};
function unitRule(currency, year) {
  const r = WB_UNIT[currency];
  return r && year >= (r.from ?? 0) && year <= (r.through ?? 9999) ? r : void 0;
}
var FORMER_ECB = {
  BGN: { first: "2000-07-19", last: "2025-12-31" },
  RUB: { first: "1999-01-04", last: "2022-03-01" }
};
function wasEcb(currency, date) {
  const f = FORMER_ECB[currency];
  if (!f || !date) return false;
  return date.length === 10 ? date >= f.first && date <= f.last : `${date}-01-10` >= f.first && `${date}-12-31` <= f.last;
}
var EURO_CONVERSION = {
  // Read 2026-12-26. Article 1 inserts "= 1,95583 Bulgarian lev" in Regulation
  // (EC) No 2866/98, and Article 2 puts it in force on 1 January 2026. The
  // ECB's Bulgaria page gives the same rate, "BGN 1.95583 = EUR 1".
  BGN: {
    perEuro: 1.95583,
    from: "2026-01-01",
    law: "Council Regulation (EU) 2025/1409",
    sourceUrl: "https://eur-lex.europa.eu/eli/reg/2025/1409/oj/eng",
    sourceRead: "2026-12-26"
  }
};
function euroConversion(currency, date) {
  const e = EURO_CONVERSION[currency];
  return e && (!date || (date.length === 4 ? `${date}-01-01` : date) >= e.from) ? e : void 0;
}
function euroConversionCitation(currency, e) {
  return withExports({
    source: "Council of the European Union",
    dataset: "Fixed euro conversion rate",
    series_id: `euro-conversion/${currency}`,
    series_name: `${currency} fixed conversion rate, ${e.perEuro} per euro`,
    source_url: e.sourceUrl,
    license: "No dataset licence applies: a legal conversion rate is a published fact. Attribute the regulation",
    attribution: `Source: ${e.law}`,
    retrieved_at: e.sourceRead,
    citation_text: `Council of the European Union, ${e.law}: 1 euro = ${e.perEuro} ${currency}, in force since ${e.from}. ${retrievedVia(e.sourceRead)} ${e.sourceUrl}`,
    notices: [`StatCite read this source on ${e.sourceRead} and applies the rate as a fixed constant. It does not re-read the source on each request.`]
  });
}
var euroConversionNote = (currency, e) => `The euro replaced ${currency} on ${e.from}. ${currency} is converted at the fixed rate of ${e.perEuro} per euro (${e.law}).`;
async function wbRates(currency, undated) {
  const iso3 = CURRENCY_COUNTRY[currency];
  if (!iso3) {
    throw new ToolError(
      `Currency '${currency}' is not covered. ECB daily rates cover ~30 majors; StatCite's annual fallback covers ~120 currencies via World Bank official rates. Check the ISO 4217 code, or fetch a specific economy's rate with get_indicator(indicator='official_fx_rate', country=...).`,
      { currency }
    );
  }
  const wb = await fetchWbSeries(iso3, "PA.NUS.FCRF");
  const usable = wb.observations.filter((o) => o.value != null);
  if (usable.length === 0) throw new ToolError(`No official exchange-rate data for ${currency} (${iso3}).`);
  const all = usable.map((o) => [parseInt(o.period, 10), o.value]);
  const served = all.filter(([y]) => {
    const rule = unitRule(currency, y);
    return !rule || rule.scale !== void 0 || rule.ownYearsOnly && !undated;
  });
  if (served.length === 0) {
    const [min, max] = [String(all[0][0]), String(all[all.length - 1][0])];
    const rule = WB_UNIT[currency];
    throw rule.ownYearsOnly ? new ToolError(
      `No current rate for ${currency}. ${rule.why} The figures cover ${min}\u2013${max}. Pass one of those years as 'date' for a rate in the old unit.`,
      { currency, redenominated: true, available_range: [min, max] }
    ) : new ToolError(
      `No usable rate for ${currency}. ${rule.why} StatCite has no source that gives a rate in ${currency}.`,
      { currency, redenominated: true, no_published_data: true }
    );
  }
  return { currency, wb, years: new Map(served) };
}
function wbUsdPerUnit(ctx, { currency, wb, years }, year) {
  const rule = unitRule(currency, year);
  const published = years.get(year);
  if (published === void 0) {
    const known = [...years.keys()];
    const [min, max] = [String(known[0]), String(known[known.length - 1])];
    throw new ToolError(`Official annual rate for ${currency} covers ${min}\u2013${max}; no data for ${year}.${rule ? ` ${rule.why}` : ""}`, {
      currency,
      available_range: [min, max]
    });
  }
  if (!Number.isFinite(published) || published <= 0) {
    throw new ToolError(`No usable rate for ${currency}: the World Bank figure for ${year} is ${published}.`, {
      currency,
      period: String(year)
    });
  }
  return {
    usdPerUnit: 1 / (published * (rule?.scale ?? 1)),
    lcuPerUsd: published,
    ...rule?.scale === void 0 ? {} : { scale: rule.scale },
    ...rule ? { note: rule.why } : {},
    period: String(year),
    citation: worldBankCitation(ctx, {
      indicatorId: wb.indicatorId,
      indicatorName: `${wb.indicatorName}, ${wb.countryName}`,
      iso3: wb.countryIso3,
      apiUrl: wb.apiUrl,
      lastUpdated: wb.lastUpdated
    })
  };
}
async function ecbYear(base, quote, year, inProgress, former) {
  const r = await getEcbAnnualAverage(base, quote, year, inProgress).catch((e) => {
    if (!inProgress && e instanceof UpstreamError && e.status === 404) return void 0;
    throw e;
  });
  if (!r) return void 0;
  const partYear = !inProgress && (r.firstDate > `${year}-01-10` || r.lastDate < `${year}-12-20`);
  return partYear && former ? void 0 : { ...r, partYear };
}
function earlierRateNote(requested, served, todayUtc) {
  return requested === todayUtc ? `Requested ${requested}, which is today. The latest published ECB reference rate is ${served}. The ECB publishes on working days, in the afternoon in Frankfurt.` : `Requested ${requested}; nearest ECB working day is ${served} (weekends/holidays have no reference rate).`;
}
var methodAmount = (n) => n === 0 || Math.abs(n) >= 1 ? n.toFixed(4) : methodFigure(n);
async function fxConvert(ctx, amount, fromRaw, toRaw, date) {
  if (!Number.isFinite(amount)) throw new ToolError("'amount' must be a number.");
  const from = fromRaw.trim().toUpperCase();
  const to = toRaw.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) {
    throw new ToolError("Currencies must be 3-letter ISO codes, e.g. USD, EUR, BBD.", { from: fromRaw, to: toRaw });
  }
  if (date && !/^\d{4}(-\d{2}-\d{2})?$/.test(date)) {
    throw new ToolError("'date' must be YYYY-MM-DD (daily rates) or YYYY (annual-average rates).", { date });
  }
  if (date && date.length === 10) {
    const [y, m, d] = date.split("-").map((x) => parseInt(x, 10));
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() + 1 !== m || dt.getUTCDate() !== d) {
      throw new ToolError(`'date' ${date} is not a real calendar date. Use YYYY-MM-DD or YYYY.`, { date });
    }
  }
  if (from === to) {
    return {
      amount,
      from,
      to,
      converted_amount: amount,
      rate: 1,
      rate_decimal: "1",
      rate_date: date || "n/a",
      method: "identical currencies",
      precision: "daily",
      citations: [],
      notes: []
    };
  }
  const yearOnly = date && date.length === 4 ? parseInt(date, 10) : void 0;
  const dayDate = date && date.length === 10 ? date : void 0;
  const todayUtc = today(ctx);
  const fromPeg = pegDecision(from, date, todayUtc);
  const toPeg = pegDecision(to, date, todayUtc);
  const exactSide = (cur, d) => cur === "USD" || d?.applies === true;
  const thisYear = parseInt(todayUtc.slice(0, 4), 10);
  const isFuture = dayDate ? dayDate > todayUtc : yearOnly !== void 0 && yearOnly > thisYear;
  const futureDateError = () => new ToolError(
    `'${date}' is in the future (today is ${todayUtc}). Exchange rates are published only up to the present day, so there is no rate to convert at. Omit 'date' for the latest rate.` + [fromPeg, toPeg].flatMap((d) => d && !d.applies && d.why === "future" ? [d.peg] : []).map((p) => ` ${p.currency} is fixed to the US dollar at ${p.parityAsPublished} by the ${p.authority}, and StatCite does not apply a peg to a future date.`).join(""),
    { date, today: todayUtc },
    "out_of_range"
  );
  const unlessFuture = (e) => isFuture && isTransientUpstreamError(e) ? futureDateError() : e;
  const fromEuro = euroConversion(from, date);
  const toEuro = euroConversion(to, date);
  const fromScale = fromEuro?.perEuro ?? 1;
  const toScale = toEuro?.perEuro ?? 1;
  const ecbFrom = fromEuro ? "EUR" : from;
  const ecbTo = toEuro ? "EUR" : to;
  const euroCitations = [
    ...fromEuro ? [euroConversionCitation(from, fromEuro)] : [],
    ...toEuro ? [euroConversionCitation(to, toEuro)] : []
  ];
  const euroNotes = [
    ...fromEuro ? [euroConversionNote(from, fromEuro)] : [],
    ...toEuro ? [euroConversionNote(to, toEuro)] : []
  ];
  if (ecbFrom === ecbTo) {
    if (isFuture) throw futureDateError();
    const rate2 = toScale / fromScale;
    return {
      amount,
      from,
      to,
      converted_amount: roundFigure(amount * rate2, 6),
      rate: roundFigure(rate2, 8),
      rate_decimal: bridgeDecimal({ usd: 1, units: 1, scale: fromScale }, { usd: 1, units: 1, scale: toScale }),
      rate_date: date || todayUtc,
      method: `Fixed euro conversion rate: ${amount} ${from} ${fromEuro ? "\xF7" : "\xD7"} ${fromEuro ? fromScale : toScale} = ${methodAmount(amount * rate2)} ${to}`,
      precision: "fixed_peg",
      citations: euroCitations,
      notes: [...euroNotes, "This conversion is exact. No market, reference or averaged rate is involved."]
    };
  }
  const ecbSet = exactSide(from, fromPeg) && exactSide(to, toPeg) ? /* @__PURE__ */ new Set() : new Set(Object.keys(await listEcbCurrencies().catch((e) => {
    throw unlessFuture(e);
  })));
  for (const c of [from, to]) if (euroConversion(c, date) || wasEcb(c, date)) ecbSet.add(c);
  const bothEcb = ecbSet.has(from) && ecbSet.has(to) && !fromPeg?.applies && !toPeg?.applies;
  const needsEcb = bothEcb || [from, to].some((c, i) => c !== "USD" && ecbSet.has(c) && !(i === 0 ? fromPeg : toPeg)?.applies);
  if (isFuture && needsEcb && (dayDate || bothEcb)) throw futureDateError();
  const partial = yearOnly === thisYear;
  const r = bothEcb && yearOnly && yearOnly >= 1999 ? await ecbYear(ecbFrom, ecbTo, yearOnly, partial, wasEcb(from, date) || wasEcb(to, date)) : void 0;
  if (r) {
    const { partYear } = r;
    const rateDecimal2 = averageDecimal(r.values, toScale, fromScale);
    const rate2 = r.average * toScale / fromScale;
    const span = `${r.firstDate} to ${r.lastDate}`;
    return {
      amount,
      from,
      to,
      converted_amount: roundFigure(amount * rate2, 6),
      rate: roundFigure(rate2, 8),
      ...rateDecimal2 === void 0 ? {} : { rate_decimal: rateDecimal2 },
      rate_date: String(yearOnly),
      method: `${partial ? "Year-to-date average" : partYear ? "Part-year average" : "Annual average"} of ECB daily reference rates for ${yearOnly} (${r.days} trading days${partial || partYear ? `, ${span}` : ""}): ${amount} ${from}${fromEuro ? ` \xF7 ${fromScale}` : ""} \xD7 ${methodFigure(r.average)}${toEuro ? ` \xD7 ${toScale}` : ""} = ${methodAmount(amount * rate2)} ${to}`,
      precision: "annual_average",
      citations: [ecbFxCitation(ctx, { base: ecbFrom, quote: ecbTo, rateDate: partial || partYear ? `${yearOnly} (average of ${span})` : `${yearOnly} (annual average)`, apiUrl: r.apiUrl }), ...euroCitations],
      notes: [...partial ? [`${yearOnly} is not complete. This is the average of the ${r.days} trading days from ${r.firstDate} to ${r.lastDate}, and it will change until the year ends. Describe it as a year-to-date average.`] : partYear ? [`For ${yearOnly} the ECB published this pair only from ${r.firstDate} to ${r.lastDate}. This is the average of those ${r.days} trading days, not of the whole year. Describe it as a part-year average.`] : [], ...euroNotes]
    };
  }
  if (bothEcb && !yearOnly) {
    const r2 = await getEcbRates(ecbFrom, [ecbTo], dayDate, todayUtc);
    const published2 = r2.rates[ecbTo];
    if (typeof published2 !== "number" || !Number.isFinite(published2)) throw new ToolError(`ECB rate ${from}\u2192${to} unavailable.`, { from, to });
    const notes2 = [];
    if (dayDate && r2.date !== dayDate) notes2.push(earlierRateNote(dayDate, r2.date, todayUtc));
    const scaled = fromEuro !== void 0 || toEuro !== void 0;
    const rate2 = scaled ? published2 * toScale / fromScale : published2;
    const rateDecimal2 = scaled ? bridgeDecimal({ usd: published2, units: 1, scale: fromScale }, { usd: 1, units: 1, scale: toScale }) : plainDecimal(published2);
    return {
      amount,
      from,
      to,
      converted_amount: roundFigure(amount * rate2, 6),
      rate: scaled ? roundFigure(rate2, 8) : rate2,
      ...rateDecimal2 === void 0 ? {} : { rate_decimal: rateDecimal2 },
      rate_date: r2.date,
      method: `ECB euro reference rates (cross-rate via EUR where needed): ${amount} ${from}${fromEuro ? ` \xF7 ${fromScale}` : ""} \xD7 ${published2}${toEuro ? ` \xD7 ${toScale}` : ""} = ${methodAmount(amount * rate2)} ${to}`,
      precision: "daily",
      citations: [ecbFxCitation(ctx, { base: ecbFrom, quote: ecbTo, rateDate: r2.date, apiUrl: r2.apiUrl }), ...euroCitations],
      notes: [...notes2, ...euroNotes]
    };
  }
  const notes = [];
  const citations = [];
  let rateDate = "";
  const legs = [];
  const kinds = [];
  let annualYear = yearOnly;
  const loaded = /* @__PURE__ */ new Map();
  const ratesFor = async (cur) => {
    const r2 = loaded.get(cur) ?? await wbRates(cur, !date);
    loaded.set(cur, r2);
    return r2;
  };
  const published = [from, to].filter((c, i) => !exactSide(c, i === 0 ? fromPeg : toPeg));
  if (!date && published.some((c) => !ecbSet.has(c))) {
    const sides = [];
    for (const c of published) {
      const years = [...(await ratesFor(c)).years.keys()];
      if (euroConversion(c, String(thisYear - 1))) {
        years.push(...[...(await ratesFor("EUR")).years.keys()].filter((y) => euroConversion(c, String(y))));
      }
      sides.push({ currency: c, years });
    }
    const shared = sides[0].years.filter((y) => sides.every((s) => s.years.includes(y)));
    if (shared.length === 0) {
      const spans = sides.map((s) => `${s.currency} ${s.years[0]}\u2013${s.years[s.years.length - 1]}`);
      throw new ToolError(`No rate for ${from}\u2192${to}: the official annual rates share no year (${spans.join(", ")}), so the two sides cannot be put on one date.`, { from, to, no_published_data: true });
    }
    annualYear = shared[shared.length - 1];
  }
  const wbYear = annualYear ?? parseInt((dayDate ?? todayUtc).slice(0, 4), 10);
  async function usdLeg(cur, decision) {
    if (cur === "USD") {
      legs.push({ currency: "USD", kind: "identity", usd_per_unit: 1, period: null, source: "identity (USD bridge base)" });
      kinds.push("identity");
      return { usd: 1, units: 1, text: "1", figures: { usd: 1, units: 1 } };
    }
    if (decision?.applies) {
      const p = decision.peg;
      citations.push(usdPegCitation(p));
      legs.push({
        currency: cur,
        kind: "peg",
        usd_per_unit: p.usd / p.lcu,
        period: p.effectiveFrom,
        source: `Legal fixed peg, ${p.parityAsPublished} (${p.authority})`,
        peg: { parity: p.parityAsPublished, effective_from: p.effectiveFrom, authority: p.authority, source_url: p.sourceUrl }
      });
      kinds.push("peg");
      notes.push(
        `${cur} is converted at its legal fixed parity against the US dollar, ${p.parityAsPublished}, published by the ${p.authority} and ${pegSinceText(p)}. This leg is exact.`
      );
      return { usd: p.usd, units: p.lcu, text: `${p.usd}/${p.lcu}`, figures: { usd: p.usd, units: p.lcu } };
    }
    if (decision && !decision.applies) notes.push(decision.reason);
    const euro = euroConversion(cur, annualYear === void 0 ? date : String(annualYear));
    const source = euro ? "EUR" : cur;
    const scale = euro?.perEuro ?? 1;
    const viaEuro = euro ? `, over the fixed rate of ${scale} ${cur} per euro` : "";
    if (euro) {
      citations.push(euroConversionCitation(cur, euro));
      notes.push(euroConversionNote(cur, euro));
    }
    if (ecbSet.has(cur) && annualYear === void 0) {
      const r2 = await getEcbRates(source, ["USD"], dayDate, todayUtc);
      const usdRate = r2.rates?.USD;
      if (typeof usdRate !== "number" || !Number.isFinite(usdRate)) {
        throw new ToolError(`ECB rate ${source}\u2192USD unavailable${r2.date ? ` for ${r2.date}` : ""}, so the USD bridge cannot be built.`, r2.date ? { currency: cur, date: r2.date } : { currency: cur });
      }
      citations.push(ecbFxCitation(ctx, { base: source, quote: "USD", rateDate: r2.date, apiUrl: r2.apiUrl }));
      rateDate = rateDate || r2.date;
      if (dayDate && r2.date !== dayDate) notes.push(earlierRateNote(dayDate, r2.date, todayUtc));
      legs.push({ currency: cur, kind: "ecb", usd_per_unit: usdRate / scale, period: r2.date, source: `ECB daily reference rate${viaEuro}` });
      kinds.push("ecb");
      return { usd: usdRate, units: scale, text: methodFigure(usdRate / scale), figures: { usd: usdRate, units: 1, scale } };
    }
    let wb;
    try {
      wb = wbUsdPerUnit(ctx, await ratesFor(source), wbYear);
    } catch (e) {
      if (decision && !decision.applies && decision.why === "future" && e instanceof ToolError) {
        const wrapped = new ToolError(
          `${decision.reason} ${e.message}`,
          { ...e.details, peg_not_applied: { currency: cur, parity: decision.peg.parityAsPublished, authority: decision.peg.authority, why: "future" } },
          e.code
        );
        wrapped.cause = e;
        throw wrapped;
      }
      if (euro && e instanceof ToolError) {
        const wrapped = new ToolError(`${euroConversionNote(cur, euro)} ${e.message}`, { ...e.details, currency: cur }, e.code);
        wrapped.cause = e;
        throw wrapped;
      }
      throw unlessFuture(e);
    }
    if (wb.citation) citations.push(wb.citation);
    if (dayDate) {
      notes.push(
        `Requested ${dayDate}; daily precision is unavailable for ${cur}. Used the ${wb.period} annual-average official rate (World Bank PA.NUS.FCRF).`
      );
    }
    if (wb.note) notes.push(wb.note);
    rateDate = rateDate || wb.period;
    legs.push({ currency: cur, kind: "wb", usd_per_unit: wb.usdPerUnit / scale, period: wb.period, source: `World Bank PA.NUS.FCRF annual average${wb.scale ? `, multiplied by ${wb.scale}` : ""}${viaEuro}` });
    kinds.push("wb");
    return { usd: wb.usdPerUnit, units: scale, text: methodFigure(wb.usdPerUnit / scale), figures: { usd: 1, units: wb.lcuPerUsd, scale: wb.scale ?? scale } };
  }
  const f = await usdLeg(from, fromPeg);
  const t = await usdLeg(to, toPeg);
  const fromUsd = f.usd / f.units;
  const toUsd = t.usd / t.units;
  const rate = f.usd * t.units / (f.units * t.usd);
  if (!Number.isFinite(rate) || rate < 0) {
    throw new ToolError(`No usable rate for ${from}\u2192${to}: a source reported a zero or negative figure for one leg.`, { from, to });
  }
  const rateDecimal = bridgeDecimal(f.figures, t.figures);
  const hasEcb = kinds.includes("ecb");
  const hasWb = kinds.includes("wb");
  const hasPeg = kinds.includes("peg");
  const precision = hasEcb && (hasWb || hasPeg) ? "mixed" : hasWb ? "annual_average" : hasEcb ? "daily" : "fixed_peg";
  if (hasWb && yearOnly) {
    notes.push(
      `Annual-average official exchange rates for ${yearOnly} (World Bank PA.NUS.FCRF); daily precision is not available on this path.`
    );
  } else if (hasWb && !dayDate) {
    notes.push(
      `One or both currencies are outside the ECB daily set and have no legal US dollar peg on record here, so the conversion bridges through USD using the latest annual-average official rate(s) from the World Bank, for ${wbYear}.${published.length > 1 ? ` Both sides are ${wbYear} figures, the latest year they share.` : ""}`
    );
    if (`${wbYear}-07-01` < `${thisYear - 2}${todayUtc.slice(4)}`) {
      notes.push(`That rate is more than two years old. Treat the result as a ${wbYear} rate, not a current one.`);
    }
  }
  if (precision === "mixed") {
    notes.push(
      hasWb ? "Mixed precision: one leg is a daily ECB rate, the other an annual average, treat the result as approximate." : "Mixed precision: one leg is a daily ECB reference rate and the other a legal fixed peg. The peg leg is exact, so the result is as precise as the ECB reference rate for that day."
    );
  }
  if (precision === "fixed_peg") {
    notes.push(
      "This conversion uses the legal peg(s) and is exact. No market, reference or averaged rate is involved."
    );
  }
  const dated = legs.filter((l) => typeof l.period === "string" && !l.peg);
  if (new Set(dated.map((l) => l.period.slice(0, 4))).size > 1) {
    const stalest = dated.reduce((a, b) => a.period <= b.period ? a : b);
    rateDate = stalest.period;
    notes.push(
      `Leg periods differ: ${dated.map((l) => `${l.currency} ${l.period}`).join(", ")}. A cross rate is only as current as its stalest leg, so rate_date is ${stalest.period}.`
    );
  }
  return {
    amount,
    from,
    to,
    converted_amount: roundFigure(amount * rate, 6),
    rate: roundFigure(rate, 8),
    ...rateDecimal === void 0 ? {} : { rate_decimal: rateDecimal },
    // With no ECB or World Bank leg there is no publication date. A requested
    // date dates the result, and with none the pegs are in force as of today.
    rate_date: rateDate || (yearOnly ? String(yearOnly) : dayDate ?? todayUtc),
    method: hasPeg ? `USD bridge: 1 ${from} = ${f.text} USD${fromPeg?.applies ? ` (legal peg, ${fromPeg.peg.parityAsPublished})` : ""}; 1 ${to} = ${t.text} USD${toPeg?.applies ? ` (legal peg, ${toPeg.peg.parityAsPublished})` : ""}; rate = (${f.text}) / (${t.text}) = ${methodFigure(roundFigure(rate, 8))}` : `USD bridge: 1 ${from} = ${methodFigure(fromUsd)} USD; 1 ${to} = ${methodFigure(toUsd)} USD; rate = ${methodFigure(fromUsd)}/${methodFigure(toUsd)} = ${methodFigure(roundFigure(rate, 8))}`,
    precision,
    citations,
    notes,
    legs
  };
}

// ../server/src/core/verify.ts
function parseAsOfDate(input) {
  const s = input.trim();
  const reject = () => {
    throw new ToolError(
      `'as_of' should be a real calendar date like '2019-04', '2019-04-15', or a bare year '2019', got '${input}'.`,
      { as_of: input }
    );
  };
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) {
    const [y, mo, d] = [+m[1], +m[2], +m[3]];
    const date = new Date(Date.UTC(y, mo - 1, d));
    if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) reject();
    return date;
  }
  m = /^(\d{4})-(\d{2})$/.exec(s);
  if (m) {
    const [y, mo] = [+m[1], +m[2]];
    if (mo < 1 || mo > 12) reject();
    return new Date(Date.UTC(y, mo - 1, 1));
  }
  m = /^(\d{4})$/.exec(s);
  if (m) return new Date(Date.UTC(+m[1], 11, 31));
  return reject();
}
var WEO_FIRST_YEAR = 1980;
function isPercentKind(indicatorKey) {
  const def = getIndicatorDef(indicatorKey);
  return def ? def.kind === "percent" : false;
}
function isPercentSeries(s) {
  const cbb = /^caribstat\/CBB\/([^/]+)\/[^#]*#?(.*)$/i.exec(s.series_id);
  if (cbb && s.unit) return /%|percent/i.test(s.unit);
  if (cbb?.[1] === "interest-rates") return true;
  if (cbb?.[1] === "inflation-and-retail-price-index" && /inflation|point to point|moving average/i.test(cbb[2])) return true;
  return /%|percent|pcent/i.test([s.unit, s.series_id, s.name].filter(Boolean).join(" "));
}
async function verifyStat(ctx, p, on = {}) {
  const seen = { ...on };
  const r = await verifyStatCore(ctx, p, seen);
  if (!seen.stored) return r;
  return {
    ...r,
    explanation: `${r.explanation} The source did not answer this request, so this rests on the copy StatCite read on ${r.citation.retrieved_at}.`,
    stored_copy: true
  };
}
async function verifyStatCore(ctx, p, seen) {
  if (!Number.isFinite(p.claimed_value)) throw new ToolError("'claimed_value' must be a number.");
  for (const name of ["tolerance_abs", "tolerance_pct"]) {
    if (p[name] != null && !(p[name] >= 0)) throw new ToolError(`'${name}' must be 0 or more.`, { [name]: p[name] }, "invalid_parameter");
  }
  const period = normalizePeriod(p.period);
  if (!/^\d{4}(-Q[1-4]|-(0[1-9]|1[0-2]))?$/.test(period)) {
    throw new ToolError("'period' should be a year like '2024' (or a period label matching the series, e.g. '2024-05' or '2024-Q1').", {
      period: p.period
    });
  }
  const year = parseInt(period.slice(0, 4), 10);
  const isRegistry = Boolean(getIndicatorDef(p.indicator));
  if (isRegistry && !p.country) {
    throw new ToolError(`Indicator '${p.indicator}' needs a 'country' (ISO3 code or name) to verify against.`);
  }
  if (p.as_of && !isRegistry) {
    throw new ToolError(
      `'as_of' only applies to registry indicator keys (see search_indicators). For an explicit series id, address the dated edition directly, e.g. 'dbnomics/IMF/WEO:2019-04/${p.country ?? "USA"}.NGDP_RPCH.pcent_change'.`,
      { indicator: p.indicator }
    );
  }
  let asOfResolved;
  const monthsOnly = Boolean(getIndicatorDef(p.indicator)?.sdmx);
  const needs = (o) => findPeriod(o, period, year) !== void 0 || period.length === 4 && o.some((x) => x.period.length > 4 && (monthsOnly || x.period.startsWith(period)) && x.value != null);
  const resolveSeries = async () => p.as_of ? await (async () => {
    const asOfDate = parseAsOfDate(p.as_of);
    const { result: r, edition, sourceInfo } = await getIndicatorAsOf(ctx, p.indicator, p.country ?? "", asOfDate, {
      strictSource: p.strict_source,
      needs
    });
    asOfResolved = {
      requested: p.as_of,
      resolved_vintage: edition,
      resolution: "conservative_month_calendar",
      verification_scope: sourceInfo.verification_scope,
      normal_primary_source: sourceInfo.normal_primary_source,
      source_changed_for_as_of: sourceInfo.source_changed_for_as_of
    };
    return r;
  })() : isRegistry ? await getIndicator(ctx, p.indicator, p.country ?? "", { strictSource: p.strict_source, needs, period }) : await getSeries(ctx, p.indicator, { country: p.country, strictSource: p.strict_source, needs });
  let result;
  try {
    result = await resolveSeries();
  } catch (e) {
    const details = e instanceof ToolError ? e.details : void 0;
    const related = Array.isArray(details?.related_series) ? details.related_series : [];
    if (p.as_of || !(e instanceof ToolError) || details?.no_published_data !== true || related.length === 0) throw e;
    return await verifyAgainstRelated(ctx, p, e, related, details, period, year);
  }
  let sourceSentence = "";
  let sourceUnavailable = false;
  if (isRegistry && !p.as_of && !p.strict_source && period.length === 4 && year >= WEO_FIRST_YEAR && result.series_id.startsWith("worldbank/") && !needs(result.observations)) {
    const def = getIndicatorDef(p.indicator);
    if (def.datamapper && wbIsPrimarySource(def)) {
      try {
        const imf = await indicatorFromDataMapper(ctx, def, requireCountry(p.country), {});
        if (needs(imf.observations)) {
          imf.fallback_used = true;
          imf.fallback_reason = "definitive";
          imf.notes.push(
            `World Bank WDI does not have this indicator/country/period, so it is served from IMF DataMapper API instead. (${result.series_id} has no figure for ${period}.) The two sources can differ for the same year.`
          );
          result = imf;
          sourceSentence = ` The World Bank has no figure for ${period}, so this is judged against the IMF's.`;
        } else {
          sourceSentence = ` The IMF's ${imf.series_id} has none either.`;
        }
      } catch (e) {
        sourceUnavailable = !(e instanceof ToolError);
        sourceSentence = !sourceUnavailable ? ` The IMF's imf/${def.datamapper[0]} has none either.` : " The IMF publishes this indicator too but did not answer this request, so it may hold a figure. Retry shortly.";
      }
    }
  }
  seen.stored = result.stored_copy;
  seen.answered?.();
  const obs = result.observations;
  const matched = findPeriod(obs, period, year);
  const diagnostics = [];
  const notes = [...result.notes];
  notes.push(
    asOfResolved && result.series_id.startsWith("imf/") ? `Historical-vintage verification: the official value reflects the IMF WEO ${asOfResolved.resolved_vintage} edition, which is the one the IMF serves today. It may differ from earlier vintages, and later editions may revise it.` : asOfResolved ? `Historical-vintage verification: the official value reflects the IMF WEO ${asOfResolved.resolved_vintage} edition, which may differ from both earlier vintages and the source's currently published figure.` : result.stored_copy ? "Macro data is revised: the official value is the figure the source published when the stored copy was read, and it may differ from the current figure and from what was published at the time of the claim." : "Macro data is revised: the official value reflects the source's current published figure, which may differ from what was published at the time of the claim."
  );
  const percentKind = isRegistry ? isPercentKind(p.indicator) : isPercentSeries(result);
  const imfHeuristicSeries = /^imf\//.test(result.series_id) || /^imf-sdmx\/WEO_/.test(result.series_id) || /^dbnomics\/IMF\/(WEO|FM):/i.test(result.series_id);
  const statusMethod = imfHeuristicSeries ? "horizon_heuristic" : "as_published";
  if (!matched) {
    const near = obs.filter((o) => Math.abs(parseInt(o.period.slice(0, 4), 10) - year) <= 2 && o.value != null).slice(-6);
    const range = obs.length ? `${obs[0].period}\u2013${obs[obs.length - 1].period}` : "none";
    const extent = monthsOnly && obs.length > 0 && obs.length <= SDMX_RECENT ? `The latest value is for ${obs[obs.length - 1].period}.` : `Available range: ${range}.`;
    const freqHint = obs.some((o) => o.period.length > 4) && period.length === 4 ? ` This series is higher-frequency, specify the period as ${obs.some((o) => /Q/i.test(o.period)) ? "YYYY-Qn" : "YYYY-MM"}.` : "";
    return {
      verdict: "cannot_verify",
      claimed_value: p.claimed_value,
      official_value: null,
      is_projection: false,
      observation_status: "unknown",
      status_method: statusMethod,
      period,
      difference: null,
      relative_difference_pct: null,
      explanation: `No official observation for ${period} in ${result.series_id}${result.country ? ` (${result.country.name})` : ""}. ${extent}` + (near.length ? ` Nearby values: ${near.map((o) => `${o.period}: ${fmt(o.value)}`).join(", ")}.` : "") + sourceSentence + freqHint,
      diagnostics,
      series: { id: result.series_id, name: result.name, unit: result.unit ?? void 0 },
      country: result.country,
      citation: result.citation,
      notes,
      ...result.fallback_used ? { fallback_used: true } : {},
      ...sourceUnavailable ? { source_unavailable: true } : {},
      ...asOfResolved ? { as_of: asOfResolved } : {}
    };
  }
  const official = matched.value;
  const bankFuture = isBankFutureNote(matched.note);
  const isProjection = bankFuture || /WEO|Fiscal Monitor/i.test(matched.note ?? "") && /estimate|projection/i.test(matched.note ?? "");
  const registryDef = isRegistry ? getIndicatorDef(p.indicator) : void 0;
  const observationStatus = bankFuture ? "projection" : imfHeuristicSeries ? isProjection ? "projection" : "estimate_or_actual" : registryDef?.modeled ? "modeled_estimate" : isRegistry || result.series_id.startsWith("worldbank/") ? "actual" : "unknown";
  const diff = p.claimed_value - official;
  const relPct = official !== 0 ? diff / Math.abs(official) * 100 : null;
  const { verdict, why } = judge(p.claimed_value, official, percentKind, p);
  const ratio = official !== 0 ? p.claimed_value / official : null;
  diagnostics.push(...scaleDiagnostics(p.claimed_value, official));
  if (!percentKind && verdict === "mismatch" && ratio != null && ratio > 0 && (decimalsOf(p.claimed_value) ?? 0) >= 1 && roundsTo(official, p.claimed_value)) {
    diagnostics.push("The official figure rounds to this at the precision given. Quote more decimals.");
  }
  if (ratio != null && ratio < 0 && (within(-ratio, 1, 0.02) || within(-ratio, 1, 0.05) && roundsTo(official, p.claimed_value))) {
    diagnostics.push(
      "The claimed value is approximately the official figure with the opposite sign, possibly a sign-convention mix-up (e.g. a fiscal deficit quoted as positive where the source reports net lending as negative)."
    );
  }
  for (const offset of verdict === "match" ? [] : [-2, -1, 1, 2]) {
    const v = obs.find((o) => o.period === String(year + offset))?.value;
    if (v != null && Math.abs(p.claimed_value - v) < Math.abs(p.claimed_value - official) && judge(p.claimed_value, v, percentKind, p).verdict === "match") {
      diagnostics.push(`The claimed value matches the ${year + offset} figure (${fmt(v)}), the year may be misattributed.`);
    }
  }
  if (isRegistry && result.fallback_used === true && result.fallback_reason !== "definitive") {
    const vintageFlavor = Boolean(registryDef?.datamapper) && result.series_id.startsWith("dbnomics/") ? " IMF vintage revisions (e.g. GDP rebasing) can move WEO/Fiscal Monitor series by more than a percentage point for the same historical year." : " Substitute sources can use different statistical definitions and report materially different values for the same nominal indicator.";
    const projFlag = isProjection ? " (an IMF estimate/projection-period value)" : "";
    return {
      verdict: "cannot_verify",
      claimed_value: p.claimed_value,
      official_value: official,
      is_projection: isProjection,
      observation_status: observationStatus,
      status_method: statusMethod,
      period,
      difference: null,
      relative_difference_pct: null,
      explanation: `This indicator's primary source was transiently unavailable; the fallback (${result.citation.source}, ${result.series_id}) shows ${fmt(official)}${result.unit ? ` ${result.unit}` : ""}${projFlag} for ${period}. Indicative only, not a verification.${vintageFlavor} Retry when the primary source has recovered, or pass strict_source=true to fail hard instead.`,
      diagnostics,
      series: { id: result.series_id, name: result.name, unit: result.unit ?? void 0 },
      country: result.country,
      citation: result.citation,
      notes,
      fallback_used: true,
      ...asOfResolved ? { as_of: asOfResolved } : {}
    };
  }
  let revisionCheck;
  if (verdict === "mismatch" && isRegistry && !p.as_of && !p.strict_source) {
    const def = getIndicatorDef(p.indicator);
    if (def?.dbnomics && p.country && year >= WEO_FIRST_YEAR && !requireCountry(p.country).aggregate) {
      const nowDate = ctx.now ? ctx.now() : /* @__PURE__ */ new Date();
      const served = servedWeoEdition(result);
      const prevEdition = previousWeoEdition(served ?? expectedWeoEdition(nowDate));
      const nextLabel = nextExpectedWeoEditionLabel(nowDate, served);
      try {
        if (result.stored_copy) throw new UpstreamError("Not looked up, because the official figure is a stored copy", "");
        const prev = await previousEditionObservations(ctx, def, requireCountry(p.country), prevEdition, {
          start: String(year - 1),
          end: String(year + 1)
        });
        const prevObs = prev.find((o) => o.period === period && o.value != null);
        const prevValue = prevObs ? prevObs.value : null;
        const servedFromWeo = imfHeuristicSeries && !/^dbnomics\/IMF\/FM:/i.test(result.series_id) && !(result.series_id.startsWith("imf/") && def.datamapper?.[1] === "FM");
        const matches = prevValue != null && judge(p.claimed_value, prevValue, percentKind, p).verdict === "match";
        revisionCheck = {
          status: "checked",
          previous_edition: `WEO ${prevEdition}`,
          previous_value: prevValue,
          matches_previous_vintage: matches,
          next_edition_expected: nextLabel,
          note: matches && !servedFromWeo ? `The claimed value matches the previous IMF vintage (WEO ${prevEdition}: ${prevValue}). The official figure comes from a different dataset (${result.series_id}), so the gap may be a difference between the two datasets or a later revision. Cite the official value and name its source.` : matches ? `The claimed value matches the previous IMF vintage (WEO ${prevEdition}: ${prevValue}). The figure was likely accurate when written and has since been revised. Treat this as a revision event, not necessarily an author error. Cite the current official value going forward.` : `The claim does not match the previous IMF vintage either (WEO ${prevEdition}: ${prevValue ?? "no value for this period"}).`
        };
        if (matches) diagnostics.push(revisionCheck.note);
      } catch (e) {
        const transient = e instanceof ToolError ? e.code === "upstream_unavailable" : isTransientUpstreamError(e);
        if (transient && !result.stored_copy && !result.fallback_used) seen.unchecked?.();
        revisionCheck = {
          status: "unavailable",
          previous_edition: `WEO ${prevEdition}`,
          next_edition_expected: nextLabel,
          note: result.stored_copy ? "The official figure here is a stored copy, so StatCite did not look up the previous WEO edition. No revision judgment is offered." : transient ? "The previous WEO edition could not be retrieved right now, so no revision judgment is offered." : "StatCite found no figure for this series in the previous WEO edition, so no revision judgment is offered."
        };
      }
    }
  }
  const unitText = result.unit ? ` ${result.unit}` : "";
  const projKind = /Fiscal Monitor/i.test(matched.note ?? "") ? "IMF Fiscal Monitor" : "IMF WEO";
  const officialLabel = bankFuture ? "official (a period the ECCB shades as future data)" : isProjection ? `official (${projKind} projection)` : "official";
  const explanation = verdict === "match" ? `Claimed ${fmt(p.claimed_value)} vs ${officialLabel} ${fmt(official)}${unitText} for ${period}, consistent (${why}).` : verdict === "close" ? `Claimed ${fmt(p.claimed_value)} vs ${officialLabel} ${fmt(official)}${unitText} for ${period}. In the right neighborhood but not exact (${why}). Cite the official value.` : `Claimed ${fmt(p.claimed_value)} vs ${officialLabel} ${fmt(official)}${unitText} for ${period}, materially different (${why}).` + (diagnostics.length ? " See diagnostics for likely causes." : "");
  const fiscalYear = imfFiscalYearOf(result.series_id, result.country?.iso3, matched.period);
  const yearSentence = fiscalYear ? ` The IMF's ${matched.period} here is fiscal year ${fiscalYear}.` : "";
  return {
    verdict,
    claimed_value: p.claimed_value,
    official_value: official,
    is_projection: isProjection,
    observation_status: observationStatus,
    status_method: statusMethod,
    period,
    difference: Number(diff.toFixed(6)),
    relative_difference_pct: relPct == null ? null : Number(relPct.toFixed(3)),
    explanation: explanation + yearSentence + sourceSentence,
    diagnostics,
    series: { id: result.series_id, name: result.name, unit: result.unit ?? void 0 },
    country: result.country,
    citation: result.citation,
    notes,
    ...revisionCheck ? { revision_check: revisionCheck } : {},
    ...result.fallback_used ? { fallback_used: true } : {},
    ...asOfResolved ? { as_of: asOfResolved } : {}
  };
}
function decimalsOf(x) {
  const s = String(Math.abs(x));
  if (/e/i.test(s)) return null;
  const dot = s.indexOf(".");
  return dot < 0 ? 0 : s.length - dot - 1;
}
function roundsTo(v, claimed) {
  const d = decimalsOf(claimed);
  if (d == null || d > 12) return false;
  const m = 10 ** d;
  const r = Math.round((Math.abs(v) + 1e-12) * m) / m;
  return Math.abs(r - Math.abs(claimed)) <= Math.abs(claimed) * 1e-9;
}
function sigDigitsOf(x) {
  const s = String(Math.abs(x)).replace(/e.*$/i, "").replace(".", "").replace(/^0+/, "");
  return s.length;
}
function scaleDiagnostics(claimed, official) {
  const out = [];
  if (official === 0) return out;
  const ratio = claimed / official;
  if (!(ratio > 0)) return out;
  const rescaled = (v) => sigDigitsOf(claimed) >= 2 && roundsTo(v, claimed);
  for (const [factor, label] of [
    [100, "a percent-vs-decimal mix-up (e.g. 0.05 vs 5%)"],
    [1e3, "a thousands scaling difference"],
    [1e6, "a millions scaling difference"],
    [1e9, "a billions scaling difference"],
    [1e12, "a trillions scaling difference"]
  ]) {
    const tol = factor >= 1e6 ? 0.1 : 0.02;
    const larger = within(ratio, factor, tol) || rescaled(official * factor);
    const smaller = within(ratio, 1 / factor, tol) || rescaled(official / factor);
    if (larger || smaller) {
      out.push(`The claimed value is ~${formatNumber(factor, 0)}\xD7 ${larger ? "larger" : "smaller"} than the official figure, possibly ${label}.`);
    }
  }
  return out;
}
function within(x, target, tolFrac) {
  return Math.abs(x - target) / target <= tolFrac;
}
function normalizePeriod(input) {
  const s = input.trim();
  const q = s.match(/^(\d{4})[\s-]?Q([1-4])$/i);
  if (q) return `${q[1]}-Q${q[2]}`;
  const m = s.match(/^(\d{4})(0[1-9]|1[0-2])$/);
  if (m) return `${m[1]}-${m[2]}`;
  const month = s.match(/^(\d{4})[\s-]?M(\d{1,2})$/i);
  if (month) return `${month[1]}-${month[2].padStart(2, "0")}`;
  const short = s.match(/^(\d{4})-([1-9])$/);
  if (short) return `${short[1]}-0${short[2]}`;
  return s;
}
async function verifyAgainstRelated(ctx, p, absence, related, details, period, year) {
  const settled = await Promise.allSettled(related.map((r) => getSeries(ctx, r.id)));
  const resolved = settled.map((s, i) => s.status === "fulfilled" ? { spec: related[i], series: s.value } : void 0).filter((x) => !!x);
  if (resolved.length === 0) throw absence;
  const definition = typeof details?.definition_note === "string" ? details.definition_note : void 0;
  const diagnostics = [];
  for (const { spec, series } of resolved) {
    const hit = series.observations.find((o) => o.period === period || o.period === String(year));
    if (hit?.value == null) continue;
    const verdict = judge(p.claimed_value, hit.value, true, p).verdict;
    const relation = verdict === "match" ? "is the same figure to rounding" : verdict === "close" ? "is close to it" : "differs from it";
    diagnostics.push(
      `${spec.label} for ${hit.period} is ${hit.value}${series.unit ? ` ${series.unit}` : ""}, which ${relation}. Different measure, shown for orientation only.`
    );
  }
  const first = resolved[0].series;
  const strict = details?.strict_source === true;
  const country = typeof details?.country === "string" ? details.country : p.country;
  return {
    verdict: "cannot_verify",
    claimed_value: p.claimed_value,
    official_value: null,
    is_projection: false,
    observation_status: "unknown",
    status_method: "as_published",
    period,
    difference: null,
    relative_difference_pct: null,
    explanation: `This is not a verification of ${p.indicator} for ${first.country?.name ?? country ?? "this economy"}. ${strict ? "Its primary source does not publish that series for this economy, and strict_source kept StatCite from asking another." : "No source StatCite uses publishes that series for this economy."}` + (definition ? ` ${definition}` : "") + " The related central bank figures below are a different measure, shown for orientation only.",
    diagnostics,
    series: { id: first.series_id, name: first.name, unit: first.unit },
    ...first.country ? { country: first.country } : {},
    citation: first.citation,
    notes: [
      strict ? "No verdict was reached: the primary source does not publish the claimed indicator for this economy, and no other source was asked." : "No verdict was reached: the claimed indicator is not published for this economy by any source StatCite serves.",
      ...first.notes
    ],
    not_verified_because: "no_published_data",
    related_series: related,
    ...typeof details?.publisher === "string" ? { publisher: details.publisher } : {}
  };
}
var tidy = (x) => Number(x.toPrecision(12));
function gapBetween(a, b) {
  const places = 13 - Math.floor(Math.log10(Math.max(Math.abs(a), Math.abs(b))));
  return a === b ? 0 : Number(Math.abs(a - b).toFixed(Math.min(100, Math.max(0, places))));
}
function judge(claimed, official, percentKind, p) {
  const absDiff = gapBetween(claimed, official);
  if (absDiff === 0) return { verdict: "match", why: "exact match" };
  if (official === 0 && p.tolerance_abs == null) {
    const band = percentKind && p.tolerance_pct == null ? 0.3 : 0.05;
    return { verdict: absDiff <= band ? "close" : "mismatch", why: `official value is 0, claimed ${claimed}` };
  }
  const relDiff = official === 0 ? Infinity : tidy(absDiff / Math.abs(official));
  if (p.tolerance_abs != null || p.tolerance_pct != null) {
    const okAbs = p.tolerance_abs != null && absDiff <= p.tolerance_abs;
    const okRel = p.tolerance_pct != null && tidy(relDiff * 100) <= p.tolerance_pct;
    if (okAbs || okRel) return { verdict: "match", why: "within your specified tolerance" };
    const nearAbs = p.tolerance_abs != null && absDiff <= tidy(p.tolerance_abs * 3);
    const nearRel = p.tolerance_pct != null && tidy(relDiff * 100) <= tidy(p.tolerance_pct * 3);
    if (nearAbs || nearRel) return { verdict: "close", why: "within 3\xD7 your specified tolerance" };
    return { verdict: "mismatch", why: "outside your specified tolerance" };
  }
  if (percentKind) {
    if (absDiff <= 0.06 || relDiff <= 5e-3) {
      if (claimed !== 0 && official !== 0 && Math.sign(claimed) !== Math.sign(official)) {
        return {
          verdict: "close",
          why: `the magnitudes agree to ${absDiff.toFixed(3)} pp but the signs disagree: claimed a ${claimed > 0 ? "positive" : "negative"} figure where the official value is ${official > 0 ? "positive" : "negative"}`
        };
      }
      return {
        verdict: "match",
        why: absDiff <= 0.06 ? `difference of ${absDiff.toFixed(3)} pp is within normal rounding` : `relative difference ${(relDiff * 100).toFixed(2)}% is within normal rounding`
      };
    }
    if (absDiff <= 0.3 || relDiff <= 0.02) {
      return {
        verdict: "close",
        why: absDiff <= 0.3 ? `difference of ${absDiff.toFixed(2)} pp` : `difference of ${absDiff.toFixed(2)} pp (${(relDiff * 100).toFixed(1)}% relative)`
      };
    }
    return { verdict: "mismatch", why: `difference of ${absDiff.toFixed(2)} percentage points (${(relDiff * 100).toFixed(1)}% relative)` };
  }
  if (relDiff <= 5e-3) return { verdict: "match", why: `relative difference ${(relDiff * 100).toFixed(2)}% is within normal rounding` };
  if (relDiff <= 0.05) return { verdict: "close", why: `relative difference ${(relDiff * 100).toFixed(1)}%` };
  return { verdict: "mismatch", why: `relative difference ${(relDiff * 100).toFixed(1)}%` };
}
function fmt(v) {
  return formatNumber(v, Math.abs(v) >= 1e6 ? 0 : 4);
}

// ../server/src/core/sources.ts
var SOURCES = [
  {
    id: "worldbank",
    name: "World Bank, World Development Indicators",
    coverage: "~1,400 annual indicators, 200+ economies, many from 1960",
    access: "No key. Queried live from api.worldbank.org v2",
    license: "CC BY 4.0",
    license_verdict: "served",
    license_note: "Summary Terms of Use license datasets under CC BY 4.0: free to copy, distribute, adapt and build upon, including commercially, with attribution.",
    license_verified_on: "2026-08-07",
    attribution_required: "The World Bank: World Development Indicators: <series name>",
    url: "https://data.worldbank.org",
    terms_url: "https://data.worldbank.org/summary-terms-of-use"
  },
  {
    id: "imf_weo",
    name: "IMF, World Economic Outlook & Fiscal Monitor (via the IMF DataMapper API, with DBnomics as fallback)",
    coverage: "Growth, fiscal and external indicators for 190+ economies, including estimates and projections, in twice-yearly vintages (April and October, plus interim Updates). The primary path is the IMF's own DataMapper API, which serves the current edition and passes its edition label through verbatim. If that path is unavailable, StatCite falls back to the newest edition DBnomics has ingested, which can lag the IMF's release calendar. Every response cites the resolved vintage, and a fallback that crosses editions is disclosed (verify_stat demotes such cases to cannot_verify rather than judging a claim against a superseded vintage). The actual/projection boundary is a heuristic derived from each response's own data horizon, not a per-country authoritative cutoff",
    access: "No key. Queried live from www.imf.org/external/datamapper (primary) and api.db.nomics.world v22 (fallback)",
    license: IMF_LICENSE,
    license_verdict: "served",
    license_note: `The Data section of the IMF's Copyright and Usage terms (effective 2024-10-11, read 2026-11-28) permits downloading, copying, derivative works, publishing and distribution of IMF Data with attribution. It ends: "For any potential commercial reuse of IMF Data, please email copyright@imf.org to request permission." So reuse with attribution is permitted, and commercial reuse needs the IMF's permission. The general terms still apply alongside it, and they prohibit bulk downloading by automated technology without explicit permission. StatCite fetches only the series each request names. Named datasets include the WEO database, IFS, BOP, DOT, GFS, Primary Commodity Prices and data on the iData Portal. StatCite must attribute data in the IMF's format (database and link). It must never alter data in ways affecting accuracy, and must declare any material transformation. It must communicate these terms downstream to its own users, which it does through this ledger, /v1/sources and the licence field on every citation. Where data is sold as a standalone product, the seller must tell purchasers the data is free from the IMF, which the Apify actor listing does. Corrected 2026-11-28: the note of 2026-08-10 read the Data terms as permitting commercial reuse, which they do not without the IMF's permission.`,
    license_verified_on: "2026-11-28",
    attribution_required: "Source: International Monetary Fund, <database name>, <link to the dataset>",
    url: "https://www.imf.org/en/Publications/WEO",
    terms_url: "https://www.imf.org/en/About/copyright-and-terms"
  },
  {
    id: "imf_sdmx_vintage",
    name: "IMF, dated World Economic Outlook vintages (api.imf.org, SDMX 3.0)",
    coverage: "Frozen dated WEO editions published as first-party SDMX 3.0 dataflows. StatCite uses them ONLY on the dated-vintage paths (as_of verification, the revision probe and the lab tools revision_records and forecast_track_record), never in the live chain, and only for editions enumerated in IMF_VINTAGE_FLOWS from the live dataflow listing. The IMF exposes a small number of recent vintages, not an archive. DBnomics remains the deep historical fallback back to 2008-04 (WEO:2011-10 is not loadable there), so this source narrows the newest-edition gap rather than replacing the aggregator",
    access: "No key and no account. The api.imf.org host serves this data anonymously (verified 2026-08-10). The sign-in wall on portal.api.imf.org guards the developer console, not the data. Rate limits are undocumented outside that console and no RateLimit/Retry-After headers are returned. A 31-request unpaced burst was accepted without throttling (2026-08-10), which establishes headroom rather than an absence of limits. StatCite issues one upstream call per vintage for each as_of, revision-probe, revision_records or forecast_track_record lookup, cached one hour",
    license: IMF_LICENSE,
    license_verdict: "served",
    license_note: "This source is governed by the same Data section of the IMF's terms as imf_weo: reuse with attribution is permitted, and commercial reuse needs the IMF's permission, requested at copyright@imf.org. The general terms' bar on automated bulk downloading applies here too, and StatCite fetches only the series each request names. The WEO database is named in the terms explicitly, and the delivery endpoint does not change the licence on the data. The api.imf.org service itself imposes no additional terms on anonymous use: the API-management terms sit behind the portal sign-in and govern subscription keys, which StatCite does not hold and does not need. This was verified by a direct anonymous call on 2026-08-10. The licence wording was corrected on 2026-11-28.",
    license_verified_on: "2026-11-28",
    attribution_required: "Source: International Monetary Fund, <database name>, <link to the dataset>",
    url: "https://data.imf.org/",
    terms_url: "https://www.imf.org/en/About/copyright-and-terms"
  },
  {
    id: "ecb_fx",
    name: "European Central Bank, euro foreign exchange reference rates (via Frankfurter)",
    coverage: "~30 major currencies, daily since 1999",
    access: "No key. Queried live from api.frankfurter.dev",
    license: "Published for information purposes and reusable with attribution. These are not transaction rates",
    license_verdict: "served",
    license_note: "ECB disclaimer permits reproduction with source attribution. The reference rates are explicitly informational, and StatCite labels them as reference (not transaction) rates.",
    license_verified_on: "2026-07-25",
    attribution_required: "Source: European Central Bank euro foreign exchange reference rates",
    url: "https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html",
    terms_url: "https://www.ecb.europa.eu/services/disclaimer/html/index.en.html"
  },
  {
    id: "dbnomics",
    name: "DBnomics (aggregator)",
    coverage: "Tens of millions of series from 90+ official providers (IMF, OECD, Eurostat, ECB, BIS, national statistical offices)",
    access: "No key. DBnomics is an open aggregator, and the upstream provider licences flow through",
    license: "Per underlying provider",
    license_verdict: "flow_through",
    license_note: "Aggregator: each served series inherits its underlying provider's licence, and the citation object names that provider. The CURATED registry routes only IMF series through DBnomics. The raw get_series escape hatch (dbnomics/PROVIDER/... ids) passes any DBnomics-hosted provider through on flow-through terms: the citation names the provider and states that its terms apply, and StatCite has NOT individually verified every provider's licence. Consumers of non-IMF dbnomics/ series must check the named provider's own terms before republishing. Corrected 2026-08-10: the previous note claimed only permitted providers were routed, which was true of the registry but overstated the raw-id path.",
    license_verified_on: "2026-07-25",
    attribution_required: "Cite the underlying provider (StatCite citations do this automatically)",
    url: "https://db.nomics.world",
    terms_url: "https://docs.db.nomics.world/"
  },
  {
    id: "bis",
    name: "Bank for International Settlements, central bank policy rates",
    coverage: "Policy rates for 49 economies (the rate that best captures each monetary authority's policy stance), monthly and daily, via the BIS SDMX API",
    access: "No key. Queried live from stats.bis.org/api/v2 (SDMX-JSON via Accept header)",
    license: "BIS statistics may be reproduced and redistributed with attribution (see the BIS terms and conditions for statistics)",
    license_verdict: "served",
    license_note: "The BIS terms for statistics permit reproduction and redistribution with attribution to the BIS. StatCite charges for the audit/convenience layer, never for BIS data standalone, and attributes the BIS on every response.",
    license_verified_on: "2026-08-08",
    attribution_required: "Source: Bank for International Settlements",
    url: "https://data.bis.org/topics/CBPOL",
    terms_url: "https://www.bis.org/terms_statistics.htm"
  },
  {
    id: "ecb_data",
    name: "European Central Bank, Data Portal (euro-area monetary statistics)",
    coverage: "Euro-area harmonised inflation (HICP) and related monetary series via the ECB Data Portal SDMX API",
    access: "No key. Queried live from data-api.ecb.europa.eu (SDMX-JSON)",
    license: "ECB content may be reproduced with attribution (see the ECB disclaimer and copyright notice)",
    license_verdict: "served",
    license_note: "The ECB's copyright notice permits reproduction of its published content with attribution to the ECB as source. This entry is distinct from ecb_fx, which covers the euro reference exchange rates served via Frankfurter.",
    license_verified_on: "2026-08-08",
    attribution_required: "Source: European Central Bank",
    url: "https://data.ecb.europa.eu",
    terms_url: "https://www.ecb.europa.eu/services/disclaimer/html/index.en.html"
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
    license_verdict: "refused",
    license_note: "Clauses (p) and (q) of the FRED Services Terms of Use reserve FRED content from AI/ML/LLM-connected use and from storing, caching or archiving it. StatCite does not offer FRED, with or without an operator key: the six US-only registry keys and the fred/ series id are recognised and always decline, naming the reason.",
    license_verified_on: "2026-07-26",
    attribution_required: "Not applicable, no FRED content is served.",
    url: "https://fred.stlouisfed.org",
    terms_url: "https://fred.stlouisfed.org/legal/"
  },
  {
    id: "un_comtrade",
    name: "UN Comtrade (trade statistics), not served",
    coverage: "Not served. UN Comtrade's policy on use and re-dissemination requires an active premium subscription to re-disseminate its data, and licenses for-profit extraction or streaming applications for a fee.",
    access: "Not integrated. Evaluated and declined",
    license: "UN Comtrade policy on use and re-dissemination",
    license_verdict: "refused",
    license_note: 'The policy states "To re-disseminate UN Comtrade data, a user must be an active premium subscriber" and prices "for-profit data extraction and/or streaming application[s]" under a licensing fee. StatCite offers a metered surface on Apify, which places it within that fee-bearing category.',
    license_verified_on: "2026-08-08",
    attribution_required: "Not applicable, no UN Comtrade content is served.",
    url: "https://comtradeplus.un.org",
    terms_url: "https://uncomtrade.org/docs/policy-on-use-and-re-dissemination/"
  },
  {
    id: "eccb",
    name: "Eastern Caribbean Central Bank statistics",
    coverage: `ECCU monetary, fiscal, debt, tourism, interest-rate, CPI, national-accounts, balance-of-payments, trade in goods and services and exchange-rate statistics for the eight ECCB member geographies and the currency union aggregate, annual, quarterly and monthly. The national accounts cover six of the nine geographies: for Grenada, St Kitts and Nevis and the union aggregate the bank's 2018 base-year tables showed no figures for any year from 2015 to 2026 when checked on 3 November 2026. It includes Anguilla and Montserrat, which are not World Bank reporting economies and appear in few other machine-readable sources. The figures are collected on a schedule from the ECCB's published tables. Figures collected while the bank printed its own "data as at" stamp carry it, kept separate from our retrieval time. The bank stopped printing that stamp in late September 2026, so figures collected since carry no currency claim from the bank, only the date StatCite collected them.`,
    access: "Scheduled collection to static JSON at github.com/asokore/caribstat, fetched and edge-cached like any other upstream",
    license: "ECCB website terms of use",
    license_verdict: "served",
    license_note: "StatCite fetches the ECCB's published tables on a schedule, stores them, and serves each value with attribution and a link back to the source table.",
    license_verified_on: "2026-08-14",
    attribution_required: 'Eastern Caribbean Central Bank, with a link to the source table. Every served value carries both. Values collected while the bank printed its "data as at" stamp also carry that stamp, and values collected after it withdrew the stamp in late September 2026 carry only the date StatCite collected them.',
    url: "https://www.eccb-centralbank.org",
    terms_url: "https://www.eccb-centralbank.org"
  },
  {
    id: "cbb",
    name: "Central Bank of Barbados statistics",
    coverage: `Barbados balance of payments back to 1967, GDP, inflation and retail prices, tourism, and the monetary survey, from the Bank's published workbooks. The Bank prints no "data as at" stamp, so every value instead names the publication it came from and links that workbook directly, which is a narrower claim than a currency stamp and one a reader can check.`,
    access: "Scheduled collection to static JSON at github.com/asokore/caribstat, fetched and edge-cached like any other upstream",
    license: "Central Bank of Barbados website terms of use",
    license_verdict: "served",
    license_note: "StatCite serves each value from the Bank's published tables with attribution and a link back to the source table. The Bank publishes no currency stamp, so citations name the source publication and its date rather than asserting how current the Bank considers a figure.",
    license_verified_on: "2026-08-14",
    attribution_required: "Central Bank of Barbados, with a link to the source publication. Every served value carries both, and the publication date.",
    url: "https://www.centralbank.org.bb",
    terms_url: "https://www.centralbank.org.bb"
  },
  {
    id: "usd_pegs",
    name: "Legal US dollar pegs published by issuing monetary authorities",
    coverage: "The fixed US dollar parities fx_convert uses as exact legs: BBD (Central Bank of Barbados), XCD (Eastern Caribbean Central Bank), BZD (Central Bank of Belize), AWG (Centrale Bank van Aruba), BMD (Bermuda Monetary Authority), BSD (Central Bank of The Bahamas), KYD (Cayman Islands Monetary Authority), SAR (Saudi Central Bank), QAR (Qatar Central Bank) and OMR (Central Bank of Oman). Each parity is applied from the date its source confirms it and never to a future period. Other dates use the World Bank annual average. The Bulgarian lev is converted from 1 January 2026 at the fixed 1.95583 per euro set by Council Regulation (EU) 2025/1409, which its citation names and links.",
    access: "Held as constants in core/pegs.ts, each read from the authority's own published page or report on the date recorded with it. No upstream call is made at request time",
    license: "No dataset licence applies: a published legal exchange-rate parity is a fact",
    license_verdict: "served",
    license_note: "StatCite states each parity, which is a fact the issuing authority publishes, and cites that authority with a link to the page or report it was read from. Only the parity phrase and the publication's title are quoted, with attribution. No table or dataset is copied or redistributed. The authorities' own terms pages were not reviewed, because a parity is a fact, so the terms link points to StatCite's description of the method.",
    license_verified_on: "2026-11-15",
    attribution_required: "Source: <issuing authority>, with a link to the publication that states the parity. Every peg citation carries both.",
    url: "https://statcite.com/docs#fx_convert",
    terms_url: "https://statcite.com/docs#fx_convert"
  }
];
export {
  SOURCES,
  ToolError,
  countrySnapshot,
  fxConvert,
  getIndicator,
  getSeries,
  inflationAdjust,
  listRegistry,
  parseTransform,
  searchIndicators,
  verifyStat
};
