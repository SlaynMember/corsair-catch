import MobileInput from '../systems/MobileInput';

/** Stage two only waits for the title art. The menu warms the first beach. */
export default class BootScene extends Phaser.Scene {
  private ready = false;
  private pirate!: Phaser.GameObjects.Image;
  private barFill!: Phaser.GameObjects.Graphics;
  private loadText!: Phaser.GameObjects.Text;
  private pctText!: Phaser.GameObjects.Text;
  private frameIndex = 0;
  private frameTimer = 0;

  // Bar layout
  private readonly BAR_WIDTH = 480;
  private readonly BAR_HEIGHT = 28;
  private readonly BAR_X: number = 0; // set in create
  private readonly BAR_Y: number = 0;

  constructor() {
    super({ key: 'Boot' });
  }

  create() {
    const cx = this.cameras.main.centerX;
    const cy = this.cameras.main.centerY;

    // -- Sunset gradient background (matches game palette) --
    const bg = this.add.graphics();
    const h = this.cameras.main.height;
    const w = this.cameras.main.width;
    const topColor = Phaser.Display.Color.HexStringToColor('#E07856');
    const botColor = Phaser.Display.Color.HexStringToColor('#FFD59E');
    for (let y = 0; y < h; y++) {
      const t = y / h;
      const r = Phaser.Math.Linear(topColor.red, botColor.red, t);
      const g = Phaser.Math.Linear(topColor.green, botColor.green, t);
      const b = Phaser.Math.Linear(topColor.blue, botColor.blue, t);
      bg.fillStyle(Phaser.Display.Color.GetColor(r, g, b), 1);
      bg.fillRect(0, y, w, 1);
    }

    // -- "LOADING" title in PiratesBay --
    this.loadText = this.add.text(cx, cy - 60, 'LOADING', {
      fontFamily: 'PiratesBay, serif',
      fontSize: '42px',
      color: '#F0E8D8',
      stroke: '#2C1011',
      strokeThickness: 4,
    }).setOrigin(0.5);

    // -- Wooden bar frame (outer) --
    const barX = cx - this.BAR_WIDTH / 2;
    const barY = cy;
    (this as any)._barX = barX;
    (this as any)._barY = barY;

    const frame = this.add.graphics();
    // Outer dark wood border
    frame.fillStyle(0x2C1011, 1);
    frame.fillRoundedRect(barX - 6, barY - 6, this.BAR_WIDTH + 12, this.BAR_HEIGHT + 12, 6);
    // Inner wood frame
    frame.fillStyle(0x8B6B4D, 1);
    frame.fillRoundedRect(barX - 3, barY - 3, this.BAR_WIDTH + 6, this.BAR_HEIGHT + 6, 4);
    // Bar background (dark interior)
    frame.fillStyle(0x402728, 1);
    frame.fillRoundedRect(barX, barY, this.BAR_WIDTH, this.BAR_HEIGHT, 3);

    // -- Gold fill bar (will be redrawn on progress) --
    this.barFill = this.add.graphics();

    // -- Percentage text --
    this.pctText = this.add.text(cx, barY + this.BAR_HEIGHT + 24, '0%', {
      fontFamily: 'PokemonDP, monospace',
      fontSize: '20px',
      color: '#F0E8D8',
      stroke: '#2C1011',
      strokeThickness: 3,
    }).setOrigin(0.5);

    // -- Pirate sprite (running east across the bar) --
    this.pirate = this.add.image(barX - 20, barY - 16, 'pirate-run-east-0')
      .setScale(2)
      .setOrigin(0.5, 1);

    // A full sheet is 11,008 px wide and roughly 200 MB uncompressed.
    const renderer = this.game.renderer;
    const canAnimate = !MobileInput.IS_MOBILE &&
      (!(renderer instanceof Phaser.Renderer.WebGL.WebGLRenderer) || renderer.getMaxTextureSize() >= 11008);
    if (canAnimate) {
      this.load.spritesheet('wave-sheet', '/backgrounds/wave-sheet.jpg', {
        frameWidth: 1376, frameHeight: 768,
      });
    } else {
      this.load.image('bg-menu', '/backgrounds/menu-bg.png');
    }
    this.load.on('progress', this.updateBar, this);
    this.load.once('complete', () => this.scene.start('MainMenu'));
    this.events.once('shutdown', () => { this.ready = false; });
    this.load.start();
    this.ready = true;
  }

  update(_time: number, delta: number) {
    if (!this.ready) return;
    // Animate pirate run cycle (4 frames, ~150ms per frame)
    this.frameTimer += delta;
    if (this.frameTimer >= 150) {
      this.frameTimer = 0;
      this.frameIndex = (this.frameIndex + 1) % 4;
      const key = `pirate-run-east-${this.frameIndex}`;
      if (this.textures.exists(key)) {
        this.pirate.setTexture(key);
      }
    }
  }

  private updateBar(value: number) {
    const barX = (this as any)._barX as number;
    const barY = (this as any)._barY as number;
    const fillWidth = Math.floor(this.BAR_WIDTH * value);

    this.barFill.clear();
    if (fillWidth > 0) {
      // Gold fill gradient effect
      this.barFill.fillStyle(0xFFE066, 1);
      this.barFill.fillRoundedRect(barX, barY, fillWidth, this.BAR_HEIGHT, 3);
      // Bright highlight line on top
      this.barFill.fillStyle(0xFFF4B0, 0.6);
      this.barFill.fillRect(barX + 2, barY + 2, fillWidth - 4, 4);
    }

    // Move pirate across the bar
    this.pirate.x = barX - 20 + (this.BAR_WIDTH + 40) * value;

    // Update percentage
    this.pctText.setText(`${Math.floor(value * 100)}%`);
  }
}
