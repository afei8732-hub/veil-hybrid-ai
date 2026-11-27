# Human steps

Status (2026-11-28): steps 1–5 are DONE (project id veil-hybrid-ai-e8f05, Spark plan, no billing; web app veil-web; AI Logic on Gemini Developer API; App Check registered with Fraud Defense / reCAPTCHA Enterprise because reCAPTCHA Classic v3 can no longer be registered for new App Check apps; debug token registered; App Check enforced for AI Logic; .env filled locally on the dev machine, git-ignored). A real cloud call via the debug token returned HTTP 200 from gemini-3.5-flash-lite with enforcement on. Remaining for lou: record the demo video and submit on Devpost.

Everything an agent could do is done: the code builds, 88 tests pass, screenshots
are captured, the repo is public and Apache-2.0. The items below need a browser,
a Google account, or a Chrome profile with Gemini Nano — they cannot be completed
from a headless container.

Plan for ~30 minutes. Nothing here requires a credit card; Veil runs on the
**Spark (free)** plan and never enables billing.

---

## 1. Create the Firebase project (5 min) — DONE

1. <https://console.firebase.google.com/> → **Add project** → name it e.g. `veil-hybrid-ai`.
2. Disable Google Analytics (not needed; fewer moving parts).
3. Confirm the plan is **Spark**. Do **not** upgrade to Blaze and do not attach a
   billing account — Veil uses no Cloud Functions, no Firestore, no Cloud Storage.

## 2. Register the web app (2 min) — DONE

1. Project settings → **Your apps** → **Web** (`</>`).
2. Nickname `veil-web`; no hosting needed to start.
3. Copy the `firebaseConfig` values into `.env` (see step 5).

## 3. Enable Firebase AI Logic (5 min) — DONE

1. In the console: **Build → AI Logic** → **Get started**.
2. Choose the **Gemini Developer API** backend (this is the free-tier path Veil
   is built for; `GoogleAIBackend` in `src/ai/ai.ts` matches it).
3. Nothing else to configure: model names come from the code
   (`gemini-3.5-flash-lite` for cloud, Gemini Nano on-device).

## 4. App Check — reCAPTCHA v3 (8 min) — DONE

Firebase AI Logic requires App Check. reCAPTCHA Classic v3 can no longer be
registered for new App Check apps, so this project uses **Fraud Defense
(reCAPTCHA Enterprise)** instead.

1. <https://console.cloud.google.com/security/recaptcha> → create a
   **reCAPTCHA Enterprise** key (the Fraud Defense site key), domains:
   `127.0.0.1`, `localhost`, plus your hosting domain if you deploy. Copy the
   **site key** (public, safe to put in `.env` as `VITE_APPCHECK_SITE_KEY`).
2. The code uses `ReCaptchaEnterpriseProvider` from `firebase/app-check` with that
   site key (see `src/ai/ai.ts`). Firebase console → **Security → App Check →
   Apps → veil-web → reCAPTCHA Enterprise** → paste the same site key.
3. For local runs, register a **debug token**: App Check → app → **Manage debug
   tokens** → **Add debug token** → paste a UUID (e.g. from `uuidgen`) and put it
   in `.env` as `VITE_APPCHECK_DEBUG_TOKEN`. Alternatively run with
   `?appcheckDebug=1`, which makes the SDK mint one and print it to the console —
   copy that value into the console if you use it more than once.
4. After one successful call, enable **Enforce** for AI Logic.

## 5. Fill in `.env` (2 min) — DONE

```bash
cd veil-hybrid-ai
cp .env.example .env
```

```dotenv
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=veil-hybrid-ai.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=veil-hybrid-ai
VITE_FIREBASE_STORAGE_BUCKET=veil-hybrid-ai.firebasestorage.app
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
VITE_APPCHECK_SITE_KEY=...
VITE_APPCHECK_DEBUG_TOKEN=...   # local only
```

`.env` is git-ignored. These are **public web config values**, not secrets — but
they are environment-specific, so they never go in the repo.

## 6. Run it in real mode (3 min)

```bash
npm ci
npm run dev        # http://127.0.0.1:5173
```

Expected on a Chrome 139+ desktop profile:

- Header chip **Gemini Nano** → `ready` or `downloadable` (not `unavailable`).
- **Prepare on-device model** downloads Nano with a progress bar (first run only,
  several hundred MB; needs a user gesture, which the button provides).
- Paste the clinic sample → gate says `sensitive · high` → **Run**.
  - Badge must read **On-device**, characters sent **0**, and the ledger row must
    say `on-device` with `0` characters.
  - Open **Inspect the exact prompt**: the email is still there, unredacted —
    correct, because nothing left the machine.
- To see the redaction path, open the same page in a Chrome profile without Nano
  (or a different browser) and run the client sample: badge **Cloud · redacted**,
  the inspected prompt contains `[[EMAIL_1]]`, `[[PHONE_1]]`, `[[IBAN_1]]` and no
  real values, and the answer comes back with them restored.

If a call fails, read the message: App Check misconfiguration surfaces as
`permission-denied`, a missing AI Logic enablement as `failed-precondition`.

## 7. Optional: Remote Config thresholds (3 min)

Firebase console → **Remote Config** → add parameters, then publish:

| Parameter | Type | Suggested value |
|---|---|---|
| `on_device_max_chars` | Number | `1200` |
| `cloud_max_chars` | Number | `6000` |
| `cloud_model` | String | `gemini-3.5-flash-lite` |

Reload the app; the footer chip changes from `remote config: default` to
`remote config: remote`. Veil falls back to the built-in values if the fetch fails
or takes longer than 4 seconds — it never blocks on this.

## 8. Optional: deploy (5 min)

Free static hosting, either one:

```bash
npm run build && npx firebase-tools deploy --only hosting   # firebase.json is committed
```

or GitHub Pages: repo **Settings → Pages → Source: GitHub Actions** and add a
Pages workflow that uploads `dist/`. The build already uses relative asset paths
(`base: './'`), so it works from a subdirectory. Add the deployed domain to both
the reCAPTCHA key and App Check.

## 9. Record the video (20 min)

Record the screen in Chrome on a profile that has **Gemini Nano** installed, so the
on-device beat is real; use `?device=none` in a second window for the redaction and
offline beats. Keep it **≤ 3 minutes**, upload to **YouTube and set visibility to
Public (公开)**. Deadline: **2026-11-30 22:00 Beijing time (14:00 UTC)**. Drop the
link into `SUBMISSION.md`.

## 10. Submit on Devpost (5 min)

Paste the fields from `SUBMISSION.md`, add the repo URL, the video URL and 3–5
screenshots from `screenshots/`. Devpost submission deadline: **2026-12-01 06:00
Beijing time (2026-11-30 14:00 PT)**.

---

## Checklist

- [x] Spark plan, no billing account attached
- [x] AI Logic enabled with the Gemini Developer API backend
- [x] App Check Fraud Defense / reCAPTCHA Enterprise registered and enforced
- [x] `.env` filled locally, never committed
- [x] `npm test` → 88 passed
- [ ] `npm run build` → `dist/` produced
- [ ] Real on-device run shows **On-device** and **0 characters**
- [ ] Real redacted run shows placeholders in the inspected prompt
- [ ] Video ≤ 2:50 uploaded and linked
- [ ] Devpost submission submitted before the deadline
