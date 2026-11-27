import { expect, test } from '@playwright/test';
import { answer, createRoom, setTimer } from './helpers.ts';

test('solo vs bots plays through to results, with ghost answers after sinking', async ({ page }) => {
  await createRoom(page, 'Solo');
  await page.getByRole('radio', { name: 'Easy' }).click();
  await page.getByRole('button', { name: 'Add bot' }).click();
  await page.getByRole('button', { name: 'Add bot' }).click();
  await expect(page.getByText('3/8')).toBeVisible();
  await setTimer(page, 10);
  await page.getByRole('button', { name: 'Start the dive' }).click();

  await answer(page, 'invalid');
  await expect(page.getByText(/sinks?$|Everyone fell/).first()).toBeVisible({ timeout: 30_000 });

  // Keep playing (as a ghost once sunk) until the match ends.
  const results = page.getByText('How it went down');
  for (let i = 0; i < 30 && !(await results.isVisible()); i++) {
    const input = page.locator('#answer');
    if (await input.isVisible()) {
      await input.fill('zzqxv');
      await input.press('Enter');
    }
    await page.waitForTimeout(1_000);
  }
  await expect(results).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Rematch' })).toBeVisible();
});
