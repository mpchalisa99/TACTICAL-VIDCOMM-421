import { useEffect, useState } from 'react';
import { ControlDock } from './components/ControlDock';
import { NetworkSettingsModal } from './components/NetworkSettingsModal';
import { RuggedTabletFrame } from './components/RuggedTabletFrame';
import { TacticalHeader } from './components/TacticalHeader';
import { VideoStage } from './components/VideoStage';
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
  const { isInstalled } = usePWAInstall();
  const isBrowserOnline = useOnlineStatus();

  const [settingsOpen, setSettingsOpen] = useState(false);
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
    'Capacitor' in window &&
    Boolean(
      (
        window as unknown as {
          Capacitor?: { isNativePlatform?: () => boolean };
        }
      ).Capacitor?.isNativePlatform?.()
    );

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

  const canShowFrame = isWideViewport && !isInstalled && !isCapacitorNative;
  const ruggedFrameActive = canShowFrame && framePref;

  return (
    <>
      <RuggedTabletFrame enabled={ruggedFrameActive}>
        {/* 1. Tactical Top Header Bar (44px logos, gold title, single LED dot) */}
        <TacticalHeader
          linkStatus={vidcomm.linkStatus}
          isScanning={vidcomm.isRefreshing || (vidcomm.role === 'client' && vidcomm.isScanningSubnet)}
          wibTime={device.wibTime}
          batteryLevel={device.batteryLevel}
          batteryCharging={device.batteryCharging}
          isBrowserOnline={isBrowserOnline}
        />

        {/* 2. Clean Emerald-Cornered Video Stage + Minimalist Standby Card + Clickable PiP */}
        <VideoStage
          role={vidcomm.role}
          onRoleChange={vidcomm.setRole}
          hostAddress={vidcomm.hostAddress}
          hostDisplay={vidcomm.hostDisplay}
          activeWsUrl={vidcomm.activeWsUrl}
          localIp={vidcomm.localIp}
          isDetectingIp={vidcomm.isDetectingIp}
          isScanningSubnet={vidcomm.isScanningSubnet}
          scanProgress={vidcomm.scanProgress}
          isRefreshing={vidcomm.isRefreshing}
          discoveredHost={vidcomm.discoveredHost}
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
          onRefreshConnection={vidcomm.refreshConnection}
          onOpenSettings={() => setSettingsOpen(true)}
          showFrameToggle={canShowFrame}
          ruggedFrameEnabled={ruggedFrameActive}
          onToggleRuggedFrame={toggleRuggedFrame}
        />

        {/* 3. WakeLock Status Strip & Floating 3-Pill Control Bar */}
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

      {/* Station Role & LAN Host IP Settings Modal */}
      <NetworkSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        role={vidcomm.role}
        onRoleChange={vidcomm.setRole}
        hostAddress={vidcomm.hostAddress}
        activeWsUrl={vidcomm.activeWsUrl}
        localIp={vidcomm.localIp}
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
        onRefreshConnection={vidcomm.refreshConnection}
        onDisconnectCall={vidcomm.disconnectCall}
      />
    </>
  );
}
