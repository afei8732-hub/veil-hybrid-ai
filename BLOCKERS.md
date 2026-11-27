# Blockers and deviations

Everything below was hit while building this submission. Nothing here blocks the
deliverable that can be produced from a headless Linux container; each item says
what was done instead, so a judge can tell the difference between "not done" and
"not possible here".

## B1 — Hackathon rules page returned a different hackathon's rules

Fetching the rules/requirements page for `#BuildHybridAI 2026` returned content
titled **"Reddit's Game of the Day Hackathon"** — the page loaded, but its title
and body did not match the event, and the expected `Judging Criteria` section was
not present. Reloading produced the same mismatch (twice, same result), so per
the reporting rule this is recorded rather than retried again.

**Impact:** the judging criteria and the deliverable list used in this repo come
from the task brief, not from a scraped rules page. If the real event page differs
(e.g. a required field we did not fill), the shortfall is a documentation issue,
not a missing feature.

**Mitigation:** `RULES_NOTES.md` lists every rule this build was held to, with the
place it is satisfied, so a reviewer can check compliance directly.

## B2 — `firebase@13.4.0` could not be installed

`npm i firebase@13.4.0` failed to resolve `@firebase/app@0.16.7`, which the
registry mirror available in this container does not carry (the AI sub-package
pinned it exactly). `firebase@13.3.0` installs cleanly (`@firebase/ai@3.1.0`,
`@firebase/app@0.16.6`) and exposes everything used here: `getAI`,
`GoogleAIBackend`, `InferenceMode`, `InferenceSource`, `initializeDeviceModel`,
`initializeAppCheck`, `ReCaptchaV3Provider`, Remote Config.

**Impact:** the pinned version is 13.3.0, not the newest. Nothing in the code
depends on a 13.4-only API.

**Mitigation:** the dependency is pinned exactly (`"firebase": "13.3.0"`) so a
clean clone builds reproducibly; bumping it is a one-line change once the mirror
carries the newer transitive package.

## B3 — No Gemini Nano in this environment

Gemini Nano requires a recent desktop Chrome with the model downloaded. This
container has Chromium 156 with no Google account, no updater, and no model
download path, so `LanguageModel.availability()` reports unavailable and no real
on-device inference can be performed here. There is also no Firebase project
(no credentials, and creating one requires an interactive Google account), so no
real cloud call either.

**Impact:** the screenshots and the "click through it now" experience use
`?demo=1`, which answers with a local extractive engine and shows a permanent
amber banner saying exactly that. Routing, detection, redaction, rehydration,
ledger accounting, offline refusal and App Check wiring are the real
implementations in both modes; only the model output is a stand-in.

**Mitigation:** `HUMAN_STEPS.md` §6 lists the exact observations a human must make
in real mode (badge `On-device`, `0 characters`, placeholders in the inspected
prompt), and the demo runner deliberately refuses to fake a translation rather
than produce plausible-looking text that no model generated.

## B4 — Video must be recorded by a human

Recording needs a browser window, a microphone and a YouTube upload. The script
is written to the second (`VIDEO_SCRIPT.md`, 2:45 with a timing table) and every
shot lists the URL to open, but the recording itself and the Devpost upload are
human steps.

## B5 — Deployment is not performed

Deploying to Firebase Hosting or GitHub Pages would publish a build tied to a
Firebase project that does not exist yet, and enabling Pages requires repository
admin permissions via the web UI. `firebase.json` and the relative-path build
(`base: './'`) are committed so either deployment is a single command once a
human adds the project (`HUMAN_STEPS.md` §8).

## Non-blockers worth noting

- **Remote Config is untested against a live project.** The timeout/fallback
  behaviour is covered by tests with a mocked SDK; the live fetch needs B3's
  Firebase project.
- **Card detection needed two fixes** found by tests, not by review: a
  `+86 1…` mobile number passes Luhn about 10% of the time (fixed with issuer
  prefix + length checks), and the "named person" pattern matched lowercase
  words because of an `/i` flag ("from the beta" became a person). Both are
  covered by regression tests.
- **`gh repo view --json topics` is not a field** in this `gh` version;
  `repositoryTopics` is. The repo topics were verified with the correct field.
