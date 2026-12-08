/* Geometry, skin attachments, motion-loop closure and hand contact from the three-drape dress example (Apache-2.0). */
import * as THREE from 'three';
import {ConvexHull} from 'three/addons/math/ConvexHull.js';
import { Drape,type DrapeCloth } from '../src/index';
const TORSO = /(Hips|Spine|Spine1|Spine2|LeftUpLeg|RightUpLeg|LeftLeg|RightLeg)$/;
/** Heights in the character's standing pose, in metres. */
const NECKLINE = 1.36;
const WAIST = 1.1;
/** Seconds the arms take to come down onto a newly cut dress. */


interface BodySample {
  /** World position of every torso and leg vertex, and where its skin data lives. */
  positions: Float32Array;
  mesh: THREE.SkinnedMesh[];
  vertex: Uint32Array;
}

function sampleBody(meshes: THREE.SkinnedMesh[], bones = TORSO): BodySample {
  const positions: number[] = [], owner: THREE.SkinnedMesh[] = [], vertex: number[] = [];
  const point = new THREE.Vector3();
  for (const mesh of meshes) {
    const skinIndex = mesh.geometry.getAttribute('skinIndex'), skinWeight = mesh.geometry.getAttribute('skinWeight');
    for (let i = 0; i < skinIndex.count; i++) {
      let best = 0;
      for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, best)) best = k;
      if (!bones.test(mesh.skeleton.bones[skinIndex.getComponent(i, best)].name)) continue;
      mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld);
      positions.push(point.x, point.y, point.z);
      owner.push(mesh);
      vertex.push(i);
    }
  }
  return { positions: Float32Array.from(positions), mesh: owner, vertex: Uint32Array.from(vertex) };
}

/** Outline of the body at one height: a centre and the largest radius in each direction around it. */
function bodyRing(body: BodySample, height: number, segments: number) {
  const { positions } = body;
  const band = 0.02;
  let cx = 0, cz = 0, count = 0;
  for (let i = 0; i < positions.length; i += 3) {
    if (Math.abs(positions[i + 1] - height) > band) continue;
    cx += positions[i]; cz += positions[i + 2]; count++;
  }
  cx /= Math.max(count, 1); cz /= Math.max(count, 1);
  const radius = new Float32Array(segments).fill(-1);
  for (let i = 0; i < positions.length; i += 3) {
    if (Math.abs(positions[i + 1] - height) > band) continue;
    const dx = positions[i] - cx, dz = positions[i + 2] - cz;
    const bin = Math.floor(((Math.atan2(dz, dx) / (2 * Math.PI) + 1) % 1) * segments) % segments;
    radius[bin] = Math.max(radius[bin], Math.hypot(dx, dz));
  }
  // Directions that look between the legs see nothing: bridge them from their neighbours.
  for (let s = 0; s < segments; s++) {
    if (radius[s] >= 0) continue;
    let before = 1, after = 1;
    while (before < segments && radius[(s - before + segments) % segments] < 0) before++;
    while (after < segments && radius[(s + after) % segments] < 0) after++;
    const a = radius[(s - before + segments) % segments], b = radius[(s + after) % segments];
    radius[s] = -2 - (a * after + b * before) / (before + after); // marked, so it is not used as a neighbour
  }
  for (let s = 0; s < segments; s++) if (radius[s] < -1) radius[s] = -2 - radius[s];
  // Round the outline off without ever going inside it.
  let smooth = Float32Array.from(radius);
  for (let pass = 0; pass < 6; pass++) {
    smooth = smooth.map((_, s) => Math.max(radius[s],
      0.25 * smooth[(s + segments - 1) % segments] + 0.5 * smooth[s] + 0.25 * smooth[(s + 1) % segments]));
  }
  return { cx, cz, radius: smooth, found: count > 0 };
}

