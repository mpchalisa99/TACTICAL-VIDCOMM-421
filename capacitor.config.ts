interface CapacitorConfig {
  appId: string;
  appName: string;
  webDir: string;
  bundledWebRuntime?: boolean;
  server?: {
    androidScheme?: 'http' | 'https';
    cleartext?: boolean;
    allowNavigation?: string[];
  };
  android?: {
    allowMixedContent?: boolean;
    backgroundColor?: string;
    captureInput?: boolean;
    webContentsDebuggingEnabled?: boolean;
  };
}

/**
 * Konfigurasi Capacitor Android APK murni untuk TACTICAL-VIDCOMM 421.
 * `androidScheme: 'http'` & `cleartext: true` mengizinkan Android WebView
 * menyambung langsung ke WebSocket lokal `ws://127.0.0.1:8080` (HOST) dan
 * `ws://192.168.1.10:8080` (CLIENT) di Wi-Fi Access Point tanpa internet
 * dan tanpa blokir Mixed Content.
 */
const config: CapacitorConfig = {
  appId: 'id.mil.tniau.tacticalvidcomm421',
  appName: 'TACTICAL-VIDCOMM 421',
  webDir: 'dist',
  server: {
    androidScheme: 'http',
    cleartext: true,
    allowNavigation: ['127.0.0.1', 'localhost', '192.168.*', '10.*', '172.*'],
  },
  android: {
    allowMixedContent: true,
    backgroundColor: '#020617',
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
