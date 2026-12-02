# New Tibetan Bible — web app

One installable web app (PWA) for reading and listening to the New Tibetan Bible, book by book, in Tibetan
(Amdo, Central, Kham audio), English, Chinese, Hindi and Nepali. Live: https://ntbgo.app

Finished books: Ruth, Esther, Jonah. Read `CLAUDE.md` (working reference) and `PLAN.md` (decisions and progress).

```bash
npm ci
npm run dev           # http://localhost:4418  (needs a local audio-src/ for audio)
npm run deploy        # regenerate content, build, publish to Cloudflare (needs Cloudflare credentials, see Handover)
```

## Handover: where everything lives (December 2026)

The app was built in Brett's accounts and moved to New Tibetan Bible's (NTB) accounts. This section is the
map. `CLAUDE.md` explains how the code works; `PLAN.md` records the decisions.

### Accounts and services

| What | Where | Notes |
| --- | --- | --- |
| Code | GitHub `ntb2023-97/ntb-all` | Public repo. Transferred from Brett's GitHub account in December 2026. |
| Website and app | Cloudflare **Worker** `ntb-all` (static assets), NTB's Cloudflare account | Serves `https://ntbgo.app` and `https://www.ntbgo.app` (both serve the app). |
| Audio | Cloudflare **R2** bucket `ntb`, same account | Public at `https://audio.ntbgo.app/audio/<book>/<track>/chapter-N.mp3`. CORS rules are in `cors.json`. |
| Domain `ntbgo.app` | Registered at Porkbun, DNS on Cloudflare (NTB's account) | Nameservers at Porkbun point to the Cloudflare pair assigned to the zone. |
| Old domain `new-tibetan-bible.app` | Brett's Cloudflare account (December 2026) | Temporary first domain. It redirects to `ntbgo.app`. Installed copies of the old app still fetch audio from `audio.new-tibetan-bible.app`, so keep that address alive while those installs matter. |

Nothing in the app needs a server of its own: it is static files plus audio from R2. There is no database.

### Deploying

`npm run deploy` regenerates the content, builds, and publishes the Worker. It needs Cloudflare credentials on the
machine doing the deploy: a Cloudflare API token that can edit Workers and R2 storage on NTB's account (a "user
token" from the Cloudflare profile page is enough), and the account ID, which is already in `wrangler.jsonc`.
Put the token in a gitignored file (`.env.cloudflare`) and load it into the shell before deploying; never commit it
or paste it in chat. Tokens expire, so renew the token when `wrangler` starts reporting authentication errors.

Push-to-deploy is **not** set up. Deploys are run by hand. If NTB later wants pushes to `main` to deploy
automatically, use Cloudflare Workers Builds (Worker `ntb-all` > Settings > Builds, connected by the owner of the
GitHub account that holds the repo) with build command `npm run build` and deploy command `npx wrangler deploy`.
Do **not** use `npm run deploy` there: it regenerates data from `audio-src/`, which is not in git. The generated
data in `public/data/` is committed on purpose, so after changing a source text or timing file, run
`npm run gen-books` locally and commit the result.

### Audio files

The mp3 files are not in git. Their masters are kept in `audio-src/` on the maintainer's machine, laid out as
`audio-src/<book>/<track>/chapter-N.mp3`, where `<track>` is `adx`, `bod`, `khg`, `eng` or `cmn`. The copy that users
hear is the R2 bucket `ntb`. To publish new or changed audio:

1. Put the files in `audio-src/` and run `npm run gen-books` (it reads the timing files in
   `books/<book>/source/timing/` and only enables a track if its audio exists) and `node scripts/gen-manifest.mjs`
   (writes the file sizes shown in the download screen).
2. `npm run upload-audio` (or `node scripts/upload-audio.mjs <book> <track>` for one part). It uploads through
   `wrangler` one file at a time. For a very large batch, an S3-compatible client such as rclone with an R2 access
   key is faster.
3. Commit the regenerated `public/data/*.json`, then deploy.

To get a copy of all audio back out of R2, use an R2 access key with rclone or an S3 client (the Cloudflare
dashboard downloads one file at a time and has no "download all" button).

Backup zips: `node scripts/zip-audio.mjs [book]` packs `audio-src/` into one zip per book in `audio-backup/`
(`ntb-audio-<book>.zip`, gitignored), meant to be uploaded to a shared drive. Each zip keeps the
`<book>/<track>/chapter-N.mp3` layout, so unzipping it into `audio-src/` restores that book.

Chinese audio is generated with ElevenLabs by `scripts/tts-chinese.mjs`. That needs the operator's own ElevenLabs
API key in `.env.local` (gitignored); no key is stored in this repo. `scripts/chinese-qa.py` checks the result.

### Other things to know

- Secrets: nothing secret is committed. `.env.production` holds only the public audio address. Keep `.env.local`
  and `.env.cloudflare` out of git (the `.gitignore` already does).
- A book is a folder under `books/<book>/`: `config.mjs` (illustration placement, covers, titles, names) and
  `source/` (the Tibetan SFM, English/Chinese/Hindi/Nepali texts and the timing files). `CLAUDE.md` describes the layout.
- The service worker caches the app shell only. Audio is cached chapter by chapter when a reader saves it.
