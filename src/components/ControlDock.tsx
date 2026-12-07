import React from 'react';
import {
  Mic,
  MicOff,
  SwitchCamera,
  Video,
  VideoOff,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { FacingMode, LinkStatus } from '../hooks/useTacticalVidcomm';
import { MiniBatteryIcon } from './TacticalHeader';

interface ControlDockProps {
  isMicMuted: boolean;
  isCamOff: boolean;
  facingMode: FacingMode;
  wakeLockActive: boolean;
  linkStatus: LinkStatus;
  batteryLevel: number;
  batteryCharging: boolean;
  isBrowserOnline: boolean;
  elapsedLabel: string | null;
  onToggleMic: () => void;
  onToggleCam: () => void;
  onFlipCamera: () => void;
}

const SignalBarsIcon: React.FC<{ activeBars: number }> = ({ activeBars }) => (
  <svg
    width="18"
    height="13"
    viewBox="0 0 18 13"
    className="block shrink-0"
    aria-label={`Kekuatan sinyal ${activeBars} dari 4`}
  >
    {[0, 1, 2, 3].map((idx) => {
      const h = 3 + idx * 3;
      const y = 12 - h;
      const active = idx < activeBars;
      return (
        <rect
          key={idx}
          x={idx * 4.5}
          y={y}
          width="2.8"
          height={h}
          rx="0.5"
          fill={active ? '#66dc78' : 'rgba(102,220,120,0.22)'}
        />
      );
    })}
  </svg>
);

export const ControlDock: React.FC<ControlDockProps> = ({
  isMicMuted,
  isCamOff,
  facingMode,
  wakeLockActive,
  linkStatus,
  batteryLevel,
  batteryCharging,
  isBrowserOnline,
  elapsedLabel,
  onToggleMic,
  onToggleCam,
  onFlipCamera,
}) => {
  const signalBars =
    linkStatus === 'active'
      ? 4
      : linkStatus === 'negotiating'
        ? 3
        : linkStatus === 'signaling-connected'
          ? 2
          : 1;

  return (
    <footer className="shrink-0 z-30 w-full cyber-dock-plate border-t border-emerald-500/30 pb-safe select-none">
      {/* Row 1: Bottom Micro Status Strip (Battery+WiFi | WAKELOCK ACTIVE | Signal+Backup Battery) */}
      <div className="px-3 sm:px-5 pt-1 pb-0.5 flex items-center justify-between gap-2">
        {/* Left: Segmented Battery & Wi-Fi */}
        <div className="flex items-center gap-2 shrink-0">
          <MiniBatteryIcon
            level={batteryLevel}
            charging={batteryCharging}
            segmented
          />
          {isBrowserOnline ? (
            <Wifi className="w-3.5 h-3.5 text-[#66dc78]" aria-hidden="true" />
          ) : (
            <WifiOff className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
          )}
        </div>

        {/* Center: WAKELOCK ACTIVE + Optional Live Call Elapsed Timer */}
        <div className="flex items-center justify-center gap-2 min-w-0">
          <span
            className={`font-display font-semibold uppercase tracking-[0.09em] text-[10.5px] sm:text-[12.5px] leading-none whitespace-nowrap ${
              wakeLockActive ? 'text-[#5ee872]' : 'text-amber-300/90'
            }`}
          >
            {wakeLockActive ? 'WAKELOCK ACTIVE' : 'WAKELOCK STANDBY'}
          </span>
          {elapsedLabel && (
            <>
              <span className="text-emerald-500/50 text-[10px]" aria-hidden="true">
                •
              </span>
              <span className="font-mono tabular-nums text-[10px] sm:text-[11px] leading-none text-emerald-200 whitespace-nowrap">
                {elapsedLabel}
              </span>
            </>
          )}
        </div>

        {/* Right: Signal Bars & Backup Battery Indicator */}
        <div className="flex items-center gap-2 shrink-0">
          <SignalBarsIcon activeBars={signalBars} />
          <MiniBatteryIcon level={batteryLevel} charging={batteryCharging} />
        </div>
      </div>

      {/* Row 2: Fully Contained Beveled Cybernetic 3-Pill Tactical Control Bar */}
      <nav
        aria-label="Kontrol Audio dan Kamera"
        className="px-2 sm:px-4 pt-1 pb-2 sm:pb-2.5 flex items-center justify-center"
      >
        <div className="pill-tray-bezel rounded-[18px] sm:rounded-[20px] px-2 sm:px-3 pt-1.5 pb-1 border border-zinc-400/40 flex items-center gap-2 sm:gap-3 max-w-full">
          {/* 1. MUTE MIC */}
          <button
            type="button"
            onClick={onToggleMic}
            aria-pressed={isMicMuted}
            aria-label={isMicMuted ? 'Aktifkan mikrofon' : 'Matikan mikrofon'}
            className="group flex flex-col items-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 rounded-xl"
          >
            <span
              className={`w-[86px] sm:w-[116px] lg:w-[132px] h-[34px] sm:h-[38px] rounded-full border flex items-center justify-center transition-all duration-150 group-active:scale-[0.97] ${
                isMicMuted
                  ? 'pill-btn-crimson border-red-300/65 text-white'
                  : 'pill-btn-gunmetal border-zinc-500/65 text-slate-100'
              }`}
            >
              {isMicMuted ? (
                <MicOff className="w-4 h-4 sm:w-5 sm:h-5" />
              ) : (
                <Mic className="w-4 h-4 sm:w-5 sm:h-5" />
              )}
            </span>
            <span
              className={`mt-1 font-display font-semibold uppercase tracking-[0.07em] text-[9.5px] sm:text-[10.5px] leading-none whitespace-nowrap ${
                isMicMuted ? 'text-rose-300' : 'text-slate-200'
              }`}
            >
              {isMicMuted ? 'UNMUTE MIC' : 'MUTE MIC'}
            </span>
          </button>

          {/* 2. CAM ON/OFF (Active Green Metallic Capsule) */}
          <button
            type="button"
            onClick={onToggleCam}
            aria-pressed={isCamOff}
            aria-label={isCamOff ? 'Nyalakan kamera' : 'Matikan kamera'}
            className="group flex flex-col items-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 rounded-xl"
          >
            <span
              className={`w-[86px] sm:w-[116px] lg:w-[132px] h-[34px] sm:h-[38px] rounded-full border flex items-center justify-center transition-all duration-150 group-active:scale-[0.97] ${
                isCamOff
                  ? 'pill-btn-crimson border-red-300/65 text-white'
                  : 'pill-btn-emerald border-emerald-300/65 text-white'
              }`}
            >
              {isCamOff ? (
                <VideoOff className="w-4 h-4 sm:w-5 sm:h-5" />
              ) : (
                <Video className="w-4 h-4 sm:w-5 sm:h-5" />
              )}
            </span>
            <span
              className={`mt-1 font-display font-semibold uppercase tracking-[0.07em] text-[9.5px] sm:text-[10.5px] leading-none whitespace-nowrap ${
                isCamOff ? 'text-rose-300' : 'text-emerald-200'
              }`}
            >
              {isCamOff ? 'CAM OFF' : 'CAM ON/OFF'}
            </span>
          </button>

          {/* 3. FLIP CAMERA */}
          <button
            type="button"
            onClick={onFlipCamera}
            aria-label={`Tukar kamera (saat ini ${facingMode === 'user' ? 'depan' : 'belakang'})`}
            className="group flex flex-col items-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded-xl"
          >
            <span className="w-[86px] sm:w-[116px] lg:w-[132px] h-[34px] sm:h-[38px] rounded-full border pill-btn-gunmetal border-zinc-500/65 text-slate-100 flex items-center justify-center transition-all duration-150 group-active:scale-[0.97]">
              <SwitchCamera className="w-4 h-4 sm:w-5 sm:h-5" />
            </span>
            <span className="mt-1 font-display font-semibold uppercase tracking-[0.07em] text-[9.5px] sm:text-[10.5px] leading-none text-slate-200 whitespace-nowrap">
              FLIP CAMERA
            </span>
          </button>
        </div>
      </nav>
    </footer>
  );
};
