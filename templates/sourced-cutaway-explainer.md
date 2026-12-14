# sourced-cutaway-explainer

## about
A calm, sourced documentary explainer of how a real thing is made, extracted or works, one question answered with one reason: one continuous camera travels through a muted, semi-realistic CUT-AWAY of the real place (layers of ground, the inside of a plant, a machine opened up) while the narrator walks through the real steps, each caused by the last. Beside the drawing, real evidence is pinned in: framed black-and-white photos of the real machines and sites (from Wikimedia Commons, credited on screen), clippings of the source's own sentences with the key words underlined, and small honest print under every picture ("Cut-away view, illustration", the source). The narrator's words appear one by one at the top, one key word in a blue selection box. Opens by correcting the picture most people have, ends back on it with the answer in plain words. For energy, industry, infrastructure, geology, engineering and "how does X really work / how is X made" briefs. Not for character stories, comedy, history narratives or lists of kinds.

## look
Where this differs from the rules above, this wins.
- The frame is three fixed bands, always:
  - Caption band, y 0 to 500: near-black, the host writes the narrator's words here (centred at y 360). Shots draw NOTHING in it.
  - Picture band, y 520 to 1460 (940 px tall, full width): the only place shots draw. Hard straight top and bottom edges, no border, no rounded corners.
  - Print band, y 1460 to 1920: near-black, holds only the source line (h.note, y 1512). Shots draw nothing else in it.
  - kit.bg paints all three bands every frame: the caption and print bands in the ground colour with a faint square grid (1 px lines every 48 px at 5 to 7% white, sliding up 4 px a second), then the picture band's scene for that background name, edge to edge (x 0 to 1080, y 520 to 1460).
- The ground is the KIT's job, never an asset's: kit.bg draws the cut-away layers full width, so every shot stands in the same place. Backgrounds (exactly these four names): "surface" (a dark dusk sky strip, the surface line at y 760 with a thin earth strip, the layers below it to y 1460), "section" (only the layers, filling the band: the camera is underground), "deep" (the lowest, hottest layers: the same streak texture, the bottom 30% warmed toward the amber accent at 15 to 25%), "close" (a dark soft radial gradient, lightness 0.18 at the centre to 0.12 at the edges, for close-ups of a machine, a material or a map).
- The picture band is a documentary illustration: muted, desaturated and semi-realistic, as if from a careful 3D render softened into flat paint. Soft gradients for light (top-left lighter, bottom-right darker), thin dark edges only where two surfaces meet, never thick cartoon outlines, never bright saturated fills, never cartoon faces.
- Cut-away cross-sections, the signature picture: the ground (or wall, or casing) is sliced open and seen from the side. Ground layers are horizontal bands 60 to 220 px thick, each a slightly different grey with a vertical gradient, filled with fine horizontal streaks (1 to 2 px lines, 8 to 15% lighter or darker, random lengths 40 to 400 px, drawn once with h.cache) so they read as rock strata; a slightly wavy boundary line between layers; the surface strip on top in a muted earth colour with a thin dark sky above it. Pipes, wells and shafts are thin vertical or curved double lines (outer wall light grey, a dark core) cut into the layers.
- Close-ups (a part, a material, a grain of rock) are the same thing drawn big with soft shading: rounded polygons in 3 or 4 greys with a soft light gradient, tiny pits and specks for texture, and a hair-line darker edge.
- Real evidence, drawn by the engine's helpers (never by hand): h.photo (framed photo, black and white: always {grey: 1}), h.quote (paper clipping), h.note (small print). See ## shots.
- Labels: the part's name in UPPERCASE, bold, 40 px, white, NO panel behind it (a soft dark text shadow: shadowColor rgba(0,0,0,0.85), shadowBlur 10, then reset it), with a 2 px leader line (white at 60%) from the label to the exact point it names, ending in a 6 px dot. At most 2 labels on screen, each at most 18 characters, placed where its measured width fits inside x 60 to 1020.
- Maps: always the engine's real map, drawn like this in place of h.route: v = h.countryView([names], 540, 990, 960, 820) fits the named countries in the picture band; these return Path2D objects: ctx.fill(h.landPath(v), 'evenodd') for all land (lightness 0.24), ctx.fill(h.countryPath([names], v), 'evenodd') for the named countries (lightness 0.40), ctx.stroke(h.borderPath(v)) for thin borders at 25% white; each named country gets an amber dot at const [lo, la] = h.countryCentre(name), const [px, py] = h.geo(lo, la, v), with its UPPERCASE name beside it. For countries far apart (several continents), a flat world view: v = {proj: 'merc', x: 540, y: 1000, r: 170, lon0: 10, lat0: 15}.
- Numbers: one big number at a time, 96 to 120 px bold white, its unit after it at 40% of the size (for example a number then a small "KM"), centred over the picture or beside the thing it measures. Never a bar, gauge or scale unless it is filled exactly to the real value (a 0 to 20% bar showing 15% is filled three quarters); the big number alone is better (no h.graph here).
- Colour is a set of relations (OKLCH), whatever the topic:
  - Ground (the bands, sky): near-black, lightness 0.13 to 0.16, chroma at most 0.01, hue about 280 (a hint of cool).
  - Picture: neutral to slightly cool greys, lightness 0.28 to 0.65, chroma at most 0.02; ground layers alternate between about 0.30 and 0.50; machines and pipes lighter (0.60 to 0.85).
  - Earth tint for soil, rock faces and dusk land: lightness 0.35 to 0.55, chroma 0.03 to 0.05, hue 50 to 80 (muted brown-grey).
  - ONE warm accent for what the story moves or what matters right now (heat, hot fluid, pressure, the flow): amber, lightness 0.75 to 0.80, chroma 0.08 to 0.10, hue 75 to 90. It is the only bright colour in the picture; it glows softly (the shape drawn again 1.1x larger at 25% opacity).
  - A cool second accent only when two things flow against each other (cold water in, hot water out): slate blue, lightness 0.55, chroma 0.08, hue 250 to 260.
  - Text: white (lightness 0.97); earlier caption words grey. The brightest things in the picture (labels, the big number, photo frames, the tips of growing pipes) are near-white, so the frame has strong contrast against the near-black ground (the reference measures 13 to 1).
  - palette.accent = the amber accent, palette.accent2 = the slate blue.
