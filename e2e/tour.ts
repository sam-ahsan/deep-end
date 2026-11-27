/**
 * Screenshot tour for checking desktop/mobile parity by eye.
 *   npm run dev            # in another terminal
 *   npm run screens        # writes e2e/screenshots/<device>/*.png
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium, devices, webkit, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
const OUT = path.resolve('e2e/screenshots');

const targets: { name: string; engine: 'chromium' | 'webkit'; options: BrowserContextOptions }[] = [
  { name: 'iphone-15', engine: 'webkit', options: { ...devices['iPhone 15'] } },
  { name: 'pixel-7', engine: 'chromium', options: { ...devices['Pixel 7'] } },
  { name: 'ipad', engine: 'webkit', options: { ...devices['iPad (gen 7)'] } },
  { name: 'desktop-1280', engine: 'chromium', options: { viewport: { width: 1280, height: 800 } } },
  { name: 'desktop-1920', engine: 'chromium', options: { viewport: { width: 1920, height: 1080 } } },
];

async function shot(page: Page, dir: string, name: string) {
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: false });
  console.log(`  ✓ ${name}`);
}

async function tour(browser: Browser, name: string, options: BrowserContextOptions) {
  const dir = path.join(OUT, name);
  mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({ ...options, reducedMotion: 'no-preference' });
  const page = await ctx.newPage();
  console.log(name);

  await page.goto(BASE);
  await shot(page, dir, '01-home');
  await page.getByLabel('Your name').fill('Sam');
  await page.getByRole('button', { name: 'Create a room' }).click();
  await page.getByText('Invite your crew').waitFor();
  await shot(page, dir, '02-lobby-empty');

  for (const d of ['Hard', 'Easy', 'Normal']) {
    await page.getByRole('radio', { name: d }).click();
    await page.getByRole('button', { name: 'Add bot' }).click();
  }
  await page.getByRole('button', { name: 'Decrease Answer timer' }).click();
  await page.getByRole('button', { name: 'Decrease Answer timer' }).click();
  await page.getByText('4/8').waitFor();
  await shot(page, dir, '03-lobby-bots');

  await page.getByRole('button', { name: 'Start the dive' }).click();
  await page.getByText('Get your answer ready').waitFor();
  await shot(page, dir, '04-prompt');

  const input = page.locator('#answer');
  await input.waitFor({ timeout: 10_000 });
  await input.fill('durian');  // valid for fruit, invalid elsewhere → exercises Dispute
  await shot(page, dir, '05-answering');
  await page.getByRole('button', { name: 'Lock in' }).click();
  await page.getByRole('status').getByText('Locked in').waitFor();
  await shot(page, dir, '06-locked-in');

  await page.getByText(/sinks?$|Everyone fell|Nobody sank/).first().waitFor({ timeout: 40_000 });
  await shot(page, dir, '07-reveal');
  const dispute = page.getByRole('button', { name: 'Dispute', exact: true });
  if (await dispute.isVisible().catch(() => false)) {
    await dispute.click();
    await page.getByLabel('Note (optional)').fill('Tour test dispute');
    await shot(page, dir, '07b-dispute');
    await page.getByRole('button', { name: 'Send' }).click();
  }

  let ghostShot = false;
  for (let i = 0; i < 40; i++) {
    if (await page.getByText('How it went down').isVisible()) break;
    if (await input.isVisible().catch(() => false)) {
      const ghost = await page.getByText("You're a ghost").isVisible();
      await input.fill(ghost ? 'banana' : 'salak');
      if (ghost && !ghostShot) {
        await shot(page, dir, '08-ghost');
        ghostShot = true;
      }
      await page.getByRole('button', { name: ghost ? 'Haunt' : 'Lock in' }).click().catch(() => {});
    }
    await page.waitForTimeout(1500);
  }
  await page.getByText('How it went down').waitFor({ timeout: 60_000 });
  await shot(page, dir, '09-results');
  await page.getByRole('button', { name: /^1/ }).first().click().catch(() => {});
  await page.screenshot({ path: path.join(dir, '10-results-full.png'), fullPage: true });
  console.log('  ✓ 10-results-full');
  await page.goto(`${BASE}/admin`);
  await page.getByText(/open disputes|Disputed/).first().waitFor({ timeout: 10_000 }).catch(() => {});
  await shot(page, dir, '11-admin');
  await ctx.close();
}

const only = process.argv[2];
for (const t of targets.filter((x) => !only || x.name === only)) {
  const browser = await (t.engine === 'webkit' ? webkit : chromium).launch();
  try {
    await tour(browser, t.name, t.options);
  } catch (e) {
    console.error(`✗ ${t.name}:`, (e as Error).message);
  } finally {
    await browser.close();
  }
}
