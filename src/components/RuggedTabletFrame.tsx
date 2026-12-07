import React from 'react';

interface RuggedTabletFrameProps {
  enabled: boolean;
  children: React.ReactNode;
}

const CornerScrew: React.FC<{ className: string }> = ({ className }) => (
  <div
    aria-hidden="true"
    className={`pointer-events-none absolute w-4 h-4 rounded-full bg-gradient-to-br from-zinc-600 via-zinc-800 to-black border border-zinc-950 shadow-[inset_0_1px_1px_rgba(255,255,255,0.28),0_1px_2px_rgba(0,0,0,0.9)] flex items-center justify-center ${className}`}
  >
    <div className="w-2.5 h-2.5 rounded-full bg-gradient-to-br from-zinc-900 to-zinc-700 border border-black/80 relative flex items-center justify-center">
      <div className="w-1.5 h-[1.5px] bg-black/90 rotate-45 absolute" />
      <div className="w-1.5 h-[1.5px] bg-black/90 -rotate-45 absolute" />
    </div>
  </div>
);

export const RuggedTabletFrame: React.FC<RuggedTabletFrameProps> = ({
  enabled,
  children,
}) => {
  // Pure edge-to-edge LCD mode (used automatically on installed PWA / Android tablet APK / small screens or user toggle)
  if (!enabled) {
    return (
      <div className="relative h-[100dvh] w-full overflow-hidden bg-[#060a08] flex flex-col">
        <div className="relative flex-1 min-h-0 w-full flex flex-col overflow-hidden">
          {children}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-40 lcd-glass-reflection"
          />
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden steel-surface-bg flex items-center justify-center p-2 sm:p-3 lg:p-4">
      {/* Rugged Military Android Tablet Chassis (100% UI contained inside the glass LCD) */}
      <div className="relative w-full h-full max-w-[1440px] max-h-[900px] rugged-shell rounded-[28px] sm:rounded-[34px] border-2 border-zinc-800/95 p-[14px] sm:p-[22px] lg:p-[26px] flex flex-col">
        {/* Thick Molded Corner Rubber Bumpers */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-[2px] -left-[2px] w-16 h-16 rounded-tl-[32px] border-t-[5px] border-l-[5px] border-zinc-700/75"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-[2px] -right-[2px] w-16 h-16 rounded-tr-[32px] border-t-[5px] border-r-[5px] border-zinc-700/75"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-[2px] -left-[2px] w-16 h-16 rounded-bl-[32px] border-b-[5px] border-l-[5px] border-zinc-700/75"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-[2px] -right-[2px] w-16 h-16 rounded-br-[32px] border-b-[5px] border-r-[5px] border-zinc-700/75"
        />

        {/* Secondary inner armor groove */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-[6px] sm:inset-[9px] rounded-[22px] sm:rounded-[26px] border border-zinc-700/40 shadow-[inset_0_2px_6px_rgba(0,0,0,0.85)]"
        />

        {/* 4 Recessed Machined Chassis Screws */}
        <CornerScrew className="top-3 left-3 sm:top-3.5 sm:left-3.5" />
        <CornerScrew className="top-3 right-3 sm:top-3.5 sm:right-3.5" />
        <CornerScrew className="bottom-3 left-3 sm:bottom-3.5 sm:left-3.5" />
        <CornerScrew className="bottom-3 right-3 sm:bottom-3.5 sm:right-3.5" />

        {/* Left & Right Ribbed Rubber Side Grips */}
        <div
          aria-hidden="true"
          className="pointer-events-none hidden sm:block absolute left-[5px] top-1/2 -translate-y-1/2 w-[10px] lg:w-[12px] h-[44%] rounded-r-md rubber-grip-ribs border-y border-r border-zinc-700/50"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none hidden sm:block absolute right-[5px] top-1/2 -translate-y-1/2 w-[10px] lg:w-[12px] h-[44%] rounded-l-md rubber-grip-ribs border-y border-l border-zinc-700/50"
        />

        {/* Top & Left Bezel Front Camera / Light Sensor Lenses */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-[7px] sm:top-[10px] left-1/2 -translate-x-1/2 flex items-center gap-3"
        >
          <div className="w-12 h-[3px] rounded-full bg-zinc-950 border border-zinc-700/40" />
          <div className="w-2.5 h-2.5 rounded-full bg-zinc-950 border border-zinc-600/70 flex items-center justify-center">
            <div className="w-1 h-1 rounded-full bg-sky-900/90" />
          </div>
          <div className="w-12 h-[3px] rounded-full bg-zinc-950 border border-zinc-700/40" />
        </div>

        {/* Inner Deep Black Glass Bezel Lip */}
        <div className="relative flex-1 min-h-0 w-full rounded-[14px] sm:rounded-[18px] bg-black p-[4px] sm:p-[6px] border border-zinc-700/55 shadow-[inset_0_0_16px_rgba(0,0,0,1)] flex flex-col">
          {/* 100% Self-Contained LCD Glass Display */}
          <div className="relative flex-1 min-h-0 w-full rounded-[10px] sm:rounded-[13px] overflow-hidden bg-[#060b08] border border-emerald-950/80 flex flex-col">
            {children}

            {/* Subtle Laminated Glass Reflection Sheen */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-40 lcd-glass-reflection"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
