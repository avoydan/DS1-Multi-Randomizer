// Run by electron/spoilerKeyDpapi.test.mjs inside the REAL Electron main process (headless): the installation key through the real Windows DPAPI (`safeStorage`), no mock.
// Usage: electron spoilerKeyProbe.cjs <userData folder>. Prints one line: `PROBE <json>`.
const { app, safeStorage } = require('electron');
const { mkdir, readFile, readdir, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const userData = process.argv[process.argv.length - 1];
app.setPath('userData', userData);
app.whenReady().then(async () => {
  const { prepareInstallationKey, keyFileOf } = await import(pathToFileURL(path.join(__dirname, '..', 'dist-electron', 'spoilerKey.js')).href);
  const options = { safeStorage, keyFile: keyFileOf(userData) };
  const out = { available: safeStorage.isEncryptionAvailable() };
  try {
    const first = await prepareInstallationKey(options);
    const second = await prepareInstallationKey(options);
    const fileText = await readFile(options.keyFile, 'utf8');
    out.first = first.state; out.second = second.state;
    out.sameKey = Boolean(first.key && second.key && first.key.equals(second.key));
    out.keyBytes = first.key ? first.key.length : 0;
    out.fileHasKey = fileText.includes(first.key.toString('base64')) || fileText.includes(first.key.toString('hex')) || fileText.includes(first.key.toString('latin1'));
    out.fileFormat = JSON.parse(fileText).protection;
    // A tampered wrapped key must not open, and must never be replaced silently by "clean".
    const document = JSON.parse(fileText);
    const wrapped = Buffer.from(document.wrapped, 'base64'); wrapped[wrapped.length - 3] ^= 0xff; document.wrapped = wrapped.toString('base64');
    await writeFile(options.keyFile, JSON.stringify(document));
    const replaced = await prepareInstallationKey(options);
    out.replaced = replaced.state; out.replacedDifferent = Boolean(replaced.key && !replaced.key.equals(first.key));
    out.keptAside = (await readdir(path.dirname(options.keyFile))).some((name) => name.includes('.unreadable-'));
    // Garbage in the file (not JSON) is the same story.
    await writeFile(options.keyFile, 'not a key file');
    out.garbage = (await prepareInstallationKey(options)).state;
    // A wrapped key that is valid DPAPI data but not a 32-byte key is refused.
    await mkdir(path.dirname(options.keyFile), { recursive: true });
    await writeFile(options.keyFile, JSON.stringify({ format: 'ds1tr-installation-key', version: 1, wrapped: safeStorage.encryptString('short').toString('base64') }));
    out.shortKey = (await prepareInstallationKey(options)).state;
  } catch (error) { out.error = String(error); }
  console.log('PROBE ' + JSON.stringify(out));
  app.quit();
});
