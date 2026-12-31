import { RippleEcho } from '../types/regulation';

export type EchoEmitter = (kind: RippleEcho['kind'], strength: number) => void;

/**
 * Decoupled haptic timeline controller.
 * Drives the Web Vibration API on supported devices while always emitting
 * synchronized echo pulses so non-haptic browsers still show tactile feedback.
 */
export class HapticsController {
  private enabled = true;
  private onEcho: EchoEmitter;
  public readonly supported: boolean;

  constructor(onEcho: EchoEmitter) {
    this.onEcho = onEcho;
    this.supported =
      typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled && this.supported) {
      try {
        navigator.vibrate(0);
      } catch {
        // Ignore vibrate cancel failures
      }
    }
  }

  private vibrate(pattern: number | number[]): void {
    if (!this.enabled || !this.supported) return;
    try {
      navigator.vibrate(pattern);
    } catch {
      // Some browsers reject vibrate outside active gesture windows
    }
  }

  public pulseInhale(progress: number): void {
    const duration = Math.round(7 + progress * 8);
    this.vibrate(duration);
    this.onEcho('inhale', 0.35 + progress * 0.45);
  }

  public pulseTopUp(): void {
    this.vibrate([14, 65, 18]);
    this.onEcho('inhale', 0.85);
  }

  public pulseHold(): void {
    // Slow steady heartbeat cadence for eyes-closed hold awareness
    this.vibrate([18, 105, 11]);
    this.onEcho('hold', 0.72);
  }

  public pulseExhale(progress: number): void {
    const fade = Math.max(0, 1 - progress);
    const duration = Math.round(6 + fade * 10);
    if (duration > 6) {
      this.vibrate(duration);
    }
    this.onEcho('exhale', 0.25 + fade * 0.45);
  }

  public pulseChime(): void {
    this.vibrate([22, 140, 14]);
    this.onEcho('chime', 0.95);
  }

  public pulseModeSwitch(): void {
    this.vibrate(10);
    this.onEcho('hold', 0.38);
  }

  public stop(): void {
    if (!this.supported) return;
    try {
      navigator.vibrate(0);
    } catch {
      // Ignore
    }
  }
}
