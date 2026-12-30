/** Stand-in for "next/headers" in tests that call server actions: one browser on one host. */
export const cookieJar = new Map<string, string>();
const requestHeaders = new Map<string, string>([["host", "localhost:3000"]]);

export function visitStore(subdomain: string): void {
  requestHeaders.set("host", `${subdomain}.localhost:3000`);
}

export function visitHost(host: string): void {
  requestHeaders.set("host", host);
}

export function useBrowser(userAgent: string): void {
  requestHeaders.set("user-agent", userAgent);
}

export const nextHeadersMock = {
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name)! } : undefined),
    set: (name: string, value: string) => void cookieJar.set(name, value),
    delete: (name: string) => void cookieJar.delete(name),
  }),
  headers: async () => new Headers([...requestHeaders]),
};
