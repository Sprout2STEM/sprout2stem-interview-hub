"use client";

import { useRef, useState } from "react";
import { saveNote } from "../actions";
import { Textarea } from "@/components/ui";

export function NotesEditor({ interviewId, visibility, initial, label, hint }: {
  interviewId: string; visibility: "private" | "panel"; initial: string; label: string; hint: string;
}) {
  const [body, setBody] = useState(initial);
  const [status, setStatus] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const id = `note-${visibility}`;
  return (
    <div>
      <label htmlFor={id} className="block font-semibold">{label}</label>
      <p className="text-sm text-ink-3">{hint}</p>
      <Textarea id={id} className="mt-1.5 min-h-28" value={body} maxLength={10000}
        onChange={(e) => {
          const v = e.target.value;
          setBody(v);
          setStatus("Saving…");
          clearTimeout(timer.current);
          timer.current = setTimeout(async () => {
            const res = await saveNote({ interviewId, visibility, body: v });
            setStatus(res.error ?? "Saved");
          }, 900);
        }} />
      <p aria-live="polite" className="mt-1 text-sm text-ink-3">{status}</p>
    </div>
  );
}
