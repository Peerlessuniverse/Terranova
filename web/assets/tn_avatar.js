/* TERRA GRANUMA · warna karakter (Setting Karakter sebelum prolog).
   Sprite pemain dibuat sekali (fal.ai) dengan jaket hijau, kaos krem, sepatu & rambut coklat, kulit kuning langsat.
   Warna lain diterapkan per piksel di canvas. Tiap piksel digolongkan ke satu bagian (jaket, kaos, kulit, rambut,
   sepatu), lalu diberi warna target dengan tetap mempertahankan terang-gelap aslinya (bayangan & highlight tetap ada).
   API: TN_AVATAR.warnai(img, avatar, gender) -> canvas · TN_AVATAR.PILIHAN[slot] = {kunci: {sw, nama}} · TN_AVATAR.BAJU/RAMBUT */
(function () {
  // first key of every slot = the colour already in the sprite (no recolour needed)
  const PILIHAN = {
    baju: { hijau: '#3f8f3a', biru: '#2f6fc0', merah: '#c23b32', kuning: '#d6a92a', ungu: '#7d4cc0', coklat: '#8a5a32',
      oranye: '#e07a26', toska: '#1f9e95', merah_muda: '#e0679b', navy: '#24366e', abu: '#7d838a', hitam: '#26282b' },
    kaos: { krem: '#efe6b8', putih: '#f4f4f0', hitam: '#2a2a2e', abu: '#a3a7ad', merah: '#d0453c', biru: '#4b86d6',
      kuning: '#f2cf3c', hijau: '#5fae4e', ungu: '#9a6ad0', oranye: '#f0923a', merah_muda: '#f08cb4', toska: '#3cbfb2' },
    sepatu: { coklat: '#6e4326', hitam: '#25211f', putih: '#ececea', abu: '#80858b', merah: '#b8342c', biru: '#2f62b0',
      navy: '#22305c', hijau: '#3f8040', kuning: '#d9b030', oranye: '#d9702a', ungu: '#6c46a8', merah_muda: '#d8608f' },
    rambut: { coklat: '#6b4024', hitam: '#231c18', pirang: '#d9b25a', merah: '#a8382a', coklat_muda: '#a06a3c', abu: '#8e8e8e',
      putih: '#e6e2da', biru: '#3a62c4', ungu: '#7a48b8', hijau: '#3f8a4a', merah_muda: '#e06a9c', oranye: '#e07a2a' },
    kulit: { kuning_langsat: '#f2b98a', terang: '#f8d2b4', sawo_matang: '#d0915c', coklat: '#a5683e', gelap: '#6e4428' },
    celana: { abu_tua: '#3a3c42', hitam: '#1f2024', navy: '#22305c', jeans: '#3b5b8c', biru: '#2f6fc0', coklat: '#6e4a2c',
      khaki: '#b39b6c', krem: '#d9cfae', hijau_army: '#4b5a32', abu: '#8a8f96', marun: '#7a2630', putih: '#e8e6df' },
  };
  const NAMA = k => k.replace('_', ' ').replace(/^./, c => c.toUpperCase());
  Object.values(PILIHAN).forEach(p => Object.keys(p).forEach(k => { p[k] = { sw: p[k], nama: NAMA(k) }; }));
  const SLOT = Object.keys(PILIHAN);
  // average lightness of each part in the original sprite: a pixel keeps its offset from this when recoloured
  const REF_L = { baju: 0.40, kaos: 0.78, sepatu: 0.28, rambut: 0.25, kulit: 0.68, celana: 0.22 };

  function rgb2hsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    if (mx === mn) return [0, 0, l];
    const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, s, l];
  }
  function hsl2rgb(h, s, l) {
    h = ((h % 360) + 360) % 360 / 360;
    if (s === 0) return [l * 255, l * 255, l * 255];
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const f = t => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
    return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
  }
  const hex2hsl = hx => rgb2hsl(parseInt(hx.slice(1, 3), 16), parseInt(hx.slice(3, 5), 16), parseInt(hx.slice(5, 7), 16));

  // which part a pixel belongs to (by colour + height in the sprite); null = leave untouched (goggles, outline)
  function bagian(H, S, L, yr, gender) {
    if (L < 0.06) return null;                                                        // outline
    const atas = yr < (gender === 'wanita' ? 0.5 : 0.36);
    // hair highlights are mid-light but less saturated than skin; inside the hair zone they stay hair
    if (atas && H >= 5 && H <= 40 && L >= 0.42 && L < 0.62 && S < 0.5) return 'rambut';
    if (H >= 5 && H <= 40 && S >= 0.28 && L >= 0.5) return 'kulit';                   // face, neck, hands
    if (yr > 0.3 && yr < 0.86 && H >= 40 && H < 80 && S >= 0.08 && S <= 0.6 && L >= 0.55) return 'kaos';   // pale shirt
    if (H >= 80 && H < 170 && S > 0.18 && L < 0.8) return 'baju';                     // green jacket
    if (yr > 0.58 && yr < 0.9 && S < 0.2 && L >= 0.07 && L < 0.45) return 'celana';     // dark grey trousers
    if (H >= 0 && H <= 45 && L < 0.5) {
      if (atas && S > 0.12 && L < 0.42) return 'rambut';
      if (yr > 0.84 && S > 0.08) return 'sepatu';
    }
    return null;
  }

  const cache = new Map();
  function warnai(img, av, gender) {
    if (!img || !(img.naturalWidth || img.width)) return img;
    av = av || {};
    const target = {};
    SLOT.forEach(sl => {
      const p = PILIHAN[sl], k = av[sl], asli = Object.keys(p)[0];
      if (k && p[k] && k !== asli) target[sl] = hex2hsl(p[k].sw);
    });
    if (!Object.keys(target).length) return img;
    const key = img.src + '|' + gender + '|' + SLOT.map(sl => av[sl] || '').join('|');
    if (cache.has(key)) return cache.get(key);
    const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    let data;
    try { data = g.getImageData(0, 0, w, h); } catch { return img; }
    const px = data.data;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] < 20) continue;
      const yr = Math.floor(i / 4 / w) / h;
      const [H, S, L] = rgb2hsl(px[i], px[i + 1], px[i + 2]);
      const sl = bagian(H, S, L, yr, gender);
      const t = sl && target[sl];
      if (!t) continue;
      const nl = Math.max(0.04, Math.min(0.96, t[2] + (L - REF_L[sl]) * (t[2] > 0.8 || t[2] < 0.18 ? 0.6 : 0.9)));
      const [r, gg, b] = hsl2rgb(t[0], t[1], nl);
      px[i] = r; px[i + 1] = gg; px[i + 2] = b;
    }
    g.putImageData(data, 0, 0);
    cache.set(key, c);
    return c;
  }
  window.TN_AVATAR = { warnai, PILIHAN, SLOT, BAJU: PILIHAN.baju, RAMBUT: PILIHAN.rambut, KULIT: PILIHAN.kulit };
})();
