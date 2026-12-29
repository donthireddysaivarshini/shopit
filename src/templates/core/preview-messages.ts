/** What the editor and the shop inside its frame tell each other. Both are on the same host. */
export type ToPreview =
  | { type: "design:css"; css: Record<string, string> }
  | { type: "design:refresh" }
  | { type: "design:show"; sectionId: string };
export type ToEditor = { type: "design:select"; sectionId: string } | { type: "design:ready" };

export function isMessage<T extends { type: string }>(event: MessageEvent, types: readonly T["type"][]): event is MessageEvent<T> {
  return event.origin === window.location.origin && typeof event.data === "object" && event.data !== null && types.includes(event.data.type);
}
