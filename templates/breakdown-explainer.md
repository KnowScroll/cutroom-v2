# breakdown-explainer

## about
Answers one "how does it...?" question by following one thing through a real place, step by step, each step caused by the last. For organs and body processes, machines, devices, procedures, and any cause-and-effect chain that happens somewhere. Light, flat, ink-outlined cutaway pictures; a strip along the top shows where we are on the way. Not for abstract ideas, biographies, history or comedy.

## story
- ONE question about something that happens to the viewer, ONE why: the one reason that answers it. Say both to yourself first. Leave out every fact that does not serve the why, however true and interesting.
  Good: "How does your kettle know when to stop?", because "its own steam bends a metal disc that opens the switch".
  Bad: the heater, the boiling point and limescale too: four topics, none explained.
- Open with the question; the second sentence says what is at stake.
  Good: "Why does a kettle switch itself off? If it did not, it would boil dry on your counter."
  Bad: "Haemoglobin carries your oxygen. It has four slots." (no question, nothing at stake)
- Then keep it open: the puzzle, or the guess a viewer would make and where it fails.
- Then at most three steps towards the why; two are often enough. Each gets two or three shots in one place: SHOW what happens, WHY it happens, SO WHAT for the question.
  Good: "The key lifts five pins." / "Each pin is cut in two, and now the cuts line up." / "So the barrel can turn."
  Bad: "The first oxygen binds. The curve is an S. In tissue, pressure drops." (three facts, no cause)
- If two shots can swap places, rewrite them: every step follows from the last by "so" or "but". If two steps mirror each other, say so.
- One hero and one traveller (the disc and the steam, the pins and the key, the liquid and the heat), never a tour of parts.
- Everyday words, one name per thing: "it bends", not "it deforms". No unit the viewer cannot feel.
- End by answering the question in its own words, back in the opening picture. Never "And that is how a kettle works."

Reference: copy its pace and shape, not its subject. 75 s, 9 shots, about 150 words, two steps that mirror each other, journey INSIDE, BEHIND:
question "How does your fridge keep your milk cold? The kitchen around it is warm." / puzzle "It rides on this: one liquid, going round in a pipe. Inside the fridge, it must take heat in. Behind the fridge, it must let heat go. How can one thing do both?" / show "Inside the fridge, the pipe gives it room. So it boils, even in the cold." / why "To turn into gas, it needs heat. And it takes that heat from your milk." / so "So your milk gets colder. The gas carries its heat away." / show "But behind the fridge, a pump squeezes the gas. So it gets hot." / why "Now it turns back into liquid. And it lets go of all that heat." / so "So the heat ends up in your kitchen. Same trick, in reverse." / answer "So your fridge doesn't make cold. It carries the heat out of your milk. Right into your kitchen."
(No picture here: nothing in it turns on how fast something changes. A story that does, a limit or a tipping point, has its picture just before the answer.)

The same shape for a machine in 45 s (one step, so no journey):
question "How does your kettle know when to stop? Nobody tells it." / puzzle "It has no clock and no brain. Yet it always stops at the boil." / show "When water boils, steam rushes down a small channel. It hits a metal disc." / why "The disc is two metals in one. In the heat, one grows more. So the disc bends." / so "Snap. It knocks the switch open." / answer "So your kettle doesn't know the water is boiling. It feels its own steam."

## plan
- Pace: 70 to 80 s, or what the request asks; a shorter Reel has fewer steps, never faster words. The engine leaves 0.5 s between lines and 1.3 s after the line in which the change happens; put the cue word there.
- Beats, 8 to 10 shots (6 or 7 in a Reel under a minute). Build each shot from the recipe named here: copy its boxes and beats from SHOTS into the idea.
  1. question (recipe question): the viewer's own situation.
  2. meet (recipe meet): the hero, only if it needs its own shot.
  3. puzzle (recipe puzzle for two opposite demands, else step): why the question is hard.
  4. show, why, so (recipes step and close): one step. Then the next.
  5. picture (recipe chart): one summary, only when the point is HOW FAST something changes (a bend, a limit, a tipping point) and the viewer has already watched the change happen. Otherwise the thing itself doing it is the picture.
  6. answer (recipe answer): the opening picture again, now understood.
- Journey: the places where the steps happen (SWITCH, MOTOR, BLADE; OPEN, REPAIR, CLOSE; INSIDE, BEHIND). All shots of one step share a stop. With one step, or no real places, write "journey": [].
- View sizes of the hero: "wide" 540 to 620 px, "middle" 620 to 900 px, "close" 1000 to 2050 px, usually the "why" shot. Centre it at x 540, y 900 to 1060. Only the puzzle and chart recipes have a smaller one; to show where it is, change the place behind it.
- Background: describe what a viewer would really see in that place, one thing above and one below the stage (coiled pipes above, a shelf of milk below), so it is recognised without its label. The engine has ready places: a tube or vessel, round rooms (lungs, foam), long fibres (muscle, rope), rows of blocks or cells, the inside of a machine, outdoors, a kitchen: say which one, in which colours. No grid, and nothing drifting that is not really there.
- Assets: 2 or 3. The hero FIRST: one object, large and square (about 720 by 700), with params for each state it goes through ("bend": 0 to 1, "seats": 0 to 4 filled). Then the thing in the opening picture (the kettle, the runner). Then at most one thing the hero rides or sits in (kind "scenery"). The kit draws the traveller, small and simple.
- Carry: the hero only, between two shots with the same stop and view, never into or out of a puzzle or a chart.
- Procedures: each step is one real step in order.
- Music: feel Bright, Driving, 95 to 115 bpm; payoff_shot is the answer. Sound: a soft pop when something lands, a whoosh when the place changes.

