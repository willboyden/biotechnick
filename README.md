# BIOTECHNICK: Laboratory of Bass

An unofficial, fan-made listening room for [BIOTECHNICK](https://soundcloud.com/biotechnick_sc),
built by a friend. Live at <https://willboyden.github.io/biotechnick/>.

- **The music is his and stays his.** Tracks stream through SoundCloud's own player (loaded only
  after a press of play, so plays count for him). Download buttons go to the routes he switched
  on himself: his own posted links, or SoundCloud's "Download file". No audio is hosted here.
- **Fourteen themes** (the "lighting rig"), three visualizers, three energy levels and two card
  layouts. A visitor's choices stay on their device.
- **A light show**: a visual synth under "Tune the room" with eleven patterns: six flat ones
  (lasers, tunnel, kaleido, liquid, sunburst, spiral) and four drawn in 3D (terrain, cubes,
  globe, warp), and one made of his photos (the default): each sits in a
  frame with as many sides as the symmetry, and the next opens out of its middle every four bars
  over a soft backdrop of its own colours (a setting swaps the photos for the tracks' artwork, or
  opens each track with its own cover before the photos); plus a symmetry setting and trails. It wears the chosen theme's colours and moves
  to the playing track's tempo. On **Auto** it fades to a new pattern every eight
  bars, in an order of each track's own, and steps the symmetry up through each pattern; **Auto
  3D** does the same with the 3D patterns only. It follows the
  track's clock, not its sound: SoundCloud's player does not let a page read the audio.
- **Field photos**: sixteen of his photos and illustrations, cropped square in the grid; a tap
  opens the larger, uncropped copy in a viewer (arrow keys, swipe, Esc). They are his and their
  photographers'.
- **Show mode**: the light show fills the screen with the track title and previous / play / next
  along the bottom, which fade until the next touch. Real full screen where the browser has it, a
  full-window layer where it does not (iPhone); the screen is kept awake where that is allowed.
- **Phone first**, no trackers, no cookies, no dependencies, a strict Content-Security-Policy.

## Change things

Everything a non-programmer would want to change is in two files. Edit, push to `main`, and the
site redeploys itself.

| To change | Edit |
|---|---|
| Tracks: add, remove, reorder, captions, tempo, download link | `tracks` in `site.config.json` |
| The pep talks behind "Hit the drop", and the note under it | `boost` in `site.config.json` |
| Tagline, the three numbers, the SoundCloud address | `artist` in `site.config.json` |
| Photos: add a "Field photos" section | `photos` in `site.config.json`: `[{ "image": "name", "alt": "what it shows", "caption": "optional" }]`, with square WebP files `public/img/<name>-200.webp` and `-400.webp`. Add `"full": [width, height]` and a `public/img/<name>-1200.webp` (longest side 1200) to make the tile open in the viewer. No entries, no section. Only photos he is happy to have public |
| Switch a whole section off | `sections` in `site.config.json` |
| The theme a first-time visitor sees | `site.firstVisitTheme` in `site.config.json` |
| Add or recolour a theme | `themes.json` (three colours each: `paper`, `ink`, `mark`), then rebuild the theme files (below) |

### Add a track

1. Save its artwork as square WebP files `public/img/<name>-200.webp` and `public/img/<name>-400.webp`.
2. Add an entry to `tracks` (the first entry is "the latest"):

```json
{ "slug": "last-part-of-the-soundcloud-url", "title": "TITLE", "genre": "Riddim", "year": 2027,
  "length": "3:05", "image": "<name>", "quote": "his caption", "bpm": 150, "download": "soundcloud" }
```

`download` is `"soundcloud"` (downloads are on for that track there), an `https://` link he
posted, a file under `public/` he has handed over (for example `"audio/title.mp3"`), or left out
for stream only. `bpm` sets how fast the visualizer and the glow pulse.

### Themes

`public/theme/` is generated from `themes.json`; never edit it by hand. The generator derives
every other colour from the three you give and refuses a theme whose text would be hard to read.

## Run it

```bash
npm test          # offline checks of the config and the page
npm run build     # writes dist/
npm run preview   # builds, then serves http://127.0.0.1:8931
```

Needs Node 22 or newer. Nothing to install.

## How it is put together

| Path | What |
|---|---|
| `site.config.json`, `themes.json` | the content and the themes |
| `tools/build.mjs` | turns the config into `dist/index.html`; `tools/build.test.mjs` checks it |
| `src/site.css` | the page's styles, phone layout first; every colour is a theme variable |
| `src/app.js` | player, visualizer, light show, the drop, preferences |
| `public/` | pictures, the font, the generated theme files |

The visualizer and the light show cannot hear the music (the player is another site's frame), so they move to each
track's `bpm` and the player's reported position. They hold still for visitors who ask their device for
reduced motion.

## Credits

Music and artwork: BIOTECHNICK, all rights reserved by him. Typeface: Unbounded (SIL Open Font
License, `public/fonts/OFL.txt`). Player: SoundCloud.
