// Felles for skriptene som kjører etter skannet: Gemini-kall og e-post via Gmail.
import { readFile } from 'node:fs/promises';

export const SITE = 'https://ckoomen01.github.io/gymscreener/';
export const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 Gymscreener/1.0 (prissammenligning)';
const GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta';
const MODELS = ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-2.5-flash-lite', 'gemini-3.8-flash', 'gemini-flash-latest', 'gemini-2.5-flash'];

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const kr = (n) => `${Math.round(n).toLocaleString('nb-NO')} kr`;
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

// Spør Gemini om et JSON-svar. Gir null når ingen modell svarer (kvote brukt opp eller feil).
const dead = new Set();
export async function askGemini(prompt, schema, key) {
  for (const model of MODELS) {
    if (dead.has(model)) continue;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const res = await fetch(`${GEMINI_API}/models/${model}:generateContent`, {
          method: 'POST',
          headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: schema } }),
          signal: AbortSignal.timeout(60000),
        });
        if (res.status === 404 || res.status === 400) {
          dead.add(model);
          break;
        }
        if (!res.ok) {
          console.warn(`  ${model} (forsøk ${attempt}): HTTP ${res.status}`);
          if (attempt === 2) dead.add(model);
          await sleep(5000 * attempt);
          continue;
        }
        const data = await res.json();
        return JSON.parse((data.candidates?.[0]?.content?.parts || []).filter((x) => x.text && !x.thought).map((x) => x.text).join(''));
      } catch (e) {
        console.warn(`  ${model} (forsøk ${attempt}): ${e.message}`);
      }
    }
  }
  return null;
}

export const mailReady = () => !!(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD && process.env.ALERT_TO);

export async function sendMail(subject, html, text) {
  const { GMAIL_USER, GMAIL_APP_PASSWORD, ALERT_TO } = process.env;
  const { default: nodemailer } = await import('nodemailer');
  const tx = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD } });
  await tx.sendMail({ from: `Gymscreener <${GMAIL_USER}>`, to: ALERT_TO, subject, text, html });
}
