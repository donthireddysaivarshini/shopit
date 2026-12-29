"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { publishThemeAction, saveThemeDraftAction } from "@/lib/actions/theme-actions";
import type { ThemeDocument } from "@/templates/core/define";

export function ThemeDocumentEditor({ storeId, document, revision }: { storeId: string; document: ThemeDocument; revision: number }) {
  const router = useRouter();
  const [text, setText] = useState(() => JSON.stringify(document, null, 2));
  const [message, setMessage] = useState("");
  const [pending, start] = useTransition();
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-extrabold">Theme document (developers)</h1>
      <textarea aria-label="Theme document" value={text} onChange={(e) => setText(e.target.value)} rows={30} spellCheck={false} className="w-full border border-neutral-300 p-3 font-mono text-xs" />
      <div className="flex gap-3">
        <Button
          type="button"
          disabled={pending}
          onClick={() =>
            start(async () => {
              let parsed: unknown;
              try {
                parsed = JSON.parse(text);
              } catch {
                return setMessage("This is not valid JSON.");
              }
              const result = await saveThemeDraftAction(storeId, parsed, revision);
              setMessage(result.ok ? `Saved as revision ${result.revision}.` : [result.error, ...result.problems.map((p) => `${p.place} ${p.sectionId ?? ""}: ${p.message}`)].join("\n"));
              if (result.ok) router.refresh();
            })
          }
        >
          Save draft
        </Button>
        <Button type="button" variant="secondary" disabled={pending} onClick={() => start(async () => {
          const result = await publishThemeAction(storeId);
          setMessage(result.ok ? "Published." : result.error);
        })}>
          Publish
        </Button>
      </div>
      <pre role="status" className="text-xs whitespace-pre-wrap">{message}</pre>
    </div>
  );
}
