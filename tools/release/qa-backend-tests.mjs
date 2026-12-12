// The backend test files of stage 5, run ONE AFTER THE OTHER (docs/RELEASE_GATE.md, stage 5).
//
// Why: `node --test` runs the files in parallel processes. With the game environment set they share one state folder (DS1TR_STATE_DIR), and the first files to need the fog world data
// ALL prepare it at the same time: the atomic install of one process then collides with another (WORLD_DATA_WRITE_FAILED, "Cannot install ..."). That race is between test PROCESSES; inside
// one backend process a concurrent request shares one run (adapters/worldData.ts, `pending`), and the application has one backend per user-data folder. Running the files sequentially against an
// EMPTY state folder keeps the real cold start (the first file that needs the data prepares it from nothing) without warming anything beforehand and without hiding a failure.
//
// Usage: node tools/release/qa-backend-tests.mjs   (cwd: the repository root; the build is `npm run pretest -w @ds1tr/backend`, run by the stage before this)
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** The arguments of `node` that run the files of the backend `test` script one at a time. Throws when the script is not the plain `node --test <files>` form (nothing is guessed). */
export function backendTestArguments(testScript) {
  const match = /^node --test ((?:\S+\.mjs\s*)+)$/u.exec(String(testScript).trim());
  if (!match) throw new Error('the backend "test" script is not of the form "node --test <files>"; the stage cannot run it sequentially');
  return ['--test', '--test-concurrency=1', ...match[1].trim().split(/\s+/u)];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const backend = path.join(root, 'apps', 'backend');
  const args = backendTestArguments(JSON.parse(readFileSync(path.join(backend, 'package.json'), 'utf8')).scripts.test);
  console.log(`backend tests, one file at a time (${args.length - 2} files), state folder ${process.env.DS1TR_STATE_DIR ?? '(default)'}`);
  const result = spawnSync(process.execPath, args, { cwd: backend, stdio: 'inherit', env: process.env });
  process.exit(result.status ?? 1);
}
