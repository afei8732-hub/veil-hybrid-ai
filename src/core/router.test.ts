import { describe, expect, it } from 'vitest';
import { decideRoute, parseThresholds } from './router';
import { DEFAULT_THRESHOLDS, type RouteInput } from './types';

const base: RouteInput = {
  sensitivity: 'none',
  device: 'unavailable',
  online: true,
  chars: 400,
  thresholds: DEFAULT_THRESHOLDS,
};

const route = (patch: Partial<RouteInput>) => decideRoute({ ...base, ...patch });

describe('decideRoute', () => {
  it('blocks when offline with no on-device model', () => {
    const decision = route({ online: false, device: 'unavailable' });
    expect(decision.kind).toBe('blocked');
    expect(decision.mode).toBe('ON_DEVICE_ONLY');
    expect(decision.redact).toBe(false);
    expect(decision.reason).toMatch(/Nothing was sent anywhere/);
  });

  it('blocks when offline while the model is still downloading', () => {
    expect(route({ online: false, device: 'downloadable' }).rule).toBe('offline-no-device');
  });

  it('runs fully on-device when offline and Nano is ready', () => {
    const decision = route({ online: false, device: 'ready', sensitivity: 'high' });
    expect(decision.kind).toBe('on-device');
    expect(decision.mode).toBe('ON_DEVICE_ONLY');
    expect(decision.redact).toBe(false);
    expect(decision.rule).toBe('offline-on-device');
  });

  it('keeps sensitive text on-device without redaction when Nano is ready', () => {
    const decision = route({ device: 'ready', sensitivity: 'high', chars: 9000 });
    expect(decision.mode).toBe('ON_DEVICE_ONLY');
    expect(decision.redact).toBe(false);
    expect(decision.rule).toBe('sensitive-on-device');
  });

  it('redacts before the cloud when sensitive text has no on-device model', () => {
    const decision = route({ device: 'unavailable', sensitivity: 'high' });
    expect(decision.mode).toBe('ONLY_IN_CLOUD');
    expect(decision.redact).toBe(true);
    expect(decision.kind).toBe('cloud-redacted');
  });

  it('redacts before the cloud when the model is still downloading', () => {
    const decision = route({ device: 'downloadable', sensitivity: 'high' });
    expect(decision.kind).toBe('cloud-redacted');
    expect(decision.reason).toMatch(/still downloading/);
  });

  it('prefers the device for short, non-sensitive text when Nano is ready', () => {
    const decision = route({ device: 'ready', chars: 300 });
    expect(decision.mode).toBe('PREFER_ON_DEVICE');
    expect(decision.kind).toBe('on-device');
  });

  it('sends long non-sensitive documents to the cloud even with Nano ready', () => {
    const decision = route({ device: 'ready', chars: DEFAULT_THRESHOLDS.onDeviceMaxChars + 1 });
    expect(decision.mode).toBe('ONLY_IN_CLOUD');
    expect(decision.redact).toBe(false);
    expect(decision.rule).toBe('large-or-nonsensitive-cloud');
  });

  it('uses the cloud for non-sensitive text when no device model exists', () => {
    const decision = route({ device: 'unavailable', chars: 100 });
    expect(decision.kind).toBe('cloud');
    expect(decision.mode).toBe('ONLY_IN_CLOUD');
  });

  it('honours a Remote Config threshold override', () => {
    const decision = route({
      device: 'ready',
      chars: 1500,
      thresholds: { ...DEFAULT_THRESHOLDS, onDeviceMaxChars: 2000 },
    });
    expect(decision.mode).toBe('PREFER_ON_DEVICE');
  });

  it('never returns an undefined mode for any combination of inputs', () => {
    const sensitivities = ['none', 'low', 'high'] as const;
    const devices = ['ready', 'downloadable', 'unavailable'] as const;
    const lengths = [0, 500, 50_000];
    for (const sensitivity of sensitivities) {
      for (const device of devices) {
        for (const online of [true, false]) {
          for (const chars of lengths) {
            const decision = decideRoute({ sensitivity, device, online, chars, thresholds: DEFAULT_THRESHOLDS });
            expect(decision.mode).toBeTruthy();
            expect(decision.reason.length).toBeGreaterThan(10);
            if (decision.kind === 'cloud-redacted') expect(decision.redact).toBe(true);
            if (decision.kind === 'blocked') expect(online && device === 'ready').toBe(false);
          }
        }
      }
    }
  });
});

describe('parseThresholds', () => {
  it('accepts sane Remote Config values', () => {
    const parsed = parseThresholds(
      { onDeviceMaxChars: '2400', cloudMaxChars: '9000', cloudModel: 'gemini-3.5-flash-lite' },
      DEFAULT_THRESHOLDS,
    );
    expect(parsed.onDeviceMaxChars).toBe(2400);
    expect(parsed.cloudMaxChars).toBe(9000);
    expect(parsed.cloudModel).toBe('gemini-3.5-flash-lite');
  });

  it('falls back when values are junk or out of range', () => {
    const parsed = parseThresholds(
      { onDeviceMaxChars: 'not-a-number', cloudMaxChars: 10, cloudModel: '../../etc/passwd' },
      DEFAULT_THRESHOLDS,
    );
    expect(parsed).toEqual(DEFAULT_THRESHOLDS);
  });

  it('treats empty Remote Config values as defaults', () => {
    const parsed = parseThresholds(
      { onDeviceMaxChars: '', cloudMaxChars: '', cloudModel: '' },
      DEFAULT_THRESHOLDS,
    );
    expect(parsed.onDeviceMaxChars).toBe(DEFAULT_THRESHOLDS.onDeviceMaxChars);
    expect(parsed.cloudModel).toBe(DEFAULT_THRESHOLDS.cloudModel);
  });
});
