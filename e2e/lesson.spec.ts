import { test, expect, type Page } from '@playwright/test';
import { voyage } from './controls';

test.setTimeout(90000);
async function lesson(page:Page,touch:boolean) {
  const {ready,tap,drag,end,check,shot}=await voyage(page);
  const press=async(key:string,x=1202,y=642)=>{
    if (touch) await tap([x,y]); else await page.keyboard.press(key,{delay:75});
    await page.waitForTimeout(95);
  };
  async function move(key:'a'|'s', stop:number) {
    if(touch)await drag(key==='a'?[165,510]:[265,610]);else await page.keyboard.down(key);
    await page.waitForFunction(([key,stop])=>{
      const p=(window as any).game.scene.getScene('Beach').player;
      return key==='a'?p.x<stop:p.y>stop;
    },[key,stop] as const);
    if(touch)await end();else await page.keyboard.up(key);
    await page.waitForTimeout(100);
  }
  const photo=(name:string)=>shot((touch?'phone-':'keys-')+name);
  const state=()=>page.evaluate(()=>{
    const g=(window as any).game,s=g.scene.getScene('Beach'),p=g.registry.get('party')||[];
    const note=s.children.getByName('shore-prompt');
    return {lesson:g.registry.get('lesson')??null, modal:s.dlgOpen||s.talkOpen,
      card:s.starterPickerOpen, enemies:s.enemies.length, fishing:s.isFishing,
      prompt:note?.visible?note.text:'',party:p.map((f:any)=>f.nickname),
      hp:p[0]?.currentHp,rod:g.registry.get('hasRod'),count:g.registry.get('fishCaughtTotal'),
      chest:s.chestContainer.visible,uid:p[0]?.uid};
  });
  const start=async()=>{
    await press('Enter',640,374);await ready('Beach');await page.waitForTimeout(500);
    expect(await state()).toMatchObject({lesson:'meet',modal:false,party:[],prompt:''});
    await photo('01-walk');
  };
  const resume=async()=>{
    await page.reload();await ready('MainMenu');await press('Enter',640,346);
    await ready('Beach');await page.waitForTimeout(600);
  };
  const recruit=async(n:number)=>{
    await move('a',545);
    expect((await state()).prompt).toBe((touch?'ACT':'SPACE')+'  •  Talk');
    await photo('02-greet');
    await press('Space');
    expect(await state()).toMatchObject({card:true,modal:false,party:[]});
    await photo('03-pick');
    if(touch)await tap([640,125]);
    await press(String(n),640+360*(n-2),387);
    // A double press while the picker disappears must never start a fight.
    await press('Space',640+360*(n-2),387);
    await page.waitForTimeout(470);
    expect(await page.evaluate(()=>{
      const g=(window as any).game;
      return [g.scene.isActive('Beach'),g.scene.isActive('Battle')];
    })).toEqual([true,false]);
    expect((await state()).prompt).toContain('Spar');
    const name=['Emberkoi','Tidecrawler','Mosscale'][n-1];
    expect(await state()).toMatchObject({lesson:'practice',party:[name],modal:false,rod:true,chest:false,enemies:0});
    await photo('04-offer');
    return name;
  };
  const spar=async()=>{
    await press('Space');await ready('Battle');await page.waitForTimeout(440);
    await photo('04a-fight');
    expect(await page.evaluate(()=>{
      const b=(window as any).game.scene.getScene('Battle');
      return [b.children.getByName('spar-attack')?.visible,b.children.getByName('spar-brace')?.visible,
        b.moveButtons.length,b.children.getByName('spar-cue')?.text];
    })).toEqual([true,false,0,'Shell open']);
  };
  const win=async()=>{
    await spar();
    const turn=async(action:'attack'|'brace')=>{
      await press(action==='attack'?'Space':'b',action==='attack'?486:886,618);
      await page.waitForFunction(()=>(window as any).game.scene.getScene('Battle').phase!=='player_pick');
      await page.waitForFunction(()=>{
        const g=(window as any).game;
        return g.scene.isActive('Beach')||g.scene.getScene('Battle').phase==='player_pick';
      });
    };
    const read=()=>page.evaluate(()=>{
      const s=(window as any).game.scene.getScene('Battle');
      return {cue:s.children.getByName('spar-cue').text,brace:s.children.getByName('spar-brace').visible,
        hp:s.state.playerFish.currentHp,shell:s.state.enemyFish.currentHp};
    });
    const first=await read();
    await turn('attack');
    const warning=await read();
    expect(warning).toMatchObject({cue:'Claw raised',brace:true,hp:first.hp});
    expect(warning.shell).toBeLessThan(first.shell);
    // Never steer a beginner to attack the telegraphed claw.
    expect(await page.evaluate(()=>{
      const b=(window as any).game.scene.getScene('Battle');
      return b.children.getByName('spar-brace').lineWidth > b.children.getByName('spar-attack').lineWidth;
    })).toBe(true);
    await photo('04b-claw');
    await turn('attack'); // Wrong on purpose. The cue repeats until we understand it.
    const missed=await read();
    expect(missed.hp).toBeLessThan(first.hp);
    expect(missed).toMatchObject({cue:'Claw raised',shell:warning.shell});
    await photo('04c-mistake');
    await turn('brace');
    expect((await read()).hp).toBe(missed.hp);
    for(let i=0;i<3;i++){
      const {cue}=await read();
      expect(['Claw raised','Shell open']).toContain(cue);
      await turn(cue==='Shell open'?'attack':'brace');
    }
    await ready('Beach'); await page.waitForTimeout(550);
    expect(await state()).toMatchObject({lesson:'fish',modal:false,enemies:0,count:0});
    await photo('05-ripples');
  };
  const bite=async()=>{
    await press('Space');
    await page.waitForFunction(()=>(window as any).game.scene.getScene('Beach').isFishing);
    await photo('07-cast');
    // An early second press during the wind-up must not spend the reel.
    await press('Space');
    await page.waitForFunction(()=>(window as any).game.scene.getScene('Beach').fishingPhase==='bite');
    await photo('07b-hook');
    expect(await page.evaluate(()=>{
      const s=(window as any).game.scene.getScene('Beach');
      return [s.fishingBar.visible,!!s.haul,s.fishingText.text.toLowerCase().includes('hook')];
    })).toEqual([false,false,true]);
    await press('Space');
    await page.waitForFunction(()=>(window as any).game.scene.getScene('Beach').fishingPhase==='reel');
    await page.waitForTimeout(155);
  };
  const reel=async()=>{
    await page.waitForFunction(()=>{
      const s=(window as any).game.scene.getScene('Beach');
      return s.fishingPhase==='reel' && Math.abs(s.fishingMarkerX-s.fishingZone.x)<34;
    });
    await press('Space');
    await page.waitForFunction(()=>(window as any).game.scene.getScene('Beach').haul);
    await page.waitForTimeout(245);await photo('10-choice');
  };
  return {start,press,move,photo,recruit,spar,win,bite,reel,state,resume,ready,drag,end,check};
}

