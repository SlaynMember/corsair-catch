import { expect, it } from 'vitest';
import charts from '../src/data/coast-backup.json';
import { fits, walk } from '../src/systems/Coast';
import { isInZone } from '../src/systems/TMXLoader';

it.each([[1,640,460], [2,245,384], [3,1160,535]])('every exit and fishing bank on chart %i has a walkable path', (id,x,y) => {
  const map = charts[id as 1|2|3];
  expect(fits(map,x,y,true)).toBe(true);
  const queue = [[x,y]], seen = new Set<number>();
  const exits = new Set(map.transitions);
  const banks = new Set(map.fishing);
  for (const [a,b] of queue) {
    const key = b*1280+a;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!fits(map,a,b)) continue;
    for (const zone of banks) if (isInZone(a,b+16,[zone])) banks.delete(zone);
    if (isInZone(a,b,map.transitions)) {
      for (const zone of exits) if (isInZone(a,b,[zone])) exits.delete(zone);
      continue; // crossing an exit actually leaves this scene
    }
    queue.push([a-6,b],[a+6,b],[a,b-6],[a,b+6]);
  }
  expect([...exits,...banks]).toEqual([]);
});

it('rejects invalid saves, cliff gaps, props and spawn loops', () => {
  for (const [x,y] of [[NaN,460], [640,Infinity], [646,-200], [1170,375],[21,460],[1256,460]]) {
    expect(fits(charts[1],x,y,true)).toBe(false);
  }
  expect(fits(charts[2],1120,471)).toBe(false);
  expect(fits(charts[3],1120,289)).toBe(false);
  const limit = walk(charts[2],{x:960,y:384},{x:960,y:610});
  expect(limit.y).toBeLessThanOrEqual(411);
  const slide = walk(charts[2],limit,{x:1080,y:510});
  expect(slide.x).toBeCloseTo(1080);
  expect(slide.y).toBeLessThanOrEqual(411);
  expect(walk(charts[1],{x:1100,y:383},{x:1232,y:383}).x).toBeLessThan(1134);
});
