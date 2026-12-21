import { isInZone, type TMXMapData } from './TMXLoader';
type Point = { x: number; y: number };

// Interaction origin and collision footprint both follow the pirate's shadow.
export function fits(map: TMXMapData, x: number, y: number, spawning = false) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 16 || x > 1264 || y < 32 || y > 688) return false;
  const feet = y + 16;
  if (spawning && (isInZone(x, y, map.transitions) || isInZone(x, feet, map.transitions))) return false;
  if (map.colliders.some(r => x+8 > r.x && x-8 < r.x+r.width && feet+4 > r.y && feet-4 < r.y+r.height)) return false;
  for (const dx of [-8, 8]) for (const dy of [-4, 4]) {
    if (!isInZone(x+dx, feet+dy, map.walkable) && !isInZone(x+dx, feet+dy, map.dock)) return false;
  }
  return true;
}

// Sweep along the actual union of sand, ramps and planks. Test axes separately
// so a diagonal stick slides along a bank even after a slow frame.
export function walk(map: TMXMapData, from: Point, to: Point) {
  let { x, y } = from;
  const steps = Math.ceil(Math.max(Math.abs(to.x-x), Math.abs(to.y-y)) / 3);
  if (!Number.isFinite(steps) || steps > 500 || !steps) return from;
  const dx = (to.x-x)/steps, dy = (to.y-y)/steps;
  for (let i = 0; i < steps; ++i) {
    if (fits(map, x+dx, y)) x += dx;
    if (fits(map, x, y+dy)) y += dy;
  }
  return { x, y };
}

export function bindCoast(scene: Phaser.Scene, player: Phaser.Physics.Arcade.Sprite, map: TMXMapData, spawn: Point) {
  const body = player.body as Phaser.Physics.Arcade.Body;
  body.setSize(8, 4);
  body.setOffset(12, 22);
  scene.physics.world.setBounds(0, 0, 1280, 720);
  player.setCollideWorldBounds(true);
  const position: Point = scene.registry.get('_resumePoint') ?? player;
  scene.registry.remove('_resumePoint');
  let last = fits(map, position.x, position.y, true) ? { x:position.x, y:position.y } : spawn;
  const sync = () => {
    body.reset(last.x, last.y);
    body.updateFromGameObject();
  };
  sync();
  const constrain = () => {
    if (!player.active || (last.x === player.x && last.y === player.y)) return;
    last = walk(map, last, player);
    if (Math.abs(last.x-player.x) > .001 || Math.abs(last.y-player.y) > .001) sync();
  };
  scene.events.on('postupdate', constrain);
  scene.events.once('shutdown', () => scene.events.off('postupdate', constrain));
}
