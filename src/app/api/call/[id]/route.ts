import { NextResponse } from "next/server";
import { z } from "zod";
import { personSecretHash } from "@/lib/call/keys";
import { withApplicant } from "@/lib/db/context";
import { isSameOrigin } from "@/lib/http";

/**
 * Relays the setup messages of an interview call (WebRTC). Browsers send audio and video directly
 * to each other; this only passes short messages between the people the database lets into the
 * call. Each request carries the person's id and secret (headers, or the body for the "leave" sent
 * as the page closes); the database checks them every time.
 */
const NO_STORE = { "Cache-Control": "no-store" };
const uuid = z.uuid();
const secret = z.string().min(20).max(100);
const description = z.object({ type: z.enum(["offer", "answer"]), sdp: z.string().min(1).max(15_000) });
const candidate = z.object({
  candidate: z.string().max(1_000),
  sdpMid: z.string().max(64).nullish(),
  sdpMLineIndex: z.number().int().min(0).max(64).nullish(),
  usernameFragment: z.string().max(256).nullish(),
});
const message = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("join"), to: z.uuid().nullish(), payload: z.object({ reply: z.boolean().optional() }).optional() }),
  z.object({ kind: z.literal("leave"), to: z.uuid().nullish(), person: z.uuid().optional(), secret: secret.optional() }),
  z.object({ kind: z.literal("offer"), to: z.uuid(), payload: description }),
  z.object({ kind: z.literal("answer"), to: z.uuid(), payload: description }),
  z.object({ kind: z.literal("candidate"), to: z.uuid(), payload: candidate }),
  // A reaction (lib/call/reactions.ts) rides along with the camera/microphone status, to everyone.
  // …and so does a raised hand.
  z.object({ kind: z.literal("media"), to: z.uuid().nullish(), payload: z.object({ audio: z.boolean(), video: z.boolean(), screen: z.boolean(), hand: z.boolean().optional(), reaction: z.enum(["clover", "sprout", "clap", "thumbs", "heart"]).optional() }) }),
  // Chat goes to everyone in the call; the database checks the length (1–500 after trimming) and pace.
  z.object({ kind: z.literal("chat"), to: z.null().optional(), payload: z.object({ text: z.string().max(2_000) }) }),
]);

function refusal(e: unknown) {
  const m = (e as Error).message ?? "";
  if (m.includes("not_authorized")) return NextResponse.json({ code: "not_in_call" }, { status: 403, headers: NO_STORE });
  if (m.includes("validation")) return NextResponse.json({ code: "invalid" }, { status: 400, headers: NO_STORE });
  if (m.includes("ended")) return NextResponse.json({ code: "ended" }, { status: 410, headers: NO_STORE });
  if (m.includes("rate_limited")) return NextResponse.json({ code: "slow_down" }, { status: 429, headers: NO_STORE });
  throw e;
}

// A held request ("wait=1") waits here for news, checking every 300 ms, for up to 20 seconds: setup
// messages and knocks arrive within a moment, with far fewer requests than asking every two seconds.
const HOLD_MS = 20_000;
const CHECK_MS = 300;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const call = uuid.safeParse((await ctx.params).id);
  const person = uuid.safeParse(req.headers.get("x-call-person"));
  const key = secret.safeParse(req.headers.get("x-call-secret"));
  const params = new URL(req.url).searchParams;
  const after = z.coerce.number().int().min(0).safeParse(params.get("after") ?? "0");
  const wait = params.get("wait") === "1";
  const seen = z.string().max(64).safeParse(params.get("stamp") ?? "");
  if (!call.success || !person.success || !key.success || !after.success || !seen.success) return NextResponse.json({ code: "invalid" }, { status: 400, headers: NO_STORE });
  const hash = personSecretHash(key.data);
  const news = () => withApplicant(null, (tx) =>
    tx<{ latest: string; stamp: string }[]>`select * from hub.call_news(${call.data}, ${person.data}, ${hash}, ${after.data})`).then((r) => r[0]!);
  try {
    if (wait) {
      const until = Date.now() + HOLD_MS;
      for (;;) {
        const n = await news();
        if (Number(n.latest) > after.data || n.stamp !== seen.data || Date.now() >= until || req.signal.aborted) break;
        await pause(CHECK_MS);
      }
    }
    const result = await withApplicant(null, async (tx) => {
      const [me] = await tx<{ state: string; kind: string; call_status: string; backup_url: string | null; people: unknown; locked: boolean; call_kind: string }[]>`
        select * from hub.call_me(${call.data}, ${person.data}, ${hash})`;
      const signals = await tx<{ id: string; from_person: string | null; kind: string; payload: unknown }[]>`
        select * from hub.call_fetch(${call.data}, ${person.data}, ${hash}, ${after.data})`;
      const [n] = await tx<{ stamp: string }[]>`select stamp from hub.call_news(${call.data}, ${person.data}, ${hash}, ${after.data})`;
      return { me: me!, signals, stamp: n!.stamp };
    });
    return NextResponse.json(
      {
        me: { state: result.me.state, kind: result.me.kind },
        call: { status: result.me.call_status, backup: result.me.backup_url, locked: result.me.locked, kind: result.me.call_kind },
        people: result.me.people,
        signals: result.signals.map((s) => ({ ...s, id: Number(s.id) })),
        stamp: result.stamp,
      },
      { headers: NO_STORE },
    );
  } catch (e) {
    return refusal(e);
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(req)) return NextResponse.json({ code: "forbidden" }, { status: 403 });
  const call = uuid.safeParse((await ctx.params).id);
  const body = message.safeParse(await req.json().catch(() => null));
  if (!call.success || !body.success) return NextResponse.json({ code: "invalid" }, { status: 400 });
  const msg = body.data;
  // A page that is closing can't set headers, so its "leave" carries the id and secret in the body.
  const person = uuid.safeParse(req.headers.get("x-call-person") ?? (msg.kind === "leave" ? msg.person : undefined));
  const key = secret.safeParse(req.headers.get("x-call-secret") ?? (msg.kind === "leave" ? msg.secret : undefined));
  if (!person.success || !key.success) return NextResponse.json({ code: "invalid" }, { status: 400 });
  const payload = msg.kind === "leave" ? {} : "payload" in msg ? msg.payload ?? {} : {};
  const to = "to" in msg ? msg.to ?? null : null;
  try {
    await withApplicant(null, (tx) =>
      tx`select hub.call_send(${call.data}, ${person.data}, ${personSecretHash(key.data)}, ${to}, ${msg.kind}, ${tx.json(payload as never)})`);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return refusal(e);
  }
}
