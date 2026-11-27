import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDemoRunner, demoDeviceFromUrl } from './demo';
import { buildPrompt } from '../core/tasks';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

async function run(runner: ReturnType<typeof createDemoRunner>, prompt: string, mode: Parameters<typeof runner.run>[1]) {
  const promise = runner.run(prompt, mode);
  await vi.advanceTimersByTimeAsync(2_000);
  return promise;
}

describe('demoDeviceFromUrl', () => {
  it('maps every documented device parameter', () => {
    expect(demoDeviceFromUrl('?device=nano').device).toBe('ready');
    expect(demoDeviceFromUrl('?device=download').device).toBe('downloadable');
    expect(demoDeviceFromUrl('?device=none').device).toBe('unavailable');
    expect(demoDeviceFromUrl('?device=bogus').device).toBe('unavailable');
    expect(demoDeviceFromUrl('').device).toBe('unavailable');
  });

  it('always explains that the state is simulated', () => {
    expect(demoDeviceFromUrl('?device=nano').note).toMatch(/pretending/i);
    expect(demoDeviceFromUrl('').note).toMatch(/reports no on-device model/i);
  });
});

describe('createDemoRunner', () => {
  it('reports ON_DEVICE for an only-on-device request', async () => {
    const runner = createDemoRunner({ device: 'ready' });
    const result = await run(runner, buildPrompt({ task: 'summarize', text: 'One. Two. Three.' }), 'ON_DEVICE_ONLY');
    expect(result.source).toBe('ON_DEVICE');
  });

  it('reports IN_CLOUD for an only-in-cloud request', async () => {
    const runner = createDemoRunner({ device: 'ready' });
    const result = await run(runner, buildPrompt({ task: 'summarize', text: 'One. Two.' }), 'ONLY_IN_CLOUD');
    expect(result.source).toBe('IN_CLOUD');
  });

  it('honours the simulated device for a prefer-on-device request', async () => {
    const ready = createDemoRunner({ device: 'ready' });
    const missing = createDemoRunner({ device: 'unavailable' });
    const prompt = buildPrompt({ task: 'summarize', text: 'Alpha. Beta.' });
    expect((await run(ready, prompt, 'PREFER_ON_DEVICE')).source).toBe('ON_DEVICE');
    expect((await run(missing, prompt, 'PREFER_ON_DEVICE')).source).toBe('IN_CLOUD');
  });

  it('summarises using only sentences that exist in the prompt', async () => {
    const runner = createDemoRunner({ device: 'ready' });
    const body = 'The board approved the new pricing. Support needs a script by Friday.';
    const result = await run(runner, buildPrompt({ task: 'summarize', text: body }), 'ON_DEVICE_ONLY');
    expect(result.text).toContain('The board approved the new pricing.');
    expect(result.text).toContain('Bottom line:');
  });

  it('extracts action items as an unticked checklist', async () => {
    const runner = createDemoRunner({ device: 'ready' });
    const body = 'Please send the signed contract by Thursday. The weather was fine.';
    const result = await run(runner, buildPrompt({ task: 'actions', text: body }), 'ON_DEVICE_ONLY');
    expect(result.text).toMatch(/^- \[ \] /m);
    expect(result.text).not.toContain('weather');
  });

  it('refuses to fake a translation without a model', async () => {
    const runner = createDemoRunner({ device: 'ready' });
    const result = await run(runner, buildPrompt({ task: 'translate', text: 'Bonjour le monde.' }), 'ON_DEVICE_ONLY');
    expect(result.text).toMatch(/will not fake/i);
    expect(result.text).not.toMatch(/hello world/i);
  });

  it('returns placeholders untouched so rehydration still has something to do', async () => {
    const runner = createDemoRunner({ device: 'unavailable' });
    const result = await run(runner, buildPrompt({ task: 'polite', text: 'Email [[EMAIL_1]] today.' }), 'ONLY_IN_CLOUD');
    expect(result.text).toContain('[[EMAIL_1]]');
    expect(result.text).toContain('Hello,');
    expect(result.text).toMatch(/happy to adjust/i);
  });

  it('reports download progress ending at 100%', async () => {
    const runner = createDemoRunner({ device: 'downloadable' });
    const seen: number[] = [];
    const promise = runner.prepareDevice?.((fraction) => seen.push(fraction));
    await vi.advanceTimersByTimeAsync(2_000);
    await promise;
    expect(seen.at(-1)).toBe(1);
    expect(seen.length).toBeGreaterThan(2);
  });
});
