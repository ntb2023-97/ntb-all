// Regression test for John's Tibetan line-filling rules (Nov 2026; see fillTibetanLines() in
// src/pages/index.astro): no stretch after a tsheg, the gap after a shad at most 2.5 spaces,
// the rest filled by letter-spacing so every non-final line reaches the right margin.
//   npm i --no-save playwright-core && npx playwright-core install webkit chromium
//   npm run dev -- --host 127.0.0.1 --port 4418      (in another terminal)
//   ENGINE=webkit W=320,375,402,448 S=sm,xl node scripts/test-line-fill.mjs
// Per book x chapter x width x size x font x layout it reports: lines that stop short of the
// right edge (more than 1.5px), gaps wider than 2.5 spaces, leftover tsheg-stretch spans, the
// largest letter-spacing used (in em), and how many lines the script left alone.
import { webkit, chromium } from 'playwright-core';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const books = process.env.BOOKS ? Object.fromEntries(process.env.BOOKS.split(',').map((x) => x.split(':')).map(([k, v]) => [k, +v])) : { ruth: 4, esther: 10, jonah: 4 };
const widths = (process.env.W || '320,375,402,448').split(',').map(Number);
const sizes = (process.env.S || 'sm,xl').split(',');
const fonts = (process.env.F || 'ouchan2,dutsa2').split(',');
const layouts = (process.env.L || 'verse,paragraph').split(',');
const engine = process.env.ENGINE === 'chromium' ? chromium : webkit;
const b = await engine.launch();

function measure() {
  const blocks = [...document.querySelectorAll('#modal-blocks .tibetan-justify')];
  const units = [];
  for (const bl of blocks) {
    const divs = [...bl.querySelectorAll(':scope > div')];
    if (divs.length) units.push(...divs); else units.push(bl);
  }
  const res = { hist: [0, 0, 0, 0, 0], lines: 0, short: [], wide: 0, ts: document.querySelectorAll('.ts').length, maxLs: 0, noFill: 0, overflow: 0 };
  for (const u of units) {
    const ur = u.getBoundingClientRect();
    const cs = getComputedStyle(u);
    const padL = parseFloat(cs.paddingLeft) || 0, padR = parseFloat(cs.paddingRight) || 0;
    const right = ur.left + u.clientWidth - padR;
    const fs = parseFloat(cs.fontSize);
    const lh = parseFloat(cs.lineHeight) || fs * 1.9;
    const its = [...u.querySelectorAll('.sy,.verse-num,.fn-caller,.ds')].map((e) => ({ e, r: e.getBoundingClientRect() })).filter((x) => x.r.height > 0);
    const lines = [];
    let cur = [], cy0 = 0;
    for (const x of its) {
      const cy = (x.r.top + x.r.bottom) / 2;
      if (cur.length && Math.abs(cy - cy0) > lh * 0.6) { lines.push(cur); cur = []; }
      if (!cur.length) cy0 = cy;
      cur.push(x);
    }
    if (cur.length) lines.push(cur);
    lines.forEach((ln, i) => {
      res.lines++;
      const r = Math.max(...ln.map((x) => x.r.right));
      if (r > right + 0.6) res.overflow++;
      if (i < lines.length - 1) {
        const lacking = right - r;
        const ls = Math.max(0, ...ln.filter((x) => x.e.classList.contains('sy')).map((x) => parseFloat(x.e.style.letterSpacing) || 0));
        if (lacking > 1.5) res.short.push(+lacking.toFixed(1));
        if (ls === 0 && lacking > 1.5 && !ln.some((x) => x.e.classList.contains('sy'))) res.noFill++;
        res.maxLs = Math.max(res.maxLs, ls / fs);
        const e = ls / fs;
        res.hist[e === 0 ? 0 : e <= 0.03 ? 1 : e <= 0.06 ? 2 : e <= 0.1 ? 3 : 4]++;
      }
    });
    for (const g of u.querySelectorAll('.sg')) {
      const ws = parseFloat(g.style.wordSpacing) || 0;
      const w = g.getBoundingClientRect().width;
      const base = w - ws;
      if (base > 1 && ws > 1.5 * base + 0.6) res.wide++;
    }
  }
  return res;
}

const tot = { lines: 0, short: 0, wide: 0, ts: 0, maxLs: 0, overflow: 0, shortSamples: [], combos: 0, units: 0 };
const lsAll = [];
const hist = [0, 0, 0, 0, 0];
for (const width of widths) for (const size of sizes) for (const font of fonts) for (const layout of layouts) {
  const ctx = await b.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
  const p = await ctx.newPage();
  for (const [book, n] of Object.entries(books)) {
    await p.goto((process.env.BASE || 'http://127.0.0.1:4418/'), { waitUntil: 'domcontentloaded' });
    await p.evaluate((o) => { localStorage.setItem('ntb-book', o.book); localStorage.setItem('ntb-text-size', o.size); localStorage.setItem('ntb-font', o.font); localStorage.setItem('ntb-text-layout', o.layout); localStorage.setItem('ntb-text-lang', 'bo'); }, { book, size, font, layout });
    await p.reload({ waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#chapter-grid a[data-chapter]', { timeout: 20000 });
    await wait(1200);
    for (let c = 1; c <= n; c++) {
      await p.evaluate((c) => document.querySelector(`#chapter-grid a[data-chapter="${c}"]`)?.click(), c);
      await wait(450);
      const m = await p.evaluate(measure);
      tot.lines += m.lines; tot.short += m.short.length; tot.wide += m.wide; tot.ts += m.ts; tot.overflow += m.overflow;
      tot.maxLs = Math.max(tot.maxLs, m.maxLs);
      m.hist.forEach((v, i) => { hist[i] += v; });
      lsAll.push(m.maxLs);
      if (m.short.length && tot.shortSamples.length < 8) tot.shortSamples.push({ book, c, width, size, font, layout, short: m.short.slice(0, 5) });
      await p.evaluate(() => document.getElementById('modal-close')?.click());
      await wait(120);
    }
  }
  await ctx.close();
  tot.combos++;
}
lsAll.sort((a, z) => a - z);
console.log(process.env.ENGINE || 'webkit', 'combos', tot.combos, 'lines', tot.lines);
console.log('lines short of the right edge (>1.5px):', tot.short, '| gaps wider than 2.5 spaces:', tot.wide, '| tsheg stretch spans:', tot.ts, '| lines overflowing:', tot.overflow);
console.log('largest letter-spacing in any chapter (em): max', tot.maxLs.toFixed(3), 'median', (lsAll[Math.floor(lsAll.length / 2)] ?? 0).toFixed(3), 'p90', (lsAll[Math.floor(lsAll.length * 0.9)] ?? 0).toFixed(3));
console.log('non-final lines by letter-spacing (em): none', hist[0], '| <=0.03', hist[1], '| <=0.06', hist[2], '| <=0.10', hist[3], '| >0.10', hist[4]);
console.log(JSON.stringify(tot.shortSamples));
await b.close();
