import { Home } from 'lucide-react';
import type { AppTab } from '../../App';
import { t } from '../../i18n';
import type { SupportedLang } from '../../types/domain';
import { ART } from '../art';
import { click } from '../click';
import { ArtIcon } from './ArtIcon';

export type RootTab = 'shop' | 'workshop' | 'quick' | 'stadiums' | 'events';

export const ROOT_TAB_ORDER: readonly RootTab[] = [
  'shop',
  'workshop',
  'quick',
  'stadiums',
  'events',
];

const TAB_ITEMS: ReadonlyArray<{
  id: RootTab;
  testId: string;
  labelKey: string;
  icon?: string;
  accent: string;
  isCenter?: boolean;
}> = [
  {
    id: 'shop',
    testId: 'nav-shop',
    labelKey: 'hub.tileShop',
    icon: ART.icon('shop'),
    accent: '#ff2e6d',
  },
  {
    id: 'workshop',
    testId: 'nav-workshop',
    labelKey: 'hub.tileStorage',
    icon: ART.icon('workshop'),
    accent: '#00f0ff',
  },
  {
    id: 'quick',
    testId: 'nav-quick',
    labelKey: 'hub.tileBase',
    accent: '#00f0ff',
    isCenter: true,
  },
  {
    id: 'stadiums',
    testId: 'nav-stadiums',
    labelKey: 'hub.dockMap',
    icon: ART.icon('map'),
    accent: '#39ff14',
  },
  {
    id: 'events',
    testId: 'nav-events',
    labelKey: 'hub.dockEvents',
    icon: ART.icon('trophy'),
    accent: '#ffd43b',
  },
];

export interface AppTabBarProps {
  activeTab: AppTab;
  lang: SupportedLang;
  hasEventBadge?: boolean;
  hasNewGearBadge?: boolean;
  onSelectTab: (tab: RootTab) => void;
}

/** Persistent Kinetic Sport bottom tab bar with centered elevated База hero tab. */
export function AppTabBar({
  activeTab,
  lang,
  hasEventBadge = false,
  hasNewGearBadge = false,
  onSelectTab,
}: AppTabBarProps) {
  return (
    <nav
      className="app-tabbar"
      data-testid="app-tabbar"
      role="tablist"
      aria-label={t(lang, 'hub.dockLabel')}
    >
      <div className="app-tabbar__inner">
        {TAB_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-testid={item.testId}
              data-tab={item.id}
              className={`app-tabbar__btn app-tabbar__btn--${item.id}${
                item.isCenter ? ' app-tabbar__btn--center' : ''
              }${isActive ? ' is-active' : ''}`}
              style={{ ['--tab-accent' as string]: item.accent }}
              onClick={click(() => onSelectTab(item.id))}
            >
              {item.isCenter ? (
                <span className="app-tabbar__center-shell" aria-hidden="true">
                  <Home strokeWidth={2.7} className="app-tabbar__center-icon" />
                </span>
              ) : (
                <span className="app-tabbar__art-wrap" aria-hidden="true">
                  <ArtIcon src={item.icon!} alt="" className="app-tabbar__art" />
                  {item.id === 'events' && hasEventBadge && (
                    <span className="app-tabbar__badge" data-testid="nav-events-badge" />
                  )}
                  {item.id === 'workshop' && hasNewGearBadge && (
                    <span
                      className="app-tabbar__badge app-tabbar__badge--green"
                      data-testid="nav-workshop-badge"
                    />
                  )}
                </span>
              )}
              <span className="app-tabbar__label">{t(lang, item.labelKey)}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
