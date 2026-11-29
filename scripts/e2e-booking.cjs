/* eslint-disable @typescript-eslint/no-require-imports -- plain Node script, CommonJS on purpose */
// End-to-end: a phone-sized browser books The Court on the LIVE backend, pays (uploads a receipt),
// then books a second slot and releases it. Uses Playwright preinstalled in the dev container.
// Run: npm run build && npx next start -p 3100, then node scripts/e2e-booking.cjs
// Leaves test bookings named "E2E Player" behind: delete them afterwards (see CLAUDE.md).
const { chromium } = require("playwright");
const path = require("path");

const BASE = process.env.BASE_URL || "http://localhost:" + (process.env.PORT || 3100); // BASE_URL=https://... to test the live site
const OUT = path.resolve(__dirname, "../docs/screenshots");
const RECEIPT = process.argv[2]; // path to a JPEG to upload

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const step = (msg) => console.log("•", msg);

  // 1. Booking page: pick a date ~10 days out, two back-to-back evening hours
  await page.goto(BASE + "/book");
  await page.getByRole("heading", { name: "1. Pick a date" }).waitFor({ timeout: 20000 });
  await page.locator('[aria-labelledby="pick-date"] button').nth(11).click();
  const slot7 = page.getByRole("button", { name: /^7:00 PM/ });
  await slot7.waitFor({ timeout: 20000 });
  await page.screenshot({ path: `${OUT}/m2-book-phone.png`, fullPage: true });
  await slot7.click();
  await page.getByRole("button", { name: /^8:00 PM/ }).click();
  step("selected: " + (await page.getByRole("region", { name: "Summary" }).locator("p").first().innerText()));

  await page.getByLabel("Full name").fill("E2E Player");
  await page.getByLabel("Mobile number").fill("0917 555 0199");
  await page.getByLabel("I'm a Powerhouse Gym member").check();
  await page.getByLabel(/Membership ID/).fill("PH-E2E");
  step("member total: " + (await page.getByRole("region", { name: "Summary" }).locator("p").first().innerText()));

  // 2. Turnstile (Cloudflare test key passes on its own), then hold
  const hold = page.getByRole("button", { name: "Hold my slot" });
  await hold.waitFor();
  await page.waitForFunction(() => !document.querySelector('button[type="submit"]')?.disabled, null, { timeout: 30000 });
  await hold.click();
  await page.waitForURL(/\/b\/TC-[2-9A-Z]{4}\?t=[0-9a-f]{64}$/, { timeout: 30000 });
  const url = page.url();
  step("booked -> " + url.replace(/t=.*/, "t=<token>"));

  // 3. Payment page: countdown, amount, upload
  await page.getByText("Pay within").waitFor();
  step("payment page shows: " + (await page.getByRole("heading", { name: /Scan and pay/ }).innerText()));
  await page.screenshot({ path: `${OUT}/m2-pay-phone.png`, fullPage: true });
  await page.getByLabel(/Reference number/).fill("E2E " + Date.now().toString().slice(-8));
  await page.getByLabel("Screenshot of your receipt").setInputFiles(RECEIPT);
  await page.waitForFunction(() => {
    const b = [...document.querySelectorAll("button")].find((x) => x.textContent.includes("Send receipt"));
    return b && !b.disabled;
  }, null, { timeout: 30000 });
  await page.getByRole("button", { name: "Send receipt" }).click();
  await page.getByRole("heading", { name: "Receipt received" }).waitFor({ timeout: 30000 });
  step("after upload: Receipt received");
  await page.screenshot({ path: `${OUT}/m2-received-phone.png`, fullPage: true });

  // 4. Second booking, then "I changed my mind"
  await page.goto(BASE + "/book");
  await page.getByRole("heading", { name: "1. Pick a date" }).waitFor({ timeout: 20000 });
  await page.locator('[aria-labelledby="pick-date"] button').nth(11).click();
  const taken = await page.getByRole("button", { name: /^7:00 PM/ }).innerText();
  step("7 PM on that day now shows: " + taken.replace("\n", " "));
  await page.getByRole("button", { name: /^10:00 AM/ }).click();
  await page.getByLabel("Full name").fill("E2E Player");
  await page.getByLabel("Mobile number").fill("0917 555 0198");
  await page.waitForFunction(() => !document.querySelector('button[type="submit"]')?.disabled, null, { timeout: 30000 });
  await page.getByRole("button", { name: "Hold my slot" }).click();
  await page.waitForURL(/\/b\/TC-/, { timeout: 30000 });
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: /release my slot/ }).click();
  await page.getByRole("heading", { name: "This hold has ended" }).waitFor({ timeout: 30000 });
  step("released -> This hold has ended");

  // 5. Wrong token shows a friendly error
  await page.goto(url.replace(/t=[0-9a-f]+/, "t=" + "0".repeat(64)));
  // (getByRole("alert") alone also matches Next.js's hidden route announcer, so match our text)
  const notFound = page.getByText("We couldn't find that booking");
  await notFound.waitFor({ timeout: 20000 });
  step("wrong token -> " + (await notFound.innerText()));

  // Read the header through the browser (Node's own fetch ignores the dev container's proxy)
  const policy = await page.evaluate(async (u) => (await fetch(u)).headers.get("referrer-policy"), url);
  step("Referrer-Policy on /b/: " + policy);
  console.log(errors.length ? "PAGE ERRORS: " + errors.join(" | ") : "no page errors");
  await browser.close();
})().catch((e) => { console.error("E2E FAILED:", e.message); process.exit(1); });
