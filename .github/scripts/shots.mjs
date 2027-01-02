// Screenshots of the running app (documents already added by demo/build.ts), then checks
// the built demo page in a real browser: it must rank every sample search the way
// ChromaDB did.
//   node shots.mjs <app url> <demo url> <out dir>
import { chromium } from "playwright";
import axe from "axe-core";

const [base, demo, out] = process.argv.slice(2);
const browser = await chromium.launch();
const errors = [];

/** Fails on accessibility faults, and on a page wider than its window. */
const audit = async (p, name) => {
  await p.evaluate(axe.source);
  const { violations } = await p.evaluate(() => window.axe.run({ resultTypes: ["violations"] }));
  for (const v of violations) errors.push(`${name}: ${v.id} at ${v.nodes.map((n) => n.target).join(", ")}`);
  const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (over > 0) errors.push(`${name}: ${over}px wider than the window`);
};
const open = async (viewport) => (await browser.newContext({ viewport, bypassCSP: true })).newPage();

const page = await open({ width: 1280, height: 860 });
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(base);
await page.waitForFunction(() => document.body.dataset.ready === "1");
await page.locator("#question").fill("How long do refunds take?");
await page.getByRole("button", { name: "Search" }).click();
await page.locator("#results li").first().waitFor();
await page.screenshot({ path: `${out}/search.png` });
await audit(page, "app");
await page.setViewportSize({ width: 390, height: 844 });
await audit(page, "app on a phone");
await page.setViewportSize({ width: 1280, height: 860 });

await page.locator("#results li").first().getByRole("button").first().click();
await page.locator("#viewer").waitFor();
await page.waitForTimeout(600);
await page.locator("#viewer").screenshot({ path: `${out}/document.png` });

const d = await open({ width: 1280, height: 900 });
d.on("pageerror", (e) => errors.push(e.message));
await d.goto(demo);
await d.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 60_000 });
const parity = await d.evaluate(() => document.body.dataset.parity);
const [ok, total] = parity.split("/").map(Number);
if (ok !== total) throw new Error(`the page ranked ${parity} searches like ChromaDB`);
if (await d.evaluate(() => fetch("data.json").then((r) => r.json()).then((x) => !!x.model))) await d.locator("#answer .cite").first().waitFor();
await audit(d, "demo");
await d.screenshot({ path: `${out}/demo-answer.png` });
await d.getByRole("button", { name: "What is the capital of Peru?" }).click();
await d.getByText("so the model isn't asked").waitFor();
await d.screenshot({ path: `${out}/demo-no-answer.png` });
await d.getByRole("button", { name: "Warranty and repairs" }).click();
await d.locator("dialog[open]").waitFor();
await d.screenshot({ path: `${out}/demo-document.png` });
console.log(`demo page ranked ${parity} searches like ChromaDB`);

const phone = await open({ width: 390, height: 844 });
phone.on("pageerror", (e) => errors.push(e.message));
await phone.goto(demo);
await phone.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 60_000 });
await audit(phone, "demo on a phone");
await phone.screenshot({ path: `${out}/demo-phone.png` });
await d.keyboard.press("Escape");
await d.locator("#scores").scrollIntoViewIfNeeded();
await d.screenshot({ path: `${out}/demo-scores.png` });

await browser.close();
if (errors.length) { console.error(errors.join("\n")); process.exit(1); }
