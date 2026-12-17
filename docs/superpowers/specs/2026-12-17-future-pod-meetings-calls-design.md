# Futuristic growth pod, Sprout2STEM meeting links, call upgrades: design

**Owner's request (2026-12-17):** after seeing "Watch it grow" live: "NOO, I DONT LIKE IT CAN YOU PLEASE MAKE IT MORE FUTURISTIC PLANT THEMED, AND CAN YOU PLEASE MAKE A CUSTOM MEETING LINK GENERATOR WHICH IS SPECELIZED FOR SPROUT2STEM, AND THEN ALSO UPGRADE THE MEETING CALL SYSTEMS WITH NO EXTRA COST, AND ALSO ADD A LOT MORE FEATURES IN THE INTERVIEW CALL SYSTEM. BUT STILL MAKE IT SCROLL BASED THO". The design below was proposed and approved: "yes, RUN WITH IT, AND PUT IT LIVE, I GIVE YOU FULL PERMISSON TO DO WHATEVER YOU WANT AND PLUS, STILL DONT MAKE IT CHOPPY OR ANYTHING".

## 1. The scroll scene, futuristic (replaces the soil cut-away)

Still scroll-based, still a Blender time-lapse (96 frames + an 8K finish), same page mechanics (plate + plant strips, spring, cross-fade; `grow-scene.tsx`). The new picture: a glowing glass growth pod in a dark lab. The seed is an amber capsule in clear gel; the roots grow down through the gel as lit cyan lines, the side roots stepping like circuit traces with glowing nodes, light travelling along them; the shoot rises out of the gel through a floating holographic ring, light pulsing up the stem; the clover's leaves have faintly glowing veins; the flower blooms and the 8K render takes over, with pollen and the bee. Background: a dark lab wall of faint glowing plant cells, soft cyan and amber lights out of focus. On the page the captions become holographic readouts (stage number, growth percentage, cyan leader lines with a pulsing ring), with motes of light drifting (drawn live). Smooth: nothing jumps (spring, cross-fade, coarse frames first), and the section melts into the page above and below.

## 2. Sprout2STEM meeting links

A new **Meetings** page in `/admin`. **New meeting**: a name (e.g. "Robotics weekly"), optional date and time, optional agenda. Each meeting gets a link with its name in it (`/m/robotics-weekly-k7f3q`), with **Copy**, **Email it** (from the Sprout2STEM Gmail), a **QR code** and **Add to calendar** (.ics). Guests open the link, see a branded "Ready to join?" with the meeting's name and agenda, type their name and knock; an admin (signed in with the admin password) lets them in. A link keeps working until the meeting is ended or deleted. Meetings use the same call engine as interviews (and get every upgrade below).

## 3. Call upgrades, no extra cost

Joining in about a second (the setup messages are waited for on the server instead of checked every 2 seconds), reconnecting by itself, a signal-strength icon per person, choosing the camera, microphone and speaker, background blur (on the device), noise cleanup, sharper video when only two people are in the call. Still free: video goes straight between browsers; no paid relay. (Known limit, unchanged: some strict networks block direct connections; a free relay would need an account, left for later.)

## 4. More interview-call features

Beside the video, for the team: the department's interview questions with a timer for each, private notes saved to the request, and the scorecard right in the call. For everyone: raise hand, pin someone, grid or speaker view, pop-out video (picture-in-picture), keyboard shortcuts. For admins: mute everyone, remove someone, lock the room. A sound when someone is waiting to be let in.

Not included (privacy, applicants are 13–17): live captions (free browser captions send voices to Google or Apple) and recording.

## Approaches

The owner handed over the how ("do whatever you want"). Calls: improve the existing peer-to-peer engine (free) rather than a hosted video service (costs, and student video leaving the Hub). Meetings: reuse the call tables with a meeting in place of a request, rather than a second engine. Scene: re-render in Blender (the site's 3D look) rather than drawing it live.
