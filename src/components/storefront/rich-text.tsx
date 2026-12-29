import type { ReactNode } from "react";

/**
 * Merchant text: paragraphs, "## heading", "- list", "1. list", "> quote", **bold**, *italic* and
 * [link](address). The result is made of React elements and never of HTML text, so a <script> in the
 * text is shown as text, and a link to anything but a web, mail or phone address stays plain text.
 */
const INLINE = /(\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[[^\]\n]+\]\([^()\s]+\))/g;
const SAFE_LINK = /^(https?:\/\/|mailto:|tel:|\/(?!\/)|#)/i;

function inline(text: string): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) return <em key={i}>{part.slice(1, -1)}</em>;
    const link = part.match(/^\[([^\]]+)\]\(([^()\s]+)\)$/);
    if (!link) return part;
    if (!SAFE_LINK.test(link[2])) return link[1];
    const outside = /^https?:/i.test(link[2]);
    return (
      <a key={i} href={link[2]} className="underline underline-offset-2" {...(outside ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
        {link[1]}
      </a>
    );
  });
}

const lines = (text: string): ReactNode[] => text.split("\n").flatMap((line, i) => (i === 0 ? inline(line) : [<br key={`br-${i}`} />, ...inline(line)]));

export function RichText({ text, className }: { text: string; className?: string }) {
  // A heading or the start of a list also ends a paragraph, as people expect while typing.
  const blocks = text
    .replace(/\r\n?/g, "\n")
    .replace(/^(#{1,3} .*)$/gm, "\n$1\n")
    .replace(/([^\n])\n(?=(?:[-*•] |\d+[.)] ))/g, (all, before: string, offset: number, whole: string) => {
      const lineStart = whole.lastIndexOf("\n", offset) + 1;
      return /^(?:[-*•] |\d+[.)] )/.test(whole.slice(lineStart)) ? all : `${before}\n\n`;
    })
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);
  return (
    <div className={className ?? "space-y-4 leading-relaxed"}>
      {blocks.map((block, i) => {
        const heading = block.match(/^(#{1,3}) (.+)$/);
        if (heading) return heading[1].length < 3 ? <h2 key={i} className="pt-2 text-[1.25em] font-semibold">{inline(heading[2])}</h2> : <h3 key={i} className="pt-1 font-semibold">{inline(heading[2])}</h3>;
        const rows = block.split("\n");
        if (rows.every((row) => /^[-*•] /.test(row))) return <ul key={i} className="list-disc space-y-1 pl-5">{rows.map((row, n) => <li key={n}>{inline(row.slice(2))}</li>)}</ul>;
        if (rows.every((row) => /^\d+[.)] /.test(row))) return <ol key={i} className="list-decimal space-y-1 pl-5">{rows.map((row, n) => <li key={n}>{inline(row.replace(/^\d+[.)] /, ""))}</li>)}</ol>;
        if (rows.every((row) => /^> ?/.test(row))) return <blockquote key={i} className="border-l-2 border-current pl-4 italic">{lines(rows.map((r) => r.replace(/^> ?/, "")).join("\n"))}</blockquote>;
        return <p key={i}>{lines(block)}</p>;
      })}
    </div>
  );
}
