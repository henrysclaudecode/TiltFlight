// Tilt Flight server: serves the big-screen game and the phone controller,
// and relays messages between them over Socket.IO.
//
//   Big screen  -> http://localhost:3000            (plain HTTP is fine on the laptop)
//   Phone       -> https://<laptop-ip>:3443/controller  (HTTPS: iPhone only shares
//                                                    motion sensors over a secure page)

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
const CONTROLLER_URL = `https://${LAN_IP}:${HTTPS_PORT}/controller`;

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

let qrDataUrl = null;
app.get('/api/info', async (_req, res) => {
  if (!qrDataUrl) {
    qrDataUrl = await QRCode.toDataURL(CONTROLLER_URL, { margin: 1, width: 360 });
  }
  res.json({ controllerUrl: CONTROLLER_URL, qr: qrDataUrl });
});

app.use(express.static(publicDir));

const httpServer = http.createServer(app);
const httpsServer = https.createServer(loadCertificate(), app);

// One Socket.IO instance attached to both servers, so the screen (HTTP) and
// the phone (HTTPS) share the same rooms and events.
const io = new Server({ transports: ['websocket'], pingInterval: 5000, pingTimeout: 6000 });
io.attach(httpServer);
io.attach(httpsServer);

// ---------------------------------------------------------------------------
// Relay: exactly one screen and one controller; the newest connection wins.
// ---------------------------------------------------------------------------
let screen = null;
let controller = null;

function sendControllerStatus() {
  screen?.emit('controller-status', { connected: !!controller });
}

io.on('connection', (socket) => {
  const role = socket.handshake.query.role;

  if (role === 'screen') {
    if (screen && screen.id !== socket.id) screen.disconnect(true);
    screen = socket;
    sendControllerStatus();

    socket.on('mode', (mode) => controller?.emit('mode', mode));
    socket.on('volume', (v) => controller?.emit('volume', v)); // saved volumes -> the phone's sliders
    socket.on('plane', (p) => controller?.emit('plane', p)); // the chosen plane: throttle range, trick pad

    socket.on('disconnect', () => {
      if (screen === socket) screen = null;
    });
    return;
  }

  if (role === 'controller') {
    if (controller && controller.id !== socket.id) {
      controller.emit('replaced');
      controller.disconnect(true);
    }
    controller = socket;
    sendControllerStatus();

    // Tilt + boost packets: volatile = drop instead of queueing if late.
    socket.on('input', (data) => screen?.volatile.emit('input', data));
    socket.on('btn', (name) => screen?.emit('btn', name));
    socket.on('volume', (v) => screen?.emit('volume', v)); // the phone's sliders -> the big screen

    socket.on('disconnect', () => {
      if (controller === socket) {
        controller = null;
        sendControllerStatus();
      }
    });
    return;
  }

  socket.disconnect(true);
});

httpServer.listen(HTTP_PORT, () => {
  httpsServer.listen(HTTPS_PORT, () => {
    console.log('');
    console.log('  Tilt Flight is running');
    console.log('');
    console.log(`  Big screen:  http://localhost:${HTTP_PORT}`);
    console.log(`  Phone:       ${CONTROLLER_URL}   (or scan the QR code on the big screen)`);
    console.log('');
    console.log('  Phone and computer must be on the same Wi-Fi.');
    console.log('  First time on the phone: accept the security warning for the local certificate.');
    console.log('');
  });
});
