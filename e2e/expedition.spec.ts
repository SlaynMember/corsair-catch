import { expect, test, type Page } from '@playwright/test';
import { voyage } from './controls';
import { CORAL, SHOAL, SKULL, waters } from '../src/systems/Expedition';

test.setTimeout(215000);
test.use({viewport:{width:844,height:390},isMobile:true,hasTouch:true,deviceScaleFactor:2});
const saved=(page:Page)=>page.evaluate(()=>JSON.parse(localStorage.getItem('corsair-catch-save') || '{}'));

// Check the reserved status area even on a roll that doesn't inflict burn or paralysis.
async function checkRoleSpace(page:Page) {
  const bounds=await page.evaluate(()=>{
    const s=(window as any).game.scene.getScene('Battle');
    const role=s.playerCard.getByName('battle-role').getBounds();
    const badge=s.playerStatusBadge.getBounds(), hp=s.playerHpText.getBounds(), bar=s.playerHpFill.getBounds();
    return [badge.top-role.bottom,hp.left-role.right,badge.left-bar.right];
  });
  expect(Math.min(...bounds)).toBeGreaterThanOrEqual(4);
}

async function play(page:Page, touch:boolean) {
  const {ready,tap,drag,end,check,shot:saveShot}=await voyage(page);
  const shot=(name:string)=>saveShot(`${touch?'touch':'desktop'}-${name}`);
  page.setDefaultTimeout(35000);
  const key=async (k:string) => {
    await page.keyboard.down(k); await page.waitForTimeout(100);
    await page.keyboard.up(k); await page.waitForTimeout(90);
  };
  const press=async (k:string,x:number,y:number)=>{
    if (touch) {await tap([x,y]);await page.waitForTimeout(110);}
    else await key(k);
  };
  const action=()=>press('Space',1202,642);
  const mode=(name:string)=>page.waitForFunction(m=>{
    const s=(window as any).game.scene.getScene('StormReef');
    return s.sys.isActive() && s.mode===m;
  },name);
  const log=async()=>{
    await press('l',1158,56); await ready('Log');
  };
  const close=async()=>{
    await press('Escape',1120,76); await ready('StormReef');
    await page.waitForTimeout(180);
  };
  const tab=async(n:number)=>{
    if (touch) await press('',211+n*286,159);
    else for(let i=0;i<n;i++) await key('d');
    await page.waitForFunction(n=>(window as any).game.scene.getScene('Log').page===n,n);
  };
  const move=async (axis:'x'|'y',dest:number,scene='Sailing')=>{
    const sea=scene==='Sailing';
    const start=await page.evaluate(([a,k])=>{
      const s=(window as any).game.scene.getScene(k);return (s.ship??s.player)[a];
    },[axis,scene]);
    const d=Math.sign(dest-start);
    if (Math.abs(dest-start)<15) return;
    const k=axis==='x'?d>0?'d':'a':d>0?'s':'w';
    if(touch) await drag(axis==='x'?[265+d*100,510]:[265,510+d*100],sea);
    else {if(sea) await page.keyboard.down('Shift');await page.keyboard.down(k);}
    await page.waitForFunction(([k,a,dest,d])=>{
      const s=(window as any).game.scene.getScene(k);
      return ((s.ship??s.player)[a]-Number(dest))*Number(d)>=-4;
    },[scene,axis,dest,d]);
    if(touch) await end();
    else {await page.keyboard.up(k);if (sea) await page.keyboard.up('Shift');}
  };
  const dock=async(name:string)=>{
    await page.waitForFunction(n=>(window as any).game.scene.getScene('Sailing').nearestDockIsland?.name===n,name);
    await action(); await ready('StormReef'); await page.waitForTimeout(430);
    expect(await page.evaluate(()=>(window as any).game.registry.get('port'))).toBe(name);
  };
  const fish=async()=>{
    await action(); await mode('cast');
    await page.waitForFunction(()=>(window as any).game.scene.getScene('StormReef').surveyReady);
    await action();
    await mode('bite');
    expect(await page.evaluate(()=>(window as any).game.scene.getScene('StormReef').focused)).toBe(true);
    await shot((await saved(page)).position.port===SHOAL?'shoal-focus':'focused');
    await page.waitForFunction(()=>{
      const s=(window as any).game.scene.getScene('StormReef');
      return s.mode==='bite' && Math.abs(s.marker.x-s.zone)<55;
    });
    await action(); await mode('result');
    await shot((await saved(page)).position.port===SHOAL?'shoal-catch':'landed'); await action(); await mode('pier');
  };
  const fight=async()=>{
    await move('x',860,'StormReef');
    await action(); await mode('challenge'); await shot('rival');
    await press('Space',798,303); await ready('Battle');
    await page.waitForTimeout(550); await shot('matchup');
    await checkRoleSpace(page);
    const actual=await page.evaluate(()=>(window as any).game.scene.getScene('Battle').moveButtons[0].getAt(5).text);
    expect(actual).toContain('Water ×2');
    for(let turn=0;turn<22;turn++) {
      await page.waitForFunction(()=>{
        const s=(window as any).game.scene.getScene('Battle');
        return !s.sys.isActive() || s.phase==='player_pick';
      });
      if(!await page.evaluate(()=>(window as any).game.scene.isActive('Battle'))) break;
      if(turn===3) await shot('mastery');
      await press('Space',770,590);
      await page.waitForFunction(()=>(window as any).game.scene.getScene('Battle').phase!=='player_pick');
    }
    await mode('result'); await shot('seal');
    await action(); await mode('pier');
  };
  return {press,key,action,log,close,tab,move,dock,fish,fight,ready,shot,check,mode};
}

