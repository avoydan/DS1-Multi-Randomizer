// Prints the GitHub repository the releases are published to, as "owner/repo", from the `publish` block of apps/desktop/electron-builder.yml. The release workflow compares it
// with the repository it is about to upload to and refuses to continue when they differ; it exits with 1 while the owner is still the placeholder. The application itself
// has no update check and does not read this value (docs/DECISIONS.md, 2026-12-08).
//
//   node tools/release/update-source.mjs
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { repositoryRoot } from './release-lib.mjs';
import { isConfiguredSource, parseBuilderPublish } from './update-lib.mjs';

const source = parseBuilderPublish(await readFile(path.join(repositoryRoot, 'apps', 'desktop', 'electron-builder.yml'), 'utf8')) ?? {};
if (!isConfiguredSource(source)) {
  console.error(`The release repository is not set (owner "${source.owner}"): write the owner and the repository of the public releases into the publish block of apps/desktop/electron-builder.yml first.`);
  process.exit(1);
}
console.log(`${source.owner}/${source.repo}`);
