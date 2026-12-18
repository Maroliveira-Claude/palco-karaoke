const { chromium, devices } = require('playwright');
const OUT = (process.env.OUT || require('path').join(__dirname, 'out')) + '/'; require('fs').mkdirSync(OUT, { recursive: true });
const key = async (p, k, n = 1) => { for (let i = 0; i < n; i++) { await p.keyboard.press(k); await p.waitForTimeout(160); } };
const foc = (p) => p.evaluate(() => (document.activeElement.textContent || '').trim().slice(0, 50));
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage({ viewport: { width: 960, height: 540 } });
  const errs = [];
  p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push('TV ' + m.type() + ': ' + m.text()); });
  p.on('pageerror', e => errs.push('TV PAGEERROR ' + e.message));
  await p.goto('http://127.0.0.1:8320/?device=tv&debug=1');
  await p.waitForTimeout(1200);
  await p.screenshot({ path: OUT + 'home.png' });
  // abre a busca pelo botão Escolher música
  await key(p, 'Enter'); await p.waitForTimeout(400);
  console.log('search focus:', await foc(p));
  // digita "MUS" no teclado da tela: M = linha 3 col 1 (A..F, G..L, M..R)
  await key(p, 'ArrowDown', 2); await key(p, 'Enter');
  await key(p, 'ArrowRight', 2); await key(p, 'ArrowDown', 1); await key(p, 'Enter'); // U?
  console.log('typed:', await p.evaluate(() => document.getElementById('sq').textContent));
  await p.screenshot({ path: OUT + 'search.png' });
  // vai para resultado: direita até lista
  await key(p, 'ArrowRight', 6);
  console.log('result focus:', await foc(p));
  await key(p, 'Enter'); await p.waitForTimeout(400);
  await p.screenshot({ path: OUT + 'modal.png' });
  console.log('modal focus:', await foc(p));
  await key(p, 'Enter'); await p.waitForTimeout(400); // Cantar agora -> quem vai cantar
  await p.screenshot({ path: OUT + 'singer.png' });
  await key(p, 'Enter'); // convidado
  await p.waitForTimeout(3500);
  const st = await p.evaluate(() => ({ cur: document.querySelector('.screen.active').id, t: document.getElementById('video').currentTime, paused: document.getElementById('video').paused, lyr: document.querySelector('.ly-a').textContent + ' / ' + document.querySelector('.ly-b').textContent }));
  console.log('player:', JSON.stringify(st));
  await p.screenshot({ path: OUT + 'player.png' });
  // mede remoção de voz
  const meas = await p.evaluate(async () => {
    const { engine } = window.__palco;
    engine.analyser.fftSize = 8192; engine.analyser.smoothingTimeConstant = 0;
    const binHz = engine.ctx.sampleRate / 8192;
    const lvl = (f) => { const d = new Float32Array(engine.analyser.frequencyBinCount); engine.analyser.getFloatFrequencyData(d); const i = Math.round(f / binHz); return Math.max(d[i - 1], d[i], d[i + 1]).toFixed(1); };
    const res = {};
    engine.set({ vocal: 1 }); await new Promise(r => setTimeout(r, 700));
    res.full = { voz440: lvl(440), inst220: lvl(220), inst330: lvl(330) };
    engine.set({ vocal: 0 }); await new Promise(r => setTimeout(r, 700));
    res.sem_voz = { voz440: lvl(440), inst220: lvl(220), inst330: lvl(330) };
    engine.set({ vocal: 0, semitones: 2 }); await new Promise(r => setTimeout(r, 700));
    res.tom_mais2 = { '220': lvl(220), '247': lvl(246.9), '330': lvl(330), '370': lvl(370.4) };
    engine.set({ vocal: 0.1, semitones: 0 });
    engine.analyser.fftSize = 512;
    return res;
  });
  console.log('audio dB:', JSON.stringify(meas));
  // controles
  await key(p, 'Enter'); await p.waitForTimeout(400);
  await p.screenshot({ path: OUT + 'controls.png' });
  console.log('ctrl focus:', await foc(p));
  // celular
  const ph = await b.newPage({ ...devices['Pixel 7'] });
  ph.on('pageerror', e => errs.push('PHONE PAGEERROR ' + e.message));
  ph.on('console', m => { if (m.type() === 'error') errs.push('PHONE ' + m.text()); });
  await ph.goto('http://127.0.0.1:8320/r');
  await ph.waitForTimeout(800);
  await ph.screenshot({ path: OUT + 'phone-welcome.png' });
  await ph.fill('#nm', 'Maria');
  await ph.click('[data-e="🦄"]');
  await ph.click('#ok');
  await ph.waitForTimeout(1500);
  await ph.screenshot({ path: OUT + 'phone-songs.png' });
  await ph.click('#songs .item >> nth=0');
  await ph.waitForTimeout(400);
  await ph.click('#tabs [data-go="reagir"]');
  await ph.waitForTimeout(500);
  for (const e of ['👏', '🔥', '😍']) { await ph.click('[data-r="' + e + '"]'); await ph.waitForTimeout(400); }
  await ph.click('[data-v="9"]');
  await ph.waitForTimeout(1500);
  await ph.screenshot({ path: OUT + 'phone-react.png' });
  await p.waitForTimeout(300);
  await p.screenshot({ path: OUT + 'player-emoji.png' });
  await ph.click('#tabs [data-go="fila"]'); await ph.waitForTimeout(1700);
  await ph.screenshot({ path: OUT + 'phone-queue.png' });
  // pula para o fim -> nota
  await p.evaluate(() => { const v = document.getElementById('video'); v.currentTime = v.duration - 1.5; });
  await p.waitForTimeout(3200);
  console.log('after end:', await p.evaluate(() => document.querySelector('.screen.active').id));
  await p.screenshot({ path: OUT + 'score.png' });
  await p.waitForTimeout(12000);
  console.log('after score:', await p.evaluate(() => document.querySelector('.screen.active').id));
  await p.screenshot({ path: OUT + 'intro.png' });
  console.log('ERRS', JSON.stringify(errs, null, 1));
  await b.close();
})();
