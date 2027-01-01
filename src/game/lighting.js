// Cinematic dusk lighting: sky, environment reflections, sun, lamp light pool,
// headlights and volumetric cones / light shafts.
import * as THREE from "three";
import { shared } from "./materials.js";

export const SUN_DIR = new THREE.Vector3(0.1, 0.13, -1).normalize();
export const FOG_COLOR = new THREE.Color(0x1c1830);

const SKY_FRAG = `
uniform vec3 uSun; uniform float uTime; varying vec3 vDir;
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
void main(){
  vec3 d = normalize(vDir);
  float y = max(d.y, 0.0);
  vec3 col = mix(vec3(0.12,0.07,0.16), vec3(0.035,0.055,0.15), smoothstep(0.0,0.3,y));
  col = mix(col, vec3(0.004,0.008,0.03), smoothstep(0.3,0.85,y));
  float s = max(dot(d, uSun), 0.0);
  col += vec3(1.0,0.32,0.12) * pow(s, 10.0) * 0.36;
  col += vec3(1.0,0.16,0.28) * pow(s, 3.0) * 0.22 * (1.0 - smoothstep(0.0,0.35,y));
  col += vec3(1.0,0.62,0.32) * pow(s, 90.0) * 0.65;
  col += vec3(3.0,1.8,0.95) * smoothstep(0.99935, 0.9996, s);
  vec2 cp = d.xz / (y + 0.12) * 1.6 + vec2(uTime*0.004, 0.0);
  float c = vn(cp)*0.55 + vn(cp*2.3)*0.3 + vn(cp*5.0)*0.15;
  float cloud = smoothstep(0.52, 0.85, c) * smoothstep(0.01, 0.12, y) * (1.0 - smoothstep(0.4,0.8,y));
  col = mix(col, vec3(0.05,0.035,0.08) + vec3(0.9,0.25,0.2)*pow(s,4.0), cloud*0.75);
  vec2 sp = vec2(atan(d.x,d.z)*220.0, d.y*220.0);
  float st = step(0.996, h21(floor(sp))) * smoothstep(0.35, 0.05, length(fract(sp)-0.5));
  col += vec3(0.9) * st * smoothstep(0.2,0.6,y) * (0.6 + 0.4*sin(uTime*2.0 + h21(floor(sp))*90.0));
  col = mix(vec3(0.0116,0.0097,0.0296), col, smoothstep(-0.02, 0.1, d.y));
  gl_FragColor = vec4(col, 1.0);
}`;

function skyMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uSun: { value: SUN_DIR }, uTime: shared.uTime },
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
  });
}

/** Prefiltered environment map made of the sky plus neon city panels. */
export function createEnvironment(renderer) {
  const env = new THREE.Scene();
  env.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMaterial()));
  const colors = [[3, 2, 1], [0.3, 2, 3], [3, 0.3, 1.8], [2.4, 2.4, 2.8], [3, 1.2, 0.2]];
  const box = new THREE.BoxGeometry(1, 1, 1);
  for (let i = 0; i < 90; i++) {
    const c = colors[i % colors.length];
    const m = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: new THREE.Color(c[0], c[1], c[2]) }));
    const a = (i / 90) * Math.PI * 2 * 7.3;
    m.position.set(Math.cos(a) * 40, -2 + ((i * 37) % 23), Math.sin(a) * 40);
    m.scale.set(0.6 + (i % 4), 0.4 + ((i * 3) % 5) * 0.7, 0.6 + (i % 3));
    env.add(m);
  }
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshBasicMaterial({ color: 0x08080c }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -6;
  env.add(floor);
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(env, 0.02);
  pm.dispose();
  return rt.texture;
}

export function createConeMaterial(color, strength) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uS: { value: strength } },
    vertexShader: `varying float vY; varying vec3 vN; varying vec3 vV;
      void main(){
        vec4 p = vec4(position,1.0); vec3 n = normal;
        #ifdef USE_INSTANCING
        p = instanceMatrix * p; n = mat3(instanceMatrix) * n;
        #endif
        vec4 mv = modelViewMatrix * p; vY = uv.y; vN = normalize(normalMatrix * n); vV = -mv.xyz;
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uS; varying float vY; varying vec3 vN; varying vec3 vV;
      void main(){
        float f = pow(abs(dot(normalize(vN), normalize(vV))), 2.2);
        float a = f * pow(vY, 1.7) * uS * smoothstep(2.0, 14.0, length(vV)) * exp(-length(vV)*0.006);
        gl_FragColor = vec4(uColor * a, 1.0); }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

export function createLightShaftMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: shared.uTime },
    vertexShader: `varying vec2 vUv; varying float vD; varying float vS;
      void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.0); vD = -mv.z; vS = modelMatrix[3].x; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uTime; varying vec2 vUv; varying float vD; varying float vS;
      void main(){
        float e = pow(sin(vUv.x*3.14159), 2.5) * sin(vUv.y*3.14159);
        float rays = 0.6 + 0.4*sin(vUv.x*38.0 + uTime*0.6 + vS) * sin(vUv.x*17.0 - uTime*0.4);
        vec3 col = vS > 0.0 ? vec3(0.9,0.4,0.25) : vec3(0.25,0.45,0.9);
        float fade = smoothstep(15.0, 60.0, vD) * (1.0 - smoothstep(220.0, 420.0, vD));
        gl_FragColor = vec4(col * e * rays * fade * 0.07, 1.0); }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

