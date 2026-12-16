# Admin and call physics (part 4 of 4): design

**Owner's request:** the 45-motion brainstorm ("ALL OF THEM"), built in four parts, each put live when done. Parts 1–3 are live. On 2026-12-16 the owner said "Yes, start part 4": brainstorm numbers 31–40, on the admin pages and the call screens. As agreed, these are work areas, so every motion here is small, brief and never in the way; nothing moves with reduced motion; same CSP and free rules as before.

## The motions

| # | Motion | Where | What it does |
|---|---|---|---|
| 31 | New requests drop in | admin list | Requests that arrived since you last looked at the list drop into it from above, bounce and settle, nudging the rows below them down for a moment ("since you last looked" is remembered on your device). |
| 32 | Scorecard needle | scorecard | Each criterion gets a small dial (levels 1–4); choosing a level swings its needle there on a loose spring, past and back, and it settles. |
| 33 | Sending a decision | decision preview | Pressing "Send decision" folds the email preview into a letter that flies up and away while it sends; if sending fails it comes back. |
| 34 | Deleting a request | request page | Confirming "Yes, delete it" tips the request over, spins it a little and lets it fall away before the page moves on. |
| 35 | Counts roll | admin list | The filter shows counts ("New requests · 3", "All requests · 12") whose digits roll like an odometer from the last numbers you saw. |
| 36 | Rising chat messages | call chat | A new message rises into place and wobbles gently as it settles (messages already there when the chat opens don't). |
| 37 | Floating reactions | calls | A new reactions button (🍀 🌱 👏 👍 ❤️) sends a reaction everyone sees: it floats up from the bottom of the call with the sender's name, swaying, and fades. At most one every 0.7 s. Reactions travel with the call's existing camera/microphone status message (one optional field, checked on the server), so no database change is needed. |
| 38 | Knock shake | calls, someone waiting to be let in | The "… wants to join" card knocks: two quick taps that die away, when it appears and every 10 s while they wait. |
| 39 | Smooth tile moves | calls | When someone joins or leaves, the video tiles spring from where they were to their new places instead of jumping. |
| 40 | Speaking ring | calls | The ring round whoever is talking follows the loudness of their voice smoothly (a spring on the level) instead of switching on and off. |

## How

- One-off springs and bounces are CSS animations with the curves from `src/lib/physics/motion.ts` (`springEasing`, `bounceEasing`), as in part 3. The dial (32), reactions (37), tile moves (39) and speaking ring (40) use the springs and simple physics in script (`stepSpringWith`; reactions: buoyancy, drag, sway).
- Tile moves are FLIP: measure each tile before and after the layout changes, start it at its old place and spring it home.
- The speaking ring keeps the existing `call-tile-speaking` class (on above the same threshold) and adds a smooth `--speak` level (0–1) for the ring's size and glow.

## Testing

Unit: the reaction float (rises, sways, fades and is gone), the dial angle for each level. Browser: admin list drops in rows newer than the remembered time and rolls the counts; the scorecard dial turns to the chosen level; sending a decision flies the letter; deleting a request plays the fall and still deletes; in a call, chat messages rise, a reaction sent by one person floats for the other, a knock card knocks, tiles move smoothly when a second person joins, the speaking level follows audio; reduced motion turns all of it off and everything still works; CSP and accessibility clean.
