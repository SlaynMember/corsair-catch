import { parseTMX, type TMXMapData } from './TMXLoader';
import { EAST, HOME, WEST, waters } from './Expedition';
import { SHIPS } from '../data/ship-db';
import { FISH_SPECIES, type FishInstance } from '../data/fish-db';

import fallback from '../data/coast-backup.json';

type Beach = 1 | 2 | 3;

export function beachMap(scene: Phaser.Scene, id: Beach): TMXMapData {
  const key = `tmx-beach${id}`;
  const xml = scene.cache.text.get(key);
  const parsed = xml && parseTMX(xml);
  const valid = parsed && parsed.walkable.length && parsed.fishing.length &&
    parsed.colliders.length && (id !== 2 || parsed.dock.length) &&
    fallback[id].transitions.every(exit => parsed.transitions.some(t => t.name === exit.name));
  const map = valid ? parsed : fallback[id];
  scene.registry.set(key, map);
  return map;
}

export function queueFish(scene: Phaser.Scene, keys: string[], party: FishInstance[] = []) {
  const textures = new Set(keys);
  for (const fish of party) {
    const id = fish.speciesId;
    if (typeof id === 'string' && /^fish-[123]-\d\d$/.test(id)) textures.add(id);
    const species = FISH_SPECIES.find(s => s.id === Number(id));
    if (species?.spriteGrid && species.spriteIndex != null) {
      textures.add(`fish-${species.spriteGrid}-${String(species.spriteIndex).padStart(2, '0')}`);
    }
  }
  for (const key of textures) {
    if (!scene.textures.exists(key)) scene.load.image(key, `/sprites/fish/${key}.png`);
  }
}

// Phaser skips cached keys. Each scene also queues its direct dependencies so
// a cold start or a dev warp cannot arrive before its map and sprites.
export function queueBeach(scene: Phaser.Scene, id: Beach, party: FishInstance[] = []) {
  const load = scene.load;
  const map = `tmx-beach${id}`;
  if (!scene.cache.text.exists(map)) load.text(map, `/maps/beach${id}bounds.tmx`, { responseType: 'text', timeout: 8000 });
  const suffix = id === 1 ? '' : id;
  load.image(`bg-beach${suffix}`, `/backgrounds/beach${suffix}-bg.png`);
  const pool = waters[id===1 ? HOME : id===2 ? EAST : WEST];
  const keys = pool.map(entry => entry.textureKey);
  if (id === 1) keys.push('fish-1-04', 'fish-1-05', 'fish-1-08');
  queueFish(scene, keys, party);
  queuePlayer(load);
  queueScenery(load);
  const enemies = id === 1 ? ['crab-basic', 'gull'] : ['hermit', 'jelly'];
  for (const enemy of enemies) {
    for (const dir of ['east','west','north','south','north-east','north-west','south-east','south-west']) {
      load.image(`${enemy}-${dir}`, `/sprites/${enemy}/${dir}.png`);
    }
  }
  if (id === 1) {
    load.svg('storm-crest', '/sprites/items/storm-crest.svg');
    // Gull walk animation (scary waddle — east, south, west × 8 frames)
    ['east', 'south', 'west'].forEach(dir => {
      for (let i = 0; i < 8; i++) {
        load.image(`gull-walk-${dir}-${i}`, `/sprites/gull/walk/${dir}/frame_00${i}.png`);
      }
    });

    // "Completely Normal Crab" NPC — idle + walk + static directions
    ['east','west','north','south','north-east','north-west','south-east','south-west'].forEach(dir => {
      load.image(`normal-crab-${dir}`, `/sprites/normal-crab/normal-crab-${dir}.png`);
    });
    for (let i = 0; i < 4; i++) {
      load.image(`normal-crab-idle-south-${i}`, `/sprites/normal-crab/normal-crab-idle-south-${i}.png`);
    }
    ['south','west','north','south-west','north-east'].forEach(dir => {
      for (let i = 0; i < 4; i++) {
        load.image(`normal-crab-walk-${dir}-${i}`, `/sprites/normal-crab/normal-crab-walk-${dir}-${i}.png`);
      }
    });

    return;
  }
  // Hermit walk (east, west × 8 frames) + angry idle (south × 7 frames)
  ['east', 'west'].forEach(dir => {
    for (let i = 0; i < 8; i++) {
      load.image(`hermit-walk-${dir}-${i}`, `/sprites/hermit/walk/${dir}/frame_00${i}.png`);
    }
  });
  for (let i = 0; i < 7; i++) {
    load.image(`hermit-angry-${i}`, `/sprites/hermit/angry/south/frame_00${i}.png`);
  }

  // Jelly pounce animation (running slide — east, west × 6 frames)
  ['east', 'west'].forEach(dir => {
    for (let i = 0; i < 6; i++) {
      load.image(`jelly-walk-${dir}-${i}`, `/sprites/jelly/walk/${dir}/frame_00${i}.png`);
    }
  });

  if (id === 2) {
    // Old Fisherman NPC — 8 directional statics
    ['east','west','north','south','north-east','north-west','south-east','south-west'].forEach(dir => {
      load.image(`fisherman-${dir}`, `/sprites/fisherman/${dir}.png`);
    });
    // Fisherman idle (south, north × 4 frames)
    ['south', 'north'].forEach(dir => {
      for (let i = 0; i < 4; i++) {
        load.image(`fisherman-idle-${dir}-${i}`, `/sprites/fisherman/idle/${dir}/frame_${String(i).padStart(3, '0')}.png`);
      }
    });
    // Fisherman drunk stumble (east, west × 16 frames)
    ['east', 'west'].forEach(dir => {
      for (let i = 0; i < 16; i++) {
        load.image(`fisherman-stumble-${dir}-${i}`, `/sprites/fisherman/stumble/${dir}/frame_${String(i).padStart(3, '0')}.png`);
      }
    });
    // Fisherman drinking (east, west × 6 frames)
    ['east', 'west'].forEach(dir => {
      for (let i = 0; i < 6; i++) {
        load.image(`fisherman-drink-${dir}-${i}`, `/sprites/fisherman/drinking/${dir}/frame_${String(i).padStart(3, '0')}.png`);
      }
    });
  } else {
    queuePirates(load);
  }
}

