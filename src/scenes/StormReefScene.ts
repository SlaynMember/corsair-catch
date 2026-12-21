import { FISHING_ZONES, rollFishFromZone } from '../data/fishing-zones';
import { REEF } from '../data/storm-reef';
import Phaser from 'phaser';
import type { FishInstance } from '../data/fish-db';
import { CREST, DREAD_CORSAIR, REEL_RADIUS, STORM_POOL, corsairParty, landed, reefFish, reelPosition } from '../data/storm-reef';
import { playSfx, warmAudio } from '../systems/Audio';
import { queueFish, queuePlayer } from '../systems/GameAssets';
import MobileInput from '../systems/MobileInput';
import { saveFromScene, watchPosition } from '../systems/SaveSystem';
import { makeInteractive } from '../ui/UIFactory';

type Mode = 'pier' | 'cast' | 'bite' | 'result' | 'challenge' | 'battle' | 'leaving';
const GOLD = '#ffe18d';
const FOAM = '#c7fcff';
const CAPTAIN_X = 990;
const touch = MobileInput.IS_MOBILE;

/** A separate landing with a west fishing rail and the captain at the east lantern. */
export default class StormReefScene extends Phaser.Scene {
  private ready = false;
  private mode: Mode = 'pier';
  private player?: Phaser.GameObjects.Sprite;
  private mobile?: MobileInput;
  private keys?: Record<string, Phaser.Input.Keyboard.Key>;
  private backLabel?: Phaser.GameObjects.Text;
  private prompt?: Phaser.GameObjects.Text;
  private roster?: Phaser.GameObjects.Text;
  private crest?: Phaser.GameObjects.Image;
  private panel?: Phaser.GameObjects.Container;
  private caption?: Phaser.GameObjects.Text;
  private marker?: Phaser.GameObjects.Rectangle;
  private elapsed = 0;
  private biteAt = 0;
  private zone = 0;
  private playtime = 0;

  constructor() { super({ key: 'StormReef' }); }

  private get port(): string {
    const name = this.registry.get('port');
    return ['Coral Atoll','Treasure Cove','Skull Island'].includes(name) ? name : REEF;
  }

  private get pool() {
    switch (this.port) {
      case 'Coral Atoll': return FISHING_ZONES.coral_reef;
      case 'Treasure Cove': return FISHING_ZONES.dock;
      case 'Skull Island': return FISHING_ZONES.deep_water;
      default: return STORM_POOL;
    }
  }

  preload() {
    this.load.image('storm-pier', '/backgrounds/storm-reef.png');
    this.load.image('corsair-captain', '/sprites/evil-pirate/south.png');
    this.load.svg(CREST, '/sprites/items/storm-crest.svg');
    queuePlayer(this.load);
    queueFish(this, this.pool.fishPool.map(f => f.textureKey), this.party);
    // Show the ocean until the pier has arrived on a slow connection.
    this.cameras.main.setBackgroundColor(0x171933);
    this.text(640, 360, `Mooring at ${this.port}…`, 36);
  }

  private get party(): FishInstance[] { return this.registry.get('party') ?? []; }
  private get progress() { return this.registry.get('stormReef') ?? { landedCatch: false, badge: false }; }

