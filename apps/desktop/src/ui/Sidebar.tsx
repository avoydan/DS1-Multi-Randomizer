import { useTranslation } from 'react-i18next';
import { Icon, type IconName } from './icons';

export type ViewId = 'game' | 'saved' | 'transfer' | 'settings' | 'about';

const MAIN: Array<{ id: ViewId; icon: IconName; note?: boolean }> = [
  { id: 'game', icon: 'game' }, { id: 'saved', icon: 'preset' }, { id: 'transfer', icon: 'transfer', note: true },
];
const FOOT: Array<{ id: ViewId; icon: IconName }> = [{ id: 'settings', icon: 'gear' }, { id: 'about', icon: 'info' }];

interface Props { view: ViewId; onView: (view: ViewId) => void; backend: boolean | null; version: string }

/** The navigation: Your game, Saved settings, Settings transfer (import / export, Seed Code), then App settings and About. Choosing a destination never touches the configuration. */
export function Sidebar({ view, onView, backend, version }: Props) {
  const { t } = useTranslation();
  const entry = ({ id, icon, note }: { id: ViewId; icon: IconName; note?: boolean }) => (
    <li key={id}>
      <button type="button" className={view === id ? 'is-active' : undefined} aria-current={view === id ? 'page' : undefined} onClick={() => onView(id)}>
        <Icon name={icon} size={24} />
        <span className="nav-label"><span>{t(`app.nav.${id}`)}</span>{note && <small>{t('app.nav.transferNote')}</small>}</span>
      </button>
    </li>
  );
  return (
    <nav className="sidebar" aria-label={t('app.nav.label')}>
      <ul className="nav-list">{MAIN.map(entry)}</ul>
      <hr className="nav-rule" />
      <ul className="nav-list">{FOOT.map(entry)}</ul>
      <div className="sidebar-foot">
        <div className={`status ${backend ? 'online' : 'offline'}`} role="status"><span aria-hidden="true" /> {backend === null ? t('app.status.starting') : backend ? t('app.status.ready') : t('app.status.offline')}</div>
        <small className="version">{t('app.nav.version', { version })}</small>
      </div>
    </nav>
  );
}
