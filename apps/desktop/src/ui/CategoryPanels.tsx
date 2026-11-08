import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { RandomizerConfig } from '@ds1tr/contracts';
import { settingById, settingValue } from '@ds1tr/contracts';
import { BANNER_ART } from './art';
import { Icon, type IconName } from './icons';
import { COMBAT_LAYOUT, changedAmong, groupBlocker, isShown, tabById, tabOf, visibleOf, type BannerId, type GroupDef, type TabId } from './layout';
import { SettingRow } from './SettingRow';
import { settingLabelKey, useTx } from './text';

interface PanelProps {
  tab: TabId;
  config: RandomizerConfig;
  onChange: (id: string, value: unknown) => void;
  /** Switches the visible category (a "turn this on first" note links to the tab that holds the switch). */
  onTab: (tab: TabId) => void;
  /** Shown under the options of the "World and result" tab: the summary of the current world. */
  worldSummary?: ReactNode;
}

/** The header of a category: its art on both sides, the title and a one-line description. The text is drawn here (the art has none), so both languages work. */
export function CategoryBanner({ id, title, note, compact = false }: { id: BannerId; title: string; note: string; compact?: boolean }) {
  const art = BANNER_ART[id];
  return (
    <header className={`category-banner${compact ? ' is-compact' : ''}`} data-banner={id}>
      <span className="banner-left" style={{ backgroundImage: `url(${art.left})` }} aria-hidden="true" />
      <span className="banner-right" style={{ backgroundImage: `url(${art.right})` }} aria-hidden="true" />
      <div className="banner-text">{compact ? <h3>{title}</h3> : <h2>{title}</h2>}<p>{note}</p></div>
    </header>
  );
}

function Rows({ ids, config, onChange }: { ids: readonly string[]; config: RandomizerConfig; onChange: PanelProps['onChange'] }) {
  return <>{visibleOf(config, ids).map((id) => <SettingRow key={id} def={settingById(id)} config={config} onChange={onChange} />)}</>;
}

/** What unlocks a group that is not drawn: the reason in words and a link to the tab that holds the option in the way. */
function BlockerNote({ config, ids, onTab }: { config: RandomizerConfig; ids: readonly string[]; onTab: PanelProps['onTab'] }) {
  const { t } = useTranslation();
  const { tx } = useTx();
  const blocker = groupBlocker(config, ids);
  if (!blocker) return null;
  const target = blocker.target ? tabOf(blocker.target) : null;
  return (
    <p className="reveal-note" role="note" data-blocker={blocker.reason}>
      <span>{t('app.reveal.blockedBy', { reason: tx(`help.reasons.${blocker.reason}`) })}</span>
      {target && <button type="button" className="setting-jump-link" onClick={() => onTab(target)}>{t('app.reveal.open', { tab: t(`app.tabs.${target}`) })}</button>}
    </p>
  );
}

/** A category switch (a master option): always drawn, because it is what unlocks the rest of the tab. */
function MasterBar({ id, config, onChange }: { id: string; config: RandomizerConfig; onChange: PanelProps['onChange'] }) {
  return <div className="master-bar"><SettingRow def={settingById(id)} config={config} onChange={onChange} /></div>;
}

/** The collapsible block of the rarely needed options. A custom value inside it is counted on the header (and opens the block at first sight), so it is never out of sight. */
function AdvancedBlock({ config, ids, children }: { config: RandomizerConfig; ids: readonly string[]; children: ReactNode }) {
  const { t } = useTranslation();
  const changed = changedAmong(config, ids).length;
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = chosen ?? changed > 0;
  return (
    <section className={`advanced-block${open ? ' is-open' : ''}`} data-advanced>
      <h3>
        <button type="button" aria-expanded={open} onClick={() => setChosen(!open)}>
          <span className="advanced-icon"><Icon name="gear" size={26} /></span>
          <span className="advanced-title"><strong>{t('app.panels.advancedTitle')}</strong><small>{t('app.panels.advancedNote')}</small></span>
          {changed > 0 && <span className="pill custom-pill">{t('app.panels.changed', { count: changed })}</span>}
          <span className="advanced-chevron"><Icon name="chevron" size={20} /></span>
        </button>
      </h3>
      {open && <div className="advanced-body">{children}</div>}
    </section>
  );
}

function Panel({ title, icon, children, className = '' }: { title: string; icon: IconName; children: ReactNode; className?: string }) {
  return <section className={`panel ${className}`.trim()}><header className="panel-head"><Icon name={icon} size={22} /><h3>{title}</h3></header><div className="panel-body">{children}</div></section>;
}

