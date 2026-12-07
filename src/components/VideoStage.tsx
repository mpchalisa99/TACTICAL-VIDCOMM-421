import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Camera,
  Columns2,
  Download,
  Loader2,
  Maximize2,
  MicOff,
  Minimize2,
  PictureInPicture2,
  QrCode,
  SlidersHorizontal,
  Smartphone,
  VideoOff,
  Volume2,
} from 'lucide-react';
import type {
  CabinRole,
  FacingMode,
  LinkStats,
  LinkStatus,
  ManualPairingState,
  VideoLayoutMode,
} from '../hooks/useTacticalVidcomm';
import { RadarStandbyOverlay, TacticalHudOverlay } from './RadarStandbyOverlay';

interface MediaVideoProps {
  stream: MediaStream | null;
  /** Local preview must ALWAYS pass true to prevent high-pitched cabin feedback */
  isLocal?: boolean;
  mirror?: boolean;
  className?: string;
  onAudioAutoplayBlocked?: (blocked: boolean) => void;
  audioUnlockSignal?: number;
}

const MediaVideo: React.FC<MediaVideoProps> = ({
  stream,
  isLocal = false,
  mirror = false,
  className = '',
  onAudioAutoplayBlocked,
  audioUnlockSignal = 0,
}) => {
  const ref = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    if (isLocal) {
      // Strictly silence local microphone/preview playback to prevent acoustic feedback
      el.muted = true;
      el.defaultMuted = true;
      el.volume = 0;
    }

    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }

    if (!stream) {
      onAudioAutoplayBlocked?.(false);
      return;
    }

    if (isLocal) {
      el.play().catch(() => {});
      return;
    }

    // Remote video: attempt unmuted playback first; if blocked by Chrome autoplay policy,
    // immediately start video muted so frames aren't frozen and surface the "AKTIFKAN AUDIO" button.
    el.muted = false;
    el.volume = 1;
    el.play()
      .then(() => {
        onAudioAutoplayBlocked?.(false);
      })
      .catch(() => {
        el.muted = true;
        onAudioAutoplayBlocked?.(true);
        el.play().catch(() => {});
      });
  }, [stream, isLocal, onAudioAutoplayBlocked]);

  // Explicit user gesture unlock triggered by the "AKTIFKAN AUDIO" button
  useEffect(() => {
    if (isLocal || audioUnlockSignal === 0) return;
    const el = ref.current;
    if (!el || !stream) return;
    el.muted = false;
    el.volume = 1;
    el.play()
      .then(() => {
        onAudioAutoplayBlocked?.(false);
      })
      .catch(() => {
        onAudioAutoplayBlocked?.(true);
      });
  }, [audioUnlockSignal, isLocal, stream, onAudioAutoplayBlocked]);

  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted={isLocal}
      className={`w-full h-full object-cover ${mirror ? 'scale-x-[-1]' : ''} ${className}`}
    />
  );
};

interface VideoStageProps {
  role: CabinRole;
  onRoleChange: (role: CabinRole) => void;
  hostAddress: string;
  hostDisplay: string;
  onHostAddressChange: (address: string) => void;
  layoutMode: VideoLayoutMode;
  onLayoutModeChange: (mode: VideoLayoutMode) => void;
  linkStatus: LinkStatus;
  linkStats: LinkStats;
  wsUnavailable: boolean;
  reconnectAttempts: number;
  mixedContentBlocked: boolean;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  mediaError: string | null;
  isCameraSwitching: boolean;
  isMicMuted: boolean;
  isCamOff: boolean;
  facingMode: FacingMode;
  isSwapped: boolean;
  manualPairing: ManualPairingState;
  qrModalOpen: boolean;
  onToggleSwap: () => void;
  onRetryLocalMedia: () => Promise<void>;
  onReleaseLocalCamera: () => Promise<void>;
  onResumeLocalCamera: (target?: FacingMode) => Promise<MediaStream | null>;
  onCreateOffer: () => Promise<string | null>;
  onAcceptOfferCreateAnswer: (offerCode: string) => Promise<string | null>;
  onApplyAnswer: (answerCode: string) => Promise<boolean>;
  onResetManual: () => void;
  onForceReconnect: () => void;
  onOpenQrPairing: () => void;
  onOpenXiaomiHelp: () => void;
  onOpenSettings: () => void;
  showFrameToggle: boolean;
  ruggedFrameEnabled: boolean;
  onToggleRuggedFrame: () => void;
  showPwaInstall: boolean;
  onTriggerPwaInstall: () => void;
}

