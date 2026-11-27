/**
 * main.ts — the Veil UI controller.
 *
 * Composition only: the privacy logic lives in `src/core/*`, the Firebase AI
 * Logic calls in `src/ai/ai.ts`. This file wires them to the DOM, tracks the
 * live route preview, and keeps the local ledger in sync.
 */
import {
  DEFAULT_THRESHOLDS,
  type DeviceState,
  type ExecutionOutcome,
  type RouteDecision,
  type RoutingThresholds,
  type Runner,
  type TaskId,
} from './core/types';
import { buildDetection } from './core/pii';
import { decideRoute } from './core/router';
import { TASKS } from './core/tasks';
import { executeRequest, type ClassifierResult } from './core/engine';
import { BADGE_COPY, addEntry, loadLedger, saveLedger, summarize, type LedgerEntry } from './core/ledger';
import { readConfig, projectLabel } from './firebase-config';
import {
  initFirebase,
  createFirebaseRunner,
  probeDeviceState,
  describeError,
  type AppCheckStatus,
  type InitState,
} from './ai/ai';
import { loadRoutingThresholds } from './ai/remote';
import { createDeviceClassifier } from './ai/classify';
import { createDemoRunner, demoDeviceFromUrl } from './ai/demo';
import { SAMPLES } from './ui/samples';

type AppMode = 'firebase' | 'demo';

interface State {
  mode: AppMode;
  device: DeviceState;
  online: boolean;
  init: InitState;
  appCheckStatus: AppCheckStatus;
  thresholds: RoutingThresholds;
  remoteSource: 'remote' | 'default';
  entries: LedgerEntry[];
  runner: Runner | null;
  classify: ((text: string) => Promise<ClassifierResult | null>) | null;
  busy: boolean;
  lastOutcome: ExecutionOutcome | null;
}

const $ = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const el = document.querySelector(selector);
  if (!el) throw new Error(`Missing element: ${selector}`);
  return el as T;
};

const els = {
  banner: $<HTMLParagraphElement>('#banner'),
  input: $<HTMLTextAreaElement>('#input'),
  charCount: $('#char-count'),
  gateLevel: $<HTMLSpanElement>('#gate-level'),
  gateChips: $<HTMLDivElement>('#gate-chips'),
  gateNote: $<HTMLParagraphElement>('#gate-note'),
  runBtn: $<HTMLButtonElement>('#run-btn'),
  redactBtn: $<HTMLButtonElement>('#redact-btn'),
  prepareBtn: $<HTMLButtonElement>('#prepare-btn'),
  progress: $<HTMLDivElement>('#progress'),
  progressBar: $<HTMLDivElement>('#progress-bar'),
  progressText: $<HTMLSpanElement>('#progress-text'),
  callout: $<HTMLDivElement>('#callout'),
  calloutText: $<HTMLPreElement>('#callout-text'),
  calloutNote: $<HTMLParagraphElement>('#callout-note'),
  resultEmpty: $<HTMLDivElement>('#result-empty'),
  resultBody: $<HTMLDivElement>('#result-body'),
  resultBadge: $<HTMLSpanElement>('#result-badge'),
  metaLatency: $<HTMLElement>('#meta-latency'),
  metaOffDevice: $<HTMLElement>('#meta-offdevice'),
  metaModel: $<HTMLElement>('#meta-model'),
  resultReason: $<HTMLParagraphElement>('#result-reason'),
  errorBox: $<HTMLDivElement>('#errorbox'),
  resultText: $<HTMLPreElement>('#result-text'),
  copyBtn: $<HTMLButtonElement>('#copy-btn'),
  promptDetails: $<HTMLDetailsElement>('#prompt-details'),
  promptText: $<HTMLPreElement>('#prompt-text'),
  promptNote: $<HTMLParagraphElement>('#prompt-note'),
  chipNano: $<HTMLSpanElement>('#chip-nano'),
  chipNanoValue: $<HTMLSpanElement>('#chip-nano-value'),
  chipNet: $<HTMLSpanElement>('#chip-net'),
  chipNetValue: $<HTMLSpanElement>('#chip-net-value'),
  chipAppCheck: $<HTMLSpanElement>('#chip-appcheck'),
  chipAppCheckValue: $<HTMLSpanElement>('#chip-appcheck-value'),
  chipConfig: $<HTMLSpanElement>('#chip-config'),
  chipConfigValue: $<HTMLSpanElement>('#chip-config-value'),
  tileCount: $<HTMLElement>('#tile-count'),
  tileShare: $<HTMLElement>('#tile-share'),
  tileKept: $<HTMLElement>('#tile-kept'),
  tileLatency: $<HTMLElement>('#tile-latency'),
  ledgerBody: $<HTMLTableSectionElement>('#ledger-body'),
  ledgerEmpty: $<HTMLParagraphElement>('#ledger-empty'),
  clearLedger: $<HTMLButtonElement>('#clear-ledger'),
  footerModel: $<HTMLElement>('#footer-model'),
  footerThresholds: $<HTMLElement>('#footer-thresholds'),
  footerBuild: $<HTMLElement>('#footer-build'),
  toast: $<HTMLDivElement>('#toast'),
};

