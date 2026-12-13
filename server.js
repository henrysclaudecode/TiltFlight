// Tilt Flight server: serves the big-screen game and the phone controller,
// and relays messages between them over Socket.IO.
//
//   Big screen  -> http://localhost:3000            (plain HTTP is fine on the laptop)
//   Phone       -> https://<laptop-ip>:3443/controller?room=CODE  (HTTPS: iPhone only shares
//                                                    motion sensors over a secure page)
//
// Hosted (Render sets RENDER_EXTERNAL_URL; elsewhere set PUBLIC_URL): one HTTP server on PORT,
// the host provides HTTPS, and the QR codes point at the public address.
// Every big screen gets its own room (a 4-letter code in its QR code); one phone per seat (player 1, and
// player 2 in split screen from a second QR code).

import express from 'express';
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import QRCode from 'qrcode';
import selfsigned from 'selfsigned';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HTTP_PORT = Number(process.env.PORT || 3000);
const HTTPS_PORT = Number(process.env.HTTPS_PORT || 3443);

// ---------------------------------------------------------------------------
// Network address the phone uses to reach this computer
// ---------------------------------------------------------------------------
function lanAddress() {
  if (process.env.HOST_IP) return process.env.HOST_IP;
  const candidates = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) candidates.push({ name, address: a.address });
    }
  }
  // Prefer typical home-network ranges over VPN / virtual adapters.
  const preferred = candidates.find((c) => /^192\.168\./.test(c.address))
    || candidates.find((c) => /^10\./.test(c.address))
    || candidates.find((c) => /^172\.(1[6-9]|2\d|3[01])\./.test(c.address))
    || candidates[0];
  return preferred ? preferred.address : 'localhost';
}
const LAN_IP = lanAddress();
const PUBLIC_URL = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
const HOSTED = !!PUBLIC_URL;
const CONTROLLER_BASE = HOSTED ? `${PUBLIC_URL}/controller` : `https://${LAN_IP}:${HTTPS_PORT}/controller`;

// ---------------------------------------------------------------------------
// Self-signed certificate, generated once and reused (regenerated if the IP changes)
// ---------------------------------------------------------------------------
function loadCertificate() {
  const dir = path.join(__dirname, '.cert');
  const keyFile = path.join(dir, 'key.pem');
  const certFile = path.join(dir, 'cert.pem');
  const ipFile = path.join(dir, 'ip.txt');
  if (fs.existsSync(keyFile) && fs.existsSync(certFile) && fs.existsSync(ipFile)
      && fs.readFileSync(ipFile, 'utf8') === LAN_IP) {
    return { key: fs.readFileSync(keyFile), cert: fs.readFileSync(certFile) };
  }
  const altNames = [{ type: 2, value: 'localhost' }, { type: 7, ip: '127.0.0.1' }];
  if (LAN_IP !== 'localhost') altNames.push({ type: 7, ip: LAN_IP });
  const pems = selfsigned.generate([{ name: 'commonName', value: 'Tilt Flight (local)' }], {
    days: 825,
    keySize: 2048,
    algorithm: 'sha256',
    extensions: [{ name: 'subjectAltName', altNames }],
  });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(keyFile, pems.private);
  fs.writeFileSync(certFile, pems.cert);
  fs.writeFileSync(ipFile, LAN_IP);
  return { key: pems.private, cert: pems.cert };
}

// ---------------------------------------------------------------------------
// Web app
// ---------------------------------------------------------------------------
const app = express();
const publicDir = path.join(__dirname, 'public');

app.get('/', (_req, res) => res.sendFile(path.join(publicDir, 'screen.html')));
app.get('/controller', (_req, res) => res.sendFile(path.join(publicDir, 'controller.html')));
app.get('/vendor/three.module.js', (_req, res) =>
  res.sendFile(path.join(__dirname, 'node_modules/three/build/three.module.js')));

app.use(express.static(publicDir));

const httpServer = http.createServer(app);
const httpsServer = HOSTED ? null : https.createServer(loadCertificate(), app);

// One Socket.IO server on both: the big screen (HTTP) and the phone (HTTPS) share the same rooms and events.
const io = new Server({ transports: ['websocket'], pingInterval: 5000, pingTimeout: 6000 });
io.attach(httpServer);
if (httpsServer) io.attach(httpsServer);

// ---------------------------------------------------------------------------
// Rooms: one big screen + at most ONE phone per seat (seat 2 = split screen player 2).
// The phone that joins a seat first owns it (its id is kept in the phone's browser), so a reload or a
// dropped connection gets it straight back in; any other phone is turned away while the owner is
// connected or for OWNER_GRACE after it drops. A room with no screen is forgotten after ROOM_TTL.
// ---------------------------------------------------------------------------
const OWNER_GRACE = 20 * 1000;
const ROOM_TTL = 10 * 60 * 1000;
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O
const rooms = new Map(); // code -> { code, screen, seats: [seat 1, seat 2], screenLeft, qr: [qr1, qr2] }
// Seat 1 is player 1 (menus + flying); seat 2 is player 2 in split screen (flying only), from a second QR code.
// Each seat takes ONE phone.
const newSeat = () => ({ controller: null, owner: null, ownerLeft: 0 });

