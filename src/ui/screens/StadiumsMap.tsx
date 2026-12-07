import { useState } from 'react';
import { Check, Lock, MapPin, Mountain, Snowflake, Star, Wind } from 'lucide-react';
import { EVSK_RANKS, getStadiumEffectiveMaxRank } from '../../config/evsk';
import { STADIUMS_CONFIG } from '../../config/stadiums';
import { soundEngine } from '../../audio/SoundEngine';
import { t } from '../../i18n';
import { useGameStore } from '../../store/gameStore';

export interface StadiumsMapProps {
  onSelectForRace: () => void;
}

function getWindLabelKey(windMs: number): string {
  if (windMs <= 0.1) return 'stadiums.windCalm';
  if (windMs < 1.5) return 'stadiums.windLow';
  if (windMs < 2.5) return 'stadiums.windMed';
  return 'stadiums.windHigh';
}

export function StadiumsMap({ onSelectForRace }: StadiumsMapProps) {
  const career = useGameStore((s) => s.career);
  const selectStadium = useGameStore((s) => s.selectStadium);
  const unlockStadium = useGameStore((s) => s.unlockStadium);
  const [failedMedia, setFailedMedia] = useState<Record<string, boolean>>({});

  const lang = career.lang;

  return (
    <div className="page-container">
      <section className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 800 }}>{t(lang, 'stadiums.title')}</h1>

        {/* Schematic Russia & World Career Route Map */}
        <div
          style={{
            position: 'relative',
            width: '100%',
            height: '180px',
            borderRadius: '12px',
            overflow: 'hidden',
            background: 'radial-gradient(circle at 45% 40%, #102a4c 0%, #060d18 85%)',
            border: '1px solid rgba(56, 189, 248, 0.3)',
          }}
        >
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
          >
            <polyline
              fill="none"
              stroke="rgba(251, 191, 36, 0.45)"
              strokeWidth="0.6"
              strokeDasharray="1.5 1"
              points={STADIUMS_CONFIG.map((s) => `${s.mapCoords.x},${s.mapCoords.y}`).join(' ')}
            />
          </svg>

          {STADIUMS_CONFIG.map((stadium) => {
            const unlocked = career.unlockedStadiumIds.includes(stadium.id);
            const selected = career.selectedStadiumId === stadium.id;
            return (
              <button
                key={stadium.id}
                type="button"
                title={t(lang, stadium.nameKey)}
                onClick={() => {
                  if (unlocked) {
                    soundEngine.unlock();
                    soundEngine.playUiClick();
                    selectStadium(stadium.id);
                  }
                }}
                style={{
                  position: 'absolute',
                  left: `${stadium.mapCoords.x}%`,
                  top: `${stadium.mapCoords.y}%`,
                  transform: 'translate(-50%, -50%)',
                  width: selected ? '16px' : '11px',
                  height: selected ? '16px' : '11px',
                  borderRadius: '999px',
                  border: `2px solid ${selected ? '#fbbf24' : unlocked ? '#38bdf8' : '#64748b'}`,
                  background: selected ? '#22c55e' : unlocked ? '#0284c7' : '#0f172a',
                  cursor: unlocked ? 'pointer' : 'default',
                  padding: 0,
                  boxShadow: selected ? '0 0 12px #fbbf24' : undefined,
                }}
              />
            );
          })}
        </div>
      </section>

      <div className="grid-auto">
        {STADIUMS_CONFIG.map((stadium) => {
          const unlocked = career.unlockedStadiumIds.includes(stadium.id);
          const selected = career.selectedStadiumId === stadium.id;
          const effMaxRank = getStadiumEffectiveMaxRank(stadium);
          const imgSrc = failedMedia[stadium.id]
            ? stadium.media.fallbackSvgPath
            : stadium.media.localPath;

          const best500 = career.stadiumRecords[stadium.id]?.['500m'];

          return (
            <article
              key={stadium.id}
              data-testid={`stadium-card-${stadium.id}`}
              className="glass-card"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                borderColor: selected ? '#4ade80' : unlocked ? 'rgba(56, 189, 248, 0.34)' : 'rgba(100, 116, 139, 0.3)',
              }}
            >
              <div
                style={{
                  position: 'relative',
                  width: '100%',
                  height: '132px',
                  borderRadius: '10px',
                  overflow: 'hidden',
                  backgroundColor: '#091426',
                }}
              >
                <img
                  src={imgSrc}
                  alt={t(lang, stadium.nameKey)}
                  draggable={false}
                  onError={() => {
                    setFailedMedia((prev) =>
                      prev[stadium.id] ? prev : { ...prev, [stadium.id]: true }
                    );
                  }}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
                <span
                  className="badge-pill tabular-nums"
                  style={{
                    position: 'absolute',
                    top: '8px',
                    right: '8px',
                    background: 'rgba(2, 6, 23, 0.85)',
                    border: '1px solid rgba(56, 189, 248, 0.4)',
                    color: '#e0f2fe',
                  }}
                >
                  {stadium.lapLengthM} {t(lang, 'common.metersShort')}
                </span>
              </div>

              <div>
                <div style={{ fontWeight: 800, fontSize: '15px' }}>{t(lang, stadium.nameKey)}</div>
                <div style={{ fontSize: '12px', color: '#94a3b8' }}>
                  <MapPin size={12} style={{ verticalAlign: 'middle', marginRight: '3px' }} />
                  {t(lang, stadium.cityKey)}, {t(lang, stadium.countryKey)} •{' '}
                  {stadium.indoor ? t(lang, 'common.indoor') : t(lang, 'common.outdoor')}
                </div>
              </div>

              <p style={{ margin: 0, fontSize: '12px', color: '#cbd5e1', lineHeight: 1.35 }}>
                {t(lang, stadium.descKey)}
              </p>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', fontSize: '11px' }}>
                <span className="stat-chip tabular-nums">
                  <Mountain size={11} color="#38bdf8" />
                  {t(lang, 'stadiums.altitude', { m: stadium.altitudeM })}
                </span>
                <span className="stat-chip tabular-nums">
                  <Snowflake size={11} color="#7dd3fc" />
                  {t(lang, 'stadiums.iceTemp', { c: stadium.iceTempC })}
                </span>
                <span className="stat-chip tabular-nums">
                  <Wind size={11} color="#bae6fd" />
                  {t(lang, 'stadiums.wind')}: {t(lang, getWindLabelKey(stadium.baseWindMs))} (
                  {stadium.baseWindMs.toFixed(1)} {t(lang, 'common.metersShort')}/
                  {t(lang, 'common.secondsShort')})
                </span>
                <span className="stat-chip">
                  <Star size={11} color="#fbbf24" />
                  {'★'.repeat(stadium.iceQualityStars)}
                </span>
              </div>

              <div style={{ fontSize: '11px', color: '#cbd5e1' }}>
                {t(lang, 'stadiums.trackLengths', { lengths: stadium.availableTrackLengthsM.join(' / ') })} •{' '}
                {t(lang, 'stadiums.maxRank', { rank: t(lang, EVSK_RANKS[effMaxRank].shortKey) })}
              </div>

              <div
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  color: stadium.hasElectronicTiming ? '#4ade80' : '#fbbf24',
                }}
              >
                {stadium.hasElectronicTiming
                  ? t(lang, 'stadiums.electronicTiming')
                  : `${t(lang, 'stadiums.manualTiming')} — ${t(lang, 'stadiums.timingCapNotice')}`}
              </div>

              {typeof best500 === 'number' && Number.isFinite(best500) && (
                <div className="tabular-nums" style={{ fontSize: '11px', color: '#38bdf8', fontWeight: 700 }}>
                  {t(lang, 'stadiums.personalRecord', { time: best500.toFixed(2) })}
                </div>
              )}

              <div style={{ fontSize: '10px', color: '#94a3b8' }}>
                {t(lang, 'stadiums.licenseCredit', {
                  author: stadium.media.author,
                  license: stadium.media.license,
                })}
              </div>

              <div style={{ marginTop: 'auto', display: 'flex', gap: '8px', paddingTop: '4px' }}>
                {unlocked ? (
                  <button
                    type="button"
                    data-testid={`select-arena-${stadium.id}`}
                    className={selected ? 'btn-primary' : 'btn-cyan'}
                    style={{ width: '100%' }}
                    onClick={() => {
                      soundEngine.unlock();
                      soundEngine.playUiClick();
                      selectStadium(stadium.id);
                      onSelectForRace();
                    }}
                  >
                    {selected && <Check size={14} />}
                    {selected ? t(lang, 'stadiums.selected') : t(lang, 'stadiums.select')}
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid={`unlock-stadium-${stadium.id}`}
                    className="btn-amber"
                    style={{ width: '100%' }}
                    onClick={() => {
                      soundEngine.unlock();
                      const res = unlockStadium(stadium.id);
                      if (res.ok) soundEngine.playUiConfirm();
                    }}
                  >
                    <Lock size={14} />
                    {t(lang, 'stadiums.unlock', { coins: stadium.unlockCostCoins })} •{' '}
                    {t(lang, 'stadiums.requiredRank', {
                      rank: t(lang, EVSK_RANKS[stadium.requiredRank].shortKey),
                    })}
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
