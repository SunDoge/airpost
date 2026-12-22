import { mkdir, writeFile } from 'node:fs/promises';

// Workers Builds runs its preview/deploy command from the repository root.
// Redirect Wrangler to the API config without moving local D1 state or secrets.
if (process.env.WORKERS_CI === '1') {
  const dir = new URL('../.wrangler/deploy/', import.meta.url);
  await mkdir(dir, { recursive: true });
  await writeFile(
    new URL('config.json', dir),
    JSON.stringify({ configPath: '../../apps/api/wrangler.jsonc' }),
  );
}
