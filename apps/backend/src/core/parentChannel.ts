/**
 * The private channel between the backend and the desktop shell that started it (docs/ARCHITECTURE.md).
 *
 * The packaged shell hosts the backend in an Electron utility process: the channel is `process.parentPort`, and a message arrives wrapped in an event (`event.data`). A backend started as a
 * plain Node child with an IPC channel has that channel on `process` itself. A backend with neither (development, `npm start`, most tests) has no shell: the returned object then has no
 * `send`, which is how `awaitKeyHandoff` tells.
 *
 * The parent port delivers nothing until the first `message` listener is added and keeps what arrived before that, so a message the shell posted while the backend was still loading is not lost.
 */
import type { ProcessLike } from './spoilerStorage.js';

type MessageListener = (message: unknown) => void;
interface ParentPortLike {
  on(event: 'message', listener: (event: { data?: unknown }) => void): unknown;
  off?(event: 'message', listener: (event: { data?: unknown }) => void): unknown;
  postMessage(message: unknown): void;
}

const isParentPort = (value: unknown): value is ParentPortLike => typeof value === 'object' && value !== null
  && typeof (value as ParentPortLike).on === 'function' && typeof (value as ParentPortLike).postMessage === 'function';

export function parentChannel(proc: ProcessLike & { parentPort?: unknown }): ProcessLike {
  const port = proc.parentPort;
  if (!isParentPort(port)) return proc;
  const wrappers = new Map<MessageListener, (event: { data?: unknown }) => void>();
  const channel: ProcessLike = {
    send: (message: unknown): void => port.postMessage(message),
    on(_event, listener) {
      const wrapper = (event: { data?: unknown }): void => listener(event?.data);
      wrappers.set(listener, wrapper);
      port.on('message', wrapper);
      return channel;
    },
    off(_event, listener) {
      const wrapper = wrappers.get(listener);
      if (wrapper) { wrappers.delete(listener); port.off?.('message', wrapper); }
      return channel;
    },
  };
  return channel;
}
