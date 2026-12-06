// TERRA GRANUMA — opening cinematic web player.
// The film is drawn in real time on a 2D canvas from WebP stills (scenes.js), clocked by one AAC audio track.
// Every frame is a pure function of time, so pause/seek/skip are exact and nothing heavy is downloaded.
import { W, H, loadImage } from './engine.js';
import { SCENES } from './scenes.js';

const DURATION = 120;
const $ = (id) => document.getElementById(id);
const app = $('app'), canvas = $('film'), ctx = canvas.getContext('2d', { alpha: false });
const buf = document.createElement('canvas'), bctx = buf.getContext('2d', { alpha: false });

// ---------------------------------------------------------------- motion clips (OpenArt / Kling 3.0, Dec 2026)
// Each still panel may have a silent MP4 of the same shot. The still stays the loading/fallback frame; once the clip
// can play, every plain drawImage of that still draws the current video frame instead, kept in sync with the film clock.
const CLIPS = ['A01', 'A03', 'B01', 'B02', 'B03', 'C01', 'C02', 'C03', 'D01', 'D02', 'D03', 'E04_portrait', 'F01',
  'F03_determined', 'G01', 'G02_yard', 'G03_gaia_welcome'];
const VIDEO_VER = 2;               // bump when a clip file is replaced (clips are cached for 7 days)
const videos = new Map();          // still url -> HTMLVideoElement
const NO_VIDEO = new URLSearchParams(location.search).has('stills');
if (!NO_VIDEO) for (const k of CLIPS) {
  const v = document.createElement('video');
  v.muted = true; v.defaultMuted = true; v.playsInline = true; v.preload = 'none';
  v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', '');
  v.dataset.src = `video/${k.split('_')[0]}.mp4?v=${VIDEO_VER}`;
  videos.set(`img/${k}.webp`, v);
}
let curScene = null;               // scene being rendered (for clip timing)
const used = new Map();            // video -> { want, rate } for the frame being drawn
for (const c of [ctx, bctx]) {
  const orig = c.drawImage;
  c.drawImage = function (src, ...rest) {
    const v = src && src.vid;
    if (v && v.ok !== false && rest.length <= 4 && v.readyState >= 2 && !state.reduced && curScene) {
      const rate = Math.min(1, (v.duration || curScene.s.total) / curScene.s.total);
      used.set(v, { want: Math.min(curScene.local * rate, Math.max(0, (v.duration || 0) - 0.08)), rate });
      if (v.ok === true) return orig.call(this, v, ...rest);
      // not verified yet (tablets/phones give a black frame until the clip actually plays): keep it playing in sync
      // behind the still and re-probe a few times a second until a real frame comes through
      const now = performance.now();
      if (!v.paused && v.currentTime > 0.1 && now - (v.lastProbe || 0) > 250) { v.lastProbe = now; checkFrame(v); }
      if (v.ok === true) return orig.call(this, v, ...rest);
    }
    return orig.call(this, src, ...rest);
  };
}
function syncVideos() {
  for (const v of videos.values()) {
    const u = used.get(v);
    if (!u) { if (!v.paused) v.pause(); continue; }
    if (state.playing) {
      if (v.playbackRate !== u.rate) v.playbackRate = u.rate;
      if (Math.abs(v.currentTime - u.want) > 0.3) v.currentTime = u.want;
      if (v.paused) v.play().catch(() => {});
    } else {
      if (!v.paused) v.pause();
      if (Math.abs(v.currentTime - u.want) > 0.05) v.currentTime = u.want;
    }
  }
  used.clear();
}
// Some engines decode the clip but hand the canvas a black frame (seen in WebKit on Windows). Probe one frame on a
// tiny canvas; a clip only replaces its still once a real (non-black) frame came through.
const probe = document.createElement('canvas'); probe.width = 32; probe.height = 18;
const pctx = probe.getContext('2d', { willReadFrequently: true });
function checkFrame(v) {
  if (v.ok === true || v.readyState < 2) return;
  try {
    pctx.clearRect(0, 0, 32, 18);
    pctx.drawImage(v, 0, 0, 32, 18);
    const d = pctx.getImageData(0, 0, 32, 18).data;
    let max = 0;
    for (let i = 0; i < d.length; i += 4) max = Math.max(max, d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11);
    if (max > 30) v.ok = true;
    else if ((v.probes = (v.probes || 0) + 1) > 40) v.ok = false;   // ~10 s of black while playing: keep the still
  } catch { v.ok = false; }
}
function pauseVideos() { for (const v of videos.values()) if (!v.paused) v.pause(); }
let videoStreaming = false;
async function streamVideos() {    // one clip at a time, in timeline order, after the stills
  if (videoStreaming || NO_VIDEO) return;
  videoStreaming = true;
  const order = [...new Set(SCENES.flatMap((s) => s.urls.map(([, u]) => u)))].filter((u) => videos.has(u));
  for (const u of order) {
    const v = videos.get(u);
    await new Promise((done) => {
      const t = setTimeout(done, 12000);
      const ok = () => { clearTimeout(t); done(); };
      v.addEventListener('canplaythrough', ok, { once: true });
      v.addEventListener('loadeddata', () => checkFrame(v), { once: true });
      v.addEventListener('timeupdate', function tu() { if (v.currentTime > 0.1) { checkFrame(v); v.removeEventListener('timeupdate', tu); } });
      v.addEventListener('error', ok, { once: true });
      v.preload = 'auto'; v.src = v.dataset.src; v.load();
      // iOS Safari only buffers after play(): a muted inline play/pause kicks the download without showing anything
      if (!state.playing || !used.has(v)) v.play().then(() => { if (!used.has(v)) v.pause(); }).catch(() => {});
    });
  }
}
// Opus (~700 KB) where supported, AAC fallback (Safari lama)
const OPUS = new Audio().canPlayType('audio/ogg; codecs=opus') !== '';
const audio = new Audio();
audio.preload = 'auto';
audio.src = OPUS ? 'audio/opening.ogg' : 'audio/opening.m4a';
const acceptAudio = new Audio();
acceptAudio.preload = 'none';
acceptAudio.src = OPUS ? 'audio/accept.ogg' : 'audio/accept.m4a';

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};
const reducedPref = window.matchMedia('(prefers-reduced-motion: reduce)');
const state = {
  started: false, playing: false, ended: false, buffering: false,
  reduced: store.get('tn_motion') ? store.get('tn_motion') === 'reduced' : reducedPref.matches,
  cc: store.get('tn_cc2') || 'both',        // 'both' (Indonesian + English) | 'id' | 'en' | 'off'
  clockStart: 0, clockOffset: 0, audioOk: true,
  quality: 1, slow: 0, fast: 0, lastFrame: 0,
};

