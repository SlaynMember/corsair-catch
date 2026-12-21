import { expect, test, type Page } from '@playwright/test';
import { voyage } from './controls';

test.setTimeout(90000);
async function controls(page: Page, touch: boolean) {
  const {ready, tap, drag, end, shot, check} = await voyage(page);
  const press = async (key:string,x:number,y:number) => {
    if (touch) await tap([x,y]);
    else {
      await page.keyboard.down(key);
      await page.waitForTimeout(120);
      await page.keyboard.up(key);
    }
    await page.waitForTimeout(160);
  };
  const resume = async (scene:string) => {
    await ready('MainMenu');
    await press('Enter',640,346);
    await ready(scene);
    await page.waitForTimeout(550);
  };
  const photo = (name:string) => shot(`${touch?'touch':'desktop'}-${name}`);
  const measure = async (scene:string,id:string) => {
    const result = await page.evaluate(({scene,id})=>{
      const s=(window as any).game.scene.getScene(scene);
      const target = ['wood','rope','bait','bottle'].includes(id) ? s.groundItems.find((i:any)=>i.id===id).container
        : id==='duel' ? s.duelContainer : id==='barnaby' ? s.uncleContainer : s.chestContainer;
      const hint=s.children.getByName('shore-prompt');
      const b=target.getBounds(), h=hint.getBounds(), cam=s.cameras.main;
      if (id==='duel') {
        const sprite=s.duelPirateA.getBounds();
        b.y=sprite.y+sprite.height*4/32;
        b.height=sprite.height*23/32;
      } else if (id==='barnaby') {
        const sprite=s.uncleSprite.getBounds();
        b.y=sprite.y+sprite.height*3/32;
        b.height=sprite.height*21/32;
      }
      const side=h.top>=b.bottom?'below':'above';
      const gap=(side==='above'?b.y-h.bottom:h.top-b.bottom)*cam.zoom;
      // At an edge the long bottle label slides horizontally to stay in view.
      const obscured=h.contains(s.player.x,s.player.y);
      const overlapsName=s.children.list.some((c:any)=>c.visible && c!==hint && c.text &&
        c.getBounds().left < h.right && c.getBounds().right > h.left &&
        c.getBounds().top < h.bottom && c.getBounds().bottom > h.top);
      const crate=s.children.list.find((c:any)=>c.texture?.key==='env-crate-stack');
      return {id:hint.getData('target'), text:hint.text, visible:hint.visible, gap,side,obscured,overlapsName,
        behindCrate:id==='bottle' && (!crate || crate.depth>=target.depth),
        cssGap:gap*s.game.canvas.getBoundingClientRect().width/1280,
        centered:Math.abs(h.centerX-b.centerX)<1, inside:cam.worldView.contains(h.x,h.y) &&
          cam.worldView.contains(h.right,h.bottom)};
    },{scene,id});
    console.log(scene,JSON.stringify(result));
    expect(result).toMatchObject({id,visible:true,inside:true,obscured:false,overlapsName:false,behindCrate:false});
    if (id!=='bottle') expect(result.centered).toBe(true);
    if (id==='chest') expect(result.side).toBe('above');
    if (id==='duel') expect(result.side).toBe('below');
    expect(result.gap).toBeCloseTo(6,1);
    if (touch) expect(result.text).not.toContain('SPACE');
    else expect(result.text).toContain('SPACE');
    return result.text;
  };
  const fleet = async (n:number,cursor:number,ship:number) => {
    const result=await page.evaluate(()=>{
      const s=(window as any).game.scene.getScene('Beach'), ui=s.shipOverlay;
      const names=ui.list.filter((o:any)=>o.name?.startsWith('fleet-name-'));
      const bounds=ui.list.every((o:any)=>{
        const b=o.getBounds();
        return b.x>=0 && b.right<=1280 && b.y>=0 && b.bottom<=720;
      });
      const titles=names.every((t:any)=>{
        const b=t.getBounds(), card=ui.getByName(t.name.replace('name','ship')).getBounds();
        return card.left<b.left && card.right>b.right && card.top<b.top && card.bottom>b.bottom;
      });
      const active=ui.getByName('fleet-ship-'+s.shipCursor);
      const targetH=Math.min(...['prev','next','back','depart'].map(k=>
        ui.getByName('fleet-'+k).input.hitArea.height))*s.game.canvas.getBoundingClientRect().width/1280;
      return {page:s.shipPage, cursor:s.shipCursor, ship:s.registry.get('selectedShip'), open:s.shipOpen,
        progress:ui.getByName('fleet-pages').text, count:names.length, titles,bounds,targetH,
        focus:active.lineWidth===5 && ui.getByName('fleet-preview').text===ui.getByName('fleet-name-'+s.shipCursor).text,
        hint:s.children.getByName('shore-prompt').visible};
    });
    expect(result).toMatchObject({page:n, cursor, ship, open:true, progress:`Ship page  ${n+1} / 5`,
      count:4, titles:true,bounds:true,focus:true,hint:false});
    if (touch) expect(result.targetH).toBeGreaterThanOrEqual(44);
  };
  return {press,resume,ready,measure,fleet,drag,end,photo,check};
}

