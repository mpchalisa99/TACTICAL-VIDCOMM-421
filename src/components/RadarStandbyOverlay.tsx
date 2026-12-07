import React from 'react';
import { QrCode } from 'lucide-react';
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
  hostDisplay: string;
  linkStatus: LinkStatus;
  mixedContentBlocked: boolean;
  localStream: MediaStream | null;
  manualPairing: ManualPairingState;
  qrModalOpen: boolean;
  onCreateOffer: () => Promise<string | null>;
  onAcceptOfferCreateAnswer: (offerCode: string) => Promise<string | null>;
  onApplyAnswer: (answerCode: string) => Promise<boolean>;
  onResetManual: () => void;
  onReleaseLocalCamera: () => Promise<void>;
  onResumeLocalCamera: (target?: FacingMode) => Promise<MediaStream | null>;
  onOpenXiaomiHelp: () => void;
  onOpenQrPairing: () => void;
  compact?: boolean;
}

/**
 * Clean thin emerald-green corner brackets framing the video feed.
 * Zero radar circles, zero sweeping animations, zero crosshair clutter.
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
 * Minimalist clean standby screen shown ONLY while disconnected.
 * Disappears completely once video link is active so 100% of the stage is clean video.
 */
export const RadarStandbyOverlay: React.FC<RadarStandbyOverlayProps> = ({
  role,
  onRoleChange,
  hostDisplay,
  linkStatus,
  mixedContentBlocked,
  localStream,
  manualPairing,
  qrModalOpen,
  onCreateOffer,
  onAcceptOfferCreateAnswer,
  onApplyAnswer,
  onResetManual,
  onReleaseLocalCamera,
  onResumeLocalCamera,
  onOpenXiaomiHelp,
  onOpenQrPairing,
  compact = false,
}) => {
  const stationLabel = role === 'host' ? 'COMMAND POST' : 'CABIN FDC';
  const defaultIp =
    role === 'host' ? hostDisplay.split(':')[0] || '192.168.1.10' : '192.168.1.20';
  const liveIp = manualPairing.hostCandidates[0] || defaultIp;

  return (
    <div className="relative h-full w-full flex flex-col items-center justify-center tactical-stage-bg overflow-hidden">
      {!compact && !qrModalOpen ? (
        <div className="relative z-20 w-full h-full flex items-center justify-center pt-10 sm:pt-11 pb-[110px] sm:pb-5 px-2.5 sm:px-6 lg:px-12 min-h-0 overflow-hidden">
          <DirectQrPairingPanel
            embedded
            role={role}
            onRoleChange={onRoleChange}
            hostDisplay={hostDisplay}
            mixedContentBlocked={mixedContentBlocked}
            linkActive={linkStatus === 'active'}
            localStream={localStream}
            manualPairing={manualPairing}
            onCreateOffer={onCreateOffer}
            onAcceptOfferCreateAnswer={onAcceptOfferCreateAnswer}
            onApplyAnswer={onApplyAnswer}
            onResetManual={onResetManual}
            onReleaseLocalCamera={onReleaseLocalCamera}
            onResumeLocalCamera={onResumeLocalCamera}
            onOpenXiaomiHelp={onOpenXiaomiHelp}
          />
        </div>
      ) : (
        <div className="relative z-20 w-full max-w-xs px-4 py-5 rounded-xl bg-slate-950/90 border border-emerald-500/35 text-center shadow-xl">
          <div className="inline-flex items-center gap-2 font-mono text-[10.5px] text-amber-300 uppercase tracking-wider">
            <span className="h-2 w-2 rounded-full bg-amber-400 animate-status-blink" />
            <span>STANDBY</span>
          </div>
          <h2 className="mt-1.5 font-display font-bold uppercase tracking-[0.06em] text-lg text-white">
            {stationLabel}
          </h2>
          <p className="mt-0.5 font-mono tabular-nums text-xs text-emerald-300/90">{liveIp}</p>
          <button
            type="button"
            onClick={onOpenQrPairing}
            className="mt-3.5 w-full min-h-[40px] px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white inline-flex items-center justify-center gap-2 text-xs font-semibold cursor-pointer transition-colors"
          >
            <QrCode className="w-4 h-4" />
            <span>Buka QR Pairing</span>
          </button>
        </div>
      )}
    </div>
  );
};