for (const touch of [true,false]) test.describe(touch?'Touch':'Desktop',()=>{
  if(!touch) test.use({viewport:{width:1280,height:720},isMobile:false,hasTouch:false,deviceScaleFactor:1});
  test('new captain earns a seal, trains a crew, discovers Lantern Shoal and returns',async({page})=>{
    const {press,log,close,tab,move,dock,fish,fight,ready,shot,check}=await play(page,touch);
    await press('Enter',640,374); await ready('Beach');
    await press('p',112,57);
    await page.waitForFunction(()=>(window as any).game.scene.getScene('Beach').shipOpen);
    await press('Space',1054,630); await ready('Sailing');
    await press('q',640,30); await press('q',640,30);
    expect(await page.evaluate(()=>(window as any).game.scene.getScene('Sailing').destination.name)).toBe(CORAL);
    await move('x',1800); await move('y',1340);
    await dock(CORAL); await shot('coral-pier');
    await log(); await tab(1);
    await press('ArrowDown',305,363);
    if(!touch) await press('Space',305,363);
    await press('r',881,537); await shot('tackle');
    await close(); await fish();
    let save=await saved(page);
    expect(save.party).toHaveLength(2);
    const first=save.party[0].uid;
    const catchKey=save.party[1].speciesId;
    expect(save.expedition.records[catchKey]).toMatchObject({seen:1,caught:1,habitat:CORAL});
    expect(save.expedition).toMatchObject({lure:1,tide:0,charted:false});
    await log();
    const n=waters[CORAL].findIndex(r=>r.textureKey===catchKey);
    for(let i=0;i<n;i++) await press('ArrowDown',446,614);
    await shot('field-log'); await tab(2);
    await press('ArrowDown',295,323); await press('Space',718,541);
    expect(await page.evaluate(()=>(window as any).game.registry.get('party')[0].speciesId)).toBe(catchKey);
    await press('ArrowDown',295,323); await press('Space',718,541);
    await press('r',1044,541); await press('r',1044,541); await shot('crew');
    await close(); await fight();
    save=await saved(page);
    expect(save.expedition.crew[first]).toMatchObject({role:2,hits:3,bond:2});
    expect(save.party[0].moves).toContain('breaker_cut');
    expect(save.expedition.seals).toEqual([CORAL]); expect(save.expedition.charted).toBe(true);
    await log(); await tab(3); await shot('chart'); await close();
    await press('Escape',112,58); await ready('Sailing');
    expect(await page.evaluate(()=>(window as any).game.scene.getScene('Sailing').destination.name)).toBe(SHOAL);
    await move('y',2150); await move('x',2000);
    await dock(SHOAL); await shot('lantern'); await fish();
    save=await saved(page);
    expect(save.expedition.records[save.party.at(-1).speciesId].habitat).toBe(SHOAL);
    await press('Escape',112,58); await ready('Sailing');
    await press('Escape',60,100); await ready('Beach');
    await page.reload(); await ready('MainMenu'); await press('Enter',640,346); await ready('Beach');
    const restored=await saved(page);
    expect(restored.party).toEqual(save.party);
    expect(restored.expedition).toEqual(save.expedition);
    check();
  });
});

