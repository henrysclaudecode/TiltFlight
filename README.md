# Tilt Flight

A big-screen browser flight game where your phone is the controller. Tilt the
phone to fly an orange-and-blue plane through a 4.8 km city of grey buildings scattered (no grid) in every size and height. Two modes:

- **Free Flight:** see how long you can last without crashing.
- **Time Trial:** race through 24 yellow rings and a gold finish gate on one of three
  courses (Downtown Loop: Easy, Alley Run: Medium, Tower Gates: Hard; Medium and Hard squeeze between skyscraper pairs), against
  a see-through ghost of your best run.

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

3. On the computer, open **http://localhost:3000** in Chrome, Edge or Safari.
   Make the window fullscreen (F11 / Ctrl+Cmd+F) for the big-screen view.
4. Scan the QR code on screen with your phone camera.
5. The first time, your phone shows a security warning, because the game uses
   its own local certificate (needed for the phone's tilt sensor).
   - **iPhone (Safari):** tap *Show Details* → *visit this website* → *Visit Website*.
   - **Android (Chrome):** tap *Advanced* → *Proceed to … (unsafe)*.
6. Tap **Start** on the phone (on iPhone, tap **Allow** for motion access)
   and hold the phone sideways.

## How to play

| On the phone | Does |
| --- | --- |
| Arrows + OK | Move around the menus |
| Rotate like a steering wheel | Bank and turn |
| Tip the top edge away / toward you | Nose down / nose up |
| **BOOST** (hold) | Extra speed while the meter lasts (8 s, refills in 5 s) |
| Recenter | Makes your current grip "level" |
| Main menu: Turn sensitivity (left/right) | Low / Medium / High: how far you rotate the phone for a full turn |
| Escape | "End run?" with Cancel / Confirm (disappears after 3 s) |
| **REWIND** (Time Trial, in place of the tilt circle) | Back to the last ring you passed, after a 3-2-1. The clock keeps running |

Every run starts by centering your phone, followed by a 3-2-1 countdown.
Crashing into a building or the ground ends the run.

**Time Trial:** the clock starts at GO. Fly through the rings in order: the next
ring glows, the one after is dimmer. Miss one and you have to go back for it
(or press Rewind) before the next one counts. An arrow at the screen edge points
to the next ring when it's out of view, and the minimap shows the course ahead.
Crashing or ending the run saves no time.

**Ghost Race:** once you finish a course, your best run is replayed as a
see-through white plane (and a white dot on the minimap) every time you fly it.
At each ring a green "−0.8 s" or red "+1.2 s" shows if you're ahead or behind,
and the finish screen ranks You vs Ghost. Turn the ghost on/off on the Time
Trial course list.

The main menu shows your best Free Flight time and your best time on each
course next to the crown. Best Records has a tab for each (left/right to switch)
with the top 10, saved in the computer's browser.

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
public/world.js        City layout and the three time-trial courses (no Three.js)
public/city.json       The generated city (made by tools/build-city.mjs)
tools/build-city.mjs   Regenerates city.json: run `node tools/build-city.mjs` after changing courses or city rules
public/screen.css      Big-screen styles
public/controller.*    Phone controller page (tilt, buttons, confirm)
```

Tuning values (speeds, boost length, turn rate, limits) are at the top of
`public/screen.js`.
