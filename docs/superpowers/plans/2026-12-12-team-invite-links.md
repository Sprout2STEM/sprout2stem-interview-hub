# Team Invite Links Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From inside an interview call, an admin can create a team link that other department members open to ask to join; an admin lets them in.

**Architecture:** A second, revocable link per call, modelled on the applicant's link: the key is an HMAC of (call id, version) under `SESSION_PEPPER`, the database stores only an HMAC of the key and checks it. Invited people join as a new person kind `'guest'` in the existing waiting room; only an admin session can admit them, and `call_me` already hides the waiting list from anyone who isn't `'team'`.

**Tech Stack:** PostgreSQL (SECURITY DEFINER functions), Next.js 16 App Router server actions, React 19, Vitest with embedded Postgres, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-12-team-invite-links-design.md`

## Global Constraints

- Migration file: `db/migrations/0020_team_call_links.sql`; every new function `security definer set search_path = pg_catalog, hub, pg_temp`, `revoke … from public`, granted like the 0015 functions.
- URL shape: `/call/<callId>/team/<key>`; key regex `^[\w-]{20,100}$`, call id regex `^[0-9a-f-]{36}$`.
- Copy (exact): section label "Invite team members"; buttons "Create a team link", "Copy link", "Make a new link"; confirm "The old link will stop working."; hint "Send it to other team members. They ask to join and you let them in. It works only for this interview and stops when you end the call."; bad link "This link doesn't work. Ask the person who sent it for a new one."; waiting banner "<name> (team) wants to join"; People label "Team".
- Invited people always wait; only `admin_admit` (admin session) lets them in. 4 admitted people at most; 60 people rows at most per call.
- Strict CSP: no inline `style=`; classes only.

## Review Focus

- An old link after "Make a new link" must be refused, at once (Task 1 test, Task 3 e2e).
- Two admins pressing "Make a new link" together: exactly one wins, the other is told to try again (Task 1 test).
- An invited person must never see who is waiting nor be able to admit, deny or end (Task 1 test on `call_me`; no `team` tools on their page).
- A link opened after the call ended says "This call has ended." (Task 1 test on `team_invite_info`).
- Admitting an invited person into a full call (4 admitted) is refused with "this call is full" (Task 1 test).

---

### Task 1: Database: team links and invited people (migration 0020)

**Files:**
- Create: `db/migrations/0020_team_call_links.sql`
- Test: `tests/db/team-call-links.test.ts` (same helpers as `tests/db/open-calls.test.ts`)

**Interfaces:**
- Produces (SQL):
  - `hub.admin_team_link_version(p_session text, p_call uuid) returns integer` (0 = no link yet; `not_authorized` without a session)
  - `hub.admin_new_team_link(p_session text, p_call uuid, p_version integer, p_hash text) returns void` (requires open call and `p_version = team_link_version + 1`, else `conflict: someone just made a new link, try again`; sets version and `team_invite_hash`)
  - `hub.team_invite_info(p_call uuid, p_hash text) returns table (title text, status text)` (no row for a wrong hash or no link)
  - `hub.team_ask_to_join(p_call uuid, p_hash text, p_secret_hash text, p_name text) returns uuid` (raises `not_authorized`, `ended: this call has ended`, `validation: enter your name`, `full: this call is full`; inserts kind `'guest'`, state `'waiting'`, name trimmed to 80)
  - `hub.admin_admit` replaced: accepts `p.kind in ('applicant', 'guest')`.
  - Columns: `open_calls.team_invite_hash text unique`, `open_calls.team_link_version integer not null default 0`; `open_call_people.kind` check becomes `('team', 'applicant', 'guest')`.

- [ ] **Step 1: Write the failing tests** in `tests/db/team-call-links.test.ts`:
  - `"only an admin session reads or makes the team link"`: version is 0 for a new call; `admin_new_team_link` with an expired session → `not_authorized`.
  - `"a new link replaces the old one"`: make v1 (hash A), `team_invite_info(call, A)` → one row `{ status: "open" }`; make v2 (hash B); info with A → no rows; `team_ask_to_join` with A → `not_authorized`.
  - `"two new links at once: one wins"`: both call with version 1 → second raises `conflict`.
  - `"an invited person waits, and only an admin lets them in"`: guest asks with B and name `"  Sam  "` → `call_me` as guest has `state "waiting"`; team member's `call_me` lists `{ name: "Sam", kind: "guest", state: "waiting" }`; `admin_admit(session, call, guest, true)` → guest state `"admitted"`.
  - `"invited people never see who is waiting"`: an admitted guest's `call_me.people` contains no `state "waiting"` entry while an applicant waits.
  - `"no name, ended call, full call"`: name `"   "` → `validation`; after `admin_end_call` → info status `"ended"` and ask → `ended`; with 4 admitted, admitting a waiting guest → `full`.
- [ ] **Step 2: Run** `npx vitest run tests/db/team-call-links.test.ts` → FAIL (functions don't exist).
- [ ] **Step 3: Write the migration** (alter the check constraint by name `open_call_people_kind_check`; `create or replace function hub.admin_admit` with the same signature and body except the kind test).
- [ ] **Step 4: Run** the new test file and `tests/db/open-calls.test.ts` → PASS.
- [ ] **Step 5: Commit** `feat: team call links in the database (migration 0020)`.

### Task 2: Keys and server actions

**Files:**
- Modify: `src/lib/call/keys.ts`, `src/app/admin/calls/actions.ts`, `src/app/call/actions.ts`
- Test: `tests/unit/call-keys.test.ts`

**Interfaces:**
- Consumes: Task 1 SQL functions.
- Produces:
  - `teamInviteKey(callId: string, version: number): string`, `teamInviteHash(key: string): string`, `teamInviteUrl(callId: string, version: number): string` in `keys.ts` (HMAC labels `call-team:${callId}:${version}` and `call-team-hash:${key}`).
  - `newTeamLinkAction(callId: string): Promise<{ ok: true; url: string } | { ok: false; error: string }>` (requires admin; reads version, makes version + 1, uses `reason()` for errors).
  - `teamAskToJoinAction(callId: string, key: string, name: string): Promise<{ ok: true; person: string; secret: string } | { ok: false; error: "ended" | "invalid" | "busy" | "name" }>` (rate limit `call:team-ask:<clientKey>` 30 per 600 s).

- [ ] **Step 1: Write the failing tests:** `teamInviteKey(id, 1)` is stable, differs from `teamInviteKey(id, 2)` and from `inviteKey(id)`; matches `^[\w-]{20,100}$`; `teamInviteUrl(id, 1)` ends with `/call/${id}/team/${teamInviteKey(id, 1)}`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/call-keys.test.ts` → FAIL.
- [ ] **Step 3: Implement** the three key functions and the two actions.
- [ ] **Step 4: Run** the test and `npm run typecheck` → PASS.
- [ ] **Step 5: Commit** `feat: team link keys and actions`.

