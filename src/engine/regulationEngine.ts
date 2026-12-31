import { HapticsController } from '../audio/haptics';
import { SensoryAudioEngine } from '../audio/sensoryAudio';
import {
  EngineSnapshot,
  ModeId,
  PaceStyle,
  REGULATION_MODES,
  RegulationPhase,
  RippleEcho,
} from '../types/regulation';

export interface RenderFrameState {
  time: number;
  mode: ModeId;
  phase: RegulationPhase;
  expansion: number; // 0..1 smoothed orb scale energy
  targetExpansion: number;
  velocity: number;
  dimness: number; // 0..1 interpolated OLED luminance factor
  pointerOffsetX: number; // normalized -1..1 offset from center
  pointerOffsetY: number;
  isHolding: boolean;
  isActive: boolean;
  phaseProgress: number; // 0..1
  scanProgress: number; // 0..1
  ripples: RippleEcho[];
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutSine(t: number): number {
  return -(Math.cos(Math.PI * t) - 1) / 2;
}

export class RegulationEngine {
  private audio: SensoryAudioEngine;
  private haptics: HapticsController;
  private onSnapshot: (snapshot: EngineSnapshot) => void;

  private mode: ModeId = 'downshift';
  private paceStyle: PaceStyle = 'touch';
  private phase: RegulationPhase = 'idle';

  private now = 0;
  private phaseElapsed = 0;
  private phaseDuration = 0;
  private lastPulseAt = -10;
  private isHolding = false;
  private guidedRunning = false;
  private exhaleStartExpansion = 1;
  private cycleCount = 0;

  // Somatic scan state
  private scanElapsed = 0;
  private scanStepIndex = 0;

  // Spring/visual state
  private expansion = 0.08;
  private targetExpansion = 0.08;
  private expansionVel = 0;
  private dimness = REGULATION_MODES.downshift.dimness;

  private targetPointerX = 0;
  private targetPointerY = 0;
  private pointerX = 0;
  private pointerY = 0;

  private rippleSeq = 1;
  private ripples: RippleEcho[] = [];
  private lastSnapshotEmit = -1;
  private lastSnapshotKey = '';

  public readonly renderState: RenderFrameState;

  constructor(
    audio: SensoryAudioEngine,
    haptics: HapticsController,
    onSnapshot: (snapshot: EngineSnapshot) => void,
  ) {
    this.audio = audio;
    this.haptics = haptics;
    this.onSnapshot = onSnapshot;

    this.renderState = {
      time: 0,
      mode: this.mode,
      phase: this.phase,
      expansion: this.expansion,
      targetExpansion: this.targetExpansion,
      velocity: 0,
      dimness: this.dimness,
      pointerOffsetX: 0,
      pointerOffsetY: 0,
      isHolding: false,
      isActive: false,
      phaseProgress: 0,
      scanProgress: 0,
      ripples: this.ripples,
    };
  }

  public addEcho(kind: RippleEcho['kind'], strength: number): void {
    this.ripples.push({
      id: this.rippleSeq++,
      bornAt: this.now,
      duration: kind === 'chime' ? 3.2 : kind === 'hold' ? 2.4 : 1.7,
      strength,
      xOffset: this.pointerX,
      yOffset: this.pointerY,
      kind,
    });
    if (this.ripples.length > 14) {
      this.ripples.shift();
    }
  }

  public setMode(nextMode: ModeId, silent = false): void {
    if (nextMode === this.mode) return;
    this.mode = nextMode;
    const cfg = REGULATION_MODES[nextMode];
    this.audio.setModeProfile(cfg.baseFrequency, cfg.dimness);
    this.resetCycle(false);
    if (!silent) {
      this.audio.unlock();
      this.audio.triggerModeCue();
      this.haptics.pulseModeSwitch();
    }
    this.emitSnapshot(true);
  }

