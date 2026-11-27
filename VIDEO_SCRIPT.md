# Video script — Veil (2:45, hard limit 2:50)

Recording notes first, script below.

**Setup**

```bash
npm ci && npm run build && npm run dev
```

Open `http://127.0.0.1:5173/?demo=1&device=none` for shots 3 and 5, and
`http://127.0.0.1:5173/?demo=1&device=nano` for shots 2, 4 and 6. Demo mode
shows a permanent amber banner — keep it in frame, it is the honest thing to do.
If you have a Firebase project configured and Chrome with Gemini Nano, record
the same flow with `?device=nano` removed; the badge and the numbers are produced
by the app either way.

**Rules for the recording:** 1440×900 window, browser zoom 110%, cursor visible,
no dead air, no music needed. Read the narration at ~150 words per minute; the
timings below already assume that.

---

## 0:00 – 0:15 · The hook

*Screen: empty scratchpad, no text typed. Slow scroll from the wordmark to the gate.*

> Hybrid inference usually means "run on-device when you can, fall back to the cloud when you can't." That assumes both paths are interchangeable. For a patient's discharge summary, they are not. This is Veil: a scratchpad where the decision is about your data.

## 0:15 – 0:40 · The gate

*Screen: click the "Clinic follow-up" sample. The gate turns amber and lists person, address, phone, email.*

> I paste a clinic follow-up note. Before any model is called, Veil runs a local gate: regex plus real checksums — Luhn for card numbers, mod-97 for IBANs, mod 11-2 for Chinese national IDs. It found a name, an address, a phone number and an email. Sensitivity: high. The plan is stated up front, not in a settings menu.

## 0:40 – 1:05 · On-device, zero characters

*Screen: with `device=nano`, press "Prepare on-device model" briefly, then Run. Result panel: badge "On-device".*

> Gemini Nano is ready on this device, so the whole request stays here. Firebase AI Logic is called with `ONLY_ON_DEVICE` — the cloud is not a fallback in this mode, it is unreachable. The badge is not our claim: it is `response.inferenceSource`, reported by the SDK. Characters sent off-device: zero. Nothing was redacted, because nothing left.

## 1:05 – 1:30 · No Nano: redact, then cloud

*Screen: switch to `?device=none`. Load the "Client escalation" sample, click "Preview redaction", then Run.*

> Now the same policy on a machine without Nano. Veil will use the cloud, but only placeholders travel: email, phone and IBAN become `[[EMAIL_1]]`, `[[PHONE_1]]`, `[[IBAN_1]]`. The ledger counts the characters that actually went out — 726, not the full document. When the answer arrives, the real values are restored here in the browser. The cloud never saw them.

## 1:30 – 1:52 · The receipt

*Screen: scroll to the ledger, hover the tiles. `device=nano` page with several runs.*

> Every request writes one row: where it ran, latency, characters sent, placeholders. The tile above says what share of this session stayed on-device. This is the part most hybrid demos skip — not "we support on-device", but "here is what happened, request by request".

## 1:52 – 2:10 · The refusal

*Screen: `?device=none&offline=1`, paste the clinic note. The run button greys out; label reads "Nothing to send".*

> Offline with no on-device model, Veil refuses. Not "queued for later", not "will retry" — the run button is disabled and the reason is on screen. Refusing is a feature; a queue is a leak with extra steps.

## 2:10 – 2:28 · How it is built

*Screen: editor, `src/core/router.ts` then `src/ai/ai.ts`. Highlight the `InferenceMode` map.*

> The privacy logic is a pure function: no Firebase, no DOM, no clock. The routing mode maps one-to-one onto `InferenceMode` — on-device, prefer-on-device, only-in-cloud — and one file owns every SDK call, App Check included. That is what makes 88 offline tests able to cover every route, including the ones that must never send anything.

## 2:28 – 2:50 · Close

*Screen: back to the app, on-device result with the ledger visible.*

> Veil is Apache-2.0, TypeScript and Vite, no backend and no billing. It runs in demo mode with zero configuration, so you can click through every route right now. Paste anything — Veil decides where it may run, and shows you the receipt.

---

## Timing check

| Section | Duration | Running total |
|---|---|---|
| Hook | 0:15 | 0:15 |
| Gate | 0:25 | 0:40 |
| On-device | 0:25 | 1:05 |
| Redact → cloud | 0:25 | 1:30 |
| Ledger | 0:22 | 1:52 |
| Refusal | 0:18 | 2:10 |
| Architecture | 0:18 | 2:28 |
| Close | 0:22 | 2:50 |

Slack: the ledger and architecture beats can each lose five seconds without losing meaning, which keeps a comfortable margin under 2:50.

## Things to say only if they are true on the recording

- "Zero characters sent" — only when the badge reads **On-device**.
- "Nano is ready on this device" — only if the header chip says **ready**, not "downloadable".
- "The cloud only saw placeholders" — the inspect panel in the result card shows the exact prompt; open it on camera if there is time.
