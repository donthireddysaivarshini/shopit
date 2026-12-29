import { lookup } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";

/** Addresses inside our own network or machine. A merchant's link must never reach them. */
const blocked = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(net, bits, "ipv4");
// Only 2000::/3 is public in IPv6, minus the ranges that wrap an IPv4 address.
const publicV6 = new BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");
const wrappedV6 = new BlockList();
wrappedV6.addSubnet("2001::", 32, "ipv6");
wrappedV6.addSubnet("2002::", 16, "ipv6");

export function isPublicAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return !blocked.check(address, "ipv4");
  if (version === 6) return publicV6.check(address, "ipv6") && !wrappedV6.check(address, "ipv6");
  return false;
}

const REFUSED = "The address is not a public website.";

/** Checked at the moment of connecting, so a name cannot point elsewhere after a first check. */
const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "", 0);
    if (addresses.length === 0 || !addresses.every((a) => isPublicAddress(a.address))) return callback(new Error(REFUSED), "", 0);
    if (options.all) callback(null, addresses);
    else callback(null, addresses[0].address, addresses[0].family);
  });
};

function request(url: URL, maxBytes: number, timeoutMs: number): Promise<{ redirect: string } | { body: Buffer }> {
  return new Promise((resolve, reject) => {
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (!["http:", "https:"].includes(url.protocol) || url.username || (isIP(host) && !isPublicAddress(host))) {
      reject(new Error(REFUSED));
      return;
    }
    const req = (url.protocol === "https:" ? https : http).get(url, { lookup: publicLookup, headers: { accept: "image/*" } }, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        resolve({ redirect: res.headers.location });
        return;
      }
      if (status !== 200) {
        res.resume();
        reject(new Error(`The website answered with error ${status}.`));
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBytes) req.destroy(new Error(`The file is larger than ${Math.round(maxBytes / 1024 / 1024)} MB.`));
        else chunks.push(chunk);
      });
      res.on("end", () => resolve({ body: Buffer.concat(chunks) }));
      res.on("error", reject);
    });
    const timer = setTimeout(() => req.destroy(new Error("The website did not answer in time.")), timeoutMs);
    req.on("close", () => clearTimeout(timer));
    req.on("error", reject);
  });
}

/** Downloads a file from the public internet; every redirect is checked like the first address. */
export async function fetchPublicFile(address: string, maxBytes: number, timeoutMs = 10_000): Promise<Buffer> {
  let url = new URL(address);
  for (let hop = 0; hop <= 3; hop++) {
    const result = await request(url, maxBytes, timeoutMs);
    if ("body" in result) return result.body;
    url = new URL(result.redirect, url);
  }
  throw new Error("The address redirects too often.");
}
