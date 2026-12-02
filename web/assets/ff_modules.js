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
  const lbState = { board: 'sustainability', data: null };
  const adminState = { data: null };
  const fbState = { data: null };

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
      <div class="card-box"><input id="dgAkun" maxlength="254" placeholder="Nama pengguna atau email akun game donatur" style="${inp}">
        <input id="dgGc" type="number" min="1" step="1000" placeholder="Jumlah GC" style="${inp}">
        <input id="dgCat" maxlength="120" placeholder="Catatan, mis. ID transaksi Mayar (opsional)" style="${inp}">
        <button type="button" class="act hint" id="dgKirim">🎁 Beri GC</button></div>
      ${don.data.length ? `<div class="grid">${don.data.map(x => `<div class="card-box"><b>${esc(x.username)} · +${Number(x.gc).toLocaleString('id-ID')} GC</b><small>${x.catatan ? esc(x.catatan) + ' · ' : ''}oleh ${esc(x.oleh)} · ${tglPendek(x.waktu)}</small></div>`).join('')}</div>` : '<p class="sh-note">Belum ada pemberian GC donasi.</p>'}`;
  }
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

  // ---- On-demand PNG Achievement Card Export (3 sizes, Prototype Label, zero PII)
  function exportCardPNG(state, sizeKey) {
    const sizes = { square: [1080, 1080], story: [1080, 1920], landscape: [1200, 628] };
    const [W, H] = sizes[sizeKey] || sizes.square;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    const gr = ctx.createLinearGradient(0, 0, W, H);
    gr.addColorStop(0, '#0b241a'); gr.addColorStop(0.5, '#164532'); gr.addColorStop(1, '#091b14');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#e8c56e'; ctx.lineWidth = 10;
    ctx.strokeRect(36, 36, W - 72, H - 72);
    ctx.fillStyle = '#e8c56e'; ctx.font = 'bold 42px Georgia, serif'; ctx.textAlign = 'center';
    ctx.fillText('TERRA GRANUMA · PERADABAN BUMI BARU', W / 2, 120);
    ctx.fillStyle = '#9be37f'; ctx.font = 'bold 26px system-ui';
    ctx.fillText('PROTOTYPE ACHIEVEMENT · LOCAL BUILD (UNVERIFIED)', W / 2, 168);
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 64px Georgia, serif';
    ctx.fillText(state.nama || 'Penjaga Bumi', W / 2, H * 0.42);
    ctx.fillStyle = '#f3d98b'; ctx.font = 'bold 44px system-ui';
    ctx.fillText(`Tier: ${state.tier} · ${state.kota}`, W / 2, H * 0.50);
    const st = state.stat || {};
    ctx.fillStyle = '#e7f3df'; ctx.font = '28px system-ui';
    ctx.fillText(`Sampah Dipulihkan: ${(st.pulih_unik_g / 1000).toFixed(1)} kg · Tier: ${(state.gt_claimed || []).length}/9 · Misi Tambahan: ${(state.pr_claimed || []).length}/10`, W / 2, H * 0.60);
    ctx.fillText(`Listrik dari Sampah: ${((state.energy || {}).waste_origin_used_wh / 1000 || 0).toFixed(2)} kWh · Self-Made: ${(state.wallet || {}).self_made_provisional ? 'Ya (Provisional)' : 'Sandbox Top-Up'}`, W / 2, H * 0.66);
    ctx.fillStyle = '#9fb6a6'; ctx.font = '22px system-ui';
    ctx.fillText(`Tanggal: ${new Date().toISOString().slice(0, 10)} · Chapter I: The Calling of Gaia · teranova.id`, W / 2, H - 80);
    const a = document.createElement('a');
    a.download = `terragranuma-card-${sizeKey}-${Date.now()}.png`;
    a.href = c.toDataURL('image/png');
    a.click();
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
              return `<small>${malam ? '🌙 Malam (WIB): panel surya istirahat' : '☀️ Siang (WIB): panel surya mengisi'} · daya kini ±${(wi.daya_kini_w || 0).toLocaleString('id-ID')} W dari ${((wi.surya_terpasang_w || 0) + (wi.hidro_terpasang_w || 0)).toLocaleString('id-ID')} W terpasang</small>
                <small>Waktu nyata: matahari terbit 06.00, terbenam 18.00 WIB; ±5 jam puncak per hari${wi.hidro_terpasang_w ? '; mikrohidro mengalir 24 jam' : ''}.</small>`;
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
      return `<div class="sh-head">${back}<h3>📖 Jurnal &amp; Kartu Pencapaian</h3>${closeBtn}</div>
        <p class="sh-note">Unduh kartu pencapaian PNG (tanpa data pribadi/email · label <i>Prototype Achievement Lokal</i>):</p>
        <div class="menu-row" style="margin-top:0;margin-bottom:10px">
          <button type="button" data-card="square">🖼️ Square 1080×1080</button>
          <button type="button" data-card="story">📱 Story 1080×1920</button>
          <button type="button" data-card="landscape">🖥️ Landscape 1200×628</button>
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
          ${game('Fraksi B3 hasil pilah disimpan terpisah. Setelah terkumpul minimal 10 kg, petugas B3 berizin datang menjemputnya.')}`)}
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
      const lv = k < 10 ? ['🌿', 'Bersih', '#5aa04a'] : k < 25 ? ['🍃', 'Ringan', '#9ac43a'] : k < 50 ? ['⚠️', 'Waspada', '#e0b030'] : k < 75 ? ['🔶', 'Berat', '#e07a30'] : ['🔴', 'Kritis', '#d9443a'];
      const tr = (meta.karma_turun || {});
      return `<div class="sh-head">${back}<h3>☯️ Karma Bumi</h3>${closeBtn}</div>
        <div class="card-box" style="display:flex;align-items:center;gap:14px">
          <div style="font-size:40px">${lv[0]}</div>
          <div style="flex:1"><b style="font-size:22px">${k.toLocaleString('id-ID')}% · ${lv[1]}</b>
            <div class="kbar"><i style="width:${Math.min(100, k)}%;background:${lv[2]}"></i><span style="left:25%"></span><span style="left:50%"></span><span style="left:75%"></span></div>
            <small>Makin <b>rendah</b> makin baik. Gaia memperhatikannya.</small></div>
        </div>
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
      return `<div class="sh-head">${back}<h3>🏆 Peringkat (Fixture Lokal)</h3>${closeBtn}</div>
        <p class="sh-note"><b>⚠️ FIXTURE LOKAL</b> — bukan ranking publik beta. Tidak memuat email, usia, atau nominal top-up.</p>
        ${d ? `<select id="lbSelect" style="width:100%;min-height:40px;background:#0b1d14;border:1px solid #4d7a5c;border-radius:8px;padding:6px;margin-bottom:10px">${d.boards.map(b => `<option value="${esc(b.id)}" ${b.id === d.board ? 'selected' : ''}>${esc(b.title)} — ${esc(b.metric)}</option>`).join('')}</select>
        <table class="tbl"><tr><th>#</th><th>Pemain</th><th>Kota</th><th>Tier</th><th>${esc(d.metric)}</th><th>Self-Made</th></tr>
        ${d.rows.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.nama)}</td><td>${esc(r.kota)}</td><td>${esc(r.tier)}</td><td><b>${Number(r.score).toLocaleString('id-ID')}</b></td><td>${r.self_made ? '🌿 Ya' : '🧪 Sandbox'}</td></tr>`).join('')}</table>` : '<p class="sh-note">Memuat fixture peringkat…</p>'}`;
    }

    if (mode === 'sandbox_store') {
      if (!window.TN_IS_ADMIN) return `<div class="sh-head">${back}<h3>🧪 Toko GC Sandbox</h3>${closeBtn}</div><p class="sh-note">Toko uji ini hanya untuk admin.</p>`;
      const pkgs = meta.sandbox_packages || [];
      return `<div class="sh-head">${back}<h3>🧪 Toko GC (SANDBOX LOKAL)</h3>${closeBtn}</div>
        <p class="sh-note"><b>Pay to Build, Play to Achieve:</b> Mode uji lokal tanpa uang nyata. Top-up sandbox hanya menambah GC ekonomi, <b>TIDAK</b> memberi XP, lencana, atau status God, dan menandai akun keluar dari jalur Self-Made provisional.</p>
        <div class="grid">${pkgs.map(p => `<div class="card-box"><b>${esc(p.nama)}</b><small>${fmtGC(p.gc)} · Simulasi Rp ${p.idr.toLocaleString('id-ID')}</small>
          <button class="act warn" data-a="sandbox_topup" data-sku="${esc(p.sku)}">Uji Kredit Sandbox</button></div>`).join('')}</div>`;
    }

    if (mode === 'dukung') {
      const u = meta.support_urls || {};
      return `<div class="sh-head">${back}<h3>💚 Dukung TERRA GRANUMA</h3>${closeBtn}</div>
        <p class="sh-note">Dukungan bersifat sukarela. Donatur mendapat <b>Gaia Coin</b> sebagai ucapan terima kasih; donasi tidak memberi XP, lencana, atau status Gaia's Chosen. Saat ini GC tidak bernilai uang (lihat <a href="/kebijakan" target="_blank" rel="noopener">Syarat &amp; Privasi</a>).</p>
        <div class="grid">
          <div class="card-box"><b>Apresiasi / Donasi</b><small>Pilih nominal; pembayaran lewat Mayar di luar game. Pakai <b>email yang sama dengan akun game</b>-mu agar GC terima kasih bisa dikirim (dikirim manual oleh admin).</small>
            <div style="display:flex;flex-wrap:wrap;gap:6px">${(u.donasi || []).map(d => `<a href="${esc(d.url)}" target="_blank" rel="noopener noreferrer"><button class="act">Rp ${Number(d.idr).toLocaleString('id-ID')}</button></a>`).join('')}
            ${u.support_url ? `<a href="${esc(u.support_url)}" target="_blank" rel="noopener noreferrer"><button class="act">Nominal lain</button></a>` : ''}
            ${!(u.donasi || []).length && !u.support_url ? '<button class="act" disabled>Segera Hadir (tautan belum diatur)</button>' : ''}</div></div>
          <div class="card-box"><b>Kemitraan &amp; Sponsor Edukasi</b><small>Label sponsor wajib jelas; sponsor tidak pernah memengaruhi fakta edukasi atau peringkat.</small>
            ${u.sponsor_contact_url ? `<a href="${esc(u.sponsor_contact_url)}" target="_blank" rel="noopener noreferrer"><button class="act">Hubungi Sponsor</button></a>` : '<button class="act" disabled>Segera Hadir (kontak belum diatur)</button>'}</div>
        </div>`;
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
      const kotakMasukan = `<h4 class="sh-sub">💬 Kotak Masukan Pemain (${admFb.data ? admFb.data.total : '…'})</h4>
        ${fb.length ? `<div class="grid">${fb.map(x => `<div class="card-box"><b>[${esc(x.category)}] ${'★'.repeat(x.rating || 0)}</b><small>${esc(x.username)} · ${tgl(x.created_at)}</small><p style="margin:0;white-space:pre-wrap">${esc(x.message)}</p>
          <button type="button" class="act ${admFb.yakin === x.id ? 'warn' : ''}" data-fbhapus="${x.id}">${admFb.yakin === x.id ? '⚠️ Yakin hapus? Ketuk lagi' : '🗑️ Hapus'}</button></div>`).join('')}</div>` : '<p class="sh-note">Belum ada masukan.</p>'}`;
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
          <button type="button" id="admStress">🧪 Reset Akun ke Stress Test 100k GC</button>
          <a href="/ending" target="_blank" rel="noopener"><button type="button">🎬 Pratinjau Ending</button></a>
          ${c.version > 1 ? `<button type="button" id="admRollback" data-ver="${c.version - 1}">↩️ Rollback ke v${c.version - 1}</button>` : ''}
        </div>
        ${donasiAdmin()}
        ${sponsorAdmin()}
        ${eventAdmin()}
        ${blokirAdmin()}
        ${kotakMasukan}
        ${d && d.audit ? `<h4 class="sh-sub">Audit Log Terbaru</h4>${d.audit.slice(0, 5).map(a => `<small style="display:block;color:var(--muted)">v${a.version} · ${esc(a.actor)} — ${esc(a.reason)}</small>`).join('')}` : ''}`;
    }

    if (mode === 'feedback') {
      if (!fbState.data) loadFeedback();
      const items = (fbState.data && fbState.data.items) || [];
      return `<div class="sh-head">${back}<h3>💬 Masukan &amp; Laporan Bug</h3>${closeBtn}</div>
        <div class="card-box">
          <select id="fbCat" style="background:#0b1d14;border:1px solid #4d7a5c;border-radius:8px;padding:6px"><option value="bug">Laporan Bug</option><option value="saran">Saran Gameplay</option><option value="ekonomi">Kalibrasi Ekonomi</option><option value="edukasi">Koreksi Fakta Edukasi</option></select>
          <textarea id="fbMsg" rows="3" placeholder="Tulis masukanmu di sini…" maxlength="1000" style="width:100%;background:#0b1d14;color:#fff;border:1px solid #4d7a5c;border-radius:8px;padding:8px"></textarea>
          <button type="button" id="fbSend" class="act">📨 Kirim Masukan</button>
        </div>
        ${items.length ? `<h4 class="sh-sub">Riwayat Masukan (${items.length})</h4>${items.slice(0, 5).map(x => `<small style="display:block;margin-bottom:4px">[${esc(x.category)}] ${esc(x.message)}</small>`).join('')}` : ''}`;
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
    if (b.dataset.card && window.TN_STATE) { exportCardPNG(window.TN_STATE, b.dataset.card); return; }
    if (b.id === 'dgKirim') {
      const gc = Math.round(Number(document.getElementById('dgGc').value));
      kirimAdmin('/admin/beri_gc', { akun: document.getElementById('dgAkun').value.trim(), gc, catatan: document.getElementById('dgCat').value }, ok => { if (ok) { document.getElementById('dgAkun').value = ''; document.getElementById('dgGc').value = ''; document.getElementById('dgCat').value = ''; } loadDonasi(); });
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
    if (b.id === 'admStress') {
      if (confirm('Reset akun ini ke skenario Stress Test 100.000 GC?')) {
        await window.TN_SEND({ aksi: 'reset_sim', starter_gc: 100000 });
        location.href = '/';
      }
      return;
    }
    if (b.id === 'fbSend') {
      const msg = (document.getElementById('fbMsg').value || '').trim();
      const cat = document.getElementById('fbCat').value;
      const res = await fetch('/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ category: cat, message: msg, rating: 5, consent: true }) });
      const d = await res.json();
      if (document.getElementById('status')) document.getElementById('status').textContent = d.pesan || 'Terkirim.';
      if (res.ok) { document.getElementById('fbMsg').value = ''; loadFeedback(); }
      return;
    }
  });

  window.TN_FF = { esc, fmtGC, fmtKg, radio, bgm, renderFFSheet, loadCatalog, loadLeaderboard, loadAdmin, loadFeedback, exportCardPNG, loadSponsor, sponsor: spon, loadEvent, event: evt };
})();
