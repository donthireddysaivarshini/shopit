import { Fragment, createElement, type ReactNode } from "react";

/**
 * Minimal markdown-lite renderer: **bold**, *italic*, newlines → <br/>.
 * Builds React elements directly (no HTML string / dangerouslySetInnerHTML),
 * so it's inherently XSS-safe without a sanitizer dependency.
 */
export function renderRichText(text: string): ReactNode {
  const lines = text.split("\n");

  return lines.map((line, lineIndex) => {
    const parts = renderInline(line);
    return createElement(
      Fragment,
      { key: lineIndex },
      parts,
      lineIndex < lines.length - 1 ? createElement("br") : null
    );
  });
}

function renderInline(line: string): ReactNode[] {
  const tokens = line.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g).filter(Boolean);

  return tokens.map((token, i) => {
    if (token.startsWith("**") && token.endsWith("**")) {
      return createElement("strong", { key: i }, token.slice(2, -2));
    }
    if (token.startsWith("*") && token.endsWith("*")) {
      return createElement("em", { key: i }, token.slice(1, -1));
    }
    return token;
  });
}