- kit.panel: a dark plate (lightness 0.20, 85% opaque), corners 6 px, a 1 px border at 15% white. kit.title: text only, bold, white, a soft dark shadow (blur 8). kit.font: "Selawik". kit.post: a very light vignette and fine film grain (2% noise, seeded per frame); no colour wash.
- Canvas helpers, exactly as the engine defines them: h.rng(seed) returns a FUNCTION (const r = h.rng(7); then r(), r() give 0 to 1); never use h.rng(seed) itself as a number. h.rr(x, y, w, hgt, r) and h.poly([[x, y], ...]) take NO ctx argument and only build a path: call ctx.fill() or ctx.stroke() after them. Slow static layers (strata streaks, rock texture, a map) are drawn once with h.cache(key, w, hgt, g => ...) and placed with ctx.drawImage.

## motion
- One continuous documentary camera: the reel feels like a single take. Each shot starts where the last one ended and moves the camera once: a slow pan down from the surface into the ground, a push in on a part (scale up 1.5 to 4x around the part over 1.5 to 2.5 s, easeInOut), a pull out to the whole, or a slide along a pipe. Do the camera with ctx.translate / ctx.scale inside the picture band (clip to it with ctx.rect(0, 520, 1080, 940); ctx.clip() inside a save / restore).
- Things build themselves as they are named: a pipe or well grows down (its end moves at a steady speed with a bright tip), a crack spreads in short jagged steps, a layer fades in, a label's leader line draws itself in 0.3 s and then its text appears.
- Flow is always visible: whatever moves (water, steam, heat, fluid, electricity) is dashes or small dots travelling along its path at a steady speed, in the amber accent (hot) or slate blue (cold), never a static arrow alone.
- Slow and calm: no bounces, no overshoot, no shakes, no flashes. Arrivals easeOut over 0.4 to 0.7 s, camera moves easeInOut over 1.5 to 2.5 s. Motion shows something new (a flow starting, the camera moving to a part); between changes the flow dots and the steam keep moving.
- One new thing at a time, each on its own word: the camera move, then the part, then its label 0.3 s later, then the flow, the photo, the quote or the number: spread over the shot's sentences, the last one on the cue word.
- Evidence arrives on its word: a photo rises in on the cue word that names its thing; a quote drops in at the start of the line it backs; the underline draws while that line is said.

