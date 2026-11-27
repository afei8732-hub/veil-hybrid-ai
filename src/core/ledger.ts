/**
 * ledger.ts — Veil's "where did this run" proof.
 *
 * Every request produces one entry: the badge, the latency, and — the number
 * that actually matters — how many characters were sent off the device.
 * The ledger is stored locally only (localStorage); there is no server and no
 * analytics. It is the visible evidence that hybrid inference is doing work
 * rather than being a checkbox.
 */
import type { ExecutionKind, InferenceSource, KeyValueStore, RunMode, SensitivityLevel, TaskId } from './types';

export const LEDGER_KEY = 'veil.ledger.v1';
export const LEDGER_CAP = 100;

export interface LedgerEntry {
  id: string;
  /** ISO timestamp. */
  at: string;
  task: TaskId;
  kind: ExecutionKind;
  mode: RunMode | null;
  /** What the SDK reported (`response.inferenceSource`). */
  source: InferenceSource | null;
  sensitivity: SensitivityLevel;
  latencyMs: number;
  charsTotal: number;
  charsSentOffDevice: number;
  /** Number of placeholder tokens that were redacted before sending. */
  redactions: number;
  model: string;
  ok: boolean;
}

export interface LedgerSummary {
  count: number;
  onDeviceCount: number;
  cloudCount: number;
  redactedCount: number;
  blockedCount: number;
  charsTotal: number;
  charsSentOffDevice: number;
  charsKeptLocal: number;
  onDeviceShare: number;
  avgLatencyMs: number;
}

export function createEntry(partial: Omit<LedgerEntry, 'id' | 'at'> & { id?: string; at?: string }): LedgerEntry {
  return {
    ...partial,
    id: partial.id ?? `r_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    at: partial.at ?? new Date().toISOString(),
  };
}

/** Newest first, capped. */
export function addEntry(entries: LedgerEntry[], entry: LedgerEntry, cap = LEDGER_CAP): LedgerEntry[] {
  return [entry, ...entries].slice(0, cap);
}

const KINDS: ExecutionKind[] = ['on-device', 'cloud', 'cloud-redacted', 'blocked'];

function isEntry(value: unknown): value is LedgerEntry {
  if (typeof value !== 'object' || value === null) return false;
  const e = value as Record<string, unknown>;
  return (
    typeof e.id === 'string' &&
    typeof e.at === 'string' &&
    typeof e.kind === 'string' &&
    (KINDS as string[]).includes(e.kind) &&
    typeof e.charsSentOffDevice === 'number' &&
    Number.isFinite(e.charsSentOffDevice) &&
    e.charsSentOffDevice >= 0
  );
}

/** Serialise for localStorage, dropping anything malformed. */
export function serializeLedger(entries: LedgerEntry[]): string {
  return JSON.stringify({ version: 1, entries: entries.slice(0, LEDGER_CAP) });
}

export function parseLedger(raw: string | null): LedgerEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    const list =
      typeof parsed === 'object' && parsed !== null && Array.isArray((parsed as { entries?: unknown }).entries)
        ? ((parsed as { entries: unknown[] }).entries as unknown[])
        : Array.isArray(parsed)
          ? (parsed as unknown[])
          : [];
    return list.filter(isEntry).slice(0, LEDGER_CAP);
  } catch {
    return [];
  }
}

export function loadLedger(store: KeyValueStore): LedgerEntry[] {
  try {
    return parseLedger(store.getItem(LEDGER_KEY));
  } catch {
    return [];
  }
}

export function saveLedger(store: KeyValueStore, entries: LedgerEntry[]): void {
  try {
    store.setItem(LEDGER_KEY, serializeLedger(entries));
  } catch {
    // Private mode / quota: the ledger is a convenience, never a hard dependency.
  }
}

export function summarize(entries: LedgerEntry[]): LedgerSummary {
  const count = entries.length;
  let onDeviceCount = 0;
  let cloudCount = 0;
  let redactedCount = 0;
  let blockedCount = 0;
  let charsTotal = 0;
  let charsSentOffDevice = 0;
  let latencySum = 0;
  for (const e of entries) {
    if (e.kind === 'on-device') onDeviceCount++;
    if (e.kind === 'cloud') cloudCount++;
    if (e.kind === 'cloud-redacted') redactedCount++;
    if (e.kind === 'blocked') blockedCount++;
    charsTotal += e.charsTotal;
    charsSentOffDevice += e.charsSentOffDevice;
    latencySum += e.latencyMs;
  }
  const billable = count - blockedCount;
  return {
    count,
    onDeviceCount,
    cloudCount,
    redactedCount,
    blockedCount,
    charsTotal,
    charsSentOffDevice,
    charsKeptLocal: Math.max(0, charsTotal - charsSentOffDevice),
    onDeviceShare: billable > 0 ? onDeviceCount / billable : 0,
    avgLatencyMs: billable > 0 ? Math.round(latencySum / billable) : 0,
  };
}

export const BADGE_COPY: Record<ExecutionKind, { label: string; description: string }> = {
  'on-device': {
    label: 'On-device',
    description: 'Gemini Nano ran this inside Chrome. Nothing was uploaded.',
  },
  cloud: {
    label: 'Cloud',
    description: 'Only non-sensitive text was sent to the Gemini cloud model.',
  },
  'cloud-redacted': {
    label: 'Cloud · redacted',
    description: 'Identifiers were replaced with placeholders before the prompt left the device.',
  },
  blocked: {
    label: 'Stopped',
    description: 'Nothing was sent: offline with no on-device model available.',
  },
};
