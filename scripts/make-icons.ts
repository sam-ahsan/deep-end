/**
 * Render the PNG app icons from apps/web/public/favicon.svg (headless Chromium, no extra deps).
 *   npx tsx scripts/make-icons.ts
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { ROOT } from './lib/paths.ts';

const PUBLIC = path.join(ROOT, 'apps/web/public');
// Full-bleed square: the OS applies its own corner mask.
const svg = readFileSync(path.join(PUBLIC, 'favicon.svg'), 'utf8').replace('rx="16"', 'rx="0"');
const b64 = Buffer.from(svg).toString('base64');

const browser = await chromium.launch();
const page = await browser.newPage();
for (const { file, size, inset } of [
  { file: 'icon-192.png', size: 192, inset: 0 },
  { file: 'icon-512.png', size: 512, inset: 0 },
  // Maskable icons must keep content inside the central 80% safe zone.
  { file: 'icon-maskable-512.png', size: 512, inset: 0.1 },
]) {
  await page.setViewportSize({ width: size, height: size });
  const pad = Math.round(size * inset);
  await page.setContent(
    `<body style="margin:0;background:linear-gradient(#2fb7c9,#071b30);width:${size}px;height:${size}px;display:grid;place-items:center">` +
      `<img src="data:image/svg+xml;base64,${b64}" style="width:${size - 2 * pad}px;height:${size - 2 * pad}px"></body>`,
  );
  await page.screenshot({ path: path.join(PUBLIC, file) });
  console.log(`✓ ${file}`);
}
await browser.close();
