import { describe, expect, it } from "vitest";
import { findProblems, Memory, type Facts } from "@/ops/checks";

const FINE: Facts = { ready: true, workerAgeSeconds: 10, oldestJobMinutes: 0, failedJobs: 0, backupAgeHours: 12, connectionsPercent: 10, diskPercent: 40, paymentTries: 0, paymentSuccesses: 0, badSignatures: 0, endingCertificates: [], emailsSent: 100, emailsBad: 1 };
const ids = (over: Partial<Facts>) => findProblems({ ...FINE, ...over }).map((p) => p.id);

describe("the watchman", () => {
  it("is quiet when all is well, also when something does not apply", () => {
    expect(ids({})).toEqual([]);
    expect(ids({ oldestJobMinutes: null, failedJobs: null, backupAgeHours: null, connectionsPercent: null, diskPercent: null })).toEqual([]);
    expect(ids({ paymentTries: 4 })).toEqual([]);
    expect(ids({ emailsSent: 5, emailsBad: 3 })).toEqual([]);
  });

  it("sees each problem of the list", () => {
    const cases: [Partial<Facts>, string][] = [
      [{ ready: false }, "site"], [{ workerAgeSeconds: null }, "worker"], [{ workerAgeSeconds: 61 }, "worker"], [{ oldestJobMinutes: 6 }, "queue"], [{ failedJobs: 1 }, "jobs"], [{ backupAgeHours: 27 }, "backup"], [{ backupAgeHours: Infinity }, "backup"],
      [{ connectionsPercent: 81 }, "connections"], [{ diskPercent: 81 }, "disk"], [{ paymentTries: 5 }, "payments"], [{ badSignatures: 5 }, "webhooks"], [{ endingCertificates: ["a.in"] }, "certificates"], [{ emailsSent: 90, emailsBad: 10 }, "emails"],
    ];
    for (const [over, id] of cases) expect(ids(over), id).toEqual([id]);
  });

  it("tells once when it is there twice in a row, reminds after six hours, and says when it is over", () => {
    const memory = new Memory();
    const round = (minutes: number, over: Partial<Facts>) => memory.update(findProblems({ ...FINE, ...over }), minutes * 60_000).map((m) => m.split(":")[0]);
    const down = { workerAgeSeconds: null };
    expect([round(0, down), round(1, {}), round(2, down)]).toEqual([[], [], []]); // a hiccup
    expect([round(3, down), round(4, down)]).toEqual([["ALERT worker"], []]);
    expect(round(3 + 360, down)).toEqual(["ALERT worker"]);
    expect([round(400, { ...down, ready: false }), round(401, { ready: false }), round(402, {})]).toEqual([[], ["ALERT site", "OVER worker"], ["OVER site"]]);
  });
});
