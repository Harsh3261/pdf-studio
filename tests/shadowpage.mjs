// A page of an open notebook with a shadow over it (a phone's, a hand's), the facing page beside it, on a patterned cloth, wood, a desk, a
// rug and something dark: the corners found are measured against where the page was drawn. Before this: 38 of these 60.
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || process.env.BASE || 'http://localhost:8080/'; let good = 0, bad = 0; const ok = (c, m) => { c ? good++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const SCENE = () => {
// an open notebook: the page, its neighbour past the spine, ruled lines and writing, a patterned cloth, a hand's or phone's shadow
window.book=(seed)=>{let s=seed*6151+29;const R=()=>(s=s*16807%2147483647)/2147483647;const W=1200,H=1600,cv=document.createElement('canvas');cv.width=W;cv.height=H;const g=cv.getContext('2d');
const G=['cloth','wood','desk','rug','dark'][seed%5];
if(G==='cloth'){g.fillStyle='#5d4a52';g.fillRect(0,0,W,H);for(let i=0;i<1500;i++){g.fillStyle=['#b1543c','#3e6d6a','#c79a4a','#2f3550','#8f8a80'][R()*5|0];g.beginPath();g.ellipse(R()*W,R()*H,6+R()*22,6+R()*16,R()*3,0,7);g.fill()}}
if(G==='wood'){g.fillStyle='#8a5a38';g.fillRect(0,0,W,H);for(let i=0;i<260;i++){g.fillStyle=`rgba(${R()<.5?'50,25,10':'190,140,95'},${R()*.3})`;g.fillRect(0,R()*H,W,1+R()*9)}}
if(G==='desk'){g.fillStyle='#a9a7a2';g.fillRect(0,0,W,H)}
if(G==='dark'){g.fillStyle='#2e2f33';g.fillRect(0,0,W,H)}
if(G==='rug'){g.fillStyle='#b9ab98';g.fillRect(0,0,W,H);for(let i=0;i<26000;i++){const v=R();g.fillStyle=`rgba(${90+v*130|0},${78+v*128|0},${64+v*124|0},.5)`;g.fillRect(R()*W,R()*H,3+R()*9,2+R()*4)}}
const w=(.66+R()*.14)*W,h=w*(1.4+R()*.06),spine=seed%2?-1:1,cx=W/2-spine*W*.03,cy=H/2+(R()-.5)*60,an=(R()-.5)*.07,hh=Math.min(h,H*.93);
g.save();g.translate(cx,cy);g.rotate(an);
const paper=(x0,x1,a,b)=>{const q=g.createLinearGradient(x0,0,x1,0);q.addColorStop(0,a);q.addColorStop(1,b);return q};
// the neighbour past the spine, curving down into it
const nx=spine<0?-w/2-w*.5:w/2;g.fillStyle=spine<0?paper(nx,nx+w*.5,'#d9d5cb','#6f6a62'):paper(nx,nx+w*.5,'#6f6a62','#d9d5cb');g.fillRect(nx,-hh/2,w*.5,hh);
g.shadowColor='rgba(0,0,0,.45)';g.shadowBlur=16;g.shadowOffsetX=-spine*6;g.shadowOffsetY=5;g.fillStyle='#e4e0d6';g.fillRect(-w/2,-hh/2,w,hh);g.shadowColor='transparent';
{const q=g.createLinearGradient(spine*w/2,0,spine*w*.3,0);q.addColorStop(0,'rgba(60,50,42,.5)');q.addColorStop(.35,'rgba(60,50,42,.16)');q.addColorStop(1,'rgba(60,50,42,0)');g.fillStyle=q;g.fillRect(-w/2,-hh/2,w,hh)}
g.save();g.beginPath();g.rect(-w/2,-hh/2,w,hh);g.clip();g.strokeStyle='rgba(60,70,100,.55)';g.lineWidth=1.5;for(let y=-hh/2+hh*.07;y<hh/2-hh*.03;y+=hh*.0285){g.beginPath();g.moveTo(-w/2,y);g.lineTo(w/2,y);g.stroke()}g.beginPath();g.moveTo(-w*.34,-hh/2);g.lineTo(-w*.34,hh/2);g.stroke();
g.strokeStyle='#23232c';g.lineWidth=2.6;for(let l=0;l<20;l++){if(R()<.25)continue;let x=-w*.32+R()*w*.06,y=-hh/2+hh*(.06+l*.043);const end=w*(.1+R()*.38);while(x<end){g.beginPath();g.moveTo(x,y);for(let k=0;k<5;k++){x+=4+R()*7;g.lineTo(x,y+(R()-.5)*24)}g.stroke();x+=14}}g.restore();g.restore();
// the shadow: a straight-sided one (a phone) or a rounded one (a hand), lying over page and table alike
const kind=seed%4;if(kind!==3){const dk=.28+R()*.24;g.save();g.filter=`blur(${6+R()*16}px)`;g.fillStyle=`rgba(22,18,24,${dk})`;if(kind===0){g.translate(W*R(),H*R());g.rotate(R()*6.28);g.fillRect(0,-3000,3000,6000)}else if(kind===1){g.translate(W*(.2+R()*.6),H*(R()<.5?.0:1));g.rotate((R()-.5)*.6);g.fillRect(-W*.3,-H*.45,W*.6,H*.9)}else{g.beginPath();g.ellipse(W*(R()<.5?0:1),H*(.3+R()*.6),W*(.4+R()*.3),H*(.2+R()*.25),R(),0,7);g.fill()}g.restore()}
const d=g.getImageData(0,0,W,H);for(let i=0;i<d.data.length;i+=4){const v=(R()-.5)*9;d.data[i]+=v;d.data[i+1]+=v;d.data[i+2]+=v}g.putImageData(d,0,0);
const c=Math.cos(an),t=Math.sin(an),q=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j])=>[cx+i*w/2*c-j*hh/2*t,cy+i*w/2*t+j*hh/2*c]);return {cv,q,G,kind}};

};
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] }), p = await b.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForSelector('.tile'); await p.evaluate(SCENE);
const r = await p.evaluate(() => { const S = window.__pdfstudio.Scan, rows = [];
  for (let n = 0; n < 60; n++) { const { cv, q, G, kind } = window.book(n), W = cv.width, H = cv.height, at = (m) => { const k = Math.min(1, m / Math.max(W, H)), c = document.createElement('canvas'); c.width = Math.round(W * k); c.height = Math.round(H * k); c.getContext('2d').drawImage(cv, 0, 0, c.width, c.height); return [c.getContext('2d').getImageData(0, 0, c.width, c.height), k]; };
    const [sm, ks] = at(420), [mid, km] = at(1400), d = S.detectQuad(sm), long = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]); let e = null; if (d) { const f = S.refineQuad(mid, S.orderQuad(d).map(a => a.map(v => v / ks * km))).map(a => a.map(v => v / km)); e = Math.max(...f.map((a, i) => Math.hypot(a[0] - q[i][0], a[1] - q[i][1]))) / long * 100; }
    rows.push([n, G, kind, e == null ? null : +e.toFixed(1)]); } return rows; });