function queuePirates(load: Phaser.Loader.LoaderPlugin) {
  // Evil pirate — overworld rotations (4 dir) + walk (east, west × 4 frames)
  ['south', 'east', 'west', 'north'].forEach(dir => {
    load.image(`evil-pirate-${dir}`, `/sprites/evil-pirate/${dir}.png`);
  });
  ['east', 'west'].forEach(dir => {
    for (let i = 0; i < 4; i++) {
      load.image(`evil-pirate-walk-${dir}-${i}`, `/sprites/evil-pirate/walk/${dir}/frame_00${i}.png`);
    }
  });
  // Evil pirate — battle animations
  ['east', 'west'].forEach(dir => {
    for (let i = 0; i < 8; i++) {
      load.image(`evil-pirate-idle-${dir}-${i}`, `/sprites/evil-pirate/battle/idle/${dir}/frame_00${i}.png`);
    }
    for (let i = 0; i < 6; i++) {
      load.image(`evil-pirate-attack-${dir}-${i}`, `/sprites/evil-pirate/battle/attack/${dir}/frame_00${i}.png`);
      load.image(`evil-pirate-hurt-${dir}-${i}`, `/sprites/evil-pirate/battle/hurt/${dir}/frame_00${i}.png`);
    }
  });
  for (let i = 0; i < 7; i++) {
    load.image(`evil-pirate-death-${i}`, `/sprites/evil-pirate/battle/death/south/frame_00${i}.png`);
  }
  for (let i = 0; i < 5; i++) {
    load.image(`evil-pirate-getup-south-${i}`, `/sprites/evil-pirate/battle/getup/south/frame_00${i}.png`);
    load.image(`evil-pirate-getup-east-${i}`, `/sprites/evil-pirate/battle/getup/east/frame_00${i}.png`);
  }
}

export function queueBattle(scene: Phaser.Scene, enemies: FishInstance[], enemyKey?: string) {
  const load = scene.load;
  const party: FishInstance[] = scene.registry.get('party') ?? [];
  const possibleEvolutions = party.map(fish => ({
    ...fish, speciesId: FISH_SPECIES.find(s => s.id === fish.speciesId)?.evolvesInto ?? fish.speciesId,
  }));
  queueFish(scene, [], [...party, ...possibleEvolutions, ...enemies]);
  if (enemyKey === 'evil-pirate') {
    queuePirates(load);
    load.image('portrait-evil-pirate', '/sprites/portraits/evil-pirate-talk.png');
  } else if (enemyKey === 'crab-basic' || (!enemyKey && enemies[0]?.speciesId === 0)) {
    // Crab battle sprites (idle, attack, hurt, walk × 4 frames)
    ['idle', 'attack', 'hurt', 'walk'].forEach(anim => {
      for (let i = 0; i < 4; i++) {
        load.image(`crab-battle-${anim}-${i}`, `/sprites/crab-battle/${anim}-${i}.png`);
      }
    });
  } else if (enemyKey && ['jelly', 'hermit', 'gull'].includes(enemyKey)) {
    load.image(`${enemyKey}-battle`, `/sprites/${enemyKey}-battle/${enemyKey}-battle.png`);
  }
}

