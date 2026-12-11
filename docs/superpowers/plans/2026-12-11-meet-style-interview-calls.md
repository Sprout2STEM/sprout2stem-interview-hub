# Meet-style Interview Calls Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Interview calls inside the Hub: the team starts a call from a request, the applicant joins by link through a waiting room, and the call looks like Google Meet.

**Architecture:** Migration 0015 adds calls, people and signals, written and read only through SECURITY DEFINER functions (team functions check the admin session hash; everyone's call functions check a per-person secret hash). `/api/call/[id]` relays WebRTC setup messages; browsers connect directly (mesh, ≤ 4). One client engine (`CallSession`) and one Meet-style UI (`MeetCall`) serve both the team page and the applicant page.

**Tech Stack:** Next.js 16.5, React 19, Tailwind 4, PostgreSQL 17, WebRTC (public Google STUN), Vitest, Playwright (Edge, fake camera).

**Spec:** `docs/superpowers/specs/2026-12-11-meet-style-interview-calls-design.md`

## Global Constraints

- Invite link: `/call/<callId>/<key>`, `key = hmac(SESSION_PEPPER, "call-invite:" + callId)` (43+ chars, base64url); the DB stores `invite_hash = hmac(SESSION_PEPPER, "call-invite-hash:" + key)` and checks it. Person secret: `randomToken(32)`, stored as `hmac(SESSION_PEPPER, "call-person:" + secret)`.
- At most 4 admitted people per call; team members join admitted; the applicant joins waiting.
- A new "Ask to join" from the link replaces the previous applicant person (old one → `left`).
- Signal kinds: client-sent `join | offer | answer | candidate | leave | media`; server-sent `admitted | denied | ended`. Payload ≤ 20,000 bytes. 400 signals per person per 10 minutes. Signals older than 1 day deleted by the job runner.
- Ended call: every function refuses; link page says "This call has ended."
- Copy: banner "<name> wants to join" with **Admit** / **Deny**; applicant waiting "Asking to be let in…"; denied "The team didn't let you in."; buttons "Join now" (team), "Ask to join" (applicant), "Start interview call", "Copy link", "Email it to <email>", "End call for everyone".
- Mic/camera off → red round button; Present on → blue; Leave → red pill. Tiles: rounded, name label bottom left, initial circle when camera off.
- No new CSP origins.

## Review Focus

1. Applicant reloads the call page → they are asked to join again (secret in `sessionStorage` reused if still valid; otherwise a fresh ask replaces the old person) and never sit in a dead call.
2. Team member closes the tab without pressing Leave → others' tiles disappear (beacon `leave`; stale people > 60 s without polling are shown as gone).
3. Camera or microphone permission refused → the "Ready to join?" screen explains it and still allows joining with them off.
4. Two team browsers admit the same person at once → admitted once, no error.
5. A 5th person → refused with "This call is full."

---

### Task 1: Database (migration 0015) and DB tests

**Files:** Create `db/migrations/0015_open_calls.sql`, `tests/db/open-calls.test.ts`.

**Interfaces (all `security definer`, granted to `hub_applicant_rt`, actor_kind `applicant`, uid null, chapter set):**
- `hub.admin_start_call(p_session text, p_request uuid, p_call uuid, p_invite_hash text, p_title text) returns uuid` — returns the request's open call if one exists, else inserts `p_call`.
- `hub.admin_join_call(p_session text, p_call uuid, p_name text, p_secret_hash text) returns uuid`
- `hub.admin_admit(p_session text, p_call uuid, p_person uuid, p_admit boolean) returns void` (idempotent)
- `hub.admin_end_call(p_session text, p_call uuid) returns void`
- `hub.admin_set_backup(p_session text, p_call uuid, p_url text) returns void` (`https://` only, ≤ 500, empty clears)
- `hub.admin_call_info(p_session text, p_call uuid) returns table(id uuid, request_id uuid, title text, status text, backup_url text, applicant_name text, applicant_email text, created_at timestamptz)`
- `hub.applicant_ask_to_join(p_call uuid, p_invite_hash text, p_secret_hash text) returns table(person uuid, name text)`
- `hub.call_me(p_call uuid, p_person uuid, p_secret_hash text) returns table(state text, kind text, call_status text, backup_url text, people jsonb)` — `people`: `[{id,name,kind,state}]` of waiting+admitted (waiting ones only for team members).
- `hub.call_send(p_call uuid, p_person uuid, p_secret_hash text, p_to uuid, p_kind text, p_payload jsonb) returns bigint`
- `hub.call_fetch(p_call uuid, p_person uuid, p_secret_hash text, p_after bigint) returns table(id bigint, from_person uuid, kind text, payload jsonb)`
- `hub.prune_call_signals() returns integer` (granted to `hub_jobs_rt`).

- [ ] **Step 1: Write tests** in `tests/db/open-calls.test.ts` (scenario + one open request + a live admin session hash):
  - "only a live admin session can start, admit, end" → bad/expired session → `/not_authorized/`.
  - "starting twice reopens the same call".
  - "the invite must match" → wrong invite hash → `/not_authorized/`.
  - "a waiting applicant gets no call signals, only admitted/denied/ended" → team sends `offer` to everyone; applicant `call_fetch` returns nothing; after `admin_admit(true)` it returns the `admitted` signal and later broadcasts.
  - "denied and ended stop everything" → `call_send` after deny/end → `/not_authorized|ended/`.
  - "a new ask replaces the old applicant" → first person state `left`.
  - "a fifth admitted person is refused" → `/full/`.
  - "admitting twice is harmless".
  - "wrong secret is refused" for `call_me`, `call_send`, `call_fetch`.
  - "the public role can't read the tables".
- [ ] **Step 2:** `npx vitest run tests/db/open-calls.test.ts` → FAIL. **Step 3:** write the migration (patterns of 0014). **Step 4:** → PASS; `npx vitest run` → all PASS. **Step 5:** commit `feat(db): interview calls with a waiting room`.

### Task 2: Server: invite keys, actions, relay route, invite email, signal pruning

**Files:** Create `src/lib/call/keys.ts`, `src/app/api/call/[id]/route.ts`, `src/app/admin/calls/actions.ts`, `src/app/call/actions.ts`. Modify `src/lib/email/templates.ts` (`callInvite`), `src/lib/jobs/tick.ts` (call `hub.prune_call_signals()` with `withJobs`).

**Interfaces:**
- `keys.ts` (server-only): `inviteKey(callId: string): string`, `inviteHash(key: string): string`, `personSecretHash(secret: string): string`, `inviteUrl(callId: string): string` (absolute, from `APP_BASE_URL`).
- `admin/calls/actions.ts`: `startCallAction(fd: FormData): Promise<void>` (field `request`; redirects to `/admin/calls/<id>`), `joinCallAsTeamAction(callId: string, name: string): Promise<{ ok: true; person: string; secret: string } | { ok: false; error: string }>`, `admitAction(callId: string, person: string, admit: boolean): Promise<void>`, `endCallAction(callId: string): Promise<void>`, `setBackupAction(callId: string, url: string): Promise<{ ok: boolean; error?: string }>`, `emailInviteAction(callId: string): Promise<{ ok: boolean; error?: string }>`.
- `call/actions.ts`: `askToJoinAction(callId: string, key: string): Promise<{ ok: true; person: string; secret: string; name: string } | { ok: false; error: "ended" | "invalid" }>`.
- Route: `GET /api/call/[id]?after=N` with headers `x-call-person`, `x-call-secret` → `{ me: { state, kind }, call: { status, backup }, people, signals }`; `POST` body `{ kind, to?, payload? }` (zod-validated like the old route; same-origin check) → `{ ok: true }` or `{ code }` with 403/429.
- `callInvite(r: { title: string; url: string; backupUrl: string | null }): Rendered`.

- [ ] **Step 1:** Unit test `tests/unit/call-keys.test.ts`: `inviteKey` stable per call id, differs between ids, ≥ 40 chars, URL-safe; `inviteHash(inviteKey(id)) !== inviteKey(id)`. Run → FAIL; implement; → PASS.
- [ ] **Step 2:** Implement route and actions; `npm run typecheck && npm run lint` → clean. Commit `feat: call relay, invite links and team actions`.

### Task 3: Client engine and Meet-style UI

**Files:** Create `src/lib/call/session.ts`, `src/lib/call/layout.ts`, `src/components/call/meet-call.tsx`, `src/components/call/pre-join.tsx`, `src/app/admin/calls/[id]/page.tsx`, `src/app/call/[id]/[key]/page.tsx`. Modify `src/app/admin/requests/[id]/page.tsx` (Start interview call button).

**Interfaces:**
- `layout.ts`: `gridColumns(n: number, wide: boolean): number` (1→1; 2→2 wide / 1 narrow; 3–4→2).
- `session.ts`: `class CallSession { constructor(o: { callId: string; person: string; secret: string; local: MediaStream; onTiles(t: RemoteTile[]): void; onMeta(m: CallMeta): void; onGone(reason: "ended" | "denied" | "removed"): void }); start(): void; stop(): void; setMedia(audio: boolean, video: boolean): void; replaceVideo(track: MediaStreamTrack): Promise<void> }`; `RemoteTile = { id: string; name: string; stream: MediaStream | null; audio: boolean; video: boolean; connecting: boolean }`; `CallMeta = { state: string; status: string; backup: string | null; people: { id: string; name: string; kind: string; state: string }[] }`.
- `PreJoin` props: `{ title: string; name?: string; askName?: boolean; actionLabel: "Join now" | "Ask to join"; onJoin(o: { name: string; stream: MediaStream; audio: boolean; video: boolean }): Promise<string | null> }` (returns an error message or null).
- `MeetCall` props: `{ mode: "team" | "applicant"; callId: string; title: string; person: string; secret: string; stream: MediaStream; myName: string; inviteUrl?: string; applicantEmail?: string; leaveHref: string }`.

- [ ] **Step 1:** Unit test `tests/unit/call-layout.test.ts` for `gridColumns` → FAIL → implement → PASS.
- [ ] **Step 2:** Implement engine (adapted from `git show 56aa379^:src/components/video-call.tsx`, `CallSession`), UI and pages; `npm run typecheck && npm run lint` → clean. Commit `feat: Meet-style interview call screens`.

### Task 4: Browser tests, docs, checks

**Files:** Create `tests/e2e/call.spec.ts`. Modify `tests/e2e/a11y.spec.ts`, `tests/e2e/responsive.spec.ts`, `docs/HANDOVER.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `docs/OPERATIONS_RUNBOOK.md`.

- [ ] **Step 1: e2e** (two browser contexts, fake camera): "team starts a call, applicant asks, team admits, both see two named tiles"; "deny shows the refusal"; "ending the call tells the applicant"; "a wrong link is refused"; "the call bar fits a phone screen"; accessibility on pre-join, waiting and call screens.
- [ ] **Step 2:** run → FAIL before Task 3 build / PASS after. Full `npx vitest run` and `npx playwright test` → all PASS.
- [ ] **Step 3:** Docs: route map, workflow, security notes, runbook "Interview calls". Commit.

### Task 5: Live (owner approves in chat)

- [ ] Backup → migrate 0015 live → merge → `vercel deploy --prod` → check `/admin` request page shows Start interview call and a call page loads.