for(const touch of [true,false])test.describe(touch?'Touch':'Keyboard',()=>{
  test.use({hasTouch:touch,isMobile:touch,deviceScaleFactor:touch?2:1,
    viewport:touch?{width:667,height:375}:{width:1120,height:630}});
  test('greet, choose, fight, miss and retry, land, decide, sail, return and Continue',async({page})=>{
    const {start,recruit,win,state,move,photo,press,bite,reel,resume,ready,check}=await lesson(page,touch);
    await start();const starter=await recruit(touch?2:1);
    const {uid,hp}=await state();await win();expect((await state()).hp).toBe(hp);
    await move('s',507);
    expect((await state()).prompt).toBe((touch?'ACT':'SPACE')+'  •  Cast');
    await photo('06-surf');
    await bite();await press('Space');await photo('08-miss');
    await page.waitForFunction(()=>!(window as any).game.scene.getScene('Beach').isFishing);
    expect(await state()).toMatchObject({uid,count:0,lesson:'fish'});
    await resume();expect(await state()).toMatchObject({uid,lesson:'fish',count:0});
    await bite();await photo('09-bite');await reel();
    const fish=await page.evaluate(()=>(window as any).game.scene.getScene('Beach').hookedFish.textureKey);
    await press(touch?'1':'2',481,503);
    await press('Space'); // no recast from rapidly repeating
    const expected={uid,count:1,lesson:null,enemies:2,fishing:false,modal:false,chest:false};
    expect(await state()).toMatchObject(expected);
    const party=(await state()).party;
    expect(party[0]).toBe(starter);expect(party).toHaveLength(touch?2:1);
    await photo('11-free');
    await press('p',112,57);await press('Space',1054,630);await ready('Sailing');
    await page.waitForTimeout(500);await photo('12-helm');
    await press('Space');await ready('Beach');await page.waitForTimeout(500);
    await resume();
    expect(await state()).toMatchObject({...expected,party});
    const save=await page.evaluate(()=>JSON.parse(localStorage.getItem('corsair-catch-save')!));
    expect(save.expedition.records[fish].caught).toBe(1);
    expect(save.fishCaughtTotal).toBe(1);
    await photo('13-return');check();
  });

  test('walk away from practice, cancel an early cast and recover without buying a second starter',async({page})=>{
    const {start,recruit,move,press,state,resume,check}=await lesson(page,touch);
    await start();
    expect(await page.evaluate(()=>{
      const s=(window as any).game.scene.getScene('Beach'),p=s.children.getByName('first-voyage');
      return [p.list.some((x:any)=>x.visible && x.width>470),s.children.getByName('lesson-tools')?.visible,
        s.children.getByName('wave-claw')?.visible];
    })).toEqual([false,true,true]);
    if (touch) await press('g',1186,56);
    await press('t',1144,163);
    expect(await page.evaluate(()=>(window as any).game.scene.getScene('Beach').teamOpen)).toBe(true);
    await press('Space');
    if (touch) await press('g',1186,56);
    await recruit(2); const {uid}=await state();
    await move('s',507);await press('Space');
    await page.waitForFunction(()=>(window as any).game.scene.getScene('Beach').fishingPhase==='wait');
    await press('Space');
    expect(await state()).toMatchObject({uid,lesson:'practice',fishing:true,count:0,enemies:0});
    expect(await page.evaluate(()=>{
      const s=(window as any).game.scene.getScene('Beach');
      return [s.children.getByName('lesson-tools').visible,s.shipButton.visible];
    })).toEqual([false,false]);
    expect(await page.evaluate(()=>(window as any).game.scene.getScene('Beach').reelHint.text)).toMatch(/early/i);
    await press('Escape',153,637);
    expect(await state()).toMatchObject({uid,lesson:'practice',fishing:false,count:0});
    await resume();
    expect(await state()).toMatchObject({uid,lesson:'practice',fishing:false,party:['Tidecrawler']});
    await press('Space');
    await page.waitForFunction(()=>(window as any).game.scene.getScene('Beach').fishingPhase==='bite');
    if (touch) {
      await page.setViewportSize({width:375,height:667});
      await expect(page.locator('#rotate-prompt')).toBeVisible();
      await page.setViewportSize({width:667,height:375});
      await expect(page.locator('#rotate-prompt')).not.toBeVisible();
      await page.waitForTimeout(260);
    }
    await press('Space');
    await page.waitForFunction(()=>(window as any).game.scene.getScene('Beach').fishingPhase==='reel');
    await resume();
    expect(await state()).toMatchObject({uid,lesson:'practice',fishing:false,count:0,party:['Tidecrawler']});
    check();
  });

  test('skip the guide and take the original chest shortcut',async({page})=>{
    const {start,state,press,move,resume,check}=await lesson(page,touch);
    await start();await press('k',658,57);
    expect((await state()).lesson).toBeNull();
    await move('a',457);await press('Space');await press('3',1000,390);
    const expected={lesson:null,modal:false,party:['Mosscale'],rod:true,chest:false,enemies:2};
    expect(await state()).toMatchObject(expected);await resume();
    expect(await state()).toMatchObject(expected);check();
  });
  test('the first real Cannonball Crab lets you carry Brace into normal combat once',async({page})=>{
    const {start,move,press,ready,photo,drag,end,check}=await lesson(page,touch);
    await start();
    await move('a',449);await press('Space');await press('1',280,387);
    await page.waitForTimeout(300);
    // Follow the beach to the first patrol. No fixture, warp or battle trigger.
    if(touch) await drag([165,510]);else await page.keyboard.down('a');
    await page.waitForFunction(()=>(window as any).game.scene.getScene('Beach').battlePending);
    if(touch) await end();else await page.keyboard.up('a');
    await ready('Battle');await page.waitForTimeout(450);
    const view=()=>page.evaluate(()=>{
      const s=(window as any).game.scene.getScene('Battle');
      const button=s.children.getByName('claw-response');
      return {live:!s.sparring && s.enemyName==='Cannonball Crab',brace:!!button?.visible,
        hp:s.state.playerFish.currentHp,pp:s.state.movePP.flame_jet,announcement:s.logText.text};
    });
    const original=await view();
    expect(original).toMatchObject({live:true,brace:true});
    expect(original.announcement).toMatch(/claw/i);
    await photo('real-claw');
    await press('b',451,657);
    expect(await view()).toMatchObject({brace:false,hp:original.hp,pp:original.pp});
    await press('Space',770,590);
    await page.waitForFunction(()=>(window as any).game.scene.getScene('Battle').phase==='player_pick');
    const next=await view();
    expect(next.brace).toBe(false);
    expect(next.pp).toBe(original.pp-1);
    expect(next.hp).toBe(original.hp);
    check();
  });
  test('resume interrupted spar without replaying the choice, skip fight safely',async({page})=>{
    const {start,recruit,press,state,resume,ready,check,spar}=await lesson(page,touch);
    await start();await recruit(3);await spar();
    const uid=(await state()).uid;
    await resume();
    expect(await state()).toMatchObject({lesson:'practice',uid,card:false,modal:false});
    await spar();await press('Escape',154,655);
    await ready('Beach');await page.waitForTimeout(450);
    expect(await state()).toMatchObject({uid,lesson:null,party:['Mosscale'],count:0});
    check();
  });
});
// Fixture only for the uncommon loss branch. A standard starter is much
// stronger than the coach. No damage, random rolls or inputs are mocked.
test('an injured practice save can lose and retry without a whiteout or duplicated items',async({page})=>{
  await page.addInitScript(()=>{
    if (!localStorage.getItem('corsair-catch-save')) localStorage.setItem('corsair-catch-save',JSON.stringify({
      lesson:'practice',playerX:537,playerY:460,inventory:{bait:1},collectedItems:[],playtime:1,
      hasRod:true,starterChosen:true,fishCaughtTotal:0,
      party:[{uid:'fragile',speciesId:5,nickname:'Tidecrawler',level:1,currentHp:1,maxHp:62,xp:0,
        moves:['tackle'],iv:{hp:1,attack:1,defense:1,speed:1}}],
    }));
  });
  const {press,state,ready,check}=await lesson(page,false);
  await press('Enter',640,346);await ready('Beach');await page.waitForTimeout(450);
  const activeMusic=()=>page.evaluate(()=>(window as any).game.sound.sounds
    .filter((s:any)=>s.isPlaying && s.key.startsWith('bgm-')).map((s:any)=>s.key));
  await press('Space');await ready('Battle');
  await expect.poll(activeMusic,{timeout:10000}).toEqual(['bgm-battle']);
  await page.waitForTimeout(400);
  await press('Space');
  await page.waitForFunction(()=>{
    const s=(window as any).game.scene.getScene('Battle');
    return s.phase==='player_pick' && s.children.getByName('spar-cue')?.text==='Claw raised';
  });
  await press('Space');await ready('Beach');
  await expect.poll(activeMusic).toEqual(['bgm-main']);
  await page.waitForTimeout(500);
  expect(await state()).toMatchObject({lesson:'practice',party:['Tidecrawler'],count:0,uid:'fragile',hp:1,modal:false});
  await press('Space');await ready('Battle');
  expect(await page.evaluate(()=>{
    const {enemyFish,playerFish}=(window as any).game.scene.getScene('Battle').state;
    return [enemyFish.currentHp,playerFish.currentHp];
  })).toEqual([9,62]);
  await expect.poll(activeMusic).toEqual(['bgm-battle']);
  await press('Escape');await ready('Beach');
  await expect.poll(activeMusic).toEqual(['bgm-main']);
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('corsair-catch-save')!).inventory)).toEqual({bait:1});
  check();
});
