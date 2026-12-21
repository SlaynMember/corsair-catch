import { markGlint } from '../ui/Glint';
import Phaser from 'phaser';
import type { FishInstance } from '../data/fish-db';
import { MOVES } from '../data/move-db';
import {
  art, chart, CORAL, type Expedition, HOME, journal, kind, lead, LURES, LURE_TEXT, ROLE_TEXT, ROLES,
  SHOAL, SKULL, sprite, swapReserve, targets, TIDES, train, waters,
} from '../systems/Expedition';
import { queueFish } from '../systems/GameAssets';
import MobileInput from '../systems/MobileInput';
import { makeInteractive } from '../ui/UIFactory';

const ink=0x101d32, tide=0x164559, sea=0x136765, gold=0xffca76;
const cream='#fff3d9', mint='#88f8dd', amber='#ffda92';
const tabs=['Field log','Tackle','Crew','Charts'];
const touch=MobileInput.IS_MOBILE;

export function mountLog(scene:Phaser.Scene, habitat:string, available:()=>boolean, pause:()=>void) {
  const shore = scene.scene.key!=='StormReef';
  const holder=scene.add.container(shore ? (touch ? 904 : 978) : 1158,56).setName('open-log').setDepth(26);
  const bg=scene.add.rectangle(0,0,176,70,ink,.95).setStrokeStyle(3,gold);
  const label=scene.add.text(0,0,touch?'LOG':'LOG  [L]',{fontFamily:'PokemonDP',fontSize:'32px',color:amber}).setOrigin(.5);
  holder.add([bg,label]);
  const open=()=>{
    if (!available() || !scene.scene.isActive() || scene.scene.isActive('Log')) return;
    pause();
    scene.scene.launch('Log',{ caller:scene.scene.key, habitat });
    scene.scene.bringToTop('Log');
    scene.scene.pause();
  };
  makeInteractive(bg,{onClick:open});
  const toggle = (event:KeyboardEvent) => { if (!event.repeat) open(); };
  const sync=()=>holder.setVisible(available());
  scene.events.on('postupdate',sync);
  scene.input.keyboard?.on('keydown-L',toggle);
  scene.events.once('shutdown',()=>{
    scene.events.off('postupdate',sync);
    scene.input.keyboard?.off('keydown-L',toggle);
  });
}

