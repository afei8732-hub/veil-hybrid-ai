/**
 * pii.ts — the deterministic half of Veil's sensitivity gate.
 *
 * Everything here is pure, synchronous and offline: regex candidates are
 * validated with real checksums (Luhn for cards, ISO 13616 mod-97 for IBANs,
 * ISO 7064 mod 11-2 for Chinese resident IDs) so Veil does not scare users
 * with false positives. The on-device Gemini Nano pass (see src/ai/ai.ts)
 * adds person names on top of this; nothing in this file ever leaves the
 * device and no network call is made.
 */
import type {
  DetectionResult,
  PiiKind,
  PiiMatch,
  SensitivityLevel,
} from './types';

interface KindMeta {
  label: string;
  weight: number;
  strong: boolean;
}

const KIND_META: Record<PiiKind, KindMeta> = {
  email: { label: 'email address', weight: 35, strong: true },
  phone: { label: 'phone number', weight: 30, strong: true },
  card: { label: 'payment card (Luhn valid)', weight: 60, strong: true },
  iban: { label: 'IBAN account number', weight: 55, strong: true },
  'national-id': { label: 'national ID number', weight: 60, strong: true },
  secret: { label: 'API key or credential', weight: 70, strong: true },
  address: { label: 'postal address', weight: 25, strong: false },
  person: { label: 'person name', weight: 15, strong: false },
};

/** Placeholder token, e.g. `[[EMAIL_1]]`. Kept bracket-only so models echo it back. */
export function placeholderFor(kind: PiiKind, index: number): string {
  return `[[${kind.toUpperCase().replace(/-/g, '_')}_${index}]]`;
}

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;

/** Runs of digits, optionally grouped by spaces/dashes/dots/parentheses. */
const PHONE_CANDIDATE_RE = /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{1,4}\)[\s.-]?)?\d(?:[\d\s.\-()]{6,18})\d/g;

/** Card candidates: 13–19 digits, optionally grouped in 4s. */
const CARD_CANDIDATE_RE = /(?:\d[ -]?){12,19}\d/g;

/** IBANs are printed in groups of four, so allow single spaces between groups. */
const IBAN_CANDIDATE_RE = /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{2,6}){2,8}\b/g;

/** Chinese resident ID: 17 digits + check digit (0-9 or X). */
const CN_ID_CANDIDATE_RE = /(?<!\d)\d{17}[\dXx](?!\d)/g;

/** Chinese national mobile numbers, with or without the +86 country code. */
const CN_MOBILE_RE = /(?:\+?86[\s-]?)?1[3-9]\d{9}(?!\d)/g;