  public setPaceStyle(style: PaceStyle): void {
    if (style === this.paceStyle) return;
    this.paceStyle = style;
    this.guidedRunning = false;
    this.isHolding = false;
    const cfg = REGULATION_MODES[this.mode];
    if (cfg.kind === 'breath') {
      this.resetCycle(false);
    }
    this.emitSnapshot(true);
  }

  public toggleGuided(): void {
    this.audio.unlock();
    const cfg = REGULATION_MODES[this.mode];
    if (cfg.kind === 'somatic') {
      if (this.phase === 'scan') {
        this.resetCycle(false);
      } else {
        this.startSomaticScan();
      }
      this.emitSnapshot(true);
      return;
    }

    if (this.guidedRunning) {
      this.guidedRunning = false;
      this.resetCycle(false);
    } else {
      this.guidedRunning = true;
      this.enterPhase('inhale', cfg.timings.inhale);
    }
    this.emitSnapshot(true);
  }

  public beginTouch(normX: number, normY: number): void {
    this.audio.unlock();
    this.targetPointerX = Math.max(-0.42, Math.min(0.42, normX));
    this.targetPointerY = Math.max(-0.42, Math.min(0.42, normY));

    const cfg = REGULATION_MODES[this.mode];

    // Somatic mode: tap starts/restarts scan; tapping again softly restarts only if complete
    if (cfg.kind === 'somatic') {
      if (this.phase === 'idle' || this.phase === 'complete') {
        this.startSomaticScan();
      } else {
        // Gentle acknowledgment ripple during active scan
        this.haptics.pulseModeSwitch();
        this.audio.triggerHeartbeat(0.32);
      }
      this.isHolding = true;
      this.emitSnapshot(true);
      return;
    }

    // Guided breath mode: tap starts or pauses hands-free cycle
    if (this.paceStyle === 'guided') {
      this.toggleGuided();
      return;
    }

    // Touch & hold breath mode
    this.isHolding = true;
    this.enterPhase('inhale', cfg.timings.inhale);
    this.emitSnapshot(true);
  }

  public moveTouch(normX: number, normY: number): void {
    if (!this.isHolding) return;
    this.targetPointerX = Math.max(-0.42, Math.min(0.42, normX));
    this.targetPointerY = Math.max(-0.42, Math.min(0.42, normY));
  }

  public endTouch(): void {
    this.isHolding = false;
    this.targetPointerX = 0;
    this.targetPointerY = 0;

    const cfg = REGULATION_MODES[this.mode];
    if (cfg.kind === 'somatic' || this.paceStyle === 'guided') {
      this.emitSnapshot(true);
      return;
    }

    if (this.phase === 'inhale' || this.phase === 'topUp' || this.phase === 'hold') {
      this.exhaleStartExpansion = Math.max(0.18, this.expansion);
      const scaledDuration = Math.max(
        1.6,
        cfg.timings.exhale * (0.45 + 0.55 * this.exhaleStartExpansion),
      );
      this.enterPhase('exhale', scaledDuration);
      this.emitSnapshot(true);
    }
  }

  public stopAll(): void {
    this.isHolding = false;
    this.guidedRunning = false;
    this.targetPointerX = 0;
    this.targetPointerY = 0;
    this.haptics.stop();
    this.resetCycle(false);
    this.emitSnapshot(true);
  }

  private startSomaticScan(): void {
    const cfg = REGULATION_MODES[this.mode];
    this.phase = 'scan';
    this.scanElapsed = 0;
    this.scanStepIndex = 0;
    this.phaseElapsed = 0;
    this.phaseDuration = cfg.totalScanSeconds ?? 60;
    this.audio.triggerChime(1.0, 4.8);
    this.haptics.pulseChime();
  }

  private resetCycle(keepCount: boolean): void {
    this.phase = 'idle';
    this.phaseElapsed = 0;
    this.phaseDuration = 0;
    this.scanElapsed = 0;
    this.scanStepIndex = 0;
    if (!keepCount) this.cycleCount = 0;
  }

