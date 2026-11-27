import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, type Page } from '@playwright/test';

/**
 * One valid answer per prompt (prompt text → label), read from the built packs,
 * so tests can force a known outcome whichever pack a prompt is drawn from.
 */
const VALID: Record<string, string> = (() => {
  const dir = path.resolve('content/packs');
  const map: Record<string, string> = {};
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const pack = JSON.parse(readFileSync(path.join(dir, file), 'utf8')) as { prompts: { text: string; answers: { label: string }[] }[] };
    for (const p of pack.prompts) map[p.text] = p.answers[0]!.label;
  }
  return map;
})();

export async function createRoom(page: Page, nickname: string): Promise<string> {
  await page.goto('/');
  await page.getByLabel('Your name').fill(nickname);
  await page.getByRole('button', { name: 'Create a room' }).click();
  await expect(page.getByText('Invite your crew')).toBeVisible();
  const code = new URL(page.url()).pathname.split('/').pop()!;
  expect(code).toMatch(/^[A-Z]{4}$/);
  return code;
}

export async function joinByLink(page: Page, code: string, nickname: string) {
  await page.goto(`/r/${code}`);
  await expect(page.getByText("You're invited")).toBeVisible();
  await page.getByLabel('Your name').fill(nickname);
  await page.getByRole('button', { name: 'Join the game' }).click();
  await expect(page.getByText(/Waiting for .* to start/)).toBeVisible();
}

export async function setTimer(page: Page, seconds: number) {
  const value = page.getByRole('group', { name: 'Answer timer' });
  for (let i = 0; i < 10; i++) {
    const current = Number((await value.textContent())?.match(/(\d+)s/)?.[1]);
    if (current === seconds) break;
    await page.getByRole('button', { name: current > seconds ? 'Decrease Answer timer' : 'Increase Answer timer' }).click();
    await expect(value).not.toContainText(`${current}s`); // wait for the server's echo before the next click
  }
  await expect(value).toContainText(`${seconds}s`);
}

/** Waits for the answer box, then answers validly or with gibberish. */
export async function answer(page: Page, kind: 'valid' | 'invalid') {
  const input = page.locator('#answer');
  await expect(input).toBeVisible({ timeout: 20_000 });
  const prompt = (await page.getByRole('heading', { level: 1 }).textContent())?.trim() ?? '';
  const text = kind === 'valid' ? VALID[prompt] : 'zzqxv';
  expect(text, `no valid answer known for prompt "${prompt}"`).toBeTruthy();
  await input.fill(text!);
  await input.press('Enter');
  // The last answer in skips straight to the reveal, so accept either.
  await expect(page.getByRole('status').getByText('Locked in').or(page.getByRole('list', { name: 'Answers, rarest first' }))).toBeVisible();
  return text!;
}
