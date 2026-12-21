import { parseTMX, type TMXMapData } from './TMXLoader';
import { FISHING_ZONES } from '../data/fishing-zones';
import { FISH_SPECIES, type FishInstance } from '../data/fish-db';

// Hardcoded fallback values (used if TMX fetch fails)
const BEACH1_FALLBACK: TMXMapData = {
  walkable:    [{ name: 'beach', x: 1, y: 321, width: 1372, height: 227 }],
  fishing:     [{ name: 'fishing south', x: 3, y: 532, width: 1223, height: 65 }],
  colliders:   [
    { name: 'palm-left', x: 101, y: 407, width: 38, height: 12 },
    { name: 'palm-mid-right', x: 1155, y: 402, width: 31, height: 17 },
    { name: 'rock1', x: 209, y: 509, width: 53, height: 20 },
    { name: 'rock2', x: 607, y: 522, width: 54, height: 15 },
    { name: 'rock3', x: 1009, y: 506, width: 56, height: 15 },
    { name: 'crate stack', x: 1218, y: 397, width: 89, height: 44 },
  ],
  transitions: [{ name: 'to-beach2', x: 1224, y: 319, width: 148, height: 230 },
    { name: 'to-beach3', x: 0, y: 320, width: 30, height: 227 }],
  dock: [],
};

const BEACH3_FALLBACK: TMXMapData = {
  walkable:    [{ name: 'sand', x: 434, y: 258, width: 364, height: 239 }],
  fishing:     [{ name: 'fish shore', x: 676, y: 624, width: 728, height: 64 }],
  colliders:   [{ name: 'cliff', x: 416, y: 270, width: 12, height: 111 }],
  transitions: [{ name: 'to-beach1', x: 220, y: 300, width: 50, height: 260 }],
  dock: [],
};

const BEACH2_FALLBACK: TMXMapData = {
  walkable:    [{ name: 'sand-walkable', x: 211, y: 311, width: 689, height: 238 }],
  fishing:     [
    { name: 'fish shore', x: 169, y: 517, width: 732, height: 149 },
    { name: 'fish dock', x: 1279, y: 394, width: 96, height: 80 },
    { name: 'fish se nub', x: 857, y: 501, width: 157, height: 128 },
  ],
  colliders:   [
    { name: 'log2', x: 463, y: 345, width: 78, height: 15 },
    { name: 'log1', x: 277, y: 494, width: 76, height: 15 },
    { name: 'e cliff', x: 204, y: 243, width: 7, height: 234 },
    { name: 'n cliff', x: 2, y: 238, width: 209, height: 12 },
    { name: 's cliff', x: 169, y: 454, width: 41, height: 22 },
    { name: 'little rock', x: 93, y: 535, width: 41, height: 10 },
    { name: 'image palm cluster', x: 786, y: 308, width: 175, height: 63 },
    { name: 'top pole', x: 878, y: 485, width: 429, height: 15 },
    { name: 'dock poles and rope', x: 874, y: 371, width: 311, height: 15 },
    { name: 'dock poles and rope', x: 1186, y: 357, width: 127, height: 15 },
  ],
  transitions: [{ name: 'to-beach1', x: 0, y: 247, width: 90, height: 361 }],
  dock:        [{ name: '', x: 872, y: 393, width: 437, height: 82 }],
};

type Beach = 1 | 2 | 3;
const fallback = { 1: BEACH1_FALLBACK, 2: BEACH2_FALLBACK, 3: BEACH3_FALLBACK };

export function beachMap(scene: Phaser.Scene, id: Beach): TMXMapData {
  const key = `tmx-beach${id}`;
  const xml = scene.cache.text.get(key);
  const parsed = xml && parseTMX(xml);
  const map = parsed?.walkable?.length ? parsed : fallback[id];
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
  const pool = FISHING_ZONES[id === 1 ? 'dock' : 'deep_water'].fishPool;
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

    load.image('portrait-pirate', '/sprites/portraits/pirate-talk.png');
    load.image('portrait-crab-man', '/sprites/portraits/crab-man-talk.png');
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

export function queueShips(load: Phaser.Loader.LoaderPlugin) {
  // Ship sprites (20 ships)
  for (let i = 0; i < 20; i++) {
    const idx = String(i).padStart(2, '0');
    load.image(`ship-${idx}`, `/sprites/ships/ship-${idx}.png`);
  }
}

function queuePlayer(load: Phaser.Loader.LoaderPlugin) {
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
