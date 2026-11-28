// Shader materials: solid lit geometry (terrain, decor, instanced movers), water, and the upscale/outline blit.

import * as THREE from 'three';
import { SEA_LEVEL } from '../core/constants';

export interface SharedUniforms {
  uLight: { value: THREE.Vector3 };
  uTime: { value: number };
  uAmb: { value: number };
  uDif: { value: number };
}

export function createSharedUniforms(): SharedUniforms {
  return {
    uLight: { value: new THREE.Vector3(-0.4, 0.85, 0.4).normalize() },
    uTime: { value: 0 },
    uAmb: { value: 0.56 },
    uDif: { value: 0.52 },
  };
}

/** Light direction (towards the light) relative to the camera so shading stays consistent while rotating. */
export function setLightFromYaw(u: SharedUniforms, yaw: number): void {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  // camera right = (c, 0, -s); horizontal direction towards the camera = (s, 0, c)
  const hr = -0.5; // light comes from the left of the screen
  const hc = 0.36; // and slightly from the viewer's side
  u.uLight.value.set(c * hr + s * hc, 1.0, -s * hr + c * hc).normalize();
}

const HASH = /* glsl */ `
float hash21(vec2 p){
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
`;

export function createSolidMaterial(shared: SharedUniforms, opts: { terrain?: boolean; tint?: boolean }): THREE.ShaderMaterial {
  const defines: Record<string, string> = {};
  if (opts.terrain) defines.TERRAIN = '1';
  if (opts.tint) defines.TINTED = '1';
  return new THREE.ShaderMaterial({
    defines,
    vertexColors: true,
    uniforms: { uLight: shared.uLight, uAmb: shared.uAmb, uDif: shared.uDif },
    vertexShader: /* glsl */ `
      #ifdef TINTED
      attribute float tint;
      #endif
      varying vec3 vCol;
      varying vec3 vN;
      varying vec3 vW;
      void main(){
        vec3 pos = position;
        vec3 nrm = normal;
        vec3 col = color.rgb;
        #ifdef USE_INSTANCING
          pos = (instanceMatrix * vec4(pos, 1.0)).xyz;
          nrm = mat3(instanceMatrix) * nrm;
          #if defined(TINTED) && defined(USE_INSTANCING_COLOR)
            col = mix(col, instanceColor, tint);
          #endif
        #endif
        vec4 wp = modelMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * viewMatrix * wp;
        vN = mat3(modelMatrix) * nrm;
        vCol = col;
        vW = wp.xyz;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uLight;
      uniform float uAmb;
      uniform float uDif;
      varying vec3 vCol;
      varying vec3 vN;
      varying vec3 vW;
      ${HASH}
      void main(){
        vec3 n = normalize(vN);
        float nl = max(dot(n, uLight), 0.0);
        float lit = uAmb + uDif * nl;
        vec3 c = vCol * lit;
        #ifdef TERRAIN
          if (n.y > 0.9) {
            float h = hash21(floor(vW.xz * 6.0));
            c *= 1.0 + (h - 0.5) * 0.075;
          }
        #endif
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
}

export interface WaterColors {
  shallow: number;
  mid: number;
  deep: number;
  abyss: number;
  lakeShallow: number;
  lakeDeep: number;
}

export function createWaterMaterial(shared: SharedUniforms): THREE.ShaderMaterial {
  const col = (hex: number) => new THREE.Color(hex);
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    uniforms: {
      uLight: shared.uLight,
      uAmb: shared.uAmb,
      uDif: shared.uDif,
      uTime: shared.uTime,
      cShallow: { value: col(0x66d0dc) },
      cMid: { value: col(0x3fa6d4) },
      cDeep: { value: col(0x2e7cc0) },
      cAbyss: { value: col(0x2358a6) },
      cLakeS: { value: col(0x5ec6c8) },
      cLakeD: { value: col(0x3d9bb8) },
      uSea: { value: SEA_LEVEL },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aInfo;  // x: depth levels below sea, y: lake flag, z: side flag, w: side v (0 top .. 1 bottom)
      attribute vec4 aEdge;  // land neighbour flags: +x, -x, +z, -z
      varying vec4 vInfo;
      varying vec4 vEdge;
      varying vec3 vW;
      varying vec3 vN;
      void main(){
        vec4 wp = modelMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewMatrix * wp;
        vInfo = aInfo; vEdge = aEdge; vW = wp.xyz; vN = normal;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uLight; uniform float uAmb; uniform float uDif; uniform float uTime;
      uniform vec3 cShallow; uniform vec3 cMid; uniform vec3 cDeep; uniform vec3 cAbyss; uniform vec3 cLakeS; uniform vec3 cLakeD;
      varying vec4 vInfo; varying vec4 vEdge; varying vec3 vW; varying vec3 vN;
      ${HASH}
      void main(){
        float depth = vInfo.x;
        bool lake = vInfo.y > 0.5;
        vec3 base; float alpha;
        if (lake) { base = depth > 1.5 ? cLakeD : cLakeS; alpha = 0.8; }
        else if (depth < 1.5) { base = cShallow; alpha = 0.62; }
        else if (depth < 3.5) { base = cMid; alpha = 0.78; }
        else if (depth < 6.5) { base = cDeep; alpha = 0.88; }
        else { base = cAbyss; alpha = 0.93; }
        vec3 col = base;
        if (vInfo.z > 0.5) {
          float nl = max(dot(normalize(vN), uLight), 0.0);
          col = mix(base, cAbyss * 0.6, vInfo.w * 0.6) * (uAmb + uDif * nl);
          gl_FragColor = vec4(col, 0.93);
          return;
        }
        // quantised wave / sparkle animation (1/8 tile cells, 2 steps per second)
        vec2 q = floor(vW.xz * 8.0);
        float t = floor(uTime * 2.0);
        float wv = sin(q.x * 0.85 + q.y * 1.25 + t * 0.9) + sin(q.y * 0.65 - q.x * 0.45 - t * 1.3);
        col += step(1.78, wv) * 0.09;
        col -= step(wv, -1.78) * 0.045;
        float sp = hash21(q + t * 7.31);
        col += step(0.9975, sp) * 0.4;
        // shoreline foam: pixel-stepped band along land edges
        vec2 loc = fract(vW.xz + 0.5) - 0.5;
        vec2 lq = (floor(loc * 8.0) + 0.5) / 8.0;
        float w = 0.085 + 0.065 * step(0.0, sin(uTime * 1.7 + vW.x * 0.9 + vW.z * 0.6));
        float f = 0.0;
        f = max(f, vEdge.x * step(0.5 - w, lq.x));
        f = max(f, vEdge.y * step(0.5 - w, -lq.x));
        f = max(f, vEdge.z * step(0.5 - w, lq.y));
        f = max(f, vEdge.w * step(0.5 - w, -lq.y));
        f *= 0.55 + 0.45 * step(0.28, hash21(q * 1.7 + floor(uTime * 1.2)));
        col = mix(col, vec3(0.92, 0.97, 1.0), f * 0.9);
        alpha = mix(alpha, 0.97, f);
        gl_FragColor = vec4(col, alpha);
      }`,
  });
}

