/**
 * classify.ts — the on-device half of the sensitivity gate.
 *
 * The classifier is a normal Gemini Nano call made through Firebase AI Logic in
 * `ONLY_ON_DEVICE` mode, so the *text being classified* never leaves the
 * browser either. If the model is not ready the call rejects, the engine ignores
 * it, and the deterministic detector alone decides the route.
 */
import { buildSensitivityPrompt, parseSensitivityAnswer } from '../core/tasks';
import type { Runner } from '../core/types';
import type { ClassifierResult } from '../core/engine';

export function createDeviceClassifier(runner: Runner) {
  return async (text: string): Promise<ClassifierResult | null> => {
    const { text: raw, source } = await runner.run(buildSensitivityPrompt(text), 'ON_DEVICE_ONLY');
    if (source !== 'ON_DEVICE') {
      throw new Error('classifier request fell back to the cloud, so it was ignored');
    }
    const parsed = parseSensitivityAnswer(raw);
    if (!parsed) throw new Error('classifier did not return JSON');
    return { sensitive: parsed.sensitive, categories: parsed.categories, personNames: parsed.personNames };
  };
}
