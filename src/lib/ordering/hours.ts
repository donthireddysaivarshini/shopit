import { z } from "zod";

/**
 * Opening hours and times for prepared food (FOOD template). Everything is India time, whatever the
 * server's clock zone. Pure functions, safe for browser code.
 */
export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
export const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const span = z.object({ from: z.string().regex(TIME), to: z.string().regex(TIME) }).refine((s) => s.from !== s.to);
export type Span = z.infer<typeof span>;

export const servingTimes = z.object({ days: z.array(z.number().int().min(1).max(7)).min(1).max(7), from: z.string().regex(TIME), to: z.string().regex(TIME) }).refine((s) => s.from !== s.to);
export type ServingTimes = z.infer<typeof servingTimes>;
export const readServingTimes = (raw: unknown): ServingTimes | null => servingTimes.safeParse(raw).data ?? null;

export const orderingSchema = z.object({
  /** SHIPPED: goods in parcels, as every shop. FRESH: food made to order, with hours, times and pickup. */
  mode: z.enum(["SHIPPED", "FRESH"]).catch("SHIPPED"),
  delivery: z.boolean().catch(true),
  pickup: z.boolean().catch(false),
  /** For each weekday, Monday first; an empty list is a closed day. */
  hours: z.array(z.array(span).max(3)).length(7).catch(() => Array.from({ length: 7 }, () => [{ from: "10:00", to: "22:00" }])),
  prepMinutes: z.number().int().min(5).max(240).catch(30),
  /** 0: only "as soon as possible". */
  daysAhead: z.number().int().min(0).max(7).catch(1),
  /** The kitchen is full: nothing for now, orders for later stay possible. */
  paused: z.boolean().catch(false),
  /** Empty: everywhere. */
  pincodes: z.array(z.string().regex(/^[1-9]\d{5}$/)).max(300).catch([]),
  fssai: z.string().regex(/^(\d{14})?$/).catch(""),
});
export type OrderingSettings = z.infer<typeof orderingSchema>;

const INDIA_MS = 5.5 * 3_600_000;
const DAY_MS = 86_400_000;
const MINUTE = 60_000;
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** Midnight in India of the day `at` is in, and the weekday from 0 (Monday). */
function indiaDay(at: Date) {
  const local = Math.floor((at.getTime() + INDIA_MS) / DAY_MS);
  return { midnight: local * DAY_MS - INDIA_MS, weekday: (local + 3) % 7 }; // 1 January 1970 was a Thursday
}

type Window = { start: number; end: number };
/** Opening windows around a moment, joined where one ends as the next begins. "18:00 to 02:00" ends on the next day. */
function windows(hours: Span[][], at: Date, daysAhead: number): Window[] {
  const { midnight, weekday } = indiaDay(at);
  const all: Window[] = [];
  for (let day = -1; day <= daysAhead; day++) {
    for (const { from, to } of hours[(weekday + day + 7) % 7] ?? []) {
      const start = midnight + day * DAY_MS + minutesOf(from) * MINUTE;
      const length = minutesOf(to) - minutesOf(from);
      all.push({ start, end: start + (length > 0 ? length : length + 1440) * MINUTE });
    }
  }
  all.sort((a, b) => a.start - b.start);
  return all.reduce<Window[]>((out, w) => {
    const last = out.at(-1);
    if (last && w.start <= last.end) last.end = Math.max(last.end, w.end);
    else out.push({ ...w });
    return out;
  }, []);
}

export const isOpenAt = (hours: Span[][], at: Date): boolean => windows(hours, at, 0).some((w) => at.getTime() >= w.start && at.getTime() < w.end);

const clock = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
const dayName = new Intl.DateTimeFormat("en-IN", { weekday: "long", timeZone: "Asia/Kolkata" });
export const clockText = (at: Date) => clock.format(at).replace(/\u202f/g, " ");
/** "today, 7:30 pm" */
export function whenText(at: Date, now = new Date()): string {
  const days = Math.round((indiaDay(at).midnight - indiaDay(now).midnight) / DAY_MS);
  const date = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", timeZone: "Asia/Kolkata" }).format(at);
  return `${days === 0 ? "today" : days === 1 ? "tomorrow" : days > 1 && days < 7 ? dayName.format(at) : date}, ${clockText(at)}`;
}
export const timeText = (time: string) => `${((minutesOf(time) / 60 + 11) % 12 | 0) + 1}${time.endsWith("00") ? "" : time.slice(2)} ${minutesOf(time) < 720 ? "am" : "pm"}`;

