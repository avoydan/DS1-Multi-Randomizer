import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

export function GameConvenienceSettings({ onSkillIssueChange, onReadyChange }: {
  onSkillIssueChange: (enabled: boolean) => void;
  onReadyChange: (ready: boolean) => void;
}) {
  const { t } = useTranslation();
  const [skillIssueMode, setSkillIssueMode] = useState(false);
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    let active = true;
    const conveniences = window.desktop?.gameConveniences;
    if (!conveniences) { setBusy(false); onReadyChange(true); return () => { active = false; }; }
    void conveniences.skillIssueMode().then((skillIssue) => {
      if (active) {
        setSkillIssueMode(skillIssue === true);
        onSkillIssueChange(skillIssue === true);
      }
    }).catch(() => { if (active) { setSkillIssueMode(false); onSkillIssueChange(false); } }).finally(() => { if (active) { setBusy(false); onReadyChange(true); } });
    return () => { active = false; };
  }, [onSkillIssueChange, onReadyChange]);

  const updateSkillIssue = async (next: boolean) => {
    setBusy(true);
    try {
      const saved = await window.desktop?.gameConveniences.setSkillIssueMode(next);
      if (saved) { setSkillIssueMode(next); onSkillIssueChange(next); }
    } catch {
      // Keep the last persisted value if the app bridge is unavailable.
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card game-convenience-card">
      <h2>{t('app.views.settings.gameConveniencesTitle')}</h2>
      <p>{t('app.views.settings.gameConveniencesNote')}</p>
      <label className="update-auto">
        <input type="checkbox" role="switch" className="switch" checked={skillIssueMode} disabled={busy} onChange={(event) => { void updateSkillIssue(event.target.checked); }} />
        <span>
          <strong>{t('app.views.settings.skillIssueLabel')}</strong>
          <small>{t('app.views.settings.skillIssueDescription')}</small>
        </span>
      </label>
      {skillIssueMode && <p className="notice" role="note">{t('app.views.settings.skillIssueOverrideNote')}</p>}
    </section>
  );
}
