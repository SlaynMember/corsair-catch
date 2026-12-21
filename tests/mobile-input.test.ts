import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'eventemitter3';
import MobileInput from '../src/systems/MobileInput';

// Phaser adds local display origins to game object hit tests. The two virtual
// controls instead receive canvas coordinates. Exercise the real listeners.
function fixture() {
  function shape(x: number, y: number) {
    return {
      x,y,visible:true,scale:1,
      setPosition(a: number,b: number) { this.x=a; this.y=b; return this; },
      setVisible(v: boolean) { this.visible=v; return this; },
      setScale(n: number) { this.scale=n; return this; },
      setDepth() {}, setOrigin() { return this; }, setText() {}, setScrollFactor() {}, destroy() {},
    };
  }
  const input = new EventEmitter();
  const events = new EventEmitter();
  const game = new EventEmitter();
  const scale = Object.assign(new EventEmitter(), { width:1280, height:720 });
  const scene = { input, events, game:{ events:game }, scale,
    add:{ circle:shape, container:shape, text:shape },
    tweens:{ add:vi.fn(), killTweensOf:vi.fn() } };
  const controls = new MobileInput(scene as unknown as Phaser.Scene);
  const down = (id: number,x: number,y: number,over: unknown[] = []) => input.emit('pointerdown',{id,x,y},over);
  const move = (id: number,x: number,y: number) => input.emit('pointermove',{id,x,y});
  const holdAll = () => {
    controls.showContextButtons('sailing');
    down(1,200,300); move(1,200,400);
    down(2,1202,522); down(3,1202,642);
  };
  return { input, events, game, scale, controls, down, move, holdAll };
}

describe('MobileInput', () => {
  const previous = MobileInput.IS_MOBILE;
  beforeAll(() => { Object.assign(MobileInput, { IS_MOBILE: true }); });
  afterAll(() => { Object.assign(MobileInput, { IS_MOBILE: previous }); });

  it('keeps one edge across a down/up between frames, without repeating a hold', () => {
    const {input,controls,down,events} = fixture();
    down(1,1202,642); input.emit('pointerup',{id:1});
    expect(controls.isActionJustDown()).toBe(true);
    expect(controls.isActionJustDown()).toBe(false);
    down(1,1202,642);
    expect(controls.isActionJustDown()).toBe(true);
    events.emit('postupdate');
    expect(controls.isActionJustDown()).toBe(false);
    input.emit('pointerup',{id:1});
    down(2,1202,642);
    events.emit('postupdate');
    expect(controls.isActionJustDown()).toBe(false);
  });
  it('uses a circular boundary, ignores HUD taps and hidden boost, and keeps the 40% edge neutral', () => {
    const {controls,down,move} = fixture();
    down(1,1202,522); expect(controls.isBoostHeld()).toBe(false);
    down(1,1145,642); down(1,1250,690); down(1,1202,642,[{}]);
    expect(controls.isActionJustDown()).toBe(false);
    down(1,1146,642); expect(controls.isActionJustDown()).toBe(true);
    down(2,512,100); move(2,700,100);
    expect(controls.getMovementVector().x).toBe(0);
    down(3,511,100); move(3,517,100);
    expect(controls.getMovementVector().x).toBe(0);
    move(3,571,180);
    expect(controls.getMovementVector()).toEqual({x:.6,y:.8});
  });
  it('isolates simultaneous steering, boost and dock fingers, including unrelated releases', () => {
    const {input,controls,holdAll,down,move} = fixture();
    holdAll();
    down(4,100,100); move(4,0,0); input.emit('pointerup',{id:4});
    expect(controls.getMovementVector()).toEqual({x:0,y:1});
    expect(controls.isBoostHeld()).toBe(true);
    input.emit('pointerupoutside',{id:2});
    expect(controls.isBoostHeld()).toBe(false);
    expect(controls.getMovementVector().y).toBe(1);
    input.emit('pointerupoutside',{id:1});
    expect(controls.getMovementVector().y).toBe(0);
    input.emit('pointerup',{id:3});
    expect(controls.isActionJustDown()).toBe(true);
  });
  it('discards cancelled taps, including Phaser touchcancel delivered as pointerup', () => {
    const {controls,input,holdAll,down} = fixture();
    holdAll();
    input.emit('pointerup',{id:3,wasCanceled:true});
    expect(controls.isActionJustDown()).toBe(false);
    expect(controls.isBoostHeld()).toBe(true);
    down(3,1202,642); input.emit('pointercancel',{id:3});
    expect(controls.isActionJustDown()).toBe(false);
    input.emit('pointercancel',{id:1}); input.emit('pointercancel',{id:2});
    expect(controls.isBoostHeld()).toBe(false);
    expect(controls.getMovementVector().y).toBe(0);
  });
  it.each(['blur','hidden','pause','sleep','resize','disable','context','shutdown'])('clears every owner on %s', event => {
    const {controls,events,game,scale,input,holdAll} = fixture();
    holdAll();
    if (event==='disable') controls.setEnabled(false);
    else if (event==='context') controls.showContextButtons('fishing');
    else if (event==='resize') scale.emit(event);
    else if (event==='blur' || event==='hidden') game.emit(event);
    else events.emit(event);
    expect(controls.getMovementVector()).toEqual({x:0,y:0});
    expect(controls.isBoostHeld()).toBe(false);
    expect(controls.isActionJustDown()).toBe(false);
    if (event==='shutdown') {
      controls.destroy();
      for (const emitter of [game,events,scale,input]) expect(emitter.eventNames()).toEqual([]);
    } else {
      controls.setEnabled(true);
      holdAll();
      expect(controls.isBoostHeld()).toBe(true);
      expect(controls.isActionJustDown()).toBe(true);
    }
  });
});
