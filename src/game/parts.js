// Procedural "part kit": every model is assembled from many individual parts,
// which are then merged into a few BufferGeometries (one draw call per material).
import * as THREE from "three";

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _nm = new THREE.Matrix3();

const BOX = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();

export class PartList {
  constructor() {
    this.buckets = {};
    this.count = 0;
    this.map = (role) => role;
  }

  bucket(mat) {
    return (this.buckets[mat] ||= { p: [], n: [], c: [], ctr: [], s: [] });
  }

  vertex(b, p, n, color, center, seed) {
    b.p.push(p.x, p.y, p.z);
    b.n.push(n.x, n.y, n.z);
    b.c.push(color[0], color[1], color[2]);
    b.ctr.push(center.x, center.y, center.z);
    b.s.push(seed);
  }

  box(mat, x, y, z, sx, sy, sz, color, rx = 0, ry = 0, rz = 0) {
    const b = this.bucket(this.map(mat));
    _q.setFromEuler(_e.set(rx, ry, rz));
    const center = new THREE.Vector3(x, y, z);
    _m.compose(center, _q, _s.set(sx, sy, sz));
    _nm.getNormalMatrix(_m);
    const seed = Math.random();
    const pos = BOX.attributes.position;
    const nor = BOX.attributes.normal;
    const n = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(_m);
      n.fromBufferAttribute(nor, i).applyMatrix3(_nm).normalize();
      this.vertex(b, _v, n, color, center, seed);
    }
    this.count++;
  }

  /** Quad panel a-b-c-d. `inner` is a point behind the surface used to orient the normal. */
  quad(mat, a, b_, c, d, color, inner, gap = 0.035) {
    const bk = this.bucket(this.map(mat));
    const center = new THREE.Vector3().add(a).add(b_).add(c).add(d).multiplyScalar(0.25);
    let pts = [a, b_, c, d].map((p) => p.clone().lerp(center, gap));
    const n = new THREE.Vector3().subVectors(c, a).cross(_v.subVectors(d, b_)).normalize();
    if (inner && n.dot(_s.subVectors(center, inner)) < 0) {
      n.negate();
      pts = [pts[0], pts[3], pts[2], pts[1]];
    }
    const seed = Math.random();
    for (const i of [0, 1, 2, 0, 2, 3]) this.vertex(bk, pts[i], n, color, center, seed);
    this.count++;
  }

  build() {
    const out = {};
    for (const [k, b] of Object.entries(this.buckets)) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(b.p, 3));
      g.setAttribute("normal", new THREE.Float32BufferAttribute(b.n, 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(b.c, 3));
      g.setAttribute("aCenter", new THREE.Float32BufferAttribute(b.ctr, 3));
      g.setAttribute("aSeed", new THREE.Float32BufferAttribute(b.s, 1));
      g.computeBoundingSphere();
      out[k] = g;
    }
    return out;
  }
}