function CombatPanels({ config, onChange }: Pick<PanelProps, 'config' | 'onChange'>) {
  const { t } = useTranslation();
  const advancedIds = [...COMBAT_LAYOUT.advancedChoices, ...COMBAT_LAYOUT.advancedSwitches, ...COMBAT_LAYOUT.advancedWide];
  const hasAdvanced = visibleOf(config, advancedIds).length > 0;
  return (
    <>
      <div className="panel-pair">
        <Panel title={t('app.panels.combatRegular')} icon="enemies"><Rows ids={COMBAT_LAYOUT.regular} config={config} onChange={onChange} /></Panel>
        <Panel title={t('app.panels.combatBosses')} icon="bosses"><Rows ids={COMBAT_LAYOUT.bosses} config={config} onChange={onChange} /></Panel>
      </div>
      {hasAdvanced && (
        <AdvancedBlock config={config} ids={advancedIds}>
          <div className="advanced-columns">
            <div className="advanced-col"><Rows ids={COMBAT_LAYOUT.advancedChoices} config={config} onChange={onChange} /></div>
            <div className="advanced-col"><Rows ids={COMBAT_LAYOUT.advancedSwitches} config={config} onChange={onChange} /></div>
          </div>
          <div className="advanced-wide"><Rows ids={COMBAT_LAYOUT.advancedWide} config={config} onChange={onChange} /></div>
        </AdvancedBlock>
      )}
    </>
  );
}

function GroupPanels({ tab, config, onChange, onTab, worldSummary }: PanelProps) {
  const { t } = useTranslation();
  const { tx } = useTx();
  const def = tabById(tab);
  const basic = def.groups.filter((group) => !group.advanced);
  const advanced = def.groups.filter((group) => group.advanced);
  const advancedIds = advanced.flatMap((group) => group.ids);
  const panelTitle = (group: GroupDef): string => tx(`app.panels.${tab}${group.id.charAt(0).toUpperCase()}${group.id.slice(1)}`);
  const iconOf = (group: GroupDef): IconName => (group.id === 'progress' ? 'star' : tab === 'transitions' ? 'fog' : tab === 'keys' ? 'keys' : tab === 'world' ? 'doc' : tab === 'extras' ? 'other' : 'items');
  return (
    <>
      {basic.map((group) => {
        const shown = visibleOf(config, group.ids);
        const showBanner = tab === 'keys' && group.id === 'progress';
        return (
          <div key={group.id} className="group-block">
            {showBanner && <CategoryBanner id="progress" title={panelTitle(group)} note={t('app.banner.progress')} compact />}
            <Panel title={panelTitle(group)} icon={iconOf(group)} className={showBanner ? 'has-banner' : ''}>
              <Rows ids={group.ids} config={config} onChange={onChange} />
              {shown.length === 0 && <BlockerNote config={config} ids={group.ids} onTab={onTab} />}
              {tab === 'world' && !isShown(config, 'output.dlc') && <p className="reveal-note info">{t('help.reasons.dlcWithFog')}</p>}
              {tab === 'world' && group.id === 'output' && <p className="spoiler-warning" role="note"><Icon name="warning" size={18} /><span>{t('app.basic.output.warning')}</span></p>}
            </Panel>
          </div>
        );
      })}
      {tab === 'world' && worldSummary}
      {advanced.length > 0 && visibleOf(config, advancedIds).length > 0 && (
        <AdvancedBlock config={config} ids={advancedIds}><div className="advanced-columns single"><div className="advanced-col"><Rows ids={advancedIds} config={config} onChange={onChange} /></div></div></AdvancedBlock>
      )}
    </>
  );
}

/** The content of the active category: banner, the category switch, the options that apply now, and the collapsible advanced block. */
export function CategoryPanel({ tab, config, onChange, onTab, worldSummary }: PanelProps) {
  const { t } = useTranslation();
  const { tx } = useTx();
  const def = tabById(tab);
  const master = def.master;
  const masterOn = master ? settingValue(config, master) === true : true;
  return (
    <section className="category-panel" data-tab={tab} aria-labelledby={`tab-${tab}`}>
      <CategoryBanner id={tab} title={t(`app.tabs.${tab}`)} note={t(`app.banner.${tab}`)} />
      {master && <MasterBar id={master} config={config} onChange={onChange} />}
      {master && !masterOn
        ? <p className="reveal-note master-off" role="note">{t('app.reveal.masterOff', { setting: tx(settingLabelKey(master)) })}</p>
        : tab === 'combat' ? <CombatPanels config={config} onChange={onChange} /> : <GroupPanels tab={tab} config={config} onChange={onChange} onTab={onTab} worldSummary={worldSummary} />}
    </section>
  );
}
