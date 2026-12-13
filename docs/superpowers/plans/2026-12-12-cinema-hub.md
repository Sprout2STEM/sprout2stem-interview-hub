# Cinematic Hub Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Turn the Interview Hub into a dark, ambient, cinema-themed site using the method and house rules of the owner's cinema skill (`cinema-skill.zip`, 2026-12-12), keeping the idea (a sprout growing through the round's four steps) and every feature.

**Approved reference frames** (owner: "Yes, build it"): frame 1, the home page as a night documentary shot with the sprout as the hero object and leader-line callouts for chapters I–IV; frame 2, "How this round works" as a rail travelled sideways, the reached card lit. Kept in the session scratchpad; the build is compared against them.

**Shot brief (whole site):**
- Design: teal-black night (`#071012`, never pure black), dark glass cards, one amber accent (`#f0b64a`) for the main button, chapter numerals and the light; text off-white `#e9efeb` with two quieter steps. Titles: Cormorant Garamond light; bold Manrope beneath; interface text Manrope.
- Lighting: a warm key from the upper left (lamp glow and two soft beams), teal haze low in the frame, faint greenhouse glass lines; dark but readable (contrast noted with the tokens).
- Finish: very little grain, gentle vignette, glow only on bright elements (thin edge + haze, never a flat halo).
- Animation (skill timing): pop-ins 270–400 ms with 5–10 % overshoot, staggers of 100–200 ms capped at about a second, lines drawing in 0.5–1 s, every move eased, every scene ending still. The "camera": a one-time slow push-in on the home scene, scroll parallax across depth layers, and a small pointer drift.
- Slide motion: the four chapters on a rail that scroll moves sideways (desktop, motion allowed), lighting each card as it's reached and filling the rail with light; pages slide forward/back on navigation; the request page's name arrives as a lower third; admin sections slide up in turn.
- Physics: dust particles in the light (drift, drag, pointer wind, scroll gusts with streaks); spring-tilt department cards; a magnetic main button; petals with gravity and bounce after booking and after a decision.
- Unchanged: every form, booking, scorecards, decisions, emails; the call screens' Meet look.

**Global constraints:** no inline `style=` in server HTML (CSSOM only, after hydration); reduced motion gives still, fully readable frames (no keyframe animations, no physics loop, rail as a plain list); canvases paused in hidden tabs and capped at 30 fps; decorations `aria-hidden`; contrast 4.5:1 body, 3:1 large text and input borders.

## Review Focus

- Phones: the rail is a vertical list, callouts collapse into the chapter list, nothing scrolls sideways.
- Reduced motion switched on mid-visit: the dust and the rail stop on a still frame.
- Keyboard users moving through the rail: focused card scrolls into view.
- Back/Forward: pages still change (no slide), nothing breaks.
- A browser without View Transitions: plain navigation.

### Task 1: Tokens, fonts, backdrop (look.spec first)
### Task 2: Dust physics canvas (`src/components/fx/dust.tsx`)
### Task 3: Home: hero shot with callouts and push-in, magnetic CTA, rail, tilt cards (cinema.spec first)
### Task 4: Slides: page transitions, lower third, admin sections
### Task 5: Petal physics after booking and decision
### Task 6: All suites green on desktop, phone, tablet, WebKit and production; screenshots against the frames; docs; deploy on the owner's OK
