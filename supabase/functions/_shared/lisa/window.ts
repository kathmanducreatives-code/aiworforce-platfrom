// LISA V2.2 · THE DISCOVERY WINDOW — stored with the plan, enforced after extraction.
//
// THE DEFECT: "within the last 90 days" was never stored on the monitoring plan, the provider was
// asked for the past YEAR (Firecrawl's presets are day/week/month/year), and the only age filter
// dropped expansions older than 180 days — and only when dated. An undated or old announcement
// could therefore appear as a current, in-window event.
//
// THE CONTRACT.
//   * `windowFromRequest` reads the window the person asked for (the understood request's
//     recency_days, else the message: "last 90 days", "past 3 months", "this quarter").
//   * `timingFor` judges one event against it AFTER extraction (snippet or source date):
//       in_window          announced inside the window, at a precision that proves it
//       before_window      announced before the window start (kept, shown separately — never
//                          presented as an in-window result)
//       date_unconfirmed   only an approximate date ("3 months ago") or a month/year that straddles
//                          the window start: not provable either way
//       date_unknown       no date at all
//       no_window          the request stated no window
//   * Future milestones (a module operational in 2031) are recorded as what the source PLANNED —
//     never as evidence that implementation is under way now.
// PURE.

export interface DiscoveryWindow { days: number; start: string; end: string }

export type TimingStatus = "in_window" | "before_window" | "date_unconfirmed" | "date_unknown" | "no_window";

const UNIT_DAYS: Record<string, number> = { day: 1, days: 1, week: 7, weeks: 7, month: 30, months: 30, year: 365, years: 365 };
const WORD_NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };

/** "last 90 days", "past 3 months", "within the last six weeks", "this quarter", "past year" → days. */
export function windowDaysFromText(text: string): number | null {
  const t = String(text ?? "").toLowerCase();
  const m = t.match(/\b(?:last|past|previous|recent|within(?: the)?(?: last| past)?)\s+(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s+(days?|weeks?|months?|years?)\b/);
  if (m) {
    const n = /^\d+$/.test(m[1]) ? Number(m[1]) : WORD_NUM[m[1]];
    const d = n * UNIT_DAYS[m[2]];
    return d > 0 && d <= 3650 ? d : null;
  }
  if (/\b(?:this|last|past)\s+quarter\b/.test(t)) return 90;
  if (/\b(?:this|last|past)\s+(month)\b/.test(t)) return 30;
  if (/\b(?:this|last|past)\s+(week)\b/.test(t)) return 7;
  if (/\b(?:this|last|past)\s+year\b/.test(t)) return 365;
  return null;
}

/** The window a request asked for: the understood recency (largest stated), else the message text. */
export function windowFromRequest(recencyDays: Array<number | null | undefined>, message: string): number | null {
  const stated = recencyDays.filter((d): d is number => typeof d === "number" && Number.isFinite(d) && d > 0 && d <= 3650);
  if (stated.length) return Math.max(...stated);
  return windowDaysFromText(message);
}

export function windowAt(days: number | null | undefined, now: Date): DiscoveryWindow | null {
  if (!days || !Number.isFinite(days) || days <= 0) return null;
  const start = new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
  return { days, start, end: now.toISOString().slice(0, 10) };
}

export type DatePrecision = "day" | "month" | "year" | "approximate";

/** The last day a date of this precision could mean ("2026-10" → 2026-10-31). */
function latestPossible(iso: string, precision: DatePrecision): string {
  if (precision === "year") return `${iso.slice(0, 4)}-12-31`;
  if (precision === "month") {
    const y = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7));
    return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  }
  return iso.slice(0, 10);
}
function earliestPossible(iso: string, precision: DatePrecision): string {
  if (precision === "year") return `${iso.slice(0, 4)}-01-01`;
  if (precision === "month") return `${iso.slice(0, 7)}-01`;
  return iso.slice(0, 10);
}

export interface Timing {
  status: TimingStatus;
  window: DiscoveryWindow | null;
  announced_on: string | null;
  date_precision: DatePrecision | null;
  /** Where the date came from: the original source (facts), the provider, or the snippet text. */
  date_source: "source" | "provider" | "snippet" | null;
  /** Dated milestones the source PLANS (operational, completion) — never evidence of current activity. */
  planned_milestones: Array<{ what: string; date: string; precision: DatePrecision }>;
  explanation: string;
}

export function timingFor(i: {
  window: DiscoveryWindow | null;
  date: string | null;
  precision: DatePrecision | null;
  source: Timing["date_source"];
  milestones?: Timing["planned_milestones"];
}): Timing {
  const base = { window: i.window, announced_on: i.date, date_precision: i.date ? (i.precision ?? "day") : null, date_source: i.date ? i.source : null,
    planned_milestones: i.milestones ?? [] };
  if (!i.window) return { ...base, status: "no_window", explanation: "No discovery window was requested." };
  if (!i.date) return { ...base, status: "date_unknown", explanation: `No announcement date was found, so it cannot be shown as within the last ${i.window.days} days.` };
  const p = (i.precision ?? "day") as DatePrecision;
  if (p === "approximate") {
    return { ...base, status: "date_unconfirmed", explanation: `Only an approximate date (${i.date}) is known; it is not shown as within the last ${i.window.days} days until a source states the date.` };
  }
  const latest = latestPossible(i.date, p), earliest = earliestPossible(i.date, p);
  if (latest < i.window.start) {
    return { ...base, status: "before_window", explanation: `Announced ${i.date}, before the requested window (${i.window.start} to ${i.window.end}). Shown separately, not as a recent announcement.` };
  }
  if (earliest >= i.window.start) {
    return { ...base, status: "in_window", explanation: `Announced ${i.date}, within the requested window (${i.window.start} to ${i.window.end}).` };
  }
  return { ...base, status: "date_unconfirmed", explanation: `The stated date (${i.date}, ${p} precision) straddles the window start ${i.window.start}.` };
}

/** Firecrawl's preset recency filter: the NARROWEST preset that still covers the window (never narrower). */
export function narrowestPresetDays(windowDays: number): number {
  return windowDays <= 1 ? 1 : windowDays <= 7 ? 7 : windowDays <= 31 ? 31 : 365;
}