const SECRET_RE =
  /(?:api[_-]?key|apikey|secret|client[_-]?secret|password|passwd|access[_-]?token|refresh[_-]?token)\s*[:=]\s*["']?[A-Za-z0-9_\-/+=]{8,}["']?/gi;
const BEARER_RE = /\bbearer\s+[A-Za-z0-9._\-]{16,}/gi;
const CLOUD_KEY_RE = /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{10,}\b/g;
const AWS_KEY_RE = /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g;

/** English postal addresses: house number + street name + street suffix. */
const ADDRESS_EN_RE =
  /\b\d{1,6}\s+(?:[A-Z][A-Za-z.'-]+\s+){0,4}(?:Street|St|Avenue|Ave|Road|Rd|Lane|Ln|Boulevard|Blvd|Drive|Dr|Court|Ct|Way|Place|Pl|Terrace|Highway|Hwy)\b/g;

/** Chinese postal addresses: …路/街/大道/巷/弄 + number + 号. */
const ADDRESS_ZH_RE = /[\u4e00-\u9fa5]{2,12}(?:路|街|大道|大街|巷|弄)\d{1,5}号[^\s，,。;；、]{0,20}/g;
const ADDRESS_ZH_FLOOR_RE = /[\u4e00-\u9fa5]{1,8}(?:小区|花园|大厦|公寓|号楼)\d{0,5}(?:栋|号楼|单元|室)?[^\s，,。;；、]{0,12}/g;

/** Titles followed by a name: "Dr. Chen", "Ms. Ramirez". */
const TITLED_NAME_RE =
  /\b(?:Mr|Mrs|Ms|Mx|Dr|Prof)\.?\s+([A-Z][a-z]{1,20}(?:\s+[A-Z][a-z]{1,20})?)\b/g;

/** "my name is …", "I'm …", "signed, …" — low-confidence name hints. */
// Case-insensitive keywords with case-sensitive names: the previous /i flag let
// "from the beta" through as a person name.
const NAMED_RE =
  /\b(?:[Mm]y name is|[Tt]his is|[Ss]igned,?|[Ff]rom)\s+([A-Z][a-z]{1,20}(?:\s+[A-Z][a-z]{1,20})?)\b/g;

export function luhnValid(digits: string): boolean {
  const clean = digits.replace(/[^\d]/g, '');
  if (clean.length < 12 || clean.length > 19) return false;
  let sum = 0;
  let double = false;
  for (let i = clean.length - 1; i >= 0; i--) {
    let d = clean.charCodeAt(i) - 48;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

export function ibanValid(raw: string): boolean {
  const iban = raw.replace(/[\s-]/g, '').toUpperCase();
  if (iban.length < 15 || iban.length > 34) return false;
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(iban)) return false;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const ch of rearranged) {
    const value = /[0-9]/.test(ch) ? ch : String(ch.charCodeAt(0) - 55);
    for (const digit of value) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

/** ISO 7064 mod 11-2 check digit used by the PRC resident identity card. */
export function cnIdValid(raw: string): boolean {
  const id = raw.trim().toUpperCase();
  if (!/^\d{17}[\dX]$/.test(id)) return false;
  const year = Number(id.slice(6, 10));
  const month = Number(id.slice(10, 12));
  const day = Number(id.slice(12, 14));
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const weights = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
  const checks = ['1', '0', 'X', '9', '8', '7', '6', '5', '4', '3', '2'];
  let sum = 0;
  for (let i = 0; i < 17; i++) sum += Number(id[i]) * weights[i];
  return checks[sum % 11] === id[17];
}

/**
 * Card numbers must pass Luhn *and* start with an issuer prefix (3/4/5/6) and
 * use a real card length. Without the prefix/length check, ~10% of 13-digit
 * phone numbers pass Luhn by coincidence (+86 numbers do).
 */
export function cardLike(raw: string): boolean {
  const digits = raw.replace(/[^\d]/g, '');
  if (![13, 14, 15, 16, 17, 18, 19].includes(digits.length)) return false;
  if (!/^[2-6]/.test(digits)) return false;
  return luhnValid(digits);
}

/** Digits-only length of a candidate, used to reject years, prices, IDs-like noise. */
function digitCount(value: string): number {
  return (value.match(/\d/g) ?? []).length;
}

function isPhoneLike(value: string): boolean {
  const digits = digitCount(value);
  if (digits < 9 || digits > 15) return false;
  const trimmed = value.trim();
  // A bare 9-digit number with no separators and no country code is more likely
  // to be an account/reference number than a phone number.
  if (digits === 9 && !/[+\-().\s]/.test(trimmed)) return false;
  return true;
}

const PHONE_LABEL = KIND_META.phone.label;

function pushMatch(out: PiiMatch[], match: PiiMatch): void {
  // Skip anything already covered by a previous, higher-priority match
  // (e.g. a 16-digit card number also looks like a long phone number).
  const overlaps = out.some((m) => match.start < m.end && m.start < match.end);
  if (!overlaps) out.push(match);
}

function scan(re: RegExp, text: string, fn: (m: RegExpExecArray) => PiiMatch | null): PiiMatch[] {
  const out: PiiMatch[] = [];
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const found = fn(m);
    if (found) out.push(found);
    if (m.index === re.lastIndex) re.lastIndex++;
  }
  return out;
}

/** Find every PII match, sorted by position. Strong identifiers win overlaps. */
export function detectPii(text: string): PiiMatch[] {
  const raw: PiiMatch[] = [];
  if (!text) return raw;

  // Order matters: strongest / most specific first.
  for (const m of scan(IBAN_CANDIDATE_RE, text, (hit) =>
    ibanValid(hit[0])
      ? { kind: 'iban' as const, value: hit[0], start: hit.index, end: hit.index + hit[0].length, confidence: 0.95 }
      : null,
  )) {
    pushMatch(raw, m);
  }

  for (const m of scan(CARD_CANDIDATE_RE, text, (hit) =>
    cardLike(hit[0])
      ? { kind: 'card' as const, value: hit[0], start: hit.index, end: hit.index + hit[0].length, confidence: 0.95 }
      : null,
  )) {
    pushMatch(raw, m);
  }

  for (const m of scan(CN_ID_CANDIDATE_RE, text, (hit) =>
    cnIdValid(hit[0])
      ? {
          kind: 'national-id' as const,
          value: hit[0],
          start: hit.index,
          end: hit.index + hit[0].length,
          confidence: 0.95,
        }
      : null,
  )) {
    pushMatch(raw, m);
  }

  for (const m of scan(SECRET_RE, text, (hit) => ({
    kind: 'secret' as const,
    value: hit[0],
    start: hit.index,
    end: hit.index + hit[0].length,
    confidence: 0.9,
  }))) {
    pushMatch(raw, m);
  }
  for (const m of scan(BEARER_RE, text, (hit) => ({
    kind: 'secret' as const,
    value: hit[0],
    start: hit.index,
    end: hit.index + hit[0].length,
    confidence: 0.9,
  }))) {
    pushMatch(raw, m);
  }
  for (const m of scan(CLOUD_KEY_RE, text, (hit) => ({
    kind: 'secret' as const,
    value: hit[0],
    start: hit.index,
    end: hit.index + hit[0].length,
    confidence: 0.9,
  }))) {
    pushMatch(raw, m);
  }
  for (const m of scan(AWS_KEY_RE, text, (hit) => ({
    kind: 'secret' as const,
    value: hit[0],
    start: hit.index,
    end: hit.index + hit[0].length,
    confidence: 0.9,
  }))) {
    pushMatch(raw, m);
  }

  for (const m of scan(EMAIL_RE, text, (hit) => ({
    kind: 'email' as const,
    value: hit[0],
    start: hit.index,
    end: hit.index + hit[0].length,
    confidence: 0.98,
  }))) {
    pushMatch(raw, m);
  }

  for (const m of scan(CN_MOBILE_RE, text, (hit) => ({
    kind: 'phone' as const,
    value: hit[0],
    start: hit.index,
    end: hit.index + hit[0].length,
    confidence: 0.9,
  }))) {
    pushMatch(raw, m);
  }

  for (const m of scan(PHONE_CANDIDATE_RE, text, (hit) =>
    isPhoneLike(hit[0])
      ? {
          kind: 'phone' as const,
          value: hit[0].trim(),
          start: hit.index + (hit[0].length - hit[0].trimStart().length),
          end: hit.index + hit[0].trimEnd().length,
          confidence: 0.7,
        }
      : null,
  )) {
    pushMatch(raw, m);
  }

  for (const m of scan(ADDRESS_ZH_RE, text, (hit) => ({
    kind: 'address' as const,
    value: hit[0].trim(),
    start: hit.index,
    end: hit.index + hit[0].length,
    confidence: 0.8,
  }))) {
    pushMatch(raw, m);
  }
  for (const m of scan(ADDRESS_ZH_FLOOR_RE, text, (hit) => ({
    kind: 'address' as const,
    value: hit[0].trim(),
    start: hit.index,
    end: hit.index + hit[0].length,
    confidence: 0.6,
  }))) {
    pushMatch(raw, m);
  }
  for (const m of scan(ADDRESS_EN_RE, text, (hit) => ({
    kind: 'address' as const,
    value: hit[0].trim(),
    start: hit.index,
    end: hit.index + hit[0].length,
    confidence: 0.7,
  }))) {
    pushMatch(raw, m);
  }

  for (const m of scan(TITLED_NAME_RE, text, (hit) => {
    const name = hit[1];
    const nameStart = hit.index + hit[0].indexOf(name);
    return {
      kind: 'person' as const,
      value: name,
      start: nameStart,
      end: nameStart + name.length,
      confidence: 0.85,
    };
  })) {
    pushMatch(raw, m);
  }
  for (const m of scan(NAMED_RE, text, (hit) => {
    const name = hit[1];
    const nameStart = hit.index + hit[0].toLowerCase().indexOf(name.toLowerCase());
    return {
      kind: 'person' as const,
      value: name,
      start: nameStart,
      end: nameStart + name.length,
      confidence: 0.6,
    };
  })) {
    pushMatch(raw, m);
  }

  return raw.sort((a, b) => a.start - b.start || b.end - a.end);
}

/** Cheap "did anything change" fingerprint, used to skip redundant Nano passes. */
export function fingerprint(text: string): string {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36) + ':' + text.length.toString(36);
}

export interface BuildDetectionOptions {
  /** Names returned by the on-device Nano classifier (already de-duplicated). */
  extraNames?: string[];
}

/**
 * Combine deterministic matches (plus optional on-device names) into a score,
 * a sensitivity level, a redacted string and the placeholder mapping.
 */
export function buildDetection(text: string, options: BuildDetectionOptions = {}): DetectionResult {
  const matches = detectPii(text);

  for (const name of options.extraNames ?? []) {
    const trimmed = name.trim();
    if (trimmed.length < 2) continue;
    let from = 0;
    while (from <= text.length) {
      const idx = text.indexOf(trimmed, from);
      if (idx === -1) break;
      const candidate: PiiMatch = {
        kind: 'person',
        value: trimmed,
        start: idx,
        end: idx + trimmed.length,
        confidence: 0.75,
      };
      if (!matches.some((m) => candidate.start < m.end && m.start < candidate.end)) {
        matches.push(candidate);
      }
      from = idx + trimmed.length;
    }
  }

  matches.sort((a, b) => a.start - b.start || b.end - a.end);

  let score = 0;
  let strong = 0;
  const reasons: string[] = [];
  const seen = new Set<string>();
  for (const m of matches) {
    score += KIND_META[m.kind].weight * m.confidence;
    if (KIND_META[m.kind].strong) strong++;
    const label = KIND_META[m.kind].label;
    if (!seen.has(label)) {
      seen.add(label);
      reasons.push(label);
    }
  }
  score = Math.min(100, Math.round(score));

  let level: SensitivityLevel = 'none';
  if (strong > 0 || matches.length >= 2) level = 'high';
  else if (matches.length === 1) level = 'low';
  if (score >= 30 && level === 'low' && matches.some((m) => KIND_META[m.kind].strong)) level = 'high';

  const { redacted, mapping } = redactWithMapping(text, matches);

  return { matches, level, score, reasons, redacted, mapping };
}

function redactWithMapping(
  text: string,
  matches: PiiMatch[],
): { redacted: string; mapping: Record<string, string> } {
  const mapping: Record<string, string> = {};
  if (matches.length === 0) return { redacted: text, mapping };

  const counters = new Map<PiiKind, number>();
  let out = '';
  let cursor = 0;
  for (const m of matches) {
    if (m.start < cursor) continue;
    const next = (counters.get(m.kind) ?? 0) + 1;
    counters.set(m.kind, next);
    const token = placeholderFor(m.kind, next);
    mapping[token] = text.slice(m.start, m.end);
    out += text.slice(cursor, m.start) + token;
    cursor = m.end;
  }
  out += text.slice(cursor);
  return { redacted: out, mapping };
}

/** Convenience wrapper used by tests and by the "preview redaction" button. */
export function redact(text: string, extraNames: string[] = []): DetectionResult {
  return buildDetection(text, { extraNames });
}

function tokenPattern(token: string): string {
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const inner = escaped.replace(/^\\\[\\\[/, '').replace(/\\\]\\\]$/, '');
  // Accept [[EMAIL_1]], [email_1], [[ EMAIL_1 ]] — models normalise brackets.
  return `\\[{1,2}\\s*${inner}\\s*\\]{1,2}`;
}

/**
 * Put the real values back into a model response. Only tokens that exist in
 * the mapping are rehydrated, so a model that invents `[[PHONE_9]]` cannot
 * inject anything.
 */
export function rehydrate(
  text: string,
  mapping: Record<string, string>,
): { text: string; replaced: number; unknownTokens: string[] } {
  let replaced = 0;
  const unknownTokens: string[] = [];
  let out = text;
  const tokens = Object.keys(mapping).sort((a, b) => b.length - a.length);
  for (const token of tokens) {
    const re = new RegExp(tokenPattern(token), 'gi');
    out = out.replace(re, () => {
      replaced++;
      return mapping[token];
    });
  }
  if (tokens.length > 0) {
    const leftovers = out.match(/\[{1,2}\s*[A-Z]{3,}[_ -]?\d+\s*\]{1,2}/g);
    if (leftovers) unknownTokens.push(...new Set(leftovers));
  }
  return { text: out, replaced, unknownTokens };
}

/** True when a response still contains one of our placeholder tokens. */
export function hasPlaceholders(text: string, mapping: Record<string, string>): boolean {
  return Object.keys(mapping).some((token) => new RegExp(tokenPattern(token), 'i').test(text));
}

export const KIND_LABELS: Record<PiiKind, string> = Object.fromEntries(
  Object.entries(KIND_META).map(([kind, meta]) => [kind, meta.label]),
) as Record<PiiKind, string>;

export { PHONE_LABEL };
