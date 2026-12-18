import {
  Bone,
  Color,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Skeleton,
  SkinnedMesh,
  ShaderMaterial,
  Vector2,
  Vector4,
} from 'three';
import rig from './mesh/suit.json';
import { bind, type Joint } from './stride';

// Colour panels are cut in bind space. Their seams stay attached to the fabric
// even when the pose changes, without a separate diffuse texture for every team.
const vertexShader = /* glsl */ `
#include <skinning_pars_vertex>
varying vec3 rest, normalW, world;
uniform vec2 sunOffset;
attribute vec3 femaleDelta, femaleNormal;
uniform float division, stayer;
uniform vec4 shape;
void main(){
  rest=position;
  vec3 objectNormal=mix(normal,femaleNormal,division);
  vec3 transformed=position+division*femaleDelta;
  float front=smoothstep(.04,.135,rest.z)*smoothstep(.685,.72,rest.y);
  float lower=front*(1.-smoothstep(.73,.782,rest.y));
  float cheek=front*(1.-smoothstep(.0,.04,abs(rest.y-.785)));
  transformed.x*=1.+shape.x*lower+shape.y*cheek*.65;
  transformed.x*=1.+division*.09*lower;
  transformed.y-=division*.007*lower;
  transformed.z+=shape.z*cheek*(1.-smoothstep(.008,.023,abs(rest.x)));
  transformed.y-=lower*shape.w;
  // Reduce upper-body bulk for distance athletes without changing contact points.
  float torso=smoothstep(.13,.35,rest.y)*(1.-smoothstep(.56,.69,rest.y));
  transformed.x*=1.-torso*(.048*stayer+.05*division);
  transformed.z*=1.-torso*.08*stayer;
  // Keep the trapezius continuous with the nape. Only taper at the throat.
  float neck=smoothstep(.598,.693,rest.y)*(1.-smoothstep(.704,.794,rest.y));
  float throat=smoothstep(.019,.087,rest.z);
  transformed.x*=1.-.095*neck*(1.-smoothstep(.062,.11,abs(rest.x)));
  float jaw=1.-smoothstep(.087,.132,rest.z);
  transformed.z-=neck*jaw*mix(.003,.022,throat);
  transformed.y+=.009*throat*jaw*smoothstep(.649,.702,rest.y)*(1.-smoothstep(.702,.73,rest.y));
  float crown=smoothstep(.838,.93,rest.y);
  transformed.x*=1.+.085*crown;
  transformed.y-=crown*.005;
  transformed.z-=crown*.003;
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <skinning_vertex>
  normalW=normalize(mat3(modelMatrix)*objectNormal);
  world=(modelMatrix*vec4(transformed,1.)).xyz;
  if(dot(sunOffset,sunOffset)>0.){
    world.xz+=world.y*sunOffset;
    world.y=0.;
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
    return;
  }
  gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`;

