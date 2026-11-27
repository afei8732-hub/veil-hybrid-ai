# Devpost submission — Veil

Copy/paste fields for the `#BuildHybridAI 2026` submission form.

---

## Project name

Veil — a privacy-first AI scratchpad

## Elevator pitch (200 chars)

Hybrid inference that protects you, not just the uptime: Veil keeps sensitive text on-device with Gemini Nano, redacts before any cloud fallback, and logs where every request ran.

## One-line summary

Paste anything. Veil decides where it may run.

## Inspiration

Every hybrid AI demo shows the same thing: a badge that says "on-device" when the model is available and "cloud" when it is not. That is an availability story. But the reason people hesitate to paste a contract, a client email or a lab result into an AI tool is not latency — it is that they cannot tell who ends up reading it.

The moment you have both an on-device model and a cloud model in one SDK, you have a choice you did not have before, and that choice should be about the data, not about the network. So we built the app we wanted to use: a scratchpad where the sensitive path is the default, the cloud path is a last resort that carries placeholders, and the receipt is visible instead of buried in a privacy policy.

## What it does

1. You paste text (or load one of three fictional samples) and pick one of five tasks: summarize, rewrite politely, extract actions, explain jargon, translate.
2. A **local sensitivity gate** runs before anything else: regex plus real checksums (Luhn for cards, mod-97 for IBANs, mod 11-2 for Chinese national IDs) detects emails, phone numbers, addresses, secrets, keys and names — no network call, no model.
3. When Gemini Nano is available, an **on-device classification pass** adds what regex cannot see: health details, client-confidential context, people's names. Its verdict is shown, and it can only ever escalate sensitivity.
4. A **deterministic routing table** picks the path: sensitive text with Nano → on-device only (zero characters sent); sensitive without Nano → redact every identifier, send placeholders, rehydrate the answer locally; offline without Nano → refuse, and say so.
5. The result panel reports **where it actually ran** — read from `response.inferenceSource`, not inferred — plus characters sent off-device, latency, and the exact prompt the model saw. A **local ledger** keeps that receipt for the last 100 requests with a share-of-on-device tile, so you can see whether the promise holds over a session.

## How we built it

- **Firebase AI Logic** for both paths in one API: `getAI(app, { backend: new GoogleAIBackend() })`, `getGenerativeModel(ai, { mode: InferenceMode.ONLY_ON_DEVICE | PREFER_ON_DEVICE | ONLY_IN_CLOUD, inCloudParams: { model } })`, `generateContent()`, and `response.inferenceSource` as the source of truth. The router's three modes map 1:1 onto `InferenceMode`, so the cloud is not reachable when the route says on-device.
- **App Check** with a reCAPTCHA Enterprise (Fraud Defense) provider, plus the `FIREBASE_APPCHECK_DEBUG_TOKEN` path (env var or `?appcheckDebug=1`) so the app can be run locally without weakening production.
- **Gemini Nano for the classification pass** (`initializeDeviceModel` with download progress behind an explicit button) and a capability probe so the UI never promises on-device inference it cannot deliver.
- **Remote Config** for the routing thresholds (`on_device_max_chars`, `cloud_max_chars`, `cloud_model`) with a 4-second timeout and per-field fallback, so routing is tunable without a redeploy but never blocks boot.
- **TypeScript + Vite**, no framework, no backend, no auth. The privacy logic is a pure module (`src/core/`) that takes a runner, a device state, a clock and thresholds — which is why 88 tests can cover every route offline.
- **Playwright + headless Chromium** for the screenshots and for a layout/contrast QA script that fails on overflow, sub-11px text or text below WCAG AA.

## Challenges

