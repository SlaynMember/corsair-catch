import { ENEMIES, buildBossParty } from './enemy-db';
import type { FishInstance } from './fish-db';
import { FISH_SPRITE_DB } from './fish-sprite-db';
import { FISHING_ZONES, rollFishFromZone } from './fishing-zones';
import { MOVES } from './move-db';

export const REEF = 'Storm Reef';
export const CREST = 'storm-crest';
export const STORM_POOL = FISHING_ZONES.storm_zone;
export const DREAD_CORSAIR = ENEMIES.find(enemy => enemy.id === 'dread_corsair');

export function corsairParty() {
  return buildBossParty(DREAD_CORSAIR);
}

// Use the same texture-key species IDs that shore catches already save. Some
// sprite names differ from the numeric evolution families sharing their art.
export function reefFish(roll = rollFishFromZone(STORM_POOL)): FishInstance {
  const sprite = FISH_SPRITE_DB.find(f => f.textureKey === roll.textureKey);
  if (!sprite) throw new Error(`Unknown reef fish ${roll.textureKey}`);
  const maxHp = sprite.baseHP + roll.level * 2;
  return {
    uid: `reef_${Date.now()}`, speciesId: sprite.textureKey, nickname: sprite.name,
    level: roll.level, xp: 0, currentHp: maxHp, maxHp,
    moves: sprite.suggestedMoves.filter(move => MOVES[move]).slice(0, 4),
    iv: { hp: 10, attack: 10, defense: 10, speed: 10 },
  };
}

export const REEL_RADIUS = 64;
export function reelPosition(ms: number) {
  // Triangle wave, independent of frame rate, with one complete pass per 2.8s.
  return 240 - Math.abs(480 - (ms % 2800) * 960 / 2800);
}

export function landed(marker: number, zone: number) {
  return Math.abs(marker - zone) <= REEL_RADIUS;
}
