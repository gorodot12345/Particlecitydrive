// HDR pipeline: scene (+depth) -> SSAO -> motion blur / DoF / god rays -> UnrealBloom
// -> ACES filmic tone mapping, colour grading, CA, vignette, film grain, FXAA.
import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { SUN_DIR } from "./lighting.js";

const VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const mk = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader, uniforms, depthTest: false, depthWrite: false });

const AO_FS = `
uniform sampler2D tDepth; uniform mat4 uProj, uProjInv; uniform vec2 uTexel; varying vec2 vUv;
vec3 vpos(vec2 uv){ float d = texture2D(tDepth, uv).x; vec4 p = uProjInv * vec4(uv*2.0-1.0, d*2.0-1.0, 1.0); return p.xyz/p.w; }
void main(){
  float d = texture2D(tDepth, vUv).x;
  if (d >= 0.99999) { gl_FragColor = vec4(1.0); return; }
  vec3 p = vpos(vUv);
  if (p.z < -110.0) { gl_FragColor = vec4(1.0); return; }
  vec3 r = vpos(vUv+vec2(uTexel.x,0)) - p, l = p - vpos(vUv-vec2(uTexel.x,0));
  vec3 t = vpos(vUv+vec2(0,uTexel.y)) - p, b = p - vpos(vUv-vec2(0,uTexel.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(t.z) < abs(b.z) ? t : b));
  float noise = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(0.06711056,0.00583715))));
  float radius = 0.9; float ao = 0.0;
  float rUv = radius * uProj[1][1] / -p.z * 0.5;
  for (int i = 0; i < 12; i++) {
    float a = float(i)*2.39996 + noise*6.2831;
    float k = (float(i)+0.5)/12.0;
    vec2 o = vec2(cos(a), sin(a)) * k * min(rUv, 0.12);
    o.x *= uTexel.x/uTexel.y;
    vec3 v = vpos(vUv+o) - p;
    float len = length(v);
    ao += max(0.0, dot(n, v/(len+0.001)) - 0.08) * smoothstep(radius*2.0, radius*0.4, len);
  }
  gl_FragColor = vec4(vec3(clamp(1.0 - ao/12.0*2.2, 0.0, 1.0)), 1.0);
}`;

const COMP_FS = `
uniform sampler2D tColor, tDepth, tAO; uniform mat4 uProj, uProjInv, uCurInv, uPrev;
uniform vec2 uTexel, uSun; uniform float uSSAO, uDof, uMotion, uRays, uSunVis;
varying vec2 vUv;
float viewZ(float d){ vec4 p = uProjInv * vec4(0.0,0.0,d*2.0-1.0,1.0); return -p.z/p.w; }
void main(){
  float d = texture2D(tDepth, vUv).x;
  float z = viewZ(d);
  float noise = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(0.06711056,0.00583715))));
  vec3 col = texture2D(tColor, vUv).rgb;

  // motion blur by camera re-projection (the player's car stays sharp)
  if (uMotion > 0.0) {
    vec4 w = uCurInv * vec4(vUv*2.0-1.0, d*2.0-1.0, 1.0); w /= w.w;
    vec4 pp = uPrev * w;
    vec2 vel = (vUv - (pp.xy/pp.w*0.5+0.5)) * uMotion * smoothstep(9.0, 22.0, z);
    float l = length(vel); if (l > 0.035) vel *= 0.035/l;
    if (l > 0.001) {
      vec3 s = col;
      for (int i = 1; i < 8; i++) s += texture2D(tColor, vUv - vel*((float(i)-noise)/7.0)).rgb;
      col = s / 8.0;
    }
  }
  // depth of field: gentle far blur
  if (uDof > 0.0) {
    float coc = smoothstep(90.0, 420.0, z) * uDof;
    if (coc > 0.05) {
      vec3 s = col; float wsum = 1.0;
      for (int i = 0; i < 12; i++) {
        float a = float(i)*2.39996 + noise*0.6; float r = sqrt((float(i)+0.5)/12.0)*coc*3.2;
        vec2 uv = vUv + vec2(cos(a),sin(a))*r*uTexel;
        float sz = viewZ(texture2D(tDepth, uv).x);
        float wt = sz > 60.0 ? 1.0 : 0.0;
        s += texture2D(tColor, uv).rgb*wt; wsum += wt;
      }
      col = s/wsum;
    }
  }
  if (uSSAO > 0.5 && d < 0.99999) {
    vec2 t = uTexel*2.0;
    float ao = (texture2D(tAO, vUv).r*2.0 + texture2D(tAO, vUv+vec2(t.x,0)).r + texture2D(tAO, vUv-vec2(t.x,0)).r
      + texture2D(tAO, vUv+vec2(0,t.y)).r + texture2D(tAO, vUv-vec2(0,t.y)).r)/6.0;
    col *= mix(ao, 1.0, smoothstep(60.0, 110.0, z));
  }
  // god rays: march toward the sun, gathering unoccluded sky
  if (uRays > 0.0 && uSunVis > 0.0) {
    vec2 delta = (uSun - vUv) / 36.0;
    vec2 uv = vUv + delta*noise; float sum = 0.0; float decay = 1.0;
    for (int i = 0; i < 36; i++) {
      float sky = step(0.99999, texture2D(tDepth, uv).x);
      vec2 q = (uv - uSun) * vec2(uTexel.y/uTexel.x, 1.0);
      sum += sky * decay * exp(-dot(q,q)*14.0);
      decay *= 0.965; uv += delta;
    }
    col += vec3(1.0,0.45,0.25) * sum * 0.018 * uSunVis * uRays;
  }
  gl_FragColor = vec4(col, 1.0);
}`;

