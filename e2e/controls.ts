import { expect, type Page } from '@playwright/test';
// This browser game does not otherwise require the Node type package.
declare const process: { env: { VOYAGE_URL?: string; SHOTS?: string } };

const base = process.env.VOYAGE_URL || 'http://localhost:3000/';
const action = [1202, 642] as const;
const boost = [1202, 522] as const;
type Point = readonly [number, number];

// Input goes through the actual scaled canvas. Only read public game state to
// synchronise with the physics loop, never teleport or call a scene method.
export async function voyage(page: Page) {
  page.setDefaultTimeout(18000);
  const errors: string[] = [];
  page.on('pageerror', e => { console.error(e); errors.push(e.message); });
  page.on('console', m => {
    if (m.type() === 'error' || /texture .*not found|missing texture/i.test(m.text())) errors.push(m.text());
  });
  await page.goto(base);
  const ready = (scene: string) => page.waitForFunction(key => {
    const s = (window as any).game?.scene?.getScene(key);
    return s?.sys?.isActive() && (key === 'MainMenu' ?
      s.children.list.some((c: any) => c.text === 'New Game' && c.alpha > .8) : s.ready);
  }, scene);
  await ready('MainMenu');
  const cdp = await page.context().newCDPSession(page);
  async function point([x,y]: Point) {
    const rect = await page.locator('#game-shell canvas:not(#game-canvas)').boundingBox();
    if (!rect) throw Error('Missing Phaser canvas');
    return { x: rect.x + x * rect.width / 1280, y: rect.y + y * rect.height / 720 };
  }
  const tap = async (p: Point) => {
    const { x,y } = await point(p);
    await page.touchscreen.tap(x,y);
  };
  const touch = async (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', ...points: Point[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: await Promise.all(points.map(async (p,id) => ({ ...await point(p), id: id+1 }))) });
  const end = () => touch('touchEnd');
  const drag = async (to: Point, fast = false) => {
    const fingers = fast ? [boost] : [];
    await touch('touchStart', [265,510], ...fingers);
    await touch('touchMove', to, ...fingers);
  };
  const check = () => expect(errors).toEqual([]);
  const shot = async (name: string) => {
    if (process.env.SHOTS) await page.screenshot({path: `${process.env.SHOTS}/${name}.png`, scale:'css'});
  };
  async function setSail() {
    await tap([640,374]);
    await ready('Beach');
    await drag([174,510]);
    await page.waitForFunction(() => (window as any).game.scene.getScene('Beach').player.x < 452);
    await end();
    await shot('beach');
    await tap([1142,642]); // just beyond the action button's radius
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => (window as any).game.scene.getScene('Beach').starterPickerOpen)).toBe(false);
    await tap(action);
    await page.waitForFunction(() => (window as any).game.scene.getScene('Beach').starterPickerOpen);
    await tap([640,130]); // backdrop must not select the middle starter
    await shot('starter');
    expect(await page.evaluate(() => (window as any).game.registry.get('party'))).toHaveLength(0);
    await tap([710,476]); // lower right of Tidecrawler's card
    await page.waitForFunction(() => (window as any).game.registry.get('hasRod'));
    expect(await page.evaluate(() => (window as any).game.registry.get('party')[0].nickname)).toBe('Tidecrawler');
    for (let i=0; i<8 && await page.evaluate(() => (window as any).game.scene.getScene('Beach').dlgOpen); i++) {
      await tap([600,400]);
      await page.waitForTimeout(100);
    }
    await tap([112,57]);
    await page.waitForFunction(() => (window as any).game.scene.getScene('Beach').shipOpen);
    await tap([1068,168]);
    expect(await page.evaluate(() => (window as any).game.scene.getScene('Beach').shipPage)).toBe(1);
    await tap([212,168]);
    await tap([230,400]);
    await shot('ship');
    await tap([1054,630]);
    await ready('Sailing');
    await page.waitForFunction(() => (window as any).game.scene.getScene('Sailing').nearestDockIsland?.name === 'Home Beach');
  }
  return { ready, tap, touch, end, drag, check, setSail, shot };
}
