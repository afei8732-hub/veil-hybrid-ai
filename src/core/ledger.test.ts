import { describe, expect, it } from 'vitest';
import {
  LEDGER_CAP,
  LEDGER_KEY,
  addEntry,
  createEntry,
  loadLedger,
  parseLedger,
  saveLedger,
  serializeLedger,
  summarize,
  type LedgerEntry,
} from './ledger';
import type { KeyValueStore } from './types';

function entry(overrides: Partial<Omit<LedgerEntry, 'id' | 'at'>> = {}): LedgerEntry {
  return createEntry({
    task: 'summarize',
    kind: 'on-device',
    mode: 'ON_DEVICE_ONLY',
    source: 'ON_DEVICE',
    sensitivity: 'high',
    latencyMs: 400,
    charsTotal: 1000,
    charsSentOffDevice: 0,
    redactions: 0,
    model: 'gemini-nano (on-device)',
    ok: true,
    ...overrides,
  });
}

function memoryStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
}

describe('ledger entries', () => {
  it('puts the newest entry first and caps the list', () => {
    let entries: LedgerEntry[] = [];
    for (let i = 0; i < LEDGER_CAP + 5; i++) entries = addEntry(entries, entry({ latencyMs: i }));
    expect(entries).toHaveLength(LEDGER_CAP);
    expect(entries[0]!.latencyMs).toBe(LEDGER_CAP + 4);
  });

  it('generates unique ids', () => {
    const a = entry();
    const b = entry();
    expect(a.id).not.toBe(b.id);
    expect(a.at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});

describe('summarize', () => {
  it('computes on-device share and characters kept local', () => {
    const entries = [
      entry({ kind: 'on-device', charsSentOffDevice: 0, charsTotal: 1000 }),
      entry({ kind: 'cloud', charsSentOffDevice: 800, charsTotal: 800 }),
      entry({ kind: 'cloud-redacted', charsSentOffDevice: 500, charsTotal: 900, redactions: 4 }),
      entry({ kind: 'blocked', charsSentOffDevice: 0, charsTotal: 400 }),
    ];
    const summary = summarize(entries);
    expect(summary.count).toBe(4);
    expect(summary.onDeviceCount).toBe(1);
    expect(summary.cloudCount).toBe(1);
    expect(summary.redactedCount).toBe(1);
    expect(summary.blockedCount).toBe(1);
    expect(summary.charsTotal).toBe(3100);
    expect(summary.charsSentOffDevice).toBe(1300);
    expect(summary.charsKeptLocal).toBe(1800);
    expect(summary.onDeviceShare).toBeCloseTo(1 / 3, 5);
  });

  it('handles an empty ledger', () => {
    const summary = summarize([]);
    expect(summary.count).toBe(0);
    expect(summary.onDeviceShare).toBe(0);
    expect(summary.avgLatencyMs).toBe(0);
  });
});

describe('persistence', () => {
  it('round-trips through a store', () => {
    const store = memoryStore();
    const entries = [entry(), entry({ kind: 'cloud' })];
    saveLedger(store, entries);
    expect(store.data.has(LEDGER_KEY)).toBe(true);
    expect(loadLedger(store)).toHaveLength(2);
  });

  it('drops malformed records instead of throwing', () => {
    const raw = JSON.stringify({
      version: 1,
      entries: [entry(), { nonsense: true }, null, { id: 'x', at: 'y', kind: 'on-device', charsSentOffDevice: -5 }],
    });
    expect(parseLedger(raw)).toHaveLength(1);
  });

  it('survives corrupt JSON and missing keys', () => {
    expect(parseLedger('{not json')).toEqual([]);
    expect(parseLedger(null)).toEqual([]);
    expect(loadLedger(memoryStore())).toEqual([]);
  });

  it('serialises with a version envelope', () => {
    expect(JSON.parse(serializeLedger([entry()]))).toMatchObject({ version: 1 });
  });

  it('swallows storage write failures (private mode)', () => {
    const store: KeyValueStore = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceeded');
      },
    };
    expect(() => saveLedger(store, [entry()])).not.toThrow();
  });
});