const FINAL_FS = `
uniform sampler2D tColor; uniform float uTime, uSpeed, uCA, uExposure; uniform vec2 uRes; varying vec2 vUv;
vec3 RRT(vec3 v){ vec3 a = v*(v+0.0245786)-0.000090537; vec3 b = v*(0.983729*v+0.4329510)+0.238081; return a/b; }
vec3 aces(vec3 c){
  const mat3 I = mat3(0.59719,0.07600,0.02840, 0.35458,0.90834,0.13383, 0.04823,0.01566,0.83777);
  const mat3 O = mat3(1.60475,-0.10208,-0.00327, -0.53108,1.10813,-0.07276, -0.07367,-0.00605,1.07602);
  return clamp(O * RRT(I * (c/0.6)), 0.0, 1.0);
}
void main(){
  vec2 c = vUv - 0.5; float r2 = dot(c,c);
  vec2 off = c * r2 * uCA * (1.0 + uSpeed*2.0);
  vec3 col = vec3(texture2D(tColor, vUv - off).r, texture2D(tColor, vUv).g, texture2D(tColor, vUv + off).b);
  // speed streak blur at the screen edges
  if (uSpeed > 0.25) {
    vec3 s = col; for (int i=1;i<5;i++) s += texture2D(tColor, vUv - c*float(i)*0.008*(uSpeed-0.25)*r2*3.0).rgb;
    col = mix(col, s/5.0, smoothstep(0.06, 0.3, r2));
  }
  col = aces(col * uExposure);
  // grade: teal shadows, warm highlights, a touch of contrast
  float l = dot(col, vec3(0.2126,0.7152,0.0722));
  col += mix(vec3(-0.008,0.006,0.022), vec3(0.018,0.004,-0.014), smoothstep(0.1,0.7,l)) * (1.0 - l*0.5);
  col = mix(vec3(l), col, 1.12);
  col = mix(col, col*col*(3.0-2.0*col), 0.16);
  col *= 1.0 - smoothstep(0.18, 0.75, r2) * (0.38 + uSpeed*0.15);
  col = pow(max(col, 0.0), vec3(1.0/2.2));
  float g = fract(sin(dot(gl_FragCoord.xy + fract(uTime*13.7)*100.0, vec2(12.9898,78.233)))*43758.5453);
  col += (g - 0.5) * 0.035 * (1.0 - l*0.6);
  gl_FragColor = vec4(col, 1.0);
}`;

