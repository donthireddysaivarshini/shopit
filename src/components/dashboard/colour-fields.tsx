"use client";

import { useState } from "react";
import { parseHex, parseRgb, toRgb } from "@/lib/catalog/colour";

const field = "mt-1 block min-h-10 w-full rounded-lg border border-neutral-300 bg-white px-2.5 text-sm focus:border-neutral-900 focus:outline-none aria-invalid:border-red-700";

/** One colour in three ways: picked by eye, as HEX and as RGB. A change in one shows in the others. */
export function ColourFields({ name, hex, onChange }: { name: string; /** Empty: not chosen yet. */ hex: string; onChange: (hex: string) => void }) {
  // What is being typed is kept until it is a whole colour; the other fields follow the last good one.
  const [typing, setTyping] = useState<{ in: "hex" | "rgb"; text: string } | null>(null);
  const read = { hex: parseHex, rgb: parseRgb };
  const wrong = typing !== null && typing.text.trim() !== "" && read[typing.in](typing.text) === null;
  const text = { hex: hex.toUpperCase(), rgb: hex ? toRgb(hex) : "" };
  const input = (kind: "hex" | "rgb", label: string, example: string) => (
    <label className="text-xs text-neutral-700">{label}
      <input
        className={field} aria-label={`${label} of ${name}`} placeholder={example} spellCheck={false} autoComplete="off" maxLength={24} aria-invalid={wrong && typing.in === kind}
        value={typing?.in === kind ? typing.text : text[kind]}
        onChange={(e) => {
          setTyping({ in: kind, text: e.target.value });
          const colour = read[kind](e.target.value);
          if (colour) onChange(colour);
        }}
        onBlur={() => !wrong && setTyping(null)}
        onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
      />
    </label>
  );
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[4rem_1fr_1.3fr] items-end gap-3">
        <label className="text-xs text-neutral-700">Pick
          <input type="color" aria-label={`Colour shown for ${name}`} value={hex || "#ffffff"} onChange={(e) => {
            setTyping(null);
            onChange(e.target.value);
          }} className="mt-1 block h-10 w-16 cursor-pointer rounded-lg border border-neutral-300 bg-white p-1" />
        </label>
        {input("hex", "HEX", "#722F37")}
        {input("rgb", "RGB", "114, 47, 55")}
      </div>
      {wrong && <p role="alert" className="text-xs text-red-800">{typing.in === "hex" ? "A HEX colour has 6 letters or numbers, for example #722F37." : "RGB has three numbers from 0 to 255, for example 114, 47, 55."}</p>}
      {!hex && !wrong && <p className="text-xs text-neutral-700">No colour chosen yet. Shoppers see the name on a button until you choose one.</p>}
    </div>
  );
}
