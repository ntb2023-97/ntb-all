// Generates a book's Chinese (CUV) audio with ElevenLabs, plus exact verse timing.
//
//   node scripts/tts-chinese.mjs esther            all chapters
//   node scripts/tts-chinese.mjs esther 1,3        just those chapters
//   node scripts/tts-chinese.mjs esther --dry      show chunks, character counts, credit estimate; no API calls
//   node scripts/tts-chinese.mjs esther --force    overwrite existing audio-src/<book>/cmn/chapter-N.mp3
//
// Needs (in gitignored .env.local, or the environment — never in chat or git):
//   ELEVENLABS_API_KEY=...
//   ELEVENLABS_VOICE_NAME=Jason Chen   the same voice as Jonah/Ruth so every book matches
//     (or ELEVENLABS_VOICE_ID=... if you have the id; the name is looked up in your voices)
//   ELEVENLABS_MODEL=eleven_v3         (optional; default is eleven_multilingual_v2)
//
//   node scripts/tts-chinese.mjs --check   verifies the key, shows credits left, finds the voice
//
// Text comes from public/data/<book>.json (`cmn`, already stripped of spaces, name tags,
// footnotes and verse numbers by gen-books). Verses are joined with newlines so the voice
// pauses between them; verses with no Chinese text (CUV folds some into a neighbour, e.g.
// Esther 1:14) are skipped. Like Jonah/Ruth's recordings there is no spoken title.
//
// Uses ElevenLabs' text-to-speech "with-timestamps" endpoint, which returns the audio plus the
// start time of every input character, so each verse's start time is exact (no speech
// recognition). Output is 44.1 kHz / 64 kbps mono mp3, matching the other tracks. Writes:
//   audio-src/<book>/cmn/chapter-N.mp3
//   books/<book>/source/timing/cmn_<code>_N.txt   (start<TAB>start<TAB>verse, same as the others)
//   and updates the cmn durations in books/<book>/config.mjs
// Afterwards: npm run gen-books && npm run gen-manifest && node scripts/upload-audio.mjs <book>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const CHECK = args.includes('--check');
const book = args.find((a) => !a.startsWith('--') && !/^[\d,]+$/.test(a));
const only = args.find((a) => /^[\d,]+$/.test(a))?.split(',').map(Number);
const DRY = args.includes('--dry');
const FORCE = args.includes('--force');
if (!book && !CHECK) { console.error('usage: node scripts/tts-chinese.mjs <book> [chapters] [--dry] [--force] | --check'); process.exit(1); }

// Minimal .env.local reader (no dependency).
for (const f of ['.env.local', '.env']) {
  const p = path.join(ROOT, f);
  if (!fs.existsSync(p)) continue;
  for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const KEY = process.env.ELEVENLABS_API_KEY;
let VOICE = process.env.ELEVENLABS_VOICE_ID;
const VOICE_NAME = process.env.ELEVENLABS_VOICE_NAME;
const MODEL = process.env.ELEVENLABS_MODEL || 'eleven_multilingual_v2';
const V3 = MODEL === 'eleven_v3';
const API = 'https://api.elevenlabs.io';
if (!KEY && !DRY) {
  console.error('Missing ELEVENLABS_API_KEY — put it in ntb-all/.env.local (see the comment at the top of this file).');
  process.exit(1);
}

// Find the voice id from its name among the voices on this account.
async function resolveVoice() {
  if (VOICE) return VOICE;
  if (!VOICE_NAME) throw new Error('Set ELEVENLABS_VOICE_NAME (or ELEVENLABS_VOICE_ID) in .env.local');
  const res = await fetch(`${API}/v1/voices`, { headers: { 'xi-api-key': KEY } });
  if (!res.ok) throw new Error(`ElevenLabs voices ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const all = (await res.json()).voices ?? [];
  const hits = all.filter((v) => v.name.toLowerCase().includes(VOICE_NAME.toLowerCase()));
  if (hits.length === 0) throw new Error(`No voice matching "${VOICE_NAME}". Voices on this account: ${all.map((v) => v.name).join(', ')}`);
  if (hits.length > 1) console.log(`Several voices match "${VOICE_NAME}": ${hits.map((v) => `${v.name} (${v.voice_id})`).join('; ')} — using the first; set ELEVENLABS_VOICE_ID to choose.`);
  return hits[0].voice_id;
}

if (CHECK) {
  const sub = await fetch(`${API}/v1/user/subscription`, { headers: { 'xi-api-key': KEY } });
  if (sub.ok) {
    const j = await sub.json();
    console.log(`Key works. Plan: ${j.tier}. Credits used this period: ${j.character_count?.toLocaleString('en-US')} of ${j.character_limit?.toLocaleString('en-US')}.`);
  } else {
    // A restricted key may lack "User: Read" (credits) yet still do text-to-speech — carry on.
    const body = await sub.text();
    console.log(`Credits check skipped (HTTP ${sub.status}): ${(JSON.parse(body || '{}').detail?.message ?? body).toString().slice(0, 200)}`);
  }
  const id = await resolveVoice();
  console.log(`Voice: ${VOICE_NAME ?? ''} -> ${id}. Model: ${MODEL}.`);
  process.exit(0);
}
if (!DRY) VOICE = await resolveVoice();

const CHUNK_MAX = 4500;   // characters per request, split only at verse boundaries
const CONTEXT = 300;      // characters of neighbouring text passed for continuity across chunks
const LEAD = 0.1;         // start each highlight a hair before the voice

const data = JSON.parse(fs.readFileSync(path.join(ROOT, `public/data/${book}.json`), 'utf8'));
const cfgPath = path.join(ROOT, `books/${book}/config.mjs`);
const { BOOK } = await import(pathToFileURL(cfgPath).href);
const audioDir = path.join(ROOT, 'audio-src', book, 'cmn');
const timingDir = path.join(ROOT, 'books', book, 'source', 'timing');

function chunksFor(verses) {
  const chunks = [];
  let cur = [];
  let len = 0;
  for (const v of verses) {
    if (cur.length && len + v.text.length + 1 > CHUNK_MAX) { chunks.push(cur); cur = []; len = 0; }
    cur.push(v); len += v.text.length + 1;
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

async function tts(text, extra) {
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${VOICE}/with-timestamps?output_format=mp3_44100_64`;
  for (let attempt = 1; attempt <= 5; attempt++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'xi-api-key': KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, model_id: MODEL, ...extra }),
    });
    if (res.ok) return res.json();
    const body = await res.text();
    if ((res.status === 429 || res.status >= 500) && attempt < 5) { await new Promise((r) => setTimeout(r, 2000 * attempt)); continue; }
    throw new Error(`ElevenLabs ${res.status}: ${body.slice(0, 300)}`);
  }
}

