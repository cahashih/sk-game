import { useState } from 'react';
import { PanelTop, Minimize2, PanelBottom } from 'lucide-react';
import { t, type SupportedLang } from '../../i18n';

const layouts = [
  { id: 'tv', label: 'race.hudTv', Icon: PanelTop },
  { id: 'focus', label: 'race.hudFocus', Icon: Minimize2 },
  { id: 'deck', label: 'race.hudDeck', Icon: PanelBottom },
] as const;
type Layout = (typeof layouts)[number]['id'];
export const DEFAULT_HUD_LAYOUT: Layout = 'tv';
const preference = 'skating.hud.v1';

function initial(): Layout {
  try {
    const saved = window.localStorage.getItem(preference);
    return layouts.find(({ id }) => id === saved)?.id ?? DEFAULT_HUD_LAYOUT;
  } catch {
    return DEFAULT_HUD_LAYOUT;
  }
}

export function useHudLayout() {
  const [layout, setLayout] = useState(initial);
  function choose(id: Layout) {
    setLayout(id);
    try {
      window.localStorage.setItem(preference, id);
    } catch {
      /* The choice still works for the open race with storage disabled. */
    }
  }
  return { layout, choose };
}

export function HudLayoutPicker({
  lang,
  layout,
  choose,
}: ReturnType<typeof useHudLayout> & { lang: SupportedLang }) {
  return (
    <fieldset className="hud-layout">
      <legend>{t(lang, 'race.hudLayout')}</legend>
      {layouts.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          aria-pressed={layout === id}
          data-testid={'hud-layout-' + id}
          onClick={() => choose(id)}
        >
          <Icon size={20} aria-hidden="true" />
          {t(lang, label)}
        </button>
      ))}
    </fieldset>
  );
}
