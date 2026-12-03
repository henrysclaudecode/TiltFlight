# Tilt Flight

A big-screen browser flight game where your phone is the controller. Tilt the
phone to fly an orange-and-blue plane through a grey block city, and see how
long you can last without crashing.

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

Every run starts by centering your phone, followed by a 3-2-1 countdown.
Crashing into a building or the ground ends the run. Your best time is shown
with a crown on the main menu, and the top 10 runs are under Best Records
(saved in the computer's browser).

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
public/screen.js       Game: city, plane, flight model, screens, records (Three.js)
public/screen.css      Big-screen styles
public/controller.*    Phone controller page (tilt, buttons, confirm)
```

Tuning values (speeds, boost length, turn rate, limits) are at the top of
`public/screen.js`.