export default class LogScene extends Phaser.Scene {
  private caller='Beach';
  private habitat=HOME;
  private page=0;
  private index=0;
  private ready=false;
  private closing=false;
  private get party():FishInstance[] { return this.registry.get('party') ?? []; }
  private get book():Expedition { return journal(this.registry); }
  constructor() { super('Log'); }
  init(data:{caller:string;habitat:string}) {
    this.caller=data.caller;
    this.habitat=data.habitat;
    this.page=this.index=0;
    this.ready=this.closing=false;
  }
  preload() {
    // Only request art when the log opens. Unknown catches stay unillustrated.
    queueFish(this,Object.keys(this.book.records),this.party);
  }
  create() {
    this.draw();
    this.ready=true;
    this.input.keyboard?.on('keydown',this.key,this);
    this.events.once('shutdown',()=>{
      this.ready=false;
      this.input.keyboard?.off('keydown',this.key,this);
    });
  }
  private close() {
    if (this.closing) return;
    this.closing=true;
    this.scene.stop();
    this.scene.resume(this.caller);
  }
  private key(event:KeyboardEvent) {
    if (event.repeat || !this.ready) return;
    switch (event.code) {
      case 'Escape': case 'KeyL': return this.close();
      case 'ArrowLeft': case 'KeyA': return this.select((this.page+3)%4);
      case 'ArrowRight': case 'KeyD': return this.select((this.page+1)%4);
      case 'ArrowUp': case 'KeyW': return this.step(-1);
      case 'ArrowDown': case 'KeyS': return this.step(1);
      case 'Space': case 'Enter': return this.apply();
      case 'KeyR': return this.secondary();
      case 'KeyM': return this.reserve();
    }
  }
  private select(n:number) { this.page=n; this.index=0; this.draw(); }
  private step(d:number) {
    const count=[this.list().length,LURES.length,this.party.length,0][this.page];
    this.index=count ? (this.index+d+count)%count : 0;
    this.draw();
  }
  private apply() {
    if (this.page===1) this.book.lure=this.index;
    if (this.page===2 && lead(this.party,this.index)) {
      this.registry.set('party',this.party);
      this.index=0;
    }
    this.draw();
  }
  private secondary() {
    if (this.page===1) this.book.tide=1-this.book.tide;
    if (this.page===2 && this.party[this.index]) {
      const t=train(this.book,this.party[this.index]);
      t.role=(t.role+1)%ROLES.length;
    }
    this.draw();
  }
  private reserve() {
    if (this.page!==2 || !this.party[this.index]) return;
    const f=this.party[this.index];
    swapReserve(train(this.book,f),f);
    this.draw();
  }
  private text(x:number,y:number,msg:string,size=29,color=cream,center=false,max=1100) {
    const t=this.add.text(x,y,msg,{fontFamily:'PokemonDP, monospace',fontSize:`${size}px`,color,
      align:center?'center':'left',lineSpacing:4}).setOrigin(center ? .5 : 0,.5);
    if(t.width>max) t.setScale(max/t.width);
    return t;
  }
  private button(x:number,y:number,w:number,msg:string,click:()=>void,selected=false,h=64) {
    const bg=this.add.rectangle(x,y,w,h,selected?sea:tide).setStrokeStyle(selected?3:2,selected?gold:0x488492);
    this.text(x,y,msg,31,selected?amber:cream,true,w-24);
    makeInteractive(bg,{mobilePad:2,onClick:click});
  }
  private picture(key:string,glint:boolean,y:number,size:number) {
    if (!this.textures.exists(key)) return;
    const image=this.add.image(882,y,key);
    image.setScale(size/Math.max(image.width,image.height));
    if(glint) markGlint(this,image);
  }
  private list() {
    const local=waters[this.habitat].map(f=>f.textureKey);
    return [...new Set([...local,...Object.keys(this.book.records)])];
  }
  private draw() {
    this.children.removeAll(true);
    const e=this.book;
    this.add.rectangle(640,360,1280,720,0x061626,.96);
    this.add.rectangle(640,361,1196,674,ink).setStrokeStyle(3,0xbe8753);
    this.text(78,76,`${this.habitat}   /   ${TIDES[e.tide]} tide   /   ${LURES[e.lure]} lure`,35,amber);
    this.button(1120,76,170,touch?'Back':'Esc  Back',()=>this.close());
    tabs.forEach((tab,i)=>this.button(211+286*i,159,272,tab,()=>this.select(i),i===this.page));
    if (this.page===0) this.field();
    if (this.page===1) this.gear();
    if (this.page===2) this.team();
    if (this.page===3) this.route();
    if (!touch) this.text(640,665,'A / D   tabs      ↑ / ↓   select      SPACE   use      R   tide or role      M   swap move',23,'#accbd3',true);
  }

