// Screenshots of the running app (documents already added by demo/build.ts), then checks
// the built demo page in a real browser: it must rank every sample search the way
// ChromaDB did.
//   node shots.mjs <app url> <demo url> <out dir>
import { chromium } from "playwright";

const [base, demo, out] = process.argv.slice(2);
const browser = await chromium.launch();
const errors = [];

const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(base);
await page.waitForFunction(() => document.body.dataset.ready === "1");
await page.locator("#question").fill("How long do refunds take?");
await page.getByRole("button", { name: "Search" }).click();
await page.locator("#results li").first().waitFor();
await page.screenshot({ path: `${out}/search.png` });

await page.locator("#results li").first().getByRole("button").first().click();
await page.locator("#viewer").waitFor();
await page.waitForTimeout(600);
await page.locator("#viewer").screenshot({ path: `${out}/document.png` });

const d = await browser.newPage({ viewport: { width: 1280, height: 900 } });
d.on("pageerror", (e) => errors.push(e.message));
await d.goto(demo);
await d.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 60_000 });
const parity = await d.evaluate(() => document.body.dataset.parity);
const [ok, total] = parity.split("/").map(Number);
if (ok !== total) throw new Error(`the page ranked ${parity} searches like ChromaDB`);
await d.locator("#answer .cite").first().waitFor();
await d.screenshot({ path: `${out}/demo-answer.png` });
await d.getByRole("button", { name: "What is the capital of Peru?" }).click();
await d.getByText("so the model isn't asked").waitFor();
await d.screenshot({ path: `${out}/demo-no-answer.png` });
await d.getByRole("button", { name: "Warranty and repairs" }).click();
await d.locator("dialog[open]").waitFor();
await d.screenshot({ path: `${out}/demo-document.png` });
console.log(`demo page ranked ${parity} searches like ChromaDB`);

await browser.close();
if (errors.length) { console.error(errors.join("\n")); process.exit(1); }
