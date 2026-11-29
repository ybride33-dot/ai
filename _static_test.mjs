import puppeteer from 'puppeteer-core';
import chromium from '@sparticuz/chromium';
const exe = await chromium.executablePath();
const args = [...chromium.args,'--use-gl=angle','--use-angle=swiftshader','--ignore-gpu-blocklist','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--mute-audio','--window-size=1024,576'];
const browser = await puppeteer.launch({ executablePath: exe, args, headless:true, defaultViewport:{width:1024,height:576} });
const page = await browser.newPage();
const errs=[];
page.on('pageerror', e=>errs.push('[pageerror] '+e.message));
page.on('console', m=>{ if(m.type()==='error') errs.push('[console] '+m.text()); });
page.on('requestfailed', r=>errs.push('[404] '+r.url()));
await page.evaluateOnNewDocument(()=>localStorage.setItem('ironveil.settings', JSON.stringify({quality:'low',shadows:false,bloom:false})));
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
await page.goto('http://localhost:3200/ai/', {waitUntil:'domcontentloaded'});
const ok = await page.waitForFunction(()=>window.IRONVEIL?.state==='menu',{timeout:90000}).then(()=>true).catch(()=>false);
console.log('menu ready', ok, 'staticFlag', await page.evaluate(()=>window.IRONVEIL_STATIC));
if (ok) {
  await page.click('#deploy-btn');
  await sleep(2000);
  await page.evaluate(()=>window.IRONVEIL.enableForTest());
  await sleep(1200);
  const stat = await page.evaluate(()=>({
    state: window.IRONVEIL.state,
    alive: window.IRONVEIL.player.alive,
    remotes: window.IRONVEIL.remotes.states.size,
    net: window.IRONVEIL.net?.constructor?.name,
    room: window.IRONVEIL.net?.roomId,
    scoreboard: document.getElementById('match-leader')?.textContent,
  }));
  console.log(stat);
  await page.evaluate(()=>{ document.dispatchEvent(new MouseEvent('mousedown',{button:0,bubbles:true})); });
  await sleep(300);
  await page.evaluate(()=>{ document.dispatchEvent(new MouseEvent('mouseup',{button:0,bubbles:true})); });
  await sleep(600);
  await page.screenshot({path:'/tmp/static_game.png'});
  console.log('mag', await page.evaluate(()=>document.getElementById('ammo-mag').textContent));
}
console.log('errors', errs.slice(0,8));
await browser.close();
