// Regression test: no shad (། ༎) may start a line in the Tibetan reading text (John's rule).
// Runs in real WebKit (Safari's engine) because Chrome and Safari break lines differently —
// a no-break space before a shad held in Chrome but NOT in WebKit.
//   npm i --no-save playwright-core && npx playwright-core install webkit
//   npm run dev -- --host 127.0.0.1 --port 4418      (in another terminal)
//   W=320,375,402,448 S=sm,md,xl node scripts/test-shad-wrap.mjs
// Prints how many shad-first lines it found across books x chapters x widths x sizes x fonts x
// layouts (0 is the goal). Known false positive: a stacked syllable whose glyph boxes sit more
// than 9px apart vertically can be read as its own "line" (seen once: Jonah 2:9 at 375/xl).
import { webkit } from 'playwright-core';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const books={ruth:4,esther:10,jonah:4};
const widths=(process.env.W||'320,375,402,448').split(',').map(Number), sizes=(process.env.S||'sm,xl').split(','), fonts=['ouchan2','dutsa2'], layouts=['verse','paragraph'];
const found=new Map(); let lines=0, combos=0;
const b=await webkit.launch();
let p;
async function measure(){
  return p.evaluate(()=>{
    const root=document.getElementById('modal-blocks'); if(!root) return null;
    const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    const chars=[]; let n;
    while(n=w.nextNode()){
      const t=n.nodeValue; const par=n.parentElement;
      if(par.closest('.verse-num,.fn-caller')) continue;
      for(let i=0;i<t.length;i++){
        const ch=t[i]; if(/\s/.test(ch)||ch==='⁠') continue;
        const r=document.createRange(); r.setStart(n,i); r.setEnd(n,i+1);
        const rc=r.getClientRects()[0]; if(!rc||rc.width===0) continue;
        chars.push({ch,l:rc.left,t:Math.round(rc.top),b:rc.bottom,r:rc.right});
      }
    }
    // group into lines by vertical centre
    const out=[]; const lines=[];
    for(const c of chars){
      const mid=(c.t+c.b)/2;
      let L=lines.find(x=>Math.abs(x.mid-mid)<9);
      if(!L){L={mid,items:[]};lines.push(L);} L.items.push(c);
    }
    let nl=0; const bad=[];
    lines.sort((a,b)=>a.mid-b.mid);
    lines.forEach((L,i)=>{
      nl++; L.items.sort((a,b)=>a.l-b.l);
      const first=L.items[0];
      if(first.ch==='།'||first.ch==='༎'){
        const prev=i>0?lines[i-1].items.slice(-5).map(x=>x.ch).join(''):'';
        bad.push(prev+' ⏎ '+L.items.slice(0,6).map(x=>x.ch).join(''));
      }
    });
    return {nl,bad};
  });
}

for(const width of widths) for(const size of sizes) for(const font of fonts) for(const layout of layouts){
  const ctx=await b.newContext({viewport:{width,height:900},serviceWorkers:'block'}); p=await ctx.newPage();
  for(const [book,n] of Object.entries(books)){
    await p.goto('http://127.0.0.1:4418/',{waitUntil:'domcontentloaded'});
    await p.evaluate((o)=>{localStorage.setItem('ntb-book',o.book);localStorage.setItem('ntb-text-size',o.size);localStorage.setItem('ntb-font',o.font);localStorage.setItem('ntb-text-layout',o.layout);localStorage.setItem('ntb-text-lang','bo');},{book,size,font,layout});
    await p.reload({waitUntil:'domcontentloaded'}); await p.waitForSelector('#chapter-grid a[data-chapter]',{timeout:20000}); await wait(1200);
    for(let c=1;c<=n;c++){
      await p.evaluate((c)=>document.querySelector(`#chapter-grid a[data-chapter="${c}"]`)?.click(),c); await wait(500);
      const m=await measure(); if(!m) continue; lines+=m.nl;
      for(const ctxs of m.bad){ const k=`${book} ch${c} ${ctxs}`; if(!found.has(k)) found.set(k,{width,size,font,layout,n:0}); found.get(k).n++; }
      await p.evaluate(()=>document.getElementById('modal-close')?.click()); await wait(120);
    }
  }
  await ctx.close(); combos++;
}
console.log('WEBKIT combos',combos,'lines',lines,'shad-first-line cases',found.size);
console.log(JSON.stringify([...found.entries()].slice(0,12)));
await b.close();
