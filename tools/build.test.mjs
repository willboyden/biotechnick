// Offline checks of the build: the config is valid, every track is on the page, and the page
// keeps the promises its Content-Security-Policy and its footer make.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { render, validate } from './build.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(readFileSync(join(root, 'site.config.json'), 'utf8'));
const themes = JSON.parse(readFileSync(join(root, 'themes.json'), 'utf8'));
const html = render(validate(cfg), { light: '#ffffff', dark: '#000000' });

test('the config is valid and a broken one is refused', () => {
  assert.doesNotThrow(() => validate(structuredClone(cfg)));
  const noTracks = { ...structuredClone(cfg), tracks: [] };
  assert.throws(() => validate(noTracks), /at least one track/);
  const twice = structuredClone(cfg);
  twice.tracks.push(twice.tracks[0]);
  assert.throws(() => validate(twice), /listed twice/);
});

test('every track is on the page with its SoundCloud address and both picture sizes exist', () => {
  for (const t of cfg.tracks) {
    assert.ok(html.includes(`data-url="${cfg.artist.soundcloud}/${t.slug}"`), t.slug);
    for (const w of [200, 400]) assert.ok(existsSync(join(root, `public/img/${t.image}-${w}.webp`)), `${t.image}-${w}.webp`);
  }
  assert.equal(html.match(/<li class="track"/g).length, cfg.tracks.length);
});

test('music comes only from the artist\'s SoundCloud', () => {
  const hosts = new Set([...html.matchAll(/(?:href|src|data-url)="https:\/\/([^/"]+)/g)].map((m) => m[1]));
  // soundcloud.com, this site, and the two hosts of download links he posted himself.
  const allowed = new Set(['soundcloud.com', new URL(cfg.site.url).host, 'mega.nz', 'www.mediafire.com']);
  for (const h of hosts) assert.ok(allowed.has(h), `unexpected host ${h}`);
  assert.equal(/<audio|\.mp3|\.wav"/.test(html), false, 'no audio file is hosted here');
  assert.ok(cfg.artist.soundcloud.startsWith('https://soundcloud.com/'));
});

test('nothing inline: the page works under its own Content-Security-Policy', () => {
  assert.ok(html.includes("script-src 'self' https://w.soundcloud.com"));
  assert.equal(/<script(?![^>]*\bsrc=)/.test(html), false, 'an inline <script>');
  assert.equal(/\sstyle="/.test(html), false, 'a style attribute');
  assert.equal(/\son[a-z]+="/.test(html), false, 'an inline event handler');
  assert.equal(/<iframe/.test(html), false, 'the player must not load before a press of play');
});

test('text from the config is escaped', () => {
  const evil = structuredClone(cfg);
  evil.tracks[0].title = '<img src=x onerror=alert(1)>';
  assert.equal(render(evil, { light: '#fff', dark: '#000' }).includes('<img src=x'), false);
});

test('the first-visit theme and both defaults are real themes', () => {
  const ids = themes.themes.map((t) => t.id);
  for (const id of [cfg.site.firstVisitTheme, themes.defaults.light, themes.defaults.dark]) assert.ok(ids.includes(id), id);
});

test('one h1, and every section the config switches on is there', () => {
  assert.equal(html.match(/<h1/g).length, 1);
  for (const [id, on] of Object.entries(cfg.sections)) assert.equal(html.includes(`<section id="${id}"`), on, id);
});

test('photos: no section without them, one figure each with them, and alt text is required', () => {
  assert.equal(html.includes('id="photos"'), Boolean(cfg.photos?.length));
  const withPhotos = { ...cfg, photos: [{ image: 'avatar', alt: 'BIOTECHNICK in goggles', caption: 'In the lab' }] };
  const out = render(validate(withPhotos), { light: '#fff', dark: '#000' });
  assert.equal(out.match(/<figure>/g).length, 1);
  assert.ok(out.includes('alt="BIOTECHNICK in goggles"') && out.includes('<a href="#photos">'));
  assert.throws(() => validate({ ...cfg, photos: [{ image: 'avatar' }] }), /alt/);
});

test('every photo has its files, and the viewer and show mode are on the page', () => {
  for (const ph of cfg.photos ?? []) {
    for (const size of [200, 400, ...(ph.full ? [1200] : [])]) assert.ok(existsSync(join(root, `public/img/${ph.image}-${size}.webp`)), `${ph.image}-${size}.webp`);
  }
  assert.equal(html.includes('<dialog class="viewer"'), (cfg.photos ?? []).some((ph) => ph.full));
  assert.equal((html.match(/class="photo-open"/g) ?? []).length, (cfg.photos ?? []).filter((ph) => ph.full).length);
  for (const id of ['stage-hud', 'hud-prev', 'hud-toggle', 'hud-next', 'hud-exit', 'synth-full']) assert.ok(html.includes(`id="${id}"`), id);
  assert.throws(() => validate({ ...cfg, photos: [{ image: 'avatar', alt: 'x', full: [1200] }] }), /full/);
});
