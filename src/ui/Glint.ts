import { GLOW } from '../systems/Expedition';

// Tint is a WebGL effect. The star markings stay visible in the Canvas renderer too.
export function markGlint(scene:Phaser.Scene, image:Phaser.GameObjects.Image, holder?:Phaser.GameObjects.Container) {
  image.setTint(GLOW);
  for(const [dx,dy,size] of [[-.47,-.3,32],[.45,-.36,25],[.38,.34,19]]) {
    const star=scene.add.text(image.x+dx*image.displayWidth,image.y+dy*image.displayHeight,'✦',{
      fontFamily:'sans-serif',fontSize:`${size}px`,color:'#96ffec',stroke:'#093b4e',strokeThickness:4,
    }).setOrigin(.5);
    holder?.add(star);
    const tween=scene.tweens.add({targets:star,alpha:.55,scale:.76,yoyo:true,repeat:-1,duration:460+size*7});
    star.once('destroy',()=>tween.stop());
  }
}