export function createLighting(scene, renderer) {
  scene.fog = new THREE.FogExp2(FOG_COLOR, 0.0027);
  scene.environment = createEnvironment(renderer);
  scene.environmentIntensity = 0.85;

  const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 20), skyMaterial());
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  scene.add(sky);

  const ambient = new THREE.AmbientLight(0x4a4e78, 0.55);
  const hemi = new THREE.HemisphereLight(0x6a7cd0, 0x2a1822, 1.1);
  const sun = new THREE.DirectionalLight(0xff9a6a, 1.5);
  sun.shadow.mapSize.set(1024, 1024);
  const sc = sun.shadow.camera;
  sc.left = -22;
  sc.right = 22;
  sc.top = 22;
  sc.bottom = -22;
  sc.far = 90;
  sun.shadow.bias = -0.0008;
  const fill = new THREE.DirectionalLight(0x5f8dff, 0.9);
  fill.position.set(-0.5, 0.8, 0.6);
  scene.add(ambient, hemi, sun, sun.target, fill);

  // headlights and tail glow
  const heads = [-1, 1].map((s) => {
    const l = new THREE.SpotLight(0xdfeaff, 260, 75, 0.42, 0.55, 1.5);
    scene.add(l, l.target);
    return { l, s };
  });
  const tail = new THREE.PointLight(0xff1a10, 3, 9, 1.8);
  scene.add(tail);
  const beamMat = createConeMaterial(0xbdd4ff, 0.05);
  const beamGeo = new THREE.CylinderGeometry(0.08, 1.7, 14, 18, 1, true).translate(0, -7, 0).rotateX(Math.PI / 2);
  const beams = [-1, 1].map((s) => {
    const m = new THREE.Mesh(beamGeo, beamMat);
    m.position.set(s * 0.62, 0.56, -2.3);
    m.rotation.x = -0.035;
    return m;
  });

  const pool = [];
  const setPool = (n) => {
    while (pool.length > n) scene.remove(pool.pop());
    while (pool.length < n) {
      const l = new THREE.PointLight(0xffb060, 0, 32, 1.4);
      scene.add(l);
      pool.push(l);
    }
  };
  setPool(6);

  const lamps = [];
  const fwd = new THREE.Vector3();
  return {
    sky,
    beams,
    sun,
    setQuality(q) {
      setPool(q.lights);
      sun.castShadow = q.shadows;
    },
    update(camera, car, city, braking) {
      sky.position.copy(camera.position);
      const p = car.root.position;
      sun.position.set(p.x + 14, 30, p.z - 18);
      sun.target.position.set(p.x, 0, p.z);
      const inTunnel = city.typeAt(p.z) === "tunnel";
      sun.intensity += ((inTunnel ? 0.15 : 1.5) - sun.intensity) * 0.08;
      fwd.set(0, 0, -1).applyQuaternion(car.root.quaternion);
      const rx = -fwd.z, rz = fwd.x;
      for (const { l, s } of heads) {
        l.position.set(p.x + fwd.x * 2.4 + rx * s * 0.65, 0.75, p.z + fwd.z * 2.4 + rz * s * 0.65);
        l.target.position.set(p.x + fwd.x * 24 + rx * s * 2, 0, p.z + fwd.z * 24 + rz * s * 2);
      }
      tail.position.set(p.x - fwd.x * 2.7, 0.7, p.z - fwd.z * 2.7);
      tail.intensity = braking ? 12 : 3;
      city.lampsNear(p.z, lamps);
      for (let i = 0; i < pool.length; i++) {
        const l = pool[i], d = lamps[i];
        if (!d) {
          l.intensity = 0;
          continue;
        }
        l.position.set(d[0], d[1] - 0.6, d[2]);
        const fade = THREE.MathUtils.clamp((140 - d[3]) / 60, 0, 1);
        l.intensity = (d[4] ? 60 : 90) * fade;
        l.color.setHex(d[4] ? 0xffc890 : d[0] > 0 ? 0xffac58 : 0x9ab8ff);
      }
    },
  };
}
