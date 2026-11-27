import { describe, expect, it } from 'vitest';
import { TASKS, buildPrompt, buildSensitivityPrompt, parseSensitivityAnswer } from './tasks';

describe('buildPrompt', () => {
  it('includes the task instruction, the placeholder warning and the text', () => {
    const prompt = buildPrompt({ task: 'summarize', text: 'Hello [[EMAIL_1]].' });
    expect(prompt).toContain(TASKS.summarize.instruction);
    expect(prompt).toContain('Never translate, rename, split or explain them');
    expect(prompt.endsWith('Hello [[EMAIL_1]].')).toBe(true);
  });

  it('produces a different prompt per task', () => {
    const prompts = (Object.keys(TASKS) as Array<keyof typeof TASKS>).map((task) =>
      buildPrompt({ task, text: 'same text' }),
    );
    expect(new Set(prompts).size).toBe(prompts.length);
  });
});

describe('buildSensitivityPrompt', () => {
  it('asks for JSON and truncates very long input', () => {
    const prompt = buildSensitivityPrompt('x'.repeat(10_000));
    expect(prompt).toContain('JSON only');
    expect(prompt.length).toBeLessThan(7000);
  });
});

describe('parseSensitivityAnswer', () => {
  it('parses clean JSON', () => {
    const parsed = parseSensitivityAnswer('{"sensitive":true,"categories":["health"],"person_names":["Ada Lovelace"]}');
    expect(parsed).toEqual({ sensitive: true, categories: ['health'], personNames: ['Ada Lovelace'] });
  });

  it('parses JSON wrapped in a markdown fence', () => {
    const parsed = parseSensitivityAnswer('Sure!\n```json\n{"sensitive": false, "person_names": []}\n```');
    expect(parsed?.sensitive).toBe(false);
    expect(parsed?.personNames).toEqual([]);
  });

  it('filters junk names and categories', () => {
    const parsed = parseSensitivityAnswer('{"sensitive":true,"categories":[1,"legal"],"person_names":["", "A", "Bo", 42]}');
    expect(parsed?.categories).toEqual(['legal']);
    expect(parsed?.personNames).toEqual(['Bo']);
  });

  it('returns null for non-JSON or missing braces', () => {
    expect(parseSensitivityAnswer('I think this is sensitive.')).toBeNull();
    expect(parseSensitivityAnswer('')).toBeNull();
    expect(parseSensitivityAnswer('{bad json}')).toBeNull();
  });
});
