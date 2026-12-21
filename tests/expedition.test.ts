import { afterEach, expect, it, vi } from 'vitest';
import {
  adjustDamage, bond, catalog, chart, CORAL, EAST, glint, HOME, journal, kind, lead, LURES,
  MASTER, migrate, pool, practice, reelWindow, rivalParty, SHOAL, sight, SKULL, sprite,
  survey, swapReserve, targets, train, waters, WEST,
} from '../src/systems/Expedition';
import { getTypeEffectiveness } from '../src/data/type-chart';
import { MOVES } from '../src/data/move-db';
import { REEF, reefFish, STORM_POOL } from '../src/data/storm-reef';
import { loadGame, resetVoyage, restoreVoyage, saveFromScene } from '../src/systems/SaveSystem';

const member=(key='fish-1-06',uid='new')=>({...reefFish({textureKey:key,level:9}),uid});
afterEach(()=>vi.unstubAllGlobals());

it('validates every habitat, portrait, lure clue and functional moveset on both tides',()=>{
  const signatures=new Set<string>();
  for (const [place,table] of Object.entries(waters)) {
    const book=migrate(undefined,[]);
    const keys=table.map(r=>r.textureKey);
    signatures.add([...keys].sort().join());
    expect(new Set(keys).size).toEqual(table.length);
    for (const key of keys) {
      expect(sprite(key)?.name).toBeTruthy();
      expect(member(key).moves.some(m=>MOVES[m]?.power>0),key).toBe(true);
      expect(LURES.filter((_,i)=>targets(key,i))).toHaveLength(1);
    }
    for (const tide of [0,1]) {
      book.tide=tide;
      const species=pool(place,book).fishPool.map(r=>r.textureKey);
      expect(species).toEqual([keys[tide],...keys.slice(2)]);
      expect(species).not.toContain(keys[1-tide]);
    }
  }
  expect(signatures.size).toBe(8);
  expect(waters[EAST]).not.toEqual(waters[WEST]);
  expect(waters[REEF].map(r=>r.textureKey).sort()).toEqual(STORM_POOL.fishPool.map(r=>r.textureKey).sort());
  expect(waters[SHOAL].every(entry=>Object.keys(waters).every(place=>place===SHOAL ||
    !waters[place].some(r=>entry.textureKey===r.textureKey)))).toBe(true);
});

it('a lure changes relative encounter weights while preserving levels, residents and tide visitors',()=>{
  const e=migrate(undefined,[]);
  const plain=pool(CORAL,e).fishPool;
  e.lure=1;
  const copper=pool(CORAL,e).fishPool;
  expect(copper[0].weight).toBe(4*plain[0].weight);
  expect(copper[1]).toEqual(plain[1]);
  expect(copper.map(f=>f.textureKey)).toEqual(plain.map(f=>f.textureKey));
  expect(waters[CORAL][0].weight).toBe(plain[0].weight);
});

it('a tap in the survey flash widens the reel and improves glint odds, with a lookout assist',()=>{
  expect(survey(100,false)).toBe(false);
  expect(survey(960,false)).toBe(true);
  expect(survey(1300,false)).toBe(false);
  expect(survey(1300,true)).toBe(true);
  expect(survey(1450,true)).toBe(false);
  expect(reelWindow(true)).toBeGreaterThan(84);
  expect(reelWindow(false)).toBe(64);
  expect(glint(false,.025)).toBe(false);
  expect(glint(false,.024)).toBe(true);
  expect(glint(true,.199)).toBe(true);
  expect(glint(true,.2)).toBe(false);
});

it('remembers a missed bite, best level and glint even on release, without adding a seventh member',()=>{
  const crew=Array.from({length:6},(_,i)=>member('fish-1-06',String(i)));
  const e=migrate(undefined,crew);
  const fish={...member('fish-2-11'),glint:true};
  sight(e,CORAL,String(fish.speciesId));
  expect(e.records['fish-2-11']).toMatchObject({seen:1,caught:0,glints:0});
  sight(e,CORAL,String(fish.speciesId));
  catalog(e,CORAL,fish,crew);
  expect(e.tide).toBe(1);
  catalog(e,CORAL,{...fish,glint:false,level:6},crew);
  expect(e.records['fish-2-11']).toEqual({seen:2,caught:2,best:9,glints:1,habitat:CORAL});
  expect(crew).toHaveLength(6);
  expect(train(e,crew[0]).bond).toBe(1);
});

