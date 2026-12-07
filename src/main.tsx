import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Register offline-first PWA service worker when supported by browser/origin
if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
  try {
    registerSW({
      immediate: true,
      onRegisterError: () => {
        // Safely ignored inside Capacitor local WebViews or restricted iframes
      },
    });
  } catch {
    // Safely ignored
  }
}

createRoot(document.getElementById('root')!).render(<App />);
