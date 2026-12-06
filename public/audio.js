// Tilt Flight sound (big screen only). Web Audio: recorded loops from public/audio/
// (engine, jet, boost roar, crash, city, music) plus small sounds made here (rings,
// beeps, menu clicks, fanfare, rewind, wind). Browsers stay silent until a click on the
// page, so the game starts with a "Press to start" button that calls unlock().
const FILES = ['prop', 'jet', 'roar', 'crash', 'city', 'music'];
const raw = Object.fromEntries(FILES.map((n) => [n, fetch(`/audio/${n}.ogg`).then((r) => r.arrayBuffer()).catch(() => null)]));

export function createAudio() {
  let ctx = null;
  const buf = {};
  let master; let musicBus; let sfxBus; let musicFade; let flightBus;
  let vol = { music: 0.6, sfx: 0.6 };
  let musicWanted = false;
  const loops = {};
  const rivals = [];
  let noise = null;
  let ready = false; // every loop is set up (the files decode one by one)

  const curve = (v) => v * v; // sliders feel even to the ear
  const now = () => ctx.currentTime;
  const ramp = (param, v, t = 0.15) => { param.cancelScheduledValues(now()); param.setTargetAtTime(v, now(), t / 3); };

  function loop(name, bus, gain = 0) {
    const src = ctx.createBufferSource(); src.buffer = buf[name]; src.loop = true;
    const g = ctx.createGain(); g.gain.value = gain;
    src.connect(g).connect(bus); src.start(0, Math.random() * buf[name].duration);
    return { src, g };
  }

  async function unlock() {
    if (ctx) { ctx.resume(); return; }
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.connect(ctx.destination);
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -10; comp.ratio.value = 4;
    comp.connect(master);
    musicBus = ctx.createGain(); musicBus.connect(comp);
    musicFade = ctx.createGain(); musicFade.gain.value = 0; musicFade.connect(musicBus);
    sfxBus = ctx.createGain(); sfxBus.connect(comp);
    flightBus = ctx.createGain(); flightBus.gain.value = 0; flightBus.connect(sfxBus);
    setVolumes(vol);
    await Promise.all(FILES.map(async (n) => {
      const a = await raw[n];
      if (a) try { buf[n] = await ctx.decodeAudioData(a.slice(0)); } catch (_) { /* skip a broken file */ }
    }));
    // white noise for the wind and the rewind
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    if (buf.music) { const s = ctx.createBufferSource(); s.buffer = buf.music; s.loop = true; s.connect(musicFade); s.start(); }
    if (buf.prop) loops.prop = loop('prop', flightBus);
    if (buf.jet) loops.jet = loop('jet', flightBus);
    if (buf.roar) loops.roar = loop('roar', flightBus);
    if (buf.city) loops.city = loop('city', sfxBus);
    const w = ctx.createBufferSource(); w.buffer = noise; w.loop = true;
    const wf = ctx.createBiquadFilter(); wf.type = 'bandpass'; wf.Q.value = 0.7; wf.frequency.value = 500;
    const wg = ctx.createGain(); wg.gain.value = 0;
    w.connect(wf).connect(wg).connect(flightBus); w.start();
    loops.wind = { src: w, f: wf, g: wg };
    ready = true;
    music(musicWanted);
  }

  function setVolumes(v) {
    vol = { music: Math.min(1, Math.max(0, +v.music)), sfx: Math.min(1, Math.max(0, +v.sfx)) };
    if (!ctx) return;
    ramp(musicBus.gain, curve(vol.music) * 0.7, 0.08);
    ramp(sfxBus.gain, curve(vol.sfx), 0.08);
  }

  function music(on) {
    musicWanted = on;
    if (ctx) ramp(musicFade.gain, on ? 1 : 0, on ? 2.5 : 1.2);
  }

  // Everything quiet while paused (the phone disconnected).
  function pause(on) { if (ctx) (on ? ctx.suspend() : ctx.resume()); }

  // Called every frame. f: { flying, speed, cruise, boosting, agl, listener: camera position, forward: its direction, rivals: [{ pos, speed, on }] }
  let boostLevel = 0;
  function update(f, dt) {
    if (!ready || !loops.prop) return;
    ramp(flightBus.gain, f.flying ? 1 : 0, f.flying ? 0.4 : 0.6);
    const sp = Math.max(0, f.speed) / (f.cruise || 50); // 1 at cruise, ~1.9 at full boost
    boostLevel += ((f.boosting ? 1 : 0) - boostLevel) * Math.min(1, dt / (f.boosting ? 0.15 : 0.5));
    loops.prop.src.playbackRate.setTargetAtTime(0.72 + 0.32 * Math.min(2, sp), now(), 0.08);
    ramp(loops.prop.g.gain, 0.55 - 0.15 * boostLevel, 0.1);
    if (loops.jet) { loops.jet.src.playbackRate.setTargetAtTime(0.85 + 0.15 * sp, now(), 0.1); ramp(loops.jet.g.gain, 0.5 * boostLevel, 0.05); }
    if (loops.roar) ramp(loops.roar.g.gain, 0.42 * boostLevel, 0.05);
    const w = Math.min(1.4, sp) / 1.4;
    loops.wind.f.frequency.setTargetAtTime(350 + 1500 * w, now(), 0.2);
    ramp(loops.wind.g.gain, 0.05 + 0.22 * w * w, 0.2);
    // the city under you when you fly low (rooftops are about 45 m up)
    if (loops.city) ramp(loops.city.g.gain, f.flying ? 0.32 * Math.min(1, Math.max(0, (150 - f.agl) / 100)) : 0, 0.8);
    // the listener is the camera
    const L = ctx.listener; const c = f.listener; const fw = f.forward;
    if (c && fw) {
      if (L.positionX) {
        L.positionX.value = c.x; L.positionY.value = c.y; L.positionZ.value = c.z;
        L.forwardX.value = fw.x; L.forwardY.value = fw.y; L.forwardZ.value = fw.z;
        L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0;
      } else { L.setPosition(c.x, c.y, c.z); L.setOrientation(fw.x, fw.y, fw.z, 0, 1, 0); }
    }
    // rival engines, placed in 3D
    const rs = f.rivals || [];
    while (rivals.length < rs.length) {
      const src = ctx.createBufferSource(); src.buffer = buf.prop; src.loop = true; src.playbackRate.value = 0.95 + 0.1 * rivals.length;
      const g = ctx.createGain(); g.gain.value = 0;
      const p = ctx.createPanner(); p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = 25; p.rolloffFactor = 1.3; p.maxDistance = 3000;
      src.connect(g).connect(p).connect(sfxBus); src.start(0, Math.random() * buf.prop.duration);
      rivals.push({ src, g, p });
    }
    rivals.forEach((r, i) => {
      const o = rs[i];
      ramp(r.g.gain, o && o.on && f.flying ? 0.5 : 0, 0.3);
      if (!o) return;
      if (r.p.positionX) { r.p.positionX.value = o.pos.x; r.p.positionY.value = o.pos.y; r.p.positionZ.value = o.pos.z; } else r.p.setPosition(o.pos.x, o.pos.y, o.pos.z);
      r.src.playbackRate.setTargetAtTime((0.72 + 0.32 * Math.min(2, o.speed / (f.cruise || 50))) * (1 + 0.03 * i), now(), 0.1);
    });
  }

  // --- small sounds ----------------------------------------------------------------
  function tone(freq, t0, dur, { type = 'sine', gain = 0.3, attack = 0.005, release = dur, to = null, bus = sfxBus } = {}) {
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t0 + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + release);
    o.connect(g).connect(bus); o.start(t0); o.stop(t0 + release + 0.05);
  }
  const ok = () => ctx && ctx.state === 'running';

  // a clear bell "ding" for each ring
  function ring() {
    if (!ok()) return; const t = now();
    tone(1318, t, 0.9, { gain: 0.22, release: 0.9 });
    tone(2637, t, 0.5, { gain: 0.08, release: 0.5 });
    tone(3951, t, 0.25, { gain: 0.04, release: 0.25 });
  }
  function beep(go) {
    if (!ok()) return; const t = now();
    if (go) { tone(988, t, 0.6, { type: 'triangle', gain: 0.28, release: 0.6 }); tone(1976, t, 0.4, { gain: 0.06, release: 0.4 }); } else tone(659, t, 0.22, { type: 'triangle', gain: 0.25, release: 0.22 });
  }
  function ui(kind) {
    if (!ok()) return; const t = now();
    if (kind === 'select') { tone(880, t, 0.08, { type: 'triangle', gain: 0.16, release: 0.1 }); tone(1320, t + 0.06, 0.12, { type: 'triangle', gain: 0.14, release: 0.14 }); } else tone(1500, t, 0.03, { type: 'sine', gain: 0.1, release: 0.04 });
  }
  // gold gate: a short brass-like fanfare
  function finish() {
    if (!ok()) return; const t = now();
    [[523, 0], [659, 0.12], [784, 0.24], [1047, 0.38]].forEach(([f, d], i) => {
      const len = i === 3 ? 1.1 : 0.2;
      tone(f, t + d, len, { type: 'sawtooth', gain: 0.07, attack: 0.02, release: len });
      tone(f, t + d, len, { type: 'triangle', gain: 0.14, attack: 0.01, release: len });
    });
  }
  function newRecord() {
    if (!ok()) return; const t = now() + 1.4;
    [1047, 1319, 1568, 2093, 2637].forEach((f, i) => tone(f, t + i * 0.07, 0.5, { gain: 0.1, release: 0.5 }));
  }
  function crash() {
    if (!ok() || !buf.crash) return;
    const s = ctx.createBufferSource(); s.buffer = buf.crash; const g = ctx.createGain(); g.gain.value = 0.9;
    s.connect(g).connect(sfxBus); s.start();
  }
  // Fatso bouncing off something: a low rubbery bonk
  function thud() {
    if (!ok()) return; const t = now();
    tone(150, t, 0.35, { gain: 0.42, release: 0.35, to: 55 });
    tone(320, t, 0.12, { type: 'triangle', gain: 0.12, release: 0.12, to: 120 });
    const n = ctx.createBufferSource(); n.buffer = noise; const nf = ctx.createBiquadFilter(); nf.type = 'lowpass'; nf.frequency.value = 700;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.3, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    n.connect(nf).connect(g).connect(sfxBus); n.start(t); n.stop(t + 0.2);
  }
  // tape rewinding: a fast warbling whirr that slows down
  function rewind() {
    if (!ok()) return; const t = now(); const len = 0.9;
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(900, t); o.frequency.exponentialRampToValueAtTime(140, t + len);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 22; const lg = ctx.createGain(); lg.gain.value = 60; lfo.connect(lg).connect(o.frequency);
    const n = ctx.createBufferSource(); n.buffer = noise; const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.setValueAtTime(3000, t); nf.frequency.exponentialRampToValueAtTime(600, t + len);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2400;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.12, t + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(f).connect(g); n.connect(nf).connect(g); g.connect(sfxBus);
    o.start(t); lfo.start(t); n.start(t); o.stop(t + len + 0.05); lfo.stop(t + len + 0.05); n.stop(t + len + 0.05);
  }

  return { unlock, setVolumes, get volumes() { return { ...vol }; }, get running() { return ok(); }, get loaded() { return Object.keys(buf); }, music, pause, update, ring, beep, ui, finish, newRecord, crash, thud, rewind };
}
