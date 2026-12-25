// Tar imot prisene agenten har lest fra Tights.no, kontrollerer dem og lagrer dem i grenen «tights».
//   node scripts/agent-prices.mjs check   kontrollerer og skriver hvilke nye varer som trenger navn
//   node scripts/agent-prices.mjs push    kontrollerer og publiserer
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkInput } from '../core/agentPrices.js';

const REPO = 'https://github.com/CKoomen01/gymscreener.git';
const LIVE = 'https://ckoomen01.github.io/gymscreener/data/products.json';
const input = JSON.parse(await readFile(new URL('../.alert/tights-input.json', import.meta.url), 'utf8'));
const { errors, items } = checkInput(input);
if (errors.length) {
  console.error(`IKKE GODKJENT:\n${errors.join('\n')}`);
  process.exit(1);
}
const live = await (await fetch(LIVE, { signal: AbortSignal.timeout(30000) })).json();
const known = new Set(live.products.filter((p) => p.s === 'tights').map((p) => p.k.split(':')[1]));
// Navn som er lest før, huskes i grenen
let stored = {};
try {
  const res = await fetch('https://raw.githubusercontent.com/CKoomen01/gymscreener/tights/tights.json', { signal: AbortSignal.timeout(20000) });
  if (res.ok) stored = Object.fromEntries((await res.json()).items.filter((r) => r.n).map((r) => [r.id, r.n]));
} catch {
  /* første gang */
}
const unnamed = items.filter((r) => !known.has(r.id) && !r.n && !stored[r.id]).map((r) => r.id);
console.log(`Godkjent: ${items.length} varer, ${items.filter((r) => known.has(r.id)).length} kjente.`);
if (unnamed.length) console.log(`Nye varer uten navn (legg dem i "names"): ${unnamed.join(' ')}`);

if (process.argv[2] === 'push') {
  const dir = await mkdtemp(join(tmpdir(), 'tights-'));
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { stdio: ['ignore', 'pipe', 'inherit'] }).toString();
  try {
    git('init', '-q', '-b', 'tights');
    git('remote', 'add', 'origin', REPO);
    try {
      execFileSync('git', ['-C', dir, 'fetch', '-q', '--depth=1', 'origin', 'tights'], { stdio: 'ignore' });
      git('reset', '-q', '--hard', 'FETCH_HEAD');
    } catch {
      /* første gang */
    }
    const at = new Date().toISOString();
    const rows = items.map((r) => ({ ...r, ...(r.n || stored[r.id] ? { n: r.n || stored[r.id] } : {}) }));
    await writeFile(join(dir, 'tights.json'), JSON.stringify({ at, items: rows }));
    git('add', 'tights.json');
    git('-c', 'user.name=Gymscreener', '-c', 'user.email=gymscreener@users.noreply.github.com', 'commit', '-q', '-m', `Tights-priser ${at.slice(0, 10)}`);
    git('push', '-q', 'origin', 'tights');
    console.log(`Publisert ${rows.length} priser. De kommer på siden ved neste skann (innen 4 timer).`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