## story
- ONE question, and ONE why: HOW it is made or done, and the one reason it works. Say both to yourself first, and keep only the facts that serve the why.
  Good: "How do you get salt out of solid rock without digging?", because "water carries it up".
- The narration: plain second-person documentary voice ("You drill down to it"), everyday words beside the real names of real parts, no adjectives of wonder. Two or three short sentences a shot, at most 14 words each; a long one is followed by a short landing one.
- The answer is the real procedure: the steps of the MOST COMMON way it is done today, in their real order, from the reference. Never a rare or experimental way, never a list of kinds.
- Hook: the picture most people have of the subject, corrected ("[The familiar thing] isn't [what most people picture]."), then the question: "So how do you get [it] out of [where it really is]?" or "So how does [it] become [what we use]?" The next shot says what is really there, plainly.
- Then the steps, at most three PHYSICAL ones (something is drilled, rises, flashes, spins, turns, cools, goes back down), each caused by the last: the first one's line starts with "First," and the others with "So", "But" or "Then". Each names ONE real part and says what it does to the flow. The step that holds the why may take two shots: what happens, then why.
- The payoff answers the question, with one real number from the reference that belongs to that answer (how much comes out, how hot, how long it takes), at most one number in a sentence.
- The last line calls back to the hook's picture with the answer ("So that [familiar thing] isn't [what we pictured]. It's [what it really is].").
- Name the place in one of the lines when the reference names a real site or region.

Example script: copy its pace and shape, with your own subject. 75 s, 8 shots, about 150 words:
hook "The salt on your table isn't always from the sea. A lot of it comes from solid rock. So how do you get it out without digging?" / truth "An old sea dried up here, long ago. It left a thick bed of salt, deep under the ground." / step (drill) "First, you drill a narrow well, straight down into the salt. Then you send plain water down it." / step (the why) "Why water? Because salt disappears in it, like sugar in hot tea. So the rock turns into very salty water." / step (the way up) "But now the salt is still down there. So more water pushes in, and the salty water rises." / step (the pan) "Then it boils in a big closed tank. The water leaves as steam. The salt cannot, so it stays." / number "And that is a lot of salt. Every litre leaves about three hundred grams behind." / callback "So nobody has to dig that salt out. Water goes down, and carries it up to your table."

