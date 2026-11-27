import { describe, expect, it } from 'vitest';
import { CONFIG_KEYS, projectLabel, readConfig, type EnvLike } from './firebase-config';

const FULL: EnvLike = {
  VITE_FIREBASE_API_KEY: 'AIzaSyTESTKEY',
  VITE_FIREBASE_AUTH_DOMAIN: 'veil-test.firebaseapp.com',
  VITE_FIREBASE_PROJECT_ID: 'veil-test',
  VITE_FIREBASE_STORAGE_BUCKET: 'veil-test.firebasestorage.app',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '1234567890',
  VITE_FIREBASE_APP_ID: '1:1234567890:web:abcdef',
  VITE_APPCHECK_SITE_KEY: '6Lc-test-site-key',
};

describe('readConfig', () => {
  it('builds a config when every required key is present', () => {
    const result = readConfig(FULL);
    expect(result.missing).toEqual([]);
    expect(result.config).toEqual({
      apiKey: 'AIzaSyTESTKEY',
      authDomain: 'veil-test.firebaseapp.com',
      projectId: 'veil-test',
      storageBucket: 'veil-test.firebasestorage.app',
      messagingSenderId: '1234567890',
      appId: '1:1234567890:web:abcdef',
    });
    expect(result.appCheck).toEqual({ siteKey: '6Lc-test-site-key' });
  });

  it('reports exactly which keys are missing instead of half-configuring', () => {
    const result = readConfig({ ...FULL, VITE_FIREBASE_APP_ID: '', VITE_FIREBASE_PROJECT_ID: '   ' });
    expect(result.config).toBeNull();
    expect(result.missing).toEqual(['VITE_FIREBASE_PROJECT_ID', 'VITE_FIREBASE_APP_ID']);
  });

  it('treats a non-string value (define replacement bug) as missing', () => {
    const result = readConfig({ ...FULL, VITE_FIREBASE_API_KEY: undefined });
    expect(result.missing).toEqual(['VITE_FIREBASE_API_KEY']);
  });

  it('trims whitespace copied out of the console', () => {
    const result = readConfig({ ...FULL, VITE_FIREBASE_PROJECT_ID: '  veil-test \n' });
    expect(result.config?.projectId).toBe('veil-test');
  });

  it('keeps App Check optional so the app can boot before it is registered', () => {
    const result = readConfig({ ...FULL, VITE_APPCHECK_SITE_KEY: '' });
    expect(result.appCheck).toBeNull();
    expect(result.config).not.toBeNull();
  });

  it('passes the debug token through only when one is set', () => {
    expect(readConfig({ ...FULL, VITE_APPCHECK_DEBUG_TOKEN: '11111111-2222-3333-4444-555555555555' }).appCheck).toEqual({
      siteKey: '6Lc-test-site-key',
      debugToken: '11111111-2222-3333-4444-555555555555',
    });
    expect(readConfig(FULL).appCheck?.debugToken).toBeUndefined();
  });

  it('accepts an optional measurement id', () => {
    const result = readConfig({ ...FULL, VITE_FIREBASE_MEASUREMENT_ID: 'G-TEST123' });
    expect(result.config?.measurementId).toBe('G-TEST123');
  });

  it('never returns a debug token without a site key', () => {
    const result = readConfig({ ...FULL, VITE_APPCHECK_SITE_KEY: '', VITE_APPCHECK_DEBUG_TOKEN: 'abc' });
    expect(result.appCheck).toBeNull();
  });

  it('lists the required keys in the documented order', () => {
    expect(CONFIG_KEYS[0]).toBe('VITE_FIREBASE_API_KEY');
    expect(CONFIG_KEYS).toHaveLength(6);
  });
});

describe('projectLabel', () => {
  it('shows the project id, or a safe placeholder', () => {
    expect(projectLabel(readConfig(FULL).config)).toBe('veil-test');
    expect(projectLabel(null)).toBe('no project');
  });
});
