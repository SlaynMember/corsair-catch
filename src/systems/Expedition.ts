import { reefFish } from '../data/storm-reef';
import { FISH_SPECIES, type FishInstance } from '../data/fish-db';
import { FISH_SPRITE_DB } from '../data/fish-sprite-db';
import { FISHING_ZONES, type FishingZone, type FishingZoneEntry } from '../data/fishing-zones';
import { MOVES } from '../data/move-db';
import { REEF } from '../data/storm-reef';

export const SHOAL = 'Lantern Shoal';
export const CORAL = 'Coral Atoll';
export const SKULL = 'Skull Island';
export const COVE = 'Treasure Cove';
export const HOME = 'Home Beach';
export const EAST = 'East Pier';
export const WEST = 'West Cove';
export const LURES = ['Drift', 'Copper', 'Kelp', 'Ember'] as const;
export const ROLES = ['Deckhand','Striker','Guard','Lookout'] as const;
export const ROLE_TEXT = ['Balanced', '+20% damage dealt, +10% taken', '−25% taken, −10% dealt', 'Wider survey window as lead'];
export const LURE_TEXT = ['Natural odds', 'Electric · Storm · Abyssal', 'Water · Nature', 'Fire · Normal'];
export const TIDES = ['Flood','Ebb'] as const;
export const GLOW = 0x72ffdb;
export const MASTER = 'breaker_cut';

export interface RecordEntry {
  seen: number;
  caught: number;
  glints: number;
  best: number;
  habitat: string;
}
export interface Training {
  bond: number;
  hits: number;
  role: number;
  reserve?: string;
}
export interface Expedition {
  records: Record<string,RecordEntry>;
  crew: Record<string,Training>;
  tide: number;
  lure: number;
  seals: string[];
  charted: boolean;
}
type Catch = Pick<FishInstance,'speciesId'|'level'|'glint'>;

export const sprite = (key:string) => FISH_SPRITE_DB.find(f=>f.textureKey===key);
export function art(f: Pick<FishInstance,'speciesId'>) {
  const sp = FISH_SPECIES.find(s=>s.id===Number(f.speciesId));
  return sp?.spriteGrid ? `fish-${sp.spriteGrid}-${String(sp.spriteIndex).padStart(2,'0')}` : String(f.speciesId);
}
export const kind = (f:Pick<FishInstance,'speciesId'>) =>
  FISH_SPECIES.find(s=>s.id===Number(f.speciesId))?.type ?? sprite(String(f.speciesId))?.type ?? 'Normal';
const integer = (value:unknown, limit = 999999) => Number.isInteger(value) ? Math.max(0,Math.min(limit,Number(value))) : 0;

export function train(e: Expedition, fish: FishInstance): Training {
  return e.crew[fish.uid] ??= { bond:0, hits:0, role:0 };
}
function entry(e: Expedition, key: string, habitat: string) {
  return e.records[key] ??= {seen:0,caught:0,glints:0,best:0,habitat};
}

// Rebuild only the optional expedition section. Never rewrite a legacy party or
// convert numeric evolution IDs into texture-key species.
export function migrate(raw: Partial<Expedition> | undefined, party:FishInstance[]): Expedition {
  const e:Expedition = {
    tide:integer(raw?.tide,1), lure:integer(raw?.lure,LURES.length-1),
    records:Object.create(null), crew:Object.create(null),
    seals:[CORAL,SKULL].filter(s=>Array.isArray(raw?.seals) && raw.seals.includes(s)),
    charted:raw?.charted===true,
  };
  for (const key of Object.keys(raw?.records ?? {})) {
    const r=raw.records[key];
    if (!sprite(key) || !r) continue;
    e.records[key] = { seen:Math.max(integer(r.seen),integer(r.caught)), caught:integer(r.caught),
      glints:integer(r.glints), best:integer(r.best), habitat:typeof r.habitat==='string'?r.habitat:'At sea' };
  }
  for (const fish of party) {
    const t = raw?.crew?.[fish.uid];
    e.crew[fish.uid]={hits:integer(t?.hits,3), bond:integer(t?.bond,2), role:integer(t?.role,3),
      reserve:t?.reserve && MOVES[t.reserve] ? t.reserve : undefined};
    // Only count confirmed texture-key catches. Starters can share art with other species.
    const id=String(fish.speciesId);
    if (!sprite(id) || e.records[id]) continue;
    const r=entry(e,id,'Legacy crew');
    r.seen=r.caught=1;
    r.glints=fish.glint ? 1 : 0;
    r.best=fish.level;
  }
  return e;
}

export function journal(registry: Phaser.Data.DataManager): Expedition {
  let e: Expedition = registry.get('expedition');
  if (!e) {
    e=migrate(undefined,registry.get('party') ?? []);
    registry.set('expedition',e);
  }
  return e;
}