export function createBlitMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tColor: { value: null },
      tDepth: { value: null },
      uArt: { value: new THREE.Vector2(1, 1) },
      uDev: { value: new THREE.Vector2(1, 1) },
      uShift: { value: new THREE.Vector2(0, 0) },
      uPS: { value: 3 },
      uFlash: { value: 0 },
      uNear: { value: 1 },
      uFar: { value: 400 },
      uGrad: { value: 0.1 },
      uOutline: { value: 0.4 },
    },
    vertexShader: /* glsl */ `
      void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tColor;
      uniform sampler2D tDepth;
      uniform vec2 uArt; uniform vec2 uDev; uniform vec2 uShift;
      uniform float uPS; uniform float uFlash; uniform float uNear; uniform float uFar;
      uniform float uGrad; uniform float uOutline;
      float linDepth(ivec2 p){
        ivec2 q = clamp(p, ivec2(0), ivec2(uArt) - 1);
        float d = texelFetch(tDepth, q, 0).r;
        return d >= 0.99999 ? 1e5 : uNear + d * (uFar - uNear);
      }
      vec3 enc(vec3 c){
        c = clamp(c, 0.0, 1.0);
        return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
      }
      void main(){
        vec2 f = gl_FragCoord.xy;
        ivec2 t = ivec2(floor(uArt * 0.5 + (f - uDev * 0.5 + uShift) / uPS));
        t = clamp(t, ivec2(0), ivec2(uArt) - 1);
        vec2 uv = f / uDev;
        float r = length((uv - 0.5) * vec2(1.0, 0.8)) * 1.35;
        float vig = 1.0 - 0.30 * smoothstep(0.55, 1.15, r);
        float dc = linDepth(t);
        if (dc > 9e4) {
          vec3 bg = mix(vec3(0.115, 0.135, 0.215), vec3(0.03, 0.035, 0.065), smoothstep(0.0, 1.1, r));
          gl_FragColor = vec4(bg, 1.0);
          return;
        }
        vec3 c = texelFetch(tColor, t, 0).rgb;
        float T = uGrad * 1.55 + 0.1;
        float dl = linDepth(t + ivec2(-1, 0));
        float dr = linDepth(t + ivec2(1, 0));
        float du = linDepth(t + ivec2(0, 1));
        float dd = linDepth(t + ivec2(0, -1));
        float dark = 0.0;
        // darken pixels sitting just behind a nearer silhouette
        dark = max(dark, step(T, dc - dl));
        dark = max(dark, step(T, dc - dr));
        dark = max(dark, step(T, dc - du));
        dark = max(dark, step(T, dc - dd));
        float rim = max(max(step(9e4, dl), step(9e4, dr)), max(step(9e4, du), step(9e4, dd)));
        c *= 1.0 - dark * uOutline;
        c *= 1.0 - rim * 0.5;
        c = mix(c, vec3(1.0), clamp(uFlash, 0.0, 1.0) * 0.85);
        gl_FragColor = vec4(enc(c) * vig, 1.0);
      }`,
  });
}