// Start Continue at an actual saved position. Control activation still uses the canvas.
async function saved(page:Page,scene:string,x:number,y:number) {
  await page.addInitScript(data=>{
    if (!localStorage.getItem('corsair-catch-save')) localStorage.setItem('corsair-catch-save',JSON.stringify(data));
  },{
    party:[{speciesId:5,nickname:'Veteran',uid:'old',level:9,xp:40,currentHp:53,maxHp:62,
      moves:['tackle'],iv:{hp:10,attack:8,defense:8,speed:8}}],
    inventory:{wood:3,rope:1},collectedItems:[],fishCaughtTotal:5,selectedShip:1,playtime:119,starterChosen:true,hasRod:true,
    playerX:x,playerY:y,position:{scene,x,y},
  });
}

for (const touch of [false,true]) test.describe(touch?'touch':'desktop',()=>{
  test.use({hasTouch:touch,isMobile:touch,deviceScaleFactor:touch?2:1,
    viewport:touch?{width:844,height:390}:{width:1280,height:720}});
  test('new game, fleet paging, chest range, pickup and Continue', async ({page})=>{
    const {press,resume,ready,measure,fleet,drag,end,photo,check}=await controls(page,touch);
    await press('Enter',640,374); await ready('Beach'); await page.waitForTimeout(650);
    await photo('chest');
    // The distant lid must not claim Space while the guide points to the crab.
    expect(await page.evaluate(()=>{
      const s=(window as any).game.scene.getScene('Beach');
      return [s.chestContainer.visible,s.children.getByName('shore-prompt').visible,s.registry.get('lesson')];
    })).toEqual([true,false,'meet']);
    await press('Space',1202,642);
    expect(await page.evaluate(()=>(window as any).game.scene.getScene('Beach').starterPickerOpen)).toBe(false);
    await press('p',112,57); await fleet(0,0,0); await photo('fleet');
    await press('s',1068,168); await fleet(1,4,0); await photo('next');
    if (touch) {
      await page.setViewportSize({width:375,height:667});
      await expect(page.locator('#rotate-prompt')).toBeVisible();
      await page.setViewportSize({width:667,height:375});
      await expect(page.locator('#rotate-prompt')).toBeHidden();
      await page.waitForTimeout(450); await fleet(1,4,0); await photo('narrow');
    }
    for (let i=2;i<5;i++) { await press('s',1068,168); await fleet(i,4*i,0); }
    for (let i=3;i>=0;i--) { await press('w',212,168); await fleet(i,4*i,0); }
    await press('Escape',124,48);
    if (touch) await drag([174,510]); else await page.keyboard.down('a');
    await page.waitForFunction(()=>(window as any).game.scene.getScene('Beach').player.x<452);
    if (touch) await end(); else await page.keyboard.up('a');
    await page.waitForTimeout(160);
    expect(await measure('Beach','chest')).toBe(touch?'ACT  •  Open chest':'SPACE  •  Open chest');
    await photo('open');
    await press('Space',1202,642);
    await page.waitForFunction(()=>(window as any).game.scene.getScene('Beach').starterPickerOpen);
    await press('2',710,476);
    await page.waitForFunction(()=>(window as any).game.registry.get('hasRod'));
    await page.reload(); await resume('Beach');
    expect(await page.evaluate(()=>{
      const s=(window as any).game.scene.getScene('Beach');
      return [s.chestContainer.visible,s.children.getByName('shore-prompt').visible,s.registry.get('party')[0]?.nickname];
    })).toEqual([false,false,'Tidecrawler']);
    check();
  });
  for (const [scene,id,x,y] of [
    ['Beach2','barnaby',350,429],['Beach3','duel',590,300],['Beach','rope',670,384],
    ['Beach','wood',365,380],['Beach','bait',548,348],['Beach','bottle',1126,350],
  ] as const) test(`Continue beside ${id} and use its action`,async({page})=>{
    await saved(page,scene,x,y);
    const {resume,measure,press,photo,check}=await controls(page,touch);
    await resume(scene);
    await photo(id);
    const text=await measure(scene,id);
    if (scene==='Beach') expect(text).toContain('Pick up');
    expect(await page.evaluate(()=>!!(window as any).game.registry.get('lesson'))).toBe(false);
    await press('Space',1202,642);
    expect(await page.evaluate(({scene,id})=>{
      const s=(window as any).game.scene.getScene(scene);
      return [s.children.getByName('shore-prompt').visible,
        scene==='Beach'?s.registry.get('collectedItems').includes(id):s.dlgOpen && (id!=='duel'||s.duelState==='dialogue')];
    },{scene,id})).toEqual([false,true]);
    await page.waitForFunction(key=>{
      const s=(window as any).game.scene.getScene(key);
      return s.dlgOpen && !s.dlgTyping && s.dlgContainer.getByName('line-hint')?.text.endsWith(s.dlgQueue.length?'Next':'Close');
    },scene);
    const line=await page.evaluate(key=>{
      const s=(window as any).game.scene.getScene(key);
      const hint=s.dlgContainer.getByName('line-hint');
      const ok=s.mobileInput?.actionContainer?.getBounds();
      const right=Math.max(s.dlgText.getBounds().right,hint.getBounds().right);
      return [s.dlgFull,hint.text,ok ? ok.left-right : null];
    },scene);
    if (touch) expect(line[2]).toBeGreaterThanOrEqual(10);
    expect(line[1]).toBe(`${touch?'Tap':'SPACE'}  •  ${scene==='Beach'?'Close':'Next'}`);
    if (id==='barnaby') {
      expect(await page.evaluate(()=>{
        const s=(window as any).game.scene.getScene('Beach2');
        return [s.dlgFull,s.registry.get('inventory')];
      })).toEqual(["*hic* ...oh! You've already got a rod!",{wood:3,rope:1}]);
    }
    await press('Space',610,452);
    expect(await page.evaluate(({scene,old})=>{
      const s=(window as any).game.scene.getScene(scene);
      return scene==='Beach' ? !s.dlgOpen : s.dlgOpen && s.dlgFull!==old;
    },{scene,old:line[0]})).toBe(true);
    if (id==='duel') {
      // Follow the two exchanges, including the pause between them.
      for (const [i,end] of ['Next','Next','Next','Next','Next','Next','Fight'].entries()) {
        await page.waitForFunction(({round,remaining})=>{
          const s=(window as any).game.scene.getScene('Beach3');
          return s.dlgOpen && s.duelState===round && s.dlgQueue.length===remaining && !!s.dlgFull;
        },{round:i<4?'dialogue':'battle',remaining:i<4?3-i:6-i});
        if (await page.evaluate(()=>(window as any).game.scene.getScene('Beach3').dlgTyping)) {
          await press('Space',1202,642);
        }
        const hint=await page.evaluate(()=>(window as any).game.scene.getScene('Beach3').dlgContainer.getByName('line-hint').text);
        expect(hint).toBe(`${touch?'Tap':'SPACE'}  •  ${end}`);
        await press('Space',1202,642);
      }
      await page.waitForFunction(()=>(window as any).game.scene.isActive('Battle'));
    }
    check();
  });
  test('shore Log reopens the beach and a locked preview only explains its unlock',async({page})=>{
    const {press,ready,measure,fleet,check}=await controls(page,touch);
    await press('Enter',640,374); await ready('Beach');
    await press('l',904,56); await ready('Log');
    await press('Escape',1120,76); await ready('Beach');
    expect(await page.evaluate(()=>{
      const s=(window as any).game.scene.getScene('Beach');
      return [s.children.getByName('first-voyage').visible,s.children.getByName('shore-prompt').visible];
    })).toEqual([true,false]);
    await press('p',112,57); await fleet(0,0,0);
    await press('ArrowRight',495,365); await fleet(0,1,0);
    await press('Space',1054,630);
    expect(await page.evaluate(()=>{
      const s=(window as any).game.scene.getScene('Beach');
      return [s.shipOpen,s.dlgOpen,s.dlgFull,s.registry.get('selectedShip'),s.registry.get('party').length];
    })).toEqual([false,true,'Catch 5 fish to unlock Galleon Trader.',0,0]);
    check();
  });
  test('preview and Back preserve equipped hull, Set Sail persists a new one',async({page})=>{
    await saved(page,'Beach',640,460);
    const {resume,press,fleet,photo,ready,check}=await controls(page,touch);
    await resume('Beach');
    await press('p',112,57); await fleet(0,1,1);
    await press('s',1068,168); await fleet(1,4,1);
    await press('Escape',124,48);
    await press('p',112,57); await fleet(0,1,1);
    await press('d',785,365); await fleet(0,2,1); await photo('preview');
    await press('Space',1054,630); await ready('Sailing');
    const hull=()=>page.evaluate(()=>{
      const s=(window as any).game.scene.getScene('Sailing');
      return [s.shipData.spriteIndex,s.registry.get('selectedShip'),s.registry.get('party')[0]?.uid];
    });
    expect(await hull()).toEqual([2,2,'old']);
    await page.reload(); await resume('Sailing');
    expect(await hull()).toEqual([2,2,'old']);
    check();
  });
});
