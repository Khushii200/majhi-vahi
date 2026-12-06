/* Small server: reads bill photos with Claude, and in production also serves the built app.
   The API key stays here, never in the browser. */
import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';

const PORT = Number(process.env.PORT ?? 8787);
const app = express();
app.use(express.json({ limit: '12mb' }));

// Created on first use, so the app still starts without a key (bill reading then says so).
let client: Anthropic | null = null;

const BillSchema = z.object({
  is_bill: z.boolean(),
  supplier: z.string().nullable(),
  bill_date: z.string().nullable(),
  due_date: z.string().nullable(),
  items: z.array(z.object({ name: z.string(), qty: z.string().nullable(), amount: z.number().nullable() })),
  total: z.number().nullable(),
});

const SYSTEM = `You read photos of supplier bills for small Indian kirana shops. Bills may be printed or handwritten, in English, Hindi or Marathi, and photographed on a phone at an angle.

Return:
- is_bill: false if the photo is not a bill, invoice, challan or estimate.
- supplier: the seller's business name as written at the top (not the buyer, not the city). Write it in Latin letters.
- bill_date and due_date as YYYY-MM-DD. due_date only if the bill states a payment date or credit period (e.g. "15 days" from bill_date); otherwise null. Never guess.
- items: each line item with a short name in Latin letters, the quantity as written, and the line amount in rupees.
- total: the final payable amount in rupees (grand total after tax and discount). If no total is written, add up the line amounts. Null only if the amounts cannot be read.
Use null for anything you cannot read clearly rather than guessing.`;

app.post('/api/read-bill', async (req, res) => {
  const { image, mediaType } = req.body ?? {};
  if (typeof image !== 'string' || !['image/jpeg', 'image/png', 'image/webp'].includes(mediaType)) {
    res.status(400).json({ error: 'bad_request' });
    return;
  }
  try {
    client ??= new Anthropic();
    const response = await client.beta.messages.parse({
      model: 'claude-opus-5-5',
      // If the main model declines, the API retries on a fallback model inside the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      max_tokens: 4000,
      system: SYSTEM,
      output_config: { effort: 'low', format: betaZodOutputFormat(BillSchema) },
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
          { type: 'text', text: `Read this bill. Today is ${new Date().toISOString().slice(0, 10)}.` },
        ],
      }],
    });
    if (response.stop_reason === 'refusal' || !response.parsed_output) {
      res.status(422).json({ error: 'unreadable' });
      return;
    }
    res.json(response.parsed_output);
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError || (err instanceof Error && /api key|credentials|authentication/i.test(err.message) && !(err instanceof Anthropic.APIError))) {
      res.status(503).json({ error: 'no_key' });
    } else if (err instanceof Anthropic.RateLimitError) {
      res.status(429).json({ error: 'busy' });
    } else {
      console.error('read-bill failed:', err);
      res.status(502).json({ error: 'server' });
    }
  }
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.listen(PORT, () => console.log(`Majhi Vahi server on http://localhost:${PORT}`));
