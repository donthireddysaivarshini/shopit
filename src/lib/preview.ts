/**
 * Merchant preview (ADR-013): /preview/<storeId>/... on the dashboard host shows the store
 * with its unpublished draft. The internal store parameter is only honoured after
 * getStoreByParam has checked that the signed-in user is a member of the store.
 */
const PREVIEW_PARAM_PREFIX = "__preview__";

export function toPreviewParam(storeId: string): string {
  return `${PREVIEW_PARAM_PREFIX}${storeId}`;
}

export function isPreviewParam(param: string): boolean {
  return param.startsWith(PREVIEW_PARAM_PREFIX);
}

export function previewStoreId(param: string): string {
  return param.slice(PREVIEW_PARAM_PREFIX.length);
}

/** Dashboard-host path of the preview of one storefront page. */
export function previewPath(storeId: string, path = "/"): string {
  const clean = path.startsWith("/") ? path : `/${path}`;
  return clean === "/" ? `/preview/${storeId}` : `/preview/${storeId}${clean}`;
}
