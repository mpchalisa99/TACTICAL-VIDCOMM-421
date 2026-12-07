import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Camera,
  Check,
  ClipboardPaste,
  Copy,
  Link2,
  Loader2,
  Maximize2,
  RefreshCw,
  ScanLine,
  Share2,
  Smartphone,
  X,
} from 'lucide-react';
import type {
  CabinRole,
  FacingMode,
  ManualPairingState,
} from '../hooks/useTacticalVidcomm';
import { detectMinimalSdpType } from '../utils/sdpCodec';

interface NativeBarcodeResult {
  rawValue?: string;
}

interface NativeBarcodeDetector {
  detect: (source: ImageBitmapSource) => Promise<NativeBarcodeResult[]>;
}

interface NativeBarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): NativeBarcodeDetector;
  getSupportedFormats?: () => Promise<string[]>;
}

declare global {
  interface Window {
    BarcodeDetector?: NativeBarcodeDetectorConstructor;
  }
}

/**
 * Triggers short tactile vibration (150ms) and crisp confirmation beep
 * immediately when a QR code is decoded.
 */
function triggerScanSuccessFeedback(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(150);
    }
  } catch {
    // ignore unsupported haptic
  }

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1280, now);
    osc.frequency.setValueAtTime(1760, now + 0.045);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.18, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.13);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 240);
  } catch {
    // ignore audio autoplay restrictions
  }
}

async function copyTextReliable(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', 'true');
      ta.className = 'fixed opacity-0 pointer-events-none';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

export interface UltraClearQrCanvasProps {
  value: string;
  label: string;
  sizePx?: number;
  onZoom?: () => void;
}

/**
 * Sparse, large-module high-contrast QR code:
 * - Pure black (#000000) on pure white (#FFFFFF)
 * - Error correction level 'L' for maximum module size
 * - Wide quiet zone (`margin: 4` + clean white outer padding)
 * - Default 260x260px (~5.5px per dot at ~115 chars -> ~0.2s camera lock)
 */
export const UltraClearQrCanvas: React.FC<UltraClearQrCanvasProps> = ({
  value,
  label,
  sizePx = 260,
  onZoom,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [qrError, setQrError] = useState(false);

  const qrVersion = useMemo(() => {
    if (!value) return null;
    try {
      return QRCode.create(value, { errorCorrectionLevel: 'L' }).version;
    } catch {
      return null;
    }
  }, [value]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !value) return;

    let cancelled = false;
    setQrError(false);

    QRCode.toCanvas(canvas, value, {
      errorCorrectionLevel: 'L',
      margin: 4,
      width: sizePx,
      color: {
        dark: '#000000',
        light: '#FFFFFF',
      },
    }).catch(() => {
      if (!cancelled) setQrError(true);
    });

    return () => {
      cancelled = true;
    };
  }, [value, sizePx]);

  if (qrError) {
    return (
      <div className="w-[260px] h-[260px] rounded-xl border border-amber-400/50 bg-slate-950 p-4 flex flex-col items-center justify-center text-xs text-amber-200 text-center">
        Gagal merender QR. Gunakan tombol <strong>SALIN KODE</strong> di bawah.
      </div>
    );
  }

  const isZoomed = sizePx >= 310;

  return (
    <div className="flex flex-col items-center shrink-0">
      <button
        type="button"
        onClick={onZoom}
        title={onZoom ? 'Ketuk untuk memperbesar QR Code' : undefined}
        aria-label={onZoom ? `Perbesar ${label}` : label}
        className={`group relative rounded-xl bg-[#FFFFFF] p-2.5 shadow-[0_12px_34px_rgba(0,0,0,0.75)] border-2 border-white overflow-hidden transition-transform ${
          onZoom ? 'cursor-pointer hover:scale-[1.01] active:scale-[0.99]' : 'cursor-default'
        }`}
      >
        <canvas
          ref={canvasRef}
          width={sizePx}
          height={sizePx}
          className={`block qr-crisp-canvas bg-[#FFFFFF] ${
            isZoomed
              ? 'w-[300px] h-[300px] sm:w-[340px] sm:h-[340px]'
              : 'w-[260px] h-[260px] min-w-[260px] min-h-[260px]'
          }`}
        />
        {onZoom && (
          <span className="pointer-events-none absolute top-2 right-2 rounded-md bg-black/75 text-white p-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
            <Maximize2 className="w-3.5 h-3.5" />
          </span>
        )}
      </button>
      <span className="mt-1.5 font-mono tabular-nums text-[10.5px] text-slate-400">
        {label} • {value.length} kar{qrVersion ? ` • QR v${qrVersion}` : ''}
      </span>
    </div>
  );
};

