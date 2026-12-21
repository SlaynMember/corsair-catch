import { markGlint } from '../ui/Glint';
import { mountLog } from './LogScene';
import {
  captains, catalog, chart, CORAL, COVE, glint, journal, LURES, pool, reelWindow, rivalParty,
  SHOAL, sight, SKULL, survey, TIDES, train, waters,
} from '../systems/Expedition';
import { rollFishFromZone } from '../data/fishing-zones';
import { REEF } from '../data/storm-reef';
import Phaser from 'phaser';
import type { FishInstance } from '../data/fish-db';
import { CREST, DREAD_CORSAIR, corsairParty, reefFish, reelPosition } from '../data/storm-reef';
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
    if (name===SHOAL && this.book.charted) return SHOAL;
    return [CORAL,COVE,SKULL].includes(name) ? name : REEF;
  }

  private get book() { return journal(this.registry); }
  private get rival() { return captains[this.port]; }
  private get captain() { return this.rival?.name ?? (this.port===REEF ? 'Dread Corsair' : ''); }
  private get pool() { return pool(this.port,this.book); }
  private hook?: FishInstance;
  private focused=false;
  private tried=false;
  private surveyText?: Phaser.GameObjects.Text;
  private surveyReady=false;
  private conditions?: Phaser.GameObjects.Text;

  preload() {
    this.load.image('storm-pier', '/backgrounds/storm-reef.png');
    this.load.image('corsair-captain', '/sprites/evil-pirate/south.png');
    this.load.svg(CREST, '/sprites/items/storm-crest.svg');
    if (this.port===CORAL) this.load.image('barnacle','/sprites/fisherman/south.png');
    if (this.port!==REEF) {
      const hull=this.port===CORAL?'05':this.port===COVE?'12':this.port===SKULL?'17':'03';
      this.load.image(`ship-${hull}`,`/sprites/ships/ship-${hull}.png`);
    }
    queuePlayer(this.load);
    queueFish(this, waters[this.port].map(f => f.textureKey), this.party);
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
    if (this.port !== REEF) pier.setTint(this.port===SKULL ? 0xff978a :
      this.port===CORAL ? 0x91ffdc : this.port===SHOAL ? 0x82caff : 0xffda80);
    if (this.port!==REEF) this.landmarks();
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
    if (this.captain) {
      const captain = this.add.image(CAPTAIN_X, 420, this.port===CORAL ? 'barnacle' : 'corsair-captain').setDisplaySize(112,112);
      this.tweens.add({ targets: captain, y: 416, yoyo: true, repeat: -1, duration: 1060, ease: 'Sine.easeInOut' });
      if (this.rival) captain.setTint(this.port===CORAL ? 0xffb776 : 0x84defe);
      this.text(CAPTAIN_X, 348, this.captain, 31, GOLD);
    }
    this.conditions = this.text(520, 507, '', 28, FOAM);
    this.updateRoster();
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
      this.conditions = this.surveyText = this.hook = undefined;
      this.player = this.backLabel = this.prompt = this.roster = this.crest = undefined;
    });
    warmAudio(this);
    this.cameras.main.fadeIn(350);
    mountLog(this,this.port,()=>this.ready && this.mode==='pier',()=>this.mobile?.setEnabled(false));
    watchPosition(this, this.player, () => this.playtime);
    this.ready = true;
  }

  private text(x: number, y: number, str: string, size: number, color = '#fff5df', font = 'PokemonDP') {
    return this.add.text(x, y, str, {
      fontFamily: font, fontSize: `${size}px`, color, align: 'center', stroke: '#141129', strokeThickness: 5,
    }).setOrigin(.5);
  }

  private landmarks() {
    // Shared rail geometry, with port-specific boats, local wildlife and shore props.
    const color=this.port===CORAL?0x128575:this.port===COVE?0xec7625:this.port===SKULL?0x5c243b:0x08364f;
    this.add.rectangle(640,360,1280,720,color,this.port===SHOAL ? .46 : .21);
    const hull=this.port===CORAL?'05':this.port===COVE?'12':this.port===SKULL?'17':'03';
    const vessel=this.add.image(this.port===SKULL?785:337,241,`ship-${hull}`).setDisplaySize(94,94);
    this.tweens.add({targets:vessel,y:247,angle:3,duration:1700,repeat:-1,yoyo:true,ease:'Sine.easeInOut'});
    if (this.port===CORAL) {
      this.add.image(93,277,'palm-tree').setDisplaySize(209,261);
      this.add.image(1161,286,'palm-tree').setFlipX(true).setDisplaySize(172,221);
      this.add.image(1182,433,'env-starfish').setDisplaySize(57,54);
    } else if (this.port===SKULL) {
      this.add.image(1111,383,'env-anchor').setDisplaySize(116,133).setAngle(14);
      this.add.image(87,387,'env-rocks').setDisplaySize(172,102);
    } else if (this.port===COVE) {
      this.add.image(1009,378,'env-crate-stack').setDisplaySize(165,139);
      this.add.image(1104,432,'item-chest').setDisplaySize(85,75);
    } else {
      for (let i=0;i<16;i++) {
        const light=this.add.text(55+i*77,160+(i*43)%145,'✦',{
          fontSize:`${16+(i%3)*7}px`,color:'#87ffe1',fontFamily:'sans-serif',
        }).setOrigin(.5);
        this.tweens.add({targets:light,y:light.y-36,alpha:.26,repeat:-1,yoyo:true,duration:1300+i*55});
      }
    }
  }

  private updateRoster() {
    this.crest?.setVisible(this.progress.badge);
    this.conditions?.setText(`▼  ${TIDES[this.book.tide]} tide    •    ${LURES[this.book.lure]} lure  ▼`);
    const goal = this.rival ? (this.book.seals.includes(this.port) ? 'Captain’s seal earned' : 'Challenge the captain to the right') :
      this.port===SHOAL ? 'Lantern chart complete' : this.port !== REEF ? 'Fishing pier' : this.progress.badge ? 'Storm Crest earned' : this.progress.landedCatch ? 'Duel the captain to the right' : 'Land a reef fish to earn a duel';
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

    const atCaptain = !!this.captain && this.player.x >= 825;
    const label = atCaptain ? 'DUEL' : 'CAST';
    this.mobile?.setActionLabel(label);
    const button = touch ? label : 'SPACE';
    if (atCaptain) {
      this.prompt?.setText(this.rival || this.progress.landedCatch
        ? `${button}  •  Challenge ${this.captain}`
        : 'Move left and catch a fish before the duel');
      if (action && (this.rival || this.progress.landedCatch)) this.offerDuel();
    } else {
      this.prompt?.setText(`${button}  •  Cast off the pier` +
        (this.captain ? '      |      Walk right to the captain' : '      |      Sail to return to your ship'));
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
    this.tried = this.focused = this.surveyReady = false;
    this.hook=undefined;
    this.surveyText = this.text(0,18,'Watch the ripples…',35,FOAM);
    panel.add([this.surveyText,this.text(0,77,`${TIDES[this.book.tide]} tide   •   ${LURES[this.book.lure]} lure`,26)]);
    this.mobile?.setActionLabel('SCAN');
    this.prompt?.setText(touch ? 'Optional   •   Tap when the ripples turn gold' : 'Optional   •   SPACE when the ripples turn gold');
    playSfx(this, 'sfx-cast', { volume: .5 });
  }

  private fish(action: boolean) {
    if (this.mode === 'cast') {
      const frame = Math.min(15, Math.floor(this.elapsed / 75));
      this.player?.setTexture(`pirate-cast-south-${frame}`);
      if (this.elapsed < this.biteAt) {
        if (!this.tried && action) {
          this.tried=true;
          this.focused=this.surveyReady;
          this.surveyText?.setText(this.focused ? 'Focused!  Wider band + glint chance' : 'Too late or early • keep fishing');
          this.mobile?.setActionLabel('WAIT');
        }
        if (!this.tried) {
          const lookout=this.party[0] && train(this.book,this.party[0]).role===3;
          this.surveyReady=survey(this.elapsed,lookout);
          this.surveyText?.setText(this.surveyReady ? '≈   SCAN NOW   ≈' : 'Watch the ripples…')
            .setColor(this.surveyReady ? GOLD : FOAM);
        }
        return;
      }
      this.mode = 'bite';
      this.elapsed = 0;
      this.panel?.removeAll(true);
      this.panel?.add(this.add.rectangle(0, 0, 750, 236, 0x17162c, .97).setStrokeStyle(4, 0xeab668));
      this.hook = reefFish(rollFishFromZone(this.pool));
      this.hook.glint=glint(this.focused);
      sight(this.book,this.port,String(this.hook.speciesId));
      this.checkpoint();
      this.caption=this.text(0,-70,`${this.hook.glint ? '✦ Glint ' : ''}${this.hook.nickname}   •   BITE!`,34,GOLD);
      this.panel?.add(this.caption);
      this.mobile?.setActionLabel('REEL');
      this.prompt?.setText(touch ? 'Tap when the marker is in the green band' : 'Press SPACE in the green band');
      this.marker = this.add.rectangle(-240, 2, 10, 66, 0xfff4ce).setStrokeStyle(2, 0x151320);
      this.panel?.add([
        this.add.rectangle(0, 2, 494, 46, 0x382843).setStrokeStyle(3, 0xcca15c),
        this.add.rectangle(this.zone, 2, reelWindow(this.focused)*2, 40, 0x179a71).setStrokeStyle(3, 0x8fffc5),
        this.text(this.zone, 2, 'REEL', 24), this.marker,
        this.text(0, 73, this.focused ? 'Focused   •   wider band' : this.pool.name, 28, FOAM),
      ]);
      return;
    }
    if (this.elapsed > 5000 || action) {
      // Judge the position the player actually saw, before advancing the marker.
      if (this.elapsed <= 5000 && this.marker && Math.abs(this.marker.x-this.zone)<=reelWindow(this.focused)) this.landFish();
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
    const fish = this.hook;
    if (!fish) return;
    catalog(this.book,this.port,fish,this.party);
    const joined = this.party.length < 6;
    if (joined) train(this.book,fish).bond=1;
    chart(this.book,this.party);
    if (joined) this.registry.set('party', [...this.party, fish]);
    this.registry.inc('fishCaughtTotal', 1);
    if (this.port === REEF) this.registry.set('stormReef', { ...this.progress, landedCatch: true });
    const saved = this.checkpoint();
    const panel = this.openPanel('result');
    const art = this.add.image(-256, 0, String(fish.speciesId));
    art.setScale(Math.min(158 / art.width, 148 / art.height));
    panel.add([art, this.text(74, -62, `${fish.nickname}   Lv ${fish.level}`, 39, GOLD),
      this.text(74, -6, joined ? 'Joined your crew!' : 'Crew full — released safely', 31, FOAM),
      this.text(74, 57, saved ? (fish.glint ? 'Glint recorded!' : 'Catch saved') : 'Storage full • save failed', 28)]);
    if (fish.glint) markGlint(this,art,panel);
    this.updateRoster();
    this.prompt?.setText(touch ? 'Tap to continue' : 'SPACE  •  Continue');
    playSfx(this, 'sfx-pickup', { volume: .3 });
  }

  private offerDuel() {
    const panel = this.openPanel('challenge');
    this.mobile?.setEnabled(false);
    panel.add([
      this.text(0,-75,this.rival?.name.toUpperCase() ?? 'THE DREAD CORSAIR',28,GOLD,'PixelPirate'),
      this.text(0,-18,this.rival?.hint ?? 'Three rivals • Lv 13–15 • Both crews start healed',29,FOAM),
    ]);
    const choice = (x: number, str: string, action: () => void) => {
      const button = this.add.rectangle(x,58,262,68,0x174c5a).setStrokeStyle(3,0xffd183);
      panel.add([button, this.text(x,58,str,32)]);
      makeInteractive(button, { onClick: action });
    };
    choice(-158, touch ? 'Not yet' : 'ESC  •  Not yet', () => this.closePanel());
    choice(158, touch ? 'Fight' : 'SPACE  •  Fight', () => this.duel());
    this.prompt?.setText(this.rival ? 'Win a seal for the Lantern Shoal chart' : 'Bring four or more fish for a fighting chance.');
  }

  private duel() {
    if (this.mode !== 'challenge' || !this.party.length) return;
    this.mode = 'battle';
    this.registry.set('party', this.party.map(f => ({...f, currentHp:f.maxHp})));
    this.registry.set('playtime', this.playtime);
    playSfx(this, 'sfx-battle-intro', { volume:.4 });
    this.scene.launch('Battle', {
      enemyName: this.rival?.name ?? DREAD_CORSAIR.name,
      enemyParty: this.rival ? rivalParty(this.port) : corsairParty(), isBoss:true,
      returnScene: 'StormReef',
    });
    this.scene.bringToTop('Battle');
    this.scene.pause();
  }

  private onResume(_sys: Phaser.Scenes.Systems, result?: { won: boolean }) {
    if (this.mode !== 'battle') {
      this.mobile?.setEnabled(true);
      this.updateRoster();
      this.checkpoint();
      return;
    }
    this.closePanel();
    if (!result?.won) return;
    if (this.rival) {
      if (!this.book.seals.includes(this.port)) this.book.seals.push(this.port);
      const unlocked=chart(this.book,this.party);
      const saved=this.checkpoint();
      this.updateRoster();
      this.openPanel('result').add([
        this.text(0,-64,`${this.port} seal`,39,GOLD),
        this.text(0,0,unlocked ? 'Lantern Shoal appears on your chart!' : 'Raise one crew bond to 2 to reveal the shoal.',30,FOAM),
        this.text(0,61,saved ? 'Saved   •   Open Log to check your course' : 'Save failed',27),
      ]);
      this.prompt?.setText(touch?'Tap to continue':'SPACE  •  Continue');
      return;
    }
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
