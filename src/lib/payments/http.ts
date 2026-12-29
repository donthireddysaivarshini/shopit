/** The provider refused the keys. The merchant has to look at the connection (AC-PAY-08). */
export class GatewayAuthError extends Error {}
/** The provider answered and said no; trying the same again does not help. */
export class GatewayRejectedError extends Error {}

/**
 * One call to a payment provider: at most 10 seconds (PO-PAY-02). Messages never hold keys or the
 * answer, because they can reach logs. Every other problem means "could not check", never "failed".
 */
export async function gatewayFetch<T>(name: string, url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
  if (res.status === 401 || res.status === 403) throw new GatewayAuthError(`${name}: the keys were refused.`);
  if (res.status >= 400 && res.status < 500 && ![408, 409, 429].includes(res.status)) throw new GatewayRejectedError(`${name}: the request was refused (HTTP ${res.status}).`);
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  return (await res.json()) as T;
}
