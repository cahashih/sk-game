import { t } from '../../i18n';
import type { CoachArchetypeId, SupportedLang } from '../../types/domain';
import { ART } from '../art';
import { click } from '../click';
import { ArtIcon } from '../components/ArtIcon';

/** Building hotspots of the sport base, in percent of the 16:9 campus art. */
const CAMPUS_HOTSPOTS: ReadonlyArray<{
  target: DockKey;
  testId: string;
  left: number;
  top: number;
  icon: string;
  labelKey: string;
}> = [
  {
    target: 'gear',
    testId: 'hub-hotspot-workshop',
    left: 17,
    top: 30.5,
    icon: 'workshop',
    labelKey: 'quickSetup.tileWorkshop',
  },
  {
    target: 'camps',
    testId: 'hub-hotspot-gym',
    left: 69,
    top: 27.5,
    icon: 'energy',
    labelKey: 'quickSetup.tileGym',
  },
  {
    target: 'map',
    testId: 'hub-hotspot-arena',
    left: 89.5,
    top: 41,
    icon: 'map',
    labelKey: 'hub.hotspotArena',
  },
];

export type DockKey = 'gear' | 'coach' | 'map' | 'awards' | 'camps';

/** The five glossy dock buttons (desktop) / 2x2 tiles (mobile portrait). */
const DOCK_ITEMS: ReadonlyArray<{
  key: DockKey;
  testId: string;
  icon: string;
  desktopLabelKey: string;
  mobileLabelKey: string;
}> = [
  {
    key: 'gear',
    testId: 'nav-workshop',
    icon: 'workshop',
    desktopLabelKey: 'hub.dockGear',
    mobileLabelKey: 'hub.tileGear',
  },
  {
    key: 'coach',
    testId: 'nav-coaches',
    icon: 'coaches',
    desktopLabelKey: 'hub.dockCoach',
    mobileLabelKey: 'hub.tileCoaches',
  },
  {
    key: 'map',
    testId: 'nav-stadiums',
    icon: 'map',
    desktopLabelKey: 'hub.dockMap',
    mobileLabelKey: 'hub.tileMap',
  },
  {
    key: 'awards',
    testId: 'nav-evsk',
    icon: 'trophy',
    desktopLabelKey: 'hub.dockAwards',
    mobileLabelKey: 'hub.tileAwards',
  },
  {
    key: 'camps',
    testId: 'nav-training',
    icon: 'energy',
    desktopLabelKey: 'hub.dockCamps',
    mobileLabelKey: 'hub.tileCamps',
  },
];

interface CampusProps {
  lang: SupportedLang;
  dockTargets: Record<DockKey, () => void>;
}
/** Keep the scene in the original 16:9 art coordinates so buttons stay over their buildings. */
export function CampusScene({
  lang,
  dockTargets,
  handleStart,
}: CampusProps & { handleStart: () => void }) {
  return (
    <div className="hub__scene">
      <picture>
        <source
          media="(max-width: 767px) and (orientation: portrait)"
          srcSet={ART.backgrounds.hubMobile}
        />
        <img className="hub__bg" src={ART.backgrounds.hubDesktop} alt="" draggable={false} />
      </picture>

      {CAMPUS_HOTSPOTS.map((spot) => (
        <button
          key={spot.testId}
          type="button"
          className="hotspot"
          data-testid={spot.testId}
          style={{ left: `${spot.left}%`, top: `${spot.top}%` }}
          aria-label={t(lang, spot.labelKey)}
          title={t(lang, spot.labelKey)}
          onClick={click(dockTargets[spot.target])}
        >
          <span className="hotspot__halo" aria-hidden="true" />
          <span className="hotspot__badge" aria-hidden="true">
            <ArtIcon src={ART.icon(spot.icon)} alt="" />
          </span>
          <span className="hotspot__label" aria-hidden="true">
            {t(lang, spot.labelKey)}
          </span>
        </button>
      ))}
      <button
        type="button"
        className="hotspot hotspot--ice"
        data-testid="hub-hotspot-ice"
        style={{ left: '49.4%', top: '56%' }}
        aria-label={t(lang, 'hub.hotspotIce')}
        title={t(lang, 'hub.hotspotIce')}
        onClick={click(handleStart)}
      >
        <span className="hotspot__halo" aria-hidden="true" />
        <span className="hotspot__label" aria-hidden="true">
          {t(lang, 'hub.hotspotIce')}
        </span>
      </button>
    </div>
  );
}
export function CampusDock({
  lang,
  dockTargets,
  coachId,
}: CampusProps & { coachId: CoachArchetypeId }) {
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
            <ArtIcon src={ART.icon(item.icon)} alt="" className="dock__art dock__art--d" />
            {item.key === 'coach' ? (
              <ArtIcon src={ART.coach(coachId)} alt="" className="dock__art dock__art--m" />
            ) : item.key === 'camps' ? (
              <ArtIcon src={ART.camp('weights')} alt="" className="dock__art dock__art--m" />
            ) : (
              <ArtIcon src={ART.icon(item.icon)} alt="" className="dock__art dock__art--m" />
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
