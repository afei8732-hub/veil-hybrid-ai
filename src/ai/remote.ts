/**
 * remote.ts — optional Remote Config for the routing thresholds.
 *
 * Veil's routing table is tunable without shipping a new bundle:
 *   on_device_max_chars  (number, 100..8000)   — short docs prefer Nano
 *   cloud_max_chars      (number, 500..200000) — "this is a long document"
 *   cloud_model          (string)              — cloud fallback model id
 *
 * If Remote Config is not provisioned (fresh project) or the network is slow,
 * we keep the built-in defaults. The app never blocks on this call.
 */
import { fetchAndActivate, getRemoteConfig, getValue, type RemoteConfig } from 'firebase/remote-config';
import type { FirebaseApp } from 'firebase/app';
import { parseThresholds } from '../core/router';
import type { RoutingThresholds } from '../core/types';

export interface RemoteThresholdResult {
  thresholds: RoutingThresholds;
  source: 'remote' | 'default';
  note: string;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Remote Config timed out after ${ms}ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export async function loadRoutingThresholds(
  app: FirebaseApp | null,
  fallback: RoutingThresholds,
  timeoutMs = 4000,
): Promise<RemoteThresholdResult> {
  if (!app) {
    return { thresholds: fallback, source: 'default', note: 'Using built-in routing thresholds.' };
  }
  try {
    const rc: RemoteConfig = getRemoteConfig(app);
    rc.settings.minimumFetchIntervalMillis = 5 * 60 * 1000;
    await withTimeout(fetchAndActivate(rc), timeoutMs);
    const thresholds = parseThresholds(
      {
        onDeviceMaxChars: Number(getValue(rc, 'on_device_max_chars').asString()),
        cloudMaxChars: Number(getValue(rc, 'cloud_max_chars').asString()),
        cloudModel: getValue(rc, 'cloud_model').asString(),
      },
      fallback,
    );
    return {
      thresholds,
      source: 'remote',
      note: `Routing thresholds from Remote Config (on-device ≤ ${thresholds.onDeviceMaxChars} chars, model ${thresholds.cloudModel}).`,
    };
  } catch (err) {
    return {
      thresholds: fallback,
      source: 'default',
      note: `Remote Config unavailable (${err instanceof Error ? err.message : String(err)}); using built-in thresholds.`,
    };
  }
}
