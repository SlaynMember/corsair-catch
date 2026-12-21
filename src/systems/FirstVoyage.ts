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