const params = new URLSearchParams(location.search);

const state: State = {
  mode: 'demo',
  device: 'unavailable',
  online: navigator.onLine !== false,
  init: {
    status: 'unconfigured',
    app: null,
    ai: null,
    appCheck: null,
    appCheckStatus: 'off',
    message: '',
    projectId: null,
  },
  appCheckStatus: 'off',
  thresholds: { ...DEFAULT_THRESHOLDS },
  remoteSource: 'default',
  entries: loadLedger(localStorage),
  runner: null,
  classify: null,
  busy: false,
  lastOutcome: null,
};

function currentTask(): TaskId {
  const checked = document.querySelector<HTMLInputElement>('input[name="task"]:checked');
  const value = checked?.value ?? 'summarize';
  return (value in TASKS ? value : 'summarize') as TaskId;
}

function currentText(): string {
  return els.input.value;
}

function toast(message: string): void {
  els.toast.textContent = message;
  els.toast.dataset.show = 'true';
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    els.toast.dataset.show = 'false';
  }, 2200);
}
let toastTimer = 0;

/* ------------------------------------------------------------------ boot */

async function boot(): Promise<void> {
  const { config, appCheck } = readConfig(import.meta.env as Record<string, string | undefined>);
  const forceDemo = params.get('demo') === '1';
  const init = initFirebase(forceDemo ? null : config, appCheck, { search: location.search });
  state.init = init;
  state.appCheckStatus = init.appCheckStatus;

  if (init.status === 'ready' && !forceDemo) {
    state.mode = 'firebase';
    const runner = createFirebaseRunner(init.ai!, {
      cloudModel: state.thresholds.cloudModel,
    });
    state.runner = runner;
    state.classify = createDeviceClassifier(runner);
    state.device = await probeDeviceState();
    const remote = await loadRoutingThresholds(init.app, state.thresholds);
    state.thresholds = remote.thresholds;
    state.remoteSource = remote.source;
    boundRunnerModel();
    showBanner(
      init.appCheckStatus === 'off'
        ? 'Firebase AI Logic is initialised, but no App Check site key is configured: cloud calls will be rejected until you register one.'
        : `Firebase AI Logic ready · ${projectLabel(config)} · App Check ${init.appCheckStatus}.`,
      init.appCheckStatus === 'off' ? 'warn' : 'info',
    );
  } else {
    state.mode = 'demo';
    const demo = demoDeviceFromUrl(location.search);
    state.device = demo.device;
    state.runner = createDemoRunner({ device: demo.device });
    state.classify = null;
    showBanner(
      init.status === 'error'
        ? `Demo mode: ${init.message}`
        : 'Demo mode — responses are generated locally by a small extractive engine; Firebase AI Logic is not called. Add your Firebase config to .env (see .env.example) to run real hybrid inference.',
      'info',
    );
  }

  if (params.get('offline') === '1') state.online = false;

  renderChips();
  renderFooter();
  renderLedger();
  renderGate();
  wireEvents();
}

function boundRunnerModel(): void {
  if (state.mode !== 'firebase' || !state.init.ai) return;
  state.runner = createFirebaseRunner(state.init.ai, { cloudModel: state.thresholds.cloudModel });
  state.classify = createDeviceClassifier(state.runner);
}

function showBanner(message: string, tone: 'info' | 'warn'): void {
  els.banner.hidden = false;
  els.banner.textContent = message;
  els.banner.dataset.tone = tone === 'info' ? 'info' : 'warn';
}

/* --------------------------------------------------------------- render */

