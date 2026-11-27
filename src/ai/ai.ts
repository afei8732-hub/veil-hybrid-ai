/**
 * ai.ts — the Firebase AI Logic adapter.
 *
 * This is the only module that imports `firebase/ai`. It does four things:
 *
 *  1. `initFirebase()` initialises the Firebase app, App Check (reCAPTCHA Enterprise / Fraud Defense,
 *     with the debug-token path for local/judge runs) and the Gemini Developer
 *     API backend through `getAI(app, { backend: new GoogleAIBackend() })`.
 *  2. `createFirebaseRunner()` returns a `Runner` that maps Veil's three
 *     routing modes onto `InferenceMode.ONLY_ON_DEVICE`,
 *     `InferenceMode.PREFER_ON_DEVICE` and `InferenceMode.ONLY_IN_CLOUD`, calls
 *     `generateContent()` and reports `response.inferenceSource`
 *     (`ON_DEVICE` / `IN_CLOUD`) back to the router and the ledger.
 *  3. `prepareDevice()` calls `model.initializeDeviceModel()` so the first
 *     sensitive request is not stuck behind a multi-minute model download.
 *  4. `probeDeviceState()` reports whether this Chrome build can run Gemini
 *     Nano at all, so the UI can be honest before the user pastes a contract.
 *
 * Nothing here talks to a backend of ours: the app is fully static and all
 * state (ledger, settings) lives in the browser.
 */
import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider, type AppCheck } from 'firebase/app-check';
import {
  AIError,
  InferenceMode,
  InferenceSource as FbInferenceSource,
  getAI,
  getGenerativeModel,
  GoogleAIBackend,
  type AI,
  type GenerativeModel,
} from 'firebase/ai';
import type { DeviceState, InferenceSource, Runner, RunMode } from '../core/types';
import type { AppCheckConfig, FirebaseWebConfig } from '../firebase-config';

export type InitStatus = 'ready' | 'unconfigured' | 'error';
export type AppCheckStatus = 'reCAPTCHA Enterprise' | 'debug token' | 'off';

export interface InitState {
  status: InitStatus;
  app: FirebaseApp | null;
  ai: AI | null;
  appCheckStatus: AppCheckStatus;
  appCheck: AppCheck | null;
  message: string;
  projectId: string | null;
}

const MODE_MAP: Record<RunMode, InferenceMode> = {
  ON_DEVICE_ONLY: InferenceMode.ONLY_ON_DEVICE,
  PREFER_ON_DEVICE: InferenceMode.PREFER_ON_DEVICE,
  ONLY_IN_CLOUD: InferenceMode.ONLY_IN_CLOUD,
};

/**
 * The App Check debug provider must be enabled *before* `initializeAppCheck`.
 * We only do it for explicit local/judge runs:
 *   VITE_APPCHECK_DEBUG_TOKEN=<uuid from the Firebase console>  (preferred)
 *   ?appcheckDebug=1  (SDK mints a token and prints it to the console)
 */
export function armAppCheckDebugToken(config: AppCheckConfig | null, search: string): boolean {
  const params = new URLSearchParams(search);
  const fromEnv = config?.debugToken;
  if (fromEnv) {
    window.FIREBASE_APPCHECK_DEBUG_TOKEN = fromEnv;
    return true;
  }
  if (params.get('appcheckDebug') === '1') {
    window.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
    return true;
  }
  return false;
}

