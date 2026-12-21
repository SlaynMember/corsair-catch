import { expect, test, type Page } from '@playwright/test';
import { voyage } from './controls';

test.setTimeout(70000);

async function score(page: Page, key: 'main' | 'battle') {
  // Inspect every playing instance. sound.get(key) would miss a duplicate.
  await expect.poll(() => page.evaluate(() => {
    const sm = (window as any).game.sound;
    return sm.sounds.filter((s: any) => s.key.startsWith('bgm-') && s.isPlaying)
      .map((s: any) => [s.key, s.loop, Math.round(100 * s.volume)]);
  }), {timeout:8000}).toEqual([['bgm-' + key,true,key === 'main' ? 45 : 40]]);
}

test('a slow battle download keeps the previous score until the switch, skip gives it back', async ({page}) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/beach-wave-battle.mp3', async route => { await gate; await route.continue(); });
  const {ready,check} = await voyage(page);
  const press = (key:string) => page.keyboard.press(key,{delay:70});
  await press('Enter'); await ready('Beach'); await score(page,'main');
  await page.keyboard.down('a');
  await page.waitForFunction(() => (window as any).game.scene.getScene('Beach').player.x < 550);
  await page.keyboard.up('a'); await press('Space');
  await page.waitForFunction(() => (window as any).game.scene.getScene('Beach').starterPickerOpen);
  await press('2'); await page.waitForTimeout(450); await press('Space'); await ready('Battle');
  try {
    expect(await page.evaluate(() => (window as any).game.sound.get('bgm-main').isPlaying)).toBe(true);
  } finally { release(); }
  await score(page,'battle');
  const pausedAt = await page.evaluate(() => (window as any).game.sound.get('bgm-main').seek);
  await press('Escape'); await ready('Beach'); await score(page,'main');
  expect(await page.evaluate(() => (window as any).game.sound.get('bgm-main').seek)).toBeGreaterThanOrEqual(pausedAt);
  check();
});

test.describe('Landscape sound controls', () => {
  test.use({hasTouch:true,isMobile:true,viewport:{width:667,height:375},deviceScaleFactor:2});
  test('a real practice win releases the battle loop through fishing, sailing and returning', async ({page}) => {
    const {ready,tap,drag,end,check} = await voyage(page);
    await tap([640,374]); await ready('Beach'); await score(page,'main');
    await drag([165,510]);
    await page.waitForFunction(() => (window as any).game.scene.getScene('Beach').player.x < 550);
    await end(); await page.waitForTimeout(130); await tap([1202,642]);
    await page.waitForFunction(() => (window as any).game.scene.getScene('Beach').starterPickerOpen);
    await tap([640,390]); await page.waitForTimeout(450); await tap([1202,642]);
    await ready('Battle'); await score(page,'battle'); await page.waitForTimeout(240);
    for (let i=0; i<8; i++) {
      const raised=await page.evaluate(()=>(window as any).game.scene.getScene('Battle').children.getByName('spar-cue').text==='Claw raised');
      await tap([raised?886:486,618]);
      await page.waitForFunction(() => (window as any).game.scene.getScene('Battle').phase!=='player_pick');
      await page.waitForFunction(() => {
        const g=(window as any).game;
        return g.scene.isActive('Beach') || g.scene.getScene('Battle').phase==='player_pick';
      });
      if (await page.evaluate(() => (window as any).game.scene.isActive('Beach'))) break;
    }
    await ready('Beach'); await score(page,'main');
    expect(await page.evaluate(() => (window as any).game.registry.get('lesson'))).toBe('fish');
    await page.waitForTimeout(450); await drag([265,610]);
    await page.waitForFunction(() => (window as any).game.scene.getScene('Beach').player.y > 508);
    await end(); await page.waitForTimeout(140); await tap([1202,642]);
    await page.waitForFunction(()=>(window as any).game.scene.getScene('Beach').fishingPhase==='bite');
    await tap([1202,642]);
    await page.waitForFunction(() => {
      const s=(window as any).game.scene.getScene('Beach');
      return s.fishingPhase==='reel' && Math.abs(s.fishingMarkerX-s.fishingZone.x)<40;
    });
    await tap([1202,642]);
    await page.waitForFunction(() => (window as any).game.scene.getScene('Beach').haul);
    await score(page,'main');
    await page.waitForTimeout(350); await tap([481,503]);
    await page.waitForFunction(() => (window as any).game.registry.get('fishCaughtTotal')===1);
    await page.waitForTimeout(450); await tap([112,57]); await tap([1054,630]);
    await ready('Sailing'); await score(page,'main');
    await page.waitForTimeout(560); await tap([1202,642]); await ready('Beach'); await score(page,'main');
    check();
  });
  test('actual VOL toggles, registry, dock, reload and Continue agree', async ({page}) => {
    const {ready,tap,check} = await voyage(page);
    const state = () => page.evaluate(() => {
      const g=(window as any).game;
      const button=g.scene.getScene('Beach').children.list.find((c:any)=>c.getData?.('volHint'));
      return [g.sound.mute, g.registry.get('muted'), button?.getData('volHint').text];
    });
    const mute = async (value:boolean) => {
      await tap([1058,58]);
      await expect.poll(state).toEqual([value,value,value?'MUTE':'VOL']);
    };
    await tap([640,374]); await ready('Beach'); await score(page,'main');
    await mute(true); await mute(false);
    await tap([112,57]); await tap([1054,630]); await ready('Sailing');
    await page.waitForTimeout(560); await tap([1202,642]); await ready('Beach');
    await expect.poll(state).toEqual([false,false,'VOL']);
    await mute(true); await page.reload(); await ready('MainMenu');
    await tap([640,346]); await ready('Beach'); await score(page,'main');
    await expect.poll(state).toEqual([true,true,'MUTE']);
    await mute(false); check();
  });
});