function setChip(el: HTMLSpanElement, valueEl: HTMLSpanElement, stateName: string, value: string): void {
  el.dataset.state = stateName;
  valueEl.textContent = value;
}

function renderChips(): void {
  const deviceLabel =
    state.device === 'ready' ? 'ready' : state.device === 'downloadable' ? 'downloadable' : state.mode === 'demo' ? 'not in this browser' : 'unavailable';
  setChip(els.chipNano, els.chipNanoValue, state.device === 'ready' ? 'ok' : state.device === 'downloadable' ? 'warn' : 'off', deviceLabel);
  setChip(els.chipNet, els.chipNetValue, state.online ? 'ok' : 'off', state.online ? 'online' : 'offline');
  const ac = state.mode === 'demo' ? 'demo' : state.appCheckStatus === 'off' ? 'off' : state.appCheckStatus === 'debug token' ? 'warn' : 'ok';
  setChip(els.chipAppCheck, els.chipAppCheckValue, ac, state.mode === 'demo' ? 'not called' : state.appCheckStatus);
  const cf = state.mode === 'demo' ? 'demo' : state.init.status === 'ready' ? 'ok' : 'off';
  setChip(els.chipConfig, els.chipConfigValue, cf, state.mode === 'demo' ? 'demo engine' : (state.init.projectId ?? 'unconfigured'));
  els.prepareBtn.hidden = state.device !== 'downloadable' || state.mode === 'demo';
}

function renderFooter(): void {
  els.footerModel.textContent = `cloud model: ${state.thresholds.cloudModel}`;
  els.footerThresholds.textContent = `on-device ≤ ${state.thresholds.onDeviceMaxChars} chars · remote config: ${state.remoteSource}`;
  els.footerBuild.textContent = `build: ${__BUILD_LABEL__}`;
}

function detectionFor(text: string) {
  return buildDetection(text);
}

function previewRoute(): { detection: ReturnType<typeof detectionFor>; decision: RouteDecision } {
  const text = currentText();
  const detection = detectionFor(text);
  const decision = decideRoute({
    sensitivity: detection.level,
    device: state.device,
    online: state.online,
    chars: text.length,
    thresholds: state.thresholds,
  });
  return { detection, decision };
}

function runLabel(decision: RouteDecision, hasText: boolean, busy: boolean): string {
  if (busy) return 'Running…';
  if (!hasText) return 'Run privately';
  if (decision.kind === 'blocked') return 'Nothing to send';
  if (decision.kind === 'cloud-redacted') return 'Run cloud · redacted';
  if (decision.kind === 'cloud') return 'Run in cloud';
  return 'Run on-device';
}

function renderGate(): void {
  const text = currentText();
  const { detection, decision } = previewRoute();
  els.charCount.textContent = `${text.length.toLocaleString('en-US')} ${text.length === 1 ? 'character' : 'characters'}`;

  els.gateLevel.dataset.level = detection.level;
  els.gateLevel.textContent =
    detection.level === 'none' ? 'no identifiers found' : detection.level === 'high' ? 'sensitive · high' : 'sensitive · low';

  const counts = new Map<string, number>();
  for (const match of detection.matches) counts.set(match.kind, (counts.get(match.kind) ?? 0) + 1);
  els.gateChips.replaceChildren(
    ...Array.from(counts.entries()).map(([kind, count]) => {
      const pill = document.createElement('span');
      pill.className = 'pill';
      pill.textContent = `${kind} × ${count}`;
      return pill;
    }),
  );
  const offlineNote = state.online ? '' : ' You are offline: only on-device inference is possible.';
  els.gateNote.textContent =
    text.length === 0
      ? 'Detection runs locally: regex + checksums (Luhn, IBAN mod-97, CN ID mod 11-2), then an on-device Gemini Nano pass when it is available.'
      : `Plan: ${decision.reason}${offlineNote}`;

  els.runBtn.disabled = state.busy || text.trim().length === 0 || decision.kind === 'blocked';
  els.runBtn.querySelector('.btn__label')!.textContent = runLabel(decision, text.trim().length > 0, state.busy);

  if (els.redactBtn.getAttribute('aria-pressed') === 'true') renderCallout(detection, decision);
}

