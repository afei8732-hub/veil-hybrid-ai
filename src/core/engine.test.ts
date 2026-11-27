import { describe, expect, it, vi } from 'vitest';
import { executeRequest, type ClassifierResult } from './engine';
import { DEFAULT_THRESHOLDS, type InferenceSource, type RunMode, type Runner } from './types';

interface Call {
  prompt: string;
  mode: RunMode;
}

function fakeRunner(source: InferenceSource, answer = 'OK', options: { fail?: boolean } = {}) {
  const calls: Call[] = [];
  const prepare = vi.fn(async () => {});
  const runner: Runner = {
    async run(prompt, mode) {
      calls.push({ prompt, mode });
      if (options.fail) throw new Error('permission-denied: App Check token missing');
      return { text: answer, source };
    },
    prepareDevice: prepare,
  };
  return { runner, calls, prepare };
}

const SENSITIVE = 'Patient Mr. Wei Zhang (wei.zhang@example.com) called about the card 4242 4242 4242 4242.';
const SAFE = 'Activation dropped from 41% to 37% after the pricing page change.';

const deps = (over: Partial<Parameters<typeof executeRequest>[2]> = {}) => ({
  runner: fakeRunner('ON_DEVICE').runner,
  device: 'ready' as const,
  online: true,
  thresholds: DEFAULT_THRESHOLDS,
  modelName: DEFAULT_THRESHOLDS.cloudModel,
  ...over,
});

describe('executeRequest — on-device path', () => {
  it('runs sensitive text on-device with zero characters leaving the machine', async () => {
    const { runner, calls } = fakeRunner('ON_DEVICE', 'Summary of the call.');
    const { outcome, entry } = await executeRequest(SENSITIVE, 'summarize', deps({ runner }));

    expect(calls[0]!.mode).toBe('ON_DEVICE_ONLY');
    expect(calls[0]!.prompt).toContain('wei.zhang@example.com'); // nothing redacted: it never leaves
    expect(outcome.kind).toBe('on-device');
    expect(outcome.source).toBe('ON_DEVICE');
    expect(outcome.charsSentOffDevice).toBe(0);
    expect(entry.charsSentOffDevice).toBe(0);
    expect(entry.sensitivity).toBe('high');
    expect(entry.ok).toBe(true);
  });

  it('prepares the on-device model before an ONLY_ON_DEVICE request', async () => {
    const { runner, prepare } = fakeRunner('ON_DEVICE');
    const progress = vi.fn();
    await executeRequest(SENSITIVE, 'actions', deps({ runner, onDeviceProgress: progress }));
    expect(prepare).toHaveBeenCalledTimes(1);
  });

  it('records honest badges when a PREFER_ON_DEVICE request actually lands in the cloud', async () => {
    const { runner, calls } = fakeRunner('IN_CLOUD', 'Cloud answer');
    const { outcome } = await executeRequest(SAFE, 'summarize', deps({ runner }));
    expect(calls[0]!.mode).toBe('PREFER_ON_DEVICE');
    expect(outcome.kind).toBe('cloud'); // not "on-device"
    expect(outcome.charsSentOffDevice).toBeGreaterThan(0);
  });
});

