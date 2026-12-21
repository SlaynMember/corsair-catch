import { afterEach, expect, it, vi } from 'vitest';
import { clawDamage, crabCue, sparTurn, reelRules, resumeLesson, sparringCrab } from '../src/systems/FirstVoyage';
import { loadGame, restoreVoyage, saveFromScene } from '../src/systems/SaveSystem';
import { MOVES } from '../src/data/move-db';

afterEach(()=>vi.unstubAllGlobals());
it('never infers a lesson from missing, inconsistent or remote progress',()=>{
  for(const invalid of [null,undefined,'',7,{},'completed','practice2']) {
    expect(resumeLesson(invalid,true,'Beach')).toBeUndefined();
  }
  expect(resumeLesson('meet',true,'Beach')).toBeUndefined();
  expect(resumeLesson('fish',false,'Beach')).toBeUndefined();
  expect(resumeLesson('practice',true,'Sailing')).toBeUndefined();
  expect(resumeLesson('meet',false,'Beach')).toBe('meet');
  expect(resumeLesson('fish',true,'Beach')).toBe('fish');
  expect(resumeLesson('practice',true,'Beach')).toBe('practice');
});
it('migrates a veteran, persists only a stable step and keeps the same starter after reload',()=>{
  let stored=JSON.stringify({playerX:520,playerY:456,party:[{
    ...sparringCrab(),uid:'veteran',speciesId:5,nickname:'Old Salt',level:14,xp:85,
  }],fishCaughtTotal:42,inventory:{rope:3},stormReef:{badge:true,landedCatch:true}});
  vi.stubGlobal('localStorage',{getItem:()=>stored,setItem:(_:string,v:string)=>{stored=v}});
  const values=new Map<string,unknown>();
  const registry={get:(k:string)=>values.get(k),set:(k:string,v:unknown)=>values.set(k,v),remove:(k:string)=>values.delete(k)} as any;
  registry.set('lesson','meet');
  expect(restoreVoyage(registry,loadGame()!)).toBe('Beach');
  expect(values.get('lesson')).toBeUndefined();
  for(const step of ['practice','fish',undefined]){
    registry.set('lesson',step);
    expect(saveFromScene({scene:{key:'Beach'},registry} as any,{x:520,y:456},true,50)).toBe(true);
    restoreVoyage(registry,loadGame()!);
    expect(values.get('lesson')).toBe(step);
    expect(values.get('party')).toMatchObject([{uid:'veteran',xp:85}]);
    expect(values.get('fishCaughtTotal')).toBe(42);
    expect(values.get('stormReef')).toMatchObject({badge:true});
    expect(values.get('inventory')).toEqual({rope:3});
  }
});
it('uses a fresh opponent and the normal attack database on every attempt',()=>{
  const old=sparringCrab();old.currentHp=0;old.moves.pop();
  const fresh=sparringCrab();
  expect(fresh.currentHp).toBe(fresh.maxHp);
  expect(MOVES[fresh.moves[0]].power).toBeGreaterThan(0);
});
it('keeps the regular shore timing and gives beginners room for one correction',()=>{
  const standard=reelRules(false),guided=reelRules(true);
  expect(standard).toEqual({half:50,speed:400,timeout:4000});
  expect(guided.half/guided.speed).toBeGreaterThan(standard.half/standard.speed);
  expect(guided.timeout*guided.speed/1000).toBeGreaterThan(2*480);
});

it('an open shell teaches attack, then demands a block before the next hit',()=>{
  expect(crabCue(0,false)).toBe('open');
  expect(sparTurn(0,'attack',55,false)).toMatchObject({step:1,hp:55,hit:true});
  expect(crabCue(1,false)).toBe('raised');
  expect(sparTurn(1,'attack',55,false)).toMatchObject({step:1,hp:49,hit:false,result:'again'});
  expect(sparTurn(1,'brace',49,false)).toMatchObject({step:2,hp:49,blocked:true});
  expect(sparTurn(2,'brace',49,false)).toMatchObject({step:2,hp:49,result:'again'});
  expect(sparTurn(1,'attack',1,false)).toMatchObject({hp:0,result:'retry'});
});
it('both practice orders need two successful blocks and three hits to win',()=>{
  for (const [reverse,moves] of [[false,['attack','brace','attack','brace','attack']],
                                 [true,['attack','brace','brace','attack','attack']]] as const) {
    let step=0;
    for (const move of moves) {
      const next=sparTurn(step,move,62,reverse);
      expect(next.hp).toBe(62);
      expect(next.result).toBe(step===4?'won':'next');
      expect(next.hit).toBe(move==='attack');
      expect(next.blocked).toBe(move==='brace');
      expect(next.step).toBe(++step);
    }
  }
});

it('Brace stops up to six points once, leaving unbraced damage unchanged',()=>{
  expect(clawDamage(5,true)).toBe(0);
  expect(clawDamage(9,true)).toBe(3);
  expect(clawDamage(9,false)).toBe(9);
});
