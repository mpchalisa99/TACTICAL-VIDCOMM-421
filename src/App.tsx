import { useEffect, useState } from 'react';
import { ControlDock } from './components/ControlDock';
import { NetworkSettingsModal } from './components/NetworkSettingsModal';
import { QrPairingModal } from './components/QrPairingModal';
import { RuggedTabletFrame } from './components/RuggedTabletFrame';
import { TacticalHeader } from './components/TacticalHeader';
import { VideoStage } from './components/VideoStage';
import { XiaomiHelpModal } from './components/XiaomiHelpModal';
import { useDeviceStatus } from './hooks/useDeviceStatus';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWAInstall';
import { useTacticalVidcomm } from './hooks/useTacticalVidcomm';

const STORAGE_FRAME_KEY = 'vidcomm421.ruggedFrame';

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
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const isBrowserOnline = useOnlineStatus();

  const [qrOpen, setQrOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [xiaomiHelpOpen, setXiaomiHelpOpen] = useState(false);
  const [iosGuideOpen, setIosGuideOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [framePref, setFramePref] = useState<boolean>(readInitialFramePref);
  const [isWideViewport, setIsWideViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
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
        setQrOpen(false);
        setSettingsOpen(false);
        setXiaomiHelpOpen(false);
        setIosGuideOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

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

  const canShowFrame = isWideViewport && !isInstalled;
  const ruggedFrameActive = canShowFrame && framePref;
  const showPwaInstall = !isInstalled && (isInstallable || isIOS);

  const handleTriggerPwaInstall = () => {
    if (isInstallable) {
      void install();
    } else if (isIOS) {
      setIosGuideOpen(true);
    }
  };

  return (
    <>
      <RuggedTabletFrame enabled={ruggedFrameActive}>
        {/* 1. Olive Camo Tactical Header + Telemetry Sub-Strip */}
        <TacticalHeader
          linkStatus={vidcomm.linkStatus}
          hostDisplay={vidcomm.hostDisplay}
          wibTime={device.wibTime}
          batteryLevel={device.batteryLevel}
          batteryCharging={device.batteryCharging}
          isBrowserOnline={isBrowserOnline}
        />

        {/* 2. Notched Green Tactical Video Stage + Twin Radars + Inline Offline QR Pairing + Amber PiP */}
        <VideoStage
          role={vidcomm.role}
          onRoleChange={vidcomm.setRole}
          hostAddress={vidcomm.hostAddress}
          hostDisplay={vidcomm.hostDisplay}
          onHostAddressChange={vidcomm.setHostAddress}
          layoutMode={vidcomm.layoutMode}
          onLayoutModeChange={vidcomm.setLayoutMode}
          linkStatus={vidcomm.linkStatus}
          linkStats={vidcomm.linkStats}
          wsUnavailable={vidcomm.wsUnavailable}
          reconnectAttempts={vidcomm.reconnectAttempts}
          mixedContentBlocked={vidcomm.mixedContentBlocked}
          localStream={vidcomm.localStream}
          remoteStream={vidcomm.remoteStream}
          mediaError={vidcomm.mediaError}
          isCameraSwitching={vidcomm.isCameraSwitching}
          isMicMuted={vidcomm.isMicMuted}
          isCamOff={vidcomm.isCamOff}
          facingMode={vidcomm.facingMode}
          isSwapped={vidcomm.isSwapped}
          manualPairing={vidcomm.manualPairing}
          qrModalOpen={qrOpen}
          onToggleSwap={vidcomm.toggleSwap}
          onRetryLocalMedia={vidcomm.retryLocalMedia}
          onReleaseLocalCamera={vidcomm.releaseLocalCamera}
          onResumeLocalCamera={vidcomm.resumeLocalCamera}
          onCreateOffer={vidcomm.createManualOffer}
          onAcceptOfferCreateAnswer={vidcomm.acceptManualOfferAndCreateAnswer}
          onApplyAnswer={vidcomm.applyManualAnswer}
          onResetManual={vidcomm.resetManualPairing}
          onForceReconnect={vidcomm.forceReconnect}
          onOpenQrPairing={() => setQrOpen(true)}
          onOpenXiaomiHelp={() => setXiaomiHelpOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          showFrameToggle={canShowFrame}
          ruggedFrameEnabled={ruggedFrameActive}
          onToggleRuggedFrame={toggleRuggedFrame}
          showPwaInstall={showPwaInstall}
          onTriggerPwaInstall={handleTriggerPwaInstall}
        />

        {/* 3. Fully Contained Bottom Status Strip & Cybernetic 3-Pill Control Dock */}
        <ControlDock
          isMicMuted={vidcomm.isMicMuted}
          isCamOff={vidcomm.isCamOff}
          facingMode={vidcomm.facingMode}
          wakeLockActive={vidcomm.wakeLockActive}
          linkStatus={vidcomm.linkStatus}
          batteryLevel={device.batteryLevel}
          batteryCharging={device.batteryCharging}
          isBrowserOnline={isBrowserOnline}
          elapsedLabel={formatElapsed(vidcomm.connectedSince, nowMs)}
          onToggleMic={vidcomm.toggleMic}
          onToggleCam={vidcomm.toggleCam}
          onFlipCamera={() => void vidcomm.flipCamera()}
        />
      </RuggedTabletFrame>

      {/* Full Modal: Direct QR Offline Pairing + Auto-WS Server / APK Capacitor Tab */}
      <QrPairingModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        role={vidcomm.role}
        onRoleChange={vidcomm.setRole}
        hostDisplay={vidcomm.hostDisplay}
        mixedContentBlocked={vidcomm.mixedContentBlocked}
        linkActive={vidcomm.linkStatus === 'active'}
        localStream={vidcomm.localStream}
        manualPairing={vidcomm.manualPairing}
        onCreateOffer={vidcomm.createManualOffer}
        onAcceptOfferCreateAnswer={vidcomm.acceptManualOfferAndCreateAnswer}
        onApplyAnswer={vidcomm.applyManualAnswer}
        onResetManual={vidcomm.resetManualPairing}
        onReleaseLocalCamera={vidcomm.releaseLocalCamera}
        onResumeLocalCamera={vidcomm.resumeLocalCamera}
        onOpenXiaomiHelp={() => setXiaomiHelpOpen(true)}
      />

      {/* Role / Host IP / Layout / WakeLock Settings Modal */}
      <NetworkSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        role={vidcomm.role}
        onRoleChange={vidcomm.setRole}
        hostAddress={vidcomm.hostAddress}
        onHostAddressChange={vidcomm.setHostAddress}
        layoutMode={vidcomm.layoutMode}
        onLayoutModeChange={vidcomm.setLayoutMode}
        linkStatus={vidcomm.linkStatus}
        iceState={vidcomm.iceState}
        localCandidates={vidcomm.localCandidates}
        wakeLockActive={vidcomm.wakeLockActive}
        wakeLockSupported={vidcomm.wakeLockSupported}
        onForceReconnect={vidcomm.forceReconnect}
        onDisconnectCall={vidcomm.disconnectCall}
        pwaInstallable={isInstallable}
        pwaInstalled={isInstalled}
        isIOS={isIOS}
        onInstallPWA={install}
        onOpenXiaomiHelp={() => setXiaomiHelpOpen(true)}
      />

      {/* Poco / Xiaomi MIUI & HyperOS PWA Shortcut Permission Modal */}
      <XiaomiHelpModal
        open={xiaomiHelpOpen}
        onClose={() => setXiaomiHelpOpen(false)}
      />

      {/* iOS Safari Guided Install Sheet */}
      {iosGuideOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setIosGuideOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-xl bg-slate-950 border border-emerald-500/40 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display font-bold uppercase text-base text-slate-100">
              Pasang di iPad / iPhone
            </h3>
            <ol className="mt-3 space-y-2 text-xs text-slate-300 list-decimal list-inside leading-relaxed">
              <li>
                Ketuk ikon <strong>Bagikan (Share)</strong> pada bilah Safari.
              </li>
              <li>
                Pilih <strong>Tambahkan ke Layar Utama (Add to Home Screen)</strong>.
              </li>
              <li>
                Buka kembali <strong>VIDCOMM 421</strong> untuk mode layar penuh offline.
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setIosGuideOpen(false)}
              className="mt-4 w-full min-h-[42px] rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 cursor-pointer"
            >
              Tutup
            </button>
          </div>
        </div>
      )}
    </>
  );
}
