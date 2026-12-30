"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { saveThemeDraftAction } from "@/lib/actions/theme-actions";
import type { ThemeDocument } from "@/templates/core/define";
import type { ThemeProblem } from "@/templates/core/document";
import { isMessage, type ToEditor, type ToPreview } from "@/templates/core/preview-messages";
import { globalStyle } from "@/templates/fashion/css";
import type { FashionGlobals } from "@/templates/fashion/manifest";

export type SaveState = "saved" | "waiting" | "saving" | "failed" | "conflict";
export const SAVE_TEXT: Record<SaveState, string> = { saved: "Saved", waiting: "Not saved yet", saving: "Saving...", failed: "Not saved", conflict: "Not saved" };
const AUTOSAVE_MS = 1000;
const cssOf = (doc: ThemeDocument) => globalStyle(doc.settings as unknown as FashionGlobals) as Record<string, string>;

/**
 * Keeps one design document, its saved draft and the preview frame the same. The frame is the real shop
 * (/preview/<store>), so there is no second drawing of it anywhere. Used by the editor and the setup wizard.
 */
export function useThemeDraft({ storeId, doc, savedDocument, savedRevision, onChanged, onProblems }: {
  storeId: string;
  doc: ThemeDocument;
  savedDocument: ThemeDocument;
  savedRevision: number;
  onChanged: () => void;
  onProblems: (problems: ThemeProblem[], message: string | null) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [save, setSave] = useState<SaveState>("saved");
  // What the server has, and what is on its way. Refs, because a save can end after the next change.
  const revision = useRef(savedRevision);
  const stored = useRef(savedDocument);
  const latest = useRef(doc);
  const running = useRef<Promise<boolean> | null>(null);
  const report = useRef({ onChanged, onProblems });
  useEffect(() => void (report.current = { onChanged, onProblems }));

  const tell = useCallback((m: ToPreview) => frame.current?.contentWindow?.postMessage(m, window.location.origin), []);

  /** Saves the newest state; saves never overlap. True when the server has everything. */
  const flush = useCallback(async (): Promise<boolean> => {
    if (running.current) await running.current;
    if (stored.current === latest.current) return true;
    const work = (async () => {
      const sending = latest.current;
      setSave("saving");
      const result = await saveThemeDraftAction(storeId, sending, revision.current).catch(() => null);
      if (result?.ok) {
        revision.current = result.revision;
        stored.current = sending;
        setSave(latest.current === sending ? "saved" : "waiting");
        report.current.onProblems([], null);
        tell({ type: "design:refresh" });
        return true;
      }
      if (result && result.code === "CONFLICT") {
        setSave("conflict");
        return false;
      }
      report.current.onProblems(result?.problems ?? [], result ? result.error : "Not saved. Check your connection.");
      setSave("failed");
      return false;
    })();
    running.current = work;
    const done = await work;
    if (running.current === work) running.current = null;
    return done;
  }, [storeId, tell]);

  useEffect(() => {
    latest.current = doc;
    // Colours, fonts and corners change at once in the preview, without asking the server (TC-05).
    tell({ type: "design:css", css: cssOf(doc) });
    if (doc === stored.current || save === "conflict") return;
    setSave("waiting");
    report.current.onChanged();
    const timer = setTimeout(() => void flush(), AUTOSAVE_MS);
    return () => clearTimeout(timer);
    // "save" is left out on purpose: its change must not plan another save.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, flush, tell]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => stored.current !== latest.current && e.preventDefault();
    const ready = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || !isMessage<ToEditor>(event, ["design:ready"])) return;
      tell({ type: "design:css", css: cssOf(latest.current) });
    };
    window.addEventListener("beforeunload", warn);
    window.addEventListener("message", ready);
    return () => {
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("message", ready);
    };
  }, [tell]);

  /** The server sent another state, for example an earlier version. */
  const adopt = useCallback((document: ThemeDocument, newRevision: number) => {
    stored.current = document;
    latest.current = document;
    revision.current = newRevision;
    setSave("saved");
  }, []);

  /** After a conflict: replaces what the other person saved. */
  const keepMine = useCallback(async (): Promise<boolean> => {
    // The refusal names the state that is saved now; the next save then replaces exactly that state.
    const probe = await saveThemeDraftAction(storeId, latest.current, revision.current).catch(() => null);
    if (!probe) return false;
    if (probe.revision !== undefined) revision.current = probe.revision;
    if (probe.ok) stored.current = latest.current;
    setSave(probe.ok ? "saved" : "waiting");
    return flush();
  }, [storeId, flush]);

  /** Before loading the page again without the own changes. */
  const giveUp = useCallback(() => void (stored.current = latest.current), []);

  return { frame, save, flush, tell, adopt, keepMine, giveUp };
}
