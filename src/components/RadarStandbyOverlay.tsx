import React, { useEffect, useState } from 'react';
import { QrCode, RefreshCw } from 'lucide-react';
import type {
  CabinRole,
  FacingMode,
  LinkStatus,
  ManualPairingState,
} from '../hooks/useTacticalVidcomm';
import { DirectQrPairingPanel } from './DirectQrPairingPanel';

interface RadarStandbyOverlayProps {
  role: CabinRole;
  onRoleChange: (role: CabinRole) => void;
  hostAddress: string;
  hostDisplay: string;
  onHostAddressChange: (address: string) => void;
  linkStatus: LinkStatus;
  wsUnavailable: boolean;
  reconnectAttempts: number;
  mixedContentBlocked: boolean;
  localStream: MediaStream | null;
  facingMode: FacingMode;
  isCameraSwitching: boolean;
  mediaError: string | null;
  manualPairing: ManualPairingState;
  qrModalOpen: boolean;
  onCreateOffer: () => Promise<string | null>;
  onAcceptOfferCreateAnswer: (offerCode: string) => Promise<string | null>;
  onApplyAnswer: (answerCode: string) => Promise<boolean>;
  onResetManual: () => void;
  onSetCameraFacing: (target: FacingMode) => Promise<MediaStream | null>;
  onFlipCamera: () => Promise<void>;
  onRetryLocalMedia: () => Promise<void>;
  onForceReconnect: () => void;
  onOpenQrPairing: () => void;
  compact?: boolean;
}

/**
 * Twin left-side tactical sweeping radar scopes & coordinate crosshair grid overlay.
 * Rendered pointer-events-none over BOTH standby and live video frames to match the HUD reference.
 */