export function initFirebase(
  config: FirebaseWebConfig | null,
  appCheckConfig: AppCheckConfig | null,
  options: { search?: string } = {},
): InitState {
  if (!config) {
    return {
      status: 'unconfigured',
      app: null,
      ai: null,
      appCheckStatus: 'off',
      appCheck: null,
      message:
        'Demo mode: add your Firebase config to .env (see .env.example). Firebase AI Logic is not initialised, so responses come from the local demo engine.',
      projectId: null,
    };
  }

  try {
    const app = getApps().length > 0 ? getApps()[0]! : initializeApp(config);
    const debugArmed = armAppCheckDebugToken(appCheckConfig, options.search ?? '');

    let appCheck: AppCheck | null = null;
    let appCheckStatus: AppCheckStatus = 'off';
    let appCheckNote = '';
    if (appCheckConfig) {
      try {
        appCheck = initializeAppCheck(app, {
          provider: new ReCaptchaEnterpriseProvider(appCheckConfig.siteKey),
          isTokenAutoRefreshEnabled: true,
        });
        appCheckStatus = debugArmed ? 'debug token' : 'reCAPTCHA Enterprise';
      } catch (err) {
        appCheckNote = ` App Check could not start: ${describeError(err)}.`;
      }
    } else {
      appCheckNote = ' No App Check site key configured — AI Logic will reject cloud calls.';
    }

    // Gemini Developer API backend (free tier). No billing, no Vertex AI.
    const ai = getAI(app, { backend: new GoogleAIBackend() });

    return {
      status: 'ready',
      app,
      ai,
      appCheck,
      appCheckStatus,
      projectId: config.projectId,
      message: `Firebase AI Logic ready in project ${config.projectId} (App Check: ${appCheckStatus}).${appCheckNote}`,
    };
  } catch (err) {
    return {
      status: 'error',
      app: null,
      ai: null,
      appCheckStatus: 'off',
      appCheck: null,
      projectId: config.projectId,
      message: `Firebase could not initialise: ${describeError(err)}`,
    };
  }
}

/** Human-readable error, including the AI Logic error code when present. */
export function describeError(err: unknown): string {
  if (err instanceof AIError) {
    return `${err.code}: ${err.message}`;
  }
  if (err instanceof Error) {
    return err.message;
  }
  return String(err);
}

export interface FirebaseRunnerOptions {
  cloudModel: string;
  /** Called the first time a prompt is about to go to the cloud. */
  onCloudCall?: (chars: number) => void;
}

/**
 * Create the `Runner` the router talks to. Models are cached per mode because
 * `getGenerativeModel()` is cheap but not free, and re-creating them would
 * lose the on-device download state.
 */
export function createFirebaseRunner(ai: AI, options: FirebaseRunnerOptions): Runner {
  const cache = new Map<string, GenerativeModel>();
  const modelFor = (mode: RunMode): GenerativeModel => {
    const key = `${mode}|${options.cloudModel}`;
    const cached = cache.get(key);
    if (cached) return cached;
    const model = getGenerativeModel(ai, {
      mode: MODE_MAP[mode],
      inCloudParams: { model: options.cloudModel },
    });
    cache.set(key, model);
    return model;
  };

  return {
    async run(prompt: string, mode: RunMode) {
      const model = modelFor(mode);
      const result = await model.generateContent(prompt);
      const response = result.response;
      const text = response.text();
      // The SDK reports `inferenceSource` as 'on_device' | 'in_cloud'.
      const source: InferenceSource =
        response.inferenceSource === FbInferenceSource.ON_DEVICE ? 'ON_DEVICE' : 'IN_CLOUD';
      if (source === 'IN_CLOUD') options.onCloudCall?.(prompt.length);
      return { text, source };
    },
    async prepareDevice(onProgress) {
      const model = modelFor('ON_DEVICE_ONLY');
      await model.initializeDeviceModel((fraction) => onProgress?.(fraction));
    },
  };
}

/**
 * Probe Gemini Nano. Chrome exposes `LanguageModel.availability()`; if the
 * global is missing (older Chrome, Firefox, Safari, headless CI) we report
 * `unavailable` and the router falls back to the cloud path.
 */
export async function probeDeviceState(): Promise<DeviceState> {
  const api = typeof window !== 'undefined' ? window.LanguageModel : undefined;
  if (!api) return 'unavailable';
  try {
    if (typeof api.availability === 'function') {
      const value = await api.availability();
      if (value === 'available') return 'ready';
      if (value === 'downloadable' || value === 'downloading') return 'downloadable';
      return 'unavailable';
    }
    if (typeof api.capabilities === 'function') {
      const caps = await api.capabilities();
      if (caps.available === 'readily') return 'ready';
      if (caps.available === 'after-download') return 'downloadable';
      return 'unavailable';
    }
  } catch {
    return 'unavailable';
  }
  return 'unavailable';
}

/** Convenience: does this browser claim to be Chrome desktop 139+? */
export function chromeVersionHint(): string {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const match = /Chrome\/(\d+)/.exec(ua);
  if (!match) return 'not Chrome';
  return `Chrome ${match[1]}`;
}
