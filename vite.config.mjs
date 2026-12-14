// Dev / preview server options. Extra host names allowed to reach the dev server (for example a home DDNS name) are
// read from vite.allowed-hosts.local.json (a JSON array; git-ignored, so personal host names stay out of the repo).
import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const local = new URL('./vite.allowed-hosts.local.json', import.meta.url);
const allowedHosts = existsSync(local) ? JSON.parse(readFileSync(local, 'utf8')) : [];

export default defineConfig({ server: { allowedHosts }, preview: { allowedHosts } });
