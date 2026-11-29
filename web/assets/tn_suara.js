/* TERRA GRANUMA · suara sintesis (Evaluasi setelah deploy 1 #4 & #8). Semua suara dibuat di browser dengan WebAudio,
   tanpa file: mesin motor/pikap/truk, rantai & bel sepeda/becak, derap kuda delman, starter mobil angkut, dan klakson kecil.
   Volume lalu-lintas sengaja rendah dan mengikuti jarak kendaraan dari tengah layar, jadi tidak menutupi musik latar.
   API: TN_SUARA.aktif = bool · TN_SUARA.lalulintas([{obj, k, pan, dekat}]) tiap frame · TN_SUARA.starter() · TN_SUARA.klakson(kecil) */
(function () {
  let ac = null, master = null, bus = null, noise = null;
  const VOL_LALULINTAS = 0.09, VOL_EFEK = 0.32;
  function ctx() {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ac = new AC();
      master = ac.createGain(); master.gain.value = 1; master.connect(ac.destination);
      bus = ac.createGain(); bus.gain.value = VOL_LALULINTAS; bus.connect(master);
      const n = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), d = n.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      noise = n;
    }
    if (ac.state === 'suspended') ac.resume().catch(() => { });
    return ac;
  }
  const api = { aktif: true };

  // ---- one-shot building blocks
  function letup(t, frek, dur, vol, out, q = 1.5) {   // short filtered noise burst (chain tick, hoof clop, crank)
    const s = ac.createBufferSource(); s.buffer = noise;
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = frek; f.Q.value = q;
    const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(out); s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.02);
  }
  function nada(t, frek, dur, vol, out, tipe = 'sine', frek2) {
    const o = ac.createOscillator(); o.type = tipe; o.frequency.setValueAtTime(frek, t);
    if (frek2) o.frequency.exponentialRampToValueAtTime(frek2, t + dur);
    const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.02);
  }
  const bel = (t, out) => { for (let i = 0; i < 2; i++) { nada(t + i * 0.16, 2093, 0.45, 0.35, out); nada(t + i * 0.16, 2637, 0.4, 0.22, out); } };

  // ---- vehicles: a continuous engine voice or scheduled ticks, panned and faded by position
  const PROFIL = {
    motor: { mesin: [92, 'sawtooth', 950, 0.55, 8] }, pikap: { mesin: [60, 'sawtooth', 420, 0.6, 3.5] },
    truk: { mesin: [44, 'sawtooth', 300, 0.75, 2.2] }, sepeda: { rantai: 0.12, bel: true }, becak: { rantai: 0.17, bel: true, decit: true },
    delman: { kuda: true }, gerobak: { mesin: [58, 'sawtooth', 380, 0.55, 3] },
  };
  const suara = new Map();   // vehicle object -> voice
  function buatSuara(k) {
    const P = PROFIL[k]; if (!P) return null;
    const pan = ac.createStereoPanner ? ac.createStereoPanner() : ac.createGain();
    const g = ac.createGain(); g.gain.value = 0; g.connect(pan); pan.connect(bus);
    const v = { P, g, pan, berikut: ac.currentTime + Math.random() * 0.3, langkah: 0, sudahBel: false, stop: [] };
    if (P.mesin) {
      const [f, tipe, lp, vol, lfoHz] = P.mesin;
      const o1 = ac.createOscillator(); o1.type = tipe; o1.frequency.value = f * (0.95 + Math.random() * 0.1);
      const o2 = ac.createOscillator(); o2.type = 'square'; o2.frequency.value = o1.frequency.value * 0.5 + 0.7;
      const lfo = ac.createOscillator(); lfo.frequency.value = lfoHz; const lg = ac.createGain(); lg.gain.value = f * 0.07;
      lfo.connect(lg); lg.connect(o1.frequency); lg.connect(o2.frequency);
      const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = lp; fl.Q.value = 0.8;
      const mix = ac.createGain(); mix.gain.value = vol;
      const m2 = ac.createGain(); m2.gain.value = 0.5;
      o1.connect(fl); o2.connect(m2).connect(fl); fl.connect(mix).connect(g);
      [o1, o2, lfo].forEach(o => { o.start(); v.stop.push(o); });
    }
    return v;
  }
  function tutup(v) { try { v.g.gain.setTargetAtTime(0, ac.currentTime, 0.05); v.stop.forEach(o => o.stop(ac.currentTime + 0.3)); } catch (e) { } }
  api.lalulintas = function (daftar) {
    if (!ac || ac.state !== 'running') { if (ac) ac.resume().catch(() => { }); return; }
    const t = ac.currentTime, ada = new Set();
    for (const it of daftar) {
      ada.add(it.obj);
      let v = suara.get(it.obj);
      if (!v) { v = buatSuara(it.k); if (!v) continue; suara.set(it.obj, v); }
      const vol = api.aktif ? Math.max(0, Math.min(1, it.dekat)) : 0;
      v.g.gain.setTargetAtTime(vol, t, 0.12);
      if (v.pan.pan) v.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, it.pan)), t, 0.1);
      if (vol < 0.02) continue;
      const P = v.P;
      if (P.bel && !v.sudahBel && vol > 0.35 && Math.random() < 0.5) { v.sudahBel = true; bel(t + 0.05, v.g); }
      else if (P.bel && !v.sudahBel && vol > 0.35) v.sudahBel = true;
      while (v.berikut < t + 0.1) {   // schedule ticks slightly ahead
        const tt = Math.max(v.berikut, t);
        if (P.rantai) { letup(tt, 3200, 0.03, 0.25, v.g, 4); if (P.decit && v.langkah % 9 === 4) nada(tt, 1500, 0.12, 0.05, v.g, 'sine', 1900); v.berikut = tt + P.rantai; }
        else if (P.kuda) {   // two-beat trot "klop-klop"
          const kuat = v.langkah % 2 === 0;
          letup(tt, kuat ? 1100 : 1500, 0.06, kuat ? 0.9 : 0.6, v.g, 3); nada(tt, kuat ? 180 : 230, 0.05, 0.4, v.g, 'triangle');
          v.berikut = tt + (kuat ? 0.13 : 0.29);
        } else v.berikut = tt + 1;
        v.langkah++;
      }
    }
    for (const [obj, v] of suara) if (!ada.has(obj)) { tutup(v); suara.delete(obj); }
  };
  api.diam = function () { for (const [, v] of suara) tutup(v); suara.clear(); };

  // ---- yard truck: starter crank + engine catch when leaving, small double horn when back
  api.starter = function () {
    if (!api.aktif || !ctx()) return;
    const t = ac.currentTime + 0.05, out = ac.createGain(); out.gain.value = VOL_EFEK; out.connect(master);
    for (let i = 0; i < 7; i++) { letup(t + i * 0.085, 260 + i * 25, 0.07, 0.8, out, 1.2); nada(t + i * 0.085, 48 + i * 3, 0.07, 0.35, out, 'square'); }
    const t2 = t + 0.62, o = ac.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(50, t2); o.frequency.exponentialRampToValueAtTime(115, t2 + 0.35); o.frequency.exponentialRampToValueAtTime(70, t2 + 0.9);
    const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 520;
    const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t2); g.gain.exponentialRampToValueAtTime(0.7, t2 + 0.05); g.gain.setValueAtTime(0.7, t2 + 0.9); g.gain.exponentialRampToValueAtTime(0.0001, t2 + 2.2);
    o.connect(fl).connect(g).connect(out); o.start(t2); o.stop(t2 + 2.3);
  };
  api.klakson = function (kecil = true) {
    if (!api.aktif || !ctx()) return;
    const t = ac.currentTime + 0.03, out = ac.createGain(); out.gain.value = VOL_EFEK * (kecil ? 0.7 : 1); out.connect(master);
    const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 2200; fl.connect(out);
    const n = kecil ? 2 : 1, dur = kecil ? 0.13 : 0.5;
    for (let i = 0; i < n; i++) { const tt = t + i * (dur + 0.07); nada(tt, kecil ? 440 : 370, dur, 0.5, fl, 'square'); nada(tt, kecil ? 554 : 466, dur, 0.4, fl, 'square'); }
  };
  api.bel = function () {
    if (!api.aktif || !ctx()) return;
    const out = ac.createGain(); out.gain.value = VOL_EFEK * 0.6; out.connect(master); bel(ac.currentTime + 0.02, out);
  };
  api.mulai = ctx;   // call on the first user gesture
  document.addEventListener('visibilitychange', () => { if (!master) return; master.gain.setTargetAtTime(document.hidden ? 0 : 1, ac.currentTime, 0.05); });
  window.TN_SUARA = api;
})();
