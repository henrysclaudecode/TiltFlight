// Tilt Flight phone controller.
// Reads the phone's tilt, turns it into roll/pitch relative to the "centered"
// grip, and sends it to the big screen. Also shows the menu / flight buttons.
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const SEND_INTERVAL_MS = 16; // ~60 packets per second
  const CONFIRM_TIMEOUT_MS = 3000;

  let socket = null;
  let mode = null;            // 'menu' | 'center' | 'wait' | 'flight' | 'trial'
  let latestUp = null;        // latest "up" direction in the phone's own axes
  let calib = null;           // { angle, a, e }: the "level" grip and the screen direction locked with it
  let boosting = false;
  let lastSend = 0;
  let wakeLock = null;
  let confirmTimer = null;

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
  const relayout = () => { lastRotate = performance.now(); applyLayoutLock(); setTimeout(applyLayoutLock, 250); };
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
    socket.volatile.emit('input', [Math.round(roll * 10) / 10, Math.round(pitch * 10) / 10, boosting ? 1 : 0]);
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
      hideConfirm();
    }
    // Time trial: same flight controls, with Rewind in place of the tilt circle.
    $('screen-flight').classList.toggle('trial', m === 'trial');
    if (m === 'menu' || m === 'center' || m === 'wait') show(m);
    if (FLYING_MODES.includes(m)) show('flight');
    if (m === 'wait') $('wait-text').textContent = 'Get ready…';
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

  press($('center-ok'), () => {
    calibrate(screenAngle());
    emitBtn('ok');
  });

  press($('rewind-btn'), () => {
    hideConfirm();
    emitBtn('rewind');
  });

  press($('recenter-btn'), () => {
    recenter();
    flash('Recentered');
  });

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

  // Escape -> "End run?" with Cancel / Confirm, auto-dismissed after 3 s.
  function showConfirm() {
    const box = $('confirm');
    box.classList.remove('hidden');
    const bar = $('confirm-bar');
    bar.style.transition = 'none';
    bar.style.transform = 'scaleX(1)';
    void bar.offsetWidth;
    bar.style.transition = `transform ${CONFIRM_TIMEOUT_MS}ms linear`;
    bar.style.transform = 'scaleX(0)';
    clearTimeout(confirmTimer);
    confirmTimer = setTimeout(hideConfirm, CONFIRM_TIMEOUT_MS);
  }
  function hideConfirm() {
    clearTimeout(confirmTimer);
    $('confirm').classList.add('hidden');
  }
  press($('escape-btn'), () => {
    if ($('confirm').classList.contains('hidden')) showConfirm();
    else hideConfirm();
  });
  press($('cancel-btn'), hideConfirm);
  press($('confirm-btn'), () => {
    hideConfirm();
    emitBtn('endrun');
  });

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
    socket = io({ query: { role: 'controller' }, transports: ['websocket'] });

    socket.on('connect', () => setStatus('connected', 'Connected'));
    socket.on('disconnect', () => {
      setStatus('connecting', 'Reconnecting…');
      setMode(null);
      show('wait');
      $('wait-text').textContent = 'Reconnecting…';
    });
    socket.on('mode', setMode);
    socket.on('vibrate', (pattern) => {
      if (navigator.vibrate) navigator.vibrate(pattern || [180, 60, 180]);
    });
    socket.on('replaced', () => {
      socket.io.opts.reconnection = false;
      setStatus('', 'Another phone took over');
      show('wait');
      $('wait-text').textContent = 'Another phone is now the controller.';
    });
  }
})();
