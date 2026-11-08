import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

// Used only by `dev-preview/` (a look at the interface with canned data, no desktop shell, no backend). Not used by the build or the packaging.
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
export default defineConfig({
  root: 'dev-preview',
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5180, strictPort: true, fs: { allow: ['..', '../../..'] } },
});