const docks = FISHING_ZONES.dock.fishPool, deep = FISHING_ZONES.deep_water.fishPool;
const coral = FISHING_ZONES.coral_reef.fishPool, storm = FISHING_ZONES.storm_zone.fishPool;
function visitor(key:string, lo:number, hi:number, weight = 4): FishingZoneEntry {
  return {textureKey:`fish-${key}`,minLevel:lo,maxLevel:hi,weight};
}
// First two entries are alternating tide visitors. All others are resident.
export const waters: Record<string,FishingZoneEntry[]> = {
  [HOME]: [docks[8],docks[7],...docks.slice(0,7)],
  [EAST]: [deep[1],deep[4],deep[5],deep[0],deep[6],visitor('2-04',8,12)],
  [WEST]: [visitor('2-13',8,12),deep[3],deep[2],deep[6],visitor('2-01',7,11)],
  [CORAL]: [coral[6],coral[5],...coral.slice(0,5),visitor('2-11',8,11)],
  [COVE]: [visitor('1-12',10,14),visitor('2-15',9,13),visitor('1-01',9,14),docks[0],deep[5]],
  [SKULL]: [visitor('2-19',12,16),visitor('1-18',12,16),deep[0],deep[1],deep[3],deep[4]],
  [REEF]: [storm[0],storm[4],storm[1],storm[2],storm[3],storm[5]],
  [SHOAL]: [visitor('2-16',16,19),visitor('3-05',15,19),visitor('1-00',15,18),visitor('3-02',15,19),visitor('3-04',16,19)],
};
export const targets = (key:string, lure:number) => !!lure && LURE_TEXT[lure]?.split(' · ').includes(sprite(key)?.type ?? '');
export function pool(habitat:string,e:Expedition): FishingZone {
  const fishPool = waters[habitat].flatMap((f,i) => i<2 && i!==e.tide ? [] :
    [{...f,weight:f.weight*(targets(f.textureKey,e.lure)?4:1)}]);
  return {id:habitat, name:habitat, description:TIDES[e.tide], fishPool};
}

export function sight(e:Expedition, habitat:string, key:string) {
  const r = entry(e,key,habitat);
  r.seen++; r.habitat=habitat;
}
export function catalog(e:Expedition, habitat:string, f:Catch, party:FishInstance[]) {
  const r=entry(e,art(f),habitat);
  if (party[0] && !r.caught) bond(e,party[0]);
  r.caught++; r.seen=Math.max(r.seen,r.caught);
  r.best=Math.max(r.best,f.level);
  r.habitat=habitat;
  if (f.glint) r.glints++;
  e.tide=1-e.tide;
}
export const glint = (focused:boolean, roll=Math.random()) => roll < (focused ? .2 : .025);
export const survey = (ms:number, lookout:boolean) => Math.abs(ms-960) <= (lookout ? 425 : 250);
export const reelWindow = (focused:boolean) => focused ? 94 : 64;

export function bond(e:Expedition, fish:FishInstance) {
  const t=train(e,fish);
  t.bond=Math.min(2,t.bond+1);
}
export function lead(party:FishInstance[], index:number) {
  if (!party[index] || party[index].currentHp<=0) return false;
  party.unshift(...party.splice(index,1));
  return true;
}
export function practice(e:Expedition,fish:FishInstance) {
  const t=train(e,fish);
  if (t.hits>=3 || ++t.hits<3 || fish.moves.includes(MASTER)) return false;
  const moves=fish.moves.slice();
  if (moves.length>=4) t.reserve=moves.pop();
  fish.moves=[...moves,MASTER];
  return true;
}
export function swapReserve(t:Training,fish:FishInstance) {
  if (!t.reserve) return;
  const moves=fish.moves.slice();
  const spare=t.reserve;
  t.reserve=moves.pop();
  fish.moves=[...moves,spare];
}
export function adjustDamage(damage:number, t:Training, attacking:boolean, ward=false) {
  const multiplier = attacking ? [1,1.2,.9,1] : [1,1.1,.75,1];
  const shield=(!attacking && ward && t.bond>=2) ? .5 : 1;
  return Math.max(1,Math.round(damage*multiplier[t.role]*shield));
}
export function chart(e:Expedition, party:FishInstance[]) {
  if (e.seals.length && party.some(f=>train(e,f).bond>=2)) e.charted=true;
  return e.charted;
}

export function coast(scene:string) {
  return scene==='Beach2' ? EAST : scene==='Beach3' ? WEST : HOME;
}

// These are short tactical challenges. The Dread Corsair keeps the original party and rolls.
export const captains:Record<string,{name:string; hint:string; roster:[string,number][]}> = {
  [CORAL]: { name:'Captain Barnacle', hint:'Lv 5 Fire • Bring Water for a double hit', roster:[['fish-2-05',5]] },
  [SKULL]: { name:'Admiral Ironhook', hint:'Lv 9–10 • Try Nature, then switch to Water', roster:[['fish-1-02',9],['fish-1-15',10]] },
};
export function rivalParty(port:string) {
  return captains[port].roster.map(([textureKey,level],index) => ({
    ...reefFish({textureKey,level}), uid:`captain_${index}`,
  }));
}
