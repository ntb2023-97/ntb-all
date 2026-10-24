# Quality check for generated Chinese audio: transcribes each chapter with a local Whisper
# model and compares what it hears, verse by verse (using the timing file's verse starts),
# against the CUV text by pinyin — so script and near-homophone differences don't count.
# Verses scoring under 85% are listed: those are the ones worth a human listen.
#   python3 -m venv /tmp/whisper-venv && /tmp/whisper-venv/bin/pip install mlx-whisper pypinyin
#   /tmp/whisper-venv/bin/python scripts/chinese-qa.py esther [1,3,5]
import difflib, json, os, re, sys
import mlx_whisper
from pypinyin import lazy_pinyin
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
book = sys.argv[1]
only = [int(x) for x in sys.argv[2].split(',')] if len(sys.argv) > 2 else None
HAN = re.compile(r'[一-鿿]')
data = json.load(open(f'{ROOT}/public/data/{book}.json'))
code = re.search(r"timingCode: '([^']+)'", open(f'{ROOT}/books/{book}/config.mjs').read()).group(1)
syl = lambda s: lazy_pinyin(''.join(HAN.findall(s)))
worst = []
for ch in data['chapters']:
    n = ch['chapterNumber']
    if only and n not in only: continue
    audio = f'{ROOT}/audio-src/{book}/cmn/chapter-{n}.mp3'
    if not os.path.exists(audio): continue
    r = mlx_whisper.transcribe(audio, path_or_hf_repo='mlx-community/whisper-small-mlx', word_timestamps=True,
                               language='zh', initial_prompt='以下是简体中文的圣经朗读。', condition_on_previous_text=False)
    words = []  # (time, pinyin syllable)
    for seg in r['segments']:
        for w in seg.get('words', []):
            cs = HAN.findall(w['word'])
            for i, s in enumerate(lazy_pinyin(''.join(cs))):
                words.append((w['start'] + (w['end'] - w['start']) * i / max(len(cs), 1), s))
    starts = [(int(l.split('\t')[2]), float(l.split('\t')[0])) for l in open(f'{ROOT}/books/{book}/source/timing/cmn_{code}_{n}.txt') if l.strip()]
    texts = {b['number']: b['cmn'] for b in ch['blocks'] if b['type'] == 'verse'}
    scores = []
    for i, (v, t0) in enumerate(starts):
        t1 = starts[i + 1][1] if i + 1 < len(starts) else 1e9
        heard = [s for (t, s) in words if t0 - 0.3 <= t < t1 - 0.3]
        ref = syl(texts[v])
        score = difflib.SequenceMatcher(None, ref, heard, autojunk=False).ratio() if ref else 1.0
        scores.append(score)
        if score < 0.85: worst.append((n, v, round(score, 2)))
    print(f'chapter {n}: {len(starts)} verses, mean match {sum(scores)/len(scores):.2f}, min {min(scores):.2f}', flush=True)
print('verses to listen to (under 85%):', worst or 'none')
