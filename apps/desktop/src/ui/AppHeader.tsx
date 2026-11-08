import { useTranslation } from 'react-i18next';
import { DECOR, TAB_ART } from './art';
import { TAB_IDS, changedAmong, tabById, type TabId } from './layout';
import type { RandomizerConfig } from '@ds1tr/contracts';

interface Props {
  /** The category tabs belong to the main view; other views show no tabs. */
  tabs: boolean;
  tab: TabId;
  onTab: (tab: TabId) => void;
  config: RandomizerConfig;
}

/** The top band: the brand on the left (art plus the name drawn as text) and the six category tabs. Choosing a tab only changes what is shown; it never touches the configuration. */
export function AppHeader({ tabs, tab, onTab, config }: Props) {
  const { t } = useTranslation();
  return (
    <header className="app-header" style={{ ['--header-ruins' as string]: `url(${DECOR.headerRuinsMoon})` }}>
      <div className="brand-block">
        <img className="brand-sword" src={DECOR.brandBonfireSword} alt="" aria-hidden="true" draggable={false} />
        <div className="brand-text">
          <span className="brand-top">{t('app.brand.top')}</span>
          <strong className="brand-name">{t('app.brand.name')}</strong>
          <span className="brand-game">{t('app.brand.game')}</span>
        </div>
      </div>
      {tabs
        ? (
          <nav className="category-tabs" role="tablist" aria-label={t('app.tabs.label')}>
            {TAB_IDS.map((id) => {
              const ids = tabById(id).groups.filter((group) => group.advanced).flatMap((group) => group.ids);
              const changed = id === 'combat' ? 0 : changedAmong(config, ids).length;
              return (
                <button key={id} id={`tab-${id}`} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'is-active' : undefined} onClick={() => onTab(id)}>
                  <img src={TAB_ART[id]} alt="" aria-hidden="true" draggable={false} />
                  <span>{t(`app.tabs.${id}`)}</span>
                  {changed > 0 && <i className="tab-dot" aria-hidden="true" />}
                </button>
              );
            })}
          </nav>
        )
        : null}
    </header>
  );
}
