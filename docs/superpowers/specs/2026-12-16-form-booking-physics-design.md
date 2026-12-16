# Form and booking physics (part 3 of 4): design

**Owner's request:** the 45-motion brainstorm ("ALL OF THEM"), built in four parts, each put live when done. Parts 1 (hero) and 2 (rail, cards, site-wide) are live. On 2026-12-16 the owner asked to "Begin with Part 3": brainstorm numbers 21–30, on the request form (`/apply`), the page after sending (the thanks page and the "Request sent" note on the booking page) and booking (`/book/<id>/<key>`). Same rules as before: our own small physics, nothing with reduced motion, the strict CSP (no inline `style=`; classes, keyframes, and CSS variables set through the CSS object model), free. These pages are where people concentrate, so every motion here is small and brief, and none of it gets in the way of typing or reading.

## The motions

| # | Motion | Where | What it does |
|---|---|---|---|
| 21 | The stem grows as you fill it in | request form | A small plant beside the title grows a leaf for each required answer filled in (name, email, grade, guardian's email for 13–17, free times, department, the required questions, the privacy tick); the stem lengthens on a spring and each leaf unfurls with a little overshoot; with everything filled in, a flower opens at the top. Leaves fold away again if an answer is emptied. |
| 22 | Error wobble | request form | When the form comes back with something to fix, each field with a problem gives a short shake that dies away (a damped oscillation), as well as turning red. |
| 23 | Seed into a pot | request form | Ticking a box or picking a choice drops a seed into it: it falls, bounces lower each time, settles and fades. |
| 24 | Springy time chips | booking | The time you pick pops (scales past and settles on a spring) and its neighbours in the row are nudged aside and spring back. |
| 25 | Squash on press | the send and book buttons | The button squashes when pressed and stretches back past its shape on release, settling on a spring. |
| 26 | Falling reference tiles | thanks page, and the "Request sent" note on the booking page | The reference (S2S-####) drops in letter by letter as tiles that fall, bounce and settle. Screen readers hear the reference once, as text. |
| 27 | Flick the day strip | booking | The strip of days can be dragged with the mouse and thrown: it glides, slows with friction and settles with a day at its edge; touch keeps the phone's own scrolling. The chosen day lifts up on a spring. A drag never counts as a click. |
| 28 | The time flies over | booking | The picked time flies in an arc from its chip to the ticket below, which pops as it lands. |
| 29 | Tumbling clover leaves | booking, right after booking | With the petals, clover leaves (three round lobes) flutter down like paper: they glide side to side and tumble as they fall. |
| 30 | Swaying progress plants | booking page ("Your progress") | The little plants lean as you scroll and spring back upright. |

## How

- **Springs and bounces as curves:** the chip pop, button stretch, seed bounce and tile drop are CSS animations whose timing comes from our physics: the spring curve from `springEasing()` (part 2) and a bounce curve sampled from a falling, bouncing body (`bounceKeyframes()` in `src/lib/physics/motion.ts`: gravity, restitution 0.4). The wobble is a damped sine sampled into keyframes.
- **The form plant (21):** `FormGrowth` reads the form's own fields on `input`/`change` (fields that count carry `data-grow`), springs the stem and leaves (`stepSpringWith`), one small loop that sleeps when settled.
- **Seeds (23):** created on `change` for checkboxes and radios, positioned with CSS variables, removed when their animation ends.
- **Day strip (27):** mouse drag with the same glide and snap as the rail (`glide`, a spring to the nearest card's edge); `click` after a drag is swallowed.
- **Time flyer (28):** a copy of the chip's text in a fixed layer, flown on a parabola toward the ticket's current position (which may be scrolling into view), ~0.6 s.
- **Clover leaves (29):** `src/lib/petals.ts` gets a clover kind with paper-like flutter (stronger side glide and flip); drawn as a trefoil.
- **Progress plants (30):** a spring toward an angle from scroll speed (±8°), written to each plant's `rotate`.

## Testing

Unit: the bounce and wobble curves (start, bounce heights falling, end at rest), clover flutter (stays in the air longer than a petal and drifts sideways). Browser: the form plant grows as fields are filled and blooms when complete; a failed send wobbles the invalid fields; ticking the privacy box drops a seed; the reference tiles spell the reference and read as one label; dragging the day strip scrolls it and a drag doesn't select a day; picking a time sends a flyer and pops the chip; booking shows clover leaves; the progress plants lean when scrolling; with reduced motion none of it (and everything still works); CSP and accessibility clean.
