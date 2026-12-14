# lowpoly-cutaway-explainer

## about
A PS1-style low-poly 3D explainer hosted by a cartoon animal in a suit. The engine renders real 3D at 270 x 480 and blows it up 4x with hard pixels: flat-shaded models of a few hundred triangles, 64 px textures painted by code, vertices snapped to the pixel grid (a slight wobble), dithered colour. The host stands beside the real thing the reel explains, answers one question with one reason, in short first-person sentences, and strikes a new pose on every sentence. The thing is explained in two or three numbered steps, each leading to the next: on each step it is sliced open down the middle, the halves slide apart, and ONE part inside is labelled. It opens on the question and a common wrong idea, walks the steps, lands on the one reason with its real number, and ends where it began. For how a machine, device, organ, natural feature or building works inside, part by part (engines, appliances, gadgets, the body, volcanoes, plants, buildings). Not for stories, history, comparisons of many things, maps or data.

## look
Where this differs from the rules above, this wins.
- The engine draws the whole picture (sets, host, subjects, lighting, pixels, dither) from the plan's specs; the shots only place things and draw the header and one label. Nothing else is drawn in 2D canvas: no gradients, ctx shapes, contact shadows, ink outlines, h.graph or h.route.
- Low poly, flat shading: every model is built from boxes, cylinders and cones with 4 to 10 sides, lathes, prisms and pipes, a few hundred triangles each, every triangle one tone, lit from the upper left. No outlines anywhere: shapes are told apart by facet tone and texture.
- 64 px textures, painted by code: every surface carries a small pixel texture in its own colour (fine speckle on plastic and cloth, brushed metal, a grille on vents, dense fins on coils, planks on wood, bricks, tufted grass); the texels show as chunky pixels.
- Colour is a set of OKLCH relations by role; the plan picks hex values that keep them:
  - Outdoor set: grass lightness 0.67 to 0.73, chroma about 0.15, hue about 128; sky from a blue-violet top (lightness about 0.68, chroma 0.12, hue about 265) to a soft pink bottom (lightness about 0.80, chroma 0.08, hue about 350) with pixel clouds; wood lightness 0.53 to 0.63, chroma 0.09, hue 50 to 65; pine green lightness about 0.57, chroma 0.12, hue about 144.
  - Studio set (the subject alone, big): ONE hue at least 120 degrees round the wheel from the hook's set (a cool teal or blue studio after a warm room, a warm one after the green yard), chosen for the subject's story (the reference used dusk violet for heat, pink for an organ, warm beige for a machine), the backdrop light: lightness 0.68 to 0.82, chroma 0.07 to 0.12 ("wall" a little darker than "wall2"); the floor ("ground") the same hue about 0.08 darker, never below lightness 0.58 (it carries a tiled grid). The subject's casing stands out against it (at least 0.15 lightness apart or 90 degrees of hue away).
  - Room set (a thing that lives indoors): a warm light wall (lightness 0.72 to 0.84, hue 60 to 90, never grey or purple), planks floor in wood, a window with sky, a plant, a rug in a saturated red or teal.
  - The whole reel is colourful like the reference (about 250 colours on screen, 6 colour scenes): at least four hue families across its sets (grass green, sky blue-violet, warm wood, the studio hue), never one tint over everything.
  - The host: fur and muzzle in the real animal's colours; ONE saturated suit colour (lightness 0.60 to 0.70, chroma 0.14 to 0.18) and a tie in a second hue about 40 to 140 degrees away; dark trousers (lightness about 0.35, cool); mitten hands and shoes near-black.
  - The cut: the dark cut face of a slice is deep violet (lightness about 0.17, chroma 0.04, hue about 327) with bright orange triangle edges (lightness about 0.70, chroma 0.16, hue about 50): palette "cut" and "edge".
  - Text: white (lightness 0.98) with a near-black outline (lightness about 0.15, slightly violet, palette "ink"); the header numeral and the label in a warm yellow (lightness about 0.87, chroma 0.16, hue about 90, palette "accent").
  - Inside parts: each its own clear hue (cold things blue to cyan, hot things orange to red, moving parts grey metal, fluids their real colour), never the casing's colour.
- The host is a cartoon animal in a suit that fits the brief (for example a penguin or a polar bear for something cold, a fox or a dog for a machine, an owl for a body part): never a raccoon, and never a yellow suit with a red striped tie. Big eyes with a coloured iris; a mask patch only if the real animal has one.
- Type: "Nunito", heavy, white with a thick dark outline. The step header top left: "k/N" in the yellow accent, then the step's name in white, 64 px, one or two lines.

