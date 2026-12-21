import { afterEach, describe, expect, it, vi } from 'vitest';
import { FISH_SPECIES } from '../src/data/fish-db';
import { MOVES } from '../src/data/move-db';
import { corsairParty, landed, reefFish, reelPosition, REEL_RADIUS, STORM_POOL } from '../src/data/storm-reef';
import { loadGame, resetVoyage, saveFromScene, saveGame } from '../src/systems/SaveSystem';
import { addBattleXP } from '../src/systems/XPSystem';

describe('Storm Reef', () => {
  it('uses the six local species, all with valid damaging moves and full HP', () => {
    const seen = new Set();
    for (const { textureKey, minLevel, maxLevel } of STORM_POOL.fishPool) {
      for (const level of [minLevel, maxLevel]) {
        const fish = reefFish({textureKey, level});
        expect(fish.speciesId).toBe(textureKey);
        expect(fish.currentHp).toBe(fish.maxHp);
        expect(fish.level).toBe(level);
        expect(fish.moves.length).toBeLessThanOrEqual(4);
        expect(fish.moves.every(m => !!MOVES[m])).toBe(true);
        expect(fish.moves.some(m => MOVES[m].power > 0)).toBe(true);
        seen.add(fish.speciesId);
      }
    }
    expect(seen.size).toBe(6);
  });

  it('builds a fresh, playable three-fish Dread Corsair party on each challenge', () => {
    const rivals = corsairParty();
    expect(rivals.map(f=>[f.nickname,f.level])).toEqual([['Depthwalker',14],['Tempestfang',13],['Blazefin',15]]);
    for (const rival of rivals) {
      expect(FISH_SPECIES.some(f=> f.id === rival.speciesId)).toBe(true);
      expect(rival.moves.every(m=>!!MOVES[m])).toBe(true);
      rival.currentHp = 0;
    }
    expect(corsairParty().every(f=>f.currentHp > 0)).toBe(true);
  });

  it('matches the rendered green band, even on the return pass at a low frame rate', () => {
    expect([0,700,1400,2100,2800].map(reelPosition)).toEqual([-240,0,240,0,-240]);
    for (const target of [-146,0,146]) {
      expect(landed(target+REEL_RADIUS,target)).toBe(true);
      expect(landed(target-REEL_RADIUS-1,target)).toBe(false);
      for (const begin of [0,1400]) {
        const frames = Array.from({length:21},(_,i)=>reelPosition(begin+i*1000/15));
        expect(frames.filter(pos=>landed(pos,target)).length).toBeGreaterThanOrEqual(5);
      }
    }
  });

  it('cannot knock out a high-HP legacy starter on level up', () => {
    const fish = {...reefFish(),speciesId:5,level:5,maxHp:62,currentHp:1};
    expect(addBattleXP(fish,14,FISH_SPECIES).leveledUp).toBe(true);
    expect(fish.maxHp).toBeGreaterThanOrEqual(62);
    expect(fish.currentHp).toBeGreaterThan(0);
  });
});

describe('Voyage checkpoints', () => {
  afterEach(()=>vi.unstubAllGlobals());
  function setup() {
    const registry = new Map<string,unknown>([
      ['stormReef', { landedCatch:true,badge:true }], ['party',[reefFish()]],
      ['inventory',{bait:4}], ['selectedShip',2], ['fishCaughtTotal',7], ['hasRod',true],
      ['muted',true], ['starterPicked',true],
    ]);
    const scene = {registry:Object.assign(registry,{remove:registry.delete})} as unknown as Phaser.Scene;
    const store = new Map<string,string>();
    vi.stubGlobal('localStorage',{getItem:(k:string)=>store.get(k), setItem:(k:string,v:string)=>store.set(k,v)});
    return {scene,registry,store};
  }
  it('round-trips the crest, catch, selected ship and old fields under the original key', () => {
    const {scene,registry,store} = setup();
    expect(saveFromScene(scene,{x:62,y:460},true,120)).toBe(true);
    expect(store.has('corsair-catch-save')).toBe(true);
    expect(loadGame()).toMatchObject({
      stormReef:{landedCatch:true,badge:true}, party:registry.get('party'), inventory:{bait:4},
      selectedShip:2, fishCaughtTotal:7, playtime:120, starterChosen:true, hasRod:true,
    });
    resetVoyage(scene.registry);
    expect(registry.has('stormReef')).toBe(false);
    expect(registry.has('party')).toBe(false);
    expect(registry.get('muted')).toBe(true);
    expect(registry.get('starterPicked')).toBe(false);
  });
  it('reports a failed write without erasing the previous checkpoint', () => {
    const {scene} = setup();
    saveFromScene(scene,{x:62,y:460},true,119);
    const previous = loadGame();
    localStorage.setItem = () => { throw Error('storage full'); };
    expect(saveGame({...previous, playtime:200})).toBe(false);
    expect(loadGame()).toEqual(previous);
  });
});
