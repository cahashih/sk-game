import { CustomBlending, Mesh, PlaneGeometry, ShaderMaterial, SrcAlphaFactor, ZeroFactor } from 'three';
import { RACE_MODEL as M } from '../config/raceModel';

// Attenuate the already-rendered mirror pass in premultiplied space.
// The fade is relative to the ice plane, never the current support foot.
export function reflectionMask() {
  const mask = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: ZeroFactor,
      blendDst: SrcAlphaFactor,
      uniforms: {
        centre: { value: M.tileCentre },
        span: { value: M.tileMetres },
        fade: { value: M.reflection.fade },
        intensity: { value: M.reflection.alpha },
      },
      vertexShader: `
      varying float level;
      uniform float centre, span;
      void main(){
        gl_Position = vec4(position.xy,0.,1.);
        level = centre + position.y * span * .5;
      }
    `,
      fragmentShader: `
      varying float level;
      uniform float intensity, fade;
      void main(){
        float light = intensity * smoothstep(-fade, .08, level);
        gl_FragColor = vec4(0.,0.,0.,light);
      }
    `,
    })
  );
  mask.frustumCulled = false;
  return mask;
}