// ---------------------------------------------------------------- assets (loaded in timeline order)
const images = new Map();          // url -> HTMLImageElement
const pending = new Map();         // url -> Promise
SCENES.forEach((s) => { s.loaded = {}; s.urls = Object.entries(s.assets || {}); });
function want(url) {
  if (images.has(url)) return Promise.resolve(images.get(url));
  if (!pending.has(url)) {
    pending.set(url, loadImage(url).then((img) => { if (videos.has(url)) img.vid = videos.get(url); images.set(url, img); return img; })
      .catch(() => new Promise((r) => setTimeout(r, 1500)).then(() => { pending.delete(url); return want(url); })));
  }
  return pending.get(url);
}
function sceneReady(s) {
  for (const [k, url] of s.urls) {
    const img = images.get(url);
    if (!img) return false;
    s.loaded[k] = img;
  }
  return true;
}
// Anggaran opening: fetch pertama hanya panel 24 detik awal; sisanya di-stream satu per satu
// mengikuti urutan film setelah penonton menekan mulai (pemutar menahan jam bila panel belum siap).
const urlsOf = (list) => [...new Set(list.flatMap((s) => s.urls.map(([, u]) => u)))];
const firstUrls = urlsOf(SCENES.filter((s) => s.start < 24));
const restUrls = urlsOf(SCENES).filter((u) => !firstUrls.includes(u));
let loadedCount = 0;
async function preload() {
  const queue = firstUrls.slice();
  const worker = async () => {
    while (queue.length) {
      await want(queue.shift());
      loadedCount++;
      $('load-fill').style.width = `${Math.round((loadedCount / firstUrls.length) * 100)}%`;
      updateStartButton();
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  streamVideos();   // start fetching the first motion clips while the viewer reads the start screen
}
let streaming = false;
async function streamRest() {
  if (streaming) return;
  streaming = true;
  for (const u of restUrls) await want(u);   // one panel at a time, in timeline order
}
let audioReady = false;
audio.addEventListener('canplay', () => { audioReady = true; updateStartButton(); }, { once: true });
audio.addEventListener('error', () => { state.audioOk = false; audioReady = true; updateStartButton(); });
function firstScenesReady() { return SCENES.filter((s) => s.start < 24).every(sceneReady); }
function updateStartButton() {
  const btn = $('btn-start');
  if (firstScenesReady() && audioReady) {
    btn.disabled = false;
    btn.querySelector('.btn-label').textContent = 'Mulai cinematic';
    if (AUTOSTART) tryAutostart();
  }
}
// ?autostart=1 (after sign-up on the landing page): no start button, play as soon as the first shots are ready.
// If the browser blocks audio autoplay (mostly Safari/iOS), fall back to a single play button.
const AUTOSTART = new URLSearchParams(location.search).has('autostart');
let autoTried = false;
if (AUTOSTART) app.classList.add('autostart');
async function tryAutostart() {
  if (autoTried || state.started) return;
  autoTried = true;
  try {
    await audio.play();
    audio.pause();
    start();
  } catch {
    app.classList.remove('autostart');
    $('btn-start').querySelector('.btn-label').textContent = 'Putar cinematic';
  }
}

// ---------------------------------------------------------------- clock
function now() {
  if (state.audioOk && !audio.paused && audio.readyState >= 2) return audio.currentTime;
  if (state.audioOk && audio.paused) return audio.currentTime;
  return state.playing ? state.clockOffset + (performance.now() - state.clockStart) / 1000 : state.clockOffset;
}
function seek(t) {
  t = Math.max(0, Math.min(DURATION, t));
  if (state.audioOk) audio.currentTime = t;
  state.clockOffset = t; state.clockStart = performance.now();
  if (state.ended && t < DURATION) { state.ended = false; app.classList.remove('is-ended'); $('ending').hidden = true; }
  draw(t);
}
async function play() {
  if (state.ended) return;
  state.playing = true;
  streamRest();
  streamVideos();
  app.classList.remove('paused');
  state.clockStart = performance.now();
  if (state.audioOk) {
    try { await audio.play(); } catch { state.audioOk = false; state.clockOffset = audio.currentTime || state.clockOffset; }
  }
  loop();
}
function pause() {
  if (!state.playing) return;
  state.clockOffset = now();
  state.playing = false;
  app.classList.add('paused');
  audio.pause();
  pauseVideos();
}

// ---------------------------------------------------------------- rendering
function resize() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const base = Math.min(1, Math.max(0.35, (rect.width * dpr) / W));
  const s = Math.max(0.3, base * state.quality);
  const w = Math.round(W * s), h = Math.round(H * s);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w; canvas.height = h; buf.width = w; buf.height = h;
  }
  state.scale = s;
  if (!state.playing) draw(now());
}
function sceneIndexAt(t) {
  let i = 0;
  for (let k = 0; k < SCENES.length; k++) if (SCENES[k].start <= t) i = k;
  return i;
}
function renderScene(c, s, t) {
  c.setTransform(state.scale, 0, 0, state.scale, 0, 0);
  c.globalAlpha = 1;
  c.globalCompositeOperation = 'source-over';
  c.fillStyle = '#030808';
  c.fillRect(0, 0, W, H);
  if (!sceneReady(s)) return false;
  let local = Math.min(s.total, Math.max(0, t - s.start));
  if (state.reduced) local = Math.min(s.total * 0.55, 2.4);   // static frame per shot
  curScene = { s, local };
  s.render(c, local, s.total, s.loaded);
  curScene = null;
  return true;
}
function draw(t) {
  const i = sceneIndexAt(t);
  const s = SCENES[i];
  let ok;
  if (i > 0 && s.fade > 0 && t < s.start + s.fade && sceneReady(SCENES[i - 1])) {
    // crossfade: previous shot underneath, current shot fades in on top
    renderScene(ctx, SCENES[i - 1], t);
    ok = renderScene(bctx, s, t);
    if (ok) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = Math.max(0, Math.min(1, (t - s.start) / s.fade));
      ctx.drawImage(buf, 0, 0);
      ctx.globalAlpha = 1;
    }
  } else {
    ok = renderScene(ctx, s, t);
  }
  syncVideos();
  setBuffering(!ok);
  updateCaptions(t);
  updateProgress(t);
  return ok;
}
let raf = 0;
function loop() {
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(function frame(ms) {
    if (!state.playing) return;
    const t = now();
    if (t >= DURATION - 0.02) { finish(false); return; }
    const t0 = performance.now();
    const ok = draw(t);
    if (!ok) {                       // a shot's image is still downloading: hold the clock
      if (!audio.paused) audio.pause();
      state.clockOffset = t; state.clockStart = performance.now();
      const s = SCENES[sceneIndexAt(t)];
      Promise.all(s.urls.map(([, u]) => want(u))).then(() => {
        if (state.playing && state.audioOk) audio.play().catch(() => {});
      });
    }
    adaptQuality(performance.now() - t0, ms);
    raf = requestAnimationFrame(frame);
  });
}
// lower the canvas resolution if the device cannot keep up, raise it again when there is headroom
function adaptQuality(cost) {
  if (cost > 22) { state.slow++; state.fast = 0; } else if (cost < 9) { state.fast++; state.slow = Math.max(0, state.slow - 1); }
  if (state.slow > 30 && state.quality > 0.5) { state.quality = Math.max(0.5, state.quality - 0.15); state.slow = 0; resize(); }
  if (state.fast > 240 && state.quality < 1) { state.quality = Math.min(1, state.quality + 0.1); state.fast = 0; resize(); }
}
function setBuffering(on) {
  if (on === state.buffering) return;
  state.buffering = on;
  $('spinner').hidden = !on;
}

