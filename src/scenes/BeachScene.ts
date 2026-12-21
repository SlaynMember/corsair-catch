import { sparringCrab, reelRules, type Lesson } from '../systems/FirstVoyage';
import { mountLesson, catchChoice, guidedLine } from '../ui/FirstVoyageUI';
import { drawFleet, PAGES, PER_PAGE } from '../ui/FleetPanel';
import { bindLineHint, lineHint, mountPrompt, shoreName, shoalRings, markLoot, type ShoreInteraction } from '../ui/ShorePrompt';
import { markGlint } from '../ui/Glint';
import { mountLog } from './LogScene';
import { catalog, glint, HOME, journal, pool, sight } from '../systems/Expedition';
import { bindCoast } from '../systems/Coast';
import { watchPosition } from '../systems/SaveSystem';
import { playSfx, warmAudio } from '../systems/Audio';
import { beachMap, queueBeach, queueShips } from '../systems/GameAssets';
import { FishInstance, FISH_SPECIES } from '../data/fish-db';
import { FISH_SPRITE_DB, FishSpriteData } from '../data/fish-sprite-db';
import { rollFishFromZone } from '../data/fishing-zones';
import { loadGame, saveFromScene, startAutoSave, deleteSave, SaveData } from '../systems/SaveSystem';
import { SHIPS, ShipBlueprint } from '../data/ship-db';
import { BEACH_ENEMIES } from '../data/beach-enemies';
import MobileInput from '../systems/MobileInput';
import HUDManager from '../systems/HUDManager';
import { createWoodPanel, createOverlay, addCornerRivets, addPanelHeader, addPanelFooter, addBorderStrips, createHudButton, makeInteractive, UI, TEXT } from '../ui/UIFactory';
import { TMXMapData, computeBoundingRect, isInZone, findTransition } from '../systems/TMXLoader';
import { drawTMXDebug } from '../systems/TMXDebug';

// ── Visual constants (positioning waves/scenery — NOT physics) ────────────────
const W = 1280;
const H = 720;
const SAND_TOP    = 320;   // y where sky ends / sand begins (stretched dreamy bg)
const WATER_TOP   = 540;   // y where sand ends / ocean begins

// ── Ship unlock tiers (fish caught thresholds) ────────────────────────────────
const SHIP_UNLOCK_TIERS: { minIndex: number; maxIndex: number; fishRequired: number }[] = [
  { minIndex: 0,  maxIndex: 0,  fishRequired: 0  },  // ship-00: free starter
  { minIndex: 1,  maxIndex: 4,  fishRequired: 5  },  // ship-01 to ship-04
  { minIndex: 5,  maxIndex: 9,  fishRequired: 15 },  // ship-05 to ship-09
  { minIndex: 10, maxIndex: 14, fishRequired: 30 },  // ship-10 to ship-14
  { minIndex: 15, maxIndex: 19, fishRequired: 50 },  // ship-15 to ship-19
];

function isShipUnlocked(spriteIndex: number, fishCaught: number): boolean {
  for (const tier of SHIP_UNLOCK_TIERS) {
    if (spriteIndex >= tier.minIndex && spriteIndex <= tier.maxIndex) {
      return fishCaught >= tier.fishRequired;
    }
  }
  return false;
}

function getUnlockRequirement(spriteIndex: number): number {
  for (const tier of SHIP_UNLOCK_TIERS) {
    if (spriteIndex >= tier.minIndex && spriteIndex <= tier.maxIndex) {
      return tier.fishRequired;
    }
  }
  return 999;
}

interface GroundItem {
  id: string;
  name: string;
  x: number;
  y: number;
  container: Phaser.GameObjects.Container;
  collected: boolean;
  isSign?: boolean;
  signLines?: string[];
}

interface BeachEnemy {
  container: Phaser.GameObjects.Container;
  sprite?: Phaser.GameObjects.Sprite;
  x: number;
  y: number;
  minX: number;
  maxX: number;
  dir: 1 | -1;
  speed: number;
  defeated: boolean;
  animFrame: number;
  animTimer: number;
  enemyId: string;
  enemyName: string;
  spriteKey: string;
  level: number;
  hp: number;
  moves: string[];
  aggroRadius: number;
  /** Hermit patrol state: 'angry' = standing still shaking, 'moving' = scuttling */
  patrolState?: 'angry' | 'moving';
  /** Time remaining in current patrol state (ms) */
  patrolClock?: number;
}

export default class BeachScene extends Phaser.Scene {
  // ── TMX map data (loaded from registry, set in create) ─────────────────
  private tmx!: TMXMapData;
  private walkBounds!: { x: number; y: number; width: number; height: number };

  // ── Player ───────────────────────────────────────────────────────────────
  private player!: Phaser.Physics.Arcade.Sprite;
  private shadow!: Phaser.GameObjects.Ellipse;
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private wasd!: {
    W: Phaser.Input.Keyboard.Key;
    A: Phaser.Input.Keyboard.Key;
    S: Phaser.Input.Keyboard.Key;
    D: Phaser.Input.Keyboard.Key;
  };
  private spaceKey!: Phaser.Input.Keyboard.Key;
  private iKey!: Phaser.Input.Keyboard.Key;

  private currentDir = 'south';
  private animFrame  = 0;
  private animTimer  = 0;

  // ── Pickup animation ────────────────────────────────────────────────────
  private isPickingUp  = false;
  private pickupFrame  = 0;
  private pickupTimer  = 0;
  private pickupPendingMessage: string | null = null;

  // ── Waves ────────────────────────────────────────────────────────────────
  private waveRects: { rect: Phaser.GameObjects.Rectangle; speed: number }[] = [];

  // ── Ground items ─────────────────────────────────────────────────────────
  private groundItems: GroundItem[] = [];
  private inventory: Record<string, number> = {};

  // ── Crabs ────────────────────────────────────────────────────────────────
  private enemies: BeachEnemy[] = [];
  private glintHook = false;
  private ready = false;
  private battlePending = false;

  // ── Dialogue ─────────────────────────────────────────────────────────────
  private dlgContainer!: Phaser.GameObjects.Container;
  private dlgText!: Phaser.GameObjects.Text;
  private dlgQueue: string[] = [];
  private dlgOpen    = false;
  private dlgTyping  = false;
  private dlgFull    = '';
  private dlgChars   = 0;
  private dlgTimer   = 0;
  private spacePrev  = false;

  // ── Inventory panel ──────────────────────────────────────────────────────
  private invContainer!: Phaser.GameObjects.Container;
  private invOpen = false;

  // ── Team panel ──────────────────────────────────────────────────────────
  private teamContainer!: Phaser.GameObjects.Container;
  private teamOpen = false;
  private tKey!: Phaser.Input.Keyboard.Key;

  // ── Starter picker ───────────────────────────────────────────────────────
  private guidedPick = false;
  private practiceRetry = false;
  private haul?: ReturnType<typeof catchChoice>;
  private keepFirst = true;
  private blockActionUntil = 0;
  private get lesson():Lesson|undefined { return this.registry.get('lesson'); }
  private starterPicked      = false;
  private starterPickerOpen  = false;
  private starterOverlay!:   Phaser.GameObjects.Container;
  private starterSelection   = 1; // 1, 2, or 3
  private chestContainer!:   Phaser.GameObjects.Container;
  private readonly chestX    = 440;
  private readonly chestY    = 460;
  private chestGlow?:        Phaser.GameObjects.Ellipse;
  private sailHint?:         Phaser.GameObjects.Text;

  // ── Fishing ─────────────────────────────────────────────────────────────
  private isFishing        = false;
  private line?:ReturnType<typeof guidedLine>;
  private canWalkAway=false;
  private fishingPhase:    'castAnim' | 'cast' | 'wait' | 'bite' | 'reel' | 'done' = 'cast';
  private castAnimFrame    = 0;
  private castAnimTimer    = 0;
  private fishingTimer     = 0;
  private fishingOverlay!: Phaser.GameObjects.Container;
  private fishingBar!:     Phaser.GameObjects.Rectangle;
  private fishingMarker!:  Phaser.GameObjects.Rectangle;
  private fishingZone!:    Phaser.GameObjects.Rectangle;
  private reelHint!: Phaser.GameObjects.Text;
  private fishingText!:    Phaser.GameObjects.Text;
  private fishingMarkerX   = 0;
  private fishingMarkerDir = 1;
  private fishingBiteTime  = 0;
  private hookedFish?:     FishSpriteData;
  private fishingRolledLevel = 5;

  // ── "Completely Normal Crab" NPC ──────────────────────────────────────
  private captainContainer!: Phaser.GameObjects.Container;
  private captainSprite!: Phaser.GameObjects.Image;
  private readonly captainX = 280;
  private readonly captainY = 410;
  private captainPaceDir: 'left' | 'right' | 'idle' = 'right';
  private captainPaceTimer = 0;
  private captainAnimFrame = 0;
  private captainAnimTimer = 0;

  // ── Old Fisherman NPC ("Uncle" — drunk stumble patrol) ──────────────
  private fishermanContainer!: Phaser.GameObjects.Container;
  private fishermanSprite!: Phaser.GameObjects.Image;
  private readonly fishermanX = 700;
  private readonly fishermanY = 490;
  private fishermanPaceTimer = 0;
  private fishermanAnimFrame = 0;
  private fishermanAnimTimer = 0;
  private fishermanPhase: 'idle' | 'stumbleE1' | 'stumbleW' | 'stumbleE2' | 'fling' = 'idle';
  private fishermanTalked = false;

  // ── Talk overlay (portrait dialogue) ─────────────────────────────────
  private talkOpen = false;
  private talkOverlay!: Phaser.GameObjects.Container;
  private talkText!: Phaser.GameObjects.Text;
  private talkSpeaker!: Phaser.GameObjects.Text;
  private talkMenuItems: Phaser.GameObjects.Container[] = [];
  private talkMenuCursor = 0;
  private talkPhase: 'dialogue' | 'menu' = 'dialogue';
  private talkDlgQueue: string[] = [];
  private talkDlgFull = '';
  private talkDlgChars = 0;
  private talkDlgTimer = 0;
  private talkDlgTyping = false;
  private talkSpeakerName = '';
  private talkClosing = false;
  private talkPirateImg?: Phaser.GameObjects.Image;
  private talkCrabImg?: Phaser.GameObjects.Image;
  private talkActiveSpeaker: 'pirate' | 'crab' = 'crab';

  // ── Sailing transition ──────────────────────────────────────────────────
  private sailTransitioning = false;
  /** Prevent instant re-transition when spawning inside a zone */
  private transitionCooldown = true;

  // ── Ship selection ──────────────────────────────────────────────────────
  private shipOverlay!: Phaser.GameObjects.Container;
  private shipOpen = false;
  private shipCursor = 0;
  private shipPage   = 0;
  private pKey!: Phaser.Input.Keyboard.Key;
  private escKey!: Phaser.Input.Keyboard.Key;

  // ── Save system ────────────────────────────────────────────────────────
  private playtime       = 0;
  private f5Key!:        Phaser.Input.Keyboard.Key;
  private autoSaveTimer?: Phaser.Time.TimerEvent;
  private pendingSave?:  SaveData;

  // ── Palm tree colliders ──────────────────────────────────────────────────
  private palmColliders!: Phaser.Physics.Arcade.StaticGroup;

  // ── Mobile input ──────────────────────────────────────────────────────
  private mobileInput?: MobileInput;
  private mobileBackBtn?: Phaser.GameObjects.Container;
  private shipButton?: Phaser.GameObjects.Container;

  // Extra key refs used by the starter picker
  private oneKey!:   Phaser.Input.Keyboard.Key;
  private twoKey!:   Phaser.Input.Keyboard.Key;
  private threeKey!: Phaser.Input.Keyboard.Key;

