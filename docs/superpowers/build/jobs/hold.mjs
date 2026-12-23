// hold.mjs <WxH> <dist>... : steps back through the years and counts what moves and what is shown
// Run it with NODE_PATH=$(npm root -g), where Playwright is installed.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const [,, size, ...dirs] = process.argv, [w,h]=size.split('x').map(Number);
const T={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.geojson':'application/json','.webp':'image/webp','.woff2':'font/woff2'};
const b=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
await Promise.all(dirs.map(async (dir)=>{
 const s=http.createServer((q,r)=>{const f=path.join(dir,decodeURIComponent(new URL(q.url,'http://x').pathname).replace(/\/$/,'/index.html'));fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);r.end();}else{r.writeHead(200,{'content-type':T[path.extname(f)]||'application/octet-stream'});r.end(d);}})}).listen(0);
 const p=await b.newPage({viewport:{width:w,height:h},reducedMotion:'reduce'}); await p.goto(`http://localhost:${s.address().port}/`); await p.waitForSelector('.map-kit[data-state="ready"]',{timeout:60000}); await p.waitForTimeout(3500);
 const look=()=>p.evaluate(()=>{const now={};for(const c of ['tbl-plate','tbl-name'])for(const e of document.querySelectorAll('.'+c)){if(e.hasAttribute('data-off'))continue;const r=e.getBoundingClientRect();if(r.width)now[e.dataset.id+' '+c.slice(4)]=[r.left+r.width/2,r.top+r.height/2]}return now});
 let was=await look(), out=[], sum=[0,0,0,0]; await p.locator('.tbl-years').focus();
 const keys=[...Array(10).fill('ArrowLeft'),...Array(6).fill('ArrowRight')];
 for(const k of keys){await p.keyboard.press(k);await p.waitForTimeout(2200);await p.waitForFunction(()=>!document.querySelector('[data-seeking]'),null,{timeout:15000}).catch(()=>out.push('SEEKING'));const now=await look();const moved=Object.keys(was).filter(i=>now[i]&&Math.hypot(now[i][0]-was[i][0],now[i][1]-was[i][1])>3);const y=(await p.locator('h1').textContent()).slice(-4);
  const pl=moved.filter(i=>i.endsWith('plate')),n=Object.keys(now).filter(i=>i.endsWith('plate')).length,m=Object.keys(now).length-n;sum[0]+=pl.length;sum[1]+=moved.length-pl.length;sum[2]+=n;sum[3]+=m;out.push(`${y}:${pl.length}/${moved.length-pl.length} of ${n}/${m}`);was=now;}
 console.log(dir.split('/').slice(-3,-2)[0]||dir,'moved blocks/names',sum[0],sum[1],'shown blocks/names',sum[2],sum[3],'\n  ',out.join(' ')); s.close();}));
await b.close();