function closeLoop(clip: THREE.AnimationClip, keys = 6) {
  const first = new THREE.Quaternion(), last = new THREE.Quaternion(), fix = new THREE.Quaternion();
  const part = new THREE.Quaternion(), none = new THREE.Quaternion(), key = new THREE.Quaternion();
  for (const track of clip.tracks) {
    const count = track.times.length, size = track.getValueSize(), values = track.values;
    const spread = Math.min(keys, count - 1);
    if (spread < 1) continue;
    const share = (k: number) => {
      const t = (k - (count - 1 - spread)) / spread; // 0 on the last untouched key, 1 on the last key
      return t * t * (3 - 2 * t);
    };
    if (track instanceof THREE.QuaternionKeyframeTrack) {
      first.fromArray(values, 0);
      last.fromArray(values, 4 * (count - 1));
      const gap = first.angleTo(last);
      if (gap < 1e-4 || gap > 0.5) continue;
      fix.copy(first).multiply(last.invert());
      for (let k = count - spread; k < count; k++) {
        part.slerpQuaternions(none, fix, share(k));
        key.fromArray(values, 4 * k).premultiply(part).normalize().toArray(values, 4 * k);
      }
    } else if (track instanceof THREE.VectorKeyframeTrack) {
      const gap = Array.from({ length: size }, (_, c) => values[c] - values[size * (count - 1) + c]);
      const length = Math.hypot(...gap), extent = Math.hypot(...values.slice(0, size)) + 1e-9;
      if (length < 1e-6 * extent || length > 0.2 * extent) continue;
      for (let k = count - spread; k < count; k++) {
        for (let c = 0; c < size; c++) values[size * k + c] += share(k) * gap[c];
      }
    }
  }
}

interface DressShape { segments: number; hem: number; flare: number; ease: number; neckline: number }

