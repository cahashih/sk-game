import strings from '../locales/studio.json';
import { STUDIO, type CameraView, type Technique } from '../config/studioMotion';

const query = new URLSearchParams(location.search);
const locale = query.get('lang') ?? navigator.language.split('-')[0];
const views = ['diagonal', 'side', 'front', 'back'] as const;
const modes = ['glide', 'bend', 'sprint'] as const;
const rates = ['0.25', '0.5', '1'] as const;
export const lang = locale === 'en' || locale === 'tr' ? locale : 'ru';
export const labels = strings[lang];
const icons = {
  play: 'M7 4L20 12 7 20Z',
  pause: 'M7 5V19M17 5V19',
  zoomIn: 'M5 12H19M12 5V19',
  zoomOut: 'M5 12H19',
  reset: 'M4 10A8.3 8.3 0 1 1 6 18M4 4V10H10',
  full: 'M4 9V4H9M15 4H20V9M20 15V20H15M9 20H4V15',
  orbit: 'M5 8C-5 14 9 19 18 15Q24 12 19 9M15 13L19 15 16 19M12 4V12',
};
type Icon = keyof typeof icons;
const icon = (key: Icon) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[key]}"/></svg>`;
const action = (key: Exclude<Icon, 'orbit'>) =>
  `<button id="${key}" aria-label="${labels[key]}" title="${labels[key]}">${icon(key)}</button>`;
const options = (kind: string, names: readonly string[]) =>
  names
    .map(
      (name) =>
        `<button data-${kind}="${name}" aria-pressed="false">${labels[name as keyof typeof labels] ?? name + '×'}</button>`
    )
    .join('');
export const controls = (root: HTMLElement, canvas: HTMLCanvasElement) => {
  document.title = labels.title + ' · ' + labels.sub;
  document.documentElement.lang = lang;
  canvas.setAttribute('aria-label', labels.hint);
  root.innerHTML = `
    <header>
      <div class="brand">
        <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M2 32 19 7H30L13 32Z" fill="#6efaff"/><path d="M18 32 35 7H46L29 32Z" fill="white"/><path d="M0 37H40L31 42H4Z" fill="#70efff"/></svg>
        <div><h1>${labels.title}</h1><p>${labels.sub} <b>3D</b></p></div>
      </div>
      <div class="modes glass">${options('mode', modes)}</div>
      <nav class="glass">${action('zoomOut')}${action('zoomIn')}${action('reset')}${action('full')}</nav>
    </header>
    <footer>
      <div class="views glass" role="group" aria-label="${labels.view}">${icon('orbit')}${options('view', views)}</div>
      <div class="transport glass">
        ${action('pause')}
        <input aria-label="${labels.step}" type="range" min="0" max="1000" step="1" value="0">
        <output>0%</output>
        <div class="rates" role="group" aria-label="${labels.speed}">${options('rate', rates)}</div>
      </div>
    </footer>`;
  const el = (id: string) => root.querySelector<HTMLButtonElement>('#' + id)!;
  const play = el('pause'),
    scrub = root.querySelector('input')!,
    readout = root.querySelector('output')!;
  // A review link can open a specific frame, in the same units as the scrubber.
  const view = views.find((v) => v === query.get('view')) ?? 'diagonal';
  const step = query.get('step') ?? '';
  const paused = /^\d{1,4}$/.test(step) && Number(step) <= Number(scrub.max);
  const state = {
    playing: !paused,
    rate: Number(rates.find((r) => r === query.get('rate')) ?? '1'),
    mode: (modes.find((m) => m === query.get('mode')) ?? 'glide') as Technique,
    phase: paused ? Number(step) / 1000 : 0.035,
    yaw: STUDIO.views[view] as number,
    angle: STUDIO.orbitHeight as number,
    zoom: 1,
    view: view as CameraView | '',
  };
  const paint = () => {
    for (const button of root.querySelectorAll(
      'button[data-mode],button[data-rate],button[data-view]'
    )) {
      const data = (button as HTMLButtonElement).dataset;
      const active =
        data.mode === state.mode || data.rate === String(state.rate) || data.view === state.view;
      button.setAttribute('aria-pressed', String(active));
    }
    const key = state.playing ? 'pause' : 'play';
    play.innerHTML = icon(key);
    play.title = labels[key];
    play.setAttribute('aria-label', labels[key]);
  };
  const zoom = (factor: number) => (state.zoom = Math.max(0.65, Math.min(2.5, state.zoom * factor)));
  function preset(view: CameraView) {
    state.view = view;
    state.angle = STUDIO.orbitHeight;
    const delta = STUDIO.views[view] - state.yaw;
    state.yaw += delta - 360 * Math.round(delta / 360);
  }
  play.onclick = () => {
    state.playing = !state.playing;
    paint();
  };
  el('reset').onclick = () => {
    preset('diagonal');
    state.zoom = 1;
    paint();
  };
  el('zoomIn').onclick = () => zoom(1.13);
  el('zoomOut').onclick = () => zoom(1 / 1.13);
  if (!document.fullscreenEnabled) el('full').remove();
  else
    el('full').onclick = () =>
      void (
        document.fullscreenElement
          ? document.exitFullscreen()
          : document.documentElement.requestFullscreen()
      ).catch(() => el('full').remove());
  root
    .querySelectorAll<HTMLButtonElement>('button[data-mode],button[data-rate],button[data-view]')
    .forEach((button) => {
      button.onclick = () => {
        const { mode, view, rate } = button.dataset;
        if (mode) state.mode = mode as Technique;
        if (view) preset(view as CameraView);
        if (rate) state.rate = Number(rate);
        paint();
      };
    });
  scrub.oninput = () => {
    state.phase = Number(scrub.value) / 1000;
    state.playing = false;
    paint();
  };
  const pointers = new Map<number, { x: number; y: number }>();
  const span = () => {
    const [a, b] = Array.from(pointers.values());
    return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  canvas.onpointermove = (e) => {
    const point = pointers.get(e.pointerId);
    if (!point) return;
    const dx = e.clientX - point.x,
      dy = e.clientY - point.y,
      previous = span();
    point.x = e.clientX;
    point.y = e.clientY;
    if (previous > 0) {
      zoom(span() / previous);
      return;
    }
    state.yaw -= dx * 0.38;
    state.angle = Math.min(58, Math.max(1, state.angle + dy * 0.22));
    if (state.view) {
      state.view = '';
      paint();
    }
  };
  canvas.onlostpointercapture = (e) => pointers.delete(e.pointerId);
  canvas.onwheel = (e) => {
    e.preventDefault();
    zoom(Math.exp(-e.deltaY * 0.0012));
  };
  document.oncontextmenu = (e) => e.preventDefault();
  document.onkeydown = (e) => {
    if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      play.click();
    }
    if (e.key === 'Home' && e.target !== scrub) el('reset').click();
  };
  paint();
  return {
    state,
    progress() {
      const value = Math.round(state.phase * 1000);
      const pct = Math.floor(value * 0.1) + '%';
      if (scrub.valueAsNumber !== value) scrub.valueAsNumber = value;
      if (readout.textContent !== pct) readout.textContent = pct;
      scrub.style.setProperty('--pos', pct);
    },
  };
};
