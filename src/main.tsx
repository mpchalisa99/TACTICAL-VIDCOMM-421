import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Register offline SW only in HTTPS browsers; skip inside Capacitor Android APK WebView
const isCapacitorNative =
  typeof window !== 'undefined' &&
  'Capacitor' in window &&
  Boolean((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());

if (
  !isCapacitorNative &&
  'serviceWorker' in navigator &&
  window.location.protocol === 'https:'
) {
  try {
    registerSW({
      immediate: true,
      onRegisterError: () => {
        // Safely ignored inside local WebViews or restricted iframes
      },
    });
  } catch {
    // Safely ignored
  }
}

createRoot(document.getElementById('root')!).render(<App />);