interface FastQrScannerBoxProps {
  expectedType: 'offer' | 'answer';
  hintLabel: string;
  onReleaseLocalCamera: () => Promise<void>;
  onResumeLocalCamera: (target?: FacingMode) => Promise<MediaStream | null>;
  onDetected: (code: string) => Promise<void> | void;
  onClose: () => void;
}

async function createNativeQrDetector(): Promise<NativeBarcodeDetector | null> {
  if (typeof window === 'undefined' || !('BarcodeDetector' in window) || !window.BarcodeDetector) {
    return null;
  }
  try {
    const DetectorCtor = window.BarcodeDetector;
    if (typeof DetectorCtor.getSupportedFormats === 'function') {
      const formats = await DetectorCtor.getSupportedFormats();
      if (!formats.includes('qr_code')) {
        return null;
      }
    }
    return new DetectorCtor({ formats: ['qr_code'] });
  } catch {
    return null;
  }
}

/**
 * Hardware-accelerated QR scanner:
 * 1. Prioritizes native Chrome Android `window.BarcodeDetector` (`formats: ['qr_code']`)
 *    reading straight from a rear-camera `<video>` element (~0.2s screen-to-screen lock).
 * 2. Automatically falls back to `html5-qrcode` (rear camera, 15 FPS) when `BarcodeDetector`
 *    is unavailable.
 * 3. Strictly releases the call camera BEFORE starting, and stops the scanner completely
 *    BEFORE resuming the call camera to prevent Android Camera2 `NotReadableError`.
 * 4. Triggers `navigator.vibrate(150)` + short confirmation beep on detection.
 */
