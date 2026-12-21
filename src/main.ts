import LogScene from './scenes/LogScene';
import Phaser from 'phaser';
import MobileInput from './systems/MobileInput';
import PreloadScene from './scenes/PreloadScene';
import BootScene from './scenes/BootScene';
import MainMenuScene from './scenes/MainMenuScene';
import BeachScene from './scenes/BeachScene';
import BattleScene from './scenes/BattleScene';
import StormReefScene from './scenes/StormReefScene';
import SailingScene from './scenes/SailingScene';
import Beach2Scene from './scenes/Beach2Scene';
import Beach3Scene from './scenes/Beach3Scene';
import PauseMenuScene from './scenes/PauseMenuScene';

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'game-shell',
  width: 1280,
  // Phaser 3.90 tries to preventDefault even on non-cancelable touchcancel.
  input: { activePointers: MobileInput.IS_MOBILE ? 4 : 1, touch: MobileInput.IS_MOBILE ? { capture: false } : undefined },
  height: 720,
  physics: {
    default: 'arcade',
    arcade: {
      gravity: { x: 0, y: 0 },
      debug: false,
    },
  },
  scene: [PreloadScene, BootScene, MainMenuScene, BeachScene, BattleScene, SailingScene, StormReefScene, Beach2Scene, Beach3Scene, PauseMenuScene, LogScene],
  render: {
    pixelArt: true,
    roundPixels: true,
    antialias: false,
    powerPreference: 'high-performance',
  },
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
};

const game = new Phaser.Game(config);

// Locking can be rejected outside fullscreen. Pause timed actions under the prompt.
if (MobileInput.IS_MOBILE) {
  const portrait = window.matchMedia('(orientation: portrait)');
  // Phaser ignores touchend while input is disabled. Release the engine's
  // touch slots too, or recycled identifiers steer a stale pointer on resume.
  // Pointer 0 is the mouse, which must stay available on hybrid devices.
  const releaseTouches = () => {
    for (const pointer of game.input?.pointers ?? []) {
      if (pointer.id > 0 && pointer.active) pointer.reset();
    }
  };
  const interruptions = ['pause', 'blur', 'hidden'];
  for (const event of interruptions) game.events.on(event, releaseTouches);
  game.events.once('destroy', () => {
    for (const event of interruptions) game.events.off(event, releaseTouches);
  });
  const syncOrientation = () => {
    document.getElementById('rotate-prompt')?.classList.toggle('active', portrait.matches);
    if (portrait.matches) releaseTouches();
    if (game.input) game.input.enabled = !portrait.matches;
    if (portrait.matches) game.pause();
    else {
      game.resume();
      if (game.isBooted) game.scale.refresh();
    }
  };
  syncOrientation();
  // Suppress compatibility mouse clicks after Phaser has handled the touch.
  const suppressClick = (e: TouchEvent) => {
    if (e.target === game.canvas && e.cancelable) e.preventDefault();
  };
  window.addEventListener('touchend', suppressClick, { passive: false });
  game.events.once('destroy', () => window.removeEventListener('touchend', suppressClick));
  portrait.addEventListener('change', syncOrientation);
  try {
    (screen.orientation as any)?.lock?.('landscape').catch(() => {});
  } catch { /* rotation prompt stays available */ }
  game.events.once('destroy', () => portrait.removeEventListener('change', syncOrientation));
}

// Expose for Playwright / devtools
(window as any).game = game;

// Dev warp — type warp('Beach2') in console to skip to any scene
(window as any).warp = (sceneKey: string) => {
  // Give the player a starter fish so scenes don't break
  const party = game.registry.get('party');
  if (!party || party.length === 0) {
    game.registry.set('party', [{
      uid: `warp_${Date.now()}`, speciesId: 4, nickname: 'Emberkoi', level: 10,
      currentHp: 55, maxHp: 55, moves: ['ember_bite', 'tackle'],
      iv: { hp: 10, attack: 10, defense: 10, speed: 10 }, xp: 0,
    }]);
    game.registry.set('inventory', { wood: 5, rope: 3, bait: 2 });
  }
  game.registry.set('starterPicked', true);
  game.registry.set('hasRod', true);
  game.registry.set('tutorialComplete', true);
  game.scene.getScenes(true).forEach(s => game.scene.stop(s.scene.key));
  game.scene.start(sceneKey);
  console.log(`Warped to ${sceneKey}`);
};
