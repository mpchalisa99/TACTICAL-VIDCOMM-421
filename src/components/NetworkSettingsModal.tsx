import React, { useEffect, useState } from 'react';
import {
  Columns2,
  Download,
  PhoneOff,
  PictureInPicture2,
  RefreshCw,
  SlidersHorizontal,
  Smartphone,
  Sun,
  X,
} from 'lucide-react';
import type {
  CabinRole,
  LinkStatus,
  VideoLayoutMode,
} from '../hooks/useTacticalVidcomm';

interface NetworkSettingsModalProps {
  open: boolean;
  onClose: () => void;
  role: CabinRole;
  onRoleChange: (role: CabinRole) => void;
  hostAddress: string;
  onHostAddressChange: (address: string) => void;
  layoutMode: VideoLayoutMode;
  onLayoutModeChange: (mode: VideoLayoutMode) => void;
  linkStatus: LinkStatus;
  iceState: RTCIceConnectionState;
  localCandidates: string[];
  wakeLockActive: boolean;
  wakeLockSupported: boolean;
  onForceReconnect: () => void;
  onDisconnectCall: () => void;
  pwaInstallable: boolean;
  pwaInstalled: boolean;
  isIOS: boolean;
  onInstallPWA: () => Promise<boolean>;
  onOpenXiaomiHelp: () => void;
}

