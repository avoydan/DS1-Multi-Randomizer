// The automated installation and uninstallation test of the Setup build. FOR A DISPOSABLE CI MACHINE ONLY (.github/workflows/release.yml): it installs the application for the current
// user at its real location, damages that installation on purpose and uninstalls it. It refuses to run anywhere but on a GitHub Actions runner; there is no switch that lets it run on a
// person's computer.
//
//   node tools/release/installer-ci-test.mjs
//
// It uses the Setup and the unpacked build of apps/desktop/release (what the packaging step just produced) and checks, one silent run after the other:
//   1. a first installation: exit code 0; every file of the unpacked build is in the program folder with the same bytes, plus only the uninstaller and its icon; the installation
//      entries of the registry name this version and this folder;
//   2. the normal update (the previous version's uninstaller starts): exit code 0, the same inventory, and a file the new version does not have is gone;
//   3. the previous uninstaller cannot be started (it is replaced by a file that is no program) and a stale file is in the folder:
//      a. a silent run WITHOUT consent stops with exit code 2 and changes nothing (the stale file, the damaged uninstaller and the registry entries are as they were);
//      b. a silent run WITH --accept-clean-reinstall ends with exit code 0, the inventory is exact (the stale file is gone), and no ".rollback" folder and no registry copy is left;
//   4. an earlier unfinished run (a ".rollback" folder exists) is never overwritten: even with consent the run stops with exit code 2 and both folders are untouched;
//   5. the uninstallation: exit code 0; the program folder, the installation entries and the shortcuts are gone; the user data folder is kept.
// Exit code 0 when every check passed, 1 otherwise. Every check is printed.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, rmdirSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_USER_DATA_NAME } from '../../apps/desktop/scripts/qaLaunchGate.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const CONSENT_SWITCH = '--accept-clean-reinstall';
/** What the installer adds to the files of the unpacked build. */
export const INSTALLER_OWN_FILES = (productName) => [`Uninstall ${productName}.exe`, 'uninstallerIcon.ico'];

/** Every file under a folder as { relative path (lower case, forward slashes): { bytes, sha256 } }. */
export function inventory(folder) {
  const files = {};
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else files[path.relative(folder, full).replace(/\\/gu, '/').toLowerCase()] = { bytes: statSync(full).size, sha256: createHash('sha256').update(readFileSync(full)).digest('hex') };
    }
  };
  walk(folder);
  return files;
}

