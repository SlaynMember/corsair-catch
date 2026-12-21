import type { Lesson } from '../systems/FirstVoyage';
import type { FishSpriteData } from '../data/fish-sprite-db';
import MobileInput from '../systems/MobileInput';
import { markGlint } from './Glint';
import { makeInteractive } from './UIFactory';

const ink=0x102337, gold=0xffd082;
const touch=MobileInput.IS_MOBILE;
const font=(size:number,color='#fff4da')=>({fontFamily:'PokemonDP, monospace', fontSize:size+'px',color});

// All help lives in the sky or water. No invisible overlay across the walking lane.
export function mountLesson(scene:Phaser.Scene, available:()=>boolean, skip:()=>void) {
  const panel=scene.add.container(640,178).setDepth(15).setName('first-voyage');
  const bg=scene.add.rectangle(-111,0,590,90,ink,.97).setStrokeStyle(3,gold);
  const instruction=scene.add.text(-111,0,'',font(38)).setName('instruction').setOrigin(.5);
  const pass=scene.add.rectangle(304,0,204,90,0x164559).setStrokeStyle(3,gold);
  const label=scene.add.text(304,0,touch?'Skip lesson':'Skip [K]',font(34,'#ffda92')).setOrigin(.5);
  panel.add([bg,instruction,pass,label]);
  const marker=scene.add.container(520,355).setDepth(7);
  marker.add([
    scene.add.triangle(0,0,0,0,36,0,18,22,ink),
    scene.add.triangle(0,-2,0,0,26,0,13,16,gold),
  ]);
  const rings=scene.add.container(520,567).setDepth(8);
  const foam=scene.add.ellipse(0,0,92,22).setStrokeStyle(5,0xffeb91);
  rings.add([foam,scene.add.ellipse(0,0,51,12).setStrokeStyle(4,0xf1ffff),
    scene.add.circle(0,-6,9,0xf96539).setStrokeStyle(3,0xfff5dd)]);
  scene.tweens.add({targets:foam,scaleX:1.5,scaleY:1.55,alpha:.15,duration:900,repeat:-1});
  scene.tweens.add({targets:marker,y:344,duration:500,yoyo:true,repeat:-1});
  const dismiss=()=>{ if (scene.scene.isActive() && available() && panel.visible) skip(); };
  makeInteractive(pass,{onClick:dismiss,mobilePad:0});
  scene.input.keyboard?.on('keydown-K',dismiss);
  const redraw=()=>{
    const step:Lesson=scene.registry.get('lesson');
    const visible=!!step && available();
    const prompt=scene.children.getByName('shore-prompt') as Phaser.GameObjects.Text;
    const near=!!prompt?.visible;
    panel.setVisible(visible);
    bg.setVisible(!near);
    instruction.setVisible(!near);
    marker.setVisible(visible && step!=='fish' && !near);
    rings.setVisible(visible && step==='fish');
    if (!visible || near) return;
    const msg=step==='fish' ? 'Rod ready! Walk to the ripples.' :
      step==='practice' ? 'Find the crab to practice again.' :
      touch ? 'Drag left toward the crab.' : 'WASD or arrows to the crab';
    if (instruction.text!==msg) instruction.setText(msg);
    instruction.setScale(Math.min(1,552/instruction.width));
  };
  scene.events.on('postupdate',redraw);
  scene.events.once('shutdown',()=>{
    scene.events.off('postupdate',redraw);
    scene.input.keyboard?.off('keydown-K',dismiss);
  });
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
    scene.add.text(0,67,canKeep?'Both choices count in your log.':'Crew full. Release to record your catch.',font(31,'#96e5d9')).setOrigin(.5)]);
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
