import { expect, test } from '@playwright/test';
import { voyage } from './controls';

test.use({viewport:{width:844,height:390},hasTouch:true,isMobile:true,deviceScaleFactor:2});
test('Set Sail while the first ship preview is still downloading',async({page})=>{
  test.setTimeout(60000);
  let count=0, release!:()=>void;
  const waitForSailing = new Promise<void>(resolve=>{ release=resolve; });
  await page.route('**/sprites/ships/ship-00.png',async route=>{
    const n=++count;
    if(n===1) await waitForSailing;
    await route.continue();
  });
  const {ready,tap,check}=await voyage(page);
  try {
    await tap([640,374]);
    await ready('Beach');
    await expect.poll(()=>count).toBe(1);
    await tap([112,57]);
    await page.waitForFunction(()=>(window as any).game.scene.getScene('Beach').shipOpen);
    await tap([1054,630]);
    await page.waitForFunction(()=>{
      const sea=(window as any).game.scene.getScene('Sailing');
      return sea.load?.isLoading() || sea.sys.isActive();
    });
    await page.waitForTimeout(200);
  } finally { release(); }
  await ready('Sailing');
  await page.waitForFunction(()=>(window as any).game.scene.getScene('Sailing').nearestDockIsland?.name==='Home Beach');
  await page.waitForTimeout(600);
  const hull=await page.evaluate(()=>{
    const s=(window as any).game.scene.getScene('Sailing');
    return [s.shipData.spriteIndex,s.ship.texture.key];
  });
  console.log('Hull after a delayed preview',hull,'requests',count);
  expect(hull[0]).toBe(0);
  expect(hull[1]).toMatch(/ship-00$/);
  await tap([1202,642]); await ready('Beach');
  await tap([112,57]);
  await page.waitForFunction(()=>(window as any).game.scene.getScene('Beach').shipOverlay?.getByName('fleet-ship-0'));
  await page.waitForFunction(()=>(window as any).game.scene.getScene('Beach').shipOverlay.list.filter((o:any)=>o.type==='Image').length===4);
  check();
});
