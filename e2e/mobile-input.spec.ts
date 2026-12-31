import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const css = readFileSync('index.html', 'utf8').match(/<style>([\s\S]*?)<\/style>/)![1];
const source = ts.transpileModule(readFileSync('src/systems/MobileInput.ts', 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText.replace('export default class MobileInput', 'class MobileInput');

// Test the real input class and CSS independently of the game asset loader.
const fixture = `<!DOCTYPE html><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<style>${css}</style><div id="game-shell"></div><script>${source}
const eventMap = new Map();
const scene = { events: {
  on(name, fn) { eventMap.set(name, fn); },
  off(name, fn) { if (eventMap.get(name) === fn) eventMap.delete(name); }
}};
window.mobile = new MobileInput(scene);
window.emitSceneEvent = name => eventMap.get(name)?.();
</script>`;

test('desktop does not create mobile controls', async ({ page }) => {
  await page.setContent(fixture);
  await expect(page.locator('.mobile-controls')).toHaveCount(0);
});

for (const viewport of [{ width: 844, height: 390 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
  test(`mobile controls support multi-touch and fit ${viewport.width}x${viewport.height}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    try {
      const page = await context.newPage();
      await page.setContent(fixture);
      await page.evaluate(() => (window as any).mobile.showContextButtons('sailing'));
      const action = page.locator('.mobile-act');
      const boost = page.locator('.mobile-boost');
      const back = page.locator('.mobile-back');
      const stick = page.locator('.mobile-stick');
      const a = (await action.boundingBox())!;
      const b = (await boost.boundingBox())!;
      const m = (await back.boundingBox())!;
      const j = (await stick.boundingBox())!;
      expect(a.width).toBeGreaterThanOrEqual(52);
      expect(a.height).toBeGreaterThanOrEqual(52);
      expect(j.x + j.width).toBeLessThanOrEqual(m.x + 1);
      expect(a.x + a.width).toBeLessThanOrEqual(viewport.width);

      await page.touchscreen.tap(a.x + a.width / 2, a.y + a.height / 2);
      expect(await page.evaluate(() => (window as any).mobile.isActionJustDown())).toBe(true);
      expect(await page.evaluate(() => (window as any).mobile.isActionJustDown())).toBe(false);

      const cdp = await context.newCDPSession(page);
      const center = { x: j.x + j.width / 2, y: j.y + j.height / 2, id: 1 };
      const booster = { x: b.x + b.width / 2, y: b.y + b.height / 2, id: 2 };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [center] });
      const right = { ...center, x: center.x + j.width * 0.3 };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [right] });
      expect(await page.evaluate(() => (window as any).mobile.getMovementVector().x)).toBeGreaterThan(0.5);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [right, booster] });
      expect(await page.evaluate(() => (window as any).mobile.isBoostHeld())).toBe(true);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
      expect(await page.evaluate(() => (window as any).mobile.getMovementVector())).toEqual({ x: 0, y: 0 });
      expect(await page.evaluate(() => (window as any).mobile.isBoostHeld())).toBe(false);

      await page.touchscreen.tap(m.x + m.width / 2, m.y + m.height / 2);
      expect(await page.evaluate(() => (window as any).mobile.isBackJustDown())).toBe(true);
      expect(await page.evaluate(() => (window as any).mobile.isBackJustDown())).toBe(false);
      await page.evaluate(() => (window as any).emitSceneEvent('pause'));
      await expect(action).toBeHidden();
      await page.evaluate(() => (window as any).emitSceneEvent('resume'));
      await expect(action).toBeVisible();
      await page.evaluate(() => (window as any).mobile.showContextButtons('menu'));
      await expect(stick).toBeHidden();
      await expect(action).toBeHidden();
      await expect(back).toBeVisible();
      await page.evaluate(() => (window as any).mobile.showContextButtons('battle'));
      await expect(page.locator('.mobile-controls')).toBeHidden();
      await page.evaluate(() => (window as any).mobile.destroy());
      await expect(page.locator('.mobile-controls')).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
}