const fragmentShader = /* glsl */ `
varying vec3 rest, normalW, world;
uniform vec3 scarlet, darkRed, blue, white, complexion, hairTint;
uniform float expression, division, beard;
uniform vec2 sunOffset;
const vec3 navy=vec3(.028,.065,.158);

float band(float x,float width){
  float aa=min(.004,fwidth(x)*.56);
  return 1.-smoothstep(width-aa,width+aa,abs(x));
}
void main(){
  if(dot(sunOffset,sunOffset)>0.){
    // Premultiplied RGBA, written once even where the limbs overlap.
    gl_FragColor=vec4(.023,.045,.073,.136);
    return;
  }
  float x=abs(rest.x),y=rest.y,z=rest.z;
  vec3 n=normalize(normalW),v=normalize(cameraPosition-world);
  vec3 color=scarlet;
  float gloss=.25;
  float occlusion=1.;
  float folds=0.;
  float limb=x-.177-.85*(.60-y);
  float collar=.674+.043*(1.-smoothstep(-.018,.094,z));
  if(y>collar){
    // Bare neck, ears and temples above the collar. The hairline follows the
    // unposed scalp so the texture stays in place during the sprint and lunge.
    vec3 skin=complexion*mix(vec3(.76,.64,.62),vec3(1.),smoothstep(.692,.82,y));
    float jawMask=(1.-smoothstep(.745,.774,y-.26*x))*smoothstep(.016,.052,z);
    skin=mix(skin,hairTint,beard*jawMask*.36);
    float lip=y-.753+(.075-.27*expression)*x-.0017*smoothstep(.002,.007,x);
    float mouth=length(vec2(x*.35,lip));
    float front=smoothstep(.115,.145,z);
    skin=mix(skin,complexion*vec3(.74,.41,.45), (1.-smoothstep(.004,.009,mouth))*front);
    skin*=1.-.64*band(lip,.0013+.002*max(0.,-expression))*(1.-smoothstep(.016,.024,x))*front;
    float cheekHeat=length(vec2((x-.045)*.8,y-.78));
    skin.gb*=1.-.13*(1.-smoothstep(.0,.024,cheekHeat))*front;
    float nostril=length(vec2(x-.009,(y-.774)*1.5));
    skin*=1.-.57*(1.-smoothstep(.001,.005,nostril))*front;
    float shadow=(1.-smoothstep(.002,.022,abs(y-.791)))*smoothstep(.016,.039,x);
    skin*=1.-.085*shadow;
    skin*=.91+.09*smoothstep(.706,.745,y+.19*z);
    float ear=smoothstep(.070,.078,x)*(1.-smoothstep(.807,.838,y));
    skin=mix(skin,complexion*vec3(.87,.64,.65),ear*.6);
    float brow=y-.849-.16*x+.004*smoothstep(.037,.062,x);
    skin=mix(skin,hairTint,band(brow,.003)*smoothstep(.01,.023,x)*(1.-smoothstep(.047,.063,x))*front);
    float line=.764+.062*smoothstep(-.015,.057,z)+.047*smoothstep(.089,.146,z)
                -.021*smoothstep(.036,.064,x)*smoothstep(.09,.148,z)
                +.004*sin(104.*rest.x+.6)*smoothstep(.08,.14,z);
    line-=division*.01;
    float part=rest.x+.36*(y-.88)-.21*z+.004*sin(62.*z+32.*rest.x);
    float locks=sin(281.*part+2.*sin(50.*z)+43.*y);
    vec2 uv=vec2(part+.0018*locks+.013*y,y-.65*z);
    float grain=fract(52.982*fract(dot(floor(uv*vec2(1310.,207.)),vec2(.06711,.005837))));
    float taper=.008+.047*(1.-smoothstep(.008,.13,z));
    float hair=smoothstep(line-.009,line+taper,y+.001*locks+.005*(grain-.5))*(1.-ear);
    vec3 brown=hairTint*(.62+.37*grain+.13*locks);
    brown*=.72+.35*smoothstep(.774,.907,y);
    color=mix(skin,brown,hair);
    gloss=mix(.061,.036+.05*grain,hair);
    float jawShade = (1.-smoothstep(.698,.733,y)) * smoothstep(.053,.102,z);
    occlusion=(.81+.18*smoothstep(0.,.035,y-collar))*(1.-.39*jawShade);
  }else if(y>collar-.023 && x<.091){
    color=mix(darkRed,scarlet,smoothstep(.008,.04,collar-y));
    color=mix(color,navy,band(y-collar+.004,.004));
    gloss=.09;
  }else if(x>.208 && y>.09 || (limb>-.073 && x>.14 && y>.41)){
    float u=.69*(x-.188)-.725*(y-.58)+.29*z;
    color=mix(white,scarlet,smoothstep(.08,.084,u));
    if(u>.138 && u<.199) color=blue;
    if(u>.20 && u<.232) color=navy;
    if(u>.31) color=mix(darkRed,scarlet,smoothstep(-.01,.12,z));
    color=mix(color,white,band(u-.214,.003)+band(u-.445,.005));
    if(u>.461) color=navy;
    if(u>.511){
      color=mix(white,navy,smoothstep(.001,.006,.465-x+.25*(z-.25)));
      if(u>.641) color=navy;
      color=mix(color,scarlet,band(u-.545,.009));
      gloss=.19;
    }
    folds=band(u-.27,.061)*.06;
  }else if(y<.09){
    float side=x-(.151-.093*y);
    float hem=y+.21+.35*side;
    color=mix(navy,scarlet,smoothstep(-.27,-.264,hem));
    if(hem<-.285)color=blue;
    if(y<-.527)color=scarlet;
    if(y<-.626)color=navy;
    if(side>.053 && hem>-.263) color=mix(darkRed,navy,smoothstep(.057,.086,side));
    if(side>.037 && hem<.009 && hem>-.061) color=white;
    if(hem>-.251 && hem<-.13 && side>.044)color=blue;
    color=mix(color,white,band(hem+.237,.003)+band(y+.515,.01));
    color=mix(color,navy,band(side-.056,.002));
    if(side>.026 && hem>-.13 && hem<-.064) color=mix(color,white,band(hem+.093+.32*(side-.05),.006));
    occlusion=.76+.24*smoothstep(.0,.13,x);
    folds=band(y+.32,.049)*.087;
  }else{
    float panel=y-.416-.69*x;
    color=mix(scarlet,darkRed,smoothstep(.113,.14,x));
    if(panel>-.093)color=navy;
    if(panel>-.078)color=blue;
    if(panel>-.034)color=white;
    if(panel>.056)color=scarlet;
    if(panel>.163)color=darkRed;
    color=mix(color,white,band(panel+.111,.003));
    float seam=x-.115-.12*(y-.28);
    color=mix(color,navy,band(seam,.002));
    if(z>.074 && y>.218)color=mix(color,navy,band(x,.004));
    if(z<0. && y>.32 && y<.39 && x<.043){
      float mark=abs(y-.366+.51*x);
      color=mix(color,white,band(mark-.011,.004));
    }
    folds=band(y-.25,.083)*.054;
    occlusion=.79+.21*smoothstep(.08,.19,y);
  }
  // Anisotropic textile highlights, side key, cool bounce from the ice, two rim lights.
  float weave=sin(2040.*(y+x))*sin(1760.*(y-x));
  float detail=1.-smoothstep(.001,.003,length(fwidth(rest)));
  float ripple=sin(334.*y+69.*x+16.*sin(z*33.))*sin(83.*y+24.*z);
  n=normalize(n+vec3(.4,.6,.4)*folds*ripple);
  vec3 l=normalize(vec3(-.57,.79,.43));
  float diffuse=.5+.5*dot(l,n);
  float rim=pow(1.-clamp(dot(n,v),0.,1.),3.);
  vec3 light=vec3(.35,.38,.49)+vec3(.73,.69,.65)*diffuse;
  light+=vec3(.19,.28,.4)*max(0.,-n.y);
  float spec=pow(max(0.,dot(n,normalize(l+v))),28.);
  float kicker=pow(max(0.,dot(n,normalize(vec3(.65,.55,-.56)+v))),16.);
  float textile=1.-smoothstep(.672,.69,y);
  vec3 c=color*light*occlusion*(1.+detail*.049*weave*textile);
  c+=gloss*(spec*vec3(1.,.92,.88)+kicker*vec3(.48,.78,1.));
  c+=vec3(.39,.64,.85)*rim*(.41+.56*max(0.,n.y))*(.21+.79*textile);
  gl_FragColor=vec4(c,1.);
}`;

