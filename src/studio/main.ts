import { TextureLoader } from 'three';
import path from './mesh/suit.bin?url';
import { STUDIO as C } from '../config/studioMotion';
import { athlete } from './athlete';
import { arena } from './arena';
import { sampleStride } from './stride';
import { controls, labels } from './controls';
import './studio.css';

const root = document.querySelector('main')!;
const canvas = document.querySelector('canvas')!;
async function start() {
  const [response, texture] = await Promise.all([
    fetch(path),
    new TextureLoader().loadAsync('./race/pano_indoor.webp'),
  ]);
  if (!response.ok) throw new Error('Mesh unavailable');
  const model = athlete(await response.arrayBuffer());
  const stage = arena(canvas, texture, model.root);
  const ui = controls(root, canvas),
    state = ui.state;
  const rad = Math.PI / 180;
  let yaw = state.yaw,
    angle = state.angle,
    zoom = state.zoom,
    bend = Number(state.mode === 'bend'),
    sprint = Number(state.mode === 'sprint'),
    travel = 0;
  let previous = 0,
    raf = 0,
    dirty = true;
  const follow = (a: number, b: number, t: number) => (Math.abs(a - b) < 0.0001 ? b : a + (b - a) * t);
  function tick(now: number) {
    const dt = previous ? Math.max(0, Math.min(C.stepLimit, (now - previous) / 1000)) : 0;
    previous = now;
    const mix = 1 - Math.exp(-C.response * dt);
    const moving =
      yaw !== state.yaw ||
      angle !== state.angle ||
      zoom !== state.zoom ||
      bend !== Number(state.mode === 'bend') ||
      sprint !== Number(state.mode === 'sprint');
    if (state.playing || dirty || moving) {
      yaw = follow(yaw, state.yaw, mix);
      angle = follow(angle, state.angle, mix);
      zoom = follow(zoom, state.zoom, mix);
      bend = follow(bend, Number(state.mode === 'bend'), mix);
      sprint = follow(sprint, Number(state.mode === 'sprint'), mix);
      if (state.playing) {
        const glide = 1 - bend - sprint;
        const rate = C.rates.glide * glide + C.rates.bend * bend + C.rates.sprint * sprint;
        const speed = C.speed.glide * glide + C.speed.bend * bend + C.speed.sprint * sprint;
        state.phase = (state.phase + rate * dt * state.rate) % 1;
        travel += speed * C.iceSpeedScale * dt * state.rate;
      }
      const frame = sampleStride(state.phase, bend, sprint);
      model.update(frame);
      stage.draw(frame, yaw * rad, angle * rad, zoom, travel);
      ui.progress();
      dirty = false;
      if (!document.body.dataset.ready) document.body.dataset.ready = 'true';
    }
    raf = requestAnimationFrame(tick);
  }
  function resume() {
    cancelAnimationFrame(raf);
    previous = 0;
    if (!document.hidden) raf = requestAnimationFrame(tick);
  }
  document.addEventListener('input', () => {
    dirty = true;
  });
  document.addEventListener('visibilitychange', resume);
  window.addEventListener('blur', () => cancelAnimationFrame(raf));
  window.addEventListener('focus', resume);
  window.addEventListener('resize', () => {
    stage.resize();
    dirty = true;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    dirty = true;
    resume();
  });
  resume();
}
void start().catch((error: unknown) => {
  if (import.meta.env.DEV) console.error(error);
  root.innerHTML = '<div role="alert"></div>';
  root.firstElementChild!.textContent = labels.error;
});
