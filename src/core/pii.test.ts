import { describe, expect, it } from 'vitest';
import {
  buildDetection,
  cnIdValid,
  detectPii,
  fingerprint,
  hasPlaceholders,
  ibanValid,
  luhnValid,
  placeholderFor,
  redact,
  rehydrate,
} from './pii';

const CLINIC = `Follow-up after Tuesday's appointment

Mr. Wei Zhang came in on Tuesday. Reach him on +86 138 1234 5678 or wei.zhang@example.com.
He lives at 12 Harbour Road and the card on file is 4242 4242 4242 4242.`;

describe('checksums', () => {
  it('validates Luhn card numbers', () => {
    expect(luhnValid('4242 4242 4242 4242')).toBe(true);
    expect(luhnValid('5555555555554444')).toBe(true);
    expect(luhnValid('4242 4242 4242 4241')).toBe(false);
    expect(luhnValid('12345678901')).toBe(false);
  });

  it('validates IBAN mod-97 with and without spaces', () => {
    expect(ibanValid('DE89370400440532013000')).toBe(true);
    expect(ibanValid('DE89 3704 0044 0532 0130 00')).toBe(true);
    expect(ibanValid('DE89 3704 0044 0532 0130 01')).toBe(false);
    expect(ibanValid('not-an-iban')).toBe(false);
  });

  it('validates the Chinese resident ID check digit', () => {
    expect(cnIdValid('11010519491231002X')).toBe(true);
    expect(cnIdValid('110105194912310021')).toBe(false);
    expect(cnIdValid('11010519491331002X')).toBe(false); // month 13
  });
});

describe('detectPii', () => {
  it('finds email addresses and CN mobile numbers', () => {
    const kinds = detectPii('mail me at wei.zhang@example.com or +86 138 1234 5678').map((m) => m.kind);
    expect(kinds).toContain('email');
    expect(kinds).toContain('phone');
  });

  it('finds international phone numbers written with spaces', () => {
    const matches = detectPii('Call +44 20 7946 0958 before Friday.');
    expect(matches.some((m) => m.kind === 'phone' && m.value === '+44 20 7946 0958')).toBe(true);
  });

  it('ignores bare 9-digit reference numbers', () => {
    expect(detectPii('ticket 123456789 was closed')).toEqual([]);
  });

  it('does not double-report a card as a phone number', () => {
    const matches = detectPii('card 4242 4242 4242 4242 on file');
    expect(matches.filter((m) => m.kind === 'card')).toHaveLength(1);
    expect(matches.filter((m) => m.kind === 'phone')).toHaveLength(0);
  });

  it('finds IBANs printed in groups of four', () => {
    const matches = detectPii('Wire to DE89 3704 0044 0532 0130 00 today.');
    expect(matches.find((m) => m.kind === 'iban')?.value).toBe('DE89 3704 0044 0532 0130 00');
  });

  it('finds credentials', () => {
    expect(detectPii('api_key = "abcdef1234567890"').some((m) => m.kind === 'secret')).toBe(true);
    expect(detectPii('Authorization: Bearer abcdefghijklmnopqrstuvwx').some((m) => m.kind === 'secret')).toBe(true);
  });

  it('finds English and Chinese postal addresses', () => {
    const en = detectPii('Ship it to 12 Harbour Road please');
    expect(en.some((m) => m.kind === 'address')).toBe(true);
    const zh = detectPii('请寄到北京市朝阳区建国路88号SOHO现代城');
    expect(zh.some((m) => m.kind === 'address')).toBe(true);
  });

  it('finds titled person names', () => {
    const matches = detectPii('Mr. Wei Zhang called about the invoice.');
    expect(matches.some((m) => m.kind === 'person' && m.value === 'Wei Zhang')).toBe(true);
  });

  it('returns nothing for clean operational text', () => {
    expect(detectPii('Activation dropped from 41% to 37% after the pricing page change.')).toEqual([]);
  });
});

describe('buildDetection', () => {
  it('rates any strong identifier as high sensitivity', () => {
    const result = buildDetection('write to ada@example.com');
    expect(result.level).toBe('high');
    expect(result.score).toBeGreaterThanOrEqual(30);
    expect(result.reasons).toContain('email address');
  });

  it('rates a lone weak signal as low sensitivity', () => {
    const result = buildDetection('deliver to 12 Harbour Road');
    expect(result.level).toBe('low');
  });

  it('reports no sensitivity for clean text and leaves it unchanged', () => {
    const result = buildDetection('Weekly product sync notes, nothing confidential.');
    expect(result.level).toBe('none');
    expect(result.matches).toHaveLength(0);
    expect(result.redacted).toBe('Weekly product sync notes, nothing confidential.');
  });

  it('redacts the clinic sample and keeps the mapping consistent', () => {
    const result = buildDetection(CLINIC);
    expect(result.level).toBe('high');
    expect(result.redacted).not.toContain('wei.zhang@example.com');
    expect(result.redacted).not.toContain('4242 4242 4242 4242');
    expect(result.redacted).toContain('[[EMAIL_1]]');
    expect(result.mapping['[[EMAIL_1]]']).toBe('wei.zhang@example.com');
    expect(hasPlaceholders(result.redacted, result.mapping)).toBe(true);
  });

  it('adds on-device names to the redaction set', () => {
    const result = buildDetection('Daniel Okafor will call back.', { extraNames: ['Daniel Okafor'] });
    expect(result.redacted).toBe('[[PERSON_1]] will call back.');
    expect(result.level).toBe('low');
  });
});

describe('rehydrate', () => {
  it('restores original values and counts replacements', () => {
    const detection = redact('email ada@example.com and +86 138 1234 5678');
    const restored = rehydrate(`Contact ${Object.keys(detection.mapping)[0]} now`, detection.mapping);
    expect(restored.text).toContain('ada@example.com');
    expect(restored.replaced).toBe(1);
  });

  it('tolerates lowercased and single-bracket variants from the model', () => {
    const detection = redact('email ada@example.com');
    const restored = rehydrate('write to [email_1] today', detection.mapping);
    expect(restored.text).toBe('write to ada@example.com today');
  });

  it('never invents values for unknown tokens', () => {
    const detection = redact('email ada@example.com');
    const restored = rehydrate('call [[PHONE_9]] instead', detection.mapping);
    expect(restored.text).toBe('call [[PHONE_9]] instead');
    expect(restored.unknownTokens).toEqual(['[[PHONE_9]]']);
    expect(restored.replaced).toBe(0);
  });

  it('builds placeholder tokens without hyphens', () => {
    expect(placeholderFor('national-id', 2)).toBe('[[NATIONAL_ID_2]]');
    expect(placeholderFor('email', 1)).toBe('[[EMAIL_1]]');
  });
});

describe('fingerprint', () => {
  it('is stable for the same text and different for different text', () => {
    expect(fingerprint('abc')).toBe(fingerprint('abc'));
    expect(fingerprint('abc')).not.toBe(fingerprint('abd'));
  });
});