export const VideoStage: React.FC<VideoStageProps> = ({
  role,
  onRoleChange,
  hostAddress,
  hostDisplay,
  onHostAddressChange,
  layoutMode,
  onLayoutModeChange,
  linkStatus,
  linkStats,
  wsUnavailable,
  reconnectAttempts,
  mixedContentBlocked,
  localStream,
  remoteStream,
  mediaError,
  isCameraSwitching,
  isMicMuted,
  isCamOff,
  facingMode,
  isSwapped,
  manualPairing,
  qrModalOpen,
  onToggleSwap,
  onRetryLocalMedia,
  onReleaseLocalCamera,
  onResumeLocalCamera,
  onCreateOffer,
  onAcceptOfferCreateAnswer,
  onApplyAnswer,
  onResetManual,
  onForceReconnect,
  onOpenQrPairing,
  onOpenXiaomiHelp,
  onOpenSettings,
  showFrameToggle,
  ruggedFrameEnabled,
  onToggleRuggedFrame,
  showPwaInstall,
  onTriggerPwaInstall,
}) => {
  const [remoteAudioBlocked, setRemoteAudioBlocked] = useState(false);
  const [audioUnlockSignal, setAudioUnlockSignal] = useState(0);

  const handleAudioBlocked = useCallback((blocked: boolean) => {
    setRemoteAudioBlocked(blocked);
  }, []);

  const handleUnlockAudio = useCallback(() => {
    setAudioUnlockSignal((n) => n + 1);
  }, []);

  const remoteCallsign =
    role === 'host' ? 'CABIN FDC (192.168.1.20)' : 'COMMAND POST (192.168.1.10)';
  const localCallsign =
    role === 'host' ? 'COMMAND POST (LOKAL)' : 'CABIN FDC (LOKAL)';
  const localFullCallsign =
    role === 'host' ? 'COMMAND POST (192.168.1.10)' : 'CABIN FDC (192.168.1.20)';

  const hasLocalVideo = Boolean(
    localStream &&
      localStream.getVideoTracks().some((t) => t.readyState === 'live') &&
      !isCamOff &&
      !isCameraSwitching
  );
  const hasRemoteVideo = Boolean(remoteStream && remoteStream.getTracks().length > 0);
  const mirrorLocal = facingMode === 'user';

  // Reset autoplay banner when remote call ends
  useEffect(() => {
    if (!hasRemoteVideo) {
      setRemoteAudioBlocked(false);
    }
  }, [hasRemoteVideo]);

  const fpsDisplay = linkStats.fps !== null ? String(linkStats.fps) : '--';
  const latencyDisplay =
    linkStats.latencyMs !== null ? `${linkStats.latencyMs}ms` : '--';
  const telemetryLine = `FPS: ${fpsDisplay} / LATENCY: ${latencyDisplay} / NO INTERNET (LAN ONLY)`;

  const renderLocalPlaceholder = (isSmall: boolean) => (
    <div className="w-full h-full flex flex-col items-center justify-center bg-[#060d09] text-slate-400 px-2 text-center">
      {isCameraSwitching ? (
        <>
          <Loader2
            className={`${isSmall ? 'w-4 h-4' : 'w-8 h-8'} text-emerald-400 animate-spin`}
          />
          <span
            className={`font-mono uppercase mt-1 ${
              isSmall ? 'text-[8px]' : 'text-xs'
            } text-emerald-200`}
          >
            Ganti lensa...
          </span>
        </>
      ) : isCamOff ? (
        <>
          <VideoOff
            className={`${isSmall ? 'w-4 h-4' : 'w-9 h-9'} text-rose-400/90`}
          />
          <span
            className={`font-mono uppercase mt-1 ${
              isSmall ? 'text-[8.5px]' : 'text-xs'
            } text-slate-300`}
          >
            CAM OFF
          </span>
        </>
      ) : (
        <>
          <Camera
            className={`${isSmall ? 'w-4 h-4' : 'w-9 h-9'} text-emerald-500/55`}
          />
          <span
            className={`mt-1 leading-tight ${
              isSmall ? 'text-[8.5px]' : 'text-xs'
            } text-slate-400 line-clamp-2`}
          >
            {mediaError
              ? isSmall
                ? 'Kamera nonaktif'
                : mediaError
              : 'Memuat kamera...'}
          </span>
          {mediaError && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void onRetryLocalMedia();
              }}
              className={`mt-1 rounded border border-emerald-400/60 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-100 font-medium cursor-pointer transition-colors ${
                isSmall ? 'px-1.5 py-0.5 text-[8.5px]' : 'px-3 py-1 text-xs'
              }`}
            >
              Aktifkan
            </button>
          )}
        </>
      )}
    </div>
  );

  const renderAudioUnlockBanner = () =>
    hasRemoteVideo && remoteAudioBlocked ? (
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30">
        <button
          type="button"
          onClick={handleUnlockAudio}
          className="min-h-[44px] px-4 sm:px-5 rounded-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold uppercase tracking-[0.06em] text-xs sm:text-sm shadow-[0_8px_28px_rgba(0,0,0,0.85)] border-2 border-amber-200 flex items-center gap-2 cursor-pointer transition-transform active:scale-[0.97] whitespace-nowrap"
        >
          <Volume2 className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
          <span>AKTIFKAN AUDIO</span>
        </button>
      </div>
    ) : null;

  const renderCornerTools = () => (
    <div className="flex items-center gap-1 mt-1 pointer-events-auto">
      {showPwaInstall && (
        <button
          type="button"
          onClick={onTriggerPwaInstall}
          title="Pasang aplikasi PWA ke tablet (mode offline)"
          aria-label="Pasang aplikasi PWA"
          className="h-7 px-2 rounded bg-slate-950/85 border border-amber-400/60 hover:border-amber-300 text-amber-200 hover:text-white flex items-center gap-1 text-[10px] font-medium cursor-pointer transition-colors whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden lg:inline">Install</span>
        </button>
      )}
      <button
        type="button"
        onClick={onOpenQrPairing}
        title="Buka Direct QR / Server LAN Offline"
        aria-label="Buka QR atau kode pairing cepat"
        className="h-7 w-7 sm:h-8 sm:w-8 rounded bg-slate-950/80 border border-amber-400/60 hover:border-amber-300 text-amber-200 hover:text-white flex items-center justify-center cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
      >
        <QrCode className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={onOpenXiaomiHelp}
        title="Info PWA Poco / Xiaomi (MIUI / HyperOS)"
        aria-label="Buka panduan izin pintasan PWA Poco dan Xiaomi"
        className="h-7 w-7 sm:h-8 sm:w-8 rounded bg-slate-950/80 border border-emerald-500/40 hover:border-amber-300 text-slate-200 hover:text-amber-200 flex items-center justify-center cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
      >
        <Smartphone className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={() => onLayoutModeChange(layoutMode === 'pip' ? 'split' : 'pip')}
        title={
          layoutMode === 'pip'
            ? 'Ubah ke tampilan Split 50/50'
            : 'Ubah ke tampilan Layar Penuh + PiP'
        }
        aria-label="Tukar mode tampilan PiP atau Split"
        className="h-7 w-7 sm:h-8 sm:w-8 rounded bg-slate-950/80 border border-emerald-500/40 hover:border-emerald-300 text-slate-200 hover:text-emerald-200 flex items-center justify-center cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
      >
        {layoutMode === 'pip' ? (
          <Columns2 className="w-3.5 h-3.5" />
        ) : (
          <PictureInPicture2 className="w-3.5 h-3.5" />
        )}
      </button>
      <button
        type="button"
        onClick={onOpenSettings}
        title="Pengaturan Role & IP Host LAN"
        aria-label="Buka pengaturan role dan IP host"
        className="h-7 w-7 sm:h-8 sm:w-8 rounded bg-slate-950/80 border border-emerald-500/40 hover:border-emerald-300 text-slate-200 hover:text-emerald-200 flex items-center justify-center cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
      >
        <SlidersHorizontal className="w-3.5 h-3.5" />
      </button>
      {showFrameToggle && (
        <button
          type="button"
          onClick={onToggleRuggedFrame}
          title={
            ruggedFrameEnabled
              ? 'Buka Layar LCD Penuh (tanpa bezel tablet)'
              : 'Tampilkan Bingkai Rugged Tablet'
          }
          aria-label="Tukar mode bingkai tablet atau layar penuh"
          className="h-7 w-7 sm:h-8 sm:w-8 rounded bg-slate-950/80 border border-emerald-500/40 hover:border-emerald-300 text-slate-200 hover:text-emerald-200 flex items-center justify-center cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
        >
          {ruggedFrameEnabled ? (
            <Maximize2 className="w-3.5 h-3.5" />
          ) : (
            <Minimize2 className="w-3.5 h-3.5" />
          )}
        </button>
      )}
    </div>
  );

  const mainShowsLocal = isSwapped;

  const standbyProps = {
    role,
    onRoleChange,
    hostAddress,
    hostDisplay,
    onHostAddressChange,
    linkStatus,
    wsUnavailable,
    reconnectAttempts,
    mixedContentBlocked,
    localStream,
    manualPairing,
    qrModalOpen,
    onCreateOffer,
    onAcceptOfferCreateAnswer,
    onApplyAnswer,
    onResetManual,
    onReleaseLocalCamera,
    onResumeLocalCamera,
    onOpenXiaomiHelp,
    onForceReconnect,
    onOpenQrPairing,
  };

  return (
    <main className="flex-1 min-h-0 w-full px-2 sm:px-3.5 pt-1.5 pb-1 bg-[#060b08] flex flex-col">
      {/* Thick Bright Tactical Green Notched HUD Frame Border */}
      <div className="relative flex-1 min-h-0 w-full border-2 border-[#63b264]/90 shadow-[inset_0_0_24px_rgba(0,0,0,0.72)] bg-[#050a07] overflow-hidden">
        {/* Left & Right Chamfered Side Armor Notch Ears */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-[30%] bottom-[30%] w-[5px] sm:w-[7px] bg-[#63b264]/85 z-20 [clip-path:polygon(0_0,100%_10px,100%_calc(100%-10px),0_100%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-0 top-[30%] bottom-[30%] w-[5px] sm:w-[7px] bg-[#63b264]/85 z-20 [clip-path:polygon(0_10px,100%_0,100%_100%,0_calc(100%-10px))]"
        />

        {layoutMode === 'split' ? (
          /* Split 50/50 Zoom-style Landscape Tactical View */
          <div className="relative h-full w-full grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-emerald-500/45">
            {/* Remote Cabin Pane */}
            <section className="relative h-full w-full overflow-hidden">
              {hasRemoteVideo ? (
                <MediaVideo
                  stream={remoteStream}
                  isLocal={false}
                  onAudioAutoplayBlocked={handleAudioBlocked}
                  audioUnlockSignal={audioUnlockSignal}
                />
              ) : (
                <RadarStandbyOverlay {...standbyProps} compact />
              )}
              <TacticalHudOverlay compact />
              <div className="pointer-events-none absolute top-2 left-3 z-20 font-display font-bold uppercase tracking-[0.04em] text-sm sm:text-base text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]">
                {remoteCallsign}
              </div>
              <div className="pointer-events-none absolute bottom-1.5 left-3 z-20 font-mono text-[10px] text-emerald-300 drop-shadow">
                {hasRemoteVideo ? '● LIVE P2P' : '● STANDBY'}
              </div>
              {renderAudioUnlockBanner()}
            </section>

            {/* Local Cabin Pane (strictly muted to prevent feedback) */}
            <section className="relative h-full w-full overflow-hidden">
              {hasLocalVideo ? (
                <MediaVideo stream={localStream} isLocal mirror={mirrorLocal} />
              ) : (
                renderLocalPlaceholder(false)
              )}
              <div className="pointer-events-none absolute top-2 left-3 z-20 font-display font-bold uppercase tracking-[0.04em] text-sm sm:text-base text-amber-200 drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]">
                {localCallsign}
              </div>
              <div className="pointer-events-none absolute top-2 right-3 z-20 flex flex-col items-end">
                <span className="font-display tabular-nums tracking-[0.04em] text-[10px] sm:text-[11px] text-white/95 drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)] whitespace-nowrap">
                  {telemetryLine}
                </span>
                {renderCornerTools()}
              </div>
              <div className="pointer-events-none absolute bottom-1.5 left-3 z-20 flex items-center gap-1.5 font-mono text-[10px] text-slate-200 drop-shadow">
                <span>KAMERA LOKAL</span>
                {isMicMuted && <MicOff className="w-3 h-3 text-rose-400" />}
              </div>
            </section>
          </div>
        ) : (
          /* Default Fullscreen Remote + Clickable Amber-Bordered Bottom-Right PiP */
          <div className="relative h-full w-full overflow-hidden">
            {/* Main Video Layer */}
            {mainShowsLocal ? (
              hasLocalVideo ? (
                <MediaVideo stream={localStream} isLocal mirror={mirrorLocal} />
              ) : (
                renderLocalPlaceholder(false)
              )
            ) : hasRemoteVideo ? (
              <MediaVideo
                stream={remoteStream}
                isLocal={false}
                onAudioAutoplayBlocked={handleAudioBlocked}
                audioUnlockSignal={audioUnlockSignal}
              />
            ) : (
              <RadarStandbyOverlay {...standbyProps} />
            )}

            {/* Twin Left-Side Sweeping Radar Scopes + Coordinate Grid & Crosshair HUD */}
            <TacticalHudOverlay />

            {/* Top Subtle Scrim for Text Legibility */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/70 via-black/25 to-transparent z-10"
            />

            {/* TOP-LEFT VIDEO LABEL */}
            <div className="pointer-events-none absolute top-1.5 sm:top-2.5 left-3 sm:left-4 z-20">
              <div className="font-display font-bold uppercase tracking-[0.03em] text-[14px] sm:text-[20px] lg:text-[22px] leading-none text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.98)]">
                {mainShowsLocal ? localFullCallsign : remoteCallsign}
              </div>
            </div>

            {/* TOP-RIGHT VIDEO TELEMETRY + CORNER UTILITY BUTTONS */}
            <div className="pointer-events-none absolute top-1.5 sm:top-2.5 right-3 sm:right-4 z-20 flex flex-col items-end">
              <div className="font-display tabular-nums font-medium uppercase tracking-[0.035em] text-[9.5px] sm:text-[12px] lg:text-[13px] leading-none text-white/95 drop-shadow-[0_2px_5px_rgba(0,0,0,0.98)] whitespace-nowrap">
                {telemetryLine}
              </div>
              {renderCornerTools()}
            </div>

            {/* Chrome Autoplay Audio Unlock CTA (only shown if Chrome blocks unmuted remote audio) */}
            {renderAudioUnlockBanner()}

            {/* BOTTOM-RIGHT PICTURE-IN-PICTURE (PiP) WITH AMBER/GOLD BORDER */}
            <div className="absolute bottom-2 right-2.5 sm:bottom-3 sm:right-4 z-20 flex flex-col items-end">
              <div className="pointer-events-none mb-0.5 sm:mb-1 font-display font-bold uppercase tracking-[0.03em] text-[10px] sm:text-[13px] lg:text-[14px] leading-none text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.98)] whitespace-nowrap">
                {mainShowsLocal
                  ? `${remoteCallsign.split(' ')[0]} ${remoteCallsign.split(' ')[1]}`
                  : localCallsign}
              </div>

              <div
                role="button"
                tabIndex={0}
                onClick={onToggleSwap}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onToggleSwap();
                  }
                }}
                aria-label="Tukar tampilan layar penuh antara kamera lokal dan kabin lawan"
                title="Klik untuk menukar tampilan layar penuh"
                className="group relative w-[112px] sm:w-[152px] lg:w-[188px] aspect-video overflow-hidden border-2 border-[#e5b34f] bg-[#060c09] shadow-[0_8px_24px_rgba(0,0,0,0.9)] cursor-pointer transition-transform duration-150 hover:border-amber-300 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
              >
                {mainShowsLocal ? (
                  hasRemoteVideo ? (
                    <MediaVideo
                      stream={remoteStream}
                      isLocal={false}
                      onAudioAutoplayBlocked={handleAudioBlocked}
                      audioUnlockSignal={audioUnlockSignal}
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-[#060d09] text-center px-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-status-blink" />
                      <span className="mt-1 font-mono text-[8.5px] text-amber-300 uppercase">
                        STANDBY LAWAN
                      </span>
                    </div>
                  )
                ) : hasLocalVideo ? (
                  <MediaVideo stream={localStream} isLocal mirror={mirrorLocal} />
                ) : (
                  renderLocalPlaceholder(true)
                )}

                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-black/90 via-black/45 to-transparent flex items-end justify-between px-1.5 sm:px-2 pb-1">
                  <span className="font-display font-semibold uppercase tracking-[0.04em] text-[8.5px] sm:text-[10px] leading-none text-white truncate">
                    {mainShowsLocal ? 'KABIN LAWAN' : 'KAMERA LOKAL'}
                  </span>
                  <span className="flex items-center gap-1 shrink-0 text-amber-200/90 group-hover:text-white transition-colors">
                    {!mainShowsLocal && isMicMuted && (
                      <MicOff className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-rose-400" />
                    )}
                    <ArrowLeftRight className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
};
