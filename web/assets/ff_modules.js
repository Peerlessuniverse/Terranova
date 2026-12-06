/* TERRA GRANUMA — Feature Freeze v1.0 Modular UI Extensions (Catalog, 15 Crops, Vitality, Energy, Radio, Celebrations, Sandbox, Leaderboard, Card Export, Admin, Feedback) */
(function () {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtGC = n => Number(n || 0).toLocaleString('id-ID') + ' GC';
  const fmtKg = g => (Number(g || 0) / 1000).toLocaleString('id-ID', { maximumFractionDigits: 2 }) + ' kg';

  // ---- Audio (Evaluasi setelah deploy 1 #2): two separate players.
  //  • Musik latar (BGM) is fixed per place and loops: Lahan = Morning on the Hill (The Return of the Wind once the player
  //    has used an energy source), Pasar = The Pastoral Way. Return to the Grove plays on the shared map (Alun-alun Bersama).
  //    The player can only switch it on/off (🎵), not pick tracks.
  //  • Gaia Radio plays the vocal songs + theme with its own play/stop button (📻). While the radio plays, the BGM fades out.
  // Both duck to 35% during celebrations, pause while the tab is hidden, and wait for the first tap if autoplay is blocked.
  const ls = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { } };
  const MUSIK = { tema: [], latar: [], radio: [] };
  document.addEventListener('input', e => {   // Pusat Pengetahuan glossary search
    if (e.target.id !== 'kmsGame') return;
    const q = e.target.value.trim().toLowerCase(); let ada = 0;
    document.querySelectorAll('.kms-ig').forEach(i => { const ok = !q || i.dataset.cari.includes(q); i.hidden = !ok; ada += ok; });
    document.querySelectorAll('.kms-gg').forEach(g => { g.hidden = !g.querySelector('.kms-ig:not([hidden])'); });
    const k = document.getElementById('kmsGameKosong'); if (k) k.hidden = ada > 0;
  });
  const fmtDur = d => `${Math.floor(d / 60)}:${String(Math.round(d % 60)).padStart(2, '0')}`;
  let siap = null;
  const muat = () => siap || (siap = fetch('/assets/musik/daftar.json', { cache: 'no-cache' }).then(r => r.json()).then(d => { Object.assign(MUSIK, d); }).catch(() => { }));

  function pemutar(volKey, volAwal) {   // one <audio> with smooth fades + ducking
    const a = new Audio();
    a.preload = 'auto';
    const p = { a, fade: 0, fadeTo: 0, nanti: null, vol: Math.min(1, Math.max(0, Number(ls(volKey, volAwal)) || Number(volAwal))), terblokir: false,
      main() { this.fadeTo = 1; a.play().then(() => { this.terblokir = false; }).catch(() => { this.terblokir = true; }); },
      jeda() { this.fadeTo = 0; this.nanti = () => a.pause(); },
      ganti(src, lalu) {   // crossfade to another file
        const mulai = () => { a.src = src; this.fade = 0; this.main(); lalu && lalu(); };
        if (!a.paused && this.fade > 0.05) { this.fadeTo = 0; this.nanti = mulai; } else mulai();
      },
      setVol(v) { this.vol = v; lsSet(volKey, String(v)); },
      tick(redam) {
        this.fade += Math.sign(this.fadeTo - this.fade) * Math.min(Math.abs(this.fadeTo - this.fade), 0.06);
        if (this.fade <= 0 && this.fadeTo === 0 && this.nanti) { const f = this.nanti; this.nanti = null; f(); }
        const target = this.vol * this.fade * (window.TN_DUCK ? 0.35 : 1) * redam;
        a.volume = Math.max(0, Math.min(1, a.volume + (target - a.volume) * 0.35));
      },
    };
    return p;
  }

  const bgm = {
    p: pemutar('tn_bgm_vol', '0.45'), on: ls('tn_bgm_on', '1') === '1', jalan: false, id: null,
    lagu() {   // which loop fits the current place
      if (window.TN_SCENE === 'pasar') return 'the_pastoral_way';
      if (window.TN_SCENE === 'alun') return 'return_to_the_grove';   // shared map (Evaluasi setelah deploy 2 #3)
      const st = (window.TN_STATE && window.TN_STATE.stat) || {};
      return (st.energi_sumber_dipakai || []).length ? 'the_return_of_the_wind' : 'morning_on_the_hill';
    },
    async perbarui() {   // called on scene change, state change, radio start/stop and the first tap
      await muat();
      const harus = this.on && !radio.playing;
      if (!harus) { if (this.jalan) { this.p.jeda(); this.jalan = false; } return; }
      const id = this.lagu(), t = MUSIK.latar.find(x => x.id === id);
      if (!t) return;
      this.p.a.loop = true;
      if (id !== this.id) { this.id = id; this.p.ganti(t.src); }
      else if (!this.jalan || this.p.a.paused) this.p.main();
      this.jalan = true;
    },
    toggle() { this.on = !this.on; lsSet('tn_bgm_on', this.on ? '1' : '0'); this.perbarui(); return this.on; },
  };

  const radio = {
    p: pemutar('tn_musik_vol', '0.6'),
    acak: ls('tn_musik_acak', '1') === '1',
    playing: false, sumber: null, idx: -1, cur: null,
    get vol() { return this.p.vol; },
    get terblokir() { return this.p.terblokir; },
    pilihIdx(src, kecuali) {
      const n = MUSIK[src].length;
      if (n <= 1) return 0;
      if (!this.acak) return ((kecuali ?? -1) + 1) % n;
      let i; do { i = Math.floor(Math.random() * n); } while (i === kecuali);
      return i;
    },
    async putar(src, idx) {
      await muat();
      if (!MUSIK[src] || !MUSIK[src].length) return;
      this.sumber = src; this.idx = idx; this.cur = MUSIK[src][idx];
      this.playing = true;
      this.p.ganti(this.cur.src, () => this.umumkan());
      bgm.perbarui();
    },
    berikut() { const src = this.sumber === 'tema' ? 'radio' : (this.sumber || 'radio'); this.putar(src, this.pilihIdx(src, this.sumber === src ? this.idx : undefined)); },
    sebelum() { const src = this.sumber || 'radio', n = MUSIK[src].length; if (n) this.putar(src, (this.idx - 1 + n) % n); },
    async mulai() {
      await muat();
      if (this.cur) { this.playing = true; this.p.main(); this.umumkan(); bgm.perbarui(); }
      else this.putar('radio', this.pilihIdx('radio'));
    },
    henti() { this.playing = false; this.p.jeda(); bgm.perbarui(); },
    toggle() { if (this.playing) this.henti(); else this.mulai(); return this.playing; },
    setAcak(v) { this.acak = v; lsSet('tn_musik_acak', v ? '1' : '0'); },
    setVol(v) { this.p.setVol(v); },
    pilihLagu(src, id) { const i = MUSIK[src].findIndex(t => t.id === id); if (i >= 0) this.putar(src, i); },
    gantiScene() { bgm.perbarui(); },
    umumkan() {
      if (!this.cur) return;
      window.dispatchEvent(new CustomEvent('tn-musik', { detail: { judul: this.cur.judul, sumber: this.sumber } }));
      if ('mediaSession' in navigator && window.MediaMetadata) {
        navigator.mediaSession.metadata = new MediaMetadata({ title: this.cur.judul, artist: this.cur.artis || 'Ukolabs', album: 'Terra Granuma · Gaia Radio' });
        try { navigator.mediaSession.setActionHandler('nexttrack', () => this.berikut()); navigator.mediaSession.setActionHandler('previoustrack', () => this.sebelum()); } catch (e) { }
      }
    },
  };
  radio.p.a.addEventListener('ended', () => radio.berikut());
  radio.p.a.addEventListener('error', () => { if (radio.playing) setTimeout(() => radio.berikut(), 1500); });
  setInterval(() => { bgm.p.tick(1); radio.p.tick(1); }, 80);
  document.addEventListener('visibilitychange', () => {
    [[bgm.jalan, bgm.p], [radio.playing, radio.p]].forEach(([aktif, p]) => { if (!aktif) return; if (document.hidden) p.a.pause(); else p.a.play().catch(() => { }); });
  });
  // autoplay fallback: browsers only allow sound after a user gesture
  const pertamaKali = () => {
    window.removeEventListener('pointerdown', pertamaKali, true); window.removeEventListener('keydown', pertamaKali, true);
    bgm.perbarui();
    if (radio.playing && radio.p.terblokir) radio.p.main();
    window.dispatchEvent(new CustomEvent('tn-musik-status'));
  };
  window.addEventListener('pointerdown', pertamaKali, true);
  window.addEventListener('keydown', pertamaKali, true);
  muat();

  // ---- Async data caches (on-demand, never preloaded at boot!)
  const catState = { kind: 'machine', cat: '', q: '', page: 1, active: false, data: null, loading: false };
  const lbState = { board: 'poin_hijau', data: null };
  const adminState = { data: null };
  const fbState = { data: null };
  const fbKirim = { kat: 'saran', subjek: '', isi: '', terkirim: 0 };   // compose draft survives re-renders
  // admin inbox: which messages were opened (kept on this device; no database change needed)
  const KOTAK_KEY = 'tn_admin_dibaca';
  const dibaca = new Set((() => { try { return JSON.parse(localStorage.getItem(KOTAK_KEY) || '[]'); } catch (e) { return []; } })());
  const tandaiDibaca = id => { dibaca.add(id); try { localStorage.setItem(KOTAK_KEY, JSON.stringify([...dibaca].slice(-500))); } catch (e) {} };
  const admBuka = { id: null };

  let catReq = 0;
  async function loadCatalog() {
    const my = ++catReq;   // a newer request (e.g. switching kiosks quickly) wins; stale responses are ignored
    catState.loading = true;
    const qs = new URLSearchParams({
      kind: catState.kind, cat: catState.cat, q: catState.q,
      page: String(catState.page), per_page: '24', active: catState.active ? '1' : '0'
    });
    const r = await fetch('/catalog?' + qs.toString(), { credentials: 'same-origin' });
    const data = await r.json();
    if (my !== catReq) return;
    catState.data = data;
    catState.loading = false;
    window.renderSheet && window.renderSheet();
  }

  async function loadLeaderboard(board) {
    if (board) lbState.board = board;
    const r = await fetch('/leaderboard?board=' + encodeURIComponent(lbState.board), { credentials: 'same-origin' });
    lbState.data = await r.json();
    window.renderSheet && window.renderSheet();
  }

  async function loadAdmin() {
    const r = await fetch('/admin/config', { credentials: 'same-origin' });
    adminState.data = await r.json();
    window.renderSheet && window.renderSheet();
  }

  const admFb = { data: null, yakin: null };
  // Mitra Hijau (sponsor slots, 1 Dec 2026): public list for the game + admin manager
  const spon = { pub: null, adm: null, yakin: null, t: 0 };
  async function loadSponsor(paksa) {
    if (!paksa && spon.pub && Date.now() - spon.t < 300000) return spon.pub;
    spon.t = Date.now();
    try { const r = await fetch('/sponsor', { credentials: 'same-origin' }); spon.pub = r.ok ? (await r.json()).items : []; } catch (e) { spon.pub = spon.pub || []; }
    window.renderSheet && window.renderSheet();
    return spon.pub;
  }
  async function loadSponsorAdmin() {
    const r = await fetch('/admin/sponsor', { credentials: 'same-origin' });
    spon.adm = r.ok ? await r.json() : { items: [], terpakai: 0, maks: 100, paket: {} };
    window.renderSheet && window.renderSheet();
  }
  const tglPendek = t => new Date(t * 1000).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  function bacaLogo(file) {
    return new Promise((ok, gagal) => {
      if (!file) return gagal(new Error('Pilih berkas logo.'));
      if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return gagal(new Error('Logo harus PNG, JPG, atau WebP.'));
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {   // shrink to max 512 px wide so the upload stays small
        const k = Math.min(1, 512 / img.naturalWidth, 256 / img.naturalHeight);
        const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        let d = c.toDataURL('image/webp', 0.9); if (!d.startsWith('data:image/webp')) d = c.toDataURL('image/png');
        ok(d);
      };
      img.onerror = () => gagal(new Error('Berkas logo tidak bisa dibaca.'));
      img.src = url;
    });
  }
  async function loadAdminFeedback() {
    const r = await fetch('/admin/feedback', { credentials: 'same-origin' });
    admFb.data = r.ok ? await r.json() : { items: [], total: 0 };
    window.renderSheet && window.renderSheet();
  }
  function sponsorAdmin() {
    if (!spon.adm) { loadSponsorAdmin(); return '<h4 class="sh-sub">🤝 Mitra Hijau</h4><p class="sh-note">Memuat…</p>'; }
    const A = spon.adm, P = A.paket || {};
    const opsi = Object.entries(P).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
    const inp = 'background:#0b1d14;border:1px solid #4d7a5c;border-radius:8px;padding:6px;width:100%';
    const warna = { aktif: '#5fbf6a', terjadwal: '#e0b040', berakhir: '#8a8f96' };
    return `<h4 class="sh-sub">🤝 Mitra Hijau · ${A.terpakai} / ${A.maks} slot terpakai</h4>
      <p class="sh-note">Pembayaran sponsor dilakukan di luar game (invoice/transfer ke pemilik). Di sini hanya mengatur tayangan logo. Logo hilang otomatis saat masa tayang berakhir.</p>
      <div class="card-box"><b>➕ Tambah sponsor</b>
        <input id="spNama" maxlength="60" placeholder="Nama perusahaan" style="${inp}">
        <input id="spTag" maxlength="90" placeholder="Tagline singkat (opsional)" style="${inp}">
        <input id="spUrl" maxlength="200" placeholder="https://situs-perusahaan.com (opsional)" style="${inp}">
        <div class="menu-row" style="margin:0"><select id="spPaket" style="${inp};flex:1">${opsi}</select>
          <input id="spMulai" type="date" value="${new Date().toISOString().slice(0, 10)}" style="${inp};flex:1"></div>
        <small>Logo PNG/JPG/WebP (otomatis dikecilkan). Paket Triwulan ke atas juga tampil di baliho Alun-alun.</small>
        <input id="spLogo" type="file" accept="image/png,image/jpeg,image/webp" style="${inp}">
        <button type="button" class="act hint" id="spTambah" ${A.terpakai >= A.maks ? 'disabled' : ''}>${A.terpakai >= A.maks ? 'Slot penuh' : '💾 Simpan sponsor'}</button></div>
      ${A.items.length ? `<div class="grid">${A.items.map(x => `<div class="card-box spon-card">
        <img src="${esc(x.logo)}" alt=""><b>${esc(x.nama)}</b>
        <small><span style="color:${warna[x.status]}">● ${x.status}</span> · ${esc(P[x.paket] || x.paket)}</small>
        <small>${tglPendek(x.mulai)} – ${tglPendek(x.selesai)}${x.status !== 'berakhir' ? ` · sisa ${x.sisa_hari} hari` : ''}</small>
        <div class="menu-row" style="margin:0"><select data-sppaket="${x.id}" style="${inp};flex:1">${opsi}</select><button type="button" data-spperpanjang="${x.id}">⏩ Perpanjang</button></div>
        <div class="menu-row" style="margin:0">${x.status !== 'berakhir' ? `<button type="button" data-sphenti="${x.id}">⏹️ Hentikan</button>` : ''}
          <button type="button" class="${spon.yakin === x.id ? 'warn' : ''}" data-sphapus="${x.id}">${spon.yakin === x.id ? '⚠️ Yakin hapus? Ketuk lagi' : '🗑️ Hapus'}</button></div></div>`).join('')}</div>`
        : '<p class="sh-note">Belum ada sponsor.</p>'}`;
  }
  // ---- Gaia Coin for donors (manual): the owner checks the donation in Mayar, then grants GC here
  const don = { data: null };
  // form values live here so a re-render of the admin sheet (lists loading) never wipes what the admin typed
  const dg = { akun: '', gc: '', cat: '', saran: [], pilih: null, yakin: false, cariT: null };
  async function loadDonasi() {
    const r = await fetch('/admin/beri_gc', { credentials: 'same-origin' });
    don.data = r.ok ? (await r.json()).items : [];
    window.renderSheet && window.renderSheet();
  }
  function donasiAdmin() {
    if (!don.data) { loadDonasi(); return ''; }
    const inp = 'background:#0b1d14;border:1px solid #4d7a5c;border-radius:8px;padding:6px;width:100%;color:#fff';
    return `<h4 class="sh-sub">🎁 Beri GC untuk Donatur</h4>
      <p class="sh-note">Cek dulu donasi yang masuk di dasbor Mayar, lalu beri GC ke akun game donatur. GC donasi tidak memberi XP/lencana/Chosen dan akun keluar dari jalur Self-Made. Pemain langsung mendapat ucapan terima kasih di game.</p>
      <div class="card-box dg-form">
        <label class="dg-lbl">1 · Penerima</label>
        <input id="dgAkun" maxlength="254" placeholder="Ketik nama pengguna, email, atau nama di game…" autocomplete="off" value="${esc(dg.akun)}" style="${inp}">
        <div id="dgSaran" class="dg-saran">${saranDg()}</div>
        <label class="dg-lbl">2 · Jumlah GC</label>
        <div class="dg-chips">${[10000, 25000, 50000, 100000, 250000].map(v => `<button type="button" data-dggc="${v}" class="${Number(dg.gc) === v ? 'on' : ''}">${v.toLocaleString('id-ID')}</button>`).join('')}</div>
        <input id="dgGc" type="number" min="1" step="1000" placeholder="atau ketik jumlah GC" value="${esc(dg.gc)}" style="${inp}">
        <label class="dg-lbl">3 · Catatan (opsional)</label>
        <input id="dgCat" maxlength="120" placeholder="mis. ID transaksi Mayar" value="${esc(dg.cat)}" style="${inp}">
        <button type="button" class="act ${dg.yakin ? 'warn' : 'hint'}" id="dgKirim">${dg.yakin && dg.pilih ? `⚠️ Kirim ${Number(dg.gc).toLocaleString('id-ID')} GC ke ${esc(dg.pilih.username)}? Ketuk lagi` : '🎁 Beri GC'}</button></div>
      ${don.data.length ? `<div class="grid">${don.data.map(x => `<div class="card-box"><b>${esc(x.username)} · +${Number(x.gc).toLocaleString('id-ID')} GC</b><small>${x.catatan ? esc(x.catatan) + ' · ' : ''}oleh ${esc(x.oleh)} · ${tglPendek(x.waktu)}</small></div>`).join('')}</div>` : '<p class="sh-note">Belum ada pemberian GC donasi.</p>'}`;
  }
  function saranDg() {
    if (dg.pilih) return `<div class="dg-terpilih">✅ <b>${esc(dg.pilih.username)}</b><small>${esc(dg.pilih.nama || '-')} · ${esc(dg.pilih.tier || '')} · saldo ${Number(dg.pilih.koin || 0).toLocaleString('id-ID')} GC</small><button type="button" data-dgganti="1">Ganti</button></div>`;
    if (dg.akun.trim().length < 2) return '<small class="dg-hint">Ketik minimal 2 huruf, lalu pilih akun dari daftar.</small>';
    if (!dg.saran.length) return '<small class="dg-hint">Tidak ada akun yang cocok.</small>';
    return dg.saran.map((x, i) => `<button type="button" class="dg-opsi" data-dgpilih="${i}"><b>${esc(x.username)}</b><small>${esc(x.nama || '-')} · ${esc(x.email || '')}</small></button>`).join('');
  }
  function segarkanSaranDg() { const box = document.getElementById('dgSaran'); if (box) box.innerHTML = saranDg(); }
  async function cariAkunDg() {
    const q = dg.akun.trim();
    if (q.length < 2) { dg.saran = []; segarkanSaranDg(); return; }
    const r = await fetch('/admin/cari_akun?q=' + encodeURIComponent(q), { credentials: 'same-origin' });
    dg.saran = r.ok ? (await r.json()).items || [] : [];
    if (dg.akun.trim() === q) segarkanSaranDg();
  }
  document.addEventListener('input', e => {
    const id = e.target.id;
    if (id === 'dgAkun') { dg.akun = e.target.value; dg.pilih = null; dg.yakin = false; clearTimeout(dg.cariT); dg.cariT = setTimeout(cariAkunDg, 250); segarkanSaranDg(); }
    if (id === 'dgGc') { dg.gc = e.target.value; dg.yakin = false; }
    if (id === 'dgCat') dg.cat = e.target.value;
  });
  // ---- Sponsored bonus events (framework)
  const evt = { adm: null, pub: null, t: 0 };
  async function loadEventAdmin() {
    const r = await fetch('/admin/event', { credentials: 'same-origin' });
    evt.adm = r.ok ? await r.json() : { items: [], jenis: {}, sponsor: [], maks_hari: 30 };
    window.renderSheet && window.renderSheet();
  }
  async function loadEvent(paksa) {
    if (!paksa && evt.pub && Date.now() - evt.t < 300000) return evt.pub;
    evt.t = Date.now();
    try { const r = await fetch('/event', { credentials: 'same-origin' }); evt.pub = r.ok ? (await r.json()).items : []; } catch (e) { evt.pub = evt.pub || []; }
    window.renderSheet && window.renderSheet();
    window.TN_EVENT_UPDATE && window.TN_EVENT_UPDATE(evt.pub);
    return evt.pub;
  }
  function eventAdmin() {
    if (!evt.adm) { loadEventAdmin(); return ''; }
    const A = evt.adm, inp = 'background:#0b1d14;border:1px solid #4d7a5c;border-radius:8px;padding:6px;width:100%;color:#fff';
    const warna = { aktif: '#5fbf6a', terjadwal: '#e0b040', berakhir: '#8a8f96' };
    return `<h4 class="sh-sub">🎉 Event Bonus Bersponsor</h4>
      <p class="sh-note">Event memakai nama &amp; logo Mitra Hijau dan memberi bonus ke semua pemain selama berlangsung (maks ${A.maks_hari} hari, tidak melewati masa tayang sponsor). Jenis bertanda "segera" belum bisa dipilih.</p>
      ${A.sponsor.length ? `<div class="card-box">
        <select id="evSp" style="${inp}">${A.sponsor.map(x => `<option value="${x.id}">${esc(x.nama)}</option>`).join('')}</select>
        <input id="evJudul" maxlength="60" placeholder="Judul event, mis. Pekan Kompos Hijau" style="${inp}">
        <input id="evDesk" maxlength="160" placeholder="Deskripsi singkat (opsional)" style="${inp}">
        <select id="evJenis" style="${inp}">${Object.entries(A.jenis).map(([k, v]) => `<option value="${k}" ${v.siap ? '' : 'disabled'}>${esc(v.label)}</option>`).join('')}</select>
        <div class="menu-row" style="margin:0"><input id="evNilai" type="number" min="1" max="25" value="10" title="Besar bonus (%)" style="${inp};flex:1">
          <input id="evMulai" type="date" value="${new Date().toISOString().slice(0, 10)}" style="${inp};flex:1">
          <input id="evHari" type="number" min="1" max="${A.maks_hari}" value="7" title="Durasi (hari)" style="${inp};flex:1"></div>
        <small>Bonus (%) · tanggal mulai · durasi (hari)</small>
        <button type="button" class="act hint" id="evBuat">🎉 Jadwalkan event</button></div>` : '<p class="sh-note">Tambahkan Mitra Hijau yang masih tayang dulu untuk membuat event.</p>'}
      ${A.items.length ? `<div class="grid">${A.items.map(x => `<div class="card-box spon-card"><img src="${esc(x.logo)}" alt=""><b>${esc(x.judul)}</b>
        <small>${esc(x.sponsor)} · <span style="color:${warna[x.status]}">● ${x.status}</span></small><small>${esc(x.label)}</small>
        <small>${tglPendek(x.mulai)} – ${tglPendek(x.selesai)}</small>
        <div class="menu-row" style="margin:0">${x.status !== 'berakhir' ? `<button type="button" data-evhenti="${x.id}">⏹️ Hentikan</button>` : ''}<button type="button" data-evhapus="${x.id}">🗑️ Hapus</button></div></div>`).join('')}</div>` : ''}`;
  }
  async function kirimAdmin(jalan, body, lalu) {
    const st = document.getElementById('status');
    const res = await fetch(jalan, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    if (st) st.textContent = j.pesan || (res.ok ? 'Tersimpan.' : 'Gagal.');
    lalu && lalu(res.ok);
    return res.ok;
  }
  // blocked accounts (moderation): list + unblock; blocking itself is done from a player's profile or booth
  // 👥 Data Pemain (admin): who registered, who started playing, who is online; CSV download for a spreadsheet
  const dpm = { data: null, buka: false };
  async function loadPemainAdmin() {
    const r = await fetch('/admin/pemain?n=1000', { credentials: 'same-origin' });
    dpm.data = r.ok ? await r.json() : { ringkas: {}, items: [] };
    window.renderSheet && window.renderSheet();
  }
  const waktuLengkap = t => t ? new Date(t * 1000).toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–';
  function unduhPemainCsv() {
    const rows = (dpm.data && dpm.data.items) || [];
    const kol = ['id', 'username', 'email', 'terdaftar', 'nama_karakter', 'kota', 'tier', 'saldo_gc', 'terakhir_main', 'sudah_main', 'diblokir'];
    const q = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const iso = t => t ? new Date(t * 1000).toISOString() : '';
    const isi = [kol.join(',')].concat(rows.map(r => [r.id, r.username, r.email, iso(r.dibuat), r.nama, r.kota, r.tier, Math.trunc(r.koin || 0), iso(r.terakhir), r.main ? 'ya' : 'belum', r.diblokir ? 'ya' : ''].map(q).join(',')));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([String.fromCharCode(0xfeff) + isi.join(String.fromCharCode(10))], { type: 'text/csv;charset=utf-8' }));
    a.download = `pemain_terragranuma_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
  }
  function pemainAdmin() {
    if (!dpm.data) { loadPemainAdmin(); return '<h4 class="sh-sub">👥 Data Pemain</h4><p class="sh-note">Memuat…</p>'; }
    const R = dpm.data.ringkas || {}, items = dpm.data.items || [], tampil = dpm.buka ? items : items.slice(0, 10);
    const kotak = (n, l) => `<div class="card-box"><b style="font-size:20px">${Number(n || 0).toLocaleString('id-ID')}</b><small>${l}</small></div>`;
    return `<h4 class="sh-sub">👥 Data Pemain</h4>
      <div class="grid">${kotak(R.akun, 'Akun terdaftar')}${kotak(R.main, 'Sudah mulai bermain')}${kotak(R.aktif_15m, 'Aktif 15 menit terakhir')}${kotak(R.aktif_24j, 'Aktif 24 jam terakhir')}${kotak(R.baru_24j, 'Daftar 24 jam terakhir')}</div>
      <div class="menu-row"><button type="button" id="dpmCsv">⬇️ Unduh CSV (${items.length} akun)</button><button type="button" id="dpmMuat">🔄 Muat ulang</button></div>
      ${items.length ? `<div class="grid">${tampil.map(x => `<div class="card-box"><b>${esc(x.username)}${x.diblokir ? ' · ⛔' : ''}</b><small>${esc(x.email || '')}</small>
        <small>${x.main ? `${esc(x.nama || '')} · ${esc(x.kota || '')} · ${esc(x.tier || '')} · ${Math.trunc(x.koin || 0).toLocaleString('id-ID')} GC` : 'Belum menyelesaikan pembuatan karakter'}</small>
        <small>Daftar ${waktuLengkap(x.dibuat)} · terakhir main ${waktuLengkap(x.terakhir)}</small></div>`).join('')}</div>
        ${items.length > 10 ? `<button type="button" id="dpmSemua">${dpm.buka ? '▲ Ringkas' : `▼ Tampilkan semua (${items.length})`}</button>` : ''}` : '<p class="sh-note">Belum ada akun.</p>'}`;
  }
  const blk = { data: null };
  async function loadBlokir() {
    const r = await fetch('/admin/blokir', { credentials: 'same-origin' });
    blk.data = r.ok ? (await r.json()).items : [];
    window.renderSheet && window.renderSheet();
  }
  function blokirAdmin() {
    if (!blk.data) { loadBlokir(); return ''; }
    return `<h4 class="sh-sub">⛔ Akun Diblokir (${blk.data.length})</h4>
      <p class="sh-note">Blokir dan tutup lapak dilakukan dari profil pemain atau booth di Alun-alun (bagian 🛠️ Moderasi admin).</p>
      ${blk.data.length ? `<div class="grid">${blk.data.map(x => `<div class="card-box"><b>${esc(x.username)}</b><small>${x.alasan ? esc(x.alasan) + ' · ' : ''}oleh ${esc(x.oleh)} · ${tglPendek(x.waktu)}</small>
        <button type="button" class="act" data-bukablokir="${x.id}">🔓 Buka blokir</button></div>`).join('')}</div>` : '<p class="sh-note">Tidak ada akun yang diblokir.</p>'}`;
  }
  async function kirimSponsor(jalan, body) {
    const st = document.getElementById('status');
    const res = await fetch('/admin/sponsor/' + jalan, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    if (st) st.textContent = j.pesan || (res.ok ? 'Tersimpan.' : 'Gagal.');
    spon.yakin = null; loadSponsorAdmin(); loadSponsor(true);
    return res.ok;
  }
  async function loadFeedback() {
    const r = await fetch('/feedback', { credentials: 'same-origin' });
    fbState.data = await r.json();
    window.renderSheet && window.renderSheet();
  }

  // ---- On-demand PNG Achievement Card Export (3 sizes, rich player impact stats, Prototype Label, zero PII)
  const cardUI = { size: 'story' };

  function _rr(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function _fmtNum(n, dec) {
    return Number(n || 0).toLocaleString('id-ID', { minimumFractionDigits: dec || 0, maximumFractionDigits: dec || 0 });
  }

  function _kumpulStatKartu(state) {
    const st = state.stat || {};
    const en = state.energy || {};
    const wl = state.wallet || {};
    const owned = state.machines_owned || [];
    const pulihKg = (st.pulih_unik_g || 0) / 1000;
    const pilahKg = (st.pilah_g || 0) / 1000;
    const wteKwh = (en.waste_origin_used_wh || 0) / 1000;
    const renKwh = (en.renewable_used_wh || 0) / 1000;
    const totalKwh = wteKwh + renKwh;
    const panen = st.panen || 0;
    const varietas = (st.varietas_panen || []).length;
    const kompos = st.kompos || 0;
    const daur = st.daur || 0;
    const kreasi = st.kreasi_dibuat || st.kreasi || 0;
    const sungai = st.sungai || 0;
    const hariBersih = (st.hari_bersih || []).length;
    const lencana = Object.keys(state.badges || {}).length;
    const gtN = (state.gt_claimed || []).length;
    const prN = (state.pr_claimed || []).length;

    // Deteksi teknologi energi hijau yang dimiliki pemain
    const tek = [];
    const ada = re => owned.some(m => re.test(((m.nama || '') + ' ' + (m.canonical_id || '')).toLowerCase()));
    if (ada(/surya|solar|plts|dre-00[1-9]|dre-01[0-5]/)) tek.push('☀️ Panel Surya');
    if (ada(/angin|hawt|vawt|savonius|dre-01[6-9]|dre-02/)) tek.push('🌬️ Turbin Angin');
    if (ada(/hidro|hydro|kincir|pelton|dre-04/)) tek.push('💧 Mikro Hidro');
    if (ada(/biogas|digester|genset|wte-/)) tek.push('🔥 Biogas WtE');
    if (ada(/baterai|lfp|dre-07[5-7]/)) tek.push('🔋 Baterai LFP');

    return {
      nama: state.nama || 'Penjaga Bumi',
      kota: state.kota || 'Bumi',
      tier: state.tier || 'Awaken',
      poin: state.poin || 0,
      karma: state.karma || 0,
      selfMade: !!wl.self_made_provisional,
      tek,
      metrik: [
        {
          ik: '♻️', label: 'SAMPAH DIKELOLA',
          val: `${_fmtNum(pulihKg, 1)} kg`,
          sub: `${_fmtNum(pilahKg, 1)} kg dipilah · ${_fmtNum(st.pungut || 0)}× pungut`,
          col: '#5ce08b',
        },
        {
          ik: '⚡', label: 'SAMPAH → ENERGI',
          val: `${_fmtNum(wteKwh, 2)} kWh`,
          sub: `Terbarukan ${_fmtNum(renKwh, 2)} kWh · ${_fmtNum(st.biogas || 0)}× biogas`,
          col: '#ffd45c',
        },
        {
          ik: '🌱', label: 'PANEN & KOMPOS',
          val: `${_fmtNum(panen)}× Panen`,
          sub: `${varietas} varietas · ${_fmtNum(kompos)}× olah kompos`,
          col: '#9be864',
        },
        {
          ik: '🛠️', label: 'DAUR ULANG & KREASI',
          val: `${_fmtNum(daur + kreasi)} Produk`,
          sub: `${_fmtNum(daur)}× daur plastik · ${_fmtNum(kreasi)} kreasi`,
          col: '#67e0ff',
        },
        {
          ik: '🌊', label: 'SUNGAI & LINGKUNGAN',
          val: `${_fmtNum(sungai)}× Sungai`,
          sub: `${hariBersih} hari bersih · Karma ${state.karma || 0}%`,
          col: '#58c4ff',
        },
        {
          ik: '🏅', label: 'LENCANA & PROGRES',
          val: `${lencana} Lencana`,
          sub: `Tier ${gtN}/9 · Misi ${prN}/10 · ${_fmtNum(totalKwh, 1)} kWh`,
          col: '#f0b8ff',
        },
      ],
    };
  }

  function renderAchievementCanvas(state, sizeKey) {
    const sizes = { square: [1080, 1080], story: [1080, 1920], landscape: [1200, 628] };
    const key = sizes[sizeKey] ? sizeKey : 'square';
    const [W, H] = sizes[key];
    const isLand = key === 'landscape';
    const isStory = key === 'story';
    const d = _kumpulStatKartu(state || {});

    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');

    // 1. Latar gradien zamrud dalam + aura cahaya lembut
    const bg = ctx.createLinearGradient(0, 0, W * 0.4, H);
    bg.addColorStop(0, '#0a261b');
    bg.addColorStop(0.48, '#123e2c');
    bg.addColorStop(1, '#071811');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Aura radial atas & bawah
    const aura1 = ctx.createRadialGradient(W * 0.5, isLand ? H * 0.12 : H * 0.2, 20, W * 0.5, isLand ? H * 0.12 : H * 0.2, W * 0.65);
    aura1.addColorStop(0, 'rgba(92,224,139,0.22)');
    aura1.addColorStop(0.55, 'rgba(240,207,122,0.08)');
    aura1.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura1; ctx.fillRect(0, 0, W, H);

    const aura2 = ctx.createRadialGradient(W * 0.85, H * 0.85, 10, W * 0.85, H * 0.85, W * 0.5);
    aura2.addColorStop(0, 'rgba(103,224,255,0.12)');
    aura2.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura2; ctx.fillRect(0, 0, W, H);

    // Sinar halus di belakang hero
    ctx.save();
    ctx.translate(W / 2, isLand ? H * 0.22 : isStory ? H * 0.23 : H * 0.25);
    ctx.globalAlpha = 0.06;
    ctx.fillStyle = '#f4d98a';
    for (let i = 0; i < 16; i++) {
      ctx.rotate(Math.PI / 8);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-42, -W); ctx.lineTo(42, -W); ctx.closePath(); ctx.fill();
    }
    ctx.restore();

    // Pola titik halus latar
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.035)';
    for (let gx = 48; gx < W - 40; gx += 44) {
      for (let gy = 48; gy < H - 40; gy += 44) {
        ctx.fillRect(gx, gy, 2, 2);
      }
    }
    ctx.restore();

    // 2. Bingkai ganda emas + aksen sudut
    const pad = isLand ? 22 : 34;
    ctx.strokeStyle = 'rgba(232,197,110,0.85)'; ctx.lineWidth = isLand ? 3 : 4.5;
    _rr(ctx, pad, pad, W - pad * 2, H - pad * 2, 24); ctx.stroke();
    ctx.strokeStyle = 'rgba(155,227,127,0.28)'; ctx.lineWidth = 1.5;
    _rr(ctx, pad + 10, pad + 10, W - (pad + 10) * 2, H - (pad + 10) * 2, 18); ctx.stroke();

    // 3. Header brand & badge prototype
    ctx.textAlign = 'center';
    const topY = isLand ? 62 : isStory ? 112 : 86;
    ctx.fillStyle = '#f3d582';
    ctx.font = `bold ${isLand ? 28 : isStory ? 35 : 33}px Georgia, serif`;
    ctx.fillText('🌍 TERRA GRANUMA · PERADABAN BUMI BARU', W / 2, topY, W - pad * 2 - 48);

    // Pill label prototype
    const pillW = isLand ? 440 : 520, pillH = isLand ? 26 : 34;
    const pillY = topY + (isLand ? 12 : 16);
    ctx.fillStyle = 'rgba(155,227,127,0.14)';
    ctx.strokeStyle = 'rgba(155,227,127,0.45)'; ctx.lineWidth = 1.5;
    _rr(ctx, W / 2 - pillW / 2, pillY, pillW, pillH, pillH / 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#9be37f';
    ctx.font = `bold ${isLand ? 14 : 18}px system-ui, sans-serif`;
    ctx.fillText('LAPORAN DAMPAK PENJAGA · PROTOTYPE LOKAL', W / 2, pillY + pillH * 0.68, pillW - 24);

    // 4. Hero Profil Pemain
    const heroY = isLand ? 114 : isStory ? 195 : 162;
    const heroH = isLand ? 96 : isStory ? 235 : 162;
    const heroX = pad + (isLand ? 28 : 34);
    const heroW = W - heroX * 2;
    const hGr = ctx.createLinearGradient(heroX, heroY, heroX + heroW, heroY + heroH);
    hGr.addColorStop(0, 'rgba(20,66,46,0.88)');
    hGr.addColorStop(1, 'rgba(11,38,27,0.92)');
    ctx.fillStyle = hGr;
    ctx.strokeStyle = 'rgba(243,213,130,0.45)'; ctx.lineWidth = 2;
    _rr(ctx, heroX, heroY, heroW, heroH, 22); ctx.fill(); ctx.stroke();

    // Lencana bulat avatar di kiri hero
    const avR = isLand ? 34 : isStory ? 66 : 52;
    const avX = heroX + (isLand ? 54 : 84);
    const avY = heroY + heroH / 2;
    const avGr = ctx.createRadialGradient(avX - avR * 0.25, avY - avR * 0.25, 4, avX, avY, avR);
    avGr.addColorStop(0, '#fff2bf'); avGr.addColorStop(0.55, '#e5bd5a'); avGr.addColorStop(1, '#7c5916');
    ctx.fillStyle = avGr;
    ctx.beginPath(); ctx.arc(avX, avY, avR, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fff5d1'; ctx.lineWidth = isLand ? 3 : 4; ctx.stroke();
    ctx.font = `${Math.round(avR * 1.05)}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('🌿', avX, avY + 2);
    ctx.textBaseline = 'alphabetic';

    // Teks profil
    const tx = avX + avR + (isLand ? 22 : 30);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold ${isLand ? 34 : isStory ? 52 : 44}px Georgia, serif`;
    ctx.fillText(d.nama.slice(0, 24), tx, heroY + (isLand ? 44 : isStory ? 88 : 66));

    ctx.fillStyle = '#f3d98b';
    ctx.font = `bold ${isLand ? 18 : isStory ? 28 : 24}px system-ui, sans-serif`;
    ctx.fillText(`Tier ${d.tier}  ·  📍 ${d.kota}  ·  🌿 ${_fmtNum(d.poin)} Poin Hijau`, tx, heroY + (isLand ? 74 : isStory ? 136 : 104));

    if (!isLand) {
      const badgeTxt = d.selfMade ? '✨ Self-Made Guardian (Provisional)' : '🧪 Mode Sandbox';
      ctx.fillStyle = d.selfMade ? 'rgba(92,224,139,0.18)' : 'rgba(255,204,102,0.16)';
      ctx.strokeStyle = d.selfMade ? 'rgba(92,224,139,0.5)' : 'rgba(255,204,102,0.45)';
      ctx.lineWidth = 1.5;
      const bw = isStory ? 440 : 380, bh = isStory ? 40 : 34;
      const by = heroY + (isStory ? 160 : 118);
      _rr(ctx, tx, by, bw, bh, bh / 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = d.selfMade ? '#a8f7c4' : '#ffe199';
      ctx.font = `bold ${isStory ? 20 : 17}px system-ui, sans-serif`;
      ctx.fillText(badgeTxt, tx + 18, by + bh * 0.68);
    }

    // 5. Grid 6 Kartu Statistik Dampak Pemain
    const cols = isLand ? 3 : 2;
    const rows = isLand ? 2 : 3;
    const gap = isLand ? 14 : isStory ? 24 : 18;
    const gridX = heroX;
    const gridW = heroW;
    const gridY = heroY + heroH + (isLand ? 16 : isStory ? 34 : 20);
    const footerReserve = isLand ? 78 : isStory ? 275 : 190;
    const gridH = H - gridY - footerReserve;
    const cellW = (gridW - gap * (cols - 1)) / cols;
    const cellH = (gridH - gap * (rows - 1)) / rows;

    d.metrik.forEach((m, idx) => {
      const col = idx % cols, row = Math.floor(idx / cols);
      const cx = gridX + col * (cellW + gap);
      const cy = gridY + row * (cellH + gap);

      // Kartu glassmorphic gelap
      ctx.fillStyle = 'rgba(9, 29, 21, 0.84)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = 1.5;
      _rr(ctx, cx, cy, cellW, cellH, isLand ? 16 : 20);
      ctx.fill(); ctx.stroke();

      // Garis aksen warna di sisi atas kartu
      ctx.fillStyle = m.col;
      _rr(ctx, cx + 18, cy, cellW - 36, isLand ? 4 : 5, 3);
      ctx.fill();

      // Ikon & label
      ctx.textAlign = 'left';
      ctx.fillStyle = m.col;
      ctx.font = `bold ${isLand ? 14 : isStory ? 22 : 18}px system-ui, sans-serif`;
      ctx.fillText(`${m.ik}  ${m.label}`, cx + (isLand ? 18 : 26), cy + (isLand ? 32 : isStory ? 54 : 42));

      // Nilai utama besar
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${isLand ? 30 : isStory ? 56 : 40}px Georgia, serif`;
      ctx.fillText(m.val, cx + (isLand ? 18 : 26), cy + (isLand ? 76 : isStory ? 132 : 98));

      // Keterangan detail bawah
      ctx.fillStyle = '#b9d6c2';
      ctx.font = `${isLand ? 13.5 : isStory ? 22 : 17}px system-ui, sans-serif`;
      ctx.fillText(m.sub, cx + (isLand ? 18 : 26), cy + cellH - (isLand ? 16 : isStory ? 34 : 22));
    });

    // 6. Bar Teknologi Hijau Terpasang (jika ada) + Footer
    const tekY = gridY + gridH + (isLand ? 14 : isStory ? 34 : 18);
    if (!isLand) {
      const barH = isStory ? 76 : 50;
      ctx.fillStyle = 'rgba(17, 54, 38, 0.78)';
      ctx.strokeStyle = 'rgba(155,227,127,0.32)'; ctx.lineWidth = 1.5;
      _rr(ctx, gridX, tekY, gridW, barH, 16); ctx.fill(); ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillStyle = d.tek.length ? '#d8f7e3' : '#a8c9b5';
      ctx.font = `bold ${isStory ? 20 : 16}px system-ui, sans-serif`;
      const tekTxt = d.tek.length ? `⚡ Energi Hijau:  ${d.tek.join('  ·  ')}` : '🌱 Setiap 1 kg sampah yang dipilah & diolah ikut menyelamatkan Bumi';
      ctx.fillText(tekTxt, W / 2, tekY + barH * 0.62, gridW - 36);
    }

    // Footer bersih tanpa PII
    ctx.textAlign = 'center';
    const footY = H - (isLand ? 34 : isStory ? 76 : 56);
    ctx.fillStyle = '#9ec2ad';
    ctx.font = `${isLand ? 15 : isStory ? 22 : 18}px system-ui, sans-serif`;
    ctx.fillText(`${new Date().toISOString().slice(0, 10)}  ·  Chapter I: The Calling of Gaia  ·  Main gratis di ${location.host || 'terragranuma'}`, W / 2, footY - (isLand ? 0 : 28), gridW);
    if (!isLand) {
      ctx.fillStyle = '#f0cf7a';
      ctx.font = `bold ${isStory ? 28 : 22}px Georgia, serif`;
      ctx.fillText('by Sampahku.com', W / 2, footY + 8);
    }
    return c;
  }

  function exportCardPNG(state, sizeKey) {
    const key = sizeKey || cardUI.size || 'story';
    const c = renderAchievementCanvas(state, key);
    const a = document.createElement('a');
    a.download = `terragranuma-dampak-${key}-${Date.now()}.png`;
    a.href = c.toDataURL('image/png');
    a.click();
    const st = document.getElementById('status');
    if (st) st.textContent = `🖼️ Kartu dampak (${key}) diunduh! Siap dibagikan ke Instagram, WhatsApp, atau TikTok.`;
  }

  async function shareCardPNG(state, sizeKey) {
    const key = sizeKey || cardUI.size || 'story';
    const c = renderAchievementCanvas(state, key);
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    const nama = `terragranuma-dampak-${key}-${Date.now()}.png`;
    const file = new File([blob], nama, { type: 'image/png' });
    const d = _kumpulStatKartu(state || {});
    const teks = `Dampakku di Terra Granuma (${d.tier}): ${d.metrik[0].val} sampah dikelola, ${d.metrik[1].val} listrik dari sampah! Ayo bangun peradaban Bumi baru 🌍♻️ ${location.origin}`;
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], text: teks, title: 'Terra Granuma · Laporan Dampak' });
        return;
      }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nama; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    const st = document.getElementById('status');
    if (st) st.textContent = `🖼️ Kartu dampak (${key}) diunduh. Unggah ke Instagram, WhatsApp, atau TikTok untuk dibagikan!`;
  }

  function updateCardPreview(state) {
    const prev = document.getElementById('cardPreview');
    if (!prev || !state) return;
    const src = renderAchievementCanvas(state, cardUI.size);
    prev.width = src.width; prev.height = src.height;
    prev.getContext('2d').drawImage(src, 0, 0);
  }

  // ---- Sheet Renderer for all Feature Freeze modes
  function renderFFSheet(mode, s, meta, closeBtn, back) {
    const st = s.stat || {};
    if (mode === 'energi') {
      const en = s.energy || {};
      const ev = meta.event_aktif || {};
      const gsg = meta.gsg || {};
      return `<div class="sh-head">${back}<h3>⚡ Pusat Energi</h3>${closeBtn}</div>
        <p class="sh-note">Cuaca hari ini: <b>${esc(ev.nama)}</b> — ${esc(ev.efek)} · Batas uji DRES rumah tangga: 100 kW / 200 kWh.</p>
        <div class="grid">
          <div class="card-box"><b>🔥 Biogas dari Sampah Organik</b>
            <small>Stok organik: ${fmtKg(s.organik_g)} · Biogas: ${(en.biogas_m3_x100 / 100).toFixed(2)} m³</small>
            <button class="act" data-a="olah_biogas">Olah 5 kg Organik → Biogas<small>Digester sendiri gratis / mitra 2.500 GC</small></button>
            <button class="act" data-a="jalankan_energi" data-sumber="biogas">Jalankan Genset Biogas (1,2 kWh)<small>Listrik dari sampah (sewa genset mitra 2.000 GC)</small></button>
          </div>
          <div class="card-box"><b>Energi Terbarukan (DRES)</b>
            <small>Baterai: ${en.battery_wh} / ${en.battery_cap_wh} Wh (Terbarukan: ${en.battery_renew_wh} Wh)</small>
            ${(() => {
              const wi = meta.waktu_info || {};
              const malam = !(wi.faktor_surya > 0);
              if (!wi.surya_terpasang_w && !wi.hidro_terpasang_w) return '<small>Belum ada panel surya/mikrohidro. Beli Solar Kit di Pasar → Katalog, lalu baterai terisi sendiri di siang hari.</small>';
              return `<small>${malam ? '🌙 Malam: panel surya istirahat' : '☀️ Siang: panel surya mengisi'} · daya kini ±${(wi.daya_kini_w || 0).toLocaleString('id-ID')} W dari ${((wi.surya_terpasang_w || 0) + (wi.hidro_terpasang_w || 0)).toLocaleString('id-ID')} W terpasang</small>
                <small>Matahari terbit 06.00, terbenam 18.00${wi.hidro_terpasang_w ? '; mikrohidro mengalir 24 jam' : ''}.</small>`;
            })()}
            <small>Rugi baterai tercatat: ${en.battery_loss_wh} Wh (10% round-trip)</small>
            <button class="act" data-a="jalankan_energi" data-sumber="renewable">Salurkan Listrik Terbarukan<small>Hitung provenance tanpa kredit ganda</small></button>
          </div>
          <div class="card-box"><b>📒 Catatan Listrik</b>
            <small>Listrik dari sampah terpakai: <b>${(en.waste_origin_used_wh / 1000).toFixed(2)} kWh</b></small>
            <small>Terbarukan terpakai: <b>${(en.renewable_used_wh / 1000).toFixed(2)} kWh</b></small>
            <small>Target: 1 kWh untuk tier Ascendant · 10 kWh untuk Archon</small>
            <button class="act hint" data-a="audit_energi"><b>✓ Cek Catatan Listrik</b><small>Sudah dicek ${st.audit_energi || 0}×</small></button>
          </div>
        </div>`;
    }

    if (mode === 'katalog') {
      // Pasar map (Evaluasi 4): each kiosk shows the catalogue locked to its own kind/categories
      const kios = window.TN_KIOS || null;
      if (kios && catState.kios !== kios.id) Object.assign(catState, { kios: kios.id, kind: kios.kind, cat: kios.cat, page: 1, q: '', active: kios.active !== false, data: null, loading: false });
      if (!kios && catState.kios) Object.assign(catState, { kios: null, cat: '', page: 1, data: null, loading: false });
      if (!catState.data && !catState.loading) loadCatalog();
      const d = catState.data;
      const stats = (d && d.stats) || meta.catalog_stats || {};
      const listHtml = !d ? '<p class="sh-note">Memuat katalog canonical…</p>' : d.items.map(it => {
        if (it.catalog_kind === 'machine') {
          const isAct = it.harga_gc > 0;   // Evaluasi 30 Nov #5: everything with a price can be bought
          const img = window.TN_MESIN ? window.TN_MESIN.ikon(it.nama, it.category) : '';
          return `<div class="card-box alat-card ${isAct ? '' : 'locked-box'}">
            <div class="alat-top"><img src="${img}" alt=""><div><b>${esc(it.nama)}</b>
            <small>${esc(it.category)} · ${['', 'skala rumah', 'skala usaha kecil', 'skala industri', 'skala industri besar'][it.f_stage] || 'tahap ' + it.f_stage}</small>
            <small>💰 ${fmtGC(it.harga_gc)} · 📦 ${esc(it.kapasitas)}</small></div></div>
            <div class="alat-fungsi">⚙️ Proses: <b>${esc(it.fungsi)}</b></div>
            ${isAct && it.efek ? `<ul class="efek">${it.efek.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
            ${isAct && it.harga_gc > 0 ? `<div class="menu-row" style="margin-top:4px">
              <button class="act" data-a="beli_mesin" data-mid="${esc(it.id)}" data-harga="${it.harga_gc}" data-nama="${esc(it.nama)}">🛒 Beli<small>${/angkut/i.test((it.efek || [])[0] || '') ? 'Dipakai di menu Angkut' : 'Langsung tampil di lahan'}</small></button>
              <button class="act" data-a="sewa_mesin" data-mid="${esc(it.id)}" data-nama="${esc(it.nama)}">⏱️ Sewa 24 jam</button>
            </div>` : `<small>📘 Aset starter / referensi · tidak diperjualbelikan</small>`}
          </div>`;
        }
        if (it.catalog_kind === 'material') {
          return `<div class="card-box ${it.hazardous ? 'locked-box' : ''}">
            <b>${esc(it.nama)}</b>
            <small>${esc(it.category)} (${esc(it.unit)}) · Output: ${esc(it.output_id)} (${it.yield_pct}%)</small>
            <small>Bank: ${fmtGC(it.bank_gc)} · Pengepul: ${fmtGC(it.pengepul_gc)} · Bandar: ${fmtGC(it.bandar_gc)}</small>
            ${it.hazardous ? `<small>⚠️ B3/Khusus · Biaya disposal ${fmtGC(it.disposal_fee)}</small>` : ''}
          </div>`;
        }
        if (it.catalog_kind === 'crop') {
          return `<div class="card-box"><b>${it.rare ? '✨ ' : '🌱 '}${esc(it.nama)}${it.rare ? ' (langka)' : ''}</b>
            <small>Tumbuh ${it.detik} dtk · Hasil ${it.hasil_g} g · ${fmtGC(it.gc_per_kg)}/kg · +${it.vitality} Vit</small>
            <button class="act" data-a="beli_benih" data-crop="${esc(it.id)}">Beli Benih (${fmtGC(it.benih_gc)})</button>
          </div>`;
        }
        return `<div class="card-box"><b>${esc(it.nama)}</b>
          <small>${fmtGC(it.harga_gc)}/${esc(it.unit)} · +${it.vitality} Vitalitas (${esc(it.group)})</small>
          <button class="act" data-a="beli_pangan" data-food="${esc(it.id)}">Beli 1 ${esc(it.unit)}</button>
        </div>`;
      }).join('');
      if (kios) return `<div class="sh-head">${back}<h3>${kios.judul}</h3>${closeBtn}</div>${kios.atas || ''}
        <div class="menu-row" style="margin:0 0 8px">
          <input id="catSearch" placeholder="Cari di kios ini…" value="${esc(catState.q)}" style="flex:2;min-width:140px;background:#0b1d14;border:1px solid #4d7a5c;border-radius:8px;padding:6px 10px">
          ${kios.kind === 'machine' ? `<button type="button" id="catActiveOnly">${catState.active ? '✓ Yang bisa dibeli' : 'Semua (termasuk referensi)'}</button>` : ''}
        </div>
        <div class="grid">${listHtml}</div>
        ${d && d.pages > 1 ? `<div class="menu-row"><button type="button" id="catPrev" ${d.page <= 1 ? 'disabled' : ''}>‹ Sebelumnya</button><button type="button" disabled>Hal ${d.page} / ${d.pages}</button><button type="button" id="catNext" ${d.page >= d.pages ? 'disabled' : ''}>Berikutnya ›</button></div>` : ''}`;
      return `<div class="sh-head">${back}<h3>📚 Ensiklopedia &amp; Pasar Katalog</h3>${closeBtn}</div>
        <p class="sh-note">Total canonical: <b>${stats.materials_total || 282}</b> material, <b>${stats.machines_rows || 307}</b> mesin (${stats.machines_canonical || 288} canonical + ${stats.machines_aliases || 19} alias), <b>15</b> tanaman, <b>4</b> pangan pokok. Mesin tanpa resep tervalidasi terkunci aman.</p>
        <div class="menu-row" style="margin:0 0 8px">
          <select id="catKind"><option value="machine" ${catState.kind === 'machine' ? 'selected' : ''}>Mesin &amp; Energi (307)</option><option value="material" ${catState.kind === 'material' ? 'selected' : ''}>Material &amp; Produk (282)</option><option value="crop" ${catState.kind === 'crop' ? 'selected' : ''}>Benih 15 Tanaman</option><option value="food" ${catState.kind === 'food' ? 'selected' : ''}>Pangan Pokok NPC</option></select>
          <input id="catSearch" placeholder="Cari nama / ID…" value="${esc(catState.q)}" style="flex:2;min-width:140px;background:#0b1d14;border:1px solid #4d7a5c;border-radius:8px;padding:6px 10px">
          ${d && (d.categories || []).length ? `<select id="catCat"><option value="">Semua kategori</option>${d.categories.map(c => `<option value="${esc(c)}" ${catState.cat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>` : ''}
          <button type="button" id="catActiveOnly">${catState.active ? '✓ Bisa dibeli saja' : 'Semua (termasuk referensi)'}</button>
        </div>
        <div class="grid">${listHtml}</div>
        ${d ? `<div class="menu-row"><button type="button" id="catPrev" ${d.page <= 1 ? 'disabled' : ''}>‹ Sebelumnya</button><button type="button" disabled>Hal ${d.page} / ${d.pages} (${d.total} item)</button><button type="button" id="catNext" ${d.page >= d.pages ? 'disabled' : ''}>Berikutnya ›</button></div>` : ''}`;
    }

    if (mode === 'radio') {
      muat().then(() => { const sh = document.querySelector('[data-radio-list]'); if (MUSIK.radio.length && sh && sh.dataset.radioList === '0') window.renderSheet && window.renderSheet(); });
      const c = radio.cur, on = radio.playing;
      const daftar = src => MUSIK[src].map(t => {
        const aktif = c && radio.sumber === src && c.id === t.id;
        return `<button type="button" class="act ${aktif ? 'hint' : ''}" data-radio="lagu" data-src="${src}" data-val="${esc(t.id)}"><b>${aktif && on ? '🔊' : src === 'tema' ? '⭐' : '🎤'} ${esc(t.judul)}</b><small>${esc(t.artis || 'Ukolabs')} · ${fmtDur(t.durasi || 0)}</small></button>`;
      }).join('');
      return `<div class="sh-head">${back}<h3>📻 Gaia Radio</h3>${closeBtn}</div>
        <div class="card-box" data-radio-list="${MUSIK.radio.length ? 1 : 0}" style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
          <div style="font-size:34px">${on ? '🎶' : '📻'}</div>
          <div style="flex:1;min-width:160px"><small>${on && c ? 'Sedang diputar' : 'Radio mati · musik latar tetap berjalan'}</small><br><b>${on && c ? esc(c.judul) : 'Tekan ▶ untuk memutar radio'}</b>${on && radio.terblokir ? '<br><small>Ketuk layar sekali agar suara diizinkan browser.</small>' : ''}</div>
          <div style="display:grid;grid-template-columns:1fr 2fr 1fr;gap:6px;width:100%">
            <button type="button" data-radio="prev" aria-label="Lagu sebelumnya" ${c ? '' : 'disabled'}>⏮</button>
            <button type="button" data-radio="toggle">${on ? '⏹ Stop Radio' : '▶ Putar Radio'}</button>
            <button type="button" data-radio="next" aria-label="Lagu berikutnya">⏭</button>
          </div>
        </div>
        <div class="menu-row"><button type="button" data-radio="acak">${radio.acak ? '🔀 Urutan: Acak' : '🔁 Urutan: Berurutan'}</button></div>
        <label class="sh-note" style="display:flex;align-items:center;gap:8px">🔉 Volume radio <input type="range" id="radioVol" min="0" max="1" step="0.05" value="${radio.vol}" style="flex:1"> 🔊</label>
        ${MUSIK.tema.length ? `<h4 class="sh-sub">⭐ Lagu Tema</h4><div class="grid">${daftar('tema')}</div>` : ''}
        <h4 class="sh-sub">🎤 Lagu Radio (${MUSIK.radio.length})</h4><div class="grid">${daftar('radio') || '<p class="sh-note">Memuat daftar lagu…</p>'}</div>
        <p class="sh-note">Semua lagu karya Ukolabs untuk Terra Granuma. Musik latar mengikuti tempat (Lahan &amp; Pasar) dan bisa dimatikan dengan tombol 🎵; saat radio diputar, musik latar berhenti sebentar.</p>`;
    }

    if (mode === 'jurnal') {
      const j = (s.journal || []).slice().reverse();
      const sz = cardUI.size || 'story';
      const maxH = sz === 'story' ? 320 : sz === 'square' ? 280 : 210;
      setTimeout(() => updateCardPreview(s), 0);
      return `<div class="sh-head">${back}<h3>📖 Jurnal &amp; Kartu Pencapaian</h3>${closeBtn}</div>
        <p class="sh-note">Bagikan laporan dampakmu ke Instagram, WhatsApp, atau TikTok (otomatis tanpa data pribadi/email):</p>
        <div class="menu-row" style="margin-top:0;margin-bottom:8px">
          <button type="button" data-card-size="story" class="${sz === 'story' ? 'act' : ''}">📱 Story 9:16</button>
          <button type="button" data-card-size="square" class="${sz === 'square' ? 'act' : ''}">🖼️ Square 1:1</button>
          <button type="button" data-card-size="landscape" class="${sz === 'landscape' ? 'act' : ''}">🖥️ Landscape</button>
        </div>
        <div style="display:flex;justify-content:center;padding:10px;background:rgba(6,18,13,.65);border:1px solid rgba(232,197,110,.3);border-radius:14px;margin-bottom:10px">
          <canvas id="cardPreview" style="max-width:100%;max-height:${maxH}px;width:auto;height:auto;border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.45)"></canvas>
        </div>
        <div class="menu-row" style="margin-top:0;margin-bottom:12px">
          <button type="button" data-card-share="${sz}" class="act hint">📤 Bagikan ke Sosmed</button>
          <button type="button" data-card="${sz}" class="act">⬇️ Unduh PNG</button>
          <button type="button" data-act="replay_opening">🎬 Tonton Ulang Opening</button>
        </div>
        <h4 class="sh-sub">Catatan Perjalanan (${j.length})</h4>
        ${j.length ? j.map(it => `<div class="card-box" style="margin-bottom:6px"><b>${esc(it.title)}</b><small>${esc(it.subtitle)}</small></div>`).join('') : '<p class="sh-note">Belum ada tonggak tercatat. Selesaikan misi GT01 atau PR01!</p>'}`;
    }

    if (mode === 'knowledge') {   // Evaluasi setelah deploy 4 #5: practical tutorials (B3 kept)
      const bab = (ik, judul, ringkas, isi, buka) => `<details class="card-box tut" ${buka ? 'open' : ''}><summary><b>${ik} ${judul}</b><small>${ringkas}</small></summary>${isi}</details>`;
      const langkah = arr => `<ol class="tut-ol">${arr.map(x => `<li>${x}</li>`).join('')}</ol>`;
      const poin = arr => `<ul class="tut-ul">${arr.map(x => `<li>${x}</li>`).join('')}</ul>`;
      const game = t => `<p class="tut-game">🎮 <b>Di Terra Granuma:</b> ${t}</p>`;
      return `<div class="sh-head">${back}<h3>🎓 Pusat Pengetahuan</h3>${closeBtn}</div>
        <p class="sh-note">Panduan praktis mengolah sampah di rumah. Ketuk judul untuk membuka. Prinsip dasarnya: <b>kurangi → pakai ulang → pilah → olah</b>, dan tidak ada sampah yang benar-benar hilang.</p>
        <div class="grid tut-grid">
        ${bab('🌱', 'Membuat Kompos yang Baik', 'Sisa dapur & daun → pupuk dalam 4–8 minggu', `
          <h5>Bahan</h5>
          ${poin(['<b>Hijau (kaya nitrogen):</b> sisa sayur & buah, ampas kopi/teh, potongan rumput segar.',
                  '<b>Cokelat (kaya karbon):</b> daun kering, ranting kecil, serbuk gergaji, kardus/kertas tanpa tinta mengilap.',
                  'Perbandingan kira-kira <b>1 bagian hijau : 2–3 bagian cokelat</b> (volume). Terlalu banyak hijau = bau busuk; terlalu banyak cokelat = lama matang.'])}
          <h5>Langkah</h5>
          ${langkah(['Siapkan wadah berlubang (komposter, keranjang Takakura, ember bolong, atau lubang tanah) di tempat teduh.',
                     'Cacah bahan sekecil 2–5 cm agar cepat terurai.',
                     'Susun berlapis: cokelat di dasar, lalu hijau, lalu tutup lagi dengan cokelat. Tambahkan segenggam tanah atau kompos lama sebagai “starter” mikroba.',
                     'Jaga kelembapan seperti spons diperas: digenggam terasa basah tapi tidak menetes (sekitar 40–60%).',
                     'Aduk/balik tumpukan seminggu sekali agar mendapat udara. Tumpukan yang sehat terasa hangat (50–65 °C) di minggu-minggu awal.',
                     'Kompos matang dalam 4–8 minggu: warnanya cokelat kehitaman, gembur, berbau seperti tanah hutan, dan tidak panas lagi. Ayak sebelum dipakai.'])}
          <h5>Jangan dimasukkan</h5>
          ${poin(['Daging, tulang, ikan, susu dan minyak (mengundang tikus & bau).', 'Kotoran hewan peliharaan, tanaman berpenyakit, plastik “biodegradable” yang tidak jelas.'])}
          <h5>Masalah umum</h5>
          ${poin(['<b>Bau busuk/basah</b> → tambah bahan cokelat dan aduk.', '<b>Kering & tidak terurai</b> → percikkan air, tambah bahan hijau.', '<b>Banyak lalat</b> → tutup sisa dapur dengan lapisan daun/tanah.'])}
          <p class="tut-alt">Alternatif: <b>maggot BSF</b> (larva lalat tentara hitam) mengurai sisa makanan sangat cepat dan larvanya jadi pakan ternak; <b>biopori</b> untuk halaman sempit.</p>
          ${game('2 kg organik → 1 kg kompos + 0,9 kg uap/air + 0,1 kg residu. Kompos dipakai di Kebun agar tanaman cepat tumbuh, atau dijual.')}`, true)}
        ${bab('♻️', 'Mengolah Plastik dengan Benar', 'Kenali jenis, bersihkan, setor, jangan dibakar', `
          <h5>Kenali kode segitiga di kemasan</h5>
          <table class="tbl tut-tbl"><tr><th>Kode</th><th>Jenis</th><th>Contoh</th><th>Daur ulang</th></tr>
            <tr><td>1</td><td>PET</td><td>Botol air mineral</td><td>✅ Mudah</td></tr>
            <tr><td>2</td><td>HDPE</td><td>Botol sampo, galon tutup</td><td>✅ Mudah</td></tr>
            <tr><td>3</td><td>PVC</td><td>Pipa, kabel</td><td>⚠️ Sulit</td></tr>
            <tr><td>4</td><td>LDPE</td><td>Kantong kresek, plastik wrap</td><td>🟡 Terbatas</td></tr>
            <tr><td>5</td><td>PP</td><td>Gelas plastik, wadah makanan, tutup botol</td><td>✅ Mudah</td></tr>
            <tr><td>6</td><td>PS</td><td>Styrofoam, sendok plastik</td><td>⚠️ Sulit</td></tr>
            <tr><td>7</td><td>Lainnya</td><td>Saset berlapis (multilayer)</td><td>❌ Sangat sulit</td></tr></table>
          <h5>Langkah di rumah</h5>
          ${langkah(['Kurangi dulu: bawa tas belanja, botol minum, dan wadah sendiri.',
                     'Kosongkan dan bilas sisa isi; keringkan agar tidak berjamur.',
                     'Lepas tutup dan label jika berbeda jenis, lalu pipihkan botol agar hemat tempat.',
                     'Kumpulkan per jenis (PET, HDPE, PP, kresek) lalu setor ke bank sampah atau pengepul.',
                     'Plastik saset/multilayer: kumpulkan terpisah untuk program khusus atau ecobrick (ecobrick hanya penyimpanan, bukan solusi akhir).'])}
          <h5>Cara industri kecil mengolahnya</h5>
          ${poin(['Dicacah → dicuci → dikeringkan → dilelehkan menjadi <b>pelet</b> bahan baku baru.', 'Atau dipres panas menjadi papan, pot, dan barang pakai lain.'])}
          <p class="tut-warn">🔥 <b>Jangan membakar plastik.</b> Asapnya mengandung dioksin dan partikel berbahaya bagi paru-paru.</p>
          ${game('1 kg plastik terpilah → pelet plastik atau pot daur ulang (850 g, sisanya uap terkendali & residu). Pencacah menaikkan hasilnya.')}`)}
        ${bab('📄', 'Kertas & Kardus', 'Kering dan bersih bernilai jual', `
          ${langkah(['Pisahkan kertas yang kering dan bersih: HVS, koran, majalah, kardus.', 'Lipat atau pipihkan kardus, lepas selotip sebisanya.', 'Kertas berminyak/basah (bungkus gorengan, tisu) masukkan ke kompos, bukan daur ulang.', 'Struk belanja (kertas termal) dan kertas berlapis plastik/foil masuk residu.'])}
          ${game('Kertas terpilah dijual ke Pasar atau dipajang di lapak Alun-alun.')}`)}
        ${bab('🥫', 'Logam & Kaca', 'Bisa didaur ulang berulang-ulang', `
          ${langkah(['Bilas kaleng minuman/makanan, lalu pipihkan.', 'Aluminium (kaleng minuman) bernilai paling tinggi: kumpulkan terpisah.', 'Botol & toples kaca: lepas tutup, bilas. Kaca pecah dibungkus koran tebal dan diberi tulisan “KACA PECAH”.', 'Setor ke bank sampah atau pengepul logam/kaca.'])}`)}
        ${bab('🔥', 'Biogas dari Sampah Organik', 'Gas untuk memasak & listrik', `
          ${poin(['Sisa makanan dan kotoran ternak dimasukkan ke <b>digester</b> tertutup (tanpa udara).', 'Bakteri menghasilkan gas metana yang bisa dipakai memasak atau menyalakan genset.', 'Ampas (slurry) keluaran digester adalah pupuk cair yang baik.', 'Pastikan pipa tidak bocor dan jauhkan dari api terbuka.'])}
          ${game('Olah organik menjadi biogas di Pusat Energi, lalu nyalakan genset untuk listrik dari sampah.')}`)}
        ${bab('🧺', 'Sampah Lainnya', 'Minyak jelantah, tekstil, residu', `
          ${poin(['<b>Minyak jelantah:</b> jangan dibuang ke saluran air. Saring, simpan di botol, setor ke pengumpul (diolah menjadi biodiesel atau sabun).',
                  '<b>Pakaian & kain:</b> donasikan yang masih layak; sisanya jadi lap, perca, atau isian bantal.',
                  '<b>Residu</b> (popok, pembalut, saset kotor, puntung rokok): kurangi pemakaiannya, kemas rapat, buang ke tempat sampah residu agar ditangani pengolahan berizin.',
                  '<b>Barang besar</b> (kasur, furnitur): perbaiki, jual bekas, atau serahkan ke pengolah daur ulang.'])}`)}
        ${bab('☣️', 'Penanganan Limbah B3', 'Wajib lewat pengolah berizin', `
          ${poin(['Contoh B3 rumah tangga: <b>baterai bekas, lampu neon/TL, elektronik rusak, obat kedaluwarsa, kaleng aerosol, wadah pestisida & cairan pembersih keras</b>, serta limbah medis seperti jarum suntik.',
                  'Jangan dicampur ke gerobak atau pengolahan umum, jangan dibakar, jangan dikubur, jangan dibuang ke saluran air.',
                  'Simpan dalam wadah tertutup dan berlabel, jauh dari jangkauan anak-anak, di tempat kering.',
                  'Serahkan ke dropbox/pengumpul B3 resmi atau fasilitas pengolah limbah B3 berizin.'])}
          ${game('Fraksi B3 hasil pilah disimpan terpisah. Setelah terkumpul minimal 5 kg, petugas B3 berizin datang menjemputnya.')}`)}
        ${bab('📚', 'Kamus Istilah & Singkatan', 'Arti BHI, DRES, B3, GC, GT01 dan singkatan lain di game', `
          <input type="search" id="kmsGame" class="kms-cari-g" placeholder="🔎 Cari istilah, misalnya: listrik, BHI…" autocomplete="off" aria-label="Cari istilah">
          ${(window.TN_ISTILAH || []).map(g => `<div class="kms-gg"><h5>${g.ik} ${g.judul}</h5>${g.isi.map(x =>
            `<div class="kms-ig" data-cari="${esc((x.k + ' ' + x.p + ' ' + x.a).toLowerCase())}"><b>${esc(x.k)}</b> <i>${esc(x.p)}</i><br><small>${esc(x.a)}</small></div>`).join('')}</div>`).join('')}
          <p class="sh-note" id="kmsGameKosong" hidden>Istilah tidak ditemukan.</p>`)}
        ${bab('🌍', 'Prinsip Terra Granuma', 'Tidak ada sampah yang hilang', `
          ${poin(['Semua sampah berakhir menjadi produk olahan, uap/air terkendali, residu, B3 berizin, atau tumpukan TPA. Catatan gudang selalu cocok.',
                  'Angka 1 GC ≈ Rp1 hanya skala edukasi simulasi, bukan uang tunai.'])}`)}
        </div>`;
    }

    if (mode === 'karma') {   // Evaluasi setelah deploy 4 #3: what Karma is and how to keep it low
      const k = Number(s.karma || 0), src = meta.karma_sumber || [];
      const KT = meta.karma_tingkat, KS = meta.karma_tingkat_semua || [];
      const lv = KT ? [KT.ik, KT.nama, KT.warna] : k < 10 ? ['🌿', 'Bersih', '#5aa04a'] : k < 25 ? ['🍃', 'Ringan', '#9ac43a'] : k < 50 ? ['⚠️', 'Waspada', '#e0b030'] : k < 75 ? ['🔶', 'Berat', '#e07a30'] : ['🔴', 'Kritis', '#d9443a'];
      const tr = (meta.karma_turun || {});
      return `<div class="sh-head">${back}<h3>☯️ Karma Bumi</h3>${closeBtn}</div>
        <div class="card-box" style="display:flex;align-items:center;gap:14px">
          <div style="font-size:40px">${lv[0]}</div>
          <div style="flex:1"><b style="font-size:22px">${k.toLocaleString('id-ID')}% · ${lv[1]}</b>
            <div class="kbar"><i style="width:${Math.min(100, k)}%;background:${lv[2]}"></i><span style="left:25%"></span><span style="left:50%"></span><span style="left:75%"></span></div>
            <small>Makin <b>rendah</b> makin baik. Gaia memperhatikannya.</small></div>
        </div>
        ${KS.length ? `<h4 class="sh-sub">⚖️ Akibat karma pada permainanmu</h4>
        <div style="overflow-x:auto"><table class="tbl"><tr><th>Tingkat</th><th>Karma</th><th>Harga jual</th><th>Tenaga pulih</th><th>Suasana</th></tr>
        ${KS.map((t, i) => `<tr${KT && KT.id === t.id ? ' style="background:rgba(255,224,102,.16);font-weight:700"' : ''}><td>${t.ik} ${esc(t.nama)}${KT && KT.id === t.id ? ' (kamu)' : ''}</td><td>${t.min}–${KS[i + 1] ? KS[i + 1].min - 1 : 100}%</td><td style="color:${t.harga_pct > 0 ? '#7bd88f' : t.harga_pct < 0 ? '#ff9a8a' : 'inherit'}">${t.harga_pct > 0 ? '+' : ''}${t.harga_pct}%</td><td>+1% tiap ${String(t.pulih_detik / 60).replace('.', ',')} mnt</td><td><small>${esc(t.desk)}</small></td></tr>`).join('')}</table></div>` : ''}
        <p class="sh-note"><b>Apa itu karma?</b> Karma adalah beban yang kamu tinggalkan pada Bumi: sampah yang dibiarkan bocor ke alam. Karma mulai dari 0% dan <b>hanya naik saat kamu sedang bermain</b>; tidak bertambah ketika kamu offline.</p>
        <h4 class="sh-sub">📈 Yang sedang menaikkan karma</h4>
        ${src.length ? `<div class="grid">${src.map(x => `<div class="card-box"><b>${esc(x.teks)}</b><small>+${String(x.per_jam).replace('.', ',')}% per jam bermain</small></div>`).join('')}</div>` : '<p class="sh-note">✅ Tidak ada. Lahan dan sungaimu terjaga, karma tidak bertambah.</p>'}
        <h4 class="sh-sub">⬆️ Karma naik bila…</h4>
        <div class="grid">
          <div class="card-box"><b>🌊 Banjir</b><small>Sampah di hilir sungai mencapai ${meta.banjir_ambang || 4} tumpukan: +6% per jam.</small></div>
          <div class="card-box"><b>🗑️ Sampah tersangkut di hilir</b><small>+0,8% per jam untuk setiap tumpukan di ujung kanan sungai.</small></div>
          <div class="card-box"><b>🍂 Lahan kotor</b><small>Lebih dari 10 sampah berserakan di sekitar lahan: +0,3% per jam untuk setiap sampah di atas batas itu.</small></div>
        </div>
        <h4 class="sh-sub">⬇️ Cara menurunkan karma</h4>
        <div class="grid">
          <div class="card-box"><b>Angkat sampah di hilir sungai</b><small>−0,3% per tumpukan</small></div>
          <div class="card-box"><b>Amankan sampah terapung di sungai</b><small>−0,1% per sampah</small></div>
          <div class="card-box"><b>Pungut sampah & pilah</b><small>−0,05% setiap kali</small></div>
          <div class="card-box"><b>Olah menjadi kompos, pelet, atau pot</b><small>−0,1% setiap batch</small></div>
          <div class="card-box"><b>Serahkan limbah B3 ke petugas berizin</b><small>−1% setiap penjemputan</small></div>
        </div>
        <p class="sh-note">💡 Peringatan muncul saat karma mencapai 50% dan 75%. Karma tidak bisa dihapus dengan membeli Gaia Coin; hanya kerja nyata yang menurunkannya.</p>`;
    }

    if (mode === 'leaderboard') {
      if (!lbState.data) loadLeaderboard();
      const d = lbState.data;
      const baris = r => `<tr${r.anda ? ' style="background:rgba(255,224,102,.18);font-weight:700"' : ''}><td>${r.rank}</td><td>${esc(r.nama)}${r.anda ? ' (Anda)' : ''}</td><td>${esc(r.kota)}</td><td>${esc(r.tier)}</td><td><b>${Number(r.score).toLocaleString('id-ID')}</b></td><td>${r.self_made ? '🌿 Ya' : '🧪 Sandbox'}</td></tr>`;
      return `<div class="sh-head">${back}<h3>🏆 Peringkat Pemain</h3>${closeBtn}</div>
        <p class="sh-note">Peringkat semua pemain beta, diperbarui tiap menit${d ? ` · ${d.total} pemain` : ''}. Hanya nama karakter, kota, dan tier yang tampil; email tidak pernah ditampilkan.</p>
        ${d ? `<select id="lbSelect" style="width:100%;min-height:40px;background:#0b1d14;border:1px solid #4d7a5c;border-radius:8px;padding:6px;margin-bottom:10px">${d.boards.map(b => `<option value="${esc(b.id)}" ${b.id === d.board ? 'selected' : ''}>${esc(b.title)} — ${esc(b.metric)}</option>`).join('')}</select>
        <div style="overflow-x:auto"><table class="tbl"><tr><th>#</th><th>Pemain</th><th>Kota</th><th>Tier</th><th>${esc(d.metric)}</th><th>Self-Made</th></tr>
        ${d.rows.map(baris).join('')}${d.saya ? `<tr><td colspan="6" style="text-align:center">…</td></tr>${baris(d.saya)}` : ''}</table></div>
        ${d.rows.length ? '' : '<p class="sh-note">Belum ada pemain di peringkat.</p>'}` : '<p class="sh-note">Memuat peringkat…</p>'}`;
    }

    if (mode === 'sandbox_store') {
      if (!window.TN_IS_ADMIN) return `<div class="sh-head">${back}<h3>🧪 Toko GC Sandbox</h3>${closeBtn}</div><p class="sh-note">Toko uji ini hanya untuk admin.</p>`;
      const pkgs = meta.sandbox_packages || [];
      return `<div class="sh-head">${back}<h3>🧪 Toko GC (SANDBOX LOKAL)</h3>${closeBtn}</div>
        <p class="sh-note"><b>Pay to Build, Play to Achieve:</b> Mode uji lokal tanpa uang nyata. Top-up sandbox hanya menambah GC ekonomi, <b>TIDAK</b> memberi XP, lencana, atau status God, dan menandai akun keluar dari jalur Self-Made provisional.</p>
        <div class="grid">${pkgs.map(p => `<div class="card-box"><b>${esc(p.nama)}</b><small>${fmtGC(p.gc)} · Simulasi Rp ${p.idr.toLocaleString('id-ID')}</small>
          <button class="act warn" data-a="sandbox_topup" data-sku="${esc(p.sku)}">Uji Kredit Sandbox</button></div>`).join('')}</div>`;
    }

    if (mode === 'dukung') {   // donation page shown to players (5 Dec 2026: friendlier tiers + clear steps)
      const u = meta.support_urls || {};
      // "Other amount" only makes sense for a pay-what-you-want link: hide it when admin set a fixed tier link or an old dead slug
      const lainSah = !!u.support_url && !(u.donasi || []).some(d => d.url === u.support_url) && !/Donasi-Terra-Nova-Granuma-Rp\d{2,3}\.000/.test(u.support_url);
      const TINGKAT = [
        ['🌱', 'Bibit', 'Sapaan kecil yang berarti besar'],
        ['🌿', 'Tunas', 'Bantu Terra Granuma terus tumbuh'],
        ['🌳', 'Pohon', 'Paling banyak dipilih donatur'],
        ['🌏', 'Hutan', 'Penjaga bumi sejati'],
      ];
      const kartu = (u.donasi || []).map((d, i) => { const [ik, nm, ket] = TINGKAT[Math.min(i, TINGKAT.length - 1)];
        return `<a class="dn-kartu ${i === 2 ? 'pop' : ''}" href="${esc(d.url)}" target="_blank" rel="noopener noreferrer">
          ${i === 2 ? '<span class="dn-pita">⭐ Favorit</span>' : ''}<span class="dn-ik">${ik}</span><b class="dn-nm">${nm}</b>
          <span class="dn-rp">Rp ${Number(d.idr).toLocaleString('id-ID')}</span><small>${ket}</small><span class="dn-cta">Dukung ➜</span></a>`; }).join('');
      return `<div class="sh-head">${back}<h3>💚 Dukung TERRA GRANUMA</h3>${closeBtn}</div>
        <div class="dn-hero"><div class="dn-daun" aria-hidden="true">🌍</div>
          <div><h4>Bantu kami menjaga bumi digital ini tetap hidup</h4>
          <p>Terra Granuma gratis dimainkan. Dukunganmu membantu biaya server dan pengembangan konten edukasi pengelolaan sampah.</p></div></div>
        ${kartu ? `<div class="dn-grid">${kartu}</div>` : ''}
        ${lainSah ? `<a class="dn-lain" href="${esc(u.support_url)}" target="_blank" rel="noopener noreferrer">💝 Nominal lain, sesuai keinginanmu ➜</a>` : ''}
        ${!kartu && !lainSah ? '<button class="act" disabled>Segera Hadir (tautan belum diatur)</button>' : ''}
        <div class="dn-langkah">
          <div><span>1</span><b>Pilih nominal</b><small>Halaman pembayaran Mayar terbuka di tab baru</small></div>
          <div><span>2</span><b>Bayar dengan mudah</b><small>QRIS, e-wallet, atau transfer bank</small></div>
          <div><span>3</span><b>Terima Gaia Coin</b><small>Admin mengirim GC terima kasih ke akunmu</small></div>
        </div>
        <p class="dn-penting">📧 Saat membayar, pakai <b>email yang sama dengan akun game</b>-mu agar GC terima kasih bisa dikirim ke akun yang tepat.</p>
        <p class="sh-note">Dukungan bersifat sukarela. GC terima kasih tidak memberi XP, lencana, atau status Gaia's Chosen, dan tidak bernilai uang (lihat <a href="/kebijakan" target="_blank" rel="noopener">Syarat &amp; Privasi</a>).</p>
        <div class="card-box"><b>🤝 Kemitraan &amp; Sponsor Edukasi</b><small>Label sponsor wajib jelas; sponsor tidak pernah memengaruhi fakta edukasi atau peringkat.</small>
          ${u.sponsor_contact_url ? `<a href="${esc(u.sponsor_contact_url)}" target="_blank" rel="noopener noreferrer"><button class="act">Hubungi Sponsor</button></a>` : '<button class="act" disabled>Segera Hadir (kontak belum diatur)</button>'}</div>`;
    }

    if (mode === 'sponsor') {
      if (!spon.pub) loadSponsor();
      if (!evt.pub) loadEvent();
      const L = spon.pub || [], EV = evt.pub || [];
      const kontak = (meta.support_urls || {}).sponsor_contact_url;
      return `<div class="sh-head">${back}<h3>🤝 Mitra Hijau Terra Granuma</h3>${closeBtn}</div>
        <p class="sh-note">Perusahaan dan lembaga yang mendukung gerakan pengelolaan sampah di Terra Granuma.</p>
        ${EV.length ? `<h4 class="sh-sub">🎉 Event bonus yang sedang berlangsung</h4><div class="grid">${EV.map(x => `<div class="card-box spon-card"><img src="${esc(x.logo)}" alt="Logo ${esc(x.sponsor)}"><b>${esc(x.judul)}</b>
          <small>bersama <b>${esc(x.sponsor)}</b></small><small>🎁 ${esc(x.label)}</small>${x.deskripsi ? `<small>${esc(x.deskripsi)}</small>` : ''}<small>Berakhir ${tglPendek(x.selesai)}</small></div>`).join('')}</div>`
          : '<p class="sh-note">Belum ada event bonus. Nantikan event dari para Mitra Hijau!</p>'}
        ${!spon.pub ? '<p class="sh-note">Memuat…</p>' : L.length ? `<div class="grid">${L.map(x => `<div class="card-box spon-card">
          <img src="${esc(x.logo)}" alt="Logo ${esc(x.nama)}" loading="lazy"><b>${esc(x.nama)}</b>${x.tagline ? `<small>${esc(x.tagline)}</small>` : ''}
          ${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="sponsored noopener noreferrer"><button type="button" class="act">🌐 Kunjungi</button></a>` : ''}</div>`).join('')}</div>`
          : '<p class="sh-note">Belum ada Mitra Hijau. Slot terbatas.</p>'}
        <div class="card-box"><b>Ingin perusahaanmu tampil di sini?</b><small>Brand tampil di baliho Alun-alun, daftar Mitra Hijau, halaman depan, dan event bonus bersponsor di dalam game selama masa kerja sama. Slot terbatas.</small>
          ${kontak ? `<a href="${esc(kontak)}" target="_blank" rel="noopener noreferrer"><button type="button" class="act">📩 Hubungi Kami</button></a>` : '<small>Hubungi tim Sampahku.com.</small>'}</div>`;
    }

    if (mode === 'admin') {
      if (!adminState.data) loadAdmin();
      const d = adminState.data;
      const c = (d && d.config) || {};
      if (d && !d.is_admin) {
        return `<div class="sh-head">${back}<h3>🛠️ Admin Config</h3>${closeBtn}</div>
          <div class="lock-box"><b>🔒 Khusus akun pemilik</b><p>Pengaturan global (modal awal, pengali harga, tautan) hanya bisa diubah oleh akun admin.</p></div>`;
      }
      if (d && d.is_admin && !admFb.data) loadAdminFeedback();
      const fb = (admFb.data && admFb.data.items) || [];
      const tgl = t => new Date(t * 1000).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      const pisah = x => { const m = /^Perihal: (.*)\n([\s\S]*)$/.exec(x.message || ''); return m ? [m[1], m[2]] : ['', x.message || '']; };
      const KAT_IK = { saran: '💡', bug: '🐞', ekonomi: '💰', edukasi: '📚', lain: '✉️', umum: '✉️' };
      const belum = fb.filter(x => !dibaca.has(x.id)).length;
      const kotakMasukan = `<h4 class="sh-sub">📥 Kotak Masuk Pemain (${admFb.data ? admFb.data.total : '…'})${belum ? ` <span class="kotak-baru">${belum} belum dibaca</span>` : ''}</h4>
        ${fb.length ? `<div class="kotak">${fb.map(x => { const [per, isi] = pisah(x), buka = admBuka.id === x.id, baru = !dibaca.has(x.id);
          return `<div class="kotak-item ${baru ? 'baru' : ''} ${buka ? 'buka' : ''}">
            <button type="button" class="kotak-kepala" data-surat="${x.id}" aria-expanded="${buka}">
              <span class="kotak-ik">${KAT_IK[x.category] || '✉️'}</span>
              <span class="kotak-teks"><b>${esc(per || isi.slice(0, 60) || '(tanpa isi)')}</b><small>dari ${esc(x.username || '?')} · ${esc(x.category)}</small></span>
              <small class="kotak-tgl">${tgl(x.created_at)}</small></button>
            ${buka ? `<div class="kotak-isi"><p>${esc(isi)}</p>
              <button type="button" class="act ${admFb.yakin === x.id ? 'warn' : ''}" data-fbhapus="${x.id}">${admFb.yakin === x.id ? '⚠️ Yakin hapus? Ketuk lagi' : '🗑️ Hapus pesan'}</button></div>` : ''}
          </div>`; }).join('')}</div>` : '<p class="sh-note">Kotak masuk kosong.</p>'}`;
      return `<div class="sh-head">${back}<h3>🛠️ Admin (Config v${c.version || 1})</h3>${closeBtn}</div>
        <p class="sh-note">Setiap perubahan config dan penghapusan masukan tercatat di audit log; config dapat di-rollback.</p>
        <div class="grid">
          <div class="card-box"><b>Modal Awal (GC)</b><input id="admStarter" type="number" value="${c.starter_gc || 1000000}" style="background:#0b1d14;border:1px solid #4d7a5c;border-radius:8px;padding:6px">
            <small>1.000.000 uji utama · 100.000 stress test</small></div>
          <div class="card-box"><b>Pengali Harga Pasar</b><input id="admMult" type="number" step="0.05" value="${c.price_multiplier || 1}" style="background:#0b1d14;border:1px solid #4d7a5c;border-radius:8px;padding:6px">
            <small>Rentang sah 0.5 – 2.0</small></div>
          <div class="card-box"><b>💚 Tautan donasi (Mayar)</b><input id="admDonasi" type="url" placeholder="https://…mayar.link/…" value="${esc(c.support_url || '')}" style="background:#0b1d14;border:1px solid #4d7a5c;border-radius:8px;padding:6px;color:#fff">
            <small>Opsional: tombol "Nominal lain" di menu Dukung (4 tautan Rp10rb–100rb sudah bawaan). Wajib https://</small></div>
          <div class="card-box"><b>🤝 Kontak calon sponsor</b><input id="admKontak" type="url" placeholder="https://wa.me/… atau formulir" value="${esc(c.sponsor_contact_url || '')}" style="background:#0b1d14;border:1px solid #4d7a5c;border-radius:8px;padding:6px;color:#fff">
            <small>Tombol "Hubungi Kami" di panel Mitra Hijau</small></div>
        </div>
        <div class="menu-row">
          <button type="button" id="admSave">💾 Terbitkan Versi Config</button>
          <a href="/ending" target="_blank" rel="noopener"><button type="button">🎬 Pratinjau Ending</button></a>
          ${c.version > 1 ? `<button type="button" id="admRollback" data-ver="${c.version - 1}">↩️ Rollback ke v${c.version - 1}</button>` : ''}
        </div>
        ${donasiAdmin()}
        ${sponsorAdmin()}
        ${eventAdmin()}
        ${pemainAdmin()}
        ${blokirAdmin()}
        ${kotakMasukan}
        ${d && d.audit ? `<h4 class="sh-sub">Audit Log Terbaru</h4>${d.audit.slice(0, 5).map(a => `<small style="display:block;color:var(--muted)">v${a.version} · ${esc(a.actor)} — ${esc(a.reason)}</small>`).join('')}` : ''}`;
    }

    if (mode === 'feedback') {   // written like an e-mail to the admin; messages are not shown back in a live list
      const KAT = [['saran', '💡 Saran'], ['bug', '🐞 Laporan bug'], ['ekonomi', '💰 Harga & ekonomi'], ['edukasi', '📚 Koreksi fakta'], ['lain', '✉️ Lainnya']];
      if (fbKirim.terkirim) {
        return `<div class="sh-head">${back}<h3>✉️ Kirim Pesan ke Admin</h3>${closeBtn}</div>
          <div class="surat-ok"><div class="surat-ikon">📨</div><h4>Pesanmu sudah terkirim</h4>
            <p>Admin akan membacanya di kotak masuk. Terima kasih sudah membantu Terra Granuma jadi lebih baik!</p>
            <small>No. pesan #${fbKirim.terkirim}</small>
            <button type="button" class="act hint" data-fbbaru="1">✏️ Tulis pesan lain</button></div>`;
      }
      return `<div class="sh-head">${back}<h3>✉️ Kirim Pesan ke Admin</h3>${closeBtn}</div>
        <div class="surat">
          <div class="surat-baris"><span>Kepada</span><b>🛠️ Admin Terra Granuma</b></div>
          <div class="surat-baris"><span>Jenis</span><div class="surat-kat">${KAT.map(([k, t]) => `<button type="button" data-fbkat="${k}" class="${fbKirim.kat === k ? 'on' : ''}">${t}</button>`).join('')}</div></div>
          <label class="surat-baris"><span>Perihal</span><input id="fbSubjek" maxlength="80" placeholder="Ringkasan singkat (opsional)" value="${esc(fbKirim.subjek)}" autocomplete="off"></label>
          <textarea id="fbMsg" rows="6" maxlength="1000" placeholder="Tulis pesanmu di sini… Untuk laporan bug, ceritakan apa yang kamu lakukan dan apa yang terjadi.">${esc(fbKirim.isi)}</textarea>
          <div class="surat-kaki"><small id="fbHitung">${fbKirim.isi.length}/1000</small><button type="button" id="fbSend" class="act hint">📨 Kirim ke Admin</button></div>
          <small class="surat-catatan">🔒 Pesan hanya dibaca admin, tidak ditampilkan ke pemain lain.</small>
        </div>`;
    }

    return null;
  }

  // Event wiring for Feature Freeze controls
  document.addEventListener('change', e => {
    if (e.target.id === 'catKind') { catState.kind = e.target.value; catState.cat = ''; catState.page = 1; loadCatalog(); }
    if (e.target.id === 'catCat') { catState.cat = e.target.value; catState.page = 1; loadCatalog(); }
    if (e.target.id === 'lbSelect') { loadLeaderboard(e.target.value); }
  });
  let searchDebounce = null;
  document.addEventListener('input', e => {
    if (e.target.id === 'catSearch') {
      catState.q = e.target.value; catState.page = 1;
      clearTimeout(searchDebounce); searchDebounce = setTimeout(loadCatalog, 220);
    }
  });
  document.addEventListener('input', e => { if (e.target.id === 'radioVol') radio.setVol(Number(e.target.value)); });
  document.addEventListener('input', e => {
    if (e.target.id === 'fbSubjek') fbKirim.subjek = e.target.value;
    if (e.target.id === 'fbMsg') { fbKirim.isi = e.target.value; const h = document.getElementById('fbHitung'); if (h) h.textContent = `${fbKirim.isi.length}/1000`; }
  });
  document.addEventListener('click', async e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'catActiveOnly') { catState.active = !catState.active; catState.page = 1; loadCatalog(); return; }
    if (b.id === 'catPrev' && catState.page > 1) { catState.page--; loadCatalog(); return; }
    if (b.id === 'catNext') { catState.page++; loadCatalog(); return; }
    if (b.dataset.radio) {
      const r = b.dataset.radio;
      if (r === 'toggle') radio.toggle();
      if (r === 'acak') radio.setAcak(!radio.acak);
      if (r === 'lagu') radio.pilihLagu(b.dataset.src, b.dataset.val);
      if (r === 'next') radio.berikut();
      if (r === 'prev') radio.sebelum();
      window.dispatchEvent(new CustomEvent('tn-musik-status'));
      window.renderSheet && window.renderSheet();
      return;
    }
    if (b.dataset.fbhapus) {   // two taps: first arms, second deletes
      const id = Number(b.dataset.fbhapus);
      if (admFb.yakin !== id) { admFb.yakin = id; window.renderSheet && window.renderSheet(); return; }
      admFb.yakin = null;
      const res = await fetch('/admin/feedback/hapus', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ id }) });
      const j = await res.json().catch(() => ({}));
      const st = document.getElementById('status'); if (st) st.textContent = j.pesan || (res.ok ? 'Masukan dihapus.' : 'Gagal menghapus.');
      loadAdminFeedback(); return;
    }
    if (b.dataset.cardSize && window.TN_STATE) { cardUI.size = b.dataset.cardSize; window.renderSheet && window.renderSheet(); return; }
    if (b.dataset.cardShare && window.TN_STATE) { shareCardPNG(window.TN_STATE, b.dataset.cardShare); return; }
    if (b.dataset.card && window.TN_STATE) { exportCardPNG(window.TN_STATE, b.dataset.card); return; }
    if (b.dataset.dgpilih !== undefined) { dg.pilih = dg.saran[Number(b.dataset.dgpilih)] || null; if (dg.pilih) dg.akun = dg.pilih.username; const i = document.getElementById('dgAkun'); if (i) i.value = dg.akun; segarkanSaranDg(); return; }
    if (b.dataset.dgganti) { dg.pilih = null; dg.yakin = false; segarkanSaranDg(); const i = document.getElementById('dgAkun'); if (i) { i.focus(); i.select(); } return; }
    if (b.dataset.dggc) { dg.gc = b.dataset.dggc; dg.yakin = false; window.renderSheet && window.renderSheet(); return; }
    if (b.id === 'dgKirim') {
      const st = document.getElementById('status'), gc = Math.round(Number(dg.gc));
      if (!dg.pilih) { if (st) st.textContent = 'Pilih akun penerima dari daftar saran dulu.'; document.getElementById('dgAkun').focus(); return; }
      if (!(gc >= 1)) { if (st) st.textContent = 'Isi jumlah GC dulu.'; return; }
      if (!dg.yakin) { dg.yakin = true; window.renderSheet && window.renderSheet(); return; }   // second tap confirms
      dg.yakin = false;
      b.disabled = true;
      kirimAdmin('/admin/beri_gc', { akun: dg.pilih.username, gc, catatan: dg.cat }, ok => { if (ok) { Object.assign(dg, { akun: '', gc: '', cat: '', saran: [], pilih: null }); ['dgAkun', 'dgGc', 'dgCat'].forEach(i => { const x = document.getElementById(i); if (x) x.value = ''; }); } loadDonasi(); });
      return;
    }
    if (b.id === 'evBuat') {
      const tgl = document.getElementById('evMulai').value;
      kirimAdmin('/admin/event/buat', { sponsor_id: Number(document.getElementById('evSp').value), judul: document.getElementById('evJudul').value, deskripsi: document.getElementById('evDesk').value,
        jenis: document.getElementById('evJenis').value, nilai: Number(document.getElementById('evNilai').value), hari: Number(document.getElementById('evHari').value),
        mulai: tgl ? new Date(tgl + 'T00:00:00').getTime() / 1000 : null }, () => { loadEventAdmin(); loadEvent(true); });
      return;
    }
    if (b.dataset.evhenti) { kirimAdmin('/admin/event/hentikan', { id: Number(b.dataset.evhenti) }, () => { loadEventAdmin(); loadEvent(true); }); return; }
    if (b.dataset.evhapus) { kirimAdmin('/admin/event/hapus', { id: Number(b.dataset.evhapus) }, () => { loadEventAdmin(); loadEvent(true); }); return; }
    if (b.dataset.bukablokir) {
      const res = await fetch('/admin/buka_blokir', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ id: Number(b.dataset.bukablokir) }) });
      const j = await res.json().catch(() => ({}));
      const st = document.getElementById('status'); if (st) st.textContent = j.pesan || 'Selesai.';
      loadBlokir(); return;
    }
    if (b.id === 'spTambah') {
      const st = document.getElementById('status');
      try {
        const logo = await bacaLogo(document.getElementById('spLogo').files[0]);
        const tgl = document.getElementById('spMulai').value;
        const ok = await kirimSponsor('tambah', { nama: document.getElementById('spNama').value, tagline: document.getElementById('spTag').value,
          url: document.getElementById('spUrl').value.trim(), paket: document.getElementById('spPaket').value,
          mulai: tgl ? new Date(tgl + 'T00:00:00').getTime() / 1000 : null, logo });
        if (!ok) return;
      } catch (err) { if (st) st.textContent = err.message; }
      return;
    }
    if (b.dataset.spperpanjang) { const id = Number(b.dataset.spperpanjang); const sel = document.querySelector(`[data-sppaket="${id}"]`); kirimSponsor('perpanjang', { id, paket: sel ? sel.value : '' }); return; }
    if (b.dataset.sphenti) { kirimSponsor('hentikan', { id: Number(b.dataset.sphenti) }); return; }
    if (b.dataset.sphapus) {
      const id = Number(b.dataset.sphapus);
      if (spon.yakin !== id) { spon.yakin = id; window.renderSheet && window.renderSheet(); return; }
      kirimSponsor('hapus', { id }); return;
    }
    if (b.id === 'dpmCsv') { unduhPemainCsv(); return; }
    if (b.id === 'dpmMuat') { dpm.data = null; loadPemainAdmin(); return; }
    if (b.id === 'dpmSemua') { dpm.buka = !dpm.buka; window.renderSheet && window.renderSheet(); return; }
    if (b.id === 'admSave') {
      const res = await fetch('/admin/config', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updates: { starter_gc: Number(document.getElementById('admStarter').value), price_multiplier: Number(document.getElementById('admMult').value),
          support_url: document.getElementById('admDonasi').value.trim(), sponsor_contact_url: document.getElementById('admKontak').value.trim() }, reason: 'editor admin' })
      });
      const d = await res.json();
      if (document.getElementById('status')) document.getElementById('status').textContent = d.pesan || 'Tersimpan.';
      loadAdmin(); return;
    }
    if (b.id === 'admRollback') {
      const res = await fetch('/admin/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rollback_to: Number(b.dataset.ver), reason: 'rollback UI' }) });
      const d = await res.json();
      if (document.getElementById('status')) document.getElementById('status').textContent = d.pesan || 'Rollback selesai.';
      loadAdmin(); return;
    }
    if (b.dataset.fbkat) { fbKirim.kat = b.dataset.fbkat; window.renderSheet && window.renderSheet(); return; }
    if (b.dataset.fbbaru) { fbKirim.terkirim = 0; window.renderSheet && window.renderSheet(); return; }
    if (b.dataset.surat) { const id = Number(b.dataset.surat); admBuka.id = admBuka.id === id ? null : id; tandaiDibaca(id); window.renderSheet && window.renderSheet(); return; }
    if (b.id === 'fbSend') {
      const st = document.getElementById('status');
      const msg = fbKirim.isi.trim();
      if (msg.length < 3) { if (st) st.textContent = 'Tulis pesan minimal 3 karakter.'; document.getElementById('fbMsg').focus(); return; }
      b.disabled = true; b.textContent = '⏳ Mengirim…';
      const res = await fetch('/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ category: fbKirim.kat, subjek: fbKirim.subjek, message: msg, rating: 5, consent: true }) });
      const d = await res.json().catch(() => ({}));
      if (st) st.textContent = d.pesan || (res.ok ? 'Terkirim.' : 'Gagal mengirim.');
      if (res.ok) Object.assign(fbKirim, { subjek: '', isi: '', terkirim: d.no || 1 });
      else { b.disabled = false; b.textContent = '📨 Kirim ke Admin'; }
      window.renderSheet && window.renderSheet();
      return;
    }
  });

  window.TN_FF = { esc, fmtGC, fmtKg, radio, bgm, renderFFSheet, loadCatalog, loadLeaderboard, loadAdmin, loadFeedback, exportCardPNG, shareCardPNG, renderAchievementCanvas, loadSponsor, sponsor: spon, loadEvent, event: evt };
})();
