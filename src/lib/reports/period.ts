/** Days of a report, as they are in India; both ends count. */
export type Period = { from: string; to: string; days: number };

const DAY = 86_400_000;
export const today = (now = new Date()): string => now.toLocaleDateString("sv-SE", { timeZone: "Asia/Kolkata" });
export const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const startOf = (day: string): Date => new Date(`${day}T00:00:00+05:30`);
export const rangeOf = (p: Period) => ({ gte: startOf(p.from), lt: startOf(addDays(p.to, 1)) });

const between = (from: string, to: string): Period => ({ from, to, days: Math.round((Date.parse(to) - Date.parse(from)) / DAY) + 1 });
export const lastDays = (n: number, now = new Date()): Period => between(addDays(today(now), 1 - n), today(now));
export const before = (p: Period): Period => between(addDays(p.from, -p.days), addDays(p.from, -1));
export const eachDay = (p: Period): string[] => Array.from({ length: p.days }, (_, i) => addDays(p.from, i));

/** Wrong dates fall back to 30 days. The plan decides how far back a store can look (ANA-05). */
export function readPeriod(raw: Record<string, string | string[] | undefined>, historyDays: number, now = new Date()): Period & { shortened: boolean } {
  const day = (key: string) => {
    const v = raw[key];
    return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null;
  };
  const end = today(now);
  const oldest = addDays(end, 1 - historyDays);
  const to = [day("to") ?? end, end].sort()[0];
  const wanted = day("from") ?? addDays(to, -29);
  const from = [wanted, oldest].sort()[1];
  if (from > to) return { ...lastDays(Math.min(30, historyDays), now), shortened: wanted < oldest };
  return { ...between(from, to), shortened: wanted < oldest };
}
