# Meet-style interview calls in the Hub

Date: 2026-12-11. Owner: the President (chapter admin). Status: approved by the owner on 2026-12-11.

## Why

Since accounts were removed (2026-12-11), the Hub has no way to hold an interview. The owner wants interviews to happen inside the Hub, looking like Google Meet (the owner's screenshot: a dark screen of video tiles with names in the corner, round controls centred at the bottom with a red hang-up, the meeting name bottom left, panel icons bottom right). Applicants get a link and wait in a waiting room until the team lets them in.

## Goals

- From a request in `/admin`, the team starts an interview call and gets an invite link for that applicant (copy it, or email it to the applicant from the Hub).
- The applicant opens the link: a "Ready to join?" screen with their camera preview, mic and camera on/off, and **Ask to join**. Then a waiting screen until the team admits them.
- The team sees "Robin wants to join" with **Admit** / **Deny**, like Meet.
- The call itself looks like the screenshot: video tiles drawn by the Hub (rounded, names bottom left, grid that fits 1–4 people), dark background, bottom bar with round mic, camera, present (share screen), more (⋮) and a red leave button; time and call title bottom left; icons bottom right for Details (invite link, backup link) and People (who's in, who's waiting).
- Free: browsers send video straight to each other (WebRTC, as the Hub did before); the Hub only passes short setup messages.

## Non-goals

- No recording, no in-call chat, no captions, no hand raising (owner can ask later).
- No calls without a request (every call belongs to one interview request).
- No change to the request form, emails to the team, or `/admin` sign-in.

## Anti-goals

- An applicant (or anyone with an old link) getting into a call before a team member admits them, or after the call ended.
- Anyone without the admin password starting calls or admitting people.
- Audio or video passing through the Hub's server, or being stored.

## Approaches

1. **The Hub's own WebRTC call, redrawn like Meet (chosen).** Reuses the signalling design of the call removed on 2026-12-11 (`git show 56aa379^:src/components/video-call.tsx`, migration 0011), with a new way in: a secret invite link for the applicant and the `/admin` session for the team.
2. Real Google Meet links emailed from the Hub: rejected by the owner (the call would be outside the Hub).
3. Embedded Jitsi: rejected (the free public service cuts embedded calls after 5 minutes; tiles can't match the screenshot).

## Design

### Flow

1. `/admin/requests/[id]` gets **Start interview call**. It creates a call for that request (or reopens the open one) and goes to `/admin/calls/[callId]`.
2. The team member's "Ready to join?" screen: their camera preview, a name field ("Your name", remembered in this browser), mic/camera toggles, **Join now**. Team members join straight in; up to 3 team members per call.
3. The call screen's Details panel shows the invite link (`/call/<token>`) with **Copy link** and **Email it to <applicant email>** (one email from the Sprout2STEM Gmail, subject "Your Sprout2STEM interview link"), and an optional **backup Google Meet link** field.
4. The applicant opens the link: "Ready to join?" with their name (from the request, not editable), preview, toggles, **Ask to join**. Then "Asking to be let in…" (with the backup Meet link if the team set one).
5. Team screens show a banner "Robin wants to join · Admit · Deny" and the People panel lists them. **Admit** connects them; **Deny** shows the applicant "The team didn't let you in."
6. **Leave** leaves the call. **End call for everyone** (in ⋮, team only) ends it: everyone is disconnected and the link stops working.

### Look (in call)

```
┌──────────────────────────────────────────────────────────┬───────────┐
│ [ Robin wants to join   Admit   Deny ]  (team only)       │ People  ✕ │
│ ┌──────────────────────┐ ┌──────────────────────┐        │ In call   │
│ │      (video)         │ │      (video)         │        │ Waiting   │
│ │ Priya (you)          │ │ Robin T.             │        │           │
│ └──────────────────────┘ └──────────────────────┘        │           │
├──────────────────────────────────────────────────────────┴───────────┤
│ 4:05 PM | Interview: Robin T.     🎤 📷 🖥 ⋮ [📞 red]        ⓘ  👥2  │
└──────────────────────────────────────────────────────────────────────┘
```

- Page background charcoal/near-black; tiles dark grey with rounded corners; a person with the camera off shows a coloured circle with their initial; the speaking or own tile has a subtle outline; names in a small dark label bottom left.
- Mic and camera buttons turn red when off; Present turns blue while sharing; ⋮ has Full screen, and for the team "End call for everyone".
- Phones: tiles stack, the bar fits without sideways scrolling, panels cover the video as a sheet.
- Connection problems: a tile shows "Connecting…"; after 20 seconds without a connection, a note offers the backup Meet link if set.

### Storage (migration `0015_open_calls.sql`)

- `hub.open_calls`: id, chapter_id, request_id (→ `hub.open_requests`, cascade delete), invite_hash (HMAC of the invite token), title, backup_url, status (`open`/`ended`), created_at, ended_at.
- `hub.open_call_people`: id, call_id, kind (`team`/`applicant`), name, secret_hash, state (`waiting`/`admitted`/`denied`/`left`), joined_at, last_seen_at.
- `hub.open_call_signals`: id, call_id, from_person, to_person (null = everyone admitted), kind (`join`/`offer`/`answer`/`candidate`/`leave`/`admitted`/`denied`/`ended`), payload (≤ 20 KB), created_at. Deleted after a day by the job runner.
- All three: row-level security forced, no direct grants; everything through SECURITY DEFINER functions granted to `hub_applicant_rt` (as the open-request functions are):
  - Team (each checks `hub.admin_session_ok(p_session)`): `admin_start_call(p_session, p_request, p_invite_hash) → call id`, `admin_join_call(p_session, p_call, p_name, p_secret_hash) → person id`, `admin_admit(p_session, p_call, p_person, p_admit boolean)`, `admin_end_call(p_session, p_call)`, `admin_set_backup(p_session, p_call, p_url)`, `admin_call_info(p_session, p_call)`.
  - Applicant: `applicant_ask_to_join(p_invite_hash, p_secret_hash) → person id` (refused if the call ended; one applicant per call; name from the request).
  - Both: `call_send(p_call, p_person, p_secret_hash, p_to, p_kind, p_payload)` and `call_fetch(p_call, p_person, p_secret_hash, p_after)`. A person must be `admitted` (team members are admitted on joining) to send or receive call signals; a waiting applicant receives only `admitted`/`denied`/`ended`. Rate limit: 400 signals per person per 10 minutes. At most 4 admitted people.
- Secrets: the invite token (32 random bytes, in the link) and each person's secret (32 random bytes, kept in the page's memory and `sessionStorage`) are stored only as HMACs (`SESSION_PEPPER`).

### Server

- `POST/GET /api/call/[callId]` relays signals (same-origin check on POST, `Cache-Control: no-store`), authenticated by the person's id and secret in headers.
- Server actions for start, join, ask to join, admit/deny, end, backup link, email invite.
- CSP: no new origins (STUN servers are not fetched by the page's scripts). Camera, microphone and display capture are already allowed by `Permissions-Policy`.

### Tests

- DB tests: nobody without a live admin session can start/admit/end; an applicant can't receive call signals before being admitted, after being denied, or after the call ended; old/wrong invite tokens are refused; a 5th person is refused; signals between two admitted people flow.
- Browser tests (Edge with fake camera, two browser contexts): team starts a call → copies the link → applicant asks to join → team admits → both see two tiles with names; deny shows the refusal; ending the call shows "The call has ended" to the applicant; the bar fits a phone screen; accessibility checks on the join, waiting and call screens.

## Calls made without the owner (can be changed)

- Up to 4 people per call (browser-to-browser video gets slow beyond that).
- Team members type their name once per browser; the applicant's name comes from their request.
- The invite link works until the call is ended (no time limit), and only one applicant can use it.
- Emailing the invite is a button the team clicks; nothing is emailed automatically.
- No recording, chat, captions or hand raising in this version.

## Known limits

- With no relay server (to keep it free), a few strict school or office networks block direct video connections. The backup Google Meet link is the way around it.