const durationOf = (f) => parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString());

let totalChars = 0;
const newDurations = {};
fs.mkdirSync(audioDir, { recursive: true });
for (const ch of data.chapters) {
  const n = ch.chapterNumber;
  if (only && !only.includes(n)) continue;
  const verses = ch.blocks.filter((b) => b.type === 'verse' && b.cmn && b.cmn.trim()).map((b) => ({ number: b.number, text: b.cmn.trim() }));
  const chunks = chunksFor(verses);
  const chars = verses.reduce((a, v) => a + v.text.length + 1, 0);
  totalChars += chars;
  const out = path.join(audioDir, `chapter-${n}.mp3`);
  if (DRY) { console.log(`chapter ${n}: ${verses.length} verses, ${chars} chars, ${chunks.length} request(s)`); continue; }
  if (fs.existsSync(out) && !FORCE) { console.log(`chapter ${n}: audio exists, skipping (use --force to replace)`); continue; }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tts-'));
  const parts = [];
  const starts = []; // [verse, seconds]
  let offset = 0;
  for (let c = 0; c < chunks.length; c++) {
    const text = chunks[c].map((v) => v.text).join('\n');
    const prev = chunks[c - 1]?.map((v) => v.text).join('\n').slice(-CONTEXT);
    const next = chunks[c + 1]?.map((v) => v.text).join('\n').slice(0, CONTEXT);
    // previous_text/next_text (continuity across chunks) aren't accepted by Eleven v3.
    const r = await tts(text, V3 ? {} : { ...(prev ? { previous_text: prev } : {}), ...(next ? { next_text: next } : {}) });
    const file = path.join(tmp, `part-${c}.mp3`);
    fs.writeFileSync(file, Buffer.from(r.audio_base64, 'base64'));
    const al = r.alignment;
    if (!al || al.characters.length !== [...text].length) {
      console.warn(`  chapter ${n} part ${c}: alignment has ${al?.characters.length} chars for ${[...text].length} input chars — timing may be off`);
    }
    let idx = 0;
    for (const v of chunks[c]) {
      const t = al?.character_start_times_seconds?.[idx] ?? 0;
      starts.push([v.number, offset + t]);
      idx += [...v.text].length + 1; // + the newline
    }
    offset += durationOf(file);
    parts.push(file);
  }
  if (parts.length === 1) fs.copyFileSync(parts[0], out);
  else {
    const list = path.join(tmp, 'list.txt');
    fs.writeFileSync(list, parts.map((p) => `file '${p}'`).join('\n'));
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-ac', '1', '-ar', '44100', '-b:a', '64k', out]);
  }
  fs.rmSync(tmp, { recursive: true, force: true });

  let prevT = -1;
  const lines = starts.map(([v, t]) => {
    let s = Math.max(0, t - LEAD);
    if (s <= prevT) s = prevT + 0.05; // keep strictly increasing
    prevT = s;
    return `${s.toFixed(3)}\t${s.toFixed(3)}\t${v}`;
  });
  fs.writeFileSync(path.join(timingDir, `cmn_${BOOK.timingCode}_${n}.txt`), lines.join('\n') + '\n');
  newDurations[n] = Math.round(durationOf(out) * 10) / 10;
  console.log(`chapter ${n}: ${verses.length} verses, ${chars} chars -> ${newDurations[n]}s`);
}

if (!DRY && Object.keys(newDurations).length) {
  let cfg = fs.readFileSync(cfgPath, 'utf8');
  for (const [n, d] of Object.entries(newDurations)) {
    cfg = cfg.replace(new RegExp(`(^  ${n}: \\{[^\\n]*cmn: )[\\d.]+`, 'm'), `$1${d}`);
  }
  fs.writeFileSync(cfgPath, cfg);
  console.log('updated cmn durations in books/' + book + '/config.mjs');
}
console.log(`${DRY ? 'would use' : 'used'} about ${totalChars.toLocaleString('en-US')} characters (about ${totalChars.toLocaleString('en-US')} credits on ${MODEL}; Flash/Turbo models use half)`);
