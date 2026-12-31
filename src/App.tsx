import { useCallback, useEffect, useRef, useState } from 'react';
import { HapticsController } from './audio/haptics';
import { SensoryAudioEngine } from './audio/sensoryAudio';
import { HeaderControls } from './components/HeaderControls';
import { LiquidOrbCanvas } from './components/LiquidOrbCanvas';
import { ModeStrip } from './components/ModeStrip';
import { RegulationEngine } from './engine/regulationEngine';
import {
  EngineSnapshot,
  MODE_ORDER,
  ModeId,
  REGULATION_MODES,
  UserPreferences,
  loadPreferences,
  savePreferences,
} from './types/regulation';

interface SensoryBundle {
  audio: SensoryAudioEngine;
  haptics: HapticsController;
  engine: RegulationEngine;
}

export default function App() {
  const [prefs, setPrefs] = useState<UserPreferences>(() => loadPreferences());
  const bundleRef = useRef<SensoryBundle | null>(null);

  // Track active pointer for swipe vs. hold discrimination
  const pointerTrackerRef = useRef<{
    id: number;
    startX: number;
    startY: number;
    startTime: number;
    swiped: boolean;
  } | null>(null);

  const [snapshot, setSnapshot] = useState<EngineSnapshot>(() => {
    const initialMode = loadPreferences().activeMode;
    const cfg = REGULATION_MODES[initialMode];
    const initialPace = loadPreferences().paceStyle;
    return {
      mode: initialMode,
      paceStyle: initialPace,
      phase: 'idle',
      phaseCue:
        cfg.kind === 'somatic'
          ? 'Tap to begin'
          : initialPace === 'touch'
            ? 'Hold anywhere'
            : 'Tap to begin',
      phaseSubCue: cfg.shortHint,
      phaseProgress: 0,
      expansion: 0.08,
      dimness: cfg.dimness,
      isHolding: false,
      isActive: false,
      scanElapsed: 0,
      scanTotal: cfg.totalScanSeconds ?? 60,
      scanStepIndex: 0,
      cycleCount: 0,
      remainingSeconds: null,
    };
  });

  // Lazily construct singleton sensory engine once
  if (!bundleRef.current) {
    const audio = new SensoryAudioEngine();
    let engineRefLocal: RegulationEngine | null = null;
    const haptics = new HapticsController((kind, strength) => {
      engineRefLocal?.addEcho(kind, strength);
    });
    const engine = new RegulationEngine(audio, haptics, (next) => {
      setSnapshot(next);
    });
    engineRefLocal = engine;

    const initPrefs = loadPreferences();
    const initCfg = REGULATION_MODES[initPrefs.activeMode];
    audio.setEnabled(initPrefs.audioEnabled);
    audio.setModeProfile(initCfg.baseFrequency, initCfg.dimness);
    haptics.setEnabled(initPrefs.hapticsEnabled);
    engine.setMode(initPrefs.activeMode, true);
    engine.setPaceStyle(initPrefs.paceStyle);

    bundleRef.current = { audio, haptics, engine };
  }

  // Cleanup audio & haptics on unmount
  useEffect(() => {
    return () => {
      bundleRef.current?.haptics.stop();
      bundleRef.current?.audio.dispose();
    };
  }, []);

  // Persist preference changes locally
  useEffect(() => {
    savePreferences(prefs);
  }, [prefs]);

  const selectMode = useCallback((nextMode: ModeId) => {
    setPrefs((prev) => ({ ...prev, activeMode: nextMode }));
    bundleRef.current?.engine.setMode(nextMode);
  }, []);

  const stepMode = useCallback((delta: number) => {
    setPrefs((prev) => {
      const idx = MODE_ORDER.indexOf(prev.activeMode);
      const nextIdx = (idx + delta + MODE_ORDER.length) % MODE_ORDER.length;
      const nextMode = MODE_ORDER[nextIdx];
      bundleRef.current?.engine.setMode(nextMode);
      return { ...prev, activeMode: nextMode };
    });
  }, []);

  const togglePace = useCallback(() => {
    setPrefs((prev) => {
      const nextStyle = prev.paceStyle === 'touch' ? 'guided' : 'touch';
      bundleRef.current?.engine.setPaceStyle(nextStyle);
      return { ...prev, paceStyle: nextStyle };
    });
  }, []);

  const toggleAudio = useCallback(() => {
    bundleRef.current?.audio.unlock();
    setPrefs((prev) => {
      const next = !prev.audioEnabled;
      bundleRef.current?.audio.setEnabled(next);
      return { ...prev, audioEnabled: next };
    });
  }, []);

  const toggleHaptics = useCallback(() => {
    setPrefs((prev) => {
      const next = !prev.hapticsEnabled;
      bundleRef.current?.haptics.setEnabled(next);
      if (next) {
        bundleRef.current?.haptics.pulseModeSwitch();
      }
      return { ...prev, hapticsEnabled: next };
    });
  }, []);

  // Desktop keyboard support: Space to hold/toggle, Arrow keys to switch modes, M to mute
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'BUTTON' || target.tagName === 'INPUT')) {
        if (e.code === 'ArrowLeft') {
          e.preventDefault();
          stepMode(-1);
        } else if (e.code === 'ArrowRight') {
          e.preventDefault();
          stepMode(1);
        }
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        bundleRef.current?.engine.beginTouch(0, 0);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        stepMode(-1);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        stepMode(1);
      } else if (e.key === 'm' || e.key === 'M') {
        toggleAudio();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        bundleRef.current?.engine.endTouch();
      }
    };

    const onBlur = () => {
      bundleRef.current?.engine.endTouch();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [stepMode, toggleAudio]);

  // Pointer handlers on the full-bleed canvas surface (touch & hold + horizontal swipe)
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    const normX = (e.clientX - w * 0.5) / (w * 0.5);
    const normY = (e.clientY - h * 0.47) / (h * 0.5);

    pointerTrackerRef.current = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startTime: performance.now(),
      swiped: false,
    };

    e.currentTarget.setPointerCapture(e.pointerId);
    bundleRef.current?.engine.beginTouch(normX, normY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const tracker = pointerTrackerRef.current;
    if (!tracker || tracker.id !== e.pointerId || tracker.swiped) return;

    const dx = e.clientX - tracker.startX;
    const dy = e.clientY - tracker.startY;
    const elapsed = performance.now() - tracker.startTime;

    // Fast horizontal flick switches mode cleanly without disrupting slow holds
    if (elapsed < 380 && Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      tracker.swiped = true;
      bundleRef.current?.engine.stopAll();
      stepMode(dx < 0 ? 1 : -1);
      return;
    }

    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    const normX = (e.clientX - w * 0.5) / (w * 0.5);
    const normY = (e.clientY - h * 0.47) / (h * 0.5);
    bundleRef.current?.engine.moveTouch(normX, normY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const tracker = pointerTrackerRef.current;
    if (!tracker || tracker.id !== e.pointerId) return;
    pointerTrackerRef.current = null;
    if (!tracker.swiped) {
      bundleRef.current?.engine.endTouch();
    }
  };

  const isDriftDim = snapshot.mode === 'drift';
  const showSeconds =
    snapshot.remainingSeconds !== null &&
    (snapshot.phase === 'scan' || snapshot.paceStyle === 'guided');

  const cueOpacity = isDriftDim ? (snapshot.isActive ? 0.58 : 0.7) : snapshot.isActive ? 0.92 : 0.88;

  return (
    <main
      className="relative h-dvh w-screen overflow-hidden bg-black touch-none select-none cursor-pointer"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      {/* Full-bleed 60fps true-black OLED liquid-glass orb */}
      <LiquidOrbCanvas engine={bundleRef.current.engine} />

      {/* Minimal top bar: wordmark + quiet toggles */}
      <HeaderControls
        mode={prefs.activeMode}
        paceStyle={prefs.paceStyle}
        audioEnabled={prefs.audioEnabled}
        hapticsEnabled={prefs.hapticsEnabled}
        isDriftDim={isDriftDim}
        onTogglePace={togglePace}
        onToggleAudio={toggleAudio}
        onToggleHaptics={toggleHaptics}
      />

      {/* Quiet floating phase cue positioned below the orb center */}
      <div
        aria-live="polite"
        aria-atomic="true"
        className="pointer-events-none fixed inset-x-0 bottom-[18%] sm:bottom-[17%] z-10 flex flex-col items-center justify-center px-6 text-center transition-opacity duration-500"
        style={{ opacity: cueOpacity }}
      >
        <p className="font-display text-[32px] sm:text-[40px] font-light leading-tight tracking-[0.02em] text-[#eef2f6] text-balance">
          {snapshot.phaseCue}
        </p>

        {showSeconds && (
          <p className="mt-1.5 text-[13px] font-light tracking-[0.14em] text-[#94a3b8] tabular-nums">
            {snapshot.remainingSeconds}s
          </p>
        )}

        {snapshot.phaseSubCue && (
          <p className="mt-2 text-[13px] font-light tracking-[0.025em] text-[#94a3b8]/85">
            {snapshot.phaseSubCue}
          </p>
        )}
      </div>

      {/* Quiet exit control for Unclench while keeping the canvas safe from stray touches */}
      {snapshot.mode === 'unclench' && snapshot.phase === 'scan' && (
        <div className="fixed inset-x-0 bottom-[10.5%] sm:bottom-[10%] z-20 flex justify-center pointer-events-none select-none">
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              bundleRef.current?.engine.stopAll();
            }}
            aria-label="Stop body scan"
            className="pointer-events-auto min-h-[44px] px-5 flex items-center justify-center text-[12px] font-normal tracking-[0.08em] text-[#94a3b8]/80 hover:text-[#eef2f6] transition-colors duration-200 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Stop
          </button>
        </div>
      )}

      {/* Bottom natural thumb-zone 4-mode selector */}
      <ModeStrip
        activeMode={prefs.activeMode}
        isDriftDim={isDriftDim}
        isSessionActive={snapshot.isActive}
        onSelectMode={selectMode}
      />
    </main>
  );
}
