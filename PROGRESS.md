# Progress log

Project: **Veil — privacy-first AI scratchpad** (Firebase AI Logic hybrid inference)
Repo: https://github.com/afei8732-hub/veil-hybrid-ai (public, Apache-2.0)
Deadline: 2026-11-30 14:00 PT

Environment: Node 24.22.3 (`/opt/node24`), npm 11.19.1, Chromium 156, headless Linux
container (no Gemini Nano available locally — see BLOCKERS.md), `firebase@13.3.0`.

---

## M1 — scaffold + deterministic core · `deaa4c7`

Built the parts of Veil that must never depend on a model, so they can be proven
without a browser:

- Vite 7 + TypeScript 5.9 + Vitest 3 project, Apache-2.0 `LICENSE`, `.gitignore`,
  `.env.example` (empty placeholders only), `firebase.json`, npm scripts.
- `src/core/pii.ts` — detection with real validation: Luhn (cards, with issuer
  prefix and length checks on top), IBAN mod-97, Chinese national ID mod 11-2,
  emails, international and CN mobile numbers, AWS/GCP keys, bearer tokens,
  password assignments, English and Chinese addresses, titled and named persons.
  Placeholder minting (`[[EMAIL_1]]`), tolerant rehydration, fingerprinting.
- `src/core/router.ts` — the total routing table (offline-no-device, offline-
  on-device, sensitive-on-device, sensitive-redacted-cloud, prefer-on-device,
  cloud) plus Remote Config threshold parsing with per-field clamping.
- `src/core/tasks.ts` — five task prompts, the JSON classification prompt, and a
  forgiving parser for model answers.
- `src/core/ledger.ts` — capped 100-entry localStorage receipt with summary math.
- `src/core/engine.ts` — `executeRequest()`: classify → detect → route → redact →
  run → rehydrate → record.
- 63 tests across 5 files.

```
$ npm test
 Test Files  5 passed (5)
      Tests  63 passed (63)
```

Then created the public repo and pushed:

```
$ gh repo create afei8732-hub/veil-hybrid-ai --public --source . --remote origin --push
$ gh repo edit ... --description "…" --add-topic firebase --add-topic firebase-ai-logic ...
```

## M2 — Firebase AI Logic adapter · `7f1901a`

- `src/ai/ai.ts` — the only module that imports `firebase/ai`: app init, App Check
  (`ReCaptchaV3Provider` + `FIREBASE_APPCHECK_DEBUG_TOKEN` debug path), a
  `GoogleAIBackend`, and a `Runner` that maps `ON_DEVICE_ONLY` /
  `PREFER_ON_DEVICE` / `ONLY_IN_CLOUD` onto `InferenceMode` and returns
  `response.inferenceSource` with the text. Also `initializeDeviceModel()` with
  download progress, a capability probe, and error copy that names the real cause.
- `src/ai/classify.ts` — the on-device sensitivity pass; rejects any answer that
  came back from the cloud.
- `src/ai/remote.ts` — Remote Config thresholds with a 4s timeout and per-field
  fallback so boot never blocks.
- `src/ai/demo.ts` — the clearly-labelled `?demo=1` extractive runner used by
  screenshots and CI; it refuses to fake a translation.
- `src/firebase-config.ts` — the only reader of `VITE_*` values; reports which
  keys are missing instead of half-configuring.
- 25 new tests (88 total; config parsing, threshold fallback/timeout, demo runner
  behaviour, device simulation).

```
$ npm test
 Test Files  8 passed (8)
      Tests  88 passed (88)
```

## M3 — interface · `ade912e`

- One screen, no login: scratchpad, three fictional samples, five tasks, live
  sensitivity gate, redaction preview, result panel (badge from
  `inferenceSource`, characters sent off-device, latency, inspectable prompt),
  ledger with share-of-on-device tile, offline mode, copy to clipboard.
- Keyboard-friendly (fieldset/legend radio group, skip link, aria-live result),
  dark high-contrast theme, responsive from 390px.

```
$ npm run build
dist/index.html                  12.95 kB │ gzip:  3.40 kB
dist/assets/index-*.css          13.32 kB │ gzip:  3.70 kB
dist/assets/index-*.js          145.33 kB │ gzip: 46.76 kB
✓ built in 1.3s
```

