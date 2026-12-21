import { expect, test, type Page } from '@playwright/test';
import charts from '../src/data/coast-backup.json' with {type:'json'};
declare const process: {env:{VOYAGE_URL?:string; SHOTS?:string}};
const url = process.env.VOYAGE_URL || 'http://localhost:3000/';
const slot = 'corsair-catch-save';
const legacy = {
  party:[{speciesId:5,nickname:'Veteran',uid:'old',level:9,xp:40,currentHp:53,maxHp:62,
    moves:['tackle'],iv:{hp:10,attack:8,defense:8,speed:8}}],
  collectedItems:['wood'], inventory:{bait:4}, fishCaughtTotal:9, playtime:119, stormReef:{landedCatch:true,badge:true},
};
test.setTimeout(240000);
test.use({viewport:{width:960,height:540}});
async function begin(page: Page, fixture?: object) {
  page.setDefaultTimeout(35000);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  if (fixture) await page.addInitScript(data => {
    if (!localStorage.getItem('corsair-catch-save')) localStorage.setItem('corsair-catch-save', JSON.stringify(data));
  },{...legacy,...fixture});
  const key = async (key:string) => {
    await page.keyboard.down(key); await page.waitForTimeout(120);
    await page.keyboard.up(key); await page.waitForTimeout(100);
  };
  const ready = (name: string) => page.waitForFunction(k => {
    const scene = (window as any).game?.scene.getScene(k);
    return scene?.sys.isActive() && (k==='MainMenu' ? scene.children.list.some((c:any)=>c.text==='New Game' && c.alpha>.8) : scene.ready);
  },name);
  const start = async (name:string) => {
    await ready('MainMenu'); await key('Enter'); await ready(name);
  };
  const reload = async (name:string) => { await page.reload(); await start(name); };
  const shot = async (name:string) => {
    if (process.env.SHOTS) {
      await page.waitForTimeout(500);
      await page.screenshot({path:`${process.env.SHOTS}/${name}.png`,scale:'css'});
    }
  };
  const hold = async (button:string, until:()=>Promise<unknown>) => {
    await page.keyboard.down(button);
    try { await until(); } finally { await page.keyboard.up(button); }
  };
  const map = () => page.evaluate(() => (window as any).game.scene.getScenes(true)[0].tmx);
  const check = () => expect(errors).toEqual([]);
  await page.goto(url);
  await start(fixture && 'position' in fixture ? (fixture as any).position.scene : 'Beach');
  return { key,ready,hold,shot,map,reload,check };
}

for (const fallback of [false,true]) test(`both coasts, pier and cove casts, walk back across both exits • fallback ${fallback}`,async ({page}) => {
  // Legacy position just inside the eastern path. Every transition and cast uses real controls.
  if (fallback) await page.route('**/maps/*.tmx', r => r.fulfill({body:'<map/>',contentType:'text/xml'}));
  const {key,ready,hold,shot,map,reload,check} = await begin(page,{playerX:1195,playerY:460});
  expect(await map()).toEqual(charts[1]);
  async function cross(from:string, button:string, to:string) {
    await hold(button,()=>page.waitForFunction(k=>{
      const s=(window as any).game.scene.getScene(k);
      return s.sceneTransitioning || s.sailTransitioning;
    },from));
    await ready(to);
    await page.waitForTimeout(300);
  }
  await cross('Beach','d','Beach2');
  expect(await map()).toEqual(charts[2]);
  await hold('d',()=>page.waitForFunction(()=>(window as any).game.scene.getScene('Beach2').player.x >= 1170));
  await shot('east-pier');
  await key('Space');
  await page.waitForFunction(()=>(window as any).game.scene.getScene('Beach2').isFishing);
  await reload('Beach2');
  expect(await page.evaluate(()=>(window as any).game.scene.getScene('Beach2').player.x)).toBeGreaterThan(1150);
  await cross('Beach2','a','Beach');
  expect(await page.evaluate(()=>(window as any).game.scene.getScene('Beach').player.x)).toBe(1190);
  // Take the high trail above the crabs and crate. Move west of the stack first.
  await hold('a',()=>page.waitForFunction(()=>(window as any).game.scene.getScene('Beach').player.x<1000));
  await hold('w',()=>page.waitForFunction(()=>(window as any).game.scene.getScene('Beach').player.y<337));
  await cross('Beach','a','Beach3');
  expect(await map()).toEqual(charts[3]);
  await hold('s',()=>page.waitForFunction(()=>(window as any).game.scene.getScene('Beach3').player.y>551));
  await key('Space');
  await page.waitForFunction(()=>(window as any).game.scene.getScene('Beach3').isFishing);
  await reload('Beach3');
  await shot('west-cove');
  await cross('Beach3','d','Beach');
  expect(await page.evaluate(()=>(window as any).game.scene.getScene('Beach').player.x)).toBe(62);
  check();
});