const cleanCode = (c) => (typeof c === 'string' && /^[A-Z]{4}$/.test(c.toUpperCase()) ? c.toUpperCase() : null);
function newCode() {
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)];
    if (!rooms.has(c)) return c;
  }
}
setInterval(() => {
  const now = Date.now();
  for (const [code, r] of rooms) if (!r.screen && now - r.screenLeft > ROOM_TTL) rooms.delete(code);
}, 60 * 1000).unref();

const sendControllerStatus = (room) => room.screen?.emit('controller-status', {
  connected: !!room.seats[0].controller, connected2: !!room.seats[1].controller,
});
const seatUrl = (room, n) => `${CONTROLLER_BASE}?room=${room.code}${n === 2 ? '&seat=2' : ''}`;

io.on('connection', (socket) => {
  const { role } = socket.handshake.query;

  if (role === 'screen') {
    // A reloaded screen asks for its old code back (kept in its browser tab), so the phones reconnect to it.
    const asked = cleanCode(socket.handshake.query.room);
    let room = asked && rooms.get(asked);
    if (room && room.screen && room.screen.connected) room = null; // taken by another open screen
    if (!room) {
      const code = asked && !rooms.has(asked) ? asked : newCode();
      room = { code, screen: null, seats: [newSeat(), newSeat()], screenLeft: 0, qr: [null, null] };
      rooms.set(code, room);
    }
    room.screen = socket;
    const url = seatUrl(room, 1); const url2 = seatUrl(room, 2);
    const qr = (n, u) => (room.qr[n] ? Promise.resolve(room.qr[n]) : QRCode.toDataURL(u, { margin: 1, width: 360 }).then((q) => { room.qr[n] = q; return q; }).catch(() => null));
    Promise.all([qr(0, url), qr(1, url2)])
      .then(([q1, q2]) => socket.emit('room', { code: room.code, url, qr: q1, url2, qr2: q2, hosted: HOSTED }));
    sendControllerStatus(room);

    const toSeat = (n) => room.seats[n].controller;
    socket.on('mode', (mode) => toSeat(0)?.emit('mode', mode));
    socket.on('volume', (v) => toSeat(0)?.emit('volume', v)); // saved volumes -> the phone's sliders
    socket.on('plane', (p) => toSeat(0)?.emit('plane', p)); // the chosen plane: throttle range, trick pad
    socket.on('mode2', (mode) => toSeat(1)?.emit('mode', mode)); // split screen: player 2's phone
    socket.on('plane2', (p) => toSeat(1)?.emit('plane', p));

    socket.on('disconnect', () => {
      if (room.screen !== socket) return;
      room.screen = null;
      room.screenLeft = Date.now();
    });
    return;
  }

  if (role === 'controller') {
    const room = rooms.get(cleanCode(socket.handshake.query.room));
    const pid = String(socket.handshake.query.pid || '').slice(0, 64);
    const n = socket.handshake.query.seat === '2' ? 1 : 0;
    if (!room) { socket.emit('no-room'); socket.disconnect(true); return; }
    const seat = room.seats[n];
    const other = room.seats[1 - n];
    const ownerHere = seat.controller && seat.controller.connected;
    const graceLeft = !ownerHere && seat.owner && Date.now() - seat.ownerLeft < OWNER_GRACE;
    const otherSeatMine = pid && other.owner === pid && other.controller && other.controller.connected;
    if ((seat.owner && pid !== seat.owner && (ownerHere || graceLeft)) || otherSeatMine) {
      socket.emit('busy', { seat: n + 1, same: !!otherSeatMine }); socket.disconnect(true); return;
    }
    if (seat.controller && seat.controller.id !== socket.id) { // the same phone again (e.g. a second tab)
      seat.controller.emit('replaced');
      seat.controller.disconnect(true);
    }
    seat.owner = pid || null;
    seat.controller = socket;
    socket.emit('joined', { code: room.code, seat: n + 1 });
    sendControllerStatus(room);

    // Tilt + boost packets: volatile = drop instead of queueing if late. Player 2's come in as input2 / btn2.
    const sfx = n === 1 ? '2' : '';
    socket.on('input', (data) => room.screen?.volatile.emit('input' + sfx, data));
    socket.on('btn', (name) => room.screen?.emit('btn' + sfx, name));
    if (n === 0) socket.on('volume', (v) => room.screen?.emit('volume', v)); // the phone's sliders -> the big screen

    socket.on('disconnect', () => {
      if (seat.controller !== socket) return;
      seat.controller = null;
      seat.ownerLeft = Date.now();
      sendControllerStatus(room);
    });
    return;
  }

  socket.disconnect(true);
});

httpServer.listen(HTTP_PORT, () => {
  if (HOSTED) {
    console.log(`Tilt Flight is running on port ${HTTP_PORT}: ${PUBLIC_URL}`);
    return;
  }
  httpsServer.listen(HTTPS_PORT, () => {
    console.log('');
    console.log('  Tilt Flight is running');
    console.log('');
    console.log(`  Big screen:  http://localhost:${HTTP_PORT}`);
    console.log('  Phone:       scan the QR code on the big screen');
    console.log('');
    console.log('  Phone and computer must be on the same Wi-Fi.');
    console.log('  First time on the phone: accept the security warning for the local certificate.');
    console.log('');
  });
});