## motion
- A new pose on every sentence: the host snaps (0.16 s, the one fast thing in a shot) into a different pose at the start of each sentence of the narration and holds it, while the engine breathes it, blinks it and moves its mouth with the voice. The pose acts the sentence: point or present at the part being explained, shrug at a wrong idea, count for a number, shiver or fan for cold or heat, think at a question, arms_up at the payoff, wave to open and close.
- The slice: on the word that names what is inside, the casing splits down the middle and the two halves slide apart over 0.6 s (easeOut) and stay open; the inside parts stay in place. The label pops 0.3 s later on the word that names the part and holds to the end of the shot.
- The part at work glows (glow on that inside part) from the cue word, the word that says what it does: heat, cold, current, flow.
- Camera: two setups in a shot, each held 3 s or more: in a step shot "wide", then the part or the subject once the slice is open; in the others the second one comes on the cue word; "face" for a reaction. Within a setup the camera may orbit slowly (6 to 12 degrees, angle animated with lt) or push in to show something new, then hold.
- Between steps the subject stays where it was (same set, same place); the slice closes again at the start of the next step shot and reopens on its word, so every step has its own reveal.

## story
- The host IS the narrator: it talks to "you" in the first person ("watch me open it", "see this coil?"). Playful, unhurried, concrete; one idea per sentence, everyday words.
- Short sentences: 1 to 14 words, two to four per shot. Every sentence ends with a period, question mark or exclamation mark (each sentence gets its own pose).
- ONE question, and ONE why: the one reason that answers it. Say both to yourself first, and show only the parts that serve the why.
  Good: "How does the tall clock in your hall know how long a second is?", because "a pendulum this long needs one second for every swing".
- Shape of the reel: the question, then the common wrong idea knocked down in one short sentence, then two or three numbered steps that hand over to each other with "so" or "but" (what the last part leaves open is what the next part does), then the payoff with the one reason and its one real number, then the opening picture again with the answer in plain words.
- Numbers are said as words; the payoff number is the only one besides the step counts, next to something the viewer knows.

Example script: copy its pace and shape, with your own subject. 75 s, 7 shots, about 150 words:
hook "How does the tall clock in your hall know how long a second is? It has no battery. And nobody tells it." / myth "You may think the hands keep the time. Nope. They only show it. The secret is in its belly." / step (slice on the word weight) "So watch me open it. Part one is the weight. It wants to fall. So it pulls on the wheels." / step (slice on the word anchor) "But alone, it would drop all at once. So here is part two, the anchor. It stops the wheel, then lets it slip one small step. Tick." / step (slice on the word pendulum) "But when should it let go? That is part three, the pendulum. Each swing rocks the anchor once." / payoff "And here is the trick. A pendulum about as long as your leg needs one second for every swing. Every time. So one swing, one tick, one second." / loop "So your tall clock does not know how long a second is. It just lets its pendulum swing."

## plan
- Pace: 70 to 80 s, or what the request asks; 6 or 7 shots, about 150 words in all, about 20 a shot. A shorter reel has fewer steps, at the same calm voice. The engine leaves 0.5 s between lines and 1.3 s after the line with the cue word: choose a cue word in the second half of the shot and put the main change on it. Slower is not still: before it, something new is seen at least every 3 s, each on its word. In a step shot the slice opens on the part's name and the glow starts on the cue word, the later word that says what the part does.
- Structure, one beat each, in this order:
  1. hook: the subject whole and closed in the place it really lives, the host in front of it waving; camera "wide", then "subject". Lines: the question the steps answer, then what is odd about it. Header: the subject's name, no number.
  2. myth: the common wrong idea, knocked down (the host shrugs, then facepalms or crosses its arms). Lines: "[the wrong idea]? Nope." then the true one in a few words, without its number. Same set as the hook, camera "host", then "face". Header: 2 to 5 words of that line, no number.
  3. step (2 or 3 of them, one shot each, in the real order the thing works): the subject in its studio set (or where it lives), the slice opening on the part's word, the ONE label on that inside part, the part glowing while it works, the host beside it pointing. Lines: first what the last step leaves open ("But ...", "So ..."), then the number word and the part's name ("Part two is the [part]."), then what that part does. Header: "k/N [the part's name]", where k counts the steps only (1 for the first step shot, N = the number of step shots).
  4. payoff: the subject open, every inside part glowing one after another in the real order, spread over the sentences, the last one on the cue word, the host arms_up; the label on the part the answer turns on. Lines: the one reason, then its one real number made felt (a real figure from the reference that belongs to the reason, next to something the viewer knows). Header: the answer in 2 to 5 words, no number.
  5. loop: back to the hook's place, the subject closed, the host waving; camera "host", then the hook's "wide" framing on the cue word. Lines: the answer to the question in plain words.
