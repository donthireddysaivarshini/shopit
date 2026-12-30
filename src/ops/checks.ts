/** What the watchman measured. Null: could not be measured, or does not apply. */
export type Facts = {
  ready: boolean; workerAgeSeconds: number | null; oldestJobMinutes: number | null; failedJobs: number | null; backupAgeHours: number | null; connectionsPercent: number | null; diskPercent: number | null;
  paymentTries: number; paymentSuccesses: number; badSignatures: number; endingCertificates: string[]; emailsSent: number; emailsBad: number;
};
export type Problem = { id: string; text: string };

/** The limits of DOMAIN_AND_DEPLOYMENT §13. */
export function findProblems(f: Facts): Problem[] {
  const list: (Problem | false)[] = [
    !f.ready && { id: "site", text: "The website does not answer." },
    f.workerAgeSeconds === null ? { id: "worker", text: "The worker gives no sign of life. Emails, stock releases and payment checks are standing still." } : f.workerAgeSeconds > 60 && { id: "worker", text: `The worker gave its last sign of life ${Math.round(f.workerAgeSeconds)} seconds ago.` },
    f.oldestJobMinutes !== null && f.oldestJobMinutes > 5 && { id: "queue", text: `The oldest job has been waiting for ${Math.round(f.oldestJobMinutes)} minutes.` },
    f.failedJobs !== null && f.failedJobs > 0 && { id: "jobs", text: `${f.failedJobs} job(s) failed for good in the last hour.` },
    f.backupAgeHours !== null && f.backupAgeHours > 26 && { id: "backup", text: Number.isFinite(f.backupAgeHours) ? `The last good backup is ${Math.round(f.backupAgeHours)} hours old.` : "There is no backup yet." },
    f.connectionsPercent !== null && f.connectionsPercent > 80 && { id: "connections", text: `${Math.round(f.connectionsPercent)}% of the database connections are in use.` },
    f.diskPercent !== null && f.diskPercent > 80 && { id: "disk", text: `The disk of the server is ${Math.round(f.diskPercent)}% full.` },
    f.paymentTries >= 5 && f.paymentSuccesses === 0 && { id: "payments", text: `${f.paymentTries} online payments were tried in the last hour and none succeeded.` },
    f.badSignatures >= 5 && { id: "webhooks", text: `${f.badSignatures} payment messages with a wrong signature came in during the last hour.` },
    f.endingCertificates.length > 0 && { id: "certificates", text: `Certificates end within 14 days: ${f.endingCertificates.join(", ")}.` },
    f.emailsSent + f.emailsBad >= 20 && f.emailsBad / (f.emailsSent + f.emailsBad) > 0.05 && { id: "emails", text: `${f.emailsBad} of ${f.emailsSent + f.emailsBad} emails of the last day failed or came back.` },
  ];
  return list.filter((p): p is Problem => p !== false);
}

const TWICE = 2;
const REMIND_AFTER = 6 * 3_600_000;
type Seen = { times: number; toldAt: number | null; text: string };

/** Tells of a problem when it is there twice in a row, again after six hours, and when it is over. */
export class Memory {
  private seen = new Map<string, Seen>();
  update(problems: Problem[], now: number): string[] {
    const messages: string[] = [];
    for (const p of problems) {
      const s = this.seen.get(p.id) ?? { times: 0, toldAt: null, text: p.text };
      s.times += 1;
      s.text = p.text;
      if (s.times >= TWICE && (s.toldAt === null || now - s.toldAt >= REMIND_AFTER)) {
        messages.push(`ALERT ${p.id}: ${p.text}`);
        s.toldAt = now;
      }
      this.seen.set(p.id, s);
    }
    for (const [id, s] of this.seen) {
      if (problems.some((p) => p.id === id)) continue;
      if (s.toldAt !== null) messages.push(`OVER ${id}: ${s.text}`);
      this.seen.delete(id);
    }
    return messages;
  }
}