## look
Where this differs from the rules above, this wins.
- A light, flat cutaway drawn in ink: pale places, strong flat colours, rounded shapes, and one even ink outline (7 px) round everything that matters. No dark fields, glow, vignette, haze or loose particles; no gradient except a faint one in the place.
- Colour has fixed jobs. Use these palette names and values; no thing ever changes colour:
  hero #3f46c8, hero2 #5b7cf0: the hero and nothing else; neighbouring parts take turns (four lobes in one colour looked like two)
  follow #ffc61a: the traveller, and the strip that tracks it
  other #158a78: the second substance or force, if there is one
  strong #c8321f: one stressed word, one warning
  ink #1d1a4a: every outline and all text
  paper #fffaf0: boards, tags and the chart card
- If the traveller is blue in real life (water, cold), swap: hero #8c2f93, hero2 #b667c4, follow #35b6e8.
- Grounds are pale or mid, never the hero's or the traveller's colour; each stop has its own:
  outdoors: #fff1cf sky, #ffd9a6 sun, #f0a27e hills, #8fc27c grass
  a room, air, lungs: #fff6df, walls #ffb7a8 and #f58e80
  inside a machine: #dfe6e4, parts #b9c7c6 and #f0c27a
  low, tired: #d9b8d6, parts #c79ac6
  cold: #d3e6da, parts #a9cbb4
  wood, brick, muscle: #f58a63, lines #c94f36
  blood, warm flow: #fbc5ba, parts #e58a86
  behind a chart: #f3ead6, no place at all: one flat field from top to bottom with a slight paper grain, no hills, no wave, no pattern
- Text is ink on paper or paper on ink, never on the picture itself. A line or arrow without an outline is ink, at least 8 px wide. Background things have thinner lines (4 to 5 px) or 50 to 60% opacity.
- Below the captions (y 1560 down) the place goes on with real things in it (grass, more cells, the next gear), nothing the viewer needs.
- Font: Nunito, weight 800 for names and 900 for boards.
- Never graphic: a procedure is a clean diagram with no blood spilled or open wound.

## motion
- One change per shot, on the cue word, 0.8 to 1.5 s for a change of shape. Before it the viewer sees how things are; after it, how they are now. Then the hero and its words hold still.
- One after another: the thing arrives (0.5 s), its tag 0.3 s later, the next thing 0.3 s after that.
- The traveller moves on a bowed path with easing, 0.6 to 0.9 s, and lands somewhere you can see.
- The place never stops: a belt running, steam rising, fibres pulling, 50 to 150 px a second, also below the captions. It runs on lt; only its appearing is on the cue.
- Camera: at most one slow push in (scale 1 to 1.07) per shot. A bigger change of size is a cut to another view.

## assets
Where this differs from the rules above, this wins: flat fills, no shading in three tones, no glow.
- The hero is one solid body with smooth arcs, its working parts as openings or arms on its OUTSIDE edge, where the traveller can be seen arriving.
- Each param state must change the outline or fill a place, not only the brightness.
- Parts the viewer must count (four seats, three pins) are separate shapes, each with its own full outline.
- A body has 2 or 3 seams or panel lines and one pale highlight at the top left.
- No text inside. A person is seen from the side with a plain head and no drawn face. A part lit up inside a body (a pipe, a muscle) is one outlined shape with the body's own colour showing all round it.

## shots
Where this differs from the rules above, this wins.
Nothing of yours leaves its box (x from, y from, x to, y to), so nothing can overlap. The stage is 60 620 1020 1400; below y 1440 is only the place. One h.tag(words, x, y, point, k) at a time, in the middle of its box; a new one replaces the old one. h.board is only for the question and the answer.

Recipes. "cue" is h.cue of the shot's cue word; times are seconds.

### recipe: question
use for: the opening
boxes: board 60 330 1020 560 | subject 160 580 920 1330 | tag 60 880 400 980
beats: 0 the place, the subject and h.board(question, 9), all in the first frame | cue the part it is about lights up, push in to 1.07 over 0.6 | cue+0.3 one tag beside that part
traps: a title without a question mark; the subject's head behind the board; a tag down by its feet

### recipe: meet
use for: the first place and the hero
boxes: tag 60 430 1020 510 | hero 230 690 850 1310
beats: 0 to 1.1 the hero travels in from the left and stops at x 540 | on its name: tag with its name | cue its working parts light up one by one, 0.22 apart, tag changes to what they are
traps: naming parts that do nothing later; a tag before its thing

