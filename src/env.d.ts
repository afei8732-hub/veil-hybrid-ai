/// <reference types="vite/client" />

/**
 * Minimal typings for Chrome's built-in Prompt API (`LanguageModel`), which is
 * what Firebase AI Logic drives for on-device Gemini Nano inference in Chrome
 * 139+. We only probe availability here; the inference itself always goes
 * through `firebase/ai`.
 */
interface LanguageModelAvailability {
  availability?: () => Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>;
  capabilities?: () => Promise<{ available?: 'readily' | 'after-download' | 'no' }>;
}

interface Window {
  LanguageModel?: LanguageModelAvailability;
  /** App Check debug token hook read by the Firebase JS SDK. */
  FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean | string;
}

/** Injected by vite.config.ts (`define`). */
declare const __BUILD_LABEL__: string;
