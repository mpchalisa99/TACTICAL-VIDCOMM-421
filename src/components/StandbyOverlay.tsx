import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { CabinRole, LinkStatus } from '../hooks/useTacticalVidcomm';

interface StandbyOverlayProps {
  role: CabinRole;
  onRoleChange: (role: CabinRole) => void;
  hostAddress: string;
  onHostAddressChange: (address: string) => void;
  activeWsUrl: string;
  linkStatus: LinkStatus;
  wsConnected: boolean;
  onForceReconnect: () => void;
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
 * Disappears automatically the moment 2-way LAN video connects.
 */
export const StandbyOverlay: React.FC<StandbyOverlayProps> = ({
  role,
  onRoleChange,
  hostAddress,
  onHostAddressChange,
  activeWsUrl,
  linkStatus,
  wsConnected,
  onForceReconnect,
  compact = false,
}) => {
  const [draftHost, setDraftHost] = useState(hostAddress);

  useEffect(() => {
    setDraftHost(hostAddress);
  }, [hostAddress]);

  const commitHost = () => {
    const cleaned = draftHost.trim();
    if (cleaned && cleaned !== hostAddress) {
      onHostAddressChange(cleaned);
    } else if (!cleaned) {
      setDraftHost(hostAddress);
    }
  };

  const stationName = role === 'host' ? 'COMMAND POST (HOST)' : 'CABIN FDC (CLIENT)';
  const isNegotiating = linkStatus === 'negotiating';

  return (
    <div className="relative h-full w-full flex flex-col items-center justify-center px-4 tactical-stage-bg overflow-hidden">
      <div
        className={`relative z-20 w-full rounded-xl bg-slate-950/90 border border-emerald-500/35 shadow-[0_18px_46px_rgba(0,0,0,0.82)] text-center ${
          compact ? 'max-w-xs px-4 py-5' : 'max-w-md px-5 sm:px-7 py-5 sm:py-6 mb-8 sm:mb-0'
        }`}
      >
        {/* Status LED + Quick Role Switch in Top Row */}
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-800/90">
          <div className="inline-flex items-center gap-2 min-w-0">
            <span
              className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                isNegotiating || wsConnected
                  ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]'
                  : 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.8)] animate-status-blink'
              }`}
              aria-hidden="true"
            />
            <span className="font-mono text-[10px] sm:text-[10.5px] uppercase tracking-[0.12em] text-amber-300 truncate">
              {isNegotiating
                ? 'MENGHUBUNGKAN...'
                : wsConnected
                  ? 'SERVER LAN TERHUBUNG'
                  : 'AUTO-CONNECT 2 DETIK'}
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
        <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.16em] text-slate-400">
          POSISI POS SAAT INI
        </p>
        <h2
          className={`mt-1 font-display font-bold uppercase tracking-[0.06em] text-white leading-tight ${
            compact ? 'text-lg' : 'text-2xl sm:text-[26px]'
          }`}
        >
          {stationName}
        </h2>

        {/* Required Clean Standby Status Message */}
        <p className="mt-2.5 text-xs sm:text-[13px] font-medium text-emerald-100/85 leading-relaxed text-balance">
          {isNegotiating
            ? 'HANDSHAKE OTOMATIS • MEMBUKA VIDEO & SUARA 2 ARAH...'
            : 'MENUNGGU KABIN LAWAN ON DI JARINGAN WI-FI YANG SAMA...'}
        </p>

        {/* Active WebSocket Target (Read-only localhost for HOST, Quick-editable LAN IP for CLIENT) */}
        <div className="mt-4 pt-3 border-t border-slate-800/90">
          {role === 'host' ? (
            <div className="flex items-center justify-between gap-2 text-left">
              <div className="min-w-0">
                <span className="block font-mono text-[9.5px] uppercase tracking-wider text-slate-500">
                  Server Lokal APK
                </span>
                <span className="font-mono tabular-nums text-xs text-emerald-300 truncate block">
                  {activeWsUrl}
                </span>
              </div>
              <button
                type="button"
                onClick={onForceReconnect}
                title="Sambungkan ulang ke server lokal"
                aria-label="Sambungkan ulang"
                className="min-h-[34px] px-2.5 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700 hover:border-emerald-400/70 text-slate-200 text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3 h-3 text-emerald-400" />
                <span>Refresh</span>
              </button>
            </div>
          ) : compact ? (
            <p className="font-mono tabular-nums text-[11px] text-emerald-300 truncate">
              {activeWsUrl}
            </p>
          ) : (
            <div className="space-y-1.5 text-left">
              <label
                htmlFor="standby-host-ip"
                className="block font-mono text-[9.5px] uppercase tracking-wider text-slate-400"
              >
                IP Host Command Post (tersimpan otomatis)
              </label>
              <div className="flex items-center gap-1.5">
                <div className="flex-1 min-w-0 flex items-center rounded-md bg-black/80 border border-slate-700 focus-within:border-emerald-400 px-2.5 min-h-[36px]">
                  <span className="font-mono text-[11px] text-emerald-400/80 select-none shrink-0 mr-0.5">
                    {/^wss?:\/\//i.test(draftHost.trim()) ? '' : 'ws://'}
                  </span>
                  <input
                    id="standby-host-ip"
                    type="text"
                    inputMode="url"
                    spellCheck={false}
                    autoComplete="off"
                    value={draftHost}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDraftHost(val);
                      if (val.trim()) onHostAddressChange(val);
                    }}
                    onBlur={commitHost}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        commitHost();
                        onForceReconnect();
                      }
                    }}
                    placeholder="192.168.1.10:8080"
                    className="w-full min-w-0 bg-transparent font-mono tabular-nums text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    commitHost();
                    onForceReconnect();
                  }}
                  title="Sambung ulang ke Host LAN"
                  aria-label="Sambung ulang ke Host LAN"
                  className="min-h-[36px] px-2.5 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700 hover:border-emerald-400/70 text-slate-200 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-emerald-400" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