  create() {
    this.ready = false;
    this.mode = 'pier';
    this.playtime = this.registry.get('playtime') ?? 0;
    this.elapsed = 0;
    this.registry.set('port', this.port);
    const pier = this.add.image(640, 360, 'storm-pier').setDisplaySize(1280, 720);
    if (this.port !== REEF) pier.setTint(this.port === 'Skull Island' ? 0xff978a :
      this.port === 'Coral Atoll' ? 0x91ffdc : 0xffda80);
    this.text(640, 56, this.port.toUpperCase(), 39, GOLD, 'PixelPirate');
    this.roster = this.text(640, 104, '', 33, FOAM);
    this.crest = this.add.image(917, 55, CREST).setDisplaySize(68,68);
    this.updateRoster();

    const sail = this.add.rectangle(112, 58, 176, 70, 0x15172e, .95).setStrokeStyle(3, 0xf8c979);
    this.backLabel = this.text(112, 58, touch ? 'SAIL' : 'ESC  SAIL', 32, GOLD);
    makeInteractive(sail, { onClick: () => this.back() });

    this.player = this.add.sprite(520, 438, 'pirate-idle-south-0').setDisplaySize(96,96);
    const position = this.registry.get('_resumePoint');
    this.registry.remove('_resumePoint');
    if (position && Number.isFinite(position.x) && Number.isFinite(position.y) &&
        position.x >= 92 && position.x <= CAPTAIN_X-70 && position.y >= 391 && position.y <= 471) {
      this.player.setPosition(position.x, position.y);
    }
    if (this.port === REEF) {
      const captain = this.add.image(CAPTAIN_X, 420, 'corsair-captain').setDisplaySize(112,112);
      this.tweens.add({ targets: captain, y: 416, yoyo: true, repeat: -1, duration: 1060, ease: 'Sine.easeInOut' });
      this.text(CAPTAIN_X, 348, 'Dread Corsair', 31, GOLD);
    }
    this.text(520, 507, `▼  ${this.pool.name.toUpperCase()}  ▼`, 26, FOAM);
    this.add.rectangle(640, 627, 876, 74, 0x13162e, .94).setStrokeStyle(3, 0xe4ac60);
    this.prompt = this.text(640, 627, '', 34);
    this.mobile = new MobileInput(this);
    this.keys = this.input.keyboard?.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,SPACE,ESC') as typeof this.keys;
    this.events.on('resume', this.onResume, this);
    this.events.once('shutdown', () => {
      this.ready = false;
      this.events.off('resume', this.onResume, this);
      this.mobile?.destroy();
      this.mobile = undefined;
      this.panel = this.marker = this.caption = undefined;
      this.player = this.backLabel = this.prompt = this.roster = this.crest = undefined;
    });
    warmAudio(this);
    this.cameras.main.fadeIn(350);
    watchPosition(this, this.player, () => this.playtime);
    this.ready = true;
  }

  private text(x: number, y: number, str: string, size: number, color = '#fff5df', font = 'PokemonDP') {
    return this.add.text(x, y, str, {
      fontFamily: font, fontSize: `${size}px`, color, align: 'center', stroke: '#141129', strokeThickness: 5,
    }).setOrigin(.5);
  }

  private updateRoster() {
    this.crest?.setVisible(this.progress.badge);
    const goal = this.port !== REEF ? 'Fishing pier' : this.progress.badge ? 'Storm Crest earned' : this.progress.landedCatch ? 'Duel the captain to the right' : 'Land a reef fish to earn a duel';
    this.roster?.setText(`Crew ${this.party.length}/6    •    ${goal}`);
  }

  update(_time: number, delta: number) {
    if (!this.ready || !this.player || !this.keys || this.mode === 'battle' || this.mode === 'leaving') return;
    this.playtime += delta / 1000;
    const k = this.keys;
    const action = this.mobile?.isActionJustDown() || Phaser.Input.Keyboard.JustDown(k.SPACE);
    if (Phaser.Input.Keyboard.JustDown(k.ESC)) return this.back();
    this.elapsed += delta;
    if (this.mode === 'cast' || this.mode === 'bite') return this.fish(action);
    if (this.mode === 'result') {
      if (action) this.closePanel();
      return;
    }
    if (this.mode === 'challenge') {
      if (action) this.duel();
      return;
    }

    const stick = this.mobile?.getMovementVector() ?? { x:0, y:0 };
    const dx = Number(k.D.isDown || k.RIGHT.isDown) - Number(k.A.isDown || k.LEFT.isDown) || stick.x;
    const dy = Number(k.S.isDown || k.DOWN.isDown) - Number(k.W.isDown || k.UP.isDown) || stick.y;
    const step = 232 * Math.min(delta, 60) / 1000 / Math.max(1, Math.hypot(dx,dy));
    // Keep feet on the painted planks and stop clear of the captain.
    this.player.x = Phaser.Math.Clamp(this.player.x + step * dx, 92, CAPTAIN_X - 70);
    this.player.y = Phaser.Math.Clamp(this.player.y + step * dy, 391, 471);
    const dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'west' : 'east') : (dy < 0 ? 'north' : 'south');
    const frame = Math.floor(this.elapsed / (dx || dy ? 105 : 195)) % 4;
    this.player.setTexture(`pirate-${dx || dy ? 'run-' + dir : 'idle-south'}-${frame}`);

