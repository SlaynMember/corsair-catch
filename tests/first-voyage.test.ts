import { afterEach, expect, it, vi } from 'vitest';
import { reelRules, resumeLesson, sparringCrab } from '../src/systems/FirstVoyage';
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