  private enterPhase(next: RegulationPhase, duration: number): void {
    this.phase = next;
    this.phaseElapsed = 0;
    this.phaseDuration = duration;
    this.lastPulseAt = this.now - 10;

    if (next === 'topUp') {
      this.audio.triggerTopUpCue();
      this.haptics.pulseTopUp();
    } else if (next === 'hold') {
      this.haptics.pulseHold();
      this.audio.triggerHeartbeat(0.5);
      this.lastPulseAt = this.now;
    } else if (next === 'exhale') {
      this.exhaleStartExpansion = Math.max(this.exhaleStartExpansion, this.expansion);
      this.haptics.pulseExhale(0);
      this.lastPulseAt = this.now;
    } else if (next === 'inhale') {
      this.haptics.pulseInhale(0.1);
      this.lastPulseAt = this.now;
    } else if (next === 'complete') {
      this.audio.triggerChime(1.25, 5.5);
      this.haptics.pulseChime();
    }
  }

  public step(rawDt: number): void {
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.now += dt;
    this.phaseElapsed += dt;

    const cfg = REGULATION_MODES[this.mode];
    const progress =
      this.phaseDuration > 0 ? Math.min(1, this.phaseElapsed / this.phaseDuration) : 0;

    // 1. State Machine & Sensory Triggers
    if (cfg.kind === 'somatic') {
      if (this.phase === 'scan') {
        this.scanElapsed = Math.min(cfg.totalScanSeconds ?? 60, this.scanElapsed + dt);
        const prompts = cfg.somaticPrompts ?? [];
        const stepSize = (cfg.totalScanSeconds ?? 60) / Math.max(1, prompts.length);
        const nextStepIdx = Math.min(
          prompts.length - 1,
          Math.floor(this.scanElapsed / stepSize),
        );

        if (nextStepIdx !== this.scanStepIndex) {
          this.scanStepIndex = nextStepIdx;
          const chimeRatio = [1.0, 1.06, 1.12, 1.19, 1.25][nextStepIdx % 5];
          this.audio.triggerChime(chimeRatio, 4.6);
          this.haptics.pulseChime();
        }

        // Calm slow background wave during somatic scan
        this.targetExpansion = 0.28 + Math.sin(this.now * 0.65) * 0.14;

        if (this.scanElapsed >= (cfg.totalScanSeconds ?? 60)) {
          this.enterPhase('complete', 0);
        }
      } else if (this.phase === 'complete') {
        this.targetExpansion = 0.14 + Math.sin(this.now * 0.5) * 0.04;
      } else {
        this.targetExpansion = 0.1 + Math.sin(this.now * 0.72) * 0.045;
      }
    } else {
      // Breath modes
      switch (this.phase) {
        case 'idle': {
          this.targetExpansion = 0.08 + Math.sin(this.now * 0.85) * 0.04;
          break;
        }
        case 'inhale': {
          const cap = cfg.timings.topUp > 0 ? 0.82 : 1.0;
          this.targetExpansion = cap * easeOutCubic(progress);

          // Accelerating gentle haptic pulses while expanding
          const interval = 0.72 - progress * 0.44;
          if (this.now - this.lastPulseAt >= interval) {
            this.lastPulseAt = this.now;
            this.haptics.pulseInhale(progress);
          }

          if (progress >= 1) {
            if (cfg.timings.topUp > 0) {
              this.enterPhase('topUp', cfg.timings.topUp);
            } else {
              this.enterPhase('hold', cfg.timings.hold);
            }
          }
          break;
        }
        case 'topUp': {
          this.targetExpansion = 0.82 + 0.18 * easeOutCubic(progress);
          if (progress >= 1) {
            this.enterPhase('hold', cfg.timings.hold);
          }
          break;
        }
        case 'hold': {
          this.targetExpansion = 0.985 + Math.sin(this.now * 2.2) * 0.015;

          // Steady slow heartbeat pulse during peak hold
          if (this.now - this.lastPulseAt >= 1.25) {
            this.lastPulseAt = this.now;
            this.haptics.pulseHold();
            this.audio.triggerHeartbeat(0.45);
          }

          // Only auto-advance in guided mode; in touch mode user holds until release
          if (this.paceStyle === 'guided' && this.guidedRunning && progress >= 1) {
            this.exhaleStartExpansion = 1;
            this.enterPhase('exhale', cfg.timings.exhale);
          }
          break;
        }
        case 'exhale': {
          this.targetExpansion = this.exhaleStartExpansion * (1 - easeInOutSine(progress));

          // Slowly fading exhale pulse
          const interval = 0.48 + progress * 0.65;
          if (progress < 0.88 && this.now - this.lastPulseAt >= interval) {
            this.lastPulseAt = this.now;
            this.haptics.pulseExhale(progress);
          }

          if (progress >= 1) {
            this.cycleCount += 1;
            if (cfg.timings.bottomHold >= 1.0 || (this.paceStyle === 'guided' && this.guidedRunning)) {
              this.enterPhase('bottomHold', Math.max(0.4, cfg.timings.bottomHold));
            } else {
              this.enterPhase('idle', 0);
            }
          }
          break;
        }
        case 'bottomHold': {
          this.targetExpansion = 0.04 + Math.sin(this.now * 1.1) * 0.015;
          if (progress >= 1) {
            if (this.paceStyle === 'guided' && this.guidedRunning) {
              this.enterPhase('inhale', cfg.timings.inhale);
            } else {
              this.enterPhase('idle', 0);
            }
          }
          break;
        }
      }
    }

    // 2. Smooth spring physics for expansion, dimness, and thumb pull
    const stiffness = this.phase === 'exhale' ? 14 : 22;
    const damping = this.phase === 'exhale' ? 6.8 : 8.2;
    const force = (this.targetExpansion - this.expansion) * stiffness;
    this.expansionVel += (force - this.expansionVel * damping) * dt;
    this.expansion = Math.max(0, Math.min(1.06, this.expansion + this.expansionVel * dt));

    // Interpolate OLED dimness gently when switching modes (especially into Drift)
    const dimRate = 1 - Math.exp(-dt * 2.2);
    this.dimness += (cfg.dimness - this.dimness) * dimRate;

    // Interpolate thumb pull offset
    const pullRate = 1 - Math.exp(-dt * (this.isHolding ? 9 : 4.2));
    this.pointerX += (this.targetPointerX - this.pointerX) * pullRate;
    this.pointerY += (this.targetPointerY - this.pointerY) * pullRate;

    // Prune finished ripple echoes
    if (this.ripples.length > 0) {
      this.ripples = this.ripples.filter((r) => this.now - r.bornAt < r.duration);
    }

    // 3. Drive continuous audio engine
    const isActive = this.phase !== 'idle';
    this.audio.update(this.expansion, this.phase, isActive);

    // 4. Populate high-frequency canvas state object
    this.renderState.time = this.now;
    this.renderState.mode = this.mode;
    this.renderState.phase = this.phase;
    this.renderState.expansion = this.expansion;
    this.renderState.targetExpansion = this.targetExpansion;
    this.renderState.velocity = this.expansionVel;
    this.renderState.dimness = this.dimness;
    this.renderState.pointerOffsetX = this.pointerX;
    this.renderState.pointerOffsetY = this.pointerY;
    this.renderState.isHolding = this.isHolding;
    this.renderState.isActive = isActive;
    this.renderState.phaseProgress = progress;
    this.renderState.scanProgress =
      cfg.kind === 'somatic' ? this.scanElapsed / Math.max(1, cfg.totalScanSeconds ?? 60) : 0;
    this.renderState.ripples = this.ripples;

    // 5. Emit React UI snapshot cleanly when state changes or ~8Hz for timers
    const shouldThrottle = this.now - this.lastSnapshotEmit >= 0.12;
    const key = `${this.mode}:${this.paceStyle}:${this.phase}:${this.scanStepIndex}:${this.isHolding}`;
    if (key !== this.lastSnapshotKey || (isActive && shouldThrottle)) {
      this.emitSnapshot(false);
    }
  }