  private field() {
    const e=this.book, keys=this.list();
    const start=Math.floor(this.index/5)*5;
    const records=Object.values(e.records);
    this.text(82,229,`${records.length} seen    •    ${records.filter(r=>r.caught).length} caught    •    Glint species ${records.filter(r=>r.glints).length}`,27,mint);
    keys.slice(start,start+5).forEach((key,i)=>{
      const n=start+i, record=e.records[key];
      const fish=sprite(key);
      const name=record ? fish.name : `?   ${fish.type}    /    ${n<2?TIDES[n]:'Resident'}`;
      this.button(311,284+i*66,461,name+(record?.glints?'  ✦':record?.caught?'  ✓':''),()=>{this.index=n;this.draw();},this.index===n,59);
    });
    this.button(175,614,190,'‹  Prev',()=>this.step(-1));
    this.text(310,614,`${this.index+1}/${keys.length}`,25,mint,true);
    this.button(446,614,190,'Next  ›',()=>this.step(1));
    const key=keys[this.index], f=sprite(key), r=e.records[key];
    const home=waters[this.habitat].some(o=>o.textureKey===key) ? this.habitat :
      Object.keys(waters).find(h=>waters[h].some(o=>o.textureKey===key));
    const i=waters[home]?.findIndex(o=>o.textureKey===key) ?? -1;
    const hint=i===-1?'Crew record':i<2?`${TIDES[i]} tide only`:'Both tides';
    const bait=LURES.findIndex((_,l)=>targets(key,l));
    this.add.rectangle(883,430,602,420,0x0e3444).setStrokeStyle(2,0x336571);
    if (r) this.picture(key,!!r.glints,322,166);
    else this.text(882,320,'?',96,mint,true);
    this.text(882,431,`${r?f.name:'Uncharted'}   /   ${f.type}`,38,amber,true,560);
    this.text(882,483,`${home ?? r?.habitat}   •   ${hint}`,30,cream,true,564);
    this.text(882,529,`Try the ${LURES[bait]} lure${r?.best?'     •     Best Lv '+r.best:''}`,28,mint,true);
    this.text(882,594,r?`Seen ${r.seen}    Caught ${r.caught}    Glints ${r.glints}`:'Get a bite to sketch this fish',29,amber,true);
  }
  private gear() {
    const e=this.book;
    LURES.forEach((l,i)=>{
      this.button(305,271+i*92,450,`${l}${e.lure===i?'    •    Rigged':''}`,()=>{
        this.index=i;this.apply();
      },this.index===i,75);
    });
    const key=waters[this.habitat][e.tide].textureKey;
    this.text(592,257,`${TIDES[e.tide]} visitor    /    ${sprite(key).name}`,33,amber,false,590);
    this.text(592,321,e.lure ? '4× weight for these types' : 'Every resident bites at natural odds',30,cream);
    this.text(592,365,LURE_TEXT[e.lure],30,mint);
    this.text(592,432,touch ? 'Tap the gold flash at island piers\nfor a wider reel band and more glints.'
      : 'Press SPACE on the gold flash at piers\nfor a wider reel band and more glints.',28,cream,false,595);
    this.button(881,537,562,`Wait for ${TIDES[1-e.tide]} tide   ›`,()=>this.secondary(),true,76);
    this.text(881,611,'The tide turns with each catch. Waiting is free.',25,mint,true);
  }
  private team() {
    const party=this.party;
    party.forEach((f,i)=>this.button(295,254+i*69,430,`${i===0?'Lead   ':''}${f.nickname??kind(f)}  ·  ${f.currentHp} HP`,
      ()=>{this.index=i;this.draw();},this.index===i,61));
    const f=party[this.index];
    if (!f) {
      this.text(640,360,'Cast or set sail to meet Tidecrawler.',39,mint,true);
      this.text(640,420,'You can also choose a companion at the chest.',31,cream,true);
      return;
    }
    const t=train(this.book,f);
    this.picture(art(f),!!f.glint,278,127);
    this.text(882,360,`${f.glint?'Glint  ':''}${kind(f)}   /   Lv ${f.level}    •    ${ROLES[t.role]}`,32,amber,true);
    this.text(882,398,ROLE_TEXT[t.role],27,mint,true);
    this.text(882,441,t.bond>=2?'Bond 2/2    •    First hit halved each battle':`Bond ${t.bond}/2    •    Lead a new catch or win a fight`,26,cream,true,653);
    this.text(882,480,t.hits>=3?'Breaker Cut mastered':`${t.hits}/3 hits to learn Breaker Cut`,27,amber,true);
    this.button(718,541,302,f.currentHp<=0?'Resting':this.index?'Make lead':'Leading',()=>this.apply(),!this.index);
    this.button(1044,541,302,'Change role',()=>this.secondary());
    if(t.reserve) this.button(881,613,627,`Swap last move for ${MOVES[t.reserve].name}`,()=>this.reserve());
    else this.text(882,607,f.moves.map(id=>MOVES[id]?.name).join('   ·   '),25,mint,true,637);
  }
  private route() {
    const e=this.book;
    this.text(92,253,'The lantern chart',43,amber);
    this.text(92,317,`${e.seals.length?'✓':'○'}   Win a captain’s seal at either island`,32,cream);
    this.text(92,378,`${e.seals.includes(CORAL)?'Won':'Try'}   •   Coral Atoll    /    Water beats Fire`,28,mint);
    this.text(92,427,`${e.seals.includes(SKULL)?'Won':'Try'}   •   Skull Island    /    Nature beats Abyssal`,28,mint);
    this.text(92,496,`${this.party.some(f=>train(e,f).bond>=2)?'✓':'○'}   Raise one companion’s bond to 2`,32,cream);
    this.text(92,552,'Lead new catches or win fights to build trust.',27,mint);
    this.add.rectangle(957,419,439,371,0x103c4d).setStrokeStyle(2,0x438596);
    const open=chart(e,this.party);
    this.text(958,302,open?SHOAL:'Uncharted shoal',38,amber,true,407);
    this.text(958,385,open?'Berth  2000, 2150':'Earn a seal and a bond\nto reveal the berth.',30,cream,true);
    this.text(958,503,open?'Tap the sea heading or\npress Q to plot a course.':'Seek the captains on the\nright side of their piers.',28,mint,true);
  }
}
