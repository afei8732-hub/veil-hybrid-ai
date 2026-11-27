/**
 * demo.ts — the `?demo=1` runner.
 *
 * Used for screenshots, for judges who want to click through the UI without a
 * Firebase project, and for CI. It answers with *extractive* text derived from
 * the prompt itself (no invented facts, no network) and the UI shows a
 * permanent amber banner while it is active. In normal mode this module is
 * never instantiated: real requests always go through `firebase/ai`.
 */
import type { DeviceState, InferenceSource, Runner, RunMode } from '../core/types';
import type { TaskId } from '../core/types';
import { TASKS } from '../core/tasks';

export interface DemoOptions {
  device: DeviceState;
  /** Milliseconds of simulated latency; keeps screenshots stable. */
  latencyMs?: number;
}

export interface DemoDeviceChoice {
  device: DeviceState;
  note: string;
}

/** `?device=nano|download|none` lets screenshots show each route. */
export function demoDeviceFromUrl(search: string): DemoDeviceChoice {
  const value = new URLSearchParams(search).get('device');
  if (value === 'nano' || value === 'ready') {
    return { device: 'ready', note: 'Demo: pretending Gemini Nano is ready on this device.' };
  }
  if (value === 'download' || value === 'downloadable') {
    return { device: 'downloadable', note: 'Demo: pretending Gemini Nano is still downloading.' };
  }
  if (value === 'none' || value === 'unavailable') {
    return { device: 'unavailable', note: 'Demo: pretending this Chrome profile has no on-device model.' };
  }
  return { device: 'unavailable', note: 'Demo: this browser reports no on-device model.' };
}

function promptBody(prompt: string): string {
  const marker = 'TEXT:';
  const idx = prompt.indexOf(marker);
  return (idx === -1 ? prompt : prompt.slice(idx + marker.length)).trim();
}

function sentences(body: string): string[] {
  return body
    .split(/(?<=[.!?。！？])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max - 1).trimEnd() + '…';
}

function detectTaskFromPrompt(prompt: string): TaskId {
  for (const task of Object.values(TASKS)) {
    if (prompt.startsWith(task.instruction.slice(0, 40))) return task.id;
  }
  return 'summarize';
}

const ACTION_HINTS = /\b(please|need to|must|should|send|review|confirm|schedule|call|email|prepare|fix|approve|by (?:mon|tue|wed|thu|fri|sat|sun)|deadline|due)\b/i;

function demoAnswer(task: TaskId, body: string): string {
  const parts = sentences(body);
  switch (task) {
    case 'summarize': {
      const picked = parts.filter((s) => s.length > 24).slice(0, 3);
      if (picked.length === 0) return 'Bottom line: the note is short and has a single point.';
      const bullets = picked.map((s) => `- ${clip(s, 160)}`).join('\n');
      return `${bullets}\n\nBottom line: ${clip(picked[picked.length - 1] ?? '', 160)}`;
    }
    case 'polite': {
      const softened = body
        .replace(/\bASAP\b/gi, 'when you get a chance')
        .replace(/\bimmediately\b/gi, 'at your earliest convenience')
        .replace(/\bnow\b/gi, 'today')
        .replace(/\bwrong\b/gi, 'not quite right')
        .replace(/\bmistake\b/gi, 'mix-up');
      return `Hello,\n\n${softened}\n\nThanks for your help with this — happy to adjust if I have missed anything.`;
    }
    case 'actions': {
      const items = parts.filter((s) => ACTION_HINTS.test(s)).slice(0, 6);
      if (items.length === 0) return 'No action items found in this text.';
      return items.map((s) => `- [ ] ${clip(s, 150)}`).join('\n');
    }
    case 'jargon': {
      const terms = Array.from(new Set(body.match(/\b[A-Z][A-Z0-9]{2,7}\b/g) ?? [])).slice(0, 5);
      if (terms.length === 0) return 'No acronyms or specialist terms found in this text.';
      return terms
        .map((term) => `- **${term}** — acronym used in the document; spell it out once and link your internal glossary.`)
        .join('\n');
    }
    case 'translate':
      return [
        'Demo mode has no translation model, and Veil will not fake one.',
        '',
        'Add a Firebase project to `.env` (see HUMAN_STEPS.md) and rerun this task: Gemini Nano will translate on-device, or the cloud model will translate after redaction.',
      ].join('\n');
  }
}

export function createDemoRunner(options: DemoOptions): Runner {
  const latency = options.latencyMs ?? 420;
  return {
    async run(prompt: string, mode: RunMode) {
      await new Promise((resolve) => setTimeout(resolve, latency));
      const source: InferenceSource =
        mode === 'ONLY_IN_CLOUD' ? 'IN_CLOUD' : mode === 'ON_DEVICE_ONLY' ? 'ON_DEVICE' : options.device === 'ready' ? 'ON_DEVICE' : 'IN_CLOUD';
      const task = detectTaskFromPrompt(prompt);
      const answer = demoAnswer(task, promptBody(prompt));
      return { text: answer, source };
    },
    async prepareDevice(onProgress) {
      for (const step of [0.15, 0.45, 0.7, 1]) {
        await new Promise((resolve) => setTimeout(resolve, 120));
        onProgress?.(step);
      }
    },
  };
}
