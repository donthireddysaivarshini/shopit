import { describe, expect, it } from "vitest";
import { checkChoices, choiceRule, cleanNote, defaultChoices, toggleChoice, type ChoiceGroup } from "@/lib/catalog/choices";
import { isOpenAt, isServedAt, openState, receivingProblem, servedText, timeSlots, whenText, type Span } from "@/lib/ordering/hours";
import { readOrderingSettings } from "@/lib/store-settings";

const o = (id: string, priceInPaise = 0, more: object = {}) => ({ id, name: id, priceInPaise, isDefault: false, isAvailable: true, ...more });
const crust: ChoiceGroup = { id: "crust", name: "Crust", min: 1, max: 1, options: [o("thin", 0, { isDefault: true }), o("cheese", 9900), o("gone", 0, { isAvailable: false })] };
const toppings: ChoiceGroup = { id: "top", name: "Toppings", min: 0, max: 2, options: [o("olive", 3000), o("corn", 2500), o("paneer", 5000)] };

describe("choices with a price", () => {
  it("adds up and sorts what was chosen", () => {
    expect(checkChoices([crust, toppings], ["olive", "cheese", "olive"])).toEqual({
      ok: true, optionIds: ["cheese", "olive"], addInPaise: 12900,
      chosen: [{ group: "Crust", name: "cheese", priceInPaise: 9900 }, { group: "Toppings", name: "olive", priceInPaise: 3000 }],
    });
  });
  it("refuses missing, too many, unknown and unavailable choices", () => {
    const message = (ids: string[]) => { const r = checkChoices([crust, toppings], ids); return r.ok ? null : r.message; };
    expect(message([])).toBe("Please choose: Crust.");
    expect(message(["thin", "olive", "corn", "paneer"])).toMatch(/up to 2/);
    expect(message(["thin", "cheese"])).toMatch(/up to 1/);
    expect(message(["thin", "other-shop"])).toMatch(/no longer offered/);
    expect(message(["gone"])).toMatch(/not available right now/);
    // A product without groups takes no choices at all.
    expect(checkChoices([], ["thin"]).ok).toBe(false);
  });
  it("replaces in a group for one, and stops at the maximum", () => {
    expect(defaultChoices([crust, toppings])).toEqual(["thin"]);
    expect(toggleChoice(crust, ["thin", "olive"], "cheese")).toEqual(["olive", "cheese"]);
    expect(toggleChoice(crust, ["thin"], "thin")).toEqual(["thin"]);
    expect(toggleChoice(toppings, ["olive", "corn"], "paneer")).toEqual(["olive", "corn"]);
    expect(toggleChoice(toppings, ["olive", "corn"], "corn")).toEqual(["olive"]);
    expect([choiceRule(crust), choiceRule(toppings)]).toEqual(["Required, choose 1", "Optional, up to 2"]);
  });
  it("keeps a note on one short line", () => expect(cleanNote("  no\nonions \u0007 " + "x".repeat(300))).toHaveLength(140));
});

// 5 January 2026 is a Monday; India is 5:30 ahead.
const india = (text: string) => new Date(`${text}:00+05:30`);
const week = (spans: Span[]): Span[][] => Array.from({ length: 7 }, () => spans);
const fresh = (more: object = {}) => readOrderingSettings({ ordering: { mode: "FRESH", pickup: true, hours: week([{ from: "11:00", to: "22:00" }]), prepMinutes: 30, daysAhead: 1, ...more } });

describe("opening hours in India time", () => {
  it("knows open and closed, also past midnight", () => {
    const late = week([{ from: "18:00", to: "02:00" }]);
    expect(isOpenAt(late, india("2026-01-05T01:59"))).toBe(true);
    expect(isOpenAt(late, india("2026-01-05T02:00"))).toBe(false);
    expect(isOpenAt(late, india("2026-01-05T18:00"))).toBe(true);
    const mondays: Span[][] = [[{ from: "09:00", to: "10:00" }], [], [], [], [], [], []];
    expect(isOpenAt(mondays, india("2026-01-05T09:30"))).toBe(true);
    expect(isOpenAt(mondays, india("2026-01-06T09:30"))).toBe(false);
  });
  it("says when the kitchen opens", () => {
    expect(openState(fresh(), india("2026-01-05T12:00"))).toEqual({ open: true, text: "Open until 10:00 pm" });
    expect(openState(fresh(), india("2026-01-05T23:00"))).toEqual({ open: false, text: "Opens tomorrow, 11:00 am" });
    expect(openState(fresh({ paused: true }), india("2026-01-05T12:00")).open).toBe(false);
    expect(openState(fresh({ hours: week([]) }), india("2026-01-05T12:00")).text).toBe("Closed");
    expect(whenText(india("2026-01-08T09:15"), india("2026-01-05T12:00"))).toBe("Thursday, 9:15 am");
  });
  it("offers times with time to cook", () => {
    const slots = timeSlots(fresh(), india("2026-01-05T21:20"));
    expect(slots[0]).toEqual(india("2026-01-05T22:00"));
    expect(slots[1]).toEqual(india("2026-01-06T11:30"));
    expect(slots.at(-1)).toEqual(india("2026-01-06T22:00"));
    expect(timeSlots(fresh({ daysAhead: 0 }), india("2026-01-05T12:00"))).toEqual([]);
  });
  it("refuses an order the kitchen cannot make", () => {
    const noon = india("2026-01-05T12:00");
    const dosa = { name: "Dosa", servingTimes: { days: [1, 2, 3, 4, 5, 6, 7], from: "07:00", to: "11:30" } };
    const ask = (more: object, wanted: Parameters<typeof receivingProblem>[1], now = noon, dishes = [] as (typeof dosa)[]) => receivingProblem(fresh(more), wanted, dishes, now);
    expect(ask({}, { type: "DELIVERY", at: null })).toBeNull();
    expect(ask({}, { type: "PICKUP", at: india("2026-01-05T13:00") })).toBeNull();
    expect(ask({}, { type: "PICKUP", at: india("2026-01-05T12:10") })).toMatch(/no longer possible/);
    expect(ask({ delivery: false }, { type: "DELIVERY", at: null })).toMatch(/choose pickup/);
    expect(ask({}, { type: "DELIVERY", at: null }, india("2026-01-05T23:30"))).toMatch(/Opens tomorrow.*later time/);
    expect(ask({}, { type: "DELIVERY", at: null }, noon, [dosa])).toMatch(/Dosa: served 7 am to 11:30 am/);
    expect(ask({}, { type: "DELIVERY", at: india("2026-01-06T11:30") }, noon, [{ ...dosa, servingTimes: { ...dosa.servingTimes, to: "12:00" } }])).toBeNull();
    // Shops that send parcels know neither pickup nor times.
    expect(receivingProblem(readOrderingSettings({}), { type: "PICKUP", at: null }, [])).toMatch(/does not offer pickup/);
    expect(receivingProblem(readOrderingSettings({}), { type: "DELIVERY", at: null }, [])).toBeNull();
  });
  it("writes serving times as a sentence", () => {
    expect(servedText({ days: [6, 7], from: "07:00", to: "12:30" })).toBe("Served 7 am to 12:30 pm, at the weekend");
    expect(isServedAt(null, new Date())).toBe(true);
  });
  it("falls back alone where a stored value is broken", () => {
    const o = readOrderingSettings({ ordering: { mode: "FRESH", hours: "nonsense", prepMinutes: 9999, fssai: "12" } });
    expect([o.mode, o.hours.length, o.prepMinutes, o.fssai]).toEqual(["FRESH", 7, 30, ""]);
  });
});
