import { FISH_SPECIES } from '../src/data/fish-db';
import { FISH_SPRITE_DB } from '../src/data/fish-sprite-db';
import { getTypeEffectiveness } from '../src/data/type-chart';
import { MOVES } from '../src/data/move-db';
import { STORM_POOL } from '../src/data/storm-reef';
import { expect, test, type Page } from '@playwright/test';

// This browser game does not otherwise require the Node type package.
declare const process: { env: { VOYAGE_URL?: string; SHOTS?: string } };

const base = process.env.VOYAGE_URL || 'http://localhost:3000/';
const action = [1202, 642] as const;
const boost = [1202, 522] as const;
type Point = readonly [number, number];

test.use({ hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 }, deviceScaleFactor: 2 });
test.setTimeout(120_000);

// Input goes through the actual scaled canvas. Only read public game state to
// synchronise with the physics loop, never teleport or call a scene method.
async function voyage(page: Page) {
  page.setDefaultTimeout(18000);
  const errors: string[] = [];
  page.on('pageerror', e => { console.error(e); errors.push(e.message); });
  page.on('console', m => {
    if (m.type() === 'error' || /texture .*not found|missing texture/i.test(m.text())) errors.push(m.text());
  });
  await page.goto(base);
  const ready = (scene: string) => page.waitForFunction(key => {
    const s = (window as any).game?.scene?.getScene(key);
    return s?.sys?.isActive() && (key === 'MainMenu' ?
      s.children.list.some((c: any) => c.text === 'New Game' && c.alpha > .8) : s.ready);
  }, scene);
  await ready('MainMenu');
  const cdp = await page.context().newCDPSession(page);
  async function point([x,y]: Point) {
    const rect = await page.locator('#game-shell canvas:not(#game-canvas)').boundingBox();
    if (!rect) throw Error('Missing Phaser canvas');
    return { x: rect.x + x * rect.width / 1280, y: rect.y + y * rect.height / 720 };
  }
  const tap = async (p: Point) => {
    const { x,y } = await point(p);
    await page.touchscreen.tap(x,y);
  };
  const touch = async (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', ...points: Point[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: await Promise.all(points.map(async (p,id) => ({ ...await point(p), id: id+1 }))) });
  const end = () => touch('touchEnd');
  const drag = async (to: Point, fast = false) => {
    const fingers = fast ? [boost] : [];
    await touch('touchStart', [265,510], ...fingers);
    await touch('touchMove', to, ...fingers);
  };
  const check = () => expect(errors).toEqual([]);
  const shot = async (name: string) => {
    if (process.env.SHOTS) await page.screenshot({path: `${process.env.SHOTS}/${name}.png`, scale:'css'});
  };
  async function setSail() {
    await tap([640,374]);
    await ready('Beach');
    await drag([174,510]);
    await page.waitForFunction(() => (window as any).game.scene.getScene('Beach').player.x < 452);
    await end();
    await shot('beach');
    await tap([1142,642]); // just beyond the action button's radius
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => (window as any).game.scene.getScene('Beach').starterPickerOpen)).toBe(false);
    await tap(action);
    await page.waitForFunction(() => (window as any).game.scene.getScene('Beach').starterPickerOpen);
    await tap([640,130]); // backdrop must not select the middle starter
    await shot('starter');
    expect(await page.evaluate(() => (window as any).game.registry.get('party'))).toHaveLength(0);
    await tap([710,476]); // lower right of Tidecrawler's card
    await page.waitForFunction(() => (window as any).game.registry.get('hasRod'));
    expect(await page.evaluate(() => (window as any).game.registry.get('party')[0].nickname)).toBe('Tidecrawler');
    for (let i=0; i<8 && await page.evaluate(() => (window as any).game.scene.getScene('Beach').dlgOpen); i++) {
      await tap([600,400]);
      await page.waitForTimeout(100);
    }
    await tap([112,57]);
    await page.waitForFunction(() => (window as any).game.scene.getScene('Beach').shipOpen);
    await tap([578,646]);
    expect(await page.evaluate(() => (window as any).game.scene.getScene('Beach').shipPage)).toBe(1);
    await tap([216,646]);
    await tap([230,400]);
    await shot('ship');
    await tap([936,646]);
    await ready('Sailing');
    await page.waitForFunction(() => (window as any).game.scene.getScene('Sailing').nearestDockIsland?.name === 'Home Beach');
  }
  return { ready, tap, touch, end, drag, check, setSail, shot };
}

