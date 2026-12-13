# Tilt Flight - notes for Claude

## Test handoff format (use EXACTLY this when the user asks to test)
User is on Windows, Command Prompt, user folder C:\Users\ichbi, downloads to C:\Users\ichbi\Downloads.
Numbered steps, each command alone in a plain code block, no extra sections or explanations:

1. Download. Open this link while signed in to GitHub, unzip it, and use the folder that has `package.json` directly inside it:
<https://github.com/OWNER/REPO/archive/refs/heads/BRANCH.zip>
```
cd C:\Users\ichbi\Downloads\REPO-BRANCH-with-slashes-as-dashes
```
2. Install
```
npm install
```
3. (project-specific fixes, e.g. Expo: `set __UNSAFE_EXPO_HOME_DIRECTORY=%CD%\.expo-home` - only lasts while this Command Prompt window is open)
4. Login (e.g. `npx expo login`; omit the step if the project needs none)
5. Start
```
npm start   (or npx expo start, etc.)
```
6. Play: ALWAYS end with the link to open the app once it's running (e.g. http://localhost:3000), plus a one-line note of what to do there (e.g. scan the QR code with the phone).

For this repo: link https://github.com/henrysclaudecode/TiltFlight/archive/refs/heads/main.zip, folder C:\Users\ichbi\Downloads\TiltFlight-main, no login, start with `npm start`, play link http://localhost:3000 (then scan the QR code with the phone).

## Project
- `npm start` runs server.js: big screen on http://localhost:3000, phone controller on https://<LAN-IP>:3443/controller?room=CODE
- Rooms (server.js): each screen gets a 4-letter room (sent as 'room' {code, url, qr, hosted}; kept in sessionStorage so a reload keeps it).
  ONE phone per seat (seat 1 = player 1; seat 2 = split-screen player 2, QR `&seat=2`, its events arrive as input2/btn2, the screen sends mode2/plane2):
  the first phone's id (localStorage tiltflight.pid) owns a seat; others get 'busy' (retry every 5 s) while the owner is
  connected or within OWNER_GRACE 20 s of dropping; a phone can't hold both seats; an unknown room = 'no-room' (retry every 3 s). Rooms with no screen expire after 10 min.
