/*
 * app.js: the reactive part of the page. No dependencies, no build step.
 *  - state: one object; every change goes through set(), which updates the page.
 *  - player: SoundCloud's own widget, loaded only after the first press of play.
 *  - visualizer: a canvas behind the hero that moves to the track's tempo. A cross-origin
 *    player gives no audio samples, so the motion is generated from tempo and play position.
 *  - preferences: visualizer, energy and card layout, kept in localStorage on this device.
 */
(() => {
  'use strict';
  const root = document.documentElement;
  const $ = (id) => document.getElementById(id);
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

  // ---------- tracks, read from the page ----------
  const tiles = [...document.querySelectorAll('.track .js-play')];
  const tracks = tiles.map((b) => ({
    url: b.dataset.url,
    title: b.dataset.title,
    image: b.dataset.image,
    bpm: Number(b.dataset.bpm) || 150,
    tile: b.closest('.track'),
    button: b,
  }));

  // ---------- preferences ----------
  const PREFS_KEY = 'biotechnick.prefs';
  const PREF_VALUES = { viz: ['bars', 'scope', 'bubbles', 'off'], energy: ['chill', 'club', 'rave'], cards: ['grid', 'poster'] };
  const prefs = { viz: 'bars', energy: 'club', cards: 'grid' };
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    for (const k of Object.keys(PREF_VALUES)) if (PREF_VALUES[k].includes(saved[k])) prefs[k] = saved[k];
  } catch {
    /* private mode or a damaged value: the defaults stand */
  }
  function applyPrefs() {
    root.dataset.viz = prefs.viz;
    root.dataset.cards = prefs.cards;
    for (const k of Object.keys(PREF_VALUES)) {
      const input = document.querySelector(`input[name="${k}"][value="${prefs[k]}"]`);
      if (input) input.checked = true;
    }
  }
  applyPrefs();
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (!(t instanceof HTMLInputElement) || !PREF_VALUES[t.name]?.includes(t.value)) return;
    prefs[t.name] = t.value;
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      /* not saved; still applied for this visit */
    }
    applyPrefs();
    viz.kick();
  });

  // ---------- state ----------
  const state = { index: -1, playing: false, positionMs: 0, durationMs: 0, burst: 0 };
  function set(patch) {
    Object.assign(state, patch);
    root.classList.toggle('is-playing', state.playing);
    const cur = tracks[state.index];
    for (const t of tracks) {
      const on = t === cur;
      t.tile.classList.toggle('is-current', on);
      t.button.setAttribute('aria-label', `${on && state.playing ? 'Pause' : 'Play'} ${t.title}`);
      t.button.setAttribute('aria-pressed', String(on && state.playing));
    }
    if (cur) {
      $('dock-title').textContent = cur.title;
      const art = $('dock-art');
      const src = `img/${cur.image}-200.webp`;
      if (art.getAttribute('src') !== src) art.setAttribute('src', src);
      $('dock-toggle').setAttribute('aria-label', state.playing ? 'Pause' : 'Play');
      $('scope-label').textContent = state.playing ? `Signal: ${cur.title} at ${cur.bpm} BPM` : `Signal: ${cur.title}, paused`;
    }
    if (!state.playing) root.style.setProperty('--beat', '0');
    viz.kick();
  }

  // ---------- player (SoundCloud widget, loaded on demand) ----------
  let widget = null;
  let loading = null;
  const widgetOptions = { auto_play: true, show_comments: false, hide_related: true, show_teaser: false, visual: false };

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error(`could not load ${src}`));
      document.head.append(s);
    });
  }

  function startWidget(track) {
    const frame = document.createElement('iframe');
    frame.title = 'SoundCloud player';
    frame.allow = 'autoplay; encrypted-media';
    const q = new URLSearchParams({ url: track.url, auto_play: 'true', show_comments: 'false', hide_related: 'true', show_teaser: 'false', visual: 'false' });
    frame.src = `https://w.soundcloud.com/player/?${q}`;
    $('player-frame').replaceChildren(frame);
    $('player').hidden = false;
    $('dock').hidden = false;
    root.classList.add('has-dock');
    loading = loadScript('https://w.soundcloud.com/player/api.js').then(() => {
      const SC = window.SC;
      widget = SC.Widget(frame);
      const E = SC.Widget.Events;
      widget.bind(E.PLAY, () => set({ playing: true }));
      widget.bind(E.PAUSE, () => set({ playing: false }));
      widget.bind(E.FINISH, () => play((state.index + 1) % tracks.length));
      widget.bind(E.PLAY_PROGRESS, (p) => {
        state.positionMs = p.currentPosition;
        $('dock-progress').value = Math.round((p.relativePosition || 0) * 1000);
      });
    });
    // Without the control script the SoundCloud player still works by itself; only the dock
    // buttons and the tempo lock are lost.
    loading.catch(() => {
      $('dock').hidden = true;
      root.classList.remove('has-dock');
    });
  }

  function play(index) {
    const track = tracks[index];
    if (!track) return;
    if (index === state.index && widget) {
      widget.toggle();
      return;
    }
    set({ index, playing: false, positionMs: 0 });
    $('dock-progress').value = 0;
    if (!loading) startWidget(track);
    else loading.then(() => widget.load(track.url, widgetOptions)).catch(() => {});
  }

  document.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest('.js-play') : null;
    if (b) play(Number(b.dataset.index));
  });
  $('dock-toggle').addEventListener('click', () => widget?.toggle());
  $('dock-next').addEventListener('click', () => play((state.index + 1) % tracks.length));
  $('dock-prev').addEventListener('click', () => play((state.index - 1 + tracks.length) % tracks.length));

  // ---------- emergency drop ----------
  const drop = $('drop');
  if (drop) {
    const messages = JSON.parse(drop.dataset.messages);
    let order = [];
    let last = messages[0];
    drop.addEventListener('click', () => {
      if (order.length === 0) {
        order = messages.filter((m) => m !== last);
        for (let i = order.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [order[i], order[j]] = [order[j], order[i]];
        }
      }
      last = order.pop();
      const out = $('drop-out');
      out.textContent = last;
      for (const [el, cls] of [[out, 'pop'], [$('main'), 'shake']]) {
        el.classList.remove(cls);
        void el.offsetWidth; // restart the animation
        el.classList.add(cls);
      }
      state.burst = 1;
      viz.kick();
    });
  }

  // ---------- visualizer ----------
  const viz = (() => {
    const canvas = $('viz');
    const ctx = canvas.getContext('2d');
    const ENERGY = { chill: 0.55, club: 0.85, rave: 1.15 };
    let colors = {};
    let w = 0;
    let h = 0;
    let visible = true;
    let raf = 0;
    let lastFrame = 0;
    let idleT = 0;
    const bubbles = Array.from({ length: 46 }, (_, i) => ({ x: (i * 0.6180339) % 1, y: (i * 0.377) % 1, r: 0.4 + ((i * 7) % 10) / 10, s: 0.5 + ((i * 3) % 7) / 7 }));

    function readColors() {
      const cs = getComputedStyle(root);
      const v = (n) => cs.getPropertyValue(n).trim();
      colors = { mark: v('--c-mark'), s1: v('--c-series1'), s2: v('--c-series2'), s3: v('--c-series3') };
    }
    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const r = canvas.getBoundingClientRect();
      w = Math.max(1, Math.round(r.width));
      h = Math.max(1, Math.round(r.height));
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    // Tempo clock: the play position while a track plays, a slow clock otherwise.
    function beatInfo(dt) {
      const cur = tracks[state.index];
      const bpm = cur ? cur.bpm : 150;
      let t;
      if (state.playing) {
        state.positionMs += dt; // glide between the player's progress reports
        t = state.positionMs / 1000;
      } else {
        idleT += (dt / 1000) * 0.35;
        t = idleT;
      }
      const beats = (t * bpm) / 60 / 2; // half time: where riddim lands
      const phase = beats - Math.floor(beats);
      return { t, kick: Math.exp(-phase * 5), bar: Math.floor(beats) };
    }

    function drawBars(t, level, kick) {
      const n = Math.max(16, Math.min(72, Math.floor(w / 14)));
      const gap = 3;
      const bw = (w - gap * (n - 1)) / n;
      const maxH = h * 0.62;
      const grad = ctx.createLinearGradient(0, h, 0, h - maxH);
      grad.addColorStop(0, colors.mark);
      grad.addColorStop(0.55, colors.s1);
      grad.addColorStop(1, colors.s2);
      ctx.fillStyle = grad;
      for (let i = 0; i < n; i++) {
        const x = i / (n - 1);
        const mid = 1 - Math.abs(x - 0.5) * 2; // bass in the middle, like a stage
        const wob = 0.5 + 0.5 * Math.sin(t * 2.1 + i * 0.55) * Math.sin(t * 1.3 + i * 0.21);
        const v = Math.min(1, level * (0.12 + 0.5 * wob * (0.5 + 0.5 * mid) + 0.55 * kick * mid * mid));
        const bh = Math.max(3, v * maxH);
        ctx.globalAlpha = 0.35 + 0.6 * v;
        ctx.fillRect(i * (bw + gap), h - bh, bw, bh);
      }
    }
    function drawScope(t, level, kick) {
      const mid = h * 0.72;
      const amp = h * 0.2 * level * (0.35 + 0.65 * kick);
      const lines = [
        [colors.s2, 0.45, 1.7, 5],
        [colors.s1, 0.6, 1.0, 3],
        [colors.mark, 0.95, 0.6, 3],
      ];
      for (const [color, alpha, speed, width] of lines) {
        ctx.beginPath();
        for (let px = 0; px <= w; px += 4) {
          const x = px / w;
          const env = Math.sin(Math.PI * x);
          const y = mid + amp * env * (Math.sin(x * 22 + t * 6 * speed) * 0.6 + Math.sin(x * 51 - t * 9 * speed) * 0.3 + Math.sin(x * 7 + t * 2) * 0.4);
          if (px === 0) ctx.moveTo(px, y);
          else ctx.lineTo(px, y);
        }
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.stroke();
      }
    }
    function drawBubbles(t, level, kick) {
      const palette = [colors.mark, colors.s1, colors.s2, colors.s3];
      bubbles.forEach((b, i) => {
        const y = 1 - ((b.y + t * 0.05 * b.s * (0.5 + level)) % 1);
        const x = b.x + Math.sin(t * 0.8 + i) * 0.02;
        const r = (4 + b.r * 10) * (1 + 0.6 * kick * level) * (w < 600 ? 0.8 : 1.2);
        ctx.globalAlpha = Math.min(0.85, (0.15 + 0.55 * (1 - y)) * (0.6 + 0.4 * level));
        ctx.fillStyle = palette[i % palette.length];
        ctx.beginPath();
        ctx.arc(x * w, h * (0.38 + 0.62 * y), r, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    function frame(now) {
      raf = 0;
      const dt = lastFrame ? Math.min(100, now - lastFrame) : 33;
      if (lastFrame && dt < 30 && !reduceMotion.matches) {
        schedule(); // about 30 frames a second is plenty
        return;
      }
      lastFrame = now;
      const { t, kick } = beatInfo(reduceMotion.matches ? 0 : dt);
      state.burst = Math.max(0, state.burst - dt / 900);
      const base = state.playing ? ENERGY[prefs.energy] : 0.45;
      const level = Math.min(1.4, base + state.burst * 0.9);
      const k = state.playing ? kick : Math.max(kick * 0.3, state.burst);

      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, w, h);
      if (prefs.viz === 'bars') drawBars(t, level, k);
      else if (prefs.viz === 'scope') drawScope(t, level, k);
      else if (prefs.viz === 'bubbles') drawBubbles(t, level, k);

      if (state.playing && !reduceMotion.matches) root.style.setProperty('--beat', (kick * ENERGY[prefs.energy]).toFixed(2));
      if (!reduceMotion.matches || state.burst > 0) schedule();
    }
    function schedule() {
      if (!raf && visible && !document.hidden && prefs.viz !== 'off') raf = requestAnimationFrame(frame);
    }
    function kick() {
      lastFrame = 0;
      schedule();
    }

    new IntersectionObserver((entries) => {
      visible = entries[0].isIntersecting;
      kick();
    }).observe(canvas);
    new ResizeObserver(() => {
      resize();
      kick();
    }).observe(canvas);
    document.addEventListener('visibilitychange', kick);
    document.addEventListener('themechange', () => {
      readColors();
      kick();
    });
    reduceMotion.addEventListener('change', kick);
    readColors();
    resize();
    return { kick };
  })();

  viz.kick();
})();
