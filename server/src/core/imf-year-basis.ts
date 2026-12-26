// Which fiscal year an IMF calendar label stands for.
//
// The IMF files fiscal data for some economies by fiscal year and gives each
// one a single calendar label. The direction differs: Barbados 2024 is
// FY2023/24, Jamaica 2024 is FY2024/25. Both were served as plain "2024".
//
// SOURCE. The IMF's own metadata on the WEO_2025_OCT_VINTAGE and
// WEO_2026_APR_VINTAGE dataflows (api.imf.org, attributes=all), read
// 2026-12-15: the sentence "FY(t-1/t) = CY(t)" or "FY(t/t+1) = CY(t)" in
// METHODOLOGY_NOTES, and START_END_MONTHS_OF_REPORTING_YEAR. The mapping was
// the same in both editions for every economy listed. The Fiscal Monitor
// series carry no such metadata. Their years line up with the WEO years for
// every economy listed (revenue, 2018 to 2022), so the note covers them too.
//
// LEFT OUT ON PURPOSE, because one label is not one fiscal year there or the
// IMF does not say which: South Africa and Singapore (weighted averages of two
// fiscal years), Afghanistan (solar year, from 2021 only), and Hong Kong,
// Thailand and Rwanda (months given, mapping not stated).
//
// A static table, so the default path makes no extra request. Re-read it when
// a new dated edition is added to IMF_VINTAGE_FLOWS.

type Subject = "fiscal" | "growth" | "current_account" | "inflation";

interface YearBasis {
  /** "end": the label is the year the fiscal year ends in, FY(t-1/t) = CY(t).
   * "start": the year it begins in, FY(t/t+1) = CY(t). */
  labelled: "start" | "end";
  /** Absent where the reporting year moved over time (Myanmar). */
  months?: string;
  subjects: readonly Subject[];
}

const F = ["fiscal"] as const;
const FG = ["fiscal", "growth"] as const;
const FC = ["fiscal", "current_account"] as const;
const FGC = ["fiscal", "growth", "current_account"] as const;
const FGCI = ["fiscal", "growth", "current_account", "inflation"] as const;

const JUL = "July to June";
const APR = "April to March";
const OCT = "October to September";
const AUG = "August to July";

export const IMF_YEAR_BASIS: Readonly<Record<string, YearBasis>> = {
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
  WSM: { labelled: "end", months: JUL, subjects: FGCI },
};

const SUBJECTS: Readonly<Record<string, Subject>> = {
  GGXWDG_NGDP: "fiscal",
  GGXCNL_NGDP: "fiscal",
  GGR_NGDP: "fiscal",
  GGX_NGDP: "fiscal",
  GGR_G01_GDP_PT: "fiscal",
  G_X_G01_GDP_PT: "fiscal",
  NGDP_RPCH: "growth",
  PCPIPCH: "inflation",
  BCA_NGDPD: "current_account",
};

const SUBJECT_WORDS: Readonly<Record<Subject, string>> = {
  fiscal: "fiscal data",
  growth: "GDP growth",
  inflation: "inflation",
  current_account: "current account data",
};

/** The subject and economy an IMF series id names, or undefined for any other
 * source. Three id shapes reach here: imf/CODE, imf-sdmx/WEO_x/ISO.CODE.A and
 * dbnomics/IMF/WEO:x/ISO.CODE.unit. */
function parseImfSeriesId(seriesId: string): { code: string; iso3?: string } | undefined {
  let m = /^imf\/([A-Z0-9_]+)$/.exec(seriesId);
  if (m) return { code: m[1] };
  m = /^(?:imf-sdmx\/WEO_[^/]+|dbnomics\/IMF\/WEO:[^/]+)\/([A-Z0-9]+)\.([A-Z0-9_]+)\./.exec(seriesId);
  return m ? { iso3: m[1], code: m[2] } : undefined;
}

function basisFor(seriesId: string, iso3: string | undefined): { basis: YearBasis; subject: Subject } | undefined {
  const id = parseImfSeriesId(seriesId);
  const subject = id && SUBJECTS[id.code];
  const basis = IMF_YEAR_BASIS[iso3 ?? id?.iso3 ?? ""];
  return subject && basis?.subjects.includes(subject) ? { basis, subject } : undefined;
}

/** "FY2023/24" for the calendar label 2024 where the label is the end year. */
function fiscalYearLabel(basis: YearBasis, year: number): string {
  const first = basis.labelled === "end" ? year - 1 : year;
  return `FY${first}/${String((first + 1) % 100).padStart(2, "0")}`;
}

/** The fiscal year one period stands for, for a verdict sentence. Undefined
 * when the series is on calendar years, is not from the IMF, or the period is
 * not a plain year. */
export function imfFiscalYearOf(seriesId: string, iso3: string | undefined, period: string): string | undefined {
  const found = /^\d{4}$/.test(period) ? basisFor(seriesId, iso3) : undefined;
  return found ? fiscalYearLabel(found.basis, Number(period)) : undefined;
}

/** One sentence for a response's notes, with the latest year served as the
 * worked example. */
export function imfYearBasisNote(
  seriesId: string,
  country: { iso3: string; name: string } | undefined,
  examplePeriod: string | undefined,
): string | undefined {
  const found = basisFor(seriesId, country?.iso3);
  if (!found) return undefined;
  const { basis, subject } = found;
  const example = examplePeriod && /^\d{4}$/.test(examplePeriod) ? ` Here ${examplePeriod} is ${fiscalYearLabel(basis, Number(examplePeriod))}.` : "";
  return (
    `The IMF files ${SUBJECT_WORDS[subject]} for ${country?.name ?? "this economy"} by fiscal year${basis.months ? ` (${basis.months})` : ""} ` +
    `and labels each with the year it ${basis.labelled === "end" ? "ends" : "begins"}.${example} Source: the metadata of the IMF's dated WEO editions of October 2025 and April 2026.`
  );
}