describe('executeRequest — redacted cloud path', () => {
  it('sends only placeholders to the cloud and restores real values locally', async () => {
    const { runner, calls } = fakeRunner('IN_CLOUD', 'Call [[EMAIL_1]] about [[CARD_1]] before Friday.');
    const { outcome, entry } = await executeRequest(SENSITIVE, 'actions', deps({ runner, device: 'unavailable' }));

    const prompt = calls[0]!.prompt;
    expect(calls[0]!.mode).toBe('ONLY_IN_CLOUD');
    expect(prompt).not.toContain('wei.zhang@example.com');
    expect(prompt).not.toContain('4242 4242 4242 4242');
    expect(prompt).toContain('[[EMAIL_1]]');

    expect(outcome.kind).toBe('cloud-redacted');
    expect(outcome.text).toContain('wei.zhang@example.com');
    expect(outcome.text).toContain('4242 4242 4242 4242');
    expect(outcome.charsSentOffDevice).toBe(outcome.promptText.length);
    expect(outcome.charsSentOffDevice).toBeLessThan(outcome.charsTotal);
    expect(entry.redactions).toBeGreaterThanOrEqual(2);
    expect(entry.charsSentOffDevice).toBeLessThan(entry.charsTotal);
  });

  it('routes to the device when the on-device classifier flags text with no identifiers', async () => {
    const classify = async (): Promise<ClassifierResult> => ({
      sensitive: true,
      categories: ['health'],
      personNames: [],
    });
    const { runner, calls } = fakeRunner('ON_DEVICE', 'Local answer');
    const { outcome } = await executeRequest(
      'My blood test results came back and I feel awful about them.',
      'summarize',
      deps({ runner, classify }),
    );
    expect(calls[0]!.mode).toBe('ON_DEVICE_ONLY');
    expect(outcome.kind).toBe('on-device');
    expect(outcome.detection.level).toBe('high');
    expect(outcome.charsSentOffDevice).toBe(0);
  });

  it('surfaces the names Nano found so the gate can show them', async () => {
    const classify = async (): Promise<ClassifierResult> => ({
      sensitive: true,
      categories: ['client-confidential'],
      personNames: ['Daniel Okafor'],
    });
    const { runner } = fakeRunner('ON_DEVICE', 'Local answer');
    const { outcome } = await executeRequest(
      'Daniel Okafor will call about the Meridian account.',
      'polite',
      deps({ runner, classify }),
    );
    expect(outcome.onDeviceNames).toEqual(['Daniel Okafor']);
    // The name is part of the redaction map, which is what the preview uses.
    expect(Object.values(outcome.detection.mapping)).toContain('Daniel Okafor');
  });
});

describe('executeRequest — offline and failures', () => {
  it('never calls the model when offline without an on-device model', async () => {
    const { runner, calls } = fakeRunner('ON_DEVICE');
    const { outcome } = await executeRequest(SENSITIVE, 'summarize', deps({ runner, online: false, device: 'unavailable' }));
    expect(calls).toHaveLength(0);
    expect(outcome.kind).toBe('blocked');
    expect(outcome.charsSentOffDevice).toBe(0);
  });

  it('works offline when the on-device model is ready', async () => {
    const { runner, calls } = fakeRunner('ON_DEVICE', 'Local answer');
    const { outcome } = await executeRequest(SENSITIVE, 'summarize', deps({ runner, online: false }));
    expect(calls[0]!.mode).toBe('ON_DEVICE_ONLY');
    expect(outcome.kind).toBe('on-device');
  });

  it('surfaces Firebase errors on the outcome instead of throwing', async () => {
    const { runner } = fakeRunner('IN_CLOUD', 'ignored', { fail: true });
    const { outcome, entry } = await executeRequest(SAFE, 'summarize', deps({ runner, device: 'unavailable' }));
    expect(outcome.error).toMatch(/permission-denied/);
    expect(outcome.text).toBe('');
    expect(outcome.charsSentOffDevice).toBe(0);
    expect(entry.ok).toBe(false);
  });

  it('ignores a classifier that throws and still routes deterministically', async () => {
    const classify = async (): Promise<ClassifierResult> => {
      throw new Error('device model not ready');
    };
    const { runner } = fakeRunner('ON_DEVICE', 'Answer');
    const { outcome } = await executeRequest(SENSITIVE, 'summarize', deps({ runner, classify }));
    expect(outcome.kind).toBe('on-device');
    expect(outcome.error).toBeUndefined();
  });

  it('measures latency with the injected clock', async () => {
    let clock = 1000;
    const { runner } = fakeRunner('ON_DEVICE');
    const { outcome } = await executeRequest(SAFE, 'summarize', {
      ...deps({ runner }),
      now: () => (clock += 250),
    });
    expect(outcome.latencyMs).toBe(250);
  });
});