export const TacticalHudOverlay: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden" aria-hidden="true">
      {/* Subtle coordinate lines, intersection cross ticks & glowing waypoints */}
      <svg
        viewBox="0 0 1200 620"
        preserveAspectRatio="none"
        className="w-full h-full opacity-75"
      >
        <line x1="0" y1="125" x2="1200" y2="125" stroke="rgba(94, 214, 114, 0.22)" strokeWidth="1" />
        <line x1="0" y1="310" x2="1200" y2="310" stroke="rgba(94, 214, 114, 0.34)" strokeWidth="1.2" />
        <line x1="0" y1="495" x2="1200" y2="495" stroke="rgba(94, 214, 114, 0.22)" strokeWidth="1" />

        <line x1="255" y1="0" x2="255" y2="620" stroke="rgba(94, 214, 114, 0.22)" strokeWidth="1" />
        <line x1="600" y1="0" x2="600" y2="620" stroke="rgba(94, 214, 114, 0.32)" strokeWidth="1.2" />
        <line x1="945" y1="0" x2="945" y2="620" stroke="rgba(94, 214, 114, 0.22)" strokeWidth="1" />

        <line x1="0" y1="218" x2="1200" y2="218" stroke="rgba(94, 214, 114, 0.1)" strokeWidth="0.8" />
        <line x1="0" y1="402" x2="1200" y2="402" stroke="rgba(94, 214, 114, 0.1)" strokeWidth="0.8" />
        <line x1="428" y1="0" x2="428" y2="620" stroke="rgba(94, 214, 114, 0.1)" strokeWidth="0.8" />
        <line x1="772" y1="0" x2="772" y2="620" stroke="rgba(94, 214, 114, 0.1)" strokeWidth="0.8" />
        <line x1="1080" y1="0" x2="1080" y2="620" stroke="rgba(94, 214, 114, 0.12)" strokeWidth="0.8" />

        <circle cx="600" cy="310" r="24" fill="none" stroke="rgba(116, 232, 134, 0.36)" strokeWidth="1.1" />
        <circle cx="600" cy="310" r="3" fill="rgba(116, 232, 134, 0.65)" />
        <line x1="566" y1="310" x2="584" y2="310" stroke="rgba(116, 232, 134, 0.55)" strokeWidth="1.4" />
        <line x1="616" y1="310" x2="634" y2="310" stroke="rgba(116, 232, 134, 0.55)" strokeWidth="1.4" />
        <line x1="600" y1="276" x2="600" y2="294" stroke="rgba(116, 232, 134, 0.55)" strokeWidth="1.4" />
        <line x1="600" y1="326" x2="600" y2="344" stroke="rgba(116, 232, 134, 0.55)" strokeWidth="1.4" />

        <circle cx="1080" cy="125" r="3.2" fill="rgba(116, 232, 134, 0.78)" />
        <circle cx="945" cy="218" r="2.6" fill="rgba(116, 232, 134, 0.65)" />
        <circle cx="772" cy="125" r="2.2" fill="rgba(251, 191, 36, 0.55)" />
        <circle cx="428" cy="495" r="2.2" fill="rgba(116, 232, 134, 0.55)" />
      </svg>

      {/* Upper-Left Sweeping Sector Radar Circle */}
      <div
        className={`absolute left-2.5 sm:left-5 ${
          compact
            ? 'top-9 w-20 h-20 sm:w-24 sm:h-24'
            : 'top-10 sm:top-12 w-16 h-16 sm:w-28 sm:h-28 lg:w-36 lg:h-36'
        }`}
      >
        <svg viewBox="0 0 180 180" className="w-full h-full">
          <defs>
            <linearGradient id="hudSweepTop" x1="50%" y1="0%" x2="100%" y2="55%">
              <stop offset="0%" stopColor="rgba(110, 245, 130, 0.72)" />
              <stop offset="100%" stopColor="rgba(74, 222, 128, 0.0)" />
            </linearGradient>
          </defs>
          <circle cx="90" cy="90" r="82" fill="rgba(16, 48, 24, 0.16)" stroke="rgba(104, 226, 124, 0.62)" strokeWidth="1.2" />
          <circle cx="90" cy="90" r="61" fill="none" stroke="rgba(104, 226, 124, 0.44)" strokeWidth="0.95" />
          <circle cx="90" cy="90" r="40" fill="none" stroke="rgba(104, 226, 124, 0.44)" strokeWidth="0.95" />
          <circle cx="90" cy="90" r="19" fill="none" stroke="rgba(104, 226, 124, 0.48)" strokeWidth="0.95" />
          <line x1="8" y1="90" x2="172" y2="90" stroke="rgba(104, 226, 124, 0.42)" strokeWidth="0.9" />
          <line x1="90" y1="8" x2="90" y2="172" stroke="rgba(104, 226, 124, 0.42)" strokeWidth="0.9" />
          <g className="animate-radar-sweep origin-[90px_90px]">
            <path d="M 90 90 L 90 8 A 82 82 0 0 1 158 44 Z" fill="url(#hudSweepTop)" />
            <line x1="90" y1="90" x2="90" y2="8" stroke="#7ef793" strokeWidth="1.6" />
          </g>
          <circle cx="90" cy="90" r="2.8" fill="#7ef793" />
        </svg>
      </div>

      {/* Lower-Left Secondary Concentric Target Radar Circle */}
      <div
        className={`hidden sm:block absolute left-3 sm:left-6 ${
          compact
            ? 'bottom-7 w-16 h-16 sm:w-20 sm:h-20'
            : 'bottom-4 sm:bottom-6 w-20 h-20 lg:w-28 lg:h-28'
        }`}
      >
        <svg viewBox="0 0 160 160" className="w-full h-full">
          <defs>
            <radialGradient id="hudPulseCore" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="rgba(110, 245, 130, 0.65)" />
              <stop offset="45%" stopColor="rgba(74, 222, 128, 0.14)" />
              <stop offset="100%" stopColor="rgba(16, 48, 24, 0.0)" />
            </radialGradient>
            <linearGradient id="hudSweepBottom" x1="50%" y1="0%" x2="100%" y2="60%">
              <stop offset="0%" stopColor="rgba(110, 245, 130, 0.45)" />
              <stop offset="100%" stopColor="rgba(74, 222, 128, 0.0)" />
            </linearGradient>
          </defs>
          <circle cx="80" cy="80" r="70" fill="url(#hudPulseCore)" />
          <circle cx="80" cy="80" r="70" fill="none" stroke="rgba(104, 226, 124, 0.52)" strokeWidth="1.1" />
          <circle cx="80" cy="80" r="49" fill="none" stroke="rgba(104, 226, 124, 0.4)" strokeWidth="0.9" />
          <circle cx="80" cy="80" r="28" fill="none" stroke="rgba(104, 226, 124, 0.45)" strokeWidth="0.9" />
          <circle cx="80" cy="80" r="11" fill="none" stroke="rgba(104, 226, 124, 0.55)" strokeWidth="0.9" />
          <line x1="2" y1="80" x2="158" y2="80" stroke="rgba(104, 226, 124, 0.36)" strokeWidth="0.9" />
          <line x1="80" y1="2" x2="80" y2="158" stroke="rgba(104, 226, 124, 0.36)" strokeWidth="0.9" />
          <g className="animate-radar-sweep-slow origin-[80px_80px]">
            <path d="M 80 80 L 80 10 A 70 70 0 0 1 132 33 Z" fill="url(#hudSweepBottom)" />
            <line x1="80" y1="80" x2="80" y2="10" stroke="#7ef793" strokeWidth="1.2" />
          </g>
          <circle cx="80" cy="80" r="3" fill="#86efac" />
        </svg>
      </div>
    </div>
  );
};

