import {
  Color,
  Group,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Texture,
  Vector3,
  WebGLRenderer,
  MirroredRepeatWrapping,
  LinearFilter,
} from 'three';
import { studioLighting } from './lighting';
import { STUDIO as C } from '../config/studioMotion';
import type { Frame } from './stride';

const iceShader = /*glsl*/ `
varying vec3 world;
uniform float distanceM;
uniform vec3 left, right, hip;
float noise(vec2 p){return fract(sin(dot(mod(p,1000.),vec2(123.3,287.1)))*41213.2);}
float shadow(vec3 foot){
  vec2 d=(world.xz-foot.xz)/vec2(.068,.27);
  return exp(-dot(d,d)*.78-14.*foot.y);
}
void main(){
  vec2 p=world.xz+vec2(0.,distanceM);
  if(length(world.xz)>13.)discard;
  float fog=smoothstep(1.,16.,length(world.xz));
  vec3 ice=mix(vec3(.64,.82,.94),vec3(.87,.971,1.),exp(-.09*dot(world.xz,world.xz)));
  float strips=abs(fract(p.y*.35)*2.-1.);
  ice+=vec3(.067,.041,.018)*pow(strips,6.)*smoothstep(.15,2.,length(world.xz));
  float lane=abs(abs(p.x)-1.9);
  float alias=min(.075,max(.001,fwidth(lane)));
  ice=mix(ice,vec3(.92,.125,.23),.88*(1.-smoothstep(.026-alias,.026+alias,lane)));
  ice=mix(ice,vec3(.092,.381,.64),.8*(1.-smoothstep(.055,.058,abs(abs(p.x)-2.15))));
  float dash=abs(p.x+.94);
  if(fract(p.y*.39)<.53)ice=mix(ice,vec3(.3,.59,.78),.65*(1.-smoothstep(.014,.019,dash)));
  float cuts=sin(224.*p.x+sin(p.y*1.7)*6.+p.y*21.);
  ice+=(.007*cuts+.013*noise(floor(p*vec2(280.,15.))))*(1.-fog);
  ice=mix(ice,vec3(.66,.84,.945),fog*.74);
  vec2 d=(world.xz-hip.xz-vec2(.12,-.11))/vec2(.44,.67);
  float contact=shadow(left)+shadow(right);
  float ao=.21*exp(-dot(d,d))+.39*contact;
  ice*=1.-ao*vec3(1.,.79,.58);
  ice=mix(ice,vec3(.11,.38,.59),smoothstep(12.1,13.,length(world.xz)));
  gl_FragColor=vec4(ice,.81+.18*fog);
}`;

export function arena(canvas: HTMLCanvasElement, pano: Texture, body: Group) {
  const renderer = new WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.autoClear = false;
  renderer.setClearColor(new Color(0x152a49));
  const camera = new PerspectiveCamera(C.fov, 1, 0.05, 110);
  const scene = new Scene(),
    ground = new Scene();
  scene.add(body, ...studioLighting());
  const uniforms = {
    left: { value: new Vector3() },
    right: { value: new Vector3() },
    hip: { value: new Vector3() },
    distanceM: { value: 0 },
  };
  const ice = new Mesh(
    new PlaneGeometry(100, 100),
    new ShaderMaterial({
      transparent: true,
      uniforms,
      vertexShader: `varying vec3 world;
    void main(){world=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);}`,
      fragmentShader: iceShader,
    })
  );
  ice.rotation.x = -Math.PI / 2;
  ground.add(ice);
  const sky = new Scene();
  pano.wrapS = MirroredRepeatWrapping;
  pano.magFilter = LinearFilter;
  const background = new ShaderMaterial({
    depthWrite: false,
    depthTest: false,
    uniforms: {
      pano: { value: pano },
      shift: { value: 0 },
      horizon: { value: 0.3 },
      aspect: { value: 1 },
    },
    vertexShader: `varying vec2 st;
    void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: `
    varying vec2 st;
    uniform sampler2D pano;
    uniform float shift,horizon,aspect;
    void main(){
      vec2 uv=vec2((st.x-.5)*aspect*.61+shift, (st.y-horizon)*1.32+.008);
      vec3 c=textureLod(pano,uv,1.8).rgb;
      float lights=pow(max(0.,sin(uv.x*56.)),10.);
      c*=vec3(.54,.67,.85);
      c+=vec3(.49,.72,.92)*.26*exp(-3.*abs(st.y-horizon));
      c+=vec3(.52,.81,.99)*lights*exp(-4.*abs(st.y-.92))*.35;
      c*=1.-.53*smoothstep(.72,1.,st.y);
      gl_FragColor=vec4(c,1.);
    }`,
  });
  const wall = new Mesh(new PlaneGeometry(2, 2), background);
  wall.frustumCulled = false;
  sky.add(wall);
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, C.maxPixelRatio));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  resize();
  return {
    resize,
    draw(frame: Frame, yaw: number, elevation: number, zoom: number, distance: number) {
      const aspect = camera.aspect;
      const target = new Vector3(frame.cameraX, 0.46, 0.035);
      const shortView = canvas.clientHeight > 520 && canvas.clientHeight < 630;
      const radius = Math.max(shortView ? 4.25 : 3.91, 3.66 / aspect) / zoom;
      camera.position
        .set(
          Math.sin(yaw) * Math.cos(elevation),
          Math.sin(elevation),
          Math.cos(yaw) * Math.cos(elevation)
        )
        .multiplyScalar(radius)
        .add(target);
      camera.lookAt(target);
      camera.updateMatrixWorld();
      const boards = target.clone().sub(camera.position).setY(0).setLength(13).add(target);
      boards.y = 0;
      background.uniforms.horizon.value = (boards.project(camera).y + 1) * 0.5;
      background.uniforms.aspect.value = aspect;
      background.uniforms.shift.value = 0.5 + yaw * 0.61 + distance * Math.sin(yaw) * 0.014;
      uniforms.left.value.copy(frame.left.origin);
      uniforms.right.value.copy(frame.right.origin);
      uniforms.hip.value.copy(frame.bones.hips.origin);
      uniforms.distanceM.value = distance;
      renderer.clear();
      renderer.render(sky, camera);
      body.scale.y = -1;
      renderer.render(scene, camera);
      body.scale.y = 1;
      renderer.clearDepth();
      renderer.render(ground, camera);
      renderer.render(scene, camera);
    },
  };
}