- The steps are the real parts in the real order, only the two or three the why needs: each step's part is a PHYSICAL part you could point at inside the thing (a noun: the antenna, the tuning coil, the compressor, the valve), never a process or function (filtering, demodulation, compression, cooling); the step's line says what that part does. Each is one of the subject's "parts", named exactly as in the reference, and the label text is that name (1 to 3 words) as the line says it. Every word on screen (header and label) is a word that shot's line says (the engine checks it).
- Sets: 2 or 3: the outdoor yard (green grass, blue-violet to pink sky, fence, pines, house, bushes, hills) for the hook, myth and loop, or a room if the thing only lives indoors; and a studio for the steps (the subject alone, big). A thing that is two units in two places (inside and outside) may use both places instead of the studio.
- Assets: the host FIRST (look3d), then the subject, and a second subject only if the real thing is two separate units. The subject is TALL so it fills a vertical frame: 1.4 to 2.2 m high (taller than the 1.3 m host), its width at most 1.3 times its height. A thing that is really wide and flat is shown in its upright version or form (the tall unit, the standing model, the cabinet), or scaled so its height reaches 1.4 m. Each subject's "parts" are the inside parts the steps label, in step order.
- Each shot idea gives: the set; the subject's place (x, z, y if it hangs) and the host's place beside it; the camera for each sentence (it may stay); the host's pose AND expression for every sentence (all different within the shot); the slice word and the label part and text; the glowing part; the header text.
- Lines: one narrator (speaker "narrator"; a young, energetic man), unhurried, with a pause after each thought. Each line's tone: playful, surprised, deadpan or proud, varied.
- Music: feel Bouncy Bright Humorous, 80-95 bpm (the reference bed runs at 172 bpm, felt as 86 in half time); payoff_shot is the payoff shot. Sound effects: a pop when each step header and each label appears, a whoosh when a slice opens. Nothing else.

## assets
- The host has no drawing step: the engine builds it from look3d (an animal of about 300 triangles in a suit). Choose ears, snout, tail, stripe, fur, fur2, mask and eye for the real animal; jacket, shirt, tie, tie2, trousers, shoes, hands for the suit.
- Each subject is built from low-poly parts by the modeller: a real outer casing with its true silhouette and proportions (the shape you recognise from outside), and the inside parts at their real places, each its own clear colour, big enough to fill most of the inside. The description gives the casing in simple shapes with proportions, its texture, then each inside part's shape, colour and place (left or right, top or bottom, front or back, as fractions of the size).
- The inside is the explanation: every part the steps name is inside the casing and named exactly; pipes and wires that join them run between them where they really run.