export const RadarStandbyOverlay: React.FC<RadarStandbyOverlayProps> = ({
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
  facingMode,
  isCameraSwitching,
  mediaError,
  manualPairing,
  qrModalOpen,
  onCreateOffer,
  onAcceptOfferCreateAnswer,
  onApplyAnswer,
  onResetManual,
  onSetCameraFacing,
  onFlipCamera,
  onRetryLocalMedia,
  onForceReconnect,
  onOpenQrPairing,
  compact = false,
}) => {
  const [draftHost, setDraftHost] = useState(hostAddress);
  const [panelMinimized, setPanelMinimized] = useState(false);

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

  const remoteStationLabel =
    role === 'host' ? 'CABIN FDC (192.168.1.20)' : 'COMMAND POST (192.168.1.10)';
  const isNegotiating = linkStatus === 'negotiating';

  // Auto-display Direct QR Offline Pairing panel whenever WebSocket signaling isn't available
  const showInlineDirectQr = !compact && wsUnavailable && !panelMinimized && !qrModalOpen;

  return (
    <div className="relative h-full w-full flex flex-col items-center justify-center px-3 sm:px-6 text-center tactical-grid-bg overflow-hidden">
      {/* Subtle Etched Tactical Topographic Contour Map Backdrop (offline pure SVG) */}
      <svg
        viewBox="0 0 1000 560"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 w-full h-full opacity-[0.16]"
      >
        <g fill="none" stroke="#6ee7b7" strokeWidth="1">
          <path d="M-40 420 C 120 360, 210 470, 380 390 S 660 280, 820 340 S 980 260, 1060 290" />
          <path d="M-40 370 C 140 300, 240 420, 410 340 S 650 220, 840 285 S 990 210, 1060 240" />
          <path d="M-40 315 C 160 245, 280 360, 445 280 S 660 165, 860 220 S 995 155, 1060 180" />
          <path d="M120 560 C 260 470, 390 500, 540 425 S 770 385, 960 450" />
          <path d="M240 -20 C 310 90, 470 110, 560 55 S 760 40, 890 120" />
          <ellipse cx="520" cy="250" rx="140" ry="72" strokeDasharray="5 5" />
          <ellipse cx="520" cy="250" rx="85" ry="42" />
          <ellipse cx="260" cy="180" rx="95" ry="52" strokeDasharray="4 6" />
          <ellipse cx="790" cy="360" rx="110" ry="56" />
        </g>
      </svg>

      {showInlineDirectQr ? (
        /* AUTO-SHOWN INLINE PANEL: OFFLINE PAIRING (TANPA SERVER) */
        <div className="relative z-20 w-full h-full flex items-center justify-center pt-9 sm:pt-11 pb-[112px] sm:pb-6 sm:px-[118px] lg:px-[152px] min-h-0">
          <DirectQrPairingPanel
            embedded
            role={role}
            onRoleChange={onRoleChange}
            hostDisplay={hostDisplay}
            mixedContentBlocked={mixedContentBlocked}
            linkActive={linkStatus === 'active'}
            localStream={localStream}
            facingMode={facingMode}
            isCameraSwitching={isCameraSwitching}
            mediaError={mediaError}
            manualPairing={manualPairing}
            onCreateOffer={onCreateOffer}
            onAcceptOfferCreateAnswer={onAcceptOfferCreateAnswer}
            onApplyAnswer={onApplyAnswer}
            onResetManual={onResetManual}
            onSetCameraFacing={onSetCameraFacing}
            onFlipCamera={onFlipCamera}
            onRetryLocalMedia={onRetryLocalMedia}
            onMinimize={() => setPanelMinimized(true)}
          />
        </div>
      ) : (
        /* Classic Tactical Radar Standby Card (shown while WS is active/connected, or when QR panel is minimized) */
        <div
          className={`relative z-20 flex flex-col items-center justify-center ${
            compact ? 'max-w-xs' : 'max-w-[460px] lg:max-w-[510px] w-full pb-16 sm:pb-4'
          }`}
        >
          <div className="px-3.5 sm:px-5 py-3 sm:py-4 rounded-xl bg-[#07110b]/86 backdrop-blur-sm border border-emerald-500/40 shadow-[0_14px_38px_rgba(0,0,0,0.75)] w-full">
            <div className="flex items-center justify-center gap-2 font-mono text-[10px] sm:text-[11px] text-amber-300/95 tracking-[0.12em] uppercase">
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-status-blink" />
              <span>
                {isNegotiating
                  ? 'SDP HANDSHAKE'
                  : wsUnavailable
                    ? 'DIRECT QR OFFLINE SIAGA'
                    : 'AUTO-CONNECT LAN WS'}
              </span>
            </div>

            <h2 className="mt-1.5 font-display font-bold uppercase tracking-[0.06em] text-[16px] sm:text-[22px] lg:text-[24px] text-white leading-tight text-balance">
              {isNegotiating
                ? 'HANDSHAKE • MEMBUKA VIDEO 2 ARAH...'
                : 'STANDBY • MENUNGGU KABIN LAWAN ON...'}
            </h2>

            <p className="mt-1 font-mono tabular-nums text-[10.5px] sm:text-[11.5px] text-emerald-200/75">
              <span>Target: {remoteStationLabel}</span>
              {!compact && (
                <>
                  <span className="mx-1.5 text-emerald-500/50" aria-hidden="true">
                    ·
                  </span>
                  <span>
                    {mixedContentBlocked
                      ? 'Direct QR (PWA HTTPS)'
                      : reconnectAttempts > 0
                        ? `Auto-WS 2s (#${reconnectAttempts})`
                        : 'Host ICE Only'}
                  </span>
                </>
              )}
            </p>

            {compact && (
              <button
                type="button"
                onClick={onOpenQrPairing}
                className="mt-3 min-h-[36px] px-3.5 rounded-md bg-amber-500/20 border border-amber-400/65 hover:bg-amber-500/30 text-amber-200 inline-flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>Buka Offline Pairing QR</span>
              </button>
            )}

            {!compact && (
              <div className="mt-3.5 space-y-2">
                <div
                  className="grid grid-cols-1 sm:grid-cols-2 gap-1.5"
                  role="group"
                  aria-label="Pilih Role Kabin"
                >
                  <button
                    type="button"
                    onClick={() => onRoleChange('host')}
                    className={`min-h-[38px] px-2.5 py-1.5 rounded-md border font-mono text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap truncate ${
                      role === 'host'
                        ? 'bg-emerald-500/25 border-emerald-400 text-emerald-100'
                        : 'bg-slate-950/75 border-slate-700/90 text-slate-300 hover:border-emerald-500/50 hover:text-white'
                    }`}
                  >
                    COMMAND POST (HOST - 192.168.1.10)
                  </button>

                  <button
                    type="button"
                    onClick={() => onRoleChange('client')}
                    className={`min-h-[38px] px-2.5 py-1.5 rounded-md border font-mono text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap truncate ${
                      role === 'client'
                        ? 'bg-emerald-500/25 border-emerald-400 text-emerald-100'
                        : 'bg-slate-950/75 border-slate-700/90 text-slate-300 hover:border-emerald-500/50 hover:text-white'
                    }`}
                  >
                    CABIN FDC (CLIENT - 192.168.1.20)
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <label
                    htmlFor="host-ws-input"
                    className="flex-1 min-w-0 flex items-center rounded-md bg-black/75 border border-emerald-500/35 focus-within:border-emerald-400 px-2.5 min-h-[38px]"
                  >
                    <span className="font-mono text-[11px] text-emerald-400/85 select-none shrink-0 mr-0.5">
                      {/^wss?:\/\//i.test(draftHost.trim()) ? '' : 'ws://'}
                    </span>
                    <input
                      id="host-ws-input"
                      type="text"
                      inputMode="url"
                      spellCheck={false}
                      autoComplete="off"
                      value={draftHost}
                      onChange={(e) => {
                        const v = e.target.value;
                        setDraftHost(v);
                        if (v.trim().length > 0) onHostAddressChange(v);
                      }}
                      onBlur={commitHost}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          commitHost();
                          onForceReconnect();
                        }
                      }}
                      placeholder="192.168.1.10:8080"
                      aria-label="Alamat IP dan port WebSocket Host"
                      className="w-full min-w-0 bg-transparent font-mono tabular-nums text-[12px] text-slate-100 placeholder:text-slate-600 focus:outline-none"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      commitHost();
                      onForceReconnect();
                    }}
                    title="Pindai ulang WebSocket LAN"
                    className="min-h-[38px] min-w-[40px] px-2.5 rounded-md bg-slate-900/90 border border-slate-700 hover:border-emerald-400 text-slate-100 flex items-center justify-center gap-1 text-[11px] font-medium cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="hidden sm:inline">Scan</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (wsUnavailable) {
                        setPanelMinimized(false);
                      } else {
                        onOpenQrPairing();
                      }
                    }}
                    title="Buka panel Offline Pairing QR (tanpa server)"
                    className="min-h-[38px] min-w-[40px] px-2.5 rounded-md bg-amber-500/20 border border-amber-400/65 hover:bg-amber-500/30 text-amber-200 flex items-center justify-center gap-1 text-[11px] font-semibold cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>QR Pairing</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
