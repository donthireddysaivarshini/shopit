const moment = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
export const launchWords = (at: Date) => `On sale from ${moment.format(at).replace(/\u202f/g, " ")}`;

/** "2026-12-31T18:00" as people in India mean it. Null for an empty or wrong value. */
export function readIndiaTime(raw: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw)) return null;
  const at = new Date(`${raw}:00+05:30`);
  return Number.isNaN(at.getTime()) ? null : at;
}
/** The value of an <input type="datetime-local"> for a moment, in India time. */
export const toIndiaInput = (at: Date | null): string => (at ? new Date(at.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 16) : "");