## M4 — real screenshots + QA automation · `49f7d33`

- `scripts/screenshots.mjs` — builds, serves on 127.0.0.1, drives headless
  Chromium through nine states and fails on any console error or horizontal
  overflow. Output committed in `screenshots/`.
- `scripts/qa-layout.mjs` — fails on overflow, text below 11px, and contrast
  below WCAG AA when composited against semi-transparent cards; reports panel
  overlap. Current state: 22–25 text styles checked per viewport, lowest ratio
  5.54:1, zero failures.
- `.github/workflows/ci.yml` — typecheck, tests, build on every push.

```
$ npm run screenshots
  saved screenshots/01-empty.png … 09-redaction-preview.png
  badge: 'On-device'          offDevice: '0 characters'
  badge: 'Cloud · redacted'   offDevice: '726 characters'
  offline blocked: disabled = true | label = Nothing to send
  ledger rows: 7 | share: 57%
No console errors, no horizontal overflow.

$ npm run qa:layout
  desktop-empty: overflow 0px, 22 text styles, 0 tiny, 0 overlaps
  desktop-result: overflow 0px, 25 text styles, 0 tiny, 0 overlaps
  mobile: overflow 0px, 22 text styles, 0 tiny, 0 overlaps
Layout QA passed: no overflow, no tiny text, contrast within WCAG AA.
```

## M5 — documentation and submission pack

- `README.md`, `SUBMISSION.md` (Devpost fields), `VIDEO_SCRIPT.md` (2:45 with a
  timing table), `HUMAN_STEPS.md` (Firebase console + recording steps),
  `BLOCKERS.md`, `RULES_NOTES.md`, this file.
- CI badge added to the README; the workflow has run green on `main`.

```
$ gh run list --limit 3
completed  success  M5: documentation, submission pack and final verification  CI  main  23s
completed  success  M4: real headless screenshots plus layout/contrast QA …    CI  main  42s
```

- Final gate: `npm test` (88), `npm run build`, `npm run qa:layout`.

```
$ npm test        →  8 files / 88 tests passed
$ npm run build   →  ✓ built in 1.3s   (dist/ ~47 kB gzip JS)
```

---

## Follow-up commits after M5

| Commit | What |
|---|---|
| `e7e4e97` | CI badge in the README (workflow already green on `main`). |
| `3edf336` | `[hidden] { display: none !important }` — `.progress { display: flex }` was outranking the UA rule, so the download row painted on first load. Screenshots re-captured from the fixed build. |

## Decisions worth recording

| Decision | Why |
|---|---|
| Badge reads `response.inferenceSource`, not the requested mode | A `PREFER_ON_DEVICE` request can legitimately land in the cloud; labelling it "on-device" would be a lie the ledger would repeat. |
| On-device classification only runs when a model is present | It is an on-device pass; using the cloud to decide whether data may go to the cloud is circular. |
| Sensitive + no Nano → redact, never "ask the user later" | A queue is a leak with extra steps. The route happens now, deterministically. |
| Card detection is Luhn **plus** issuer prefix + length | Real failure: a `+86` mobile number passed Luhn (≈10% of 13-digit numbers do). |
| `firebase@13.3.0` pinned | `13.4.0` could not resolve `@firebase/app@0.16.7` from the registry available here; see BLOCKERS.md. |
| Demo mode exists and is banner-labelled | This container cannot run Gemini Nano, and judges may not have it downloaded; the demo proves the app, the banner prevents the claim. |
| No framework, no backend, no auth | The privacy claim is strongest when there is no server to trust, and the diff stays small enough to read. |

## What was verified vs. what needs a human

Verified in this environment: typecheck, 88 unit tests, production build,
nine headless screenshots, layout/contrast QA, ledger persistence across page
loads, demo-mode routing for all six routes, offline refusal, redaction and
rehydration round trip.

Requires a human with a Firebase project (see HUMAN_STEPS.md): a real Gemini
Nano run, a real cloud call, App Check enforcement, Remote Config values being
applied, and the Devpost video recording.
