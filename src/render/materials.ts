// Shader materials: solid lit geometry (terrain, decor, instanced movers), water, and the upscale/outline blit.

import * as THREE from 'three';

export interface SharedUniforms {
  uLight: { value: THREE.Vector3 };
  uTime: { value: number };
  uSeason: { value: THREE.Vector2 };
  uAmb: { value: number };
  uDif: { value: number };
}

export function createSharedUniforms(): SharedUniforms {
  return {
    uLight: { value: new THREE.Vector3(-0.4, 0.85, 0.4).normalize() },
    uTime: { value: 0 },
    uSeason: { value: new THREE.Vector2() },
    uAmb: { value: 0.51 },
    uDif: { value: 0.68 },
  };
}

/** Light direction (towards the light) relative to the camera so shading stays consistent while rotating. */
export function setLightFromYaw(u: SharedUniforms, yaw: number): void {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  // camera right = (c, 0, -s); horizontal direction towards the camera = (s, 0, c)
  const hr = -0.76; // light comes from the left of the screen
  const hc = 0.18; // and slightly from the viewer's side
  u.uLight.value.set(c * hr + s * hc, 1.0, -s * hr + c * hc).normalize();
}

const HASH = /* glsl */ `
float hash21(vec2 p){
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
`;

export function createSolidMaterial(shared: SharedUniforms, opts: { terrain?: boolean; tint?: boolean; scenery?: boolean }): THREE.ShaderMaterial {
  const defines: Record<string, string> = {};
  if (opts.terrain) defines.TERRAIN = '1';
  if (opts.tint || opts.scenery) defines.TINTED = '1';
  if (opts.scenery) defines.SCENERY = '1';
  return new THREE.ShaderMaterial({
    defines,
    vertexColors: true,
    uniforms: { uLight: shared.uLight, uAmb: shared.uAmb, uDif: shared.uDif, uSeason: shared.uSeason },
    vertexShader: /* glsl */ `
      uniform vec2 uSeason;
      #ifdef TERRAIN
      attribute float aClimate;
      #endif
      #ifdef TINTED
      attribute float tint;
      #endif
      #ifdef SCENERY
      attribute vec4 iPose, iShape, iDye;
      attribute vec3 iEnvironment;
      varying float vCutaway;
      #endif
      varying vec3 vCol;
      varying vec3 vN;
      varying vec3 vW;
      void main(){
        vec3 pos = position;
        vec3 nrm = normal;
        vec3 col = color.rgb;
        #ifdef TERRAIN
          // Autumn grass and patchy frost, masked to natural grass tops on land.
          if (aClimate > 0.0) {
            vec3 dry = vec3(col.g * 1.36, col.g * 0.87, col.b * 0.82);
            col = mix(col, dry, aClimate * uSeason.x * 0.54);
            vec3 frost = vec3(0.58, 0.70, 0.84) * (0.62 + col.g);
            col = mix(col, frost, smoothstep(0.26, 1.0, aClimate) * uSeason.y * 0.76);
          }
        #endif
        #ifdef SCENERY
          mat2 turn = mat2(iShape.x, -iShape.y, iShape.y, iShape.x);
          pos.xz = turn * pos.xz;
          pos.y *= iShape.z;
          vCutaway = iEnvironment.x;
          pos = pos * iPose.w + iPose.xyz;
          nrm.xz = turn * nrm.xz;
          col = mix(col, iDye.rgb, tint);
          // Only foliage changes. Keep the bark, berries and flowers intact.
          if (iEnvironment.z > 0.0 && col.g > max(col.r, col.b)) {
            float hue = fract(dot(iPose.xz, vec2(0.75488, 0.56984)));
            float autumn = uSeason.x * iEnvironment.y;
            vec3 copper = mix(vec3(1.50, 0.23, 0.08), vec3(2.08, 1.16, 0.11), hue);
            col = mix(col, copper * col.g, min(1.0, autumn * (0.76 + 0.36 * hue)));
            float chill = smoothstep(0.22, 1.0, iEnvironment.z) * uSeason.y;
            vec3 frost = vec3(0.62, 0.78, 0.94) * (0.48 + col.g);
            col = mix(col, frost, chill * (normal.y > 0.8 ? 0.97 : 0.18 + 0.14 * iEnvironment.y));
          }
          col = mix(vec3(dot(col, vec3(0.3, 0.59, 0.11))), col, iDye.a) * iShape.w;
        #endif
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
      #ifdef SCENERY
      varying float vCutaway;
      #endif
      uniform float uAmb;
      uniform float uDif;
      varying vec3 vCol;
      varying vec3 vN;
      varying vec3 vW;
      ${HASH}
      void main(){
        #ifdef SCENERY
          // Include the base in the dissolve. A clipped base leaves an open
          // mesh and stray V-shaped edges on the field when a tree is hidden.
          if (vCutaway < 0.999) {
            vec2 p = mod(floor(gl_FragCoord.xy), 2.0);
            float threshold = (mod(p.x + p.y, 2.0) * 2.0 + p.y + 0.5) * 0.25;
            if (vCutaway < threshold) discard;
          }
        #endif
        vec3 n = normalize(vN);
        float nl = max(dot(n, uLight), 0.0);
        vec3 sky = vec3(0.81, 0.95, 1.16) * uAmb;
        vec3 sun = vec3(1.16, 1.02, 0.82) * (uDif * nl);
        vec3 c = vCol * (sky + sun);
        #ifdef TERRAIN
          if (n.y > 0.9) {
            vec2 cell = floor(vW.xz * 8.0);
            // Discrete clusters of pixels break up flat plateaus, with no animated screen noise.
            float h = hash21(cell);
            c *= 0.99 + step(0.84, h) * 0.055 - step(h, 0.10) * 0.055;
          } else {
            vec2 cell = floor(vec2(vW.x + vW.z, vW.y * 2.0) * 4.0);
            float grain = hash21(cell);
            c *= 1.0 + step(0.89, grain) * 0.14 - step(grain, 0.14) * 0.09;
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
    uniforms: {
      uLight: shared.uLight,
      uAmb: shared.uAmb,
      uDif: shared.uDif,
      uTime: shared.uTime,
      cShallow: { value: col(0x6cd8c6) },
      cMid: { value: col(0x229eaf) },
      cDeep: { value: col(0x266eac) },
      cAbyss: { value: col(0x183f80) },
      cLakeS: { value: col(0x3ebebc) },
      cLakeD: { value: col(0x25799a) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aWater; // packed by waterQuad in terrain.ts
      varying vec4 vInfo;
      varying vec4 vEdge;
      varying vec2 vLocal;
      varying vec3 vW;
      varying vec3 vN;
      void main(){
        vec4 wp = modelMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewMatrix * wp;
        float flags = floor(aWater.y * 3.0 + 0.5);
        vInfo = vec4(aWater.x * 16.0, mod(flags, 2.0), 1.0 - normal.y, floor(flags * 0.5));
        // Per-quad coordinates stay on their own shore at shared edges. Taking fract()
        // of the interpolated world position could reflect foam across an entire tile.
        int corner = gl_VertexID & 3;
        vLocal = vec2(corner >= 2 ? 0.5 : -0.5, corner == 1 || corner == 2 ? 0.5 : -0.5);
        float mask = floor(aWater.z * 15.0 + 0.5);
        vEdge = mod(floor(mask / vec4(1.0, 2.0, 4.0, 8.0)), 2.0);
        vW = wp.xyz; vN = normal;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uLight; uniform float uAmb; uniform float uDif; uniform float uTime;
      uniform vec3 cShallow; uniform vec3 cMid; uniform vec3 cDeep; uniform vec3 cAbyss; uniform vec3 cLakeS; uniform vec3 cLakeD;
      varying vec4 vInfo; varying vec4 vEdge; varying vec2 vLocal; varying vec3 vW; varying vec3 vN;
      ${HASH}
      void main(){
        float depth = vInfo.x;
        bool lake = vInfo.y > 0.5;
        vec3 base;
        if (lake) {
          base = mix(cLakeS, cLakeD, smoothstep(0.8, 3.5, depth));
        } else {
          base = mix(cShallow, cMid, smoothstep(0.75, 3.2, depth));
          base = mix(base, cDeep, smoothstep(2.8, 5.8, depth));
          base = mix(base, cAbyss, smoothstep(5.0, 8.0, depth));
        }
        vec3 col = base;
        if (vInfo.z > 0.5) {
          float nl = max(dot(normalize(vN), uLight), 0.0);
          col = mix(base, cAbyss * 0.6, vInfo.w * 0.6) * (uAmb + uDif * nl);
          gl_FragColor = vec4(col, 1.0);
          return;
        }
        // Short glints on the same water contours in every camera rotation.
        vec2 q = floor(vW.xz * 12.0);
        float t = floor(uTime * 5.0) * 0.2;
        vec2 lanes = vec2(q.x - q.y, floor((q.x + q.y) * 0.5) * 2.0);
        float wave = sin(lanes.y * 0.47 + lanes.x * 0.053 - t * 1.8)
                   + sin(lanes.y * 0.19 - lanes.x * 0.081 + t * 1.23);
        col *= 1.0 - 0.088 * step(wave, -1.28) + 0.058 * step(1.2, wave);
        float chop = hash21(vec2(floor(lanes.x / 5.0), lanes.y));
        col += vec3(0.32, 0.48, 0.48) * step(1.63, wave) * step(0.85, chop);
        // A broken white lip with a turquoise fringe that recedes along the coast.
        if (dot(vEdge, vec4(1.0)) > 0.5) {
          vec2 lq = (clamp(floor(vLocal * 16.0), -8.0, 7.0) + 0.5) / 16.0;
          vec4 dist = vec4(0.5) - vec4(lq.x, -lq.x, lq.y, -lq.y) + 2.0 * (1.0 - vEdge);
          float bank = min(min(dist.x, dist.y), min(dist.z, dist.w));
          float swell = sin(t * 1.9 + (q.x + q.y) * 0.14);
          float lip = 0.061 + 0.042 * swell + 0.034 * hash21(floor(q * 0.5));
          float f = step(bank, lip) * (0.67 + 0.33 * step(0.21, hash21(q)));
          col = mix(col, vec3(0.33, 0.94, 0.81), 0.34 * step(bank, lip + 0.13));
          col = mix(col, vec3(0.86, 1.0, 0.97), f);
        }
        gl_FragColor = vec4(col, 1.0);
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
      uFlash: { value: 0 },
      uNear: { value: 1 },
      uFar: { value: 400 },
      uGrad: { value: 0.1 },
      uOutline: { value: 0.30 },
      uShade: { value: 1 },
    },
    vertexShader: /* glsl */ `
      void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tColor;
      uniform sampler2D tDepth;
      uniform vec2 uArt;
      uniform float uFlash; uniform float uNear; uniform float uFar;
      uniform float uGrad; uniform float uOutline; uniform float uShade;
      float linDepth(ivec2 p){
        ivec2 q = clamp(p, ivec2(0), ivec2(uArt) - 1);
        float d = texelFetch(tDepth, q, 0).r;
        return d >= 0.99999 ? 1e5 : uNear + d * (uFar - uNear);
      }
      // Orthographic screen-space shadows. Trace toward the projected sun (-.76, .776)
      // and compare depth along the ray. Reject distant foreground occluders at cliffs.
      float occluder(ivec2 t, float dc, float reach, float weight){
        int d = max(1, int(reach / uGrad + 0.5));
        float delta = dc - linDepth(t + ivec2(-d, d)) - float(d) * uGrad * 0.49;
        return weight * smoothstep(0.025, 0.085, delta) * (1.0 - smoothstep(1.25, 2.25, delta));
      }
      vec3 enc(vec3 c){
        c = clamp(c, 0.0, 1.0);
        return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
      }
      void main(){
        vec2 f = gl_FragCoord.xy;
        ivec2 t = ivec2(f);
        vec2 uv = f / uArt;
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
        if (uShade > 0.5 && uGrad < 0.16) {
          float cover = occluder(t, dc, 0.10, 1.0);
          cover = max(cover, occluder(t, dc, 0.23, 0.93));
          cover = max(cover, occluder(t, dc, 0.43, 0.80));
          cover = max(cover, occluder(t, dc, 0.69, 0.63));
          cover = max(cover, occluder(t, dc, 1.02, 0.40));
          c *= vec3(1.0) - vec3(0.47, 0.36, 0.21) * cover;
        }
        c *= 1.0 - dark * uOutline;
        c *= 1.0 - rim * 0.5;
        c = mix(c, vec3(1.0), clamp(uFlash, 0.0, 1.0) * 0.85);
        gl_FragColor = vec4(enc(c) * vig, 1.0);
      }`,
  });
}
