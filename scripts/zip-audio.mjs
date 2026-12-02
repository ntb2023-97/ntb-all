// Packs the audio masters into one backup zip per book, ready to upload to a shared drive.
//   node scripts/zip-audio.mjs              every book in audio-src/
//   node scripts/zip-audio.mjs genesis      just one book (or several: genesis john)
// Output: audio-backup/ntb-audio-<book>.zip  (gitignored; replaces an existing zip of the same name)
//
// Inside each zip the paths are <book>/<track>/chapter-N.mp3, the same layout as audio-src/, so
// unzipping a backup into audio-src/ restores it exactly. Uses the system `zip` and `unzip` tools.
// The mp3s are already compressed, so the zip barely shrinks them; it is just a convenient bundle.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'audio-src');
const OUT = path.join(ROOT, 'audio-backup');

if (!fs.existsSync(SRC)) {
  console.error('audio-src/ not found. Run this on the machine that holds the audio masters.');
  process.exit(1);
}
const all = fs.readdirSync(SRC, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const books = process.argv.length > 2 ? process.argv.slice(2) : all;
const unknown = books.filter((b) => !all.includes(b));
if (unknown.length) {
  console.error(`No audio-src/ folder for: ${unknown.join(', ')}. Books with audio: ${all.join(', ')}`);
  process.exit(1);
}

fs.mkdirSync(OUT, { recursive: true });
for (const book of books) {
  const zipPath = path.join(OUT, `ntb-audio-${book}.zip`);
  const mp3s = [];
  for (const track of fs.readdirSync(path.join(SRC, book), { withFileTypes: true }).filter((d) => d.isDirectory())) {
    for (const f of fs.readdirSync(path.join(SRC, book, track.name)).filter((x) => x.endsWith('.mp3'))) mp3s.push(`${book}/${track.name}/${f}`);
  }
  if (!mp3s.length) { console.log(`${book}: no mp3 files, skipped`); continue; }
  fs.rmSync(zipPath, { force: true });
  // -X: leave out extra file attributes; -q: quiet. Run inside audio-src/ so the stored paths start at the book.
  execFileSync('zip', ['-X', '-q', zipPath, ...mp3s.sort()], { cwd: SRC });
  execFileSync('unzip', ['-tq', zipPath], { stdio: 'pipe' }); // integrity test; throws if the zip is damaged
  const mb = (fs.statSync(zipPath).size / 1e6).toFixed(1);
  console.log(`${book}: ${mp3s.length} files -> ${path.relative(ROOT, zipPath)} (${mb} MB, integrity OK)`);
}
