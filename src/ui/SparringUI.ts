import { crabCue, type SparAction } from '../systems/FirstVoyage';
import MobileInput from '../systems/MobileInput';
import { makeInteractive, TEXT } from './UIFactory';
import type { FishInstance } from '../data/fish-db';

const ink=0x102d37, gold=0xffcf79, cream='#fff5db';
const touch=MobileInput.IS_MOBILE;

// Only the practice fight uses this stripped-down command row. The creatures
// and where they stand are built by BattleScene, as in a regular encounter.
export function sparringUI(scene:Phaser.Scene, player:FishInstance, crab:FishInstance,
  move:string, act:(action:SparAction|'skip')=>void) {
  const text=(x:number,y:number,value:string,size:number,color=cream)=>
    scene.add.text(x,y,value,TEXT.body({fontSize:size+'px',color})).setOrigin(.5).setDepth(12);
  const plate=(x:number,y:number,w:number,h:number,color:number)=>
    scene.add.rectangle(x,y,w,h,color).setDepth(10);
  const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  // Health has just one meaning here. The shell has three visible hits.
  plate(257,94,446,134,ink).setStrokeStyle(4,gold);
  text(257,65,'COACH CRAB',32,'#ffdc8a');
  const shells=Array.from({length:3},(_,i)=>
    plate(128+129*i,118,114,25,0x55d9bd).setStrokeStyle(2,0xffeabb));
  const cue= text(920,322,'',43).setName('spar-cue')
    .setPadding(17,5,17,8).setBackgroundColor('#103a44');
  const fish=text(340,435,player.nickname,36,'#322221');
  fish.setScale(Math.min(1,410/fish.width));
  plate(340,469,292,20,0x543830);
  const life=plate(198,469,284,12,0x087969).setOrigin(0,.5);
  const updateBars=()=>{
    life.setScale(Math.max(0,player.currentHp)/player.maxHp,1);
    shells.forEach((s,i)=>s.setFillStyle(crab.currentHp>i*crab.maxHp/3 ? 0x55d9bd:0x365360));
  };
  updateBars();

  // The raised claw points at the actual danger. The label stays legible
  // with sound or motion disabled and never relies on color alone.
  const alert=text(787,113,'!',68,'#fff4c5').setStroke('#722921',7);
  if (!reduced) scene.tweens.add({targets:alert,y:98,duration:425,yoyo:true,repeat:-1});
  const message=text(905,422,'',37,'#402117').setName('spar-hint');
  const outcome=text(905,475,'',31,'#155851').setName('spar-outcome');
  const fit=(t:Phaser.GameObjects.Text,value:string)=>{
    t.setText(value);
    t.setScale(Math.min(1,667/Math.max(1,t.width)));
  };
  plate(640,623,1280,194,ink);
  plate(640,529,1280,5,gold);
  const exit=plate(145,623,236,102,0x183e47).setStrokeStyle(2,0xa0c7bd);
  text(145,623,touch?'Skip lesson':'Skip  [Esc]',31);
  makeInteractive(exit,{mobilePad:0,onClick:()=>act('skip')});
  const command=(x:number,action:SparAction,title:string,detail:string)=>{
    const bg=plate(x,623,370,132,0x165867).setName('spar-'+action);
    const label=text(x,599,title,43);
    const hint=text(x,650,detail,33,'#a7f8da');
    makeInteractive(bg,{mobilePad:0,onClick:()=>act(action)});
    return {bg,label,hint};
  };
  const attack=command(486,'attack','Attack',move);
  const brace=command(886,'brace','Brace','Block the claw');
  const focus=(which:SparAction, highlight:SparAction|null=which)=>{
    for (const c of [attack,brace]) {
      const chosen=highlight && c===(highlight==='attack'?attack:brace);
      c.bg.setStrokeStyle(chosen?5:2,chosen?gold:0x83b9b8).setFillStyle(chosen?0x086a66:0x164452);
    }
    if (!touch) {
      attack.label.setText(which==='attack'?'Attack  [Space]':'Attack');
      brace.label.setText(which==='brace'?'Brace  [Space]':'Brace  [B]');
    }
  };
  const ready=(step:number,doubleClaw:boolean,again=false)=>{
    const raised=crabCue(step,doubleClaw)==='raised';
    cue.setText(raised?'Claw raised':'Shell open').setBackgroundColor(raised?'#782d21':'#103a44');
    alert.setVisible(raised);
    const learn=step<2 || again;
    fit(message,learn ? (raised?(touch?'Tap Brace to block my pinch!':'Press B to block my pinch!'):
      (touch?'Tap Attack while I’m open!':'Press Space to attack!')) :
      'Your call, Captain.');
    for (const obj of [brace.bg,brace.label,brace.hint]) obj.setVisible(step>0);
    for (const obj of [attack.bg,attack.label,attack.hint]) obj.x=step===0?642:486;
    attack.bg.setScale(step===0?1.48:1,1);
    for (const obj of [attack,brace]) obj.bg.setAlpha(1);
    focus('attack',learn?(raised?'brace':'attack'):null);
  };
  const resolve=(description:string)=>{
    updateBars();
    alert.setVisible(false);
    fit(message,description);
    fit(outcome,description);
    outcome.setVisible(false);
    for (const obj of [attack,brace]) obj.bg.setAlpha(.62);
  };
  const next=(step:number,doubleClaw:boolean,again:boolean)=>{
    outcome.setVisible(true);
    ready(step,doubleClaw,again);
  };
  return {ready,next,focus,resolve};
}
