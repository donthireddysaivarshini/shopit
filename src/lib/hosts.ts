export type HostClass =
  | { kind: "marketing"; hostname: string }
  | { kind: "app"; hostname: string }
  | { kind: "admin"; hostname: string }
  | { kind: "auth"; hostname: string }
  | { kind: "api"; hostname: string }
  | { kind: "store_subdomain"; hostname: string; subdomain: string }
  | { kind: "custom_domain"; hostname: string };

export function normalizeHost(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .split("/")[0]
    .split(":")[0]
    .replace(/\.+$/, "");
}

export function getPlatformRootDomain(): string {
  return normalizeHost(process.env.NEXT_PUBLIC_ROOT_DOMAIN || "localhost:3000") || "localhost";
}

export function getStoreRootDomain(): string {
  return normalizeHost(process.env.STORE_ROOT_DOMAIN || process.env.NEXT_PUBLIC_ROOT_DOMAIN || "localhost:3000") || "localhost";
}

export function classifyHost(rawHost: string | null | undefined): HostClass {
  const hostname = normalizeHost(rawHost);
  const root = getPlatformRootDomain();
  const storeRoot = getStoreRootDomain();

  if (!hostname || hostname === root || hostname === `www.${root}` || hostname === "localhost" || hostname === "127.0.0.1") {
    return { kind: "marketing", hostname: hostname || root };
  }

  if (hostname === `app.${root}`) return { kind: "app", hostname };
  if (hostname === `admin.${root}`) return { kind: "admin", hostname };
  if (hostname === `auth.${root}`) return { kind: "auth", hostname };
  if (hostname === `api.${root}`) return { kind: "api", hostname };

  if (hostname.endsWith(`.${storeRoot}`)) {
    const sub = hostname.slice(0, -(storeRoot.length + 1));
    if (sub && !sub.includes(".")) {
      return { kind: "store_subdomain", hostname, subdomain: sub };
    }
  }

  if (hostname.endsWith(".localhost")) {
    const sub = hostname.slice(0, -".localhost".length);
    if (sub && !sub.includes(".")) {
      return { kind: "store_subdomain", hostname, subdomain: sub };
    }
  }

  return { kind: "custom_domain", hostname };
}

export function isStoreHost(cls: HostClass): boolean {
  return cls.kind === "store_subdomain" || cls.kind === "custom_domain";
}

export function isPlatformHost(cls: HostClass): boolean {
  return !isStoreHost(cls);
}