  constructor() {
    super({ key: 'Beach' });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // CREATE
  // ═══════════════════════════════════════════════════════════════════════════
  private spawnFrom?: string;

  preload() {
    queueBeach(this, 1, this.registry.get('party'));
  }

  create(data?: { from?: string }) {
    // Only a live Home lesson or an explicit Home checkpoint can be active.
    // Real battles and travel must restore normal roaming enemies.
    if (data?.from && data.from!=='continue') this.registry.remove('lesson');
    this.guidedPick = false;
    this.practiceRetry = false;
    this.haul = undefined;
    this.line = undefined;
    this.blockActionUntil = 0;
    this.spacePrev = false;
    this.ready             = false;
    this.battlePending     = false;
    this.starterPicked     = this.registry.get('starterPicked') ?? false;
    this.starterPickerOpen = false;
    this.sailTransitioning = false;
    this.isFishing         = false;
    this.dlgOpen           = false;
    this.isPickingUp       = false;
    this.invOpen           = false;
    this.teamOpen          = false;
    this.shipOpen          = false;
    this.talkOpen          = false;
    this.enemies           = [];
    this.groundItems       = [];
    this.waveRects         = [];
    this.spawnFrom = data?.from;
    this.transitionCooldown = true;
    this.talkMenuItems = [];
    this.playtime = this.registry.get('playtime') ?? 0;

    // ── TMX map data (from BootScene registry) ──────────────────────────
    this.tmx = beachMap(this, 1);
    this.walkBounds = computeBoundingRect(this.tmx.walkable);

    // ── Background image (sky + sand + ocean) ─────────────────────────────
    this.add.image(W / 2, H / 2, 'bg-beach').setDisplaySize(W, H).setDepth(0);

    // ── Debug overlay (TMX zones visible with ?debug=1) ──────────────────
    drawTMXDebug(this, this.tmx);
    // (horizon line mask removed — new dreamy bg has smooth gradient)

    // ── Animated water layers (spritesheet-matched style) ──────────────────
    this.createWaves();

    // ── Beach scenery (palms, rocks, shells) ───────────────────────────────
    this.drawBeachScenery();

    // ── Colliders (from TMX object layer) ─────────────────────────────────
    this.palmColliders = this.physics.add.staticGroup();
    for (const c of this.tmx.colliders) {
      const cx = c.x + c.width / 2;
      const cy = c.y + c.height / 2;
      const box = this.add.rectangle(cx, cy, c.width, c.height, 0x000000, 0) as unknown as Phaser.Physics.Arcade.Image;
      this.physics.add.existing(box, true);
      this.palmColliders.add(box);
    }

    // ── Player ────────────────────────────────────────────────────────────
    let spawnX = W / 2;
    if (this.spawnFrom === 'right') spawnX = 1190;
    else if (this.spawnFrom === 'sailing' || this.spawnFrom === 'left') spawnX = 62; // far enough right to clear to-beach3 zone
    else if (this.spawnFrom === 'whiteout') spawnX = W / 2; // center of beach after blacking out
    this.player = this.physics.add.sprite(spawnX, 460, 'pirate-idle-south-0');
    this.player.setDisplaySize(64, 64);
    this.player.setDepth(5);

    this.physics.add.collider(this.player, this.palmColliders);

    // ── Shadow (at character feet: sprite center + 16px) ──────────────────
    this.shadow = this.add.ellipse(this.player.x, this.player.y + 16, 28, 7, 0x000000, 0.20);
    this.shadow.setDepth(4);

    // ── Items ─────────────────────────────────────────────────────────────
    this.spawnGroundItems();

    // ── Starter chest (crabs are NOT spawned until starter is picked) ──────
    this.createStarterChest();
    // If starter already picked (whiteout return, scene restart), hide chest immediately
    if (this.starterPicked) {
      this.chestContainer.setVisible(false);
      if (this.chestGlow) { this.chestGlow.destroy(); this.chestGlow = undefined; }
      if (this.sailHint) this.sailHint.setVisible(true);

      if (!this.lesson) this.spawnEnemies();
    }


    // ── Captain NPC ──────────────────────────────────────────────────────
    this.createCaptainNPC();

    // ── Old Fisherman NPC — disabled on Beach 1, moving to Beach 2 ──────
    // this.createFishermanNPC();

    // ── Dialogue box ──────────────────────────────────────────────────────
    this.createDialogueBox();

    // ── Talk overlay (portrait dialogue with crab NPC) ───────────────────
    this.createTalkOverlay();

    // ── Inventory panel ───────────────────────────────────────────────────
    this.createInventoryPanel();

    // ── Team panel ──────────────────────────────────────────────────────
    this.createTeamPanel();

    // ── Fishing overlay ───────────────────────────────────────────────────
    this.createFishingOverlay();

    // ── Starter picker overlay (hidden until chest is opened) ─────────────
    this.createStarterPickerUI();

    // ── Ship selection overlay ───────────────────────────────────────────
    this.createShipSelectionUI();

    // ── HUD buttons (top-right) ──────────────────────────────────────────
    new HUDManager(this, {
      onInventory: () => this.toggleInventory(),
      onTeam: () => this.toggleTeamPanel(),
      showLessonTools: () => !this.isFishing && !this.starterPickerOpen && !this.shipOpen,
    });

    // ── Input ─────────────────────────────────────────────────────────────
    this.cursors = this.input.keyboard!.createCursorKeys();
    this.wasd = {
      W: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.W),
      A: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.A),
      S: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.S),
      D: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.D),
    };
    this.spaceKey  = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
    this.iKey      = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.I);
    this.tKey      = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.T);
    this.oneKey    = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.ONE);
    this.twoKey    = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.TWO);
    this.threeKey  = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.THREE);
    this.pKey      = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.P);
    this.escKey    = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.ESC);
    this.f5Key     = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.F5);

    // ── Check for pending save data (passed from MainMenu CONTINUE) ─────
    this.pendingSave = this.registry.get('_pendingSave') as SaveData | undefined;
    if (this.pendingSave) {
      this.registry.remove('_pendingSave');
    }

    // ── Starter party ─────────────────────────────────────────────────────
    this.initParty();

    // ── Restore from save ──────────────────────────────────────────────────
    if (this.pendingSave) {
      this.restoreFromSave(this.pendingSave);
      this.pendingSave = undefined;
    }

    // ── Auto-save timer (every 60s) ─────────────────────────────────────
    this.autoSaveTimer = startAutoSave(
      this,
      () => ({ x: this.player.x, y: this.player.y }),
      () => this.starterPicked,
      () => this.playtime,
    );

    // ── Camera ────────────────────────────────────────────────────────────
    this.cameras.main.setBounds(0, 0, W, H);
    // Fade from white to match MainMenuScene's white fade-out (prevents white screen flash)
    this.cameras.main.fadeIn(400, 255, 255, 255);

    // ── Resume handler (fade back in after returning from BattleScene) ───
    this.events.on('resume', this.onResume, this);

    // ── Mobile input (joystick + action button) ─────────────────────────
    if (MobileInput.IS_MOBILE) {
      this.mobileInput = new MobileInput(this);
      this.mobileInput.showContextButtons('overworld');
    }
    this.buildShipButton();

    // ── Cleanup on shutdown ─────────────────────────────────────────────
    this.events.once('shutdown', () => {
      this.events.off('resume', this.onResume, this);
      this.ready = false;
      this.tweens.killAll();
      this.time.removeAllEvents();
      this.mobileInput?.destroy();
      this.mobileInput = undefined;
    });

    if (queueShips(this)) {
      const shipLoaded = (key: string) => {
        if (key.startsWith('ship-') && this.shipOpen) this.refreshShipCards();
      };
      this.load.on('filecomplete', shipLoaded);
      this.events.once('shutdown', () => this.load.off('filecomplete', shipLoaded));
    }
    warmAudio(this);
    bindCoast(this, this.player, this.tmx, { x:spawnX, y:460 });
    this.shadow?.setPosition(this.player.x, this.player.y + 16);
    watchPosition(this, this.player, () => this.playtime);
    const exploring = () => this.ready && !this.isFishing && !this.battlePending &&
      !this.invOpen && !this.teamOpen && !this.dlgOpen && !this.starterPickerOpen && !this.talkOpen && !this.shipOpen && !this.sailTransitioning && !this.isPickingUp;
    mountPrompt(this, this.player, () => exploring() ? this.shoreAction() : undefined,
      () => [this.chestContainer,...this.groundItems.map(i=>i.container)]);
    if (this.lesson) mountLesson(this, this.player, exploring, () => this.leaveLesson());
    mountLog(this, HOME, exploring,
      () => {
        this.player.setVelocity(0,0);
        this.mobileInput?.setEnabled(false);
        this.events.once('resume',()=>this.mobileInput?.setEnabled(true));
      });
    this.ready = true;

    // Show whiteout recovery dialogue
    if (this.spawnFrom === 'whiteout') {
      this.time.delayedCall(600, () => {
        this.openDialogue([
          'You washed up on the beach...',
          'Your fish crew rested and recovered some strength.',
          'Be more careful out there, Captain!',
        ]);
      });
    }
  }

  // ── Lifecycle: resume from Battle ───────────────────────────────────────
  private onResume(_sys:Phaser.Scenes.Systems, result?:{practice?:'won'|'skip'|'retry'}) {
    if (result?.practice) {
      this.practiceRetry = result.practice==='retry';
      if (result.practice==='won') {
        this.registry.set('lesson','fish');
        this.notice('Nice block! Walk down to the ripples.');
      } else if (this.practiceRetry) this.notice('Still got all my legs! Spar again?');
      if (result.practice==='skip') this.leaveLesson();
      this.mobileInput?.setEnabled(true);
      this.spacePrev=this.spaceKey.isDown;
      this.blockActionUntil=this.time.now+240;
    }
    if (this.battlePending) saveFromScene(this, this.player, this.starterPicked, this.playtime);
    this.battlePending = false;
    this.isFishing     = false;
    this.dlgOpen       = false;
    this.isPickingUp   = false;
    this.cameras.main.fadeIn(400, 0, 0, 0);
    this.mobileInput?.showContextButtons('overworld');
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // WAVE SETUP
  // ═══════════════════════════════════════════════════════════════════════════
  private createWaves() {
    const waterH = H - WATER_TOP; // total water height

    // ── Wet sand shadow (dark strip where water laps onto sand) ──────────
    const wetSand = this.add.rectangle(W / 2, WATER_TOP - 3, W, 8, 0xc4a882, 0.35);
    wetSand.setDepth(0.8);
    this.tweens.add({
      targets: wetSand,
      alpha: { from: 0.35, to: 0.15 },
      scaleY: { from: 1, to: 0.6 },
      duration: 2400,
      yoyo: true, repeat: -1, ease: 'Sine.easeInOut',
    });

    // ── Wide gradient bands (spritesheet style: layered teal → deep blue) ─
    // Colors sampled from the reference spritesheet
    const bands: { color: number; alpha: number; yOff: number; h: number; delay: number }[] = [
      { color: 0x6dd4d8, alpha: 0.30, yOff: 0,   h: 18, delay: 0    },  // light cyan shore
      { color: 0x45bcc4, alpha: 0.35, yOff: 16,  h: 22, delay: 150  },  // mid teal
      { color: 0x2dafb8, alpha: 0.40, yOff: 36,  h: 26, delay: 300  },  // teal
      { color: 0x1f8a96, alpha: 0.45, yOff: 60,  h: 30, delay: 200  },  // dark teal
      { color: 0x1a6e80, alpha: 0.40, yOff: 88,  h: 32, delay: 400  },  // deep blue-teal
      { color: 0x155a6a, alpha: 0.35, yOff: 118, h: waterH - 118, delay: 100 }, // deepest
    ];

    bands.forEach((b, i) => {
      const y = WATER_TOP + b.yOff + b.h / 2;
      const rect = this.add.rectangle(W / 2, y, W + 40, b.h, b.color, b.alpha);
      rect.setDepth(1);
      this.waveRects.push({ rect, speed: (i % 2 === 0 ? 1 : -1) * (12 + i * 3) });

      // Gentle lateral drift + subtle vertical bob + alpha pulse
      this.tweens.add({
        targets: rect,
        x: { from: W / 2 - 10 - i * 2, to: W / 2 + 10 + i * 2 },
        y: { from: y - 2, to: y + 2 },
        alpha: { from: b.alpha * 0.65, to: b.alpha },
        duration: 2200 + i * 400,
        yoyo: true, repeat: -1, ease: 'Sine.easeInOut', delay: b.delay,
      });
    });

    // ── Foam edge (organic white line at waterline) ─────────────────────
    const foam = this.add.graphics().setDepth(2);
    const drawFoam = (offsetY: number, alpha: number) => {
      foam.clear();
      foam.fillStyle(0xffffff, alpha);
      foam.beginPath();
      foam.moveTo(0, WATER_TOP + offsetY + 4);
      // Jagged organic foam line across the screen
      for (let x = 0; x <= W; x += 16) {
        const jag = Math.sin(x * 0.04 + offsetY * 0.5) * 3
                  + Math.sin(x * 0.09) * 2
                  + Math.cos(x * 0.015 + offsetY * 0.3) * 2;
        foam.lineTo(x, WATER_TOP + offsetY + jag);
      }
      foam.lineTo(W, WATER_TOP + offsetY + 8);
      foam.lineTo(0, WATER_TOP + offsetY + 8);
      foam.closePath();
      foam.fillPath();

      // Thin secondary foam line
      foam.fillStyle(0xffffff, alpha * 0.4);
      foam.beginPath();
      foam.moveTo(0, WATER_TOP + offsetY + 12);
      for (let x = 0; x <= W; x += 20) {
        const jag = Math.sin(x * 0.06 + offsetY * 0.7 + 1.5) * 2
                  + Math.cos(x * 0.03) * 1.5;
        foam.lineTo(x, WATER_TOP + offsetY + 10 + jag);
      }
      foam.lineTo(W, WATER_TOP + offsetY + 16);
      foam.lineTo(0, WATER_TOP + offsetY + 16);
      foam.closePath();
      foam.fillPath();
    };

    // Animate foam with a slow sine offset
    let foamTime = 0;
    this.time.addEvent({
      delay: 80,
      loop: true,
      callback: () => {
        foamTime += 0.08;
        const yOff = Math.sin(foamTime * 0.4) * 3;
        const a = 0.5 + Math.sin(foamTime * 0.25) * 0.15;
        drawFoam(yOff, a);
      },
    });

    // ── Gentle shore foam animation (soft white lines lapping at the shore) ──
    for (let i = 0; i < 4; i++) {
      const foamY = WATER_TOP - 5 + i * 8;
      const foamLine = this.add.rectangle(
        W / 2 + (i % 2 ? 30 : -30), foamY,
        W * 0.7 - i * 80, 2,
        0xffffff, 0.3 - i * 0.05
      );
      foamLine.setDepth(1);
      this.tweens.add({
        targets: foamLine,
        x: foamLine.x + (i % 2 ? -40 : 40),
        alpha: foamLine.alpha * 0.5,
        duration: 3000 + i * 500,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
        delay: i * 400,
      });
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // BEACH SCENERY
  // ═══════════════════════════════════════════════════════════════════════════
  private drawBeachScenery() {
    // Palms (with gentle sway animation)
    const palms = [
      this.add.image(100,  310, 'palm-tree').setDisplaySize(128, 190).setDepth(2).setAngle(-10),
      this.add.image(1175, 300, 'palm-tree').setDisplaySize(128, 190).setDepth(2).setAngle(12),
      this.add.image(1085, 320, 'palm-tree').setDisplaySize(111, 165).setDepth(2).setAngle(-6),
    ];
    palms.forEach((palm, i) => {
      const base = palm.angle;
      this.tweens.add({
        targets: palm,
        angle: base + 3,
        duration: 2200 + i * 400,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
        delay: i * 300,
      });
    });

    // Rock clusters (large, medium, small scattered)
    this.drawRock(215, 480, 'env-rocks');
    this.drawRock(962, 475, 'env-rocks');
    this.drawRock(585, 490, 'env-rocks-med');
    this.drawRock(430, 500, 'env-rocks-sm', 15);
    this.drawRock(1080, 500, 'env-rocks-sm', -20);
    this.drawRock(780, 505, 'env-rocks-med', 30);

    this.add.text(1203, 438, 'PIER →', {
      fontFamily: 'PokemonDP, monospace', fontSize: '26px',
      color: '#ffe066', stroke: '#2c1011', strokeThickness: 3,
    }).setOrigin(0.5).setDepth(6);
    this.sailHint = this.add.text(71, 420, '\u2190 COVE', {
      fontFamily: 'PokemonDP, monospace', fontSize: '24px',
      color: '#ffe066', stroke: '#2c1011', strokeThickness: 3,
    }).setOrigin(0.5).setDepth(6);

    // Keep the starter's brighter casting rings unobstructed.
    shoalRings(this, 810, WATER_TOP + 24);

    // Sand details (shells, pebbles, starfish, seaweed)
    this.drawSandDetails();

    // ── Decorative sprite props ─────────────────────────────────────────
    // Shells scattered across the sand (dense scatter for beach feel)
    if (this.textures.exists('env-shell-1')) {
      // Left beach area
      this.add.image(120, 400, 'env-shell-1').setDisplaySize(16, 16).setDepth(2).setAngle(40);
      this.add.image(160, 420, 'env-shell-2').setDisplaySize(16, 16).setDepth(2).setAngle(-20);
      this.add.image(205, 445, 'env-shell-3').setDisplaySize(13, 18).setDepth(2).setAngle(12);
      this.add.image(240, 460, 'env-shell-3').setDisplaySize(16, 22).setDepth(2).setAngle(-5);
      this.add.image(310, 430, 'env-shell-1').setDisplaySize(20, 20).setDepth(2);
      this.add.image(370, 470, 'env-shell-2').setDisplaySize(15, 15).setDepth(2).setAngle(22);
      // Center-left
      this.add.image(420, 410, 'env-shell-3').setDisplaySize(13, 18).setDepth(2).setAngle(30);
      this.add.image(465, 480, 'env-shell-1').setDisplaySize(12, 12).setDepth(2).setAngle(-15);
      this.add.image(500, 450, 'env-shell-3').setDisplaySize(16, 22).setDepth(2).setAngle(-10);
      this.add.image(545, 435, 'env-shell-2').setDisplaySize(14, 14).setDepth(2).setAngle(50);
      // Center-right
      this.add.image(650, 465, 'env-shell-1').setDisplaySize(16, 16).setDepth(2).setAngle(-35);
      this.add.image(730, 415, 'env-shell-3').setDisplaySize(12, 17).setDepth(2).setAngle(18);
      this.add.image(780, 440, 'env-shell-2').setDisplaySize(18, 18).setDepth(2).setAngle(15);
      // Right beach area
      this.add.image(830, 475, 'env-shell-1').setDisplaySize(14, 14).setDepth(2).setAngle(-28);
      this.add.image(860, 405, 'env-shell-1').setDisplaySize(14, 14).setDepth(2).setAngle(45);
      this.add.image(910, 455, 'env-shell-1').setDisplaySize(18, 18).setDepth(2).setAngle(25);
      this.add.image(955, 490, 'env-shell-2').setDisplaySize(12, 12).setDepth(2).setAngle(-38);
      this.add.image(1000, 470, 'env-shell-3').setDisplaySize(14, 20).setDepth(2).setAngle(-18);
      this.add.image(1050, 425, 'env-shell-2').setDisplaySize(20, 20).setDepth(2).setAngle(10);
      this.add.image(1100, 485, 'env-shell-1').setDisplaySize(15, 15).setDepth(2).setAngle(33);
      // (shell at 1160,450 removed — replaced by gap-hint shells in barricade section)
      // Near water edge (smaller, partially buried look)
      this.add.image(180, 500, 'env-shell-2').setDisplaySize(10, 10).setDepth(2).setAngle(60).setAlpha(0.7);
      this.add.image(350, 495, 'env-shell-1').setDisplaySize(11, 11).setDepth(2).setAngle(-42).setAlpha(0.7);
      this.add.image(580, 505, 'env-shell-3').setDisplaySize(11, 15).setDepth(2).setAngle(25).setAlpha(0.65);
      this.add.image(750, 498, 'env-shell-2').setDisplaySize(10, 10).setDepth(2).setAngle(-55).setAlpha(0.7);
      this.add.image(940, 510, 'env-shell-1').setDisplaySize(11, 11).setDepth(2).setAngle(35).setAlpha(0.65);
    }
    // ── Right-side barricade (single crate-stack asset, open passage below to Beach2) ──
    if (this.textures.exists('env-crate-stack')) {
      this.add.image(1170, 375, 'env-crate-stack').setDisplaySize(100, 95).setDepth(4 + 375 * 0.001);
    } else if (this.textures.exists('env-crate')) {
      // Fallback to individual crates if stack asset missing
      this.add.image(1150, 390, 'env-crate').setDisplaySize(48, 45).setDepth(4 + 390 * 0.001);
      this.add.image(1192, 390, 'env-crate').setDisplaySize(48, 45).setDepth(4 + 390 * 0.001);
      this.add.image(1170, 352, 'env-crate').setDisplaySize(42, 39).setDepth(4 + 352 * 0.001);
    }

    // ── Left-side anchor (decorative, in front of left palm) ──
    if (this.textures.exists('env-anchor')) {
      this.add.image(155, 470, 'env-anchor').setDisplaySize(32, 38).setDepth(4 + 470 * 0.001).setAngle(-12);
    }
  }

  private drawRock(cx: number, cy: number, key: string, angle = 0) {
    if (this.textures.exists(key)) {
      this.add.image(cx, cy, key).setDepth(2).setAngle(angle);
    }
  }

  private drawSandDetails() {
    // Driftwood logs (real sprites)
    if (this.textures.exists('env-driftwood')) {
      [{x: 130, y: 445, a: -18}, {x: 1095, y: 455, a: 12}].forEach(({x, y, a}) => {
        this.add.image(x, y, 'env-driftwood').setAngle(a).setDepth(2);
      });
    }
  }


  // ═══════════════════════════════════════════════════════════════════════════
  // CAPTAIN NPC
  // ═══════════════════════════════════════════════════════════════════════════
  private createCaptainNPC() {
    const cx = this.lesson ? 520 : this.captainX;
    const cy = this.lesson ? 450 : this.captainY;

    this.captainContainer = this.add.container(cx, cy).setDepth(4);

    // Shadow — at feet (y=26 for 64×64 displayed crab sprite)
    const shadow = this.add.ellipse(0, 26, 28, 7, 0x000000, 0.20);

    // Crab sprite (displayed at 64×64 to match player scale)
    this.captainSprite = this.add.image(0, 0, 'normal-crab-idle-south-0');
    this.captainSprite.setDisplaySize(64, 64);

    this.captainContainer.add([shadow, this.captainSprite]);

    // Label above head
    const label = this.add.text(cx, cy - 42, 'Completely Normal Crab', {
      fontFamily: 'PokemonDP, monospace',
      fontSize: '18px',
      color: '#f0e8d8',
      stroke: '#2c1011',
      strokeThickness: 3,
    }).setOrigin(0.5).setDepth(5);

    // Store label for pacing updates
    shoreName(label);
    this.captainContainer.setData('label', label);
  }

  /** Tick the NPC pacing + animation in update loop */
  private tickCaptainNPC(delta: number) {
    if (!this.lesson) this.captainPaceTimer += delta;
    this.captainAnimTimer += delta;

    // Pace cycle: idle 2s → walk right 2s → idle 2s → walk left 2s
    const cycle = this.lesson ? 0 : this.captainPaceTimer % 8000;
    if (cycle < 2000)      this.captainPaceDir = 'idle';
    else if (cycle < 4000) this.captainPaceDir = 'right';
    else if (cycle < 6000) this.captainPaceDir = 'idle';
    else                   this.captainPaceDir = 'left';

    // Animate
    if (this.captainAnimTimer >= 160) {
      this.captainAnimTimer = 0;
      this.captainAnimFrame = (this.captainAnimFrame + 1) % 4;
    }

    // Set texture + move
    if (this.captainPaceDir === 'idle') {
      const key = `normal-crab-idle-south-${this.captainAnimFrame}`;
      if (this.textures.exists(key)) this.captainSprite.setTexture(key);
      this.captainSprite.setFlipX(false);
      this.captainSprite.setDisplaySize(64, 64);
    } else if (this.captainPaceDir === 'right') {
      // Mirror the west walk for walking right
      const key = `normal-crab-walk-west-${this.captainAnimFrame}`;
      if (this.textures.exists(key)) this.captainSprite.setTexture(key);
      this.captainSprite.setFlipX(true);
      this.captainSprite.setDisplaySize(64, 64);
      this.captainContainer.x += 0.4;
    } else {
      const key = `normal-crab-walk-west-${this.captainAnimFrame}`;
      if (this.textures.exists(key)) this.captainSprite.setTexture(key);
      this.captainSprite.setFlipX(false);
      this.captainSprite.setDisplaySize(64, 64);
      this.captainContainer.x -= 0.4;
    }

    // Keep label above
    const label = this.captainContainer.getData('label') as Phaser.GameObjects.Text;
    if (label) label.setPosition(this.captainContainer.x, this.captainContainer.y - 38);
  }

  private leaveLesson() {
    if (!this.lesson) return;
    this.registry.remove('lesson');
    if (this.starterPicked && this.enemies.length===0) this.spawnEnemies();
    saveFromScene(this,this.player,this.starterPicked,this.playtime);
  }

  private talkToCaptain() {
    if (!this.starterPicked) {
      this.showStarterPicker(this.lesson==='meet');
      return;
    }
    if (this.lesson==='practice') return this.practiceFight();
    // Advice now lives behind an explicit visit. No compulsory lesson on Continue.
    this.openTalkOverlay('Completely Normal Crab',['Psst. Need a claw?']);
  }

  private practiceFight() {
    if (this.battlePending || this.lesson!=='practice') return;
    this.battlePending=true;
    this.player.setVelocity(0,0);
    this.mobileInput?.setEnabled(false);
    const crab=sparringCrab();
    this.scene.launch('Battle',{
      enemyName:crab.nickname, enemyParty:[crab], returnScene:'Beach',
      enemySpriteKey:'crab-basic', sparring:true, practiceRetry:this.practiceRetry,
    });
    this.scene.bringToTop('Battle');
    this.scene.pause();
  }

  private notice(message:string) {
    const note=this.add.text(640,265,message,{
      fontFamily:'PokemonDP',fontSize:'31px',color:'#fff3d9',backgroundColor:'#102337',
      padding:{x:16,y:8},
    }).setOrigin(.5).setDepth(17).setName('shore-notice');
    this.tweens.add({targets:note,y:245,alpha:0,delay:2100,duration:380,onComplete:()=>note.destroy()});
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // OLD FISHERMAN NPC
  // ═══════════════════════════════════════════════════════════════════════════
  private createFishermanNPC() {
    const cx = this.fishermanX;
    const cy = this.fishermanY;

    this.fishermanContainer = this.add.container(cx, cy).setDepth(4);

    // Shadow at feet
    const shadow = this.add.ellipse(0, 26, 28, 7, 0x000000, 0.20);

    // Fisherman sprite — origin at bottom-center so feet stay anchored across animations
    this.fishermanSprite = this.add.image(0, 26, 'fisherman-idle-south-0');
    this.fishermanSprite.setOrigin(0.5, 1);
    this.fishermanSprite.setDisplaySize(64, 64);

    this.fishermanContainer.add([shadow, this.fishermanSprite]);

    // Label above head
    const label = this.add.text(cx, cy - 42, 'Old Uncle Barnaby', {
      fontFamily: 'PokemonDP, monospace',
      fontSize: '18px',
      color: '#f0e8d8',
      stroke: '#2c1011',
      strokeThickness: 3,
    }).setOrigin(0.5).setDepth(5);

    this.fishermanContainer.setData('label', label);
  }

  /** Tick the fisherman's drunk stumble patrol cycle.
   *  Cycle: idle 2s → stumble east 2s → stumble west 1s → stumble east 2s → fling (hands up) 1.5s → repeat
   */
  private tickFishermanNPC(delta: number) {
    if (!this.fishermanContainer || !this.fishermanSprite) return;
    this.fishermanPaceTimer += delta;
    this.fishermanAnimTimer += delta;

    // Total cycle: 8500ms
    const cycle = this.fishermanPaceTimer % 8500;
    if (cycle < 2000)       this.fishermanPhase = 'idle';
    else if (cycle < 4000)  this.fishermanPhase = 'stumbleE1';
    else if (cycle < 5000)  this.fishermanPhase = 'stumbleW';
    else if (cycle < 7000)  this.fishermanPhase = 'stumbleE2';
    else                    this.fishermanPhase = 'fling';

    // Animate frames (~100ms per frame for stumble, 160ms for idle)
    const frameDur = this.fishermanPhase === 'idle' ? 160 : 100;
    if (this.fishermanAnimTimer >= frameDur) {
      this.fishermanAnimTimer = 0;
      this.fishermanAnimFrame++;
    }

    // Origin is (0.5, 1) — feet anchored. All animations use same displaySize.
    let key: string;
    switch (this.fishermanPhase) {
      case 'idle':
        this.fishermanAnimFrame = this.fishermanAnimFrame % 4;
        key = `fisherman-idle-south-${this.fishermanAnimFrame}`;
        if (this.textures.exists(key)) this.fishermanSprite.setTexture(key);
        this.fishermanSprite.setFlipX(false);
        break;
      case 'stumbleE1':
      case 'stumbleE2':
        this.fishermanAnimFrame = this.fishermanAnimFrame % 16;
        key = `fisherman-stumble-east-${this.fishermanAnimFrame}`;
        if (this.textures.exists(key)) this.fishermanSprite.setTexture(key);
        this.fishermanSprite.setFlipX(false);
        this.fishermanContainer.x += 0.35;
        break;
      case 'stumbleW':
        this.fishermanAnimFrame = this.fishermanAnimFrame % 16;
        key = `fisherman-stumble-west-${this.fishermanAnimFrame}`;
        if (this.textures.exists(key)) this.fishermanSprite.setTexture(key);
        this.fishermanSprite.setFlipX(false);
        this.fishermanContainer.x -= 0.35;
        break;
      case 'fling':
        this.fishermanAnimFrame = this.fishermanAnimFrame % 4;
        key = `fisherman-stumble-east-${12 + this.fishermanAnimFrame}`;
        if (this.textures.exists(key)) this.fishermanSprite.setTexture(key);
        this.fishermanSprite.setFlipX(false);
        break;
    }

    // Keep label above NPC
    const label = this.fishermanContainer.getData('label') as Phaser.GameObjects.Text;
    if (label) label.setPosition(this.fishermanContainer.x, this.fishermanContainer.y - 38);
  }

  private talkToFisherman() {
    const greeting = !this.fishermanTalked
      ? [
          "*hic* ...oh! You again!",
          "Don't look at me like that, I'm your uncle! ...twice removed.",
          "Listen... the fish 'round here? They RESPECT a good cast.",
          "Slow and steady, feel the rod... then BAM! Reel 'em in!",
        ]
      : ["*sways* ...back for more wisdom, eh? *hic*"];

    this.fishermanTalked = true;
    this.openDialogue(greeting);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // STARTER CHEST
  // ═══════════════════════════════════════════════════════════════════════════
  private createStarterChest() {
    const cx = this.chestX;
    const cy = this.chestY;

    this.chestContainer = this.add.container(cx, cy).setDepth(3);

    // Chest sprite (AI-generated) or procedural fallback — smaller to fit beach
    if (this.textures.exists('item-chest')) {
      const chestImg = this.add.image(0, -4, 'item-chest').setDisplaySize(36, 33);
      this.chestContainer.add([chestImg]);
    } else {
      const shadow = this.add.ellipse(1, 14, 24, 6, 0x000000, 0.22);
      const body = this.add.rectangle(0, 3, 22, 18, 0x7a4820);
      body.setStrokeStyle(1, 0x3a2008);
      const lid = this.add.rectangle(0, -6, 22, 8, 0xc8900a);
      lid.setStrokeStyle(1, 0x7a5500);
      const latch = this.add.rectangle(0, 1, 5, 4, 0x3a2008);
      latch.setStrokeStyle(1, 0xc8900a);
      this.chestContainer.add([shadow, body, lid, latch]);
    }

    // Pulsing glow to attract player (stored for cleanup)
    markLoot(this.chestContainer);
    this.chestGlow = this.add.ellipse(cx, cy, 36, 16, 0xffe066, 0.3).setDepth(2);
    this.tweens.add({
      targets: this.chestGlow,
      alpha:  { from: 0.10, to: 0.55 },
      scaleX: { from: 0.8, to: 1.3 },
      duration: 900,
      yoyo:  true,
      repeat: -1,
      ease:  'Sine.easeInOut',
    });

  }

  // ═══════════════════════════════════════════════════════════════════════════
  // STARTER PICKER UI
  // ═══════════════════════════════════════════════════════════════════════════
  private createStarterPickerUI() {
    this.starterOverlay = this.add.container(W / 2, H / 2).setDepth(30);

    // Absorb stray taps without committing a starter.
    const bg = this.add.rectangle(0, 0, W, H, 0x000000, 0.82).setInteractive();

    // Title
    const title = this.add.text(0, -280, 'CHOOSE YOUR STARTER', {
      fontFamily: 'PixelPirate, monospace',
      fontSize:   '36px',
      color:      '#ffe066',
      stroke: '#000000',
      strokeThickness: 4,
    }).setOrigin(0.5);

    // Hint
    const pickerHintStr = MobileInput.IS_MOBILE
      ? 'TAP a card to choose'
      : 'Press 1  2  3  to choose';
    const hint = this.add.text(0, -226, pickerHintStr, {
      fontFamily: 'PokemonDP, monospace',
      fontSize: '33px',
      color:      '#f0e8d8',
      stroke: '#000000',
      strokeThickness: 2,
    }).setOrigin(0.5);

    // Build 3 option cards
    const starters = [
      { num: 1, name: 'Emberkoi',    type: 'FIRE',   color: 0xe05020, hp: 55, textureKey: 'fish-1-04', fallbackColor: 0xe05020 },
      { num: 2, name: 'Tidecrawler', type: 'WATER',  color: 0x2060c0, hp: 62, textureKey: 'fish-1-05', fallbackColor: 0x2060c0 },
      { num: 3, name: 'Mosscale',    type: 'NATURE', color: 0x208020, hp: 58, textureKey: 'fish-1-08', fallbackColor: 0x208020 },
    ];

    const cardObjs: Phaser.GameObjects.Container[] = [];

    starters.forEach((s, i) => {
      const offX = (i - 1) * 360;
      const card = this.add.container(offX, 20);

      // Card background
      const cardBg = this.add.rectangle(0, 0, 300, 360, 0x3d1a10);
      cardBg.setStrokeStyle(3, s.color);

      // Number label top-left
      const numTxt = this.add.text(-138, -162, `[${s.num}]`, {
        fontFamily: 'PokemonDP, monospace',
        fontSize: '24px',
        color:      '#ffe066',
      }).setOrigin(0, 0);

      // Fish image or fallback circle — with idle bob animation
      let fishVisual: Phaser.GameObjects.GameObject;
      if (this.textures.exists(s.textureKey)) {
        const fishImg = this.add.image(0, -60, s.textureKey);
        const ftw = fishImg.width, fth = fishImg.height;
        const fScale = Math.min(180 / ftw, 180 / fth);
        fishImg.setDisplaySize(ftw * fScale, fth * fScale);
        fishVisual = fishImg;
        // Idle bob
        this.tweens.add({
          targets: fishImg,
          y: fishImg.y - 8,
          duration: 1200 + i * 300,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut',
        });
        // Subtle breathing scale
        this.tweens.add({
          targets: fishImg,
          scaleX: fishImg.scaleX * 1.04,
          scaleY: fishImg.scaleY * 0.96,
          duration: 1600 + i * 200,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut',
          delay: 300,
        });
      } else {
        fishVisual = this.add.circle(0, -60, 70, s.fallbackColor);
        (fishVisual as Phaser.GameObjects.Arc).setStrokeStyle(2, 0xffffff);
      }

      // Fish name
      const nameTxt = this.add.text(0, 70, s.name.toUpperCase(), {
        fontFamily: 'PixelPirate, monospace',
        fontSize:   '20px',
        color:      '#f0e8d8',
      }).setOrigin(0.5);

      // Type badge
      const badgeBg = this.add.rectangle(0, 120, 140, 28, s.color);
      const badgeTxt = this.add.text(0, 120, s.type, {
        fontFamily: 'PokemonDP, monospace',
        fontSize: '24px',
        color:      '#ffffff',
      }).setOrigin(0.5);

      // Name the move a beginner will actually use.
      const statsTxt = this.add.text(0, 155, ['Flame Jet','Bubble Burst','Thorn Wrap'][i], {
        fontFamily: 'PokemonDP, monospace',
        fontSize: '24px',
        color:      '#c8b890',
      }).setOrigin(0.5);

      card.add([cardBg, numTxt, fishVisual, nameTxt, badgeBg, badgeTxt, statsTxt]);

      makeInteractive(cardBg, { onClick: () => {
        if (!this.starterPickerOpen) return;
        this.starterSelection = i + 1;
        this.confirmStarterPick();
      } });

      cardObjs.push(card);
    });

    // Selection starts on option 1
    this.starterSelection = 1;

    const quip=this.add.text(0,260,'“Pick a fish. My claws are full.”',{
      fontFamily:'PokemonDP',fontSize:'34px',color:'#ffdc91',
    }).setName('crab-quip').setOrigin(.5);
    this.starterOverlay.add([bg, title, hint, ...cardObjs,quip]);
    this.starterOverlay.setVisible(false);

    // Stash card refs for highlight updates (bg is at index 0 in each card)
    this.starterOverlay.setData('cards', cardObjs);
  }

  private showStarterPicker(guided=false) {
    this.guidedPick=guided;
    this.blockActionUntil=this.time.now+220;
    this.starterOverlay.getByName<Phaser.GameObjects.Text>('crab-quip').setVisible(guided);
    // Discard stale selection keys pressed while walking.
    for (const key of [this.oneKey,this.twoKey,this.threeKey]) Phaser.Input.Keyboard.JustDown(key);
    this.starterPickerOpen = true;
    this.starterSelection  = 1;
    this.starterOverlay.setVisible(true);
    this.player.setVelocity(0, 0);
    // Disable MobileInput so joystick/action button don't steal taps from cards
    this.mobileInput?.setEnabled(false);
    this.updateStarterHighlight();
  }

  private updateStarterHighlight() {
    const cards = this.starterOverlay.getData('cards') as Phaser.GameObjects.Container[];
    if (!cards) return;
    cards.forEach((card, i) => {
      const cardBg = card.getAt(0) as Phaser.GameObjects.Rectangle;
      const selected = i === this.starterSelection - 1;
      cardBg.setStrokeStyle(selected ? 4 : 2, selected ? 0xffe066 : 0x5a3a1a);
      card.setScale(selected ? 1.06 : 0.94);
    });
  }

  private ensureCrew() {
    if (this.starterPicked) return;
    this.starterSelection = 2;
    this.confirmStarterPick(true);
  }

  private confirmStarterPick(automatic = false) {
    if (this.starterPicked || (!automatic && !this.starterPickerOpen)) return;
    const guided=this.guidedPick && !automatic;
    if (guided) this.registry.set('lesson','practice');
    else this.registry.remove('lesson');

    const starterDefs = [
      { name: 'Emberkoi',    speciesId: 1,  moves: ['flame_jet', 'tackle'],    hp: 55, type: 'Fire'   },
      { name: 'Tidecrawler', speciesId: 5,  moves: ['bubble_burst', 'tackle'], hp: 62, type: 'Water'  },
      { name: 'Mosscale',    speciesId: 12, moves: ['thorn_wrap', 'tackle'],   hp: 58, type: 'Nature' },
    ];
    const def = starterDefs[this.starterSelection - 1];

    const starterFish: FishInstance = {
      uid:       `starter_${Date.now()}`,
      speciesId: def.speciesId,
      nickname:  def.name,
      level:     5,
      xp:        0,
      currentHp: def.hp,
      maxHp:     def.hp,
      moves:     def.moves,
      iv:        { hp: 10, attack: 8, defense: 8, speed: 8 },
    };

    this.registry.set('party', [starterFish]);

    // Give the player a fishing rod (permanent tool)
    this.registry.set('hasRod', true);

    // Close the overlay
    this.starterPickerOpen = false;
    this.starterPicked     = true;
    this.registry.set('starterPicked', true);
    this.shipButton?.setVisible(true);
    this.starterOverlay.setVisible(false);
    // Re-enable MobileInput
    this.mobileInput?.setEnabled(true);

    // Remove chest + glow + hint
    this.chestContainer.setVisible(false);
    if (this.chestGlow)  { this.chestGlow.destroy();  this.chestGlow = undefined; }

    // Keep wandering enemies out of the two playable exercises.
    if (!guided) this.spawnEnemies();

    // Restore the route hint after the starter choice.
    if (this.sailHint) this.sailHint.setVisible(true);

    saveFromScene(this, this.player, true, this.playtime);

    if (guided) {
      // Never spend a repeated card tap or a held confirm on the optional spar.
      this.blockActionUntil=this.time.now+350;
      this.spacePrev=this.spaceKey.isDown;
      this.notice(def.name+' joined! Want a safe spar?');
    } else if (!automatic) {
      this.blockActionUntil=this.time.now+220;
      this.notice(def.name+' joined! Rod ready.');
    }
  }

  // Ground items
  private spawnGroundItems() {
    const defs = [
      { id: 'wood',   name: 'Driftwood',       x: 340, y: 390 },
      { id: 'rope',   name: 'Old Rope',        x: 680, y: 410 },
      { id: 'bait',   name: 'Bait Bag',        x: 560, y: 380 },
      { id: 'bottle', name: 'Message Bottle',   x: 1168, y: 365 },
    ];
    const hasItemSprites = this.textures.exists('item-wood');
    defs.forEach(def => {
      const container = this.add.container(def.x, def.y).setDepth(3);
      const glow = this.add.ellipse(0, 4, 38, 14, 0xffe066, 0.35);

      if (hasItemSprites && this.textures.exists(`item-${def.id}`)) {
        const scale = def.id === 'bottle' ? 0.64 : 0.09;
        const icon = this.add.image(0, -4, `item-${def.id}`).setScale(scale);
        if (def.id === 'bottle') {
          icon.setAngle(32);
          container.add(this.add.circle(0,-4,18,0xffedbb).setStrokeStyle(2,0x402718));
        }
        container.add([glow, icon]);
      } else {
        const xMark = this.add.text(0, 0, '✕', {
          fontFamily: 'monospace',
          fontSize: '16px',
          color: '#ffe066',
        }).setOrigin(0.5);
        xMark.setShadow(0, 0, '#ffe066', 8, true, true);
        container.add([glow, xMark]);
      }

      this.tweens.add({
        targets: glow,
        alpha:  { from: 0.1, to: 0.6 },
        scaleX: { from: 0.85, to: 1.2 },
        duration: 900,
        yoyo:  true,
        repeat: -1,
        ease:  'Sine.easeInOut',
        delay: Math.random() * 400,
      });

      markLoot(container);
      this.groundItems.push({ id: def.id, name: def.name, x: def.x, y: def.y, container, collected: false });
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // CRABS  (only called after starter is picked)
  // ═══════════════════════════════════════════════════════════════════════════
  private spawnEnemies() {
    // Beach 1: exactly 1 Cannonball Crab + 1 Scallywag Gull
    const spawns = [
      { x: 285, y: 430, minX: 185, maxX: 445, enemy: BEACH_ENEMIES[0] },  // Cannonball Crab
      { x: 750, y: 460, minX: 620, maxX: 900, enemy: BEACH_ENEMIES[1] },  // Scallywag Gull
    ];

    spawns.forEach(pos => {
      const def = pos.enemy;
      const container = this.add.container(pos.x, pos.y).setDepth(4);
      let sprite: Phaser.GameObjects.Sprite | undefined;

      const texKey = `${def.spriteKey}-east`;
      if (this.textures.exists(texKey)) {
        sprite = this.add.sprite(0, 0, texKey);
        sprite.setScale(def.spriteScale);
        container.add([sprite]);
      } else {
        // Procedural fallback — colored ellipse with eyes
        const body = this.add.ellipse(0, 0, 28, 20, def.fallbackColor);
        body.setStrokeStyle(1, 0x000000);
        const eye1 = this.add.circle(-6, -6, 3, 0x111111);
        const eye2 = this.add.circle( 6, -6, 3, 0x111111);
        container.add([body, eye1, eye2]);
      }

      // Name label above enemy — offset based on scaled sprite height
      const labelY = sprite ? -(sprite.height * def.spriteScale * 0.5 + 8) : -22;
      const label = this.add.text(0, labelY, def.name, {
        fontFamily: 'PokemonDP, monospace',
        fontSize: '12px',
        color: '#ffffff',
        stroke: '#000000',
        strokeThickness: 2,
      }).setOrigin(0.5);
      shoreName(label);
      container.add([label]);

      const speed = def.spriteKey === 'jelly' ? 30 + Math.random() * 12
                  : def.spriteKey === 'hermit' ? 40 + Math.random() * 15
                  : 20 + Math.random() * 18;
      this.enemies.push({
        container, sprite,
        x: pos.x, y: pos.y,
        minX: pos.minX, maxX: pos.maxX,
        dir: 1,
        speed,
        defeated: false,
        animFrame: 0,
        animTimer: 0,
        enemyId: def.id,
        enemyName: def.name,
        spriteKey: def.spriteKey,
        level: def.level,
        hp: def.hp,
        moves: [...def.moves],
        aggroRadius: def.aggroRadius,
        ...(def.spriteKey === 'hermit' ? { patrolState: 'angry' as const, patrolClock: 1500 + Math.random() * 1000 } : {}),
      });
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // DIALOGUE BOX
  // ═══════════════════════════════════════════════════════════════════════════
  private createDialogueBox() {
    const cx = W / 2;
    const cy = H - 95;
    const bw = W - 40;
    const bh = 120;

    this.dlgContainer = this.add.container(cx, cy).setDepth(20);

    const bg = this.add.rectangle(0, 0, bw, bh, UI.PARCHMENT);
    bg.setStrokeStyle(4, UI.WOOD_DARK);

    addBorderStrips(this, this.dlgContainer, bw, bh);

    this.dlgText = this.add.text(-bw / 2 + 20, -bh / 2 + 16, '',
      TEXT.body({ fontSize: MobileInput.IS_MOBILE ? '28px' : '22px', wordWrap: { width: bw - 48 - (MobileInput.IS_MOBILE ? MobileInput.ACTION_INSET : 0) }, lineSpacing: 6 }),
    );

    const promptStr = lineHint(true,false);
    const prompt = this.add.text(bw / 2 - 20, bh / 2 - 16, promptStr,
      TEXT.body({ fontSize: '20px', color: '#8b6b4d' }),
    ).setOrigin(1, 1);

    // bg is already in dlgContainer via position, add it + text + prompt
    this.dlgContainer.addAt(bg, 0);
    bindLineHint(prompt,()=>this.dlgOpen ? lineHint(this.dlgTyping,this.dlgQueue.length>0) : undefined);
    this.dlgContainer.add([this.dlgText, prompt]);
    this.dlgContainer.setVisible(false);

    this.tweens.add({
      targets: prompt,
      y: { from: bh / 2 - 16, to: bh / 2 - 10 },
      duration: 500,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // TALK OVERLAY (portrait dialogue with Normal Crab NPC)
  // ═══════════════════════════════════════════════════════════════════════════
  private readonly TALK_MENU_OPTIONS = [
    { label: 'How do I fish?', key: 'fish' },
    { label: 'What should I do next?', key: 'next' },
    { label: 'Tell me about yourself', key: 'about' },
    { label: 'Goodbye', key: 'bye' },
  ];

  private createTalkOverlay() {
    this.talkOverlay = this.add.container(0, 0).setDepth(30).setVisible(false);

    // Dark dim overlay
    const dim = this.add.rectangle(W / 2, H / 2, W, H, 0x000000, 0.6);
    this.talkOverlay.add(dim);

    // Text and choices work instantly. Add the large portraits behind
    // the box as each arrives, including during an open conversation.
    this.talkPirateImg = this.talkCrabImg = undefined;
    for (const key of ['pirate','crab-man']) {
      const texture = `portrait-${key}`;
      const attach = () => {
        const portrait = this.add.image(key === 'pirate' ? 200 : W - 200, H - 10, texture).setOrigin(.5,1);
        this.talkOverlay.addAt(portrait, 1);
        if (key === 'pirate') this.talkPirateImg = portrait;
        else this.talkCrabImg = portrait;
        this.setTalkSpeakerHighlight(this.talkActiveSpeaker);
      };
      if (this.textures.exists(texture)) attach();
      else {
        const event = `filecomplete-image-${texture}`;
        this.load.once(event, attach);
        this.events.once('shutdown', () => this.load.off(event, attach));
        this.load.image(texture, `/sprites/portraits/${key}-talk.png`);
      }
    }
    // The shared optional queue starts at the end of create().

    // ── Dialogue box at bottom — parchment panel (OVER portraits) ────
    const boxW = W - 80;
    const boxH = 170;
    const boxX = W / 2;
    const boxY = H - 105;
    const boxBg = this.add.rectangle(boxX, boxY, boxW, boxH, 0xf0e8d8, 0.92);
    boxBg.setStrokeStyle(4, 0x5a3a1a);

    // Wooden border strips
    const sc = 0x8b6b4d;
    const t1 = this.add.rectangle(boxX, boxY - boxH / 2 + 4, boxW, 8, sc);
    const t2 = this.add.rectangle(boxX, boxY + boxH / 2 - 4, boxW, 8, sc);
    const t3 = this.add.rectangle(boxX - boxW / 2 + 4, boxY, 8, boxH, sc);
    const t4 = this.add.rectangle(boxX + boxW / 2 - 4, boxY, 8, boxH, sc);
    this.talkOverlay.add([boxBg, t1, t2, t3, t4]);

    // Speaker name — use PokemonDP (not PixelPirate, renders badly at small sizes)
    this.talkSpeaker = this.add.text(boxX - boxW / 2 + 24, boxY - boxH / 2 + 12, '', {
      fontFamily: 'PokemonDP, monospace',
      fontSize: '16px',
      color: '#8b6b4d',
      fontStyle: 'bold',
    });
    this.talkOverlay.add(this.talkSpeaker);

    // Dialogue text
    this.talkText = this.add.text(boxX - boxW / 2 + 24, boxY - boxH / 2 + 36, '', {
      fontFamily: 'PokemonDP, monospace',
      fontSize: '20px',
      color: '#2c1011',
      wordWrap: { width: boxW - 56 },
      lineSpacing: 5,
    });
    this.talkOverlay.add(this.talkText);

    // Advance prompt
    const advPrompt = this.add.text(boxX + boxW / 2 - 24, boxY + boxH / 2 - 20, '\u25bc', {
      fontFamily: 'PokemonDP, monospace',
      fontSize: '18px',
      color: '#8b6b4d',
    }).setOrigin(1, 1);
    this.talkOverlay.add(advPrompt);
    this.tweens.add({
      targets: advPrompt,
      y: { from: boxY + boxH / 2 - 20, to: boxY + boxH / 2 - 14 },
      duration: 500, yoyo: true, repeat: -1, ease: 'Sine.easeInOut',
    });

    // Menu items (created once, repositioned when shown)
    const menuX = boxX - boxW / 2 + 30;
    const menuStartY = boxY - boxH / 2 + 16;
    for (let i = 0; i < this.TALK_MENU_OPTIONS.length; i++) {
      const opt = this.TALK_MENU_OPTIONS[i];
      const row = this.add.container(menuX, menuStartY + i * 34);

      const cursor = this.add.text(0, 0, '\u25b6', {
        fontFamily: 'PokemonDP, monospace',
        fontSize: '18px',
        color: '#FD574B',
      });

      const label = this.add.text(22, 0, opt.label, {
        fontFamily: 'PokemonDP, monospace',
        fontSize: '18px',
        color: '#2c1011',
      });

      const hit = this.add.rectangle(0, -4, boxW - 60, 34, 0, 0).setOrigin(0).setInteractive();
      hit.on('pointerdown', () => {
        if (this.talkOpen && this.talkPhase === 'menu') this.selectTalkMenuOption(opt.key);
      });
      row.add([cursor, label, hit]);
      row.setVisible(false);
      this.talkOverlay.add(row);
      this.talkMenuItems.push(row);
    }
  }

  /** Highlight the active speaker — scale up + full color; dim the other */
  private setTalkSpeakerHighlight(who: 'pirate' | 'crab') {
    this.talkActiveSpeaker = who;
    const activeScale = 1.0;   // normal (already sized to portraitH)
    const inactiveScale = 0.88; // slightly smaller
    if (this.talkPirateImg) {
      const baseScale = 520 / this.talkPirateImg.texture.getSourceImage().height;
      const isPirateActive = who === 'pirate';
      this.talkPirateImg.setScale(baseScale * (isPirateActive ? activeScale : inactiveScale));
      this.talkPirateImg.setTint(isPirateActive ? 0xffffff : 0x888888);
    }
    if (this.talkCrabImg) {
      const baseScale = 520 / this.talkCrabImg.texture.getSourceImage().height;
      const isCrabActive = who === 'crab';
      this.talkCrabImg.setScale(baseScale * (isCrabActive ? activeScale : inactiveScale));
      this.talkCrabImg.setFlipX(true);
      this.talkCrabImg.setTint(isCrabActive ? 0xffffff : 0x888888);
    }
  }

  private openTalkOverlay(speaker: string, lines: string[]) {
    this.player.setVelocity(0, 0);
    this.talkOpen = true;
    this.mobileInput?.showContextButtons('dialogue');
    this.talkPhase = 'dialogue';
    this.talkClosing = false;
    this.talkSpeakerName = speaker;
    this.talkSpeaker.setText(speaker);
    this.talkDlgQueue = [...lines];
    this.talkMenuCursor = 0;
    this.talkOverlay.setVisible(true);

    // Highlight crab as default speaker (NPC talks first)
    this.setTalkSpeakerHighlight('crab');

    // Hide menu items during dialogue
    for (const item of this.talkMenuItems) item.setVisible(false);

    // Start first dialogue line
    this.advanceTalkDlg();
  }

  private advanceTalkDlg() {
    if (this.talkDlgQueue.length === 0) {
      if (this.talkClosing) {
        this.talkClosing = false;
        this.closeTalkOverlay();
        return;
      }
      // Switch to menu phase — pirate is choosing
      this.talkPhase = 'menu';
      this.talkText.setText('');
      this.talkSpeaker.setText('');
      this.setTalkSpeakerHighlight('pirate');
      this.showTalkMenu();
      return;
    }
    this.talkDlgFull = this.talkDlgQueue.shift()!;
    this.talkDlgChars = 0;
    this.talkDlgTimer = 0;
    this.talkDlgTyping = true;
    this.talkText.setText('');
  }

  private showTalkMenu() {
    this.talkMenuCursor = 0;
    for (let i = 0; i < this.talkMenuItems.length; i++) {
      this.talkMenuItems[i].setVisible(true);
      // Show/hide cursor arrows
      const cursor = this.talkMenuItems[i].getAt(0) as Phaser.GameObjects.Text;
      cursor.setAlpha(i === 0 ? 1 : 0);
    }
  }

  private closeTalkOverlay() {
    this.talkOpen = false;
    this.talkOverlay.setVisible(false);
    for (const item of this.talkMenuItems) item.setVisible(false);
    this.mobileInput?.showContextButtons('overworld');
  }

  private selectTalkMenuOption(key: string) {
    // Hide menu, crab speaks again
    for (const item of this.talkMenuItems) item.setVisible(false);
    this.setTalkSpeakerHighlight('crab');

    switch (key) {
      case 'fish':
        this.talkPhase = 'dialogue';
        this.talkSpeaker.setText('Completely Normal Crab');
        this.talkDlgQueue = MobileInput.IS_MOBILE
          ? ['Tap ACT at the surf. Reel in green.', 'If it fights, weaken it and tap CATCH.']
          : ['SPACE at the surf. SPACE again in green.', 'If it fights, weaken it and press C.'];
        this.advanceTalkDlg();
        break;

      case 'next':
        this.talkPhase = 'dialogue';
        this.talkSpeaker.setText('Completely Normal Crab');
        this.talkDlgQueue = [
          'West for a duel, east for the pier.',
          MobileInput.IS_MOBILE?'Tap SHIP to sail to Coral Atoll.':'Press P to sail to Coral Atoll.',
        ];
        this.advanceTalkDlg();
        break;

      case 'about':
        this.talkPhase = 'dialogue';
        this.talkSpeaker.setText('Completely Normal Crab');
        this.talkDlgQueue = [
          "*strikes a crab pose*",
          "What's to tell? I'm just your average crab.",
          "Born in the ocean. Raised by the tides.",
          "I definitely did NOT grow up in a landlocked suburb.",
          "I have always had claws. These are real.",
          "*one of the claws falls off*",
          "...That happens sometimes. Molting. Very natural.",
          "Anyway, enough about me! I'm here to help!",
        ];
        this.advanceTalkDlg();
        break;

      case 'bye':
        this.talkPhase = 'dialogue';
        this.talkClosing = true;
        this.talkSpeaker.setText('Completely Normal Crab');
        this.talkDlgQueue = [
          "See you sideways!",
        ];
        this.advanceTalkDlg();
        break;
    }
  }

  private tickTalkOverlay(delta: number, spaceJustDown: boolean) {
    if (this.talkPhase === 'dialogue') {
      if (this.talkDlgTyping) {
        this.talkDlgTimer += delta;
        while (this.talkDlgTimer >= 38 && this.talkDlgChars < this.talkDlgFull.length) {
          this.talkDlgTimer -= 38;
          this.talkDlgChars++;
          this.talkText.setText(this.talkDlgFull.slice(0, this.talkDlgChars));
          if (this.talkDlgChars % 3 === 0) playSfx(this, 'sfx-typewriter', { volume: 0.15 });
        }
        if (this.talkDlgChars >= this.talkDlgFull.length) {
          this.talkDlgTyping = false;
        }
        if (spaceJustDown) {
          this.talkDlgChars = this.talkDlgFull.length;
          this.talkText.setText(this.talkDlgFull);
          this.talkDlgTyping = false;
        }
      } else if (spaceJustDown) {
        this.advanceTalkDlg();
      }
    } else if (this.talkPhase === 'menu') {
      // WASD + arrow key navigation
      const wDown = Phaser.Input.Keyboard.JustDown(this.wasd.W) || Phaser.Input.Keyboard.JustDown(this.cursors.up!);
      const sDown = Phaser.Input.Keyboard.JustDown(this.wasd.S) || Phaser.Input.Keyboard.JustDown(this.cursors.down!);

      if (wDown && this.talkMenuCursor > 0) {
        this.talkMenuCursor--;
        this.updateTalkMenuCursor();
      }
      if (sDown && this.talkMenuCursor < this.TALK_MENU_OPTIONS.length - 1) {
        this.talkMenuCursor++;
        this.updateTalkMenuCursor();
      }
      if (spaceJustDown) {
        const key = this.TALK_MENU_OPTIONS[this.talkMenuCursor].key;
        if (key === 'bye') {
          // 'bye' shows final lines then closes
          this.selectTalkMenuOption(key);
        } else {
          this.selectTalkMenuOption(key);
        }
      }
    }
  }

  private updateTalkMenuCursor() {
    for (let i = 0; i < this.talkMenuItems.length; i++) {
      const cursor = this.talkMenuItems[i].getAt(0) as Phaser.GameObjects.Text;
      cursor.setAlpha(i === this.talkMenuCursor ? 1 : 0);
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // INVENTORY PANEL
  // ═══════════════════════════════════════════════════════════════════════════
  // Static child count in invContainer (everything before dynamic rows)
  private readonly INV_STATIC = 13;

  private createInventoryPanel() {
    this.invContainer = this.add.container(W / 2, H / 2).setDepth(25);
    const pw = 620, ph = 480;

    const ov = createOverlay(this, 0.55);
    const { container: panel } = createWoodPanel(this, 0, 0, pw, ph);
    addPanelHeader(this, panel, pw, ph, 'INVENTORY');
    addPanelFooter(this, panel, pw, ph, '[I] CLOSE');
    addCornerRivets(this, panel, pw, ph);

    this.invContainer.add([ov, panel]);
    this.invContainer.setVisible(false);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // SHIP MENU — same entry point for mouse, touch or P.
  // ═══════════════════════════════════════════════════════════════════
  private buildShipButton() {
    const button = this.add.container(112, 57).setDepth(21);
    const bg = this.add.rectangle(0, 0, 174, 68, 0x39201b, 0.94).setStrokeStyle(3, 0xd4a574);
    const name = this.add.text(0, 0, MobileInput.IS_MOBILE ? 'SHIP' : 'SHIP  [P]', {
      fontFamily: 'PixelPirate', fontSize: '26px', color: '#ffe066',
    }).setOrigin(0.5);
    button.add([bg, name]);
    if (this.registry.get('stormReef')?.badge) {
      button.add(this.add.image(134, 0, 'storm-crest').setDisplaySize(66,66));
    }
    makeInteractive(bg, { onClick: () => this.toggleShipSelection() });
    this.shipButton = button;

    if (MobileInput.IS_MOBILE) {
      const back = this.add.container(74, 57).setDepth(901).setVisible(false);
      const close = this.add.rectangle(0, 0, 96, 66, 0x59231c).setStrokeStyle(3, 0xd4a574);
      const text = this.add.text(0, 0, 'BACK', {
        fontFamily: 'PokemonDP', fontSize: '26px', color: '#fff2db',
      }).setOrigin(0.5);
      back.add([close, text]);
      makeInteractive(close, { onClick: () => {
        if (this.invOpen) this.toggleInventory();
        else if (this.teamOpen) this.toggleTeamPanel();
      } });
      this.mobileBackBtn = back;
    }
  }

  // ═══════════════════════════════════════════════════════════════════
  // STARTER PARTY (fallback if no chest flow yet)
  // ═══════════════════════════════════════════════════════════════════════════
  private initParty() {
    // If party already set (e.g. via chest), don't overwrite
    if (this.registry.has('party')) {
      this.inventory = (this.registry.get('inventory') as Record<string, number>) || {};
      return;
    }
    // No party set — player will pick via chest; set empty party for now
    this.registry.set('party', []);
    this.inventory = (this.registry.get('inventory') as Record<string, number>) || {};
  }

  /** Restore game state from a SaveData object */
  private restoreFromSave(save: SaveData) {
    this.player.setPosition(save.playerX, save.playerY);
    this.shadow.setPosition(save.playerX, save.playerY + 16);

    this.registry.set('party', save.party);
    this.registry.set('selectedShip', save.selectedShip ?? 0);
    this.registry.set('fishCaughtTotal', save.fishCaughtTotal ?? Math.max(0, save.party.length - 1));
    if (save.stormReef) this.registry.set('stormReef', save.stormReef);
    this.inventory = save.inventory ?? {};
    this.registry.set('inventory', this.inventory);

    // Restore collected items — hide already-collected ground items
    if (save.collectedItems) {
      this.registry.set('collectedItems', save.collectedItems);
      const collected = new Set(save.collectedItems);
      for (const item of this.groundItems) {
        if (collected.has(item.id)) {
          item.collected = true;
          item.container.setVisible(false);
        }
      }
    }

    // Restore fishing rod
    if (save.hasRod || save.starterChosen) {
      this.registry.set('hasRod', true);
    }

    if (save.starterChosen) {
      this.starterPicked = true;
      this.registry.set('starterPicked', true);
      this.starterPickerOpen = false;
      this.starterOverlay.setVisible(false);
      this.chestContainer.setVisible(false);
      if (this.chestGlow) { this.chestGlow.destroy(); this.chestGlow = undefined; }
      if (this.sailHint) this.sailHint.setVisible(true);

      if (!this.lesson) this.spawnEnemies();
    }

    this.playtime = save.playtime ?? 0;
  }

  /** Manual save + flash notification */
  private manualSave() {
    const success = saveFromScene(
      this,
      { x: this.player.x, y: this.player.y },
      this.starterPicked,
      this.playtime,
    );
    const msg = this.add.text(W / 2, 40, success ? 'Game Saved!' : 'Save Failed!', {
      fontFamily: 'PokemonDP, monospace',
      fontSize: '16px',
      color: success ? '#ffe066' : '#ff4444',
      stroke: '#000000',
      strokeThickness: 3,
    }).setOrigin(0.5).setDepth(100);
    this.tweens.add({
      targets: msg,
      alpha: { from: 1, to: 0 },
      y: msg.y - 20,
      duration: 1500,
      ease: 'Power2',
      onComplete: () => msg.destroy(),
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // UPDATE
  // ═══════════════════════════════════════════════════════════════════════════
  update(_time: number, delta: number) {
    if (!this.ready || !this.player || this.battlePending || this.sailTransitioning) return;

    // ── Playtime tracking ────────────────────────────────────────────────
    this.playtime += delta / 1000;

    // ── F5 — manual save ─────────────────────────────────────────────────
    if (Phaser.Input.Keyboard.JustDown(this.f5Key)) {
      this.manualSave();
    }

    // Space just-pressed detection (keyboard + mobile action button)
    const spaceDown     = this.spaceKey.isDown;
    const pressed = (this.mobileInput?.isActionJustDown() ?? false) || (spaceDown && !this.spacePrev);
    const spaceJustDown = pressed && this.time.now>=this.blockActionUntil;
    this.spacePrev  = spaceDown;

    // ── Starter picker takes full control ──────────────────────────────────
    if (this.starterPickerOpen) {
      this.tickStarterPicker(spaceJustDown);
      return;
    }

    if (this.haul) {
      if (this.time.now<this.blockActionUntil) return;
      if (Phaser.Input.Keyboard.JustDown(this.oneKey)) this.resolveHaul(true);
      else if (Phaser.Input.Keyboard.JustDown(this.twoKey)) this.resolveHaul(false);
      else if (spaceJustDown) this.resolveHaul(this.keepFirst);
      else if (Phaser.Input.Keyboard.JustDown(this.cursors.left!) || Phaser.Input.Keyboard.JustDown(this.cursors.right!)) {
        this.keepFirst=!this.keepFirst && this.registry.get('party').length<6;
        this.haul.focus(this.keepFirst);
      }
      return;
    }

    // ESC closes talk overlay
    if (this.talkOpen && Phaser.Input.Keyboard.JustDown(this.escKey)) {
      this.closeTalkOverlay();
      return;
    }

    // Talk overlay takes full control (blocks all other UI)
    if (this.talkOpen) {
      this.tickTalkOverlay(delta, spaceJustDown);
      return;
    }

    if (this.isFishing) {
      this.tickFishing(delta, spaceJustDown);
      return;
    }

    // I key — toggle inventory
    if (Phaser.Input.Keyboard.JustDown(this.iKey)) {
      this.toggleInventory();
      return;
    }
    if (this.invOpen) {
      if (spaceJustDown || (this.escKey && Phaser.Input.Keyboard.JustDown(this.escKey))) this.toggleInventory();
      return;
    }

    // T key — toggle team panel
    if (Phaser.Input.Keyboard.JustDown(this.tKey)) {
      this.toggleTeamPanel();
      return;
    }
    if (this.teamOpen) {
      if (spaceJustDown || (this.escKey && Phaser.Input.Keyboard.JustDown(this.escKey))) this.toggleTeamPanel();
      return;
    }

    // P key — toggle ship selection
    if (Phaser.Input.Keyboard.JustDown(this.pKey)) {
      this.toggleShipSelection();
      return;
    }
    if (this.shipOpen) {
      this.tickShipSelection(spaceJustDown);
      return;
    }


    // ESC closes dialogue
    if (this.dlgOpen && Phaser.Input.Keyboard.JustDown(this.escKey)) {
      this.dlgQueue = [];
      this.dlgOpen = false;
      this.dlgContainer.setVisible(false);
      this.mobileInput?.showContextButtons('overworld');
      return;
    }

    // Dialogue takes over movement
    if (this.dlgOpen) {
      this.tickDialogue(delta, spaceJustDown);
      return;
    }

    if (this.isPickingUp) {
      this.tickPickup(delta);
      return;
    }

    // ESC opens pause menu when nothing else is open
    if (Phaser.Input.Keyboard.JustDown(this.escKey)) {
      this.scene.pause('Beach');
      this.scene.launch('PauseMenu', { callingScene: 'Beach' });
      return;
    }

    this.handleMovement(delta);
    this.updateEnemies(delta);
    this.tickCaptainNPC(delta);
    this.tickFishermanNPC(delta);
    this.checkEnemyCollisions();
    if (this.battlePending) return;
    if (spaceJustDown && !this.battlePending) this.shoreAction()?.act?.();
    if (this.battlePending || this.starterPickerOpen || this.isFishing || this.talkOpen) return;
    this.depthSort();

    // Transition zone checks (with cooldown to prevent spawn-inside-zone loops)
    const b3zone = findTransition('to-beach3', this.tmx.transitions);
    const b2zone = findTransition('to-beach2', this.tmx.transitions);
    const inB3 = b3zone && this.player.x >= b3zone.x && this.player.x <= b3zone.x + b3zone.width &&
                 this.player.y + 16 >= b3zone.y && this.player.y + 16 <= b3zone.y + b3zone.height;
    const inB2 = b2zone && this.player.x >= b2zone.x && this.player.x <= b2zone.x + b2zone.width &&
                 this.player.y + 16 >= b2zone.y && this.player.y + 16 <= b2zone.y + b2zone.height;

    // Clear cooldown once player has left all transition zones
    if (this.transitionCooldown && !inB3 && !inB2) {
      this.transitionCooldown = false;
    }

    if (!this.transitionCooldown && !this.sailTransitioning && (inB3 || inB2)) {
      this.ensureCrew();
      this.leaveLesson();
      this.registry.set('playtime', this.playtime);
      if (inB3) this.goToBeach3();
      else if (inB2) this.goToBeach2();
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // STARTER PICKER TICK
  // ═══════════════════════════════════════════════════════════════════════════
  private tickStarterPicker(spaceJustDown: boolean) {
    // Number keys 1/2/3 for direct pick
    if (Phaser.Input.Keyboard.JustDown(this.oneKey)) {
      this.starterSelection = 1;
      this.updateStarterHighlight();
      this.confirmStarterPick();
      return;
    }
    if (Phaser.Input.Keyboard.JustDown(this.twoKey)) {
      this.starterSelection = 2;
      this.updateStarterHighlight();
      this.confirmStarterPick();
      return;
    }
    if (Phaser.Input.Keyboard.JustDown(this.threeKey)) {
      this.starterSelection = 3;
      this.updateStarterHighlight();
      this.confirmStarterPick();
      return;
    }

    // A/D to cycle selection
    if (Phaser.Input.Keyboard.JustDown(this.wasd.A) || Phaser.Input.Keyboard.JustDown(this.cursors.left!)) {
      this.starterSelection = Math.max(1, this.starterSelection - 1);
      this.updateStarterHighlight();
    }
    if (Phaser.Input.Keyboard.JustDown(this.wasd.D) || Phaser.Input.Keyboard.JustDown(this.cursors.right!)) {
      this.starterSelection = Math.min(3, this.starterSelection + 1);
      this.updateStarterHighlight();
    }

    // Only a fresh Space press can confirm the focused card.
    if (spaceJustDown) {
      this.confirmStarterPick();
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // MOVEMENT & ANIMATION
  // ═══════════════════════════════════════════════════════════════════════════
  private handleMovement(delta: number) {
    const speed = 150;

    // Start with mobile joystick vector (0,0 on desktop or when idle)
    const joy = this.mobileInput?.getMovementVector() ?? { x: 0, y: 0 };
    let vx = joy.x * speed;
    let vy = joy.y * speed;

    // Keyboard overrides joystick when active
    const L = this.cursors.left?.isDown  || this.wasd.A.isDown;
    const R = this.cursors.right?.isDown || this.wasd.D.isDown;
    const U = this.cursors.up?.isDown    || this.wasd.W.isDown;
    const D = this.cursors.down?.isDown  || this.wasd.S.isDown;

    if (L) vx = -speed; else if (R) vx = speed;
    if (U) vy = -speed; else if (D) vy = speed;

    // Determine 8-way direction
    if (vx !== 0 || vy !== 0) {
      if      (vx < 0 && vy < 0) this.currentDir = 'north-west';
      else if (vx > 0 && vy < 0) this.currentDir = 'north-east';
      else if (vx < 0 && vy > 0) this.currentDir = 'south-west';
      else if (vx > 0 && vy > 0) this.currentDir = 'south-east';
      else if (vx < 0)           this.currentDir = 'west';
      else if (vx > 0)           this.currentDir = 'east';
      else if (vy < 0)           this.currentDir = 'north';
      else                       this.currentDir = 'south';
    }

    this.player.setVelocity(vx, vy);

    // South boundary is enforced by physics.world.setBounds (WALK_MAX_Y).
    // The shore is for fishing. SHIP handles departure.

    this.tickAnim(vx !== 0 || vy !== 0, delta);

    // Shadow at character feet (sprite center + 16px for 32px native sprite at 2x)
    this.shadow?.setPosition(this.player.x, this.player.y + 16);
  }

  private tickAnim(moving: boolean, delta: number) {
    this.animTimer += delta;
    const dur = moving ? 100 : 160;
    if (this.animTimer >= dur) {
      this.animTimer = 0;
      this.animFrame = (this.animFrame + 1) % 4;
    }
    if (moving) {
      this.player.setTexture(`pirate-run-${this.currentDir}-${this.animFrame}`);
    } else {
      const dir = this.currentDir === 'north' ? 'south' : this.currentDir;
      this.player.setTexture(`pirate-idle-${dir}-${this.animFrame}`);
    }
  }

  private tickPickup(delta: number) {
    this.pickupTimer += delta;
    if (this.pickupTimer >= 90) {
      this.pickupTimer = 0;
      this.pickupFrame++;
    }
    const pDir = ['east', 'west'].includes(this.currentDir) ? this.currentDir : 'south';
    if (this.pickupFrame < 5) {
      this.player.setTexture(`pirate-pickup-${pDir}-${this.pickupFrame}`);
      this.player.setVelocity(0, 0);
    } else {
      this.isPickingUp  = false;
      this.pickupFrame  = 0;
      this.pickupTimer  = 0;
      // Show dialogue AFTER animation finishes — player stays stopped while reading
      if (this.pickupPendingMessage) {
        this.openDialogue([this.pickupPendingMessage]);
        this.pickupPendingMessage = null;
      }
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // ENEMY PATROL
  // ═══════════════════════════════════════════════════════════════════════════
  private updateEnemies(delta: number) {
    for (const e of this.enemies) {
      if (e.defeated) continue;

      // Hermit: angry-then-move patrol cycle
      if (e.spriteKey === 'hermit' && e.patrolState !== undefined) {
        e.patrolClock = (e.patrolClock ?? 0) - delta;
        if (e.patrolClock <= 0) {
          if (e.patrolState === 'angry') {
            e.patrolState = 'moving';
            e.patrolClock = 800 + Math.random() * 600;   // scuttle for ~1s
            e.dir = Math.random() < 0.5 ? 1 : -1;
            e.animFrame = 0;
          } else {
            e.patrolState = 'angry';
            e.patrolClock = 1500 + Math.random() * 1000; // stand angry ~2s
            e.animFrame = 0;
          }
        }
        if (e.patrolState === 'moving') {
          e.x += e.dir * e.speed * (delta / 1000);
          if (e.x >= e.maxX) { e.x = e.maxX; e.dir = -1; }
          if (e.x <= e.minX) { e.x = e.minX; e.dir =  1; }
        }
        e.container.setPosition(e.x, e.y);
        if (e.sprite) {
          e.animTimer += delta;
          if (e.patrolState === 'angry') {
            if (e.animTimer >= 130) {         // fast angry shake
              e.animTimer = 0;
              e.animFrame = (e.animFrame + 1) % 7;
            }
            const tex = `hermit-angry-${e.animFrame}`;
            if (this.textures.exists(tex)) e.sprite.setTexture(tex);
          } else {
            const dirKey = e.dir > 0 ? 'east' : 'west';
            if (e.animTimer >= 100) {         // fast scuttle
              e.animTimer = 0;
              e.animFrame = (e.animFrame + 1) % 8;
            }
            const tex = `hermit-walk-${dirKey}-${e.animFrame}`;
            if (this.textures.exists(tex)) e.sprite.setTexture(tex);
          }
          e.sprite.setFlipX(false);
          e.container.setScale(1, 1);
        }
        continue;
      }

      // All other enemies: constant movement
      e.x += e.dir * e.speed * (delta / 1000);
      if (e.x >= e.maxX) { e.x = e.maxX; e.dir = -1; }
      if (e.x <= e.minX) { e.x = e.minX; e.dir =  1; }
      e.container.setPosition(e.x, e.y);

      if (e.sprite) {
        const dirKey = e.dir > 0 ? 'east' : 'west';

        // Gull waddle animation (8 frames per direction)
        if (e.spriteKey === 'gull') {
          e.animTimer += delta;
          if (e.animTimer >= 120) {          // ~8 fps waddle
            e.animTimer = 0;
            e.animFrame = (e.animFrame + 1) % 8;
          }
          const walkTex = `gull-walk-${dirKey}-${e.animFrame}`;
          if (this.textures.exists(walkTex)) {
            e.sprite.setTexture(walkTex);
          }
        // Jelly pounce animation (6 frames, fast)
        } else if (e.spriteKey === 'jelly') {
          e.animTimer += delta;
          if (e.animTimer >= 80) {           // ~12 fps fast pounce
            e.animTimer = 0;
            e.animFrame = (e.animFrame + 1) % 6;
          }
          const pounceTex = `jelly-walk-${dirKey}-${e.animFrame}`;
          if (this.textures.exists(pounceTex)) {
            e.sprite.setTexture(pounceTex);
          }
        // Evil pirate walk animation (4 frames per direction)
        } else if (e.spriteKey === 'evil-pirate') {
          e.animTimer += delta;
          if (e.animTimer >= 150) {          // ~7 fps menacing stride
            e.animTimer = 0;
            e.animFrame = (e.animFrame + 1) % 4;
          }
          const walkTex = `evil-pirate-walk-${dirKey}-${e.animFrame}`;
          if (this.textures.exists(walkTex)) {
            e.sprite.setTexture(walkTex);
          }
        } else {
          const texKey = `${e.spriteKey}-${dirKey}`;
          if (this.textures.exists(texKey)) {
            e.sprite.setTexture(texKey);
          }
        }
        e.sprite.setFlipX(false);
        e.container.setScale(1, 1);
      } else {
        e.container.setScale(e.dir < 0 ? -1 : 1, 1);
      }
    }
  }

  private checkEnemyCollisions() {
    if (this.battlePending) return;
    if (!this.starterPicked || !this.player || !this.enemies) return;
    const px = this.player.x, py = this.player.y;
    for (const e of this.enemies) {
      if (e.defeated) continue;
      const dist = Math.hypot(e.x - px, e.y - py);
      if (dist < e.aggroRadius) {
        this.triggerBattle(e);
        return;
      }
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // SPACE INTERACTIONS
  // ═══════════════════════════════════════════════════════════════════════════
  private shoreAction(): ShoreInteraction | undefined {
    // Use the same priority and ranges for the visible prompt and ACT / Space.
    const px=this.player.x, py=this.player.y+16;
    const chest=!this.starterPicked && this.chestContainer.visible;
    if (chest && Math.hypot(this.chestX-px,this.chestY-py)<50) {
      return {id:'chest',anchor:this.chestContainer,verb:'Open chest',act:()=>this.showStarterPicker()};
    }
    const captain=this.captainContainer;
    if (this.lesson!=='fish' && Math.hypot(captain.x-px,captain.y-py)<50) {
      return {id:'captain',anchor:captain,figures:[this.captainSprite],caption:captain.getData('label'),verb:this.lesson==='practice'?(this.practiceRetry?'Retry spar':'Spar'):'Talk',act:()=>this.talkToCaptain()};
    }
    for (const item of this.groundItems) {
      if (item.collected || Math.hypot(item.x-px,item.y-py)>=(item.isSign?40:50)) continue;
      return { id:item.id,anchor:item.container,verb:item.isSign?'Read':'Pick up '+item.name,
        act:()=>item.isSign && item.signLines ? this.openDialogue(item.signLines) : this.collectItem(item) };
    }
    if (isInZone(px,py,this.tmx.fishing)) {
      return {id:'fish',anchor:this.player,figures:[this.player],verb:'Cast',act:()=>{
        this.ensureCrew();
        // Walking away from practice is a valid path to the same first catch.
        if (this.lesson) saveFromScene(this,this.player,true,this.playtime);
        if (!this.registry.get('hasRod')) this.openDialogue(['You need a fishing rod first!']);
        else this.startFishing();
      }};
    }
    if (chest && !this.lesson) return {id:'chest',anchor:this.chestContainer,verb:'Open chest'};
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // ITEM COLLECT
  // ═══════════════════════════════════════════════════════════════════════════
  private collectItem(item: GroundItem) {
    item.collected = true;
    item.container.setVisible(false);
    this.inventory[item.id] = (this.inventory[item.id] || 0) + 1;
    this.registry.set('inventory', this.inventory);

    // Track collected items for persistence across refresh
    const collected = (this.registry.get('collectedItems') as string[]) || [];
    if (!collected.includes(item.id)) {
      collected.push(item.id);
      this.registry.set('collectedItems', collected);
    }

    playSfx(this, 'sfx-pickup', { volume: 0.25 });
    this.player.setVelocity(0, 0);
    this.isPickingUp = true;
    this.pickupFrame = 0;
    this.pickupTimer = 0;
    // Dialogue shows AFTER pickup animation completes (not simultaneously)
    this.pickupPendingMessage = `Found ${item.name}!`;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // BATTLE TRIGGER
  // ═══════════════════════════════════════════════════════════════════════════
  private triggerBattle(enemy: BeachEnemy) {
    this.battlePending = true;
    enemy.defeated = true;
    enemy.container.setVisible(false);

    const enemyFish: FishInstance = {
      uid:       `${enemy.enemyId}_${Date.now()}`,
      speciesId:  0,
      nickname:   enemy.enemyName,
      level:      enemy.level,
      xp:         0,
      currentHp:  enemy.hp,
      maxHp:      enemy.hp,
      moves:      enemy.moves,
      iv:         { hp: 5, attack: 5, defense: 5, speed: 5 },
    };

    playSfx(this, 'sfx-battle-intro', { volume: 0.4 });
    this.cameras.main.fadeOut(350, 0, 0, 0);
    this.cameras.main.once('camerafadeoutcomplete', () => {
      this.scene.launch('Battle', {
        enemyName:   enemy.enemyName,
        enemyParty:  [enemyFish],
        returnScene: 'Beach',
        enemySpriteKey: enemy.spriteKey,
      });
      this.scene.bringToTop('Battle');
      this.scene.pause();
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // DIALOGUE
  // ═══════════════════════════════════════════════════════════════════════════
  private openDialogue(lines: string[]) {
    this.player.setVelocity(0, 0);
    this.dlgQueue = [...lines];
    this.dlgOpen  = true;
    this.dlgContainer.setVisible(true);
    this.mobileInput?.showContextButtons('dialogue');
    this.advanceDlg();
  }

  private advanceDlg() {
    if (this.dlgQueue.length === 0) {
      this.dlgOpen = false;
      this.dlgContainer.setVisible(false);
      this.mobileInput?.showContextButtons('overworld');
      this.events.emit('dialogueDone');
      return;
    }
    this.dlgFull  = this.dlgQueue.shift()!;
    this.dlgChars = 0;
    this.dlgTimer = 0;
    this.dlgTyping = true;
    this.dlgText.setText('');
  }

  private tickDialogue(delta: number, spaceJustDown: boolean) {
    if (this.dlgTyping) {
      this.dlgTimer += delta;
      while (this.dlgTimer >= 38 && this.dlgChars < this.dlgFull.length) {
        this.dlgTimer -= 38;
        this.dlgChars++;
        this.dlgText.setText(this.dlgFull.slice(0, this.dlgChars));
        if (this.dlgChars % 3 === 0) playSfx(this, 'sfx-typewriter', { volume: 0.15 });
      }
      if (this.dlgChars >= this.dlgFull.length) {
        this.dlgTyping = false;
      }
      if (spaceJustDown) { // Space skips typing
        this.dlgChars = this.dlgFull.length;
        this.dlgText.setText(this.dlgFull);
        this.dlgTyping = false;
      }
    } else if (spaceJustDown) {
      this.advanceDlg();
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // INVENTORY UI
  // ═══════════════════════════════════════════════════════════════════════════
  private toggleInventory() {
    if (this.shipOpen || this.starterPickerOpen || this.isFishing || this.battlePending || this.sailTransitioning) return;
    this.invOpen = !this.invOpen;
    this.invContainer.setVisible(this.invOpen);
    if (this.invOpen) {
      this.player.setVelocity(0, 0);
      this.refreshInventoryUI();
    }
    this.mobileBackBtn?.setVisible(this.invOpen || this.teamOpen);
  }

  private refreshInventoryUI() {
    // Remove old dynamic rows (keep first INV_STATIC static elements)
    while (this.invContainer.length > this.INV_STATIC) {
      this.invContainer.removeAt(this.INV_STATIC, true);
    }

    const party   = (this.registry.get('party') as FishInstance[]) || [];
    const entries = Object.entries(this.inventory);
    const startY  = -140;
    let curY      = startY;

    const textStyle = (size: number, color: string) => ({
      fontFamily: 'PokemonDP, monospace',
      fontSize:   `${size}px`,
      color,
    });
    const sectionStyle = () => ({
      fontFamily: 'PixelPirate, monospace',
      fontSize:   '20px',
      color:      '#8b6b4d',
      stroke:     '#f0e8d8',
      strokeThickness: 1,
    });

    // ── CREW section ──────────────────────────────────────────────────────
    // Section header with divider line
    this.invContainer.add(this.add.text(-270, curY, 'CREW', sectionStyle()));
    this.invContainer.add(this.add.rectangle(0, curY + 18, 540, 2, 0x8b6b4d, 0.4));
    curY += 30;

    if (party.length === 0) {
      this.invContainer.add(
        this.add.text(0, curY + 10, 'No fish yet — open the chest!', textStyle(18, '#8b6b4d')).setOrigin(0.5)
      );
      curY += 40;
    } else {
      party.forEach((fish, fi) => {
        const fy = curY + fi * 52;
        const name = String(fish.nickname || fish.speciesId);

        // Fish card row background (alternating subtle tint)
        const rowBg = this.add.rectangle(0, fy + 10, 540, 46, fi % 2 === 0 ? 0xe8dcc8 : 0xf0e8d8, 0.6);
        this.invContainer.add(rowBg);

        // Fish sprite thumbnail (if available)
        const sid = fish.speciesId;
        let texKey: string | undefined;
        if (typeof sid === 'string' && sid.startsWith('fish-')) {
          texKey = sid;
        } else {
          const species = FISH_SPECIES.find(s => s.id === sid);
          if (species?.spriteGrid && species?.spriteIndex !== undefined) {
            texKey = `fish-${species.spriteGrid}-${String(species.spriteIndex).padStart(2, '0')}`;
          }
        }
        if (texKey && this.textures.exists(texKey)) {
          this.invContainer.add(this.add.image(-246, fy + 10, texKey).setDisplaySize(38, 33));
        } else {
          // Colored circle fallback
          this.invContainer.add(this.add.circle(-246, fy + 10, 16, 0x8b6b4d, 0.5));
        }

        // Name + Level
        this.invContainer.add(
          this.add.text(-218, fy - 2, `${name.toUpperCase()}`, textStyle(18, '#2c1011'))
        );
        this.invContainer.add(
          this.add.text(-218, fy + 18, `Lv ${fish.level}`, textStyle(14, '#6a5850'))
        );

        // HP bar (mini, 160px wide)
        const hpRatio = Math.max(0, fish.currentHp / fish.maxHp);
        const barW = 160, barH = 10;
        const barX = 60;
        const hpColor = hpRatio > 0.5 ? 0x44cc44 : hpRatio > 0.25 ? 0xffcc00 : 0xff4444;
        this.invContainer.add(this.add.rectangle(barX + barW / 2, fy + 6, barW, barH, 0x555555));
        this.invContainer.add(
          this.add.rectangle(barX, fy + 6, Math.max(1, Math.floor(barW * hpRatio)), barH, hpColor).setOrigin(0, 0.5)
        );
        this.invContainer.add(
          this.add.text(barX - 24, fy, 'HP', textStyle(12, '#5a3a1a'))
        );
        this.invContainer.add(
          this.add.text(barX + barW + 6, fy, `${fish.currentHp}/${fish.maxHp}`, textStyle(14, '#2c1011'))
        );
      });
      curY += party.length * 52 + 10;
    }

    // ── ITEMS section ────────────────────────────────────────────────────
    curY = Math.max(curY, startY + 40);
    this.invContainer.add(this.add.text(-270, curY, 'ITEMS', sectionStyle()));
    this.invContainer.add(this.add.rectangle(0, curY + 18, 540, 2, 0x8b6b4d, 0.4));
    curY += 30;

    if (entries.length === 0) {
      this.invContainer.add(
        this.add.text(0, curY + 10, 'No items — explore the beach!', textStyle(18, '#8b6b4d')).setOrigin(0.5)
      );
    } else {
      entries.forEach(([id, qty], i) => {
        const iy = curY + i * 32;
        // Item icon (sprite if available)
        const itemKey = `item-${id}`;
        if (this.textures.exists(itemKey)) {
          this.invContainer.add(this.add.image(-246, iy + 8, itemKey).setScale(0.06));
        } else {
          this.invContainer.add(this.add.circle(-246, iy + 8, 8, 0x8b6b4d));
        }
        // Name + qty
        this.invContainer.add(
          this.add.text(-218, iy, `${id.toUpperCase()}`, textStyle(18, '#2c1011'))
        );
        this.invContainer.add(
          this.add.text(200, iy, `x${qty}`, textStyle(18, '#5a3a1a')).setOrigin(1, 0)
        );
      });
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // TEAM PANEL
  // ═══════════════════════════════════════════════════════════════════════════
  // Static child count in teamContainer (everything before dynamic rows)
  private readonly TEAM_STATIC = 13;

  private createTeamPanel() {
    this.teamContainer = this.add.container(W / 2, H / 2).setDepth(25);
    const pw = 620, ph = 480;

    const ov = createOverlay(this, 0.55);
    const { container: panel } = createWoodPanel(this, 0, 0, pw, ph);
    addPanelHeader(this, panel, pw, ph, 'YOUR CREW');
    addPanelFooter(this, panel, pw, ph, '[T] CLOSE');
    addCornerRivets(this, panel, pw, ph);

    this.teamContainer.add([ov, panel]);
    this.teamContainer.setVisible(false);
  }

  private toggleTeamPanel() {
    if (this.shipOpen || this.starterPickerOpen || this.isFishing || this.battlePending || this.sailTransitioning) return;
    this.teamOpen = !this.teamOpen;
    this.teamContainer.setVisible(this.teamOpen);
    if (this.teamOpen) {
      this.player.setVelocity(0, 0);
      this.refreshTeamUI();
    }
    this.mobileBackBtn?.setVisible(this.invOpen || this.teamOpen);
  }

  private refreshTeamUI() {
    // Remove old dynamic rows (keep first TEAM_STATIC static elements)
    while (this.teamContainer.length > this.TEAM_STATIC) {
      this.teamContainer.removeAt(this.TEAM_STATIC, true);
    }

    const party = (this.registry.get('party') as FishInstance[]) || [];
    const startY = -140;
    let curY = startY;

    const textStyle = (size: number, color: string) => ({
      fontFamily: 'PokemonDP, monospace',
      fontSize:   `${size}px`,
      color,
    });

    if (party.length === 0) {
      this.teamContainer.add(
        this.add.text(0, curY + 10, 'No fish yet — open the chest!', textStyle(18, '#8b6b4d')).setOrigin(0.5)
      );
      return;
    }

    party.forEach((fish, fi) => {
      const fy = curY + fi * 72;
      const name = String(fish.nickname || fish.speciesId);

      // Row background (alternating subtle tint)
      const rowBg = this.add.rectangle(0, fy + 16, 540, 62, fi % 2 === 0 ? 0xe8dcc8 : 0xf0e8d8, 0.6);
      this.teamContainer.add(rowBg);

      // Fish sprite thumbnail
      const sid = fish.speciesId;
      let texKey: string | undefined;
      if (typeof sid === 'string' && sid.startsWith('fish-')) {
        texKey = sid;
      } else {
        const species = FISH_SPECIES.find(s => s.id === sid);
        if (species?.spriteGrid && species?.spriteIndex !== undefined) {
          texKey = `fish-${species.spriteGrid}-${String(species.spriteIndex).padStart(2, '0')}`;
        }
      }
      if (texKey && this.textures.exists(texKey)) {
        this.teamContainer.add(this.add.image(-246, fy + 16, texKey).setDisplaySize(48, 42));
      } else {
        this.teamContainer.add(this.add.circle(-246, fy + 16, 20, 0x8b6b4d, 0.5));
      }

      // Name + Level
      this.teamContainer.add(
        this.add.text(-210, fy, `${name.toUpperCase()}`, textStyle(20, '#2c1011'))
      );
      this.teamContainer.add(
        this.add.text(-210, fy + 22, `Lv ${fish.level}`, textStyle(14, '#6a5850'))
      );

      // Type text
      const species = FISH_SPECIES.find(s => s.id === sid || s.id === Number(sid));
      const typeName = species?.type ?? '???';
      this.teamContainer.add(
        this.add.text(200, fy, typeName.toUpperCase(), textStyle(14, '#5a3a1a')).setOrigin(1, 0)
      );

      // HP bar (200px wide)
      const hpRatio = Math.max(0, fish.currentHp / fish.maxHp);
      const barW = 200, barH = 12;
      const barX = 20;
      const hpColor = hpRatio > 0.5 ? 0x44cc44 : hpRatio > 0.25 ? 0xffcc00 : 0xff4444;
      this.teamContainer.add(this.add.rectangle(barX + barW / 2, fy + 30, barW, barH, 0x555555));
      this.teamContainer.add(
        this.add.rectangle(barX, fy + 30, Math.max(1, Math.floor(barW * hpRatio)), barH, hpColor).setOrigin(0, 0.5)
      );
      this.teamContainer.add(
        this.add.text(barX - 26, fy + 24, 'HP', textStyle(12, '#5a3a1a'))
      );
      this.teamContainer.add(
        this.add.text(barX + barW + 6, fy + 24, `${fish.currentHp}/${fish.maxHp}`, textStyle(14, '#2c1011'))
      );
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // FISHING
  // ═══════════════════════════════════════════════════════════════════════════
  private createFishingOverlay() {
    this.fishingOverlay = this.add.container(W / 2, H / 2).setDepth(28);

    // Dark backdrop
    const bg = this.add.rectangle(0, 0, W, H, 0x000000, 0.75).setName('shade');

    // Status text
    this.fishingText = this.add.text(0, -120, '', {
      fontFamily: 'PixelPirate, monospace',
      fontSize: '28px',
      color: '#ffe066',
      stroke: '#000000',
      strokeThickness: 4,
    }).setOrigin(0.5);

    // Reel bar background
    const barBg = this.add.rectangle(0, 30, 500, 40, 0x3d1a10);
    barBg.setStrokeStyle(3, 0x8b6b4d);

    // Green sweet-spot zone (positioned randomly each cast)
    this.fishingZone = this.add.rectangle(0, 30, 100, 36, 0x44cc44, 0.5);

    // Moving marker
    this.fishingMarker = this.add.rectangle(-240, 30, 12, 36, 0xffe066);

    // The full bar track (for reference)
    this.fishingBar = barBg;

    // Hint text
    const fishHintStr = MobileInput.IS_MOBILE
      ? 'TAP when the marker is in the green zone!'
      : 'Press SPACE when the marker is in the green zone!';
    const hint = this.add.text(0, 80, fishHintStr, {
      fontFamily: 'PokemonDP, monospace',
      fontSize: '20px',
      color: '#f0e8d8',
    }).setOrigin(0.5);

    this.reelHint=hint.setFontSize(31).setVisible(false);
    this.fishingOverlay.add([bg, this.fishingText, barBg, this.fishingZone, this.fishingMarker, hint]);
    this.fishingOverlay.setVisible(false);
  }

  private startFishing() {
    if (!this.starterPicked) return;
    this.isFishing = true;
    const guided=this.lesson==='fish' || this.lesson==='practice';
    this.currentDir='south';
    this.fishingZone.setDisplaySize(2*reelRules(guided).half,36).setStrokeStyle(3,0xb7ffc5);
    this.reelHint.setVisible(false);
    this.fishingBar.setVisible(false);
    this.player.setVelocity(0, 0);
    this.mobileInput?.showContextButtons(guided?'line':'fishing');
    this.fishingOverlay.getByName<Phaser.GameObjects.Rectangle>('shade').setAlpha(guided ? .13 : .75);
    this.fishingText.setFontFamily(guided?'PokemonDP':'PixelPirate').setFontSize(guided?42:28)
      .setY(guided?-188:-120).setBackgroundColor(guided?'#102d37':'').setPadding(guided?16:0,guided?7:0);
    this.reelHint.setY(guided?-121:80).setBackgroundColor(guided?'#102d37':'').setPadding(guided?12:0,5);
    for (const item of [this.fishingMarker,this.fishingZone,this.fishingBar]) item.setY(guided?-60:30).setVisible(false);
    if (guided) {
      this.canWalkAway=false;
      this.shipButton?.setVisible(false);
      this.line=guidedLine(this,this.player.x,this.player.y,()=>this.cancelLine());
      const notice=this.children.getByName('shore-notice');
      if (notice) { this.tweens.killTweensOf(notice); notice.destroy(); }
      this.fishingText.setText('Casting…');
      this.fishingOverlay.setVisible(true);
    }

    // Pick a fish from the dock fishing zone (weighted random)
    const roll = rollFishFromZone(pool(HOME, journal(this.registry)));
    this.hookedFish = FISH_SPRITE_DB.find(f => f.textureKey === roll.textureKey)
      ?? FISH_SPRITE_DB.filter(f => f.evolutionStage <= 2)[0];
    this.fishingRolledLevel = roll.level;
    this.fishingBiteTime = guided ? 1350 : 1500 + Math.random() * 2000;

    // Start with the cast animation on the player sprite
    this.fishingPhase = 'castAnim';
    this.castAnimFrame = 0;
    this.castAnimTimer = 0;
    this.fishingTimer = 0;

    // Map 8-way direction to the 4 casting directions available
    const castDir = this.getCastDirection();
    this.player.setTexture(`pirate-cast-${castDir}-0`);
    playSfx(this, 'sfx-cast', { volume: 0.5 });
  }

  /** Map current 8-way direction to nearest cast direction (north/east/south/west) */
  private getCastDirection(): string {
    const dir = this.currentDir;
    if (dir.includes('east')) return 'east';
    if (dir.includes('west')) return 'west';
    if (dir === 'north') return 'north';
    return 'south'; // default: face south toward water
  }

  private cancelLine() {
    if (!this.line || this.haul || this.fishingPhase==='done') return;
    this.endFishing();
    this.blockActionUntil=this.time.now+220;
  }

  private showReel(guided:boolean) {
    this.fishingPhase=guided?'reel':'bite';
    this.fishingTimer=0;
    this.fishingMarkerX=-240;
    this.fishingMarkerDir=1;
    this.fishingMarker.setX(-240).setVisible(true);
    this.fishingBar.setVisible(true);
    this.fishingZone.setX(-100+Math.random()*200).setVisible(true);
    this.fishingText.setText(guided?'Hooked!':'!! BITE !!');
    const input=MobileInput.IS_MOBILE?'Tap REEL':'SPACE';
    this.reelHint.setText(guided ? input+' when the bar hits the stripes' :
      (MobileInput.IS_MOBILE?'Tap':'SPACE')+' when the marker is in green').setVisible(true);
    if (guided) {
      this.mobileInput?.setActionLabel('REEL');
      this.line?.reel(640+this.fishingZone.x);
      // A double tap on Hook cannot also land or lose the catch.
      this.blockActionUntil=this.time.now+160;
    }
  }

  private tickFishing(delta: number, spaceJustDown: boolean) {
    this.fishingTimer += delta;
    const guided=this.lesson==='fish' || this.lesson==='practice';

    if (guided && this.line && this.fishingPhase!=='done') {
      const joy=this.mobileInput?.getMovementVector();
      const walking=(joy && Math.hypot(joy.x,joy.y)>.3) ||
        Object.values(this.wasd).some(k=>k.isDown) ||
        [this.cursors.up,this.cursors.down,this.cursors.left,this.cursors.right].some(k=>k?.isDown);
      if (!walking) this.canWalkAway=true;
      if (Phaser.Input.Keyboard.JustDown(this.escKey) || (this.canWalkAway && walking)) {
        this.cancelLine();
        return;
      }
      if (spaceJustDown && this.fishingPhase!=='bite' && this.fishingPhase!=='reel') {
        this.reelHint.setText('Too early. Watch the float dip.').setVisible(true);
      }
    }

    // ── Cast animation phase — play 16-frame rod cast on player sprite ──
    if (this.fishingPhase === 'castAnim') {
      this.castAnimTimer += delta;
      if (this.castAnimTimer >= (guided?48:80)) { // ~80ms per frame → ~1.3s total
        this.castAnimTimer = 0;
        this.castAnimFrame++;
      }
      if (this.castAnimFrame < 16) {
        const castDir = this.getCastDirection();
        const key = `pirate-cast-${castDir}-${this.castAnimFrame}`;
        if (this.textures.exists(key)) this.player.setTexture(key);
      } else {
        // Cast animation done → show fishing overlay
        this.fishingPhase = 'cast';
        this.fishingTimer = 0;
        this.fishingOverlay.setVisible(true);
        this.fishingText.setText(guided?'Watch the float':'CASTING...');
        this.line?.water(false);
        this.fishingMarker.setVisible(false);
        this.fishingZone.setVisible(false);
      }
      return;
    }

    if (this.fishingPhase === 'cast') {
      if (this.fishingTimer > (guided?200:800)) {
        this.fishingPhase = 'wait';
        this.fishingTimer = 0;
        if (!guided) this.fishingText.setText('Waiting...');
      }
    } else if (this.fishingPhase === 'wait') {
      // Bobbing dots animation
      const dots = '.'.repeat(Math.floor(this.fishingTimer / 400) % 4);
      if (!guided) this.fishingText.setText(`Waiting${dots}`);

      if (this.fishingTimer >= this.fishingBiteTime) {
        this.fishingPhase = 'bite';
        this.glintHook = glint(false);
        if (this.hookedFish) sight(journal(this.registry), HOME, this.hookedFish.textureKey);
        if (guided) {
          this.fishingTimer=0;
          this.line?.water(true);
          this.fishingText.setText(MobileInput.IS_MOBILE?'Bite!  Tap HOOK':'Bite!  SPACE to hook');
          this.mobileInput?.setActionLabel('HOOK');
          this.reelHint.setVisible(false);
        } else this.showReel(false);
      }

      // Player can cancel during wait
      if (!guided && spaceJustDown) {
        this.endFishing();
        return;
      }
    } else if (guided && this.fishingPhase==='bite') {
      // The first fish holds until the player actually sets the hook.
      if (spaceJustDown) this.showReel(true);
    } else if (this.fishingPhase==='reel' || this.fishingPhase==='bite') {
      // Move marker back and forth
      const {speed,half,timeout}=reelRules(guided);
      this.fishingMarkerX += this.fishingMarkerDir * speed * (delta / 1000);
      if (this.fishingMarkerX > 240) { this.fishingMarkerX = 240; this.fishingMarkerDir = -1; }
      if (this.fishingMarkerX < -240) { this.fishingMarkerX = -240; this.fishingMarkerDir = 1; }
      this.fishingMarker.setX(this.fishingMarkerX);

      if (this.fishingTimer > timeout || spaceJustDown) {
        if (guided) {
          this.mobileInput?.setEnabled(false);
          this.line?.dispose();
          this.line=undefined;
        }
        this.reelHint.setVisible(false);
        this.fishingBar.setVisible(false);
      }
      if (this.fishingTimer > timeout) {
        this.fishingPhase = 'done';
        this.fishingTimer = 0;
        this.fishingText.setText(guided?'Cast again!':'It got away...');
        this.fishingMarker.setVisible(false);
        this.fishingZone.setVisible(false);
        this.time.delayedCall(1200, () => this.endFishing());
        return;
      }

      // SPACE = attempt to reel
      if (spaceJustDown) {
        this.fishingMarker.setVisible(false);
        this.fishingZone.setVisible(false);

        // Check if marker is in the green zone
        const markerX = this.fishingMarkerX;
        const zoneX = this.fishingZone.x;
        const inZone = Math.abs(markerX - zoneX) < half;
        if (guided && inZone && this.hookedFish) {
          this.fishingPhase='done';
          this.fishingOverlay.setVisible(false);
          this.mobileInput?.setEnabled(false);
          this.keepFirst=this.registry.get('party').length<6;
          this.blockActionUntil=this.time.now+180;
          for (const key of [this.oneKey,this.twoKey,this.cursors.left!,this.cursors.right!]) Phaser.Input.Keyboard.JustDown(key);
          this.haul=catchChoice(this,this.hookedFish,this.fishingRolledLevel,this.glintHook,
            this.keepFirst,this.keepFirst,keep=>this.resolveHaul(keep));
          return;
        }

        if (inZone && this.hookedFish) {
          // Great timing! Chance of direct catch vs battle
          const directCatchRoll = Math.random();
          const perfectHit = Math.abs(markerX - zoneX) < 15;
          const fish = this.hookedFish; // capture ref for delayed callbacks

          if (perfectHit && directCatchRoll < 0.30) {
            // Direct catch! (30% on perfect)
            this.fishingPhase = 'done';
            this.fishingText.setText(`Caught ${fish.name}!`);
            this.time.delayedCall(1500, () => {
              if (!this.scene.isActive()) return;
              this.endFishing();
              this.addCaughtFish(fish);
            });
          } else {
            // Battle!
            this.fishingPhase = 'done';
            this.fishingText.setText(`${fish.name} fights back!`);
            this.time.delayedCall(1200, () => {
              if (!this.scene.isActive()) return;
              this.endFishing();
              this.triggerFishBattle(fish);
            });
          }
        } else {
          // Missed the zone
          this.fishingPhase = 'done';
          this.fishingText.setText(guided?'Outside the stripes. Cast again!':'Missed! It got away...');
          this.time.delayedCall(1200, () => this.endFishing());
        }
      }
    }
    // 'done' phase: just wait for delayed calls
  }

  // Until the decision, Continue restores the fishing spot with no award.
  // Consume the panel before touching inventory so two taps cannot award twice.
  private resolveHaul(keep:boolean) {
    if (!this.haul || !this.hookedFish || this.time.now<this.blockActionUntil) return;
    const party:FishInstance[]=this.registry.get('party');
    if (keep && party.length>=6) return;
    this.haul.panel.destroy();
    this.haul=undefined;
    this.endFishing();
    this.blockActionUntil=this.time.now+300;
    this.registry.remove('lesson');
    this.addCaughtFish(this.hookedFish,keep?'keep':'release');
    if (!this.enemies.length) this.spawnEnemies();
    this.notice(this.hookedFish.name+(keep?' joined!':' released!')+
      (MobileInput.IS_MOBILE ? '  •  Tap SHIP to sail' : '  •  P to sail'));
  }

  private endFishing() {
    this.line?.dispose();
    this.line=undefined;
    this.shipButton?.setVisible(true);
    this.isFishing = false;
    this.fishingPhase = 'cast';
    this.fishingTimer = 0;
    this.fishingOverlay.setVisible(false);
    this.mobileInput?.showContextButtons('overworld');
    this.mobileInput?.setEnabled(true);
  }

  private addCaughtFish(fishData: FishSpriteData, choice?:'keep'|'release') {
    const party = (this.registry.get('party') as FishInstance[]) || [];
    catalog(journal(this.registry), HOME, {speciesId:fishData.textureKey,level:this.fishingRolledLevel,glint:this.glintHook},party);
    this.registry.inc('fishCaughtTotal',1);
    if (choice==='release') {
      saveFromScene(this,this.player,true,this.playtime);
      return;
    }
    if (party.length >= 6) {
      saveFromScene(this,this.player,true,this.playtime);
      this.openDialogue([`${fishData.name} was caught!`, 'But your party is full...', 'It swam away.']);
      return;
    }

    const level = this.fishingRolledLevel;
    const newFish: FishInstance = {
      uid: `fish_${Date.now()}`,
      glint: this.glintHook,
      speciesId: fishData.textureKey, // use texture key as species ID for sprite lookup
      nickname: fishData.name,
      level,
      xp: 0,
      currentHp: fishData.baseHP,
      maxHp: fishData.baseHP,
      moves: fishData.suggestedMoves.slice(0, 2),
      iv: {
        hp: 5 + Math.floor(Math.random() * 10),
        attack: 5 + Math.floor(Math.random() * 10),
        defense: 5 + Math.floor(Math.random() * 10),
        speed: 5 + Math.floor(Math.random() * 10),
      },
    };

    party.push(newFish);
    this.registry.set('party', party);
    saveFromScene(this, this.player, true, this.playtime);
    if (!choice) this.showCatchOverlay(fishData, level);
  }

  /** Show a "CAUGHT!" overlay with fish sprite, name, type, level, rarity */
  private showCatchOverlay(fishData: FishSpriteData, level: number) {
    const W = this.scale.width, H = this.scale.height;
    const container = this.add.container(W / 2, H / 2).setDepth(30);

    // Darken background
    const ov = this.add.rectangle(0, 0, W, H, 0x000000, 0.6);
    container.add(ov);

    // Wood panel
    const pw = 380, ph = 300;
    const { container: panel } = createWoodPanel(this, 0, 0, pw, ph);
    addPanelHeader(this, panel, pw, ph, this.glintHook ? 'GLINT!' : 'CAUGHT!', { fontSize: '28px' });
    const hint = MobileInput.IS_MOBILE ? 'TAP to continue' : '[SPACE] continue';
    addPanelFooter(this, panel, pw, ph, hint);
    addCornerRivets(this, panel, pw, ph);
    container.add(panel);

    // Fish sprite
    const texKey = fishData.textureKey;
    if (this.textures.exists(texKey)) {
      const img = this.add.image(0, -40, texKey).setDisplaySize(96, 84);
      container.add(img);
      if (this.glintHook) markGlint(this,img,container);
      // Gentle bob animation
      this.tweens.add({ targets: img, y: -46, duration: 800, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    }

    // Fish name
    container.add(this.add.text(0, 30, fishData.name.toUpperCase(), {
      fontFamily: 'PixelPirate, monospace', fontSize: '24px',
      color: '#ffe066', stroke: '#000000', strokeThickness: 3,
    }).setOrigin(0.5));

    // Type + Level
    const typeText = fishData.type ?? '???';
    container.add(this.add.text(0, 62, `${typeText.toUpperCase()}   Lv ${level}`, {
      fontFamily: 'PokemonDP, monospace', fontSize: '18px',
      color: '#f0e8d8', stroke: '#000000', strokeThickness: 2,
    }).setOrigin(0.5));

    // Rarity (from species data if available)
    const species = FISH_SPECIES.find(s => {
      if (s.spriteGrid !== undefined && s.spriteIndex !== undefined) {
        return `fish-${s.spriteGrid}-${String(s.spriteIndex).padStart(2, '0')}` === texKey;
      }
      return false;
    });
    const rarityText = species?.rarity === 'rare' ? 'RARE' : species?.rarity === 'uncommon' ? 'UNCOMMON' : 'COMMON';
    const rarityColor = species?.rarity === 'rare' ? '#ffe066' : species?.rarity === 'uncommon' ? '#aaccff' : '#cccccc';
    container.add(this.add.text(0, 88, rarityText, {
      fontFamily: 'PokemonDP, monospace', fontSize: '14px',
      color: rarityColor, stroke: '#000000', strokeThickness: 2,
    }).setOrigin(0.5));

    // Dismiss on SPACE or tap
    const dismiss = () => {
      this.input.off('pointerdown', dismiss);
      spaceCheck.remove();
      container.destroy();
      const party = (this.registry.get('party') as FishInstance[]) || [];
      this.openDialogue([`${fishData.name} joined your crew!`, `Party: ${party.length}/6`]);
    };

    this.input.once('pointerdown', dismiss);
    const spaceCheck = this.time.addEvent({
      delay: 100, loop: true,
      callback: () => {
        if (this.spaceKey.isDown) {
          dismiss();
        }
      },
    });
  }

  private triggerFishBattle(fishData: FishSpriteData) {
    this.battlePending = true;
    const level = this.fishingRolledLevel;

    const wildFish: FishInstance = {
      uid: `wild_${Date.now()}`,
      glint: this.glintHook,
      speciesId: fishData.textureKey,
      nickname: fishData.name,
      level,
      xp: 0,
      currentHp: fishData.baseHP,
      maxHp: fishData.baseHP,
      moves: fishData.suggestedMoves.slice(0, 2),
      iv: {
        hp: 5 + Math.floor(Math.random() * 8),
        attack: 5 + Math.floor(Math.random() * 8),
        defense: 5 + Math.floor(Math.random() * 8),
        speed: 5 + Math.floor(Math.random() * 8),
      },
    };

    playSfx(this, 'sfx-battle-intro', { volume: 0.4 });
    this.cameras.main.fadeOut(350, 0, 0, 0);
    this.cameras.main.once('camerafadeoutcomplete', () => {
      this.scene.launch('Battle', {
        enemyName: fishData.name,
        enemyParty: [wildFish],
        returnScene: 'Beach',
        isWildFish: true,
        fishSpriteData: fishData,
      });
      this.scene.bringToTop('Battle');
      this.scene.pause();
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // SCENE TRANSITIONS
  // ═══════════════════════════════════════════════════════════════════════════
  private goToBeach2() {
    if (this.sailTransitioning) return;
    this.sailTransitioning = true;
    this.player.setVelocity(0, 0);
    this.cameras.main.fadeOut(400, 0, 0, 0);
    this.cameras.main.once('camerafadeoutcomplete', () => {
      this.scene.start('Beach2', { from: 'left' });
    });
  }

  private goToBeach3() {
    if (this.sailTransitioning) return;
    this.sailTransitioning = true;
    this.player.setVelocity(0, 0);
    this.cameras.main.fadeOut(400, 0, 0, 0);
    this.cameras.main.once('camerafadeoutcomplete', () => {
      this.scene.start('Beach3', { from: 'right' });
    });
  }

  private sailToSea() {
    if (this.sailTransitioning) return;
    this.sailTransitioning = true;
    this.player.setVelocity(0, 0);
    this.registry.set('playtime', this.playtime);
    saveFromScene(this, this.player, this.starterPicked, this.playtime);
    this.mobileInput?.setEnabled(false);
    this.time.delayedCall(100, () => {
      this.cameras.main.fadeOut(500, 0, 0, 0);
      this.cameras.main.once('camerafadeoutcomplete', () => {
        this.scene.start('Sailing', { fromReef: false });
      });
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // SHIP SELECTION UI
  // ═══════════════════════════════════════════════════════════════════════════
  private createShipSelectionUI() {
    this.shipOverlay = this.add.container(0,0).setDepth(1000);
    if (!this.registry.has('selectedShip')) {
      this.registry.set('selectedShip', 0);
    }
    if (!this.registry.has('fishCaughtTotal')) {
      this.registry.set('fishCaughtTotal', 0);
    }

    this.shipOverlay.setVisible(false);
  }

  private toggleShipSelection() {
    if (!this.shipOpen && (this.starterPickerOpen || this.sailTransitioning || this.battlePending ||
      this.isFishing || this.invOpen || this.teamOpen || this.dlgOpen || this.talkOpen || this.isPickingUp)) return;
    this.shipOpen = !this.shipOpen;
    this.shipOverlay.setVisible(this.shipOpen);
    this.shipButton?.setVisible(!this.shipOpen);
    this.mobileInput?.setEnabled(!this.shipOpen);
    if (this.shipOpen) {
      this.player.setVelocity(0, 0);
      const selected = this.registry.get('selectedShip') as number || 0;
      this.shipCursor = Math.max(0,SHIPS.findIndex(ship=>ship.spriteIndex===selected));
      this.shipPage = Math.floor(this.shipCursor / PER_PAGE);
      this.refreshShipCards();
    }
    this.mobileBackBtn?.setVisible(this.invOpen || this.teamOpen);
  }

  private refreshShipCards() {
    drawFleet(this,this.shipOverlay,{
      page:this.shipPage, cursor:this.shipCursor, equipped:this.registry.get('selectedShip') ?? 0,
      catches:this.registry.get('fishCaughtTotal') ?? 0, requirement:getUnlockRequirement,
      close:()=>this.toggleShipSelection(),
      choose:index=>{this.shipCursor=index;this.refreshShipCards();},
      turn:step=>{
        this.shipPage=Phaser.Math.Wrap(this.shipPage+step,0,PAGES);
        this.shipCursor=this.shipPage*PER_PAGE;
        this.refreshShipCards();
      },
      depart:()=>this.departOnSelectedShip(),
    });
  }

  private tickShipSelection(spaceJustDown: boolean) {
    const totalShips = SHIPS.length;
    const totalPages = PAGES;

    if (Phaser.Input.Keyboard.JustDown(this.escKey)) {
      this.toggleShipSelection();
      return;
    }

    if (Phaser.Input.Keyboard.JustDown(this.wasd.A) || Phaser.Input.Keyboard.JustDown(this.cursors.left!)) {
      if (this.shipCursor > 0) {
        this.shipCursor--;
        const newPage = Math.floor(this.shipCursor / PER_PAGE);
        if (newPage !== this.shipPage) this.shipPage = newPage;
        this.refreshShipCards();
      }
    }

    if (Phaser.Input.Keyboard.JustDown(this.wasd.D) || Phaser.Input.Keyboard.JustDown(this.cursors.right!)) {
      if (this.shipCursor < totalShips - 1) {
        this.shipCursor++;
        const newPage = Math.floor(this.shipCursor / PER_PAGE);
        if (newPage !== this.shipPage) this.shipPage = newPage;
        this.refreshShipCards();
      }
    }

    if (Phaser.Input.Keyboard.JustDown(this.wasd.W) || Phaser.Input.Keyboard.JustDown(this.cursors.up!)) {
      if (this.shipPage > 0) {
        this.shipPage--;
        this.shipCursor = this.shipPage * PER_PAGE;
        this.refreshShipCards();
      }
    }

    if (Phaser.Input.Keyboard.JustDown(this.wasd.S) || Phaser.Input.Keyboard.JustDown(this.cursors.down!)) {
      if (this.shipPage < totalPages - 1) {
        this.shipPage++;
        this.shipCursor = Math.min(this.shipPage * PER_PAGE, totalShips - 1);
        this.refreshShipCards();
      }
    }

    if (spaceJustDown) this.departOnSelectedShip();
  }

  private departOnSelectedShip() {
    if (!this.shipOpen || this.sailTransitioning) return;
    const ship = SHIPS[this.shipCursor];
    if (!ship) return;
    this.toggleShipSelection();
    if (!isShipUnlocked(ship.spriteIndex, this.registry.get('fishCaughtTotal') ?? 0)) {
      this.openDialogue([`Catch ${getUnlockRequirement(ship.spriteIndex)} fish to unlock ${ship.name}.`]);
      return;
    }
    this.ensureCrew();
    this.leaveLesson();
    this.registry.set('selectedShip', ship.spriteIndex);
    this.sailToSea();
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // DEPTH SORT
  // ═══════════════════════════════════════════════════════════════════════════
  private depthSort() {
    if (!this.player) return;
    // Objects with higher y appear in front — use FEET position for player
    const playerFeetY = this.player.y + 16;
    const d = 4 + playerFeetY * 0.001;
    this.player.setDepth(d);
    this.shadow?.setDepth(d - 0.1);

    // Captain NPC depth sorting
    if (this.captainContainer) {
      const cd = 4 + this.captainContainer.y * 0.001;
      this.captainContainer.setDepth(cd);
    }

    // Fisherman NPC depth sorting
    if (this.fishermanContainer) {
      const fd = 4 + this.fishermanContainer.y * 0.001;
      this.fishermanContainer.setDepth(fd);
    }

    // Ground items
    if (this.groundItems) {
      for (const item of this.groundItems) {
        if (!item.collected) {
          // The bottle rests on the crate stack. Its pickup point stays
          // in reach from both open sides, including old saved positions.
          item.container.setDepth(item.id==='bottle' ? 4.42 : 4 + item.y * 0.001);
        }
      }
    }

    // Enemies
    if (this.enemies) {
      for (const enemy of this.enemies) {
        if (!enemy.defeated) {
          enemy.container.setDepth(4 + enemy.y * 0.001);
        }
      }
    }

    // Chest
    if (!this.starterPicked && this.chestContainer) {
      this.chestContainer.setDepth(4 + this.chestY * 0.001);
    }
  }
}