test('mobile voyage from New Game through the home dock, shore battle, catch and Continue', async ({page}) => {
  const {ready,tap,touch,end,drag,check,setSail,shot} = await voyage(page);
  await setSail();
  await page.waitForTimeout(550);
  await shot('departure');
  expect(await page.evaluate(() => {
    const s = (window as any).game.scene.getScene('Sailing');
    const home = s.islandNameLabels.find((entry:any) => entry.isl.name === 'Home Beach');
    return [Math.abs(home.text.y - s.ship.y) > 50, s.target.x, s.target.y, s.berthMarker.visible];
  })).toEqual([true,770,600,true]);
  for (const name of ['Home Beach','Coral Atoll']) {
    await tap([640,30]);
    await page.waitForFunction(n=>(window as any).game.scene.getScene('Sailing').destination.name===n,name);
  }
  await drag([265,420],true);
  await page.waitForFunction(() => (window as any).game.scene.getScene('Sailing').ship.y < 3300);
  await shot('sea');
  const activeTouches = () => page.evaluate(() => (window as any).game.input.pointers
    .filter((p:any) => p.id>0 && p.active).length);
  const controls = () => page.evaluate(() => {
    const s = (window as any).game.scene.getScene('Sailing');
    return [s.mobileInput.isBoostHeld(), s.mobileInput.getMovementVector().y, !!s.nearestDockIsland];
  });
  expect(await controls()).toEqual([true,-1,false]);
  await touch('touchCancel');
  await expect.poll(controls).toEqual([false,0,false]);
  await drag([265,420],true);
  await expect.poll(controls).toEqual([true,-1,false]);
  await expect.poll(activeTouches).toBe(2);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect.poll(activeTouches).toBe(0);
  await expect.poll(controls).toEqual([false,0,false]);
  await end();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await drag([265,420],true);
  await expect.poll(controls).toEqual([true,-1,false]);
  await page.setViewportSize({width:390,height:844});
  await page.waitForFunction(() => (window as any).game.isPaused);
  await expect.poll(controls).toEqual([false,0,false]);
  await expect.poll(activeTouches).toBe(0);
  await end();
  await page.setViewportSize({width:844,height:390});
  await page.waitForFunction(() => !(window as any).game.isPaused);
  await expect.poll(controls).toEqual([false,0,false]);
  await drag([265,604],true);
  await expect.poll(controls).toEqual([true,1,false]);
  await page.waitForFunction(() => (window as any).game.scene.getScene('Sailing').nearestDockIsland?.name === 'Home Beach');
  await end();
  await tap(action);
  await ready('Beach');
  await drag([265,600]);
  await page.waitForFunction(() => (window as any).game.scene.getScene('Beach').player.y >= 502);
  await end();
  await tap(action);
  await page.waitForFunction(() => {
    const s = (window as any).game.scene.getScene('Beach');
    return s.fishingPhase === 'bite' && s.fishingMarkerX - s.fishingZone.x > 16;
  });
  await tap(action);
  await ready('Battle');
  await page.waitForTimeout(480);
  await shot('battle');
  await tap([845,604]); // right of centre in first move
  await page.waitForFunction(() => (window as any).game.scene.getScene('Battle').phase !== 'player_pick');
  await page.waitForFunction(() => (window as any).game.scene.getScene('Battle').phase === 'player_pick');
  // Only pin the net roll so the save check is reproducible for every wild fish.
  await page.evaluate(() => {
    const random = Math.random;
    Math.random = () => .10;
    setTimeout(() => { Math.random = random; }, 500);
  });
  await tap([415,686]);
  await ready('Beach');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('corsair-catch-save') || '{}'));
  expect(saved.party).toHaveLength(2);
  expect(saved.hasRod).toBe(true);
  await page.reload();
  await ready('MainMenu');
  await tap([640,346]);
  await ready('Beach');
  expect(await page.evaluate(() => (window as any).game.registry.get('party'))).toEqual(saved.party);
  check();
});