## plan
- Pace: 70 to 80 s, or what the request asks; 6 to 8 shots, about 150 words in all, about 20 a shot. A shorter reel has fewer steps, at the same calm voice. The engine leaves 0.5 s between lines and 1.3 s after the line with the cue word: choose a cue word in the second half of the shot and put the main change on it. Slower is not still: before it, something new is seen at least every 3 s, each on its word.
- Structure: 6 to 8 shots in this order of beats:
  1. hook: the familiar picture, corrected, and the question. On screen: background "surface", the familiar thing drawn at the surface, and a real photo of it pinned beside it on the word that corrects the picture.
  2. truth: what is really there: the camera pans down from the surface into the layers ("surface" sliding up into "section"), then, on the cue word, the place marked with a soft amber glow and its UPPERCASE label.
  3. step (2 to 4 shots for at most three steps), in the real order. Each step BUILDS on the picture of the shot before (the shaft grows down; the flow starts; the machine appears at the surface; the flow returns) and the camera pushes in on the part doing the step; that part gets its UPPERCASE label; then a real photo of that part, machine or site, or a quote of the reference sentence that states the step, when it helps the why.
  4. number: the payoff, the answer with its real number and unit from the reference (the big number over the finished cut-away with the flow running end to end, or, when the answer is about a place, the engine's real map of it, see ## look Maps, with the big number above it).
  5. callback: back at the surface, the hook's picture, now with the whole working cut-away under it: the bright flow travels the whole way and reaches the familiar thing on the cue word. The lines answer the question in plain words.
- Evidence: 2 or 3 photos (the hook's familiar thing, then the real machines, structures or sites of the steps; Commons finds famous sites by their proper name alone, or common things by their 2-word common name) and at most 1 quote of the reference's own sentences (in a step or the number shot). Never a photo and a quote in the same shot, never photos in two shots in a row.
- The JSON also has these two keys, beside "style", "assets" and "shots". This shows only their form; fill them for your own subject: "photos": [{"id": "farm_windmill", "shot": 3, "shows": "a real farm windmill on its steel tower", "search": "farm windmill", "also": ["Aermotor windmill"], "label": "a farm windmill"}, ...] and "quotes": [].
- Every shot idea states: the camera move, what is drawn in the picture band, the label(s), the photo or quote (by id, where it sits, on which word), the flow, and the small print for h.note (honesty notes plus "Wikipedia: [article]" when the shot uses a reference fact).
- Every name, number, step and order comes from the REFERENCE. Numbers on screen are digits with their unit; in lines they are words.
- Music: feel Calming, Mysterious (the reference has NO music bed, only the voice and small sounds: keep the bed quiet and plain, a slow pulse, no drums or swells), 80 to 100 bpm; payoff_shot is the number shot (the scale lands there). Sound effects: a soft "pop" on the line where each photo, quote, label or big number appears (the reference has about one every 4 to 5 s), nothing else; never a whoosh, boom or thunder.
- Voice: one male narrator, American, plain and unhurried, matter-of-fact.

## assets
- 2 or 3 assets, the main drawn STRUCTURES, in the documentary illustration style (muted greys, soft gradient light from top-left, hair-line darker edges, no outlines, no faces, no text). Each is drawn on its own with nothing behind it: NO ground, rock layers, sky, box or backing rectangle inside an asset (kit.bg draws the ground under it).
  1. the shaft or well as built in the ground: a long vertical double-line pipe (outer walls light grey, a dark core, steel collars every 120 px) with its wellhead on top, about 160 px wide and 900 px tall at scale 1, a param "depth" (0 to 1: how much of it is built, growing down from the wellhead) and a param "flow" (0 to 1: hot fluid rising inside it as amber dashes moving up with p.t).
  2. the key machine the steps turn on, opened up in a 3/4 cut-away (its housing with the front cut away so the inner part shows: blades, rotor, coils), 700 to 900 px wide, with a param "spin" (0 to 1, its moving part turns with p.t when 1).
  3. optional: the familiar surface structure (the building, tower or plant people picture), a side view standing on a thin ground line, 700 to 1000 px wide, with steam or exhaust as a param.
- Descriptions give the real silhouette and proportions from the reference (how tall to how wide, where parts join, which parts sit above or below ground), the 3 or 4 greys used, and where the amber accent goes (only on the hot or moving part).
- Ground layers, pipes between assets, flows, cracks, labels, maps, numbers and dots are NOT assets: the kit draws the ground, the shots draw the rest.

## shots
- Draw only inside the picture band (x 0 to 1080, y 520 to 1460). Clip to it for camera moves. The host writes the caption at y 300 to 430: never draw there; every label, number and panel of yours sits between y 560 and 1400. Never paint a solid fill over the whole band (use kit.bg; add shapes on top).
- Layout inside the band:
  - Drawing: fills the band; its main subject 500 to 900 px tall or wide, centred or on the left two thirds when a photo sits on the right.
  - Photo inset: h.photo(id, x, 560, w, hgt, {k: lt - h.cue('word'), grey: 1}) with w 420 to 560 and hgt = w / aspect (at least 240, at most 380): top-right (x = 1020 - w) or top-left (x 60) of the band. Its credit line takes the 90 px under it: keep every label, line and drawing of yours out of the photo and that strip. Never covering the part being labelled; draw a 2 px leader line from the photo's edge to the drawn part it shows.
  - Quote: h.quote(id, 60, 540, 960, {k: lt - sh.lines[0].start}) across the top of the band, with the drawing continuing below it (from y 800); no photo in that shot.
  - Labels: left side (x 60 to 520) or beside their part, never over the photo or quote.
  - Small print: call h.note(['<1 or 2 honesty notes>'], 'Wikipedia: <article>') as the LAST thing every frame, where <article> is the title of the REFERENCE article the shot's fact comes from (listed in the request), never a description. Notes are true descriptions of the picture: 'Cut-away view, illustration', 'Not to scale', 'Depths illustrative', 'Time compressed', 'Flow shown in amber'.
- Continuity: kit.bg keeps the same layers, the shaft asset stands at the same x (about 420) and the surface line at y 760 whenever the surface is in view, from shot to shot, so the camera moves through one place. A step shot starts from the picture the shot before ended on and adds one thing.
- Motion shows something new: a pipe growing, flow starting, a slow camera move (scale 1.00 to 1.04 over the shot) to the next part; the flow dots and the steam keep moving under it.
- Text: labels 40 px bold uppercase; one big number 96 to 120 px. Measure text with ctx.measureText and keep it inside x 60 to 1020.

## example
{
  "style": {
    "name": "grey cut-away documentary",
    "description": "A muted documentary illustration between two near-black bands: the ground sliced open in soft greys with fine streaks, thin dark edges, light from the top left. Only what the story moves is bright, in one warm amber. Plain, slow and exact.",
    "palette": {"bg": "#090a0e", "ink": "#030305", "accent": "#d4b273", "accent2": "#5174a0", "text": "#f5f5f5", "rock_dark": "#2a2e34", "rock_light": "#5f636a", "steel": "#9fa5ac", "earth": "#65513e"},
    "font": "Selawik",
    "backgrounds": [
      {"name": "surface", "description": "a dark dusk sky, a thin brown earth strip with the surface line at y 760, and streaked grey layers below it"},
      {"name": "section", "description": "only the layers: wavy grey bands with fine horizontal streaks, one of them paler and grainy"},
      {"name": "deep", "description": "the lowest layers, the bottom third slightly warmed toward amber"},
      {"name": "close", "description": "a dark soft radial gradient for close-ups"}
    ]
  },
  "asset": {
    "id": "well",
    "kind": "prop",
    "description": "A narrow farm well, a long vertical double-line pipe about 160 px wide and 900 px tall: light grey outer walls, a dark core, a steel collar every 120 px, a low round wellhead on top and a short slotted foot. A thin steel rod hangs down the middle of the core and ends in a plunger, a flat disc as wide as the core. Soft light from the top left, hair-line darker edges, nothing behind it.",
    "w": 160,
    "h": 900,
    "animated": true,
    "params": [{"name": "depth", "type": "number", "description": "0 to 1: how much of the well is built, growing down from the wellhead"}, {"name": "flow", "type": "number", "description": "0 to 1: water rising in the core as amber dashes"}, {"name": "stroke", "type": "number", "description": "0 to 1: how far the rod and its plunger are lifted"}],
    "states": [{"depth": 1, "flow": 1, "stroke": 1}, {"depth": 1, "flow": 0, "stroke": 0}, {"depth": 0.4, "flow": 0, "stroke": 0}]
  },
  "shot": {
    "idea": "Background section. The well stands at x 420; the camera pushes in slowly toward its foot and comes back. On 'rod' (line 0) the steel rod brightens from top to bottom. On 'plunger' (line 0) the label 'PLUNGER' draws its leader line to the disc. On 'windmill' (line 1) the photo farm_windmill, 440 px wide, rises in at the top right and the rod starts to go up and down (stroke 0 to 1 and back). On the cue word 'water' (line 2), late in the shot, amber dashes climb the pipe, higher with every stroke. Small print: 'Cut-away view, illustration', 'Flow shown in amber', 'Wikipedia: Windpump'.",
    "background": "section",
    "uses": ["well"],
    "demo": {"how": "the rod goes up and down, and with every stroke the amber water stands higher in the pipe", "start": "the empty well in the grey layers, as the shot before left it", "end": "amber water climbing the pipe above the labelled plunger, the photo of the windmill at the top right"},
    "carry": [{"thing": "well", "x": 420, "y": 990, "scale": 1, "look": {"depth": 1, "flow": 1}}],
    "sfx": [{"line": 0, "at": "end", "offset": -0.3, "kind": "pop"}, {"line": 1, "at": "start", "offset": 0.4, "kind": "pop"}]
  }
}

## checks
asset text: none
photos: commons
captions: select
numbers: reference
beats: hook, truth, step, number, callback
required beats: hook, step, number, callback
shots: 6 - 8
length: 70 - 80
words per second: 2.1
lead: 0.2
tail: 0.4
breath: 0.5
land: 1.3
subject size: off
reference analysis: studio/refs/oil-type
gate static_band: info
gate alive: info

## director
- Flag: more than 3 s in which nothing new is seen; anything drawn in the caption band (y 0 to 500) or the print band below y 1460 except the small print; a photo missing its frame or shown in colour; a photo that does not show what the line names; a photo or quote covering the labelled part; two photos in one shot; a label that names the wrong part; flow that does not move; cartoon outlines, saturated colours or faces; a shot whose camera jumps to an unrelated place instead of moving through the same cut-away; steps out of the real order, or a step that does not follow from the one before; a number without its unit.
- Check every name, step, order and number against the reference; remove a number rather than keep a doubtful one.
