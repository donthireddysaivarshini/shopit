import { resolve4, resolveCname, resolveNs, resolveTxt } from "node:dns/promises";
import { connect } from "node:tls";
import { detectRegistrarFromNs, getEdgeCname, getEdgeIp, isRootDomain } from "@/lib/domains";

/** What DNS says, kept with the domain for the merchant's page. */
export type DnsFacts = {
  /** Null: DNS did not answer, so nothing is known and nothing may change. */
  owned: boolean | null;
  routed: boolean | null;
  registrar: string;
  found: string[];
  hints: string[];
};
export type Lookup = { txt: (name: string) => Promise<string[]>; a: (name: string) => Promise<string[]>; cname: (name: string) => Promise<string[]>; ns: (name: string) => Promise<string[]> };

const NOT_THERE = new Set(["ENOTFOUND", "ENODATA"]);
/** "Not there" is an answer; a server that does not reply is not. */
const answers = async (ask: Promise<string[]>): Promise<string[] | null> => {
  try {
    return await ask;
  } catch (err) {
    return NOT_THERE.has((err as { code?: string }).code ?? "") ? [] : null;
  }
};
export const realLookup: Lookup = {
  txt: async (name) => (await resolveTxt(name)).map((parts) => parts.join("")), a: resolve4, ns: resolveNs,
  cname: async (name) => (await resolveCname(name)).map((c) => c.toLowerCase().replace(/\.$/, "")),
};

export async function checkDns(hostname: string, token: string, look: Lookup = realLookup): Promise<DnsFacts> {
  // The record of the root counts for "www" too, so that three records are enough for both.
  const names = [hostname, ...(hostname.startsWith("www.") ? [hostname.slice(4)] : [])];
  const [txts, a, cname, ns] = await Promise.all([Promise.all(names.map((n) => answers(look.txt(`_shopit-verify.${n}`)))), answers(look.a(hostname)), answers(look.cname(hostname)), answers(look.ns(names.at(-1)!))]);
  const [ip, target] = [getEdgeIp(), getEdgeCname()];
  const owned = txts.some((t) => t?.some((x) => x.trim() === token)) ? true : txts.includes(null) ? null : false;
  // Exactly our address: another server next to ours would get some of the visitors (DD-02).
  const byCname = cname?.includes(target) ?? false;
  const byAddress = ip !== null && a !== null && a.length > 0 && a.every((x) => x === ip);
  const routed = byCname || byAddress ? true : a === null || cname === null ? null : false;
  const registrar = detectRegistrarFromNs(ns ?? []);
  const hints: string[] = [];
  if (routed === false) {
    if (registrar === "Cloudflare") hints.push('In Cloudflare set the record to "DNS only" (grey cloud).');
    if ((a?.length ?? 0) > 1) hints.push("There is more than one A record. Keep only ours.");
    if (isRootDomain(hostname) && !ip && !byCname) hints.push("Root domains can be connected as soon as Shopit has its fixed address. Use the www address until then.");
  }
  return { owned, routed, registrar, found: [...(cname ?? []).map((c) => `CNAME ${c}`), ...(a ?? []).map((x) => `A ${x}`)].slice(0, 6), hints };
}

/** A real HTTPS handshake with our own server for this name. The first one makes the server fetch the certificate. */
export function readCertificate(hostname: string, timeoutMs = 25_000): Promise<Date | null> {
  return new Promise((resolve) => {
    // Always to our own address, never to where the name of a merchant points.
    const socket = connect({ host: getEdgeIp() ?? getEdgeCname(), port: 443, servername: hostname, rejectUnauthorized: true }, () => {
      const until = Date.parse(socket.getPeerCertificate().valid_to);
      socket.destroy();
      resolve(Number.isNaN(until) ? null : new Date(until));
    });
    socket.setTimeout(timeoutMs, () => socket.destroy(new Error("timeout")));
    socket.on("error", () => resolve(null));
  });
}
