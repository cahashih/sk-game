export type AudioMuteListener = (effectiveMuted: boolean, state: AudioGuardState) => void;

export interface AudioGuardState {
  userMuted: boolean;
  hidden: boolean;
  blurred: boolean;
  sdkPaused: boolean;
  adOpen: boolean;
}

export class AudioFocusGuard {
  private state: AudioGuardState = {
    userMuted: false,
    hidden: false,
    blurred: false,
    sdkPaused: false,
    adOpen: false,
  };

  private listeners = new Set<AudioMuteListener>();
  private cleanupFns: Array<() => void> = [];

  constructor(initialUserMuted = false) {
    this.state.userMuted = initialUserMuted;
    this.attachDomListeners();
  }

  private attachDomListeners(): void {
    if (typeof document !== 'undefined') {
      this.state.hidden = Boolean(document.hidden);
      const onVisibility = () => {
        const hidden = Boolean(document.hidden);
        if (!hidden && this.state.blurred && typeof document.hasFocus === 'function' && document.hasFocus()) {
          this.update({ hidden: false, blurred: false });
        } else {
          this.update({ hidden });
        }
      };
      const onUserInteract = () => {
        if (this.state.blurred && !document.hidden) {
          this.update({ blurred: false });
        }
      };
      document.addEventListener('visibilitychange', onVisibility);
      document.addEventListener('pointerdown', onUserInteract, { capture: true, passive: true });
      document.addEventListener('touchend', onUserInteract, { capture: true, passive: true });
      document.addEventListener('keydown', onUserInteract, { capture: true, passive: true });
      this.cleanupFns.push(() => {
        document.removeEventListener('visibilitychange', onVisibility);
        document.removeEventListener('pointerdown', onUserInteract, { capture: true });
        document.removeEventListener('touchend', onUserInteract, { capture: true });
        document.removeEventListener('keydown', onUserInteract, { capture: true });
      });
    }

    if (typeof window !== 'undefined') {
      const onBlur = () => this.update({ blurred: true });
      const onFocus = () => this.update({ blurred: false });
      const onPageHide = () => this.update({ hidden: true });
      const onPageShow = () => this.update({ hidden: false, blurred: false });

      window.addEventListener('blur', onBlur);
      window.addEventListener('focus', onFocus);
      window.addEventListener('pagehide', onPageHide);
      window.addEventListener('pageshow', onPageShow);

      this.cleanupFns.push(() => {
        window.removeEventListener('blur', onBlur);
        window.removeEventListener('focus', onFocus);
        window.removeEventListener('pagehide', onPageHide);
        window.removeEventListener('pageshow', onPageShow);
      });
    }
  }

  private update(patch: Partial<AudioGuardState>): void {
    const prevEffective = this.isEffectivelyMuted();
    this.state = { ...this.state, ...patch };
    const nextEffective = this.isEffectivelyMuted();
    if (prevEffective !== nextEffective || 'userMuted' in patch) {
      this.emit();
    }
  }

  private emit(): void {
    const muted = this.isEffectivelyMuted();
    const snapshot = { ...this.state };
    for (const listener of this.listeners) {
      listener(muted, snapshot);
    }
  }

  public isEffectivelyMuted(): boolean {
    return (
      this.state.userMuted ||
      this.state.hidden ||
      this.state.blurred ||
      this.state.sdkPaused ||
      this.state.adOpen
    );
  }

  public isUserMuted(): boolean {
    return this.state.userMuted;
  }

  public isSystemPaused(): boolean {
    return this.state.hidden || this.state.blurred || this.state.sdkPaused || this.state.adOpen;
  }

  public setUserMuted(muted: boolean): void {
    this.update({ userMuted: muted });
  }

  public toggleUserMuted(): boolean {
    const next = !this.state.userMuted;
    this.update({ userMuted: next });
    return next;
  }

  public setSdkPaused(paused: boolean): void {
    this.update({ sdkPaused: paused });
  }

  public setAdOpen(open: boolean): void {
    this.update({ adOpen: open });
  }

  public subscribe(listener: AudioMuteListener): () => void {
    this.listeners.add(listener);
    listener(this.isEffectivelyMuted(), { ...this.state });
    return () => {
      this.listeners.delete(listener);
    };
  }

  public destroy(): void {
    for (const fn of this.cleanupFns) {
      fn();
    }
    this.cleanupFns = [];
    this.listeners.clear();
  }
}