// FXAA shader for smooth anti-aliasing on all quality levels
const FXAA_FS = `
uniform sampler2D tColor; uniform vec2 uTexel; varying vec2 vUv;
void main(){
  vec3 rgbNW = texture2D(tColor, vUv + vec2(-1.0, -1.0) * uTexel).rgb;
  vec3 rgbNE = texture2D(tColor, vUv + vec2( 1.0, -1.0) * uTexel).rgb;
  vec3 rgbSW = texture2D(tColor, vUv + vec2(-1.0,  1.0) * uTexel).rgb;
  vec3 rgbSE = texture2D(tColor, vUv + vec2( 1.0,  1.0) * uTexel).rgb;
  vec3 rgbM  = texture2D(tColor, vUv).rgb;
  vec3 luma = vec3(0.299, 0.587, 0.114);
  float lumaNW = dot(rgbNW, luma);
  float lumaNE = dot(rgbNE, luma);
  float lumaSW = dot(rgbSW, luma);
  float lumaSE = dot(rgbSE, luma);
  float lumaM  = dot(rgbM,  luma);
  float lumaMin = min(lumaM, min(min(lumaNW, lumaNE), min(lumaSW, lumaSE)));
  float lumaMax = max(lumaM, max(max(lumaNW, lumaNE), max(lumaSW, lumaSE)));
  vec2 dir;
  dir.x = -((lumaNW + lumaNE) - (lumaSW + lumaSE));
  dir.y =  ((lumaNW + lumaSW) - (lumaNE + lumaSE));
  float dirReduce = max((lumaNW + lumaNE + lumaSW + lumaSE) * (0.25 * 0.25), 0.0078125);
  float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
  dir = min(vec2(8.0), max(vec2(-8.0), dir * rcpDirMin)) * uTexel;
  vec3 rgbA = 0.5 * (texture2D(tColor, vUv + dir * (1.0/3.0 - 0.5)).rgb + texture2D(tColor, vUv + dir * (2.0/3.0 - 0.5)).rgb);
  vec3 rgbB = rgbA * 0.5 + 0.25 * (texture2D(tColor, vUv + dir * -0.5).rgb + texture2D(tColor, vUv + dir * 0.5).rgb);
  float lumaB = dot(rgbB, luma);
  vec3 finalColor = (lumaB < lumaMin || lumaB > lumaMax) ? rgbA : rgbB;
  gl_FragColor = vec4(finalColor, 1.0);
}`;

export class PostFX {
  constructor(renderer) {
    this.renderer = renderer;
    const m4 = () => ({ value: new THREE.Matrix4() });
    this.ao = mk(AO_FS, { tDepth: { value: null }, uProj: m4(), uProjInv: m4(), uTexel: { value: new THREE.Vector2() } });
    this.comp = mk(COMP_FS, {
      tColor: { value: null }, tDepth: { value: null }, tAO: { value: null }, uProj: m4(), uProjInv: m4(), uCurInv: m4(), uPrev: m4(),
      uTexel: { value: new THREE.Vector2() }, uSun: { value: new THREE.Vector2() }, uSSAO: { value: 0 }, uDof: { value: 0 }, uMotion: { value: 0 }, uRays: { value: 0 }, uSunVis: { value: 0 },
    });
    this.final = mk(FINAL_FS, { tColor: { value: null }, uTime: { value: 0 }, uSpeed: { value: 0 }, uCA: { value: 0.012 }, uExposure: { value: 0.98 }, uRes: { value: new THREE.Vector2() } });
    this.fxaa = mk(FXAA_FS, { tColor: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.quad = new FullScreenQuad();
    this.prev = new THREE.Matrix4();
    this.cur = new THREE.Matrix4();
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.48, 0.5, 1.0);
    this.q = null;
    this.sun = new THREE.Vector3();
    this.first = true;
  }

  setSize(w, h, q) {
    this.q = q;
    this.sceneRT?.depthTexture.dispose();
    this.sceneRT?.dispose();
    this.aoRT?.dispose();
    this.compRT?.dispose();
    this.fxaaRT?.dispose();
    const type = THREE.HalfFloatType;
    // Always use samples: 0 to ensure depth texture works correctly in shaders.
    // MSAA is handled by FXAA post-processing instead.
    this.sceneRT = new THREE.WebGLRenderTarget(w, h, { type, samples: 0, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) });
    this.aoRT = new THREE.WebGLRenderTarget(w >> 1, h >> 1, { depthBuffer: false });
    this.compRT = new THREE.WebGLRenderTarget(w, h, { type, depthBuffer: false });
    this.fxaaRT = new THREE.WebGLRenderTarget(w, h, { type, depthBuffer: false });
    this.bloom.setSize(w, h);
    this.ao.uniforms.uTexel.value.set(1 / w, 1 / h);
    this.comp.uniforms.uTexel.value.set(1 / w, 1 / h);
    this.final.uniforms.uRes.value.set(w, h);
    this.fxaa.uniforms.uTexel.value.set(1 / w, 1 / h);
    this.first = true;
  }

