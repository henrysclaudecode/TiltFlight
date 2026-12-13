# Tilt Flight

A big-screen browser flight game where your phone is the controller. Tilt the
phone to fly one of three planes (pick one on the main menu with ◀ ▶):

- **Classic:** the orange-and-blue plane. Balanced.
- **Stealth:** a charcoal flying wing. 20% faster, turns 5% sharper, boost +85% for 8 s (10 s to refill).
  In Free Flight only, the tilt circle on the phone becomes a swipe pad: swipe up for a tight loop (the camera
  watches it from just behind), left or right for a dodge roll that slides you about 18 m to that side in 0.8 s
  without changing heading or speed (once a second), to get out of the way of something you can't turn round.
- **Fatso:** a camo barrel plane with a ducted propeller. Classic speed, boost +55% for 6 s (6 s to refill),
  and it can't crash: a glancing hit on a wall bounces it off like a ball (10% slower), a head-on hit shoves it
  back and stops it dead (about 3 s to get going again), and the ground or a roof bounces it up.
  It smashes straight through trees (they stand again after the run).
  In races it shoves rivals hard, barely moves when bumped, and ramming a rival steals a fifth of its speed, up to 40%
  from a boosting Stealth. Close behind a faster plane its slipstream pulls it along to 15% faster than that plane, so it
  can catch a Stealth and ram it. It turns a little wider than the Classic.
- The planes beat each other in a circle: Stealth beats Classic, Fatso beats Stealth, Classic beats Fatso.
- **LOOK BACK** (hold, on the phone above BOOST): see what's behind you, in any mode.

Three modes:

- **Free Flight:** take off from the Champ de Mars (hold BOOST to roll; once you're fast enough, tilt back
  to lift off), fly over Paris (everything inside the Boulevard Périphérique, built from
  OpenStreetMap at 2.25x real size, with real hills) and land back on the Champ de Mars strip to save your time
  (slider all the way down, boost off, come down gently with the wings level; LAND above BOOST shows the way). Times only count if you land.
  The Eiffel Tower (fly under its arches), Arc de Triomphe (fly through), Notre-Dame, Sacre-Coeur,
  the Louvre pyramid and the Tour Montparnasse are hand-made.
  Stone quays and moored boats line the Seine; the sky has clouds, with the hills round Paris and La Défense on the horizon.
  **Bots** (On/Off on the Free Flight screen before you start): about 50 other planes fly round Paris going places like people do (sights,
  boulevards, the river), and some land on the strip and take off again. Sightseers, Speedsters, Show-offs
  (loops and rolls), Bullies (Fatso, they chase and ram) and Hunters (fast and high, they try to hit you; a red
  "Hunter on your tail!" and an arrow warn you). Others only go for you if you're close in front of them, and
  nobody attacks within 800 m of the strip. Fly head-on into a bot and it crashes (you're bumped); otherwise
  whoever's nose hits the other survives and the one hit crashes. A Fatso only crashes if the plane hitting it
  is boosting or flat out. Your takedowns are shown when the flight ends. Crashed bots take off again from the
  strip; they stay off it while you're on the ground or using LAND. Your nose only has to get within about 10 m
  of a bot to hit it.
- **Time Trial:** fly through 24 yellow rings and a gold finish gate on one of four
  Paris courses, against a see-through ghost of your best run:
  Marais Needle (Easy, the 7 m wide Rue Vieille du Temple, a hop over the roofs, then the Rue Oberkampf),
  Seine Islands (Medium, a loop round the Ile Saint-Louis with a ring under the arch of the Pont Marie),
  Canopy Run (Medium: from the Trocadéro over the Pont d'Iéna, under the Eiffel Tower, low between the trees of the
  Champ de Mars, then the Avenue de Tourville to the Invalides) and Montparnasse Spiral (Hard:
  narrow Rue Delambre, two tight climbing laps round the Tour Montparnasse, a dive down into the narrow
  Rue du Montparnasse, then side streets: Huysmans, Duguay-Trouin, a roof hop and the Rue d'Assas). All but the Seine Islands run from A to B.
- **Race:** the same courses against 3 computer rivals (red, green, purple) at
  Rookie, Pro or Ace skill. Planes bump each other. Races end after 10 minutes (anyone not finished is DNF).
- Speed is shown in mph and altitude in feet above the ground under you (real-world units: the city is built at 2.25x).

Map data © OpenStreetMap contributors (ODbL); elevation from the AWS Terrain Tiles.

## What you need

- A computer (laptop or desktop) with [Node.js](https://nodejs.org) 18 or newer
- A phone (iPhone or Android) on the **same Wi-Fi** as the computer
- Optional: a TV or monitor connected to the computer

## Run it

1. Open a terminal in this folder and install once:

   ```bash
   npm install
   ```

2. Start the game:

   ```bash
   npm start
   ```

3. On the computer, open **http://localhost:3000** in Chrome or Edge (Safari works, but may stay silent).
   Make the window fullscreen (F11 / Ctrl+Cmd+F) for the big-screen view.
   Click **Start** on the big screen: that turns on the music and sound and shows the QR code.
4. Scan the QR code on screen with your phone camera.
5. The first time, your phone shows a security warning, because the game uses
   its own local certificate (needed for the phone's tilt sensor).
   - **iPhone (Safari):** tap *Show Details* → *visit this website* → *Visit Website*.
   - **Android (Chrome):** tap *Advanced* → *Proceed to … (unsafe)*.
6. Tap **Start** on the phone (on iPhone, tap **Allow** for motion access)
   and hold the phone sideways.

## Two players (split screen)

Main menu > **2 Players** shows a second QR code: player 2 scans it with their own phone. Pick both planes, then
**Free Flight** or **Race** on player 1's phone. The screen splits down the middle (player 1 left, player 2 right).
In a race you both race 3 rivals; a crash sends just that player back to their last ring. In Free Flight a crash puts
you back on the strip, and you can crash into each other. Split screen results aren't saved.

## Play online (Render)

The repo is ready for [Render](https://render.com): sign in with GitHub, choose **New > Web Service**
(or **New > Blueprint**, which reads `render.yaml`), pick this repo, build command `npm install`,
start command `npm start`. Render gives the game an HTTPS address; open it on any big screen and scan its QR code.

- Every big screen gets its own 4-letter room code (in its QR code), so many people can play at once.
- Only one phone can fly each screen (two in split screen, one per player). If a phone drops out it gets 20 seconds to come back before another phone can take its place.
- On the free plan the server sleeps after about 15 minutes with no visitors, and the next visitor waits about a minute.
- Records and ghosts are saved in each big screen's browser.

## How to play

| On the phone | Does |
| --- | --- |
| Arrows + OK | Move around the menus |
| Rotate like a steering wheel | Bank and turn |
| Tip the top edge away / toward you | Nose down / nose up |
| **BOOST** (hold) | Extra speed while the meter lasts (8 s, refills in 5 s) |
| Recenter | Makes your current grip "level" |
| Main menu: Turn sensitivity (left/right) | Low / Medium / High: how far you rotate the phone for a full turn |
| Escape | Ends the run straight away |
| **REWIND** (Time Trial and Race, in place of the tilt circle) | Back to the last ring you passed, after a 3-2-1. The clock keeps running |

Every run starts by centering your phone, followed by a 3-2-1 countdown.
Crashing into a building or the ground ends the run.

**Time Trial:** the clock starts at GO. Fly through the rings in order: the next
ring glows, the one after is dimmer. Miss one and you have to go back for it
(or press Rewind) before the next one counts. An arrow at the screen edge points
to the next ring when it's out of view, and the minimap shows the course ahead.
Crashing or ending the run saves no time.

**Records** keep one top 3 per course for all planes, with the plane shown on
each entry (records from before there were planes count as Classic).

**Ghost Race:** once you finish a course, your best run in the plane you're flying is replayed as a
see-through white plane (and a white dot on the minimap) every time you fly it.
At each ring a green "−0.8 s" or red "+1.2 s" shows if you're ahead or behind,
and the finish screen ranks You vs Ghost. Turn the ghost on/off on the Time
Trial course list.

**Race:** pick a course and the rival skill (Rookie / Pro / Ace) on the Race
course list. You start in a random spot of a 2×2 grid. Rivals fly the Classic,
except on the Marais Needle where some fly the Stealth and on the Canopy Run where some fly Fatso (they're faster there), each in its own style, and bump when it pays off (Pros and Aces love
knocking you into a wall). A bump never crashes anyone by itself: the faster
plane gives the bigger shove and loses only a little speed. Crash or rewind and
you go back to your last ring with a 3-2-1 while the others fly on, then you're
see-through (no bumps) for 2 seconds. The race ends when you cross the finish;
rivals still flying keep going and their times fill in on the results.

Records (main menu) shows your top 3: choose Free Flight or a course, then
Time Trial or Race, then the rival difficulty for races (up/down picks a row,
left/right changes it). Empty places show dashes. Saved in the computer's browser.

## Sound

All sound comes from the big screen's speakers. In the menus the phone shows two
sliders (Music, Sound effects) at the bottom: drag them to set the volume; the big
screen remembers it. During a run the sliders are hidden.

Music plays in the menus (a café-style musette waltz). In flight you hear the
propeller engine (a jet roar joins while you boost), the wind, the city below when
you fly low, the rivals' engines in races, a ding for each ring, the countdown,
crashes, rewinds and the finish.

Credits: recordings from freesound.org, all Creative Commons 0 — "Prop Plane" by
Mozfoo, "Jet Constant Noise" by craigsmith, "Rocket Boost Engine Loop" by qubodup,
"Car Crash" by squareal, "Paris_traffic" by lupalenzuela (see public/audio/CREDITS.txt).
The music is composed and rendered by tools/audio/make-sounds.py.

## Troubleshooting

- **QR code shows the wrong address** (for example a VPN address): stop the
  server and start it with your Wi-Fi IP, e.g. `HOST_IP=192.168.1.20 npm start`
  (Windows PowerShell: `$env:HOST_IP="192.168.1.20"; npm start`).
- **Phone can't load the page:** check both devices are on the same Wi-Fi and
  that your computer's firewall allows Node.js on ports 3000 and 3443.
- **Plane doesn't respond to tilt on iPhone:** close Safari fully, reopen the
  page, tap Start and choose **Allow** for motion access.
- **Different ports:** `PORT=4000 HTTPS_PORT=4443 npm start`.

## Project layout

```
server.js              Web server + Socket.IO relay (HTTP for the screen, HTTPS for the phone)
public/screen.html     Big-screen game page
public/screen.js       Game: plane, flight model, rings, screens, HUD, records (Three.js)
public/world.js        Course paths and rings from corner points (no Three.js)
public/paris-courses.js The four Paris courses (corner points in longitude/latitude + height)
public/freebots.js     Free Flight bots: personalities, flying, attacks, crashes, strip takeoffs/landings (no Three.js)
tools/sim-freebots.mjs Free Flight bots without the screen: `node tools/sim-freebots.mjs [minutes] [--still]`
tools/plan-route.mjs   Plans a course line between trees and buildings (the Canopy Run)
public/race.js         Shared flight physics, race rivals and bumps (no Three.js)
tools/sim-race.mjs     Simulates rival-only races on every course and skill: `node tools/sim-race.mjs`
tools/course-check.mjs Checks the courses against the city: `node tools/course-check.mjs [id] [--fit] [--svg map.svg]`
public/paris.js        Paris data: file readers, terrain height, crash test (no Three.js)
public/paris-scene.js  Paris on screen: streams 1 km tiles around the camera, windows shader, trees
public/paris-worker.js Builds a tile (buildings, roofs, domes, ground texture, trees) off the main thread
public/audio.js        Sound engine (big screen); public/audio/ built by tools/audio/make-sounds.py
public/landmarks.js    Hand-made landmarks (shapes shared by drawing and crash test; landmarks-scene.js draws them)
public/bridges.js      The bridges in 3D from paris/bridges.json (solid; fly under the arches)
public/paris/          The baked Paris (city, ground, trees, terrain .bin files + meta.json)
tools/paris/           Paris bake (Python): extract.py reads an OSM extract, bake.py writes public/paris/
public/screen.css      Big-screen styles
public/controller.*    Phone controller page (tilt, buttons)
```

Tuning values (speeds, boost length, turn rate, limits) are at the top of
`public/race.js`; controls (dead zone, sensitivity) at the top of `public/screen.js`.
