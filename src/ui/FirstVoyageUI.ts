import type { Lesson } from '../systems/FirstVoyage';
import type { FishSpriteData } from '../data/fish-sprite-db';
import MobileInput from '../systems/MobileInput';
import { markGlint } from './Glint';
import { makeInteractive } from './UIFactory';

const ink=0x102337, gold=0xffd082;
const touch=MobileInput.IS_MOBILE;
const font=(size:number,color='#fff4da')=>({fontFamily:'PokemonDP, monospace', fontSize:size+'px',color});

// The crab waves with a claw from the existing beach sprite. It is a separate
// display object so its animation never moves the approach bounds or prompt.
export function mountLesson(scene:Phaser.Scene, player:Phaser.GameObjects.Sprite,
  available:()=>boolean, skip:()=>void) {
  const panel=scene.add.container(0,0).setDepth(15).setName('first-voyage');
  const pass=scene.add.rectangle(658,56,202,70,ink,.87).setStrokeStyle(2,gold);
  const label=scene.add.text(658,56,touch?'Skip lesson':'Skip  [K]',font(32,'#ffda92')).setOrigin(.5);
  const hint=scene.add.text(520,340,'', {
    ...font(32), backgroundColor:'#103a44',padding:{x:13,y:6},
  }).setName('instruction').setOrigin(.5,1);
  panel.add([pass,label,hint]);
  const claw=scene.add.image(529,451,'crab-basic-south').setName('wave-claw')
    .setOrigin(.82,.45).setCrop(210,30,124,147).setScale(.116).setDepth(7);
  const rings=scene.add.container(520,566).setDepth(8).setName('lesson-ripples');
  const foam=scene.add.ellipse(0,0,92,22).setStrokeStyle(5,0xffeb91);
  rings.add([foam,scene.add.ellipse(0,0,51,12).setStrokeStyle(4,0xf1ffff),
    scene.add.circle(0,-6,9,0xf96539).setStrokeStyle(3,0xfff5dd)]);
  const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (!reduced) {
    scene.tweens.add({targets:foam,scaleX:1.5,scaleY:1.55,alpha:.15,duration:900,repeat:-1});
    scene.tweens.add({targets:claw,angle:{from:35,to:87},duration:310,yoyo:true,repeat:-1,ease:'Sine.easeInOut'});
  }
  const dismiss=()=>{ if (scene.scene.isActive() && available() && panel.visible) skip(); };
  makeInteractive(pass,{onClick:dismiss});
  scene.input.keyboard?.on('keydown-K',dismiss);
  let lastX=player.x,lastY=player.y,lastMotion=scene.time.now;
  const redraw=()=>{
    const step:Lesson=scene.registry.get('lesson');
    const visible=!!step && available();
    const prompt=scene.children.getByName('shore-prompt') as Phaser.GameObjects.Text;
    const near=!!prompt?.visible;
    const moving=lastX!==player.x || lastY!==player.y;
    if (moving) lastMotion=scene.time.now;
    lastX=player.x; lastY=player.y;
    panel.setVisible(visible);
    claw.setVisible(visible && step!=='fish' && !near);
    rings.setVisible(visible && step!=='meet');
    const notice=scene.children.getByName('shore-notice');
    const show=visible && !near && !notice && scene.time.now-lastMotion>350;
    hint.setVisible(show);
    if (!show) return;
    const left=player.x>=520;
    const msg=step==='fish' ? 'Cast at the ripples' :
      step==='practice' ? 'Spar or fish? Your call!' :
      touch ? 'Drag '+(left?'left':'right')+' to the crab' : (left?'A  /  ←':'D  /  →')+'   Walk to the crab';
    if (hint.text!==msg) hint.setText(msg);
    hint.setPosition(520,step==='fish'?641:334);
  };
  scene.events.on('postupdate',redraw);
  scene.events.once('shutdown',()=>{
    scene.events.off('postupdate',redraw);
    scene.input.keyboard?.off('keydown-K',dismiss);
  });
}

