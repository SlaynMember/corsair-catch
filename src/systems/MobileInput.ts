/**
 * Touch controls shared by the beach, fishing and sailing scenes. The controls
 * are HTML overlays rather than scaled canvas objects: a thumb-sized 56 CSS px
 * target stays thumb-sized even when the fixed 1280x720 world is letterboxed.
 * Desktop input and the game's logical coordinates are unchanged.
 */
type InputContext = 'overworld' | 'battle' | 'fishing' | 'dialogue' | 'sailing' | 'menu';

const LABELS: Record<InputContext, string> = {
  overworld: 'ACT', battle: 'OK', fishing: 'REEL',
  dialogue: 'OK', sailing: 'DOCK', menu: 'ACT',
};

export default class MobileInput {
  static readonly IS_MOBILE =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(pointer: coarse)').matches ||
      (('ontouchstart' in window || navigator.maxTouchPoints > 0) &&
       window.innerWidth <= 1024));

  private readonly scene: Phaser.Scene;
  private overlay: HTMLDivElement | null = null;
  private stick: HTMLDivElement | null = null;
  private thumb: HTMLDivElement | null = null;
  private action: HTMLButtonElement | null = null;
  private back: HTMLButtonElement | null = null;
  private boost: HTMLButtonElement | null = null;
  private movement = { x: 0, y: 0 };
  private stickId: number | null = null;
  private actionPending = false;
  private backPending = false;
  private boostId: number | null = null;
  private context: InputContext = 'overworld';
  private enabled = true;
  private suspended = false;
  private destroyed = false;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    if (!MobileInput.IS_MOBILE) return;
    const host = document.getElementById('game-shell');
    if (!host) return;

    const overlay = document.createElement('div');
    overlay.className = 'mobile-controls';
    overlay.setAttribute('aria-label', 'Touch game controls');
    this.overlay = overlay;

    const stick = document.createElement('div');
    stick.className = 'mobile-stick';
    stick.setAttribute('role', 'group');
    stick.setAttribute('aria-label', 'Movement joystick');
    const thumb = document.createElement('div');
    thumb.className = 'mobile-stick-thumb';
    stick.append(thumb);
    this.stick = stick;
    this.thumb = thumb;

    this.action = this.makeButton('mobile-act', 'ACT', 'Interact');
    this.back = this.makeButton('mobile-back', 'MENU', 'Pause or go back');
    this.boost = this.makeButton('mobile-boost', 'BOOST', 'Hold to boost');
    const actions = document.createElement('div');
    actions.className = 'mobile-actions';
    actions.append(this.back, this.boost, this.action);
    overlay.append(stick, actions);
    host.append(overlay);

    stick.addEventListener('pointerdown', this.onStickDown);
    stick.addEventListener('pointermove', this.onStickMove);
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      stick.addEventListener(event, this.onStickEnd);
      this.boost.addEventListener(event, this.onBoostEnd);
    }
    this.action.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      if (this.canInput()) this.actionPending = true;
    });
    this.back.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      if (this.canInput()) this.backPending = true;
    });
    // Accessibility: a keyboard-activated HTML button has click detail 0.
    this.action.addEventListener('click', (event) => {
      if (event.detail === 0 && this.canInput()) this.actionPending = true;
    });
    this.back.addEventListener('click', (event) => {
      if (event.detail === 0 && this.canInput()) this.backPending = true;
    });
    this.boost.addEventListener('pointerdown', this.onBoostDown);

    window.addEventListener('blur', this.reset);
    document.addEventListener('visibilitychange', this.onVisibility);
    scene.events.on('pause', this.suspend);
    scene.events.on('sleep', this.suspend);
    scene.events.on('resume', this.unsuspend);
    scene.events.on('wake', this.unsuspend);
    this.refresh();
  }

  getMovementVector(): { x: number; y: number } {
    return this.movement;
  }

  /** Latches even a quick tap released between two Phaser ticks. */
  isActionJustDown(): boolean {
    const pending = this.canInput() && this.actionPending;
    this.actionPending = false;
    return pending;
  }

  isBackJustDown(): boolean {
    const pending = this.canInput() && this.backPending;
    this.backPending = false;
    return pending;
  }

  isBoostHeld(): boolean {
    return this.canInput() && this.boostId !== null;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.reset();
    this.refresh();
  }

  showContextButtons(context: InputContext): void {
    if (context === this.context) return;
    this.context = context;
    this.reset();
    this.refresh();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.reset();
    if (!this.overlay) return;
    window.removeEventListener('blur', this.reset);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.scene.events.off('pause', this.suspend);
    this.scene.events.off('sleep', this.suspend);
    this.scene.events.off('resume', this.unsuspend);
    this.scene.events.off('wake', this.unsuspend);
    this.overlay.remove();
    this.overlay = null;
  }

  private makeButton(cssClass: string, label: string, aria: string): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `mobile-control ${cssClass}`;
    button.textContent = label;
    button.setAttribute('aria-label', aria);
    return button;
  }

  private canInput(): boolean {
    return this.enabled && !this.suspended && !this.destroyed;
  }

  private refresh(): void {
    if (!this.overlay || !this.stick || !this.action || !this.back || !this.boost) return;
    const active = this.canInput() && this.context !== 'battle';
    const moving = this.context === 'overworld' || this.context === 'sailing';
    this.overlay.hidden = !active;
    this.stick.hidden = !moving;
    this.action.hidden = this.context === 'menu';
    this.action.textContent = LABELS[this.context];
    this.action.setAttribute('aria-label', LABELS[this.context]);
    this.back.textContent = this.context === 'overworld' ? 'MENU' : 'BACK';
    this.boost.hidden = this.context !== 'sailing';
  }

  private suspend = (): void => {
    this.suspended = true;
    this.reset();
    this.refresh();
  };

  private unsuspend = (): void => {
    this.suspended = false;
    this.refresh();
  };

  private onVisibility = (): void => {
    if (document.hidden) this.reset();
  };

  private reset = (): void => {
    const stickId = this.stickId;
    const boostId = this.boostId;
    this.stickId = null;
    this.boostId = null;
    this.actionPending = false;
    this.backPending = false;
    this.movement = { x: 0, y: 0 };
    this.setThumb(0, 0);
    this.boost?.classList.remove('pressed');
    if (stickId !== null && this.stick?.hasPointerCapture(stickId)) this.stick.releasePointerCapture(stickId);
    if (boostId !== null && this.boost?.hasPointerCapture(boostId)) this.boost.releasePointerCapture(boostId);
  };

  private onStickDown = (event: PointerEvent): void => {
    if (!this.canInput() || this.stickId !== null || !this.stick) return;
    event.preventDefault();
    this.stickId = event.pointerId;
    this.stick.setPointerCapture(event.pointerId);
    this.updateStick(event);
  };

  private onStickMove = (event: PointerEvent): void => {
    if (event.pointerId !== this.stickId || !this.canInput()) return;
    event.preventDefault();
    this.updateStick(event);
  };

  private onStickEnd = (event: PointerEvent): void => {
    if (event.pointerId !== this.stickId) return;
    this.stickId = null;
    this.movement = { x: 0, y: 0 };
    this.setThumb(0, 0);
  };

  private updateStick(event: PointerEvent): void {
    const bounds = this.stick!.getBoundingClientRect();
    const maximum = Math.max(1, bounds.width * 0.34);
    const dx = event.clientX - bounds.left - bounds.width / 2;
    const dy = event.clientY - bounds.top - bounds.height / 2;
    const distance = Math.hypot(dx, dy);
    const scale = distance > maximum ? maximum / distance : 1;
    this.setThumb(dx * scale, dy * scale);
    const magnitude = Math.max(0, Math.min(1, (distance / maximum - 0.15) / 0.85));
    this.movement = distance > 0
      ? { x: dx / distance * magnitude, y: dy / distance * magnitude }
      : { x: 0, y: 0 };
  }

  private setThumb(x: number, y: number): void {
    if (this.thumb) this.thumb.style.transform = `translate(calc(-50% + ${x}px), calc(-50% + ${y}px))`;
  }

  private onBoostDown = (event: PointerEvent): void => {
    if (!this.canInput() || this.context !== 'sailing' || this.boostId !== null || !this.boost) return;
    event.preventDefault();
    this.boostId = event.pointerId;
    this.boost.setPointerCapture(event.pointerId);
    this.boost.classList.add('pressed');
  };

  private onBoostEnd = (event: PointerEvent): void => {
    if (event.pointerId !== this.boostId) return;
    this.boostId = null;
    this.boost?.classList.remove('pressed');
  };
}
