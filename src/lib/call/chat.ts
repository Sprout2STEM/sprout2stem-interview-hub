/**
 * Chat inside an interview call. Messages are plain text; web links (http and https only) become
 * clickable. Nothing else is ever turned into a link, so a message can't run code.
 */
export interface ChatMessage {
  id: string;
  from: string;
  name: string;
  text: string;
  /** When it arrived in this browser (ms). */
  at: number;
  mine: boolean;
}

export const CHAT_MAX = 500;

const LINK = /https?:\/\/[^\s<>"]+/g;
const TRAILING = /[).,;:!?'\]]+$/;

export function splitLinks(text: string): { text: string; href?: string }[] {
  const parts: { text: string; href?: string }[] = [];
  let at = 0;
  for (const m of text.matchAll(LINK)) {
    const raw = m[0];
    const tail = raw.match(TRAILING)?.[0] ?? "";
    const url = tail ? raw.slice(0, -tail.length) : raw;
    const start = m.index ?? 0;
    if (start > at) parts.push({ text: text.slice(at, start) });
    parts.push({ text: url, href: url });
    at = start + url.length;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  // Join neighbouring plain pieces (a link's trailing punctuation and what follows it).
  return parts.reduce<{ text: string; href?: string }[]>((out, p) => {
    const last = out[out.length - 1];
    if (last && !last.href && !p.href) last.text += p.text;
    else out.push({ ...p });
    return out;
  }, []);
}
