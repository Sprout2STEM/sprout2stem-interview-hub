import type { Metadata } from "next";
import { DeviceCheck } from "./device-check";
import { requireApplicant } from "@/lib/auth/viewer";

export const metadata: Metadata = { title: "Test your camera and microphone" };

export default async function DeviceCheckPage() {
  await requireApplicant();
  return (
    <div>
      <h1 className="text-[2rem]">Test your camera and microphone</h1>
      <p className="mt-2 text-ink-2">
        Do this a day or two before your interview, on the device you&apos;ll use. Nothing is recorded or sent anywhere — the test runs on your device.
      </p>
      <div className="mt-8"><DeviceCheck /></div>
    </div>
  );
}
