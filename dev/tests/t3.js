const { chromium, devices } = require('playwright');
const fs = require('fs');
const OUT = (process.env.OUT || require('path').join(__dirname, 'out')) + '/'; require('fs').mkdirSync(OUT, { recursive: true });
const key = async (p, k, n = 1) => { for (let i = 0; i < n; i++) { await p.keyboard.press(k); await p.waitForTimeout(140); } };
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage({ viewport: { width: 960, height: 540 } });
  const errs = [];
  p.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/502/.test(m.text())) errs.push('TV ' + m.type() + ': ' + m.text()); });
  p.on('pageerror', e => errs.push('TV PAGEERROR ' + e.message));
  await p.goto('http://127.0.0.1:8320/?device=tv&debug=1');
  await p.waitForTimeout(1200);
  const go = async (name) => { await p.evaluate((n) => { document.querySelector('[data-to="' + n + '"]') ? document.querySelector('[data-to="' + n + '"]').click() : 0; }, name); await p.waitForTimeout(500); };
  for (const s of ['library', 'ranking', 'profiles', 'settings', 'connect', 'import']) {
    await p.evaluate(() => window.palco.onBack()); await p.waitForTimeout(200);
    await p.evaluate(() => { const m = document.querySelector('#modals .modal'); if (m) m.remove(); });
    await go(s);
    await p.screenshot({ path: OUT + 's-' + s + '.png' });
  }
  // remoção de voz no som final (soma mono)
  await p.evaluate(() => { const s = window.__palco.S.songs.find(x => x.title === 'Musica Normal'); window.__palco.startItem({ qid: 'x', songId: s.id, pid: 'guest' }); });
  await p.waitForTimeout(2500);
  const meas = await p.evaluate(async () => {
    const { engine } = window.__palco;
    engine.analyser.fftSize = 8192; engine.analyser.smoothingTimeConstant = 0;
    const binHz = engine.ctx.sampleRate / 8192;
    const lvl = (f) => { const d = new Float32Array(engine.analyser.frequencyBinCount); engine.analyser.getFloatFrequencyData(d); const i = Math.round(f / binHz); return Math.max(d[i - 1], d[i], d[i + 1]).toFixed(1); };
    const res = {};
    engine.set({ vocal: 1 }); await new Promise(r => setTimeout(r, 700));
    res.com_voz = { voz440: lvl(440), inst220: lvl(220), inst330: lvl(330) };
    engine.set({ vocal: 0 }); await new Promise(r => setTimeout(r, 700));
    res.sem_voz = { voz440: lvl(440), inst220: lvl(220), inst330: lvl(330) };
    engine.analyser.fftSize = 512;
    return res;
  });
  console.log('audio dB:', JSON.stringify(meas));
  await p.evaluate(() => document.querySelector('[data-pc="stop"]') && 0);
  // mono
  await p.evaluate(() => { const s = window.__palco.S.songs.find(x => x.title === 'Mono Song'); window.__palco.startItem({ qid: 'y', songId: s.id, pid: 'guest' }); });
  await p.waitForTimeout(6000);
  console.log('toast mono:', await p.evaluate(() => document.getElementById('toast').textContent));
  // só áudio
  await p.evaluate(() => { const s = window.__palco.S.songs.find(x => x.title === 'Cancao So Audio'); window.__palco.startItem({ qid: 'z', songId: s.id, pid: 'guest' }); });
  await p.waitForTimeout(2500);
  await p.screenshot({ path: OUT + 'audio-only.png' });
  // assistente: música sem letra (Mono Song)
  await p.evaluate(() => { window.palco.onKey('stop'); });
  await p.waitForTimeout(500);
  await p.evaluate(() => { const s = window.__palco.S.songs.find(x => x.title === 'Mono Song'); document.querySelector('[data-song="' + s.id + '"]').click(); });
  await p.waitForTimeout(400);
  await p.evaluate(() => document.querySelector('#modals [data-r="wizard"]').click());
  await p.waitForTimeout(700);
  await p.screenshot({ path: OUT + 'wizard.png' });
  await p.evaluate(() => document.querySelector('[data-act="wzSearch"]').click());
  await p.waitForTimeout(2500);
  await p.screenshot({ path: OUT + 'wizard-search.png' });
  // celular envia a letra
  const ph = await b.newPage({ ...devices['Pixel 7'] });
  await ph.addInitScript(() => localStorage.setItem('palco.me', JSON.stringify({ name: 'João', emoji: '🎸', color: '#0ea5e9' })));
  ph.on('pageerror', e => errs.push('PHONE PAGEERROR ' + e.message));
  await ph.goto('http://127.0.0.1:8320/r#letra');
  await ph.waitForTimeout(2000);
  await ph.fill('#lyrText', 'Linha um da letra colada\nLinha dois da letra\nLinha três para sincronizar');
  await ph.screenshot({ path: OUT + 'phone-lyrics.png' });
  await ph.click('#lyrSend');
  await p.waitForTimeout(1800);
  await p.screenshot({ path: OUT + 'sync.png' });
  // marca 3 linhas com OK
  for (let i = 0; i < 3; i++) { await p.waitForTimeout(900); await key(p, 'Enter'); }
  await p.waitForTimeout(800);
  await p.screenshot({ path: OUT + 'sync-done.png' });
  const id = await p.evaluate(() => window.__palco.S.songs.find(x => x.title === 'Mono Song').id);
  console.log('saved lrc:', JSON.stringify((await (await fetch('http://127.0.0.1:8320/api/data/lrc_' + id)).text()).slice(0, 200)));
  // upload pelo celular
  fs.writeFileSync(OUT + 'Nova Banda - Musica Enviada.mp3', fs.readFileSync(process.env.MEDIA + '/Banda X - Cancao So Audio.mp3'));
  await ph.click('#tabs [data-go="enviar"]');
  await ph.setInputFiles('#files', OUT + 'Nova Banda - Musica Enviada.mp3');
  await ph.waitForTimeout(3000);
  await ph.screenshot({ path: OUT + 'phone-upload.png' });
  await p.waitForTimeout(2500);
  console.log('songs now:', await p.evaluate(() => window.__palco.S.songs.map(s => s.title).join(', ')));
  // app no celular (modo mobile)
  const m = await b.newPage({ ...devices['Pixel 7'] });
  m.on('pageerror', e => errs.push('MOBILE PAGEERROR ' + e.message));
  await m.goto('http://127.0.0.1:8320/?device=mobile');
  await m.waitForTimeout(1500);
  await m.screenshot({ path: OUT + 'mobile-home.png' });
  await m.evaluate(() => { const s = [...document.querySelectorAll('[data-song]')][0]; s.click(); });
  await m.waitForTimeout(400);
  await m.evaluate(() => document.querySelector('#modals [data-r="now"]').click());
  await m.waitForTimeout(400);
  await m.evaluate(() => document.querySelector('#modals [data-pid="guest"]').click());
  await m.waitForTimeout(2500);
  await m.screenshot({ path: OUT + 'mobile-player.png' });
  console.log('ERRS', JSON.stringify(errs, null, 1));
  await b.close();
})();
