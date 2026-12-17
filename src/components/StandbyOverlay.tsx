import React from 'react';
import { Network, Wifi, WifiOff } from 'lucide-react';
import type {
  AutoRole,
  LinkStatus,
  RoleControlMode,
  ScanProgress,
} from '../hooks/useTacticalVidcomm';
import { ManualRoleControlPanel } from './ManualRoleControlPanel';

interface StandbyOverlayProps {
  roleMode: RoleControlMode;
  manualHostIp: string;
  autoRole: AutoRole;
  activeWsUrl: string;
  linkStatus: LinkStatus;
  wsConnected: boolean;
  localIp: string | null;
  isDetectingIp: boolean;
  isScanningSubnet: boolean;
  scanProgress: ScanProgress | null;
  isRefreshing: boolean;
  discoveredHost: string | null;
  isNetworkOffline: boolean;
  onForceHost: () => void;
  onForceClient: (optionalIp?: string) => void;
  onConnectManualHost: (rawIpInput: string) => boolean;
  onResetToAuto: () => void;
  compact?: boolean;
}

/**
 * Clean thin emerald-green corner brackets framing the video feed.
 * Zero radar sweeps, zero concentric circles, zero crosshair lines.
 */
export const TacticalCornerFrame: React.FC = () => (
  <div className="pointer-events-none absolute inset-0 z-10" aria-hidden="true">
    <span className="absolute top-1.5 left-1.5 w-4 h-4 sm:w-5 sm:h-5 border-t-2 border-l-2 border-emerald-400/80" />
    <span className="absolute top-1.5 right-1.5 w-4 h-4 sm:w-5 sm:h-5 border-t-2 border-r-2 border-emerald-400/80" />
    <span className="absolute bottom-1.5 left-1.5 w-4 h-4 sm:w-5 sm:h-5 border-b-2 border-l-2 border-emerald-400/80" />
    <span className="absolute bottom-1.5 right-1.5 w-4 h-4 sm:w-5 sm:h-5 border-b-2 border-r-2 border-emerald-400/80" />
  </div>
);

/**
 * Standby Card shown ONLY while waiting for the peer cabin on LAN.
 * Supports Zero-Touch Auto-Connect AND immediate Forced HOST / Forced CLIENT + Direct IP override.
 */
