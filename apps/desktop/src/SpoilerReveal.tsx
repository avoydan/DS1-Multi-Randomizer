import { useCallback, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { SpoilerStatus, SpoilerSurface } from '@ds1tr/contracts';
import { api } from './api';
import { ConfirmDialog } from './ConfirmDialog';

/** What the gate needs to know about a world: its history id, what is recorded about it now, and whether there is anything to reveal at all. */
export interface RevealTarget {
  id: string;
  status: SpoilerStatus | undefined;
  /** A world with nothing to reveal (no hints exist for it) opens without a warning and records nothing. */
  nothingToReveal?: boolean;
}

/**
 * The confirmation before the first reveal (docs/HINT_SHEET.md, "Spoiler Integrity"). `request` runs `then` straight away for a world that is already SPOILED (or has nothing to
 * reveal); otherwise it shows the warning, with no spoiler data behind it. Confirming asks the backend to RECORD the reveal; only when that succeeded is `then` run, which is when the
 * caller may ask for the data (and the backend checks the record again). When the record cannot be written, nothing is shown and the error says so. Cancelling changes nothing.
 */
export function useSpoilerReveal(onChanged?: () => unknown): { request: (target: RevealTarget, surface: SpoilerSurface, then: () => void) => void; dialog: ReactNode } {
  const { t } = useTranslation();
  const [pending, setPending] = useState<{ id: string; surface: SpoilerSurface } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const after = useRef<(() => void) | null>(null);

  const request = useCallback((target: RevealTarget, surface: SpoilerSurface, then: () => void) => {
    if (target.status === 'SPOILED' || target.nothingToReveal) { then(); return; }
    after.current = then;
    setFailed(false);
    setPending({ id: target.id, surface });
  }, []);

  const cancel = useCallback(() => { after.current = null; setPending(null); setFailed(false); }, []);

  const confirm = async () => {
    if (!pending) return;
    setBusy(true);
    setFailed(false);
    let recorded = false;
    try { recorded = (await api.revealSpoiler(pending.id, pending.surface)).ok; } catch { recorded = false; }
    if (!recorded) { setBusy(false); setFailed(true); return; }
    const run = after.current;
    after.current = null;
    setPending(null);
    setBusy(false);
    try { await onChanged?.(); } catch { /* the badge refreshes on the next listing */ }
    run?.();
  };

  const dialog = pending && (
    <ConfirmDialog title={t('hints.integrity.dialog.title')} confirmLabel={t('hints.integrity.dialog.confirm')} cancelLabel={t('hints.integrity.dialog.cancel')} busy={busy} onConfirm={() => void confirm()} onCancel={cancel}>
      <p>{t('hints.integrity.dialog.reveals')}</p>
      <p><strong>{t('hints.integrity.dialog.permanent')}</strong></p>
      <p>{t('hints.integrity.dialog.irreversible')}</p>
      {failed && <p className="field-note danger-text" role="alert">{t('hints.integrity.dialog.failed')}</p>}
    </ConfirmDialog>
  );

  return { request, dialog };
}
