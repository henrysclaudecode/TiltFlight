# Council transcript 20261206-022436

## Original question

Discuss every details about what planes to add and what they'll do and what they'll look like and how you'll equip them and how realistic they should be or just all look the same or different, really just discuss every small detail and discuss in depth, ell me when you reach agreement, also decide how many new planes we should add

## Framed question

DECISION: Which new planes to add to "Tilt Flight", how many, what each does, what each looks like, how they are equipped or customized, and how realistic versus stylized they should be (all looking alike or clearly different).

THE GAME: a big-screen browser flight game (Three.js) where the player's phone is the controller: tilt to bank and pitch, a button to boost. The world is a realistic model of Paris built from OpenStreetMap at 2.25x real size: Haussmann facades, quays, boats, bridges, hand-made landmarks (the Eiffel Tower you can fly under, the Arc de Triomphe you can fly through, Notre-Dame and others). The owner wants the city "as realistic as possible" but water kept blue.
Modes:
- Free Flight: fly anywhere and survive; the throttle is adjustable.
- Time Trial: 24 rings plus a gold gate, flown against a ghost of your best run.
- Race: against 3 computer rivals (red, green and purple planes) at Rookie, Pro or Ace skill.
Courses:
- Marais Needle (Easy): 7 m wide real streets, a hop over the roofs.
- Seine Islands (Medium): low over the river, with four rings under deliberately tight bridge arches that leave about 1.5 to 3 m to spare.
- Montparnasse Spiral (Hard): narrow streets, two tight climbing laps round a skyscraper, a dive.
Records are the top 3 per course and mode (and per difficulty in races), saved in the browser.

CURRENT PLANE (the only one; the player and all rivals fly it):
- Looks: built from simple boxes and cylinders, with an orange body, blue wings, a fin and a propeller. Low-poly and toy-like, about 8.5 m long in game units.
- Flight: cruise 50 m/s, boost 85 m/s (8 s meter, 5 s refill), max bank 60 degrees, max pitch 45 degrees, turn rate 45 deg/s at full bank, smooth roll-in and faster roll-out, a level assist.
- Collision: a sphere of radius 3.2 m against buildings. The tight courses were tuned to this radius and turn rate.
- Rival AI and an automated race simulator (tools/sim-race.mjs) assume this one plane; the courses are checked by tools/course-check.mjs.

CONSTRAINTS:
- One developer (an AI coding assistant) builds everything. The owner tests on Windows with a phone and is token-conscious: they want substance, not bloat.
- Designs must be original. They can be inspired by aircraft types (biplane, jet, seaplane and so on) but must not copy a specific real or game aircraft's branding.
- Menus are picked on the phone. Sound is synthesized or uses CC0 loops. There is no phone vibration or phone sound.
- The owner asked to "discuss every small detail": how many planes, roles and stats, looks, equipment and upgrades, realism, the impact on records and ghost fairness, rivals' planes, the selection UI, the collision radius in tight gaps, and so on.

WHAT IS AT STAKE: new planes could add replay value and variety, or they could break the carefully tuned tight courses, split the records, add balance work, and clash visually with the realistic city.

## Advisor responses
(as condensed for the anonymous peer review)

### The Executor
2 new planes (3 total), no upgrades. A PLANES table (cruise, boost, boostMeter, turnRate, rollIn, rollOut, mesh); the current plane = entry 0, unchanged. Rule: every plane keeps the 3.2 m sphere and the same cruise turn radius, about 64 m (speed / turn rate), so the courses stay flyable without re-tuning. Sparrow (the current plane): all-rounder. Dart (jet): cruise 58, boost 92, 6 s meter, turn 52 deg/s (radius stays about 64 m), slower roll-in; silver-white swept wing, no prop, cyan exhaust glow, same box kit, about 8.5 m. Kite (biplane): cruise 44, boost 76, 9 s meter, turn 40 deg/s, snappy roll; yellow double wings, red struts, big prop. Same toy style, distinct silhouettes. course-check loops over PLANES and fails if any ring is unreachable for any plane; sim-race runs 200 races per plane per difficulty and tunes only the boost meter until win rates are within 8 points. One unsplit leaderboard per course and mode; store the plane ID with each record, show an icon, the ghost replays in its plane. Rivals keep their tint over the livery: Rookie all Sparrow, Pro one Dart, Ace one of each. Phone: three swipe cards with three bars (Speed, Boost, Handling). About three sessions of work.

