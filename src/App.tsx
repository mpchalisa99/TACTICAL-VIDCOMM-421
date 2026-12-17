import { useCallback, useEffect, useState } from 'react';
import { Power, RotateCcw } from 'lucide-react';
import { ControlDock } from './components/ControlDock';
import { NetworkSettingsModal } from './components/NetworkSettingsModal';
import { RuggedTabletFrame } from './components/RuggedTabletFrame';
import { TacticalHeader } from './components/TacticalHeader';
import { VideoStage } from './components/VideoStage';
import { useDeviceStatus } from './hooks/useDeviceStatus';
import { usePWAInstall } from './hooks/usePWAInstall';
import { useTacticalVidcomm } from './hooks/useTacticalVidcomm';

const STORAGE_FRAME_KEY = 'vidcomm421.ruggedFrame';

interface ExitCapableWindow extends Window {
  AndroidApp?: { exitApp?: () => void };
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: {
      App?: { exitApp?: () => Promise<void> | void };
    };
  };
}

interface ExitCapableNavigator extends Navigator {
  app?: { exitApp?: () => void };
}

function formatElapsed(sinceMs: number | null, nowMs: number): string | null {
  if (!sinceMs) return null;
  const totalSec = Math.max(0, Math.floor((nowMs - sinceMs) / 1000));
  const hrs = String(Math.floor(totalSec / 3600)).padStart(2, '0');
  const mins = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
  const secs = String(totalSec % 60).padStart(2, '0');
  return `${hrs}:${mins}:${secs}`;
}

function readInitialFramePref(): boolean {
  try {
    const saved = localStorage.getItem(STORAGE_FRAME_KEY);
    if (saved === '0') return false;
    if (saved === '1') return true;
  } catch {
    // ignore storage errors
  }
  return true;
}

