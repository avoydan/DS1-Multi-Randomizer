import { useTranslation } from 'react-i18next';
import { useErrorText, type ErrorInfo } from '../ErrorNotice';
import type { GenerationFailureView } from './generationState';

interface Props {
  failure: GenerationFailureView;
  error: ErrorInfo;
  /** The primary action: generate again (a fresh seed). Absent when a generation cannot start right now (a world is applied, the game is busy). */
  onRetry?: () => void;
  retryDisabled?: boolean;
}

/**
 * A world generation that failed after every allowed attempt (docs/GENERATION_STATE.md). Shown once, as a failure of the generation, never as the state of the application:
 * no world exists, there is nothing to apply, and the game stays exactly as it was. The code and the backend's own text are only in the technical details.
 */
export function GenerationFailedNotice({ failure, error, onRetry, retryDisabled }: Props) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  return (
    <div className="notice error generation-failed" role="alert">
      <strong>{t('app.generationFailed.title')}</strong>
      <span>{failure.exhausted ? t('app.generationFailed.exhausted') : errorText(error)}</span>
      {failure.exhausted && <span className="field-note">{t('app.generationFailed.hint')}</span>}
      {failure.worldKept && <span>{t('app.generationFailed.worldKept')}</span>}
      {onRetry && <div className="run-actions"><button type="button" className="primary" onClick={onRetry} disabled={retryDisabled}>{t('app.generationFailed.retry')}</button></div>}
      {(error.detail || failure.code) && (
        <details>
          <summary>{t('errors.technicalDetails')}</summary>
          {failure.code && <p><code>{failure.code}</code></p>}
          {error.detail && <pre className="run-logs">{error.detail}</pre>}
        </details>
      )}
    </div>
  );
}
