# New Tibetan Bible — one app, every book

Consolidated PWA replacing the separate `ntb-jonah`, `ntb-ruth` and `ntb-esther` apps. Live at
**https://new-tibetan-bible.app**. Client: New Tibetan Bible translation committee (contact John;
Brett relays requests). Text © NTB committee CC BY-NC-ND 4.0; illustrations Sweet Publishing (public domain).
Read `PLAN.md` for the decision log and progress; this file is the working reference.

## Rules (from Brett)
- **Never commit or push unless Brett says so.** Stage specific files, never `git add -A`.
- **Never ask for or paste credentials in chat.** Cloudflare access is `wrangler login` (OAuth on this Mac).
- Don't alter John's audio (no re-encoding). Minimize in-app text that needs Tibetan translation.
- Esther's Chinese audio is **Wordproject's** (copyrighted, non-profit use only, hosting/linking needs their
  approval). It is live for John's review but the permission email has NOT been sent — see PLAN.md.

## Stack
Astro 5 (static, no SSR), Tailwind v4, vanilla TS, `@vite-pwa/astro` with a hand-written Workbox `injectManifest`
service worker (`src/sw.js`). No framework islands. Hosting: **Cloudflare Workers static assets** (`wrangler.jsonc`).
Audio: **Cloudflare R2** bucket `ntb`, public at `https://audio.new-tibetan-bible.app`.

## Layout
```
books/<code>/config.mjs      per-book editorial data (illustration placement, covers, titles, durations, names, source files)
books/<code>/source/         Tibetan SFM, BSB English, CUV Chinese, Hindi/Nepali USFM, timing exports (timing/)
shared/bible-intro.rtf       NTB Bible introduction (all books)
scripts/gen-books.mjs        ALL generated content: public/data/{books,<code>,bible-intro,timeline}.json
scripts/gen-manifest.mjs     public/data/audio-manifest.json (bytes per mp3, from audio-src/)
scripts/upload-audio.mjs     audio-src/ -> R2 (wrangler, one file at a time)
scripts/parity.mjs           proves gen-books output == the three old apps' output (run after touching the generator)
public/img/<code>/{inline,covers,about-banner.webp}, public/img/timeline/   runtime-fetched pictures
src/pages/index.astro        the whole app UI + logic (chapter modal, player, intro/timeline modals, boot/loadBook)
src/layouts/Layout.astro     header (book picker), Settings sheet (Text | Audio tabs + Downloads view), About, book sheet
src/lib/downloads.ts         offline audio manager (Cache Storage)
src/i18n/settings-store.ts   settings in localStorage (`ntb-*` keys, `ntb:*` events), AVAILABLE_DIALECTS
audio-src/ (gitignored)      local copy of all mp3s: audio-src/<book>/<track>/chapter-N.mp3 (symlinked as public/audio for dev)
docs/legacy-CLAUDE-esther.md the old Esther/Jonah CLAUDE.md — long, but holds many hard-won, tested rules (see below)
```
Never hand-edit `public/data/*.json`; edit the source/config and run `npm run gen-books`.

## Commands
- `npm run dev` (port 4418; bind IPv4 for the iOS Simulator: `npm run dev -- --host 127.0.0.1`)
- `npm run gen-books` · `npm run gen-manifest` · `npm run parity`
- `npm run deploy` = gen-books + gen-manifest + build + `npx wrangler deploy` (**no git needed**)
- `npm run upload-audio [book]`

## How it works
- **One shell, runtime data.** Install precaches the shell only (code, fonts, icons ≈ 5.7 MB; see `astro.config.mjs`
  `globIgnores`). `boot()` in index.astro fetches `/data/books.json`, then `loadBook(code)` fetches `/data/<code>.json`
  (+ shared bible-intro/timeline), renders the tiles, re-runs `initModal()`, and prefetches the book's pictures.
  SW runtime routes: `/data/` stale-while-revalidate, `/img/` cache-first, audio below.
- **Routes** are client-side: `/<book>/<n>`. Production serves the shell for them (Workers `not_found_handling:
  single-page-application`); the dev server rewrites in `astro.config.mjs`. The current book is `localStorage['ntb-book']`
  or the URL; the header book name is a picker (`#book-btn` → `#book-sheet`); switching fires `ntb:book-changed`.
- **Tracks** per book = those with an mp3 for every chapter in `audio-src/` at generate time (`gen-books` writes
  `audio.<track>: null` otherwise); `setAvailableDialects()` publishes them. A track with no file is never offered.
- **Audio + downloads.** `<audio crossorigin="anonymous">` plays R2 URLs (`PUBLIC_AUDIO_BASE` in `.env.production`;
  empty in dev = local files). The SW audio route is `CacheFirst + RangeRequestsPlugin` — this is what makes seeking
  work offline (R2 itself supports Range). `downloads.ts` fetches a file with progress and `cache.put`s the full 200
  into `audio-range-cache`; **Cache Storage is the single source of truth** for "saved". Playing a chapter saves it
  (`play` listener). UI: Settings › Audio (track boxes, "All" button, 5-per-row chapter grid with `(X/N)`, two-tap
  remove), player download icon (far right of the bottom row), Settings › All Downloads view, book picker sizes.
  Don't put audio in the precache (it would register a route that beats the Range-aware one).
- **Detached-click-target gotcha (bit us three times):** a handler that re-renders innerHTML makes `e.target` detached
  by the time document-level "outside click" listeners run. Guard with `document.contains(target)` or
  `e.composedPath()`.