// ---------------------------------------------------------------- captions
let CAPTIONS = [];
fetch('captions.json').then((r) => r.json()).then((c) => { CAPTIONS = c; }).catch(() => {});
let capKey = '';
const capEl = $('captions');
function updateCaptions(t) {
  const c = state.cc === 'off' ? null : CAPTIONS.find((x) => t >= x.start && t <= x.end);
  const key = c ? `${c.start}|${state.cc}` : '';
  if (key === capKey) return;
  capKey = key;
  capEl.textContent = '';
  if (!c) return;
  const langs = state.cc === 'both' ? ['id', 'en'] : [state.cc];
  for (const lang of langs) {
    if (!c[lang]) continue;
    const line = document.createElement('div');
    line.className = `cap-line${lang === 'en' && langs.length > 1 ? ' cap-sub' : ''}`;
    const span = document.createElement('span');
    span.className = `cap${c.speaker === 'Gaia' ? ' gaia' : ''}`;
    span.lang = lang;
    span.textContent = c[lang];
    line.appendChild(span);
    capEl.appendChild(line);
    requestAnimationFrame(() => span.classList.add('on'));
  }
}
function setCC(mode) {
  state.cc = mode; store.set('tn_cc2', mode); capKey = '#';
  const label = { both: 'ID+EN', id: 'ID', en: 'EN', off: 'CC' }[mode];
  const btn = $('btn-cc');
  btn.textContent = label;
  btn.setAttribute('aria-label', `Subtitle: ${{ both: 'Indonesia + English', id: 'Indonesia', en: 'English', off: 'mati' }[mode]}`);
  btn.style.opacity = mode === 'off' ? 0.55 : 1;
  updateCaptions(now());
}

