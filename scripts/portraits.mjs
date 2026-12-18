// Run inside the local Vite origin. Portraits use the same skeleton, shader and hair as the race.
export async function renderPortraits() {
  const { Scene, OrthographicCamera, WebGLRenderer, Vector3 } = await import('three');
  const { athlete } = await import('/src/studio/athlete.ts');
  const { raceStride } = await import('/src/render/raceStride.ts');
  const { studioLighting } = await import('/src/studio/lighting.ts');
  const { KITS } = await import('/src/config/skatingKits.ts');
  const { FACES, portraitPath } = await import('/src/config/appearance.ts');
  const scene = new Scene(),
    model = athlete(await (await fetch('/src/studio/mesh/suit.bin')).arrayBuffer());
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  scene.add(model.root, ...studioLighting());
  const result = {};
  for (const mode of ['portrait', 'win', 'rest', 'race']) {
    const win = mode === 'win',
      race = mode === 'race',
      full = mode !== 'portrait';
    const pose = raceStride(
      {
        cycle: race ? 0.06 : 0.415,
        turn: 0,
        lean: 0,
        arms: race ? 2 : 0,
        tuck: 0,
        effort: race ? 1 : 0,
        impulse: 0,
        coast: race ? 0 : 1,
        won: win,
      },
      500,
      race ? 400 : 0
    ).frame;
    model.update(pose);
    const center = race
      ? new Vector3(0, 0.61, 0)
      : full
        ? new Vector3(0, 0.92, 0)
        : pose.bones.head.origin.clone();
    if (!full) center.y -= 0.015;
    const h = race ? 0.8 : full ? 1.06 : 0.182,
      w = race ? 1.16 : full ? 0.71 : h;
    const cam = new OrthographicCamera(-w, w, h, -h, 0.1, 12);
    cam.position.copy(center).add(new Vector3(race ? -3.2 : -2.95, 0.28, 4));
    cam.lookAt(center);
    renderer.setSize(race ? 696 : full ? 474 : 256, race ? 480 : full ? 708 : 256);
    for (const division of ['women', 'men'])
      for (const [id] of FACES.entries()) {
        model.appearance(division === 'women', id, false, win ? 1 : mode === 'rest' ? -0.84 : 0.32);
        model.dress(KITS.player);
        renderer.render(scene, cam);
        result[portraitPath(division, id, full ? mode : '')] = renderer.domElement
          .toDataURL('image/webp', 0.92)
          .split(',')[1];
      }
  }
  model.dispose();
  renderer.dispose();
  return result;
}
