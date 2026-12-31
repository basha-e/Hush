import { Hand, Play, Vibrate, VibrateOff, Volume2, VolumeX } from 'lucide-react';
import { ModeId, PaceStyle } from '../types/regulation';

interface HeaderControlsProps {
  mode: ModeId;
  paceStyle: PaceStyle;
  audioEnabled: boolean;
  hapticsEnabled: boolean;
  isDriftDim: boolean;
  onTogglePace: () => void;
  onToggleAudio: () => void;
  onToggleHaptics: () => void;
}

export function HeaderControls({
  mode,
  paceStyle,
  audioEnabled,
  hapticsEnabled,
  isDriftDim,
  onTogglePace,
  onToggleAudio,
  onToggleHaptics,
}: HeaderControlsProps) {
  const isSomatic = mode === 'unclench';
  const toneClass = isDriftDim
    ? 'text-[#94a3b8]/65 hover:text-[#eef2f6]/85'
    : 'text-[#94a3b8] hover:text-[#eef2f6]';

  return (
    <header
      className="fixed inset-x-0 top-0 z-20 flex items-center justify-between gap-6 safe-top safe-x pointer-events-none select-none transition-opacity duration-700"
      style={{ opacity: isDriftDim ? 0.62 : 1 }}
    >
      {/* Single calm wordmark */}
      <h1 className="font-display text-[26px] font-light tracking-[0.06em] text-[#eef2f6] whitespace-nowrap shrink-0 pointer-events-auto">
        Hush
      </h1>

      {/* Quiet, high-touch-target sensory toggles */}
      <div className="flex items-center gap-1 pointer-events-auto shrink-0">
        {!isSomatic && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onTogglePace();
            }}
            aria-label={
              paceStyle === 'touch'
                ? 'Switch to guided auto pacing'
                : 'Switch to touch and hold pacing'
            }
            aria-pressed={paceStyle === 'guided'}
            className={`min-h-[44px] min-w-[44px] px-2.5 flex items-center gap-1.5 text-[12px] tracking-[0.04em] transition-colors duration-200 whitespace-nowrap shrink-0 cursor-pointer ${toneClass}`}
          >
            {paceStyle === 'touch' ? (
              <Hand className="h-[16px] w-[16px]" strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <Play className="h-[14px] w-[14px]" strokeWidth={1.6} aria-hidden="true" />
            )}
            <span className="hidden sm:inline">
              {paceStyle === 'touch' ? 'Hold' : 'Auto'}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleHaptics();
          }}
          aria-label={hapticsEnabled ? 'Disable haptic pulses' : 'Enable haptic pulses'}
          aria-pressed={hapticsEnabled}
          className={`min-h-[44px] min-w-[44px] flex items-center justify-center transition-colors duration-200 shrink-0 cursor-pointer ${
            hapticsEnabled ? toneClass : 'text-[#64748b]/55 hover:text-[#94a3b8]'
          }`}
        >
          {hapticsEnabled ? (
            <Vibrate className="h-[17px] w-[17px]" strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <VibrateOff className="h-[17px] w-[17px]" strokeWidth={1.5} aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleAudio();
          }}
          aria-label={audioEnabled ? 'Mute sound' : 'Unmute sound'}
          aria-pressed={audioEnabled}
          className={`min-h-[44px] min-w-[44px] flex items-center justify-center transition-colors duration-200 shrink-0 cursor-pointer ${
            audioEnabled ? toneClass : 'text-[#64748b]/55 hover:text-[#94a3b8]'
          }`}
        >
          {audioEnabled ? (
            <Volume2 className="h-[17px] w-[17px]" strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <VolumeX className="h-[17px] w-[17px]" strokeWidth={1.5} aria-hidden="true" />
          )}
        </button>
      </div>
    </header>
  );
}
