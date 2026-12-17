# "Watch it grow": design

**Owner's request (2026-12-16):** "Make it like as you scroll the plant sprouts, CAN YOU DO SOMETHING VERY SPECIAL LIKE THAT"; after the proposal below: "i want like a 8k intricate detail with good lighting thing, so yeah, go on" (approval of the proposed design, placed right under the hero).

## Intent

A moment people remember: scrolling down the home page plays a cinematic time-lapse of the clover growing from a seed, telling the round's "seed to bloom" story without words having to do the work. Intricate detail and good lighting, in the same Blender look as the hero.

## What visitors see

A full-screen scene right after the hero. The page holds still while scrolling plays the growth, then lets go and continues to the chapter rail. The soil is cut away behind glass, like an ant farm, so you see underground too:

1. A seed in the soil; it swells and its coat cracks.
2. A root reaches down and branches; fine root hairs appear. Caption: **Roots · I** (One form, no account).
3. A shoot pushes up through the surface, crumbs of soil lifting. Caption: **Stem · III**.
4. Two seed leaves open, then the clover leaves unfold into the four-leaf clover. Caption: **Leaves · II**.
5. The flower stalk rises and the white clover flower blooms. Caption: **Bloom · IV**; a little pollen and the bee arrive (drawn live).

Scrolling back up runs it backwards. Golden-hour light from the upper left, a rim light, haze above ground, droplets of condensation on the glass, pebbles and soil layers in the cut face, shallow depth of field.

With reduced motion: the moments as still pictures with their captions, nothing scrubbing.

**As built (builder's calls while building):** four still moments, one per caption (the seed alone needs no caption). Phones and other portrait screens get the plant's own 1080 × 1440 slice of each frame instead of 960-wide frames: a portrait screen crops a wide frame to a narrow strip, so a slice of the full render is sharper for the same download. Frames start loading once the scene is on screen (it sits right under the hero, so loading "when near" would have meant every visit downloads them); visitors with data saver on get the still pictures.

## How (builder's calls, stated)

- **Blender:** a new scene script, `art/blender/grow.py`, in the hero's style (helpers adapted from `clover.py`), with one growth number `--grow 0…1` driving everything: roots and stems grow along their curves (curve bevel end factor), leaves scale and unfold, the flower opens (the hero's `--open` logic).
- **Frames:** 96 frames rendered at 2560 × 1440, delivered as WebP at 1600 (computers) and 960 (phones), about 8 MB and 4 MB. They load only when the scene comes near, coarse frames first (every 8th) so scrubbing works immediately, the rest filled in.
- **8K:** the final bloom is rendered at 7680 × 4320 and shown (AVIF/WebP, 1920–7680 wide) as the scroll reaches the end, so the finish is razor sharp on any screen. Not every frame is 8K: 96 8K frames would take ~16 hours to render and ~150 MB to download for no visible gain on real screens.
- **Web:** a sticky full-screen section ~400vh tall; a canvas draws the frame for the scroll position, eased with a spring between frames; captions fade in at their beats; the bee and pollen at the end on the hero's physics.
- Free, CSP-clean (canvas + same-origin images), nothing new to install.

## Testing

Browser: the scene is present after the hero, scrolling advances the frame (a `data-frame` counter), captions appear at their beats, the 8K end picture shows at the end, reduced motion shows the still moments, phones get the 960 frames, CSP and accessibility clean.
