"use client";

import { SimpleMarkdown } from "./simple-markdown";

export function SimpleMarkdownClient({ source }: { source: string }) {
  return <SimpleMarkdown source={source} />;
}
