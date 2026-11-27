import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const PACKS_DIR = path.join(ROOT, 'content/packs');
export const DRAFTS_DIR = path.join(ROOT, 'content/drafts');
export const REVIEWS_DIR = path.join(ROOT, 'content/reviews');
export const WRANGLER_CONFIG = path.join(ROOT, 'apps/worker/wrangler.jsonc');
