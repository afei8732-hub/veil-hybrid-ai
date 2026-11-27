/**
 * tasks.ts — the five scratchpad tasks and the prompts Veil sends to
 * Gemini Nano or to the cloud model.
 *
 * Prompt construction is pure so that the "what exactly left the device"
 * question in the UI (and in the tests) is answerable from code alone.
 */
import type { TaskId } from './types';

export interface TaskDefinition {
  id: TaskId;
  label: string;
  short: string;
  /** Rough output hint shown in the UI. */
  hint: string;
  instruction: string;
}

export const TASKS: Record<TaskId, TaskDefinition> = {
  summarize: {
    id: 'summarize',
    label: 'Summarize',
    short: 'Summarize',
    hint: '3 bullet points + one-line takeaway',
    instruction:
      'Summarize the text in at most three short bullet points, then add one sentence that starts with "Bottom line:". Preserve every placeholder token exactly as written. Do not add facts that are not in the text.',
  },
  polite: {
    id: 'polite',
    label: 'Rewrite politely',
    short: 'Rewrite',
    hint: 'Same meaning, calmer tone',
    instruction:
      'Rewrite the text so it is clear, warm and professional. Keep the original meaning, language and every placeholder token. Return only the rewritten text.',
  },
  actions: {
    id: 'actions',
    label: 'Extract action items',
    short: 'Actions',
    hint: 'Checklist with owners and dates',
    instruction:
      'Extract every action item from the text as a markdown checklist ("- [ ] task"). Add the owner or due date in parentheses when the text mentions one, and keep placeholder tokens intact. If there are no action items, say so in one line.',
  },
  jargon: {
    id: 'jargon',
    label: 'Explain the jargon',
    short: 'Explain',
    hint: 'Plain-language glossary',
    instruction:
      'Find the jargon, abbreviations and technical terms in the text and explain each one in plain language for a smart non-expert, one line each. Keep placeholder tokens intact.',
  },
  translate: {
    id: 'translate',
    label: 'Translate to English',
    short: 'Translate',
    hint: 'Natural English, names untouched',
    instruction:
      'Translate the text into natural English. Keep names, numbers and every placeholder token exactly as they appear. Return only the translation.',
  },
};

export interface PromptInput {
  task: TaskId;
  /** Already-redacted text when the cloud-redacted path is used. */
  text: string;
}

/**
 * Build the prompt. The wrapper is short on purpose: small on-device models
 * lose instruction-following if the preamble is longer than the document.
 */
export function buildPrompt({ task, text }: PromptInput): string {
  const definition = TASKS[task];
  return [
    definition.instruction,
    '',
    'Tokens in double square brackets (like [[EMAIL_1]]) are privacy placeholders. Never translate, rename, split or explain them.',
    '',
    'TEXT:',
    text,
  ].join('\n');
}

/**
 * Prompt for the on-device sensitivity classifier. It runs with
 * InferenceMode.ONLY_ON_DEVICE so that the *classification pass itself* never
 * leaves the device either.
 */
export function buildSensitivityPrompt(text: string): string {
  return [
    'You are a privacy classifier running inside a web browser. Read the user text and answer with JSON only.',
    'Schema: {"sensitive": true|false, "categories": ["health","finance","legal","hr","identity","client-confidential"], "person_names": ["Ada Lovelace"]}',
    'Rules:',
    '- "sensitive" is true if the text contains personal, medical, financial, legal, HR or client-confidential details, or anything a person would not want a third party to read.',
    '- "person_names" lists full personal names of people mentioned in the text, exactly as written. Use [] if there are none.',
    '- No prose, no markdown fences, JSON only.',
    '',
    'TEXT:',
    text.slice(0, 6000),
  ].join('\n');
}

/** Parse the classifier output leniently: models love to wrap JSON in prose. */
export function parseSensitivityAnswer(
  raw: string,
): { sensitive: boolean; categories: string[]; personNames: string[] } | null {
  if (!raw) return null;
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(raw.slice(start, end + 1)) as unknown;
    if (typeof parsed !== 'object' || parsed === null) return null;
    const obj = parsed as Record<string, unknown>;
    const categories = Array.isArray(obj.categories)
      ? obj.categories.filter((c): c is string => typeof c === 'string').slice(0, 6)
      : [];
    const names = Array.isArray(obj.person_names)
      ? obj.person_names
          .filter((n): n is string => typeof n === 'string')
          .map((n) => n.trim())
          .filter((n) => n.length >= 2 && n.length <= 60)
          .slice(0, 20)
      : [];
    return { sensitive: obj.sensitive === true, categories, personNames: names };
  } catch {
    return null;
  }
}