## shots
- Layouts (1080 x 1920; the picture band is y 380 to 1460, the header above it, the captions below):
  - Header: kit.header(ctx, k, N, text) in every step shot (k = the step's number among the steps, N = the number of steps); the hook, myth, payoff and loop use kit.header(ctx, null, 0, text) (no number).
  - Words on screen: ONLY kit.header and h.d3.label. Never kit.panel, kit.title plaques, ctx.fillText or ctx.strokeText: the engine draws the label with its leader line.
  - Wide (the default): the presenter layout: the subject behind and to the right (x 0.3, z -0.6; or hung on the room's wall at y 1.4 to 2.0, z -2.8), the host IN FRONT of its left corner (x -0.75, z 0.5), face 15, so the two overlap in depth like a presenter beside a big exhibit; camera "wide" fill 0.95. The subject fills 55 to 80% of the frame width; the host stands lower left, 30 to 45% of the frame height (the reference's example frames).
  - Host: camera "host" (fill 0.8) or "face" for the myth and reactions: the host full length, centred.
  - Inside: after the slice opens, camera "part" on the labelled part (fill 0.7) or "subject" (fill 0.9), so the open halves, the part and its label fill the band.
- A step shot has two setups: wide until the part is named, then "part" (fill 0.75) or "subject" on the labelled part once the slice is open, held to the end.
- The label: exactly one per step and payoff shot, on an inside part that is visible (the slice open), its text the part's name as the line says it; never a label in the hook, myth or loop.
- Always place the host (it may be small or partly off frame in a "part" camera); never inside the subject. The host faces the camera (face 0 to 30 degrees toward the subject): never its back or a flat side view; its point and present poses reach toward the subject by themselves.
- Use only the h.d3 options of this reel (the engine rejects others): thing {x, z, y, rot, scale, slice, glow, params, id}; actor {x, z, y, face, at, pose, expr, turn, nod, tilt}.

## example
{
  "style": {
    "name": "ps1 cutaway show",
    "description": "Flat-shaded low-poly models with small painted pixel textures, hard chunky pixels and dithered colour, like a late-90s console game. A cartoon animal in a bright suit presents one big real thing that slices open. Colourful, playful and clear.",
    "palette": {"sky": "#7496e3", "sky2": "#e6a9c5", "ground": "#83af3e", "wood": "#a26c42", "leaf": "#468947", "metal": "#95a0ab", "ink": "#0e0911", "text": "#f8f8f8", "accent": "#fdce3e", "edge": "#eb7c33", "cut": "#180818", "casing": "#d7352d", "brass": "#e1af4a", "water": "#248fcc", "suit": "#8f7ae0", "studio": "#56b6bb"},
    "font": "Nunito",
    "backgrounds": [
      {"name": "yard", "description": "a green front yard with a fence, pines, a house and hills under a blue-violet to pink sky", "set": {"kind": "outdoor", "sky": ["sky", "sky2"], "ground": "ground", "props": ["fence", "pines", "house", "hills"], "house": "#e8d3a6", "roof": "wood", "hills": "leaf"}},
      {"name": "studio_teal", "description": "a plain teal studio for the thing alone, big", "set": {"kind": "studio", "wall": "studio", "wall2": "#7cced2", "ground": "#45989c"}}
    ]
  },
  "asset": [
    {
      "id": "host",
      "kind": "character",
      "description": "The host, a cartoon penguin in a violet suit, about 1.3 m tall: a near-black head and back with a cream face, a short orange beak, big blue eyes, a stub of a tail. A violet jacket over a white shirt, a yellow tie with a darker stripe, dark blue trousers, near-black mitten hands and shoes. Flat facets, fine cloth speckle, no outlines.",
      "w": 500,
      "h": 900,
      "animated": true,
      "look3d": {"ears": "none", "snout": "beak", "tail": "stub", "stripe": false, "fur": "#1f2433", "fur2": "#f4f1ea", "mask": null, "eye": "water", "beak": "edge", "jacket": "suit", "shirt": "text", "tie": "accent", "tie2": "brass", "trousers": "#2e3b50", "shoes": "ink", "hands": "ink", "scale": 1},
      "params": [],
      "states": [{}]
    },
    {
      "id": "hydrant",
      "kind": "object",
      "description": "A fire hydrant shown with its buried pipe, tall and narrow: an eight-sided red barrel of speckled cast metal with a domed cap, a five-sided nut on top, two side outlets with caps, a wide flange halfway down, and a grey pipe elbow at the foot. Inside: the stem, a thin brass rod down the middle from the nut to the foot; the valve, a wide grey disc on its lower end; the drain, a small blue hole beside the valve, at the bottom left.",
      "w": 630,
      "h": 1400,
      "animated": false,
      "size": [0.9, 2, 0.9],
      "parts": ["stem", "valve", "drain"],
      "params": [],
      "states": [{}]
    }
  ],
  "shot": {
    "idea": "Set studio_teal. The hydrant stands at x 0.3, z -0.6, closed; the host at x -0.75, z 0.5, face 15, in front of its left corner. Header '1/3 the stem'. Sentence 1: camera wide, host presents, happy; on 'stem' the hydrant slices open over 0.6 s and the label 'stem' pops 0.3 s later. Sentence 2: camera part, on the stem, host points, smug. Sentence 3: camera wide again, host leans in, surprised; on the cue word 'opens', late in the shot, the stem glows and the camera pushes in slowly. Slice and label stay to the end.",
    "background": "studio_teal",
    "uses": ["host", "hydrant"],
    "demo": {"how": "the casing opens on one long rod that runs from the nut at the top to the valve at the foot, and the rod lights up when it does its work", "start": "the closed red hydrant, big, the penguin in front of its left corner", "end": "the hydrant open, the brass rod glowing with its label 'stem', the host leaning in"},
    "sfx": [{"line": 0, "at": "start", "offset": 0.1, "kind": "pop"}, {"line": 0, "at": "end", "offset": -0.3, "kind": "whoosh"}]
  }
}

## checks
gate black_area: 0.05, 2
renderer: lowpoly
captions: words
beats: hook, myth, step, payoff, loop
required beats: hook, step, payoff, loop
story: one why
steps: step
shots: 6 - 7
length: 70 - 80
words per second: 2.1
lead: 0.2
tail: 0.4
breath: 0.5
land: 1.3
slice beats: step, payoff
closed beats: hook, myth, loop
labels: from narration
reference analysis: studio/refs/ps1-cutaway
gate same_view: info
gate static_band: info
gate alive: info

## director
- Flag: more than 3 s in which nothing new is seen; a host pose that does not change from one sentence to the next; the host inside or overlapping the subject; a subject that does not look like the real thing from outside (wrong silhouette or proportions); inside parts in the wrong place, missing, or in the casing's colour; a step whose label names a different part than its line, or more than one label on screen; a label while the subject is closed; a step shot without its "k/N" header; the slice never opening in a step; a step that does not follow from the one before; text outside x 60 to 1020 or below y 1460; a raccoon host or a yellow suit with a red striped tie.
- Check every part name, what it does, its order and the number against the reference and standard knowledge; a part the reference does not have must not be shown.
