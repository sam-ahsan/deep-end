import { expect, test } from '@playwright/test';
import { answer, createRoom, joinByLink, setTimer } from './helpers.ts';

test('two players: invite link, secret answers, reveal, results, back to lobby', async ({ browser }, info) => {
  const device = info.project.use;
  const host = await (await browser.newContext(device)).newPage();
  const guest = await (await browser.newContext(device)).newPage();

  const code = await createRoom(host, 'Hana');
  await joinByLink(guest, code, 'Gus');
  await expect(host.getByText('Gus')).toBeVisible();
  await setTimer(host, 10);
  await expect(guest.getByRole('group', { name: 'Answer timer' })).toContainText('10s'); // settings sync to guests

  await host.getByRole('button', { name: 'Start the dive' }).click();
  await expect(guest.getByText('Get your answer ready')).toBeVisible();

  const hostText = await answer(host, 'valid');
  // The guest must not see the host's answer before the reveal.
  await expect(guest.locator('#answer')).toBeVisible();
  // Visible text, word-bounded: short labels like "Box" also occur inside the page's CSS. Frame-level secrecy is covered by the worker tests.
  const escaped = hostText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  expect(await guest.locator('body').innerText()).not.toMatch(new RegExp(`\\b${escaped}\\b`, 'i'));
  await answer(guest, 'invalid');

  // Both submitted → reveal right away. Gibberish sinks; the valid answer survives and wins.
  for (const page of [host, guest]) {
    await expect(page.getByText('Gus sinks')).toBeVisible({ timeout: 20_000 });
  }
  await expect(guest.getByRole('button', { name: 'Dispute', exact: true })).toBeVisible();

  await expect(host.getByText('You stayed afloat!')).toBeVisible({ timeout: 20_000 });
  await expect(guest.getByText('Hana stays afloat!')).toBeVisible();
  await expect(guest.getByText(/Waiting for Hana/)).toBeVisible();

  await host.getByRole('button', { name: 'Back to lobby' }).click();
  for (const page of [host, guest]) await expect(page.getByText('Invite your crew')).toBeVisible();
});

test('guest reconnects after a reload and keeps their seat', async ({ browser }, info) => {
  const device = info.project.use;
  const host = await (await browser.newContext(device)).newPage();
  const guest = await (await browser.newContext(device)).newPage();
  const code = await createRoom(host, 'Hana');
  await joinByLink(guest, code, 'Gus');
  await guest.reload();
  await expect(guest.getByText(/Waiting for Hana/)).toBeVisible();
  await expect(host.getByRole('heading', { name: 'Players' })).toBeVisible();
  await expect(host.locator('li', { hasText: 'Gus' })).toHaveCount(1); // no duplicate seat
});
