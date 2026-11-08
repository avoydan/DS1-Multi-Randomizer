import { closeSync, fsyncSync, mkdirSync, openSync, writeSync } from 'node:fs';
import path from 'node:path';

/**
 * The backend's side of the crash-resistant startup breadcrumbs (docs/STARTUP_DIAGNOSTICS.md); the desktop shell writes the same file in the same format
 * (`<userData>/logs/startup.log`, JSON lines, each line flushed to the disk and closed). Only active when the desktop shell passed DS1TR_USER_DATA. Records stages,
 * request durations of the heavy routes and child processes (name, pid, exit code): never paths of the game, settings, tokens or the environment. Never throws.
 */
export type BreadcrumbStatus = 'START' | 'DONE' | 'FAIL' | 'INFO';
export type BreadcrumbFields = Record<string, string | number | boolean | null | undefined>;

const startedAtMs = Date.now();
const file = process.env.DS1TR_USER_DATA ? path.join(process.env.DS1TR_USER_DATA, 'logs', 'startup.log') : null;
let prepared = false;

export function breadcrumb(phase: string, status: BreadcrumbStatus = 'INFO', fields: BreadcrumbFields = {}): void {
  if (!file) return;
  try {
    if (!prepared) { mkdirSync(path.dirname(file), { recursive: true }); prepared = true; }
    const line = JSON.stringify({ t: new Date().toISOString(), up: Date.now() - startedAtMs, pid: process.pid, c: 'backend', p: phase, s: status, ...fields });
    const handle = openSync(file, 'a');
    try { writeSync(handle, `${line}\n`); fsyncSync(handle); } finally { closeSync(handle); }
  } catch { /* never throw from a breadcrumb */ }
}

let requestCounter = 0;
/** START now, DONE (with the duration) when the returned function is called. Concurrent requests of the same route are told apart by `n`. */
export function trackRequest(route: string): () => void {
  const n = (requestCounter += 1);
  const began = Date.now();
  breadcrumb('REQUEST', 'START', { route, n });
  return () => breadcrumb('REQUEST', 'DONE', { route, n, ms: Date.now() - began });
}

/** Records the start, the pid and the exit of a child process of the backend. `child` is anything that has a pid and emits `close`. */
export function trackChild(name: string, child: { pid?: number; once: (event: 'close', listener: (code: number | null) => void) => unknown }): void {
  breadcrumb('CHILD_PROCESS', 'INFO', { name, event: 'spawned', childPid: child.pid ?? null });
  child.once('close', (code) => breadcrumb('CHILD_PROCESS', 'INFO', { name, event: 'exit', childPid: child.pid ?? null, code }));
}
