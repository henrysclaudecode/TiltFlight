// Tilt Flight phone controller.
// Reads the phone's tilt, turns it into roll/pitch relative to the "centered"
// grip, and sends it to the big screen. Also shows the menu / flight buttons.
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const SEND_INTERVAL_MS = 16; // ~60 packets per second

  let socket = null;
  let mode = null;            // 'menu' | 'center' | 'wait' | 'flight' | 'trial'
  let latestUp = null;        // latest "up" direction in the phone's own axes
  let calib = null;           // { angle, a, e }: the "level" grip and the screen direction locked with it
  let boosting = false;
  let looking = false; // LOOK BACK held
  // Free Flight throttle 0..1 (cruise 50-95 m/s on the screen). Sticky, remembered on this phone.
  const THROTTLE_KEY = 'tiltflight.throttle.v1';
  let throttle = 0;
  try { throttle = Math.min(1, Math.max(0, Number(localStorage.getItem(THROTTLE_KEY)) || 0)); } catch (_) { /* storage blocked */ }
  let layoutAngle = 0; // the page's CSS rotation (layout lock), for reading the slider
  let lastSend = 0;
  let wakeLock = null;

  // ---------------------------------------------------------------------
  // Orientation maths
  // ---------------------------------------------------------------------
  // The "up" direction (opposite of gravity) in the phone's own axes, from the
  // standard DeviceOrientation beta/gamma angles. Works the same on iPhone and
  // Android, and stays continuous even when beta/gamma jump.
  function upVectorDevice(betaDeg, gammaDeg) {
    const b = betaDeg * Math.PI / 180;
    const g = gammaDeg * Math.PI / 180;
    return [-Math.sin(g) * Math.cos(b), Math.sin(b), Math.cos(b) * Math.cos(g)];
  }

  function screenAngle() {
    let angle = 0;
    if (screen.orientation && typeof screen.orientation.angle === 'number') angle = screen.orientation.angle;
    else if (typeof window.orientation === 'number') angle = window.orientation;
    return ((Math.round(angle / 90) * 90) % 360 + 360) % 360;
  }

  // Convert from phone axes to the axes of the screen as the user sees it
  // (x = right, y = up, z = out of the screen).
  function toScreenAxes([x, y, z], angle) {
    switch (angle) {
      case 90: return [-y, x, z];
      case 180: return [-x, -y, z];
      case 270: return [y, -x, z];
      default: return [x, y, z];
    }
  }

  function wrapAngle(rad) {
    while (rad > Math.PI) rad -= 2 * Math.PI;
    while (rad < -Math.PI) rad += 2 * Math.PI;
    return rad;
  }

  // Steering-wheel angle (a) and how much the screen faces the sky (e), measured
  // against a FIXED screen direction. The direction is locked when the phone is
  // centered, so the browser auto-rotating to portrait mid-turn can't change it.
  function anglesFor(up, angle) {
    const [sx, sy, sz] = toScreenAxes(up, angle);
    const len = Math.hypot(sx, sy, sz) || 1;
    return {
      a: Math.atan2(sx, sy),
      e: Math.asin(Math.max(-1, Math.min(1, sz / len))),
    };
  }

  function calibrate(angle) {
    if (!latestUp) return;
    calib = { angle, ...anglesFor(latestUp, angle) };
    applyLayoutLock();
  }

  function onOrientation(ev) {
    if (ev.beta == null || ev.gamma == null) return;
    latestUp = upVectorDevice(ev.beta, ev.gamma);
    if (!calib) calibrate(screenAngle());
    $('tilt-warning').classList.add('hidden');
    sendTilt();
  }

  // Roll: positive = steering right. Pitch: positive = nose up (top edge toward you).
  function currentTilt() {
    if (!latestUp || !calib) return { roll: 0, pitch: 0 };
    const cur = anglesFor(latestUp, calib.angle);
    const roll = -wrapAngle(cur.a - calib.a) * 180 / Math.PI;
    const pitch = -(cur.e - calib.e) * 180 / Math.PI;
    return { roll, pitch };
  }

  // If the page auto-rotates during a run, rotate the controller back so the
  // buttons stay exactly where your thumbs are.
  const LOCKED_MODES = ['flight', 'trial', 'wait'];
  const FLYING_MODES = ['flight', 'trial'];
  function applyLayoutLock() {
    const app = $('app');
    const active = !!calib && LOCKED_MODES.includes(mode);
    document.body.classList.toggle('locked', active);
    let r = active ? ((calib.angle - screenAngle()) % 360 + 540) % 360 - 180 : 0;
    if (r === -180) r = 180;
    layoutAngle = r;
    if (!r) {
      app.style.cssText = '';
      return;
    }
    const W = window.innerWidth;
    const H = window.innerHeight;
    const swap = Math.abs(r) === 90;
    const w = swap ? H : W;
    const h = swap ? W : H;
    app.style.cssText = `position:fixed;width:${w}px;height:${h}px;left:${(W - w) / 2}px;top:${(H - h) / 2}px;`
      + `right:auto;bottom:auto;transform:rotate(${r}deg);`;
  }
  let lastRotate = -1e9; // when the page last auto-rotated (or resized)
  const relayout = () => { lastRotate = performance.now(); applyLayoutLock(); setTimeout(() => { applyLayoutLock(); drawThrottle(); }, 250); };
  window.addEventListener('resize', relayout);
  window.addEventListener('orientationchange', relayout);
  if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', relayout);

  function sendTilt(force) {
    const now = performance.now();
    const { roll, pitch } = currentTilt();
    if (mode === 'flight') updateHorizon(roll, pitch);
    if (!socket || !socket.connected || !FLYING_MODES.includes(mode)) return;
    if (!force && now - lastSend < SEND_INTERVAL_MS) return;
    lastSend = now;
    socket.volatile.emit('input', [Math.round(roll * 10) / 10, Math.round(pitch * 10) / 10, boosting ? 1 : 0, Math.round(throttle * 100) / 100, looking ? 1 : 0]);
  }

  function updateHorizon(roll, pitch) {
    const h = $('horizon');
    const shift = Math.max(-45, Math.min(45, pitch)) * 1.2;
    h.style.transform = `rotate(${-roll}deg) translateY(${shift}%)`;
  }

  // Recenter keeps the screen direction locked at centering (the phone may be
  // mid-turn and auto-rotated right now).
  function recenter() {
    calibrate(calib ? calib.angle : screenAngle());
    sendTilt(true);
  }

  // Keep sending while boost is held, even if the phone is perfectly still.
  setInterval(() => { if (FLYING_MODES.includes(mode)) sendTilt(true); }, 50);

  // ---------------------------------------------------------------------
  // Screens
  // ---------------------------------------------------------------------
  function show(name) {
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === `screen-${name}`));
  }

  function setMode(m) {
    mode = m;
    if (!FLYING_MODES.includes(m)) {
      setBoost(false);
    }
    // Time trial: same flight controls, with Rewind in place of the tilt circle.
    $('screen-flight').classList.toggle('trial', m === 'trial');
    $('screen-flight').classList.toggle('tricks', m === 'flight' && plane.tricks);
    if (m === 'menu' || m === 'center' || m === 'wait') show(m);
    if (FLYING_MODES.includes(m)) show('flight');
    if (m === 'flight') requestAnimationFrame(drawThrottle);
    if (m === 'wait') $('wait-text').textContent = 'Get ready…';
    if (m === 'idle') { show('wait'); $('wait-text').textContent = 'Player 2: Player 1 picks the game on their phone. Get ready to fly!'; }
    applyLayoutLock();
  }

  function setStatus(state, text) {
    const el = $('status');
    el.className = state;
    $('status-text').textContent = text;
  }

  function flash(text) {
    const el = $('flash');
    el.textContent = text;
    el.classList.remove('hidden');
    clearTimeout(flash.t);
    flash.t = setTimeout(() => el.classList.add('hidden'), 700);
  }

  // ---------------------------------------------------------------------
  // Buttons
  // ---------------------------------------------------------------------
  function emitBtn(name) {
    if (socket && socket.connected) socket.emit('btn', name);
  }

  function press(el, handler) {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.classList.add('pressed');
      handler();
    });
    const release = () => el.classList.remove('pressed');
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('pointerleave', release);
  }

  document.querySelectorAll('#screen-menu [data-btn]').forEach((el) => press(el, () => emitBtn(el.dataset.btn)));

  // Volume sliders: drag anywhere on the track, no steps; the big screen saves the values.
  const volumes = { music: 0.6, sfx: 0.6 };
  let lastVolSend = 0; let volTimer = null;
  function drawVolumes() {
    document.querySelectorAll('.vol-track').forEach((t) => {
      const v = volumes[t.dataset.vol];
      t.querySelector('.vol-fill').style.width = `${v * 100}%`;
      t.querySelector('.vol-knob').style.left = `${v * 100}%`;
    });
  }
  function sendVolumes() {
    clearTimeout(volTimer);
    const wait = 50 - (performance.now() - lastVolSend);
    if (wait > 0) { volTimer = setTimeout(sendVolumes, wait); return; }
    lastVolSend = performance.now();
    if (socket && socket.connected) socket.emit('volume', { ...volumes });
  }
  document.querySelectorAll('.vol-track').forEach((t) => {
    const read = (e) => {
      const r = t.getBoundingClientRect();
      volumes[t.dataset.vol] = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      drawVolumes(); sendVolumes();
    };
    t.addEventListener('pointerdown', (e) => { e.preventDefault(); t.setPointerCapture(e.pointerId); t.classList.add('dragging'); read(e); });
    t.addEventListener('pointermove', (e) => { if (t.classList.contains('dragging')) { e.preventDefault(); read(e); } });
    const end = () => t.classList.remove('dragging');
    t.addEventListener('pointerup', end); t.addEventListener('pointercancel', end);
  });
  drawVolumes();

  press($('center-ok'), () => {
    calibrate(screenAngle());
    emitBtn('ok');
  });

  press($('rewind-btn'), () => emitBtn('rewind'));

  press($('recenter-btn'), () => {
    recenter();
    flash('Recentered');
  });

  // Throttle slider: only a drag that starts on it moves it; light notches at the
  // four marked speeds (a short buzz when you cross one).
  const NOTCHES = [0, 1 / 3, 2 / 3, 1];
  let plane = { cruise: 50, top: 1.9, tricks: false }; // cruise in mph
  function drawThrottle() {
    const track = $('throttle-track');
    const knobH = $('throttle-knob').offsetHeight || 36;
    const room = Math.max(0, track.clientHeight - knobH);
    $('throttle-knob').style.bottom = `${throttle * room}px`;
    $('throttle-fill').style.height = `${throttle * room + knobH / 2}px`;
    $('throttle-value').textContent = `${Math.round(plane.cruise * (1 + (plane.top - 1) * throttle))} mph`; // the plane's cruise range (sent by the screen)
  }
  function setThrottle(v) {
    let t = Math.min(1, Math.max(0, v));
    for (const n of NOTCHES) if (Math.abs(t - n) < 0.035) t = n; // notches catch
    throttle = t;
    drawThrottle();
    try { localStorage.setItem(THROTTLE_KEY, String(throttle)); } catch (_) { /* storage blocked */ }
  }
  (function throttleDrag() {
    const el = $('throttle');
    const track = $('throttle-track');
    let active = null;
    const read = (e) => {
      // Pointer position along the track, undoing the page's rotation.
      const rect = track.getBoundingClientRect();
      const cx = rect.left + rect.width / 2; const cy = rect.top + rect.height / 2;
      const a = (-layoutAngle * Math.PI) / 180;
      const dx = e.clientX - cx; const dy = e.clientY - cy;
      const ly = dx * Math.sin(a) + dy * Math.cos(a);
      const len = track.clientHeight - ($('throttle-knob').offsetHeight || 36);
      setThrottle(0.5 - ly / Math.max(1, len));
    };
    el.addEventListener('pointerdown', (e) => {
      active = e.pointerId; el.classList.add('dragging');
      try { el.setPointerCapture(e.pointerId); } catch (_) { /* fine */ }
      read(e); e.preventDefault();
    });
    el.addEventListener('pointermove', (e) => { if (e.pointerId === active) read(e); });
    const end = (e) => { if (e.pointerId === active) { active = null; el.classList.remove('dragging'); } };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
  })();

  press($('land-btn'), () => emitBtn('land'));

  // LOOK BACK: hold to see behind you (the screen turns the camera round while it's held)
  (function lookBack() {
    const btn = $('look-btn');
    const set = (on) => { if (looking === on) return; looking = on; btn.classList.toggle('pressed', on); sendTilt(true); };
    btn.addEventListener('pointerdown', (e) => { e.preventDefault(); try { btn.setPointerCapture(e.pointerId); } catch (_) { /* synthetic */ } set(true); });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) btn.addEventListener(ev, () => set(false));
  })();

  // Trick pad (Stealth, Free Flight): swipe up = loop, left / right = barrel roll. The screen flies it.
  (function trickPad() {
    const pad = $('trick-pad');
    let start = null;
    const SWIPE = 28; // px
    pad.addEventListener('pointerdown', (e) => { e.preventDefault(); start = { x: e.clientX, y: e.clientY, id: e.pointerId }; try { pad.setPointerCapture(e.pointerId); } catch (_) { /* synthetic pointer */ } });
    const finish = (e) => {
      if (!start || e.pointerId !== start.id) return;
      let dx = e.clientX - start.x; let dy = e.clientY - start.y;
      start = null;
      // the layout may be rotated to keep the controls the right way up
      const a = -layoutAngle * Math.PI / 180;
      [dx, dy] = [dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a)];
      if (Math.hypot(dx, dy) < SWIPE) return;
      let name = null;
      if (Math.abs(dx) > Math.abs(dy)) name = dx < 0 ? 'trick-left' : 'trick-right';
      else if (dy < 0) name = 'trick-loop';
      if (!name) return;
      emitBtn(name);
      pad.classList.add('fired');
      setTimeout(() => pad.classList.remove('fired'), 250);
    };
    pad.addEventListener('pointerup', finish);
    pad.addEventListener('pointercancel', () => { start = null; });
  })();

  function setBoost(on) {
    if (!on && boostHeldThroughRotate) { boostHeldThroughRotate = false; clearTimeout(boostSafety); }
    if (boosting === on) return;
    boosting = on;
    $('boost-btn').classList.toggle('pressed', on);
    sendTilt(true);
  }
  const boostBtn = $('boost-btn');
  boostBtn.addEventListener('pointerdown', (e) => { e.preventDefault();
    try { boostBtn.setPointerCapture(e.pointerId); } catch (_) { /* synthetic events */ }
    setBoost(true);
  });
  boostBtn.addEventListener('pointerup', () => { boostHeldThroughRotate = false; setBoost(false); });
  // Turning hard can make the phone auto-rotate, and the browser then cancels
  // the touch on Boost even though the thumb never moved. A cancel that comes
  // with a rotation keeps the boost on until the thumb really lifts.
  let boostHeldThroughRotate = false;
  let boostSafety = null;
  const releaseHeld = () => {
    if (!boostHeldThroughRotate) return;
    boostHeldThroughRotate = false;
    clearTimeout(boostSafety);
    setBoost(false);
  };
  const onBoostLost = () => {
    if (!boosting || boostHeldThroughRotate) return;
    const near = () => Math.abs(performance.now() - lastRotate) < 1000;
    if (near()) { holdThroughRotate(); return; }
    // The cancel can arrive just before the rotation event: wait a moment.
    setTimeout(() => { if (near()) holdThroughRotate(); else setBoost(false); }, 400);
  };
  function holdThroughRotate() {
    boostHeldThroughRotate = true;
    clearTimeout(boostSafety);
    boostSafety = setTimeout(releaseHeld, BOOST_HOLD_MAX_MS); // a full meter lasts 8 s
  }
  const BOOST_HOLD_MAX_MS = 8000;
  boostBtn.addEventListener('pointercancel', onBoostLost);
  boostBtn.addEventListener('lostpointercapture', onBoostLost);
  // The thumb lifting (any touch ending) ends a held-through-rotation boost.
  document.addEventListener('touchend', releaseHeld, true);
  document.addEventListener('pointerup', (e) => { if (e.target !== boostBtn) releaseHeld(); }, true);

  // Escape ends the run straight away.
  press($('escape-btn'), () => emitBtn('endrun'));

  // Stop the page from scrolling / zooming on stray touches.
  document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---------------------------------------------------------------------
  // Start: permissions, fullscreen, wake lock, connect
  // ---------------------------------------------------------------------
  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
    } catch (_) { /* not critical */ }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && socket) requestWakeLock();
  });

  async function start() {
    $('start-error').textContent = '';

    // iPhone (and some Chrome versions): motion data needs an explicit permission tap.
    let permission = 'granted';
    if (typeof DeviceOrientationEvent !== 'undefined'
        && typeof DeviceOrientationEvent.requestPermission === 'function') {
      try {
        permission = await DeviceOrientationEvent.requestPermission();
      } catch (_) {
        permission = 'error';
      }
    }

    window.addEventListener('deviceorientation', onOrientation);

    // Only complain if tilt data really does not arrive.
    setTimeout(() => {
      if (latestUp) return;
      let msg = 'No tilt data from this phone yet. ';
      if (!window.isSecureContext) msg += 'Open this page with https:// (scan the QR code on the big screen).';
      else if (permission !== 'granted') msg += 'Motion access was not allowed: close the browser fully, reopen this page, tap Start and choose Allow.';
      else msg += 'Check that motion sensors are allowed for this site in your browser settings.';
      const warn = $('tilt-warning');
      warn.textContent = msg;
      warn.classList.remove('hidden');
    }, 2500);

    // Android: go fullscreen and lock to landscape where allowed.
    try {
      if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      }
      if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape');
    } catch (_) { /* iPhone and some browsers do not allow this */ }

    requestWakeLock();
    connect();
    show('wait');
    $('wait-text').textContent = 'Connecting…';
  }
  $('start-btn').addEventListener('click', start);

  function connect() {
    if (socket) return;
    setStatus('connecting', 'Connecting…');
    // The room comes from the big screen's QR code; the phone id lets this phone back in after a drop
    // while any other phone is kept out (one player per big screen).
    const room = new URLSearchParams(location.search).get('room') || '';
    const seat = new URLSearchParams(location.search).get('seat') === '2' ? '2' : '1'; // split screen: player 2's QR code
    let pid = '';
    try { pid = localStorage.getItem('tiltflight.pid') || ''; } catch (_) { /* storage blocked */ }
    if (!pid) {
      pid = Math.random().toString(36).slice(2) + Date.now().toString(36);
      try { localStorage.setItem('tiltflight.pid', pid); } catch (_) { /* storage blocked */ }
    }
    if (!room) {
      setStatus('', 'Not connected');
      show('wait');
      $('wait-text').textContent = 'Scan the QR code on the big screen to play.';
      return;
    }
    socket = io({ query: { role: 'controller', room, pid, seat }, transports: ['websocket'] });
    let blocked = false;
    const retry = (ms) => setTimeout(() => { if (!socket.connected) socket.connect(); }, ms);
    socket.on('busy', (b) => { // someone else has this seat: keep checking in case they leave
      blocked = true;
      setStatus('', 'Screen in use');
      show('wait');
      $('wait-text').textContent = b && b.same ? 'This phone is already the other player on this screen. Player 2 needs their own phone.'
        : seat === '2' ? 'Someone is already Player 2 on this screen.'
        : 'Someone is already flying on this screen. Only one phone can play per screen.';
      retry(5000);
    });
    socket.on('no-room', () => { // the screen isn't there (closed, or the server just restarted)
      blocked = true;
      setStatus('connecting', 'Waiting for the big screen…');
      show('wait');
      $('wait-text').textContent = 'Waiting for the big screen… If it was closed, scan its QR code again.';
      retry(3000);
    });

    socket.on('connect', () => setStatus('connected', 'Connected'));
    socket.on('joined', () => { // in: wait for the big screen to say what to show
      if (blocked) { blocked = false; setStatus('connected', 'Connected'); $('wait-text').textContent = 'Connecting…'; }
    });
    socket.on('disconnect', () => {
      if (blocked) return; // the busy / no-room message stays up
      setStatus('connecting', 'Reconnecting…');
      setMode(null);
      show('wait');
      $('wait-text').textContent = 'Reconnecting…';
    });
    socket.on('mode', setMode);
    socket.on('plane', (p) => {
      if (!p) return;
      plane = { cruise: +p.cruise || 50, top: +p.top || 1.9, tricks: !!p.tricks };
      $('screen-flight').classList.toggle('tricks', mode === 'flight' && plane.tricks);
      drawThrottle();
    });
    socket.on('volume', (v) => {
      if (!v || document.querySelector('.vol-track.dragging')) return;
      volumes.music = Math.min(1, Math.max(0, +v.music || 0)); volumes.sfx = Math.min(1, Math.max(0, +v.sfx || 0));
      drawVolumes();
    });
    socket.on('replaced', () => {
      socket.io.opts.reconnection = false;
      setStatus('', 'Opened in another tab');
      show('wait');
      $('wait-text').textContent = 'The controller is open in another tab or window.';
    });
  }
})();
