import { resumeLesson, type Lesson } from './FirstVoyage';
import { type Expedition, journal, migrate } from './Expedition';
import { FishInstance } from '../data/fish-db';

// ── Save Data Interface ────────────────────────────────────────────────────────
type Location = 'Beach' | 'Beach2' | 'Beach3' | 'Sailing' | 'StormReef';
export interface SaveData {
  lesson?: Lesson;
  expedition?: Expedition;
  position?: { scene: Location; x: number; y: number; port?: string; course?: string };
  playerX: number;
  playerY: number;
  party: FishInstance[];
  inventory: Record<string, number>;
  collectedItems: string[];    // IDs of ground items already picked up
  hasRod: boolean;             // player has a fishing rod
  starterChosen: boolean;
  selectedShip?: number; // sprite index, zero is the starter dory
  fishCaughtTotal?: number;
  stormReef?: { landedCatch: boolean; badge: boolean };
  playtime: number;          // seconds
  savedAt: number;           // Date.now() timestamp
}

const SAVE_KEY = 'corsair-catch-save';
const AUTO_SAVE_INTERVAL = 60_000; // 60 seconds

// ── Pure functions (no Phaser dependency) ──────────────────────────────────────

/** Check if a save exists in localStorage */
export function hasSave(): boolean {
  try {
    return localStorage.getItem(SAVE_KEY) !== null;
  } catch {
    return false;
  }
}

/** Load save data from localStorage. Returns null if no save or corrupt data. */
export function loadGame(): SaveData | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as SaveData;
    if (!Array.isArray(data.party)) return null;
    if (![data.playerX, data.playerY].every(Number.isFinite)) {
      data.playerX = 640;
      data.playerY = 460;
    }
    // A legacy party is never replaced by a starter just because a flag is absent.
    data.starterChosen = data.party.length > 0;
    data.hasRod = data.hasRod || data.starterChosen;
    if (data.position && !['Beach','Beach2','Beach3','StormReef','Sailing'].includes(data.position.scene)) {
      delete data.position;
    }
    return data;
  } catch {
    return null;
  }
}

/** Serialize and write save data to localStorage */
export function saveGame(data: SaveData): boolean {
  try {
    data.savedAt = Date.now();
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

/** Delete save data */
export function deleteSave(): void {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    // silently fail
  }
}

// Clear only run state. Preferences and already loaded maps belong to the game.
export function resetVoyage(registry: Phaser.Data.DataManager) {
  for (const key of ['party', 'inventory', '_pendingSave', 'collectedItems', 'hasRod',
    'lesson', 'selectedShip', 'fishCaughtTotal', 'stormReef', 'playtime', 'port', 'course', '_resumePoint', 'expedition']) {
    registry.remove(key);
  }
  registry.set('starterPicked', false);
}

// ── Phaser scene helper: gather state + save ───────────────────────────────────

/** Collect current game state from a BeachScene and save it */
export function saveFromScene(scene: Phaser.Scene, player: { x: number; y: number }, starterChosen: boolean, playtime: number): boolean {
  const party = (scene.registry.get('party') as FishInstance[]) || [];
  const inventory = (scene.registry.get('inventory') as Record<string, number>) || {};
  const collectedItems = (scene.registry.get('collectedItems') as string[]) || [];
  const hasRod = scene.registry.get('hasRod') === true;

  const here = (scene.scene?.key ?? 'Beach') as Location;
  scene.registry.set('playtime', playtime);
  const data: SaveData = {
    // Older clients only understand Home coordinates.
    playerX: here === 'Beach' ? player.x : 62,
    playerY: here === 'Beach' ? player.y : 460,
    lesson: resumeLesson(scene.registry.get("lesson"), starterChosen, here),
    expedition: journal(scene.registry),
    position: { scene:here, x:player.x, y:player.y, port:scene.registry.get('port'), course:scene.registry.get('course') },
    party,
    inventory,
    collectedItems,
    hasRod,
    starterChosen,
    selectedShip: scene.registry.get('selectedShip') ?? 0,
    fishCaughtTotal: scene.registry.get('fishCaughtTotal') ?? 0,
    stormReef: scene.registry.get('stormReef'),
    playtime,
    savedAt: Date.now(),
  };

  return saveGame(data);
}

// ── Auto-save timer management ─────────────────────────────────────────────────

/**
 * Start the auto-save timer on a Phaser scene.
 * Returns the timer event so it can be cancelled if needed.
 */
export function startAutoSave(
  scene: Phaser.Scene,
  getPlayer: () => { x: number; y: number },
  getStarterChosen: () => boolean,
  getPlaytime: () => number,
): Phaser.Time.TimerEvent {
  return scene.time.addEvent({
    delay: AUTO_SAVE_INTERVAL,
    loop: true,
    callback: () => {
      const p = getPlayer();
      saveFromScene(scene, p, getStarterChosen(), getPlaytime());
    },
  });
}

// Only restore whitelisted scenes. Each scene validates the point against its own map.
export function restoreVoyage(registry: Phaser.Data.DataManager, save: SaveData): Location {
  resetVoyage(registry);
  const destination = save.starterChosen ? save.position?.scene ?? 'Beach' : 'Beach';
  registry.set('lesson', resumeLesson(save.lesson, save.starterChosen, destination));
  registry.set('party', save.party);
  registry.set('expedition', migrate(save.expedition, save.party));
  registry.set('inventory', save.inventory ?? {});
  registry.set('collectedItems', save.collectedItems ?? []);
  registry.set('selectedShip', save.selectedShip ?? 0);
  registry.set('fishCaughtTotal', save.fishCaughtTotal ?? Math.max(0, save.party.length - 1));
  registry.set('playtime', save.playtime ?? 0);
  registry.set('hasRod', save.hasRod);
  if (save.stormReef) registry.set('stormReef', save.stormReef);
  if (destination === 'Beach') registry.set('_pendingSave', save);
  else {
    registry.set('starterPicked', true);
    registry.set('_resumePoint', save.position);
    registry.set('port', save.position?.port);
    registry.set('course', save.position?.course);
  }
  return destination;
}

// Save at arrival, during travel and when a tab is suspended. Never checkpoint a
// paused scene underneath a battle or keep its event handlers after shutdown.
export function watchPosition(scene: Phaser.Scene, point: {x:number; y:number}, time?: () => number) {
  const tick = () => {
    if (!scene.scene.isActive() || !scene.registry.get('starterPicked')) return;
    saveFromScene(scene, point, true, time?.() ?? scene.registry.get('playtime') ?? 0);
  };
  const hide = () => { if (document.hidden) tick(); };
  window.addEventListener('pagehide', tick);
  document.addEventListener('visibilitychange', hide);
  scene.events.once('shutdown', () => {
    window.removeEventListener('pagehide', tick);
    document.removeEventListener('visibilitychange', hide);
  });
  scene.time.addEvent({ delay:5000, loop:true, callback:tick });
  scene.events.on('resume', tick);
  scene.events.once('shutdown', () => scene.events.off('resume', tick));
  if (scene.registry.get('starterPicked')) saveFromScene(scene, point, true, time?.() ?? scene.registry.get('playtime') ?? 0);
}