- **Honest badging is hard.** It is tempting to label the result from the mode you asked for. We made the badge read `response.inferenceSource` instead, so a `PREFER_ON_DEVICE` request that lands in the cloud is labelled cloud and its characters are counted. One test exists purely to keep that honest.
- **"Sensitive" is not a regex.** Phone-format numbers pass Luhn about 10% of the time, so the card detector needed issuer-prefix and length checks on top of the checksum — the Chinese mobile number in our own sample was being classified as a card. Detection now combines checksums, prefixes, and context, and the on-device classifier escalates only upward.
- **Rehydration has to be forgiving.** Models reformat placeholders (`[[EMAIL_1]]` → `[[email_1]]`, `[EMAIL_1]`, `**[[EMAIL 1]]**`). Restoration tolerates those variants and never invents a value that was not in the mapping.
- **The refusal case.** Offline with no on-device model is the moment a lesser app silently queues the request. Veil blocks, greys out the run button, and writes `0 characters` to the ledger.
- **Judging without a Nano-capable profile.** Chrome's on-device model needs a recent desktop Chrome with the model downloaded, which a headless Linux container does not have — so a clearly-banner-labelled demo mode exists for screenshots and CI, and it refuses to fake a translation rather than pretending.

## Accomplishments we are proud of

- A routing table that is total and enumerated by a test (sensitivity × device × connectivity × length): every cell has exactly one answer.
- Zero-character on-device requests proven by assertion, not by a screenshot.
- Redaction that survives a round trip: the cloud prompt contains `[[EMAIL_1]]`, the answer comes back with the real email restored locally, and the ledger reports both numbers.
- 88 tests, 9 real headless screenshots, a build of ~47 kB gzipped, and no backend at all.

## What we learned

- The most valuable thing hybrid inference buys you is a *boundary*, and boundaries are only useful if they are visible and enforced in one place. Putting the decision in a pure function — and the SDK call in one file — made the privacy claim testable.
- On-device models are good at the fuzzy half of a classification (is this about a person's health?) and bad at the exact half (is this a valid IBAN?). The best design uses each for what it is good at.
- Debug App Check tokens are the difference between "judges can run it" and "judges can read the code".

## What's next

- Streaming responses with the same ledger accounting, so long cloud answers show partial tokens.
- A per-workspace ledger sync (opt-in, end-to-end encrypted) so a team can audit routing — deliberately not built yet, because "no backend" is currently the strongest privacy claim.
- Firefox/Safari fallback messaging driven by the same capability probe, and a "why was this redacted?" explainer per placeholder.
- Per-document redaction policies (e.g. keep dates, always redact amounts).

## Built with

TypeScript · Vite · Firebase AI Logic (`firebase/ai` 13.3.0) · Gemini Nano (on-device) · Gemini 3.5 Flash Lite (cloud) · Firebase App Check (reCAPTCHA Enterprise) · Firebase Remote Config · Vitest · Playwright · headless Chromium · localStorage

## Try it out

- **Public repository (Apache-2.0):** https://github.com/afei8732-hub/veil-hybrid-ai
- **Run locally:** `npm ci && npm run dev` → http://127.0.0.1:5173 (demo mode works with no configuration; the banner says so)
- **Real mode:** copy `.env.example` to `.env`, fill in the Firebase web config and an App Check reCAPTCHA Enterprise site key — see [HUMAN_STEPS.md](HUMAN_STEPS.md)
- **Screenshots:** [screenshots/](screenshots/) — captured by `npm run screenshots` in headless Chromium
- **Video:** [link to be added after recording] (script in [VIDEO_SCRIPT.md](VIDEO_SCRIPT.md))

## Notes for judges

- No billing is enabled anywhere: the project runs on the Spark plan, no Cloud Functions, no Firestore writes, no paid API calls.
- The repo contains no secrets. `.env` is git-ignored; `.env.example` lists empty placeholders only.
- `npm test` (88 tests) and `npm run build` pass from a clean clone; CI runs both on every push.
- Where a screenshot shows the demo banner, the model output is a local extractive stand-in — routing, detection, redaction, rehydration and the ledger are the real implementations in both modes.
