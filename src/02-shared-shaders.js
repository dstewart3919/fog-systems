<script>
/* ==================== shared shader code ==================== */
const G_HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler3D;
precision highp sampler2DShadow;
layout(std140) uniform Frame {
  mat4 uVP; mat4 uPVP; mat4 uSH;
  vec4 uCam;   // position, time
  vec4 uPCam;  // last position, frame number
  vec4 uRt, uUp, uFw; // right and up scaled by the field of view, forward. uRt.w camera is moving, uFw.w exposure
  vec4 uKey, uKeyE;   // main light: direction and colour (sun by day, moon by night)
  vec4 uSun;          // where the sun is, even below the horizon
  vec4 uZen, uHor, uGlow, uAmb, uFogA; // sky colours, light in the shade, light inside fog
  vec4 uRes;   // picture size, 1/size
  vec4 uFog;   // density per metre, fall-off height, patchiness, forward glow
  vec4 uWind;  // drift x z, speed
  vec4 uTw;    // this technique's slider, quality, lamps on 0..1, night 0..1
  vec4 uBeamP, uBeamD; // lighthouse
  vec4 uSunS;  // main light on screen xy, in front of us 0/1, aspect
  vec4 uBoat, uTap;    // boat place and heading; last tap place and age
  vec4 uLampP[12];
};
#define uT uCam.w
#define SIG uFog.x
#define HGT uFog.y
#define SLIDER uTw.x
const float PI = 3.14159265359;
const float NEARZ = 0.3, FARZ = 7000.0, SKYT = 4000.0;
const vec3 LAMPC = vec3(1.0, 0.60, 0.27);
float sat(float x){ return clamp(x, 0.0, 1.0); }
float lum(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float h12(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 h32(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
float linZ(float d){ float n = d * 2.0 - 1.0; return 2.0 * NEARZ * FARZ / (FARZ + NEARZ - n * (FARZ - NEARZ)); }
vec3 rayU(vec2 uv){ vec2 n = uv * 2.0 - 1.0; return uFw.xyz + uRt.xyz * n.x + uUp.xyz * n.y; }
// Henyey-Greenstein: g = 0 spreads light evenly, g near 1 throws it forward
float hg(float mu, float g){ return (1.0 - g * g) / (4.0 * PI * pow(max(1.0 + g * g - 2.0 * g * mu, 1e-4), 1.5)); }
float phK(float mu){ return min(hg(mu, uFog.w), 0.9) * 1.0 + 0.03; }
vec3 skyCol(vec3 d){
  float y = max(d.y, 0.0), mu = max(dot(d, uSun.xyz), 0.0);
  vec3 c = mix(uHor.rgb, uZen.rgb, 1.0 - exp(-y * 3.6));
  float low = exp(-y * 3.0);
  return c + uGlow.rgb * (0.10 * pow(mu, 5.0) * low + 0.22 * pow(mu, 40.0) + 0.5 * pow(mu, 500.0));
}
`;
const G_SAMP = `
uniform sampler2D uDep; uniform sampler3D uN; uniform sampler2DShadow uShad; uniform sampler2D uHm; uniform sampler2D uBlue; uniform sampler2D uScn; uniform sampler2D uMisc; uniform sampler2D uFlu; uniform sampler2D uFow; uniform sampler3D uFxA; uniform sampler3D uFxB;
uniform sampler2D uTop; uniform vec4 uTopO; uniform sampler3D uPro; uniform vec4 uX[8];  // the land seen from above, baked light, this technique's extra settings
uniform vec4 uTg;  // size of the picture being drawn, 1/size
// a half-size pixel sits on a corner of four; the nudge makes every pass pick the same one
vec4 depAt(vec2 uv){ return textureLod(uDep, uv + uRes.zw * 0.25, 0.0); }
vec4 N(vec3 p){ return textureLod(uN, p, 0.0); }
float ground(vec2 p){ return textureLod(uHm, clamp(p / 1536.0 + 0.5, 0.001, 0.999), 0.0).r; }
// 1 in light, 0 in shadow
float vis(vec3 p){ vec3 q = (uSH * vec4(p, 1.0)).xyz * 0.5 + 0.5; if (max(abs(q.x - 0.5), abs(q.y - 0.5)) > 0.495 || q.z > 0.999) return 1.0; return textureLod(uShad, vec3(q.xy, q.z - 0.0012), 0.0); }
// clouds overhead, projected along the sunlight
float cloudSh(vec3 p){ vec2 q = (p + uKey.xyz * ((500.0 - p.y) / max(uKey.y, 0.12))).xz + uWind.xy * 3.0; float n = N(vec3(q * 0.0026, 0.4)).r * 0.7 + N(vec3(q * 0.0085, 0.8)).r * 0.3; return smoothstep(0.60, 0.46, n); }
vec2 topUV(vec2 p){ return (p - uTopO.xy) / uTopO.z * 0.5 + 0.5; }
// share of the sky a point can see, from the height map drawn from above
float skyVis(vec3 p){ float s = 0.0; for (int i = 0; i < 7; i++) { float a = float(i) * 2.4, r = 1.0 + float(i) * 1.7; vec2 o = vec2(cos(a), sin(a)) * r; float h = textureLod(uTop, topUV(p.xz + o), 1.0).a; s += smoothstep(-1.5, 2.5, p.y + r * 0.45 - h); } return s / 7.0; }
// sunlight coming back up off the ground and roofs: blurrier the higher you are
vec3 bounce(vec3 p){ float h = max(p.y - max(ground(p.xz), 0.0), 0.5); return textureLod(uTop, topUV(p.xz), clamp(log2(h * 3.0), 1.5, 7.0)).rgb * exp(-h / 22.0); }
// light stored in a coarse 3D grid ahead of time
vec3 baked(vec3 p){ vec3 q = (p - vec3(-170.0, 0.0, -220.0)) / vec3(320.0, 36.0, 320.0); if (any(lessThan(q, vec3(0.0))) || any(greaterThan(q, vec3(1.0)))) return vec3(0.0); return textureLod(uPro, q.xzy, 0.0).rgb * uTw.z; }
// shadow that fog itself throws: a small map seen from the sun. r where fog starts, g how thick it is, b the most it can block
uniform vec4 uBx, uBy, uBz; uniform float uBs;
float beerOD(vec3 p){ vec2 q = vec2(dot(p, uBx.xyz) + uBx.w, dot(p, uBy.xyz) + uBy.w); if (max(abs(q.x), abs(q.y)) > 0.99) return 0.0; vec3 m = textureLod(uMisc, q * 0.5 + 0.5, 0.0).rgb; return min(max(uBz.w - dot(p, uBz.xyz) - m.r, 0.0) * m.g, m.b); }
vec2 gPx;   // this pixel
float bayer(vec2 p){ ivec2 q = ivec2(p) & 7; int v = 0; int x = q.x ^ q.y, y = q.y; for (int i = 0; i < 3; i++) { v = (v << 2) | (((x >> i) & 1) << 1) | ((y >> i) & 1); } return (float(v) + 0.5) / 64.0; }
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float blue(vec2 p){ return texelFetch(uBlue, ivec2(p) & 63, 0).r; }
#ifdef TA
#define FR mod(uPCam.w, 64.0)
float jit(){ return fract(blue(gPx) + FR * 0.61803399); }
float rnd(float k){ return fract(h12(gPx + k * 17.31 + FR * 5.7)); }
#else
float jit(){ return ign(gPx); }
float rnd(float k){ return h12(gPx + k * 17.31); }
#endif
// fog in front of a pixel: how much of the scene is replaced by colour c
void cover(vec3 c, float f, inout vec3 I, inout vec3 T){ I = c * f; T = vec3(1.0 - f); }
// distance fog leaves the high sky alone, as old games did
float skyF(vec3 rd){ return smoothstep(0.42, 0.0, rd.y); }
// fog thinning with height, added up exactly along the ray
float hInt(float y, float dy, float t, float H){ y = max(y, 0.0); float k = dy / H, a = exp(-y / H); if (abs(k * t) < 1e-4) return a * t; return a * (1.0 - exp(clamp(-k * t, -60.0, 60.0))) / k; }
vec3 lit(vec3 rd){ return uFogA.rgb + uKeyE.rgb * phK(dot(rd, uKey.xyz)); }
float patchy(vec3 p){ p.xz += uWind.xy; float n = N(p * vec3(0.0105, 0.026, 0.0105)).r * 0.65 + N(p * vec3(0.034, 0.066, 0.034) + 0.3).r * 0.35; return smoothstep(0.30, 0.74, n) * 2.0; }
vec3 beamDirCookie(vec3 v){ return v; }
// light from the lamps and the lighthouse at a point in the air
vec3 lampsAt(vec3 p){
  if (uTw.z < 0.01) return vec3(0.0);
  float s = 0.0; for (int i = 0; i < 12; i++) { vec3 d = uLampP[i].xyz - p; s += uLampP[i].w / (dot(d, d) + 0.35); }
  vec3 v = p - uBeamP.xyz; float l = length(v), c = dot(v / l, uBeamD.xyz);
#ifdef FTA                 // a grid cell is wider than the beam, so soften it
  float b = smoothstep(0.984, 0.999, c) * 0.2 * uBeamP.w
#else
  float b = smoothstep(0.9925, 0.9985, c) * uBeamP.w
#endif
            / (1.0 + l * 0.018);
  return (LAMPC * s * 0.35 + vec3(1.0, 0.93, 0.78) * b) * uTw.z;
}
`;
/* How thick the fog is at a point. DENS picks the recipe. */
const G_DENS = `
#ifndef DENS
#define DENS 0
#endif
#if DENS == 11
uniform vec4 uVol[32]; uniform vec4 uVolN;
#endif
float dens(vec3 p){
  float hy = exp(-max(p.y, 0.0) / HGT);
#if DENS == 0        // even fog, thinner with height
  return SIG * hy * (uFog.z > 0.0 ? mix(1.0, patchy(p), uFog.z) : 1.0);
#elif DENS == 1      // rolling patches of noise
  return SIG * hy * patchy(p) * 1.25;
#elif DENS == 2      // noise bent by more noise: torn wisps
  vec3 q = p; q.xz += uWind.xy;
  vec3 w = N(q * 0.0065 + vec3(0.0, uT * 0.004, 0.0)).rgb - 0.5;
  w += (N(q * 0.021 + 0.37).rgb - 0.5) * 0.45;
  float n = N(q * vec3(0.012, 0.03, 0.012) + w * 0.55).r;
  return SIG * hy * pow(1.0 - abs(2.0 * n - 1.0), 4.0) * 3.4;
#elif DENS == 3      // follows the land up and down
  float g = max(ground(p.xz), 0.0);
  return SIG * 2.0 * exp(-max(p.y - g, 0.0) / (HGT * 0.35)) * mix(0.55, 1.0, patchy(p));
#elif DENS == 4      // fills a shape given by a distance field
  vec3 q = p - vec3(4.0, 13.0, -62.0); float a = uT * 0.25; q.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * q.xz;
  float d = length(vec2(length(q.xy) - 15.0, q.z)) - 4.2;
  vec3 b = abs(p - vec3(-34.0, 7.0, -62.0)) - vec3(6.0, 7.0, 6.0); d = min(d, length(max(b, 0.0)) - 1.2);
  vec3 s = p - vec3(44.0, 12.0, -66.0); d = min(d, length(s) - 9.5);
  d += (N(p * 0.045 + uT * 0.012).r - 0.5) * 3.4;
  return SIG * 26.0 * smoothstep(0.4, -2.2, d);
#elif DENS == 5      // read from the fluid simulation
  vec2 uv = (p.xz - vec2(10.0, -60.0)) / 320.0 + 0.5; vec2 e = abs(uv - 0.5);
  float d = mix(textureLod(uFlu, uv, 0.0).z, 1.0, smoothstep(0.42, 0.49, max(e.x, e.y)));
  float n = N(vec3(p.x + uWind.x, p.y * 2.0, p.z + uWind.y) * 0.03).r;
  return SIG * d * d * exp(-max(p.y, 0.0) / (HGT * (0.55 + 0.45 * d))) * mix(0.35, 1.65, smoothstep(0.3, 0.7, n));
#elif DENS == 6      // a wall of sea fog rolling in
  float n = N((p + vec3(uT * 1.3, 0.0, uWind.y)) * vec3(0.012, 0.016, 0.012)).g * 0.7 + N((p + vec3(uT * 1.8, uT * 0.6, 0.0)) * 0.04).g * 0.3;
  float front = 84.0 + 26.0 * sin(uT * 0.05) + 0.12 * p.z, x = p.x - front + (n - 0.45) * 95.0;
  float top = 1.0 - smoothstep(16.0, 46.0, p.y - (n - 0.45) * 62.0 - 6.0);
  return SIG * (6.0 * smoothstep(0.0, 24.0, x) * top + 0.12 * hy);
#elif DENS == 7      // steam off warm water
  float wet = smoothstep(0.4, -0.6, ground(p.xz)); if (wet <= 0.0 || p.y > 30.0) return SIG * 0.12 * hy;
  vec3 q = vec3(p.x + uWind.x, p.y * 0.42 - uT * 0.75, p.z + uWind.y);
  q.xz += (N(vec3(p.x, p.y * 1.5 - uT, p.z) * 0.03).rg - 0.5) * p.y * 1.6;     // twist more the higher it gets
  float n = N(q * vec3(0.05, 0.016, 0.05)).r * 0.55 + N(q * vec3(0.15, 0.045, 0.15)).r * 0.45; wet *= smoothstep(0.36, 0.62, N(vec3(p.x + uWind.x, 0.0, p.z) * 0.011).r);
  return SIG * (wet * 26.0 * smoothstep(0.54, 0.70, n + 0.07 * exp(-p.y * 0.9)) * exp(-p.y / 5.0) + 0.05 * hy);
#elif DENS == 8      // a lake of fog with a sharp level top
  float n = N(vec3(p.x + uWind.x, p.y * 1.6, p.z + uWind.y) * 0.0095).r * 0.7 + N(vec3(p.x + uWind.x * 1.6, p.y * 2.0, p.z) * 0.034).r * 0.3;
  return SIG * 5.0 * smoothstep(4.0, -7.0, p.y - HGT - (n - 0.5) * 34.0);
#elif DENS == 9      // cloud sitting on the hills
  float n = N(vec3(p.x + uWind.x * 2.0, p.y, p.z) * vec3(0.009, 0.013, 0.009)).g * 0.65 + N(vec3(p.x + uWind.x * 2.6, p.y, p.z) * 0.031).g * 0.35;
  return SIG * (5.0 * smoothstep(-4.0, 22.0, p.y - HGT + (n - 0.5) * 52.0) + 0.05);
#elif DENS == 10     // a dirty layer under a lid of warm air
  return SIG * smoothstep(HGT * 1.25, HGT * 0.8, p.y + (N(vec3(p.x + uWind.x, 0.0, p.z) * 0.004).r - 0.5) * 30.0);
#elif DENS == 12     // a box of fog mixed into the fog around it. SLIDER picks how
  float d0 = SIG * hy * mix(0.5, 1.0, patchy(p)); vec3 b = abs(p - vec3(10.0, 7.0, -36.0)) - vec3(15.0, 9.0, 20.0); float w = smoothstep(4.0, -4.0, max(b.x, max(b.y, b.z)));   // soft edge
  if (SLIDER < 0.5) return d0 + SIG * 4.0 * w;                    // add
  if (SLIDER < 1.5) return d0 * mix(1.0, 3.5, w);                 // multiply
  if (SLIDER < 2.5) return mix(d0, min(d0, SIG * 0.2), w);        // keep the smaller
  if (SLIDER < 3.5) return mix(d0, max(d0, SIG * 2.2), w);        // keep the larger
  if (SLIDER < 4.5) return mix(d0, SIG * 1.5, w);                 // replace
  return max(d0 - SIG * 6.0 * w, 0.0);                            // subtract: a clear pocket
#elif DENS == 13     // noise carried by a flow that bends round the hills
  float g = ground(p.xz); vec2 n = vec2(ground(p.xz + vec2(8.0, 0.0)) - g, ground(p.xz + vec2(0.0, 8.0)) - g) / 8.0, v = normalize(vec2(-1.0, -0.35)) ; float s = length(n);
  if (s > 0.01) { n /= s; v -= n * max(dot(v, n), 0.0) * min(s * 5.0, 1.0) * 1.0; v -= n * min(s, 0.6) * 0.8; }
  v *= 34.0 * SLIDER; float a = fract(uT * 0.09), b = fract(uT * 0.09 + 0.5);                                        // two copies, half a beat apart
  float x = N(vec3(p.xz - v * a, p.y * 2.0).xzy * vec3(0.012, 0.016, 0.012)).r, y = N((vec3(p.xz - v * b, p.y * 2.0).xzy + 40.0) * vec3(0.012, 0.016, 0.012)).r;
  float q = mix(x, y, abs(1.0 - 2.0 * a)); q = q * 0.75 + N(vec3(p.x, p.y * 2.0, p.z) * 0.045 + uT * 0.01).r * 0.25;     // fade out the one that jumps back
  return SIG * hy * smoothstep(0.36, 0.68, q) * 2.4;
#elif DENS == 11     // local fog volumes, poured into the grid
  float d = SIG * 0.25 * hy; for (int i = 0; i < 5; i++) { vec3 q = (p - uVol[i].xyz) / uVol[i].w; float r = dot(q, q); if (r < 1.0) d += SIG * 7.0 * (1.0 - r) * exp(-max(q.y, 0.0) * 3.0); }
  return d;
#endif
}
`;
/* One ray marcher. The defines at the top of each technique switch its parts on. */
const G_MARCH = `
void fog(vec3 ro, vec3 rd, float t, float z, bool sky, inout vec3 I, inout vec3 T){
  float mu = dot(rd, uKey.xyz);
  vec3 sun = uKeyE.rgb * phK(mu);
  float t0 = 0.0, t1 = min(t, RANGE);
#ifdef TOP                 // march only between here and the top of the layer
  float top = TOP;
  if (abs(rd.y) > 1e-4) { float h = (top - ro.y) / rd.y; if (ro.y < top) { if (rd.y > 0.0) t1 = min(t1, h); } else if (rd.y > 0.0 || h > t1) t1 = 0.0; else t0 = h; } else if (ro.y > top) t1 = 0.0;
#ifdef FLOOR
  if (rd.y > 1e-4 && ro.y < FLOOR) t0 = max(t0, (FLOOR - ro.y) / rd.y);
#endif
#endif
  int n = int(STEPS); float L = t1 - t0, Tr = 1.0, s = 0.0;
  if (L > 0.0) for (int i = 0; i < n; i++) {
#ifdef ADAPT               // long strides in thin air, short ones in thick fog
    vec3 p0 = ro + rd * (t0 + s); float ds = L / float(n) * mix(2.6, 0.55, sat(dens(p0) / SIG));
    if (s + ds > L) ds = L - s; if (ds < 0.01) break;
    float x = t0 + s + ds * JIT; s += ds;
#elif defined(EXPO)        // steps grow with distance, so detail stays near you
    const float K = 3.2; float a = (float(i) + JIT) / float(n), e = exp(K) - 1.0;
    float x = t0 + L * (exp(K * a) - 1.0) / e, ds = L * K * exp(K * a) / e / float(n);
#else                      // equal steps
    float ds = L / float(n), x = t0 + (float(i) + JIT) * ds;
#endif
    vec3 p = ro + rd * x; float d = dens(p); if (d < 1e-6) continue;
    vec3 S = uFogA.rgb;
#ifdef SHADOW
    S *= 0.58;               // what the sun does not reach is a little darker
#endif
#ifdef DARKBASE            // sky light has to work its way down through the fog
    S *= mix(0.12, 1.25, exp(-SLIDER * max(HGT * 1.6 - p.y, 0.0) * SIG));
#endif
    float v = 1.0;
#ifdef SHADOW
    v *= vis(p);
#endif
#ifdef SELF                // short second march toward the light
    float od = 0.0, l = HGT * 0.12; for (int j = 0; j < 5; j++) { od += dens(p + uKey.xyz * l) * l; l *= 1.75; }
    v *= exp(-od * SELF) * (1.0 - 0.55 * exp(-od * 2.0 - d * 40.0));
    S *= mix(0.55, 1.0, exp(-od));
#endif
#ifdef CLOUDS              // gaps between clouds let the sun into the fog
    v *= mix(1.0, cloudSh(p), SLIDER);
#endif
#ifdef LEAVES              // a moving pattern of holes in front of the sun
    vec2 lq = (uSH * vec4(p, 1.0)).xy * 300.0 / SLIDER; float ln = N(vec3(lq * 0.16 + sin(uT * 0.5) * 0.02, uT * 0.01)).b; v *= smoothstep(0.52, 0.66, ln) * 1.8;
#endif
#ifdef SKYOCC              // trees and arches hide part of the sky
    S *= mix(1.0, pow(skyVis(p), 3.0), SLIDER);
#endif
#ifdef BOUNCE              // light off the ground
    S += bounce(p) * SLIDER;
#endif
#ifdef BAKED               // stored light from every window and lamp
    S += baked(p) * SLIDER;
#endif
    S += sun * v;
#ifdef EMIS                // the fog itself glows
    S += X_EMC * SLIDER * EMIS;
#endif
#ifdef LAMPS
    S += lampsAt(p);
#endif
    float a1 = 1.0 - exp(-d * ds);
    I += Tr * S * a1 * ALBEDO; Tr *= 1.0 - a1;
    if (Tr < 0.004) break;
  }
#ifdef TAIL                // past the marched part, finish with the exact formula
  if (t > t1) { float od = SIG * hInt(ro.y + rd.y * t1, rd.y, t - t1, HGT), a1 = 1.0 - exp(-od); I += Tr * (uFogA.rgb + sun * 0.8) * a1; Tr *= 1.0 - a1; }
#endif
  T = vec3(Tr);
}
`;
const G_MAIN = `
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;
void main(){
  gPx = gl_FragCoord.xy; vec2 uv = gPx * uTg.zw;
  float d = depAt(uv).r; vec3 ru = rayU(uv); float l = length(ru), z = linZ(d); vec3 rd = ru / l;
  bool sk = d >= 1.0; vec3 I = vec3(0.0), T = vec3(1.0);
#ifdef TURN                // only one pixel in four works this frame; the smoothing pass fills in the rest
  { ivec2 q = ivec2(gPx) & 1; int k = int(mod(uPCam.w, 4.0)), m = q.x + q.y * 2; if (m != (k == 0 ? 0 : k == 1 ? 3 : k == 2 ? 1 : 2)) { o0 = vec4(0.0, 0.0, 0.0, 1.0); o1 = vec4(1.0); return; } }
#endif
  fog(uCam.xyz, rd, sk ? SKYT : z * l, z, sk, I, T);
  if (!(I.x + I.y + I.z < 1e5)) I = vec3(0.0);
  o0 = vec4(I, 1.0); o1 = vec4(clamp(T, 0.0, 1.0), 1.0);
}`;
const VFULL = `#version 300 es
void main(){ vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
