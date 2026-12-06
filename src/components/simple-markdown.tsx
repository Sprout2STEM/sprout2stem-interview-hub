import type { ReactNode } from "react";

type Block = { kind: "h2" | "h3" | "p"; text: string } | { kind: "ul"; items: string[] };

/** Splits the source into headings, lists and paragraphs, line by line (a heading never swallows the next line). */
export function parseSimpleMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  let list: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ kind: "p", text: para.join(" ") });
    if (list.length) blocks.push({ kind: "ul", items: list });
    para = [];
    list = [];
  };
  for (const raw of source.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) { flush(); continue; }
    if (line.startsWith("### ")) { flush(); blocks.push({ kind: "h3", text: line.slice(4) }); continue; }
    if (line.startsWith("## ")) { flush(); blocks.push({ kind: "h2", text: line.slice(3) }); continue; }
    if (line.startsWith("- ")) {
      if (para.length) flush();
      list.push(line.slice(2));
      continue;
    }
    if (list.length) flush();
    para.push(line);
  }
  flush();
  return blocks;
}

/**
 * Renders a deliberately tiny Markdown subset (## and ### headings, - lists, paragraphs, **bold**)
 * as React elements. No raw HTML is ever injected.
 */
export function SimpleMarkdown({ source }: { source: string }) {
  return (
    <div className="space-y-3">
      {parseSimpleMarkdown(source).map((b, i) => {
        if (b.kind === "h2") return <h2 key={i} className="pt-2 text-lg">{inline(b.text)}</h2>;
        if (b.kind === "h3") return <h3 key={i} className="pt-1 font-semibold">{inline(b.text)}</h3>;
        if (b.kind === "ul") return <ul key={i} className="list-disc space-y-1 pl-5">{b.items.map((t, j) => <li key={j}>{inline(t)}</li>)}</ul>;
        return <p key={i}>{inline(b.text)}</p>;
      })}
    </div>
  );
}

function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : part,
  );
}