// ---------------------------------------------------------------- progress / time
const fmt = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
function updateProgress(t) {
  $('progress-fill').style.width = `${(t / DURATION) * 100}%`;
  $('progress').setAttribute('aria-valuenow', Math.round(t));
  $('time').textContent = `${fmt(t)} / ${fmt(DURATION)}`;
}
function seekFromPointer(e) {
  const r = $('progress').getBoundingClientRect();
  seek(((e.clientX - r.left) / r.width) * DURATION);
}
$('progress').addEventListener('pointerdown', (e) => {
  seekFromPointer(e);
  const move = (ev) => seekFromPointer(ev);
  const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
});

// ---------------------------------------------------------------- ending (H02) & game handoff
function emit(type, detail = {}) {
  window.dispatchEvent(new CustomEvent(type, { detail }));
  try { if (window.parent !== window) window.parent.postMessage({ type, ...detail }, '*'); } catch { /* cross-origin */ }
}
function finish(skipped) {
  pause();
  cancelAnimationFrame(raf);
  state.ended = true;
  app.classList.add('is-ended');
  app.classList.remove('idle');
  capEl.textContent = ''; capKey = '';
  $('ending').hidden = false;
  $('btn-accept').focus({ preventScroll: true });
  store.set('tn_intro_seen_at', new Date().toISOString());
  emit('terranova:intro-ended', { skipped, at: Math.round(now()) });
}
$('btn-accept').addEventListener('click', () => {
  const p = $('accepted');
  p.textContent = '“Terima kasih, manusia terpilih. Perjalananmu kini dimulai. Pergilah ke kotamu. Aku akan selalu menyertaimu.”';
  p.hidden = false;
  $('ending-actions').hidden = true;
  emit('terranova:intro-accepted');
  // tell the game shell when Gaia's thank-you line is over (or right away if muted / blocked)
  let doneSent = false;
  const done = () => { if (!doneSent) { doneSent = true; emit('terranova:intro-done'); } };
  if (!audio.muted) {
    acceptAudio.currentTime = 0;
    acceptAudio.onended = () => setTimeout(done, 600);
    acceptAudio.play().catch(() => setTimeout(done, 2500));
    setTimeout(done, 12000);
  } else {
    setTimeout(done, 3500);
  }
});
$('btn-replay').addEventListener('click', () => {
  acceptAudio.pause();
  $('ending').hidden = true; $('accepted').hidden = true; $('ending-actions').hidden = false;
  state.ended = false; app.classList.remove('is-ended');
  app.classList.add('is-playing');
  seek(0); play();
});
const loginUrl = new URLSearchParams(location.search).get('login') || app.dataset.loginUrl;
$('login-link').href = loginUrl;
// ?embed=1: running inside the game sign-up flow, so the player is already signed in (no login link)
if (new URLSearchParams(location.search).has('embed')) $('login-link').hidden = true;

