import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { cloudflare } from '@cloudflare/vite-plugin';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // Runs the Worker, the Room Durable Object and local D1 inside the Vite dev server.
    cloudflare({
      configPath: '../worker/wrangler.jsonc',
      // Shared with `npm run content:sync`, so synced packs show up in dev.
      persistState: { path: '../../.wrangler/state' },
    }),
  ],
  server: { host: true },
});
