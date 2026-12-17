import React, { useEffect, useRef, useState } from 'react';
import { Radio, RotateCcw, Server, Zap } from 'lucide-react';
import type { RoleControlMode } from '../hooks/useTacticalVidcomm';
import { getSubnetPrefix, isValidManualTargetHost } from '../utils/lanDiscovery';

interface ManualRoleControlPanelProps {
  roleMode: RoleControlMode;
  manualHostIp: string;
  localIp: string | null;
  wsConnected: boolean;
  discoveredHost: string | null;
  onForceHost: () => void;
  onForceClient: (optionalIp?: string) => void;
  onConnectManualHost: (rawIpInput: string) => boolean;
  onResetToAuto: () => void;
  onConnectedAction?: () => void;
  compact?: boolean;
}

export const ManualRoleControlPanel: React.FC<ManualRoleControlPanelProps> = ({
  roleMode,
  manualHostIp,
  localIp,
  wsConnected,
  discoveredHost,
  onForceHost,
  onForceClient,
  onConnectManualHost,
  onResetToAuto,
  onConnectedAction,
  compact = false,
}) => {
  const activePrefix = localIp ? getSubnetPrefix(localIp) : null;

  const computeInitialDraft = () => {
    if (manualHostIp.trim().length > 0) return manualHostIp.trim();
    if (activePrefix) return activePrefix;
    return '';
  };

  const [draftIp, setDraftIp] = useState<string>(computeInitialDraft);
  const [ipError, setIpError] = useState<string | null>(null);
  const userEditedRef = useRef<boolean>(false);

  // Sync input with saved manualHostIp or auto-prefill active subnet segment (e.g. `10.35.123.`)
  useEffect(() => {
    if (manualHostIp.trim().length > 0) {
      if (!userEditedRef.current) {
        setDraftIp(manualHostIp.trim());
      }
      return;
    }
    if (activePrefix && !userEditedRef.current) {
      setDraftIp((prev) => {
        const trimmed = prev.trim();
        if (!trimmed || /^\d{1,3}\.\d{1,3}\.\d{1,3}\.$/.test(trimmed)) {
          return activePrefix;
        }
        return prev;
      });
    }
  }, [activePrefix, manualHostIp]);

  const handleForceHostClick = () => {
    setIpError(null);
    onForceHost();
  };

  const handleForceClientClick = () => {
    setIpError(null);
    const trimmed = draftIp.trim();
    if (isValidManualTargetHost(trimmed)) {
      onForceClient(trimmed);
    } else {
      onForceClient();
    }
  };

  const handleConnectSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = draftIp.trim();
    const ok = onConnectManualHost(trimmed);
    if (!ok) {
      const exampleIp = activePrefix ? `${activePrefix}211` : '10.35.123.211';
      setIpError(`Isi IP lengkap Command Post (contoh: ${exampleIp})`);
      return;
    }
    setIpError(null);
    userEditedRef.current = false;
    onConnectedAction?.();
  };

  const placeholderText = activePrefix ? `${activePrefix}___` : '10.35.123.___';

  return (
    <div className={`w-full text-left ${compact ? 'space-y-2' : 'space-y-2.5'}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[9.5px] sm:text-[10px] uppercase tracking-[0.12em] text-slate-400">
          PILIH PERAN MANUAL (ANTI BENTROK HOTSPOT)
        </span>
        {roleMode !== 'auto' && (
          <button
            type="button"
            onClick={() => {
              setIpError(null);
              onResetToAuto();
            }}
            className="inline-flex items-center gap-1 rounded border border-slate-700 hover:border-emerald-400/60 bg-slate-900/90 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-slate-300 hover:text-emerald-200 cursor-pointer transition-colors shrink-0"
          >
            <RotateCcw className="w-2.5 h-2.5" aria-hidden="true" />
            <span>AUTO</span>
          </button>
        )}
      </div>

      {/* Two Bold Role Buttons */}
      <div className="grid grid-cols-1 gap-2">
        {/* 1. MODE COMMAND POST (HOST) */}
        <button
          type="button"
          onClick={handleForceHostClick}
          className={`w-full rounded-lg border text-left cursor-pointer transition-all flex items-center justify-between gap-2 ${
            compact ? 'min-h-[40px] px-2.5 py-1.5' : 'min-h-[46px] px-3 py-2'
          } ${
            roleMode === 'host'
              ? 'bg-emerald-600/28 border-emerald-400 text-emerald-50 shadow-[0_0_16px_rgba(16,185,129,0.22)]'
              : 'bg-slate-900/90 hover:bg-slate-800/90 border-slate-700 hover:border-emerald-500/60 text-slate-200'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Server
              className={`w-4 h-4 shrink-0 ${
                roleMode === 'host' ? 'text-emerald-300' : 'text-slate-400'
              }`}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <span className="block font-display font-bold uppercase tracking-[0.05em] text-xs sm:text-[13px] leading-tight truncate">
                MODE COMMAND POST (HOST)
              </span>
              <span className="block font-mono text-[9.5px] text-emerald-300/85 truncate">
                Paksa server lokal: ws://127.0.0.1:8080
              </span>
            </div>
          </div>
          {roleMode === 'host' && (
            <span className="shrink-0 rounded bg-emerald-400/20 border border-emerald-400/60 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-emerald-200">
              AKTIF
            </span>
          )}
        </button>

        {/* 2. MODE CABIN FDC (CLIENT) */}
        <button
          type="button"
          onClick={handleForceClientClick}
          className={`w-full rounded-lg border text-left cursor-pointer transition-all flex items-center justify-between gap-2 ${
            compact ? 'min-h-[40px] px-2.5 py-1.5' : 'min-h-[46px] px-3 py-2'
          } ${
            roleMode === 'client'
              ? 'bg-amber-500/25 border-amber-400 text-amber-50 shadow-[0_0_16px_rgba(245,158,11,0.2)]'
              : 'bg-slate-900/90 hover:bg-slate-800/90 border-slate-700 hover:border-amber-500/60 text-slate-200'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Radio
              className={`w-4 h-4 shrink-0 ${
                roleMode === 'client' ? 'text-amber-300' : 'text-slate-400'
              }`}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <span className="block font-display font-bold uppercase tracking-[0.05em] text-xs sm:text-[13px] leading-tight truncate">
                MODE CABIN FDC (CLIENT)
              </span>
              <span className="block font-mono text-[9.5px] text-amber-200/85 truncate">
                Hentikan AUTO-HOST • langsung tembak IP Host
              </span>
            </div>
          </div>
          {roleMode === 'client' && (
            <span className="shrink-0 rounded bg-amber-400/20 border border-amber-400/60 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-amber-200">
              AKTIF
            </span>
          )}
        </button>
      </div>

      {/* Direct IP Command Post Input + Green SAMBUNGKAN SEKARANG Button directly under CLIENT button */}
      <form
        onSubmit={handleConnectSubmit}
        className="rounded-lg bg-slate-900/85 border border-emerald-500/35 p-2.5 space-y-2"
      >
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={compact ? 'ip-cmd-post-compact' : 'ip-cmd-post-input'}
            className="font-mono text-[10px] font-semibold uppercase tracking-wider text-emerald-200"
          >
            IP Command Post
          </label>
          {roleMode === 'client' && discoveredHost && (
            <span
              className={`font-mono tabular-nums text-[9.5px] truncate ${
                wsConnected ? 'text-emerald-300' : 'text-amber-300'
              }`}
            >
              {wsConnected ? `Terhubung: ws://${discoveredHost}` : `Menembak: ws://${discoveredHost}`}
            </span>
          )}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="flex-1 min-w-0 flex items-center rounded-md bg-black/90 border border-slate-700 focus-within:border-emerald-400 px-2.5 min-h-[42px]">
            <span className="font-mono text-[11px] text-emerald-400/85 select-none shrink-0 mr-0.5">
              ws://
            </span>
            <input
              id={compact ? 'ip-cmd-post-compact' : 'ip-cmd-post-input'}
              type="text"
              inputMode="decimal"
              spellCheck={false}
              autoComplete="off"
              value={draftIp}
              onChange={(e) => {
                userEditedRef.current = true;
                setDraftIp(e.target.value);
                if (ipError) setIpError(null);
              }}
              placeholder={placeholderText}
              className="w-full min-w-0 bg-transparent font-mono tabular-nums font-semibold text-sm text-white placeholder:text-slate-500 focus:outline-none"
            />
            <span className="font-mono text-[11px] text-slate-400 select-none shrink-0 ml-0.5">
              {draftIp.includes(':') ? '' : ':8080'}
            </span>
          </div>

          <button
            type="submit"
            className="min-h-[42px] px-3.5 rounded-md bg-emerald-600 hover:bg-emerald-500 active:scale-[0.99] border border-emerald-300/80 text-white font-display font-bold uppercase tracking-[0.06em] text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition-all shadow-[0_4px_14px_rgba(16,185,129,0.28)]"
          >
            <Zap className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>SAMBUNGKAN SEKARANG</span>
          </button>
        </div>

        {ipError && (
          <p className="font-mono text-[10px] text-amber-300 leading-snug" role="alert">
            {ipError}
          </p>
        )}
      </form>
    </div>
  );
};
