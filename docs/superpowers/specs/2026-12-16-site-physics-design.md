# Site physics (part 2 of 4): design

**Owner's request:** the 45-motion brainstorm, "ALL OF THEM", built in four parts, each put live when done ("JUST BUILD IT AND PUT IT LIVE"); part 1 (the hero) went live on 2026-12-15. On 2026-12-16 the owner said "Yes, start part 2". Part 2 is the rail, the department cards and the site-wide motions: brainstorm numbers 14–20 and 41–45. The rules from part 1 hold (`2026-12-15-hero-physics-design.md`): our own code (no libraries), pure unit-tested physics in `src/lib/physics/`, loops that sleep when nothing moves, nothing with reduced motion, the strict CSP (CSS custom properties and individual transform properties set through the CSS object model, no inline `style=`), free.

## The motions

| # | Motion | Where | What it does |
|---|---|---|---|
| 14 | Flick and glide | the rail on wide screens | Grab the rail with the mouse and drag it; let go and it keeps gliding, slows with friction, then settles on the nearest chapter on a spring. Wheel and touch scrolling cancel the glide. The hint becomes "Scroll or drag to travel the rail →". |
| 15 | Stretchy ends | the rail on wide screens | Dragging past the first or last chapter stretches the rail with growing resistance (rubber band); it springs back on release. |
| 16 | Hanging from the rail | the rail on wide screens | The rail rod moves above the chapter cards and each card hangs from it on a short cord with a clip; when the rail speeds up or slows down, the cards swing as pendulums (a few degrees, a loose spring) and settle. |
| 17 | Growing vine | the rail on wide screens | A vine with leaves grows along the rod as you travel the rail, its tip trailing the travel on a soft spring (a little overshoot); each leaf unfurls when the vine reaches it. The glowing fill stays under it. |
| 18 | Hanging seed packets | department cards (home page) | The cards hang from their top edge: brushing past one swings it in the pointer's direction, and it rocks back and settles. The existing 3D tilt stays. |
| 19 | Fluttering leaf icons | department cards | When the pointer rushes past (faster than ~600 px/s within ~140 px), a card's pressed-leaf icon flutters (a quick wobble on a loose spring). |
| 20 | Jostling cards | department cards | While one card is hovered, its neighbours shift a few pixels away from it on springs, and drift back when it's left. |
| 41 | Snow on ledges | every public page, in winter or when it's snowing at the hero's place | Snow builds up slowly (over ~20 s) along the top edges of the cards in view; hovering a card (tapping on phones) shakes its snow off in a little shower, and it builds again after ~8 s. With reduced motion the caps are shown still, at full height. |
| 42 | Seasonal fall from scrolling | every public page | Scrolling sends a few things drifting down behind the content, by the visitor's season: snowflakes in winter, blossom petals in spring, dandelion fluff in summer, leaves in autumn. They flutter (sway, tumble), are blown by the scroll, and pile up at the bottom of the page, where a fast mouse kicks them up and they fall back. |
| 43 | Tilt your phone | the hero, on phones | Tilting the phone shifts the hero's depth (the same parallax the mouse drives on computers) and the angle of the rain. Android: automatic. iPhone (Apple requires a tap to allow motion): a small "Tilt" button in the hero; remembered on the device. |
| 44 | The logo leans | the top bar | The sprout in the logo leans into fast scrolling and springs back upright. |
| 45 | Page moves with overshoot | moving between pages | The slide-in when changing pages follows a real spring curve (it goes a few pixels past and settles) instead of a smooth ease. |

**Season** (for 41 and 42): from the visitor's local date, flipped for the southern hemisphere (by the latitude of a place chosen in the hero, else by the browser's time zone). Snow on ledges also appears whenever the home page's sky says snow.

**Where it runs:** the public pages (home, request form, thanks, booking, privacy). Not on admin pages or call screens (calm work areas), as agreed.

## Constraints

- One site-wide loop (`SiteLife`, in the root layout) for 41, 42 and 44, with two canvases: one behind the content (the seasonal fall and its pile, inside the scene, so it never covers text) and one above the cards but under the top bar (the snow caps and their shower), both `pointer-events: none`. The rail and the department cards keep their own small loops (they exist on one page), each asleep when still.
- Smooth first: particle counts capped (at most 60 falling, 150 in the pile, 1 snow cap column per 4 px of card edge), drawing only what's on screen, canvases at most 1.5× device pixels.
- The rail's existing behaviour stays: scrolling still travels it, the reached card lights, phones and reduced motion keep the plain list.

## How it works (the physics)

- **Glide (14)**: the drag moves the page's scroll (the rail is driven by scroll), so dragging and scrolling never disagree. Release velocity decays exponentially (friction ~3.5 /s); below ~40 px/s it springs to the nearest chapter's scroll position.
- **Rubber band (15)**: past an end, the extra drag distance `d` shows as `limit × (1 − 1 / (d / limit × 0.55 + 1))` (limit 140 px); released, it springs back to 0.
- **Pendulums (16, 18)**: θ'' = −ω²θ − 2ζωθ' − k·a, where `a` is the pivot's sideways acceleration (the rail's travel) or an impulse from the pointer's speed; ω ≈ 2π × 0.9 Hz, ζ ≈ 0.12–0.2, clamped to ±6°.
- **Vine (17)**: an SVG path along the rod, drawn by its dash offset; its progress follows the rail's on a spring (stiffness 40, damping ratio 0.55).
- **Flutter and jostle (19, 20)**: the existing spring (`stepSpringWith`), loose for the flutter, firm for the jostle (8 px away from the hovered card's centre).
- **Snow caps (41)**: a height per 4 px column along each visible card's top edge, between its rounded corners, growing ~0.3 px/s to ~5 px with a little noise; a shake turns each column into a falling particle (gravity, a little sideways drift, fading after ~120 px).
- **Falling things (42)**: spawned in proportion to scroll speed; each falls at a slow terminal speed with a sideways sway and a tumbling flip (paper-like flutter), pushed by the scroll's wind; on leaving the bottom of the screen it joins the pile, drawn on the page's bottom edge when that's in view; a pointer faster than ~500 px/s through the pile throws nearby pieces up and away, and they fall back onto it.
- **Tilt (43)**: `deviceorientation` gamma (left/right) and beta (relative to how the phone was first held), ±30° mapped to −1…1, swapped in landscape; shared through a small store read by the hero's parallax and rain.
- **Logo (44)**: a spring toward an angle proportional to scroll speed (±12°).
- **Page moves (45)**: the slide-in's timing is a CSS `linear()` curve sampled from the same spring (stiffness 170, damping ratio 0.62, ~8 % overshoot); browsers without `linear()` keep today's ease.

## Testing

Unit tests for the new physics (glide decay and snap target, rubber band limit, pendulum swing and settle under a pivot acceleration, snow cap growth and shake, falling-piece flutter and pile landing and kick, tilt mapping, the spring easing curve). Browser tests: dragging the rail moves it and it settles on a chapter; stretching past the end springs back; cards swing (`--swing` non-zero) while the rail moves and settle; the vine grows; department cards jostle and flutter; snow caps appear in winter (test mode can force the season) and a hover shakes them off; scrolling drops seasonal pieces and they pile at the bottom; the logo leans while scrolling; nothing of this with reduced motion; CSP and accessibility clean on all five devices.

## Left to the builder

Exact counts, colours and shapes; how files are split; the cord and clip drawing; how test mode forces a season.