export const NetworkSettingsModal: React.FC<NetworkSettingsModalProps> = ({
  open,
  onClose,
  role,
  onRoleChange,
  hostAddress,
  onHostAddressChange,
  layoutMode,
  onLayoutModeChange,
  linkStatus,
  iceState,
  localCandidates,
  wakeLockActive,
  wakeLockSupported,
  onForceReconnect,
  onDisconnectCall,
  pwaInstallable,
  pwaInstalled,
  isIOS,
  onInstallPWA,
  onOpenXiaomiHelp,
}) => {
  const [draftHost, setDraftHost] = useState(hostAddress);

  useEffect(() => {
    setDraftHost(hostAddress);
  }, [hostAddress, open]);

  if (!open) return null;

  const saveHost = () => {
    const cleaned = draftHost.trim();
    if (cleaned) {
      onHostAddressChange(cleaned);
    } else {
      setDraftHost(hostAddress);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90dvh] flex flex-col rounded-xl bg-slate-950 border border-emerald-500/40 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="w-4 h-4 text-emerald-400" />
            <h2
              id="settings-modal-title"
              className="font-display font-bold uppercase tracking-[0.06em] text-sm sm:text-base text-slate-100"
            >
              Pengaturan Stasiun &amp; LAN
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan"
            className="min-h-[40px] min-w-[40px] rounded-lg border border-slate-800 hover:border-slate-600 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto tactical-scroll p-4 sm:p-5 space-y-5">
          {/* Role Selection */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-200">
              Role Tablet (tersimpan otomatis)
            </p>
            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={() => onRoleChange('host')}
                className={`min-h-[46px] px-3.5 rounded-lg border text-left font-mono text-xs font-medium transition-colors cursor-pointer ${
                  role === 'host'
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-100'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                }`}
              >
                COMMAND POST (HOST - 192.168.1.10)
              </button>
              <button
                type="button"
                onClick={() => onRoleChange('client')}
                className={`min-h-[46px] px-3.5 rounded-lg border text-left font-mono text-xs font-medium transition-colors cursor-pointer ${
                  role === 'client'
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-100'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                }`}
              >
                CABIN FDC (CLIENT - 192.168.1.20)
              </button>
            </div>
          </div>

          {/* Host WebSocket IP */}
          <div className="space-y-2 border-t border-slate-800 pt-4">
            <label htmlFor="settings-host-ip" className="block text-xs font-semibold text-slate-200">
              Alamat WebSocket Server Host (auto-reconnect 2 detik)
            </label>
            <div className="flex items-center gap-2">
              <div className="flex-1 flex items-center rounded-lg bg-slate-900 border border-slate-700 focus-within:border-emerald-400 px-3 min-h-[44px]">
                <span className="font-mono text-xs text-emerald-400/80 mr-1 select-none">
                  {/^wss?:\/\//i.test(draftHost.trim()) ? '' : 'ws://'}
                </span>
                <input
                  id="settings-host-ip"
                  type="text"
                  inputMode="url"
                  spellCheck={false}
                  value={draftHost}
                  onChange={(e) => {
                    setDraftHost(e.target.value);
                    if (e.target.value.trim()) onHostAddressChange(e.target.value);
                  }}
                  onBlur={saveHost}
                  placeholder="192.168.1.10:8080"
                  className="w-full bg-transparent font-mono tabular-nums text-xs text-slate-100 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  saveHost();
                  onForceReconnect();
                }}
                className="min-h-[44px] px-3.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-100 flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Scan Ulang</span>
              </button>
            </div>
            <p className="text-[11px] text-slate-400">
              Konfigurasi WebRTC: <span className="font-mono text-slate-300">iceServers: []</span>{' '}
              (murni Host ICE Candidate jaringan lokal tanpa STUN/TURN internet).
            </p>
          </div>

          {/* Video Layout Mode */}
          <div className="space-y-2 border-t border-slate-800 pt-4">
            <p className="text-xs font-semibold text-slate-200">Mode Tampilan Video</p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onLayoutModeChange('pip')}
                className={`min-h-[44px] px-3 rounded-lg border flex items-center justify-center gap-2 text-xs font-medium cursor-pointer transition-colors ${
                  layoutMode === 'pip'
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-100'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                }`}
              >
                <PictureInPicture2 className="w-4 h-4" />
                <span>Fullscreen + PiP</span>
              </button>
              <button
                type="button"
                onClick={() => onLayoutModeChange('split')}
                className={`min-h-[44px] px-3 rounded-lg border flex items-center justify-center gap-2 text-xs font-medium cursor-pointer transition-colors ${
                  layoutMode === 'split'
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-100'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                }`}
              >
                <Columns2 className="w-4 h-4" />
                <span>Split 50 / 50</span>
              </button>
            </div>
          </div>

          {/* Operational Metadata (clean unboxed text) */}
          <div className="border-t border-slate-800 pt-4 space-y-1.5 text-xs">
            <div className="flex items-center justify-between text-slate-300">
              <span className="flex items-center gap-1.5 text-slate-400">
                <Sun className="w-3.5 h-3.5" /> Screen Wake Lock
              </span>
              <span className="font-mono text-slate-100">
                {wakeLockActive
                  ? 'AKTIF (Layar anti-redup)'
                  : wakeLockSupported
                    ? 'SIAGA (Sentuh layar)'
                    : 'Tidak didukung browser'}
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-300">
              <span className="text-slate-400">ICE State</span>
              <span className="font-mono uppercase text-slate-100">{iceState}</span>
            </div>
            {localCandidates.length > 0 && (
              <div className="flex items-start justify-between gap-4 text-slate-300">
                <span className="text-slate-400 shrink-0">Kandidat LAN</span>
                <span className="font-mono text-[11px] text-emerald-300 text-right break-all">
                  {localCandidates.slice(0, 3).join(', ')}
                </span>
              </div>
            )}
          </div>

          {/* PWA Install & Poco/Xiaomi MIUI/HyperOS Help */}
          <div className="border-t border-slate-800 pt-4 space-y-2">
            {!pwaInstalled && (pwaInstallable || isIOS) && (
              pwaInstallable ? (
                <button
                  type="button"
                  onClick={() => void onInstallPWA()}
                  className="w-full min-h-[44px] rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/60 text-amber-100 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>Pasang PWA ke Tablet (Mode Offline)</span>
                </button>
              ) : (
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Untuk memasang offline di iPad/iPhone: ketuk tombol <strong>Bagikan (Share)</strong>{' '}
                  di Safari lalu pilih <strong>Tambahkan ke Layar Utama</strong>.
                </p>
              )
            )}
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenXiaomiHelp();
              }}
              className="w-full min-h-[40px] px-3 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 hover:border-amber-400/60 text-slate-200 hover:text-amber-100 text-xs font-medium flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <Smartphone className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span>Info Perangkat Poco / Xiaomi (MIUI / HyperOS)</span>
            </button>
          </div>

          {/* Disconnect active call */}
          {linkStatus === 'active' && (
            <div className="border-t border-slate-800 pt-4">
              <button
                type="button"
                onClick={() => {
                  onDisconnectCall();
                  onClose();
                }}
                className="w-full min-h-[44px] rounded-lg bg-rose-600/20 hover:bg-rose-600/35 border border-rose-500/50 text-rose-200 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <PhoneOff className="w-4 h-4" />
                <span>Putus &amp; Reset Jalur Video</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
