import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { WaitingRoom } from "./waiting-room";
import { requireApplicant } from "@/lib/auth/viewer";

export const metadata: Metadata = { title: "Waiting room" };

export default async function RoomPage({ params }: { params: Promise<{ id: string }> }) {
  await requireApplicant();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  return (
    <div>
      <h1 className="text-[2rem]">Waiting room</h1>
      <p className="mt-2 text-ink-2">Keep this page open. You&apos;ll be let in as soon as your interview panel is ready.</p>
      <div className="mt-8"><WaitingRoom interviewId={id} /></div>
    </div>
  );
}
