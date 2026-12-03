# Tilt Flight - notes for Claude

## When the user asks to test / play
1. Send the direct download link: https://github.com/henrysclaudecode/TiltFlight/archive/refs/heads/main.zip
   (repo page: https://github.com/henrysclaudecode/TiltFlight)
2. Then give the exact terminal commands, one per code block, for Mac and Windows, covering everything:
   - install prerequisites (Node.js LTS) and a check that it is installed (`node -v`, `npm -v`)
   - download + unzip into a known folder from the terminal, so the location is certain
   - `cd` into the folder AND a command that proves they are in the right folder (list `package.json`)
   - login/auth: say explicitly what is needed (repo is public: none; game has no accounts)
   - `npm install`, then `npm start`
   - finish with what to open (http://localhost:3000), scanning the QR code, and the one-time phone certificate warning

## Project
- `npm start` runs server.js: big screen on http://localhost:3000, phone controller on https://<LAN-IP>:3443/controller
- Game code: public/screen.js (tuning constants at top); controller: public/controller.js