const FastQrScannerBox: React.FC<FastQrScannerBoxProps> = ({
  expectedType,
  hintLabel,
  onReleaseLocalCamera,
  onResumeLocalCamera,
  onDetected,
  onClose,
}) => {
  const reactId = useId();
  const fallbackContainerId = `vidcomm-qr-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const nativeStreamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const html5Ref = useRef<Html5Qrcode | null>(null);
  const stoppingRef = useRef(false);
  const handledRef = useRef(false);
  const resumedRef = useRef(false);

  const [engine, setEngine] = useState<'native' | 'fallback'>('native');
  const [status, setStatus] = useState<'starting' | 'scanning' | 'stopping' | 'error'>(
    'starting'
  );
  const [errorText, setErrorText] = useState<string | null>(null);
  const [wrongQrNotice, setWrongQrNotice] = useState<string | null>(null);

  const onReleaseRef = useRef(onReleaseLocalCamera);
  const onResumeRef = useRef(onResumeLocalCamera);
  const onDetectedRef = useRef(onDetected);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onReleaseRef.current = onReleaseLocalCamera;
    onResumeRef.current = onResumeLocalCamera;
    onDetectedRef.current = onDetected;
    onCloseRef.current = onClose;
  }, [onReleaseLocalCamera, onResumeLocalCamera, onDetected, onClose]);

  const stopScannerCompletely = useCallback(async () => {
    if (stoppingRef.current) return;
    stoppingRef.current = true;

    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    const stream = nativeStreamRef.current;
    nativeStreamRef.current = null;
    if (stream) {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    const html5 = html5Ref.current;
    html5Ref.current = null;
    if (html5) {
      try {
        if (html5.isScanning) {
          await html5.stop();
        }
      } catch {
        // ignore
      }
      try {
        html5.clear();
      } catch {
        // ignore
      }
    }
  }, []);

  const resumeCallCameraOnce = useCallback(async () => {
    if (resumedRef.current) return;
    resumedRef.current = true;
    await onResumeRef.current();
  }, []);

  const handleManualStop = useCallback(async () => {
    setStatus('stopping');
    await stopScannerCompletely();
    await resumeCallCameraOnce();
    onCloseRef.current();
  }, [stopScannerCompletely, resumeCallCameraOnce]);

  useEffect(() => {
    let cancelled = false;
    stoppingRef.current = false;
    handledRef.current = false;
    resumedRef.current = false;

    const processDecoded = (decodedText: string) => {
      if (cancelled || handledRef.current) return;
      const raw = decodedText.trim();
      if (!raw || raw.length < 16) return;

      const detectedKind = detectMinimalSdpType(raw);
      if (detectedKind === expectedType) {
        handledRef.current = true;
        setWrongQrNotice(null);
        triggerScanSuccessFeedback();
        setStatus('stopping');
        void (async () => {
          await stopScannerCompletely();
          await resumeCallCameraOnce();
          await onDetectedRef.current(raw);
        })();
      } else if (detectedKind && detectedKind !== expectedType) {
        setWrongQrNotice(
          expectedType === 'offer'
            ? 'Terbaca QR ANSWER — arahkan ke QR OFFER (COMMAND POST).'
            : 'Terbaca QR OFFER — arahkan ke QR ANSWER (CABIN FDC).'
        );
      } else {
        setWrongQrNotice('QR bukan kode VIDCOMM 421. Arahkan ke layar kabin lawan.');
      }
    };

    const startHtml5Fallback = async () => {
      setEngine('fallback');
      // Wait a tick for fallback container to be visible in DOM
      await new Promise((r) => window.requestAnimationFrame(r));
      if (cancelled) return;

      const html5Qr = new Html5Qrcode(fallbackContainerId, { verbose: false });
      html5Ref.current = html5Qr;

      const scanConfig = {
        fps: 15,
        qrbox: (vw: number, vh: number) => {
          const box = Math.max(170, Math.min(250, Math.floor(Math.min(vw, vh) * 0.8)));
          return { width: box, height: box };
        },
        disableFlip: false,
      };

      try {
        await html5Qr.start({ facingMode: 'environment' }, scanConfig, processDecoded, () => {});
      } catch {
        if (cancelled) return;
        await html5Qr.start({ facingMode: 'user' }, scanConfig, processDecoded, () => {});
      }

      if (cancelled) {
        await stopScannerCompletely();
        return;
      }
      setStatus('scanning');
    };

    const startNativeBarcodeDetector = async (detector: NativeBarcodeDetector) => {
      setEngine('native');
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('NotAllowedError: mediaDevices tidak tersedia.');
      }

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
      }

      if (cancelled) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      nativeStreamRef.current = stream;

      // Enable continuous autofocus when supported on Android rear camera
      const track = stream.getVideoTracks()[0];
      if (track && typeof track.applyConstraints === 'function') {
        void track
          .applyConstraints({
            advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
          })
          .catch(() => {});
      }

      const video = videoRef.current;
      if (!video) {
        throw new Error('Elemen video scanner tidak siap.');
      }
      video.srcObject = stream;
      video.muted = true;
      video.playsInline = true;
      await video.play();

      if (cancelled) {
        await stopScannerCompletely();
        return;
      }

      setStatus('scanning');

      let lastScanTs = 0;
      let detectBusy = false;

      const loop = (ts: number) => {
        if (cancelled || handledRef.current || stoppingRef.current) return;
        if (!detectBusy && ts - lastScanTs >= 45 && video.readyState >= 2) {
          lastScanTs = ts;
          detectBusy = true;
          detector
            .detect(video)
            .then((barcodes) => {
              if (cancelled || handledRef.current) return;
              for (const b of barcodes) {
                if (b.rawValue) {
                  processDecoded(b.rawValue);
                  if (handledRef.current) return;
                }
              }
            })
            .catch(() => {
              // Transient frame error; continue scanning
            })
            .finally(() => {
              detectBusy = false;
            });
        }
        rafRef.current = window.requestAnimationFrame(loop);
      };

      rafRef.current = window.requestAnimationFrame(loop);
    };

    const boot = async () => {
      setStatus('starting');
      setErrorText(null);
      setWrongQrNotice(null);

      await onReleaseRef.current();
      if (cancelled) return;

      try {
        const nativeDetector = await createNativeQrDetector();
        if (cancelled) return;

        if (nativeDetector) {
          try {
            await startNativeBarcodeDetector(nativeDetector);
            return;
          } catch (nativeErr) {
            const msg = nativeErr instanceof Error ? nativeErr.message : '';
            // If permission/device error, don't retry with fallback
            if (/NotAllowedError|Permission|NotFoundError/i.test(msg)) {
              throw nativeErr;
            }
            // Otherwise stop partial stream & fall back to html5-qrcode
            stoppingRef.current = false;
            await stopScannerCompletely();
            stoppingRef.current = false;
          }
        }

        await startHtml5Fallback();
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : '';
        if (/NotAllowedError|Permission/i.test(msg)) {
          setErrorText(
            'Izin kamera ditolak. Izinkan akses kamera di Chrome atau gunakan tombol TEMPEL KODE.'
          );
        } else if (/NotFoundError|device/i.test(msg)) {
          setErrorText('Kamera tidak ditemukan. Gunakan tombol SALIN / TEMPEL KODE.');
        } else {
          setErrorText(
            'Gagal membuka kamera belakang. Tutup aplikasi kamera lain atau gunakan TEMPEL KODE.'
          );
        }
        setStatus('error');
      }
    };

    void boot();

    return () => {
      cancelled = true;
      void (async () => {
        await stopScannerCompletely();
        await resumeCallCameraOnce();
      })();
    };
  }, [fallbackContainerId, expectedType, stopScannerCompletely, resumeCallCameraOnce]);

  return (
    <div className="w-full max-w-[340px] mx-auto rounded-xl border border-emerald-400/70 bg-black overflow-hidden shadow-2xl">
      <div className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-950 border-b border-emerald-500/30">
        <span className="flex items-center gap-1.5 font-mono text-[10.5px] text-emerald-300 truncate">
          <ScanLine className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{hintLabel}</span>
        </span>
        <button
          type="button"
          disabled={status === 'stopping'}
          onClick={() => void handleManualStop()}
          className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 hover:border-amber-400 text-[10.5px] font-medium text-slate-200 hover:text-white flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-50"
        >
          <X className="w-3 h-3" />
          <span>Batal</span>
        </button>
      </div>

      <div className="relative w-full h-[260px] bg-black flex items-center justify-center overflow-hidden">
        {/* Native BarcodeDetector direct rear-camera feed */}
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`w-full h-full object-cover ${engine === 'native' ? 'block' : 'hidden'}`}
        />

        {/* Subtle emerald framing corner brackets for native scanner */}
        {engine === 'native' && status === 'scanning' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center"
          >
            <div className="relative w-[196px] h-[196px]">
              <span className="absolute top-0 left-0 w-6 h-6 border-t-2 border-l-2 border-emerald-400 rounded-tl-sm" />
              <span className="absolute top-0 right-0 w-6 h-6 border-t-2 border-r-2 border-emerald-400 rounded-tr-sm" />
              <span className="absolute bottom-0 left-0 w-6 h-6 border-b-2 border-l-2 border-emerald-400 rounded-bl-sm" />
              <span className="absolute bottom-0 right-0 w-6 h-6 border-b-2 border-r-2 border-emerald-400 rounded-br-sm" />
            </div>
          </div>
        )}

        {/* Fallback html5-qrcode container */}
        <div
          id={fallbackContainerId}
          className={`vidcomm-qr-reader w-full h-full bg-black overflow-hidden ${
            engine === 'fallback' ? 'block' : 'hidden'
          }`}
        />

        {(status === 'starting' || status === 'stopping') && (
          <div className="absolute inset-0 bg-black/85 flex flex-col items-center justify-center gap-2 text-emerald-300 px-4 text-center">
            <Loader2 className="w-6 h-6 animate-spin" />
            <span className="font-mono text-[11px]">
              {status === 'starting'
                ? 'Membuka kamera belakang...'
                : 'QR terbaca • Mengaktifkan video call...'}
            </span>
          </div>
        )}

        {status === 'error' && (
          <div className="absolute inset-0 bg-slate-950/95 flex flex-col items-center justify-center gap-2.5 px-4 text-center">
            <Camera className="w-7 h-7 text-amber-300/80" />
            <p className="text-xs text-slate-200 leading-snug">{errorText}</p>
            <button
              type="button"
              onClick={() => void handleManualStop()}
              className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-medium text-white cursor-pointer"
            >
              Kembali
            </button>
          </div>
        )}
      </div>

      <div className="px-3 py-1.5 bg-slate-950 border-t border-slate-800 flex items-center justify-between text-[10px] font-mono text-slate-400">
        <span>
          {engine === 'native' ? 'Native BarcodeDetector (HW)' : 'Fallback html5-qrcode (15 FPS)'}
        </span>
        <span className="text-emerald-400">
          {status === 'scanning' ? '● SIAP' : status.toUpperCase()}
        </span>
      </div>

      {wrongQrNotice && (
        <div className="px-3 py-1.5 bg-amber-950/90 border-t border-amber-400/50 text-[10.5px] font-mono text-amber-200 text-center">
          {wrongQrNotice}
        </div>
      )}
    </div>
  );
};

export interface DirectQrPairingPanelProps {
  role: CabinRole;
  onRoleChange: (role: CabinRole) => void;
  hostDisplay: string;
  mixedContentBlocked: boolean;
  linkActive: boolean;
  localStream: MediaStream | null;
  manualPairing: ManualPairingState;
  onCreateOffer: () => Promise<string | null>;
  onAcceptOfferCreateAnswer: (offerCode: string) => Promise<string | null>;
  onApplyAnswer: (answerCode: string) => Promise<boolean>;
  onResetManual: () => void;
  onReleaseLocalCamera: () => Promise<void>;
  onResumeLocalCamera: (target?: FacingMode) => Promise<MediaStream | null>;
  onOpenXiaomiHelp: () => void;
  embedded?: boolean;
}

export const DirectQrPairingPanel: React.FC<DirectQrPairingPanelProps> = ({
  role,
  onRoleChange,
  hostDisplay,
  linkActive,
  localStream,
  manualPairing,
  onCreateOffer,
  onAcceptOfferCreateAnswer,
  onApplyAnswer,
  onResetManual,
  onReleaseLocalCamera,
  onResumeLocalCamera,
  onOpenXiaomiHelp,
  embedded = false,
}) => {
  const [hostScannerOpen, setHostScannerOpen] = useState(false);
  const [clientScannerOpen, setClientScannerOpen] = useState(false);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [copiedFlag, setCopiedFlag] = useState(false);
  const [zoomedQr, setZoomedQr] = useState<{ value: string; label: string } | null>(null);
  const upgradedOfferForIpv4Ref = useRef(false);

  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  // Auto-generate minimal Host QR OFFER when entering standby
  useEffect(() => {
    if (
      role === 'host' &&
      !linkActive &&
      !manualPairing.localOfferCode &&
      !manualPairing.isBusy &&
      !manualPairing.error
    ) {
      upgradedOfferForIpv4Ref.current = false;
      void onCreateOffer();
    }
  }, [
    role,
    linkActive,
    manualPairing.localOfferCode,
    manualPairing.isBusy,
    manualPairing.error,
    onCreateOffer,
  ]);

  // Refresh Host Offer once as soon as camera/mic permission unmasks 192.168.x.x / 10.x.x.x IPv4
  useEffect(() => {
    if (
      role === 'host' &&
      !linkActive &&
      !hostScannerOpen &&
      !upgradedOfferForIpv4Ref.current &&
      localStream &&
      localStream.getTracks().length > 0 &&
      manualPairing.localOfferCode &&
      !manualPairing.isBusy &&
      manualPairing.hostCandidates.length === 0
    ) {
      upgradedOfferForIpv4Ref.current = true;
      void onCreateOffer();
    }
  }, [
    role,
    linkActive,
    hostScannerOpen,
    localStream,
    manualPairing.localOfferCode,
    manualPairing.isBusy,
    manualPairing.hostCandidates.length,
    onCreateOffer,
  ]);

  useEffect(() => {
    setHostScannerOpen(false);
    setClientScannerOpen(false);
    setShowPasteBox(false);
    setPasteText('');
    setZoomedQr(null);
  }, [role]);

  useEffect(() => {
    if (linkActive) {
      setHostScannerOpen(false);
      setClientScannerOpen(false);
      setZoomedQr(null);
    }
  }, [linkActive]);

  const handleCopyCode = useCallback(async (code: string) => {
    const ok = await copyTextReliable(code);
    if (ok) {
      setCopiedFlag(true);
      window.setTimeout(() => setCopiedFlag(false), 1800);
    }
  }, []);

  const handleShareCode = useCallback(async (label: string, code: string) => {
    await copyTextReliable(code);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `VIDCOMM 421 • ${label}`,
          text: code,
        });
        return;
      } catch {
        // User dismissed share sheet; clipboard already copied
      }
    }
    setCopiedFlag(true);
    window.setTimeout(() => setCopiedFlag(false), 1800);
  }, []);

  const applyCodeValue = useCallback(
    async (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed) return;
      if (role === 'host') {
        const ok = await onApplyAnswer(trimmed);
        if (ok) {
          setShowPasteBox(false);
          setPasteText('');
          setHostScannerOpen(false);
        }
      } else {
        const code = await onAcceptOfferCreateAnswer(trimmed);
        if (code) {
          setShowPasteBox(false);
          setPasteText('');
          setClientScannerOpen(false);
        }
      }
    },
    [role, onApplyAnswer, onAcceptOfferCreateAnswer]
  );

  const handlePasteButton = useCallback(async () => {
    try {
      const clip = (await navigator.clipboard.readText()).trim();
      const expected = role === 'host' ? 'answer' : 'offer';
      if (clip && detectMinimalSdpType(clip) === expected) {
        await applyCodeValue(clip);
        return;
      }
      if (clip) {
        setPasteText(clip);
      }
    } catch {
      // Clipboard read requires gesture/permission; open text input fallback
    }
    setShowPasteBox((prev) => !prev);
  }, [role, applyCodeValue]);

  const activeCode =
    role === 'host' ? manualPairing.localOfferCode : manualPairing.localAnswerCode;

  const defaultStationIp =
    role === 'host' ? hostDisplay.split(':')[0] || '192.168.1.10' : '192.168.1.20';
  const liveStationIp = manualPairing.hostCandidates[0] || defaultStationIp;
  const stationTitle = role === 'host' ? 'COMMAND POST' : 'CABIN FDC';
  const stationSubtitle = role === 'host' ? 'HOST' : 'CLIENT';

  return (
    <>
      <div
        className={`w-full rounded-xl bg-slate-950/92 border border-emerald-500/35 shadow-[0_18px_48px_rgba(0,0,0,0.85)] text-left overflow-hidden flex flex-col ${
          embedded ? 'max-w-[660px] max-h-full' : ''
        }`}
      >
        {/* Minimalist Station Identity Header */}
        <div className="px-4 py-2.5 bg-slate-900/75 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-display font-bold uppercase tracking-[0.06em] text-sm sm:text-base text-white leading-none truncate">
                  {stationTitle}
                </h2>
                <span className="font-mono text-[10px] font-semibold uppercase text-emerald-300">
                  {stationSubtitle}
                </span>
              </div>
              <p className="mt-0.5 font-mono tabular-nums text-[10.5px] text-slate-400 truncate">
                IP Lokal: <span className="text-emerald-300">{liveStationIp}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Compact Role Switcher */}
            <div
              className="inline-flex rounded-lg bg-slate-950 border border-slate-800 p-0.5"
              role="group"
              aria-label="Pilih identitas pos"
            >
              <button
                type="button"
                onClick={() => onRoleChange('host')}
                className={`px-2 sm:px-2.5 py-1 rounded-md font-display font-semibold uppercase tracking-[0.04em] text-[10.5px] transition-colors cursor-pointer whitespace-nowrap ${
                  role === 'host'
                    ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/60'
                    : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                CMD POST
              </button>
              <button
                type="button"
                onClick={() => onRoleChange('client')}
                className={`px-2 sm:px-2.5 py-1 rounded-md font-display font-semibold uppercase tracking-[0.04em] text-[10.5px] transition-colors cursor-pointer whitespace-nowrap ${
                  role === 'client'
                    ? 'bg-amber-500/25 text-amber-200 border border-amber-400/60'
                    : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                CABIN FDC
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenXiaomiHelp}
              title="Info PWA Poco / Xiaomi (MIUI / HyperOS)"
              aria-label="Info PWA Poco atau Xiaomi"
              className="h-7 w-7 rounded-md border border-slate-700 hover:border-amber-400/70 bg-slate-950 text-slate-300 hover:text-amber-200 flex items-center justify-center cursor-pointer"
            >
              <Smartphone className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Clean Scrollable Body */}
        <div className="p-3.5 sm:p-4 space-y-3 overflow-y-auto tactical-scroll">
          {linkActive && (
            <div className="rounded-lg border border-emerald-400/55 bg-emerald-950/45 px-3 py-2 text-xs font-medium text-emerald-200 flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>LINK ACTIVE • Video 2 arah LAN P2P terhubung.</span>
            </div>
          )}

          {manualPairing.error && (
            <div className="rounded-lg border border-amber-400/55 bg-amber-950/40 px-3 py-2 text-xs text-amber-200 flex items-center justify-between gap-2">
              <span>{manualPairing.error}</span>
              <button
                type="button"
                onClick={() => (role === 'host' ? void onCreateOffer() : onResetManual())}
                className="shrink-0 underline font-semibold text-amber-100 hover:text-white cursor-pointer"
              >
                Ulang
              </button>
            </div>
          )}

          {manualPairing.mdnsMasked && !manualPairing.isBusy && activeCode && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-950/25 px-3 py-1.5 text-[11px] text-amber-200 flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
              <span>
                IP lokal masih disamarkan browser (`.local`). Aktifkan izin kamera/mikrofon lalu
                muat ulang QR.
              </span>
            </div>
          )}

          {/* ==================== COMMAND POST (HOST) ==================== */}
          {role === 'host' && (
            <div>
              {hostScannerOpen ? (
                <FastQrScannerBox
                  expectedType="answer"
                  hintLabel="Pindai QR ANSWER — CABIN FDC"
                  onReleaseLocalCamera={onReleaseLocalCamera}
                  onResumeLocalCamera={onResumeLocalCamera}
                  onDetected={async (code) => {
                    setHostScannerOpen(false);
                    setPasteText('');
                    await onApplyAnswer(code);
                  }}
                  onClose={() => setHostScannerOpen(false)}
                />
              ) : (
                <div className="flex flex-col sm:flex-row items-center sm:items-center gap-4">
                  {/* Large, Sparse 260x260px QR OFFER */}
                  <div className="flex flex-col items-center shrink-0">
                    {manualPairing.localOfferCode ? (
                      <UltraClearQrCanvas
                        value={manualPairing.localOfferCode}
                        label="QR OFFER"
                        sizePx={260}
                        onZoom={() =>
                          setZoomedQr({
                            value: manualPairing.localOfferCode,
                            label: 'QR OFFER • COMMAND POST',
                          })
                        }
                      />
                    ) : (
                      <div className="w-[260px] h-[260px] rounded-xl border border-dashed border-slate-700 bg-slate-900/60 flex flex-col items-center justify-center gap-2 px-4 text-center">
                        <Loader2 className="w-6 h-6 text-emerald-400 animate-spin" />
                        <span className="font-mono text-[11px] text-slate-300">
                          Menyiapkan QR Offer LAN...
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Clean Right Action Column */}
                  <div className="flex-1 min-w-0 w-full flex flex-col gap-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display font-semibold uppercase tracking-[0.05em] text-sm text-emerald-300">
                        Pairing Offline LAN
                      </span>
                      <button
                        type="button"
                        disabled={manualPairing.isBusy}
                        onClick={() => void onCreateOffer()}
                        title="Buat ulang QR Offer"
                        aria-label="Buat ulang QR Offer"
                        className="p-1.5 rounded-md border border-slate-700 hover:border-emerald-400 text-slate-300 hover:text-white cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${manualPairing.isBusy ? 'animate-spin' : ''}`}
                        />
                      </button>
                    </div>

                    <ol className="text-xs text-slate-300 space-y-1 list-decimal list-inside leading-relaxed">
                      <li>
                        Pindai QR ini dari tablet <strong>CABIN FDC</strong>.
                      </li>
                      <li>
                        Tekan <strong>SCAN QR ANSWER</strong> untuk memindai balik layar FDC.
                      </li>
                    </ol>

                    <button
                      type="button"
                      disabled={!manualPairing.localOfferCode || manualPairing.isBusy}
                      onClick={() => setHostScannerOpen(true)}
                      className="mt-1 w-full min-h-[46px] px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-display font-bold uppercase tracking-[0.06em] text-sm flex items-center justify-center gap-2 cursor-pointer transition-colors"
                    >
                      <ScanLine className="w-4 h-4" />
                      <span>SCAN QR ANSWER</span>
                    </button>

                    {/* Copy & Paste Buttons (for Nearby Share / Quick Share) */}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={!activeCode}
                        onClick={() => activeCode && void handleCopyCode(activeCode)}
                        className="min-h-[38px] px-3 rounded-lg border border-slate-700 hover:border-emerald-400 bg-slate-900 text-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 whitespace-nowrap"
                      >
                        {copiedFlag ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-slate-300" />
                        )}
                        <span>{copiedFlag ? 'TERSALIN' : 'SALIN KODE'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={manualPairing.isBusy}
                        onClick={() => void handlePasteButton()}
                        className="min-h-[38px] px-3 rounded-lg border border-slate-700 hover:border-amber-400 bg-slate-900 text-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 whitespace-nowrap"
                      >
                        <ClipboardPaste className="w-3.5 h-3.5 text-amber-300" />
                        <span>TEMPEL KODE</span>
                      </button>
                    </div>

                    {canNativeShare && activeCode && (
                      <button
                        type="button"
                        onClick={() => void handleShareCode('OFFER', activeCode)}
                        className="w-full min-h-[34px] px-3 rounded-lg border border-slate-800 hover:border-slate-600 bg-slate-950 text-slate-300 hover:text-white text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>Kirim via Nearby / Quick Share</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ==================== CABIN FDC (CLIENT) ==================== */}
          {role === 'client' && (
            <div>
              {manualPairing.localAnswerCode ? (
                <div className="flex flex-col sm:flex-row items-center gap-4">
                  <UltraClearQrCanvas
                    value={manualPairing.localAnswerCode}
                    label="QR ANSWER"
                    sizePx={260}
                    onZoom={() =>
                      setZoomedQr({
                        value: manualPairing.localAnswerCode,
                        label: 'QR ANSWER • CABIN FDC',
                      })
                    }
                  />

                  <div className="flex-1 min-w-0 w-full flex flex-col gap-2.5">
                    <span className="font-display font-semibold uppercase tracking-[0.05em] text-sm text-amber-300">
                      Tunjukkan ke Command Post
                    </span>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      Arahkan QR ini ke kamera <strong>COMMAND POST</strong>. Video 2 arah akan
                      terhubung otomatis.
                    </p>

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleCopyCode(manualPairing.localAnswerCode)}
                        className="min-h-[40px] px-3 rounded-lg border border-amber-400/60 bg-amber-500/15 hover:bg-amber-500/25 text-amber-100 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        {copiedFlag ? (
                          <Check className="w-3.5 h-3.5 text-emerald-300" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedFlag ? 'TERSALIN' : 'SALIN KODE'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handlePasteButton()}
                        className="min-h-[40px] px-3 rounded-lg border border-slate-700 hover:border-emerald-400 bg-slate-900 text-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <ClipboardPaste className="w-3.5 h-3.5 text-slate-300" />
                        <span>TEMPEL KODE</span>
                      </button>
                    </div>

                    {canNativeShare && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleShareCode('ANSWER', manualPairing.localAnswerCode)
                        }
                        className="w-full min-h-[34px] px-3 rounded-lg border border-slate-800 hover:border-slate-600 bg-slate-950 text-slate-300 hover:text-white text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>Kirim via Nearby / Quick Share</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        onResetManual();
                        setClientScannerOpen(true);
                      }}
                      className="w-full min-h-[36px] px-3 rounded-lg border border-slate-700 hover:border-emerald-400 text-slate-300 hover:text-white text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Scan Ulang QR Host</span>
                    </button>
                  </div>
                </div>
              ) : manualPairing.isBusy ? (
                <div className="py-10 px-4 flex flex-col items-center gap-2.5 text-center">
                  <Loader2 className="w-7 h-7 text-emerald-400 animate-spin" />
                  <span className="font-display font-semibold uppercase tracking-wide text-sm text-emerald-200">
                    Menyiapkan QR ANSWER...
                  </span>
                </div>
              ) : clientScannerOpen ? (
                <FastQrScannerBox
                  expectedType="offer"
                  hintLabel="Pindai QR OFFER — COMMAND POST"
                  onReleaseLocalCamera={onReleaseLocalCamera}
                  onResumeLocalCamera={onResumeLocalCamera}
                  onDetected={async (code) => {
                    setClientScannerOpen(false);
                    setPasteText('');
                    await onAcceptOfferCreateAnswer(code);
                  }}
                  onClose={() => setClientScannerOpen(false)}
                />
              ) : (
                <div className="py-6 px-3 flex flex-col items-center text-center gap-3">
                  <p className="text-xs sm:text-sm text-slate-300 max-w-sm leading-relaxed">
                    Pindai <strong>QR OFFER</strong> di layar <strong>COMMAND POST</strong> pada
                    jaringan Wi-Fi AP lokal yang sama.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setShowPasteBox(false);
                      setClientScannerOpen(true);
                    }}
                    className="w-full sm:w-auto min-w-[230px] min-h-[48px] px-7 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-display font-bold uppercase tracking-[0.07em] text-sm flex items-center justify-center gap-2 cursor-pointer transition-colors"
                  >
                    <ScanLine className="w-5 h-5" />
                    <span>SCAN QR HOST</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handlePasteButton()}
                    className="min-h-[38px] px-4 rounded-lg border border-slate-700 hover:border-amber-400 bg-slate-900 text-slate-200 hover:text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5 text-amber-300" />
                    <span>TEMPEL KODE OFFER</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Expandable Manual Paste Input (for Nearby Share / Quick Share / Bluetooth) */}
          {showPasteBox && (
            <div className="pt-2.5 border-t border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <input
                type="text"
                spellCheck={false}
                autoComplete="off"
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && pasteText.trim()) {
                    void applyCodeValue(pasteText);
                  }
                }}
                placeholder={
                  role === 'host'
                    ? 'Tempel kode ANSWER (a|ufrag|pwd|fp|ip:port)...'
                    : 'Tempel kode OFFER (o|ufrag|pwd|fp|ip:port)...'
                }
                className="flex-1 min-w-0 min-h-[38px] rounded-lg bg-black border border-slate-700 focus:border-emerald-400 px-3 font-mono text-[11px] text-slate-100 placeholder:text-slate-500 focus:outline-none"
              />
              <button
                type="button"
                disabled={!pasteText.trim() || manualPairing.isBusy}
                onClick={() => void applyCodeValue(pasteText)}
                className="min-h-[38px] px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>{role === 'host' ? 'Hubungkan' : 'Buat Answer'}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Fullscreen High-Contrast White QR Lightbox */}
      {zoomedQr && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/92 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setZoomedQr(null)}
        >
          <div
            className="flex flex-col items-center gap-3 bg-slate-950 border border-emerald-400/50 rounded-2xl p-5 shadow-2xl max-w-[95vw]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full flex items-center justify-between gap-4">
              <span className="font-display font-bold uppercase tracking-wide text-sm text-white">
                {zoomedQr.label}
              </span>
              <button
                type="button"
                onClick={() => setZoomedQr(null)}
                aria-label="Tutup perbesaran QR"
                className="p-1.5 rounded-lg border border-slate-700 text-slate-200 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <UltraClearQrCanvas
              value={zoomedQr.value}
              label="KETUK LUAR UNTUK TUTUP"
              sizePx={340}
            />
          </div>
        </div>
      )}
    </>
  );
};
