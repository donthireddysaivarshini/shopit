"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { isMessage, type ToEditor, type ToPreview } from "@/templates/core/preview-messages";

/** Only in the preview for the team, inside the frame of the editor. */
export function PreviewBridge() {
  const router = useRouter();
  useEffect(() => {
    if (window.parent === window) return;
    // The editor says itself that this is a preview; the black line would only be in the way.
    document.documentElement.dataset.inEditor = "";
    const tell = (message: ToEditor) => window.parent.postMessage(message, window.location.origin);
    const root = () => document.querySelector<HTMLElement>("[data-template]");

    const listen = (event: MessageEvent) => {
      if (!isMessage<ToPreview>(event, ["design:css", "design:refresh", "design:show"])) return;
      if (event.data.type === "design:css") for (const [name, value] of Object.entries(event.data.css)) if (name.startsWith("--")) root()?.style.setProperty(name, value);
      if (event.data.type === "design:refresh") router.refresh();
      if (event.data.type === "design:show") document.querySelector(`[data-section="${CSS.escape(event.data.sectionId)}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    };
    let selected: string | null = null;
    const select = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const section = target?.closest("[data-section]")?.getAttribute("data-section");
      if (!section) return;
      // The first click on a section only selects it; clicking it again follows its link. Menus always work.
      if (section !== selected && target?.closest("main") && target.closest("a[href]")) {
        event.preventDefault();
        event.stopPropagation();
      }
      selected = section;
      tell({ type: "design:select", sectionId: section });
    };
    window.addEventListener("message", listen);
    document.addEventListener("click", select, true);
    tell({ type: "design:ready" });
    return () => {
      window.removeEventListener("message", listen);
      document.removeEventListener("click", select, true);
    };
  }, [router]);
  return null;
}
