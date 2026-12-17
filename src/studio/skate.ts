import {
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  ShaderMaterial,
  Shape,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { STUDIO as C } from '../config/studioMotion';
import type { Boot } from './stride';
import { cord, enamel, surface, type Point } from './equipment';

// Sections from heel to toe, in metres relative to the blade contact point.
// Z, half width, sole height, top. The arch and the upturned toe are
// independent of the instep. A low collar encloses the rotating ankle.
const profile = [
  [-0.067, 0, 0.097, 0.097],
  [-0.063, 0.016, 0.072, 0.135],
  [-0.054, 0.027, 0.061, 0.151],
  [-0.038, 0.035, 0.058, 0.159],
  [-0.016, 0.04, 0.058, 0.166],
  [0.006, 0.041, 0.061, 0.168],
  [0.027, 0.04, 0.066, 0.163],
  [0.046, 0.039, 0.069, 0.149],
  [0.065, 0.038, 0.068, 0.13],
  [0.088, 0.042, 0.062, 0.113],
  [0.112, 0.045, 0.058, 0.104],
  [0.135, 0.046, 0.058, 0.099],
  [0.155, 0.044, 0.059, 0.097],
  [0.173, 0.039, 0.061, 0.095],
  [0.188, 0.029, 0.065, 0.092],
  [0.196, 0.016, 0.069, 0.087],
  [0.199, 0, 0.078, 0.078],
] as const;

function shoe(u: number, v: number, pad = 0): Point {
  const end = profile.length - 1;
  const step = v * end;
  const i = Math.min(end - 1, Math.floor(step));
  const t = step - i;
  function shape(k: number) {
    const a = profile[Math.max(0, i - 1)][k],
      b = profile[i][k],
      c = profile[i + 1][k],
      d = profile[Math.min(end, i + 2)][k];
    return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  }
  const theta = -2 * Math.PI * u;
  const base = shape(2),
    top = shape(3);
  const round = (n: number) => Math.sign(n) * Math.abs(n) ** 0.78;
  return [
    (shape(1) + pad) * round(Math.sin(theta)),
    (top + base) * 0.5 + ((top - base) * 0.5 + pad) * round(Math.cos(theta)),
    shape(0),
  ];
}

// Paint in the boot's own coordinates so seams follow the heel hinge.
// A thin sweep over the heel counter leaves the instep dark and compact.
const leather = new ShaderMaterial({
  uniforms: { bootTier: { value: 0 } },
  side: DoubleSide,
  vertexShader: `
    varying vec3 localPos, nrm, viewDir;
    void main() {
      localPos=position;
      nrm=normalize(mat3(modelMatrix)*normal);
      vec4 world=modelMatrix*vec4(position,1.);
      viewDir=cameraPosition-world.xyz;
      gl_Position=projectionMatrix*viewMatrix*world;
    }
  `,
  fragmentShader: `
    uniform float bootTier;
    varying vec3 localPos, nrm, viewDir;
    float line(float d,float w){
      float a=clamp(.65*fwidth(d),.0002,.004);
      return 1.-smoothstep(w-a,w+a,abs(d));
    }
    void main(){
      vec3 n=normalize(nrm), v=normalize(viewDir);
      float x=abs(localPos.x),y=localPos.y,z=localPos.z;
      vec3 ink=vec3(.035,.056,.104);
      vec3 carbon=vec3(.03,.044,.070);
      vec3 crimson=vec3(.93,.034,.105);
      vec3 white=vec3(.89,.94,1.);
      float counter=.074+.053*(1.-smoothstep(-.044,.089,z));
      float side=smoothstep(.018,.034,x);
      float sweep=smoothstep(-.011,.016,.136-z);
      float seam=y-counter;
      vec3 upper=mix(ink,vec3(.079,.111,.166),smoothstep(.067,.144,y));
      upper=mix(upper,white,line(seam,.002+.009*(1.-smoothstep(-.038,.12,z)))*sweep);
      upper=mix(upper,crimson,line(seam+.016,.004)*sweep);
      // Only colour and stitch panels change. All variants share the same
      // physical sole, keeping the ankle locked to the animated shell.
      if(bootTier>0.5){
        float heel=1.-smoothstep(-.003,.003,y-counter-.014+.26*z);
        float lacePanel=smoothstep(.021,.038,z)*(1.-smoothstep(.021,.031,x))*smoothstep(.081,.101,y);
        vec3 brass=vec3(.92,.675,.29);
        if(bootTier<1.5){
          upper=mix(white,ink,heel*(1.-smoothstep(.014,.081,z)));
          upper=mix(upper,ink,lacePanel);
          upper=mix(upper,brass,line(x-.002,.001)*lacePanel);
        }else if(bootTier<2.5){
          upper=mix(ink,brass,max(heel*(1.-smoothstep(.003,.051,z)),lacePanel));
          upper=mix(upper,crimson,line(y-counter-.014+.26*z,.0018)*sweep);
        }else if(bootTier>3.5 && bootTier<4.5){
          upper=mix(vec3(.04,.21,.76),white,max(heel*(1.-smoothstep(.006,.061,z)),lacePanel));
          upper=mix(upper,white,smoothstep(.144,.163,y));
        }else{
          float twill=sin(1210.*(y+z))*sin(1210.*(y-z));
          bool wave=bootTier>5.5;
          bool drive=bootTier>4.5 && !wave;
          vec3 shell=wave?white:(drive?crimson:ink);
          upper=mix(shell,carbon*(1.+.38*twill),heel);
          vec3 stripe=wave?vec3(.03,.54,.48):vec3(.62,.805,.96);
          upper=mix(upper,stripe,line(y-counter-.014+.26*z,drive?.0015:.007)*sweep);
          upper=mix(upper,bootTier>3.5?ink:crimson,line(x-.002,.0015)*lacePanel);
        }
      }
      float arch=.067+.011*exp(-1150.*pow(abs(z-.052),2.))+.012*smoothstep(.157,.2,z);
      float weave=sin(1870.*(y+z))*sin(1640.*(y-z));
      float detail=1.-smoothstep(.001,.004,fwidth(z)+fwidth(y));
      upper=mix(carbon*(1.+.27*weave*detail),upper,smoothstep(arch-.002,arch+.001,y));
      upper=mix(upper,vec3(.39,.55,.72),line(y-arch,.0008)*side);
      upper=mix(upper,ink,line(z-.151+.32*(y-.094),.0025)*smoothstep(.072,.086,y));
      // Recessed tongue and narrow raised welts along the lace stays.
      float tongue=smoothstep(.021,.046,z)*(1.-smoothstep(.124,.143,z))
                  *smoothstep(.080,.095,y);
      float welt=x-(.022+.004*smoothstep(.038,.133,z));
      if(bootTier<.5)upper=mix(upper,vec3(.016,.03,.063),tongue*(1.-smoothstep(-.003,0.,welt)));
      upper+=vec3(.1,.125,.18)*line(welt,.0015)*tongue;
      upper=mix(upper,vec3(.035,.045,.06),smoothstep(.154,.162,y));
      float diffuse=.57+.46*dot(n,normalize(vec3(-.44,.78,.62)));
      float rim=pow(1.-clamp(dot(n,v),0.,1.),3.);
      float shine=pow(max(0.,dot(n,normalize(v+vec3(-.55,.76,.43)))),36.);
      float glint=pow(max(0.,dot(n,normalize(v+vec3(.67,.62,-.51)))),23.);
      vec3 c=upper*(diffuse+.19)+vec3(.55,.74,.96)*(.24*rim+.35*glint)+.30*shine;
      gl_FragColor=vec4(c,1.);
    }
  `,
});

const graphite = enamel(0x162438, 0.31, 0.31);
const brushed = enamel(0xb7d2ef, 0.25, 0.54);
const bright = enamel(0xe4f6ff, 0.22, 0.25);
const laces = enamel(0xc3d2e7, 0.56, 0.04);
const red = enamel(0xbb1230, 0.29);

function metal(root: Group, m: MeshStandardMaterial, width: number, profile: [number, number][]) {
  const shape = new Shape();
  for (const [i, [z, y]] of profile.entries()) i === 0 ? shape.moveTo(-z, y) : shape.lineTo(-z, y);
  shape.closePath();
  const geo = new ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
  geo.rotateY(Math.PI / 2);
  geo.translate(-width / 2, 0, 0);
  root.add(new Mesh(geo, m));
}

function axle(group: Group, material: MeshStandardMaterial, radius: number, width: number) {
  const part = new Mesh(new CylinderGeometry(radius, radius, width, 16), material);
  part.rotation.z = Math.PI / 2;
  part.position.set(0, C.hingeHeight, C.hinge);
  group.add(part);
}

function runner(root: Group) {
  const rear = C.bladeRear,
    front = C.bladeFront;
  // Shallow rocker with a bright edge and a tubular spine, kept separate
  // from the moving shoe. Both supports stay on the runner.
  metal(root, brushed, 0.0014, [
    [rear, 0.012],
    [rear + 0.004, 0.0045],
    [rear + 0.016, 0.0018],
    [-0.086, 0.0008],
    [0.09, 0.0008],
    [front - 0.03, 0.0017],
    [front - 0.013, 0.003],
    [front, 0.009],
    [front, 0.014],
    [rear, 0.014],
  ]);
  metal(root, bright, 0.0016, [
    [rear + 0.016, 0.0018],
    [-0.086, 0.0008],
    [0.09, 0.0008],
    [front - 0.03, 0.0017],
    [front - 0.013, 0.003],
    [front - 0.013, 0.0047],
    [rear + 0.016, 0.0038],
  ]);
  cord(
    root,
    graphite,
    [
      [0, 0.014, rear + 0.004],
      [0, 0.014, front - 0.009],
    ],
    0.0048
  );
  metal(root, graphite, 0.014, [
    [-0.055, 0.016],
    [-0.041, 0.046],
    [-0.015, 0.046],
    [-0.007, 0.016],
  ]);
  metal(root, brushed, 0.015, [
    [-0.047, 0.018],
    [-0.037, 0.044],
    [-0.02, 0.044],
    [-0.014, 0.018],
  ]);
  metal(root, graphite, 0.032, [
    [-0.047, 0.044],
    [-0.048, 0.052],
    [-0.009, 0.052],
    [-0.01, 0.044],
  ]);
  const z = C.hinge;
  metal(root, brushed, 0.016, [
    [z - 0.041, 0.017],
    [z - 0.013, 0.052],
    [z + 0.009, 0.052],
    [z + 0.022, 0.017],
  ]);
  metal(root, graphite, 0.017, [
    [z - 0.031, 0.017],
    [z - 0.014, 0.039],
    [z + 0.004, 0.039],
    [z + 0.013, 0.017],
  ]);
  axle(root, graphite, 0.0105, 0.038);
  axle(root, red, 0.0075, 0.04);
  axle(root, bright, 0.0032, 0.041);
}

function bootShell(upper: Group) {
  // Wind the shell outwards and put the parameter seam under the sole.
  // Laces still use u = 0 on the centreline of the tongue.
  surface(upper, leather, (u, v) => shoe(0.5 - u, v), 32, 48).name = 'boot-shell';
  // Matching heel pad and pivot bridge are fastened to the boot.
  metal(upper, graphite, 0.034, [
    [-0.046, 0.052],
    [-0.046, 0.062],
    [-0.012, 0.062],
    [-0.012, 0.052],
  ]);
  const z = C.hinge;
  metal(upper, graphite, 0.028, [
    [z - 0.024, 0.063],
    [z - 0.014, 0.05],
    [z + 0.01, 0.05],
    [z + 0.023, 0.063],
  ]);
  for (let n = 0; n < 5; n++) {
    const t = 0.42 + n * 0.048;
    for (const sign of [-1, 1]) {
      const points: Point[] = [];
      for (let j = 0; j <= 4; j++) {
        points.push(
          shoe(sign * (0.074 - 0.037 * j), t + j * 0.011, 0.0015 + (sign > 0 ? 0.001 : 0))
        );
      }
      cord(upper, laces, points, 0.00135);
    }
  }
}

// Batch only rigid siblings. The blade and heel must still transform
// independently, and the shell shader needs the original local positions.
function batchHardware(group: Group) {
  const batches = new Map<MeshStandardMaterial, Mesh[]>();
  for (const child of group.children) {
    if (!(child instanceof Mesh) || !(child.material instanceof MeshStandardMaterial)) continue;
    const batch = batches.get(child.material) ?? [];
    batch.push(child);
    batches.set(child.material, batch);
  }
  for (const [material, meshes] of batches) {
    if (meshes.length === 1) continue;
    const indexed = meshes.every((m) => m.geometry.index);
    const parts = meshes.map((mesh) => {
      mesh.updateMatrix();
      const geo = mesh.geometry;
      const part = !indexed && geo.index ? geo.toNonIndexed() : geo;
      return part.applyMatrix4(mesh.matrix);
    });
    const merged = mergeGeometries(parts);
    if (!merged) throw new Error('Incompatible skate geometry');
    group.remove(...meshes);
    group.add(new Mesh(merged, material));
  }
}

export function skate() {
  const root = new Group(),
    hinge = new Group(),
    upper = new Group();
  root.add(hinge);
  hinge.add(upper);
  hinge.position.set(0, C.hingeHeight, C.hinge);
  upper.position.copy(hinge.position).negate();
  runner(root);
  bootShell(upper);
  batchHardware(root);
  batchHardware(upper);
  const rail = root.children.find(
    (child) => child instanceof Mesh && child.material === graphite
  ) as Mesh;
  const railFinish = graphite.clone();
  rail.material = railFinish;
  const pivot = root.children.find(
    (child) => child instanceof Mesh && child.material === red
  ) as Mesh;
  const shell = upper.getObjectByName('boot-shell') as Mesh;
  const finish = leather.clone();
  shell.material = finish;
  const cords = upper.children.find(
    (child) => child instanceof Mesh && child.material === laces
  ) as Mesh;
  const classicLace = laces.clone();
  classicLace.color.setHex(0xf6cd79);
  cords.material = classicLace;
  return {
    dress(style: number, fixedBlade = false, railColor?: number) {
      railFinish.color.setHex(railColor ?? (fixedBlade ? 0xcd892d : 0x162438));
      pivot.visible = !fixedBlade;
      finish.uniforms.bootTier.value = style;
      cords.visible = style === 0 || style === 2 || style === 4;
      classicLace.color.setHex(style === 2 ? 0xf6cd79 : style === 4 ? 0xffffff : 0xc3d2e7);
    },
    root,
    upper,
    update(b: Boot) {
      root.position.copy(b.origin);
      root.quaternion.copy(b.q);
      hinge.rotation.x = b.clap;
    },
  };
}