test('a fresh captain sails to every marked port, resumes at sea and on the pier, and docks at home',async ({page})=>{
  const {key,ready,hold,reload,shot,check} = await begin(page);
  await key('p'); await key('Space'); await ready('Sailing');
  await page.waitForFunction(()=>(window as any).game.scene.getScene('Sailing').nearestDockIsland);
  const go = async (axis:'x'|'y',goal:number)=>{
    const start = await page.evaluate(a=>(window as any).game.scene.getScene('Sailing').ship[a],axis);
    const dir = Math.sign(goal-start);
    if (Math.abs(goal-start)<15) return;
    await page.keyboard.down('Shift');
    await hold(axis==='x' ? dir>0?'d':'a' : dir>0?'s':'w', ()=>page.waitForFunction(([a,g,d])=>{
      const value = (window as any).game.scene.getScene('Sailing').ship[a];
      return (value-Number(g))*Number(d)>=-5;
    },[axis,goal,dir]));
    await page.keyboard.up('Shift');
  };
  const visit = async (name:string, x:number,y:number, resume=false) => {
    for (let i=0;i<6;i++) {
      if (await page.evaluate(()=>(window as any).game.scene.getScene('Sailing').destination.name)===name) break;
      await key('q');
    }
    expect(await page.evaluate(()=>(window as any).game.scene.getScene('Sailing').target)).toEqual({x,y});
    await go('x',x); await go('y',y);
    const near = () => page.waitForFunction(n=>(window as any).game.scene.getScene('Sailing').nearestDockIsland?.name===n,name);
    await near(); await key('Space');
    if (name==='Home Beach') return ready('Beach');
    await ready('StormReef');
    if (resume) await reload('StormReef');
    expect(await page.evaluate(()=>(window as any).game.registry.get('port'))).toBe(name);
    await shot(name.split(' ')[0]);
    await key('Escape'); await ready('Sailing'); await near();
  };
  await go('x',1510);
  await reload('Sailing');
  expect(await page.evaluate(()=>(window as any).game.scene.getScene('Sailing').ship.x)).toBeGreaterThan(1480);
  await visit('Treasure Cove',3250,2800,true);
  await visit('Skull Island',3020,800);
  await go('x',1460); await go('y',1340); // south of Coral's land mass
  await visit('Coral Atoll',1800,1340);
  await visit('Storm Reef',770,600);
  await go('y',1100); // clear the reef before turning west
  await visit('Home Beach',400,3440);
  await reload('Beach');
  expect(await page.evaluate(()=>(window as any).game.registry.get('party')[0].nickname)).toBe('Tidecrawler');
  check();
});

test('invalid beach position preserves a legacy crew, inventory and crest',async ({page})=>{
  const {check} = await begin(page,{playerX:-801,playerY:9841});
  const save = await page.evaluate(k=>JSON.parse(localStorage.getItem(k)!),slot);
  expect(save).toMatchObject({...legacy,playtime:expect.any(Number),playerX:640,playerY:460,starterChosen:true});
  check();
});

test('sailing recovery avoids land and respects hull bounds and camera limits',async ({page})=>{
  const {hold,check} = await begin(page,{playerX:62,playerY:460,position:{scene:'Sailing',x:600,y:600}});
  const state = ()=>page.evaluate(()=>{
    const s=(window as any).game.scene.getScene('Sailing');
    return [s.ship.x,s.ship.y,s.cameras.main.scrollX,s.cameras.main.scrollY];
  });
  expect((await state()).slice(0,2)).toEqual([400,3440]);
  await page.keyboard.down('Shift');
  await hold('a',()=>page.waitForFunction(()=>(window as any).game.scene.getScene('Sailing').ship.x<=32));
  await hold('s',()=>page.waitForFunction(()=>(window as any).game.scene.getScene('Sailing').ship.y>=3968));
  await page.keyboard.up('Shift');
  await page.waitForTimeout(500);
  expect(await state()).toEqual([32,3968,0,3280]);
  check();
});
