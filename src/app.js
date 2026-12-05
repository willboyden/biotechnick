/*
 * app.js: the reactive part of the page. No dependencies, no build step.
 *  - state: one object; every change goes through set(), which updates the page.
 *  - player: SoundCloud's own widget, loaded only after the first press of play.
 *  - visualizer: a canvas behind the hero that moves to the track's tempo. A cross-origin
 *    player gives no audio samples, so the motion is generated from tempo and play position.
 *  - light show: a second canvas with ten patterns (four in 3D) and two Auto modes.
 *  - preferences: visualizer, energy, card layout and light show, kept in localStorage on this device.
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
  const PREF_VALUES = { viz: ['bars', 'scope', 'bubbles', 'off'], energy: ['chill', 'club', 'rave'], cards: ['grid', 'poster'], synth: ['auto', 'auto3d', 'lasers', 'tunnel', 'kaleido', 'liquid', 'sunburst', 'spiral', 'terrain', 'cubes', 'globe', 'warp', 'photos'], sym: ['auto', '4', '6', '8', '12'], trails: ['on', 'off'], pics: ['gallery', 'art', 'both'] };
  const prefs = { viz: 'bars', energy: 'club', cards: 'grid', synth: document.querySelector('input[name="synth"][value="photos"]') ? 'photos' : 'auto', sym: 'auto', trails: 'on', pics: 'gallery' };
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
    kickAll();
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
      if ($('hud-title')) {
        $('hud-title').textContent = cur.title;
        $('hud-toggle').setAttribute('aria-label', state.playing ? 'Pause' : 'Play');
      }
      $('scope-label').textContent = state.playing ? `Signal: ${cur.title} at ${cur.bpm} BPM` : `Signal: ${cur.title}, paused`;
    }
    if (!state.playing) root.style.setProperty('--beat', '0');
    kickAll();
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
      kickAll();
    });
  }

  // ---------- tempo clock, shared by the visualizer and the light show ----------
  // The play position while a track plays, a slow clock otherwise. A cross-origin player gives
  // no audio samples, so everything that moves is driven by tempo and position.
  const ENERGY = { chill: 0.55, club: 0.85, rave: 1.15 };
  const clock = (() => {
    let last = 0;
    let idleT = 0;
    let cur = { t: 0, kick: 0, beats: 0 };
    return (now) => {
      if (now === last) return cur; // both canvases in one frame: advance once
      const dt = reduceMotion.matches || !last ? 0 : Math.min(100, now - last);
      last = now;
      const track = tracks[state.index];
      const bpm = track ? track.bpm : 150;
      let t;
      if (state.playing) {
        state.positionMs += dt; // glide between the player's progress reports
        t = state.positionMs / 1000;
      } else {
        idleT += (dt / 1000) * 0.35;
        t = idleT;
      }
      const beats = (t * bpm) / 60 / 2; // half time: where riddim lands
      cur = { t, kick: Math.exp(-(beats - Math.floor(beats)) * 5), beats };
      return cur;
    };
  })();
  function kickAll() {
    viz.kick();
    synth.kick();
  }

  // ---------- visualizer ----------
  const viz = (() => {
    const canvas = $('viz');
    const ctx = canvas.getContext('2d');
    let colors = {};
    let w = 0;
    let h = 0;
    let visible = true;
    let raf = 0;
    let lastFrame = 0;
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
      const { t, kick } = clock(now);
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

  // ---------- light show: a visual synth below "Tune the room" ----------
  // Colours come from the theme (and change with it), the pulse from the track's tempo, the
  // variation from which track is on. Smooth motion only: nothing here flashes.
  const synth = (() => {
    const canvas = $('synth');
    if (!canvas) return { kick() {} };
    const ctx = canvas.getContext('2d');
    let colors = { bg: '', list: [] };
    let dark = true;
    let w = 1;
    let h = 1;
    let visible = false;
    let raf = 0;
    let lastFrame = 0;

    function readColors() {
      const cs = getComputedStyle(root);
      const v = (n) => cs.getPropertyValue(n).trim();
      colors = { bg: v('--c-bg-sunken'), list: [v('--c-mark'), v('--c-series1'), v('--c-series2'), v('--c-series3')] };
      const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(colors.bg);
      dark = m ? 0.2126 * parseInt(m[1], 16) + 0.7152 * parseInt(m[2], 16) + 0.0722 * parseInt(m[3], 16) < 128 : true;
    }
    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const r = canvas.getBoundingClientRect();
      w = Math.max(1, Math.round(r.width));
      h = Math.max(1, Math.round(r.height));
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    const tone = (i) => colors.list[((i % 4) + 4) % 4];

    // Every pattern sets its opacity through alpha(), so two can be mixed while Auto changes over.
    let gain = 1;
    const alpha = (v) => {
      ctx.globalAlpha = v * gain;
    };

    const patterns = {
      // Beams fanning down from the rig, sweeping with the phrase.
      lasers(c) {
        const count = c.n + 2;
        const rigs = c.phrase % 2 ? [0.2, 0.8] : [0.5];
        const reach = Math.hypot(w, h);
        rigs.forEach((rx, ri) => {
          for (let i = 0; i < count; i++) {
            const spread = (i / (count - 1) - 0.5) * 2;
            const a = Math.PI / 2 + spread * (0.55 + 0.4 * Math.sin(c.t * 0.6 * c.dir + c.phrase + ri)) + Math.sin(c.t * 1.3 + i * 1.7) * 0.12;
            const half = 0.012 + 0.03 * c.k * c.level;
            const ox = rx * w;
            ctx.fillStyle = tone(i + ri + c.seed);
            alpha(0.16 + 0.3 * c.k * c.level);
            ctx.beginPath();
            ctx.moveTo(ox, -4);
            ctx.lineTo(ox + Math.cos(a - half) * reach, Math.sin(a - half) * reach);
            ctx.lineTo(ox + Math.cos(a + half) * reach, Math.sin(a + half) * reach);
            ctx.fill();
            alpha(0.85);
            ctx.strokeStyle = tone(i + ri + c.seed);
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(ox, -4);
            ctx.lineTo(ox + Math.cos(a) * reach, Math.sin(a) * reach);
            ctx.stroke();
          }
        });
      },
      // Rings flying out of the middle, a polygon with as many sides as the symmetry.
      tunnel(c) {
        const rings = 11;
        const R = Math.hypot(w, h) * 0.6;
        for (let j = 0; j < rings; j++) {
          const p = (j / rings + c.t * 0.22 * (0.5 + c.level)) % 1;
          const r = R * p * p + 4;
          const rot = c.t * 0.3 * c.dir + p * 1.6 * c.dir + c.phrase * 0.4;
          alpha(Math.min(1, 0.15 + p));
          ctx.strokeStyle = tone(j + c.seed);
          ctx.lineWidth = 1 + 7 * p * (0.4 + 0.6 * c.k);
          ctx.beginPath();
          for (let s = 0; s <= c.n; s++) {
            const a = rot + (s / c.n) * Math.PI * 2;
            const x = w / 2 + Math.cos(a) * r;
            const y = h / 2 + Math.sin(a) * r;
            if (s === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      },
      // One curve, mirrored and repeated around the centre.
      kaleido(c) {
        const R = Math.min(w, h) * 0.48 * (0.85 + 0.15 * c.k * c.level);
        ctx.lineWidth = 2 + 3 * c.k;
        for (let s = 0; s < c.n; s++) {
          for (const mirror of [1, -1]) {
            const base = (s / c.n) * Math.PI * 2 + c.t * 0.15 * c.dir;
            alpha(0.8);
            ctx.strokeStyle = tone(s + (mirror > 0 ? 0 : 1) + c.seed);
            ctx.beginPath();
            for (let i = 0; i <= 40; i++) {
              const u = i / 40;
              const bend = Math.sin(u * 5 + c.t * 1.1 * c.dir + c.seed) * 0.55 * Math.sin(c.t * 0.37 + c.phrase) + Math.sin(u * 11 - c.t * 0.8) * 0.12 * c.level;
              const a = base + mirror * bend;
              const r = R * u;
              const x = w / 2 + Math.cos(a) * r;
              const y = h / 2 + Math.sin(a) * r;
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.stroke();
          }
        }
      },
      // Soft blobs of reagent drifting and swelling on the kick.
      liquid(c) {
        const R = Math.min(w, h);
        const blobs = c.n + 1;
        for (let i = 0; i < blobs; i++) {
          const x = w * (0.5 + 0.42 * Math.sin(c.t * 0.31 * c.dir + i * 2.1 + c.seed));
          const y = h * (0.5 + 0.4 * Math.cos(c.t * 0.27 + i * 1.3 + c.phrase * 0.5));
          const r = R * (0.22 + 0.07 * Math.sin(c.t * 0.5 + i) + 0.12 * c.k * c.level);
          const col = tone(i + c.seed);
          let fill = col;
          if (/^#[0-9a-f]{6}$/i.test(col)) {
            fill = ctx.createRadialGradient(x, y, 0, x, y, r);
            fill.addColorStop(0, col);
            fill.addColorStop(1, `${col}00`);
          }
          alpha(dark ? 0.26 : 0.5); // added light blows out to white faster than ink builds up
          ctx.fillStyle = fill;
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        }
      },
      // Bars standing on a ring, like a meter bent into a circle.
      sunburst(c) {
        const count = c.n * 6;
        const r0 = Math.min(w, h) * (0.14 + 0.03 * c.k * c.level);
        const len = Math.min(w, h) * 0.3;
        ctx.lineWidth = Math.max(2, (r0 * 4.4) / count);
        for (let i = 0; i < count; i++) {
          const a = (i / count) * Math.PI * 2 + c.t * 0.1 * c.dir;
          const v = 0.5 + 0.5 * Math.sin(i * (c.n / 2) * 0.52 + c.t * 2.1 * c.dir) * Math.sin(i * 0.37 + c.t * 0.9 + c.seed);
          const r1 = r0 + len * (0.08 + v * (0.35 + 0.65 * c.k) * Math.min(1, c.level));
          alpha(0.45 + 0.4 * v);
          ctx.strokeStyle = tone(Math.floor((i * 4) / count) + c.seed + c.phrase);
          ctx.beginPath();
          ctx.moveTo(w / 2 + Math.cos(a) * r0, h / 2 + Math.sin(a) * r0);
          ctx.lineTo(w / 2 + Math.cos(a) * r1, h / 2 + Math.sin(a) * r1);
          ctx.stroke();
        }
      },
      // Arms of dots winding out of the middle.
      spiral(c) {
        const R = Math.hypot(w, h) * 0.5;
        for (let arm = 0; arm < c.n; arm++) {
          ctx.fillStyle = tone(arm + c.seed);
          for (let i = 0; i < 26; i++) {
            const u = (i / 26 + c.t * 0.08 * (0.5 + c.level)) % 1;
            const a = (arm / c.n) * Math.PI * 2 + u * 5 * c.dir + c.t * 0.25 * c.dir + c.phrase;
            alpha(0.25 + 0.6 * u);
            ctx.beginPath();
            ctx.arc(w / 2 + Math.cos(a) * R * u, h / 2 + Math.sin(a) * R * u, 1 + u * (4 + 7 * c.k * c.level), 0, Math.PI * 2);
            ctx.fill();
          }
        }
      },
      // ---- three dimensions, drawn with a perspective divide (no WebGL to download or to fail) ----
      // A wire landscape rolling toward you, with hills that rise on the kick.
      terrain(c) {
        const cols = 10 + c.n * 2;
        const rows = 16;
        const off = c.t * 1.1 * (0.5 + c.level);
        const frac = off % 1;
        const amp = 0.35 + 0.6 * c.k * c.level;
        for (let j = rows; j >= 0; j--) {
          const z = 0.35 + (j + 1 - frac) * 0.3;
          const world = j + Math.floor(off);
          alpha(Math.max(0, Math.min(1, 1.1 - z / 5.2)));
          ctx.strokeStyle = tone(Math.floor(world / 2) + c.seed);
          ctx.lineWidth = Math.max(1, 2.4 / z);
          ctx.beginPath();
          for (let i = 0; i <= cols; i++) {
            const x = (i / cols - 0.5) * 7;
            const hill = (0.5 + 0.5 * Math.sin(x * 1.3 * c.dir + world * 0.9 + c.seed) * Math.cos(world * 0.45 + x * 0.6)) * Math.min(1, Math.abs(x) / 1.6) * amp;
            const sx = w / 2 + (x / z) * w * 0.3;
            const sy = h * 0.34 + ((0.55 - hill) / z) * h * 0.8;
            if (i === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }
          ctx.stroke();
        }
      },
      // Wire cubes inside each other, tumbling.
      cubes(c) {
        const count = c.n / 2;
        const S = Math.min(w, h) * 0.3;
        for (let q = 0; q < count; q++) {
          const size = ((q + 1) / count) * (0.75 + 0.25 * c.k * c.level);
          const pts = [];
          for (let v = 0; v < 8; v++) pts.push(spin(v & 1 ? size : -size, v & 2 ? size : -size, v & 4 ? size : -size, c.t * (0.35 + q * 0.06) * c.dir + q * 0.5 + c.phrase * 0.3, c.t * 0.23 + q * 0.3));
          ctx.strokeStyle = tone(q + c.seed);
          ctx.lineWidth = 1.5 + 2 * c.k;
          alpha(0.9);
          ctx.beginPath();
          for (let a = 0; a < 8; a++) {
            for (const bit of [1, 2, 4]) {
              if (a & bit) continue;
              const p = flat(pts[a], S);
              const r = flat(pts[a | bit], S);
              ctx.moveTo(p[0], p[1]);
              ctx.lineTo(r[0], r[1]);
            }
          }
          ctx.stroke();
        }
      },
      // A globe of wire rings that breathes with the kick.
      globe(c) {
        const S = Math.min(w, h) * 0.36;
        const rings = c.n + 1;
        ctx.lineWidth = 1.5 + 1.5 * c.k;
        for (let j = 1; j < rings; j++) {
          const lat = (j / rings - 0.5) * Math.PI;
          const swell = 1 + 0.16 * Math.sin(lat * 3 + c.t * 2 * c.dir) * (0.3 + c.k * c.level);
          ctx.strokeStyle = tone(j + c.seed);
          alpha(0.85);
          ctx.beginPath();
          for (let i = 0; i <= 36; i++) {
            const lon = (i / 36) * Math.PI * 2;
            const p = flat(spin(Math.cos(lat) * Math.cos(lon) * swell, Math.sin(lat) * swell, Math.cos(lat) * Math.sin(lon) * swell, c.t * 0.4 * c.dir, 0.5 + 0.3 * Math.sin(c.t * 0.2 + c.phrase)), S);
            if (i === 0) ctx.moveTo(p[0], p[1]);
            else ctx.lineTo(p[0], p[1]);
          }
          ctx.stroke();
        }
      },
      // Stars streaming past, faster and longer on the kick.
      warp(c) {
        const count = 40 + c.n * 10;
        const R = Math.hypot(w, h) * 0.5;
        const turn = c.t * 0.05 * c.dir;
        for (let i = 0; i < count; i++) {
          const a = i * 2.399963 + turn; // golden angle: an even scatter with no random numbers
          const lane = 0.15 + ((i * 0.618034) % 1) * 0.85;
          const z = 1 - ((((i * 0.754877) % 1) + c.t * 0.16 * (0.5 + c.level)) % 1);
          const z2 = Math.min(1, z + 0.03 + 0.08 * c.k * c.level);
          const r1 = (R * lane * 0.22) / z;
          const r2 = (R * lane * 0.22) / z2;
          alpha(Math.min(1, 1.15 - z));
          ctx.strokeStyle = tone(i + c.seed);
          ctx.lineWidth = Math.min(4, 0.6 / z);
          ctx.beginPath();
          ctx.moveTo(w / 2 + Math.cos(a) * r2, h / 2 + Math.sin(a) * r2);
          ctx.lineTo(w / 2 + Math.cos(a) * r1, h / 2 + Math.sin(a) * r1);
          ctx.stroke();
        }
      },
      // His photos in a frame with as many sides as the symmetry. The next one opens from the
      // middle like an iris; behind them, a soft wash of each photo's own colours fades across.
      photos(c) {
        if (!shots.length) return patterns.kaleido(c);
        const blend = ctx.globalCompositeOperation;
        const g = gain;
        const pos = c.beats / 8; // a photo every four bars
        const frac = pos - Math.floor(pos);
        const u = Math.max(0, (frac - 0.4) / 0.6); // the change takes more than two bars
        const m = u * u * u * (u * (u * 6 - 15) + 10);
        const melt = Math.sin(m * Math.PI);
        const list = pool();
        const first = prefs.pics === 'gallery' ? c.seed * 3 : 0; // with artwork in the mix, the playing track's cover opens
        const a = shot(list, Math.floor(pos) + first);
        const b = shot(list, Math.floor(pos) + 1 + first);
        const cx = w / 2;
        const cy = h / 2;
        const R = Math.min(w, h) * 0.47 * (1 + 0.025 * c.k * c.level);
        // With the symmetry on Auto, the frame grows its new sides over a bar, not in one jump.
        const step = (c.beats % 16) / 4;
        const from = prefs.sym === 'auto' ? SYMS[(Math.floor(step) + 3) % 4] : c.n;
        const v = Math.min(1, (step - Math.floor(step)) * 2);
        const q = v * v * (3 - 2 * v);
        const edge = (ang, n) => Math.cos(Math.PI / n) / Math.cos((((ang % ((Math.PI * 2) / n)) + (Math.PI * 2) / n) % ((Math.PI * 2) / n)) - Math.PI / n);
        const turn = c.t * 0.07 * c.dir + Math.PI / from + (Math.PI / c.n - Math.PI / from) * q;
        const frame = (r, rot) => {
          ctx.beginPath();
          for (let i = 0; i < 96; i++) {
            const ang = (i / 96) * Math.PI * 2;
            const rr = r * (edge(ang, from) * (1 - q) + edge(ang, c.n) * q);
            if (i === 0) ctx.moveTo(cx + Math.cos(ang + rot) * rr, cy + Math.sin(ang + rot) * rr);
            else ctx.lineTo(cx + Math.cos(ang + rot) * rr, cy + Math.sin(ang + rot) * rr);
          }
          ctx.closePath();
        };
        // backdrop: each photo's colours, blurred, cross-fading; then a veil of the theme's own
        ctx.globalCompositeOperation = 'source-over';
        if (a) {
          ctx.globalAlpha = g;
          ctx.drawImage(a.soft, 0, 0, w, h);
        }
        if (b && m > 0) {
          ctx.globalAlpha = m * g;
          ctx.drawImage(b.soft, 0, 0, w, h);
        }
        ctx.globalAlpha = 0.4 * g;
        ctx.fillStyle = colors.bg;
        ctx.fillRect(0, 0, w, h);
        // the photo in its frame, and the next one opening inside it
        const side = R * 2.02;
        for (const [img, open] of [
          [a, 1],
          [b, m],
        ]) {
          if (!img || open <= 0) continue;
          ctx.save();
          frame(R * open, turn + (1 - open) * (Math.PI / c.n) * c.dir);
          ctx.clip();
          ctx.globalAlpha = Math.min(1, open * 1.6) * g;
          ctx.drawImage(img, cx - side / 2, cy - side / 2, side, side);
          ctx.restore();
        }
        // rings of the same shape around it, breathing with the kick and widening as it changes
        ctx.globalCompositeOperation = blend;
        for (let j = 0; j < 4; j++) {
          const r = R * (1.05 + j * 0.13 + 0.03 * c.k * c.level + 0.1 * melt * (j + 1));
          alpha((0.7 - j * 0.15) * (0.6 + 0.4 * c.k));
          ctx.strokeStyle = tone(j + c.seed + Math.floor(pos));
          ctx.lineWidth = 1.5 + 2.5 * c.k * c.level;
          frame(r, turn + (j % 2 ? -1 : 1) * melt * 0.35 * (j + 1) * 0.5);
          ctx.stroke();
        }
        if (melt > 0.01) {
          alpha(melt);
          ctx.strokeStyle = tone(0);
          ctx.lineWidth = 2;
          frame(R * m, turn + (1 - m) * (Math.PI / c.n) * c.dir);
          ctx.stroke();
        }
        gain = g * 0.3 * melt; // a line pattern passes through only while the photos change
        if (gain > 0.01) patterns[OVER[(Math.floor(pos) + c.seed) % OVER.length]](c);
        gain = g;
      },
    };
    // The photos for that pattern: the ones in the gallery, fetched when the pattern first runs.
    const OVER = ['tunnel', 'kaleido', 'sunburst', 'spiral'];
    const shots = [...document.querySelectorAll('#photos img')].map((el) => ({ src: el.getAttribute('src'), img: null }));
    const covers = tracks.map((t) => ({ src: `img/${t.image}-400.webp`, img: null }));
    // What the pattern shows: the gallery, the tracks' artwork starting with the one playing, or
    // that track's cover and then the gallery.
    function pool() {
      if (prefs.pics === 'gallery') return shots;
      const now = Math.max(0, state.index);
      if (prefs.pics === 'art') return covers.map((_, i) => covers[(now + i) % covers.length]);
      return [covers[now], ...shots];
    }
    function shot(list, i) {
      const s = list[((i % list.length) + list.length) % list.length];
      if (!s.img) {
        s.img = new Image();
        s.img.decoding = 'async';
        s.img.addEventListener('load', () => {
          // a 16 pixel copy, stretched over the stage, is the blur: it works in every browser
          const soft = document.createElement('canvas');
          soft.width = soft.height = 16;
          soft.getContext('2d').drawImage(s.img, 0, 0, 16, 16);
          s.img.soft = soft;
          kick();
        });
        s.img.src = s.src;
      }
      return s.img.soft ? s.img : null;
    }
    // Turn a point about the vertical axis, then tip it; flat() puts it on the screen.
    function spin(x, y, z, yaw, pitch) {
      const x1 = x * Math.cos(yaw) + z * Math.sin(yaw);
      const z1 = z * Math.cos(yaw) - x * Math.sin(yaw);
      return [x1, y * Math.cos(pitch) - z1 * Math.sin(pitch), y * Math.sin(pitch) + z1 * Math.cos(pitch)];
    }
    function flat(p, scale) {
      const d = 3.2 / (3.2 + p[2]);
      return [w / 2 + p[0] * scale * d, h / 2 + p[1] * scale * d];
    }

    // Auto: with nothing to listen to, the show reads the track's clock. A new pattern every
    // eight bars, in an order of the track's own, cross-faded over the last bar, and a symmetry
    // that climbs through each one. "Auto 3D" does the same with the 3D patterns only.
    // Auto opens every track with the photos, when there are any.
    const ORDER = [...(shots.length ? ['photos'] : []), ...Object.keys(patterns).filter((name) => name !== 'photos')];
    const ORDER3D = ['terrain', 'globe', 'cubes', 'warp'];
    const SYMS = [4, 6, 8, 12];
    const nowLabel = $('synth-now');
    let shown = '';
    function pick(beats, seed) {
      const auto = prefs.synth === 'auto' || prefs.synth === 'auto3d';
      const at = (section) => (prefs.synth === 'auto3d' ? ORDER3D[(section + seed) % 4] : ORDER[(section * (seed % 2 ? 3 : 7)) % ORDER.length]);
      const section = Math.floor(beats / 16);
      const name = auto ? at(section) : prefs.synth;
      const u = Math.max(0, (beats % 16) - 14) / 2; // the last bar of the eight
      const n = prefs.sym === 'auto' ? SYMS[Math.floor((beats % 16) / 4)] : Number(prefs.sym);
      const title = `${name[0].toUpperCase() + name.slice(1)} × ${n}`;
      const text = auto ? `${prefs.synth === 'auto3d' ? 'Auto 3D' : 'Auto'}: ${title}` : prefs.sym === 'auto' ? title : '';
      if (nowLabel && text !== shown) nowLabel.textContent = shown = text;
      return { name, n, next: auto ? at(section + 1) : name, mix: auto ? u * u * (3 - 2 * u) : 0 };
    }

    function frame(now) {
      raf = 0;
      if (lastFrame && now - lastFrame < 30 && !reduceMotion.matches) {
        schedule(); // about 30 frames a second
        return;
      }
      const fresh = !lastFrame;
      lastFrame = now;
      const { t, kick, beats } = clock(now);
      const level = Math.min(1.4, (state.playing ? ENERGY[prefs.energy] : 0.4) + state.burst * 0.6);
      const seed = Math.max(0, state.index) + 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = prefs.trails === 'on' && !fresh && !reduceMotion.matches ? 0.2 : 1;
      ctx.fillStyle = colors.bg;
      ctx.fillRect(0, 0, w, h);
      // Light adds up on a dark stage; on a light one, ink does.
      ctx.globalCompositeOperation = dark ? 'lighter' : 'multiply';
      const { name, n, next, mix } = pick(beats, seed);
      const c = { t: reduceMotion.matches ? 2.4 : t, k: state.playing ? kick : kick * 0.3, level, n, seed, dir: seed % 2 ? 1 : -1, phrase: Math.floor(beats / 8), beats };
      gain = 1 - mix;
      patterns[name](c);
      if (mix > 0 && next !== name) {
        gain = mix;
        patterns[next](c);
      }
      gain = 1;
      ctx.globalAlpha = 1;
      if (!reduceMotion.matches) schedule();
    }
    function schedule() {
      if (!raf && visible && !document.hidden) raf = requestAnimationFrame(frame);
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

    // Show mode: the stage fills the screen (real full screen where the browser has it, a fixed
    // layer where it does not, such as an iPhone) with the player's controls along the bottom.
    const stage = $('stage');
    const full = $('synth-full');
    const hud = $('stage-hud');
    let show = false;
    let wasFull = false;
    let idle = 0;
    let wake = null;
    let scrollBack = 0;
    // The stage leaves the page's flow while it fills the screen, so the page is put back where it was.
    const settle = () => {
      window.scrollTo({ top: scrollBack, behavior: 'instant' });
      full.focus({ preventScroll: true });
    };
    function stir() {
      stage.classList.remove('hud-idle');
      clearTimeout(idle);
      if (show) idle = setTimeout(() => stage.classList.add('hud-idle'), 3500);
    }
    function setShow(on) {
      if (on === show) return;
      if (on) scrollBack = window.scrollY;
      show = on;
      root.classList.toggle('is-show', on);
      hud.hidden = !on;
      if (on) {
        wasFull = false;
        try {
          Promise.resolve(stage.requestFullscreen?.()).catch(() => {});
          navigator.wakeLock
            ?.request('screen')
            .then((lock) => {
              if (show) wake = lock;
              else lock.release();
            })
            .catch(() => {});
        } catch {
          /* no full screen or wake lock here: the fixed layer still fills the window */
        }
        $('hud-toggle').focus({ preventScroll: true });
      } else {
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        wake?.release().catch(() => {});
        wake = null;
        settle();
      }
      stir();
      resize();
      kick();
    }
    full.addEventListener('click', () => setShow(true));
    $('hud-exit').addEventListener('click', () => setShow(false));
    $('hud-toggle').addEventListener('click', () => (state.index < 0 ? play(0) : widget?.toggle()));
    $('hud-next').addEventListener('click', () => play((state.index + 1) % tracks.length));
    $('hud-prev').addEventListener('click', () => play((Math.max(state.index, 0) - 1 + tracks.length) % tracks.length));
    stage.addEventListener('dblclick', (e) => e.target === canvas && setShow(false));
    for (const type of ['pointermove', 'pointerdown', 'keydown', 'focusin']) stage.addEventListener(type, stir);
    document.addEventListener('keydown', (e) => e.key === 'Escape' && setShow(false));
    document.addEventListener('fullscreenchange', () => {
      if (document.fullscreenElement === stage) wasFull = true;
      else if (show && wasFull) setShow(false); // left full screen with the browser's own key
      else if (!show && wasFull) {
        wasFull = false;
        settle(); // leaving full screen drops the focus and the scroll position: put them back
      }
    });
    // Without real full screen the page is still behind the layer: leaving it by keyboard ends the show.
    document.addEventListener('focusin', (e) => show && !stage.contains(e.target) && setShow(false));
    return { kick };
  })();

  // ---------- photo viewer: a gallery tile opens its large copy; arrows, swipe or the buttons move on ----------
  const viewer = $('viewer');
  if (viewer?.showModal) {
    const links = [...document.querySelectorAll('.photo-open')];
    const big = $('viewer-img');
    let at = 0;
    const showPhoto = (i) => {
      at = (i + links.length) % links.length;
      const link = links[at];
      big.removeAttribute('src'); // never the last photo under the new caption
      big.width = Number(link.dataset.w);
      big.height = Number(link.dataset.h);
      big.alt = link.querySelector('img').alt;
      big.src = link.getAttribute('href');
      $('viewer-cap').textContent = link.dataset.caption;
      $('viewer-count').textContent = `${at + 1} / ${links.length}`;
      new Image().src = links[(at + 1) % links.length].getAttribute('href'); // the next one, ready
    };
    links.forEach((link, i) =>
      link.addEventListener('click', (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; // a new tab was asked for
        e.preventDefault();
        showPhoto(i);
        viewer.showModal();
      }),
    );
    $('viewer-prev').addEventListener('click', () => showPhoto(at - 1));
    $('viewer-next').addEventListener('click', () => showPhoto(at + 1));
    $('viewer-close').addEventListener('click', () => viewer.close());
    viewer.addEventListener('click', (e) => e.target === viewer && viewer.close()); // the dim area around it
    viewer.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') showPhoto(at - 1);
      if (e.key === 'ArrowRight') showPhoto(at + 1);
    });
    let downX = null;
    big.addEventListener('pointerdown', (e) => (downX = e.clientX));
    big.addEventListener('pointerup', (e) => {
      if (downX !== null && Math.abs(e.clientX - downX) > 40) showPhoto(at + (e.clientX < downX ? 1 : -1));
      downX = null;
    });
    big.addEventListener('dragstart', (e) => e.preventDefault());
  }

  // A play/pause button beside the light show: starts the latest track if nothing is on yet.
  $('synth-toggle')?.addEventListener('click', () => (state.index < 0 ? play(0) : widget?.toggle()));

  kickAll();
})();
