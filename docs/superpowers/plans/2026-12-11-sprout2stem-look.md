# Sprout2STEM Look Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the whole Interview Hub the look and effects of the Sprout2STEM website (sprout2stem.onrender.com), as the member portal already has, so it "looks cooler" and matches.

**Architecture:** The Hub already draws every colour from a few design tokens in `src/app/globals.css`, so the restyle is mostly (1) a dark "night forest" token set and new fonts, (2) one client component for the background effects, ported from the portal's `src/components/fx/brand-effects.tsx`, and (3) restyled shared parts (buttons, cards, header, headings) that every page already uses. Page files change only where they hard-code layout that should look different.

**Tech Stack:** Next.js 16.5 App Router, Tailwind CSS v4 (`@theme` tokens), `next/font/google`, canvas 2D, Playwright + axe for checks.

**Spec:** The owner's request (2026-12-11): "just dive in, match the Sprout2STEM website look", plus the design rules of the 10k-websites skill they supplied (one committed direction from the brand's own world, one signature element, the accent in rare doses, a tinted rather than pure black canvas, one fixed background layer, eased entrances, reduced motion honoured live, real contrast). The skill's paid AI video, Higgsfield and Hostinger steps are left out: the Hub is a free app on Vercel and the owner chose to keep it free.

## Design (decided here, as the owner handed over the how)