export type OpenState = { open: boolean; text: string };
export function openState(o: OrderingSettings, now = new Date()): OpenState {
  const list = windows(o.hours, now, 7);
  const current = list.find((w) => now.getTime() >= w.start && now.getTime() < w.end);
  if (o.paused) return { open: false, text: "Not taking orders right now" };
  // A window of a whole week has no closing time worth naming.
  if (current) return { open: true, text: current.end - now.getTime() > 2 * DAY_MS ? "Open now" : `Open until ${clockText(new Date(current.end))}` };
  const next = list.find((w) => w.start > now.getTime());
  return { open: false, text: next ? `Opens ${whenText(new Date(next.start), now)}` : "Closed" };
}

const SLOT = 15 * MINUTE;
/** Times to choose from: within the hours, with time to cook, in quarters of an hour. */
export function timeSlots(o: OrderingSettings, now = new Date()): Date[] {
  if (o.daysAhead === 0) return [];
  const first = now.getTime() + o.prepMinutes * MINUTE;
  const lastDay = indiaDay(now).midnight + (o.daysAhead + 1) * DAY_MS;
  return windows(o.hours, now, o.daysAhead).flatMap((w) => {
    const out: Date[] = [];
    // The kitchen needs its time after opening too.
    for (let t = Math.ceil(Math.max(first, w.start + o.prepMinutes * MINUTE) / SLOT) * SLOT; t <= w.end && t < lastDay; t += SLOT) out.push(new Date(t));
    return out;
  });
}

export const isServedAt = (times: ServingTimes | null, at: Date): boolean =>
  !times || isOpenAt(Array.from({ length: 7 }, (_, i) => (times.days.includes(i + 1) ? [{ from: times.from, to: times.to }] : [])), at);

export function servedText({ days, from, to }: ServingTimes): string {
  const sorted = [...days].sort();
  const which = sorted.length === 7 ? "" : sorted.join() === "1,2,3,4,5" ? ", Monday to Friday" : sorted.join() === "6,7" ? ", at the weekend" : `, ${sorted.map((d) => WEEKDAYS[d - 1].slice(0, 3)).join(", ")}`;
  return `Served ${timeText(from)} to ${timeText(to)}${which}`;
}

export type Receiving = { type: "DELIVERY" | "PICKUP"; at: Date | null };
/** Why an order cannot be taken like this; null: it can. `at` null means as soon as possible. */
export function receivingProblem(o: OrderingSettings, wanted: Receiving, dishes: { name: string; servingTimes: ServingTimes | null }[], now = new Date()): string | null {
  if (o.mode !== "FRESH") return wanted.type === "PICKUP" ? "This shop does not offer pickup." : wanted.at ? "This shop does not deliver at a chosen time." : null;
  if (wanted.type === "PICKUP" ? !o.pickup : !o.delivery) return wanted.type === "PICKUP" ? "Pickup is not offered at the moment." : "Delivery is not offered at the moment. Please choose pickup.";
  const later = o.daysAhead > 0 ? " Please choose a later time." : "";
  if (!wanted.at) {
    const state = openState(o, now);
    if (!state.open) return `${state.text}.${later}`;
  } else if (!timeSlots(o, now).some((slot) => slot.getTime() === wanted.at!.getTime())) return "This time is no longer possible. Please choose another one.";
  const at = wanted.at ?? now;
  const dish = dishes.find((d) => !isServedAt(d.servingTimes, at));
  return dish ? `${dish.name}: ${servedText(dish.servingTimes!).toLowerCase()}. Please choose another time or remove it.` : null;
}

/** How and when an order is received, in words for shopper, team and emails. Empty for parcels. */
export function receivingText(order: { fulfilmentType: string; scheduledFor: Date | null }, now = new Date()): string {
  const time = order.scheduledFor ? whenText(order.scheduledFor, now) : null;
  if (order.fulfilmentType === "PICKUP") return time ? `Pickup ${time}` : "Pickup as soon as it is ready";
  return time ? `Delivery ${time}` : "";
}
