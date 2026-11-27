/**
 * engine.ts — one request, end to end.
 *
 *   raw text
 *     -> deterministic PII gate (local, synchronous)
 *     -> optional on-device Nano classifier (local, only when Nano is ready)
 *     -> router decision table
 *     -> optional redaction
 *     -> Firebase AI Logic generation (on-device / cloud / cloud-redacted)
 *     -> local rehydration of placeholders
 *     -> ledger entry
 *
 * The engine depends only on the small `Runner` interface, which is why the
 * routing behaviour can be tested without Firebase, Chrome or a network.
 */
import { buildDetection } from './pii';
import { rehydrate } from './pii';
import { decideRoute } from './router';
import { buildPrompt, buildSensitivityPrompt, parseSensitivityAnswer } from './tasks';
import { createEntry, type LedgerEntry } from './ledger';
import type {
  DeviceState,
  ExecutionKind,
  ExecutionOutcome,
  InferenceSource,
  RoutingThresholds,
  Runner,
  TaskId,
} from './types';

export interface ClassifierResult {
  sensitive: boolean;
  categories: string[];
  personNames: string[];
}

export interface ExecuteDeps {
  runner: Runner;
  device: DeviceState;
  online: boolean;
  thresholds: RoutingThresholds;
  modelName: string;
  /** On-device sensitivity classifier. Only called when `device === 'ready'`. */
  classify?: (text: string) => Promise<ClassifierResult | null>;
  /** Progress callback for the on-device model download. */
  onDeviceProgress?: (fraction: number) => void;
  now?: () => number;
  id?: string;
}

export async function executeRequest(
  text: string,
  task: TaskId,
  deps: ExecuteDeps,
): Promise<{ outcome: ExecutionOutcome; entry: LedgerEntry }> {
  const now = deps.now ?? (() => Date.now());
  const started = now();

  let classifier: ClassifierResult | null = null;
  if (deps.device === 'ready' && deps.classify) {
    try {
      classifier = await deps.classify(text);
    } catch {
      // The deterministic gate is the safety net: if Nano cannot classify,
      // routing still works, it just loses the name/verdict enrichment.
      classifier = null;
    }
  }

  const detection = buildDetection(text, { extraNames: classifier?.personNames ?? [] });
  const nanoFlagged = classifier?.sensitive === true;
  const level = nanoFlagged && detection.level === 'none' ? 'high' : detection.level;
  const sensitivity = { ...detection, level };

  const decision = decideRoute({
    sensitivity: level,
    device: deps.device,
    online: deps.online,
    chars: text.length,
    thresholds: deps.thresholds,
  });

  const finish = (
    partial: Omit<ExecutionOutcome, 'detection' | 'onDeviceNames' | 'charsTotal' | 'charsSentOffDevice' | 'latencyMs'> & {
      charsSentOffDevice: number;
    },
  ): { outcome: ExecutionOutcome; entry: LedgerEntry } => {
    const outcome: ExecutionOutcome = {
      ...partial,
      detection: sensitivity,
      onDeviceNames: classifier?.personNames ?? [],
      charsTotal: text.length,
      latencyMs: Math.max(0, now() - started),
    };
    const entry = createEntry({
      id: deps.id,
      task,
      kind: outcome.kind,
      mode: outcome.mode,
      source: outcome.source,
      sensitivity: level,
      latencyMs: outcome.latencyMs,
      charsTotal: outcome.charsTotal,
      charsSentOffDevice: outcome.charsSentOffDevice,
      redactions: Object.keys(outcome.detection.mapping).length,
      model: outcome.source === 'ON_DEVICE' ? 'gemini-nano (on-device)' : deps.modelName,
      ok: outcome.kind !== 'blocked' && !outcome.error,
    });
    return { outcome, entry };
  };

  if (decision.kind === 'blocked') {
    return finish({
      kind: 'blocked',
      mode: null,
      source: null,
      text: '',
      promptText: '',
      charsSentOffDevice: 0,
      rule: decision.rule,
      reason: decision.reason,
    });
  }

  const promptText = decision.redact ? sensitivity.redacted : text;
  const prompt = buildPrompt({ task, text: promptText });

  let source: InferenceSource;
  let raw: string;
  try {
    if (decision.mode === 'ON_DEVICE_ONLY' && deps.runner.prepareDevice) {
      await deps.runner.prepareDevice(deps.onDeviceProgress);
    }
    const result = await deps.runner.run(prompt, decision.mode);
    source = result.source;
    raw = result.text;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return finish({
      kind: decision.kind,
      mode: decision.mode,
      source: null,
      text: '',
      promptText,
      charsSentOffDevice: 0,
      rule: decision.rule,
      reason: decision.reason,
      error: message,
    });
  }

  const hydrated = decision.redact ? rehydrate(raw, sensitivity.mapping) : { text: raw, replaced: 0, unknownTokens: [] };
  const ranOnDevice = source === 'ON_DEVICE';
  const kind: ExecutionKind = ranOnDevice ? 'on-device' : decision.redact ? 'cloud-redacted' : 'cloud';

  return finish({
    kind,
    mode: decision.mode,
    source,
    text: hydrated.text,
    promptText,
    charsSentOffDevice: ranOnDevice ? 0 : promptText.length,
    rule: decision.rule,
    reason: decision.reason,
  });
}

/** Helper for the UI: the prompt used for the on-device classification pass. */
export const sensitivityPromptFor = buildSensitivityPrompt;

export { parseSensitivityAnswer };