### Task 3: The pages: invite section, team link page, labels

**Files:**
- Create: `src/app/call/[id]/team/[key]/page.tsx`, `src/app/call/[id]/team/[key]/guest-call.tsx`
- Modify: `src/app/admin/calls/[id]/page.tsx` (pass `teamLinkUrl: string | null`), `src/app/admin/calls/[id]/team-call.tsx`, `src/components/call/meet-call.tsx` (`TeamTools` gains `teamLinkUrl: string | null` and `newTeamLink(): Promise<{ ok: true; url: string } | { ok: false; error: string }>`; `TeamDetails` section; banner "(team)"; People label `kind === "applicant" ? "Applicant" : "Team"`)
- Test: `tests/e2e/call.spec.ts`

**Interfaces:**
- Consumes: Task 2 actions and `teamInviteUrl`.
- Produces: page at `/call/<id>/team/<key>` (metadata title "Join an interview", `referrer: "no-referrer"`), using `PreJoin` with `askName` and `actionLabel="Ask to join"`, then `MeetCall` without `team`.

- [ ] **Step 1: Write the failing e2e test** `"a team link lets another team member ask to join, and a new link turns the old one off"`: Priya in a call (`teamInCall`); Call details → "Create a team link"; read the input labelled "Team link"; a second window opens it, fills "Your name" with "Sam", "Ask to join"; Priya sees "Sam (team) wants to join", clicks Admit; Sam sees "Sam (you)" and no "Call details" Admit controls (`getByRole("button", { name: "Admit" })` count 0 in Sam's window); Priya's People panel shows "Team" beside Sam; "Make a new link" (accept the dialog) changes the value; a third window opening the old link sees "This link doesn't work. Ask the person who sent it for a new one."; `expectNoA11yViolations` on Sam's pre-join page.
- [ ] **Step 2: Run** `npx playwright test tests/e2e/call.spec.ts --project=desktop -g "team link"` → FAIL.
- [ ] **Step 3: Implement** the page, the guest client, the `TeamDetails` section (label "Team link" on the read-only input), and the labels.
- [ ] **Step 4: Run** the whole `call.spec.ts` on desktop → PASS.
- [ ] **Step 5: Commit** `feat: invite team members to an interview call`.

### Task 4: Docs, full checks

**Files:**
- Modify: `docs/HANDOVER.md`, `docs/ARCHITECTURE.md`, `docs/DATABASE.md`

- [ ] **Step 1:** Add a HANDOVER bullet (what it does, migration 0020), the ARCHITECTURE call section line, and the DATABASE entries for the new columns and functions.
- [ ] **Step 2: Run** `npm run check` and `npx playwright test tests/e2e/call.spec.ts tests/e2e/a11y.spec.ts tests/e2e/csp.spec.ts --project=desktop --project=webkit` → all pass.
- [ ] **Step 3: Commit** `docs: team invite links`.
- [ ] **Step 4:** Ask the owner before going live (backup, migration 0020, deploy).
