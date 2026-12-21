import type { FishInstance } from '../data/fish-db';

// Only New Game opts in. A legacy save, a shortcut or a completed lesson
// must never be interpreted as an unfinished introduction.
export type Lesson = 'meet' | 'practice' | 'fish';
export function resumeLesson(stage:unknown, hasStarter:boolean, scene:string):Lesson | undefined {
  if (scene !== 'Beach') return;
  if (!hasStarter) return stage === 'meet' ? 'meet' : undefined;
  return stage === 'practice' || stage === 'fish' ? stage : undefined;
}

export function sparringCrab():FishInstance {
  return {
    uid:'practice-crab', speciesId:0, nickname:'Coach Crab', level:1,
    xp:0, currentHp:9, maxHp:9, moves:['tackle'],
    iv:{hp:1,attack:1,defense:1,speed:1},
  };
}

// The tutorial teaches the actual reel, with a slower marker and a more
// forgiving first target. Unassisted beach fishing keeps its original odds.
export function reelRules(guided:boolean) {
  return guided ? {half:82, speed:235, timeout:8000} : {half:50, speed:400, timeout:4000};
}

// Both crabs use the same block amount, applied after normal combat rolls.
export const clawDamage=(damage:number,braced:boolean)=>braced ? Math.max(0,damage-6) : damage;

export type SparAction = 'attack' | 'brace';

// The first example of each action is fixed. Read both cues independently
// in the second pair. Finish on an opening, regardless of their order.
export function crabCue(step:number, doubleClaw:boolean): 'open' | 'raised' {
  return step===1 || step===(doubleClaw ? 2 : 3) ? 'raised' : 'open';
}

export function sparTurn(step:number, action:SparAction, hp:number, doubleClaw:boolean) {
  const raised=crabCue(step,doubleClaw)==='raised';
  const hit=!raised && action==='attack';
  const blocked=raised && action==='brace';
  if (raised) hp=Math.max(0,hp-clawDamage(6,blocked));
  if (hit || blocked) step++;
  const result=hp===0?'retry':step===5?'won':hit || blocked?'next':'again';
  return {step,hp,hit,blocked,result};
}
