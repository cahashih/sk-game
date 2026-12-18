import { FACES, faceIndex } from '../config/appearance';
import { hairModel } from './hair';
import { Group, Material, Mesh } from 'three';
import { STUDIO } from '../config/studioMotion';
import type { Kit } from '../config/skatingKits';
import type { EquipmentLook } from '../config/equipmentLook';
import { glasses } from './equipment';
import { skate } from './skate';
import { suit } from './suit';
import type { Frame } from './stride';

export function athlete(data: ArrayBuffer) {
  const root = new Group();
  const mesh = suit(data),
    shades = glasses(),
    left = skate(),
    right = skate();
  const head = mesh.skeleton.getBoneByName('head');
  if (head) {
    head.scale.setScalar(STUDIO.headScale);
    shades.root.scale.setScalar(STUDIO.headScale);
  }
  const hair = hairModel();
  hair.mesh.scale.setScalar(STUDIO.headScale);
  root.add(mesh, shades.root, left.root, right.root, hair.mesh);
  return {
    root,
    body: mesh,
    appearance(women: boolean, index = 0, stayer = false, expression = 0) {
      const id = faceIndex(index);
      const f = FACES[id];
      const u = mesh.material.uniforms;
      u.division.value = Number(women);
      u.stayer.value = Number(stayer);
      u.shape.value.set(f.jaw, f.cheek, f.nose, f.chin);
      u.complexion.value.set(f.skin).convertLinearToSRGB();
      u.hairTint.value.set(f.hair).convertLinearToSRGB();
      u.beard.value = Number(!women && [3,5,7].includes(id));
      u.expression.value = expression;
      hair.set(women,id);
      shades.root.scale.setScalar(STUDIO.headScale * (women ? .95 : 1));
    },
    dress(base: Kit, bootTier = 0, fixedBlade = false, equipment?: EquipmentLook) {
      const kit = equipment?.suit ?? base;
      const style = equipment?.bootStyle ?? bootTier;
      left.dress(style, fixedBlade, equipment?.rail);
      right.dress(style, fixedBlade, equipment?.rail);
      shades.setLens(equipment?.lens);
      // The textile shader writes display RGB. Standard glasses materials use linear RGB.
      const u = mesh.material.uniforms;
      u.scarlet.value.set(kit.suit).convertLinearToSRGB();
      u.darkRed.value.set(kit.shade).convertLinearToSRGB();
      u.white.value.set(kit.yoke).convertLinearToSRGB();
      u.blue.value.set(kit.trim).convertLinearToSRGB();
      shades.accent.color.set(kit.suit);
    },
    dispose() {
      hair.dispose();
      const materials = new Set<Material>();
      root.traverse((part) => {
        if (!(part instanceof Mesh)) return;
        part.geometry.dispose();
        materials.add(part.material);
      });
      materials.forEach((m) => m.dispose());
      mesh.skeleton.dispose();
    },
    update(frame: Frame) {
      for (const bone of mesh.skeleton.bones) {
        const t = frame.bones[bone.name];
        bone.position.copy(t.origin);
        bone.quaternion.copy(t.q);
      }
      hair.mesh.position.copy(frame.bones.head.origin);
      hair.mesh.quaternion.copy(frame.bones.head.q);
      shades.root.position.copy(frame.bones.head.origin);
      shades.root.quaternion.copy(frame.bones.head.q);
      left.update(frame.left);
      right.update(frame.right);
    },
  };
}
