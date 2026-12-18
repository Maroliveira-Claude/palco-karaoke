/* Navegação espacial para controle remoto (setas + OK). Elementos navegáveis têm o atributo data-f. */
(function () {
  'use strict';

  const Nav = {
    enabled: true,
    lastByLayer: new WeakMap(),
    handlers: [],

    layer() {
      const modals = document.querySelectorAll('#modals .modal');
      if (modals.length) return modals[modals.length - 1];
      return document.querySelector('.screen.active') || document.body;
    },

    visible(el) {
      if (el.disabled) return false;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return false;
      const st = getComputedStyle(el);
      return st.visibility !== 'hidden' && st.display !== 'none';
    },

    items(root) {
      root = root || this.layer();
      return Array.prototype.filter.call(root.querySelectorAll('[data-f]'), (el) => this.visible(el));
    },

    current() {
      const a = document.activeElement;
      const layer = this.layer();
      if (a && a !== document.body && a.hasAttribute('data-f') && layer.contains(a)) return a;
      return null;
    },

    focus(el, opts) {
      if (!el) return;
      if (!el.hasAttribute('tabindex') && !/^(BUTTON|INPUT|TEXTAREA|SELECT|A)$/.test(el.tagName)) el.setAttribute('tabindex', '0');
      try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); }
      this.lastByLayer.set(this.layer(), el);
      if (!opts || opts.scroll !== false) this.reveal(el);
    },

    reveal(el) {
      // rolagem horizontal da fileira
      const sc = el.closest('.scroller, .nav-scroll');
      if (sc) {
        const r = el.getBoundingClientRect(), s = sc.getBoundingClientRect();
        const pad = r.width * 0.6;
        if (r.left < s.left + pad) sc.scrollLeft -= (s.left + pad - r.left);
        else if (r.right > s.right - pad) sc.scrollLeft += (r.right - (s.right - pad));
      }
      // rolagem vertical da tela/modal
      const box = el.closest('.screen, .modal .box, .lyr-preview, .scroll-y');
      if (box && box.scrollHeight > box.clientHeight) {
        const r = el.getBoundingClientRect(), b = box.getBoundingClientRect();
        const margin = Math.min(b.height * 0.22, 140);
        if (r.top < b.top + margin) box.scrollTop -= (b.top + margin - r.top);
        else if (r.bottom > b.bottom - margin) box.scrollTop += (r.bottom - (b.bottom - margin));
        if (r.top < b.top + margin * 2 && box.scrollTop < 40) box.scrollTop = 0;
      }
    },

    focusFirst(root) {
      root = root || this.layer();
      const remembered = this.lastByLayer.get(root);
      if (remembered && root.contains(remembered) && this.visible(remembered)) { this.focus(remembered); return; }
      const pref = root.querySelector('[data-autofocus]');
      if (pref && this.visible(pref)) { this.focus(pref); return; }
      const list = this.items(root);
      const firstReal = list.find((el) => el.dataset.act !== 'back');
      if (list.length) this.focus(firstReal || list[0]);
    },

    move(dir) {
      const cur = this.current();
      const list = this.items();
      if (!list.length) return false;
      if (!cur) { this.focusFirst(); return true; }
      const cr = cur.getBoundingClientRect();
      const cx = cr.left + cr.width / 2, cy = cr.top + cr.height / 2;
      let best = null, bestScore = Infinity;
      const curGroup = cur.closest('[data-group]');
      for (const el of list) {
        if (el === cur) continue;
        const r = el.getBoundingClientRect();
        const x = r.left + r.width / 2, y = r.top + r.height / 2;
        let primary, ortho;
        if (dir === 'right') { if (x <= cx + 1 || r.left < cr.left + 2) continue; primary = Math.max(0, r.left - cr.right); ortho = gap(r.top, r.bottom, cr.top, cr.bottom); }
        else if (dir === 'left') { if (x >= cx - 1 || r.right > cr.right - 2) continue; primary = Math.max(0, cr.left - r.right); ortho = gap(r.top, r.bottom, cr.top, cr.bottom); }
        else if (dir === 'down') { if (y <= cy + 1 || r.top < cr.top + 2) continue; primary = Math.max(0, r.top - cr.bottom); ortho = gap(r.left, r.right, cr.left, cr.right); }
        else { if (y >= cy - 1 || r.bottom > cr.bottom - 2) continue; primary = Math.max(0, cr.top - r.bottom); ortho = gap(r.left, r.right, cr.left, cr.right); }
        const center = (dir === 'left' || dir === 'right') ? Math.abs(y - cy) : Math.abs(x - cx);
        let score = primary + ortho * 4 + center * 0.35;
        // ficar no mesmo grupo (fileira) ao andar na horizontal
        if ((dir === 'left' || dir === 'right') && curGroup && el.closest('[data-group]') !== curGroup) score += 5000;
        // ao descer/subir para uma fileira, preferir o item lembrado daquela fileira
        if ((dir === 'up' || dir === 'down')) {
          const g = el.closest('[data-group]');
          if (g && g !== curGroup && g._lastFocus === el) score -= 200;
        }
        if (score < bestScore) { bestScore = score; best = el; }
      }
      if (best) {
        const g = cur.closest('[data-group]');
        if (g) g._lastFocus = cur;
        this.focus(best);
        return true;
      }
      return false;
    },

    activate() {
      const cur = this.current();
      if (!cur) { this.focusFirst(); return; }
      if (cur.tagName === 'INPUT' || cur.tagName === 'TEXTAREA') {
        if (cur.dataset.enter && window.palco) { window.palco.call(cur.dataset.enter, cur); return; }
        // abre o teclado do sistema (TV)
        if (window.PalcoNative && window.PalcoNative.showKeyboard) window.PalcoNative.showKeyboard();
        return;
      }
      cur.click();
    },

    onKey(handler) { this.handlers.push(handler); }
  };

  function gap(a1, a2, b1, b2) {
    if (a2 < b1) return b1 - a2;
    if (b2 < a1) return a1 - b2;
    return 0;
  }

  const KEYS = { 37: 'left', 38: 'up', 39: 'right', 40: 'down', 21: 'left', 19: 'up', 22: 'right', 20: 'down' };

  document.addEventListener('keydown', (e) => {
    document.body.classList.add('kb');
    const dir = KEYS[e.keyCode];
    const isEnter = e.keyCode === 13 || e.keyCode === 23 || e.key === 'Enter';
    // manipuladores especiais (player, sincronização, teclado numérico...)
    for (let i = Nav.handlers.length - 1; i >= 0; i--) {
      if (Nav.handlers[i](e, dir, isEnter) === true) { e.preventDefault(); return; }
    }
    const a = document.activeElement;
    const typing = a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA');
    if (typing && (dir === 'left' || dir === 'right')) {
      const atStart = a.selectionStart === 0 && a.selectionEnd === 0;
      const atEnd = a.selectionStart === a.value.length;
      if (!((dir === 'left' && atStart) || (dir === 'right' && atEnd))) return;
    }
    if (typing && a.tagName === 'TEXTAREA' && (dir === 'up' || dir === 'down')) {
      const before = a.value.slice(0, a.selectionStart);
      if (dir === 'up' && before.indexOf('\n') >= 0) return;
      if (dir === 'down' && a.value.slice(a.selectionEnd).indexOf('\n') >= 0) return;
    }
    if (dir) {
      e.preventDefault();
      Nav.move(dir);
    } else if (isEnter) {
      if (typing && a.tagName === 'TEXTAREA') return;
      e.preventDefault();
      Nav.activate();
    } else if (e.key === 'Escape' || (e.key === 'Backspace' && !typing)) {
      e.preventDefault();
      if (window.palco) window.palco.onBack();
    }
  }, true);

  ['pointerdown', 'touchstart'].forEach((t) => document.addEventListener(t, () => document.body.classList.remove('kb'), { passive: true }));

  window.Nav = Nav;
})();