test('portrait pause, blocked map and audio, and a pre-upgrade save', async ({page}) => {
  const errors: string[] = [];
  const requests: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', req => requests.push(new URL(req.url()).pathname));
  let releaseMap!: () => void;
  const gate = new Promise<void>(resolve => { releaseMap = resolve; });
  await page.route('**/maps/beach1bounds.tmx', async route => { await gate; await route.continue(); });
  await page.route('**/music_and_fx/**', route => route.abort());
  const oldSave = {
    playerX: 450, playerY: 460, playtime: 130, savedAt: 1, hasRod: true, starterChosen: true,
    collectedItems: ['wood'], inventory: { wood: 7, bait: 3 },
    party: [{ nickname:'Veteran', uid:'old1', speciesId:5, level:8, xp:40, moves:['tackle'],
      maxHp:62, currentHp:37, iv:{hp:10,attack:8,defense:8,speed:8} }],
  };
  await page.addInitScript(save => localStorage.setItem('corsair-catch-save',JSON.stringify(save)), oldSave);
  await page.setViewportSize({width:390,height:844});
  await page.goto(base);
  await expect(page.locator('#rotate-prompt')).toBeVisible();
  await page.setViewportSize({width:844,height:390});
  await expect(page.locator('#rotate-prompt')).toBeHidden();
  await page.waitForFunction(() => (window as any).game?.scene?.getScene('MainMenu')?.sys.isActive());
  expect(requests.filter(r => r.includes('music_and_fx') || /beach[23]bounds/.test(r))).toEqual([]);
  const rect = await page.locator('canvas:not(#game-canvas)').boundingBox();
  if (!rect) throw Error('canvas');
  await page.touchscreen.tap(rect.x+rect.width*.5, rect.y+rect.height*.48);
  await page.waitForFunction(() => (window as any).game.scene.getScene('MainMenu').children.list.some((c:any) => c.text?.startsWith('Preparing')));
  releaseMap();
  await page.waitForFunction(() => (window as any).game.scene.getScene('Beach').ready);
  await page.waitForTimeout(450);
  const state = await page.evaluate(() => {
    const game = (window as any).game;
    const beach = game.scene.getScene('Beach');
    return [game.registry.get('party'),game.registry.get('inventory'),game.registry.get('hasRod'),
      game.registry.get('collectedItems'),beach.starterPicked,beach.enemies.length,beach.player.x];
  });
  expect(state).toEqual([oldSave.party,oldSave.inventory,true,['wood'],true,2,450]);
  await page.setViewportSize({width:390,height:844});
  await page.waitForFunction(() => (window as any).game.isPaused);
  await page.setViewportSize({width:844,height:390});
  await page.waitForFunction(() => !(window as any).game.isPaused);
  expect(errors).toEqual([]);
});


