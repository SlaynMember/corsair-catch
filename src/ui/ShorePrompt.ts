import MobileInput from '../systems/MobileInput';

interface Box { x: number; y: number; width: number; height: number }
export interface ShoreInteraction {
  id: string;
  anchor: { getBounds(): Box };
  verb: string;
  caption?: Phaser.GameObjects.Text;
  figures?: { getBounds():Box }[];
  act?: () => void; // A visible landmark can guide the player from beyond its interaction range.
}

// Stable top/bottom alpha extents across the 32px animation frames.
// Use just the figures, excluding container shadows, names and duel effects.
const extent:Record<string,[number,number]>={
  captain:[4,29], barnaby:[3,24], duel:[4,27], fish:[3,29],
};
export function figureBox(id:string, figures:Box[]) {
  const [top,bottom]=extent[id] ?? [0,32];
  const x=Math.min(...figures.map(b=>b.x));
  const y=Math.min(...figures.map(b=>b.y+b.height*top/32));
  return {x,y,width:Math.max(...figures.map(b=>b.x+b.width))-x,
    height:Math.max(...figures.map(b=>b.y+b.height*bottom/32))-y};
}

// Text remains screen-sized during camera zoom. Prefer the space immediately
// above the artwork, then below if it would cover the player or clip the viewport.
export function positionPrompt(box:Box, label:{ width:number; height:number }, view:Box, zoom:number, player?:{ x:number; y:number }) {
  const inset=12/zoom;
  if (box.x+box.width<=view.x || box.x>=view.x+view.width ||
      box.y+box.height<=view.y || box.y>=view.y+view.height) return;
  const scale=Math.min(1/zoom,(view.width-2*inset)/label.width,(view.height-2*inset)/label.height);
  if (!(scale>0)) return;
  const half=label.width*scale/2, height=label.height*scale;
  const gap=6/zoom;
  const left=view.x+inset+half, right=view.x+view.width-inset-half;
  const top=view.y+inset+height, bottom=view.y+view.height-inset;
  const x=Math.min(right,Math.max(left,box.x+box.width/2));
  const above=box.y-gap;
  const below=box.y+box.height+gap+height;
  const coversPlayer=player && Math.abs(player.x-x)<half+18 &&
    player.y+26>above-height && player.y-26<above;
  const y=above<top || (coversPlayer && below<=bottom)
    ? Math.min(bottom,Math.max(top,below)) : above;
  return {x,y,scale};
}

// Ambient names never compete with an action or with a nearby speaker.
const names = new WeakMap<Phaser.Scene, Set<Phaser.GameObjects.Text>>();
export function shoreName(text: Phaser.GameObjects.Text) {
  const scene=text.scene;
  let items=names.get(scene);
  if (!items) {
    items=new Set();
    names.set(scene,items);
    scene.events.once('shutdown',()=>names.delete(scene));
  }
  const set=items;
  set.add(text);
  text.once('destroy',()=>set.delete(text));
}

export function lineHint(typing:boolean,more:boolean,touch=MobileInput.IS_MOBILE,end:'Close'|'Fight'='Close') {
  return `${touch?'Tap':'SPACE'}  •  ${typing?'Show line':more?'Next':end}`;
}

export function bindLineHint(prompt:Phaser.GameObjects.Text, state:()=>string|undefined) {
  const events=prompt.scene.events;
  prompt.setName('line-hint').setFontSize(MobileInput.IS_MOBILE ? '28px':'23px').setColor('#603b1c');
  if (MobileInput.IS_MOBILE) prompt.x -= MobileInput.ACTION_INSET;
  const update=()=>{
    const text=state();
    if (text && prompt.text!==text) prompt.setText(text);
  };
  events.on('postupdate',update);
  events.once('shutdown',()=>events.off('postupdate',update));
}

// Paired gold corners identify real loot, even without the pulsing glow.
// These marks belong to their item and disappear on collection.
export function markLoot(parent:Phaser.GameObjects.Container) {
  const frame=parent.scene.add.graphics().setName('loot-corners');
  for (const [width,color] of [[5,0x432416],[3,0xffdb6a]]) {
    frame.lineStyle(width,color);
    for (const x of [-1,1]) for (const y of [-1,1]) {
      frame.beginPath();
      frame.moveTo(15*x,16*y-3);
      frame.lineTo(22*x,16*y-3);
      frame.lineTo(22*x,10*y-3);
      frame.strokePath();
    }
  }
  parent.add(frame);
}

// Ripples identify water from a distance. Only a reachable bank offers Cast.
export function shoalRings(scene:Phaser.Scene,x:number,y:number) {
  const pool=scene.add.container(x,y).setDepth(3);
  for(const [w,h,c] of [[54,13,0x145f74],[50,11,0xfff6bd],[26,6,0xffffff]]) {
    pool.add(scene.add.ellipse(0,0,w,h).setStrokeStyle(2,c));
  }
  scene.tweens.add({targets:pool,scaleX:1.23,scaleY:1.2,alpha:.6,duration:1150,yoyo:true,repeat:-1});
  return pool;
}

export function mountPrompt(scene:Phaser.Scene, player:Phaser.GameObjects.Sprite, resolve:()=>ShoreInteraction|undefined,
  loot?:()=>Phaser.GameObjects.Container[]) {
  const touch=MobileInput.IS_MOBILE;
  const label=scene.add.text(0,0,'',{
    fontFamily:'PokemonDP, monospace',fontSize:touch?'28px':'25px',
    color:'#fff1bb',backgroundColor:'#251c29',padding:{left:9,right:9,top:2,bottom:3},
  }).setName('shore-prompt').setOrigin(.5,1).setDepth(12).setVisible(false);
  const redraw=()=>{
    const target=resolve();
    const camera=scene.cameras.main;
    let visible=false;
    if (target) {
      const text=target.act ? `${touch?'ACT':'SPACE'}  •  ${target.verb}` : 'Walk to chest';
      if (label.text!==text) label.setText(text);
      const box=target.figures ? figureBox(target.id,target.figures.map(f=>f.getBounds())) : target.anchor.getBounds();
      const pos=positionPrompt(box,label,camera.worldView,camera.zoom,player);
      if (pos) {
        visible=true;
        label.setData('target',target.id);
        label.setScale(pos.scale).setPosition(pos.x,pos.y).setVisible(true);
      }
    }
    if (!visible) label.setVisible(false);
    const hint=label.visible ? label.getBounds() : undefined;
    const accepted: Box[]=(loot?.() ?? []).filter(o=>o.visible).map(o=>o.getBounds());
    const group=names.get(scene);
    if (!group) return;
    for (const name of group) {
      if (name.parentContainer && !name.parentContainer.visible) continue;
      const b=name.getBounds();
      const near=(area:Box)=>b.x < area.x+area.width+6 && b.right > area.x-6 &&
        b.y < area.y+area.height+6 && b.bottom > area.y-6;
      const show=name!==target?.caption && !(hint && near(hint)) &&
        !(target?.id==='duel' && name.parentContainer===target.anchor) &&
        !near({x:player.x-13,y:player.y-24,width:26,height:48}) && !accepted.some(near);
      if (name.visible!==show) name.setVisible(show);
      if (show) accepted.push(b);
    }
  };
  const hide=()=>label.setVisible(false);
  scene.events.on('postupdate',redraw);
  scene.events.on('pause',hide);
  scene.events.once('shutdown',()=>{
    scene.events.off('postupdate',redraw);
    scene.events.off('pause',hide);
  });
}