// Cast in the same world space as the captain. This group belongs to a
// single cast, so bailing out never leaves a hook or live button behind.
export function guidedLine(scene:Phaser.Scene,x:number,y:number,cancel:()=>void) {
  const group=scene.add.container(0,0).setName('first-line').setDepth(29);
  const stop=scene.add.rectangle(153,637,226,90,ink,.97).setStrokeStyle(3,gold);
  makeInteractive(stop,{mobilePad:0,onClick:cancel});
  group.add([stop,scene.add.text(153,637,touch?'Cancel':'Cancel [Esc]',font(34)).setOrigin(.5)]);
  const tip=Math.max(34,Math.min(1246,x));
  const line=scene.add.graphics();
  const float=scene.add.container(tip,592);
  const wake=scene.add.ellipse(0,10,80,18).setStrokeStyle(3,0xffefad);
  const bobber=scene.add.container(0,0,[
    scene.add.rectangle(0,-10,5,19,0x482f21),
    scene.add.circle(0,0,12,0xff5f36).setStrokeStyle(3,0x31171b),
    scene.add.rectangle(0,2,20,6,0xfff6e7),
  ]);
  float.add([wake,bobber]).setVisible(false);
  const stripes=scene.add.graphics().setVisible(false);
  group.add([line,float,stripes]);
  const water=(dip:boolean)=>{
    float.setVisible(true);
    bobber.setY(dip?17:0);
    wake.setScale(dip?1.5:1);
    line.clear();
    for (const [width,color] of [[4,0x34221a],[2,0xfffbc3]]) {
      line.lineStyle(width,color,.95);
      line.lineBetween(x+5,y+8,tip,592+(dip?12:0));
    }
  };
  const reel=(center:number)=>{
    water(false);
    stripes.setVisible(true).lineStyle(3,0xf9ffcf,.82);
    for(let i=-75;i<60;i+=16) stripes.lineBetween(center+i,314,center+i+14,286);
  };
  return {water,reel,dispose:()=>group.destroy()};
}

export function catchChoice(scene:Phaser.Scene, fish:FishSpriteData, level:number, glint:boolean,
  keep:boolean, canKeep:boolean, choose:(keep:boolean)=>void) {
  const panel=scene.add.container(640,360).setDepth(1050).setName('first-haul');
  const block=scene.add.rectangle(0,0,1280,720,0x081126,.68).setInteractive();
  panel.add([block,scene.add.rectangle(0,0,684,422,ink,.99).setStrokeStyle(4,gold),
    scene.add.text(0,-166,glint?'FIRST CATCH   •   GLINT':'FIRST CATCH',font(33,'#ffda92')).setOrigin(.5)]);
  const art=scene.add.image(0,-68,fish.textureKey);
  art.setScale(Math.min(182/art.width,113/art.height));
  panel.add([art,scene.add.text(0,16,fish.name+'   Lv '+level,font(35)).setOrigin(.5),
    scene.add.text(0,67,canKeep?'Keep for your crew or let it go.':'Crew full. Release to record your catch.',font(31,'#96e5d9')).setOrigin(.5)]);
  if(glint) markGlint(scene,art,panel);
  const buttons=[true,false].map((value,i)=>{
    const x= i===0 ? -159:159;
    const b=scene.add.rectangle(x,143,288,88,0x164559);
    if(!value || canKeep) makeInteractive(b,{mobilePad:0,onClick:()=>choose(value)});
    const verb=value?'Keep':'Release';
    const text=scene.add.text(x,143,touch?verb:(i+1)+'  '+verb,font(33)).setOrigin(.5);
    panel.add([b,text]);
    if (value && !canKeep) { b.setAlpha(.4);text.setAlpha(.4); }
    return b;
  });
  const focus=(keep:boolean)=>buttons.forEach((b,i)=>b.setStrokeStyle((i===0)===keep?5:2,(i===0)===keep?gold:0x659da3));
  focus(keep);
  return {panel,focus};
}
