/**
 * Two ways to see a store with its unpublished draft (ADR-013):
 * A. /preview/<storeId>/... on the dashboard host, for signed-in members of the store.
 * B. A private link to the store's own host. Its signed key becomes a cookie there; it ends after
 *    24 hours, or at once when the merchant revokes all links.
 * The internal store parameters are honoured only after getStoreByParam has checked the member or the cookie.
 */
const MEMBER_PREFIX = "__preview__";
const SHARED_PREFIX = "__shared__";

export const toPreviewParam = (storeId: string): string => `${MEMBER_PREFIX}${storeId}`;
export const toSharedPreviewParam = (storeId: string): string => `${SHARED_PREFIX}${storeId}`;
export const isSharedPreviewParam = (param: string): boolean => param.startsWith(SHARED_PREFIX);
export const isPreviewParam = (param: string): boolean => param.startsWith(MEMBER_PREFIX) || isSharedPreviewParam(param);
export const previewStoreId = (param: string): string => param.slice(isSharedPreviewParam(param) ? SHARED_PREFIX.length : MEMBER_PREFIX.length);

/** Dashboard-host path of the preview of one storefront page. */
export function previewPath(storeId: string, path = "/"): string {
  const clean = path.startsWith("/") ? path : `/${path}`;
  return clean === "/" ? `/preview/${storeId}` : `/preview/${storeId}${clean}`;
}
