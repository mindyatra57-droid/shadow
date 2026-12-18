# Shadow — build spec from Dhairy

Order of work. Nothing already in the app is removed; these are additions.

## Shipped in this build
- Rebrand to Shadow: `brand.json` + `npm run brand`. Own appId, product name, data folder, installer name, so it installs alongside Jiwa.
- Wake word: **"Shadow"** alone (a greeting in front of it still works). No hello/hi/okay-only variants.
- About screen: his credit, then "Based on Jiwa, MIT licensed" with both original copyright lines and the full MIT text.
- Screenshots save to `Pictures/Shadow`.

## 1. Live screen reading (next)
Not one capture per step. While a task runs, frames stream at a low fixed rate into the model and the action stream streams against them, with a stop when the task ends or he interrupts.
- Default 1 FPS, 2 FPS while an action is in flight, 0.5 FPS when the screen is unchanged. An unchanged frame is never resent.
- Keep the per-step path as fallback when the stream drops or the provider rate-limits.
- Do not ship without measuring: success rate per task against the step path, and cost per task. Needs a provider key.

## 2. Live audio notes (after 1)
He is in a class, tells it to sit and listen, and gets notes as the class goes: one live session carrying audio and screen frames, a background notes writer that appends as it goes and snapshots the screen when the content looks like a slide or diagram.
- One document at the end, images embedded where they belong.
- Runs quietly: no narrating what it hears, never speaks over the class.
- Cost per minute: audio input about $0.005/min, screen at 1 FPS about $0.002/min, so roughly $0.007/min (~$0.42/hour) on Gemini 4 Live per Google's published pricing.

## 3. Latency
Fewer round trips before the first action; a faster default model; act on the first obvious step instead of waiting for a full plan.

## 4. Conservative screen reading
Read again before an irreversible click. When unsure, say what it thinks it sees instead of acting on the guess.

## 5. Voice emotion
Same voice. The voice layer takes an emotion parameter from the model and passes it to the speech engine, degrading to the current flat delivery when the provider ignores it. Target feel: a female-based friend, human mannerisms, not a machine reading.

## 6. Laptop abilities, in his order
- Draw and sketch for him.
- Manage WhatsApp calls and notifications that arrive on the laptop.
- Do his work end to end, A to Z, except what genuinely cannot be done.
Frame: a task runner that holds a sequence of steps with a check after each. `app/workflows.js` already models exactly that and is the place to extend. One app at a time, starting with installing an app and checking drives.

## 7. Offline
A "Download local model" option on the main screen; afterwards small tasks work with no internet (setting a task, writing to Google Calendar, ordinary conversation). Check `scripts/whisper.js` and `scripts/llama.js` first and reuse them.

## 8. Phone
Same abilities, plus answering a normal phone call and talking. Android build alongside Windows from the same code base.

## 9. Publish
README with the app name, full description, and Windows / Android / Mac sections with direct download links. Windows: a link that downloads the installer and installs and opens without extra steps. Include exact terminal steps and how to open a terminal. Keep the licence and both copyright lines.
