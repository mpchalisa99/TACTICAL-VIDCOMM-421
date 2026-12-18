import React from 'react';
import {
  Mic,
  MicOff,
  SwitchCamera,
  Video,
  VideoOff,
} from 'lucide-react';
import type { FacingMode } from '../hooks/useTacticalVidcomm';

interface ControlDockProps {
  isMicMuted: boolean;
  isCamOff: boolean;
  facingMode: FacingMode;
  onToggleMic: () => void;
  onToggleCam: () => void;
  onFlipCamera: () => void;
}

export const ControlDock: React.FC<ControlDockProps> = ({
  isMicMuted,
  isCamOff,
  facingMode,
  onToggleMic,
  onToggleCam,
  onFlipCamera,
}) => {
  return (
    <footer className="shrink-0 z-30 w-full cyber-dock-plate hud-theme-transition border-t border-[var(--hud-border)] py-1.5 px-3 pb-[max(0.35rem,env(safe-area-inset-bottom))] px-safe select-none overflow-hidden">
      {/* Slim 3-Pill Tactical Control Bar flush to bottom edge */}
      <nav
        aria-label="Kontrol Audio dan Kamera"
        className="w-full flex items-center justify-center"
      >
        <div className="pill-tray-bezel hud-theme-transition rounded-[16px] sm:rounded-[18px] px-1.5 sm:px-2.5 py-1 border border-[var(--hud-border-subtle)] grid grid-cols-3 gap-1.5 sm:gap-2.5 w-full max-w-[clamp(260px,96vw,430px)]">
          {/* 1. MUTE MIC */}
          <button
            type="button"
            onClick={onToggleMic}
            aria-pressed={isMicMuted}
            aria-label={isMicMuted ? 'Aktifkan mikrofon' : 'Matikan mikrofon'}
            className="group flex flex-col items-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hud-accent-bright)] rounded-xl min-w-0"
          >
            <span
              className={`w-full h-[clamp(28px,4.6dvh,34px)] [@media(max-height:480px)]:h-6 rounded-full border flex items-center justify-center transition-all duration-150 group-active:scale-[0.97] ${
                isMicMuted
                  ? 'pill-btn-crimson border-red-300/65 text-white'
                  : 'pill-btn-gunmetal text-[var(--hud-text)]'
              }`}
            >
              {isMicMuted ? (
                <MicOff className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              ) : (
                <Mic className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              )}
            </span>
            <span
              className={`mt-0.5 font-display font-semibold uppercase tracking-[0.06em] text-[clamp(8.5px,2.1vw,10px)] leading-none whitespace-nowrap truncate max-w-full ${
                isMicMuted ? 'text-rose-300' : 'text-[var(--hud-text-accent)]'
              }`}
            >
              {isMicMuted ? 'UNMUTE MIC' : 'MUTE MIC'}
            </span>
          </button>

          {/* 2. CAM ON/OFF */}
          <button
            type="button"
            onClick={onToggleCam}
            aria-pressed={isCamOff}
            aria-label={isCamOff ? 'Nyalakan kamera' : 'Matikan kamera'}
            className="group flex flex-col items-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 rounded-xl min-w-0"
          >
            <span
              className={`w-full h-[clamp(28px,4.6dvh,34px)] [@media(max-height:480px)]:h-6 rounded-full border flex items-center justify-center transition-all duration-150 group-active:scale-[0.97] ${
                isCamOff
                  ? 'pill-btn-crimson border-red-300/65 text-white'
                  : 'pill-btn-emerald border-emerald-300/65 text-white'
              }`}
            >
              {isCamOff ? (
                <VideoOff className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              ) : (
                <Video className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              )}
            </span>
            <span
              className={`mt-0.5 font-display font-semibold uppercase tracking-[0.06em] text-[clamp(8.5px,2.1vw,10px)] leading-none whitespace-nowrap truncate max-w-full ${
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
            className="group flex flex-col items-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hud-indicator)] rounded-xl min-w-0"
          >
            <span className="w-full h-[clamp(28px,4.6dvh,34px)] [@media(max-height:480px)]:h-6 rounded-full border pill-btn-gunmetal text-[var(--hud-text)] flex items-center justify-center transition-all duration-150 group-active:scale-[0.97]">
              <SwitchCamera className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </span>
            <span className="mt-0.5 font-display font-semibold uppercase tracking-[0.06em] text-[clamp(8.5px,2.1vw,10px)] leading-none text-[var(--hud-text-accent)] whitespace-nowrap truncate max-w-full">
              FLIP CAMERA
            </span>
          </button>
        </div>
      </nav>
    </footer>
  );
};
