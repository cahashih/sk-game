import { t, type SupportedLang } from '../../i18n';
import { getEffectiveAthleteStats } from '../../meta/careerLogic';
import { useGameStore } from '../../store/gameStore';
import { ART } from '../art';
import { click } from '../click';
import { ArtIcon } from './ArtIcon';
import {
  AvatarButton,
  CoinsPill,
  EnergyPill,
  LangButton,
  MuteButton,
  RankShieldButton,
} from './HudBits';

interface HeaderProps {
  lang: SupportedLang;
  portrait: string;
  onOpenCareer?: () => void;
  onOpenEvsk?: () => void;
  onOpenLeaderboards: () => void;
  onOpenShop: () => void;
}
export function CampusHeader({
  lang,
  portrait,
  onOpenCareer,
  onOpenEvsk,
  onOpenLeaderboards,
  onOpenShop,
}: HeaderProps) {
  return (
    <header className="hub-top">
      <div className="res-strip">
        <AvatarButton portrait={portrait} caption={t(lang, 'nav.career')} onOpen={onOpenCareer} />
        <CoinsPill />
        <RankShieldButton testId="hub-rank-shield" onOpen={onOpenEvsk} />
        <EnergyPill />
      </div>
      <div className="hub-rounds">
        <button
          type="button"
          className="round-btn round-btn--lb"
          data-testid="nav-leaderboards"
          aria-label={t(lang, 'nav.leaderboards')}
          title={t(lang, 'nav.leaderboards')}
          onClick={click(onOpenLeaderboards)}
        >
          <ArtIcon src={ART.icon('trophy')} alt="" className="round-btn__art" />
          <span className="round-btn__text">{t(lang, 'nav.leaderboards')}</span>
        </button>
        <button
          type="button"
          className="round-btn round-btn--shop"
          data-testid="nav-shop"
          aria-label={t(lang, 'nav.shop')}
          title={t(lang, 'nav.shop')}
          onClick={click(onOpenShop)}
        >
          <ArtIcon src={ART.icon('shop')} alt="" className="round-btn__art" />
          <span className="round-btn__text">{t(lang, 'nav.shop')}</span>
        </button>
        <LangButton />
        <MuteButton />
      </div>
    </header>
  );
}

function computePctRing(val: number): number {
  return Math.max(20, Math.min(99, Math.round(45 + val * 2.2)));
}

export function AthleteRatings() {
  const career = useGameStore((s) => s.career);
  const lang = career.lang;
  const effStats = getEffectiveAthleteStats(career);

  const speedPct = computePctRing((effStats.pushPower + effStats.explosiveStart) * 0.5);
  const staminaPct = computePctRing(effStats.lactateThreshold);
  const controlPct = computePctRing((effStats.curveTech + effStats.composure) * 0.5);

  return (
    <div className="hub-rings" role="list">
      {[
        { label: t(lang, 'quickSetup.statSpeed'), pct: speedPct },
        { label: t(lang, 'quickSetup.statStamina'), pct: staminaPct },
        { label: t(lang, 'quickSetup.statControl'), pct: controlPct },
      ].map((ring) => (
        <div key={ring.label} className="stat-ring" role="listitem">
          <svg aria-hidden="true" viewBox="0 0 100 100" className="stat-ring__svg">
            <circle cx="50" cy="50" r="42" className="stat-ring__track" />
            <circle
              cx="50"
              cy="50"
              r="42"
              className="stat-ring__value"
              pathLength="100"
              strokeDasharray={`${ring.pct} 100`}
            />
          </svg>
          <b className="stat-ring__num tabular-nums">{ring.pct}%</b>
          <span className="stat-ring__label">{ring.label}</span>
        </div>
      ))}
    </div>
  );
}
