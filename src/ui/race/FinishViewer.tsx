import { Camera, Clapperboard, Eye, Pause, Play, RotateCcw, ScanLine, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { BROADCAST as B, MAX_FRAME_SEC } from '../../config/animation';
import { getStadiumById } from '../../config/stadiums';
import { t } from '../../i18n';
import type { FinishReplay } from '../../render/finishReplay';
import type { RaceModels } from '../../render/raceModels';
import type { RaceWorld } from '../../render/raceWorld';
import { OvalRenderer } from '../../render/OvalRenderer';
import type { SupportedLang } from '../../types/domain';
import { formatRaceTime } from '../format';
import { cameraLabels } from './cameraOptions';
import type { RaceArtPlan } from './prepareRace';

const views = [
  ['tv_oval', Camera],
  ['ice_level', ScanLine],
  ['chase_cam', Eye],
] as const;
interface Props {
  replay: FinishReplay;
  models: RaceModels;
  world?: RaceWorld;
  art: RaceArtPlan;
  lang: SupportedLang;
  paused: boolean;
  officialTime?: number;
}

export function FinishViewer(props: Props) {
  const [open, setOpen] = useState(false);
  if (!props.replay.duration) return null;
  return (
    <>
      <button
        type="button"
        className="replay-open"
        data-testid="btn-finish-replay"
        onClick={() => setOpen(true)}
      >
        <Clapperboard size={18} />
        {t(props.lang, 'replay.title')}
      </button>
      {open && <Player {...props} close={() => setOpen(false)} />}
    </>
  );
}
function Player({
  replay,
  models,
  world,
  art,
  lang,
  paused,
  close,
  officialTime,
}: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [renderer] = useState(() => new OvalRenderer(models, world));
  const [shot, setShot] = useState<(typeof views)[number][0]>('tv_oval');
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(true);
  const current = useRef(0);
  const redraw = useRef<() => void>(() => {});
  const end = replay.duration;
  const done = position >= end;
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    const element = canvas.current!;
    const ctx = element.getContext('2d');
    if (!ctx) return;
    const stadium = getStadiumById(replay.at(0).state.stadiumId);
    let raf = 0,
      last = performance.now();
    const draw = (dt: number) => {
      const width = element.clientWidth,
        height = element.clientHeight,
        dpr = Math.min(2, window.devicePixelRatio || 1);
      if (!width || !height) return;
      if (element.width !== Math.round(width * dpr) || element.height !== Math.round(height * dpr)) {
        element.width = Math.round(width * dpr);
        element.height = Math.round(height * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const { state, poses } = replay.at(current.current);
      renderer.render(ctx, width, height, state, stadium, dt, { ...art, replay: { shot, poses } });
    };
    const tick = (now: number) => {
      const dt = Math.max(0, Math.min(MAX_FRAME_SEC, (now - last) / 1000)) * B.replaySpeed;
      last = now;
      current.current = Math.min(end, current.current + dt);
      draw(dt);
      setPosition(current.current);
      if (current.current < end) raf = requestAnimationFrame(tick);
      else setPlaying(false);
    };
    const refresh = () => draw(0);
    redraw.current = refresh;
    refresh();
    if (playing && !paused) raf = requestAnimationFrame(tick);
    window.addEventListener('resize', refresh);
    return () => {
      window.removeEventListener('resize', refresh);
      cancelAnimationFrame(raf);
    };
  }, [playing, paused, replay, shot, renderer, art, end]);
  const seek = (seconds: number) => {
    const v = replay.seekTime(seconds);
    current.current = v;
    renderer.reset();
    setPosition(v);
    // A paused seek must redraw even when the playback flag stays false.
    redraw.current();
  };
  // The official time interpolates the line crossing within the last step.
  const clock = (officialTime ?? replay.at(end).state.raceClockSec) - (end - position);
  return (
    <dialog
      className="replay"
      data-testid="finish-replay"
      ref={dialog}
      onCancel={close}
      aria-label={t(lang, 'replay.title')}
    >
      <canvas ref={canvas} />
      <header>
        <div>
          <i />
          {t(lang, done ? 'replay.finish' : 'replay.slow')}
          <strong>×{B.replaySpeed}</strong>
        </div>
        <button
          type="button"
          aria-label={t(lang, 'replay.close')}
          data-testid="btn-close-replay"
          onClick={close}
        >
          <X />
        </button>
      </header>
      <footer>
        <div className="replay__angles">
          {views.map(([key, Icon]) => (
            <button
              type="button"
              aria-pressed={shot === key}
              key={key}
              data-testid={'replay-' + key}
              onClick={() => {
                if (shot !== key) {
                  renderer.reset();
                  setShot(key);
                }
              }}
            >
              <Icon size={18} />
              {t(lang, cameraLabels[key])}
            </button>
          ))}
        </div>
        <div className="replay__timeline">
          <button
            type="button"
            data-testid="btn-replay-play"
            aria-label={t(lang, playing ? 'replay.pause' : 'replay.play')}
            onClick={() => {
              if (done) seek(0);
              setPlaying(!playing);
            }}
          >
            {done ? <RotateCcw /> : playing ? <Pause /> : <Play />}
          </button>
          <input
            aria-label={t(lang, 'replay.position')}
            value={position}
            type="range"
            min={0}
            max={end}
            step="any"
            onChange={(e) => {
              setPlaying(false);
              seek(e.target.valueAsNumber);
            }}
          />
          <time>{formatRaceTime(clock)}</time>
        </div>
      </footer>
    </dialog>
  );
}
