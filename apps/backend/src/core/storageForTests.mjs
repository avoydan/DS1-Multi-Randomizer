import { randomBytes } from 'node:crypto';
import { SpoilerStorage } from '../../dist/core/spoilerStorage.js';

/** A protected storage with its own random key, for the tests (the real key comes from the desktop shell; a test never reuses one). */
export const testStorage = (options = {}) => new SpoilerStorage({ state: options.state ?? 'ok', key: options.key === undefined ? randomBytes(32) : options.key });