  draw(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
  }

  render(scene, camera, time, speed01, dt) {
    const r = this.renderer, q = this.q;
    r.setRenderTarget(this.sceneRT);
    r.render(scene, camera);
    this.stats = { calls: r.info.render.calls, tris: r.info.render.triangles };

    const depth = this.sceneRT.depthTexture;
    if (q.ssao) {
      const u = this.ao.uniforms;
      u.tDepth.value = depth;
      u.uProj.value.copy(camera.projectionMatrix);
      u.uProjInv.value.copy(camera.projectionMatrixInverse);
      this.draw(this.ao, this.aoRT);
    }
    const u = this.comp.uniforms;
    u.tColor.value = this.sceneRT.texture;
    u.tDepth.value = depth;
    u.tAO.value = this.aoRT.texture;
    u.uProj.value.copy(camera.projectionMatrix);
    u.uProjInv.value.copy(camera.projectionMatrixInverse);
    this.cur.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    u.uCurInv.value.copy(this.cur).invert();
    u.uPrev.value.copy(this.first ? this.cur : this.prev);
    this.prev.copy(this.cur);
    this.first = false;
    u.uSSAO.value = q.ssao ? 1 : 0;
    u.uDof.value = q.dof ? 1 : 0;
    u.uMotion.value = q.motion ? Math.min(1, 0.012 / Math.max(dt, 0.008)) * 0.55 : 0;
    u.uRays.value = q.rays ? 1 : 0;
    this.sun.copy(SUN_DIR).multiplyScalar(500).add(camera.position).project(camera);
    u.uSun.value.set(this.sun.x * 0.5 + 0.5, this.sun.y * 0.5 + 0.5);
    u.uSunVis.value = this.sun.z < 1 ? THREE.MathUtils.clamp(1.6 - Math.hypot(this.sun.x, this.sun.y), 0, 1) : 0;
    this.draw(this.comp, this.compRT);

    // Bloom: reads from compRT, writes composited (scene + bloom) to fxaaRT
    this.bloom.render(r, this.fxaaRT, this.compRT, dt, false);

    // Final pass (ACES, grading, CA, vignette): reads from fxaaRT (bloomed), writes to compRT
    const f = this.final.uniforms;
    f.tColor.value = this.fxaaRT.texture;
    f.uTime.value = time;
    f.uSpeed.value = speed01;
    this.draw(this.final, this.compRT);

    // FXAA pass: smooth edges, reads from compRT, writes to screen
    const fx = this.fxaa.uniforms;
    fx.tColor.value = this.compRT.texture;
    this.draw(this.fxaa, null);
  }

  resetHistory() {
    this.first = true;
  }

  dispose() {
    this.sceneRT?.depthTexture.dispose();
    this.sceneRT?.dispose();
    this.aoRT?.dispose();
    this.compRT?.dispose();
    this.fxaaRT?.dispose();
    this.bloom.dispose();
    this.ao.dispose();
    this.comp.dispose();
    this.final.dispose();
    this.fxaa.dispose();
    this.quad.dispose();
  }
}