### The Contrarian
Zero planes with different flight stats. The game rests on the 3.2 m sphere and 45 deg/s; Seine leaves 1.5 to 3 m under the arches; the AI, sim-race and course-check assume one plane. Changing a stat makes courses impossible or trivial: a smaller hitbox trivializes the gaps, a bigger one can't pass. Separate stats mean re-tuning three courses, multiplying the records and building new AI profiles. Mixing a jet and a biplane on one board breaks fairness; splitting turns the top-3 grid sparse. Instead: 3 cosmetic airframes with identical physics and hitbox (biplane, stubby jet, float seaplane, each about 8.5 m), a 6-colour paint picker and a trail colour; rivals fly the same airframes in red, green and purple. Records unsplit, ghosts fair, no re-checking. Also: a 4th course may be worth more replay value than planes.

### The Expansionist
4 new planes (5 total), each opening a new way to fly. A Heron seaplane (white hull, teal floats) skims and touches down on the Seine, with a new "Seine Run" course where touching water gives boost (cruise 44, boost 70, radius 3.0). A Moineau biplane (cream and burgundy): cruise 40, turn 60 deg/s, radius 2.6, which makes the gaps generous: a new mastery tier. A Lame jet (gunmetal, swept delta): cruise 70, boost 120, turn 32, radius 3.6, too wide for the Marais on purpose, with its own Champs-Élysées/Arc "Boulevard Sprint" course. An unlockable Lumière (gold lights, colourable smoke) for beating Ace on all courses. Records per plane are a feature: 12 leaderboards, more #1 chances; ghosts carry their plane. Rivals fly different planes (red jet, green biplane, purple seaplane). Stylized silhouettes with realistic materials. Cosmetic-only upgrades (paint, smoke, nose art).

### The First Principles Thinker
The real question: what makes someone fly a course a tenth time? Depth comes from the 3.2 m sphere, 45 deg/s and the 1.5 to 3 m arch clearance. Hard constraints: every plane keeps the 3.2 m sphere and the 45 deg/s turn ceiling; differences only on axes the courses absorb: cruise speed against boost length, roll snappiness against stability. 2 planes (3 total): a Sparrow biplane (cruise 44, boost 80 with a 10 s meter, fastest roll-in, forgiving, the Marais plane) and a Dart jet (cruise 58, boost 95 with a 5 s meter, slower roll-in, weaker level assist, punishing, the Montparnasse plane). Tune with sim-race until best laps are within about 2%, then keep one leaderboard and store the plane per record; the ghost replays as its plane. Stylized, distinct silhouettes (two wings, swept, straight), readable at 85 m/s on a big screen. Each rival in one fixed plane. No upgrades. Test 2, then consider a third.

### The Outsider
2 new planes (3 total), from a newcomer's view. Stats mean nothing to players: give each plane one word and three bars (Speed / Turning / Size). Each must differ in silhouette from the back camera or players think they're skins. If the player picks a colour a rival uses, which one am I? Lock the player to a colour no rival uses, or add a trail. Scout (current, "Balanced", default, unchanged). Swift: a small swept-wing jet in silver and yellow; cruise 58, turn 38, radius 2.9; "Fast". Hopper: a stubby cream and teal biplane; cruise 42, turn 55, radius 3.5; "Nimble". Separate leaderboards per plane with the plane icon next to each time; a jet ghost while flying the biplane feels broken. Phone: three big swipe cards (silhouette, word, bars). No upgrades, equipment or unlocks. Stylized: a toy plane over a realistic Paris is charming, a half-realistic one looks unfinished.

## Peer reviews

ANONYMIZATION MAP: Response A = The Executor, B = The Contrarian, C = The Expansionist, D = The First Principles Thinker, E = The Outsider.

REVIEW 1: Strongest A: the only response that turns geometry into a checkable rule (keep the 3.2 m sphere and a cruise turn radius of about 64 m; 50/45, 58/52 and 44/40 all give about 63-64 m), plus course-check over every plane, sim-race tuning, a rival plan and a cost estimate. D's flaw: capping turn at 45 while raising Dart's cruise to 58 gives a 74 m radius, which may break the Montparnasse spiral. Blind spot C (E close): it changes hitbox and turn rate and adds courses, with re-tuning, sparse boards and water landing; E's 3.5 m sphere leaves 1.2 m at the tightest arch, and its Swift radius of about 87 m may fail Montparnasse. All missed: (a) a wide biplane or seaplane mesh will visibly pass through arch stone even if the sphere fits, so cap the wingspan or check visual clipping; (b) the turn radius on boost (85-95 m/s, over 100 m); (c) saved records have no plane ID, so migrate them and tag them as the current plane.

REVIEW 2: Strongest A: the physics hold (50/0.785 = 63.7 m, 58/0.908 = 63.9, 44/0.698 = 63.0) and course-check enforces it. B is safe but dodges. Blind spot D (then E, C): D's fixed 45 deg/s means the Dart's radius is 74 m (121 m at boost), yet it's called "the Montparnasse plane"; E's Swift 87.5 m with a smaller sphere makes gaps easier, Hopper's 3.5 m leaves 1.2 m; C's Lame 125 m (215 m at boost) and huge scope. All missed: (a) the boost radius matters because players boost through gates; (b) transients: slower roll-in and a weaker assist widen S-turns, so course-check should simulate roll-in; (c) reaction distance: 100 ms of tilt lag is 5.8 m at 58 m/s against 1.5 m clearance; (d) mesh vs hitbox; (e) AI win-rate tuning doesn't show human leaderboard fairness.

