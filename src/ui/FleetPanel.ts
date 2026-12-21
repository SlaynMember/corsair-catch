import { shipTexture } from '../systems/GameAssets';
import { SHIPS } from '../data/ship-db';
import MobileInput from '../systems/MobileInput';
import { makeInteractive } from './UIFactory';

const brass=0xeab568, gold=0xffd98b, foam='#fff1d7', teal='#85f2da';
export const PER_PAGE=4;
export const PAGES=Math.ceil(SHIPS.length/PER_PAGE);
interface FleetState {
  page:number;
  cursor:number;
  equipped:number;
  catches:number;
  requirement:(sprite:number)=>number;
  choose:(index:number)=>void;
  turn:(delta:number)=>void;
  close:()=>void;
  depart:()=>void;
}

// Fixed 1280×720 game coordinates. Keep paging inside the fleet frame, with
// the selected hull's particulars and departure button on a separate strip.
export function drawFleet(scene:Phaser.Scene, panel:Phaser.GameObjects.Container, state:FleetState) {
  panel.removeAll(true);
  const {page,cursor,equipped,catches,requirement}=state;
  const touch=MobileInput.IS_MOBILE;
  function rect(x:number,y:number,w:number,h:number,color:number,stroke=0,border=2) {
    const r=scene.add.rectangle(x,y,w,h,color);
    if (stroke) r.setStrokeStyle(border,stroke);
    panel.add(r);
    return r;
  }
  function text(x:number,y:number,label:string,size:number,color=foam,width=1100,title=false) {
    const t=scene.add.text(x,y,label,{
      fontFamily:title?'PixelPirate':'PokemonDP',fontSize:`${size}px`,color,align:'center',
    }).setOrigin(.5);
    if (t.width>width) t.setScale(width/t.width);
    panel.add(t);
    return t;
  }
  function button(id:string,x:number,y:number,w:number,h:number,action:()=>void,bright=false) {
    rect(x,y+5,w,h,0x091c29);
    const r=rect(x,y,w,h,bright?gold:0x164e5b,bright?0xffe9a9:0x77b9ac,3).setName(id);
    makeInteractive(r,{hitH:Math.max(78,h),mobilePad:4,onClick:action});
    r.on('pointerover',()=>r.setFillStyle(bright?0xffebb4:0x206673));
    r.on('pointerout',()=>r.setFillStyle(bright?gold:0x164e5b));
  }

  rect(640,360,1280,720,0x091d2d).setInteractive();
  rect(640,49,1280,98,0x132d3c);
  rect(640,98,1280,3,brass);
  button('fleet-back',124,48,175,72,state.close);
  text(124,48,touch?'‹  Back':'Esc   Back',32);
  text(640,38,'SELECT YOUR SHIP',32,'#ffda90',669,true);
  text(640,78,touch?'Tap a ship to preview it':'A / D   Choose ship      W / S   Change page',25,'#b1d6d7');
  const unlocked=SHIPS.filter(s=>catches>=requirement(s.spriteIndex)).length;
  text(1112,33,`${unlocked} / ${SHIPS.length} unlocked`,29,teal,249);
  text(1112,67,`${catches} fish caught`,25,foam,245);

  rect(640,333,1216,425,0x103448,0x9c7349,3);
  rect(640,217,1160,2,0x306076);
  button('fleet-prev',212,168,295,75,()=>state.turn(-1));
  button('fleet-next',1068,168,295,75,()=>state.turn(1));
  text(212,168,'‹  Previous ships',33,foam,260);
  text(1068,168,'Next ships  ›',33,foam,260);
  text(640,155,`Ship page  ${page+1} / ${PAGES}`,33,'#ffda90').setName('fleet-pages');
  for(let i=0;i<PAGES;i++) rect(640+(i-(PAGES-1)/2)*42,191,32,6,i===page?gold:0x517586);

  for (let slot=0;slot<PER_PAGE;slot++) {
    const index=page*PER_PAGE+slot;
    const ship=SHIPS[index];
    if (!ship) continue;
    const x=205+slot*290, focus=index===cursor, required=requirement(ship.spriteIndex);
    const locked=catches<required, current=equipped===ship.spriteIndex;
    const border=focus?gold:current?0x76e1c5:0x507989;
    const bg=rect(x,377,269,285,focus?0x1b5262:locked?0x102635:0x163946,border,focus?5:2);
    bg.setName(`fleet-ship-${index}`);
    makeInteractive(bg,{mobilePad:4,onClick:()=>state.choose(index)});
    bg.on('pointerover',()=>bg.setStrokeStyle(4,focus?gold:0x98d6cc));
    bg.on('pointerout',()=>bg.setStrokeStyle(focus?5:2,border));
    rect(x,255,263,36,focus?gold:0x1d4153);
    const status=current?'Equipped':locked?'Locked':'Available';
    text(x,255,focus?`◆   ${status}`:status,26,focus?'#222136':current?teal:'#bfced7',243);
    const key=shipTexture(scene,ship.spriteIndex);
    if (scene.textures.exists(key)) {
      const hull=scene.add.image(x,344,key);
      hull.setScale(140/Math.max(hull.width,hull.height)).setAlpha(locked ? .69 : 1);
      panel.add(hull);
    } else text(x,344,'Preparing ship…',24);
    text(x,427,ship.name,31,foam,249).setName(`fleet-name-${index}`);
    const shipClass=ship.class.replace('TreasureHunter','Treasure Hunter');
    if (locked) {
      text(x,467,`${catches} / ${required} fish`,26,'#ffd38d',236);
      rect(x,496,204,7,0x486575);
      if (catches) rect(x-102+catches/required*102,496,204*catches/required,7,brass);
    } else {
      text(x,478,`${shipClass}   ·   ${ship.rarity[0].toUpperCase()}${ship.rarity.slice(1)}`,26,teal,239);
    }
  }

  const selected=SHIPS[cursor];
  const remaining=state.requirement(selected.spriteIndex)-catches;
  const locked=remaining>0;
  rect(640,631,1216,134,0x193847,brass,3);
  text(203,604,locked?'Preview • Locked':'Preview',26,'#fad18c',310);
  text(203,649,selected.name,34,foam,310).setName('fleet-preview');
  const stats=selected.baseStats;
  const labels=['Hull','Speed','Cargo','Maneuver'];
  [stats.hull,stats.speed,stats.cargo,stats.maneuver].forEach((v,i)=>{
    const x=433+i*122;
    rect(x-61,632,2,80,0x476977);
    text(x,607,labels[i],25,'#a7cdce',113);
    text(x,652,String(v),35,foam);
  });
  button('fleet-depart',1054,630,321,94,state.depart,!locked);
  text(1054,615,locked?(touch?'Unlock info':'Unlock info  [Space]'):'SET SAIL',locked?31:24,locked?foam:'#172531',285,!locked);
  text(1054,653,locked?`Catch ${remaining} more`:touch?'Use this ship':'Press SPACE',24,locked?teal:'#24434d',282);
}