/** The differences between an installed folder and the unpacked build: [] when the installation is exactly the build plus the installer's own files. */
export function inventoryProblems(expected, installed, ownFiles) {
  const own = new Set(ownFiles.map((name) => name.toLowerCase()));
  const problems = [];
  for (const [name, facts] of Object.entries(expected)) {
    if (!installed[name]) problems.push(`missing: ${name}`);
    else if (installed[name].bytes !== facts.bytes || installed[name].sha256 !== facts.sha256) problems.push(`different bytes: ${name}`);
  }
  for (const name of Object.keys(installed)) if (!expected[name] && !own.has(name)) problems.push(`not a file of this version: ${name}`);
  for (const name of own) if (name.endsWith('.exe') && !installed[name]) problems.push(`missing: ${name}`);
  return problems;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true') {
    console.error('REFUSED: this test installs, damages and uninstalls the application for the current user. It runs only on a GitHub Actions runner, never on a person\'s computer.');
    process.exit(2);
  }
  const desktop = path.join(root, 'apps', 'desktop');
  const version = JSON.parse(readFileSync(path.join(desktop, 'package.json'), 'utf8')).version;
  const config = readFileSync(path.join(desktop, 'electron-builder.yml'), 'utf8');
  const productName = /^productName:\s*(.+)$/mu.exec(config)[1].trim();
  const guid = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall';
  const setup = path.join(desktop, 'release', `DS1-Multi-Randomizer-${version}-Setup-x64.exe`);
  const unpacked = path.join(desktop, 'release', 'win-unpacked');
  const programFolder = path.join(process.env.LOCALAPPDATA, 'Programs', productName);
  const rollbackFolder = `${programFolder}.rollback`;
  const uninstaller = path.join(programFolder, `Uninstall ${productName}.exe`);
  const userData = path.join(process.env.APPDATA, DEFAULT_USER_DATA_NAME);
  const shortcuts = [path.join(process.env.USERPROFILE, 'Desktop', `${productName}.lnk`), path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', `${productName}.lnk`)];
  const own = INSTALLER_OWN_FILES(productName);

  let failed = 0; let count = 0;
  const check = (name, ok, detail = '') => { count += 1; if (!ok) failed += 1; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`); };
  // The arguments reach the program exactly as written (no quoting by Node): an NSIS uninstaller reads `_?=<folder>` only as the last, UNQUOTED argument, even when the folder has spaces.
  const run = (file, args) => { const result = spawnSync(file, args, { encoding: 'utf8', timeout: 900_000, windowsHide: true, windowsVerbatimArguments: true }); return result.error ? `error ${result.error.code ?? result.error.message}` : result.status; };
  const reg = (...args) => spawnSync(path.join(process.env.SystemRoot, 'System32', 'reg.exe'), args, { encoding: 'utf8', windowsHide: true });
  /** The uninstall entry of this application: the key under Uninstall whose DisplayName is the product name, or null. */
  const uninstallEntry = () => {
    const listing = reg('query', guid, '/s', '/f', productName, '/d', '/e').stdout ?? '';
    const key = listing.split(/\r?\n/u).find((line) => line.startsWith('HKEY_CURRENT_USER\\'));
    if (!key) return null;
    const values = reg('query', key.trim()).stdout ?? '';
    const value = (name) => new RegExp(`^\\s+${name}\\s+REG_SZ\\s+(.*)$`, 'mu').exec(values)?.[1].trim() ?? null;
    return { key: key.trim(), version: value('DisplayVersion'), uninstallString: value('UninstallString') };
  };
  const expected = inventory(unpacked);
  const exact = (name) => { const problems = inventoryProblems(expected, inventory(programFolder), own); check(name, problems.length === 0, problems.slice(0, 8).join('; ')); };
  const entryIsThisVersion = (name) => { const entry = uninstallEntry(); check(name, entry?.version === version && (entry.uninstallString ?? '').toLowerCase().includes(programFolder.toLowerCase()), JSON.stringify(entry)); };

  check('the Setup and the unpacked build of this packaging exist', existsSync(setup) && existsSync(unpacked) && Object.keys(expected).length > 50, `${Object.keys(expected).length} files`);
  check('the Setup is at a path without spaces (it is started with unquoted arguments)', !/\s/u.test(setup), setup);
  check('nothing of the application is installed before the test', !existsSync(programFolder) && uninstallEntry() === null && !existsSync(rollbackFolder));
  if (failed > 0) { console.log(`SUMMARY checks ${count} failed ${failed}`); process.exit(1); }
  // user data that an installation, an update and an uninstallation must all leave alone
  mkdirSync(path.join(userData, 'state'), { recursive: true });
  const marker = path.join(userData, 'state', 'installer-ci-marker.txt');
  writeFileSync(marker, 'user data of the installer test');

  // 1. a first installation
  check('1. first installation: exit code 0', run(setup, ['/S']) === 0);
  exact('1. first installation: the program folder is exactly the build plus the uninstaller');
  entryIsThisVersion('1. first installation: the uninstall entry names this version and this folder');

  // 2. the normal update: the previous version's own uninstaller starts
  const stale = path.join(programFolder, 'stale-from-an-older-version.dll');
  writeFileSync(stale, 'a file the new version does not have');
  check('2. normal update: exit code 0', run(setup, ['/S']) === 0);
  exact('2. normal update: the program folder is exactly the build (the stale file is gone)');
  entryIsThisVersion('2. normal update: the uninstall entry names this version and this folder');
  check('2. normal update: no rollback folder was made', !existsSync(rollbackFolder));

  // 3. the previous uninstaller cannot be started
  writeFileSync(stale, 'a file the new version does not have');
  writeFileSync(uninstaller, 'this is not a program');
  const before = inventory(programFolder);
  const entryBefore = JSON.stringify(uninstallEntry());
  check('3a. uninstaller cannot start, silent, no consent: exit code 2', run(setup, ['/S']) === 2);
  check('3a. nothing was changed in the program folder', JSON.stringify(inventory(programFolder)) === JSON.stringify(before));
  check('3a. the installation entries are as they were', JSON.stringify(uninstallEntry()) === entryBefore);
  check('3a. no rollback folder was made', !existsSync(rollbackFolder));
  check(`3b. uninstaller cannot start, silent, ${CONSENT_SWITCH}: exit code 0`, run(setup, ['/S', CONSENT_SWITCH]) === 0);
  exact('3b. the program folder is exactly the build: no file of the old installation is left');
  entryIsThisVersion('3b. the uninstall entry names this version and this folder');
  check('3b. the set-aside folder was deleted', !existsSync(rollbackFolder));
  check('3b. no registry copy is left', reg('query', 'HKCU\\Software', '/f', '.setup-rollback', '/k').stdout.split(/\r?\n/u).every((line) => !line.includes('.setup-rollback')));

  // 4. an earlier unfinished run is never overwritten
  mkdirSync(rollbackFolder);
  writeFileSync(path.join(rollbackFolder, 'kept-from-an-earlier-run.txt'), 'the previous version of an earlier, unfinished run');
  writeFileSync(uninstaller, 'this is not a program');
  const beforeFourth = inventory(programFolder);
  check('4. an existing rollback folder, with consent: exit code 2', run(setup, ['/S', CONSENT_SWITCH]) === 2);
  check('4. the program folder is untouched', JSON.stringify(inventory(programFolder)) === JSON.stringify(beforeFourth));
  check('4. the existing rollback folder is untouched', JSON.stringify(Object.keys(inventory(rollbackFolder))) === JSON.stringify(['kept-from-an-earlier-run.txt']));
  rmSync(path.join(rollbackFolder, 'kept-from-an-earlier-run.txt'));
  rmdirSync(rollbackFolder); // the folder itself, and only when it is empty
  check('4. after the folder is moved away, the same run succeeds: exit code 0', run(setup, ['/S', CONSENT_SWITCH]) === 0);
  exact('4. the program folder is exactly the build');

  // 5. the uninstallation (the uninstaller is run from a copy, as the installer itself runs it, so that it can remove its own folder)
  const copyFolder = mkdtempSync(path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), 'ds1tr-uninstall-'));
  const uninstallerCopy = path.join(copyFolder, 'uninstaller.exe');
  copyFileSync(uninstaller, uninstallerCopy);
  check('5. the copy of the uninstaller is at a path without spaces (it is started with unquoted arguments)', !/\s/u.test(uninstallerCopy), uninstallerCopy);
  check('5. uninstallation: exit code 0', run(uninstallerCopy, ['/S', '/currentuser', `_?=${programFolder}`]) === 0);
  check('5. the program folder is gone', !existsSync(programFolder), existsSync(programFolder) ? readdirSync(programFolder).slice(0, 8).join(', ') : '');
  check('5. the uninstall entry is gone', uninstallEntry() === null);
  check('5. the shortcuts are gone', shortcuts.every((file) => !existsSync(file)));
  check('5. the user data is kept', existsSync(marker) && readFileSync(marker, 'utf8') === 'user data of the installer test');
  check('5. no rollback folder is left', !existsSync(rollbackFolder));
  rmSync(uninstallerCopy, { force: true });

  console.log(`SUMMARY checks ${count} failed ${failed}`);
  process.exit(failed > 0 ? 1 : 0);
}
