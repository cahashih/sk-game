import { t } from '../../i18n';
import type { SupportedLang } from '../../types/domain';
import { ART } from '../art';
import { click } from '../click';
import { ArtIcon } from '../components/ArtIcon';

export type DockKey = 'events' | 'gear' | 'map' | 'coach' | 'awards';

/** Five-item hub navigation shared across portrait bottom dock and desktop left rail. */
const DOCK_ITEMS: ReadonlyArray<{
  key: DockKey;
  testId: string;
  icon: string;
  desktopLabelKey: string;
  mobileLabelKey: string;
}> = [
  {
    key: 'events',
    testId: 'nav-events',
    icon: ART.icon('trophy'),
    desktopLabelKey: 'hub.dockEvents',
    mobileLabelKey: 'hub.tileEvents',
  },
  {
    key: 'gear',
    testId: 'nav-workshop',
    icon: ART.icon('workshop'),
    desktopLabelKey: 'hub.dockGear',
    mobileLabelKey: 'hub.tileGear',
  },
  {
    key: 'map',
    testId: 'nav-stadiums',
    icon: ART.icon('map'),
    desktopLabelKey: 'hub.dockMap',
    mobileLabelKey: 'hub.tileMap',
  },
  {
    key: 'coach',
    testId: 'nav-coaches',
    icon: ART.icon('coaches'),
    desktopLabelKey: 'hub.dockCoach',
    mobileLabelKey: 'hub.tileCoaches',
  },
  {
    key: 'awards',
    testId: 'nav-evsk',
    icon: ART.medal('gold'),
    desktopLabelKey: 'hub.dockAwards',
    mobileLabelKey: 'hub.tileAwards',
  },
];

interface CampusProps {
  lang: SupportedLang;
  dockTargets: Record<DockKey, () => void>;
  hasEventBadge?: boolean;
}

/** Full-bleed eye-level twilight ice arena scene backing the hub hero. */
export function CampusScene() {
  return (
    <div className="hub__scene">
      <img className="hub__bg" src={ART.backgrounds.hubDesktop} alt="" draggable={false} />
      <div className="campus-snow" aria-hidden="true" />
    </div>
  );
}

export function CampusDock({ lang, dockTargets, hasEventBadge = false }: CampusProps) {
  return (
    <nav className="dock" aria-label={t(lang, 'hub.dockLabel')}>
      {DOCK_ITEMS.map((item) => (
        <button
          key={item.key}
          type="button"
          className={`dock__btn dock__btn--${item.key}`}
          data-testid={item.testId}
          aria-label={t(lang, item.desktopLabelKey)}
          onClick={click(dockTargets[item.key])}
        >
          <span className="dock__art-wrap" aria-hidden="true">
            <ArtIcon src={item.icon} alt="" className="dock__art" />
            {item.key === 'events' && hasEventBadge && (
              <span className="dock__badge" data-testid="nav-events-badge" />
            )}
          </span>
          <span className="dock__label dock__label--d" aria-hidden="true">
            {t(lang, item.desktopLabelKey)}
          </span>
          <span className="dock__label dock__label--m" aria-hidden="true">
            {t(lang, item.mobileLabelKey)}
          </span>
        </button>
      ))}
    </nav>
  );
}