it('swaps conscious leads and keeps each role attached to its own fish',()=>{
  const first=member(), second=member('fish-1-06','second'), party=[first,second];
  const book=migrate(undefined,party);
  const guard=train(book,second); guard.role=2;
  expect(lead(party,1)).toBe(true);
  expect(party[0]).toBe(second);
  expect(adjustDamage(100,train(book,party[0]),false)).toBe(75);
  expect(adjustDamage(100,guard,true)).toBe(90);
  const striker=train(book,first); striker.role=1;
  expect(adjustDamage(100,striker,true)).toBe(120);
  expect(adjustDamage(100,striker,false)).toBe(110);
  first.currentHp=0;
  expect(lead(party,1)).toBe(false);
});

it('uses the existing type chart for distinct rivals with different lessons',()=>{
  expect(rivalParty(CORAL).map(kind)).toEqual(['Fire']);
  expect(rivalParty(SKULL).map(kind)).toEqual(['Abyssal','Fire']);
  expect(getTypeEffectiveness('Water',kind(rivalParty(CORAL)[0]))).toBe(2);
  expect(getTypeEffectiveness('Normal',kind(rivalParty(CORAL)[0]))).toBe(.5);
  expect(getTypeEffectiveness('Nature',kind(rivalParty(SKULL)[0]))).toBe(2);
});

it('unlocks Breaker Cut on hit three and preserves the displaced move on a four-move fish',()=>{
  const f=member('fish-1-15');
  const e=migrate(undefined,[f]);
  const before=[...f.moves];
  expect(before.length).toBe(4);
  expect([1,2,3,4].map(()=>practice(e,f))).toEqual([false,false,true,false]);
  expect(f.moves.at(-1)).toBe(MASTER);
  expect(MOVES[MASTER].power).toBeGreaterThan(0);
  const restored=migrate(JSON.parse(JSON.stringify(e)),[f]);
  const t=train(restored,f);
  swapReserve(t,f);
  expect(f.moves).toEqual(before);
  swapReserve(t,f);
  expect(f.moves.at(-1)).toBe(MASTER);
});

it('requires both a seal and bond, keeps the chart and applies a first-hit shield only when earned',()=>{
  const f=member(),e=migrate(undefined,[f]);
  const t=train(e,f);
  e.seals.push(CORAL);
  bond(e,f);
  expect(chart(e,[f])).toBe(false);
  expect(adjustDamage(18,t,false,true)).toBe(18);
  bond(e,f);
  expect(adjustDamage(18,t,false,true)).toBe(9);
  expect(adjustDamage(18,t,false,false)).toBe(18);
  expect(chart(e,[f])).toBe(true);
  expect(chart(e,[])).toBe(true);
  expect(chart({...e,charted:false,seals:[]},[f])).toBe(false);
});

it('migrates a pre-chart save, round-trips a mixed party and clears expedition state only on New Game',()=>{
  const party=[{...member(),uid:'old-start',speciesId:5,nickname:'Tidecrawler'},member('fish-2-02','old-catch')];
  const valid={party,inventory:{bait:3},collectedItems:['wood'],selectedShip:1,playtime:135,fishCaughtTotal:12,
    stormReef:{landedCatch:true,badge:true}};
  let value=JSON.stringify({...valid,playerX:null,playerY:'bad',position:{scene:'Battle',x:8,y:9}});
  vi.stubGlobal('localStorage',{getItem:()=>value,setItem:(_:string,v:string)=>{value=v;}});
  const data=loadGame();
  const registry=new Map<string,unknown>();
  const scene={registry:Object.assign(registry,{remove:registry.delete})} as unknown as Phaser.Scene;
  expect(restoreVoyage(scene.registry,data)).toBe('Beach');
  expect(data).toMatchObject({...valid,playerX:640,playerY:460,hasRod:true});
  const e=journal(scene.registry);
  expect(Object.keys(e.records)).toEqual(['fish-2-02']);
  expect(e.records['fish-2-02'].caught).toBe(1);
  train(e,party[1]).role=3;
  sight(e,HOME,'fish-1-19');
  e.seals.push(SKULL);
  saveFromScene(scene,{x:640,y:460},true,135);
  const upgraded=loadGame();
  expect(upgraded).toMatchObject(valid);
  restoreVoyage(scene.registry,upgraded);
  expect(journal(scene.registry)).toEqual(e);
  resetVoyage(scene.registry);
  expect(journal(scene.registry).seals).toEqual([]);
  expect(Object.keys(journal(scene.registry).records)).toEqual([]);
});
