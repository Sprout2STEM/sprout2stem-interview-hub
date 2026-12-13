# Call Look, Chat and Links Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Interview calls in the site's look, with a chat for everyone admitted, and the call's links (with Copy) on the admin request page.

**Architecture:** Chat rides the call's existing signal relay as a new `chat` kind (migration 0021, API schema, `CallSession`). Link controls become one client component shared by the in-call panel and the request page. The restyle changes classes in `parts.tsx`, `pre-join.tsx`, `meet-call.tsx`; connection code is untouched.

**Tech Stack:** PostgreSQL, Next.js 16 route handlers and server actions, React 19, Tailwind v4, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-13-call-look-chat-links-design.md`

## Global Constraints

- Chat text 1–500 characters after trimming; 20 chat messages per person per minute; `to` null; only admitted people send or receive.
- Copy: button "Chat"; input label "Send a message to everyone"; send button "Send"; panel note "Only people in the call see messages, and they aren't saved."; request page section "Call links".
- Every existing button name, heading and test id stays.
- Classes only; no new looping motion in the call.

## Review Focus

- A waiting applicant must never receive chat (Task 1 DB test).
- A message with only spaces, or over 500 characters, is refused by the database even if the API were bypassed (Task 1).
- `javascript:` or other non-http links in chat stay plain text (Task 2 unit test).
- The request page shows links only while the call is open; an ended call shows none (Task 4 e2e via ending the call).
- Contrast in the restyled call screens passes axe (Task 5, existing `expectNoA11yViolations` calls in call.spec).

---

### Task 1: Chat in the database (migration 0021)
**Files:** Create `db/migrations/0021_call_chat.sql`; Test `tests/db/call-chat.test.ts`.
**Produces:** `hub.call_send(..., p_kind 'chat', p_payload {text})`; raises `validation: write a message` (blank), `validation: messages can be up to 500 characters`, `rate_limited` (>20/min), `validation: chat goes to everyone` (to not null).
- [ ] Tests: admitted A sends chat → admitted B's `call_fetch` has kind `chat` with payload text; waiting applicant's fetch has none; blank and 501-char refused; 21st in a minute refused; `to` set refused.
- [ ] Run → FAIL; write migration (drop/re-add the kind check; `create or replace` call_send with the 0015 body plus the chat checks); run → PASS; commit.

### Task 2: Chat through the API and session
**Files:** `src/lib/call/chat.ts` (+ `tests/unit/call-chat.test.ts`), `src/app/api/call/[id]/route.ts`, `src/lib/call/session.ts`.
**Produces:** `splitLinks(text: string): { text: string; href?: string }[]`; `ChatMessage { id: string; from: string; name: string; text: string; at: number; mine: boolean }`; `CallSessionOptions.onChat(msg)`; `CallSession.sendChat(text): Promise<"ok" | "slow" | "failed">`.
- [ ] Unit tests for `splitLinks` (http/https linked, trailing punctuation left out, `javascript:` not linked); run → FAIL; implement; PASS.
- [ ] API schema gains the chat message; session handles `chat` signals and sends; typecheck; commit.

### Task 3: Chat panel
**Files:** `src/components/call/meet-call.tsx` (+ `parts.tsx` icon); Test `tests/e2e/call.spec.ts`.
- [ ] e2e `"everyone in the call can chat, and the waiting room can't"`: Priya in call, applicant asks; while waiting the applicant has no "Chat" button; Priya opens Chat, sends "Welcome! https://example.org"; after admit the applicant sends "Thanks"; Priya sees "Thanks" with "Chat 1" badge when closed; the link is an anchor with target _blank; run → FAIL; implement; PASS; commit.

### Task 4: Call links on the request page
**Files:** Create `src/components/call/call-links.tsx`; modify `meet-call.tsx` (TeamDetails uses it), `src/app/admin/(main)/requests/[id]/page.tsx`; Test `tests/e2e/call.spec.ts`.
- [ ] e2e `"the request page shows the call's links while the call is open"`: start a call; request page region "Interview" has "Call links", the applicant's link equals the in-call one; "Create a team link" there shows "Team link"; after "End call for everyone", the request page shows no "Call links"; run → FAIL; implement; PASS; commit.

### Task 5: The look
**Files:** `parts.tsx`, `pre-join.tsx`, `meet-call.tsx`, `src/app/globals.css`; Test `tests/e2e/look.spec.ts`.
- [ ] e2e `"interview calls wear the site's look"`: on a call link's Ready to join?, the page background is rgb(7, 16, 18), the h1 uses Cormorant, the main button is amber rgb(240, 182, 74); run → FAIL; restyle; run look.spec + call.spec (axe) → PASS; commit.

### Task 6: Docs and checks
- [ ] HANDOVER + ARCHITECTURE lines; `npm run check`; call/cinema/look/a11y/csp/responsive on desktop and webkit (+ phone/iphone for responsive); commit; ask the owner before going live (backup, migration 0021, deploy).
