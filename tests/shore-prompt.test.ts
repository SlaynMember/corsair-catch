import { expect, it } from 'vitest';
import { figureBox, lineHint, positionPrompt } from '../src/ui/ShorePrompt';

const label = {width:150,height:30};
const camera = {x:160,y:80,width:640,height:360};
it('uses the upper extent of each target with a six pixel camera gap',()=>{
  for (const zoom of [.75,1,2,3]) {
    for (const height of [14,44,75]) {
      const target={x:352,y:320-height,width:52,height};
      const point=positionPrompt(target,label,camera,zoom)!;
      expect(point.x).toBe(378);
      expect((target.y-point.y)*zoom).toBeCloseTo(6);
      expect(point.scale*zoom).toBeCloseTo(1);
    }
  }
});
it('flips below the target near the top and keeps both edges within the view',()=>{
  for (const x of [150,790]) {
    const point=positionPrompt({x,y:86,width:39,height:26},label,camera,2)!;
    expect(point.y-label.height*point.scale).toBe(115);
    expect(point.x-label.width*point.scale/2).toBeGreaterThanOrEqual(166);
    expect(point.x+label.width*point.scale/2).toBeLessThanOrEqual(794);
  }
});
it('hides offscreen targets and fits a label in a narrow viewport',()=>{
  const view={...camera,width:112};
  expect(positionPrompt({x:274,y:100,width:10,height:30},label,view,1)).toBeUndefined();
  const pos=positionPrompt({x:210,y:160,width:10,height:30},label,view,1)!;
  expect(pos.scale*label.width).toBeCloseTo(view.width-24);
});
it('uses free space below a target when approaching from behind',()=>{
  const target={x:340,y:234,width:100,height:64};
  const point=positionPrompt(target,label,camera,1,{x:412,y:217})!;
  expect(point.y-label.height-target.y-target.height).toBe(6);
});

it('keeps names and the duel spark out of the combined figure bounds',()=>{
  const pair=figureBox('duel',[{x:488,y:318,width:64,height:64},{x:548,y:318,width:64,height:64}]);
  expect(pair).toEqual({x:488,y:326,width:124,height:46});
  expect(positionPrompt(pair,label,camera,1,{x:603,y:356})?.y).toBe(320);
  expect(positionPrompt(pair,label,camera,1,{x:590,y:300})?.y).toBe(408);
});
it('announces the action that the next press or tap will take',()=>{
  for (const touch of [true,false]) {
    const action=touch?'Tap':'SPACE';
    expect(lineHint(true,true,touch)).toBe(action+'  •  Show line');
    expect(lineHint(false,true,touch)).toBe(action+'  •  Next');
    expect(lineHint(false,false,touch)).toBe(action+'  •  Close');
    expect(lineHint(false,false,touch,'Fight')).toBe(action+'  •  Fight');
  }
});
