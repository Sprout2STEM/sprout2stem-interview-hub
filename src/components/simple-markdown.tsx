import type { ReactNode } from "react";

/**
 * Renders a deliberately tiny Markdown subset (## headings, - lists, paragraphs, **bold**) as
 * React elements. No raw HTML is ever injected.
 */
export function SimpleMarkdown({ source }: { source: string }) {
  const blocks = source.replace(/\r\n/g, "\n").split(/\n{2,}/);
  return (
    <div className="space-y-3">
      {blocks.map((block, i) => {
        const trimmed = block.trim();
        if (trimmed.startsWith("## ")) return <h2 key={i} className="pt-2 text-lg">{inline(trimmed.slice(3))}</h2>;
        if (trimmed.startsWith("### ")) return <h3 key={i} className="pt-1 font-semibold">{inline(trimmed.slice(4))}</h3>;
        const lines = trimmed.split("\n");
        if (lines.every((l) => l.trim().startsWith("- "))) {
          return (
            <ul key={i} className="list-disc space-y-1 pl-5">
              {lines.map((l, j) => <li key={j}>{inline(l.trim().slice(2))}</li>)}
            </ul>
          );
        }
        return <p key={i}>{inline(trimmed.replace(/\n/g, " "))}</p>;
      })}
    </div>
  );
}

function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : part,
  );
}
