# Majhi Vahi

Majhi Vahi is a working prototype of a WhatsApp-style bookkeeping assistant for kirana shops. The shopkeeper speaks, types or sends a bill photo. The bot repeats the entry back and saves it only after the shopkeeper says "Haan, sahi". Every evening it sends the day's hisaab.

**Live:** https://khushii200.github.io/majhi-vahi/ (open it in Chrome on any phone; use ⋮ → "Add to Home screen" to install it like an app).

The live site runs on GitHub Pages, which only serves files. Everything works there except reading bill photos, which needs the small server below. The online version tells you this and offers the sample bill. Each push to `main` redeploys automatically (`.github/workflows/deploy.yml`).

`old-prototype.html` is the first, plain-HTML version, kept for reference.

## What works for real

| Feature | How |
|---|---|
| 🎤 Voice notes | The mic records the audio, so it plays back like WhatsApp. At the same time, the browser's speech recognition writes down the words (Hindi, Marathi or English; pick under Menu → Awaaz ki bhasha). Works in **Chrome or Edge** (desktop and Android). |
| 📷 Bill reading | The photo goes to a small server, which asks Claude (`claude-opus-5-5`) to read the supplier, items, total and due date. Nothing is saved until you confirm. You can correct any field with "Badlo". |
| 📄 PDF statement | A real monthly PDF with totals, who owes what, supplier dues and every entry. |
| 🔔 Reminders | Opens WhatsApp with the reminder message filled in. The shopkeeper chooses the contact and presses send. |
| 🌙 8 pm summary | Sent automatically after 8 pm if there were entries that day. The ⋮ menu can send it now for demos. |
| ↩ Undo | "Galti hui? Hatao" under every saved entry. |
| 📱 Install | Can be added to a phone's home screen (PWA) and opens without internet. Bill reading needs internet. |

Understanding Hinglish, Hindi (Devanagari) and Marathi works offline in the browser; it doesn't call an AI. The rules are in `src/lib/parse.ts`, and `npm test` checks them.

All data stays in the browser's local storage. Use ⋮ → "Naya demo" to start over with the sample customers.

## Run it

You need Node.js 20 or newer.

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:5173 in Chrome.

To make bill reading work, copy `.env.example` to `.env` and add an Anthropic API key from console.anthropic.com:

```
ANTHROPIC_API_KEY=sk-ant-...
```

Without a key, everything else still works and the bot asks you to type the bill instead.

### On a phone

Browsers allow the mic only on `https://` or `localhost`. To try it on a phone, deploy it, or build and run the production server behind an https tunnel:

```bash
npm run build
```

```bash
npm start
```

`npm start` serves the app and the bill reader together on port 8787.

## Where things are

- `src/bot.ts`: what the bot says and when (confirm → save → undo, reports, reminders, bills)
- `src/lib/parse.ts`, `src/lib/text.ts`: understanding messages; Devanagari → Latin
- `src/lib/ledger.ts`: balances and the entry log
- `src/lib/useRecorder.ts`: mic recording and speech-to-text
- `src/lib/pdf.ts`: the monthly statement
- `server/index.ts`: bill reading with Claude (the API key stays here, never in the browser)
- `src/components/`: chat bubbles, composer, bottom sheets
