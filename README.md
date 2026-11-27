# Veil

**A privacy-first AI scratchpad built on Firebase AI Logic hybrid inference.**
Paste anything. Veil decides where it may run — Gemini Nano on this device by default, the cloud only after every identifier has been replaced, and never at all when neither is safe.

`#BuildHybridAI 2026` · Apache-2.0 · TypeScript · Vite · Firebase AI Logic (Gemini Developer API)

[![CI](https://github.com/afei8732-hub/veil-hybrid-ai/actions/workflows/ci.yml/badge.svg)](https://github.com/afei8732-hub/veil-hybrid-ai/actions/workflows/ci.yml)

---

## The problem with "hybrid inference" demos

Hybrid inference is usually presented as an availability feature: run on-device when you can, fall back to the cloud when you cannot. That framing quietly assumes the two paths are interchangeable.

They are not. A meeting note and a patient's discharge summary are not interchangeable either, and the person pasting the second one into a text box has no way to know which path the app took.

Veil treats the device boundary as the product:

1. **Detect** personal data locally — regex plus real checksums, never a network call.
2. **Ask Gemini Nano, on-device, whether the text is sensitive at all** (it catches things regex cannot: health details, client-confidential context, names).
3. **Route deterministically.** Sensitive text stays on the device. If there is no on-device model, the text is redacted first and only the placeholders go to the cloud — and the real values are put back in the browser.
4. **Show the receipt.** Every request writes one ledger row: where it ran, how many characters were sent off the device, how long it took, which placeholders existed.

## The routing table

The whole product is this table, and it is total — every combination has exactly one answer, which is what makes it testable:

| # | Situation | Result |
|---|---|---|
| 1 | Offline, no on-device model | **Blocked.** Nothing is sent, nothing is queued for later. |
| 2 | Offline, Nano ready | On-device only. |
| 3 | Sensitive, Nano ready | On-device only. Nothing leaves the machine, so nothing is redacted. |
| 4 | Sensitive, no Nano | Cloud **after redaction** of every detected identifier, rehydrated locally. |
| 5 | Not sensitive, Nano ready, short | Prefer on-device (free, private, no round trip). |
| 6 | Not sensitive, long, or no Nano | Cloud. |
| 7 | Any error | The failure is surfaced with its real reason; the ledger records `0 characters sent` when the request never left. |

Sensitivity is `high` for checksum-valid identifiers (card, IBAN, national ID, secrets), `medium` for emails, phone numbers and addresses, `low` for names alone, and `none` when nothing matched **and** the on-device classifier stayed quiet.

## What it looks like when it works

| On-device, sensitive text | Cloud after redaction |
|---|---|
| ![Sensitive request handled entirely by Gemini Nano, 0 characters sent](screenshots/02-on-device.png) | ![Cloud request carrying placeholders only](screenshots/03-cloud-redacted.png) |

| The ledger: where did this run? | Offline, no model → refuses to send |
|---|---|
| ![Ledger with mixed on-device and cloud requests](screenshots/07-ledger.png) | ![Offline with no on-device model, run button disabled](screenshots/05-offline-blocked.png) |

More in [`screenshots/`](screenshots/): the empty page, a plain cloud request, offline-on-device, the mobile layout at 390px, and a close-up of the redaction preview.

## Try it

```bash
git clone https://github.com/afei8732-hub/veil-hybrid-ai.git
cd veil-hybrid-ai
npm ci
npm run dev          # http://127.0.0.1:5173
```

Without any configuration the app boots in **demo mode**: a permanent amber banner says so, and responses come from a small local extractive engine (it quotes your own sentences; it refuses to fake a translation). Detection, routing, redaction, rehydration and the ledger are the real implementations — only the model output is simulated, so you can click through every route with no Firebase project.

To use the real thing, add a Firebase web config and an App Check site key (see [HUMAN_STEPS.md](HUMAN_STEPS.md)):

```bash
cp .env.example .env    # fill in VITE_FIREBASE_* and VITE_APPCHECK_SITE_KEY
npm run dev
```

Demo-only query parameters, used by the screenshots and handy for judging:

| Parameter | Effect |
|---|---|
| `?demo=1` | Force demo mode even if `.env` is configured. |
| `?device=nano` / `download` / `none` | Simulate the on-device model state. |
| `?offline=1` | Simulate no network. |
| `?appcheckDebug=1` | Mint a Firebase App Check debug token (real mode, local only). |

## How the Firebase AI Logic integration works

All Firebase AI Logic code lives in [`src/ai/ai.ts`](src/ai/ai.ts); nothing else imports `firebase/ai`.

```ts
const ai = getAI(app, { backend: new GoogleAIBackend() });
const model = getGenerativeModel(ai, {
  mode: InferenceMode.ONLY_ON_DEVICE,   // or PREFER_ON_DEVICE / ONLY_IN_CLOUD
  inCloudParams: { model: 'gemini-3.5-flash-lite' },
});
const response = await model.generateContent(prompt);
response.inferenceSource;   // 'on_device' | 'in_cloud' — the UI never guesses
```

- **Modes map 1:1 onto the route.** `ON_DEVICE_ONLY` → `InferenceMode.ONLY_ON_DEVICE`, `PREFER_ON_DEVICE` → `InferenceMode.PREFER_ON_DEVICE`, `ONLY_IN_CLOUD` → `InferenceMode.ONLY_IN_CLOUD`. When the router says on-device, the cloud is not reachable by construction — there is no fallback that could leak.
- **The badge is the SDK's answer, not ours.** The result says `On-device` only when `response.inferenceSource === ON_DEVICE`; a `PREFER_ON_DEVICE` request that ended up in the cloud is labelled `Cloud` and its characters are counted as sent.
- **The model is downloaded on purpose.** `model.initializeDeviceModel(onProgress)` runs from the "Prepare on-device model" button (a user gesture), with a progress bar — so the first sensitive paste is not stuck behind a silent multi-minute download.
- **Capability is probed before it is promised.** A small check reports `ready` / `downloadable` / `unavailable`, and the header chip shows it. Veil never claims on-device when the browser cannot do it.
- **App Check is required, as Firebase AI Logic requires.** `initializeAppCheck` with a `ReCaptchaEnterpriseProvider` (Fraud Defense; reCAPTCHA Classic v3 can no longer be registered for new App Check apps), plus the documented `self.FIREBASE_APPCHECK_DEBUG_TOKEN` path (set from `.env` or `?appcheckDebug=1`) so judges can run locally without weakening production.
- **Remote Config tunes routing without a redeploy**: `on_device_max_chars`, `cloud_max_chars`, `cloud_model`, fetched with a 4s timeout and per-field fallback to the built-in defaults.

## Architecture

```
src/core/       pure, testable, no Firebase, no DOM
  pii.ts        detection + checksums (Luhn, IBAN mod-97, CN ID mod 11-2), redaction, rehydration
  router.ts     the decision table above (total function, no I/O)
  tasks.ts      the five prompts + the on-device classification prompt
  ledger.ts     localStorage receipt, capped at 100 entries
  engine.ts     classify -> detect -> route -> redact -> run -> rehydrate -> record
src/ai/         the only Firebase code
  ai.ts         init, App Check, runner, device probe, error copy
  classify.ts   Gemini Nano sensitivity pass (rejects any cloud answer)
  remote.ts     Remote Config thresholds with timeout + fallback
  demo.ts       the clearly-labelled ?demo=1 extractive runner
src/ui/         samples + styles
src/main.ts     composition: DOM wiring, live route preview, ledger, offline mode
scripts/        real headless screenshots + layout/contrast QA
```

The engine is deliberately boring: it takes a `Runner`, a device state, a clock and thresholds as arguments, so every route can be tested without a browser, a network or a model. That is how the failure modes below are proven rather than asserted.

## Verification

```bash
npm test          # 88 tests, 8 files, no network
npm run build     # tsc --noEmit && vite build  ->  dist/  (~146 kB JS, 47 kB gzip)
npm run screenshots   # headless Chromium, 9 PNGs, fails on console errors
npm run qa:layout     # fails on overflow, sub-11px text, or contrast below WCAG AA
```

The suite is opinionated about the things that would actually hurt a user:

- a sensitive prompt with Nano available produces **`charsSentOffDevice === 0`** and a prompt that still contains the raw email (it never needed redacting);
- the same prompt without Nano produces a cloud prompt that contains `[[EMAIL_1]]` and no real email, and the answer comes back with the email restored;
- an offline request with no on-device model **never calls the runner**;
- a classifier that throws does not break routing;
- a `PREFER_ON_DEVICE` request that lands in the cloud is recorded as cloud, not as on-device;
- the router's entire input space is enumerated (sensitivity × device × connectivity × length) and every cell has an answer;
- ledger entries survive a `localStorage` round trip, malformed entries are dropped, and the cap holds.

## Honest limits

- **Redaction is best-effort, not a guarantee.** It catches structured identifiers and a few name patterns; it cannot catch a free-text description of a person. What protects you is the default: sensitive text with a working on-device model never leaves.
- **The Nano classifier is a hint.** It can miss things (it is a small model) and it runs only when a model is present. The checksum gate is what the safety argument rests on.
- **Placeholder restoration is local.** Rehydration only happens in the browser, after the response arrives; the cloud never receives the mapping.
- **The demo runner is not a model.** It quotes sentences from your input. Any screenshot labelled demo is exactly that, and the banner says so.
- **No analytics, no server, no auth.** The ledger lives in `localStorage` and never leaves the device. There is intentionally no backend to breach.

## Privacy

Nothing is stored on a server, because there is no server. The only writes are `localStorage` keys (`veil.ledger.v1`, plus Firebase SDK internals). The Gemini Developer API backend is the only network destination, and it is reached only for requests the table above routes to the cloud. API keys are Firebase *web* config, which is public by design; they are never committed — `.env` is git-ignored and `.env.example` holds only empty placeholders.

## License

Apache-2.0 — see [LICENSE](LICENSE).
