// Loads sample documents through the API, then searches them in the page and saves screenshots.
// Usage: node shots.mjs <app-url> <docs.json> <out-dir>
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const [base, docsFile, out] = process.argv.slice(2);
for (const doc of JSON.parse(readFileSync(docsFile, 'utf8'))) {
  const r = await fetch(new URL('/api/documents', base), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(doc) });
  if (!r.ok) throw new Error(`add ${doc.title}: ${r.status} ${await r.text()}`);
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(base);

async function search(q, file) {
  await page.locator('#question').fill(q);
  await page.getByRole('button', { name: 'Search' }).click();
  await page.locator('#results li').first().waitFor();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/${file}`, fullPage: true });
}
await search('refund after 30 days', 'search-refund.png');
await search('how long does delivery take', 'search-delivery.png');

await browser.close();
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