    const atCaptain = this.port === REEF && this.player.x >= 825;
    const label = atCaptain ? 'DUEL' : 'CAST';
    this.mobile?.setActionLabel(label);
    const button = touch ? label : 'SPACE';
    if (atCaptain) {
      this.prompt?.setText(this.progress.landedCatch
        ? `${button}  •  Challenge the Dread Corsair`
        : 'Move left and catch a fish before the duel');
      if (action && this.progress.landedCatch) this.offerDuel();
    } else {
      this.prompt?.setText(`${button}  •  Cast off the pier` +
        (this.port === REEF ? '      |      Walk right to the captain' : '      |      Sail to return to your ship'));
      if (action) this.cast();
    }
  }

  private back() {
    if (this.mode === 'pier') this.leave();
    else if (this.mode !== 'battle' && this.mode !== 'leaving') this.closePanel();
  }

  private openPanel(mode: Mode) {
    this.backLabel?.setText(touch ? 'BACK' : 'ESC  BACK');
    this.panel?.destroy();
    this.panel = this.add.container(640, 245).setDepth(20);
    this.panel.add(this.add.rectangle(0, 0, 750, 236, 0x17162c, .97).setStrokeStyle(4, 0xeab668));
    this.mode = mode;
    this.elapsed = 0;
    this.mobile?.showContextButtons(mode === 'cast' ? 'fishing' : 'dialogue');
    return this.panel;
  }

  private closePanel() {
    this.backLabel?.setText(touch ? 'SAIL' : 'ESC  SAIL');
    this.panel?.destroy();
    this.panel = this.caption = this.marker = undefined;
    this.mode = 'pier';
    this.mobile?.showContextButtons('overworld');
    this.mobile?.setEnabled(true);
    this.updateRoster();
  }

  private cast() {
    if (!this.registry.get('hasRod')) {
      this.openPanel('result').add(this.text(0, 0, 'Visit the starter chest at Home Beach for a rod.', 30));
      return;
    }
    const panel = this.openPanel('cast');
    this.caption = this.text(0, -67, 'Casting…', 36, GOLD);
    panel.add(this.caption);
    this.zone = Phaser.Math.Between(-146,146);
    this.biteAt = Phaser.Math.Between(1650,2750);
    this.mobile?.setActionLabel('WAIT');
    this.prompt?.setText('Wait for the bite…');
    playSfx(this, 'sfx-cast', { volume: .5 });
  }

  private fish(action: boolean) {
    if (this.mode === 'cast') {
      const frame = Math.min(15, Math.floor(this.elapsed / 75));
      this.player?.setTexture(`pirate-cast-south-${frame}`);
      if (this.elapsed < this.biteAt) {
        if (frame === 15) this.caption?.setText('Line out…');
        return;
      }
      this.mode = 'bite';
      this.elapsed = 0;
      this.caption?.setText('BITE!');
      this.mobile?.setActionLabel('REEL');
      this.prompt?.setText(touch ? 'Tap when the marker is in the green band' : 'Press SPACE in the green band');
      this.marker = this.add.rectangle(-240, 2, 10, 66, 0xfff4ce).setStrokeStyle(2, 0x151320);
      this.panel?.add([
        this.add.rectangle(0, 2, 494, 46, 0x382843).setStrokeStyle(3, 0xcca15c),
        this.add.rectangle(this.zone, 2, REEL_RADIUS*2, 40, 0x179a71).setStrokeStyle(3, 0x8fffc5),
        this.text(this.zone, 2, 'REEL', 24), this.marker,
        this.text(0, 73, this.pool.name, 28, FOAM),
      ]);
      return;
    }
    if (this.elapsed > 5000 || action) {
      // Judge the position the player actually saw, before advancing the marker.
      if (this.elapsed <= 5000 && this.marker && landed(this.marker.x, this.zone)) this.landFish();
      else {
        this.openPanel('result').add([
          this.text(0,-34,'It got away!',40,GOLD),
          this.text(0,36,'Reel when the marker crosses the green band.',31,FOAM),
        ]);
        this.prompt?.setText(touch ? 'Tap to continue' : 'SPACE  •  Continue');
        this.cameras.main.shake(120, .003);
      }
      return;
    }
    this.marker?.setX(reelPosition(this.elapsed));
  }

  private landFish() {
    const fish = reefFish(rollFishFromZone(this.pool));
    const joined = this.party.length < 6;
    if (joined) this.registry.set('party', [...this.party, fish]);
    this.registry.inc('fishCaughtTotal', 1);
    if (this.port === REEF) this.registry.set('stormReef', { ...this.progress, landedCatch: true });
    const saved = this.checkpoint();
    const panel = this.openPanel('result');
    const art = this.add.image(-256, 0, String(fish.speciesId));
    art.setScale(Math.min(158 / art.width, 148 / art.height));
    panel.add([art, this.text(74, -62, `${fish.nickname}   Lv ${fish.level}`, 39, GOLD),
      this.text(74, -6, joined ? 'Joined your crew!' : 'Crew full — released safely', 31, FOAM),
      this.text(74, 57, saved ? 'Catch saved' : 'Storage full • save failed', 28)]);
    this.updateRoster();
    this.prompt?.setText(touch ? 'Tap to continue' : 'SPACE  •  Continue');
    playSfx(this, 'sfx-pickup', { volume: .3 });
  }

  private offerDuel() {
    const panel = this.openPanel('challenge');
    this.mobile?.setEnabled(false);
    panel.add([
      this.text(0,-75,'THE DREAD CORSAIR',28,GOLD,'PixelPirate'),
      this.text(0,-18,'Three rivals • Lv 13–15 • Both crews start healed',29,FOAM),
    ]);
    const choice = (x: number, str: string, action: () => void) => {
      const button = this.add.rectangle(x,58,262,68,0x174c5a).setStrokeStyle(3,0xffd183);
      panel.add([button, this.text(x,58,str,32)]);
      makeInteractive(button, { onClick: action });
    };
    choice(-158, touch ? 'Not yet' : 'ESC  •  Not yet', () => this.closePanel());
    choice(158, touch ? 'Fight' : 'SPACE  •  Fight', () => this.duel());
    this.prompt?.setText('Bring four or more fish for a fighting chance.');
  }

  private duel() {
    if (this.mode !== 'challenge' || !this.party.length) return;
    this.mode = 'battle';
    this.registry.set('party', this.party.map(f => ({...f, currentHp:f.maxHp})));
    this.registry.set('playtime', this.playtime);
    playSfx(this, 'sfx-battle-intro', { volume:.4 });
    this.scene.launch('Battle', {
      enemyName: DREAD_CORSAIR.name, enemyParty: corsairParty(), isBoss:true,
      returnScene: 'StormReef',
    });
    this.scene.bringToTop('Battle');
    this.scene.pause();
  }

  private onResume(_sys: Phaser.Scenes.Systems, result?: { won: boolean }) {
    if (this.mode !== 'battle') return;
    this.closePanel();
    if (!result?.won) return;
    const first = !this.progress.badge;
    this.registry.set('stormReef', { landedCatch: true, badge: true });
    const saved = this.checkpoint();
    this.updateRoster();
    const panel = this.openPanel('result');
    panel.add([
      this.add.image(-253, 0, CREST).setDisplaySize(156,156),
      this.text(71,-60, first ? 'STORM CREST' : 'VICTORY', 31, GOLD, 'PixelPirate'),
      this.text(71,-4,'The Dread Corsair yields!',32,FOAM),
      this.text(71,55,saved ? 'Badge saved • displayed on your ship' : 'Save failed • retry before leaving',26),
    ]);
    this.prompt?.setText(touch ? 'Tap to continue' : 'SPACE  •  Continue');
  }

  private checkpoint() {
    this.registry.set('playtime', this.playtime);
    return saveFromScene(this, this.player, true, this.playtime);
  }

  private leave() {
    if (this.mode !== 'pier') return;
    this.mode = 'leaving';
    this.mobile?.setEnabled(false);
    this.checkpoint();
    this.scene.start('Sailing', { fromReef:true });
  }
}
