import { MOVES } from '../data/move-db';
import type { FishInstance } from '../data/fish-db';

// Optional audio is queued from create(), never from the gameplay preload.
// Late/missing sounds are skipped, not queued up to play over the next scene.
export function playSfx(scene: Phaser.Scene, key: string, options: Phaser.Types.Sound.SoundConfig) {
  if (scene.cache.audio.exists(key)) scene.sound.play(key, options);
}

const muteKey = 'corsair-catch-muted';

// Settings live outside the voyage so New Game and Continue agree.
export function restoreMute(scene: Phaser.Scene) {
  let muted = scene.registry.get('muted');
  if (muted === undefined) {
    try { muted = localStorage.getItem(muteKey) === '1'; } catch { muted = false; }
    scene.registry.set('muted', muted);
  }
  scene.sound.mute = muted;
}

export function toggleMute(scene: Phaser.Scene) {
  // A scheduled Web Audio gain change can still report the preceding value.
  const muted = !(scene.registry.get('muted') ?? scene.sound.mute);
  scene.registry.set('muted', muted);
  scene.sound.mute = muted;
  try { localStorage.setItem(muteKey, muted ? '1' : '0'); } catch { /* Session preference still works. */ }
  return muted;
}

function queueScore(scene: Phaser.Scene, battle: boolean) {
  const key = battle ? 'bgm-battle' : 'bgm-main';
  const event = `filecomplete-audio-${key}`;
  let closed = false;
  const play = () => {
    if (closed || !scene.cache.audio.exists(key)) return;
    // A cold first battle can start before either track finishes decoding.
    // Keep the main score until the battle track can actually take over.
    if (!scene.sys.isActive() && (battle || !scene.sys.isPaused() || scene.sound.get('bgm-battle')?.isPlaying)) return;
    const current = scene.sound.get(key);
    if (current?.isPlaying) return;
    const main = battle ? scene.sound.get('bgm-main') : null;
    if (main?.isPlaying) main.pause();
    const started = current?.isPaused ? current.resume()
      : (current ?? scene.sound.add(key)).play({ loop: true, volume: battle ? 0.4 : 0.45 });
    if (!started && main?.isPaused) main.resume();
  };
  const close = () => {
    if (closed) return;
    closed = true;
    scene.load.off(event, play);
    scene.events.off('resume', play);
    if (battle) {
      scene.sound.get('bgm-battle')?.stop();
      const main = scene.sound.get('bgm-main');
      if (main?.isPaused) main.resume();
    }
  };
  // Every exit, including a practice win, loss, skip or interrupted scene.
  scene.events.once('shutdown', close);
  if (!battle) scene.events.on('resume', play);
  if (!scene.cache.audio.exists(key)) {
    const file = battle ? 'battle' : 'corsair';
    scene.load.audio(key, `/music_and_fx/beach-wave-${file}.mp3`);
    scene.load.once(event, play);
  } else {
    scene.time.delayedCall(0, play);
  }
  return close;
}

export function warmTitleMusic(scene: Phaser.Scene) {
  queueScore(scene, false);
  scene.load.start();
}

export function warmAudio(scene: Phaser.Scene, battle?: FishInstance[]) {
  const close = queueScore(scene, !!battle);
  const sounds = new Set(battle
    ? ['battle-hit', 'faint', 'levelup', 'ui-click']
    : ['pickup', 'cast', 'typewriter', 'battle-intro', 'ui-click']);
  for (const fish of battle ?? []) {
    for (const id of fish.moves) {
      if (MOVES[id]) sounds.add(`atk-${MOVES[id].type.toLowerCase()}`);
    }
  }
  for (const name of sounds) {
    const sound = `sfx-${name}`;
    if (!scene.cache.audio.exists(sound)) scene.load.audio(sound, `/music_and_fx/${sound}.wav`);
  }
  scene.load.start();
  return close;
}
