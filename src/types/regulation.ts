export type ModeId = 'downshift' | 'drift' | 'center' | 'unclench';

export type PaceStyle = 'touch' | 'guided';

export type RegulationPhase =
  | 'idle'
  | 'inhale'
  | 'topUp'
  | 'hold'
  | 'exhale'
  | 'bottomHold'
  | 'scan'
  | 'complete';

export interface BreathTimings {
  inhale: number;
  topUp: number;
  hold: number;
  exhale: number;
  bottomHold: number;
}

export interface SomaticPrompt {
  cue: string;
  subCue: string;
  duration: number;
}

export interface RegulationModeConfig {
  id: ModeId;
  label: string;
  shortHint: string;
  kind: 'breath' | 'somatic';
  baseFrequency: number;
  dimness: number; // 0..1 peak luminance multiplier
  timings: BreathTimings;
  somaticPrompts?: SomaticPrompt[];
  totalScanSeconds?: number;
}

export interface RippleEcho {
  id: number;
  bornAt: number; // seconds
  duration: number; // seconds
  strength: number; // 0..1
  xOffset: number; // normalized offset
  yOffset: number;
  kind: 'inhale' | 'hold' | 'exhale' | 'chime';
}

export interface EngineSnapshot {
  mode: ModeId;
  paceStyle: PaceStyle;
  phase: RegulationPhase;
  phaseCue: string;
  phaseSubCue: string;
  phaseProgress: number; // 0..1
  expansion: number; // 0..1 visual radius/energy
  dimness: number; // 0..1 current luminance factor
  isHolding: boolean;
  isActive: boolean;
  scanElapsed: number; // 0..60
  scanTotal: number; // 60
  scanStepIndex: number;
  cycleCount: number;
  remainingSeconds: number | null;
}

export interface UserPreferences {
  activeMode: ModeId;
  paceStyle: PaceStyle;
  audioEnabled: boolean;
  hapticsEnabled: boolean;
}

export const MODE_ORDER: ModeId[] = ['downshift', 'drift', 'center', 'unclench'];

export const REGULATION_MODES: Record<ModeId, RegulationModeConfig> = {
  downshift: {
    id: 'downshift',
    label: 'Downshift',
    shortHint: 'Double inhale · Long exhale',
    kind: 'breath',
    baseFrequency: 110, // A2 warm calm root
    dimness: 0.92,
    timings: {
      inhale: 2.2,
      topUp: 1.0,
      hold: 0.6,
      exhale: 6.0,
      bottomHold: 0.4,
    },
  },
  drift: {
    id: 'drift',
    label: 'Drift',
    shortHint: '4 · 7 · 8 bedside cadence',
    kind: 'breath',
    baseFrequency: 98, // G2 deeper nocturnal bed
    dimness: 0.46, // Ultra-dim true OLED bedside protection
    timings: {
      inhale: 4.0,
      topUp: 0,
      hold: 7.0,
      exhale: 8.0,
      bottomHold: 0.5,
    },
  },
  center: {
    id: 'center',
    label: 'Center',
    shortHint: '4 · 4 · 4 · 4 steady anchor',
    kind: 'breath',
    baseFrequency: 130.81, // C3 grounded clarity
    dimness: 0.88,
    timings: {
      inhale: 4.0,
      topUp: 0,
      hold: 4.0,
      exhale: 4.0,
      bottomHold: 4.0,
    },
  },
  unclench: {
    id: 'unclench',
    label: 'Unclench',
    shortHint: '60-second quiet body scan',
    kind: 'somatic',
    baseFrequency: 146.83, // D3 soft singing bowl fundamental
    dimness: 0.72,
    totalScanSeconds: 60,
    timings: {
      inhale: 0,
      topUp: 0,
      hold: 0,
      exhale: 0,
      bottomHold: 0,
    },
    somaticPrompts: [
      { cue: 'Drop shoulders', subCue: 'Let weight fall away from your ears', duration: 12 },
      { cue: 'Unclench jaw', subCue: 'Leave a soft space between your teeth', duration: 12 },
      { cue: 'Soften hands', subCue: 'Uncurl your fingers and rest them open', duration: 12 },
      { cue: 'Release brow', subCue: 'Smooth the quiet line between your eyes', duration: 12 },
      { cue: 'Rest tongue', subCue: 'Let it settle gently against the floor', duration: 12 },
    ],
  },
};

export const DEFAULT_PREFERENCES: UserPreferences = {
  activeMode: 'downshift',
  paceStyle: 'touch',
  audioEnabled: true,
  hapticsEnabled: true,
};

const STORAGE_KEY = 'hush.preferences.v1';

export function loadPreferences(): UserPreferences {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    const activeMode: ModeId =
      parsed.activeMode && MODE_ORDER.includes(parsed.activeMode)
        ? parsed.activeMode
        : DEFAULT_PREFERENCES.activeMode;
    const paceStyle: PaceStyle =
      parsed.paceStyle === 'guided' || parsed.paceStyle === 'touch'
        ? parsed.paceStyle
        : DEFAULT_PREFERENCES.paceStyle;
    return {
      activeMode,
      paceStyle,
      audioEnabled:
        typeof parsed.audioEnabled === 'boolean'
          ? parsed.audioEnabled
          : DEFAULT_PREFERENCES.audioEnabled,
      hapticsEnabled:
        typeof parsed.hapticsEnabled === 'boolean'
          ? parsed.hapticsEnabled
          : DEFAULT_PREFERENCES.hapticsEnabled,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function savePreferences(prefs: UserPreferences): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private-mode errors quietly.
  }
}