### recipe: step
use for: one change that happens to the hero
boxes: tag 60 430 1020 510 | hero 230 640 850 1310 | traveller anywhere in stage
beats: 0 the hero in the state the last shot left it, traveller in view | first line: the traveller arrives or tries, tag names the problem in 2 to 4 spoken words | cue the hero changes state (0.5) | cue+0.3 the result follows, one at a time, 0.28 apart; tag names the result
traps: two changes in one shot; the result before its cause; a change that ends in the last 0.8 s

### recipe: puzzle
use for: one thing that must do two opposite things
boxes: tag 60 430 1020 510 | left 60 690 520 1310 | right 560 690 1020 1310
beats: 0 the two places side by side, an ink line at x 540 between them, the hero (360 to 440 px) whole inside the left half, at x 290 | on the first demand the hero does it there, tag says it | cue the hero goes over to x 790, whole inside the right half, and does the opposite, tag says it | hold on the question
traps: the hero across the line when it stops; explaining it already; two heroes; a third place

### recipe: close
use for: the why shot, the one moment everything hangs on
boxes: tag 60 360 1020 440 | part 60 480 1020 1440
beats: 0 one working part of the hero, its edges running out of the picture at the sides or below, never up into the tag | first line: the traveller comes in slowly and lands on the part | cue the shape changes over 1 to 1.5 s, ink arrows show which way | cue+1.2 tag says what is different now
traps: a part nobody recognises (start from the angle of the shot before); a tag touching the hero; a second change

### recipe: travel
use for: going from one stop to the next
boxes: tag 60 430 1020 510 | hero 230 690 850 1310
beats: 0 the hero in place, the new ground already streaming past (400 px a second) | 0 to 0.5 what it rides in closes around it | cue tag with its state ("THE WATER IS HOT")
traps: the hero sliding off frame; the old place still behind it

### recipe: chart
use for: how fast it changes, once, after the viewer has seen it happen
boxes: chart 60 330 1020 890 | hero 317 933 763 1367 | travellers 60 930 1020 1390
beats: 0 one flat pale field (stop 0): no hills, no wave, nothing on it but the card and the hero, the hero below, the empty card: h.chart(60, 330, 960, 560, lt - 0.1) with no options draws the whole chart by itself, in the order below (it returns {x, y, u, moved}: the dot's place, where it stands along the bottom and how far its one move is, 0 to 1; the hero below changes from `moved`); to time it to the voice instead, pass {axes, lines, at}: as the voice says what right means: the bottom axis | as it says what up means: the upright axis | 0.6 later the curve draws itself | on the first place's name the dot appears there, the hero in that state | cue the dot moves ONCE, over 1.5 s, to the second place, and the hero changes with it, from the same number
traps: the ground of one stop while the dot is at another; a dot that moves while the hero does nothing; a tag or a board

### recipe: answer
use for: the last shot
boxes: board 60 330 1020 560 | subject 160 580 920 1330 | tag 60 1332 1020 1410
beats: 0 the opening picture again, no board yet | cue h.board(answer) | then a round window (ink ring, paper rim) opens beside the part it is about and shows its inside: the traveller comes in and does its work there | on the last words: one tag on that part | hold 1 s or more
traps: a new fact; the traveller drawn on top of the subject instead of arriving inside it

Mistakes to avoid (each one happened):
- Two or four round things with a dark pit read as eyes. Put openings on the outer edge, and draw the traveller as two touching balls or a solid drop, never a dot in a ring.
- A lone letter, unit or percent sign ("S", "%", "mmHg"), or a word that describes the picture ("FLAT", "RIGHT SHIFT"). Say what it means for the thing: "SEATS FILLED", "STAYS HOT".
- If the line says "it bends", the picture shows it bend.
- Still crowded after two rounds of fixes: take something out.

## checks
asset text: none
drawing: ink
ready drawings: on
background detail: 4
length: 70 - 80
shots: 6 - 10
story: one why
steps at most: 3
facts at most: 6
words per second: 2.1
words per sentence: 14
lead: 0.2
tail: 0.4
breath: 0.5
land: 1.3
beats: question, meet, puzzle, show, why, so, picture, answer
required beats: question, puzzle, show, why, so, answer
journey: strip
charts: explained
charts at most: 1
captions: phrases
caption plate: on
hero width: 0.5 - 0.85
hero centre y: 900 - 1060
close hero width: 0.9 - 1.9
puzzle hero width: 0.33 - 0.42
chart hero width: 0.35 - 0.6
chart hero centre y: 1080 - 1200
labels: from narration
gate alive: info
field: #f3ead6

## director
- Judge in this order and fix only the first thing that fails: what the Reel asks and answers; does each step get time; is the hero the first thing you see; can every word be read; colour; finish.
- Flag: a fact that does not serve the one why; a change the voice talks over; a step that does not follow from the one before; a place not recognisable without the strip; a chart whose dot and subject tell different stories; more than 3 s in which nothing changes.
- Check every name, step and cause against the reference and replace wrong lines.