// ---------------------------------------------------------------- UI wiring
function start() {
  if (state.started) return;
  state.started = true;
  app.classList.remove('is-intro');
  app.classList.add('is-playing');
  resize();
  seek(0);
  play();
  pokeIdle();
}
$('btn-start').addEventListener('click', start);
$('btn-skip-intro').addEventListener('click', () => { state.started = true; app.classList.remove('is-intro'); finish(true); });
$('btn-skip').addEventListener('click', () => finish(true));
$('btn-play').addEventListener('click', () => (state.playing ? pause() : play()));
$('btn-mute').addEventListener('click', () => {
  audio.muted = !audio.muted; acceptAudio.muted = audio.muted;
  app.classList.toggle('muted', audio.muted);
  $('btn-mute').setAttribute('aria-label', audio.muted ? 'Nyalakan suara' : 'Bisukan');
});
$('btn-cc').addEventListener('click', () => setCC({ both: 'id', id: 'en', en: 'off', off: 'both' }[state.cc] || 'both'));
function setMotion(reduced) {
  state.reduced = reduced; store.set('tn_motion', reduced ? 'reduced' : 'full');
  $('btn-motion').textContent = reduced ? 'Statis' : 'Gerak';
  $('btn-motion').setAttribute('aria-label', reduced ? 'Mode statis (gerak dikurangi)' : 'Gerak penuh');
  draw(now());
}
$('btn-motion').addEventListener('click', () => setMotion(!state.reduced));
$('btn-fs').addEventListener('click', () => {
  const el = document.documentElement;
  if (document.fullscreenElement) document.exitFullscreen?.();
  else (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el, { navigationUI: 'hide' })?.catch?.(() => {});
});
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea')) return;
  if (!state.started && (e.key === 'Enter') && !$('btn-start').disabled) return;
  if (!state.started || state.ended) return;
  const k = e.key.toLowerCase();
  if (k === ' ' || k === 'k') { e.preventDefault(); state.playing ? pause() : play(); }
  else if (k === 'm') $('btn-mute').click();
  else if (k === 'c') $('btn-cc').click();
  else if (k === 'f') $('btn-fs').click();
  else if (k === 's' || k === 'escape') finish(true);
  else if (k === 'arrowright') seek(now() + 5);
  else if (k === 'arrowleft') seek(now() - 5);
  pokeIdle();
});
let idleTimer = 0;
function pokeIdle() {
  app.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { if (state.playing) app.classList.add('idle'); }, 2600);
}
['pointermove', 'pointerdown', 'touchstart'].forEach((ev) => window.addEventListener(ev, pokeIdle, { passive: true }));
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
window.addEventListener('resize', resize);
window.addEventListener('pagehide', () => { pause(); cancelAnimationFrame(raf); });
audio.addEventListener('ended', () => finish(false));
audio.addEventListener('waiting', () => setBuffering(true));
audio.addEventListener('playing', () => setBuffering(false));

// small API for the game shell and QA: window.__terranova.seek(42), .play(), .pause(), .skip(), .time
window.__terranova = {
  seek, play, pause, start, skip: () => finish(true),
  get time() { return now(); }, get quality() { return state.quality; }, get scale() { return state.scale; },
};

// ---------------------------------------------------------------- boot
setCC(state.cc);
setMotion(state.reduced);
resize();
preload();