/** A tube around the body from the neckline to the hem; rows above the waist are the bodice. */
function buildDress(body: BodySample, shape: DressShape) {
  const { segments, hem, flare, ease, neckline } = shape;
  const band = neckline < NECKLINE ? 0.003 : 0.008; // a waistband under a shirt lies closer to the body
  const spacing = (2 * Math.PI * 0.16) / segments; // about square cells at the waist
  const rows = Math.max(4, Math.round((neckline - hem) / spacing));
  const positions = new Float32Array((rows + 1) * segments * 3);
  const pinned: number[] = [];
  const waist = bodyRing(body, WAIST, segments);
  for (let r = 0; r <= rows; r++) {
    const height = neckline + ((hem - neckline) * r) / rows;
    const ring = bodyRing(body, height, segments);
    const bodice = height >= WAIST - 1e-6;
    for (let s = 0; s < segments; s++) {
      const angle = ((s + 0.5) / segments) * 2 * Math.PI;
      let radius = ring.radius[s] + (bodice ? band : ease);
      let cx = ring.cx, cz = ring.cz;
      if (!bodice) {
        // The skirt opens like a cone from the waist and never comes closer to the legs than `ease`.
        const cone = waist.radius[s] + band + flare * (WAIST - height);
        const ox = ring.cx + radius * Math.cos(angle) - waist.cx, oz = ring.cz + radius * Math.sin(angle) - waist.cz;
        radius = Math.max(cone, Math.hypot(ox, oz));
        cx = waist.cx; cz = waist.cz;
      }
      const at = r * segments + s;
      positions.set([cx + radius * Math.cos(angle), height, cz + radius * Math.sin(angle)], 3 * at);
      if (bodice) pinned.push(at);
    }
  }
  const index: number[] = [];
  for (let r = 0; r < rows; r++) {
    for (let s = 0; s < segments; s++) {
      const a = r * segments + s, b = r * segments + ((s + 1) % segments), c = a + segments, d = b + segments;
      // Alternate the diagonal so the cloth has no preferred direction.
      if ((r + s) % 2) index.push(a, c, b, b, c, d); else index.push(a, c, d, a, d, b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return { geometry, pinned, rows };
}

class Attachment {
  private local: Float32Array;
  private bones: THREE.Bone[][] = [];
  private inverses: THREE.Matrix4[][] = [];
  private weights: Float32Array;
  private blend = new THREE.Matrix4();
  private part = new THREE.Matrix4();
  private point = new THREE.Vector3();

  constructor(readonly indices: number[], positions: ArrayLike<number>, body: BodySample) {
    this.local = new Float32Array(indices.length * 3);
    this.weights = new Float32Array(indices.length * 4);
    indices.forEach((vertex, n) => {
      const x = positions[3 * vertex], y = positions[3 * vertex + 1], z = positions[3 * vertex + 2];
      let best = 0, bestSq = Infinity;
      for (let i = 0; i < body.vertex.length; i++) {
        const d = (body.positions[3 * i] - x) ** 2 + (body.positions[3 * i + 1] - y) ** 2 + (body.positions[3 * i + 2] - z) ** 2;
        if (d < bestSq) { bestSq = d; best = i; }
      }
      const mesh = body.mesh[best], v = body.vertex[best];
      const skinIndex = mesh.geometry.getAttribute('skinIndex'), skinWeight = mesh.geometry.getAttribute('skinWeight');
      this.bones.push([0, 1, 2, 3].map((k) => mesh.skeleton.bones[skinIndex.getComponent(v, k)]));
      this.inverses.push([0, 1, 2, 3].map((k) => mesh.skeleton.boneInverses[skinIndex.getComponent(v, k)]));
      for (let k = 0; k < 4; k++) this.weights[4 * n + k] = skinWeight.getComponent(v, k);
      // Undo the current pose, so the vertex can be posed again later.
      this.point.set(x, y, z).applyMatrix4(this.matrix(n).invert()).toArray(this.local, 3 * n);
    });
  }

  private matrix(n: number) {
    const e = this.blend.elements.fill(0);
    for (let k = 0; k < 4; k++) {
      const weight = this.weights[4 * n + k];
      if (weight === 0) continue;
      const p = this.part.multiplyMatrices(this.bones[n][k].matrixWorld, this.inverses[n][k]).elements;
      for (let i = 0; i < 16; i++) e[i] += weight * p[i];
    }
    return this.blend;
  }

  /** Move the pins to where the bones are now. */
  apply(cloth: DrapeCloth) {
    this.indices.forEach((vertex, n) => {
      cloth.setPinPosition(vertex, this.point.fromArray(this.local, 3 * n).applyMatrix4(this.matrix(n)));
    });
  }
}


export {sampleBody,buildDress,Attachment,closeLoop};
export function addBody(drape:Drape,actor:THREE.Object3D,segments:number) {

 const settings={margin:Math.min(.03,.006*(56/segments)**2),handGap:0};
 const meshes:THREE.SkinnedMesh[]=[],actorBones:THREE.Bone[]=[];
 actor.traverse(o=>{if((o as THREE.SkinnedMesh).isSkinnedMesh)meshes.push(o as THREE.SkinnedMesh);if((o as THREE.Bone).isBone)actorBones.push(o as THREE.Bone);});
  const handHulls = true;
  const handOf = (name: string) => (!handHulls || !/Hand/.test(name) ? 0 : /Left/.test(name) ? 1 : 2);
  const hullPoints: THREE.Vector3[][] = [[], []];
  const handBones: (THREE.Bone | undefined)[] = [undefined, undefined];
  const colliders = meshes.map((mesh) => {
    const position = mesh.geometry.getAttribute('position');
    const skinIndex = mesh.geometry.getAttribute('skinIndex'), skinWeight = mesh.geometry.getAttribute('skinWeight');
    const { bones, boneInverses } = mesh.skeleton;
    // 0: not a hand, 1: left hand, 2: right hand, by the bone that moves the vertex most.
    const hand = new Uint8Array(position.count);
    const wrist = [bones.findIndex((bone) => /LeftHand$/.test(bone.name)), bones.findIndex((bone) => /RightHand$/.test(bone.name))];
    for (let i = 0; i < hand.length; i++) {
      let best = 0;
      for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, best)) best = k;
      const side = hand[i] = handOf(bones[skinIndex.getComponent(i, best)].name);
      if (!side || wrist[side - 1] < 0) continue;
      handBones[side - 1] = bones[wrist[side - 1]];
      // Where the vertex is for the hand bone: a mesh on the bone then draws it where the skin has it in the bind pose.
      hullPoints[side - 1].push(new THREE.Vector3().fromBufferAttribute(position, i)
        .applyMatrix4(mesh.bindMatrix).applyMatrix4(boneInverses[wrist[side - 1]]));
    }
    return drape.addMesh(mesh, { margin: settings.margin, triangles: (a, b, c) => !(hand[a] && hand[b] && hand[c]) });
  });
  hullPoints.forEach((points, side) => {
    const bone = handBones[side];
    if (!bone || points.length < 4) return;
    const corners: number[] = [];
    for (const face of new ConvexHull().setFromPoints(points).faces) {
      let edge = face.edge;
      do {
        corners.push(...edge.head().point.toArray());
        edge = edge.next;
      } while (edge !== face.edge);
    }
    const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
    const mitten = new THREE.Mesh(geometry);
    mitten.visible = false;
    bone.add(mitten);
    colliders.push(drape.addMesh(mitten, { margin: settings.margin }));
  });
  // The clips rest the hands a few millimetres off the thighs, closer than the two collision
  // margins and the cloth between them need: the cloth then has nowhere to be but inside the leg
  // or outside the hand. So after every animation update the arms are opened at the shoulder by
  // the degree or two that gives the cloth its room.
  const bonesNamed = (pattern: RegExp) => actorBones.find((bone) => pattern.test(bone.name)) as THREE.Bone | undefined;
  const clearance = ['Left', 'Right'].map((name, side) => {
    const thigh = bonesNamed(new RegExp(`${name}UpLeg$`)), knee = bonesNamed(new RegExp(`${name}Leg$`));
    const arm = bonesNamed(new RegExp(`${name}Arm$`));
    // A spread of the mitten's corners is enough to find its nearest one.
    const points = hullPoints[side].filter((_, i) => i % Math.max(1, Math.floor(hullPoints[side].length / 80)) === 0);
    return { thigh, knee, arm, hand: handBones[side], points, radius: new Float32Array(8), angle: 0 };
  });
  const thighStart = new THREE.Vector3(), thighEnd = new THREE.Vector3(), along = new THREE.Vector3();
  const probe = new THREE.Vector3(), outward = new THREE.Vector3(), shoulder = new THREE.Vector3(), wrist = new THREE.Vector3();
  const turn = new THREE.Quaternion(), parentTurn = new THREE.Quaternion();
  /** Distance from the thigh's axis and position along it (0 at the hip, 1 at the knee) of `probe`; sets `outward`. */
  const fromThigh = () => {
    const t = THREE.MathUtils.clamp(outward.subVectors(probe, thighStart).dot(along) / along.lengthSq(), 0, 1);
    outward.subVectors(probe, thighStart).addScaledVector(along, -t);
    return { distance: outward.length(), t };
  };
  actor.updateMatrixWorld(true);
  for (const leg of clearance) {
    if (!leg.thigh || !leg.knee) continue;
    leg.thigh.getWorldPosition(thighStart);
    along.subVectors(leg.knee.getWorldPosition(thighEnd), thighStart);
    // How thick the thigh is along its length, from the skin that follows it.
    for (const mesh of meshes) {
      const skinIndex = mesh.geometry.getAttribute('skinIndex'), skinWeight = mesh.geometry.getAttribute('skinWeight');
      for (let i = 0; i < skinIndex.count; i++) {
        let best = 0;
        for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, best)) best = k;
        if (mesh.skeleton.bones[skinIndex.getComponent(i, best)] !== leg.thigh) continue;
        mesh.getVertexPosition(i, probe).applyMatrix4(mesh.matrixWorld);
        const { distance, t } = fromThigh();
        const bin = Math.min(7, Math.floor(8 * t));
        leg.radius[bin] = Math.max(leg.radius[bin], distance);
      }
    }
  }
  /** Open the arms where a hand is closer to its thigh than the cloth needs. Call after the mixer. */
  const clearHands = () => {

    actor.updateMatrixWorld(true);
    const wanted = 2 * settings.margin + 0.012 + settings.handGap;
    for (const leg of clearance) {
      if (!leg.thigh || !leg.knee || !leg.arm || !leg.hand) continue;
      leg.thigh.getWorldPosition(thighStart);
      along.subVectors(leg.knee.getWorldPosition(thighEnd), thighStart);
      let nearest = Infinity;
      const away = new THREE.Vector3();
      for (const point of leg.points) {
        probe.copy(point).applyMatrix4(leg.hand.matrixWorld);
        const { distance, t } = fromThigh();
        const gap = distance - leg.radius[Math.min(7, Math.floor(8 * t))];
        if (gap < nearest) {
          nearest = gap;
          away.copy(outward).normalize();
        }
      }
      leg.arm.getWorldPosition(shoulder);
      leg.hand.getWorldPosition(wrist).sub(shoulder);
      const target = Math.min(0.35, Math.max(0, wanted - nearest) / wrist.length());
      // Eased, so that a hand brushing past the thigh does not make the arm twitch.
      leg.angle += (target - leg.angle) * 0.25;
      if (leg.angle < 1e-4) continue;
      turn.setFromAxisAngle(probe.crossVectors(wrist, away).normalize(), leg.angle);
      leg.arm.parent!.getWorldQuaternion(parentTurn);
      leg.arm.quaternion.premultiply(parentTurn).premultiply(turn).premultiply(parentTurn.invert());
    }
  };


 return clearHands;
}

