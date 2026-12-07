import React, { useEffect, useState } from 'react';
import { Network, RefreshCw } from 'lucide-react';
import type {
  CabinRole,
  LinkStatus,
  RefreshConnectionOptions,
  ScanProgress,
} from '../hooks/useTacticalVidcomm';

interface StandbyOverlayProps {
  role: CabinRole;
  onRoleChange: (role: CabinRole) => void;
  hostAddress: string;
  activeWsUrl: string;
  linkStatus: LinkStatus;
  wsConnected: boolean;
  localIp: string | null;
  isDetectingIp: boolean;
  isScanningSubnet: boolean;
  scanProgress: ScanProgress | null;
  isRefreshing: boolean;
  discoveredHost: string | null;
  onRefreshConnection: (options?: RefreshConnectionOptions) => Promise<void>;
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
 * Minimalist centered standby card shown ONLY while waiting for the peer cabin.
 * Displays detected local LAN IP, live parallel subnet scan status,
 * prominent REFRESH KONEKSI button, and optional manual IP Host override.
 * Disappears automatically the moment 2-way LAN video connects.
 */
export const StandbyOverlay: React.FC<StandbyOverlayProps> = ({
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
  compact = false,
}) => {
  const [draftHost, setDraftHost] = useState(hostAddress);

  useEffect(() => {
    setDraftHost(hostAddress);
  }, [hostAddress]);

  const stationName = role === 'host' ? 'COMMAND POST (HOST)' : 'CABIN FDC (CLIENT)';
  const isNegotiating = linkStatus === 'negotiating';
  const isActivelyScanning = isRefreshing || (role === 'client' && isScanningSubnet);

  const localIpText = localIp
    ? localIp
    : isDetectingIp
      ? 'Mendeteksi IP Wi-Fi...'
      : 'Menunggu Wi-Fi / izin';

  const scanPct =
    scanProgress && scanProgress.total > 0
      ? Math.max(6, Math.min(100, Math.round((scanProgress.scanned / scanProgress.total) * 100)))
      : isRefreshing
        ? 22
        : 12;

  const scanCaption = (() => {
    if (isRefreshing) {
      return 'Mereset koneksi & mendeteksi ulang IP Wi-Fi...';
    }
    if (!scanProgress) {
      return 'Mencari Host pada port :8080...';
    }
    if (scanProgress.phase === 'priority') {
      return `Cek IP tersimpan & Gateway (${scanProgress.scanned}/${scanProgress.total})`;
    }
    const prefixLabel = scanProgress.subnetPrefix ? `${scanProgress.subnetPrefix}x` : 'Subnet LAN';
    return `${prefixLabel} • ${scanProgress.scanned}/${scanProgress.total} IP`;
  })();

  const handleApplyManualIp = () => {
    const cleaned = draftHost.trim();
    if (!cleaned) {
      void onRefreshConnection({ clearSavedIp: true });
      return;
    }
    void onRefreshConnection({ manualHost: cleaned });
  };

  const handleRefreshClick = () => {
    if (role === 'client') {
      const cleaned = draftHost.trim();
      const hasEditedManual = cleaned.length > 0 && cleaned !== hostAddress.trim();
      if (hasEditedManual) {
        void onRefreshConnection({ manualHost: cleaned });
        return;
      }
      void onRefreshConnection({ clearSavedIp: true });
      return;
    }
    void onRefreshConnection();
  };

  const badgeLabel = isRefreshing
    ? 'MEMINDAI JARINGAN LOKAL...'
    : isNegotiating
      ? 'MENGHUBUNGKAN...'
      : wsConnected
        ? role === 'host'
          ? 'SERVER LOKAL AKTIF'
          : 'HOST LAN DITEMUKAN'
        : isScanningSubnet
          ? 'MEMINDAI JARINGAN LOKAL...'
          : 'AUTO-SCAN LAN AKTIF';

  return (
    <div className="relative h-full w-full flex flex-col items-center justify-center px-2.5 sm:px-4 py-2 tactical-stage-bg overflow-hidden">
      <div
        className={`relative z-20 w-full rounded-xl bg-slate-950/92 border border-emerald-500/35 shadow-[0_18px_46px_rgba(0,0,0,0.85)] text-center my-auto max-h-full overflow-y-auto tactical-scroll ${
          compact
            ? 'max-w-xs px-3 py-2.5'
            : 'max-w-[clamp(260px,92vw,440px)] px-3.5 sm:px-6 py-3 sm:py-5 [@media(max-height:520px)]:py-2 [@media(max-height:520px)]:px-3.5'
        }`}
      >
        {/* Status LED + Quick Role Switch in Top Row */}
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-800/90">
          <div className="inline-flex items-center gap-2 min-w-0">
            <span
              className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                (isNegotiating || wsConnected) && !isRefreshing
                  ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]'
                  : 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.85)] animate-status-blink'
              }`}
              aria-hidden="true"
            />
            <span className="font-mono text-[9.5px] sm:text-[10.5px] uppercase tracking-[0.1em] text-amber-300 truncate">
              {badgeLabel}
            </span>
          </div>

          {!compact && (
            <div
              className="inline-flex rounded-md bg-slate-900 border border-slate-700/80 p-0.5 shrink-0"
              role="group"
              aria-label="Ubah cepat posisi pos"
            >
              <button
                type="button"
                onClick={() => onRoleChange('host')}
                className={`px-2 py-0.5 rounded font-display font-semibold uppercase tracking-[0.05em] text-[10px] cursor-pointer transition-colors ${
                  role === 'host'
                    ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/60'
                    : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                HOST
              </button>
              <button
                type="button"
                onClick={() => onRoleChange('client')}
                className={`px-2 py-0.5 rounded font-display font-semibold uppercase tracking-[0.05em] text-[10px] cursor-pointer transition-colors ${
                  role === 'client'
                    ? 'bg-amber-500/25 text-amber-200 border border-amber-400/60'
                    : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                CLIENT
              </button>
            </div>
          )}
        </div>

        {/* Station Identity */}
        <p className="mt-2.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-slate-400">
          POSISI POS SAAT INI
        </p>
        <h2
          className={`mt-0.5 font-display font-bold uppercase tracking-[0.06em] text-white leading-tight ${
            compact ? 'text-base' : 'text-xl sm:text-[24px]'
          }`}
        >
          {stationName}
        </h2>

        {/* Prominent Local Device IP Readout */}
        <div className="mt-2.5 rounded-lg bg-slate-900/90 border border-emerald-500/30 px-3 py-1.5 flex items-center justify-center gap-2 flex-wrap">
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

        {/* Clean Standby / Scanning Status Line */}
        <p className="mt-2.5 text-[11.5px] sm:text-xs font-medium text-emerald-100/90 leading-snug text-balance">
          {isActivelyScanning
            ? 'MEMINDAI JARINGAN LOKAL...'
            : isNegotiating
              ? 'HANDSHAKE OTOMATIS • MEMBUKA VIDEO & SUARA 2 ARAH...'
              : role === 'host'
                ? 'MENUNGGU CABIN FDC TERHUBUNG DI WI-FI / HOTSPOT YANG SAMA...'
                : 'MENUNGGU COMMAND POST (HOST) ON DI WI-FI / HOTSPOT YANG SAMA...'}
        </p>

        {/* Live Parallel Subnet Scan Progress Bar (SVG, zero inline styles) */}
        {isActivelyScanning && (
          <div className="mt-2 space-y-1 text-left" aria-live="polite">
            <svg
              viewBox="0 0 100 3"
              preserveAspectRatio="none"
              className="w-full h-1.5 rounded-full overflow-hidden block"
              aria-hidden="true"
            >
              <rect x="0" y="0" width="100" height="3" fill="rgba(30,41,59,0.95)" />
              <rect
                x="0"
                y="0"
                width={scanPct}
                height="3"
                fill={role === 'client' ? '#34d399' : '#fbbf24'}
              />
            </svg>
            <div className="flex items-center justify-between font-mono tabular-nums text-[9.5px] text-slate-400">
              <span className="truncate">{scanCaption}</span>
              <span className="shrink-0 ml-2 text-emerald-300">{scanPct}%</span>
            </div>
          </div>
        )}

        {/* Prominent REFRESH KONEKSI Button */}
        <div className="mt-3">
          <button
            type="button"
            onClick={handleRefreshClick}
            disabled={isRefreshing}
            className="w-full min-h-[44px] px-4 rounded-lg bg-emerald-600/25 hover:bg-emerald-500/35 active:scale-[0.99] disabled:opacity-80 border border-emerald-400/75 text-emerald-100 font-display font-bold uppercase tracking-[0.08em] text-xs sm:text-[13px] inline-flex items-center justify-center gap-2 cursor-pointer transition-all shadow-[0_4px_16px_rgba(16,185,129,0.18)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
          >
            <RefreshCw
              className={`w-4 h-4 text-emerald-300 shrink-0 ${
                isActivelyScanning ? 'animate-spin' : ''
              }`}
              aria-hidden="true"
            />
            <span>{isRefreshing ? 'MEMINDAI JARINGAN LOKAL...' : 'REFRESH KONEKSI'}</span>
          </button>
        </div>

        {/* Footer Info: Local APK Server (HOST) or Optional Manual IP + OK (CLIENT) */}
        {!compact && (
          <div className="mt-3 pt-2.5 border-t border-slate-800/90">
            {role === 'host' ? (
              <div className="flex items-center justify-between gap-2 text-left font-mono text-[10px]">
                <span className="uppercase tracking-wider text-slate-400">Server Lokal APK</span>
                <span className="tabular-nums text-emerald-300 truncate">{activeWsUrl}</span>
              </div>
            ) : (
              <div className="space-y-1 text-left">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="standby-host-ip"
                    className="font-mono text-[9.5px] uppercase tracking-wider text-slate-400"
                  >
                    IP Host Manual (Opsional)
                  </label>
                  {discoveredHost && (
                    <span className="font-mono tabular-nums text-[9.5px] text-emerald-300 truncate">
                      Aktif: {discoveredHost}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="flex-1 min-w-0 flex items-center rounded-md bg-black/80 border border-slate-700 focus-within:border-emerald-400 px-2.5 min-h-[38px]">
                    <span className="font-mono text-[10.5px] text-emerald-400/80 select-none shrink-0 mr-0.5">
                      {/^wss?:\/\//i.test(draftHost.trim()) ? '' : 'ws://'}
                    </span>
                    <input
                      id="standby-host-ip"
                      type="text"
                      inputMode="url"
                      spellCheck={false}
                      autoComplete="off"
                      value={draftHost}
                      onChange={(e) => setDraftHost(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleApplyManualIp();
                        }
                      }}
                      placeholder="Auto-scan / 192.168.43.1:8080"
                      className="w-full min-w-0 bg-transparent font-mono tabular-nums text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleApplyManualIp}
                    title="Terapkan IP Host manual sekarang"
                    className="min-h-[38px] px-3.5 rounded-md bg-slate-800 hover:bg-emerald-600/30 border border-slate-600 hover:border-emerald-400 text-slate-100 font-display font-bold uppercase tracking-[0.06em] text-xs cursor-pointer shrink-0 transition-colors"
                  >
                    OK
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
