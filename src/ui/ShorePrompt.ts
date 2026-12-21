import MobileInput from '../systems/MobileInput';

interface Box { x: number; y: number; width: number; height: number }
export interface ShoreInteraction {
  id: string;
  anchor: { getBounds(): Box };
  verb: string;
  caption?: Phaser.GameObjects.Text;
  act?: () => void; // A visible landmark can guide the player from beyond its interaction range.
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
  const coversPlayer=player && Math.abs(player.x-x)<half+gap &&
    player.y>above-height-gap && player.y<above+gap*2;
  const y=above<top || (coversPlayer && below<=bottom)
    ? Math.min(bottom,Math.max(top,below)) : above;
  return {x,y,scale};
}

export function mountPrompt(scene:Phaser.Scene, player:Phaser.GameObjects.Sprite, resolve:()=>ShoreInteraction|undefined) {
  const touch=MobileInput.IS_MOBILE;
  const label=scene.add.text(0,0,'',{
    fontFamily:'PokemonDP, monospace',fontSize:touch?'28px':'25px',
    color:'#fff1bb',backgroundColor:'#251c29',padding:{left:9,right:9,top:2,bottom:3},
  }).setName('shore-prompt').setOrigin(.5,1).setDepth(12).setVisible(false);
  let hidden: Phaser.GameObjects.Text | undefined;
  const redraw=()=>{
    const target=resolve();
    if (hidden && hidden!==target?.caption) { hidden.setVisible(true); hidden=undefined; }
    if (!target) { label.setVisible(false);return; }
    const camera=scene.cameras.main;
    const text=target.id==='chest'
      ? target.act ? (touch?'ACT  •  Open':'PRESS SPACE') : 'Walk to chest'
      : `${touch?'ACT':'SPACE'}  •  ${target.verb}`;
    if (label.text!==text) label.setText(text);
    const pos=positionPrompt(target.anchor.getBounds(),label,camera.worldView,camera.zoom,player);
    if (!pos) { label.setVisible(false);return; }
    hidden=target.caption;
    hidden?.setVisible(false);
    label.setData('target',target.id);
    label.setScale(pos.scale).setPosition(pos.x,pos.y).setVisible(true);
  };
  const hide=()=>label.setVisible(false);
  scene.events.on('postupdate',redraw);
  scene.events.on('pause',hide);
  scene.events.once('shutdown',()=>{
    scene.events.off('postupdate',redraw);
    scene.events.off('pause',hide);
  });
}
