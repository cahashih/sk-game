import type { ReactNode } from 'react';
import { Bolt } from 'lucide-react';
import { soundEngine } from '../../audio/SoundEngine';
import { t } from '../../i18n';
import { useGameStore } from '../../store/gameStore';
import type { TrainingCampId } from '../../types/domain';
import { ART } from '../art';
import { ArtIcon } from './ArtIcon';
import { ScreenFrame } from './ScreenFrame';

export type StaffTab = 'coaches' | 'training';

export interface StaffShellProps {
  tab: StaffTab;
  onSwitchTab?: (tab: StaffTab) => void;
  onBack?: () => void;
  onOpenCareer?: () => void;
  onOpenEvsk?: () => void;
  scroll?: boolean;
  bodyClassName?: string;
  children: ReactNode;
}

const noop = () => {};

/** Segmented "Coaches | Camps" switch of the staff HQ screen (ref 07). */
export function StaffTabs({ tab, onSwitchTab }: { tab: StaffTab; onSwitchTab?: (tab: StaffTab) => void }) {
  const lang = useGameStore((s) => s.career.lang);
  const tabs: ReadonlyArray<{ id: StaffTab; labelKey: string }> = [
    { id: 'coaches', labelKey: 'nav.coaches' },
    { id: 'training', labelKey: 'nav.training' },
  ];
  return (
    <div className="staff-tabs" role="tablist" aria-label={t(lang, 'coaches.title')}>
      {tabs.map((item) => {
        const active = tab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            data-testid={`staff-tab-${item.id}`}
            className={`staff-tab${active ? ' is-active' : ''}`}
            onClick={() => {
              soundEngine.unlock();
              soundEngine.playUiClick();
              if (!active) onSwitchTab?.(item.id);
            }}
          >
            {t(lang, item.labelKey)}
          </button>
        );
      })}
    </div>
  );
}

/** "FORM +5" capsule shown on the staff screens. */
export function FormPill() {
  const career = useGameStore((s) => s.career);
  const form = career.form;
  return (
    <span
      className="pill pill--form tabular-nums"
      data-testid="form-value"
      title={t(career.lang, 'training.form')}
    >
      <Bolt size={18} strokeWidth={3} fill="#fff" aria-hidden="true" />
      {t(career.lang, 'training.form')} {form > 0 ? `+${form}` : form}
    </span>
  );
}

export function CampArt({ campId, className }: { campId: TrainingCampId; className?: string }) {
  return <ArtIcon src={ART.camp(campId)} alt="" className={className} />;
}

/** Staff HQ frame: coaches_hq background, back button, tab switcher and floating HUD. */
export function StaffShell({
  tab,
  onSwitchTab,
  onBack,
  onOpenCareer,
  onOpenEvsk,
  scroll = false,
  bodyClassName = '',
  children,
}: StaffShellProps) {
  return (
    <ScreenFrame
      testId={`staff-screen-${tab}`}
      background={ART.backgrounds.coachesHq}
      title={<StaffTabs tab={tab} onSwitchTab={onSwitchTab} />}
      onBack={onBack ?? noop}
      onOpenCareer={onOpenCareer ?? noop}
      onOpenEvsk={onOpenEvsk ?? noop}
      scroll={scroll}
      bodyClassName={bodyClassName}
      header={<FormPill />}
    >
      {children}
    </ScreenFrame>
  );
}
