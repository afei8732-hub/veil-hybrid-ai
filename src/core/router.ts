/**
 * router.ts — the decision table that makes Veil "hybrid" in a way that is
 * actually about privacy, not just about availability.
 *
 * Rules, in priority order:
 *  1. Offline and no on-device model  -> blocked (nothing to send, and we will
 *     not silently queue sensitive text for the cloud later).
 *  2. Offline and on-device ready     -> on-device only.
 *  3. Sensitive and on-device ready   -> on-device only. No redaction needed
 *     because nothing leaves the device.
 *  4. Sensitive and on-device missing -> cloud, but only after the
 *     deterministic redactor replaces every identifier with a placeholder.
 *  5. Not sensitive, on-device ready, short -> prefer on-device (free + private).
 *  6. Everything else                 -> cloud.
 *
 * The table is intentionally small and total: every combination of
 * (sensitivity x device state x connectivity x length) has exactly one answer,
 * which is what makes it testable.
 */
import type { RouteDecision, RouteInput } from './types';

export function decideRoute(input: RouteInput): RouteDecision {
  const { sensitivity, device, online, chars, thresholds } = input;
  const sensitive = sensitivity !== 'none';
  const deviceReady = device === 'ready';

  if (!online && !deviceReady) {
    return {
      mode: 'ON_DEVICE_ONLY',
      kind: 'blocked',
      redact: false,
      rule: 'offline-no-device',
      reason:
        device === 'downloadable'
          ? 'You are offline and Gemini Nano is still downloading. Nothing was sent anywhere — connect to Wi-Fi or finish the on-device download.'
          : 'You are offline and this Chrome profile has no on-device model. Nothing was sent anywhere.',
    };
  }

  if (!online && deviceReady) {
    return {
      mode: 'ON_DEVICE_ONLY',
      kind: 'on-device',
      redact: false,
      rule: 'offline-on-device',
      reason: 'Offline, so Gemini Nano on this device handles the whole request. Zero characters leave the machine.',
    };
  }

  if (sensitive && deviceReady) {
    return {
      mode: 'ON_DEVICE_ONLY',
      kind: 'on-device',
      redact: false,
      rule: 'sensitive-on-device',
      reason:
        'Sensitive content detected, and Gemini Nano is ready — the text never leaves this device, so no redaction is needed.',
    };
  }

  if (sensitive && !deviceReady) {
    return {
      mode: 'ONLY_IN_CLOUD',
      kind: 'cloud-redacted',
      redact: true,
      rule: 'sensitive-redacted-cloud',
      reason:
        device === 'downloadable'
          ? 'Sensitive content, but Gemini Nano is still downloading. Veil redacts every identifier before sending the prompt to the cloud, then puts the real values back locally.'
          : 'Sensitive content and no on-device model, so Veil redacts every identifier before sending the prompt to the cloud, then puts the real values back locally.',
    };
  }

  if (deviceReady && chars <= thresholds.onDeviceMaxChars) {
    return {
      mode: 'PREFER_ON_DEVICE',
      kind: 'on-device',
      redact: false,
      rule: 'small-nonsensitive-on-device',
      reason: `No sensitive data found and the document is short (${chars} chars), so Gemini Nano runs it locally and for free.`,
    };
  }

  return {
    mode: 'ONLY_IN_CLOUD',
    kind: 'cloud',
    redact: false,
    rule: 'large-or-nonsensitive-cloud',
    reason:
      chars > thresholds.cloudMaxChars
        ? `No sensitive data found, but the document is long (${chars} chars) — the cloud model is the better tool for this one.`
        : 'No sensitive data found and no on-device model ready, so the cloud model handles it.',
  };
}

/** Merge Remote Config values over defaults, rejecting nonsense. */
export function parseThresholds(
  raw: Record<string, string | number | boolean | undefined>,
  fallback: RouteInput['thresholds'],
): RouteInput['thresholds'] {
  const num = (key: string, min: number, max: number, def: number): number => {
    const value = raw[key];
    const parsed = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(parsed) || parsed < min || parsed > max) return def;
    return Math.round(parsed);
  };
  const model = typeof raw.cloudModel === 'string' && /^[a-z0-9.\-]{3,60}$/i.test(raw.cloudModel)
    ? raw.cloudModel
    : fallback.cloudModel;
  return {
    onDeviceMaxChars: num('onDeviceMaxChars', 100, 8000, fallback.onDeviceMaxChars),
    cloudMaxChars: num('cloudMaxChars', 500, 200000, fallback.cloudMaxChars),
    cloudModel: model,
  };
}
