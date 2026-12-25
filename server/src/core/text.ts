// Text safety helpers for anything the service echoes or passes through.

/**
 * Caller-supplied text quoted back inside a server-written message.
 *
 * Truncated, with control characters, newlines and quotes shown as visible
 * escapes, so a reflected value can neither flood an error message nor break
 * out of the quotes around it and read as the server's own prose. Normal names
 * render exactly as typed.
 */
export function quoteInput(value: unknown, max = 80): string {
  const s = String(value ?? "");
  const cut = s.length > max ? s.slice(0, max) : s;
  const escaped = JSON.stringify(cut).slice(1, -1);
  return s.length > max ? `${escaped}...` : escaped;
}

/** C0 and C1 controls, Unicode line and paragraph separators, and bidi
 * embedding and isolate controls. Each can break a line or reorder text in
 * whatever renders a citation. */
const CONTROL_RUN = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g;

/**
 * Control characters removed from text, each run replaced by one space. No
 * length cap and no other change, so ordinary text is returned byte for byte.
 */
export function stripControls(value: string): string {
  return typeof value === "string" ? value.replace(CONTROL_RUN, " ") : value;
}

/**
 * Third-party text (a table title, a row label, a source name) made safe to
 * place in a citation an agent is told to reproduce: control characters and
 * line breaks become single spaces, and the length is capped. The longest real
 * CaribStat label is 129 characters, so the cap never trims legitimate text.
 *
 * Runs of ordinary spaces are kept. Some Central Bank of Barbados labels carry
 * two spaces, and those exact labels are the row selectors earlier responses
 * handed out. Collapsing them broke those selectors and merged two different
 * rows into one ambiguous label.
 */
export function cleanLabel(value: unknown, max = 300): string {
  const s = stripControls(String(value ?? "")).trim();
  return s.length > max ? `${s.slice(0, max - 3)}...` : s;
}

/**
 * A prompt argument a client supplied, made safe to interpolate into a prompt
 * message. Unlike cleanLabel this KEEPS newlines and tabs, because the argument
 * is often a draft article and collapsing its paragraphs would change the text
 * being fact-checked.
 *
 * Returns null when the value is over `max`, so the caller can refuse. It must
 * not truncate: silently shortening someone's draft and then reporting on the
 * part that survived is the same silent-drop failure this exists to close.
 */
const PROMPT_UNSAFE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g;

export function promptArgText(value: unknown, max: number): string | null {
  const s = String(value ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(PROMPT_UNSAFE, " ")
    .trim();
  return s.length > max ? null : s;
}

/**
 * Order two period labels, dates or codes, for Array.sort.
 *
 * Not localeCompare. It loads the language collation tables on first use, which
 * took about 20 ms on a new process against the 10 ms of CPU time the Free plan
 * states for a whole request. The labels are digits, "-" and capital letters, or
 * one of two lower-case words, and there both give the same order. They part
 * where "_" or mixed case occurs, so this is not a general replacement.
 */
export function byText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * A number written as toLocaleString("en-US", { maximumFractionDigits }) writes
 * it, character for character, without building an Intl formatter on each call.
 * A batch of fifteen claims made about 30 of those.
 *
 * It rounds the shortest decimal form half away from zero, as Intl does.
 * toFixed rounds the exact binary value and differs: 1.005 to two places gives
 * "1.01" here and "1.00" there.
 */
export function formatNumber(v: number, maxDecimals: number): string {
  const size = Math.abs(v);
  let digits = String(size);
  // Below 1e-6 String() writes an exponent, and five places or fewer round it to 0.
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

/** An https URL, or undefined. Anything else (http, javascript:, data:, garbage) is dropped. */
export function httpsUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const u = new URL(value);
    return u.protocol === "https:" ? u.href : undefined;
  } catch {
    return undefined;
  }
}
