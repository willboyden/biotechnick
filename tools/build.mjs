#!/usr/bin/env node
// Build the site: read site.config.json, write dist/ (one HTML page, one stylesheet, the scripts,
// the pictures). No dependencies. Run: node tools/build.mjs
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Throw with a readable message when the config is missing something the page needs. */
export function validate(cfg) {
  const need = (ok, msg) => {
    if (!ok) throw new Error(`site.config.json: ${msg}`);
  };
  need(cfg.site?.url?.startsWith('https://') && cfg.site.url.endsWith('/'), 'site.url must be https and end with /');
  need(cfg.site?.title && cfg.site?.description, 'site.title and site.description are required');
  need(cfg.artist?.name && cfg.artist?.soundcloud?.startsWith('https://soundcloud.com/'), 'artist.name and artist.soundcloud (a soundcloud.com URL) are required');
  need(Array.isArray(cfg.tracks) && cfg.tracks.length > 0, 'tracks must list at least one track');
  const seen = new Set();
  for (const t of cfg.tracks) {
    need(/^[a-z0-9-]+$/.test(t.slug ?? ''), `track slug "${t.slug}" must be the last part of its SoundCloud URL`);
    need(!seen.has(t.slug), `track slug "${t.slug}" is listed twice`);
    seen.add(t.slug);
    need(t.title && t.genre && Number.isInteger(t.year), `track "${t.slug}" needs title, genre and year`);
    need(t.download === undefined || t.download === 'soundcloud' || /^https:\/\//.test(t.download) || /^[a-z0-9][a-z0-9./-]*$/i.test(t.download), `track "${t.slug}": download must be "soundcloud", an https link, or a file path in public/`);
    need(/^[a-z0-9-]+$/.test(t.image ?? ''), `track "${t.slug}" needs image (a file name in public/img without -400.webp)`);
  }
  for (const ph of cfg.photos ?? []) {
    need(/^[a-z0-9-]+$/.test(ph.image ?? '') && ph.alt, 'every photo needs image (a file name in public/img without -400.webp) and alt (what the photo shows)');
  }
  for (const ph of cfg.photos ?? []) {
    need(ph.full === undefined || (Array.isArray(ph.full) && ph.full.length === 2 && ph.full.every((n) => Number.isInteger(n) && n > 0)), `photo "${ph.image}": full must be [width, height] of public/img/${ph.image}-1200.webp`);
  }
  need(Array.isArray(cfg.boost?.messages) && cfg.boost.messages.length >= 2, 'boost.messages needs at least two messages');
  return cfg;
}

const icon = {
  play: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M7 4v16l14-8z"/></svg>',
  pause: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>',
  prev: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M5 4h3v16H5zM21 4v16L9 12z"/></svg>',
  next: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M16 4h3v16h-3zM3 4v16l12-8z"/></svg>',
  down: '<svg class="ico ico-s" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" stroke-width="2.5" d="M12 3v13M6 11l6 6 6-6M4 21h16"/></svg>',
  close: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" stroke-width="2.5" d="M6 6l12 12M18 6L6 18"/></svg>',
  left: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" stroke-width="2.5" d="M15 5l-7 7 7 7"/></svg>',
  right: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" stroke-width="2.5" d="M9 5l7 7-7 7"/></svg>',
  out: '<svg class="ico ico-s" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" stroke-width="2.5" d="M8 5h11v11M19 5 5 19"/></svg>',
};

function picture(name, alt, size, eager) {
  // The hero picture has a middle size, so a phone does not fetch the largest one.
  const mid = eager ? `img/${esc(name)}-300.webp 300w, ` : '';
  const load = eager ? 'fetchpriority="high"' : 'loading="lazy" decoding="async"';
  return `<img src="img/${esc(name)}-400.webp" srcset="img/${esc(name)}-200.webp 200w, ${mid}img/${esc(name)}-400.webp 400w" sizes="${size}" width="400" height="400" alt="${esc(alt)}" ${load} />`;
}

function trackCard(t, artist, i) {
  const url = `${artist.soundcloud}/${t.slug}`;
  const badge = t.badge ? `<span class="badge">${esc(t.badge)}</span>` : '';
  // download: "soundcloud" (he switched downloads on there), an https link he posted, or a file
  // in public/ (for example "audio/doomed.mp3") once he hands one over. Absent: stream only.
  let download = '<span class="dl-none">Stream only</span>';
  if (t.download === 'soundcloud') download = `<a class="dl" href="${esc(url)}" rel="noopener" aria-label="Download ${esc(t.title)} on SoundCloud">${icon.down}Download</a>`;
  else if (/^https:\/\//.test(t.download ?? '')) download = `<a class="dl" href="${esc(t.download)}" rel="noopener" aria-label="Download ${esc(t.title)}, the artist's own link">${icon.down}Download</a>`;
  else if (t.download) download = `<a class="dl" href="${esc(t.download)}" download aria-label="Download ${esc(t.title)}">${icon.down}Download</a>`;
  const quote = t.quote ? `<p class="quote">&ldquo;${esc(t.quote)}&rdquo;</p>` : '';
  return `
        <li class="track" data-track="${i}">
          <button class="art js-play" type="button" data-index="${i}" data-url="${esc(url)}" data-title="${esc(t.title)}" data-image="${esc(t.image)}" data-bpm="${Number(t.bpm) || 150}" aria-label="Play ${esc(t.title)}">
            ${picture(t.image, '', '(min-width: 1000px) 260px, (min-width: 640px) 31vw, 46vw', false)}
            <span class="art-play"><span class="when-paused">${icon.play}</span><span class="when-playing">${icon.pause}</span></span>
            ${badge}
          </button>
          <div class="track-body">
            <h3>${esc(t.title)}</h3>
            <p class="meta">${esc(t.genre)} &middot; ${t.year}${t.length ? ` &middot; ${esc(t.length)}` : ''}</p>
            ${quote}
            <p class="track-links">${download}<a class="sc-link" href="${esc(url)}" rel="noopener" aria-label="${esc(t.title)} on SoundCloud">SoundCloud ${icon.out}</a></p>
          </div>
        </li>`;
}

export function render(cfg, themeColor) {
  const { site, artist, tracks, boost, sections } = cfg;
  const photos = sections.photos === false ? [] : (cfg.photos ?? []);
  const first = tracks[0];
  const stats = (artist.stats ?? [])
    .map((s) => `<div class="stat"><dt>${esc(s.label)}</dt><dd>${esc(s.value)}</dd></div>`)
    .join('');
  const genres = [...new Set(tracks.map((t) => t.genre))];
  const ticker = `<span>${[...genres, 'Laboratory of Bass', ...tracks.map((t) => t.title)].map(esc).join('</span><span>')}</span>`;
  const radio = (group, value, label, checked) =>
    `<label class="chip"><input type="radio" name="${group}" value="${value}"${checked ? ' checked' : ''} /><span>${label}</span></label>`;

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' https://w.soundcloud.com; frame-src https://w.soundcloud.com; img-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'" />
    <title>${esc(site.title)}</title>
    <meta name="description" content="${esc(site.description)}" />
    <link rel="canonical" href="${esc(site.url)}" />
    <meta property="og:type" content="website" />
    <meta property="og:title" content="${esc(site.title)}" />
    <meta property="og:description" content="${esc(site.description)}" />
    <meta property="og:url" content="${esc(site.url)}" />
    <meta property="og:image" content="${esc(site.url)}img/og.jpg" />
    <meta name="twitter:card" content="summary" />
    <meta name="theme-color" media="(prefers-color-scheme: light)" content="${themeColor.light}" />
    <meta name="theme-color" media="(prefers-color-scheme: dark)" content="${themeColor.dark}" />
    <link rel="icon" href="favicon.svg" type="image/svg+xml" />
    <link rel="preload" href="fonts/unbounded-latin-800.woff2" as="font" type="font/woff2" crossorigin />
    ${site.firstVisitTheme ? '<script src="assets/first-visit.js"></script>' : ''}
    <script src="theme/theme-init.js"></script>
    <link rel="stylesheet" href="theme/themes.css" />
    <link rel="stylesheet" href="assets/site.css" />
    <script src="theme/theme-picker.js" defer></script>
    <script src="assets/app.js" defer></script>
  </head>
  <body>
    <a class="skip" href="#main">Skip to the music</a>
    <header class="bar">
      <a class="wordmark" href="#top" aria-label="${esc(artist.name)}, back to top"><span class="eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>${esc(artist.name)}</a>
      <nav class="nav" aria-label="Sections">
        ${sections.tracks ? '<a href="#tracks">Tracks</a>' : ''}
        ${sections.boost ? '<a href="#boost">Boost</a>' : ''}
        ${sections.tune ? '<a href="#tune">Tune</a>' : ''}
        ${sections.lights ? '<a href="#lights">Lights</a>' : ''}
        ${photos.length ? '<a href="#photos">Photos</a>' : ''}
      </nav>
      <theme-picker></theme-picker>
    </header>

    <main id="main">
      <section class="hero" id="top">
        <canvas id="viz" width="800" height="600" aria-hidden="true"></canvas>
        <div class="hero-scrim" aria-hidden="true"></div>
        <div class="hero-in">
          <div class="hero-face">${picture(artist.avatar, `${artist.name}, laughing in lab goggles`, '(min-width: 800px) 260px, 168px', true)}</div>
          <p class="kicker">Laboratory of Bass &middot; open all night</p>
          <h1>${esc(artist.name)}</h1>
          <p class="tagline"><mark>${esc(artist.tagline)}</mark></p>
          <div class="cta">
            <button class="btn primary big js-play" type="button" data-index="0" aria-label="Play the latest: ${esc(first.title)}">${icon.play}<span>Play the latest</span></button>
            <a class="btn big" href="${esc(artist.soundcloud)}" rel="noopener">${icon.out}<span>Follow on SoundCloud</span></a>
          </div>
          <p class="scope-label" id="scope-label">Signal: standing by</p>
        </div>
      </section>

      <div class="ticker" aria-hidden="true"><div class="ticker-in">${ticker}${ticker}</div></div>

      <dl class="stats">${stats}</dl>

      <section class="player" id="player" aria-labelledby="player-h" hidden>
        <h2 id="player-h">Now playing</h2>
        <div class="player-frame" id="player-frame"></div>
        <p class="fine">Streamed by SoundCloud's own player, so every play counts for ${esc(artist.name)}.</p>
      </section>
${
  sections.tracks
    ? `
      <section id="tracks" aria-labelledby="tracks-h">
        <h2 id="tracks-h"><span class="h-no">01</span> Specimens</h2>
        <p class="lede">Everything here comes from <a href="${esc(artist.soundcloud)}" rel="noopener">${esc(artist.name)} on SoundCloud</a>. Press play to stream, or download where he has switched it on: his own links open directly, and on SoundCloud it is under <strong>More &rarr; Download file</strong>.</p>
        <ol class="tracks">${tracks.map((t, i) => trackCard(t, artist, i)).join('')}
        </ol>
      </section>`
    : ''
}
${
  sections.boost
    ? `
      <section id="boost" class="boost" aria-labelledby="boost-h">
        <h2 id="boost-h"><span class="h-no">02</span> ${esc(boost.heading)}</h2>
        <p class="lede">${esc(boost.intro)}</p>
        <button class="btn primary huge" id="drop" type="button" data-messages="${esc(JSON.stringify(boost.messages))}">${esc(boost.button)}</button>
        <p class="drop-out" id="drop-out" role="status" aria-live="polite">${esc(boost.messages[0])}</p>
        <p class="note">${esc(boost.note)}${site.madeBy ? ` <span class="sig">&mdash; ${esc(site.madeBy)}</span>` : ''}</p>
      </section>`
    : ''
}
${
  sections.tune
    ? `
      <section id="tune" aria-labelledby="tune-h">
        <h2 id="tune-h"><span class="h-no">03</span> Tune the room</h2>
        <p class="lede">Your settings stay on this device.</p>
        <div class="tune">
          <fieldset>
            <legend>Visualizer</legend>
            <div class="chips">${radio('viz', 'bars', 'Bars', true)}${radio('viz', 'scope', 'Scope', false)}${radio('viz', 'bubbles', 'Reagent', false)}${radio('viz', 'off', 'Off', false)}</div>
          </fieldset>
          <fieldset>
            <legend>Energy</legend>
            <div class="chips">${radio('energy', 'chill', 'Chill', false)}${radio('energy', 'club', 'Club', true)}${radio('energy', 'rave', 'Rave', false)}</div>
          </fieldset>
          <fieldset>
            <legend>Track cards</legend>
            <div class="chips">${radio('cards', 'grid', 'Grid', true)}${radio('cards', 'poster', 'Poster', false)}</div>
          </fieldset>
          <div class="tune-themes">
            <h3>Lighting rig</h3>
            <theme-picker inline></theme-picker>
          </div>
        </div>
      </section>`
    : ''
}
${
  sections.lights
    ? `
      <section id="lights" aria-labelledby="lights-h">
        <h2 id="lights-h"><span class="h-no">04</span> Light show</h2>
        <p class="lede">A visual synth wired to the player. It takes its colours from your lighting rig and its pulse from the track's tempo. On Auto it fades to a new pattern every eight bars, in a different order for every track, and builds the symmetry up through each one. Auto 3D does the same with the 3D patterns only.${photos.length ? ' Photos frames the pictures below and opens each one out of the last, four bars apiece.' : ''} Press play and watch.</p>
        <div class="stage" id="stage">
          <canvas id="synth" width="960" height="540" role="img" aria-label="An abstract light show that moves in time with the music"></canvas>
          <div class="stage-hud" id="stage-hud" hidden>
            <p class="dock-title"><span class="dock-kicker">Now playing</span><strong id="hud-title">${esc(first.title)}</strong></p>
            <div class="hud-keys">
              <button class="icon-btn" id="hud-prev" type="button" aria-label="Previous track">${icon.prev}</button>
              <button class="icon-btn main" id="hud-toggle" type="button" aria-label="Play"><span class="when-paused">${icon.play}</span><span class="when-playing">${icon.pause}</span></button>
              <button class="icon-btn" id="hud-next" type="button" aria-label="Next track">${icon.next}</button>
              <button class="icon-btn" id="hud-exit" type="button" aria-label="Leave show mode">${icon.close}</button>
            </div>
          </div>
        </div>
        <div class="stage-actions">
          <button class="btn primary" id="synth-toggle" type="button"><span class="when-paused">${icon.play}</span><span class="when-playing">${icon.pause}</span><span>Play / pause</span></button>
          <button class="btn" id="synth-full" type="button">Show mode</button>
          <span class="stage-now" id="synth-now" aria-hidden="true"></span>
        </div>
        <div class="tune">
          <fieldset>
            <legend>Pattern</legend>
            <div class="chips">${radio('synth', 'auto', 'Auto', !photos.length)}${radio('synth', 'lasers', 'Lasers', false)}${radio('synth', 'tunnel', 'Tunnel', false)}${radio('synth', 'kaleido', 'Kaleido', false)}${radio('synth', 'liquid', 'Liquid', false)}${radio('synth', 'sunburst', 'Sunburst', false)}${radio('synth', 'spiral', 'Spiral', false)}${photos.length ? radio('synth', 'photos', 'Photos', true) : ''}</div>
            <div class="chips chips-more" role="group" aria-label="3D patterns"><span class="chips-tag" aria-hidden="true">3D</span>${radio('synth', 'auto3d', 'Auto 3D', false)}${radio('synth', 'terrain', 'Terrain', false)}${radio('synth', 'cubes', 'Cubes', false)}${radio('synth', 'globe', 'Globe', false)}${radio('synth', 'warp', 'Warp', false)}</div>
          </fieldset>
          <fieldset>
            <legend>Symmetry</legend>
            <div class="chips">${radio('sym', 'auto', 'Auto', true)}${radio('sym', '4', '4', false)}${radio('sym', '6', '6', false)}${radio('sym', '8', '8', false)}${radio('sym', '12', '12', false)}</div>
          </fieldset>
          <fieldset>
            <legend>Trails</legend>
            <div class="chips">${radio('trails', 'on', 'On', true)}${radio('trails', 'off', 'Off', false)}</div>
          </fieldset>${
            photos.length
              ? `
          <fieldset>
            <legend>Photos pattern shows</legend>
            <div class="chips">${radio('pics', 'gallery', 'Photos', true)}${radio('pics', 'art', 'Track artwork', false)}${radio('pics', 'both', 'Both', false)}</div>
          </fieldset>`
              : ''
          }
        </div>
        <p class="fine">Energy (above) drives this too. With reduced motion switched on in your device, it holds still.</p>
      </section>`
    : ''
}
${
  photos.length
    ? `
      <section id="photos" aria-labelledby="photos-h">
        <h2 id="photos-h"><span class="h-no">05</span> Field photos</h2>
        <p class="lede">The scientist outside the lab.</p>
        <ul class="photos">
          ${photos
            .map((ph) => {
              const pic = picture(ph.image, ph.alt, '(min-width: 1000px) 16rem, (min-width: 640px) 30vw, 46vw', false);
              // With a large copy on file the tile is a link to it; the page opens it in a viewer.
              const tile = ph.full ? `<a class="photo-open" href="img/${esc(ph.image)}-1200.webp" data-w="${Number(ph.full[0])}" data-h="${Number(ph.full[1])}" data-caption="${esc(ph.caption ?? '')}">${pic}</a>` : pic;
              return `<li><figure>${tile}${ph.caption ? `<figcaption>${esc(ph.caption)}</figcaption>` : ''}</figure></li>`;
            })
            .join('\n          ')}
        </ul>
        <p class="fine">Photos and artwork from BIOTECHNICK's own pages. They belong to him and to the people who made them.</p>
      </section>`
    : ''
}
    </main>

${
  photos.some((ph) => ph.full)
    ? `    <dialog class="viewer" id="viewer" aria-label="Photo viewer">
      <figure>
        <img id="viewer-img" alt="" />
        <figcaption><span id="viewer-cap"></span><span id="viewer-count" aria-live="polite"></span></figcaption>
      </figure>
      <div class="viewer-bar">
        <button class="icon-btn" id="viewer-prev" type="button" aria-label="Previous photo">${icon.left}</button>
        <button class="icon-btn" id="viewer-next" type="button" aria-label="Next photo">${icon.right}</button>
        <button class="icon-btn main" id="viewer-close" type="button" aria-label="Close the photo viewer">${icon.close}</button>
      </div>
    </dialog>
`
    : ''
}
    <div class="dock" id="dock" hidden>
      <progress id="dock-progress" max="1000" value="0" aria-label="Track progress"></progress>
      <div class="dock-row">
        <button class="icon-btn" id="dock-prev" type="button" aria-label="Previous track">${icon.prev}</button>
        <button class="icon-btn main" id="dock-toggle" type="button" aria-label="Pause"><span class="when-paused">${icon.play}</span><span class="when-playing">${icon.pause}</span></button>
        <button class="icon-btn" id="dock-next" type="button" aria-label="Next track">${icon.next}</button>
        <img class="dock-art" id="dock-art" src="img/${esc(first.image)}-200.webp" width="48" height="48" alt="" loading="lazy" />
        <p class="dock-title"><span class="dock-kicker">Now playing</span><strong id="dock-title">${esc(first.title)}</strong></p>
      </div>
    </div>

    <footer class="foot">
      <p>An unofficial, fan-made page${site.madeBy ? ` by ${esc(site.madeBy)}` : ''}. All music and artwork belong to ${esc(artist.name)} and play from <a href="${esc(artist.soundcloud)}" rel="noopener">his SoundCloud</a>.</p>
      <p>No trackers and no cookies here. SoundCloud's player loads only after you press play.</p>
    </footer>
  </body>
</html>
`;
}

async function main() {
  const cfg = validate(JSON.parse(await readFile(join(root, 'site.config.json'), 'utf8')));
  const themes = JSON.parse(await readFile(join(root, 'themes.json'), 'utf8'));
  const paper = (id) => themes.themes.find((t) => t.id === id).paper;
  const dist = join(root, 'dist');
  await rm(dist, { recursive: true, force: true });
  await mkdir(join(dist, 'assets'), { recursive: true });
  await cp(join(root, 'public'), dist, { recursive: true });

  // The picker's generated rules and the page's own, as one request (themes.css stays its own file).
  const css = await Promise.all(['public/theme/theme-picker.css', 'src/site.css'].map((f) => readFile(join(root, f), 'utf8')));
  await writeFile(join(dist, 'assets/site.css'), css.join('\n'));
  await cp(join(root, 'src/app.js'), join(dist, 'assets/app.js'));
  // The first-visit theme (site.firstVisitTheme): stored once, before the generated theme-init.js runs.
  const first = cfg.site.firstVisitTheme;
  if (first && !themes.themes.some((t) => t.id === first)) throw new Error(`site.config.json: site.firstVisitTheme "${first}" is not a theme id in themes.json`);
  const firstVisit = first
    ? `(function(){try{var k=${JSON.stringify(themes.storageKey)};if(!localStorage.getItem(k+'.visited')){localStorage.setItem(k+'.visited','1');if(!localStorage.getItem(k))localStorage.setItem(k,${JSON.stringify(JSON.stringify({ theme: first }))});}}catch(e){}})();\n`
    : '';
  if (first) await writeFile(join(dist, 'assets/first-visit.js'), firstVisit);
  await writeFile(
    join(dist, 'index.html'),
    render(cfg, { light: paper(themes.defaults.light), dark: paper(themes.defaults.dark) }),
  );
  await writeFile(join(dist, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${cfg.site.url}sitemap.xml\n`);
  await writeFile(
    join(dist, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${esc(cfg.site.url)}</loc></url></urlset>\n`,
  );
  await writeFile(join(dist, '.nojekyll'), '');
  console.log(`RESULT: BUILT dist/ (${cfg.tracks.length} tracks, ${themes.themes.length} themes)`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(`RESULT: FAILED (${e.message})`);
    process.exit(1);
  });
}
