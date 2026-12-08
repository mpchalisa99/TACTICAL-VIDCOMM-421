import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Camera,
  Columns2,
  Loader2,
  Maximize2,
  MicOff,
  Minimize2,
  PictureInPicture2,
  Power,
  RefreshCw,
  SlidersHorizontal,
  VideoOff,
  Volume2,
} from 'lucide-react';
import type {
  CabinRole,
  FacingMode,
  LinkStats,
  LinkStatus,
  RefreshConnectionOptions,
  ScanProgress,
  VideoLayoutMode,
} from '../hooks/useTacticalVidcomm';
import { StandbyOverlay, TacticalCornerFrame } from './StandbyOverlay';

/** Transparent 1x1 GIF prevents Android WebView from painting its giant default grey Play icon */
const TRANSPARENT_VIDEO_POSTER =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

interface MediaVideoProps {
  stream: MediaStream | null;
  /** Local preview must ALWAYS be muted to prevent high-pitched cabin feedback */
  isLocal?: boolean;
  mirror?: boolean;
  className?: string;
  onRegisterRemoteVideo?: (el: HTMLVideoElement | null) => void;
  onLocalVideoReady?: () => void;
}

const MediaVideo: React.FC<MediaVideoProps> = ({
  stream,
  isLocal = false,
  mirror = false,
  className = '',
  onRegisterRemoteVideo,
  onLocalVideoReady,
}) => {
  const internalRef = useRef<HTMLVideoElement | null>(null);

  const assignRef = useCallback(
    (el: HTMLVideoElement | null) => {
      internalRef.current = el;
      if (!isLocal && onRegisterRemoteVideo) {
        onRegisterRemoteVideo(el);
      }
    },
    [isLocal, onRegisterRemoteVideo]
  );

  useEffect(() => {
    const el = internalRef.current;
    if (!el) return;

    if (isLocal) {
      el.muted = true;
      el.defaultMuted = true;
      el.volume = 0;

      if (el.srcObject !== stream) {
        el.srcObject = stream;
      }

      if (stream) {
        el.play().catch(() => {});
      }
      return;
    }

    // Remote video: register directly & trigger immediate play with muted autoplay fallback
    if (onRegisterRemoteVideo) {
      onRegisterRemoteVideo(el);
    } else if (el.srcObject !== stream) {
      el.srcObject = stream;
      if (stream) {
        el.play().catch(() => {
          el.muted = true;
          el.play().catch(() => {});
        });
      }
    }
  }, [stream, isLocal, onRegisterRemoteVideo]);

  return (
    <video
      ref={assignRef}
      autoPlay
      playsInline
      muted={isLocal}
      controls={false}
      disablePictureInPicture
      disableRemotePlayback
      poster={TRANSPARENT_VIDEO_POSTER}
      onLoadedMetadata={isLocal ? onLocalVideoReady : undefined}
      onPlaying={isLocal ? onLocalVideoReady : undefined}
      className={`w-full h-full object-cover bg-black block ${mirror ? 'scale-x-[-1]' : ''} ${className}`}
    />
  );
};

interface VideoStageProps {
  role: CabinRole;
  onRoleChange: (role: CabinRole) => void;
  hostAddress: string;
  hostDisplay: string;
  activeWsUrl: string;
  localIp: string | null;
  isDetectingIp: boolean;
  isScanningSubnet: boolean;
  scanProgress: ScanProgress | null;
  isRefreshing: boolean;
  discoveredHost: string | null;
  layoutMode: VideoLayoutMode;
  onLayoutModeChange: (mode: VideoLayoutMode) => void;
  linkStatus: LinkStatus;
  linkStats: LinkStats;
  wsConnected: boolean;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  remoteAudioBlocked: boolean;
  onUnlockRemoteAudio: () => void;
  onRegisterRemoteVideo: (el: HTMLVideoElement | null) => void;
  onLocalVideoReady: () => void;
  mediaError: string | null;
  isCameraSwitching: boolean;
  isMicMuted: boolean;
  isCamOff: boolean;
  facingMode: FacingMode;
  isSwapped: boolean;
  onToggleSwap: () => void;
  onRetryLocalMedia: () => Promise<void>;
  onRefreshConnection: (options?: RefreshConnectionOptions) => Promise<void>;
  onOpenSettings: () => void;
  onRequestExit: () => void;
  wakeLockActive: boolean;
  elapsedLabel: string | null;
  showFrameToggle: boolean;
  ruggedFrameEnabled: boolean;
  onToggleRuggedFrame: () => void;
}