REVIEW 3: Strongest D: it asks the right player question, keeps the arches meaningful, and ties each plane to a course so players have a reason to switch. A is close and has good tooling. Blind spot C: a 2.6 m sphere trivializes the arches, a jet too wide for the Marais says "you can't fly here", plus scope. E is similar on a smaller scale. All missed: how tilt FEELS per plane (response curve, deadzone, latency, assist strength); snappy roll at 58 m/s may feel twitchy even if the sim says balanced, so a human must test on a phone. With no vibration, feedback must come from big-screen engine/wind sound, camera FOV and shake per plane. Show the plane silhouette and boost meter on the phone during flight. Let players test-fly a plane in Free Flight first.

REVIEW 4 (looks): Strongest D (A close; A's Dart turns 52, past D's ceiling; A's yellow-and-red biplane clashes with the red rival). Blind spot C: changing the radius breaks the bridges, 12 boards; "stylized silhouettes with realistic materials" is the half-realistic look; a gunmetal jet vanishes against grey zinc roofs; the gold Lumière is noise; a red-rival jet muddles colour coding. All missed: (a) colours against the city: Paris is cream limestone, blue-grey zinc and a blue Seine, so silver, white, cream, gunmetal and even the current blue wings blend in; use saturated hues plus a rim light or outline; (b) keep player liveries away from rival red, green and purple (only E raised it); (c) visual size must match the hitbox: the sphere is 6.4 m across, so wingspan close to it; (d) players see the rear and top in the chase cam, so differences must read from behind (stacked wings, exhaust glow vs propeller disc); (e) distant rivals need markers or a LOD.

REVIEW 5 (records): Strongest A: the geometry rule, the per-plane course-check, ghost in its own plane, rivals by tier, phone UI. D is close: its "best laps within 2%" target is better for time-trial records than win rate, but D's Dart is a 74 m radius. Blind spot C: per-plane boards divide each top 3 by 4 on top of the difficulty split, plus courses and unlocks. E has radius problems. All missed: (a) migrate existing saved records and ghosts, tagging them as the current plane; (b) a physics-version key on records so a later retune can mark or reset them; (c) tunnelling: at 92-120 m/s and 30 fps a plane moves 3-4 m per frame, more than the arch clearance, so substep collision; (d) climbing spiral: max pitch 45, so climb per lap depends on speed; check Montparnasse climbing gates per plane; (e) the ghost in a different plane is a misleading pace reference: default to your own best in the same plane.


## Chairman's synthesis

## Where the Council Agrees

- **Keep the 3.2 m sphere.** The Executor, the Contrarian and the First Principles Thinker hold it fixed. The reviewers showed that both directions break the tuned courses. A smaller sphere (the Expansionist's 2.6 m) makes the arches trivial. A bigger one (the Outsider's 3.5 m) leaves 1.2 m at the tightest arch.
- **Planes must look different from behind**, in the chase camera. If they don't, players read them as skins.
- **No upgrades or unlocks.** Four of the five advisors agree. Upgrades multiply the balance work and split the records.
- **The ghost replays in the plane it was flown in.**
- **The style stays toy-like.** A half-realistic plane over a realistic Paris looks unfinished.

## Where the Council Clashes

**Contrarian vs Expansionist.** The Contrarian wants zero planes with different stats. The Expansionist wants four new planes, new hitboxes and two new courses. The Contrarian has the risks right. But the Executor's rule removes them: keep every plane's cruise turn radius at about 64 m (speed divided by turn rate). Then the courses don't need re-tuning, so the Contrarian's "it breaks the courses" doesn't hold. The Expansionist's jet has a turn radius of 125 m (215 m on boost), and its plan creates 12 leaderboards. Reject it.

**First Principles vs Executor.** The First Principles Thinker caps turning at 45 deg/s. At the jet's 58 m/s cruise, that gives a 74 m turn radius, yet it calls that plane "the Montparnasse plane". The arithmetic contradicts the plan. The Executor's approach (raise the turn rate as cruise rises) is correct. The First Principles Thinker is right on two other points: tie each plane to a course it suits, and measure fairness by best lap times, not AI win rates.

**One leaderboard or one per plane.** The Outsider wants separate boards. That would split the top 3 three ways on top of the existing difficulty split. Use a single board instead, with a plane icon on each entry and a personal ghost per plane.

## Blind Spots the Council Caught

- **Boost turn radius.** Players boost through gates. The current plane's boost radius is 85 / 0.785 = 108 m. No plane should exceed that.
- **Roll-in timing.** A slower roll-in widens S-turns, so course-check must simulate it rather than assume instant full bank.
- **Tunnelling.** At 92 m/s and 30 fps, a plane moves 3 m per frame, which is more than the 1.5 m arch clearance. Collision needs substeps.
- **Mesh vs hitbox.** Wings wider than the sphere will visibly pass through arch stone even when the sphere clears.
- **Colours against the city.** Silver, white, cream, gunmetal and even the current blue wings blend into limestone, zinc and the Seine.
- **Old records** have no plane ID or physics version.
- **Montparnasse climb.** At the same turn radius and 45° pitch, climb per lap is identical for every plane. Verify it anyway.

## The Recommendation

**Add 2 new planes (3 total).** The names below are coined; search each one before shipping.

| | Tilly (current, unchanged) | Zest (jet) | Bumble (biplane) |
|---|---|---|---|
| Role | Balanced, default | Fast, punishing; suits Montparnasse | Nimble, forgiving; suits Marais |
| Cruise / boost | 50 / 85 m/s | 58 / 92 m/s | 44 / 76 m/s |
| Boost meter / refill | 8 s / 5 s | 6 s / 6 s | 9 s / 5 s |
| Turn rate (full bank) | 45 deg/s | 52 deg/s | 40 deg/s |
| Cruise radius | 50/0.785 = 63.7 m | 58/0.908 = 63.9 m | 44/0.698 = 63.0 m |
| Boost radius | 85/0.785 = 108.3 m | 92/0.908 = 101.3 m | 76/0.698 = 108.9 m |
| Roll feel | current | roll-in 1.3x slower, same roll-out and assist | roll-in 0.75x (snappier) |
| Collision sphere | 3.2 m | 3.2 m | 3.2 m |
| Size | 8.5 m long; wingspan ≤6.6 m (check) | 8.5 m long, 5.6 m span | 7.0 m long, 6.4 m span, 2.4 m tall |
| From behind | single straight wing, prop disc, upright fin | swept delta, twin canted fins, glowing exhaust ring, no prop | stacked wings with struts, big prop, fat body |
| Colours | orange body; wings recoloured from blue to orange with white tips | gloss black, chrome-yellow wingtips and stripe, cyan exhaust | canary-yellow wings, black-and-yellow striped body |
| Engine sound | current prop buzz | filtered-noise roar plus a whine that rises with speed; low rumble on boost | low, choppy piston (sawtooth about 60 Hz with amplitude chop), wire whistle |

All three planes get a thin rim light or outline so they stand out against the city. None uses red, green or purple, and none relies on cream, grey or blue.

- **Realism:** stylized, using the same box-and-cylinder kit as the current plane.
- **Equipment and customization:** none. Each plane has one fixed livery, which keeps rival colours readable.
- **Records:**
  - Keep one top 3 per course, mode and difficulty.
  - Each entry stores `{time, planeId, physVer}` and shows the plane icon.
  - Also store your best run per plane for ghosts. The ghost defaults to your own best in the same plane, with an option to race the overall best.
  - Move records to a new storage key (`records.v2`). Tag every old entry as `planeId: "tilly", physVer: 1`, and migrate ghosts the same way.
  - Any later retune bumps `physVer` for that plane. Older entries then get a "legacy" marker; they are not deleted.
- **Rivals:** each keeps its full red, green or purple tint.
  - Rookie: all three fly Tilly.
  - Pro and Ace: red flies Zest, green flies Bumble, purple flies Tilly.
  - The AI uses each plane's speed and boost. Its paths still work because the turn radius is the same.
- **Phone selection:**
  - Three big swipe cards, each with the rear silhouette, one word (Balanced / Fast / Nimble) and three bars (Speed / Boost / Handling).
  - The phone remembers the last choice, and a "Test fly" button opens Free Flight.
  - During flight the phone shows the plane icon and the boost meter.
- **Checks:**
  1. Collision substeps of ≤1 m per step (or fixed 120 Hz physics).
  2. course-check runs over every plane, at cruise and at boost, simulating roll-in from wings level. It fails if any ring or Montparnasse climbing gate is unreachable.
  3. A mesh-clipping check of wingtips against arch stone.
  4. sim-race: 200 runs per plane per difficulty. Tune only the boost meter until best laps are within 2%.
  5. The owner flies each plane on the phone before release. Snappy roll at 58 m/s may feel twitchy even when the sim says it is fine.

## The One Thing to Do First

Build the PLANES table, with the current plane as entry 0 and unchanged, plus collision substeps and the per-plane course-check including boost and roll-in. Run it on Zest and Bumble's numbers before building any model. If either fails, change its numbers, not the courses.