// The beach can still be decoding previews when the captain leaves. Reuse
// a loaded hull, but give a late gameplay request its own key so two scene
// loaders can never insert different textures under the same name.
export function shipTexture(scene: Phaser.Scene, index: number) {
  const key = `ship-${String(index).padStart(2, '0')}`;
  return scene.textures.exists(key) ? key : `voyage-${key}`;
}

export function queueShip(scene: Phaser.Scene, index: number) {
  const key = shipTexture(scene, index);
  if (!scene.textures.exists(key)) {
    scene.load.image(key, `/sprites/ships/ship-${String(index).padStart(2, '0')}.png`);
  }
}

export function queueShips(scene: Phaser.Scene) {
  let pending = false;
  // Checking only the last ship misses interrupted or out-of-order downloads.
  for (const {spriteIndex} of SHIPS) {
    if (scene.textures.exists(shipTexture(scene, spriteIndex))) continue;
    const key = `ship-${String(spriteIndex).padStart(2, '0')}`;
    scene.load.image(key, `/sprites/ships/${key}.png`);
    pending = true;
  }
  return pending;
}

export function queuePlayer(load: Phaser.Loader.LoaderPlugin) {
  // Idle animations (breathing-idle) — no north direction
  // Skip east run frames — already loaded by PreloadScene
  const idleDirections = ['east', 'north-east', 'north-west', 'south-east', 'south-west', 'south', 'west'];
  idleDirections.forEach(dir => {
    for (let i = 0; i < 4; i++) {
      load.image(
        `pirate-idle-${dir}-${i}`,
        `/sprites/pirate/breathing-idle/${dir}/frame_00${i}.png`
      );
    }
  });

  // Run animations — all 8 directions (skip east, already loaded)
  const runDirections = ['north-east', 'north-west', 'north', 'south-east', 'south-west', 'south', 'west'];
  runDirections.forEach(dir => {
    for (let i = 0; i < 4; i++) {
      load.image(
        `pirate-run-${dir}-${i}`,
        `/sprites/pirate/running-4-frames/${dir}/frame_00${i}.png`
      );
    }
  });

  // Pickup animations
  const pickupDirs = ['east', 'south', 'west'];
  pickupDirs.forEach(dir => {
    for (let i = 0; i < 5; i++) {
      load.image(
        `pirate-pickup-${dir}-${i}`,
        `/sprites/pirate/picking-up/${dir}/frame_00${i}.png`
      );
    }
  });

  // Pirate fishing animation (east-facing, 2 frames — west is flipX in code)
  load.image('pirate-fish-east-0', '/sprites/pirate/fishing/east/frame_000.png');
  load.image('pirate-fish-east-1', '/sprites/pirate/fishing/east/frame_001.png');

  // Pirate fishing-cast animation (north, east, south, west × 16 frames)
  ['north', 'east', 'south', 'west'].forEach(dir => {
    for (let i = 0; i < 16; i++) {
      const idx = String(i).padStart(3, '0');
      load.image(`pirate-cast-${dir}-${i}`, `/sprites/pirate/fishing-cast/${dir}/frame_${idx}.png`);
    }
  });

  // Pirate drinking animation (south × 6 frames)
  for (let i = 0; i < 6; i++) {
    load.image(`pirate-drink-south-${i}`, `/sprites/pirate/drinking/south/frame_${String(i).padStart(3, '0')}.png`);
  }
}

function queueScenery(load: Phaser.Loader.LoaderPlugin) {
  // Ground item icons
  load.image('item-wood', '/sprites/items/wood.png');
  load.image('item-rope', '/sprites/items/rope.png');
  load.image('item-bait', '/sprites/items/bait.png');
  load.image('item-chest', '/sprites/items/chest.png');

  load.image('palm-tree',  '/sprites/environment/palm-tree.png');
  load.image('item-bottle', '/sprites/items/message-bottle.png');
  load.image('env-shell-1', '/sprites/environment/shell-1.png');
  load.image('env-shell-2', '/sprites/environment/shell-2.png');
  load.image('env-shell-3', '/sprites/environment/shell-3.png');
  load.image('env-crate',   '/sprites/environment/crate.png');
  load.image('env-crate-stack', '/sprites/environment/crate-stack.png');
  load.image('env-anchor',  '/sprites/environment/anchor.png');
  load.image('env-rocks',     '/sprites/environment/rocks.png');
  load.image('env-rocks-med', '/sprites/environment/rocks-med.png');
  load.image('env-rocks-sm',  '/sprites/environment/rocks-sm.png');
  load.image('env-starfish',  '/sprites/environment/starfish.png');
  load.image('env-seaweed',   '/sprites/environment/seaweed.png');
  load.image('env-driftwood', '/sprites/environment/driftwood.png');
}