test.describe('Desktop', () => {
  test.use({ isMobile:false, hasTouch:false, viewport:{width:1280,height:720}, deviceScaleFactor:1 });

  test('keyboard chest, ship picker, boosted sailing and return', async ({page}) => {
    const {ready,check} = await voyage(page);
    const key = async (code: string) => {
      await page.keyboard.down(code);
      await page.waitForTimeout(90);
      await page.keyboard.up(code);
      await page.waitForTimeout(65);
    };
    await key('Enter');
    await ready('Beach');
    await page.keyboard.down('a');
    await page.waitForFunction(() => (window as any).game.scene.getScene('Beach').player.x < 455);
    await page.keyboard.up('a');
    await key('Space');
    await key('1');
    await page.waitForFunction(() => (window as any).game.registry.get('hasRod'));
    await key('Escape');
    await key('p');
    await key('Space');
    await ready('Sailing');
    await page.keyboard.down('Shift');
    await page.keyboard.down('w');
    await page.waitForFunction(() => (window as any).game.scene.getScene('Sailing').ship.y < 3310);
    await page.keyboard.up('w');
    await page.keyboard.up('Shift');
    await key('Escape');
    await ready('Beach');
    expect(await page.evaluate(() => (window as any).game.registry.get('party')[0].nickname)).toBe('Emberkoi');
    check();
  });

  test('keyboard defeat returns to safety without granting a crest', async ({page}) => {
    // A deliberately fragile save makes the loss branch reproducible.
    await page.addInitScript(() => localStorage.setItem('corsair-catch-save',JSON.stringify({
      playerX:62,playerY:460,playtime:20,savedAt:1,hasRod:true,starterChosen:true,
      collectedItems:[],inventory:{},fishCaughtTotal:1,stormReef:{landedCatch:true,badge:false},
      party:[{nickname:'Minnow',uid:'test-loss',speciesId:5,level:1,xp:0,moves:['tackle'],
        maxHp:2,currentHp:2,iv:{hp:1,attack:1,defense:1,speed:1}}],
    })));
    const {ready,check} = await voyage(page);
    page.setDefaultTimeout(35000);
    const key = (code: string) => page.keyboard.press(code,{delay:100});
    await key('Enter');
    await ready('Beach');
    await key('p');
    await page.waitForFunction(() => (window as any).game.scene.getScene('Beach').shipOpen);
    await key('Space');
    await ready('Sailing');
    await page.keyboard.down('Shift');
    await page.keyboard.down('d');
    await page.waitForFunction(() => (window as any).game.scene.getScene('Sailing').ship.x>=767);
    await page.keyboard.up('d');
    await page.keyboard.down('w');
    await page.waitForFunction(() => (window as any).game.scene.getScene('Sailing').nearestDockIsland?.name==='Storm Reef');
    await page.keyboard.up('w');
    await page.keyboard.up('Shift');
    await key('Space');
    await ready('StormReef');
    await key('Space');
    await page.waitForFunction(() => (window as any).game.scene.getScene('StormReef').mode==='cast');
    await key('Escape');
    await page.keyboard.down('d');
    await page.waitForFunction(() => (window as any).game.scene.getScene('StormReef').player.x>855);
    await page.keyboard.up('d');
    await key('Space');
    await page.waitForFunction(() => (window as any).game.scene.getScene('StormReef').mode==='challenge');
    await key('Space');
    await ready('Battle');
    for (let i=0;i<8;i++) {
      await page.waitForFunction(() => {
        const s = (window as any).game.scene.getScene('Battle');
        return !s.sys.isActive() || s.phase==='player_pick';
      });
      if (await page.evaluate(() => !(window as any).game.scene.getScene('Battle').sys.isActive())) break;
      await key('Space');
      await page.waitForFunction(() => (window as any).game.scene.getScene('Battle').phase!=='player_pick');
    }
    await ready('Beach');
    const state = await page.evaluate(() => {
      const game = (window as any).game;
      const save = JSON.parse(localStorage.getItem('corsair-catch-save') || '{}');
      return [game.scene.getScene('Beach').spawnFrom, game.scene.getScene('StormReef').sys.isPaused(),
        game.registry.get('stormReef').badge, save.stormReef.badge, game.registry.get('party')[0].currentHp];
    });
    expect(state).toEqual(['whiteout',false,false,false,1]);
    check();
  });
});

