// Stages the one native dependency (Koffi) for packaging, from the installed package and ONLY after its bytes match scripts/koffi-pin.json. Nothing is downloaded and nothing native is loaded here.
//   - the JavaScript wrapper (one CommonJS file, no native code) goes into the application as dist-electron/vendor/koffi/index.cjs (inside app.asar);
//   - the native module (Windows x64 only) goes next to the application, outside app.asar, as resources/koffi/win32_x64/koffi.node, where Koffi itself looks for it when it runs in Electron
//     (process.resourcesPath, https://koffi.dev/packaging). No asarUnpack and no electron-builder dependency collection are involved, so what is shipped is exactly what is listed here.
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** Reads the pin and checks the installed package against it. Throws with every difference listed. */
export async function verifyKoffiPackage({ packageDirectory, pinFile }) {
  const pin = JSON.parse(await readFile(pinFile, 'utf8'));
  const problems = [];
  let installed;
  try { installed = JSON.parse(await readFile(path.join(packageDirectory, 'package.json'), 'utf8')); } catch { throw new Error(`Koffi is not installed at ${packageDirectory}`); }
  if (installed.name !== pin.package || installed.version !== pin.version) problems.push(`the installed package is ${installed.name}@${installed.version}, the pin is ${pin.package}@${pin.version}`);
  if (installed.license !== pin.license) problems.push(`the installed licence is ${installed.license}, the pin says ${pin.license}`);
  for (const [relative, expected] of Object.entries(pin.files)) {
    let bytes;
    try { bytes = await readFile(path.join(packageDirectory, ...relative.split('/'))); } catch { problems.push(`${relative} is missing`); continue; }
    if (bytes.length !== expected.bytes) problems.push(`${relative} has ${bytes.length} bytes, the pin says ${expected.bytes}`);
    if (sha256(bytes) !== expected.sha256) problems.push(`${relative} does not match its pinned SHA-256`);
  }
  if (problems.length > 0) throw new Error(`Koffi does not match scripts/koffi-pin.json:\n  - ${problems.join('\n  - ')}`);
  return pin;
}

/**
 * @param {{ packageDirectory: string, pinFile: string, wrapperDirectory: string, nativeDirectory: string }} options
 *   wrapperDirectory: where index.cjs and the licence go (inside the application); nativeDirectory: the folder that becomes resources/koffi.
 */
export async function stageKoffi({ packageDirectory, pinFile, wrapperDirectory, nativeDirectory }) {
  const pin = await verifyKoffiPackage({ packageDirectory, pinFile });
  await rm(wrapperDirectory, { recursive: true, force: true });
  await rm(nativeDirectory, { recursive: true, force: true });
  await mkdir(wrapperDirectory, { recursive: true });
  await mkdir(path.join(nativeDirectory, 'win32_x64'), { recursive: true });
  await cp(path.join(packageDirectory, 'index.js'), path.join(wrapperDirectory, 'index.cjs'));
  await cp(path.join(packageDirectory, 'LICENSE.txt'), path.join(wrapperDirectory, 'LICENSE.txt'));
  await cp(path.join(packageDirectory, 'build', 'koffi', 'win32_x64', 'koffi.node'), path.join(nativeDirectory, 'win32_x64', 'koffi.node'));
  return pin;
}