export const StandbyOverlay: React.FC<StandbyOverlayProps> = ({
  roleMode,
  manualHostIp,
  autoRole,
  activeWsUrl,
  linkStatus,
  wsConnected,
  localIp,
  isDetectingIp,
  isScanningSubnet,
  scanProgress,
  isRefreshing,
  discoveredHost,
  isNetworkOffline,
  onForceHost,
  onForceClient,
  onConnectManualHost,
  onResetToAuto,
  compact = false,
}) => {
  const isNegotiating = linkStatus === 'negotiating';
  const isActivelyScanning =
    roleMode === 'auto' && (autoRole === 'scanning' || isRefreshing || isScanningSubnet);

  const localIpText = localIp
    ? localIp
    : isNetworkOffline
      ? 'Wi-Fi Nonaktif'
      : isDetectingIp
        ? 'Mendeteksi IP Wi-Fi...'
        : 'Menunggu IP Wi-Fi...';

  const scanPct =
    scanProgress && scanProgress.total > 0
      ? Math.max(8, Math.min(100, Math.round((scanProgress.scanned / scanProgress.total) * 100)))
      : isRefreshing
        ? 25
        : 15;

  const scanCaption = (() => {
    if (isRefreshing) {
      return 'Mendeteksi ulang Wi-Fi & memindai subnet...';
    }
    if (!scanProgress) {
      return 'Cek cepat subnet aktif (port :8080)...';
    }
    const prefixLabel = scanProgress.subnetPrefix ? `${scanProgress.subnetPrefix}x` : 'Subnet LAN';
    return `${prefixLabel} • ${scanProgress.scanned}/${scanProgress.total} IP`;
  })();

  const modeTitle =
    roleMode === 'host'
      ? 'COMMAND POST (HOST MANUAL)'
      : roleMode === 'client'
        ? 'CABIN FDC (CLIENT MANUAL)'
        : autoRole === 'host'
          ? 'AUTO-HOST SIAGA'
          : autoRole === 'client'
            ? 'AUTO-CLIENT AKTIF'
            : 'ZERO-TOUCH AUTO-SCAN';

  const badgeLabel = isNetworkOffline
    ? 'WI-FI TERPUTUS • MENUNGGU JARINGAN'
    : isActivelyScanning
      ? 'MEMINDAI JARINGAN LOKAL...'
      : isNegotiating
        ? 'MENGHUBUNGKAN P2P...'
        : wsConnected
          ? roleMode === 'host' || autoRole === 'host'
            ? 'SERVER LOKAL SIAGA (:8080)'
            : 'TERHUBUNG KE HOST LAN'
          : roleMode === 'client'
            ? discoveredHost
              ? `MENYAMBUNG KE ${discoveredHost}...`
              : 'MENUNGGU IP COMMAND POST'
            : 'MENYIAPKAN SERVER LOKAL...';

  const statusGuidance = isNetworkOffline
    ? 'NYALAKAN WI-FI ATAU HOTSPOT — KONEKSI OTOMATIS MULAI DALAM < 1 DETIK'
    : roleMode === 'host'
      ? 'DIPAKSA HOST • MENUNGGU CABIN FDC MASUK KE PORT :8080...'
      : roleMode === 'client'
        ? discoveredHost
          ? `DIPAKSA CLIENT • MENYAMBUNG LANGSUNG KE ws://${discoveredHost}`
          : 'MASUKKAN IP COMMAND POST DI BAWAH LALU TEKAN SAMBUNGKAN SEKARANG'
        : isActivelyScanning
          ? 'MEMINDAI SUBNET WI-FI SECARA PARALEL (1,5 DETIK)...'
          : isNegotiating
            ? 'HANDSHAKE OTOMATIS • MEMBUKA VIDEO & SUARA 2 ARAH...'
            : autoRole === 'host'
              ? 'MENUNGGU PERANGKAT KEDUA (ATAU PILIH MODE MANUAL DI BAWAH)'
              : 'TERHUBUNG KE HOST LAN • MENYELARASKAN VIDEO P2P...';

  return (
    <div className="relative h-full w-full flex flex-col items-center justify-center px-2.5 sm:px-4 py-2 tactical-stage-bg overflow-hidden">
      <div
        className={`relative z-20 w-full rounded-xl bg-slate-950/92 border border-emerald-500/35 shadow-[0_18px_46px_rgba(0,0,0,0.85)] text-center my-auto max-h-full overflow-y-auto tactical-scroll ${
          compact
            ? 'max-w-sm px-3 py-2.5'
            : 'max-w-[clamp(270px,94vw,460px)] px-3.5 sm:px-5 py-3 sm:py-4 [@media(max-height:540px)]:py-2 [@media(max-height:540px)]:px-3'
        }`}
      >
        {/* Top Status Row */}
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800/90">
          <div className="inline-flex items-center gap-2 min-w-0">
            <span
              className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                isNetworkOffline
                  ? 'bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.85)]'
                  : (isNegotiating || wsConnected) && !isActivelyScanning
                    ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]'
                    : 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.85)] animate-status-blink'
              }`}
              aria-hidden="true"
            />
            <span className="font-mono text-[9.5px] sm:text-[10.5px] uppercase tracking-[0.07em] text-amber-300 truncate">
              {badgeLabel}
            </span>
          </div>

          <span
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider shrink-0 ${
              roleMode === 'auto'
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-amber-500/20 border-amber-400/60 text-amber-200'
            }`}
          >
            {isNetworkOffline ? (
              <WifiOff className="w-3 h-3 text-rose-300" aria-hidden="true" />
            ) : (
              <Wifi className="w-3 h-3" aria-hidden="true" />
            )}
            <span>{roleMode === 'auto' ? 'AUTO' : 'MANUAL'}</span>
          </span>
        </div>

        {/* Station Mode & Local Device IP */}
        <h2
          className={`mt-2 font-display font-bold uppercase tracking-[0.05em] text-white leading-tight ${
            compact ? 'text-sm sm:text-base' : 'text-lg sm:text-xl'
          }`}
        >
          {modeTitle}
        </h2>

        <div className="mt-2 rounded-lg bg-slate-900/90 border border-emerald-500/30 px-3 py-1.5 flex items-center justify-center gap-2 flex-wrap">
          <Network className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
          <span className="font-mono text-[10px] sm:text-[11px] uppercase tracking-[0.06em] text-slate-300">
            IP PERANGKAT INI:
          </span>
          <span
            className={`font-mono tabular-nums font-bold text-[11px] sm:text-xs ${
              localIp ? 'text-emerald-300' : 'text-amber-300'
            }`}
          >
            {localIpText}
          </span>
        </div>

        <p className="mt-2 text-[11px] sm:text-xs font-medium text-emerald-100/90 leading-snug text-balance">
          {statusGuidance}
        </p>

        {/* Live 1.5s Auto-Scan Progress Bar */}
        {isActivelyScanning && !isNetworkOffline && (
          <div className="mt-2 space-y-1 text-left" aria-live="polite">
            <svg
              viewBox="0 0 100 3"
              preserveAspectRatio="none"
              className="w-full h-1.5 rounded-full overflow-hidden block"
              aria-hidden="true"
            >
              <rect x="0" y="0" width="100" height="3" fill="rgba(30,41,59,0.95)" />
              <rect x="0" y="0" width={scanPct} height="3" fill="#34d399" />
            </svg>
            <div className="flex items-center justify-between font-mono tabular-nums text-[9.5px] text-slate-400">
              <span className="truncate">{scanCaption}</span>
              <span className="shrink-0 ml-2 text-emerald-300">{scanPct}%</span>
            </div>
          </div>
        )}

        {/* Forced Manual Role Selection + Direct IP Input */}
        <div className="mt-2.5 pt-2.5 border-t border-slate-800/90">
          <ManualRoleControlPanel
            roleMode={roleMode}
            manualHostIp={manualHostIp}
            localIp={localIp}
            wsConnected={wsConnected}
            discoveredHost={discoveredHost}
            onForceHost={onForceHost}
            onForceClient={onForceClient}
            onConnectManualHost={onConnectManualHost}
            onResetToAuto={onResetToAuto}
            compact={compact}
          />
        </div>

        {/* Active Target Signaling Endpoint */}
        {!compact && (
          <div className="mt-2.5 pt-2 border-t border-slate-800/90 flex items-center justify-between gap-2 text-left font-mono text-[10px]">
            <span className="uppercase tracking-wider text-slate-400">Target WebSocket</span>
            <span className="tabular-nums text-emerald-300 truncate">{activeWsUrl}</span>
          </div>
        )}
      </div>
    </div>
  );
};
