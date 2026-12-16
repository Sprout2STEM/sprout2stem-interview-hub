# Hero physics (part 1 of 4): design

**Owner's request (2026-12-15):** after a brainstorm of 45 physics motions for the whole Hub, the owner said "ALL OF THEM!!!!!!!", agreed to build them in four parts, each put live when done, and said "YES START WITH THE HERO AND PUT IT LIVE". This document covers part 1: the 13 motions for the home page hero (the Blender clover under the visitor's live sky). Parts 2–4 (rail and site-wide; form and booking; admin and calls) get their own documents.

## Intent

The hero is the Hub's showpiece: a 4K clover under the sky of wherever the visitor is, with a flower that blooms on hover. The owner wants it to feel alive and physical, like a real garden in real weather that reacts to you. Success: someone landing on the page plays with it (holds the cursor over the clover to keep the rain off, watches the bee, lets the fireflies follow them) and the site still feels smooth. Anti-goals: anything that makes the page choppy (the owner already said it felt "a bit choppy"), strobing or startling effects (visitors include 13–17-year-olds and people with motion sensitivity), anything that needs a paid service, and anything that weakens the strict Content Security Policy.

## The 13 motions (numbers from the brainstorm)

| # | Motion | When | What it does |
|---|---|---|---|
| 1 | Rain hits the clover | rain, drizzle, storm | Drops fall at different depths; a drop stops where it meets a leaf, stem, flower or the ground at its own depth and splashes into 2–4 droplets that fly up and fall back (gravity). A drop whose path passes behind a nearer leaf is hidden there (and doesn't splash). |
| 2 | Puddle ripples | rain, drizzle, storm | Where a drop lands on the ground, a ring grows and fades; flatter the farther away it is (perspective). |
| 3 | Snow settles | snow | Flakes fall and sway; a flake that meets an upward-facing surface (a leaf top, the ground) stays there, building up small white caps; settled snow melts away slowly (faster in daylight phases than at night). |
| 4 | Cursor umbrella | rain, drizzle, storm, snow | Within about 120 px of the mouse, drops and flakes are pushed away from it, so holding the pointer over the clover clears a dry patch beneath it. Touch: pressing and holding does the same. |
| 5 | Scroll wind | rain, drizzle, storm, snow, pollen, fireflies | Scrolling fast blows everything sideways in the scroll's direction (a gust that dies away in about half a second); rain streaks lean with it. |
| 6 | Fireflies | night or dusk, clear sky | About 14 fireflies wander over the clover, blinking like real ones (short glow, then dark for 1–3 s). They drift toward the mouse and circle it like a lantern within about 260 px, and scatter if the mouse moves fast. They match the fireflies already in the night and dusk renders. |
| 7 | Pollen puff | when the flower reaches full bloom, unless it's raining or snowing | About 40 golden grains burst gently from the flower head and drift off on the breeze (random jiggle, drag, a slight lift, the scroll wind), fading out over 4–6 s. At most once every 6 s. |
| 8 | A bee | flower in full bloom, daylight (dawn, day, golden), no rain or snow | A small bee flies in from the right, hovers and moves between spots on the flower head with a buzzing jitter, dodges the mouse if it comes close, and flies off when the flower closes or after 8–12 s. |
| 9 | Dew drops | dawn, no rain or snow | Drops form on leaf tops, grow for a few seconds, then slide downhill along the leaf (gravity along the surface, friction), fall off the edge and splash on what's below. About 12 at a time, each with a tiny highlight. |
| 10 | Thunder shake | storm | After each lightning flash (already there: one gentle flash every 8–15 s), a moment later the picture gives a small shudder (a few pixels, dying away within about half a second). |
| 11 | Swinging labels | wide screens (callouts are shown from 1024 px) | Each callout label sits on its leader line like a tag on a spring: it rocks a little (a degree or two) when the picture moves with the pointer or the scroll, and when hovered, then settles. |
| 12 | Rolling clock digits | always | Each digit of the chip's clock rolls to the next like an odometer, with a small overshoot and settle. |
| 13 | Sun and moon arc | when the scene's time of day changes (picking a place, "Use my location", the 15-minute check) | A glowing sun (dawn, day, golden) or moon (dusk, night) travels along an arc across the sky part of the picture from the old time of day's position to the new one while the scenes fade, then fades away (the renders themselves have no sun or moon). |

Reduced motion (the visitor's setting, switched live): none of these run. The clock shows plain digits, the labels hold still, no canvas is created, and the fog layer stays still, as today.

## Constraints

- **Smooth first.** One canvas for the whole hero and one animation loop (not one per effect). Up to 60 frames a second; if frames run long (average over ~20 ms) it drops to 30 and halves particle counts. It stops completely when nothing is moving (for example a clear afternoon with the flower closed) and wakes on the pointer, the scroll, a bloom or a weather change; it pauses when the hero is off screen and in hidden tabs. Canvas resolution capped at 1.5× device pixels.
- **Strict CSP stays.** No new origins, no inline `style=` attributes, no WebAssembly. Moving things are drawn on the canvas; the few DOM things that move (labels, clock digits, the picture's shake) use classes plus CSS custom properties set through the CSS object model, as the parallax already does.
- **Free and local.** No libraries added. Everything is our own code, extending `src/lib/spring.ts` and the style of `src/lib/petals.ts` (pure, fixed sub-steps, unit-tested).
- **Same coordinates as the picture.** The canvas lives inside the hero's 16:9 `.sky-stage` (inside the edge fade), so positions are fractions of the 4K render and stay on the clover at every screen width.
- **Accessibility.** The canvas is decorative (`aria-hidden`). No flashes brighter or faster than today's lightning. The chip's accessible name and the `[data-clock]` text stay plain text (the rolling digits are a decorative copy beside it).

## Approaches considered

1. **Our own small physics code, one shared loop (chosen).** Extends the existing spring and petal code; pure functions that can be unit-tested; nothing to download; fits the CSP.
2. **A physics library.** Rapier needs WebAssembly, which the CSP blocks unless loosened. Matter.js adds weight for rigid-body collisions this part doesn't need (rain against a surface map is simpler than bodies).
3. **Pre-rendered Blender animation (video) for the bee, dew and pollen.** Most realistic, but heavy and can't react to the pointer.

Blender still does what it's best at: a **surface map** of the hero scene (below), so the weather knows where the leaves are.

## The surface map (made in Blender)

`art/blender/clover.py` gets a `--map <file>` option: for the hero camera, it casts one ray per cell of a 640 × 360 grid (same framing as the 4K renders, flower in full bloom) and records for each cell:

- **depth**: distance along the ray, scaled to 0–254 between the nearest and farthest surface (255 = sky, nothing hit);
- **kind**: sky, ground, leaf (leaflets), stem (petioles and the flower stalk), flower (the head);
- **slope**: how much the surface faces up (normal z, 0–1) and which way it tilts on screen (the normal's sideways component), for snow settling and dew sliding.

Written as a small PNG in `public/art/clover-map.png` (lossless, no alpha; channels: R depth, G kind in the top 3 bits and up-facing in the low 5 bits, B sideways tilt with 128 = level). The browser decodes it once into a typed array (only when rain, snow or dew is active). The flower's bud state (on hover) changes only its head, so one map serves all 12 skies and both flower states.

## How each motion works (the physics)

- **Drops (1)**: each drop has a depth (drawn from the surface map's range, more far than near), speed (as today: drizzle 520–740 px/s, rain 900–1350), and the wind. Every step it looks up the map at its position: if the surface there is within a small tolerance of its depth it hits (splash; plus a ripple on ground); if the surface is clearly nearer, the drop is behind it and is recycled unseen; otherwise it keeps falling. Splash droplets: up 80–160 px/s, sideways ±60, gravity 900 px/s², live 0.3 s.
- **Ripples (2)**: radius grows ~60 px/s from 1 px, alpha fades over ~0.6 s; vertical squash from about 0.15 (far) to 0.4 (near) using the map depth. At most 60 alive.
- **Snow (3)**: flakes as today (40–95 px/s, sway); a flake landing where the surface faces up by more than half becomes settled; settled flakes are drawn into an offscreen layer and melt (shrink and fade) over 20–60 s by daylight, 3–5 minutes at night; at most 1,500 settled (oldest go first).
- **Umbrella (4)**: a push away from the pointer that falls off to zero at ~120 px (square law), strong enough to bend drops around a dome above it.
- **Scroll wind (5)**: scroll speed (smoothed, as the dust does) becomes a sideways wind, capped at ±600 px/s, fading with a 0.4 s time constant.
- **Fireflies (6)**: wander by smoothly turning steering; seek-and-arrive toward the mouse within 260 px, settling into an orbit of ~40 px; flee impulse if the mouse moves faster than ~1,500 px/s; soft walls keep them over the lower two-thirds of the picture. Blink: glow ~0.4 s, dark 1–3 s, each on its own clock.
- **Pollen (7)**: from the flower head's centre (81.1 % across, 33.2 % down the 16:9 picture), small outward speeds (20–60 px/s), random jiggle, drag, slight lift, the base breeze and scroll wind.
- **Bee (8)**: steering with seek, arrive and a buzz jitter (a sum of fast sines); visits two to four spots on the flower head, a second or two each; flees the pointer within ~60 px; leaves toward the right edge. Drawn on the canvas (body with stripes, two flickering wings, a soft shadow), about 1 % of the picture's width.
- **Dew (9)**: drops spawn on leaf-top cells facing up, grow over 4–8 s, then slide along the tilt from the map with friction; when the cell under them is no longer leaf, they fall (gravity) and splash on the next surface.
- **Thunder (10)**: a damped oscillation of the picture's position, about 3 px, ~14 Hz, decaying in ~0.25 s, starting 0.5–2 s after the flash (thunder travels slower than light).
- **Labels (11)**: each label's rotation is a light spring (damping ratio ~0.25, about ±2°) driven by the picture's movement (the parallax) and by hovering the label.
- **Clock (12)**: each digit is a column 0–9 moved by the existing spring (`stepSpring`, ~8 % overshoot); 9 → 0 rolls forward.
- **Arc (13)**: positions on an arc over the sky: dawn low left, day high centre, golden low right, dusk just below the right horizon, night high left for the moon; the body moves along the arc on a spring, glows (sun warm white, moon pale), and fades when the new scene has faded in.

## Testing

- **Unit tests** (Vitest, pure functions with a small made-up surface map): a drop hits a surface at its depth and splashes; a drop behind a nearer leaf is hidden and doesn't splash; ripples only on ground and die out; snow settles only on up-facing surfaces and melts; the umbrella pushes away and leaves far particles alone; fireflies approach and orbit the pointer and stay in bounds; pollen expires; the bee arrives at the flower and leaves when it closes; dew grows, slides downhill and falls off the edge; the thunder shake decays to nothing within a second; the label spring and clock digits settle on their targets; the arc ends at the target position.
- **Browser tests:** made-up places in test mode for each condition (a dawn place, a sunny day place, a clear night place, a stormy place, alongside the existing rainy and snowy ones; test mode only, so the time of day can be fixed). The canvas reports what it's running in data attributes, updated a few times a second (`data-fireflies`, `data-bees`, `data-settled`, …), so tests can check: fireflies at night, a bee after a full bloom on a sunny day and gone after closing, settled snow in a snowy place, splashes in rain, the clock still reading as plain text, and with reduced motion no canvas and plain digits. CSP, accessibility (axe) and the existing hero tests must still pass on all five devices.

## Left to the builder

Exact counts, colours, sizes and timings beyond the numbers above; how the loop and the effects are split into files; the bee's exact drawing; the depth tolerance for hits.
