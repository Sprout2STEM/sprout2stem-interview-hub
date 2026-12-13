# Interview calls: the site's look, a chat, and links on the request page (design)

Owner's request (2026-12-13): "make this look more professional and more website themed, meaning the
entire meeting area", "add a chat area inside the meeting", and "a generative link produced in the
admin page" where the admin joins the call. Approved from a sketch with "Yes, build all three"; the
link was confirmed as the call's links with Copy buttons on the request page.

## Why

The call is the one part of the Hub that still looks like Google Meet, so it feels like a different
site; interviewers need to pass notes and links during an interview; and the team wants to send the
call's links without opening the call first.

## 1. The look (every call screen)

Pre-join ("Ready to join?"), the waiting room, the call, its panels and menus, and the end screens
move from Meet's grey and blue to the site's night look: the teal-black page (`paper` #071012) with
a faint amber lamp glow (static, no moving dust: calls need the computer's attention), Cormorant
titles, Manrope text, amber (`sun`) as the one accent.

- **Top bar** in the call: the Sprout2STEM mark and name, the interview's title, the clock, and a
  "Private · not recorded" badge.
- **Tiles**: rounded, on the site's surface colour; the person speaking gets an amber outline;
  initials circles use the site's palette.
- **Controls**: a floating glass bar. Off (mic/camera) uses the site's danger tint, on (presenting,
  an open panel) uses amber, Leave is a coral pill.
- **Panels** (Chat, People, Call details) are dark cards; "wants to join" banners are dark cards with
  an amber edge, Admit in amber.
- Every button keeps its name and job; nothing is removed.

## 2. Chat

- A **Chat** button beside People and Call details, with a count of messages that arrived while it
  was closed.
- Everyone admitted to the call (applicant, team, invited team) can send and read; people waiting
  to be let in can't. You see messages sent after you joined (as in Google Meet).
- Messages: up to 500 characters, plain text; web links (http/https) become clickable and open in a
  new tab. Each shows the sender ("(you)" for yours) and the time it arrived.
- Not saved: messages travel like the call's setup messages and are deleted a day later by the
  existing clean-up; nothing is kept on the request. The panel says so.
- At most 20 messages a minute per person.

## 3. Links on the request page

On `/admin/requests/[id]`, in the Interview panel, while the call is open (`call_status = 'open'`):
**Call links** with the applicant's link (read-only box, **Copy link**, **Email it to …**) and the
team link (**Create a team link**, then **Copy team link** and **Make a new link**), the same controls
as inside the call's Call details, so either place shows the same links.

## Approaches considered

- **Chat over the call's existing message relay (chosen):** one small migration allows a `chat`
  message kind with a length check; delivery, permissions (only admitted people), deletion and rate
  limits come from what's there. Messages before you joined aren't shown.
- **A separate saved chat table:** late joiners would see history, but it keeps student messages
  longer and needs its own permissions and clean-up; against "nothing is recorded".
- **Look:** restyle the existing components in place (chosen) rather than rewrite the call; the
  connection code is untouched.

## Builder's calls

- Migration `0021_call_chat.sql`: allow `chat` in `open_call_signals.kind` and in `hub.call_send`
  (text 1–500 characters after trimming, 20 per minute, `to` must be null).
- `/api/call/[id]` accepts `{ kind: "chat", payload: { text } }`; `CallSession` gets `onChat` and
  `sendChat(text)`; link-splitting in `src/lib/call/chat.ts` (unit-tested).
- A shared client component for the link controls, used in Call details and on the request page.
- Styling by classes only (strict CSP).