export function buildShirt(spacing: number, arm: THREE.Vector3, hem: number) {
  const HALF = 0.22, RISE = 0.1, SLEEVE = 0.25, NECK = 0.075;
  const armpit = arm.y - RISE, top = arm.y + RISE;
  const nx = 2 * Math.round(SLEEVE / spacing), ny = Math.round((top - hem) / spacing);
  const dx = (2 * SLEEVE) / nx, dy = (top - hem) / ny;
  const inside = (i: number, j: number, neckDepth: number) => {
    if (i < 0 || j < 0 || i >= nx || j >= ny) return false;
    const x = -SLEEVE + (i + 0.5) * dx, y = hem + (j + 0.5) * dy;
    if (Math.abs(x) > HALF && y < armpit) return false;
    if (neckDepth === 0) return true;
    // Only cells wholly inside the neckline are cut away, so that a coarse grid makes the opening
    // smaller and not larger: through a larger one the shirt slid off the shoulders in the run.
    for (const cx of [x - dx / 2, x + dx / 2]) {
      for (const cy of [y - dy / 2, y + dy / 2]) if ((cx / NECK) ** 2 + ((top - cy) / neckDepth) ** 2 > 1) return true;
    }
    return false;
  };
  // A seam vertex lies on the outline of the T, but not on the hem or a sleeve end.
  const seam = (i: number, j: number) => {
    if (j === 0 || i === 0 || i === nx) return false;
    const around = [inside(i - 1, j - 1, 0), inside(i, j - 1, 0), inside(i - 1, j, 0), inside(i, j, 0)];
    return around.some((cell) => cell) && !around.every((cell) => cell);
  };
  const smooth = (from: number, to: number, value: number) => {
    const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
    return t * t * (3 - 2 * t);
  };
  const radius = (2 * RISE) / Math.PI; // of the sleeve tube: half its circumference is the sleeve's height
  const wear = (x: number, y: number, side: number) => {
    const sleeve = smooth(0.15, 0.23, Math.abs(x)) * smooth(armpit - 0.06, armpit, y);
    const around = Math.min(1, Math.max(-1, x / HALF)) * Math.PI / 2;
    const over = y > arm.y ? Math.min(1, (y - arm.y) / RISE) * Math.PI / 2 : 0;
    const body = [0.165 * Math.sin(around), y > arm.y ? arm.y + 0.055 * Math.sin(over) : y, side * 0.12 * Math.cos(around) * Math.cos(over)];
    const turn = Math.min(1, Math.max(-1, (y - arm.y) / RISE)) * Math.PI / 2;
    const tube = [x, arm.y + radius * Math.sin(turn), arm.z + side * radius * Math.cos(turn)];
    return body.map((value, c) => value + sleeve * (tube[c] - value));
  };
  const rest: number[] = [], worn: number[] = [], index: number[] = [], hung: number[] = [];
  const ids = [new Map<number, number>(), new Map<number, number>()];
  const vertex = (panel: number, i: number, j: number) => {
    const key = j * (nx + 1) + i, sewn = seam(i, j);
    const own = ids[sewn ? 0 : panel];
    let id = own.get(key);
    if (id === undefined) {
      id = rest.length / 3;
      own.set(key, id);
      const x = -SLEEVE + i * dx, y = hem + j * dy, side = panel ? -1 : 1;
      rest.push(x, y, sewn ? 0 : side * 0.001);
      worn.push(...wear(x, y, side));
      if (sewn && j === ny && Math.abs(x) < 0.12) hung.push(id);
    }
    return id;
  };
  for (let panel = 0; panel < 2; panel++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        if (!inside(i, j, panel ? 0.035 : 0.075)) continue;
        const a = vertex(panel, i, j), b = vertex(panel, i + 1, j), c = vertex(panel, i, j + 1), d = vertex(panel, i + 1, j + 1);
        const quad = (i + j) % 2 ? [a, b, c, b, d, c] : [a, b, d, a, d, c];
        // The back panel is seen from behind.
        for (let k = 0; k < 6; k += 3) index.push(quad[k], quad[k + (panel ? 2 : 1)], quad[k + (panel ? 1 : 2)]);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(rest, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return { geometry, worn: Float32Array.from(worn), hung };
}