- **Direction:** the Sprout2STEM site's own world, dark only: page `#04130b`, cards `#0b2016` glass, text `#eaf4ed`, sprout green `#2fd870`, mint `#8ff0b4`, lime `#c8f542` accent. The skill bans "near-black with acid green" as a default reach; this is the brand's real palette (the carve-out), so it stays.
- **Type:** Fraunces (soft, wonky) for headlines with the site's white-to-mint gradient ink; Bricolage Grotesque for text; DM Mono for small labels. Atkinson Hyperlegible is dropped.
- **Accent in rare doses:** lime only on the main button of a page, focus rings, the eyebrow dot, and the hero underline.
- **Signature:** the 3D grid world behind every page (the site's own effect), plus the Hub's growth timeline whose stem draws itself in.
- **Effects:** grid world canvas (30 fps max, paused in hidden tabs, one still frame under reduced motion, re-armed live when the setting flips), a green-to-lime scroll bar, cards that rise in and glow under the pointer, hero words that settle one after another with a lime underline that grows under "grow".
- **Left alone:** the video call screens (owner asked for the Google Meet look) and the emails. The world is off on `/call/` and `/admin/calls/` pages.
- **Copy (my call):** the home timeline's second step still says the team emails to arrange a time; since booking went live it becomes "Pick your time: right after you send your request, choose an interview time that suits you."

## Global Constraints

- Production CSP has no `'unsafe-inline'` for styles: no `style=` attributes rendered on the server. Inline values are set from JavaScript through CSSOM (`el.style.setProperty`) only after hydration.
- Text contrast 4.5:1 (body) and 3:1 (large text, input borders), computed against `#0b2016` and `#04130b`. `expectNoA11yViolations` must stay green on every page it checks.
- No visible text, label or role changes except the timeline copy above: every existing test locates elements by text and role.
- Touch targets stay at least 44px (`min-h-11`).
- No horizontal page scroll at 375px (`overflow-x: clip` on html and body, `hidden` first).

## Review Focus

- A page opened with reduced motion on: no entrance or world animation, everything visible in its final state. Test in Task 4.
- Reduced motion switched on while a page is open: the world stops on a still frame. Test in Task 2.
- The call room and pre-join screen: no canvas behind them. Test in Task 2.
- Production CSP: no style violations from fonts, effects or entrances. `csp.spec.ts` in production mode in Task 5.
- Native date and time pickers on the Add times form readable on dark (`color-scheme: dark`). Screenshot in Task 5.

---

### Task 1: Dark tokens, fonts and base styles

**Files:**
- Modify: `src/app/globals.css`, `src/app/layout.tsx`
- Test: `tests/e2e/look.spec.ts` (new)

- [ ] **Step 1: Failing test** `"the Hub wears the Sprout2STEM look"`: on `/`, `getComputedStyle(document.documentElement).backgroundColor` is `rgb(4, 19, 11)`; the `h1` font family contains `Fraunces`; `body` font family contains `Bricolage`; `color-scheme` is `dark`.
- [ ] **Step 2: Run** `npx playwright test tests/e2e/look.spec.ts --project=desktop`. Expected: FAIL on the background colour.
- [ ] **Step 3: Implement.** Tokens in `@theme`: paper `#04130b`, surface `#0b2016`, sunken `#10291c`, ink `#eaf4ed`, ink-2 `#c2d6ca`, ink-3 `#8aa695`, line `#1f3a2c`, line-strong `#4f7a63`, leaf `#3ddc7c`, leaf-dark `#8ff0b4` (text tone), leaf-tint `#0f3420`, sky `#8fd3ff`, sky-tint `#0f2a3a`, pollen `#f0bf46`, pollen-tint `#2c2710`, warn `#f5d27a`, danger `#ff8a80`, danger-tint `#3a1414`; new lime `#c8f542`, sprout `#2fd870`, mint `#8ff0b4`, sprout-ink `#04210f`; fonts `--font-sans` Bricolage, `--font-display` Fraunces, `--font-mono` DM Mono; radii control 12px, panel 18px. Base: `color-scheme: dark`, transparent body over the fixed world, links mint, focus ring lime, h1 and h2 in Fraunces (call screens keep their own `font-normal` sans headings via `font-sans`), `.display-title`, `.eyebrow`, `.glass`, `.spot`, `.rise`, `.fx-*` classes and keyframes ported from the portal's `globals.css` (lines 517-750), overflow clip. Fonts in `layout.tsx` via `next/font/google` (Fraunces axes SOFT, WONK, opsz; Bricolage axis opsz; DM Mono 400/500); `themeColor` `#04130b`.
- [ ] **Step 4: Run** the test. Expected: PASS.
- [ ] **Step 5: Commit** `style: Sprout2STEM night-forest tokens and fonts`.

### Task 2: Background world, scroll bar and spotlight

**Files:**
- Create: `src/components/fx/brand-effects.tsx`
- Modify: `src/app/layout.tsx`
- Test: `tests/e2e/look.spec.ts`

**Interfaces:**
- Produces: `export function BrandEffects(): JSX.Element` (client), rendered once in the root layout. Cards opt in to the glow with the `spot` class.

- [ ] **Step 1: Failing tests.** `"the grid world sits behind ordinary pages but not calls"`: `/` and `/admin` have one `canvas.fx-canvas[aria-hidden="true"]` and `.fx-progress`; a call invite page (`/call/<id>/<wrong-key>`) has no `canvas.fx-canvas`. `"scrolling fills the bar along the top"`: on a phone-height viewport of `/privacy`, the `.fx-progress` transform's scaleX goes from 0 to above 0.9 after `window.scrollTo(0, document.body.scrollHeight)`. `"reduced motion stops the world"`: emulate `reducedMotion: "reduce"` after load; two canvas `toDataURL()` reads 300ms apart are equal.
- [ ] **Step 2: Run.** Expected: FAIL (no canvas).
- [ ] **Step 3: Implement** by porting the portal's `brand-effects.tsx`: dark palette only (drop the light palette and the `data-theme`/`data-motion` observers, keep the `prefers-reduced-motion` change listener), `isVideoRoom = /^\/(call|admin\/calls)\//`. Mount in the root layout after `DemoBanner`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: Sprout2STEM grid world, scroll bar and card glow`.

### Task 3: Shared parts

**Files:**
- Modify: `src/components/ui.tsx`, `src/components/brand.tsx`, `src/components/demo-banner.tsx`, `src/components/growth-timeline.tsx`, `src/components/error-screen.tsx`, `src/app/(public)/layout.tsx`, `src/app/admin/(main)/layout.tsx`
- Create: `src/components/nav-pill.tsx` (client)
- Test: `tests/e2e/look.spec.ts`

**Interfaces:**
- Produces: `NavPill({ href, children, exact? })` renders a pill link with `aria-current="page"` when `usePathname()` matches (`exact` for `/admin`). `PageHeader` gains `eyebrow?: string`. `Panel` renders `glass spot rise`.

- [ ] **Step 1: Failing test** `"the top bar shows where you are"`: signed in, on `/admin/times` the link "Interview times" in the Admin navigation has `aria-current="page"` and "Requests" has none; on `/` the "Request an interview" link in Main navigation has none, and on `/apply` it has `aria-current="page"`.
- [ ] **Step 2: Run.** Expected: FAIL (no aria-current).
- [ ] **Step 3: Implement.** Buttons become pills: primary `bg-[linear-gradient(135deg,var(--color-lime),var(--color-sprout))] text-sprout-ink` with a soft green glow; secondary glass (`border-white/15 bg-white/5`); quiet and danger on dark. Inputs: dark fill, `line-strong` border, lime focus. `Panel`, `EmptyState`, `Table`: glass cards. `Alert` and `Badge` read from the dark tints. `PageHeader` h1 gets `display-title`. Brand: the portal's lime-to-green tile mark, Fraunces wordmark, DM Mono subtitle. Header: a floating glass bar (sticky, rounded-full on wide screens) with `NavPill` links in both layouts; footer on glass. Timeline: check mark in `sprout-ink`, stem grows in (`grow-y`). Error screen title uses `display-title`.
- [ ] **Step 4: Run** the test plus `a11y.spec.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `style: Sprout2STEM buttons, cards, top bar and mark`.

### Task 4: Pages

**Files:**
- Modify: `src/app/(public)/page.tsx`, `src/app/(public)/apply/page.tsx`, `src/app/(public)/apply/thanks/page.tsx`, `src/app/(public)/apply/not-eligible/page.tsx`, `src/app/(public)/privacy/page.tsx`, `src/app/(public)/book/[id]/[key]/page.tsx`, `src/app/(public)/book/[id]/[key]/booking-picker.tsx`, `src/app/admin/(main)/page.tsx`, `src/app/admin/(main)/requests/[id]/page.tsx`, `src/app/admin/(main)/times/page.tsx`
- Test: `tests/e2e/look.spec.ts`

- [ ] **Step 1: Failing tests.** `"the home headline settles in word by word"`: the hero `h1` still reads "Help younger students grow into scientists, builders and makers." (accessible name), contains 9 `.hero-word` spans, and the first has a running `animationName` of `rise`. `"reduced motion shows everything at once"`: with `reducedMotion: "reduce"` from the start, every `.hero-word` and `.rise` has `animationName` `none` and opacity 1. The timeline's second step reads "Pick your time".
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Home: eyebrow pill with the round name, word-by-word hero with the lime underline under "grow", timeline in a glass card, departments as glass cards in a grid, the two closing blocks as cards; the copy change above. Other pages: eyebrows where a page has a clear context ("Request an interview", "Your interview", "Admin"), `display-title` on headlines, slot buttons on the booking picker as glass pills that light up when chosen, time rows on Interview times as glass rows. Delays come from `:nth-child` rules, never inline styles.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `style: Sprout2STEM look on every page`.

### Task 5: Verify everywhere

- [ ] `npm run check` (types, lint, 178+ tests) passes.
- [ ] Full Playwright run on desktop, phone, iphone and tablet, then WebKit; then `E2E_APP_ENV=production` for `csp.spec.ts`, `a11y.spec.ts` and `look.spec.ts` on desktop.
- [ ] Screenshots at 1280x800 and 375x812 of home, apply, booking, admin requests and Interview times; look at each with fresh eyes (anything unequal, floating or hard to read gets fixed).
- [ ] Grep the changed page copy for em dashes and stock words (leverage, seamless, empower, unlock, robust, actionable, data-driven, solutions).
- [ ] Update `docs/HANDOVER.md` design notes. Commit.

### Task 6: Show the owner, then put it live

- [ ] Send the screenshots. On the owner's OK: backup, `vercel deploy --prod`, check the live site and its log, then tell them to reload any open Hub tab.