function renderCallout(detection: ReturnType<typeof detectionFor>, decision: RouteDecision): void {
  els.callout.hidden = false;
  const promptText = decision.redact ? detection.redacted : currentText();
  els.calloutText.textContent = promptText || '(nothing yet)';
  const placeholders = Object.keys(detection.mapping);
  els.calloutNote.textContent = decision.redact
    ? `${placeholders.length} placeholder${placeholders.length === 1 ? '' : 's'} would be sent instead of the real values: ${placeholders.join(', ') || 'none'}. Veil puts the originals back locally when the answer returns.`
    : decision.kind === 'blocked'
      ? 'This text cannot be sent anywhere right now; the redaction preview shows what would be sent if it could.'
      : 'This text would be sent unchanged: no identifiers were detected, so nothing needs redacting.';
}

function badgeLabel(kind: ExecutionOutcome['kind']): string {
  return BADGE_COPY[kind].label;
}

function renderResult(outcome: ExecutionOutcome): void {
  state.lastOutcome = outcome;
  els.resultEmpty.hidden = true;
  els.resultBody.hidden = false;
  els.resultBadge.dataset.kind = outcome.kind;
  els.resultBadge.textContent = badgeLabel(outcome.kind);
  els.metaLatency.textContent = `${outcome.latencyMs.toLocaleString('en-US')} ms`;
  els.metaOffDevice.textContent =
    outcome.charsSentOffDevice === 0 ? '0 characters' : `${outcome.charsSentOffDevice.toLocaleString('en-US')} characters`;
  els.metaModel.textContent = outcome.source === 'ON_DEVICE' ? 'Gemini Nano (on-device)' : state.thresholds.cloudModel;
  els.resultReason.textContent = outcome.reason;

  if (outcome.error) {
    els.errorBox.hidden = false;
    els.errorBox.textContent = `The request did not complete: ${outcome.error}`;
  } else {
    els.errorBox.hidden = true;
    els.errorBox.textContent = '';
  }

  els.resultText.textContent =
    outcome.text ||
    (outcome.kind === 'blocked'
      ? 'Nothing was sent. Veil stopped the request to keep this text private.'
      : 'The model returned an empty response.');

  els.promptText.textContent = outcome.promptText || '(no prompt was built)';
  const placeholders = Object.keys(outcome.detection.mapping).length;
  els.promptNote.textContent =
    outcome.kind === 'cloud-redacted'
      ? `${placeholders} placeholder${placeholders === 1 ? '' : 's'} replaced the real values before this prompt left the device. The values you see in the output were restored locally.`
      : outcome.source === 'ON_DEVICE'
        ? 'Exactly this prompt ran inside Chrome, through Firebase AI Logic in ONLY_ON_DEVICE mode. It never left the machine.'
        : 'Exactly this prompt was sent to the cloud model through Firebase AI Logic.';
}

function renderLedger(): void {
  const summary = summarize(state.entries);
  els.tileCount.textContent = summary.count.toLocaleString('en-US');
  els.tileShare.textContent = summary.count === summary.blockedCount ? '–' : `${Math.round(summary.onDeviceShare * 100)}%`;
  els.tileKept.textContent = summary.charsKeptLocal.toLocaleString('en-US');
  els.tileLatency.textContent = summary.avgLatencyMs > 0 ? `${summary.avgLatencyMs} ms` : '–';
  els.ledgerEmpty.hidden = summary.count > 0;
  els.clearLedger.disabled = summary.count === 0;

  els.ledgerBody.replaceChildren(
    ...state.entries.slice(0, 20).map((entry) => {
      const tr = document.createElement('tr');
      const time = document.createElement('td');
      time.className = 'mono';
      time.textContent = new Date(entry.at).toLocaleTimeString('en-GB', { hour12: false });
      const task = document.createElement('td');
      task.textContent = TASKS[entry.task]?.label ?? entry.task;
      const route = document.createElement('td');
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.dataset.kind = entry.kind;
      badge.textContent = badgeLabel(entry.kind);
      route.append(badge);
      const latency = document.createElement('td');
      latency.className = 'num';
      latency.textContent = `${entry.latencyMs} ms`;
      const sent = document.createElement('td');
      sent.className = 'num';
      sent.textContent = entry.charsSentOffDevice === 0 ? '0' : entry.charsSentOffDevice.toLocaleString('en-US');
      const redactions = document.createElement('td');
      redactions.className = 'num';
      redactions.textContent = entry.redactions === 0 ? '–' : String(entry.redactions);
      tr.append(time, task, route, latency, sent, redactions);
      return tr;
    }),
  );
}