export const VideoStage: React.FC<VideoStageProps> = ({
  role,
  onRoleChange,
  hostAddress,
  hostDisplay,
  activeWsUrl,
  localIp,
  isDetectingIp,
  isScanningSubnet,
  scanProgress,
  isRefreshing,
  discoveredHost,
  layoutMode,
  onLayoutModeChange,
  linkStatus,
  linkStats,
  wsConnected,
  localStream,
  remoteStream,
  remoteAudioBlocked,
  onUnlockRemoteAudio,
  onRegisterRemoteVideo,
  onLocalVideoReady,
  mediaError,
  isCameraSwitching,
  isMicMuted,
  isCamOff,
  facingMode,
  isSwapped,
  onToggleSwap,
  onRetryLocalMedia,
  onRefreshConnection,
  onOpenSettings,
  onRequestExit,
  wakeLockActive,
  elapsedLabel,
  showFrameToggle,
  ruggedFrameEnabled,
  onToggleRuggedFrame,
}) => {
  const [fsNotice, setFsNotice] = useState<string | null>(null);
  const lastTapAtRef = useRef<number>(0);
  const fsTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (fsTimerRef.current !== null) {
        window.clearTimeout(fsTimerRef.current);
      }
    };
  }, []);

  const showFsNotice = useCallback((label: string) => {
    setFsNotice(label);
    if (fsTimerRef.current !== null) {
      window.clearTimeout(fsTimerRef.current);
    }
    fsTimerRef.current = window.setTimeout(() => {
      setFsNotice(null);
      fsTimerRef.current = null;
    }, 1500);
  }, []);

  const toggleDocumentFullscreen = useCallback(async () => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const root = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };

    try {
      const isFs = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
      if (isFs) {
        if (doc.exitFullscreen) {
          await doc.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
        showFsNotice('MODE NORMAL');
      } else {
        if (root.requestFullscreen) {
          await root.requestFullscreen();
        } else if (root.webkitRequestFullscreen) {
          await root.webkitRequestFullscreen();
        }
        showFsNotice('FULLSCREEN AKTIF');
      }
    } catch {
      // Silently ignore when WebView/iframe blocks Fullscreen API
    }
  }, [showFsNotice]);

  const isInteractiveTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof HTMLElement)) return false;
    return Boolean(target.closest('button, input, textarea, select, label, a, [role="button"]'));
  };

  const handleStageDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (isInteractiveTarget(e.target)) return;
      void toggleDocumentFullscreen();
    },
    [toggleDocumentFullscreen]
  );

  const handleStagePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType !== 'touch') return;
      if (isInteractiveTarget(e.target)) return;
      const now = Date.now();
      if (now - lastTapAtRef.current < 320) {
        lastTapAtRef.current = 0;
        void toggleDocumentFullscreen();
      } else {
        lastTapAtRef.current = now;
      }
    },
    [toggleDocumentFullscreen]
  );

  const hostIpOnly = (discoveredHost || hostDisplay).split(':')[0] || 'LAN';
  const remoteCallsign =
    role === 'host'
      ? 'CABIN FDC (LAN)'
      : discoveredHost || hostAddress
        ? `COMMAND POST (${hostIpOnly})`
        : 'COMMAND POST (AUTO-SCAN)';
  const localCallsign =
    role === 'host' ? 'COMMAND POST (LOKAL)' : 'CABIN FDC (LOKAL)';
  const localFullCallsign =
    role === 'host'
      ? `COMMAND POST (${localIp || 'HOST'})`
      : `CABIN FDC (${localIp || 'CLIENT'})`;

  // Keep <video> mounted whenever a live track exists so onLoadedMetadata / onPlaying fire immediately
  const hasLiveLocalTrack = Boolean(
    localStream && localStream.getVideoTracks().some((t) => t.readyState === 'live') && !isCamOff
  );
  const hasRemoteVideo = Boolean(remoteStream && remoteStream.getTracks().length > 0);
  const mirrorLocal = facingMode === 'user';

  const fpsDisplay = linkStats.fps !== null ? String(linkStats.fps) : '--';
  const latencyDisplay =
    linkStats.latencyMs !== null ? `${linkStats.latencyMs}ms` : '--';
  const telemetryLine = `FPS: ${fpsDisplay} / LATENCY: ${latencyDisplay} (LAN ONLY)`;

  const renderLocalSwitchingOverlay = (isSmall: boolean) => (
    <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center bg-black/75 text-center px-2">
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
    </div>
  );

  const renderLocalPlaceholder = (isSmall: boolean) => (
    <div className="w-full h-full flex flex-col items-center justify-center bg-black text-slate-400 px-2 text-center">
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
              isSmall ? 'text-[8px]' : 'text-xs'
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
                isSmall ? 'px-1.5 py-0.5 text-[8px]' : 'px-3 py-1 text-xs'
              }`}
            >
              Aktifkan
            </button>
          )}
        </>
      )}
    </div>
  );

  const renderLocalFeed = (isSmall: boolean) => (
    <div className="relative w-full h-full bg-black overflow-hidden">
      {hasLiveLocalTrack ? (
        <>
          <MediaVideo
            stream={localStream}
            isLocal
            mirror={mirrorLocal}
            onLocalVideoReady={onLocalVideoReady}
          />
          {isCameraSwitching && renderLocalSwitchingOverlay(isSmall)}
        </>
      ) : (
        renderLocalPlaceholder(isSmall)
      )}
    </div>
  );

  const renderAudioUnlockBanner = () =>
    hasRemoteVideo && remoteAudioBlocked ? (
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30">
        <button
          type="button"
          onClick={onUnlockRemoteAudio}
          className="min-h-[44px] px-4 sm:px-5 rounded-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold uppercase tracking-[0.06em] text-xs sm:text-sm shadow-[0_8px_28px_rgba(0,0,0,0.85)] border-2 border-amber-200 flex items-center gap-2 cursor-pointer transition-transform active:scale-[0.97] whitespace-nowrap"
        >
          <Volume2 className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
          <span>AKTIFKAN AUDIO</span>
        </button>
      </div>
    ) : null;

  const renderCornerTools = () => (
    <div className="flex items-center gap-1 mt-1.5 pointer-events-auto">
      {/* Compact quick station role switch in corner */}
      <button
        type="button"
        onClick={() => onRoleChange(role === 'host' ? 'client' : 'host')}
        title={
          role === 'host'
            ? 'Aktif: COMMAND POST (HOST). Klik untuk ubah ke CABIN FDC (CLIENT)'
            : 'Aktif: CABIN FDC (CLIENT). Klik untuk ubah ke COMMAND POST (HOST)'
        }
        aria-label="Ubah cepat posisi pos Command Post atau Cabin FDC"
        className={`h-7 sm:h-8 px-2 rounded bg-slate-950/85 border font-mono text-[10px] font-semibold uppercase tracking-wide flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
          role === 'host'
            ? 'border-emerald-400/60 text-emerald-200 hover:border-emerald-300'
            : 'border-amber-400/60 text-amber-200 hover:border-amber-300'
        }`}
      >
        <span>{role === 'host' ? 'HOST' : 'CLIENT'}</span>
      </button>

      <button
        type="button"
        onClick={() => void onRefreshConnection({ clearSavedIp: role === 'client' })}
        title="Refresh Koneksi & Pindai Ulang Jaringan LAN"
        aria-label="Refresh koneksi jaringan lokal"
        className="h-7 w-7 sm:h-8 sm:w-8 rounded bg-slate-950/80 border border-emerald-500/40 hover:border-emerald-300 text-emerald-300 hover:text-emerald-200 flex items-center justify-center cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
      >
        <RefreshCw
          className={`w-3.5 h-3.5 ${isRefreshing || isScanningSubnet ? 'animate-spin' : ''}`}
        />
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
        title="Pengaturan Posisi Pos & IP Host LAN"
        aria-label="Buka pengaturan posisi pos dan IP host"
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

      {/* Tombol Exit APK */}
      <button
        type="button"
        onClick={onRequestExit}
        title="Keluar Aplikasi (Exit APK)"
        aria-label="Keluar dari aplikasi APK"
        className="h-7 sm:h-8 px-1.5 sm:px-2 rounded bg-rose-950/85 hover:bg-rose-800/90 border border-rose-500/65 hover:border-rose-300 text-rose-200 hover:text-white font-mono text-[9.5px] font-semibold uppercase tracking-wide flex items-center gap-1 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 whitespace-nowrap"
      >
        <Power className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden sm:inline">EXIT</span>
      </button>
    </div>
  );

  const renderWakeLockMicroBadge = () => (
    <div className="pointer-events-none absolute bottom-2 left-2.5 sm:bottom-3 sm:left-3 z-20 inline-flex items-center gap-1.5 rounded bg-slate-950/75 border border-emerald-500/30 px-1.5 py-0.5 backdrop-blur-xs">
      <span
        className={`h-1.5 w-1.5 rounded-full shrink-0 ${
          wakeLockActive ? 'bg-[#5ee872]' : 'bg-amber-300/90'
        }`}
        aria-hidden="true"
      />
      <span
        className={`font-mono uppercase tracking-[0.06em] text-[8.5px] sm:text-[9.5px] leading-none whitespace-nowrap ${
          wakeLockActive ? 'text-[#5ee872]' : 'text-amber-200/90'
        }`}
      >
        {wakeLockActive ? 'WAKELOCK ACTIVE' : 'WAKELOCK STANDBY'}
      </span>
      {elapsedLabel && (
        <span className="font-mono tabular-nums text-[8.5px] sm:text-[9.5px] leading-none text-emerald-100/95 border-l border-emerald-500/35 pl-1.5 whitespace-nowrap">
          {elapsedLabel}
        </span>
      )}
    </div>
  );

  const mainShowsLocal = isSwapped;

  const standbyProps = {
    role,
    onRoleChange,
    hostAddress,
    activeWsUrl,
    linkStatus,
    wsConnected,
    localIp,
    isDetectingIp,
    isScanningSubnet,
    scanProgress,
    isRefreshing,
    discoveredHost,
    onRefreshConnection,
  };

  const pipHeaderLabel = mainShowsLocal
    ? role === 'host'
      ? 'CABIN FDC (LAWAN)'
      : 'COMMAND POST (LAWAN)'
    : localCallsign;

  return (
    <main className="flex-1 min-h-0 w-full h-full p-0 m-0 bg-black flex flex-col overflow-hidden">
      {/* 100% Edge-to-Edge Video Stage (double-tap toggles fullscreen) */}
      <div
        onDoubleClick={handleStageDoubleClick}
        onPointerUp={handleStagePointerUp}
        className="relative flex-1 min-h-0 w-full h-full bg-black overflow-hidden"
      >
        <TacticalCornerFrame />

        {fsNotice && (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-none absolute bottom-8 left-2.5 sm:bottom-9 sm:left-3 z-30 rounded bg-slate-950/90 border border-emerald-400/60 px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-[0.08em] text-emerald-200 shadow-lg"
          >
            {fsNotice}
          </div>
        )}

        {layoutMode === 'split' ? (
          <div className="relative h-full w-full grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-emerald-500/35">
            {/* Remote Cabin Pane */}
            <section className="relative h-full w-full overflow-hidden bg-black">
              {hasRemoteVideo ? (
                <MediaVideo
                  stream={remoteStream}
                  isLocal={false}
                  onRegisterRemoteVideo={onRegisterRemoteVideo}
                />
              ) : (
                <StandbyOverlay {...standbyProps} compact />
              )}
              <div className="pointer-events-none absolute top-2.5 left-3 max-w-[70%] truncate z-20 font-display font-bold uppercase tracking-[0.04em] text-sm sm:text-base text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]">
                {remoteCallsign}
              </div>
              {renderWakeLockMicroBadge()}
              {renderAudioUnlockBanner()}
            </section>

            {/* Local Cabin Pane (strictly muted) */}
            <section className="relative h-full w-full overflow-hidden bg-black">
              {renderLocalFeed(false)}
              {/* Bottom-left local label so top-right FPS/LATENCY never collides on narrow panes */}
              <div className="pointer-events-none absolute bottom-2 left-4 z-20 inline-flex items-center gap-1.5 rounded bg-slate-950/80 border border-emerald-500/35 px-2 py-0.5 font-display font-bold uppercase tracking-[0.04em] text-[11px] sm:text-xs text-amber-200">
                <span>{localCallsign}</span>
                {isMicMuted && <MicOff className="w-3 h-3 text-rose-400 shrink-0" />}
              </div>
              <div className="pointer-events-none absolute top-3 right-4 z-20 flex flex-col items-end">
                <span className="rounded bg-slate-950/75 border border-emerald-500/30 px-2 py-0.5 font-display tabular-nums tracking-[0.04em] text-[9.5px] sm:text-[11px] leading-none text-emerald-100 whitespace-nowrap">
                  {telemetryLine}
                </span>
                {renderCornerTools()}
              </div>
            </section>
          </div>
        ) : (
          /* Default Fullscreen Remote Video + Self-Contained Bottom-Right PiP */
          <div className="relative h-full w-full overflow-hidden bg-black">
            {mainShowsLocal ? (
              renderLocalFeed(false)
            ) : hasRemoteVideo ? (
              <MediaVideo
                stream={remoteStream}
                isLocal={false}
                onRegisterRemoteVideo={onRegisterRemoteVideo}
              />
            ) : (
              <StandbyOverlay {...standbyProps} />
            )}

            {/* Top Subtle Scrim for Label Legibility */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/70 via-black/25 to-transparent z-10"
            />

            {/* Top-Left Feed Label (clamped so it never crosses top-right telemetry) */}
            <div className="pointer-events-none absolute top-2.5 left-3 sm:top-3 sm:left-4 max-w-[44%] sm:max-w-[52%] z-20">
              <div className="font-display font-bold uppercase tracking-[0.03em] text-[13px] sm:text-[18px] lg:text-[20px] leading-none text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.98)] truncate">
                {mainShowsLocal ? localFullCallsign : remoteCallsign}
              </div>
            </div>

            {/* Top-Right Compact FPS / LATENCY (top-3 right-4) + Corner Tools */}
            <div className="pointer-events-none absolute top-2.5 right-3 sm:top-3 sm:right-4 z-20 flex flex-col items-end">
              {hasRemoteVideo && (
                <div className="rounded bg-slate-950/75 border border-emerald-500/30 px-2 py-0.5 font-display tabular-nums font-medium uppercase tracking-[0.035em] text-[9px] sm:text-[11px] leading-none text-emerald-100 drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)] whitespace-nowrap">
                  {telemetryLine}
                </div>
              )}
              {renderCornerTools()}
            </div>

            {/* Bottom-Left Tiny WakeLock Micro-Badge (freed vertical space from bottom dock) */}
            {renderWakeLockMicroBadge()}

            {renderAudioUnlockBanner()}

            {/* Bottom-Right Picture-in-Picture (PiP) — Label neatly INSIDE the PiP header bar */}
            <div className="absolute bottom-2 right-2.5 sm:bottom-3 sm:right-3 z-20">
              <div
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleSwap();
                }}
                onDoubleClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onToggleSwap();
                  }
                }}
                aria-label="Tukar tampilan layar penuh antara kamera lokal dan kabin lawan"
                title="Klik untuk menukar layar penuh"
                className="group w-28 sm:w-44 md:w-48 overflow-hidden rounded border-2 border-emerald-400/80 bg-black shadow-[0_8px_24px_rgba(0,0,0,0.92)] cursor-pointer transition-transform duration-150 hover:border-amber-300 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 flex flex-col"
              >
                {/* Internal PiP Header Bar (prevents COMMAND POST (LOKAL) from colliding with top-right FPS/LATENCY) */}
                <div className="pointer-events-none shrink-0 bg-slate-950/95 border-b border-emerald-500/40 px-1.5 sm:px-2 py-0.5 flex items-center justify-between gap-1">
                  <span className="font-display font-bold uppercase tracking-[0.03em] text-[7.5px] sm:text-[9.5px] leading-none text-emerald-100 truncate">
                    {pipHeaderLabel}
                  </span>
                  <span className="flex items-center gap-0.5 sm:gap-1 shrink-0 text-emerald-300/90 group-hover:text-white transition-colors">
                    {!mainShowsLocal && isMicMuted && (
                      <MicOff className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-rose-400" />
                    )}
                    <ArrowLeftRight className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                  </span>
                </div>

                {/* Responsive PiP Video Viewport (w-28 h-20 on phones, w-44 h-28 on tablets) */}
                <div className="relative w-full h-20 sm:h-28 [@media(max-height:460px)]:h-14 bg-black overflow-hidden">
                  {mainShowsLocal ? (
                    hasRemoteVideo ? (
                      <MediaVideo
                        stream={remoteStream}
                        isLocal={false}
                        onRegisterRemoteVideo={onRegisterRemoteVideo}
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center bg-black text-center px-1.5">
                        <span className="w-2 h-2 rounded-full bg-amber-400 animate-status-blink" />
                        <span className="mt-1 font-mono text-[7.5px] sm:text-[8.5px] text-amber-300 uppercase">
                          STANDBY LAWAN
                        </span>
                      </div>
                    )
                  ) : (
                    renderLocalFeed(true)
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
};
