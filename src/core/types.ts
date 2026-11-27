/**
 * Shared types for Veil's privacy routing core.
 *
 * The core (src/core/*) is deliberately SDK-free so it can be unit tested in
 * Node without a browser, a Chrome build with Gemini Nano, or a Firebase
 * project. The Firebase AI Logic adapter lives in src/ai/ai.ts and implements
 * the small `Runner` interface declared here.
 */

/** The five canned scratchpad tasks Veil offers. */
export type TaskId = 'summarize' | 'polite' | 'actions' | 'jargon' | 'translate';

export const TASK_IDS: readonly TaskId[] = ['summarize', 'polite', 'actions', 'jargon', 'translate'];

/** How sensitive the pasted text is, after the deterministic + on-device gate. */
export type SensitivityLevel = 'none' | 'low' | 'high';

/** Chrome Gemini Nano availability, as probed through the built-in AI API. */
export type DeviceState = 'ready' | 'downloadable' | 'unavailable';

/**
 * The three hybrid inference modes Veil uses. These map 1:1 onto the
 * Firebase AI Logic `InferenceMode` values (see src/ai/ai.ts):
 *   ON_DEVICE_ONLY   -> InferenceMode.ONLY_ON_DEVICE
 *   PREFER_ON_DEVICE -> InferenceMode.PREFER_ON_DEVICE
 *   ONLY_IN_CLOUD    -> InferenceMode.ONLY_IN_CLOUD
 */
export type RunMode = 'ON_DEVICE_ONLY' | 'PREFER_ON_DEVICE' | 'ONLY_IN_CLOUD';

/** Where a request actually ran, as reported by the SDK (`response.inferenceSource`). */
export type InferenceSource = 'ON_DEVICE' | 'IN_CLOUD';

/** The user-visible label Veil shows for a completed request. */
export type ExecutionKind = 'on-device' | 'cloud' | 'cloud-redacted' | 'blocked';

export type PiiKind =
  | 'email'
  | 'phone'
  | 'card'
  | 'iban'
  | 'national-id'
  | 'address'
  | 'secret'
  | 'person';

export interface PiiMatch {
  kind: PiiKind;
  /** The exact substring found in the source text. */
  value: string;
  start: number;
  end: number;
  /** 0..1 confidence, used by the UI to explain why something was flagged. */
  confidence: number;
}

export interface DetectionResult {
  matches: PiiMatch[];
  level: SensitivityLevel;
  score: number;
  /** Human readable reasons, e.g. ["email address", "payment card (Luhn valid)"]. */
  reasons: string[];
  /** Text with every match replaced by a placeholder token. */
  redacted: string;
  /** placeholder token -> original substring */
  mapping: Record<string, string>;
}

/** Minimal storage surface so ledger code is testable outside the browser. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface RoutingThresholds {
  /** Non-sensitive text up to this many characters prefers on-device inference. */
  onDeviceMaxChars: number;
  /** Above this, the UI mentions that the document is long. */
  cloudMaxChars: number;
  /** Cloud fallback model id (overridable through Remote Config). */
  cloudModel: string;
}

export const DEFAULT_THRESHOLDS: RoutingThresholds = {
  onDeviceMaxChars: 1200,
  cloudMaxChars: 6000,
  cloudModel: 'gemini-3.5-flash-lite',
};

export interface RouteInput {
  sensitivity: SensitivityLevel;
  device: DeviceState;
  online: boolean;
  chars: number;
  thresholds: RoutingThresholds;
}

export interface RouteDecision {
  mode: RunMode;
  /** Badge label the UI renders before the request runs. */
  kind: ExecutionKind;
  /** Whether the deterministic redactor must run before anything leaves the device. */
  redact: boolean;
  /** Short machine-ish identifier, handy in tests and in the ledger. */
  rule:
    | 'offline-no-device'
    | 'offline-on-device'
    | 'sensitive-on-device'
    | 'sensitive-redacted-cloud'
    | 'small-nonsensitive-on-device'
    | 'large-or-nonsensitive-cloud';
  /** Sentence shown to the user explaining the decision. */
  reason: string;
}

/** Adapter implemented by the Firebase AI Logic runner (and by the demo runner). */
export interface Runner {
  run(prompt: string, mode: RunMode): Promise<{ text: string; source: InferenceSource }>;
  prepareDevice?(onProgress?: (fraction: number) => void): Promise<void>;
}

export interface ExecutionOutcome {
  kind: ExecutionKind;
  mode: RunMode | null;
  source: InferenceSource | null;
  text: string;
  /** Text that the model actually saw (redacted when the cloud path is used). */
  promptText: string;
  detection: DetectionResult;
  /** Names redacted by the on-device Nano pass (empty when deterministic only). */
  onDeviceNames: string[];
  charsTotal: number;
  charsSentOffDevice: number;
  latencyMs: number;
  rule: RouteDecision['rule'];
  reason: string;
  error?: string;
}
