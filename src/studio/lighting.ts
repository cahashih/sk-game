import { DirectionalLight, HemisphereLight } from 'three';

export function studioLighting() {
  const key = new DirectionalLight(0xfff3eb, 2.4);
  key.position.set(-2, 4, 3);
  const rim = new DirectionalLight(0x9fe5ff, 3.8);
  rim.position.set(1, 2, -3);
  return [key, rim, new HemisphereLight(0xffffff, 0x829dc2, 1.42)];
}