/* ---------------------------------------------------------------- events */

async function onRun(): Promise<void> {
  if (state.busy || !state.runner) return;
  const text = currentText().trim();
  if (!text) return;
  state.busy = true;
  renderGate();
  try {
    const { outcome, entry } = await executeRequest(text, currentTask(), {
      runner: state.runner,
      device: state.device,
      online: state.online,
      thresholds: state.thresholds,
      modelName: state.thresholds.cloudModel,
      ...(state.classify ? { classify: state.classify } : {}),
      onDeviceProgress: (fraction) => {
        els.progress.hidden = false;
        els.progressBar.style.setProperty('--p', `${Math.round(fraction * 100)}%`);
        els.progressText.textContent = `Downloading Gemini Nano · ${Math.round(fraction * 100)}%`;
      },
    });
    state.entries = addEntry(state.entries, entry);
    saveLedger(localStorage, state.entries);
    renderResult(outcome);
    renderLedger();
    if (outcome.error) toast('Request failed — details in the result panel');
  } catch (err) {
    toast('Something went wrong');
    els.resultEmpty.hidden = true;
    els.resultBody.hidden = false;
    els.errorBox.hidden = false;
    els.errorBox.textContent = `Unexpected error: ${describeError(err)}`;
    console.error(err);
  } finally {
    state.busy = false;
    els.progress.hidden = true;
    els.runBtn.disabled = false;
    renderGate();
  }
}

async function onPrepare(): Promise<void> {
  if (!state.runner?.prepareDevice) return;
  els.prepareBtn.disabled = true;
  els.progress.hidden = false;
  els.progressText.textContent = 'Starting Gemini Nano…';
  try {
    await state.runner.prepareDevice((fraction) => {
      els.progressBar.style.setProperty('--p', `${Math.round(fraction * 100)}%`);
      els.progressText.textContent = `Preparing Gemini Nano · ${Math.round(fraction * 100)}%`;
    });
    if (state.mode === 'demo') state.device = 'ready';
    else state.device = await probeDeviceState();
    toast(state.device === 'ready' ? 'Gemini Nano is ready on this device' : 'Model prepared — checking availability');
  } catch (err) {
    toast(`Could not prepare the on-device model: ${describeError(err)}`);
  } finally {
    els.prepareBtn.disabled = false;
    els.progress.hidden = true;
    renderChips();
    renderGate();
  }
}

function onSample(id: string): void {
  if (id === 'clear') {
    els.input.value = '';
  } else {
    const sample = SAMPLES.find((s) => s.id === id);
    if (sample) els.input.value = sample.text;
  }
  els.input.focus();
  renderGate();
}

function wireEvents(): void {
  els.input.addEventListener('input', () => renderGate());
  els.input.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      void onRun();
    }
  });
  document.querySelectorAll<HTMLInputElement>('input[name="task"]').forEach((radio) => {
    radio.addEventListener('change', () => renderGate());
  });
  document.querySelectorAll<HTMLButtonElement>('.sample').forEach((button) => {
    button.addEventListener('click', () => onSample(button.dataset.sample ?? ''));
  });
  els.runBtn.addEventListener('click', () => void onRun());
  els.prepareBtn.addEventListener('click', () => void onPrepare());
  els.redactBtn.addEventListener('click', () => {
    const pressed = els.redactBtn.getAttribute('aria-pressed') === 'true';
    els.redactBtn.setAttribute('aria-pressed', String(!pressed));
    if (pressed) {
      els.callout.hidden = true;
    } else {
      const { detection, decision } = previewRoute();
      renderCallout(detection, decision);
    }
  });
  els.copyBtn.addEventListener('click', async () => {
    const text = els.resultText.textContent ?? '';
    try {
      await navigator.clipboard.writeText(text);
      toast('Copied the output');
    } catch {
      toast('Copy failed — select the text manually');
    }
  });
  els.clearLedger.addEventListener('click', () => {
    state.entries = [];
    saveLedger(localStorage, state.entries);
    renderLedger();
    toast('Ledger cleared');
  });
  const syncOnline = () => {
    state.online = navigator.onLine !== false && params.get('offline') !== '1';
    renderChips();
    renderGate();
    toast(state.online ? 'Back online' : 'Offline: on-device only');
  };
  window.addEventListener('online', syncOnline);
  window.addEventListener('offline', syncOnline);
}

void boot();
