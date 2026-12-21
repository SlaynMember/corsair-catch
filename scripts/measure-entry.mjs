// Run against a compiled site with node scripts/measure-entry.mjs <url> [runs].
import { chromium } from '@playwright/test';
const url = process.argv[2] || 'http://localhost:4173/';
const runs = Number(process.argv[3] || 3);
const browser = await chromium.launch({headless: true});
try {
  for (let run = 1; run <= runs; run++) {
    const page = await browser.newPage({ viewport: {width: 844, height: 390}, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    page.setDefaultTimeout(120000);
    page.on('pageerror', e => console.error(e));
    page.on('requestfailed', r => console.error(r.url(),r.failure()));
    page.on('response', r => {if (r.status()>=400) console.error(r.status(),r.url())});
    await page.addInitScript(() => performance.setResourceTimingBufferSize(2000));
    await page.goto(url,{waitUntil:'commit'});
    const measure = async (phase, when) => {
      const data = await (await page.waitForFunction(([phase,when])=>{
        const scene = window.game?.scene?.getScene(phase);
        if (!scene?.sys?.isActive()) return false;
        const button = scene.children.list.find(c=>c.text==='New Game');
        if (phase==='Beach' ? !scene.ready : !button || button.alpha < when) return false;
        const resources = performance.getEntriesByType('resource').filter(e=>e.name.startsWith(location.origin+'/'));
        const all = [...performance.getEntriesByType('navigation'), ...resources];
        const bytes = entries => entries.reduce((n,e)=>n+e.encodedBodySize,0);
        return {phase,when,ms:Math.round(performance.now()),requests:all.length,bodyBytes:bytes(all),audio:bytes(resources.filter(e=>/\.(mp3|ogg|wav)/.test(e.name))),maps:resources.filter(e=>e.name.includes('.tmx')).length};
      },[phase,when])).jsonValue();
      console.log(JSON.stringify({run,...data}));
    };
    await measure('MainMenu',0);
    await measure('MainMenu',0.8);
    const canvas = await page.locator('#game-shell canvas:not(#game-canvas)').boundingBox();
    await page.touchscreen.tap(canvas.x + canvas.width/2,canvas.y + canvas.height*.52);
    await measure('Beach',1);
    if (run===1) console.log(await page.evaluate(()=>performance.getEntriesByType('resource').sort((a,b)=>b.encodedBodySize-a.encodedBodySize).slice(0,10).map(e=>[new URL(e.name).pathname,e.encodedBodySize])));
    await page.close();
  }
} finally { await browser.close() }
