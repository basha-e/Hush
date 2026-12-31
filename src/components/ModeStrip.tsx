import { MODE_ORDER, ModeId, REGULATION_MODES } from '../types/regulation';

interface ModeStripProps {
  activeMode: ModeId;
  isDriftDim: boolean;
  isSessionActive: boolean;
  onSelectMode: (mode: ModeId) => void;
}

export function ModeStrip({
  activeMode,
  isDriftDim,
  isSessionActive,
  onSelectMode,
}: ModeStripProps) {
  return (
    <nav
      aria-label="Regulation modes"
      className="fixed inset-x-0 bottom-0 z-20 flex flex-col items-center safe-bottom safe-x pointer-events-none select-none transition-opacity duration-700"
      style={{
        opacity: isDriftDim ? (isSessionActive ? 0.34 : 0.62) : isSessionActive ? 0.68 : 1,
      }}
    >
      <div className="flex items-center justify-center gap-2 sm:gap-7 pointer-events-auto max-w-full">
        {MODE_ORDER.map((id) => {
          const cfg = REGULATION_MODES[id];
          const isActive = id === activeMode;
          return (
            <button
              key={id}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelectMode(id);
              }}
              aria-pressed={isActive}
              className={`relative min-h-[44px] px-2.5 sm:px-3 flex flex-col items-center justify-center text-[13px] tracking-[0.03em] whitespace-nowrap shrink-0 transition-colors duration-200 cursor-pointer ${
                isActive
                  ? 'text-[#eef2f6] font-normal'
                  : 'text-[#64748b] hover:text-[#cbd5e1] font-light'
              }`}
            >
              <span>{cfg.label}</span>
              <span
                aria-hidden="true"
                className={`mt-1.5 h-px transition-all duration-300 ${
                  isActive ? 'w-5 bg-[#eef2f6]/75 opacity-100' : 'w-0 bg-transparent opacity-0'
                }`}
              />
            </button>
          );
        })}
      </div>
    </nav>
  );
}
