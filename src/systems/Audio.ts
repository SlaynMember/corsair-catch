import { MOVES } from '../data/move-db';
import type { FishInstance } from '../data/fish-db';

// Optional audio is queued from create(), never from the gameplay preload.
// Late/missing sounds are skipped, not queued up to play over the next scene.
export function playSfx(scene: Phaser.Scene, key: string, options: Phaser.Types.Sound.SoundConfig) {
  if (scene.cache.audio.exists(key)) scene.sound.play(key, options);
}

export function warmAudio(scene: Phaser.Scene, battle?: FishInstance[]) {
  const key = battle ? 'bgm-battle' : 'bgm-main';
  const play = () => {
    if (!scene.sys.isActive() || !scene.cache.audio.exists(key)) return;
    const current = scene.sound.get(key);
    if (current?.isPlaying) return;
    if (current?.isPaused) current.resume();
    else (current ?? scene.sound.add(key)).play({ loop: true, volume: battle ? 0.4 : 0.45 });
  };
  if (battle) scene.sound.get('bgm-main')?.pause();
  if (!scene.cache.audio.exists(key)) {
    const file = battle ? 'battle' : 'corsair';
    scene.load.audio(key, `/music_and_fx/beach-wave-${file}.mp3`);
    scene.load.once(`filecomplete-audio-${key}`, play);
  } else {
    // create runs just before Phaser marks the scene active.
    scene.time.delayedCall(0, play);
  }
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
}
