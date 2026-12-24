# Futuristic pod, meeting links, call upgrades: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the soil cut-away time-lapse with a futuristic growth pod (still scroll-driven), add Sprout2STEM meeting links, and upgrade the Hub's calls (faster, steadier, more features) at no cost.

**Architecture:** Blender scene `art/blender/pod.py` (same `--grow` contract and BEATS output as grow.py) → `scripts/build-grow.mjs` (plate + plant strips) → `grow-scene.tsx` restyled as a holographic readout. Calls keep the peer-to-peer engine (`src/lib/call/session.ts`); the relay (`/api/call/[id]`) gains a held request ("long poll") so setup messages arrive within ~0.3 s. Meetings are `hub.open_calls` rows with no request, joined through a named link (`/m/<slug>`) as guests who knock.

**Tech Stack:** Next.js 16 (App Router, server actions), Postgres (Neon, security-definer functions in `db/migrations`), WebRTC, Blender 5.3 Cycles, sharp, Playwright, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-17-future-pod-meetings-calls-design.md`

## Global Constraints

- No extra cost: no paid service, no hosted video; video stays browser-to-browser.
- Strict CSP: styles only via CSSOM/classes, no `style=`; no zod in client components; any new script source must be same-origin.
- Nothing moves with reduced motion; the scene's still pictures stay for reduced motion, data saver and no script.
- Live database changes go through a new migration (`db/migrations/0023_…sql`), applied live after a backup (owner approved: "full permission… put it live").
- No captions and no recording (applicants are 13–17).
- Commits as the previous commit's author, ending with the Co-Authored-By line.

## Review Focus

1. A meeting link opened after the meeting is ended or deleted → "This meeting has ended", never a broken page.
2. A locked room → new knocks are refused with "The room is locked", people already in are unaffected.
3. A removed person reloading their page → they're out ("You're no longer in this call"), and their old secret can't send.
4. The held poll on a slow network → the page still gets every message in order (no message skipped when the hold times out).
5. Switching the camera or microphone mid-call → the others keep seeing/hearing the new device without reconnecting.

---

### Task 1: The growth pod scene (Blender)

**Files:** Create `art/blender/pod.py`; modify `scripts/build-grow.mjs` (only if the measured strip changes), `src/lib/grow.ts` (`STRIP`, `ANCHOR` if needed).

- [ ] Write `pod.py` from grow.py's growth logic (seed, roots, shoot, leaves, flower, same `--grow/--width/--samples/--out/--off`, same camera and `BEATS` print) with the new world: dark lab, glass gel chamber (transparent surface + tinted volume, no refraction so BEATS stay true), roots emitting cyan, side roots stepping like circuit traces with glowing nodes, light pulses travelling down the roots and up the stem (driven by `--grow`), amber seed capsule, floating holographic rings at the gel's top, leaves with faintly glowing veins, background wall of glowing plant cells and out-of-focus cyan/amber lights. Everything that changes with `--grow` stays inside the plant's strip.
- [ ] Test renders at 960 wide for G = 0, 0.3, 0.6, 1; fix what reads badly.
- [ ] Render 96 frames at 2560 × 1440 and the 8K bloom in the background (keep the computer awake).
- [ ] Measure the changing area across frames (frame 0 vs 95, and the union of all); set `STRIP` in `src/lib/grow.ts` and `build-grow.mjs` to cover it with margin; `tests/unit/grow.test.ts` keeps passing (whole pixels at both scales).
- [ ] Build: `node scripts/build-grow.mjs <frames>`.

### Task 2: The scroll scene, holographic

**Files:** Modify `src/components/cinema/grow-scene.tsx`, `src/app/globals.css`; test `tests/e2e/grow.spec.ts`.

- [ ] Captions become readouts: a small `STAGE 01/04` line above each label, a live `GROWTH 64%` readout (`data-growth` on the section, whole percent), cyan leader lines with a soft glow and a pulsing ring at the beat point; drifting motes of light on the life canvas (static with reduced motion: not drawn).
- [ ] e2e: `data-growth` goes 0 → 100 across the scroll; everything in the existing grow spec still holds.

### Task 3: Faster, steadier calls (relay + engine)

**Files:** Create `db/migrations/0023_meetings_and_call_upgrades.sql` (shared with Tasks 4–6); modify `src/app/api/call/[id]/route.ts`, `src/lib/call/session.ts`; create `src/lib/call/quality.ts`; tests `tests/unit/call-quality.test.ts`, `tests/e2e/call.spec.ts`.

- [ ] SQL `hub.call_news(p_call uuid, p_person uuid, p_secret_hash text, p_after bigint) returns table (latest bigint, stamp text)`: checks the secret without touching `last_seen_at`; `latest` = newest signal id this person may read, `stamp` = md5 of the visible people list (id, state) as `call_me` shows it.
- [ ] GET `?wait=1`: answer at once if there is news, else check `call_news` every 300 ms for up to 20 s, then answer in full (same JSON as now). The client polls again as soon as an answer arrives (no 2 s gaps); on a network error it waits 1 s.
- [ ] `quality.ts`: `bars(stats: { rttMs: number | null; lossPct: number | null }): 0 | 1 | 2 | 3` (3: rtt < 150 and loss < 2; 2: rtt < 300 and loss < 5; 1: else when connected; 0: no data). Unit-tested at each boundary.
- [ ] Session: every 2 s `getStats` per peer → `RemoteTile.bars`; a connection "disconnected" for 4 s gets `restartIce()` (failed still rebuilds, as now); `setDevice(kind: "audioinput" | "videoinput", deviceId: string)` swaps the local track and `replaceTrack`s every sender; sender bitrate: 2 people → 2.5 Mbps at full size, 3–4 → 900 kbps.
- [ ] e2e: two people connect; the second one's tile is live within 4 s of admitting (was ~2–5 s).

### Task 4: Call features

**Files:** Modify `src/components/call/meet-call.tsx`, `parts.tsx`, `pre-join.tsx`, `src/lib/call/session.ts`, the API route's message schema, `globals.css`; create `src/components/call/call-settings.tsx`, `src/components/call/interview-panel.tsx`, `src/lib/call/blur.ts`; SQL in 0023; tests in `tests/e2e/call-features.spec.ts`.

- [ ] Raise hand (✋ on the tile and in People, ordered by who raised first; payload `hand: boolean` on the `media` message).
- [ ] Pin (click a tile's pin: it fills the stage, the rest in a strip) and a Grid / Speaker view switch in the menu; Speaker shows whoever spoke last.
- [ ] Pop-out video (picture-in-picture of the pinned or speaking person), where the browser supports it.
- [ ] Keyboard shortcuts: Ctrl/⌘+D microphone, Ctrl/⌘+E camera, Ctrl/⌘+Alt+H hand; listed in the menu.
- [ ] Settings panel: camera, microphone and speaker choice (speaker where `setSinkId` exists), Noise cleanup (on by default: noiseSuppression, echoCancellation, autoGainControl, voiceIsolation where supported), Background blur (on-device segmentation; off by default), signal bars per tile.
- [ ] Admin tools (team kind only, enforced in SQL): Mute everyone (`hub.admin_call_mute_all` → a `mute` signal to everyone; each client turns its microphone off and says "The team muted you"), Remove (`hub.admin_call_remove` → state `left` + `removed` signal; their old secret is refused), Lock (`hub.admin_call_lock(p_session, p_call, p_locked)`; knocking functions refuse with `locked:`).
- [ ] A soft chime (Web Audio, no file) when someone starts waiting.
- [ ] Interview panel (team, interview calls only): the department's questions (from `hub.admin_request_kit`) with a start/pause timer per question; private notes (`hub.request_call_notes`, one per request and author name, saved as you type with a short pause, shown on the request page); the scorecard (`ScorecardForm`) in the panel.
- [ ] e2e: hand shows for the other person; pin changes the layout; lock refuses a knock; remove sends the person out; mute-all turns the other microphone off; notes saved in the call show on the request page.

### Task 5: Meeting links

**Files:** SQL in 0023 (`open_calls.request_id` nullable; `kind`, `slug`, `agenda`, `starts_at` columns; functions `admin_create_meeting`, `admin_meetings`, `admin_delete_meeting`, `meeting_info(slug)`, `meeting_ask_to_join(slug, secret_hash, name)`; existing call functions handle a call with no request); create `src/app/admin/(main)/meetings/page.tsx`, `actions.ts`, `meeting-row.tsx`, `src/app/m/[slug]/page.tsx`, `src/app/m/[slug]/meeting-call.tsx`, `src/app/m/[slug]/calendar.ics/route.ts`, `src/lib/meetings/slug.ts`; modify the admin nav, `src/app/admin/calls/[id]/page.tsx`; tests `tests/unit/meeting-slug.test.ts`, `tests/e2e/meetings.spec.ts`.

- [ ] `slug.ts`: `meetingSlug(name: string, random: string): string` → lower-case words joined by `-`, max 40 chars, plus `-` and 5 random base-32 characters; `isMeetingSlug(s: string): boolean` (`^[a-z0-9-]{3,60}$`). Unit-tested ("Robotics Weekly!" → `robotics-weekly-xxxxx`; empty/emoji-only names → `meeting-xxxxx`).
- [ ] Admin **Meetings** page: New meeting (name required ≤ 80, date and time optional in the chapter's time zone, agenda optional ≤ 500); list with link, Copy, Email it (to an address), QR code (SVG made on the server with the `qrcode` package), Add to calendar (.ics), Join, End meeting (confirm), Delete (confirm).
- [ ] `/m/<slug>`: branded "Ready to join?" with the meeting's name, time and agenda, name box, camera preview, **Ask to join** → waiting → call as a guest. Ended/unknown → "This meeting has ended" / not found.
- [ ] `/admin/calls/<id>` works for a meeting (back link to Meetings; no booking-time check; no interview panel).
- [ ] e2e: create a meeting, open its link in a second browser, knock, admit, both connected; end it → the link says it ended; calendar file downloads with the name and link.

### Task 6: Ship

- [ ] `npm run check`; full e2e on every device (no renders running).
- [ ] HANDOVER entries; commit; backup; apply 0023 live; deploy; check live (scene, a meeting link, a call); memory note; tell the owner to reload.
