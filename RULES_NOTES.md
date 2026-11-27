# Rules notes — what this build is held to, and where each rule is satisfied

Written because the event's rules page could not be read reliably (see
BLOCKERS.md B1). The constraints below come from the task brief; each one is
checked against the repository rather than asserted.

## Free tier only — Spark plan, no billing

- No Cloud Functions, no Firestore, no Cloud Storage, no Cloud Run: the app is a
  static bundle (`dist/`) plus Firebase AI Logic and Remote Config.
- The backend used is the **Gemini Developer API** (`GoogleAIBackend`) — the
  free-tier path — not Vertex AI with a billing account.
- `firebase.json` configures hosting only. Nothing in the repo calls a paid API.
- No billing account is required to run, build, test or screenshot this repo.

Where: `src/ai/ai.ts` (`GoogleAIBackend`), `firebase.json`, `README.md` §Try it.

## No secrets committed

- `.env` is git-ignored (`.gitignore`), `.env.example` contains only empty keys
  and comments.
- The only credential-shaped strings in the repo are **test fixtures** that are
  obviously fake: `AIzaSyTESTKEY`, `6Lc-test-site-key`,
  `daniel.okafor@meridian.example`, `DE89 3704 0044 0532 0130 00` (a published
  IBAN example), `4242 4242 4242 4242` (a standard test card). None of them is a
  live credential; each exists to exercise a checksum or a regex.
- No service-account JSON, no private keys, no App Check debug token from a real
  project. The debug-token path reads it from `.env` or `?appcheckDebug=1` at
  runtime.

Where: `.gitignore`, `.env.example`, `src/firebase-config.test.ts`,
`src/core/pii.test.ts`, `src/core/engine.test.ts`.

## Firebase AI Logic is imported and actually called

- `firebase/ai` is imported in exactly one module (`src/ai/ai.ts`) and the call
  chain is live in real mode: `getAI` → `getGenerativeModel` → `generateContent`,
  with `initializeDeviceModel` behind the preparation button.
- The screenshots are taken in demo mode, which does **not** claim a model call —
  a permanent banner states that responses are generated locally. Real mode is
  wired and documented, and cannot be exercised from this container (BLOCKERS B3).

Where: `src/ai/ai.ts`, `src/main.ts`, `README.md` §How the Firebase AI Logic
integration works.

## App Check required, with a debug-token path

- `initializeAppCheck` with `ReCaptchaV3Provider` runs before any model call.
- The documented debug path is supported both ways: `VITE_APPCHECK_DEBUG_TOKEN`
  and `?appcheckDebug=1` (sets `self.FIREBASE_APPCHECK_DEBUG_TOKEN` *before*
  `initializeAppCheck`, which is the ordering the SDK requires).
- A failed App Check handshake surfaces as the real `permission-denied` reason
  instead of a generic error.

Where: `src/ai/ai.ts` (`armAppCheckDebugToken`, `initFirebase`),
`HUMAN_STEPS.md` §4.

## Chrome web app, English text, original work

- Web app built with Vite + TypeScript, verified in headless Chromium; no native
  or mobile targets.
- All UI copy, docs, prompts and code comments are in English.
- Every file in this repo was written for this submission: no vendored project,
  no copied theme, no scraped dataset. The only third-party runtime code is
  `firebase` (Apache-2.0) and its transitive packages; dev tooling is Vite,
  TypeScript, Vitest and Playwright.

## Apache-2.0, detectable

- `LICENSE` is the verbatim Apache License 2.0 text (202 lines), `package.json`
  declares `"license": "Apache-2.0"`, and GitHub reports the repo as
  `Apache License 2.0` (checked with `gh repo view --json licenseInfo`).

## Public repository, source + instructions

- Public at <https://github.com/afei8732-hub/veil-hybrid-ai>, default branch
  `main`, history per milestone (`M1`…`M5`).
- Instructions: `README.md` (setup, demo parameters, architecture, limits),
  `HUMAN_STEPS.md` (Firebase console, App Check, Remote Config, deploy),
  `PROGRESS.md` (what was verified, with command output).

## Local-only servers, stopped afterwards

- Dev and preview servers bind `127.0.0.1` only
  (`vite.config.ts` server.host, `package.json` preview script,
  `scripts/*.mjs` preview config).
- Every script closes its server and browser in a `finally` block; no process is
  left listening after `npm run screenshots`, `npm run qa:layout` or `npm test`.
- No other project directory, service or repository was touched.

## Deliverables

| Deliverable | Where |
|---|---|
| Clean build | `npm run build` → `dist/`, ~47 kB gzip JS |
| Real unit tests (≥ 20) | 88 tests in 8 files (`npm test`) |
| README | `README.md` |
| Devpost fields | `SUBMISSION.md` |
| Video script ≤ 2:50 | `VIDEO_SCRIPT.md` (2:45) |
| Real screenshots | `screenshots/*.png` (9, headless Chromium) |
| Progress log | `PROGRESS.md` |
| Human steps | `HUMAN_STEPS.md` |
| Blockers | `BLOCKERS.md` |

## Judging-criteria mapping (assumed, since the rules page was unreadable)

| Criterion | Evidence |
|---|---|
| Use of hybrid inference, not as a checkbox | The route is the product: a total decision table, on-device classification, redaction-before-cloud, offline refusal. |
| Technical implementation | Pure core with 88 offline tests, one file owning the SDK, App Check debug path, Remote Config with timeout, typed end to end. |
| Real-world usefulness | The three samples are everyday knowledge work: a clinic follow-up, a client escalation, product notes. |
| Privacy design | `0 characters` proven by assertion on the on-device path; injected placeholders visible in the inspect panel; ledger as receipt. |
| Polish | Live gate, redaction preview, ledger tiles, mobile layout, WCAG AA contrast checked by a script. |
| Originality | "Where did this run" is treated as a first-class artifact rather than a privacy-policy sentence. |