const fine = r.filter(x => x[3] != null && x[3] < 2), off = r.filter(x => !fine.includes(x)); ok(fine.length >= 56, `notebook pages cut at their own edges: ${fine.length} of 60 (not: ${off.map(x => x.join('/')).join(' ') || 'none'})`);
ok(r.filter(x => x[2] === 3).every(x => fine.includes(x)), 'every page with no shadow on it, the facing page left out');
// a sheet with a table or a frame printed on it is the sheet, not the table; and from further away
const t = await p.evaluate(() => { const S = window.__pdfstudio.Scan, out = []; let s = 5; const R = () => (s = s * 16807 % 2147483647) / 2147483647;
  for (let n = 0; n < 24; n++) { const c = document.createElement('canvas'); c.width = 315; c.height = 420; const g = c.getContext('2d'); g.fillStyle = ['#8a5a38', '#3a3c40', '#8f9092', '#6d7f94'][n % 4]; g.fillRect(0, 0, 315, 420); const w = 190 + R() * 70, h = w * (n % 2 ? 1.294 : 1.414), a = (R() - .5) * .16, cx = 157, cy = 210; g.save(); g.translate(cx, cy); g.rotate(a); g.fillStyle = '#f3f2ee'; g.fillRect(-w / 2, -h / 2, w, h); g.strokeStyle = '#222'; g.lineWidth = 1.2; const m = 8 + R() * 22; g.strokeRect(-w / 2 + m, -h / 2 + m, w - 2 * m, h - 2 * m); if (n % 3) for (let i = 1; i < 9; i++) { g.beginPath(); g.moveTo(-w / 2 + m, -h / 2 + m + i * (h - 2 * m) / 9); g.lineTo(w / 2 - m, -h / 2 + m + i * (h - 2 * m) / 9); g.stroke(); } g.restore();
    if (n % 2) { g.save(); g.filter = 'blur(3px)'; g.fillStyle = 'rgba(20,18,24,.4)'; g.translate(R() * 315, R() * 420); g.rotate(R() * 6.28); g.fillRect(0, -900, 900, 1800); g.restore(); }
    const q = S.detectQuad(g.getImageData(0, 0, 315, 420)), k = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [cx + i * w / 2 * Math.cos(a) - j * h / 2 * Math.sin(a), cy + i * w / 2 * Math.sin(a) + j * h / 2 * Math.cos(a)]); out.push(q ? Math.max(...S.orderQuad(q).map((p, i) => Math.hypot(p[0] - k[i][0], p[1] - k[i][1]))) / w * 100 : null); } return out; });
ok(t.filter(e => e != null && e < 3.5).length >= 22, `sheets with a table or a frame on them, half in shadow: ${t.filter(e => e != null && e < 3.5).length} of 24 cut at the sheet (${t.map(e => e == null ? '-' : e.toFixed(1)).join(' ')})`);
const z = await p.evaluate(() => { const S = window.__pdfstudio.Scan, A = { scan: true, blank: { w: 612, h: 915 } }; return [S.pageFor(1000, 1430, A), S.pageFor(1000, 1430), S.pageFor(1000, 1294, A), S.pageFor(1430, 1000, A)].map(String); }); ok(z[0] === '612,915' && z[1] === '595,842' && z[2] === '612,792' && z[3] === '842,595', `pages of one notebook keep one size (${z.join(' | ')})`);
ok(!errs.length, 'no page errors ' + errs.join(' | ')); await b.close(); console.log(`\nshadowpage: ${good}/${good + bad} passed`); process.exit(bad ? 1 : 0);
