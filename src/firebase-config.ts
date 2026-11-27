/**
 * firebase-config.ts — the only place that reads Firebase web config.
 *
 * Values come from Vite env vars (`.env` locally, GitHub Actions secrets for
 * the Pages deployment) so no Firebase config or personal data is ever
 * committed. See `.env.example` and HUMAN_STEPS.md.
 */

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId?: string;
}

export interface AppCheckConfig {
  /** reCAPTCHA Enterprise (Fraud Defense) site key registered for this web app. */
  siteKey: string;
  /**
   * Debug token for local development / judge runs. Never commit a real one;
   * the app also accepts `?appcheckDebug=1` which makes the SDK mint a fresh
   * token and print it to the console.
   */
  debugToken?: string;
}

export interface EnvLike {
  [key: string]: string | boolean | undefined;
}

export const CONFIG_KEYS = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
] as const;

export interface ConfigReadResult {
  config: FirebaseWebConfig | null;
  appCheck: AppCheckConfig | null;
  missing: string[];
}

function str(env: EnvLike, key: string): string {
  const value = env[key];
  return typeof value === 'string' ? value.trim() : '';
}

export function readConfig(env: EnvLike): ConfigReadResult {
  const missing = CONFIG_KEYS.filter((key) => str(env, key) === '');
  const config: FirebaseWebConfig | null =
    missing.length > 0
      ? null
      : {
          apiKey: str(env, 'VITE_FIREBASE_API_KEY'),
          authDomain: str(env, 'VITE_FIREBASE_AUTH_DOMAIN'),
          projectId: str(env, 'VITE_FIREBASE_PROJECT_ID'),
          storageBucket: str(env, 'VITE_FIREBASE_STORAGE_BUCKET'),
          messagingSenderId: str(env, 'VITE_FIREBASE_MESSAGING_SENDER_ID'),
          appId: str(env, 'VITE_FIREBASE_APP_ID'),
        };

  const measurementId = str(env, 'VITE_FIREBASE_MEASUREMENT_ID');
  if (config && measurementId) config.measurementId = measurementId;

  const siteKey = str(env, 'VITE_APPCHECK_SITE_KEY');
  const debugToken = str(env, 'VITE_APPCHECK_DEBUG_TOKEN');
  const appCheck: AppCheckConfig | null = siteKey
    ? { siteKey, ...(debugToken ? { debugToken } : {}) }
    : null;

  return { config, appCheck, missing };
}

/** Project id, used in the header chip. Safe to display: it is public config. */
export function projectLabel(config: FirebaseWebConfig | null): string {
  return config ? config.projectId : 'no project';
}
