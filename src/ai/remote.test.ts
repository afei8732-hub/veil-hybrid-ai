import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FirebaseApp } from 'firebase/app';
import { DEFAULT_THRESHOLDS } from '../core/types';

const remoteValues: Record<string, string> = {};
const fetchAndActivate = vi.fn();

vi.mock('firebase/remote-config', () => ({
  getRemoteConfig: () => ({ settings: {} }),
  fetchAndActivate: (...args: unknown[]) => fetchAndActivate(...args),
  getValue: (_rc: unknown, key: string) => ({ asString: () => remoteValues[key] ?? '' }),
}));

const { loadRoutingThresholds } = await import('./remote');
const app = {} as FirebaseApp;

beforeEach(() => {
  for (const key of Object.keys(remoteValues)) delete remoteValues[key];
  fetchAndActivate.mockReset();
});

describe('loadRoutingThresholds', () => {
  it('uses the built-in thresholds when Firebase is not configured', async () => {
    const result = await loadRoutingThresholds(null, DEFAULT_THRESHOLDS);
    expect(result.source).toBe('default');
    expect(result.thresholds).toEqual(DEFAULT_THRESHOLDS);
    expect(fetchAndActivate).not.toHaveBeenCalled();
  });

  it('reads valid remote values', async () => {
    remoteValues.on_device_max_chars = '900';
    remoteValues.cloud_max_chars = '12000';
    remoteValues.cloud_model = 'gemini-3.5-flash-lite';
    fetchAndActivate.mockResolvedValue(true);
    const result = await loadRoutingThresholds(app, DEFAULT_THRESHOLDS);
    expect(result.source).toBe('remote');
    expect(result.thresholds).toEqual({ onDeviceMaxChars: 900, cloudMaxChars: 12000, cloudModel: 'gemini-3.5-flash-lite' });
    expect(result.note).toContain('Remote Config');
  });

  it('falls back per-field when a remote value is junk', async () => {
    remoteValues.on_device_max_chars = 'not-a-number';
    remoteValues.cloud_max_chars = '-5';
    remoteValues.cloud_model = '';
    fetchAndActivate.mockResolvedValue(true);
    const result = await loadRoutingThresholds(app, DEFAULT_THRESHOLDS);
    expect(result.thresholds).toEqual(DEFAULT_THRESHOLDS);
  });

  it('does not block the app when the fetch rejects', async () => {
    fetchAndActivate.mockRejectedValue(new Error('permission-denied'));
    const result = await loadRoutingThresholds(app, DEFAULT_THRESHOLDS, 50);
    expect(result.source).toBe('default');
    expect(result.note).toContain('permission-denied');
  });

  it('gives up after the timeout instead of hanging the boot sequence', async () => {
    fetchAndActivate.mockImplementation(() => new Promise(() => {}));
    const started = Date.now();
    const result = await loadRoutingThresholds(app, DEFAULT_THRESHOLDS, 30);
    expect(result.source).toBe('default');
    expect(result.note).toMatch(/timed out/i);
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});