  public getSnapshot(): EngineSnapshot {
    const cfg = REGULATION_MODES[this.mode];
    const progress =
      this.phaseDuration > 0 ? Math.min(1, this.phaseElapsed / this.phaseDuration) : 0;
    let phaseCue = '';
    let phaseSubCue = '';
    let remainingSeconds: number | null = null;

    if (cfg.kind === 'somatic') {
      const prompts = cfg.somaticPrompts ?? [];
      if (this.phase === 'idle') {
        phaseCue = 'Tap to begin';
        phaseSubCue = '60-second quiet scan';
      } else if (this.phase === 'scan') {
        const prompt = prompts[this.scanStepIndex] ?? prompts[0];
        phaseCue = prompt?.cue ?? 'Soften';
        phaseSubCue = prompt?.subCue ?? '';
        remainingSeconds = Math.max(0, Math.ceil((cfg.totalScanSeconds ?? 60) - this.scanElapsed));
      } else if (this.phase === 'complete') {
        phaseCue = 'Softened';
        phaseSubCue = 'Tap anytime to begin again';
      }
    } else {
      switch (this.phase) {
        case 'idle':
          phaseCue =
            this.paceStyle === 'touch' ? 'Hold anywhere' : 'Tap to begin';
          phaseSubCue = cfg.shortHint;
          break;
        case 'inhale':
          phaseCue = 'Inhale';
          phaseSubCue =
            this.paceStyle === 'touch'
              ? cfg.timings.topUp > 0
                ? 'Keep holding for a soft top-up'
                : 'Keep holding gently'
              : '';
          if (this.paceStyle === 'guided') {
            remainingSeconds = Math.max(1, Math.ceil(this.phaseDuration - this.phaseElapsed));
          }
          break;
        case 'topUp':
          phaseCue = 'Sip more air';
          phaseSubCue = 'Short second inhale';
          break;
        case 'hold':
          phaseCue = 'Hold';
          phaseSubCue =
            this.paceStyle === 'touch'
              ? 'Release when you are ready'
              : '';
          if (this.paceStyle === 'guided') {
            remainingSeconds = Math.max(1, Math.ceil(this.phaseDuration - this.phaseElapsed));
          }
          break;
        case 'exhale':
          phaseCue = 'Exhale';
          phaseSubCue = 'Let it drift all the way out';
          if (this.paceStyle === 'guided') {
            remainingSeconds = Math.max(1, Math.ceil(this.phaseDuration - this.phaseElapsed));
          }
          break;
        case 'bottomHold':
          phaseCue = 'Rest empty';
          phaseSubCue = this.paceStyle === 'touch' ? 'Hold again whenever ready' : '';
          if (this.paceStyle === 'guided') {
            remainingSeconds = Math.max(1, Math.ceil(this.phaseDuration - this.phaseElapsed));
          }
          break;
      }
    }

    return {
      mode: this.mode,
      paceStyle: this.paceStyle,
      phase: this.phase,
      phaseCue,
      phaseSubCue,
      phaseProgress: progress,
      expansion: this.expansion,
      dimness: this.dimness,
      isHolding: this.isHolding,
      isActive: this.phase !== 'idle',
      scanElapsed: this.scanElapsed,
      scanTotal: cfg.totalScanSeconds ?? 60,
      scanStepIndex: this.scanStepIndex,
      cycleCount: this.cycleCount,
      remainingSeconds,
    };
  }

  private emitSnapshot(force: boolean): void {
    const key = `${this.mode}:${this.paceStyle}:${this.phase}:${this.scanStepIndex}:${this.isHolding}`;
    if (!force && key === this.lastSnapshotKey && this.now - this.lastSnapshotEmit < 0.12) {
      return;
    }
    this.lastSnapshotKey = key;
    this.lastSnapshotEmit = this.now;
    this.onSnapshot(this.getSnapshot());
  }
}
