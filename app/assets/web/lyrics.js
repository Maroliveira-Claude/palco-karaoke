/* Letras: leitura/escrita de LRC (inclusive LRC com tempo por palavra) e exibição estilo karaokê. */
(function () {
  'use strict';

  const TIME = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
  const WORD = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g;

  function toSec(m, s, f) {
    let frac = 0;
    if (f) frac = parseInt(f, 10) / Math.pow(10, f.length);
    return parseInt(m, 10) * 60 + parseInt(s, 10) + frac;
  }

  function parseLRC(text) {
    const out = { lines: [], offset: 0, meta: {} };
    if (!text) return out;
    const raw = [];
    text.replace(/\r/g, '').split('\n').forEach((ln) => {
      const tag = ln.match(/^\s*\[(ar|ti|al|by|offset|length|re|ve):(.*)\]\s*$/i);
      if (tag) {
        const k = tag[1].toLowerCase();
        if (k === 'offset') out.offset = (parseInt(tag[2], 10) || 0) / 1000;
        else out.meta[k] = tag[2].trim();
        return;
      }
      const times = [];
      let m;
      TIME.lastIndex = 0;
      let last = 0;
      while ((m = TIME.exec(ln))) { times.push(toSec(m[1], m[2], m[3])); last = TIME.lastIndex; }
      if (!times.length) return;
      const body = ln.slice(last);
      times.forEach((t) => raw.push({ t, body }));
    });
    raw.sort((a, b) => a.t - b.t);
    for (const r of raw) {
      const words = [];
      let m, clean = '';
      WORD.lastIndex = 0;
      if (WORD.test(r.body)) {
        WORD.lastIndex = 0;
        const parts = r.body.split(WORD);
        // parts: [texto, m, s, f, texto, m, s, f, texto...]
        let t = r.t;
        clean = parts[0];
        if (parts[0].trim()) words.push({ t, text: parts[0] });
        for (let i = 1; i < parts.length; i += 4) {
          t = toSec(parts[i], parts[i + 1], parts[i + 2]);
          const w = parts[i + 3] || '';
          clean += w;
          if (w.length) words.push({ t, text: w });
        }
      } else clean = r.body;
      clean = clean.replace(/\s+/g, ' ').trim();
      out.lines.push({ t: r.t, text: clean, words: words.length ? words : null });
    }
    // fim de cada linha = início da próxima
    for (let i = 0; i < out.lines.length; i++) {
      const n = out.lines[i + 1];
      out.lines[i].end = n ? n.t : out.lines[i].t + 6;
    }
    // remove linhas vazias (servem só como pausa)
    out.lines = out.lines.filter((l) => l.text.length > 0);
    return out;
  }

  function fmt(t) {
    t = Math.max(0, t);
    const m = Math.floor(t / 60), s = t - m * 60;
    return '[' + String(m).padStart(2, '0') + ':' + s.toFixed(2).padStart(5, '0') + ']';
  }

  function toLRC(lines, meta) {
    let s = '';
    if (meta) {
      if (meta.ar) s += '[ar:' + meta.ar + ']\n';
      if (meta.ti) s += '[ti:' + meta.ti + ']\n';
      s += '[by:Palco Karaokê]\n';
    }
    lines.forEach((l) => {
      if (l.t == null) return;
      s += fmt(l.t) + l.text + '\n';
      if (l.gapAfter != null) s += fmt(l.gapAfter) + '\n';
    });
    return s;
  }

  function plainLines(text) {
    return (text || '').replace(/\r/g, '').split('\n').map((l) => l.replace(/\[[^\]]*\]/g, '').trim()).filter((l) => l.length);
  }

  function isSynced(text) { TIME.lastIndex = 0; return TIME.test(text || ''); }

  // ------------------------------------------------------------------ exibição

  class LyricsView {
    constructor(root) {
      this.root = root;
      this.dots = root.querySelector('.ly-dots');
      this.slots = [root.querySelector('.ly-a'), root.querySelector('.ly-b')];
      this.info = root.querySelector('.ly-info');
      this.data = null;
      this.slotLine = [-2, -2];
      this.lastWordState = [null, null];
    }

    set(data) {
      this.data = data && data.lines && data.lines.length ? data : null;
      this.slotLine = [-2, -2];
      this.slots.forEach((s) => { s.innerHTML = ''; s.className = 'ly-line empty ' + s.dataset.base; });
      this.dots.textContent = '';
      this.info.textContent = '';
      this.root.classList.toggle('hidden', !this.data);
    }

    renderLine(slot, idx) {
      const el = this.slots[slot];
      if (this.slotLine[slot] === idx) return;
      this.slotLine[slot] = idx;
      const line = idx >= 0 && this.data ? this.data.lines[idx] : null;
      if (!line) { el.innerHTML = ''; el.className = 'ly-line empty ' + el.dataset.base; return; }
      const len = line.text.length;
      const sz = len > 52 ? 'sz-xs' : len > 40 ? 'sz-s' : len > 30 ? 'sz-m' : '';
      el.className = 'ly-line ' + sz + ' ' + el.dataset.base;
      // separa em palavras, mantendo os tempos por palavra quando existirem
      let words;
      if (line.words) {
        words = line.words.map((w, i) => ({ text: w.text, t: w.t, end: line.words[i + 1] ? line.words[i + 1].t : null }));
      } else {
        const parts = line.text.split(/(\s+)/).filter((p) => p.length);
        words = parts.map((p) => ({ text: p }));
      }
      el._words = words;
      el.innerHTML = words.map((w) => '<span class="w">' + esc(w.text) + '</span>').join('');
      el._spans = Array.prototype.slice.call(el.children);
      this.lastWordState[slot] = null;
    }

    progressOf(line, t) {
      if (t <= line.t) return 0;
      const chars = line.text.length;
      const natural = Math.max(1.4, chars * 0.2);
      const dur = Math.max(0.6, Math.min(line.end - line.t - 0.2, natural));
      return Math.min(1, (t - line.t) / dur);
    }

    paintSlot(slot, idx, t) {
      const el = this.slots[slot];
      const line = this.data.lines[idx];
      const spans = el._spans || [];
      const words = el._words || [];
      if (!spans.length) return;
      let curWord = -1, curP = 0;
      if (line.words && words.length && words[0].t != null) {
        for (let i = 0; i < words.length; i++) {
          const w = words[i];
          const end = w.end != null ? w.end : Math.min(line.end, w.t + Math.max(0.3, w.text.length * 0.12));
          if (t >= end) curWord = i + 1;
          else if (t >= w.t) { curWord = i; curP = (t - w.t) / Math.max(0.05, end - w.t); break; }
          else break;
        }
        if (curWord < 0) curWord = 0;
      } else {
        // distribui o progresso pelas letras
        const p = this.progressOf(line, t);
        const total = line.text.length || 1;
        let target = p * total, acc = 0;
        curWord = words.length;
        for (let i = 0; i < words.length; i++) {
          const l = words[i].text.length;
          if (acc + l > target) { curWord = i; curP = (target - acc) / l; break; }
          acc += l;
        }
      }
      const state = curWord + ':' + Math.round(curP * 20);
      if (this.lastWordState[slot] === state) return;
      this.lastWordState[slot] = state;
      for (let i = 0; i < spans.length; i++) {
        const s = spans[i];
        const cls = i < curWord ? 'w sung' : i === curWord ? 'w cur' : 'w';
        if (s.className !== cls) s.className = cls;
        if (i === curWord) s.style.setProperty('--p', Math.round(curP * 100) + '%');
      }
    }

    clearPaint(slot) {
      const el = this.slots[slot];
      if (!el._spans) return;
      if (this.lastWordState[slot] === 'clear') return;
      this.lastWordState[slot] = 'clear';
      el._spans.forEach((s) => { s.className = 'w'; });
    }

    // índice da linha atual (última que já começou)
    indexAt(t) {
      const L = this.data.lines;
      let lo = 0, hi = L.length - 1, ans = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (L[mid].t <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1;
      }
      return ans;
    }

    // linha está "ativa" (alguém deveria estar cantando)?
    activeAt(t) {
      if (!this.data) return null;
      const i = this.indexAt(t);
      if (i < 0) return false;
      const l = this.data.lines[i];
      const dur = Math.max(0.8, Math.min(l.end - l.t, Math.max(1.6, l.text.length * 0.22)));
      return t < l.t + dur;
    }

    update(t) {
      if (!this.data) return;
      const L = this.data.lines;
      const i = this.indexAt(t + 0.05);
      let showCur = i, showNext = i + 1;
      // depois de uma linha longa sem canto, mostra só a próxima
      if (i >= 0) {
        const l = L[i];
        const dur = Math.min(l.end - l.t, Math.max(2.5, l.text.length * 0.28));
        if (t > l.t + dur + 1.5 && L[i + 1] && L[i + 1].t - t > 2.5) showCur = -1;
      }
      const ahead = L[showNext];
      // pontinhos de contagem antes de uma entrada depois de pausa
      let dots = '';
      if (ahead && (showCur < 0)) {
        const until = ahead.t - t;
        const prevEnd = i >= 0 ? L[i].t + Math.max(2.5, L[i].text.length * 0.28) : 0;
        if (until <= 3.2 && ahead.t - prevEnd > 3.5) dots = '●'.repeat(Math.max(1, Math.ceil(until)));
      }
      if (this.dots.textContent !== dots) this.dots.textContent = dots;

      if (showCur >= 0) {
        this.renderLine(showCur % 2, showCur);
        this.paintSlot(showCur % 2, showCur, t);
        this.slots[showCur % 2].classList.remove('upcoming');
        if (showNext < L.length) {
          this.renderLine(showNext % 2, showNext);
          this.clearPaint(showNext % 2);
          this.slots[showNext % 2].classList.add('upcoming');
        } else {
          this.renderLine(showNext % 2, -1);
        }
      } else if (showNext < L.length) {
        // pausa: mostra a próxima linha e a seguinte
        this.renderLine(showNext % 2, showNext);
        this.clearPaint(showNext % 2);
        this.slots[showNext % 2].classList.remove('upcoming');
        const after = showNext + 1;
        if (after < L.length && L[showNext].t - t < 6) {
          this.renderLine(after % 2, after);
          this.clearPaint(after % 2);
          this.slots[after % 2].classList.add('upcoming');
        } else this.renderLine(after % 2, -1);
        if (L[showNext].t - t > 6) {
          this.slots.forEach((s) => s.classList.add('upcoming'));
        }
      } else {
        this.renderLine(0, -1);
        this.renderLine(1, -1);
      }
      const info = (i < 0 && L[0] && L[0].t - t > 6) ? '♪ ♪ ♪' : '';
      if (this.info.textContent !== info) this.info.textContent = info;
    }
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  window.Lyrics = { parseLRC, toLRC, plainLines, isSynced, LyricsView, fmt };
})();
