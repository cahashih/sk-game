import {
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  ShaderMaterial,
  TubeGeometry,
  Vector3,
} from 'three';

export type Point = [number, number, number];
export const enamel = (color: number, roughness = 0.26, metalness = 0.16) =>
  new MeshStandardMaterial({ color, roughness, metalness, side: DoubleSide });
const carbon = enamel(0x081329, 0.36);
const vis = new ShaderMaterial({
  side: DoubleSide,
  uniforms: { tint: { value: new Color(0x0dcfff).convertLinearToSRGB() } },
  vertexShader: `
varying vec3 dir;
void main(){
  vec3 p=(modelViewMatrix*vec4(position,1.)).xyz;
  dir=reflect(normalize(p),normalize(normalMatrix*normal));
  gl_Position=projectionMatrix*vec4(p,1.);
}`,
  fragmentShader: `
uniform vec3 tint;
varying vec3 dir;
void main(){
  vec3 r=normalize(dir);
  float h=.51+.39*r.y+.09*r.x;
  vec3 c=mix(vec3(.018,.049,.16),tint,smoothstep(.15,.64,h));
  c+=vec3(.24,.16,.41)*(1.-smoothstep(.0,.91,h+.74));
  c+=.56*exp(-abs(h-.376)*32.)*vec3(.55,.93,1.);
  c+=.97*exp(-abs(h-.41)*86.)*smoothstep(.35,.47,fract(r.x*13.));
  c+=vec3(.53,.69,.97)*exp(-abs(h-.23)*72.);gl_FragColor=vec4(c,1.);
}`,
});

type Material = MeshStandardMaterial | ShaderMaterial;
export function surface(
  root: Group,
  m: Material,
  p: (u: number, t: number) => Point,
  cols = 40,
  rows = 12
) {
  const xyz: number[] = [],
    triangles: number[] = [];
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      xyz.push(...p(i / cols, j / rows));
      if (i && j) {
        const k = j * (cols + 1) + i;
        triangles.push(k - cols - 2, k - 1, k, k - cols - 2, k, k - cols - 1);
      }
    }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(xyz, 3));
  geo.setIndex(triangles);
  geo.computeVertexNormals();
  const mesh = new Mesh(geo, m);
  root.add(mesh);
  return mesh;
}
export function cord(root: Group, m: Material, points: Point[], r: number) {
  const path = new CatmullRomCurve3(points.map((p) => new Vector3(...p)));
  root.add(new Mesh(new TubeGeometry(path, Math.max(8, points.length), r, 6), m));
}
function trim(root: Group, m: Material, at: (u: number) => Point, r: number) {
  cord(
    root,
    m,
    Array.from({ length: 41 }, (_, i) => at(i / 40)),
    r
  );
}
/** Wraparound lenses sit on the nose and continue into slim arms over each ear. */
export function glasses() {
  const root = new Group();
  const accent = enamel(0xd90723);
  root.name = 'glasses';
  for (const sign of [-1, 1]) {
    const arm: Point[] = [
      [sign * 0.079, 0.044, 0.049],
      [sign * 0.079, 0.043, 0.02],
      [sign * 0.078, 0.041, -0.006],
      [sign * 0.076, 0.031, -0.028],
      [sign * 0.072, 0.018, -0.035],
    ];
    cord(root, accent, arm, 0.0052);
    cord(root, carbon, arm.slice(2), 0.0055);
  }
  const lens = (u: number, v: number): Point => {
    const angle = (2 * u - 1) * 1.335;
    const edge = Math.abs(Math.sin(angle));
    const r = 1 - 0.043 * (1 - v) ** 2;
    return [
      0.082 * Math.sin(angle) * r,
      0.008 +
        0.026 * edge ** 4 +
        0.044 * v * (1 - 0.66 * edge ** 4) +
        0.014 * Math.exp(-97 * angle ** 2) * (1 - v),
      0.017 + 0.111 * r * Math.cos(angle),
    ];
  };
  const mirror = vis.clone();
  surface(root, mirror, lens, 52, 8);
  trim(root, carbon, (u) => lens(u, 1), 0.004);
  trim(root, carbon, (u) => lens(u, 0), 0.0016);
  return {
    root,
    accent,
    setLens(hex = 0x0dcfff) {
      mirror.uniforms.tint.value.setHex(hex).convertLinearToSRGB();
    },
  };
}
