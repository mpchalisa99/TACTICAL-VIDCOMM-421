import { useEffect, useState } from 'react';

interface BatteryManagerLike extends EventTarget {
  charging: boolean;
  level: number;
}

interface NavigatorWithBattery extends Navigator {
  getBattery?: () => Promise<BatteryManagerLike>;
}

function formatWibClock(date: Date): string {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(date);
    return `${parts} WIB`;
  } catch {
    const utcMs = date.getTime() + date.getTimezoneOffset() * 60000;
    const wib = new Date(utcMs + 7 * 3600000);
    const h = String(wib.getHours()).padStart(2, '0');
    const m = String(wib.getMinutes()).padStart(2, '0');
    const s = String(wib.getSeconds()).padStart(2, '0');
    return `${h}:${m}:${s} WIB`;
  }
}

export interface DeviceStatus {
  wibTime: string;
  batteryLevel: number; // 0..100
  batteryCharging: boolean;
  batterySupported: boolean;
}

export function useDeviceStatus(): DeviceStatus {
  const [wibTime, setWibTime] = useState(() => formatWibClock(new Date()));
  const [batteryLevel, setBatteryLevel] = useState(100);
  const [batteryCharging, setBatteryCharging] = useState(false);
  const [batterySupported, setBatterySupported] = useState(false);

  // Real-time WIB digital clock ticked every second
  useEffect(() => {
    const tick = () => setWibTime(formatWibClock(new Date()));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Real Browser Battery Status API when available (Android Chrome / WebView)
  useEffect(() => {
    const nav = navigator as NavigatorWithBattery;
    if (typeof nav.getBattery !== 'function') return;

    let batteryRef: BatteryManagerLike | null = null;
    let cancelled = false;

    const sync = () => {
      if (!batteryRef || cancelled) return;
      setBatteryLevel(Math.round(batteryRef.level * 100));
      setBatteryCharging(Boolean(batteryRef.charging));
    };

    nav
      .getBattery()
      .then((bat) => {
        if (cancelled) return;
        batteryRef = bat;
        setBatterySupported(true);
        sync();
        bat.addEventListener('levelchange', sync);
        bat.addEventListener('chargingchange', sync);
      })
      .catch(() => {
        // Unsupported or blocked by permission policy
      });

    return () => {
      cancelled = true;
      if (batteryRef) {
        batteryRef.removeEventListener('levelchange', sync);
        batteryRef.removeEventListener('chargingchange', sync);
      }
    };
  }, []);

  return {
    wibTime,
    batteryLevel,
    batteryCharging,
    batterySupported,
  };
}
