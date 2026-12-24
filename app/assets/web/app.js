/* Palco Karaokê — aplicativo principal */
(function () {
  'use strict';

  // ================================================================== utilidades
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const params = new URLSearchParams(location.search);
  const IS_TV = params.get('device') === 'tv';
  const IS_DESKTOP = params.get('device') === 'desktop';
  const IS_STAGE = params.get('device') === 'stage';   // segunda tela (tela do público)
  const stageBC = ('BroadcastChannel' in window) ? new BroadcastChannel('palco-stage') : null;
  const NATIVE = window.PalcoNative || null;
  const rid = () => Math.random().toString(36).slice(2, 10);

  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function artStyle(key) {
    const h = hash(key || 'x'), a = h % 360, b = (a + 40 + (h >> 9) % 80) % 360;
    return 'background:linear-gradient(135deg,hsl(' + a + ',70%,42%),hsl(' + b + ',75%,30%))';
  }
  function initials(t) {
    const w = String(t || '?').replace(/[^\p{L}\p{N} ]/gu, '').trim().split(/\s+/).filter(Boolean);
    return ((w[0] || '?')[0] + (w[1] ? w[1][0] : '')).toUpperCase();
  }
  const mus = (n) => n + (n === 1 ? ' música' : ' músicas');
  function fmtTime(s) { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  function fmtDate(ts) { const d = new Date(ts); return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
  function debounce(fn, ms) { let t; return function () { const a = arguments; clearTimeout(t); t = setTimeout(() => fn.apply(null, a), ms); }; }

  let toastTimer;
  function toast(msg, ms) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms || 2600);
  }

  function qrImg(text) {
    if (!text || !window.qrcode) return '';
    try {
      const q = qrcode(0, 'M');
      q.addData(text);
      q.make();
      return '<img alt="QR Code" src="' + q.createDataURL(6, 0) + '">';
    } catch (e) { return ''; }
  }

  // ================================================================== API local
  const api = {
    async get(path) {
      const r = await fetch(path, { cache: 'no-store' });
      if (!r.ok) { const e = new Error('HTTP ' + r.status); e.status = r.status; try { e.body = await r.json(); } catch (x) {} throw e; }
      return r.json();
    },
    async text(path) {
      const r = await fetch(path, { cache: 'no-store' });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const t = await r.text();
      return t === '' && r.headers.get('X-Palco-Missing') ? null : t;
    },
    async post(path, body) {
      const r = await fetch(path, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json().catch(() => ({}));
    }
  };

  const store = {
    async load(name, def) {
      try {
        const t = await api.text('/api/data/' + name);
        return t == null ? def : JSON.parse(t);
      } catch (e) { return def; }
    },
    saveNow(name, obj) { return api.post('/api/data/' + name, JSON.stringify(obj)).catch((e) => console.warn('falha ao salvar', name, e)); },
    timers: {},
    save(name, getter) {
      clearTimeout(this.timers[name]);
      this.timers[name] = setTimeout(() => this.saveNow(name, getter()), 400);
    },
    loadText(name) { return api.text('/api/data/' + name).catch(() => null); },
    saveText(name, text) { return fetch('/api/data/' + name, { method: 'POST', body: text }); },
    del(name) { return fetch('/api/data/' + name, { method: 'DELETE' }); }
  };

  // ================================================================== estado
  const DEFAULTS = {
    askSinger: true,
    showQr: true,
    showScore: true,
    scoreMode: 'surpresa',     // surpresa | plateia | off  (quando não há microfone)
    useMic: false,
    autoLyrics: true,
    vocalDefault: 0,
    lyrSize: 'm',             // p | m | g | gg
    lyrColor: 'ciano',        // cor do destaque da letra
    lyrPos: 'baixo',          // baixo | meio
    bgm: true,                // música de fundo nos intervalos (pasta Intervalo)
    bgmVol: 0.35,
    bgMode: 'video',          // video | palco
    bgTheme: 'auto',          // auto | natal | neon | disco | luau | fotos
    statusMode: 'avisos',     // avisos | tudo | nada  (etiquetas e mensagens durante a música)
    introSecs: 8,
    autoNext: true,
    lyricsDelay: 0
  };
  const COLORS = ['#7c3aed', '#db2777', '#f59e0b', '#10b981', '#0ea5e9', '#ef4444', '#8b5cf6', '#14b8a6', '#f97316', '#64748b'];
  const EMOJIS = ['🎤', '😎', '🦄', '🐱', '🐶', '🦊', '🐼', '🐸', '🌟', '🔥', '🎸', '🎧', '👑', '💃', '🕺', '🤠', '👽', '🤖', '🐯', '🦁', '🐵', '🍀', '🌈', '⚡', '🌻', '🍉', '🐙', '🦋'];
  const GUEST = { id: 'guest', name: 'Convidado', emoji: '🎤', color: '#6d28d9' };

  const S = {
    settings: Object.assign({}, DEFAULTS),
    profiles: [],
    meta: {},
    ranking: [],
    history: [],
    songs: [],
    byId: new Map(),
    queue: [],
    now: null,
    perf: null,
    info: { ips: [], remote: null },
    lastSinger: 'guest',
    lastScore: null,
    libLoaded: false,
    hidden: { songs: {}, folders: [] },
    playlists: []
  };

  const saveSettings = () => store.save('settings', () => S.settings);
  const saveProfiles = () => store.save('profiles', () => S.profiles);
  const saveMeta = () => store.save('meta', () => S.meta);
  const saveRanking = () => store.save('ranking', () => S.ranking);
  const saveHistory = () => store.save('history', () => S.history);
  const saveQueue = () => store.save('queue', () => S.queue);

  function profileById(id) { return S.profiles.find((p) => p.id === id) || (id === 'guest' ? GUEST : null); }
  function profileOf(item) { return profileById(item.pid) || item.singer || GUEST; }

  // ================================================================== músicas
  const KARA_RE = /karaok|kara[oô]que|\bkara\b|playback|instrumental|sem voz|minus ?one|backing track|\bkj\b|videok[eê]/i;
  // trechos entre parênteses/colchetes que não fazem parte do nome da música
  const JUNK_RE = /[\(\[\{][^\)\]\}]*(karaok|kara[oô]qu|v[ií]deo ?k[eê]|official|oficial|clipe|video|vídeo|lyric|letra|audio|áudio|hd|4k|1080p|720p|remaster|ao vivo|live|visualizer|versão|version|playback|instrumental|cover|com voz|sem voz)[^\)\]\}]*[\)\]\}]/giu;
  // palavras de canal de karaokê soltas no título, em qualquer posição
  const KTOKEN = /(^|[^\p{L}\p{N}])(vers[aã]o\s+karaok[eêé]|karaok[eêé]s?(?:\s+(?:version|original|oficial|completo|profissional|hd))?|kara[oô]qu[eê]s?|v[ií]deo\s?k[eê]s?|com\s+letra|full\s+hd|hd|hq|4k|1080p|720p|playback|instrumental|backing\s+track|sem\s+voz|minus\s?one|official\s+karaoke)(?=$|[^\p{L}\p{N}])/giu;
  const DASH_SPLIT = /\s+[-–—]\s+|\s[-–—]\s?|\s?[-–—]\s/;

  function parseName(file) {
    let n = file.replace(/\.[^.]+$/, '').replace(/_/g, ' ');
    n = n.replace(JUNK_RE, ' ');
    for (let i = 0; i < 3; i++) n = n.replace(KTOKEN, '$1 ');
    // nome do canal depois de "|" ou "•": fica com o pedaço que tem "Artista - Música"
    if (/[|｜•]/.test(n)) {
      const segs = n.split(/\s*[|｜•]\s*/).map((x) => x.trim()).filter((x) => x.replace(/[\s\-–—:.]/g, '').length);
      n = segs.find((x) => DASH_SPLIT.test(x)) || segs[0] || n;
    }
    n = n.replace(/\s{2,}/g, ' ').replace(/^[\s\-–—|:•.,]+|[\s\-–—|:•.,]+$/g, '').trim();
    let code = '';
    const m = n.match(/^\s*(\d{3,6})\s*[-–.)]?\s+(.+)$/) || n.match(/^(.+?)\s*[-–]\s*(\d{3,6})\s*$/);
    if (m) {
      if (/^\d/.test(m[1])) { code = m[1]; n = m[2]; } else { code = m[2]; n = m[1]; }
      n = n.replace(/^[\s\-–—]+|[\s\-–—]+$/g, '').trim();
    }
    let artist = '', title = n;
    const parts = n.split(DASH_SPLIT).map((x) => x.trim()).filter(Boolean);
    if (parts.length >= 2) { artist = parts[0]; title = parts.slice(1).join(' - '); }
    else {
      // "Música (Artista)"
      const pm = n.match(/^(.+?)\s*\(([^()]{2,})\)\s*$/);
      if (pm) { title = pm[1].trim(); artist = pm[2].trim(); }
    }
    title = title.replace(/^["'“]|["'”]$/g, '').trim() || n;
    return { code, artist, title };
  }

  // ordem "Música - Artista" (comum em canais de karaokê): um nome que se repete em vários arquivos é artista
  function nameCounts(list) {
    const c = {};
    (list || []).forEach((r) => {
      const p = parseName(r.file);
      [p.artist, p.title].forEach((x) => { const k = norm(x); if (k) c[k] = (c[k] || 0) + 1; });
    });
    return c;
  }

  function buildSong(raw) {
    const m = S.meta[raw.id] || {};
    const p = parseName(raw.file);
    if (p.artist && S.nameCount) {
      const ca = S.nameCount[norm(p.artist)] || 0, ct = S.nameCount[norm(p.title)] || 0;
      if (ct > ca && ct > 1) { const t = p.title; p.title = p.artist; p.artist = t; }
    }
    const s = Object.assign({}, raw);
    s.title = m.title || p.title;
    s.artist = m.artist != null ? m.artist : p.artist;
    s.code = m.code != null ? m.code : p.code;
    s.kind = m.kind || (KARA_RE.test(raw.file) || KARA_RE.test(raw.folder) ? 'karaoke' : 'music');
    s.lyr = m.lyr || (raw.lrc ? 'sidecar' : null);
    s.fav = !!m.fav;
    s.plays = m.plays || 0;
    s.last = m.last || 0;
    s.dur = m.dur || 0;
    s.search = norm([s.title, s.artist, s.code, raw.folder, raw.file].join(' '));
    return s;
  }

  // ajustes de reprodução valem para um arquivo; se o arquivo com o mesmo nome mudou, começam do zero
  const PER_FILE = ['vocal', 'channel', 'semitones', 'lyrDelay', 'lyrScale', 'dur', 'lyrTried', 'trimStart', 'trimEnd', 'lyrManual', 'alignDone'];
  function checkFileChanges(list) {
    let changed = false;
    (list || []).forEach((r) => {
      const m = S.meta[r.id];
      if (!m) return;
      const sig = r.size + ':' + r.mtime;
      if (m.fsig === sig) return;
      // só zera quando sabemos que o arquivo mudou (assinatura antiga diferente)
      if (m.fsig) PER_FILE.forEach((k) => { delete m[k]; });
      m.fsig = sig;
      changed = true;
    });
    if (changed) saveMeta();
  }

  function rebuildSongs(rawList) {
    if (rawList) { S.raw = rawList; checkFileChanges(rawList); S.nameCount = nameCounts(rawList); }
    S.songs = (S.raw || []).filter((r) => !isHidden(r)).map(buildSong);
    S.songs.sort((a, b) => norm(a.title).localeCompare(norm(b.title)));
    S.byId = new Map(S.songs.map((s) => [s.id, s]));
    publishLibrary();
  }

  // ---------------- músicas ocultas (de pendrives e pastas adicionadas; as da pasta do Palco são apagadas)
  function isHidden(r) {
    const when = S.hidden.songs[r.id];
    if (!when) return false;
    // músicas da pasta do Palco nunca ficam ocultas (lá só existe "Remover");
    // limpa marcas antigas de versões anteriores
    if (r.src === 'palco') { delete S.hidden.songs[r.id]; saveHidden(); return false; }
    // arquivo baixado de novo depois de ocultado: volta a aparecer
    if (typeof when === 'number' && r.mtime > when + 1000) { delete S.hidden.songs[r.id]; saveHidden(); return false; }
    return true;
  }
  const saveHidden = () => store.save('hidden', () => S.hidden);
  function hideSong(s) {
    S.hidden.songs[s.id] = Date.now(); saveHidden();
    S.queue = S.queue.filter((it) => it.songId !== s.id); queueChanged();
    rebuildSongs();
  }
  function hiddenCount() { return (S.raw || []).filter(isHidden).length; }

  function refreshSong(id) {
    const raw = (S.raw || []).find((r) => r.id === id);
    if (!raw) return;
    const s = buildSong(raw);
    const i = S.songs.findIndex((x) => x.id === id);
    if (i >= 0) S.songs[i] = s;
    S.byId.set(id, s);
    publishLibraryDebounced();
  }

  function setMeta(id, patch) {
    S.meta[id] = Object.assign({}, S.meta[id] || {}, patch);
    if (!S.meta[id].fsig) { const r = (S.raw || []).find((x) => x.id === id); if (r) S.meta[id].fsig = r.size + ':' + r.mtime; }
    saveMeta();
    refreshSong(id);
  }

  // a biblioteca acompanha as pastas sozinha (arquivo novo, apagado ou renomeado)
  const libSig = (list) => (list || []).map((r) => r.id + ':' + r.mtime).sort().join('|');
  let refreshing = false;
  async function autoRefreshLibrary() {
    if (refreshing || ['player', 'score', 'intro'].indexOf(current) >= 0 || (W && W.sync)) return;
    refreshing = true;
    try {
      const list = await api.get('/api/library?rescan=1');
      if (libSig(list) !== libSig(S.raw)) {
        const before = new Set((S.raw || []).map((r) => r.id));
        rebuildSongs(list);
        const fresh = S.songs.filter((so) => !before.has(so.id));
        if (fresh.length) toast('🎵 ' + (fresh.length === 1 ? 'Nova música: ' + fresh[0].title : mus(fresh.length) + ' novas'));
        if (!$('#modals .modal') && ['home', 'library', 'search', 'folders', 'import', 'queue'].indexOf(current) >= 0) rerender();
        loadThumbs();
        checkOrderAll();
        setTimeout(lyricsWorker, 1500);
        if (S.settings.autoLyrics) for (const so of fresh) if (needsLyrics(so)) autoLyrics(so, { silent: true, any: true });
      }
    } catch (e) { /* tenta de novo depois */ }
    refreshing = false;
  }

  async function loadLibrary(rescan) {
    try {
      const list = await api.get('/api/library' + (rescan ? '?rescan=1' : ''));
      rebuildSongs(list);
      S.libLoaded = true;
    } catch (e) {
      console.error(e);
      toast('Não foi possível ler a biblioteca');
    }
  }

  function needsLyrics(s) { return !s.lyr && wantsLyrics(s); }
  function kindPill(s) {
    if (s.kind === 'karaoke') return '<span class="pill kara">🎤 Karaokê' + (bgOn(s) ? (s.lyr ? ' · 📝' : ' · sem letra') : '') + '</span>';
    if (s.lyr) return '<span class="pill magic">✨ Vira karaokê</span>';
    return '<span class="pill nolyr">♪ Sem letra</span>';
  }

  function searchSongs(q, limit) {
    q = norm(q).trim();
    if (!q) return [];
    const terms = q.split(/\s+/);
    const out = [];
    for (const s of S.songs) {
      if (!terms.every((t) => s.search.indexOf(t) >= 0)) continue;
      let score = 0;
      const t = norm(s.title), a = norm(s.artist);
      if (s.code && s.code === q) score += 1000;
      if (t.startsWith(q)) score += 100;
      if (a.startsWith(q)) score += 60;
      if (t.indexOf(q) >= 0) score += 30;
      score += Math.min(20, s.plays * 2);
      out.push([score, s]);
    }
    out.sort((x, y) => y[0] - x[0]);
    return out.slice(0, limit || 80).map((x) => x[1]);
  }

  // ================================================================== capas (um quadro do próprio vídeo)
  const THUMB = {};
  const thumbFail = new Set();
  let thumbBusy = false;
  const bgUrl = (u) => "background-image:url('" + u + "')";

  function applyThumb(id) {
    const u = THUMB[id];
    if (!u) return;
    $$('[data-song="' + id + '"] .art, [data-thumb="' + id + '"]').forEach((el) => { el.style.backgroundImage = "url('" + u + "')"; el.classList.add('thumb'); });
  }

  async function loadThumbs() {
    const list = S.songs.filter((so) => so.type === 'video' && !THUMB[so.id]);
    for (let i = 0; i < list.length; i += 8) {
      await Promise.all(list.slice(i, i + 8).map(async (so) => {
        const t = await store.loadText('thumb_' + so.id);
        if (t && t.indexOf('data:image/') === 0) { THUMB[so.id] = t; applyThumb(so.id); }
      }));
    }
    thumbWorker();
  }

  function makeThumb(so) {
    return new Promise((resolve) => {
      const v = document.createElement('video');
      v.muted = true; v.preload = 'auto'; v.playsInline = true;
      let tries = 0, done = false;
      const fin = (u) => { if (done) return; done = true; clearTimeout(to); v.removeAttribute('src'); v.load(); resolve(u); };
      const to = setTimeout(() => fin(null), 15000);
      v.onloadedmetadata = () => {
        const d = isFinite(v.duration) ? v.duration : 30;
        v.currentTime = Math.min(Math.max(4, d * 0.3), Math.max(0, d - 1));
      };
      v.onseeked = () => {
        try {
          const W = 512, H = 288, c = document.createElement('canvas');
          c.width = W; c.height = H;
          const g = c.getContext('2d');
          const vw = v.videoWidth || W, vh = v.videoHeight || H;
          const sc = Math.max(W / vw, H / vh), sw = W / sc, sh = H / sc;
          g.drawImage(v, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, W, H);
          const px = g.getImageData(0, 0, W, H).data;
          let lum = 0, n = 0;
          for (let i = 0; i < px.length; i += 4 * 37) { lum += px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11; n++; }
          if (lum / n < 22 && tries++ < 2) { v.currentTime = (isFinite(v.duration) ? v.duration : 30) * (tries === 1 ? 0.5 : 0.15); return; }
          fin(c.toDataURL('image/jpeg', 0.75));
        } catch (e) { fin(null); }
      };
      v.onerror = () => fin(null);
      v.src = '/media/' + encodeURIComponent(so.id);
    });
  }

  async function thumbWorker() {
    if (thumbBusy) return;
    thumbBusy = true;
    try {
      for (;;) {
        if (['player', 'score', 'intro'].indexOf(current) >= 0 || (W && W.sync)) { await sleep(3000); continue; }
        const so = S.songs.find((x) => x.type === 'video' && !THUMB[x.id] && !thumbFail.has(x.id));
        if (!so) break;
        const u = await makeThumb(so);
        if (u) { THUMB[so.id] = u; applyThumb(so.id); store.saveText('thumb_' + so.id, u); }
        else thumbFail.add(so.id);
        await sleep(350);
      }
    } finally { thumbBusy = false; }
  }

  // ícone e cor por gênero (nome da pasta)
  const GENRES = [
    [/sertanej|moda|caipira|country/i, '🤠', 28], [/rock/i, '🎸', 0], [/pagode|samba/i, '🥁', 45], [/funk/i, '🔊', 300],
    [/mpb|bossa/i, '🌴', 160], [/gospel|louvor|crist/i, '🙏', 200], [/forr|piseiro|xote|bai[aã]o/i, '🪗', 35], [/infant|crian/i, '🧸', 330],
    [/internac|ingl|english|pop internac/i, '🌎', 210], [/ax[eé]|carnaval/i, '🎉', 50], [/rom[aâ]nt|love|amor/i, '💘', 340], [/brega|arrocha/i, '💃', 310],
    [/rap|hip ?hop|trap/i, '🎧', 260], [/eletr|dance|house/i, '⚡', 190], [/pop/i, '🎤', 285], [/natal|christmas/i, '🎄', 130], [/karaok/i, '🎙', 270]
  ];
  function genreOf(name) {
    for (const g of GENRES) if (g[0].test(name)) return { ic: g[1], hue: g[2] };
    const h = hash(name) % 360;
    return { ic: '🎵', hue: h };
  }

  // ================================================================== componentes
  function songCard(s, extra) {
    const t = THUMB[s.id];
    return '<button class="card" data-f data-song="' + esc(s.id) + '">' +
      '<div class="art' + (t ? ' thumb' : '') + '" style="' + (t ? bgUrl(t) : artStyle(s.artist + s.title)) + '"><span class="ini">' + esc(initials(s.title)) + '</span><span class="note">♪</span>' +
      '<span class="badge">' + kindPill(s) + '</span>' +
      (s.code ? '<span class="code">' + esc(s.code) + '</span>' : '') +
      (s.fav ? '<span class="fav">❤️</span>' : '') + '</div>' +
      '<div class="meta"><div class="t ellipsis">' + esc(s.title) + '</div><div class="a ellipsis">' + esc(s.artist || s.folder || '—') + (extra ? ' · ' + extra : '') + '</div></div></button>';
  }

  function resultItem(s) {
    return '<button class="result" data-f data-song="' + esc(s.id) + '">' +
      (THUMB[s.id] ? '<div class="mini-art thumb" style="' + bgUrl(THUMB[s.id]) + '"></div>' : '<div class="mini-art" style="' + artStyle(s.artist + s.title) + '">' + esc(initials(s.title)) + '</div>') +
      '<div class="info"><div class="t ellipsis">' + esc(s.title) + '</div><div class="a ellipsis">' + esc(s.artist || '—') + (s.code ? ' · ' + esc(s.code) : '') + (s.folder ? ' · ' + esc(s.folder) : '') + '</div></div>' +
      '<div class="side">' + (s.fav ? '❤️' : '') + kindPill(s) + '</div></button>';
  }

  function row(title, inner, count, group) {
    return '<div class="row"><div class="row-title"><h3>' + title + '</h3>' + (count != null ? '<span class="count">' + count + '</span>' : '') + '</div>' +
      '<div class="scroller" data-group="' + (group || rid()) + '">' + inner + '</div></div>';
  }

  function avatar(p, cls) {
    p = p || GUEST;
    return '<span class="avatar ' + (cls || '') + '" style="background:' + esc(p.color || '#6d28d9') + '">' + esc(p.emoji || '🎤') + '</span>';
  }

  // ================================================================== telas
  const screens = {};
  const stack = [];
  let current = null;

  function show(name, opts, replace) {
    const transient = ['player', 'score', 'intro'];
    if (transient.indexOf(name) >= 0) { replace = true; if (current && transient.indexOf(current) < 0 && current !== name) stack.push(current); }
    if (current && current !== name && !replace && transient.indexOf(current) < 0) stack.push(current);
    if (replace && stack.length && stack[stack.length - 1] === name) stack.pop();
    $$('.screen.active').forEach((el) => { if (el.id !== name) el.classList.remove('active'); });
    const el = document.getElementById(name);
    const prev = current;
    current = name;
    document.body.classList.toggle('in-player', name === 'player');
    if (screens[name] && screens[name].render) screens[name].render(el, opts || {}, prev);
    el.classList.add('active');
    if (!(screens[name] && screens[name].noAutoFocus)) setTimeout(() => Nav.focusFirst(el), 30);
    publishState();
  }

  function goBack() {
    if (current && screens[current] && screens[current].onBack && screens[current].onBack() === true) return true;
    const prev = stack.pop();
    if (!prev) return false;
    show(prev, {}, true);
    return true;
  }

  function goHome() { BGM.stop(); stack.length = 0; show('home', {}, true); }

  function rerender() {
    if (!current || !screens[current] || !screens[current].render || current === 'player') return;
    const el = document.getElementById(current);
    const focused = document.activeElement;
    const key = focused && (focused.dataset.song || focused.dataset.act || focused.id);
    const st = el.scrollTop;
    screens[current].render(el, { refresh: true });
    el.scrollTop = st;
    if (!$('#modals .modal')) {
      let target = null;
      if (key) target = el.querySelector('[data-song="' + CSS.escape(key) + '"], [data-act="' + CSS.escape(key) + '"]');
      if (target) Nav.focus(target, { scroll: false }); else Nav.focusFirst(el);
    }
  }

  // clique genérico em cartões de música e ações
  document.addEventListener('click', (e) => {
    const songEl = e.target.closest('[data-song]');
    const actEl = e.target.closest('[data-act]');
    if (actEl && (!songEl || songEl.contains(actEl))) {
      const fn = ACTIONS[actEl.dataset.act];
      if (fn) { e.preventDefault(); fn(actEl, e); return; }
    }
    if (songEl && !actEl) {
      const s = S.byId.get(songEl.dataset.song);
      if (s) songModal(s);
    }
  });

  const ACTIONS = {
    go: (el) => show(el.dataset.to),
    home: () => goHome(),
    back: () => goBack(),
    playQueue: () => playNext(true),
    rescan: async () => {
      await loadLibrary(true);
      toast('🎵 ' + mus(S.songs.length) + ' na biblioteca');
      rerender();
    },
    pick: () => { if (NATIVE && NATIVE.canPickFiles()) NATIVE.pickFiles(); else if (IS_DESKTOP) pickLocalFiles(); else toast('Use o celular para enviar músicas'); },
    perm: () => { if (NATIVE) NATIVE.requestStoragePermission(); },
    exit: () => { if (NATIVE) NATIVE.exit(); else if (IS_DESKTOP) window.close(); else closeModal(); }
  };

  // ---------------------------------------------------------------- início
  screens.home = {
    render(el) {
      const q = S.queue.length;
      const remote = S.info.remote;
      const favs = S.songs.filter((s) => s.fav);
      const recent = S.history.slice(-40).reverse().map((h) => S.byId.get(h.songId)).filter(Boolean);
      const seen = new Set(); const recentU = recent.filter((s) => !seen.has(s.id) && seen.add(s.id)).slice(0, 20);
      const added = S.songs.slice().sort((a, b) => b.mtime - a.mtime).slice(0, 20);
      const top = S.songs.filter((s) => s.plays > 0).sort((a, b) => b.plays - a.plays).slice(0, 20);
      const needLyrics = S.songs.filter((s) => s.kind === 'music' && !s.lyr).length;
      const folders = {};
      S.songs.forEach((s) => { const f = s.folder || 'Minhas músicas'; folders[f] = (folders[f] || 0) + 1; });
      const folderNames = Object.keys(folders).sort((a, b) => folders[b] - folders[a]);
      const greet = (() => { const h = new Date().getHours(); return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'; })();
      const lines = ['Hoje é dia de cantar sem medo!', 'Solta a voz, o palco é seu!', 'Quem vai abrir o show hoje?', 'Hoje pode ser o seu recorde!'];
      let html = '<div class="topbar"><div class="logo"><img src="/web/icon.png" alt=""><span><b>Palco</b><small>KARAOKÊ</small></span></div>' +
        '<div class="nav-scroll" data-group="top">' +
        '<button class="btn" data-f data-act="go" data-to="search"><span class="ic">🔎</span><span class="tx">Buscar</span></button>' +
        '<button class="btn" data-f data-act="go" data-to="library"><span class="ic">📚</span><span class="tx">Biblioteca</span></button>' +
        '<button class="btn" data-f data-act="go" data-to="queue"><span class="ic">📋</span><span class="tx">Fila' + (q ? ' (' + q + ')' : '') + '</span></button>' +
        '<button class="btn" data-f data-act="go" data-to="ranking"><span class="ic">🏆</span><span class="tx">Ranking</span></button>' +
        '<button class="btn" data-f data-act="go" data-to="profiles"><span class="ic">👥</span><span class="tx">Cantores</span></button>' +
        '<button class="btn" data-f data-act="go" data-to="import"><span class="ic">➕</span><span class="tx">Adicionar</span></button>' +
        (IS_DESKTOP ? '<button class="btn" data-f data-act="openStage" title="Abre uma janela para a TV/projetor, com só a música e a letra"><span class="ic">📺</span><span class="tx">Tela do público</span></button>' : '') +
        '<button class="btn icon-only" data-f data-act="go" data-to="settings" title="Ajustes"><span class="ic">⚙️</span></button>' +
        '</div></div>';

      if (NATIVE && !NATIVE.hasStoragePermission()) {
        html += '<div class="panel" style="margin-bottom:1.4rem;display:flex;gap:1rem;align-items:center"><div style="flex:1"><h3>Permita o acesso aos arquivos</h3><p style="margin:0">O Palco precisa dessa permissão para encontrar suas músicas no aparelho, no pendrive e no cartão.</p></div><button class="btn primary" data-f data-autofocus data-act="perm">Permitir</button></div>';
      }

      const feat = featuredSongs();
      if (feat.length) {
        html += heroHtml(feat, HERO.i % feat.length, remote, q);
      } else html += '<div class="hero"><div class="txt"><div class="kicker">' + greet + ' 🎶</div><h2>' + esc(lines[new Date().getDate() % lines.length]) + '</h2>' +
        '<p>' + mus(S.songs.length) + ' na biblioteca' + (q ? ' · <b>' + q + ' na fila</b>' : '') + (needLyrics ? ' · ' + needLyrics + ' para transformar em karaokê' : '') + '</p>' +
        '<div class="actions">' +
        (q ? '<button class="btn primary big" data-f data-autofocus data-act="playQueue">▶ Começar a fila</button>' : '<button class="btn primary big" data-f data-autofocus data-act="go" data-to="search">🎤 Escolher música</button>') +
        '<button class="btn big" data-f data-act="go" data-to="connect">📱 Conectar celular</button>' +
        '</div></div>' +
        (remote ? '<div class="qr-box"><div class="qr">' + qrImg(remote) + '</div><small>Aponte a câmera do celular para pedir músicas e reagir</small></div>' : '') +
        '</div>';

      if (!S.songs.length) {
        html += '<div class="empty"><div class="big-ic">🎵</div><h3>Nenhuma música na biblioteca</h3>' +
          '<p>Coloque vídeos ou músicas na pasta do Palco' + (S.info.uploadDir ? ' (<b>' + esc(S.info.uploadDir) + '</b>)' : '') + ', envie pelo celular ou escolha outras pastas e pendrives.</p>' +
          '<div class="actions" style="justify-content:center;display:flex;gap:.7rem;flex-wrap:wrap">' +
          '<button class="btn primary" data-f data-autofocus data-act="go" data-to="import">➕ Adicionar músicas</button>' +
          '<button class="btn" data-f data-act="go" data-to="folders">📁 Pastas de músicas</button></div></div>';
      }
      if (q) {
        html += row('📋 Na fila', S.queue.map((it, i) => {
          const s = S.byId.get(it.songId); const p = profileOf(it);
          if (!s) return '';
          return '<button class="card qcard" data-f data-act="go" data-to="queue"><div class="art" style="' + artStyle(s.artist + s.title) + '">' + avatar(p, 'lg') + '<span class="code">' + (i + 1) + 'º</span></div>' +
            '<div class="meta"><div class="t ellipsis">' + esc(p.name) + '</div><div class="a ellipsis">' + esc(s.title) + '</div></div></button>';
        }).join(''), q, 'queue');
      }
      if (recentU.length) html += row('🕘 Cantadas recentemente', recentU.map((s) => songCard(s)).join(''), null, 'recent');
      if (S.playlists.length) html += row('🎶 Playlists', S.playlists.map(playlistCard).join('') + '<button class="card more" data-f data-act="go" data-to="playlists"><div class="art">Todas →</div><div class="meta"><div class="t">' + S.playlists.length + ' playlist' + (S.playlists.length > 1 ? 's' : '') + '</div><div class="a">Ver e organizar</div></div></button>', S.playlists.length, 'plists');
      if (favs.length) html += row('❤️ Favoritas', favs.slice(0, 30).map((s) => songCard(s)).join(''), favs.length, 'favs');
      if (top.length) html += row('🔥 Mais cantadas', top.map((s) => songCard(s, s.plays + 'x')).join(''), null, 'top');
      if (added.length) html += row('🆕 Adicionadas recentemente', added.map((s) => songCard(s)).join(''), null, 'added');
      if (folderNames.length > 1) {
        html += row('🎼 Categorias', folderNames.map((f) => {
          const g = genreOf(f);
          return '<button class="card genre" data-f data-act="folder" data-folder="' + esc(f) + '" style="background:linear-gradient(135deg,hsl(' + g.hue + ',75%,45%),hsl(' + ((g.hue + 40) % 360) + ',80%,28%))">' +
            '<span class="g-ic">' + g.ic + '</span><span class="g-t ellipsis">' + esc(f) + '</span><span class="g-n">' + mus(folders[f]) + '</span></button>';
        }).join(''), folderNames.length, 'folders');
      }
      const artists = {};
      S.songs.forEach((so) => { if (!so.artist) return; const k = norm(so.artist); (artists[k] = artists[k] || { name: so.artist, songs: [], plays: 0 }).songs.push(so); artists[k].plays += so.plays; });
      const artList = Object.values(artists).sort((a, b) => (b.plays - a.plays) || (b.songs.length - a.songs.length)).slice(0, 20);
      if (artList.length > 1) {
        html += row('🎙 Artistas', artList.map((a) => {
          const withT = a.songs.find((so) => THUMB[so.id]) || a.songs.find((so) => so.type === 'video');
          const tu = withT && THUMB[withT.id];
          return '<button class="artist" data-f data-act="artist" data-artist="' + esc(a.name) + '"><span class="circle' + (tu ? ' thumb' : '') + '" ' + (withT ? 'data-thumb="' + withT.id + '" ' : '') + 'style="' + (tu ? bgUrl(tu) : artStyle(a.name)) + '"><b>' + esc(initials(a.name)) + '</b></span>' +
            '<span class="an ellipsis">' + esc(a.name) + '</span><span class="ac">' + mus(a.songs.length) + '</span></button>';
        }).join(''), artList.length, 'artists');
      }
      if (S.songs.length) {
        html += row('🎵 Todas as músicas', S.songs.slice(0, 24).map((s) => songCard(s)).join('') +
          '<button class="card more" data-f data-act="go" data-to="library"><div class="art">Ver todas →</div><div class="meta"><div class="t">' + mus(S.songs.length) + '</div><div class="a">Biblioteca completa</div></div></button>', S.songs.length, 'all');
      }
      el.innerHTML = html;
      startHeroRotation();
      thumbWorker();
    }
  };
  ACTIONS.openStage = () => {
    const w = window.open('/?device=stage', 'palcoStage', 'popup=yes,width=1280,height=720');
    if (!w) { toast('O navegador bloqueou a janela. Permita pop-ups para o Palco.'); return; }
    toast('📺 Arraste a janela para a TV e dê dois cliques nela para tela cheia', 6000);
  };
  ACTIONS.folder = (el) => show('library', { folder: el.dataset.folder });
  ACTIONS.artist = (el) => { searchState.q = el.dataset.artist; show('search'); };

  // ---------------- destaque rotativo
  const HERO = { i: 0, timer: null };
  function featuredSongs() {
    const pool = [];
    const add = (so) => { if (so && pool.indexOf(so) < 0) pool.push(so); };
    S.songs.filter((so) => so.fav && THUMB[so.id]).forEach(add);
    S.songs.filter((so) => so.plays && THUMB[so.id]).sort((a, b) => b.plays - a.plays).forEach(add);
    S.songs.filter((so) => THUMB[so.id]).sort((a, b) => b.mtime - a.mtime).forEach(add);
    S.songs.slice().sort((a, b) => b.mtime - a.mtime).forEach(add);
    return pool.slice(0, 6);
  }
  function heroHtml(feat, i, remote, q) {
    const so = feat[i];
    const t = THUMB[so.id];
    return '<div class="hero feature' + (t ? ' thumb' : '') + '" id="heroBox" data-thumb="' + so.id + '" style="' + (t ? bgUrl(t) : artStyle(so.artist + so.title)) + '">' +
      '<div class="txt"><div class="kicker">' + (q ? '📋 ' + q + ' na fila · ' : '') + 'Em destaque</div>' +
      '<h2 class="ellipsis2">' + esc(so.title) + '</h2><p class="hero-artist">' + esc(so.artist || so.folder || '') + '</p>' +
      '<div class="tags" style="margin-bottom:1.1rem">' + kindPill(so) + (so.plays ? '<span class="pill">' + so.plays + 'x cantada</span>' : '') + '</div>' +
      '<div class="actions" data-group="hero">' +
      (q ? '<button class="btn primary big" data-f data-autofocus data-act="playQueue">▶ Começar a fila</button><button class="btn big" data-f data-act="heroSing" data-id="' + so.id + '">🎤 Cantar esta</button>'
        : '<button class="btn primary big" data-f data-autofocus data-act="heroSing" data-id="' + so.id + '">🎤 Cantar agora</button><button class="btn big" data-f data-act="heroQueue" data-id="' + so.id + '">➕ Pôr na fila</button>') +
      '</div>' +
      (feat.length > 1 ? '<div class="dots">' + feat.map((x, k) => '<i class="' + (k === i ? 'on' : '') + '"></i>').join('') + '</div>' : '') +
      '</div>' +
      (remote ? '<div class="qr-box"><div class="qr">' + qrImg(remote) + '</div><small>Peça músicas e reaja pelo celular</small></div>' : '') +
      '</div>';
  }
  function startHeroRotation() {
    clearInterval(HERO.timer);
    HERO.timer = setInterval(() => {
      if (current !== 'home' || $('#modals .modal')) return;
      const box = $('#heroBox');
      if (!box || box.contains(document.activeElement)) return; // não troca enquanto o foco está no destaque
      const feat = featuredSongs();
      if (feat.length < 2) return;
      HERO.i = (HERO.i + 1) % feat.length;
      const tmp = document.createElement('div');
      tmp.innerHTML = heroHtml(feat, HERO.i, S.info.remote, S.queue.length);
      const nb = tmp.firstChild;
      nb.classList.add('swap');
      box.replaceWith(nb);
    }, 8000);
  }
  ACTIONS.heroSing = (el) => { const so = S.byId.get(el.dataset.id); if (so) chooseSinger(so, true); };
  ACTIONS.heroQueue = (el) => { const so = S.byId.get(el.dataset.id); if (so) chooseSinger(so, false); };

  // ---------------------------------------------------------------- busca
  const searchState = { q: '' };
  screens.search = {
    render(el) {
      const keys = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890'.split('');
      el.innerHTML = '<div class="screen-head"><button class="btn icon-only" data-f data-act="back">←</button><h1>Buscar</h1></div>' +
        '<div class="search-layout"><div>' +
        (IS_TV
          ? '<div class="search-box"><span>🔎</span><span id="sq" class="grow">' + esc(searchState.q) + '</span><span class="caret"></span></div>' +
            '<div class="keyboard" data-group="kbd">' + keys.map((k, i) => '<button class="key" data-f ' + (i === 0 ? 'data-autofocus ' : '') + 'data-key="' + k + '">' + k + '</button>').join('') +
            '<button class="key wide2" data-f data-key=" ">espaço</button><button class="key wide2" data-f data-key="BS">⌫ apagar</button><button class="key wide2" data-f data-key="CLR">limpar</button></div>' +
            '<p class="dim" style="font-size:.85rem">Dica: digite o código da música com os números do controle, ou peça pelo celular.</p>'
          : '<div class="search-box"><span>🔎</span><input id="sqi" data-f data-autofocus placeholder="Música, artista ou código" value="' + esc(searchState.q) + '" autocomplete="off"></div>') +
        '</div><div class="results-list" id="sres"></div></div>';
      if (!IS_TV) {
        const inp = $('#sqi', el);
        inp.addEventListener('input', () => { searchState.q = inp.value; renderResults(); });
      }
      $$('.key', el).forEach((k) => k.addEventListener('click', () => typeKey(k.dataset.key)));
      renderResults();
    }
  };
  function typeKey(k) {
    if (k === 'BS') searchState.q = searchState.q.slice(0, -1);
    else if (k === 'CLR') searchState.q = '';
    else searchState.q += k.toLowerCase();
    const sq = $('#sq'); if (sq) sq.textContent = searchState.q;
    renderResults();
  }
  function renderResults() {
    const box = $('#sres');
    if (!box) return;
    let list, title = '';
    if (searchState.q.trim()) {
      list = searchSongs(searchState.q, 60);
      title = list.length ? '' : '<div class="empty"><div class="big-ic">🤔</div><h3>Nada encontrado</h3><p>Tente outra palavra, ou envie a música pelo celular.</p></div>';
    } else {
      list = S.songs.slice().sort((a, b) => (b.plays - a.plays) || (b.mtime - a.mtime)).slice(0, 30);
      title = '<div class="dim" style="margin:.2rem 0 .3rem">Sugestões</div>';
    }
    box.innerHTML = title + list.map(resultItem).join('');
  }

  // ---------------------------------------------------------------- biblioteca
  const libState = { filter: 'all', folder: null, sort: 'az', limit: 90 };
  screens.library = {
    render(el, opts) {
      if (opts.folder !== undefined) { libState.folder = opts.folder; libState.filter = 'folder'; libState.limit = 90; }
      const filters = [['all', 'Todas'], ['fav', '❤️ Favoritas'], ['karaoke', '🎤 Karaokês'], ['music', '✨ Músicas'], ['nolyr', '♪ Sem letra']];
      let list = S.songs;
      if (libState.filter === 'fav') list = list.filter((s) => s.fav);
      else if (libState.filter === 'karaoke') list = list.filter((s) => s.kind === 'karaoke');
      else if (libState.filter === 'music') list = list.filter((s) => s.kind === 'music');
      else if (libState.filter === 'nolyr') list = list.filter(needsLyrics);
      else if (libState.filter === 'folder') list = list.filter((s) => (s.folder || 'Minhas músicas') === libState.folder);
      if (libState.sort === 'artist') list = list.slice().sort((a, b) => norm(a.artist).localeCompare(norm(b.artist)) || norm(a.title).localeCompare(norm(b.title)));
      else if (libState.sort === 'new') list = list.slice().sort((a, b) => b.mtime - a.mtime);
      else if (libState.sort === 'code') list = list.slice().sort((a, b) => (parseInt(a.code, 10) || 1e9) - (parseInt(b.code, 10) || 1e9));
      const sorts = { az: 'A–Z', artist: 'Artista', new: 'Recentes', code: 'Código' };
      el.innerHTML = '<div class="screen-head"><button class="btn icon-only" data-f data-act="back">←</button><h1>' +
        (libState.filter === 'folder' ? '📁 ' + esc(libState.folder) : 'Biblioteca') + '</h1><span class="grow"></span>' +
        '<button class="btn small" data-f data-act="libsort">Ordem: ' + sorts[libState.sort] + '</button>' +
        '<button class="btn small" data-f data-act="go" data-to="playlists">🎶 Playlists</button>' +
        '<button class="btn small" data-f data-act="go" data-to="folders">📁 Pastas de músicas</button>' +
        (S.songs.some(needsLyrics) ? '<button class="btn small" data-f data-act="autoAll">✨ Buscar letras de todas</button>' : '') +
        '</div><div class="chips" data-group="chips">' +
        filters.map((f) => '<button class="chip' + (libState.filter === f[0] ? ' on' : '') + '" data-f data-act="libfilter" data-v="' + f[0] + '">' + f[1] + '</button>').join('') +
        (libState.filter === 'folder' ? '<button class="chip on" data-f data-act="libfilter" data-v="all">📁 ' + esc(libState.folder) + ' ✕</button>' : '') +
        '</div>' +
        (list.length ? '<div class="grid">' + list.slice(0, libState.limit).map((s) => songCard(s)).join('') + '</div>' +
          (list.length > libState.limit ? '<div style="text-align:center;margin-top:1.4rem"><button class="btn" data-f data-act="libmore">Mostrar mais (' + (list.length - libState.limit) + ')</button></div>' : '')
          : '<div class="empty"><div class="big-ic">🎵</div><h3>Nenhuma música aqui</h3></div>');
    }
  };
  ACTIONS.libfilter = (el) => { libState.filter = el.dataset.v; libState.folder = null; libState.limit = 90; rerender(); };
  ACTIONS.libsort = () => { const o = ['az', 'artist', 'new', 'code']; libState.sort = o[(o.indexOf(libState.sort) + 1) % o.length]; rerender(); };
  ACTIONS.libmore = () => { libState.limit += 90; rerender(); };
  ACTIONS.autoAll = () => autoLyricsAll();

  // ---------------------------------------------------------------- pastas de músicas
  const SRC = { data: null };
  async function loadSources() { try { SRC.data = await api.get('/api/sources'); } catch (e) { SRC.data = null; } return SRC.data; }
  async function saveSources(d) {
    const body = 'usb=' + (d.usb ? 1 : 0) + '\n' + d.folders.map((f) => f.path || f).join('\n') + '\n';
    await fetch('/api/sources', { method: 'POST', body });
    await loadSources();
    await loadLibrary(true);
  }
  screens.folders = {
    render(el, opts) {
      const d = SRC.data;
      if (!d || opts.refresh === undefined && !opts.keep) { if (!opts.loading) loadSources().then(() => { if (current === 'folders') screens.folders.render(el, { keep: true, loading: true }); setTimeout(() => Nav.focusFirst(el), 30); }); }
      const counts = {};
      (S.songs || []).forEach((so) => { counts[so.src] = (counts[so.src] || 0) + 1; });
      const hid = hiddenCount();
      const row1 = (ic, title, sub, right) => '<div class="result" style="cursor:default"><span style="font-size:1.6rem">' + ic + '</span><div class="info"><div class="t ellipsis">' + title + '</div><div class="a ellipsis">' + sub + '</div></div><div class="side">' + right + '</div></div>';
      let html = '<div class="screen-head"><button class="btn icon-only" data-f data-act="back">←</button><h1>📁 Pastas de músicas</h1><span class="grow"></span>' +
        '<button class="btn primary" data-f data-autofocus data-act="addFolder">➕ Adicionar pasta</button></div>' +
        '<p class="muted" style="margin-top:-.6rem">O Palco mostra só as músicas destas pastas. A biblioteca se atualiza sozinha quando um arquivo entra ou sai.</p>';
      if (!d) { el.innerHTML = html + '<div class="empty"><h3>Carregando…</h3></div>'; return; }
      html += '<div class="results-list">';
      html += row1('🎤', 'Pasta do Palco', esc(d.palco) + ' · ' + mus(counts.palco || 0) + ' · aqui entram as músicas adicionadas pelo app e pelo celular', '<span class="pill ok">sempre</span>');
      d.folders.forEach((f) => {
        html += row1(f.ok ? '📁' : '⚠️', esc(f.path.split('/').pop() || f.path), esc(f.path) + (f.ok ? '' : ' · pasta não encontrada'),
          '<button class="btn small danger" data-f data-act="rmFolder" data-dir="' + esc(f.path) + '">Remover da lista</button>');
      });
      html += row1('💾', 'Pendrives e cartões de memória', d.removable.length ? d.removable.map(esc).join(' · ') + ' · ' + mus(counts.usb || 0) : 'Nenhum conectado agora',
        '<button class="btn small' + (d.usb ? ' on' : '') + '" data-f data-act="toggleUsb">' + (d.usb ? '✓ Ler automaticamente' : 'Não ler') + '</button>');
      html += '</div>';
      if (hid) html += '<div class="panel" style="margin-top:1rem;display:flex;align-items:center;gap:1rem"><div style="flex:1"><b>' + mus(hid) + (hid === 1 ? ' oculta' : ' ocultas') + '</b><br><small class="muted">De pendrives ou pastas adicionadas</small></div><button class="btn" data-f data-act="unhideSongs">Mostrar de novo</button></div>';
      el.innerHTML = html;
    }
  };
  ACTIONS.rmFolder = async (el) => {
    const d = SRC.data;
    await saveSources({ usb: d.usb, folders: d.folders.filter((f) => f.path !== el.dataset.dir) });
    toast('Pasta removida da lista. Os arquivos continuam no computador.');
    rerender();
  };
  ACTIONS.toggleUsb = async () => { const d = SRC.data; await saveSources({ usb: !d.usb, folders: d.folders }); rerender(); };
  ACTIONS.unhideSongs = () => { S.hidden.songs = {}; saveHidden(); rebuildSongs(); toast('👁 Músicas de volta na biblioteca'); rerender(); };
  ACTIONS.addFolder = () => folderPicker('');

  // seletor de pastas (funciona com mouse, toque e controle remoto)
  async function folderPicker(path) {
    let info;
    try { info = await api.get('/api/fs?path=' + encodeURIComponent(path || '')); } catch (e) { toast('Não foi possível abrir a pasta'); return; }
    closeModal($('#modals .folder-picker'));
    const m = openModal('<h2>➕ Adicionar pasta</h2><p class="sub" style="word-break:break-all">' + (info.path ? esc(info.path) + (info.media ? ' · <b>' + mus(info.media) + ' aqui</b>' : '') : 'Escolha por onde começar') + '</p>' +
      '<div class="results-list scroll-y" style="max-height:50vh;overflow-y:auto">' +
      (info.parent ? '<button class="result" data-f data-go="' + esc(info.parent) + '"><span style="font-size:1.4rem">⬆️</span><div class="info"><div class="t">Voltar</div></div></button>' : (info.path ? '<button class="result" data-f data-go=""><span style="font-size:1.4rem">⬆️</span><div class="info"><div class="t">Início</div></div></button>' : '')) +
      info.dirs.map((d) => '<button class="result" data-f data-go="' + esc(d.path) + '"><span style="font-size:1.4rem">📁</span><div class="info"><div class="t ellipsis">' + esc(d.name) + '</div></div></button>').join('') +
      (!info.dirs.length && info.path ? '<p class="muted">Sem subpastas.</p>' : '') + '</div>' +
      '<div class="actions">' + (info.path ? '<button class="btn primary" data-f data-autofocus data-r="use">✅ Usar esta pasta</button>' : '') + '<button class="btn" data-f data-r="no">Cancelar</button></div>');
    m.classList.add('folder-picker');
    $$('[data-go]', m).forEach((b) => b.onclick = () => folderPicker(b.dataset.go));
    $('[data-r="no"]', m).onclick = () => closeModal(m);
    const use = $('[data-r="use"]', m);
    if (use) use.onclick = async () => {
      closeModal(m);
      const d = SRC.data || await loadSources();
      if (info.path === d.palco || d.folders.some((f) => f.path === info.path)) { toast('Essa pasta já está na lista'); return; }
      await saveSources({ usb: d.usb, folders: d.folders.concat([{ path: info.path }]) });
      toast('📁 Pasta adicionada · ' + mus(S.songs.length) + ' na biblioteca');
      rerender();
    };
  }

  // ---------------------------------------------------------------- playlists
  const savePlaylists = () => store.save('playlists', () => S.playlists);
  function playlistCard(pl) {
    const first = pl.songs.map((id) => S.byId.get(id)).find((so) => so && THUMB[so.id]);
    const st = first ? bgUrl(THUMB[first.id]) : artStyle(pl.name);
    return '<button class="card" data-f data-act="openPlaylist" data-id="' + pl.id + '"><div class="art' + (first ? ' thumb' : '') + '" style="' + st + '"><span class="ini">🎶</span><span class="badge"><span class="pill">' + pl.songs.length + ' músicas</span></span></div>' +
      '<div class="meta"><div class="t ellipsis">' + esc(pl.name) + '</div><div class="a">Playlist</div></div></button>';
  }
  ACTIONS.openPlaylist = (el) => show('playlists', { id: el.dataset.id });
  screens.playlists = {
    render(el, opts) {
      if (opts.id !== undefined) screens.playlists.cur = opts.id;
      const pl = S.playlists.find((x) => x.id === screens.playlists.cur);
      if (!pl) {
        screens.playlists.cur = null;
        el.innerHTML = '<div class="screen-head"><button class="btn icon-only" data-f data-act="back">←</button><h1>🎶 Playlists</h1><span class="grow"></span><button class="btn primary" data-f data-autofocus data-act="newPlaylist">➕ Nova playlist</button></div>' +
          (S.playlists.length ? '<div class="grid">' + S.playlists.map(playlistCard).join('') + '</div>'
            : '<div class="empty"><div class="big-ic">🎶</div><h3>Nenhuma playlist ainda</h3><p>Crie listas como “Festa de Natal” ou “Sertanejo” e ponha todas na fila de uma vez. Para adicionar, abra uma música e toque em 🎶 Playlist.</p></div>');
        return;
      }
      const songs = pl.songs.map((id) => S.byId.get(id)).filter(Boolean);
      el.innerHTML = '<div class="screen-head"><button class="btn icon-only" data-f data-act="back">←</button><h1>🎶 ' + esc(pl.name) + '</h1><span class="grow"></span>' +
        (songs.length ? '<button class="btn primary" data-f data-autofocus data-act="queuePlaylist">▶ Pôr todas na fila</button><button class="btn" data-f data-act="shufflePlaylist">🔀 Embaralhar</button>' : '') +
        '<button class="btn" data-f data-act="renamePlaylist">✏️ Renomear</button><button class="btn danger" data-f data-act="delPlaylist">🗑</button></div>' +
        (songs.length ? '<div class="results-list">' + songs.map((so, i) => '<div class="result" style="cursor:default"><span class="dim" style="width:2rem;text-align:center;font-weight:900">' + (i + 1) + '</span>' +
          '<div class="info"><div class="t ellipsis">' + esc(so.title) + '</div><div class="a ellipsis">' + esc(so.artist || '—') + '</div></div><div class="side">' +
          (i > 0 ? '<button class="btn small" data-f data-act="plUp" data-i="' + i + '">▲</button>' : '') +
          '<button class="btn small danger" data-f data-act="plDel" data-i="' + i + '">✕</button></div></div>').join('') + '</div>'
          : '<div class="empty"><div class="big-ic">🎵</div><h3>Playlist vazia</h3><p>Abra uma música e toque em 🎶 Playlist para adicionar aqui.</p></div>');
    }
  };
  const curPl = () => S.playlists.find((x) => x.id === screens.playlists.cur);
  ACTIONS.newPlaylist = () => playlistNameModal('', (name) => { S.playlists.push({ id: 'pl' + rid(), name, songs: [] }); savePlaylists(); rerender(); });
  ACTIONS.renamePlaylist = () => { const pl = curPl(); playlistNameModal(pl.name, (name) => { pl.name = name; savePlaylists(); rerender(); }); };
  ACTIONS.delPlaylist = () => { const pl = curPl(); confirmModal('Excluir a playlist “' + pl.name + '”?', 'As músicas continuam na biblioteca.', 'Excluir', () => { S.playlists = S.playlists.filter((x) => x !== pl); savePlaylists(); screens.playlists.cur = null; rerender(); }); };
  ACTIONS.plUp = (el) => { const pl = curPl(), i = +el.dataset.i; const [x] = pl.songs.splice(i, 1); pl.songs.splice(i - 1, 0, x); savePlaylists(); rerender(); };
  ACTIONS.plDel = (el) => { const pl = curPl(); pl.songs.splice(+el.dataset.i, 1); savePlaylists(); rerender(); };
  ACTIONS.shufflePlaylist = () => { const pl = curPl(); for (let i = pl.songs.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pl.songs[i], pl.songs[j]] = [pl.songs[j], pl.songs[i]]; } savePlaylists(); rerender(); };
  ACTIONS.queuePlaylist = () => {
    const pl = curPl();
    const songs = pl.songs.map((id) => S.byId.get(id)).filter(Boolean);
    const addAll = (p) => { songs.forEach((so) => enqueue(so, p, { quiet: true })); toast('▶ ' + mus(songs.length) + ' de “' + pl.name + '” na fila'); };
    if (!S.settings.askSinger) { addAll(profileById(S.lastSinger) || GUEST); return; }
    const list = [GUEST].concat(S.profiles);
    const m = openModal('<h2>Quem vai cantar a playlist?</h2><p class="sub">' + esc(pl.name) + ' · ' + mus(songs.length) + '</p><div class="singers">' +
      list.map((p) => '<button class="singer" data-f data-pid="' + p.id + '">' + avatar(p) + '<span>' + esc(p.name) + '</span></button>').join('') + '</div>');
    $$('[data-pid]', m).forEach((b) => b.onclick = () => { closeModal(m); addAll(profileById(b.dataset.pid) || GUEST); });
  };
  function playlistNameModal(cur, done) {
    const m = openModal('<h2>' + (cur ? 'Renomear playlist' : 'Nova playlist') + '</h2><div class="field"><label>Nome</label><input class="input" data-f data-autofocus id="plN" maxlength="40" value="' + esc(cur) + '" placeholder="Ex.: Festa de Natal"></div>' +
      '<div class="actions"><button class="btn primary" data-f data-r="ok">Salvar</button><button class="btn" data-f data-r="no">Cancelar</button></div>');
    $('[data-r="ok"]', m).onclick = () => { const v = $('#plN', m).value.trim(); if (!v) { toast('Digite um nome'); return; } closeModal(m); done(v); };
    $('[data-r="no"]', m).onclick = () => closeModal(m);
  }
  function playlistPicker(so) {
    const m = openModal('<h2>🎶 Adicionar à playlist</h2><p class="sub">' + esc(so.title) + '</p><div class="results-list">' +
      S.playlists.map((pl) => '<button class="result" data-f data-pl="' + pl.id + '"><span style="font-size:1.4rem">' + (pl.songs.indexOf(so.id) >= 0 ? '✅' : '🎶') + '</span><div class="info"><div class="t">' + esc(pl.name) + '</div><div class="a">' + mus(pl.songs.length) + '</div></div></button>').join('') +
      '<button class="result" data-f data-autofocus data-pl="__new"><span style="font-size:1.4rem">➕</span><div class="info"><div class="t">Nova playlist</div></div></button></div>' +
      '<div class="actions"><button class="btn" data-f data-r="no">Fechar</button></div>');
    $('[data-r="no"]', m).onclick = () => closeModal(m);
    $$('[data-pl]', m).forEach((b) => b.onclick = () => {
      closeModal(m);
      if (b.dataset.pl === '__new') { playlistNameModal('', (name) => { S.playlists.push({ id: 'pl' + rid(), name, songs: [so.id] }); savePlaylists(); toast('🎶 “' + name + '” criada com ' + so.title); rerender(); }); return; }
      const pl = S.playlists.find((x) => x.id === b.dataset.pl);
      const i = pl.songs.indexOf(so.id);
      if (i >= 0) { pl.songs.splice(i, 1); toast('Tirada de “' + pl.name + '”'); } else { pl.songs.push(so.id); toast('🎶 Adicionada a “' + pl.name + '”'); }
      savePlaylists(); rerender();
    });
  }

  // ---------------------------------------------------------------- fila
  screens.queue = {
    render(el) {
      el.innerHTML = '<div class="screen-head"><button class="btn icon-only" data-f data-act="back">←</button><h1>Fila</h1><span class="grow"></span>' +
        (S.queue.length ? '<button class="btn primary" data-f data-autofocus data-act="playQueue">▶ Tocar fila</button><button class="btn danger" data-f data-act="clearQueue">Limpar</button>' : '') + '</div>' +
        (S.queue.length ? '<div class="results-list">' + S.queue.map((it, i) => {
          const s = S.byId.get(it.songId); const p = profileOf(it);
          if (!s) return '';
          return '<div class="result" style="cursor:default"><span class="dim" style="width:2rem;text-align:center;font-weight:900">' + (i + 1) + '</span>' + avatar(p) +
            '<div class="info"><div class="t ellipsis">' + esc(s.title) + '</div><div class="a ellipsis">' + esc(p.name) + ' · ' + esc(s.artist || '') + (it.from ? ' · 📱' : '') + '</div></div>' +
            '<div class="side">' + (i > 0 ? '<button class="btn small" data-f data-act="qup" data-q="' + it.qid + '">▲ Subir</button>' : '') +
            '<button class="btn small" data-f data-act="qnow" data-q="' + it.qid + '">▶ Agora</button>' +
            '<button class="btn small danger" data-f data-act="qdel" data-q="' + it.qid + '">✕</button></div></div>';
        }).join('') + '</div><p class="dim" style="margin-top:1rem">A fila alterna os cantores automaticamente: ninguém canta duas vezes seguidas enquanto outra pessoa espera.</p>'
          : '<div class="empty"><div class="big-ic">📋</div><h3>A fila está vazia</h3><p>Escolha uma música e toque em “Adicionar à fila”, ou peça pelo celular.</p><button class="btn primary" data-f data-act="go" data-to="search">🔎 Buscar música</button></div>');
    }
  };
  ACTIONS.qdel = (el) => { removeFromQueue(el.dataset.q); rerender(); };
  ACTIONS.qup = (el) => {
    const i = S.queue.findIndex((x) => x.qid === el.dataset.q);
    if (i > 0) { const [it] = S.queue.splice(i, 1); S.queue.splice(i - 1, 0, it); queueChanged(); rerender(); }
  };
  ACTIONS.qnow = (el) => {
    const i = S.queue.findIndex((x) => x.qid === el.dataset.q);
    if (i >= 0) { const [it] = S.queue.splice(i, 1); queueChanged(); startItem(it); }
  };
  ACTIONS.clearQueue = () => confirmModal('Limpar a fila?', (S.queue.length === 1 ? 'A música será removida da fila.' : 'Todas as ' + S.queue.length + ' músicas serão removidas da fila.'), 'Limpar', () => { S.queue = []; queueChanged(); rerender(); });

  // ---------------------------------------------------------------- ranking
  const rankState = { tab: 'top' };
  screens.ranking = {
    render(el) {
      const R = S.ranking;
      const avg = R.length ? (R.reduce((a, r) => a + r.score, 0) / R.length) : 0;
      const best = R.reduce((m, r) => Math.max(m, r.score), 0);
      let rows;
      if (rankState.tab === 'top') rows = R.slice().sort((a, b) => b.score - a.score).slice(0, 10);
      else if (rankState.tab === 'recent') rows = R.slice(-30).reverse();
      else {
        const by = {};
        R.forEach((r) => { const k = r.pid || r.pname; if (!by[k] || by[k].score < r.score) by[k] = Object.assign({}, r, { n: 0, sum: 0 }); });
        R.forEach((r) => { const k = r.pid || r.pname; by[k].n++; by[k].sum += r.score; });
        rows = Object.values(by).sort((a, b) => (b.sum / b.n) - (a.sum / a.n));
      }
      const tabs = [['top', '🏆 Top 10'], ['recent', '🕘 Recentes'], ['singers', '👥 Por cantor']];
      el.innerHTML = '<div class="screen-head"><button class="btn icon-only" data-f data-act="back">←</button><h1>Ranking</h1><span class="grow"></span>' +
        (R.length ? '<button class="btn small danger" data-f data-act="clearRank">Limpar ranking</button>' : '') + '</div>' +
        '<div class="stats-row"><div class="stat"><b>' + R.length + '</b><span>apresentações</span></div><div class="stat"><b>' + avg.toFixed(1) + '</b><span>média</span></div><div class="stat"><b>' + best.toFixed(1) + '</b><span>melhor nota</span></div></div>' +
        '<div class="chips" data-group="rtabs">' + tabs.map((t) => '<button class="chip' + (rankState.tab === t[0] ? ' on' : '') + '" data-f data-act="rtab" data-v="' + t[0] + '">' + t[1] + '</button>').join('') + '</div>' +
        (rows.length ? '<table class="rank-table"><tr><th>#</th><th>Nota</th><th>Cantor</th><th>' + (rankState.tab === 'singers' ? 'Média · Apresentações' : 'Música') + '</th><th>' + (rankState.tab === 'singers' ? 'Melhor música' : 'Data') + '</th></tr>' +
          rows.map((r, i) => {
            const p = profileById(r.pid) || { name: r.pname, emoji: r.pemoji, color: r.pcolor };
            return '<tr class="r' + (i === 0 && rankState.tab !== 'recent' ? ' top1' : '') + '"><td>' + (i + 1) + '</td><td class="score">' + r.score.toFixed(1) + '</td><td><span class="singer-chip">' + avatar(p) + esc(p.name) + '</span></td>' +
              (rankState.tab === 'singers' ? '<td>' + (r.sum / r.n).toFixed(1) + ' · ' + r.n + 'x</td><td class="muted">' + esc(r.title) + '</td>'
                : '<td>' + esc(r.title) + (r.src === 'mic' ? ' 🎙' : r.src === 'plateia' ? ' 👥' : '') + '</td><td class="muted">' + fmtDate(r.date) + '</td>') + '</tr>';
          }).join('') + '</table>'
          : '<div class="empty"><div class="big-ic">🏆</div><h3>Ninguém cantou ainda</h3><p>As notas aparecem aqui depois de cada apresentação.</p></div>');
    }
  };
  ACTIONS.rtab = (el) => { rankState.tab = el.dataset.v; rerender(); };
  ACTIONS.clearRank = () => confirmModal('Limpar o ranking?', 'Todas as notas serão apagadas.', 'Limpar', () => { S.ranking = []; saveRanking(); rerender(); });

  // ---------------------------------------------------------------- cantores
  screens.profiles = {
    render(el) {
      el.innerHTML = '<div class="screen-head"><button class="btn icon-only" data-f data-act="back">←</button><h1>Cantores</h1></div>' +
        '<p class="muted" style="margin-top:-.6rem">Cada cantor tem favoritas, histórico e notas próprias. Quem pede pelo celular entra aqui sozinho.</p>' +
        '<div class="singers">' + S.profiles.map((p) => {
          const n = S.ranking.filter((r) => r.pid === p.id);
          const best = n.reduce((m, r) => Math.max(m, r.score), 0);
          return '<button class="singer" data-f data-act="editProfile" data-id="' + p.id + '">' + avatar(p) + '<span>' + esc(p.name) + '</span><small class="dim">' + (n.length ? mus(n.length) + ' · melhor ' + best.toFixed(1) : 'novo') + '</small></button>';
        }).join('') +
        '<button class="singer add" data-f data-act="newProfile"><span class="avatar">＋</span><span>Novo cantor</span></button></div>';
    }
  };
  ACTIONS.newProfile = () => profileEditor(null);
  ACTIONS.editProfile = (el) => profileEditor(profileById(el.dataset.id));

  // ---------------------------------------------------------------- ajustes
  const SETTINGS_UI = [
    { section: 'Durante a música' },
    { k: 'vocalDefault', t: 'Voz guia nas músicas convertidas', d: 'Quanto da voz original continua tocando bem baixinho para ajudar', vals: [0, 0.1, 0.2, 0.35], fmt: (v) => Math.round(v * 100) + '%' },
    { k: 'lyrSize', t: 'Tamanho da letra', vals: ['p', 'm', 'g', 'gg'], fmt: (v) => ({ p: 'Pequena', m: 'Média', g: 'Grande', gg: 'Enorme' }[v]) },
    { k: 'lyrColor', t: 'Cor da letra cantada', vals: ['ciano', 'amarelo', 'rosa', 'verde', 'laranja'], fmt: (v) => ({ ciano: '🔵 Azul', amarelo: '🟡 Amarela', rosa: '🩷 Rosa', verde: '🟢 Verde', laranja: '🟠 Laranja' }[v]) },
    { k: 'lyrPos', t: 'Posição da letra', vals: ['baixo', 'meio'], fmt: (v) => ({ baixo: 'Embaixo', meio: 'No meio da tela' }[v]) },
    { k: 'bgMode', t: 'Fundo durante a música', d: '“Fundo do Palco” usa só o som do vídeo e desenha o fundo, a letra e o nome do app, sem logos e propagandas dos canais. Dá para trocar por música no botão 🖼 do player', vals: ['video', 'palco'], fmt: (v) => ({ video: 'Vídeo original', palco: 'Fundo do Palco' }[v]) },
    { k: 'bgTheme', t: 'Tema do Fundo do Palco', d: () => 'Automático: Natal em dezembro e variado no resto do ano. “Minhas fotos”: fotos e vídeos da pasta ' + ((S.info.uploadDir || 'Palco') + '/Fundos') + ' (ou envie pelo celular, aba Enviar)', vals: ['auto', 'natal', 'neon', 'disco', 'luau', 'fotos'], fmt: (v) => v === 'auto' ? 'Automático' : PalcoBg.THEMES[v].ic + ' ' + PalcoBg.THEMES[v].name },
    { k: 'statusMode', t: 'Avisos na tela durante a música', d: 'O que os convidados veem sobre voz e letra. “Só problemas” mostra apenas o que precisa ser resolvido (áudio mono, sem letra)', vals: ['avisos', 'nada', 'tudo'], fmt: (v) => ({ avisos: 'Só problemas', nada: 'Nenhum', tudo: 'Tudo' }[v]) },
    { k: 'showQr', t: 'QR Codes na tela', d: 'Mostra os códigos para pedir música e reagir pelo celular', bool: true },
    { k: 'lyricsDelay', t: 'Atraso padrão da letra', d: 'Use se a TV/caixa de som tiver atraso de áudio (Bluetooth)', vals: [0, 0.15, 0.3, 0.5, -0.15], fmt: (v) => (v > 0 ? '+' : '') + v.toFixed(2) + 's' },
    { section: 'Intervalo entre cantores' },
    { k: 'bgm', t: 'Música de fundo nos intervalos', d: () => 'Toca baixinho enquanto chama o próximo cantor e na tela da nota. Músicas da pasta ' + ((S.info.uploadDir || 'Palco') + '/Intervalo') + ' (ou envie pelo celular, aba Enviar)', bool: true },
    { k: 'bgmVol', t: 'Volume da música de intervalo', vals: [0.2, 0.35, 0.5, 0.7], fmt: (v) => Math.round(v * 100) + '%' },
    { section: 'Fila e cantores' },
    { k: 'askSinger', t: 'Perguntar quem vai cantar', d: 'Ao escolher uma música na TV', bool: true },
    { k: 'autoNext', t: 'Tocar a fila automaticamente', d: 'Chama o próximo cantor ao terminar', bool: true },
    { k: 'introSecs', t: 'Tempo de chamada do próximo cantor', d: 'Contagem antes de começar', vals: [5, 8, 12, 20], fmt: (v) => v + ' s' },
    { section: 'Nota' },
    { k: 'showScore', t: 'Mostrar nota no final', bool: true },
    { k: 'useMic', t: 'Dar nota pelo microfone do aparelho', d: 'Ritmo, afinação e melodia. Funciona em celular e tablet. Na TV/Fire Stick, use a votação pelo celular', bool: true },
    { k: 'scoreMode', t: 'Sem microfone, a nota vem de', d: 'Votos da plateia pelo celular. “Surpresa” sorteia uma nota se ninguém votar', vals: ['surpresa', 'plateia', 'off'], fmt: (v) => ({ surpresa: 'Plateia + surpresa', plateia: 'Só plateia', off: 'Desligado' }[v]) },
    { section: 'Letras' },
    { k: 'autoLyrics', t: 'Buscar letras automaticamente', d: 'Quando chega uma música nova (precisa de internet)', bool: true }
  ];
  screens.settings = {
    render(el) {
      const st = S.settings;
      let html = '<div class="screen-head"><button class="btn icon-only" data-f data-act="back">←</button><h1>Ajustes</h1></div><div class="settings">';
      SETTINGS_UI.forEach((it) => {
        if (it.section) { html += '<div class="section-title">' + it.section + '</div>'; return; }
        const v = st[it.k];
        html += '<button class="setting" data-f data-act="setting" data-k="' + it.k + '"><div class="lbl"><b>' + it.t + '</b>' + (it.d ? '<small>' + esc(typeof it.d === 'function' ? it.d() : it.d) + '</small>' : '') + '</div>' +
          (it.bool ? '<span class="toggle' + (v ? ' on' : '') + '"></span>' : '<span class="val">' + esc(it.fmt(v)) + '</span>') + '</button>';
      });
      html += '<div class="section-title">Biblioteca</div>' +
        '<button class="setting" data-f data-act="rescan"><div class="lbl"><b>🔄 Procurar músicas de novo</b><small>Aparelho, pendrive e cartão de memória. Pasta de envio: ' + esc(S.info.uploadDir || '—') + '</small></div></button>' +
        '<button class="setting" data-f data-act="clearHistory"><div class="lbl"><b>Limpar histórico</b><small>“Cantadas recentemente” e contagem de vezes</small></div></button>' +
        '<div class="section-title">Sobre</div><div class="setting" style="cursor:default"><div class="lbl"><b>Palco Karaokê ' + esc(S.info.version || deviceInfo().version || '') + '</b><small>' + esc(deviceName()) + ' · Letras sincronizadas: LRCLIB (comunidade)</small></div></div>';
      el.innerHTML = html + '</div>';
    }
  };
  ACTIONS.setting = async (el) => {
    const it = SETTINGS_UI.find((x) => x.k === el.dataset.k);
    const st = S.settings;
    if (it.bool) st[it.k] = !st[it.k];
    else st[it.k] = it.vals[(it.vals.indexOf(st[it.k]) + 1) % it.vals.length];
    if (it.k === 'useMic' && st.useMic) {
      const ok = await enableMic();
      if (!ok) st.useMic = false;
    }
    if (it.k === 'useMic' && !st.useMic && scorer) scorer.stop();
    applyLyricStyle();
    saveSettings();
    rerender();
  };
  ACTIONS.clearHistory = () => confirmModal('Limpar o histórico?', '', 'Limpar', () => {
    S.history = []; saveHistory();
    Object.keys(S.meta).forEach((k) => { delete S.meta[k].plays; delete S.meta[k].last; });
    saveMeta(); rebuildSongs(); rerender();
  });

  function deviceName() {
    const d = deviceInfo();
    if (d.model) return d.model + (d.tv ? ' (TV)' : '');
    if (IS_DESKTOP) return /Linux/.test(navigator.userAgent) ? 'Computador com Linux' : 'Computador';
    return 'Navegador';
  }
  function deviceInfo() { try { return NATIVE ? JSON.parse(NATIVE.deviceInfo()) : {}; } catch (e) { return {}; } }

  // ---------------------------------------------------------------- conectar celular
  screens.connect = {
    render(el) {
      const url = S.info.remote;
      el.innerHTML = '<div class="screen-head"><button class="btn icon-only" data-f data-act="back">←</button><h1>Conectar celular</h1></div>' +
        (url ? '<div class="hero"><div class="qr-box"><div class="qr" style="width:14rem;height:14rem">' + qrImg(url) + '</div></div><div class="txt">' +
          '<div class="kicker">Mesma rede Wi-Fi</div><h2>Aponte a câmera do celular</h2>' +
          '<p>Ou digite no navegador:<br><b style="font-size:1.4rem;color:#fff">' + esc(url.replace('http://', '')) + '</b></p>' +
          '<ul class="steps"><li><b>Pedir músicas</b> e entrar na fila com o seu nome</li><li><b>Mandar emojis</b> que aparecem na tela</li><li><b>Votar</b> na nota de quem está cantando</li><li><b>Controlar</b> a música: pausar, pular, tom e voz guia</li><li><b>Enviar vídeos e músicas</b> do celular para cá</li></ul>' +
          '<button class="btn" data-f data-act="back">Voltar</button></div></div>'
          : '<div class="empty"><div class="big-ic">📶</div><h3>Sem rede</h3><p>Conecte este aparelho ao Wi-Fi para usar o celular como controle.</p><button class="btn" data-f data-act="refreshInfo">Tentar de novo</button></div>');
    }
  };
  ACTIONS.refreshInfo = async () => { await loadInfo(); rerender(); };

  // ---------------------------------------------------------------- adicionar músicas
  screens.import = {
    render(el) {
      const url = S.info.remote;
      const canPick = IS_DESKTOP || (NATIVE && NATIVE.canPickFiles && NATIVE.canPickFiles());
      const pending = S.songs.filter(needsLyrics).length;
      el.innerHTML = '<div class="screen-head"><button class="btn icon-only" data-f data-act="back">←</button><h1>Adicionar músicas</h1></div>' +
        '<div class="panels">' +
        '<div class="panel"><h3>📱 Pelo celular <span class="pill ok">recomendado</span></h3><p>Abra o controle pelo QR Code e vá em <b>Enviar</b>. Funciona com vídeos e músicas do celular.</p>' +
        (url ? '<div class="qr" style="width:9rem;height:9rem">' + qrImg(url + '#enviar') + '</div>' : '<p class="gold">Conecte o aparelho ao Wi-Fi.</p>') + '</div>' +
        (canPick ? '<div class="panel"><h3>📂 Deste aparelho</h3><p>Escolha vídeos ou músicas guardados aqui. Eles são copiados para a pasta do Palco.</p><button class="btn primary" data-f data-autofocus data-act="pick">Escolher arquivos</button></div>' : '') +
        '<div class="panel"><h3>📁 Pasta do Palco</h3><p>Copie vídeos e músicas para <b style="word-break:break-all">' + esc(S.info.uploadDir || 'a pasta Palco') + '</b>. Eles aparecem sozinhos em alguns segundos. Subpastas viram categorias (ex.: <b>Sertanejo/Artista - Música.mp4</b>).</p></div>' +
        '<div class="panel"><h3>💾 Outras pastas e pendrives</h3><p>Já tem uma pasta de karaokê ou um pendrive? Adicione à biblioteca sem copiar nada.</p><button class="btn" data-f data-act="go" data-to="folders">📁 Pastas de músicas</button></div>' +
        '<div class="panel"><h3>✨ Virar karaokê</h3><p>Vídeos e músicas normais viram karaokê: a voz é removida na hora e a letra aparece sincronizada (busca automática pela internet). ' +
        (pending ? '<b>' + mus(pending) + '</b> ainda sem letra.' : 'Todas as músicas já têm letra ou são karaokê.') + '</p>' +
        (pending ? '<button class="btn primary" data-f data-act="autoAll">Buscar letras agora</button>' : '') + '</div>' +
        '<div class="panel"><h3>ℹ️ Formatos</h3><p>Vídeo: MP4, MKV, WEBM, MOV. Áudio: MP3, M4A, OGG, WAV, FLAC.<br>Um arquivo <b>.lrc</b> com o mesmo nome da música vira a letra automaticamente.<br>Arquivos com “karaokê”, “playback” ou “instrumental” no nome ou na pasta são tratados como karaokê prontos.</p></div>' +
        '</div>';
    }
  };

  // seletor de arquivos no computador (Linux): copia para a pasta do Palco
  function pickLocalFiles() {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.multiple = true;
    inp.accept = 'video/*,audio/*,.lrc,.mkv,.webm,.mp4,.mp3,.m4a,.flac,.ogg,.opus,.wav';
    inp.onchange = async () => {
      const files = Array.prototype.slice.call(inp.files || []);
      let ok = 0;
      for (let i = 0; i < files.length; i++) {
        toast('📥 Copiando ' + (i + 1) + '/' + files.length + ': ' + files[i].name, 60000);
        try {
          const r = await fetch('/api/import?name=' + encodeURIComponent(files[i].name), { method: 'POST', body: files[i] });
          if (r.ok) ok++;
        } catch (e) { /* segue para o próximo */ }
      }
      window.palco.onImportDone(ok);
    };
    inp.click();
  }

  // ================================================================== modais
  function openModal(html, opts) {
    opts = opts || {};
    const m = document.createElement('div');
    m.className = 'modal';
    m.innerHTML = '<div class="box">' + html + '</div>';
    m._onClose = opts.onClose;
    m.addEventListener('click', (e) => { if (e.target === m) closeModal(m); });
    $('#modals').appendChild(m);
    setTimeout(() => Nav.focusFirst(m), 20);
    return m;
  }
  function closeModal(m) {
    m = m || $('#modals .modal:last-child');
    if (!m) return;
    m.remove();
    if (m._onClose) m._onClose();
    const next = $('#modals .modal:last-child');
    setTimeout(() => Nav.focusFirst(next || undefined), 20);
  }
  function closeAllModals() { $$('#modals .modal').forEach((m) => m.remove()); }

  function confirmModal(title, text, okLabel, onOk, cancelLabel) {
    const m = openModal('<h2>' + esc(title) + '</h2>' + (text ? '<p class="sub">' + esc(text) + '</p>' : '') +
      '<div class="actions"><button class="btn danger" data-f data-r="ok">' + esc(okLabel || 'OK') + '</button><button class="btn" data-f data-autofocus data-r="no">' + esc(cancelLabel || 'Cancelar') + '</button></div>');
    $('[data-r="ok"]', m).onclick = () => { closeModal(m); onOk(); };
    $('[data-r="no"]', m).onclick = () => closeModal(m);
  }

  function songModal(s) {
    const ly = s.kind === 'karaoke' ? '' : s.lyr ? '<span class="pill ok">✓ Letra pronta</span>' : '<span class="pill nolyr">Sem letra ainda</span>';
    const m = openModal('<div class="song-head">' + (THUMB[s.id] ? '<div class="art-lg thumb" style="' + bgUrl(THUMB[s.id]) + '"></div>' : '<div class="art-lg" style="' + artStyle(s.artist + s.title) + '">' + esc(initials(s.title)) + '</div>') + '<div>' +
      '<h2>' + esc(s.title) + '</h2><div class="muted">' + esc(s.artist || 'Artista desconhecido') + '</div>' +
      '<div class="tags">' + kindPill(s) + ly + (s.code ? '<span class="pill">Cód. ' + esc(s.code) + '</span>' : '') + (s.folder ? '<span class="pill">📁 ' + esc(s.folder) + '</span>' : '') + (s.plays ? '<span class="pill">' + s.plays + 'x cantada</span>' : '') + '</div></div></div>' +
      '<div class="action-grid">' +
      '<button class="btn primary" data-f data-autofocus data-r="now">🎤 Cantar agora</button>' +
      '<button class="btn" data-f data-r="queue">➕ Adicionar à fila</button>' +
      '<button class="btn" data-f data-r="fav">' + (s.fav ? '💔 Tirar das favoritas' : '❤️ Favoritar') + '</button>' +
      '<button class="btn" data-f data-r="plist">🎶 Playlist</button>' +
      (s.kind === 'music' ? '<button class="btn" data-f data-r="wizard">✨ ' + (s.lyr ? 'Letra e sincronia' : 'Transformar em karaokê') + '</button>' : '<button class="btn" data-f data-r="wizard">📝 Letra na tela</button>') +
      '<button class="btn" data-f data-r="kind">' + (s.kind === 'karaoke' ? '🔁 É uma música normal' : '🔁 Já é karaokê') + '</button>' +
      '<button class="btn" data-f data-r="edit">✏️ Editar informações</button>' +
      (s.src === 'palco' ? '<button class="btn danger" data-f data-r="del">🗑 Remover música</button>' : '<button class="btn" data-f data-r="hide">🙈 Ocultar música</button>') +
      '</div>');
    $('[data-r="now"]', m).onclick = () => { closeModal(m); chooseSinger(s, true); };
    $('[data-r="queue"]', m).onclick = () => { closeModal(m); chooseSinger(s, false); };
    $('[data-r="plist"]', m).onclick = () => { closeModal(m); playlistPicker(s); };
    $('[data-r="fav"]', m).onclick = () => { setMeta(s.id, { fav: !s.fav }); closeModal(m); toast(s.fav ? 'Removida das favoritas' : '❤️ Adicionada às favoritas'); rerender(); };
    $('[data-r="wizard"]', m).onclick = () => { closeModal(m); show('wizard', { id: s.id }); };
    $('[data-r="kind"]', m).onclick = () => {
      const k = s.kind === 'karaoke' ? 'music' : 'karaoke';
      setMeta(s.id, { kind: k });
      closeModal(m);
      toast(k === 'karaoke' ? 'Marcada como karaokê (toca sem remover voz)' : 'Marcada como música (a voz será removida)');
      rerender();
    };
    $('[data-r="edit"]', m).onclick = () => { closeModal(m); editInfo(s); };
    const hideBtn = $('[data-r="hide"]', m);
    if (hideBtn) hideBtn.onclick = () => {
      closeModal(m); hideSong(s);
      toast('🙈 Música oculta. Para voltar: Pastas de músicas.', 3500);
      rerender();
    };
    const delBtn = $('[data-r="del"]', m);
    if (delBtn) delBtn.onclick = () => {
      closeModal(m);
      confirmModal('Remover “' + s.title + '”?', 'O arquivo ' + s.file + ' será apagado da pasta do Palco.', 'Remover', async () => {
        try {
          const r = await fetch('/api/delete/' + encodeURIComponent(s.id), { method: 'POST' });
          if (!r.ok) throw new Error();
          S.queue = S.queue.filter((it) => it.songId !== s.id); queueChanged();
          await store.del('lrc_' + s.id);
          await loadLibrary(false);
          toast('🗑 Música removida');
        } catch (e) { toast('Não foi possível remover a música'); }
        rerender();
      });
    };
  }

  function editInfo(s) {
    const m = openModal('<h2>Editar informações</h2><p class="sub">' + esc(s.file) + '</p>' +
      '<div class="field"><label>Música</label><input class="input" data-f data-autofocus id="eiT" value="' + esc(s.title) + '"></div>' +
      '<div class="field"><label>Artista</label><input class="input" data-f id="eiA" value="' + esc(s.artist) + '"></div>' +
      '<div class="field"><label>Código</label><input class="input" data-f id="eiC" inputmode="numeric" value="' + esc(s.code) + '"></div>' +
      '<div class="actions"><button class="btn primary" data-f data-r="ok">Salvar</button><button class="btn" data-f data-r="no">Cancelar</button></div>');
    $('[data-r="ok"]', m).onclick = () => {
      setMeta(s.id, { title: $('#eiT', m).value.trim() || s.title, artist: $('#eiA', m).value.trim(), code: $('#eiC', m).value.trim(), userEdit: 1 });
      closeModal(m); toast('Salvo'); rerender();
    };
    $('[data-r="no"]', m).onclick = () => closeModal(m);
  }

  function chooseSinger(s, now) {
    if (!S.settings.askSinger) { enqueue(s, profileById(S.lastSinger) || GUEST, { now }); return; }
    const list = [GUEST].concat(S.profiles);
    const m = openModal('<h2>Quem vai cantar?</h2><p class="sub">' + esc(s.title) + (s.artist ? ' — ' + esc(s.artist) : '') + '</p><div class="singers">' +
      list.map((p) => '<button class="singer" data-f ' + (p.id === S.lastSinger ? 'data-autofocus ' : '') + 'data-pid="' + p.id + '">' + avatar(p) + '<span>' + esc(p.name) + '</span></button>').join('') +
      '<button class="singer add" data-f data-pid="__new"><span class="avatar">＋</span><span>Novo cantor</span></button></div>');
    $$('[data-pid]', m).forEach((b) => b.onclick = () => {
      closeModal(m);
      if (b.dataset.pid === '__new') {
        profileEditor(null, (p) => enqueue(s, p, { now }));
      } else enqueue(s, profileById(b.dataset.pid) || GUEST, { now });
    });
  }

  function profileEditor(p, after) {
    const isNew = !p;
    const draft = p ? Object.assign({}, p) : { id: 'p' + rid(), name: '', emoji: EMOJIS[Math.floor(Math.random() * EMOJIS.length)], color: COLORS[S.profiles.length % COLORS.length] };
    const m = openModal('<h2>' + (isNew ? 'Novo cantor' : 'Editar cantor') + '</h2>' +
      '<div class="field"><label>Nome</label><input class="input" data-f data-autofocus id="pfN" maxlength="24" value="' + esc(draft.name) + '" placeholder="Ex.: Maria"></div>' +
      '<div class="field"><label>Figurinha</label><div class="emoji-grid">' + EMOJIS.map((e) => '<button data-f data-e="' + e + '" class="' + (e === draft.emoji ? 'on' : '') + '">' + e + '</button>').join('') + '</div></div>' +
      '<div class="field"><label>Cor</label><div class="color-row">' + COLORS.map((c) => '<button data-f data-c="' + c + '" class="' + (c === draft.color ? 'on' : '') + '" style="background:' + c + '"></button>').join('') + '</div></div>' +
      '<div class="actions"><button class="btn primary" data-f data-r="ok">Salvar</button>' + (!isNew ? '<button class="btn danger" data-f data-r="del">Excluir</button>' : '') + '<button class="btn" data-f data-r="no">Cancelar</button></div>');
    $$('[data-e]', m).forEach((b) => b.onclick = () => { draft.emoji = b.dataset.e; $$('[data-e]', m).forEach((x) => x.classList.toggle('on', x === b)); });
    $$('[data-c]', m).forEach((b) => b.onclick = () => { draft.color = b.dataset.c; $$('[data-c]', m).forEach((x) => x.classList.toggle('on', x === b)); });
    $('[data-r="ok"]', m).onclick = () => {
      draft.name = $('#pfN', m).value.trim();
      if (!draft.name) { toast('Digite um nome'); Nav.focus($('#pfN', m)); return; }
      if (isNew) S.profiles.push(draft); else Object.assign(p, draft);
      saveProfiles(); closeModal(m); rerender();
      if (after) after(isNew ? draft : p);
    };
    $('[data-r="no"]', m).onclick = () => closeModal(m);
    const del = $('[data-r="del"]', m);
    if (del) del.onclick = () => { S.profiles = S.profiles.filter((x) => x.id !== p.id); saveProfiles(); closeModal(m); rerender(); };
  }

  function findOrCreateProfile(name, emoji) {
    name = String(name || '').trim().slice(0, 24) || 'Convidado';
    if (norm(name) === 'convidado') return GUEST;
    let p = S.profiles.find((x) => norm(x.name) === norm(name));
    if (!p) {
      p = { id: 'p' + rid(), name, emoji: EMOJIS.indexOf(emoji) >= 0 ? emoji : EMOJIS[hash(name) % EMOJIS.length], color: COLORS[hash(name) % COLORS.length], phone: true };
      S.profiles.push(p);
      saveProfiles();
    } else if (emoji && EMOJIS.indexOf(emoji) >= 0 && p.emoji !== emoji) { p.emoji = emoji; saveProfiles(); }
    return p;
  }

  // ================================================================== fila
  function fairOrder(q) {
    const groups = new Map();
    q.forEach((it) => { if (!groups.has(it.pid)) groups.set(it.pid, []); groups.get(it.pid).push(it); });
    const out = [];
    for (let r = 0; out.length < q.length; r++) groups.forEach((g) => { if (g[r]) out.push(g[r]); });
    return out;
  }

  function enqueue(s, p, opts) {
    opts = opts || {};
    p = p || GUEST;
    S.lastSinger = p.id;
    const item = { qid: rid(), songId: s.id, pid: p.id, singer: { name: p.name, emoji: p.emoji, color: p.color }, from: opts.from || null, cid: opts.cid || null, added: Date.now() };
    if (!s.lyr && S.settings.autoLyrics && (s.kind === 'music' || bgOn(s))) autoLyrics(s, { silent: false, force: true, any: true });
    if (opts.now) { startItem(item); return; }
    S.queue.push(item);
    S.queue = fairOrder(S.queue);
    queueChanged();
    const pos = S.queue.indexOf(item) + 1;
    if (!opts.quiet) toast('➕ ' + p.emoji + ' ' + p.name + ' — ' + s.title + ' (' + pos + 'º na fila)');
    if (current !== 'player' && current !== 'intro' && current !== 'score') rerender();
  }

  function removeFromQueue(qid) {
    S.queue = S.queue.filter((x) => x.qid !== qid);
    queueChanged();
  }

  function queueChanged() { saveQueue(); publishState(); }

  function playNext(fromUser) {
    const it = S.queue.shift();
    queueChanged();
    if (!it) { if (fromUser) toast('A fila está vazia'); goHome(); return; }
    if (fromUser || !S.settings.introSecs) startItem(it); else showIntro(it);
  }

  // andamento: muda a velocidade sem mudar o tom; a letra acompanha porque segue o tempo da música
  function setRate(v) {
    video.preservesPitch = true; video.mozPreservesPitch = true; video.webkitPreservesPitch = true;
    video.defaultPlaybackRate = v;
    video.playbackRate = v;
  }

  // ================================================================== música de fundo nos intervalos
  const BGM = {
    el: null, list: null, timer: null, on: false,
    async start() {
      if (!S.settings.bgm || IS_STAGE) return;
      if (!this.list) { try { this.list = (await api.get('/api/backgrounds?kind=intervalo')).items || []; } catch (e) { this.list = []; } }
      if (!this.list.length || this.on) return;
      if (!this.el) { this.el = new Audio(); this.el.addEventListener('ended', () => this.next()); }
      this.on = true;
      this.next();
    },
    next() {
      if (!this.on || !this.list.length) return;
      const it = this.list[Math.floor(Math.random() * this.list.length)];
      this.el.src = it.url;
      this.el.volume = 0;
      this.el.play().catch(() => {});
      this.fade(S.settings.bgmVol || 0.35);
    },
    fade(to, done) {
      clearInterval(this.timer);
      const el = this.el;
      this.timer = setInterval(() => {
        const v = el.volume + (to > el.volume ? 0.03 : -0.05);
        if ((to > el.volume && v >= to) || (to <= el.volume && v <= to)) { el.volume = Math.max(0, Math.min(1, to)); clearInterval(this.timer); if (done) done(); }
        else el.volume = Math.max(0, Math.min(1, v));
      }, 80);
    },
    stop() {
      if (!this.on || !this.el) return;
      this.on = false;
      this.fade(0, () => this.el.pause());
    },
    reset() { this.list = null; }
  };

  // ================================================================== aparência da letra
  const LY_COLORS = { ciano: '#67e8f9', amarelo: '#fde047', rosa: '#f9a8d4', verde: '#86efac', laranja: '#fdba74' };
  function applyLyricStyle() {
    const st = S.settings;
    const root = document.documentElement.style;
    root.setProperty('--ly-scale', ({ p: 0.8, m: 1, g: 1.2, gg: 1.4 })[st.lyrSize] || 1);
    root.setProperty('--ly-hi', LY_COLORS[st.lyrColor] || LY_COLORS.ciano);
    document.body.classList.toggle('ly-meio', st.lyrPos === 'meio');
  }

  // ================================================================== Fundo do Palco
  function bgOn(s) { if (s.type === 'audio') return true; const m = S.meta[s.id] || {}; return (m.bg || S.settings.bgMode) === 'palco'; }
  function wantsLyrics(s) { return bgOn(s) || !(s.kind === 'karaoke' && s.type === 'video'); }
  function themeFor(s) {
    const t = S.settings.bgTheme;
    if (t && t !== 'auto') return t;
    if (new Date().getMonth() === 11) return 'natal';
    return ['neon', 'disco', 'luau'][hash(s.id) % 3];
  }
  async function applyBg(s) {
    const on = bgOn(s);
    P.el.classList.toggle('palco-bg', on);
    if (on) await PalcoBg.render($('#palcoBg'), themeFor(s)); else PalcoBg.hide($('#palcoBg'));
  }

  // ================================================================== player
  const video = $('#video');
  const engine = new PalcoAudio.AudioEngine(video);
  let scorer = null;
  const lyricsView = new Lyrics.LyricsView($('#lyrics'));
  let lyricsData = null;
  let controlsTimer = null, idleTimer = null, loopId = 0;
  const P = { el: $('#player'), monoWarned: false, lastTick: 0, lastProg: 0, lastViz: 0, nextShown: false, failed: false };

  async function enableMic() {
    if (NATIVE && NATIVE.hasMicHardware && !NATIVE.hasMicHardware()) { toast('Este aparelho não tem microfone. Use a votação pelo celular.', 4000); return false; }
    try {
      await engine.init();
      if (!scorer) scorer = new PalcoAudio.Scorer(engine);
      await scorer.start();
      toast('🎙 Microfone ligado: a nota vai considerar ritmo, afinação e melodia');
      return true;
    } catch (e) {
      console.warn(e);
      toast('Não foi possível usar o microfone', 3500);
      return false;
    }
  }

  async function startItem(item) {
    BGM.stop();
    const s = S.byId.get(item.songId);
    if (!s) { toast('Música não encontrada'); playNext(); return; }
    closeAllModals();
    S.now = item;
    const p = profileOf(item);
    S.perf = { id: rid(), item, votes: {}, reactions: {}, start: Date.now() };
    const m = S.meta[s.id] || {};
    P.monoWarned = false; P.mono = false; P.nextShown = false; P.failed = false;
    engine.resetMono();
    if (scorer) scorer.reset();

    // interface
    show('player');
    P.el.classList.toggle('audio-only', s.type === 'audio');
    $('#aTitle').textContent = s.title;
    $('#aArtist').textContent = s.artist || '';
    $('#pAvatar').outerHTML = avatar(p).replace('class="avatar ', 'id="pAvatar" class="avatar ');
    $('#pTitle').textContent = s.title + (s.artist ? ' — ' + s.artist : '') + (s.code ? '  ·  ' + s.code : '');
    $('#pSinger').textContent = '🎤 ' + p.name + ' está cantando';
    $('#nextBanner').classList.remove('show');
    const remote = S.info.remote;
    const showQr = S.settings.showQr && !!remote;
    $('#qrLeft').classList.toggle('hidden', !showQr);
    $('#qrRight').classList.toggle('hidden', !showQr);
    if (showQr && !$('#qrL').innerHTML) { $('#qrL').innerHTML = qrImg(remote + '#musicas'); $('#qrR').innerHTML = qrImg(remote + '#reagir'); }
    hideControls();
    wake();

    // letra
    lyricsData = null;
    lyricsView.set(null);
    P.el.classList.remove('lyrics-on');
    const wantLyrics = wantsLyrics(s);
    applyBg(s);
    P.trimStart = m.trimStart || 0; P.trimEnd = m.trimEnd || 0;
    if (wantLyrics) {
      loadLyricsFor(s).then((txt) => {
        if (S.now !== item || !txt) return;
        const d = Lyrics.parseLRC(txt);
        if (d.lines.length && Lyrics.isSynced(txt)) {
          lyricsData = d;
          lyricsView.set(d);
          P.el.classList.add('lyrics-on');
          updateStatus();
        }
      });
    }

    // áudio
    const vocal = s.kind === 'karaoke' ? 1 : (m.vocal != null ? m.vocal : S.settings.vocalDefault);
    try {
      await engine.init();
      engine.set({ vocal, channel: m.channel || 'stereo', semitones: m.semitones || 0 });
      await engine.resume();
    } catch (e) {
      console.warn('Web Audio indisponível', e);
      if (s.kind === 'music') statusToast('Este aparelho não permite remover a voz', 3500, true);
    }
    if (S.settings.useMic && !scorer) { await enableMic(); }
    video.src = '/media/' + encodeURIComponent(s.id);
    setRate(m.rate || 1);
    video.currentTime = 0;
    try { await video.play(); } catch (e) { if (e && e.name !== 'AbortError') console.warn(e); }
    if (P.trimStart && video.currentTime < P.trimStart) video.currentTime = P.trimStart;
    if (s.kind === 'music' && !s.lyr) { if (autoBusy.has(s.id)) statusToast('🔎 Procurando a letra na internet…', 4500, false); else statusToast('Sem letra para esta música. Use 📝 Buscar letra, no topo.', 4500, true); }

    if (wantLyrics && s.lyr && !m.alignDone && !m.lyrManual) autoAlign(s);
    // histórico
    setMeta(s.id, { plays: (m.plays || 0) + 1, last: Date.now() });
    S.history.push({ songId: s.id, pid: p.id, date: Date.now() });
    if (S.history.length > 500) S.history.splice(0, S.history.length - 500);
    saveHistory();
    renderControls();
    publishState();
    cancelAnimationFrame(loopId);
    loopId = requestAnimationFrame(loop);
  }

  async function loadLyricsFor(s) {
    let txt = await store.loadText('lrc_' + s.id);
    if (!txt && s.lrc) txt = await api.text('/api/sidecar/' + encodeURIComponent(s.id)).catch(() => null);
    return txt;
  }

  function lyricsTime() {
    const s = S.now && S.byId.get(S.now.songId);
    const m = (s && S.meta[s.id]) || {};
    const delay = (m.lyrDelay != null ? m.lyrDelay : 0) + (S.settings.lyricsDelay || 0);
    const k = m.lyrScale || 1; // karaokê um pouco mais rápido/lento que a gravação da letra
    return (video.currentTime - delay) * k + (lyricsData ? lyricsData.offset : 0);
  }

  function loop(ts) {
    if (current !== 'player' && current !== 'score') return;
    loopId = requestAnimationFrame(loop);
    if (!S.now) return;
    const t = video.currentTime;
    if (P.trimEnd && t >= P.trimEnd && !video.paused && current === 'player') { finishPerformance(true); return; }
    if (lyricsData) lyricsView.update(lyricsTime());
    if (ts - P.lastProg > 250) {
      P.lastProg = ts;
      const d = video.duration || 0;
      $('#pCur').textContent = fmtTime(t);
      $('#pDur').textContent = fmtTime(d);
      $('#pBar').style.width = d ? (t / d * 100).toFixed(2) + '%' : '0';
      // aviso de próximo
      const endAt = P.trimEnd || d;
      if (endAt && endAt - t < 20 && S.queue[0] && !P.nextShown) {
        P.nextShown = true;
        const ns = S.byId.get(S.queue[0].songId), np = profileOf(S.queue[0]);
        if (ns) {
          const nb = $('#nextBanner');
          nb.innerHTML = avatar(np) + '<div><small>A SEGUIR</small><div><b>' + esc(np.name) + '</b> · ' + esc(ns.title) + '</div></div>';
          nb.classList.add('show');
        }
      }
      // checa áudio mono (remoção de voz impossível)
      if (!P.monoWarned && engine.vocal < 1 && engine.channel === 'stereo' && t > 1 && t < 25) {
        const mono = engine.sampleMono();
        if (mono === true) { P.monoWarned = true; P.mono = true; updateStatus(); statusToast('⚠️ Este arquivo é mono: não dá para remover a voz dele. Procure outra versão da música (ex.: áudio oficial em estéreo).', 7000, true); }
        else if (mono === false) P.monoWarned = true;
      }
    }
    if (scorer && scorer.available && !video.paused && ts - P.lastTick > 80) {
      P.lastTick = ts;
      scorer.tick(lyricsData ? lyricsView.activeAt(lyricsTime()) : null);
    }
    if (P.el.classList.contains('audio-only') && ts - P.lastViz > 33) { P.lastViz = ts; drawViz(); }
  }

  // visualizador para arquivos só de áudio
  const viz = $('#viz');
  let vizData = null;
  function drawViz() {
    if (!engine.analyser) return;
    const w = viz.clientWidth, h = viz.clientHeight;
    if (viz.width !== w || viz.height !== h) { viz.width = w; viz.height = h; }
    const c = viz.getContext('2d');
    if (!vizData) vizData = new Uint8Array(engine.analyser.frequencyBinCount);
    engine.analyser.getByteFrequencyData(vizData);
    c.clearRect(0, 0, w, h);
    const bars = 48, bw = w / bars;
    for (let i = 0; i < bars; i++) {
      const v = vizData[Math.floor(Math.pow(i / bars, 1.6) * vizData.length * 0.7)] / 255;
      const bh = Math.max(4, v * h * 0.45);
      const hue = 270 + i / bars * 60;
      c.fillStyle = 'hsla(' + hue + ',85%,62%,0.55)';
      c.fillRect(i * bw + bw * 0.18, h * 0.62 - bh / 2, bw * 0.64, bh);
    }
  }

  video.addEventListener('ended', () => { if (current === 'player') finishPerformance(true); });
  video.addEventListener('error', () => {
    if (current !== 'player' || P.failed || !video.getAttribute('src')) return;
    P.failed = true;
    toast('❌ Não foi possível tocar este arquivo (formato não suportado neste aparelho)', 5000);
    setTimeout(() => { if (current === 'player') finishPerformance(false); }, 3500);
  });
  video.addEventListener('pause', () => { renderControls(); publishState(); });
  video.addEventListener('play', () => { renderControls(); publishState(); engine.resume(); });

  // ---------------- controles
  // mensagem sobre voz/letra: durante a música, respeita o ajuste "Avisos na tela"
  function statusToast(msg, ms, isProblem) {
    const mode = S.settings.statusMode;
    if (current === 'player' && (mode === 'nada' || (mode === 'avisos' && !isProblem))) return;
    toast(msg, ms);
  }

  // situação do áudio e da letra, no topo do player
  function updateStatus() {
    const s = S.now && S.byId.get(S.now.songId);
    const box = $('#pStatus');
    if (!s || !box) return;
    const chips = [];
    const wantLyrics = wantsLyrics(s);
    if (bgOn(s)) chips.push(['', '🖼 Fundo do Palco']);
    if (s.kind === 'karaoke') chips.push(['', '🎤 Karaokê: voz original mantida']);
    else if (P.mono) chips.push(['warn', '⚠️ Áudio mono: a voz não sai']);
    else if (engine.channel !== 'stereo') chips.push(['', '🎧 ' + (engine.channel === 'left' ? 'Só canal esquerdo' : 'Só canal direito')]);
    else if (!engine.ready) chips.push(['warn', '⚠️ Remoção de voz indisponível']);
    else if (engine.vocal === 0) chips.push(['ok', '🎙 Voz original removida']);
    else if (engine.vocal >= 1) chips.push(['warn', '🎙 Voz original ligada']);
    else chips.push(['ok', '🎙 Voz original ' + Math.round(engine.vocal * 100) + '%']);
    if (wantLyrics) chips.push(lyricsData ? ['ok', '📝 Letra sincronizada'] : autoBusy.has(s.id) ? ['', '📝 Procurando letra…'] : ['warn', '📝 Sem letra']);
    const mode = S.settings.statusMode;
    const shown = mode === 'nada' ? [] : mode === 'avisos' ? chips.filter((c) => c[0] === 'warn') : chips;
    box.innerHTML = shown.map((c) => '<span class="' + c[0] + '">' + esc(c[1]) + '</span>').join('');
    const fl = $('#pFindLyr');
    if (fl) fl.classList.toggle('hidden', !wantLyrics || !!lyricsData);
  }

  function renderControls() {
    const s = S.now && S.byId.get(S.now.songId);
    if (!s) return;
    const m = S.meta[s.id] || {};
    const ch = { stereo: 'Estéreo', left: 'Canal E', right: 'Canal D' }[engine.channel];
    const delay = m.lyrDelay || 0;
    const box = $('#pButtons');
    const focusedAct = document.activeElement && box.contains(document.activeElement) ? document.activeElement.dataset.pc : null;
    box.innerHTML =
      '<button class="btn" data-f data-autofocus data-pc="pause"><span class="ic">' + (video.paused ? '▶' : '⏸') + '</span><span class="tx">' + (video.paused ? 'Tocar' : 'Pausar') + '</span></button>' +
      '<button class="btn" data-f data-pc="restart"><span class="ic">↺</span><span class="tx">Início</span></button>' +
      '<button class="btn" data-f data-pc="next"><span class="ic">⏭</span><span class="tx">Próxima' + (S.queue.length ? ' (' + S.queue.length + ')' : '') + '</span></button>' +
      '<span class="p-group"><button class="btn" data-f data-pc="vocal-">−</button><span class="lbl">🎙 Voz <b>' + Math.round(engine.vocal * 100) + '%</b></span><button class="btn" data-f data-pc="vocal+">+</button></span>' +
      '<span class="p-group"><button class="btn" data-f data-pc="rate-" title="Mais lenta">🐢</button><span class="lbl">⏩ Andamento <b>' + Math.round((video.playbackRate || 1) * 100) + '%</b></span><button class="btn" data-f data-pc="rate+" title="Mais rápida">🐇</button></span>' +
      (engine.canShiftPitch ? '<span class="p-group"><button class="btn" data-f data-pc="pitch-">♭</button><span class="lbl">🎵 Tom <b>' + (engine.semitones > 0 ? '+' : '') + engine.semitones + '</b></span><button class="btn" data-f data-pc="pitch+">♯</button></span>' : '') +
      (lyricsData ? '<span class="p-group"><button class="btn" data-f data-pc="lyr-">−</button><span class="lbl">📝 Letra <b>' + (delay > 0 ? '+' : '') + delay.toFixed(1) + 's</b></span><button class="btn" data-f data-pc="lyr+">+</button><button class="btn" data-f data-pc="syncLyr" title="Aperte OK quando o cantor deveria começar a primeira frase">🎯 Acertar</button><button class="btn" data-f data-pc="lyrAuto" title="Calcular o tempo da letra sozinho">🤖 Auto</button></span>' : '') +
      '<button class="btn" data-f data-pc="channel"><span class="ic">🎧</span><span class="tx">' + ch + '</span></button>' +
      (s.type === 'video' ? '<button class="btn" data-f data-pc="bg"><span class="ic">🖼</span><span class="tx">' + (bgOn(s) ? 'Vídeo original' : 'Fundo do Palco') + '</span></button>' : '') +
      '<span class="p-group"><button class="btn" data-f data-pc="trimStart" title="A música passa a começar neste ponto">✂️ Começar daqui</button><button class="btn" data-f data-pc="trimEnd" title="A música passa a terminar neste ponto">Terminar aqui</button>' +
      ((m.trimStart || m.trimEnd) ? '<button class="btn" data-f data-pc="trimClear" title="Tirar os cortes">✕</button>' : '') + '</span>' +
      '<button class="btn" data-f data-pc="stop"><span class="ic">✕</span><span class="tx">Sair</span></button>';
    $$('[data-pc]', box).forEach((b) => b.onclick = () => playerCmd(b.dataset.pc));
    if (focusedAct) { const f = $('[data-pc="' + focusedAct + '"]', box); if (f) Nav.focus(f, { scroll: false }); }
    updateStatus();
  }

  function playerCmd(cmd) {
    const s = S.now && S.byId.get(S.now.songId);
    if (!s) return;
    const m = S.meta[s.id] || {};
    switch (cmd) {
      case 'pause': case 'playpause': if (video.paused) video.play(); else video.pause(); break;
      case 'play': video.play(); break;
      case 'restart': video.currentTime = P.trimStart || 0; video.play(); if (scorer) scorer.reset(); toast('↺ Do começo'); break;
      case 'next': finishPerformance(false); return;
      case 'stop': stopPlayer(); return;
      case 'findlyrics': {
        video.pause(); video.removeAttribute('src'); video.load();
        S.now = null; S.perf = null; lyricsView.set(null); hideControls();
        stack.length = 0; current = 'home';
        show('wizard', { id: s.id });
        return;
      }
      case 'vocal-': case 'vocal+': {
        const steps = [0, 0.1, 0.2, 0.35, 0.5, 0.75, 1];
        let i = steps.findIndex((x) => x >= engine.vocal - 0.001);
        if (i < 0) i = steps.length - 1;
        i = Math.max(0, Math.min(steps.length - 1, i + (cmd === 'vocal+' ? 1 : -1)));
        engine.set({ vocal: steps[i], channel: 'stereo' });
        setMeta(s.id, { vocal: steps[i], channel: 'stereo' });
        toast(steps[i] === 0 ? '🎙 Voz original removida' : steps[i] === 1 ? '🎙 Voz original completa' : '🎙 Voz guia ' + Math.round(steps[i] * 100) + '%');
        break;
      }
      case 'pitch-': case 'pitch+': {
        const v = Math.max(-6, Math.min(6, engine.semitones + (cmd === 'pitch+' ? 1 : -1)));
        engine.set({ semitones: v });
        setMeta(s.id, { semitones: v });
        toast('🎵 Tom ' + (v > 0 ? '+' : '') + v + (v === 0 ? ' (original)' : ''));
        break;
      }
      case 'lyr-': case 'lyr+': {
        const v = Math.round(((m.lyrDelay || 0) + (cmd === 'lyr+' ? 0.2 : -0.2)) * 10) / 10;
        setMeta(s.id, { lyrDelay: v, lyrManual: 1 });
        toast('📝 Letra ' + (v > 0 ? 'mais tarde ' : v < 0 ? 'mais cedo ' : 'no tempo ') + Math.abs(v).toFixed(1) + 's');
        break;
      }
      case 'channel': {
        const o = ['stereo', 'left', 'right'];
        const c = o[(o.indexOf(engine.channel) + 1) % 3];
        engine.set({ channel: c });
        setMeta(s.id, { channel: c });
        toast(c === 'stereo' ? '🎧 Estéreo' : c === 'left' ? '🎧 Só canal esquerdo (karaokês com voz guia num canal)' : '🎧 Só canal direito');
        break;
      }
      case 'rate-': case 'rate+': {
        const steps = [0.8, 0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15, 1.2];
        let i = steps.indexOf(Math.round((video.playbackRate || 1) * 100) / 100);
        if (i < 0) i = 4;
        i = Math.max(0, Math.min(steps.length - 1, i + (cmd === 'rate+' ? 1 : -1)));
        setRate(steps[i]);
        setMeta(s.id, { rate: steps[i] === 1 ? null : steps[i] });
        toast('⏩ Andamento ' + Math.round(steps[i] * 100) + '%' + (steps[i] === 1 ? ' (original)' : steps[i] < 1 ? ' · mais lenta, mesmo tom' : ' · mais rápida, mesmo tom'));
        break;
      }
      case 'bg': {
        const on = !bgOn(s);
        setMeta(s.id, { bg: on ? 'palco' : 'video' });
        const ns = S.byId.get(s.id);
        applyBg(ns);
        if (on && !lyricsData) {
          loadLyricsFor(ns).then((txt) => {
            if (txt && Lyrics.isSynced(txt) && S.now && S.now.songId === s.id) { lyricsData = Lyrics.parseLRC(txt); lyricsView.set(lyricsData); P.el.classList.add('lyrics-on'); updateStatus(); renderControls(); }
            else if (!txt && S.settings.autoLyrics) autoLyrics(ns, { silent: false, force: true, any: true });
          });
        } else if (!on && !wantsLyrics(ns)) { lyricsData = null; lyricsView.set(null); P.el.classList.remove('lyrics-on'); }
        toast(on ? '🖼 Fundo do Palco' : '🎬 Vídeo original');
        break;
      }
      case 'syncLyr': {
        if (!lyricsData || !lyricsData.lines.length) { toast('Esta música ainda não tem letra'); break; }
        const first = lyricsData.lines[0];
        $('#syncLine').textContent = first.text;
        P.syncing = true;
        P.syncStarted = Date.now();
        P.el.classList.add('syncing');
        $('#syncBox').classList.remove('hidden');
        hideControls();
        video.currentTime = P.trimStart || 0;
        video.play();
        break;
      }
      case 'syncTap': {
        if (!P.syncing || !lyricsData) break;
        const first = lyricsData.lines[0];
        const t = Math.max(0, video.currentTime - 0.15); // tempo de reação
        // lyricsTime() = tempo do vídeo − atraso − atraso geral + offset do LRC; queremos que dê first.t agora
        const k = m.lyrScale || 1;
        const v = Math.round((t - (S.settings.lyricsDelay || 0) - (first.t - (lyricsData.offset || 0)) / k) * 10) / 10;
        setMeta(s.id, { lyrDelay: v, lyrManual: 1 });
        endLyricSync();
        toast('🎯 Letra acertada (' + (v > 0 ? 'mais tarde ' : v < 0 ? 'mais cedo ' : '') + Math.abs(v).toFixed(1) + 's). Fica salvo para esta música.', 4500);
        break;
      }
      case 'syncCancel': endLyricSync(); toast('Acerto da letra cancelado'); break;
      case 'lyrAuto':
        toast('🤖 Calculando o tempo da letra…', 4000);
        autoAlign(s, { force: true }).then((ok) => { if (!ok) toast('Não deu para calcular sozinho nesta música. Use 🎯 Acertar.', 5000); else { renderControls(); toast('🎯 Letra acertada automaticamente (' + ((S.meta[s.id] || {}).lyrDelay || 0).toFixed(1) + 's)'); } });
        break;
      case 'trimStart': {
        const v = Math.round(video.currentTime * 10) / 10;
        if (P.trimEnd && v > P.trimEnd - 5) { toast('O começo precisa ser antes do fim'); break; }
        setMeta(s.id, { trimStart: v }); P.trimStart = v;
        toast('✂️ Esta música vai começar em ' + fmtTime(v));
        break;
      }
      case 'trimEnd': {
        const v = Math.round(video.currentTime * 10) / 10;
        if (v < (P.trimStart || 0) + 5) { toast('O fim precisa ser depois do começo'); break; }
        setMeta(s.id, { trimEnd: v }); P.trimEnd = v;
        toast('✂️ Esta música vai terminar em ' + fmtTime(v));
        break;
      }
      case 'trimClear': setMeta(s.id, { trimStart: null, trimEnd: null }); P.trimStart = 0; P.trimEnd = 0; toast('✂️ Cortes removidos'); break;
      case 'seek+': video.currentTime = Math.min((video.duration || 0) - 1, video.currentTime + 10); toast('⏩ +10s'); break;
      case 'seek-': video.currentTime = Math.max(0, video.currentTime - 10); toast('⏪ −10s'); break;
    }
    renderControls();
    publishState();
  }

  function showControls() {
    P.el.classList.add('controls-on');
    renderControls();
    clearTimeout(controlsTimer);
    controlsTimer = setTimeout(hideControls, 6000);
    if (!$('#pButtons').contains(document.activeElement)) Nav.focus($('#pButtons [data-pc="pause"]'), { scroll: false });
  }
  function hideControls() {
    P.el.classList.remove('controls-on');
    clearTimeout(controlsTimer);
    if (document.activeElement && document.activeElement.dataset && document.activeElement.dataset.pc) document.activeElement.blur();
  }
  function wake() {
    P.el.classList.remove('idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => P.el.classList.add('idle'), 6000);
  }
  $$('.p-top [data-pc]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); playerCmd(b.dataset.pc); }));
  let lastMove = 0, lastXY = '';
  P.el.addEventListener('mousemove', (e) => {
    if (IS_TV) return;
    const xy = e.screenX + ',' + e.screenY;
    if (xy === lastXY) return; // movimento simulado pelo navegador quando a tela muda
    lastXY = xy;
    const t = Date.now();
    if (t - lastMove < 400) return;
    lastMove = t;
    wake();
    if (!P.el.classList.contains('controls-on')) { P.el.classList.add('controls-on'); renderControls(); }
    clearTimeout(controlsTimer);
    controlsTimer = setTimeout(hideControls, 4000);
  });
  function endLyricSync() {
    P.syncing = false;
    P.el.classList.remove('syncing');
    $('#syncBox').classList.add('hidden');
  }
  P.el.addEventListener('click', (e) => {
    if (e.target.closest('[data-pc]')) return; // o próprio botão "Acertar" não conta como toque
    if (P.syncing) { if (Date.now() - P.syncStarted > 400) playerCmd('syncTap'); return; }
    if (P.el.classList.contains('controls-on')) hideControls(); else showControls();
    wake();
  });
  screens.player = {
    noAutoFocus: true,
    onBack() {
      if (P.syncing) { playerCmd('syncCancel'); return true; }
      if (P.el.classList.contains('controls-on')) { hideControls(); return true; }
      const m = openModal('<h2>Parar a música?</h2><p class="sub">' + esc(($('#pTitle').textContent)) + '</p><div class="actions">' +
        '<button class="btn primary" data-f data-autofocus data-r="cont">▶ Continuar</button>' +
        (S.queue.length ? '<button class="btn" data-f data-r="next">⏭ Próxima da fila</button>' : '') +
        '<button class="btn danger" data-f data-r="stop">■ Parar e sair</button></div>');
      $('[data-r="cont"]', m).onclick = () => closeModal(m);
      const nx = $('[data-r="next"]', m); if (nx) nx.onclick = () => { closeModal(m); finishPerformance(false); };
      $('[data-r="stop"]', m).onclick = () => { closeModal(m); stopPlayer(); };
      return true;
    }
  };

  Nav.onKey((e, dir, isEnter) => {
    if (current !== 'player' || $('#modals .modal')) return false;
    wake();
    if (P.syncing) {
      if ((isEnter || e.key === ' ') && Date.now() - P.syncStarted > 400) { playerCmd('syncTap'); return true; }
      return true; // setas não fazem nada durante o acerto
    }
    const ctrl = P.el.classList.contains('controls-on');
    if (!ctrl) {
      if (dir === 'left') { playerCmd('seek-'); return true; }
      if (dir === 'right') { playerCmd('seek+'); return true; }
      if (dir || isEnter) { showControls(); return true; }
      return false;
    }
    clearTimeout(controlsTimer);
    controlsTimer = setTimeout(hideControls, 6000);
    if (dir === 'down' || dir === 'up') {
      // linha única de botões: cima/baixo escondem
      if (!Nav.move(dir)) { if (dir === 'down') hideControls(); }
      return true;
    }
    return false;
  });

  // teclas numéricas: busca por código na tela inicial/biblioteca
  let codeBuf = '', codeTimer;
  Nav.onKey((e) => {
    if ($('#modals .modal') || current === 'player' || current === 'wizard') return false;
    const a = document.activeElement;
    if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) return false;
    const k = e.keyCode >= 48 && e.keyCode <= 57 ? e.keyCode - 48 : e.keyCode >= 96 && e.keyCode <= 105 ? e.keyCode - 96 : -1;
    if (k < 0 || e.key && /^F\d/.test(e.key)) return false;
    codeBuf += String(k);
    toast('🔢 Código: ' + codeBuf);
    clearTimeout(codeTimer);
    codeTimer = setTimeout(() => {
      const s = S.songs.find((x) => x.code && x.code.replace(/^0+/, '') === codeBuf.replace(/^0+/, ''));
      if (s) songModal(s); else toast('Nenhuma música com o código ' + codeBuf);
      codeBuf = '';
    }, 1600);
    return true;
  });

  function stopPlayer() {
    if (P.syncing) endLyricSync();
    PalcoBg.hide($('#palcoBg')); P.el.classList.remove('palco-bg');
    video.pause();
    video.removeAttribute('src');
    video.load();
    S.now = null; S.perf = null;
    lyricsView.set(null);
    hideControls();
    goHome();
  }

  // ---------------- fim da apresentação
  function finishPerformance(completed) {
    const item = S.now, perf = S.perf;
    const s = item && S.byId.get(item.songId);
    video.pause();
    if (!item || !s) { playNext(); return; }
    const played = video.duration ? video.currentTime / video.duration : 0;
    let result = null;
    if (S.settings.showScore && (completed || played > 0.6)) {
      const votes = Object.values(perf.votes);
      const mic = scorer && scorer.available ? scorer.result() : null;
      if (mic) result = { score: mic.score, src: 'mic', detail: mic };
      if (votes.length) {
        const avg = votes.reduce((a, b) => a + b, 0) / votes.length;
        result = result ? { score: Math.round((result.score * 0.6 + avg * 0.4) * 10) / 10, src: 'mic', detail: result.detail, votes: votes.length }
          : { score: Math.round(avg * 10) / 10, src: 'plateia', votes: votes.length };
      }
      if (!result && S.settings.scoreMode === 'surpresa') {
        const r = Math.random();
        result = { score: Math.round((7 + Math.pow(r, 0.7) * 3) * 10) / 10, src: 'surpresa' };
      }
    }
    video.removeAttribute('src');
    video.load();
    PalcoBg.hide($('#palcoBg')); P.el.classList.remove('palco-bg');
    if (P.syncing) endLyricSync();
    S.now = null;
    if (result) {
      const p = profileOf(item);
      const prevBest = S.ranking.filter((r) => r.songId === s.id).reduce((m, r) => Math.max(m, r.score), 0);
      const entry = { id: rid(), pid: p.id, pname: p.name, pemoji: p.emoji, pcolor: p.color, songId: s.id, title: s.title, artist: s.artist, score: result.score, src: result.src, date: Date.now() };
      S.ranking.push(entry);
      if (S.ranking.length > 2000) S.ranking.splice(0, S.ranking.length - 2000);
      saveRanking();
      S.lastScore = { name: p.name, emoji: p.emoji, title: s.title, score: result.score };
      showScore(item, s, result, perf, result.score > prevBest && prevBest > 0);
    } else {
      S.perf = null;
      afterPerformance();
    }
  }

  function afterPerformance() {
    if (S.queue.length && S.settings.autoNext) playNext(false);
    else goHome();
  }

  // ---------------- tela da nota
  let scoreTimer = null;
  screens.score = { noAutoFocus: true, onBack() { clearInterval(scoreTimer); S.perf = null; goHome(); return true; } };
  function showScore(item, s, result, perf, record) {
    BGM.start();
    const p = profileOf(item);
    const el = $('#score');
    const msg = result.score >= 9.5 ? 'Show de bola! Estrela do palco! 🌟' : result.score >= 8.5 ? 'Mandou muito bem! 👏' : result.score >= 7 ? 'Bonito demais! 🎶' : result.score >= 5 ? 'Valeu a coragem! 💪' : 'Bora treinar mais uma? 😅';
    const stars = Math.round(result.score / 2);
    const reacts = Object.entries(perf.reactions).sort((a, b) => b[1] - a[1]).slice(0, 6).map((r) => r[0] + ' ' + r[1]).join('   ');
    const d = result.detail;
    el.innerHTML = avatar(p, 'lg') + '<div class="intro-kicker" style="margin-top:.8rem">' + esc(p.name) + ' cantou ' + esc(s.title) + '</div>' +
      (record ? '<div class="record">🏆 NOVO RECORDE DA MÚSICA!</div>' : '') +
      '<div class="score-num" id="scoreNum">0.0</div><div class="stars">' + '★'.repeat(stars) + '<span class="dim">' + '★'.repeat(5 - stars) + '</span></div>' +
      '<div class="score-msg">' + msg + '</div>' +
      '<div class="score-sub">' + (result.src === 'mic' ? '🎙 Nota pelo microfone' + (result.votes ? ' + ' + result.votes + (result.votes === 1 ? ' voto' : ' votos') : '') : result.src === 'plateia' ? '👥 ' + (result.votes === 1 ? '1 voto da plateia' : 'Média de ' + result.votes + ' votos da plateia') : '🎲 Nota surpresa · vote pelo celular na próxima!') + '</div>' +
      (d ? '<div class="score-bars"><span>Ritmo</span><div class="b"><i style="width:' + Math.round(d.activity * 100) + '%"></i></div><span>' + Math.round(d.activity * 100) + '%</span>' +
        '<span>Afinação</span><div class="b"><i style="width:' + Math.round(d.tune * 100) + '%"></i></div><span>' + Math.round(d.tune * 100) + '%</span>' +
        '<span>Melodia</span><div class="b"><i style="width:' + Math.round(d.match * 100) + '%"></i></div><span>' + Math.round(d.match * 100) + '%</span></div>' : '') +
      (reacts ? '<div class="reactions-sum">' + esc(reacts) + '</div>' : '') +
      '<div class="actions" style="display:flex;gap:.8rem">' + (S.queue.length ? '<button class="btn primary big" data-f data-autofocus id="scNext">▶ Próximo cantor</button>' : '<button class="btn primary big" data-f data-autofocus id="scNext">🏠 Início</button>') +
      '<button class="btn big" data-f id="scRank">🏆 Ranking</button></div><div class="countdown" style="margin-top:1rem" id="scCount"></div>';
    show('score');
    // animação da nota
    const target = result.score, t0 = performance.now();
    (function anim(now) {
      const k = Math.min(1, (now - t0) / 1800);
      const e = 1 - Math.pow(1 - k, 3);
      const n = $('#scoreNum'); if (n) n.textContent = (target * e).toFixed(1);
      if (k < 1 && current === 'score') requestAnimationFrame(anim);
    })(t0);
    if (result.score >= 8.5) confetti();
    publishState();
    let left = 12;
    const go = () => { clearInterval(scoreTimer); S.perf = null; afterPerformance(); };
    $('#scNext').onclick = go;
    $('#scRank').onclick = () => { clearInterval(scoreTimer); S.perf = null; stack.length = 0; current = 'home'; show('ranking'); };
    clearInterval(scoreTimer);
    scoreTimer = setInterval(() => {
      if (current !== 'score') { clearInterval(scoreTimer); return; }
      left--;
      const c = $('#scCount'); if (c) c.innerHTML = 'Continuando em <b>' + left + '</b>';
      if (left <= 0) go();
    }, 1000);
    setTimeout(() => Nav.focusFirst($('#score')), 50);
  }

  function confetti() {
    const colors = ['#fbbf24', '#ec4899', '#a855f7', '#34d399', '#60a5fa'];
    for (let i = 0; i < 60; i++) {
      const c = document.createElement('div');
      c.className = 'confetti';
      c.style.left = Math.random() * 100 + 'vw';
      c.style.background = colors[i % colors.length];
      c.style.animationDuration = (2.5 + Math.random() * 2.5) + 's';
      c.style.animationDelay = Math.random() * 0.8 + 's';
      document.body.appendChild(c);
      setTimeout(() => c.remove(), 6000);
    }
  }

  // ---------------- chamada do próximo cantor
  let introTimer = null;
  screens.intro = { noAutoFocus: true, onBack() { clearInterval(introTimer); if (S.introItem) { S.queue.unshift(S.introItem); queueChanged(); } goHome(); return true; } };
  function showIntro(item) {
    BGM.start();
    const s = S.byId.get(item.songId);
    if (!s) { playNext(); return; }
    const p = profileOf(item);
    S.introItem = item;
    const el = $('#intro');
    el.innerHTML = avatar(p, 'xl') + '<div class="intro-kicker">Agora é a vez de</div><div class="intro-name">' + esc(p.name) + '</div>' +
      '<div class="intro-song">🎵 ' + esc(s.title) + (s.artist ? ' — ' + esc(s.artist) : '') + '</div>' +
      '<div class="countdown">Começa em <b id="inCount">' + S.settings.introSecs + '</b></div>' +
      '<div style="display:flex;gap:.8rem;flex-wrap:wrap;justify-content:center"><button class="btn primary big" data-f data-autofocus id="inGo">▶ Começar agora</button><button class="btn big" data-f id="inSkip">⏭ Pular</button><button class="btn big" data-f id="inStop">■ Parar a fila</button></div>' +
      (S.queue.length ? '<p class="dim" style="margin-top:1.4rem">Depois: ' + S.queue.slice(0, 3).map((it) => esc(profileOf(it).name)).join(', ') + (S.queue.length > 3 ? '…' : '') + '</p>' : '');
    show('intro');
    let left = S.settings.introSecs;
    const go = () => { clearInterval(introTimer); S.introItem = null; startItem(item); };
    $('#inGo').onclick = go;
    $('#inSkip').onclick = () => { clearInterval(introTimer); S.introItem = null; playNext(false); };
    $('#inStop').onclick = () => { clearInterval(introTimer); S.queue.unshift(item); S.introItem = null; queueChanged(); goHome(); };
    clearInterval(introTimer);
    introTimer = setInterval(() => {
      if (current !== 'intro') { clearInterval(introTimer); return; }
      left--;
      const c = $('#inCount'); if (c) c.textContent = left;
      if (left <= 0) go();
    }, 1000);
    publishState();
    setTimeout(() => Nav.focusFirst($('#intro')), 50);
  }

  // ---------------- emojis na tela
  function flyEmoji(e, name) {
    if (stageBC && !IS_STAGE) stageBC.postMessage({ type: 'emoji', e, name });
    if (current !== 'player' && current !== 'score') return;
    const layer = current === 'player' ? $('#emoji-layer') : document.body;
    const f = document.createElement('div');
    f.className = 'fly';
    f.style.left = (8 + Math.random() * 84) + 'vw';
    f.style.setProperty('--rot', (Math.random() * 40 - 20) + 'deg');
    if (layer === document.body) f.style.position = 'fixed', f.style.zIndex = 40;
    f.innerHTML = esc(e) + (name ? '<small>' + esc(name) + '</small>' : '');
    layer.appendChild(f);
    setTimeout(() => f.remove(), 3300);
  }

  // ================================================================== assistente de letra
  const W = { song: null, results: null, searching: false, error: null, sync: null };
  screens.wizard = {
    render(el, opts) {
      if (opts.id) { W.song = S.byId.get(opts.id); W.results = null; W.error = null; W.sync = null; W.current = undefined; }
      const s = W.song && S.byId.get(W.song.id);
      if (!s) { el.innerHTML = ''; return; }
      W.song = s;
      if (W.sync) { renderSync(el); return; }
      if (W.current === undefined) {
        W.current = null;
        loadLyricsFor(s).then((t) => { W.current = t || ''; if (current === 'wizard' && !W.sync) rerender(); });
      }
      const cur = W.current;
      let right;
      if (W.searching) right = '<div class="empty"><div class="big-ic">🔎</div><h3>Procurando a letra…</h3></div>';
      else if (W.error) right = '<div class="empty"><div class="big-ic">📡</div><h3>' + esc(W.error) + '</h3><p>Você também pode colar a letra pelo celular.</p></div>';
      else if (W.results) {
        right = W.results.length ? '<div class="results-list">' + W.results.map((r, i) =>
          '<button class="result lyr-result" data-f data-act="wzPick" data-i="' + i + '"><div class="info"><div class="t ellipsis">' + esc(r.trackName) + '</div><div class="a ellipsis">' + esc(r.artistName) + (r.albumName ? ' · ' + esc(r.albumName) : '') + ' · ' + fmtTime(r.duration) + '</div></div>' +
          '<div class="side">' + (r.syncedLyrics ? '<span class="pill ok">Sincronizada</span>' : r.instrumental ? '<span class="pill">Instrumental</span>' : '<span class="pill nolyr">Só texto</span>') +
          (s.dur && r.duration && Math.abs(s.dur - r.duration) <= 4 ? '<span class="pill ok">⏱ duração confere</span>' : '') + '</div></button>').join('') + '</div>'
          : '<div class="empty"><div class="big-ic">🤷</div><h3>Nenhuma letra encontrada</h3><p>Confira o nome da música e do artista, ou cole a letra pelo celular.</p></div>';
      } else if (cur) {
        right = '<div class="panel"><h3>' + (Lyrics.isSynced(cur) ? '✅ Letra sincronizada salva' : '📝 Letra salva (sem tempo)') + '</h3><div class="lyr-preview scroll-y" data-f>' + esc(Lyrics.plainLines(cur).slice(0, 80).join('\n')) + '</div></div>';
      } else {
        right = '<div class="panel"><h3>Como funciona</h3><ol class="steps"><li>Confira o <b>nome da música</b> e do <b>artista</b>.</li><li>Toque em <b>Buscar letra</b>: o Palco procura letras sincronizadas na internet.</li><li>Se só existir a letra em texto, você <b>sincroniza</b> apertando OK no começo de cada frase.</li><li>Na hora de cantar, a <b>voz original é removida</b> e a letra aparece no tempo certo.</li></ol></div>';
      }
      el.innerHTML = '<div class="screen-head"><button class="btn icon-only" data-f data-act="back">←</button><h1>✨ Transformar em karaokê</h1></div>' +
        '<div class="wizard-grid"><div class="panel">' +
        '<div class="field"><label>Música</label><input class="input" data-f id="wzT" value="' + esc(s.title) + '"></div>' +
        '<div class="field"><label>Artista</label><input class="input" data-f id="wzA" value="' + esc(s.artist) + '"></div>' +
        '<div style="display:flex;gap:.6rem;flex-wrap:wrap">' +
        '<button class="btn primary" data-f data-autofocus data-act="wzSearch">🔎 Buscar letra</button>' +
        '<button class="btn" data-f data-act="wzPaste">📱 Colar letra</button>' +
        (cur && !Lyrics.isSynced(cur) ? '<button class="btn gold" data-f data-act="wzSyncCur">⏱ Sincronizar</button>' : '') +
        (cur && Lyrics.isSynced(cur) ? '<button class="btn gold" data-f data-act="wzSyncCur">⏱ Sincronizar de novo</button>' : '') +
        (cur ? '<button class="btn" data-f data-act="wzTest">▶ Testar cantando</button><button class="btn danger" data-f data-act="wzDel">🗑 Apagar letra</button>' : '') +
        '</div><p class="dim" style="font-size:.85rem;margin:1rem 0 0">Arquivo: ' + esc(s.file) + '</p></div>' +
        '<div>' + right + '</div></div>';
    },
    onBack() { if (W.sync) { endSync(false); return true; } return false; }
  };

  async function lyricsSearch(s, title, artist) {
    const qs = (o) => Object.keys(o).filter((k) => o[k]).map((k) => k + '=' + encodeURIComponent(o[k])).join('&');
    let list = [];
    try {
      list = await api.get('/api/lyrics?' + qs({ track: title, artist }));
      if ((!list || !list.length) && artist) list = await api.get('/api/lyrics?' + qs({ q: artist + ' ' + title }));
      if ((!list || !list.length)) list = await api.get('/api/lyrics?' + qs({ q: title }));
    } catch (e) {
      throw new Error(e.body && e.body.error ? e.body.error : 'Sem internet para buscar letras');
    }
    list = (list || []).filter((r) => r.syncedLyrics || r.plainLyrics);
    const dur = s.dur;
    list.sort((a, b) => {
      const sa = (a.syncedLyrics ? 0 : 100) + (dur && a.duration ? Math.abs(dur - a.duration) : 30);
      const sb = (b.syncedLyrics ? 0 : 100) + (dur && b.duration ? Math.abs(dur - b.duration) : 30);
      return sa - sb;
    });
    return list.slice(0, 15);
  }

  ACTIONS.wzSearch = async () => {
    const s = W.song;
    const title = $('#wzT').value.trim(), artist = $('#wzA').value.trim();
    if (title !== s.title || artist !== s.artist) setMeta(s.id, { title, artist });
    W.searching = true; W.error = null; W.results = null; rerender();
    if (!s.dur) await probeDuration(S.byId.get(s.id));
    try { W.results = await lyricsSearch(S.byId.get(s.id), title, artist); }
    catch (e) { W.error = e.message; }
    W.searching = false;
    if (current === 'wizard') rerender();
  };

  ACTIONS.wzPick = (el) => {
    const r = W.results[+el.dataset.i];
    const synced = !!r.syncedLyrics;
    const text = r.syncedLyrics || r.plainLyrics || '';
    const m = openModal('<h2>' + esc(r.trackName) + '</h2><p class="sub">' + esc(r.artistName) + ' · ' + fmtTime(r.duration) + (synced ? ' · sincronizada' : ' · só texto') + '</p>' +
      '<div class="lyr-preview" data-f>' + esc(Lyrics.plainLines(text).join('\n')) + '</div>' +
      '<div class="actions"><button class="btn primary" data-f data-autofocus data-r="use">' + (synced ? '✅ Usar esta letra' : '⏱ Usar e sincronizar') + '</button><button class="btn" data-f data-r="no">Voltar</button></div>');
    $('[data-r="use"]', m).onclick = async () => {
      closeModal(m);
      if (synced) { await saveLyrics(W.song, text, r.duration); W.results = null; W.current = text; rerender(); toast('✅ Letra sincronizada salva!'); }
      else startSync(W.song, Lyrics.plainLines(text));
    };
    $('[data-r="no"]', m).onclick = () => closeModal(m);
  };

  ACTIONS.wzPaste = () => {
    const url = S.info.remote;
    const m = openModal('<h2>Colar a letra</h2><p class="sub">Pelo celular é mais fácil: abra o controle, vá em <b>Controle → Enviar letra</b> e cole o texto. Ou digite aqui.</p>' +
      (url ? '<div style="display:flex;gap:1.2rem;align-items:center;margin-bottom:1rem"><div class="qr" style="width:8rem;height:8rem">' + qrImg(url + '#letra') + '</div><p class="muted" style="margin:0">Esta tela recebe a letra assim que você enviar.</p></div>' : '') +
      '<textarea class="input" data-f id="wzText" placeholder="Uma frase por linha…"></textarea>' +
      '<div class="actions"><button class="btn primary" data-f data-r="ok">Usar esta letra</button><button class="btn" data-f data-r="no">Cancelar</button></div>');
    m.id = 'pasteModal';
    $('[data-r="ok"]', m).onclick = () => {
      const t = $('#wzText', m).value;
      closeModal(m);
      useLyricsText(t);
    };
    $('[data-r="no"]', m).onclick = () => closeModal(m);
  };

  function useLyricsText(t) {
    if (!t || !t.trim()) { toast('Letra vazia'); return; }
    if (Lyrics.isSynced(t)) { saveLyrics(W.song, t).then(() => { W.current = t; rerender(); toast('✅ Letra sincronizada salva!'); }); }
    else startSync(W.song, Lyrics.plainLines(t));
  }

  ACTIONS.wzSyncCur = () => { if (W.current) startSync(W.song, Lyrics.plainLines(W.current)); };
  ACTIONS.wzDel = () => confirmModal('Apagar a letra?', '', 'Apagar', async () => {
    await store.del('lrc_' + W.song.id);
    setMeta(W.song.id, { lyr: null });
    W.current = ''; rerender();
  });
  ACTIONS.wzTest = () => { const s = W.song; enqueue(s, profileById(S.lastSinger) || GUEST, { now: true }); };

  async function saveLyrics(s, text, srcDur) {
    await store.saveText('lrc_' + s.id, text);
    // letra nova: o acerto automático roda de novo (a menos que a pessoa tenha acertado à mão)
    setMeta(s.id, { lyr: Lyrics.isSynced(text) ? 'synced' : 'plain', lyrTried: Date.now(), lyrDur: srcDur || null, alignDone: null });
    if (Lyrics.isSynced(text)) setTimeout(() => autoAlign(S.byId.get(s.id)), 500);
  }

  // ---------------- sincronização manual
  function startSync(s, lines) {
    if (!lines.length) { toast('Letra vazia'); return; }
    const audio = new Audio('/media/' + encodeURIComponent(s.id));
    W.sync = { lines: lines.map((t) => ({ text: t, t: null })), idx: 0, audio };
    audio.play().catch(() => {});
    rerender();
  }

  function renderSync(el) {
    const z = W.sync;
    const from = Math.max(0, z.idx - 3);
    el.innerHTML = '<div class="screen-head"><h1>⏱ Sincronizar: ' + esc(W.song.title) + '</h1><span class="grow"></span><span class="muted" id="syT">0:00</span></div>' +
      '<div class="sync-stage"><p class="muted" style="margin:0">Aperte <b>OK</b> quando a pessoa <b>começar a cantar</b> a frase destacada. <b>◀</b> desfaz a última. <b>⏯</b> pausa.</p>' +
      '<div class="sync-lines">' + z.lines.slice(from, z.idx + 5).map((l, k) => {
        const i = from + k;
        return '<div class="sync-line ' + (i < z.idx ? 'done' : i === z.idx ? 'cur' : '') + '"><span class="ts">' + (l.t != null ? fmtTime(l.t) + '.' + String(Math.floor((l.t % 1) * 10)) : '') + '</span><span>' + esc(l.text) + '</span></div>';
      }).join('') + '</div>' +
      '<div style="display:flex;gap:.7rem;flex-wrap:wrap;justify-content:center"><button class="btn primary big" data-f data-autofocus id="syMark">✋ Marcar (' + (z.idx + 1) + '/' + z.lines.length + ')</button>' +
      '<button class="btn" data-f id="syUndo">◀ Desfazer</button><button class="btn" data-f id="syPause">⏯ Pausar</button><button class="btn danger" data-f id="syCancel">Cancelar</button></div></div>';
    $('#syMark').onclick = syncMark;
    $('#syUndo').onclick = syncUndo;
    $('#syPause').onclick = () => { if (z.audio.paused) z.audio.play(); else z.audio.pause(); };
    $('#syCancel').onclick = () => endSync(false);
    clearInterval(z.timer);
    z.timer = setInterval(() => { const t = $('#syT'); if (t) t.textContent = fmtTime(z.audio.currentTime) + ' / ' + fmtTime(z.audio.duration); }, 300);
    z.audio.onended = () => { if (W.sync) endSync(true); };
  }

  function syncMark() {
    const z = W.sync;
    if (!z) return;
    z.lines[z.idx].t = Math.max(0, z.audio.currentTime - 0.2);
    z.idx++;
    if (z.idx >= z.lines.length) { endSync(true); return; }
    rerender();
    setTimeout(() => Nav.focus($('#syMark')), 0);
  }
  function syncUndo() {
    const z = W.sync;
    if (!z || z.idx === 0) return;
    z.idx--;
    const back = z.lines[z.idx].t;
    z.lines[z.idx].t = null;
    if (back != null) z.audio.currentTime = Math.max(0, back - 3);
    rerender();
    setTimeout(() => Nav.focus($('#syMark')), 0);
  }
  Nav.onKey((e, dir, isEnter) => {
    if (current !== 'wizard' || !W.sync || $('#modals .modal')) return false;
    const a = document.activeElement;
    if (isEnter && (!a || a.id === 'syMark' || !a.id)) { syncMark(); return true; }
    if (dir === 'left' && (!a || a.id === 'syMark')) { syncUndo(); return true; }
    return false;
  });

  async function endSync(save) {
    const z = W.sync;
    if (!z) return;
    clearInterval(z.timer);
    z.audio.pause();
    z.audio.src = '';
    W.sync = null;
    W.error = null; W.results = null;
    if (save) {
      const done = z.lines.filter((l) => l.t != null);
      if (done.length) {
        const lrc = Lyrics.toLRC(done, { ar: W.song.artist, ti: W.song.title });
        await saveLyrics(W.song, lrc);
        W.current = lrc;
        toast('✅ Pronto! ' + done.length + ' frases sincronizadas');
      }
    }
    rerender();
  }

  // ================================================================== letras automáticas
  function probeDuration(s) {
    if (!s || s.dur) return Promise.resolve(s && s.dur);
    return new Promise((resolve) => {
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.muted = true;
      let done = false;
      const fin = (d) => { if (done) return; done = true; v.removeAttribute('src'); v.load(); if (d) setMeta(s.id, { dur: Math.round(d) }); resolve(d || 0); };
      v.onloadedmetadata = () => fin(isFinite(v.duration) ? v.duration : 0);
      v.onerror = () => fin(0);
      setTimeout(() => fin(0), 10000);
      v.src = '/media/' + encodeURIComponent(s.id);
    });
  }

  const autoBusy = new Set();
  async function autoLyrics(s, opts) {
    opts = opts || {};
    if (!s || (s.kind !== 'music' && !opts.any) || s.lyr || autoBusy.has(s.id)) return false;
    const m = S.meta[s.id] || {};
    if (!opts.force && m.lyrTried && Date.now() - m.lyrTried < 3 * 86400000) return false;
    autoBusy.add(s.id);
    updateStatus();
    try {
      await probeDuration(s);
      const fresh = S.byId.get(s.id);
      const list = await lyricsSearch(fresh, fresh.title, fresh.artist);
      const diff = (r) => (fresh.dur && r.duration ? Math.abs(fresh.dur - r.duration) : 0);
      let best = list.find((r) => r.syncedLyrics && diff(r) <= 5);
      let approx = false;
      if (!best) {
        // versão um pouco diferente (início/fim mais longo): usa a mais próxima e avisa
        best = list.filter((r) => r.syncedLyrics && diff(r) <= 20).sort((a, b) => diff(a) - diff(b))[0];
        approx = !!best;
      }
      if (best) {
        await saveLyrics(fresh, best.syncedLyrics, best.duration);
        if (approx) statusToast('✨ Letra encontrada para ' + fresh.title + '. A gravação é um pouco diferente: se a letra adiantar ou atrasar, ajuste em 📝 Letra − / + no player.', 7000, false);
        else if (!opts.silent) statusToast('✨ Letra encontrada: ' + fresh.title, 2600, false);
        if (S.now && S.now.songId === s.id && !lyricsData) {
          const d = Lyrics.parseLRC(best.syncedLyrics);
          lyricsData = d; lyricsView.set(d); P.el.classList.add('lyrics-on'); renderControls(); updateStatus();
        }
        return true;
      }
      setMeta(s.id, { lyrTried: Date.now() });
      return false;
    } catch (e) {
      return false;
    } finally {
      autoBusy.delete(s.id);
      updateStatus();
    }
  }

  // ================================================================== acerto automático da letra
  // A letra da internet segue a gravação original (duração D). O karaokê do canal costuma ter vinheta
  // no começo e tela final no fim. Medimos onde a música termina de verdade (E) e estimamos o
  // começo S = E − D; depois refinamos pelo início de som mais próximo (depois de um trecho quieto).
  async function audioEnvelope(so) {
    const AC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!AC) throw new Error('sem OfflineAudioContext');
    const r = await fetch('/media/' + encodeURIComponent(so.id));
    const ab = await r.arrayBuffer();
    const ctx = new AC(1, 8000, 8000);
    const buf = await new Promise((res, rej) => { const pr = ctx.decodeAudioData(ab, res, rej); if (pr && pr.catch) pr.catch(rej); });
    const hop = 400, n = Math.floor(buf.length / hop), db = new Float32Array(n);
    const chans = [];
    for (let c = 0; c < buf.numberOfChannels; c++) chans.push(buf.getChannelData(c));
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (const ch of chans) for (let k = i * hop, e = k + hop; k < e; k++) sum += ch[k] * ch[k];
      db[i] = 10 * Math.log10(sum / (hop * chans.length) + 1e-12);
    }
    return { db, step: hop / buf.sampleRate, dur: buf.duration };
  }

  function estimateStart(env, D, trimEnd) {
    const { db, step } = env;
    const sorted = Array.from(db).filter((x) => x > -90).sort((a, b) => a - b);
    if (sorted.length < 100) return null;
    const ref = sorted[Math.floor(sorted.length * 0.8)]; // nível "música tocando"
    const loud = ref - 24, quiet = ref - 34;
    const last = trimEnd ? Math.min(db.length - 1, Math.floor(trimEnd / step)) : db.length - 1;
    // trechos com som separados por pausas (≥ 0,4 s quieto)
    const segs = [];
    let cur = null, q = 0;
    for (let i = 0; i <= last; i++) {
      if (db[i] > quiet) {
        if (!cur) cur = { a: i, b: i, loud: 0 };
        cur.b = i; if (db[i] > loud) cur.loud++;
        q = 0;
      } else if (cur) {
        q++;
        if (q * step >= 0.4) { segs.push(cur); cur = null; q = 0; }
      }
    }
    if (cur) segs.push(cur);
    const real = segs.filter((g) => g.loud * step >= 0.6);
    if (!real.length) return null;
    const onsets = real.map((g) => g.a * step);
    // para cada fim possível (fim de um trecho), o começo seria fim − D; fica o que cai num início de som
    let best = null;
    for (const g of real) {
      const E = (g.b + 1) * step, S0 = E - D;
      if (S0 < -20 || S0 > 60) continue;
      for (const o of onsets) {
        const d = Math.abs(o - S0);
        if (d <= 3 && (best == null || d < best.d)) best = { S: o, d, E };
      }
    }
    let S, Eend;
    if (best) { S = best.S; Eend = best.E; }
    else {
      // sem encaixe exato: usa o último fim e o início mais próximo (até 6 s)
      const E = (real[real.length - 1].b + 1) * step;
      Eend = E;
      S = E - D;
      let near = null;
      for (const o of onsets) if (Math.abs(o - S) <= 6 && (near == null || Math.abs(o - S) < Math.abs(near - S))) near = o;
      if (near != null) S = near;
    }
    if (!isFinite(S) || S < -20 || S > 60) return null;
    // velocidade: se a música dura claramente mais ou menos que a gravação da letra (1,2% a 6%), compensa
    let k = 1;
    const L = Eend - S;
    if (L > 20) {
      const r = D / L;
      if (Math.abs(1 - r) >= 0.012 && Math.abs(1 - r) <= 0.06) k = Math.round(r * 10000) / 10000;
    }
    return { S: Math.round(S * 10) / 10, k };
  }

  async function lyricsSourceDuration(so, txt) {
    const m = S.meta[so.id] || {};
    if (m.lyrDur) return m.lyrDur;
    // letra salva por uma versão antiga: procura no banco de letras a mesma letra para saber a duração
    try {
      const list = await lyricsSearch(so, so.title, so.artist);
      const same = list.find((r) => r.syncedLyrics && r.syncedLyrics.trim() === txt.trim()) ||
        list.find((r) => r.syncedLyrics && sameName(r.trackName, so.title));
      if (same && same.duration) { setMeta(so.id, { lyrDur: same.duration }); return same.duration; }
    } catch (e) { /* sem internet */ }
    return null;
  }

  const alignBusy = new Set();
  async function autoAlign(so, opts) {
    opts = opts || {};
    if (!so || alignBusy.has(so.id)) return false;
    const m = S.meta[so.id] || {};
    if ((m.lyrManual && !opts.force) || (m.alignDone && !opts.force)) return false;
    if (IS_TV && so.size > 120 * 1024 * 1024) return false; // arquivo grande demais para analisar no Fire Stick
    const txt = await loadLyricsFor(so);
    if (!txt || !Lyrics.isSynced(txt)) return false;
    alignBusy.add(so.id);
    try {
      const D = await lyricsSourceDuration(so, txt);
      if (!D) return false;
      const env = await audioEnvelope(so);
      if (Math.abs(env.dur - D) < 1.5 && !(m.trimEnd)) { setMeta(so.id, { alignDone: 1, lyrDelay: 0, lyrScale: null }); return true; }
      const est = estimateStart(env, D, m.trimEnd);
      if (est == null) { setMeta(so.id, { alignDone: 1 }); return false; }
      const v = Math.round((est.S - (S.settings.lyricsDelay || 0)) * 10) / 10;
      setMeta(so.id, { lyrDelay: v, lyrScale: est.k !== 1 ? est.k : null, alignDone: 1, lyrManual: null });
      if (S.now && S.now.songId === so.id) { renderControls(); statusToast('🎯 Letra acertada automaticamente (' + (v >= 0 ? '+' : '') + v.toFixed(1) + 's)', 3500, false); }
      return true;
    } catch (e) {
      console.warn('acerto automático', e);
      return false;
    } finally { alignBusy.delete(so.id); }
  }

  // de tempos em tempos, acerta as músicas que já têm letra e ainda não foram analisadas
  let alignWorking = false;
  async function alignWorker() {
    if (alignWorking) return;
    alignWorking = true;
    try {
      for (const so of S.songs.slice()) {
        if (['player', 'score', 'intro'].indexOf(current) >= 0) break;
        const m = S.meta[so.id] || {};
        if (!so.lyr || m.alignDone || m.lyrManual) continue;
        await autoAlign(so);
        await sleep(500);
      }
    } finally { alignWorking = false; }
  }

  // confere no banco de letras se "A - B" é "Artista - Música" ou o contrário
  const simpleName = (x) => norm(x).replace(/\s+(?:&|e|and|y|feat\.?|ft\.?)\s+/g, ' ').replace(/[^a-z0-9]/g, '');
  const sameName = (a, b) => { a = simpleName(a); b = simpleName(b); return !!a && !!b && (a === b || a.indexOf(b) >= 0 || b.indexOf(a) >= 0); };
  let orderBusy = false;
  async function checkOrderAll() {
    if (orderBusy) return;
    orderBusy = true;
    try {
      for (const so of S.songs.slice()) {
        const m = S.meta[so.id] || {};
        if (!so.artist || m.orderChecked || m.userEdit) continue;
        if (['player', 'score', 'intro'].indexOf(current) >= 0) { await sleep(3000); continue; }
        let list;
        try { list = await api.get('/api/lyrics?q=' + encodeURIComponent(so.artist + ' ' + so.title)); }
        catch (e) { break; } // sem internet: tenta outra vez mais tarde
        const swapped = (list || []).slice(0, 8).some((r) => sameName(r.trackName, so.artist) && sameName(r.artistName, so.title));
        const right = (list || []).slice(0, 8).some((r) => sameName(r.trackName, so.title) && sameName(r.artistName, so.artist));
        if (swapped && !right) setMeta(so.id, { title: so.artist, artist: so.title, orderChecked: 1 });
        else setMeta(so.id, { orderChecked: 1 });
        await sleep(700);
      }
    } finally { orderBusy = false; }
    if (current === 'home' || current === 'library') rerender();
  }

  let lyricsWorking = false;
  async function lyricsWorker() {
    if (lyricsWorking || !S.settings.autoLyrics) return;
    lyricsWorking = true;
    let found = 0;
    try {
      for (const so of S.songs.filter(needsLyrics)) {
        const m = S.meta[so.id] || {};
        if (m.lyrTried && Date.now() - m.lyrTried < 3 * 86400000) continue; // não achou há pouco: tenta de novo em 3 dias
        if (await autoLyrics(so, { silent: true, any: true })) found++;
        await sleep(600);
      }
    } finally { lyricsWorking = false; }
    if (found && ['home', 'library'].indexOf(current) >= 0 && !$('#modals .modal')) rerender();
  }

  async function autoLyricsAll() {
    const list = S.songs.filter(needsLyrics);
    if (!list.length) { toast('Nada para buscar'); return; }
    let ok = 0;
    for (let i = 0; i < list.length; i++) {
      toast('✨ Buscando letras ' + (i + 1) + '/' + list.length + '…', 4000);
      if (await autoLyrics(list[i], { silent: true, force: true, any: true })) ok++;
    }
    toast('✨ ' + ok + ' de ' + mus(list.length) + (ok === 1 ? ' ganhou letra' : ' ganharam letra') + (ok < list.length ? '. As outras: use “Transformar em karaokê”.' : '!'), 6000);
    rerender();
  }

  // ================================================================== ponte com os celulares
  let evSeq = -1;
  async function pollEvents() {
    try {
      const r = await api.get('/api/events?since=' + Math.max(0, evSeq));
      if (evSeq < 0) { evSeq = r.seq; }
      else {
        for (const ev of r.events) {
          evSeq = Math.max(evSeq, ev.seq);
          let d; try { d = JSON.parse(ev.data); } catch (e) { continue; }
          handleEvent(d, ev.from);
        }
      }
    } catch (e) { /* servidor ocupado */ }
    setTimeout(pollEvents, P.syncing ? 120 : 600);
  }

  function handleEvent(d, from) {
    if (!d || typeof d.type !== 'string') return;
    const who = d.singer ? String(d.singer.name || '').slice(0, 24) : '';
    switch (d.type) {
      case 'hello':
        toast('📱 ' + (who || 'Um celular') + ' conectou');
        if (who) findOrCreateProfile(who, d.singer.emoji);
        break;
      case 'queue_add': {
        const s = S.byId.get(d.songId);
        if (!s) return;
        const p = findOrCreateProfile(who, d.singer && d.singer.emoji);
        enqueue(s, p, { from: 'phone', cid: d.cid });
        break;
      }
      case 'queue_remove':
        removeFromQueue(d.qid);
        if (current === 'queue' || current === 'home') rerender();
        break;
      case 'emoji':
        if (typeof d.e === 'string' && d.e.length <= 8) {
          flyEmoji(d.e, who);
          if (S.perf) S.perf.reactions[d.e] = (S.perf.reactions[d.e] || 0) + 1;
        }
        break;
      case 'vote':
        if (S.perf && d.perfId === S.perf.id) {
          const v = Math.max(1, Math.min(10, Number(d.v) || 0));
          S.perf.votes[d.cid || from] = v;
          flyEmoji('⭐', (who ? who + ': ' : '') + v);
        }
        break;
      case 'control':
        if (current === 'player') playerCmd(String(d.action));
        else if (d.action === 'play' && S.queue.length && current !== 'intro' && current !== 'score') playNext(true);
        else if (d.action === 'next' && current === 'intro') $('#inGo') && $('#inGo').click();
        break;
      case 'lyrics_text':
        if (W.song && d.songId === W.song.id && current === 'wizard' && !W.sync) {
          const pm = $('#pasteModal'); if (pm) closeModal(pm);
          toast('📱 Letra recebida do celular');
          useLyricsText(String(d.text || ''));
        }
        break;
      case 'bgm_uploaded':
        BGM.reset();
        toast('🎵 Música de intervalo recebida: ' + d.file, 3500);
        break;
      case 'bg_uploaded':
        PalcoBg.resetCache();
        toast('🖼 Fundo recebido: ' + d.file, 3500);
        break;
      case 'uploaded':
        toast('📥 Recebido: ' + d.file, 3500);
        onNewFiles();
        break;
    }
  }

  const onNewFiles = debounce(async () => {
    const before = new Set(S.songs.map((s) => s.id));
    await loadLibrary(false);
    const fresh = S.songs.filter((s) => !before.has(s.id));
    rerender();
    if (S.settings.autoLyrics) for (const s of fresh) if (needsLyrics(s)) await autoLyrics(s, { silent: false, any: true });
  }, 1200);

  function snapshot() {
    const s = S.now && S.byId.get(S.now.songId);
    const pub = (it) => { const so = S.byId.get(it.songId); const p = profileOf(it); return { qid: it.qid, songId: it.songId, title: so ? so.title : '?', artist: so ? so.artist : '', singer: { name: p.name, emoji: p.emoji, color: p.color }, cid: it.cid }; };
    return {
      app: 'Palco', screen: current, t: Date.now(),
      now: s ? {
        perfId: S.perf && S.perf.id, songId: s.id, title: s.title, artist: s.artist, kind: s.kind,
        singer: (function () { const p = profileOf(S.now); return { name: p.name, emoji: p.emoji, color: p.color }; })(),
        playing: !video.paused, pos: video.currentTime || 0, dur: video.duration || 0,
        vocal: engine.vocal, semitones: engine.semitones, canPitch: engine.canShiftPitch
      } : null,
      intro: S.introItem ? pub(S.introItem) : null,
      queue: S.queue.map(pub),
      wizard: current === 'wizard' && W.song ? { songId: W.song.id, title: W.song.title, artist: W.song.artist } : null,
      last: S.lastScore
    };
  }
  const publishState = debounce(() => { if (!IS_STAGE) api.post('/api/state', snapshot()).catch(() => {}); }, 200);
  setInterval(() => { if (!IS_STAGE) api.post('/api/state', snapshot()).catch(() => {}); }, 3000);

  function publishLibrary() {
    const lib = S.songs.map((s) => ({ id: s.id, t: s.title, a: s.artist, c: s.code, k: s.kind, l: s.lyr ? 1 : 0, f: s.folder }));
    api.post('/api/publiclib', lib).catch(() => {});
  }
  const publishLibraryDebounced = debounce(publishLibrary, 1500);

  async function loadInfo() {
    try { S.info = await api.get('/api/info'); } catch (e) {}
  }

  // avisa a tela do público 4x por segundo, mesmo com a janela do operador atrás de outra ou minimizada
  if (stageBC && !IS_STAGE) setInterval(() => {
    if (current !== 'player' || !S.now) return;
    const so = S.byId.get(S.now.songId);
    if (!so) return;
    const mm = S.meta[so.id] || {}, pp = profileOf(S.now);
    stageBC.postMessage({ type: 'play', songId: so.id, t: video.currentTime, playing: !video.paused, rate: video.playbackRate || 1,
      bg: bgOn(so), theme: themeFor(so), lyrics: wantsLyrics(so), lyrDelay: mm.lyrDelay || 0, lyrScale: mm.lyrScale || 1, g: S.settings.lyricsDelay || 0,
      media: so.type, title: so.title, artist: so.artist, singer: { name: pp.name, emoji: pp.emoji, color: pp.color }, style: [S.settings.lyrSize, S.settings.lyrColor, S.settings.lyrPos] });
  }, 250);
  // quando não está tocando, avisa a tela do público o que mostrar
  if (stageBC && !IS_STAGE) setInterval(() => {
    if (current === 'player') return;
    const nx = S.introItem || S.queue[0];
    const ns = nx && S.byId.get(nx.songId), np = nx && profileOf(nx);
    stageBC.postMessage({ type: 'idle', screen: current, next: ns ? { title: ns.title, artist: ns.artist, singer: { name: np.name, emoji: np.emoji, color: np.color } } : null,
      last: current === 'score' ? S.lastScore : null, style: [S.settings.lyrSize, S.settings.lyrColor, S.settings.lyrPos] });
  }, 700);

  // ================================================================== tela do público (segunda tela)
  async function stageBoot() {
    document.body.classList.add('stage', 'kb');
    await loadInfo();
    const el = $('#player');
    el.classList.add('active');
    $('#pControls').style.display = 'none';
    $$('.p-top-actions').forEach((x) => { x.style.display = 'none'; });
    video.muted = true;
    const idle = document.createElement('div');
    idle.className = 'stage-idle';
    el.appendChild(idle);
    const remote = S.info.remote;
    if (remote) { $('#qrL').innerHTML = qrImg(remote + '#musicas'); $('#qrR').innerHTML = qrImg(remote + '#reagir'); }
    let cur = null, msg = null, lyr = null, lastStyle = '';
    const setStyle = (st) => { const k = st.join(); if (k === lastStyle) return; lastStyle = k; S.settings.lyrSize = st[0]; S.settings.lyrColor = st[1]; S.settings.lyrPos = st[2]; applyLyricStyle(); };
    const showIdle = (m) => {
      el.classList.add('stage-waiting');
      let h = '<div class="si-logo"><img src="/web/icon.png" alt=""><span><b>Palco</b> Karaokê</span></div>';
      if (m.screen === 'score' && m.last) h += '<div class="si-k">🏆 Nota</div><div class="si-big">' + esc(m.last.emoji + ' ' + m.last.name) + '</div><div class="si-score">' + m.last.score.toFixed(1) + '</div><div class="si-sub">' + esc(m.last.title) + '</div>';
      else if (m.next) h += '<div class="si-k">' + (m.screen === 'intro' ? 'Agora é a vez de' : 'Próximo na fila') + '</div><div class="si-big">' + esc(m.next.singer.emoji + ' ' + m.next.singer.name) + '</div><div class="si-sub">🎵 ' + esc(m.next.title) + (m.next.artist ? ' — ' + esc(m.next.artist) : '') + '</div>';
      else h += '<div class="si-k">Bora cantar?</div><div class="si-big">Peça sua música pelo celular 📱</div>';
      if (remote) h += '<div class="si-qr"><div class="qr">' + qrImg(remote) + '</div><small>Aponte a câmera</small></div>';
      if (idle._h !== h) { idle.innerHTML = h; idle._h = h; }
    };
    stageBC.onmessage = async (ev) => {
      const m = ev.data || {};
      if (m.style) setStyle(m.style);
      if (m.type === 'emoji') { current = 'player'; flyEmoji(m.e, m.name); return; }
      if (m.type === 'idle') {
        msg = null;
        if (cur) { cur = null; video.pause(); video.removeAttribute('src'); video.load(); lyricsView.set(null); PalcoBg.hide($('#palcoBg')); el.classList.remove('palco-bg', 'lyrics-on', 'audio-only'); }
        showIdle(m);
        return;
      }
      if (m.type !== 'play') return;
      msg = m;
      el.classList.remove('stage-waiting');
      if (m.songId !== cur) {
        cur = m.songId;
        lyr = null; lyricsView.set(null); el.classList.remove('lyrics-on');
        el.classList.toggle('audio-only', m.media === 'audio');
        $('#aTitle').textContent = m.title; $('#aArtist').textContent = m.artist || '';
        $('#pTitle').textContent = m.title + (m.artist ? ' — ' + m.artist : '');
        $('#pSinger').textContent = '🎤 ' + m.singer.name + ' está cantando';
        $('#pAvatar').outerHTML = avatar(m.singer).replace('class="avatar ', 'id="pAvatar" class="avatar ');
        el.classList.toggle('palco-bg', !!m.bg);
        if (m.bg) PalcoBg.render($('#palcoBg'), m.theme); else PalcoBg.hide($('#palcoBg'));
        video.src = '/media/' + encodeURIComponent(m.songId);
        el.classList.remove('idle'); setTimeout(() => el.classList.add('idle'), 6000);
        if (m.lyrics) {
          let txt = await store.loadText('lrc_' + m.songId);
          if (!txt) txt = await api.text('/api/sidecar/' + encodeURIComponent(m.songId)).catch(() => null);
          if (txt && Lyrics.isSynced(txt) && cur === m.songId) { lyr = Lyrics.parseLRC(txt); lyricsView.set(lyr); el.classList.add('lyrics-on'); }
        }
      }
      if (video.playbackRate !== m.rate) video.playbackRate = m.rate;
      if (Math.abs(video.currentTime - m.t) > 0.35) video.currentTime = m.t;
      if (m.playing && video.paused) video.play().catch(() => {});
      if (!m.playing && !video.paused) video.pause();
    };
    (function stageLoop() {
      requestAnimationFrame(stageLoop);
      if (lyr && msg) lyricsView.update((video.currentTime - (msg.lyrDelay + msg.g)) * (msg.lyrScale || 1) + (lyr.offset || 0));
    })();
    el.addEventListener('dblclick', () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); });
    showIdle({ screen: 'home' });
  }

  // ================================================================== chamadas do Android
  window.palco = {
    onBack() {
      if ($('#modals .modal')) { closeModal(); return true; }
      if (goBack()) return true;
      if (current !== 'home') { goHome(); return true; }
      confirmModal('Sair do Palco?', '', 'Sair', () => { if (NATIVE) NATIVE.exit(); else if (IS_DESKTOP) window.close(); }, 'Ficar');
      return true;
    },
    onKey(name) {
      if (current === 'player') {
        if (name === 'menu') { if (P.el.classList.contains('controls-on')) hideControls(); else showControls(); return; }
        const map = { playpause: 'playpause', play: 'play', pause: 'pause', next: 'next', ff: 'seek+', rew: 'seek-', prev: 'restart', stop: 'stop' };
        if (map[name]) playerCmd(map[name]);
        return;
      }
      if (current === 'wizard' && W.sync && (name === 'playpause' || name === 'play' || name === 'pause')) { $('#syPause') && $('#syPause').click(); return; }
      if (current === 'intro' && (name === 'playpause' || name === 'play')) { $('#inGo') && $('#inGo').click(); return; }
      if (name === 'menu' && current !== 'player') { show('settings'); return; }
      if ((name === 'playpause' || name === 'play') && S.queue.length) playNext(true);
    },
    onImportProgress(name, i, n) { toast('📥 Copiando ' + i + '/' + n + ': ' + name, 6000); },
    async onImportDone(n) {
      if (n > 0) { toast('✅ ' + n + ' arquivo(s) adicionados'); onNewFiles(); }
      else if (n < 0) toast('Este aparelho não tem seletor de arquivos. Use o celular.');
    },
    onMicPermission(ok) { if (!ok) toast('Sem permissão de microfone'); },
    async onStoragePermission(ok) {
      if (ok) { await loadLibrary(true); rerender(); toast(mus(S.songs.length) + (S.songs.length === 1 ? ' encontrada' : ' encontradas')); }
      else toast('Sem acesso aos arquivos, só as músicas enviadas pelo celular aparecem', 5000);
    },
    onAppPause() { if (current === 'player' && !video.paused) video.pause(); },
    call(name, el) { if (ACTIONS[name]) ACTIONS[name](el); }
  };

  // ================================================================== início
  async function boot() {
    if (IS_STAGE) { if (stageBC) stageBoot(); else document.body.innerHTML = '<p style="padding:2rem">Este navegador não suporta a tela do público.</p>'; return; }
    if (IS_TV) document.body.classList.add('kb', 'tv');
    const [settings, profiles, meta, ranking, history, queue, hidden] = await Promise.all([
      store.load('settings', {}), store.load('profiles', []), store.load('meta', {}),
      store.load('ranking', []), store.load('history', []), store.load('queue', []), store.load('hidden', null)
    ]);
    S.playlists = (await store.load('playlists', [])) || [];
    applyLyricStyle();
    // versões antigas ocultavam pastas inteiras; agora a biblioteca é só das pastas escolhidas
    if (hidden && hidden.songs) S.hidden = { songs: hidden.songs, folders: [] };
    if (hidden && hidden.folders && hidden.folders.length) { S.hidden.songs = {}; saveHidden(); }
    S.settings = Object.assign({}, DEFAULTS, settings);
    S.profiles = profiles; S.meta = meta; S.ranking = ranking; S.history = history; S.queue = queue;
    await Promise.all([loadInfo(), loadLibrary(false)]);
    S.queue = S.queue.filter((it) => S.byId.has(it.songId));
    show('home');
    loadThumbs();
    setTimeout(checkOrderAll, 4000);
    setTimeout(lyricsWorker, 6000);
    setInterval(lyricsWorker, 300000);
    setTimeout(alignWorker, 9000);
    setInterval(alignWorker, 60000);
    pollEvents();
    setInterval(loadInfo, 30000);
    setInterval(autoRefreshLibrary, 15000);
    if (S.settings.useMic && !IS_TV) enableMic().then((ok) => { if (!ok) { S.settings.useMic = false; saveSettings(); } });
  }
  if (params.get('debug')) window.__palco = { BGM, autoAlign, estimateStart, audioEnvelope, parseName, S, engine, video, startItem, playerCmd, lyricsView, get scorer() { return scorer; } };
  boot();
})();
