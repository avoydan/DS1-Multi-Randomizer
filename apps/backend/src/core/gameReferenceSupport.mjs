import { createHash } from 'node:crypto';
import { referenceContentId } from '../../dist/core/gameReference.js';
import { managedRoots } from '../../dist/core/gameState.js';

/** Shared builders of synthetic game builds and their references for the game-reference tests (no real game data). */
const sha = (value) => createHash('sha256').update(value).digest('hex');

export const exeV1 = 'exe-v1';
export const baseFiles = {
  'param/GameParam/GameParam.parambnd.dcx': 'param',
  'paramdef/paramdef.paramdefbnd.dcx': 'paramdef',
  'map/MapStudio/m10_00_00_00.msb': 'msb-a',
  'event/m10_00_00_00.emevd.dcx': 'event-a',
  'script/aiCommon.luabnd.dcx': 'lua',
  'sfx/FRPG_SfxBnd_CommonEffects.ffxbnd.dcx': 'ffx',
  'msg/ENGLISH/menu.msgbnd.dcx': 'menu',
};

/** A reference built from plain strings (the test stand-in for a real build). */
export function makeReference({ exe = exeV1, files = baseFiles, depots = [{ depotId: 1, manifestId: '100' }, { depotId: 2, manifestId: '200' }], generationCompatible = true, buildIds = ['1'] } = {}) {
  const data = Object.entries(files).map(([file, content]) => ({ path: file, size: Buffer.byteLength(content), sha256: sha(content) }));
  const executable = { path: 'DarkSoulsRemastered.exe', size: Buffer.byteLength(exe), sha256: sha(exe) };
  return { schemaVersion: 1, id: referenceContentId(executable, data), steamBuildIds: buildIds, depots, executable, managedRoots: [...managedRoots], files: data, generationCompatible };
}

export function observe({ exe = exeV1, files = baseFiles } = {}) {
  return { executable: { sha256: sha(exe) }, files: Object.entries(files).map(([file, content]) => ({ path: file, size: Buffer.byteLength(content), sha256: sha(content) })) };
}