- Footnotes (†), verse bridges, Tibetan typography (shad spacing, justification), seek tolerance, header safe-area and
  modal-height rules, intro/timeline buttons etc. are carried over unchanged from the old apps — their rationale is in
  `docs/legacy-CLAUDE-esther.md` ("Footnotes (request #35)", "Tibetan typography", "Next-verse seek tolerance",
  "The chapter modal must never grow taller…", "Bible introduction & timeline buttons"). Read the relevant section
  before changing those areas. Class/rule differences: events are `ntb:*` not `esther:*`; no ClientRouter hijack
  concerns remain except the early `popstate` interceptor in Layout.astro (still there; harmless).

## Testing recipes
- Offline/SW behaviour needs a real browser engine with service workers: the built-in browser pane can't register
  them. Use headless Chrome via puppeteer-core (see PLAN.md history; `setOfflineMode(true)` works) against
  `npm run build && npx astro preview --port 4418`, or against the live site with a clean profile.
- Real Safari: iOS Simulator (iPhone 17 Pro, 402×874 pt). Open `https://new-tibetan-bible.app/...` with `open_url`.
  **Simulator screenshots lag the action by one or two steps** — wait ~4 s and re-screenshot before concluding a tap did
  nothing. A freshly deployed version appears on the *second* load (autoUpdate service worker).
- Always run `npm run parity` after changing `gen-books.mjs` or any `books/*/config.mjs`.

## Known gaps / next
- Wordproject permission (Chinese audio, all books) — email drafted, unsent; John to judge quality first.
- First paint shows an empty grid/title for ~1 s on a cold load (data is fetched at runtime); a skeleton would help.
- Per-book About copy, redirects from the three old apps (incl. yohna.app), audio for more books via wrangler is slow —
  use rclone with an R2 access key for bulk uploads. Move repo/R2/DNS under John's Cloudflare account when he is ready.
- `ntb-jonah`'s live Chinese 3:5 still shows a stray footnote fragment (fixed here only).

## Shads never start a line (John's rule) — and service-worker updates
- `formatTibetanShads()` in index.astro wraps every shad cluster together with the last syllable before it
  (and any space before it, as a no-break space) in one `white-space:nowrap` span. A no-break space alone is NOT
  enough: in WebKit a shad is "break after". Regression test: `scripts/test-shad-wrap.mjs` (real WebKit via
  Playwright; 0 is the goal).

## Chinese font subset
`public/fonts/NotoSansSC-{Regular,Bold}.woff2` are subsets (552 glyphs) of Google's Noto Sans SC, self-hosted because Google
Fonts is blocked in mainland China. Nov 21 2026: re-subset to add 别 图 插 更 浏 览 (John's new Chinese About text);
all earlier glyphs and advance widths are unchanged. To add characters again: download `NotoSansSC[wght].ttf` from
github.com/google/fonts (ofl/notosanssc), `fontTools.varLib.instancer` to wght=400/700, then `fontTools.subset` with
`--flavor=woff2 --layout-features=*` over (the current cmap + the new characters). A missing glyph fails soft (the
phone's own CJK font draws it), so check new Chinese copy against the cmap whenever it changes.

## Tibetan line filling (John's tsheg/shad rules, Nov 19 2026 — replaces request #31's justification)
- **Rules (John, from the Genesis + John print edition):** never stretch after a tsheg (a tsheg is only a place a
  line may break); the only stretch point is the ordinary space after a single shad (also a shad followed by a
  verse number) and the space after a ga-final word such as ཞིག, and that gap grows to at most **2.5 spaces**
  (it was 4); whatever a line still lacks is filled by a tiny even letter-spacing over its characters (shad gaps,
  double shads, verse numbers and footnote numbers left out); the last line of a paragraph is natural.
- **Implementation:** `fillTibetanLines()` in index.astro. CSS `text-align: justify` can't cap a gap, so
  `.tibetan-justify` is left-aligned and the script measures the lines the browser chose, then sets `word-spacing`
  on `.sg` gap spans (capped at 1.5 extra spaces) and `letter-spacing` on `.sy` syllable spans (capped at
  `FILL_LS_MAX_EM`). `prepareTibetanBlock()` wraps the syllables/gaps once per block at fill time (the HTML from
  `formatTibetanShads()` etc. is unchanged); the double-shad spacer spans carry `class="ds"`. It re-runs after
  every render, on width change (ResizeObserver), font load and text-setting change, and re-measures: a unit
  whose line count changes is retried at half strength, then left unfilled. The old `justifyTibetanTsheg()` /
  `.ts` spans are gone — don't bring a stretch space back after a tsheg.
- John's print layout chooses line breaks over the whole paragraph; the browser breaks greedily, so a web line
  can lack more than it would in print (the letter-spacing cap leaves such a line a little short).
- **Four-shad book ending (#36, Oct 20 spec):** shad · 0.10 en · shad · 0.50 en · shad · 0.10 en · shad on one line
  (`SHAD_SPACE_TENTH`/`SHAD_SPACE_HALF` in `formatTibetanShads()`; measured 1.02px / 5.1px at 20.4px text). Ordinary
  double shads are still shad · 0.8 en · shad. It replaced the old EM-space version.
- U+0F0C (non-breaking tsheg, "about 915 times" in John's own files) does not occur in this app's data, so it is
  not handled; if it ever appears it must allow a break after it except before a shad.
- Regression test: `scripts/test-line-fill.mjs` (WebKit and Chromium via Playwright; see its header).
- `src/sw.js` calls `skipWaiting()` on install and `clients.claim()` on activate. Without that (registerSW.js
  has no update handling) a new deploy never reaches phones until every app window is closed — cost us a
  false "the fix doesn't work" in the iOS Simulator. A page already open keeps its old script until its next load.
- When checking a deploy on the iOS Simulator, load twice; for a cache-free check use the dev server
  (`npm run dev -- --host 127.0.0.1`, open http://127.0.0.1:4418/ in Simulator Safari).

