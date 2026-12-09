import 'i18next';
import type { en } from './resources';

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    // English is the canonical resource: keys are typed from it.
    resources: { translation: typeof en };
    returnNull: false;
  }
}
