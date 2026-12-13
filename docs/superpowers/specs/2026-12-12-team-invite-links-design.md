# Team invite links for interview calls (design)

Owner's request (2026-12-12): inside an interview call, generate a link to send to other department
members (for example the VP) so they can join that interview. Approved with "Knock first".

## Why

A VP or another officer should be able to sit in as an interviewer without being handed the shared
admin password. Today only someone signed in to `/admin` can join a call as team; the call has one
link, the applicant's.

## What people see

- **Call details** (team side) gets a section **Invite team members**. Before a link exists it has
  **Create a team link**; afterwards the link, **Copy link**, and **Make a new link** (asks first:
  "The old link will stop working"). Hint: "Send it to other team members. They ask to join and you
  let them in. It works only for this interview and stops when you end the call."
- The link opens **Ready to join?** with a name box, camera/mic preview and **Ask to join**.
- In the call, the admin sees "Priya (team) wants to join" with **Admit** / **Deny**; in People,
  admitted guests are labelled **Team**.
- An invited person, once in, sees and hears everyone but has no Admit, Deny, End call, links or
  backup settings, and doesn't see who is waiting.
- A wrong or replaced link: "This link doesn't work. Ask the person who sent it for a new one."
  An ended call: "This call has ended."

## Rules

- One team link per call; **Make a new link** replaces it and the old one stops working at once.
- The link works only while the call is open; ending the call ends it.
- Invited people always wait to be let in (some applicants are 13 to 17, so a forwarded link must
  not put a stranger in the room). Only an admin-signed-in team member can admit them.
- The 4-person video limit stands; there is no booking-time gate for team (same as admins).
- Rate-limited like the applicant's Ask to join.

## Approaches considered

1. **Knock first (chosen):** invited people wait in the waiting room and an admin admits them. Safe
   if a link is forwarded; one extra click per team member.
2. **Walk straight in:** the link alone admits them. Fastest, but anyone holding a forwarded link
   could enter a call with a minor without anyone agreeing.
3. **Share the admin password:** no new code, but it gives the VP the whole admin (every request,
   decisions, settings) and is the thing the owner wants to avoid.

## How it's built (builder's calls, stated)

- Migration `0020_team_call_links.sql`: `open_calls.team_invite_hash` (nullable, unique) and
  `team_link_version` (int, 0 = none yet); `open_call_people.kind` also allows `'guest'`.
  New functions: `admin_team_link_version`, `admin_new_team_link` (admin session; version must be
  current + 1, so two admins clicking at once can't both win), `team_invite_info` (title and status,
  only with the right hash), `team_ask_to_join` (right hash, open call, a name, under 60 people;
  inserts a waiting `'guest'`). `admin_admit` is replaced to admit `'guest'` as well as
  `'applicant'`. `call_me` is unchanged, so guests never see the waiting list.
- Keys follow the applicant link's pattern: the team key is an HMAC of the call id and version
  under `SESSION_PEPPER` (so the admin page can show it again), the database keeps only a
  separate HMAC of the key. URL: `/call/<callId>/team/<key>`.
- Pages and actions: `src/app/call/[id]/team/[key]/` (page + client), `teamAskToJoinAction` in
  `src/app/call/actions.ts`, `newTeamLinkAction` in `src/app/admin/calls/actions.ts`,
  `TeamDetails` in `meet-call.tsx`. Dust and the cinema scene already stay off `/call/`.

## Out of scope

- Scorecards still need the admin password (an invite only gets someone into the call).
- No standing link across interviews, no emailing the team link from the Hub (copy and send it).