- Split screen (screen.js "Split screen" section): main menu > 2 Players = lobby (player 2's QR, both planes, Free Flight / Race, Back); while twoP the
  'menu' state redirects to the lobby. Race and Free Flight only; nothing is saved. Player objects P1/P2 (flight, input, plane, camera, camLook, camCarry,
  prevPos, hud, mapCtx, ringIndex, landGuide...); use(p) swaps them into the globals so the one-player code runs for either (frame() always starts with use(P1)).
  Shared game state; per player: p.down (crashed: race CRASH_SHOW, free 2 s), p.wait (race respawn countdown, at the last ring), p.finished (race: camera circles
  the gate until both are in / time up), p.lost (player 2's phone dropped: frozen). Both phones press OK at center. Race: players in grid slots 0 and 1 + 3 rivals
  (race.js race.players, GRID slot 4); Free Flight: side by side on the strip (runwayStart(+-12)), landing doesn't end it (boost to go again), bots deal with the
  nearest player (stepFreeBots(fb, dt, you, [more]); events carry `who`), players can hit each other. Render: renderSplit (scissor halves, rings per player,
  parisWorld.update([cam1, cam2])), SPLIT_VIEW = shorter view (3400) + fog, same close-up detail. HUD 2 = a clone of #hud (.hud2). Sound follows player 1.
  Test: scratchpad-style Playwright with two phone pages (seat 2 URL from #url2); hooks __tiltFlight.split, crash2().
- Hosted (Render, render.yaml): RENDER_EXTERNAL_URL or PUBLIC_URL set -> one HTTP server on PORT (the host adds HTTPS), QR = public URL,
  the Wi-Fi/certificate steps on the title screen are hidden (.local-only). Test locally: `PORT=3100 PUBLIC_URL=http://localhost:3100 npm start`.
- Phone flight screen: Escape top-left, Recenter top-centre, right under the Connected status.
- Game code: public/screen.js (controls at top); flight physics + race rivals: public/race.js (tuning at top); controller: public/controller.js
- After changing rivals, the courses or the city, run `node tools/sim-race.mjs 4` (rival-only races, a few seconds): every rival should finish with few crashes.
- Courses: public/paris-courses.js (corner points as lon/lat + height above ground). After changing one, run `node tools/course-check.mjs <id>` (no CRASH, room ideally >= 5 m; `--fit` nudges corners, `--svg map.svg` draws it) and then sim-race.
- Paris (the whole game): baked from OpenStreetMap into public/paris/ by tools/paris/. Rebuild (needs `pip install osmium shapely scipy numpy pillow`):
  1. download https://download.bbbike.org/osm/bbbike/Paris/Paris.osm.pbf and the terrarium z14 tiles for the box (see bake.py)
  2. `python3 tools/paris/extract.py Paris.osm.pbf paris.pickle` (~5 min), then `python3 tools/paris/bake.py paris.pickle <terrarium dir>` (~1 min)
  Colours were checked against Google Earth; keep water blue.
- Landmarks are hand-made in public/landmarks.js: Eiffel, Arc, Notre-Dame, Sacre-Coeur, Louvre pyramids, Tour Montparnasse,
  Invalides, Pantheon, Opera Garnier, Grand Palais, Sainte-Chapelle, Tour Saint-Jacques, Hotel de Ville, Pompidou, Pont Alexandre III pylons
  (prisms in real metres; collision slabs come from the same shapes). bake.py leaves their OSM buildings out (LANDMARK_IDS).
- Bridges: bake.py writes paris/bridges.json, public/bridges.js turns them into solid 3D decks/piers/parapets (drawn with the landmarks).
- Facades: the wall shader in paris-scene.js paints the Haussmann detail (info attribute = base, windows, wall top).
  Close-up 3D detail (dormers, chimneys, awnings, lamps, cars, Morris columns, kiosks) is buildDetail() in paris-worker.js, only near the camera.
- Graphics are always full (no Low option): sun shadows following the camera (screen.js updateSun), close-up detail, detailed near trees.
- Planes: race.js PLANES (classic, stealth, fatso: cruise, boost, boostTime, refill, turn, radius, accel, mass, tricks, invincible), shared by the player and the rivals.
  The hit test takes a per-call radius (grid built with MAX_PLANE_RADIUS). Fatso bounces (race.js bounce) instead of crashing.
  Rival planes per course and skill: race.js RIVAL_PLANES, chosen from `node tools/sim-race.mjs 3 --compare` (Stealth on the Marais, Fatso on the Canopy Run, Seine Hard = one of each since no plane wins there).
  `node tools/course-check.mjs <id> --plane fatso` checks room for a bigger hitbox (it bounces, so tight spots stay flyable; trees don't count for it).
  Balance circle: Stealth beats Classic (speed), Fatso beats Stealth (slipstream: race.js draftSpeed, P.draft; within 40 m behind a faster plane
  it's pulled to 15% faster than it, applied as p.draft in stepPlane, for rivals and the player; rams steal 20-40% by the victim's speed),
  Classic beats Fatso (Fatso turns 8% wider; the Seine and the tower). Rival Fatsos wedged in a gap (4 bounces in 2 s) are put back on the line (race.js unstick). Check mixed lineups, not just --compare (which has no one to draft).
  Fatso: Classic cruise, boost +55%; race.js bounce(): ground/roof = up and on (-10%), glancing wall (< 45 deg, normal from probes
  round the hit point) = mirrored (-10%), head-on = shoved back, heading kept, speed 0, then P.startAccel (~3 s) until near cruise (p.fromStop).
  Models in screen.js (buildPlane / buildStealth / buildFatso). Stealth tricks (screen.js startTrick) are Free Flight only, from the phone's swipe pad (btn trick-loop / trick-left / trick-right):
  loop of LOOP_RADIUS 12 m at any speed, camera watching from the chase distance (never pulls back); dodge roll = DODGE_SIDE 30 m sideways in 0.8 s and stays on the new line (the camera follows the slide 1:1 via camCarry, so nothing moves after the roll; user tried trailing/held-offset cameras and prefers this), 1 s cooldown (flight time);
  the screen sends 'plane' {cruise mph, top, tricks} to the phone. Records store `plane`; ghosts are saved per plane (Classic keeps the old ghost key), and a time trial races your fastest ghost in any plane (loadBestGhost, drawn as that plane; results say "Ghost (Stealth)").
- Free Flight radar (screen.js drawRadar, the minimap canvas, #hud.free): heading-up, RADAR_RANGE 1400 game m, sweep; bots = dots (red = locked on
  this player, bot.lockOn; out of range only red ones, as rim pips; dimmer when lower), the landing strip (orange; a rim square when out of range;
  brighter with LAND on), split screen: the other player as an arrow in their colour. Per player (hud.map / mapCtx swap with use()).
- LOOK BACK (phone, hold; input[4] -> input.look): placeChaseCamera puts the camera ahead of the plane looking back (snaps on change; carried with the plane each frame so lag cannot drop it behind at boost speed), HUD says "Looking back". Any mode.
- Takeoff / landing (Free Flight only): public/runway.js (the Champ de Mars strip on the tower <-> Ecole Militaire axis, STRIP_FROM..STRIP_TO game m).
  screen.js stepGround (roll: boost accelerates, lift off at 0.85x cruise with the phone tilted back; landed: brake to a stop) and touchdown()
  (on the strip, slider at the bottom, no boost, sink < 7 m/s, bank < 15 deg). Free Flight times save only after a landing. LAND (phone btn 'land')
  toggles directions (arrow, orange marker, checklist). The worker keeps street furniture off the strip.
- Trees hit where they're drawn: paris.js treeSolid/treeDist (crown ellipsoid + trunk), hit when closer than radius * 0.6.
- Trees left out: public/tree-clear.js, made by `node tools/clear-trees.mjs` (Seine ring corridor, the courses' flight lines except the Canopy Run, the strip); forEachTree skips them everywhere.
- Canopy Run (canopy): its dense points come from `tools/plan-route.mjs` (heading-aware A* threading the trees; command in its header, room 13 so rivals don't clip trees). Re-plan rather than hand-edit.
- Free Flight bots: public/freebots.js (no Three.js; screen.js runFreeBots/syncFreeBots draws them, models made lazily within 1.5 km). Free Flight settings screen (main menu > Free Flight: Start, Bots, Back) has the Bots row
  (localStorage tiltflight.bots.v1). 50 bots, personalities in PERSONALITIES; collisions and attacks only within 1.5 km of you (fb.near).
  Strip use: one at a time (queue, parked bots first, landings before takeoffs), never while you're on the ground or LAND is on.
  Your hits are forgiving: YOUR_REACH 10 m when it's head-on or your nose is hitting (bots on you: normal ~7 m reach).
  Check with `node tools/sim-freebots.mjs 5` (crashes into the city, landings, takeoffs, attacks; and `--still` = you on the strip: no strip use).
  Fatso smashes trees (hit test opts { smash: true }, hits.onSmash, paris-scene knockTree/resetTrees; reset in screen.js endRace and createRace).
- Races end at race.js RACE_LIMIT (600 s): race.timeUp, unfinished = DNF.
- Scores were wiped once for the planes/landing update (localStorage tiltflight.reset.v7; free-flight records key v7).
- Records screen (screen.js renderRecords): Course (Free Flight + 4 courses) -> Mode (Time Trial/Race) -> Difficulty (races); top 3, dashes when empty.
  Race top lists: localStorage tiltflight.racelist.<course>.<skill>.v1.
- Building flag (city.bin byte 9): 0 plain, 1 Haussmann windows, 2 modern glass bands (stations, shops). Trees inside a footprint stand on its roof (small: roof-garden planters, capped at 7 m real; OSM tree heights > 35 m are terrace heights and ignored).
- The Jardin Atlantique (OSM 400154236, building=roof) is a slab 17 m up on pillars over the Montparnasse tracks (bake.py SLAB_IDS); the Tribunal de Paris is glass (GLASS_IDS).
- Seine course: rings 3, 13, 16 and 21 go under the Pont Marie, Pont de Sully, Pont de la Tournelle and Pont Saint-Louis (pins at arch centres; the route crosses the skewed Pont de Sully square-on). These bridges are raised (bridges.js LIFT, ramps at the ends; the Pont Marie's OSM pavements are merged in) so each gap is deliberately tight. Check the ring numbers if the course changes (pins replace the nearest evenly spaced ring). Courses can pin a ring: `pins: [[lon, lat]]`. Rivals hold the route height when the route goes through a gap (race.js feelers).
- One edge: buildings, ground, roads, trees and bridges all stop at EDGE (BAND + 200 game m outside the Peripherique); the plane turns back at BAND. Beyond: plain terrain, then the outer ground framing the map box (not under it: that z-fought with the river).
- Units on screen are imperial (mph, ft above the ground), converted from real metres (game m / 2.25). Rival altitude floors follow the route (race.js), not sea level.
- Sound: public/audio.js (Web Audio, big screen only; unlocked by the "Press to start" button, body.gated).
  public/audio/*.ogg are built by `python3 tools/audio/make-sounds.py` (CC0 Freesound previews -> seamless loops; music.ogg is a
  musette waltz composed in that script, rendered as an exact loop). Small sounds (ring, beeps, clicks, fanfare, rewind, wind) are synthesized.
  Volumes: phone sliders (menus only) -> 'volume' socket event -> screen saves localStorage tiltflight.volume.v1 and sends it back on connect.
  No phone vibration or phone sound (user's choice).
- Realism layer:
  - Quays: paris.js makeWater (2.5 m water mask per tile from ground code 1; terrainAt ignores wet grid corners on land). River tiles (hasRiver) get a 10 m terrain mesh snapped to the water edge, and paris-worker.js builds stone quay walls there.
  - Boats: bake.py writes paris/boats.json (barges, tour boats, houseboats moored along the Seine, kept clear of bridges and the seine course's low stretch, BOAT_CLEAR). public/boats.js turns them into solid prisms. Boats are static.
  - Sky: public/horizon.js has the sky dome with clouds, a haze colour (also the fog), the hills round Paris and La Defense, all drawn behind the city and following the camera.
  - Facades: 7 variants (bay width, window size, balconies, string courses, tone, painted shop fronts) keyed from base and wall top. The shader and the worker's bayOf must stay in step.
  - Streets: kerbs, dashed centre lines and zebra crossings in buildGround (near tiles only). Plane trees have pale mottled bark and flatter crowns.
  - The DEM is smoothed with grey_opening in bake.py (removes building bumps; water counts as high so islands survive), then land within ~70 m real of the Seine gets a floor of QUAY = 10 game m: the DEM can't tell quays from water. Without it the islands sink to river level and bridges.js skips every bridge (no bank). Check the bridges after any terrain change.
  - River mesh: bank vertices (diagonal neighbours too) snap into the quay wall's body (water 0.2 m, land 0.9 m inland), so the step is hidden inside the wall. Water points with no wet grid corner take the nearest wet corners' level.