test('saved Skull Island crew, glint portrait, bond shield, live swap and a second seal',async({page})=>{
  // Fixture positions us at Ironhook and guarantees two contrasting crew types.
  // All damage, enemy turns, misses and scene transitions use the regular game.
  const fish=(uid:string,speciesId:string,nickname:string,move:string)=>({
    uid,speciesId,nickname,level:20,xp:0,currentHp:105,maxHp:105,moves:[move,'tackle'],
    iv:{hp:10,attack:9,defense:10,speed:9},
  });
  await page.addInitScript(save=>localStorage.setItem('corsair-catch-save',JSON.stringify(save)),{
    playerX:62,playerY:460,position:{scene:'StormReef',port:SKULL,x:870,y:438},
    party:[{...fish('a','fish-1-14','Kelp Wraith','thorn_wrap'),glint:true},fish('b','fish-1-06','Crystal Shard','bubble_burst')],
    hasRod:true,starterChosen:true,inventory:{},collectedItems:[],playtime:300,
    expedition:{crew:{a:{role:1,hits:1,bond:2},b:{role:0,hits:0,bond:2}},seals:[CORAL]},
  });
  const {ready,press,action,mode,log,tab,close,shot,check}=await play(page,true);
  await press('Enter',640,346); await ready('StormReef');
  await log(); await tab(2); await shot('glint-crew'); await close();
  await action(); await mode('challenge'); await shot('ironhook');
  await press('Space',798,303); await ready('Battle');
  const turn=()=>page.waitForFunction(()=>{
    const s=(window as any).game.scene.getScene('Battle');
    return !s.sys.isActive() || s.phase==='player_pick';
  });
  const state=()=>page.evaluate(()=>{
    const s=(window as any).game.scene.getScene('Battle');
    if (!s.sys.isActive()) return null;
    const fish=s.state.playerFish;
    return {index:s.enemyPartyIndex,uid:fish.uid,damaged:fish.currentHp<fish.maxHp,
      move:s.moveButtons[0].getAt(5).text,wards:[...s.wards]};
  });
  let swapped=false;
  await page.waitForTimeout(550); await checkRoleSpace(page); await shot('skull');
  for (let i=0;i<20;i++) {
    await turn();
    const b=await state();
    if (!b) break;
    // A strong opening can end round one before the first incoming hit.
    // Use the weaker move until a counterattack lands. A miss cannot consume the shield.
    if (b.uid==='a') expect(b.wards.includes('a')).toBe(b.damaged);
    if (b.index===0) expect(b.move).toContain('Nature ×2');
    if (!swapped && !b.damaged) {
      await press('Space',1048,590);
    } else if (b.index===1 && !swapped) {
      expect(b.wards).toContain('a');
      await press('t',90,670);
      await page.waitForFunction(()=>(window as any).game.scene.getScene('Battle').teamSwapOpen);
      await shot('swap'); await press('Space',640,355);
      swapped=true;
    } else {
      if (swapped) {
        expect(b.uid).toBe('b'); expect(b.move).toContain('Water ×2');
        await checkRoleSpace(page); await shot('swapped');
      }
      await press('Space',770,590);
    }
    await page.waitForFunction(()=>(window as any).game.scene.getScene('Battle').phase!=='player_pick');
  }
  expect(swapped).toBe(true);
  await mode('result');
  expect((await saved(page)).expedition.seals).toEqual([CORAL,SKULL]);
  check();
});
