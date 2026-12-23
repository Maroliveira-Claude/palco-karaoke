/* Fundos do Palco: temas animados leves (só transform/opacity) e slides com fotos/vídeos do usuário. */
(function () {
  'use strict';

  const THEMES = {
    natal: { name: 'Natal', ic: '🎄' },
    neon: { name: 'Neon', ic: '💜' },
    disco: { name: 'Discoteca', ic: '🪩' },
    luau: { name: 'Luau', ic: '🌅' },
    fotos: { name: 'Minhas fotos', ic: '🖼' }
  };

  let slideTimer = null;
  let cache = null;

  function rnd(a, b) { return a + Math.random() * (b - a); }

  function natal() {
    let h = '<div class="pb-natal">';
    // varal de luzinhas
    h += '<div class="pb-lights">';
    const cols = ['#ef4444', '#facc15', '#22c55e', '#3b82f6', '#f472b6'];
    for (let i = 0; i < 18; i++) h += '<i style="background:' + cols[i % cols.length] + ';animation-delay:' + (i % 3) * 0.6 + 's"></i>';
    h += '</div>';
    for (let i = 0; i < 36; i++) {
      const s = rnd(0.5, 1.4).toFixed(2);
      h += '<span class="pb-snow" style="left:' + rnd(0, 100).toFixed(1) + '%;font-size:' + s + 'rem;animation-duration:' + rnd(9, 18).toFixed(1) + 's;animation-delay:-' + rnd(0, 18).toFixed(1) + 's;opacity:' + rnd(0.4, 0.95).toFixed(2) + '">❄</span>';
    }
    h += '<div class="pb-tree">🎄</div><div class="pb-gift">🎁</div></div>';
    return h;
  }

  function neon() {
    return '<div class="pb-neon"><div class="pb-blob a"></div><div class="pb-blob b"></div><div class="pb-blob c"></div><div class="pb-grid"></div></div>';
  }

  function disco() {
    let h = '<div class="pb-disco"><div class="pb-rays"></div><div class="pb-ball">🪩</div>';
    for (let i = 0; i < 24; i++) h += '<span class="pb-spark" style="left:' + rnd(0, 100).toFixed(1) + '%;top:' + rnd(0, 100).toFixed(1) + '%;animation-delay:-' + rnd(0, 3).toFixed(1) + 's"></span>';
    return h + '</div>';
  }

  function luau() {
    return '<div class="pb-luau"><div class="pb-sun"></div><div class="pb-wave w1"></div><div class="pb-wave w2"></div><div class="pb-wave w3"></div><div class="pb-palm l">🌴</div><div class="pb-palm r">🌴</div></div>';
  }

  async function loadUserBgs() {
    if (cache) return cache;
    try { cache = (await (await fetch('/api/backgrounds', { cache: 'no-store' })).json()).items || []; }
    catch (e) { cache = []; }
    return cache;
  }

  function stop() {
    clearInterval(slideTimer);
    slideTimer = null;
  }

  async function fotos(el) {
    const items = await loadUserBgs();
    if (!items.length) { el.innerHTML = neon(); return false; }
    el.innerHTML = '<div class="pb-slides"></div>';
    const box = el.querySelector('.pb-slides');
    let i = Math.floor(Math.random() * items.length);
    const show = () => {
      const it = items[i % items.length];
      i++;
      const node = document.createElement(it.type === 'video' ? 'video' : 'div');
      node.className = 'pb-slide';
      if (it.type === 'video') { node.src = it.url; node.muted = true; node.loop = true; node.autoplay = true; node.playsInline = true; }
      else node.style.backgroundImage = "url('" + it.url + "')";
      box.appendChild(node);
      requestAnimationFrame(() => node.classList.add('on'));
      const old = box.querySelectorAll('.pb-slide');
      if (old.length > 2) old[0].remove();
      setTimeout(() => { const all = box.querySelectorAll('.pb-slide'); if (all.length > 1) all[0].classList.remove('on'); }, 1600);
    };
    show();
    if (items.length > 1) slideTimer = setInterval(show, 12000);
    return true;
  }

  /** Desenha o tema. Retorna o tema usado de fato (fotos cai para neon se a pasta estiver vazia). */
  async function render(el, theme) {
    stop();
    el.classList.remove('hidden');
    if (theme === 'fotos') { const ok = await fotos(el); return ok ? 'fotos' : 'neon'; }
    el.innerHTML = theme === 'natal' ? natal() : theme === 'disco' ? disco() : theme === 'luau' ? luau() : neon();
    return theme;
  }

  function hide(el) {
    stop();
    el.classList.add('hidden');
    el.innerHTML = '';
  }

  function resetCache() { cache = null; }

  window.PalcoBg = { THEMES, render, hide, resetCache, loadUserBgs };
})();