export default function App() {
  const vidcomm = useTacticalVidcomm();
  const device = useDeviceStatus();
  const { isInstalled } = usePWAInstall();

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  const [exitedFallback, setExitedFallback] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [framePref, setFramePref] = useState<boolean>(readInitialFramePref);
  const [isWideViewport, setIsWideViewport] = useState(() =>
    typeof window !== 'undefined'
      ? window.innerWidth >= 1024 && window.innerHeight >= 680
      : true
  );

  // Inside native Capacitor Android APK, always render 100% edge-to-edge LCD without outer bezel
  const isCapacitorNative =
    typeof window !== 'undefined' &&
    Boolean((window as ExitCapableWindow).Capacitor?.isNativePlatform?.());

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px) and (min-height: 680px)');
    const sync = () => setIsWideViewport(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (!vidcomm.connectedSince) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [vidcomm.connectedSince]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSettingsOpen(false);
        if (!exitedFallback) {
          setExitConfirmOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [exitedFallback]);

  const toggleRuggedFrame = () => {
    setFramePref((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(STORAGE_FRAME_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const handleConfirmExitApk = useCallback(() => {
    // 1. Politely disconnect peer & release Android camera/mic hardware immediately
    try {
      vidcomm.disconnectCall();
    } catch {
      // ignore disconnect errors
    }
    try {
      vidcomm.localStream?.getTracks().forEach((track) => track.stop());
    } catch {
      // ignore track stop errors
    }

    // 2. Exit native Android APK via MainActivity JavascriptInterface or Capacitor App plugin
    const w = window as ExitCapableWindow;
    const nav = navigator as ExitCapableNavigator;

    try {
      if (w.AndroidApp?.exitApp) {
        w.AndroidApp.exitApp();
        return;
      }
    } catch {
      // fall through
    }

    try {
      if (w.Capacitor?.Plugins?.App?.exitApp) {
        void w.Capacitor.Plugins.App.exitApp();
        return;
      }
    } catch {
      // fall through
    }

    try {
      if (nav.app?.exitApp) {
        nav.app.exitApp();
        return;
      }
    } catch {
      // fall through
    }

    // 3. Standalone PWA / browser tab fallback
    try {
      window.close();
    } catch {
      // ignore browser block
    }

    setExitedFallback(true);
  }, [vidcomm]);

  const canShowFrame = isWideViewport && !isInstalled && !isCapacitorNative;
  const ruggedFrameActive = canShowFrame && framePref;
  const elapsedLabel = formatElapsed(vidcomm.connectedSince, nowMs);

  return (
    <>
      <RuggedTabletFrame enabled={ruggedFrameActive}>
        {/* 1. Slim Tactical Top Header Bar + Single Merged Status/Clock Strip */}
        <TacticalHeader
          linkStatus={vidcomm.linkStatus}
          isScanning={
            vidcomm.isRefreshing ||
            (vidcomm.roleMode === 'auto' &&
              (vidcomm.isScanningSubnet || vidcomm.autoRole === 'scanning'))
          }
          wibTime={device.wibTime}
        />

        {/* 2. 100% Edge-to-Edge Video Stage + WakeLock Micro-Badge + Exit APK + PiP */}
        <VideoStage
          roleMode={vidcomm.roleMode}
          manualHostIp={vidcomm.manualHostIp}
          autoRole={vidcomm.autoRole}
          activeWsUrl={vidcomm.activeWsUrl}
          localIp={vidcomm.localIp}
          peerLocalIp={vidcomm.peerLocalIp}
          isDetectingIp={vidcomm.isDetectingIp}
          isScanningSubnet={vidcomm.isScanningSubnet}
          scanProgress={vidcomm.scanProgress}
          isRefreshing={vidcomm.isRefreshing}
          discoveredHost={vidcomm.discoveredHost}
          isNetworkOffline={vidcomm.isNetworkOffline}
          layoutMode={vidcomm.layoutMode}
          onLayoutModeChange={vidcomm.setLayoutMode}
          linkStatus={vidcomm.linkStatus}
          linkStats={vidcomm.linkStats}
          wsConnected={vidcomm.wsConnected}
          localStream={vidcomm.localStream}
          remoteStream={vidcomm.remoteStream}
          remoteAudioBlocked={vidcomm.remoteAudioBlocked}
          onUnlockRemoteAudio={vidcomm.unlockRemoteAudio}
          onRegisterRemoteVideo={vidcomm.registerRemoteVideoElement}
          onLocalVideoReady={vidcomm.markLocalVideoReady}
          mediaError={vidcomm.mediaError}
          isCameraSwitching={vidcomm.isCameraSwitching}
          isMicMuted={vidcomm.isMicMuted}
          isCamOff={vidcomm.isCamOff}
          facingMode={vidcomm.facingMode}
          isSwapped={vidcomm.isSwapped}
          onToggleSwap={vidcomm.toggleSwap}
          onRetryLocalMedia={vidcomm.retryLocalMedia}
          onForceHost={vidcomm.forceCommandPostHost}
          onForceClient={vidcomm.forceCabinFdcClient}
          onConnectManualHost={vidcomm.connectToManualHost}
          onResetToAuto={vidcomm.resetToAutoMode}
          onRefreshConnection={vidcomm.refreshConnection}
          onOpenSettings={() => setSettingsOpen(true)}
          onRequestExit={() => {
            setExitedFallback(false);
            setExitConfirmOpen(true);
          }}
          wakeLockActive={vidcomm.wakeLockActive}
          elapsedLabel={elapsedLabel}
          showFrameToggle={canShowFrame}
          ruggedFrameEnabled={ruggedFrameActive}
          onToggleRuggedFrame={toggleRuggedFrame}
        />

        {/* 3. Slim 3-Pill Tactical Control Dock flush to bottom edge */}
        <ControlDock
          isMicMuted={vidcomm.isMicMuted}
          isCamOff={vidcomm.isCamOff}
          facingMode={vidcomm.facingMode}
          onToggleMic={vidcomm.toggleMic}
          onToggleCam={vidcomm.toggleCam}
          onFlipCamera={() => void vidcomm.flipCamera()}
        />
      </RuggedTabletFrame>

      {/* Diagnostics & Forced Manual Role Modal */}
      <NetworkSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        roleMode={vidcomm.roleMode}
        manualHostIp={vidcomm.manualHostIp}
        autoRole={vidcomm.autoRole}
        activeWsUrl={vidcomm.activeWsUrl}
        localIp={vidcomm.localIp}
        peerLocalIp={vidcomm.peerLocalIp}
        isDetectingIp={vidcomm.isDetectingIp}
        isScanningSubnet={vidcomm.isScanningSubnet}
        isRefreshing={vidcomm.isRefreshing}
        discoveredHost={vidcomm.discoveredHost}
        layoutMode={vidcomm.layoutMode}
        onLayoutModeChange={vidcomm.setLayoutMode}
        linkStatus={vidcomm.linkStatus}
        wsConnected={vidcomm.wsConnected}
        iceState={vidcomm.iceState}
        localCandidates={vidcomm.localCandidates}
        wakeLockActive={vidcomm.wakeLockActive}
        wakeLockSupported={vidcomm.wakeLockSupported}
        onForceHost={vidcomm.forceCommandPostHost}
        onForceClient={vidcomm.forceCabinFdcClient}
        onConnectManualHost={vidcomm.connectToManualHost}
        onResetToAuto={vidcomm.resetToAutoMode}
        onRefreshConnection={vidcomm.refreshConnection}
        onDisconnectCall={vidcomm.disconnectCall}
        onRequestExit={() => {
          setExitedFallback(false);
          setExitConfirmOpen(true);
        }}
      />

      {/* Exit APK Confirmation Modal (non-blocking, no window.confirm) */}
      {exitConfirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="exit-apk-title"
          onClick={() => {
            if (!exitedFallback) setExitConfirmOpen(false);
          }}
        >
          <div
            className="w-full max-w-xs sm:max-w-sm rounded-xl bg-slate-950 border border-rose-500/50 shadow-2xl p-5 text-center space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto w-11 h-11 rounded-full bg-rose-500/15 border border-rose-500/50 flex items-center justify-center text-rose-400">
              <Power className="w-5 h-5" />
            </div>

            {exitedFallback ? (
              <>
                <div className="space-y-1">
                  <h2
                    id="exit-apk-title"
                    className="font-display font-bold uppercase tracking-[0.06em] text-base text-white"
                  >
                    SESI INTERCOM DIHENTIKAN
                  </h2>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Kamera, mikrofon, dan koneksi LAN telah dilepas. Tutup tab browser ini atau
                    buka ulang aplikasi.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="w-full min-h-[42px] rounded-lg bg-emerald-600/25 hover:bg-emerald-500/35 border border-emerald-400/70 text-emerald-100 font-display font-bold uppercase tracking-[0.07em] text-xs inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>BUKA ULANG</span>
                </button>
              </>
            ) : (
              <>
                <div className="space-y-1">
                  <h2
                    id="exit-apk-title"
                    className="font-display font-bold uppercase tracking-[0.06em] text-base text-white"
                  >
                    KELUAR DARI APLIKASI?
                  </h2>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Koneksi video LAN P2P, kamera, mikrofon, dan server lokal akan dihentikan.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setExitConfirmOpen(false)}
                    className="min-h-[42px] rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-display font-semibold uppercase tracking-[0.06em] text-xs cursor-pointer transition-colors"
                  >
                    BATAL
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmExitApk}
                    className="min-h-[42px] rounded-lg bg-rose-600 hover:bg-rose-500 border border-rose-400/70 text-white font-display font-bold uppercase tracking-[0.06em] text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Power className="w-3.5 h-3.5" />
                    <span>KELUAR APK</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