test('Storm Reef from a fresh save through all three rivals and a persistent crest', async ({page}) => {
  test.setTimeout(270_000);
  const {ready,tap,end,drag,check,setSail,shot} = await voyage(page);
  page.setDefaultTimeout(32000);
  const mode = (value: string) => page.waitForFunction(m => (window as any).game.scene.getScene('StormReef').mode === m, value);
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('corsair-catch-save') || '{}'));
  await setSail();
  await drag([365,510],true);
  await page.waitForFunction(() => (window as any).game.scene.getScene('Sailing').ship.x >= 767);
  await end();
  await drag([265,410],true);
  await page.waitForFunction(() => {
    const s = (window as any).game.scene.getScene('Sailing');
    return s.ship.y <= 618 && s.nearestDockIsland?.name === 'Storm Reef';
  });
  await end();
  await shot('reef-dock');
  await tap(action);
  await ready('StormReef');
  await page.waitForTimeout(450);
  await shot('pier');
  await tap(action);
  await mode('cast');
  await tap([112,58]); // cancel casting, without leaving the landing or earning a catch
  await mode('pier');
  expect((await saved()).stormReef?.landedCatch).toBeFalsy();
  for (let i=0; i<6; i++) {
    const previous = await saved();
    await tap(action);
    await mode('bite');
    if (i===0) await shot('bite');
    await page.waitForFunction(() => {
      const s = (window as any).game.scene.getScene('StormReef');
      return s.mode==='bite' && Math.abs(s.marker.x-s.zone)<42;
    });
    await tap(action);
    await mode('result');
    if (i===0) await shot('catch');
    const save = await saved();
    expect(save.stormReef).toEqual({landedCatch:true,badge:false});
    expect(save.party).toHaveLength(Math.min(i+2,6));
    if (i===5) expect(save.party).toEqual(previous.party); // release safely when full
    expect(STORM_POOL.fishPool.map(f=>f.textureKey)).toContain(save.party.at(-1).speciesId);
    await tap([640,240]);
    await mode('pier');
  }
  await drag([365,510]);
  await page.waitForFunction(() => (window as any).game.scene.getScene('StormReef').player.x > 850);
  await end();
  await tap(action);
  await mode('challenge');
  await shot('challenge');
  await tap([482,303]);
  await mode('pier');
  await tap(action);
  await mode('challenge');
  await tap([798,303]);
  await ready('Battle');
  await page.waitForTimeout(480);
  await shot('corsair');
  const seen = new Set<number>();
  for (let turn=0; turn<65; turn++) {
    await page.waitForFunction(() => {
      const s = (window as any).game.scene.getScene('Battle');
      return !s.sys.isActive() || s.phase === 'player_pick';
    });
    const battle = await page.evaluate(() => {
      const s = (window as any).game.scene.getScene('Battle');
      if (!s.sys.isActive()) return null;
      return { boss:s.isBoss, index:s.enemyPartyIndex, ...s.state, buttons:s.moveButtons.map((b:any)=>[b.x,b.y]) };
    });
    if (!battle) break;
    expect(battle.boss).toBe(true);
    seen.add(battle.index);
    const type = (id: string | number) => FISH_SPECIES.find(f=>f.id===Number(id))?.type ??
      FISH_SPRITE_DB.find(f=>f.textureKey===id)?.type ?? 'Normal';
    const ours = type(battle.playerFish.speciesId);
    const theirs = type(battle.enemyFish.speciesId);
    const moves = (battle.playerFish.moves as string[]).filter(id=>MOVES[id]).slice(0,4);
    const scores = moves.map(id => {
      const m = MOVES[id];
      return battle.movePP[id] > 0 ?
        m.power * m.accuracy * getTypeEffectiveness(m.type,theirs) * (m.type===ours ? 1.5 : 1) : -1;
    });
    const choice = scores.indexOf(Math.max(...scores));
    console.log(turn, battle.playerFish.nickname, battle.playerFish.currentHp, moves[choice],
      battle.enemyFish.nickname, battle.enemyFish.currentHp);
    await tap(battle.buttons[choice]);
    await page.waitForFunction(() => (window as any).game.scene.getScene('Battle').phase !== 'player_pick');
  }
  expect([...seen]).toEqual([0,1,2]);
  await ready('StormReef');
  await mode('result');
  const win = await saved();
  expect(win.stormReef).toEqual({landedCatch:true,badge:true});
  expect(win.party).toHaveLength(6);
  expect(win.fishCaughtTotal).toBe(6);
  await shot('crest');
  await tap([640,240]);
  await mode('pier');
  await tap([112,58]);
  await ready('Sailing');
  await page.waitForFunction(() => {
    const s = (window as any).game.scene.getScene('Sailing');
    return s.nearestDockIsland?.name==='Storm Reef' && s.crest?.visible;
  });
  await page.waitForTimeout(600);
  await shot('return');
  await tap([115,100]); // 5px beyond BACK at a nonzero camera offset
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => (window as any).game.scene.getScene('Sailing').transitioning)).toBe(false);
  await tap([60,100]);
  await ready('Beach');
  await page.reload();
  await ready('MainMenu');
  await tap([640,346]);
  await ready('Beach');
  const restored = await page.evaluate(() => {
    const r = (window as any).game.registry;
    return [r.get('stormReef'), r.get('party'), r.get('fishCaughtTotal')];
  });
  expect(restored).toEqual([win.stormReef,win.party,win.fishCaughtTotal]);
  await page.waitForTimeout(600);
  await shot('restored');
  await page.reload();
  await ready('MainMenu');
  await tap([640,454]);
  await ready('Beach');
  expect(await page.evaluate(() => (window as any).game.registry.get('stormReef'))).toBeUndefined();
  check();
});