export function suit(data: ArrayBuffer) {
  const n = rig.vertices;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(data, 0, 3 * n), 3));
  geometry.setAttribute('skinIndex', new BufferAttribute(new Uint8Array(data, 12 * n, 4 * n), 4));
  geometry.setAttribute(
    'skinWeight',
    new BufferAttribute(new Uint8Array(data, 16 * n, 4 * n), 4, true)
  );
  geometry.setIndex(new BufferAttribute(new Uint16Array(data, 20 * n, rig.indices), 1));
  const packed = new Int16Array(data, 20 * n + 2 * rig.indices, n * 3);
  const delta = Float32Array.from(packed, value => value / 10000);
  const rest = geometry.getAttribute('position');
  geometry.setAttribute('femaleDelta', new BufferAttribute(delta, 3));
  geometry.setAttribute('position', new BufferAttribute(delta.map((v, i) => v + rest.array[i]), 3));
  geometry.computeVertexNormals();
  geometry.setAttribute('femaleNormal', geometry.getAttribute('normal'));
  geometry.deleteAttribute('normal');
  geometry.setAttribute('position', rest);
  geometry.computeVertexNormals();
  const mesh = new SkinnedMesh(
    geometry,
    new ShaderMaterial({
      vertexShader,
      fragmentShader,
      side: DoubleSide,
      uniforms: {
        sunOffset: { value: new Vector2() },
        division: { value: 0 }, stayer: { value: 0 },
        expression: { value: 0 }, beard: { value: 0 },
        shape: { value: new Vector4(0,0,0,0) },
        complexion: { value: new Color(1,.7,.5) },
        hairTint: { value: new Color(.3,.18,.1) },
        scarlet: { value: new Color(0.87, 0.026, 0.105) },
        darkRed: { value: new Color(0.41, 0.013, 0.082) },
        blue: { value: new Color(0.018, 0.21, 0.65) },
        white: { value: new Color(0.94, 0.97, 1) },
      },
    })
  );
  mesh.frustumCulled = false;
  const bones = rig.bones.map((name) => {
    const bone = new Bone();
    bone.name = name;
    bone.position.copy(bind[name as Joint]);
    mesh.add(bone);
    return bone;
  });
  mesh.normalizeSkinWeights();
  mesh.bind(new Skeleton(bones));
  return mesh;
}
