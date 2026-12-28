/* ==================== extra passes ==================== */
/* Froxels: x and y follow the screen, z grows with distance. */
const FXD = 64;
const G_FX = `
uniform float uFxN;   // where the first slice starts: small packs detail near you
#define FXN uFxN
const float FXF = 700.0, FXD = ${FXD}.0;
float fxZ(float k){ return FXN * pow(FXF / FXN, k / FXD); }           // far side of slice k - 1
float fxK(float z){ return log(max(z, FXN) / FXN) / log(FXF / FXN) * FXD; }
`;
const FX_LIGHT = `
#ifndef DMUL
#define DMUL SLIDER
#endif
uniform float uSl, uKeep; uniform sampler3D uHis; uniform vec4 uPuff[16]; uniform vec4 uSpark[24];
out vec4 o;
vec4 cell(vec3 ru, float z){                   // one cell: how much fog, and how much light it sends to the eye
  vec3 p = uCam.xyz + ru * z; float d = dens(p) * DMUL, mu = dot(normalize(ru), uKey.xyz);
#ifdef PUFFS
  for (int i = 0; i < 16; i++) { vec3 q = (p - uPuff[i].xyz) / uPuff[i].w; d += SIG * 9.0 * SLIDER * sat(1.0 - dot(q, q)); }
#endif
#ifdef FULL                                    // every Unreal setting
  float far = length(ru) * z; d *= smoothstep(X_VST, X_VST + max(X_VNF, 0.01), far);
  vec3 S = mix(uFogA.rgb, X_OVC / uFw.w, X_OVR) + mix(uKeyE.rgb, X_OVD * 2.0 / uFw.w, X_OVR) * min(hg(mu, X_VG), 1.2) * 1.1 * vis(p) * X_VSU + lampsAt(p) * X_VLA + baked(p) * X_VSL;
  return vec4(S * X_VAL * d + X_VEM * X_VES * 0.02 / uFw.w * exp(-max(p.y, 0.0) / HGT), d * X_VEX);
#else
  vec3 S = uFogA.rgb + uKeyE.rgb * phK(mu) * vis(p);
#ifdef LAMPS
  S += lampsAt(p);
#endif
#ifdef TORCH
  vec3 tv = p - vec3(9.0, 3.2, 22.0); float ta = sin(uT * 1.9) * 1.15, tl = length(tv); S += vec3(1.0, 0.95, 0.85) * smoothstep(0.955, 0.985, dot(tv / tl, normalize(vec3(sin(ta), 0.05, -cos(ta))))) * 1.7 / (1.0 + tl * 0.08) * smoothstep(0.0, 3.0, tl);
#endif
#ifdef SPARKS
  float s = 0.0; for (int i = 0; i < 24; i++) { vec3 q = uSpark[i].xyz - p; s += uSpark[i].w / (dot(q, q) + 0.4); } S += vec3(1.0, 0.42, 0.12) * s;
#endif
  return vec4(S * d, d);
#endif
}
void main(){
  vec2 uv = gl_FragCoord.xy * uTg.zw;
#ifdef FTA
  float fr = mod(uPCam.w, 16.0); vec3 j = fract(vec3(0.5) + fr * vec3(0.7549, 0.5698, 0.6180) + blue(gl_FragCoord.xy + uSl * 7.0));
  uv += (j.xy - 0.5) * uTg.zw;
  float z = fxZ(uSl + j.z);
#else
  float z = fxZ(uSl + 0.5);
#endif
  o = cell(rayU(uv), z);
#ifdef FTA
  vec2 cu = gl_FragCoord.xy * uTg.zw; float cz = fxZ(uSl + 0.5); vec3 c = uCam.xyz + rayU(cu) * cz;
  vec4 q = uPVP * vec4(c, 1.0); vec3 h = vec3(q.xy / q.w * 0.5 + 0.5, fxK(q.w) / FXD);     // where was this cell last frame?
  if (q.w > 0.0 && all(greaterThan(h, vec3(0.0))) && all(lessThan(h, vec3(1.0)))) o = mix(o, textureLod(uHis, h, 0.0), uKeep);
#ifdef MISS                                    // this cell was off screen last frame: take extra samples now
  else for (int i = 1; i < int(SLIDER); i++) { vec3 k = fract(j + float(i) * vec3(0.7549, 0.5698, 0.3247)); o += (cell(rayU((gl_FragCoord.xy + k.xy - 0.5) * uTg.zw), fxZ(uSl + k.z)) - o) / float(i + 1); }
#endif
#endif
}`;
const FX_SUM = `
uniform float uSl; uniform sampler3D uHis; uniform sampler3D uPre; out vec4 o;
void main(){                                   // walk the slices front to back
  ivec2 q = ivec2(gl_FragCoord.xy); int k = int(uSl);
  vec4 a = k == 0 ? vec4(0.0, 0.0, 0.0, 1.0) : texelFetch(uPre, ivec3(q, k - 1), 0), s = texelFetch(uHis, ivec3(q, k), 0);
  float l = length(rayU(gl_FragCoord.xy * uTg.zw)), ds = (fxZ(uSl + 1.0) - (k == 0 ? 0.0 : fxZ(uSl))) * l, t = exp(-s.a * ds);
  o = vec4(a.rgb + a.a * s.rgb / max(s.a, 1e-6) * (1.0 - t), a.a * t);
}`;
const FX_USE = `
// slices live in two textures, even and odd, so each can be read while the other is written
vec4 fxS(vec2 uv, float k){ float c = (k + 0.5) / FXD; return mod(k, 2.0) < 0.5 ? textureLod(uFxA, vec3(uv, c), 0.0) : textureLod(uFxB, vec3(uv, c), 0.0); }
void fog(vec3 ro, vec3 rd, float t, float z, bool sky, inout vec3 I, inout vec3 T){
  
#ifndef DMUL
#define DMUL SLIDER
#endif
#if defined(FULL) || defined(FARMARCH)
  float VD = min(SLIDER, FXF);                 // the grid stops here and plain height fog takes over
#else
  const float VD = FXF;
#endif
  vec2 uv = gPx * uTg.zw; float k = fxK(min(z, VD)) - 1.0, f = floor(k);
  vec4 a = f < 0.0 ? vec4(0.0, 0.0, 0.0, 1.0) : fxS(uv, f), b = fxS(uv, min(f + 1.0, FXD - 1.0)), s = mix(a, b, k - f);
  I = s.rgb; T = vec3(s.a);
#ifdef FARMARCH                                // past the grid, march with long steps
  { float a = VD * length(rayU(uv)), e = min(t, 1100.0), j = jit(); if (e > a) { vec3 sun = uKeyE.rgb * phK(dot(rd, uKey.xyz)); float Tr = 1.0;
    for (int i = 0; i < 18; i++) { float x0 = a * pow(e / a, float(i) / 18.0), x1 = a * pow(e / a, float(i + 1) / 18.0); vec3 p = ro + rd * mix(x0, x1, j); float q = 1.0 - exp(-dens(p) * (x1 - x0)); I += T * Tr * (uFogA.rgb * 0.72 + sun * vis(p)) * q; Tr *= 1.0 - q; }
    T *= Tr; } }
#define NOTAIL
#endif
#ifndef NOTAIL
  float te = VD * t / max(z, 0.01); if (sky) te = VD;
  if (t > te) { float q = exp(-SIG * DMUL * hInt(ro.y + rd.y * te, rd.y, t - te, HGT)); I += T * lit(rd) * (1.0 - q); T *= q; }
#endif
}`;
/* World grid: 60 x 24 x 60 cells of 6 x 2 x 6 metres. */
const VX = [60, 24, 60, 6, 2];
const VX_LIGHT = `
uniform float uSl; uniform vec4 uOrg; out vec4 o;
void main(){ vec3 p = uOrg.xyz + vec3(gl_FragCoord.x, uSl + 0.5, gl_FragCoord.y) * vec3(6.0, 2.0, 6.0); o = vec4(vec3(vis(p)), dens(p)); }`;
const VX_USE = `
uniform vec4 uOrg;
void fog(vec3 ro, vec3 rd, float t, float z, bool sky, inout vec3 I, inout vec3 T){
  vec3 sun = uKeyE.rgb * phK(dot(rd, uKey.xyz)); float Tr = 1.0, e = min(t, 260.0), j = jit(), P = 0.0;
  for (int i = 0; i < 44; i++) {
    float a = (float(i) + j) / 44.0, x = e * a * a, ds = e * 2.0 * a / 44.0;
    vec3 q = (ro + rd * x - uOrg.xyz) / vec3(6.0, 2.0, 6.0), s = vec3(q.x, q.z, q.y) / vec3(60.0, 60.0, 24.0);
    if (any(lessThan(s, vec3(0.0))) || any(greaterThan(s, vec3(1.0)))) continue;
    
#ifdef SEEP
    vec4 c = textureLod(uFxA, s, 0.0);
#else
    vec4 c = SLIDER > 0.5 ? textureLod(uFxA, s, 0.0) : texelFetch(uFxA, ivec3(s * vec3(60.0, 60.0, 24.0)), 0);   // smooth or blocky
#endif
    float q1 = 1.0 - exp(-c.a * ds); 
#ifdef SEEP
    I += Tr * (uFogA.rgb * 0.5 + sun * c.r + uKeyE.rgb * textureLod(uFxB, s, 0.0).r * SLIDER * 0.065) * q1; Tr *= 1.0 - q1;
#else
    I += Tr * (uFogA.rgb + sun * c.r) * q1; Tr *= 1.0 - q1;
#endif
  }
  if (t > e) { float q1 = 1.0 - exp(-SIG * hInt(ro.y + rd.y * e, rd.y, t - e, HGT)); I += Tr * (uFogA.rgb + sun * 0.8) * q1; Tr *= 1.0 - q1; }
  T = vec3(Tr);
}`;
/* Light spreading from cell to cell through the world grid. */
const SEEP_FS = `
uniform float uSl; uniform vec4 uShift; uniform sampler3D uHis; uniform sampler3D uPre; out vec4 o;
float at(ivec3 c){ return any(lessThan(c, ivec3(0))) || any(greaterThanEqual(c, ivec3(60, 60, 24))) ? 0.0 : texelFetch(uPre, c, 0).r; }
void main(){ ivec3 c = ivec3(ivec2(gl_FragCoord.xy), int(uSl)), h = c + ivec3(uShift.xyz); vec4 l = texelFetch(uHis, c, 0);
  float a = (at(h + ivec3(1, 0, 0)) + at(h - ivec3(1, 0, 0)) + at(h + ivec3(0, 1, 0)) + at(h - ivec3(0, 1, 0)) + at(h + ivec3(0, 0, 1)) + (c.z == 0 ? at(h) * 0.6 : at(h - ivec3(0, 0, 1)))) / 6.0;
  o = vec4(a * 0.93 + l.r * (1.0 - exp(-l.a * 6.0)) * 0.6, 0.0, 0.0, 1.0); }`;   // a little is lost, lit fog adds more
/* Extruded light: a mesh that fills the sunlit space, pushed into shape by the shadow map. */
const EXT_VS = `uniform highp sampler2D uShR; uniform vec4 uLx, uLy, uLz, uLc; out vec3 vW;
void main(){ int n = int(uLc.w), c = gl_VertexID / 6, k = gl_VertexID % 6; vec2 o = k == 0 ? vec2(0, 0) : k == 1 || k == 3 ? vec2(1, 0) : k == 2 || k == 5 ? vec2(0, 1) : vec2(1, 1); vec2 g = (vec2(c % n, c / n) + o) / float(n); float z = -1.0;
  if (c < n * n) { vec2 uv = uLc.xy + (g - 0.5) * uLc.z; if (g.x > 0.001 && g.x < 0.999 && g.y > 0.001 && g.y < 0.999) z = textureLod(uShR, uv, 0.0).r * 2.0 - 1.0; g = uv; }     // surface; its rim is pulled up to the lid
  else { g = uLc.xy + ((o.yx) - 0.5) * uLc.z; }                                                                       // lid
  vec2 q = g * 2.0 - 1.0; vW = uLx.xyz * (q.x * 300.0 + uLx.w) + uLy.xyz * (q.y * 300.0 + uLy.w) + uLz.xyz * (uLz.w - z * 700.0); gl_Position = uVP * vec4(vW, 1.0); }`;
const EXT_FS = `in vec3 vW; out vec4 o; void main(){ vec2 uv = gl_FragCoord.xy * uRes.zw; float sd = linZ(textureLod(uDep, uv, 0.0).r) * length(rayU(uv)); if (textureLod(uDep, uv, 0.0).r >= 1.0) sd = SKYT;
  vec3 v = vW - uCam.xyz; float d = min(length(v), sd), f = 1.0 - exp(-SIG * hInt(uCam.y, normalize(v).y, d, HGT)); o = vec4(gl_FrontFacing ? f : -f, 0.0, 0.0, 1.0); }`;          // leaving the light adds, entering it subtracts
/* Fog shadow map: march once from the sun, keep three numbers. */
const BEER_FS = `uniform vec4 uBc; out vec4 o; void main(){ vec2 q = gl_FragCoord.xy * uTg.zw * 2.0 - 1.0; vec3 X = uBx.xyz * 60.0, Y = uBy.xyz * 60.0, p = uBc.xyz + X * q.x * 60.0 + Y * q.y * 60.0 + uBz.xyz * 60.0; float od = 0.0, a = -1.0, b = 0.0;
  for (int i = 0; i < 64; i++) { float s = (float(i) + 0.5) * 120.0 / 64.0, d = svtRead((p - uBz.xyz * s - SVT_A) / SVT_B) * 0.55; if (d > 0.004) { if (a < 0.0) a = s; b = s; } od += d * 120.0 / 64.0; }
  o = a < 0.0 ? vec4(200.0, 0.0, 0.0, 1.0) : vec4(a, od / max(b - a, 2.0), od, 1.0); }`;
/* Particles in any order: add up weighted colour, and multiply what gets through. */
const OIT_FS = `uniform sampler2D uI; uniform sampler2D uTr; layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; void main(){ ivec2 p = ivec2(gl_FragCoord.xy); vec4 a = texelFetch(uI, p, 0); float w = texelFetch(uTr, p, 0).r, c = 1.0 - a.a; o0 = vec4(a.rgb / max(w, 1e-5) * c, c); o1 = vec4(0.0, 0.0, 0.0, c); }`;
/* Smoothing over time, blur, and enlarging. */
const TA_FS = `
uniform sampler2D uI; uniform sampler2D uTr; uniform sampler2D uHI; uniform sampler2D uHT; uniform vec4 uK;  // keep, has history, clamp
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;
void main(){
  ivec2 px = ivec2(gl_FragCoord.xy); vec2 uv = gl_FragCoord.xy * uTg.zw; if (uK.w > 0.5) {                                   // checkerboard: which pixel of this 2 x 2 block did the work?
    int k = int(mod(uPCam.w, 4.0)), m = k == 0 ? 0 : k == 1 ? 3 : k == 2 ? 1 : 2; ivec2 b = (px & ~1) + ivec2(m & 1, m >> 1); vec4 I = texelFetch(uI, b, 0), T = texelFetch(uTr, b, 0); o0 = I; o1 = T;
    float z = min(linZ(depAt(uv).r), 160.0); vec4 q = uPVP * vec4(uCam.xyz + rayU(uv) * z, 1.0); vec2 h = q.xy / q.w * 0.5 + 0.5;
    if (uK.y > 0.5 && q.w > 0.0 && all(greaterThan(h, vec2(0.0))) && all(lessThan(h, vec2(1.0)))) { float r = b == px ? 0.72 : 0.985; r *= 1.0 - 0.3 * uRt.w; o0 = mix(I, textureLod(uHI, h, 0.0), r); o1 = mix(T, textureLod(uHT, h, 0.0), r); } return; }
  vec4 I = texelFetch(uI, px, 0), T = texelFetch(uTr, px, 0);
  float d = depAt(uv).r; vec3 ru = rayU(uv); float z = min(linZ(d), 160.0);
  vec4 q = uPVP * vec4(uCam.xyz + ru * z, 1.0); vec2 h = q.xy / q.w * 0.5 + 0.5; o0 = I; o1 = T;
  if (uK.y > 0.5 && q.w > 0.0 && all(greaterThan(h, vec2(0.0))) && all(lessThan(h, vec2(1.0)))) {
    vec4 hI = textureLod(uHI, h, 0.0), hT = textureLod(uHT, h, 0.0);
    if (uK.z > 0.5) { vec4 a = I, b = I, c = T, e = T; for (int i = 0; i < 9; i++) { ivec2 s = clamp(px + ivec2(i % 3 - 1, i / 3 - 1), ivec2(0), ivec2(uTg.xy) - 1); vec4 x = texelFetch(uI, s, 0), y = texelFetch(uTr, s, 0); a = min(a, x); b = max(b, x); c = min(c, y); e = max(e, y); }
      vec4 m = (b - a) * 0.6 + 0.004, n = (e - c) * 0.6 + 0.004; hI = clamp(hI, a - m, b + m); hT = clamp(hT, c - n, e + n); }
    float k = uK.x * (1.0 - 0.35 * uRt.w); o0 = mix(I, hI, k); o1 = mix(T, hT, k);
  }
}`;
const BLUR_FS = `
uniform sampler2D uI; uniform sampler2D uTr; uniform vec2 uDir;
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;
void main(){ vec2 uv = gl_FragCoord.xy * uTg.zw; float z = linZ(depAt(uv).r), w = 0.0; o0 = o1 = vec4(0.0);
  for (int i = -4; i <= 4; i++) { vec2 u = uv + uDir * float(i) * uTg.zw; float q = linZ(depAt(u).r), a = exp(-float(i * i) / 9.0) * exp(-abs(q - z) / z * 24.0); o0 += textureLod(uI, u, 0.0) * a; o1 += textureLod(uTr, u, 0.0) * a; w += a; } o0 /= w; o1 /= w; }`;
const UP_FS = `
uniform sampler2D uI; uniform sampler2D uTr; uniform vec4 uK;  // small size, plain stretch
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;
void main(){ vec2 uv = gl_FragCoord.xy * uTg.zw; if (uK.z > 0.5) { o0 = textureLod(uI, uv, 0.0); o1 = textureLod(uTr, uv, 0.0); return; }
  float z = linZ(depAt(uv).r), w = 0.0; vec2 q = uv * uK.xy - 0.5, f = floor(q), r = q - f; o0 = o1 = vec4(0.0);
  for (int i = 0; i < 4; i++) { ivec2 o = ivec2(i & 1, i >> 1); vec2 c = (clamp(f + vec2(o), vec2(0.0), uK.xy - 1.0) + 0.5) / uK.xy; float zz = linZ(depAt(c).r);
    float a = ((o.x == 1 ? r.x : 1.0 - r.x) * (o.y == 1 ? r.y : 1.0 - r.y) + 0.02) / (0.004 + abs(zz - z) / z); o0 += textureLod(uI, c, 0.0) * a; o1 += textureLod(uTr, c, 0.0) * a; w += a; } o0 /= w; o1 /= w; }`;
/* Mesh thickness, sky mask, radial blur, epipolar lines. */
const THICK_VS = `layout(location=0) in vec3 aP; uniform vec4 uAt[3]; out vec3 vP;
void main(){ vec4 a = uAt[gl_InstanceID]; float c = cos(uT * 0.3 + a.y), s = sin(uT * 0.3 + a.y); vec3 p = aP; p.xy = mat2(c, -s, s, c) * p.xy; p.xz = mat2(c, s, -s, c) * p.xz; vP = p * a.w + a.xyz; gl_Position = uVP * vec4(vP, 1.0); }`;
const THICK_FS = `in vec3 vP; uniform sampler2D uDep; out vec4 o;
void main(){ vec2 uv = gl_FragCoord.xy * uRes.zw; float sd = linZ(textureLod(uDep, uv, 0.0).r) * length(rayU(uv)), d = min(distance(vP, uCam.xyz), sd); o = vec4(gl_FrontFacing ? -d : d, 0.0, 0.0, 1.0); }`;
const MASK_FS = `out vec4 o; void main(){ vec2 uv = gl_FragCoord.xy * uTg.zw; float d = depAt(uv).r; vec3 rd = normalize(rayU(uv)); float mu = max(dot(rd, uKey.xyz), 0.0);
  o = vec4(d >= 1.0 ? uKeyE.rgb * (0.05 * pow(mu, 6.0) + 0.35 * pow(mu, 60.0)) : vec3(0.0), 1.0); }`;
const RAD_FS = `uniform sampler2D uI; uniform vec4 uK; out vec4 o; void main(){ vec2 uv = gl_FragCoord.xy * uTg.zw, d = (uSunS.xy * 0.5 + 0.5 - uv) * uK.x / 16.0; vec3 c = vec3(0.0);
  for (int i = 0; i < 16; i++) c += textureLod(uI, uv + d * (float(i) + (uK.y > 0.5 ? ign(gl_FragCoord.xy) : 0.0)), 0.0).rgb * (1.0 - float(i) * uK.z); o = vec4(c / 16.0 * uSunS.z * uK.w, 1.0); }`;
const EPI_FS = `out vec4 o; void main(){                                     // one place on one line
  float ang = (gl_FragCoord.y / SLIDER - 0.5) * 2.0 * PI, s = gl_FragCoord.x / 256.0; vec2 as = vec2(uSunS.w, 1.0);
  float r = s * s * (length(as) + length(uSunS.xy * as)); vec2 n = uSunS.xy + vec2(cos(ang), sin(ang)) * r / as;
  o = vec4(0.0); if (max(abs(n.x), abs(n.y)) > 1.1) return;
  vec2 uv = clamp(n * 0.5 + 0.5, 0.0, 1.0); float d = depAt(uv).r; vec3 ru = rayU(n * 0.5 + 0.5); float l = length(ru), t = min(d >= 1.0 ? SKYT : linZ(d) * l, 420.0); vec3 rd = ru / l, sun = uKeyE.rgb * phK(dot(rd, uKey.xyz));
  float ds = t / 64.0, Tr = 1.0; for (int i = 0; i < 64; i++) { vec3 p = uCam.xyz + rd * (float(i) + 0.5) * ds; float q = 1.0 - exp(-SIG * exp(-max(p.y, 0.0) / HGT) * ds); o.rgb += Tr * (uFogA.rgb + sun * vis(p)) * q; Tr *= 1.0 - q; }
  o.a = t; }`;
/* Cards. */
const CARD_VS = `layout(location=0) in vec4 aA; layout(location=1) in vec4 aB; uniform int uMode; out vec2 vQ; out vec3 vW; out float vA, vV, vS; flat out int vKind;
void main(){
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)); vQ = c; vec2 q = c * 2.0 - 1.0; vA = aB.z; vS = aB.y; vec3 R = normalize(uRt.xyz), U = normalize(uUp.xyz), p = aA.xyz;
  if (uMode == 0) p += vec3(q.x * aA.w, (q.y + 0.9) * aB.x, 0.0);                                   // fixed in place
  else if (uMode == 1) { vec3 r = normalize(vec3(R.x, 0.0, R.z)); p += r * q.x * aA.w + vec3(0.0, (q.y + 0.9) * aB.x, 0.0); }
  else if (uMode == 3) p += vec3(q.x, 0.0, q.y) * aA.w;                                             // level sheet
  else if (uMode == 5) { vec3 ax = -uKey.xyz, s = normalize(cross(ax, p - uCam.xyz)); p += ax * c.y * aB.x + s * q.x * aA.w; }
  else { float a = aB.w, k = cos(a), s = sin(a); vec2 r = uMode == 4 || uMode == 6 ? q : mat2(k, -s, s, k) * q; p += (R * r.x + U * r.y) * (uMode == 8 ? max(aA.w, distance(p, uCam.xyz) * length(uUp.xyz) * uRes.w * 1.4) : aA.w); }
  vW = p; vV = uMode == 8 ? vis(aA.xyz) : uMode == 2 || uMode == 4 ? 0.25 + 0.75 * vis(aA.xyz + uKey.xyz * aA.w * 0.7) : 1.0; gl_Position = uVP * vec4(p, 1.0);
}`;
const CARD_FS = `in vec2 vQ; in vec3 vW; in float vA, vV, vS; uniform int uMode; uniform sampler2D uPuffT; uniform vec4 uOit;
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;
void main(){
  gPx = gl_FragCoord.xy; vec2 uv = gPx * uRes.zw; float sd = linZ(depAt(uv).r), z = dot(vW - uCam.xyz, uFw.xyz), d = distance(vW, uCam.xyz);
  float gap = sd - z; vec3 v = (vW - uCam.xyz) / d, c = lit(v); float a = 0.0, k = SLIDER; vec2 q = vQ * 2.0 - 1.0;
  if (gap < 0.0 && uMode != 6) discard;
  if (uMode == 8) { float r = length(q); o0 = vec4(uKeyE.rgb * (phK(dot(v, uKey.xyz)) + 0.12) * vV * vA * sat(1.4 - r * 1.4) * sat((d - 0.3) * 2.0) * 7.0, 0.0); o1 = vec4(0.0); return; }
  if (uMode <= 1) {
    float n = N(vec3(vQ.x * 0.55 + vS * 7.0 + (uMode == 1 ? uWind.x * 0.004 : 0.0), vQ.y * 0.22, vS * 3.0 + uT * 0.004 * float(uMode))).r;
    a = smoothstep(0.30, 0.72, n) * smoothstep(1.0, 0.55, abs(q.x)) * smoothstep(1.0, 0.1, vQ.y) * smoothstep(0.0, 0.08, vQ.y + float(1 - uMode)) * k;
    if (uMode == 1) a *= sat(gap / 7.0) * sat((d - 3.0) / 16.0);
  } else if (uMode == 2) { a = textureLod(uPuffT, vec2(vQ.x * 0.5, vQ.y), 0.0).a * vA * k * sat(gap / 5.0) * sat((d - 3.0) / 14.0); c = uFogA.rgb + uKeyE.rgb * phK(dot(v, uKey.xyz)) * vV; }
  else if (uMode == 3) { float n = patchy(vec3(vW.x, vS * 9.0, vW.z) * 1.5); a = sat(n * (1.0 - vS) * 1.4 - vS * 0.9) * 0.20 * sat(gap / 3.0) * sat(d / 10.0) * exp(-d * 0.0016); }
  else if (uMode == 4) {
    vec2 u = clamp(vQ, 0.01, 0.99); vec4 A = textureLod(uPuffT, vec2(u.x * 0.5, u.y), 0.0), B = textureLod(uPuffT, vec2(u.x * 0.5 + 0.5, u.y), 0.0);  // A: lit from right, top, behind, alpha. B: from left, below, front
    vec3 L = vec3(dot(uKey.xyz, normalize(uRt.xyz)), dot(uKey.xyz, normalize(uUp.xyz)), dot(uKey.xyz, uFw.xyz)), P = max(L, 0.0), M = max(-L, 0.0);
    float s = dot(A.rgb, P * P) + dot(B.rgb, M * M); a = A.a * vA * k * sat(gap / 5.0) * sat((d - 3.0) / 14.0);
    c = uKeyE.rgb * s * 0.34 * vV + uFogA.rgb * (0.55 + 0.5 * A.g);
  } else if (uMode == 5) { float n = 0.55 + 0.9 * N(vec3(vS * 5.0, vQ.y * 0.2, uT * 0.012)).r; a = exp(-q.x * q.x * 5.0) * smoothstep(0.0, 0.25, vQ.y) * smoothstep(1.0, 0.5, vQ.y) * n * sat(gap / 6.0) * sat((d - 4.0) / 14.0); c = uKeyE.rgb * k * 0.16 * a; o0 = vec4(c, 0.0); o1 = vec4(0.0); return; }
  else { float r = length(q); vec3 l = vW - (normalize(uRt.xyz) * q.x + normalize(uUp.xyz) * q.y) * 0.0; c = LAMPC * vA * (exp(-r * r * 8.0) * 0.30 + exp(-r * 20.0) * 1.8) * sat(1.0 - r) * sat((gap + 1.0) * 0.8) * uTw.z * 0.7; o0 = vec4(c, 0.0); o1 = vec4(0.0); return; }
  if (uOit.x > 0.5) c *= vS > 0.5 ? vec3(1.25, 0.62, 0.36) : vec3(0.42, 0.72, 1.2);
  if (uOit.y > 0.5) { float w = a * clamp(3e3 / (1e-3 + pow(d * 0.2, 4.0)), 0.01, 3e2); o0 = vec4(c * w, a); o1 = vec4(w, 0.0, 0.0, a); return; }   // near puffs count for more
  o0 = vec4(c * a, a); o1 = vec4(0.0, 0.0, 0.0, a);
}`;
/* Fluid: xy speed, z fog. A small stable-fluids solver. */
const FL = 160;
const FL_ADV = `uniform sampler2D uA; uniform vec4 uF; out vec4 o; void main(){        // carry everything along the flow, then push
  vec2 px = 1.0 / vec2(${FL}.0), uv = gl_FragCoord.xy * px; vec4 c = textureLod(uA, uv, 0.0); vec4 s = textureLod(uA, uv - c.xy * uF.x / 320.0, 0.0); vec2 w = (uv - 0.5) * 320.0 + vec2(10.0, -60.0);
  s.xy *= exp(-uF.x * 0.25); s.z += (1.0 - s.z) * (1.0 - exp(-uF.x * 0.16));                    // the hole slowly fills again
  vec2 b = w - uBoat.xz, hd = vec2(sin(uBoat.w), -cos(uBoat.w)); float g = exp(-dot(b, b) / 26.0); s.xy += (hd * 2.0 + normalize(b + 0.01) * 9.0) * g * uF.y * uF.x * 5.0; s.z *= 1.0 - g * sat(uF.y) * uF.x * 7.0;
  vec2 t = w - uTap.xz; float a = uTap.w; if (a < 0.35) { float r = length(t); s.xy += t / max(r, 1.0) * exp(-r * r / 500.0) * 420.0 * uF.x; s.z *= 1.0 - exp(-r * r / 150.0) * uF.x * 9.0; }
  s.xy += uF.zw * uF.x * 0.25; float land = smoothstep(5.0, 9.0, ground(w)); s.xy *= 1.0 - land; vec2 e = abs(uv - 0.5); s.xy *= smoothstep(0.5, 0.47, max(e.x, e.y));
  o = vec4(clamp(s.xy, -60.0, 60.0), clamp(s.z, 0.0, 1.6), 0.0); }`;
const FL_DIV = `uniform sampler2D uA; out vec4 o; void main(){ ivec2 p = ivec2(gl_FragCoord.xy), m = ivec2(${FL - 1}); o = vec4(0.5 * (texelFetch(uA, min(p + ivec2(1, 0), m), 0).x - texelFetch(uA, max(p - ivec2(1, 0), ivec2(0)), 0).x + texelFetch(uA, min(p + ivec2(0, 1), m), 0).y - texelFetch(uA, max(p - ivec2(0, 1), ivec2(0)), 0).y), 0.0, 0.0, 1.0); }`;
const FL_JAC = `uniform sampler2D uA; uniform sampler2D uB; out vec4 o; void main(){ ivec2 p = ivec2(gl_FragCoord.xy), m = ivec2(${FL - 1}); o = vec4((texelFetch(uA, min(p + ivec2(1, 0), m), 0).x + texelFetch(uA, max(p - ivec2(1, 0), ivec2(0)), 0).x + texelFetch(uA, min(p + ivec2(0, 1), m), 0).x + texelFetch(uA, max(p - ivec2(0, 1), ivec2(0)), 0).x - texelFetch(uB, p, 0).x) * 0.25, 0.0, 0.0, 1.0); }`;
const FL_PRJ = `uniform sampler2D uA; uniform sampler2D uB; out vec4 o; void main(){ ivec2 p = ivec2(gl_FragCoord.xy), m = ivec2(${FL - 1}); o = texelFetch(uB, p, 0); o.xy -= 0.5 * vec2(texelFetch(uA, min(p + ivec2(1, 0), m), 0).x - texelFetch(uA, max(p - ivec2(1, 0), ivec2(0)), 0).x, texelFetch(uA, min(p + ivec2(0, 1), m), 0).x - texelFetch(uA, max(p - ivec2(0, 1), ivec2(0)), 0).x); }`;
/* Put the fog over the scene. */
const COMP_FS = `uniform sampler2D uI; uniform sampler2D uTr; uniform vec4 uK; uniform vec4 uFs; out vec4 o;   // blur, ground shade, what to show, fog on
vec3 tone(vec3 x){ x *= uFw.w * 0.82; return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 soft(vec2 uv, float l){ vec2 e = exp2(l) * uRes.zw * 0.5; float a = ign(gl_FragCoord.xy) * 6.283; vec2 r = vec2(cos(a), sin(a)) * e; return (textureLod(uScn, uv + r, l).rgb + textureLod(uScn, uv - r, l).rgb + textureLod(uScn, uv + r.yx * vec2(-1, 1), l).rgb + textureLod(uScn, uv - r.yx * vec2(-1, 1), l).rgb) * 0.25; }
void main(){
  vec2 uv = gl_FragCoord.xy * uRes.zw; vec3 c = texelFetch(uScn, ivec2(gl_FragCoord.xy), 0).rgb, I = vec3(0.0), T = vec3(1.0);
  if (uK.w > 0.5) { I = textureLod(uI, uv, 0.0).rgb; T = textureLod(uTr, uv, 0.0).rgb; }
  if (uK.x > 0.0) {                              // more fog, more of the blurred scene. uFs: amount, power, spread, blur control
    float f = sat(pow(max(1.0 - T.g, 0.0), uFs.y) * uFs.x * uK.x); vec3 near = soft(uv, 1.0 + 5.0 * f * uFs.z), wide = soft(uv, 6.0);
    c = mix(c, mix(near, wide, uFs.w), sat(f * 1.6));
  }
  if (uK.y > 0.0) { float d = texelFetch(uDep, ivec2(gl_FragCoord.xy), 0).r; if (d < 1.0) { vec3 p = uCam.xyz + rayU(uv) * linZ(d); c *= mix(0.18, 1.0, exp(-uK.y * SIG * HGT * exp(-max(p.y, 0.0) / HGT) / max(uKey.y, 0.1))); } }
  if (uK.y < 0.0) { float d = texelFetch(uDep, ivec2(gl_FragCoord.xy), 0).r; if (d < 1.0) c *= mix(1.0, 0.35 + 0.65 * cloudSh(uCam.xyz + rayU(uv) * linZ(d)), -uK.y); }
  if (uBs > 0.0) { float d = texelFetch(uDep, ivec2(gl_FragCoord.xy), 0).r; if (d < 1.0) c *= mix(0.32, 1.0, exp(-uBs * beerOD(uCam.xyz + rayU(uv) * linZ(d)))); }
  vec3 bl = (textureLod(uScn, uv, 4.0).rgb + textureLod(uScn, uv, 5.5).rgb) * 0.022;                                // a little glare
  vec3 r = (c + bl) * T + I;
  if (uK.z > 0.5) r = uK.z > 1.5 ? vec3(0.0) : I;
  r = tone(r); r = pow(r, vec3(1.0 / 2.2));
  if (uK.z > 1.5) { float f = 1.0 - lum(T); r = mix(vec3(0.05, 0.07, 0.10), mix(vec3(0.16, 0.42, 0.58), vec3(1.0, 0.97, 0.9), smoothstep(0.4, 1.0, f)), smoothstep(0.0, 0.5, f)); }
  o = vec4(r + (h12(gl_FragCoord.xy + fract(uT) * 61.0) - 0.5) / 255.0 * 1.6, dot(r, vec3(0.3, 0.59, 0.11)));
}`;
const AA_FS = `uniform sampler2D uI; uniform vec4 uK; out vec4 o; void main(){ vec2 px = uK.zw, uv = gl_FragCoord.xy * px * uK.x; vec2 e = uRes.zw;
  vec4 m = textureLod(uI, uv, 0.0); float nw = textureLod(uI, uv + e * vec2(-1, -1), 0.0).a, ne = textureLod(uI, uv + e * vec2(1, -1), 0.0).a, sw = textureLod(uI, uv + e * vec2(-1, 1), 0.0).a, se = textureLod(uI, uv + e, 0.0).a;
  float a = min(m.a, min(min(nw, ne), min(sw, se))), b = max(m.a, max(max(nw, ne), max(sw, se))); if (b - a < max(0.04, b * 0.10)) { o = vec4(m.rgb, 1.0); return; }
  vec2 d = vec2(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se)); float r = max((nw + ne + sw + se) * 0.03, 0.008), q = 1.0 / (min(abs(d.x), abs(d.y)) + r); d = clamp(d * q, -6.0, 6.0) * e;
  vec3 A = 0.5 * (textureLod(uI, uv + d * (1.0 / 3.0 - 0.5), 0.0).rgb + textureLod(uI, uv + d * (2.0 / 3.0 - 0.5), 0.0).rgb), B = A * 0.5 + 0.25 * (textureLod(uI, uv - d * 0.5, 0.0).rgb + textureLod(uI, uv + d * 0.5, 0.0).rgb);
  float l = dot(B, vec3(0.3, 0.59, 0.11)); o = vec4(l < a || l > b ? A : B, 1.0); }`;
/* ==================== the scene ==================== */
/* Light shaft occlusion: a mask of what blocks the sky, smeared away from the sun. */
const OCC_FS = `uniform sampler2D uI; uniform vec4 uK; out vec4 o; void main(){ vec2 uv = gl_FragCoord.xy * uTg.zw;
  if (uK.x < 0.5) { float z = linZ(depAt(uv).r); o = vec4(smoothstep(uK.y * 0.8, uK.y, z)); return; }        // near things block, far things do not
  vec2 d = (uSunS.xy * 0.5 + 0.5 - uv) * uK.y / 16.0; float s = 0.0; for (int i = 0; i < 16; i++) s += textureLod(uI, clamp(uv + d * (float(i) + (uK.x > 1.5 ? ign(gl_FragCoord.xy) : 0.0)), 0.0, 1.0), 0.0).r; o = vec4(s / 16.0); }`;
/* Local fog volumes, solved exactly. uVol is sorted far to near. */
const LFV_G = `
uniform vec4 uVol[32]; uniform vec4 uVolN;
// how much of what lies behind is hidden by one volume
float lfvCover(vec3 ro, vec3 rd, float t, vec4 v, float rad, float hgt, float fall, float off){
  vec3 o = (ro - v.xyz) / v.w; float D = t / v.w, b = dot(rd, o), c = dot(o, o) - 1.0, h = b * b - c; if (h <= 0.0) return 0.0;
  h = sqrt(h); float n = max(-b - h, 0.0), f = min(-b + h, D); if (f <= n) return 0.0;
  float R = (-(c * f + b * f * f + f * f * f / 3.0) + (c * n + b * n * n + n * n * n / 3.0)) * 0.75 * rad;      // soft ball
  float y = o.y + rd.y * n - off, k = fall * rd.y, L = f - n;                                                   // height fog inside the ball
  float Hh = hgt * exp(-fall * max(y, -1.0)) * (abs(k * L) < 1e-3 ? L : (1.0 - exp(-clamp(k * L, -40.0, 40.0))) / k);
  float cr = 1.0 - exp(-R), ch = 1.0 - exp(-Hh); return rad <= 0.0 ? ch : hgt <= 0.0 ? cr : cr * ch;             // both: soft edge and ground hugging
}
`;
/* Which volumes touch each screen tile? One bit per volume. */
const TILE_FS = `out uvec4 o; uniform vec4 uK; void main(){ vec2 a = (gl_FragCoord.xy - 0.5) * uK.x, m = a + 0.5 * uK.x; vec3 c = normalize(rayU(m * uRes.zw)), e = normalize(rayU((a + uK.x) * uRes.zw)), g = normalize(rayU(a * uRes.zw)); float cone = acos(min(min(dot(c, e), dot(c, g)), 1.0)); uint b = 0u;
  for (int i = 0; i < 32; i++) { vec3 v = uVol[i].xyz - uCam.xyz; float d = length(v); if (d < uVol[i].w || acos(clamp(dot(v / d, c), -1.0, 1.0)) < cone + asin(uVol[i].w / d)) b |= 1u << uint(i); } o = uvec4(b, 0u, 0u, 1u); }`;
/* A block map (8 x 4 x 8) points into a small store of 8 x 8 x 8 blocks, each with a one-cell border. */
const SVT_G = `
uniform sampler3D uPg; uniform sampler3D uAl;
const vec3 SVT_A = vec3(-34.0, 0.0, -112.0), SVT_B = vec3(80.0, 38.0, 76.0);
bool svtBox(vec3 ro, vec3 rd, float t, out float n, out float f){ vec3 m = 1.0 / rd, a = (SVT_A - ro) * m, b = (SVT_A + SVT_B - ro) * m, lo = min(a, b), hi = max(a, b); n = max(max(max(lo.x, lo.y), lo.z), 0.0); f = min(min(min(hi.x, hi.y), hi.z), t); return f > n; }
vec4 svtPage(vec3 u){ if (any(lessThan(u, vec3(0.0))) || any(greaterThanEqual(u, vec3(1.0)))) return vec4(0.0); return texelFetch(uPg, ivec3(u * vec3(8.0, 4.0, 8.0)), 0); }
float svtRead(vec3 u){ vec4 g = svtPage(u); if (g.a < 0.5) return 0.0; vec3 f = fract(u * vec3(8.0, 4.0, 8.0)); return textureLod(uAl, (floor(g.rgb * 255.0 + 0.5) * 10.0 + 1.0 + f * 8.0) / 60.0, 0.0).r; }
`;
/* Sheets of glass that sit inside the fog. */
const GLASS_VS = `uniform vec4 uQ[4]; uniform vec4 uTint; out vec3 vW; out vec4 vFog;
vec4 fogTo(vec3 p){ vec3 v = p - uCam.xyz; float d = length(v); vec3 rd = v / d; float a = exp(-SIG * hInt(uCam.y, rd.y, d, HGT)); return vec4(lit(rd) * (1.0 - a), a); }
void main(){ vW = uQ[gl_VertexID].xyz; vFog = fogTo(vW); gl_Position = uVP * vec4(vW, 1.0); }`;
const GLASS_FS = `in vec3 vW; in vec4 vFog; uniform vec4 uTint; layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;
vec4 fogTo(vec3 p){ vec3 v = p - uCam.xyz; float d = length(v); vec3 rd = v / d; float a = exp(-SIG * hInt(uCam.y, rd.y, d, HGT)); return vec4(lit(rd) * (1.0 - a), a); }
void main(){ vec2 uv = gl_FragCoord.xy * uRes.zw; float sd = linZ(depAt(uv).r), z = dot(vW - uCam.xyz, uFw.xyz); if (z > sd) discard; vec3 v = normalize(uCam.xyz - vW), n = normalize(cross(dFdx(vW), dFdy(vW)));
  float F = 0.04 + 0.96 * pow(1.0 - abs(dot(n, v)), 5.0), a = min(uTint.a + F * 0.6, 0.95); vec3 c = uTint.rgb * (uAmb.rgb * 1.6 + uKeyE.rgb * 0.18) + skyCol(reflect(-v, n * sign(dot(n, v)))) * F * 0.5;
  vec4 f = SLIDER < 0.5 ? vec4(0.0, 0.0, 0.0, 1.0) : SLIDER < 1.5 ? vFog : fogTo(vW);          // none, per corner, per pixel
  o0 = vec4((f.rgb + c * f.a) * a, a); o1 = vec4(0.0, 0.0, 0.0, a); }`;
/* The land from above: lit colour, and height in alpha. */
const TOP_FS = `in vec3 vW, vN; in vec4 vC; out vec4 o; void main(){ vec3 n = dot(vN, vN) > 1e-6 ? normalize(vN) : vec3(0.0, 1.0, 0.0), a = vC.rgb; if (vC.a > 0.5 && vC.a < 1.5) a = vW.y < 0.0 ? vec3(0.02, 0.05, 0.06) : vW.y < 1.2 ? vec3(0.30, 0.25, 0.17) : mix(vec3(0.19, 0.20, 0.07), vec3(0.04, 0.07, 0.035), smoothstep(9.0, 22.0, vW.y));
  o = vec4(a * uKeyE.rgb * max(dot(n, uKey.xyz), 0.0) * vis(vW + n * 0.4), max(vW.y, 0.0)); }`;
const SC_VS = `
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec4 aC;
#ifdef INST
layout(location=3) in vec4 aI; layout(location=4) in vec2 aJ;
#endif
#ifdef ALT
uniform mat4 uAlt;
#endif
uniform vec4 uMdl; uniform vec4 uMode; // place and turn; mirror, vertex fog density
out vec3 vW, vN; out vec4 vC; out float vF;
void main(){
  vec3 p = aP, n = aN; vC = aC;
#ifdef INST
  float c = cos(aJ.x), s = sin(aJ.x); mat2 m = mat2(c, s, -s, c); p.xz = m * p.xz; n.xz = m * n.xz; p = p * aI.w; if (aC.a > 8.5) p.x += p.y * p.y * 0.12 * sin(uT * 1.6 + aI.x * 0.6 + aI.z * 0.4) * (0.4 + uWind.z * 0.12); p += aI.xyz; vC.rgb *= aJ.y;
#else
  float c = cos(uMdl.w), s = sin(uMdl.w); mat2 m = mat2(c, s, -s, c); p.xz = m * p.xz; n.xz = m * n.xz; p += uMdl.xyz;
#endif
  vW = p; vN = n; vF = 1.0 - exp(-uMode.y * distance(p, uCam.xyz));
#ifdef ALT
  gl_Position = uAlt * vec4(p, 1.0);
#elif defined(DEPTHONLY)
  gl_Position = uSH * vec4(p, 1.0);
#else
  gl_Position = uVP * vec4(p.x, uMode.x > 0.5 ? -p.y : p.y, p.z, 1.0);
#endif
}`;
const G_LIGHT = `
float shadow(vec3 p, vec3 n){ vec3 q = (uSH * vec4(p + n * 0.35, 1.0)).xyz * 0.5 + 0.5; if (max(abs(q.x - 0.5), abs(q.y - 0.5)) > 0.49 || q.z > 0.999) return 1.0; float s = 0.0; for (int i = 0; i < 4; i++) s += textureLod(uShad, vec3(q.xy + (vec2(i & 1, i >> 1) - 0.5) * 1.3 / 2048.0, q.z - 0.0008), 0.0); return s * 0.25; }
vec3 lampLit(vec3 p, vec3 n){ if (uTw.z < 0.01) return vec3(0.0); float s = 0.0; for (int i = 0; i < 12; i++) { vec3 d = uLampP[i].xyz - p; float q = dot(d, d); s += uLampP[i].w * max(dot(d, n) / sqrt(q) * 0.8 + 0.2, 0.0) / (q + 1.0); } return LAMPC * s * uTw.z * 1.5; }
`;
const SC_FS = `
in vec3 vW, vN; in vec4 vC; in float vF; uniform vec4 uMode; layout(location=0) out vec4 o;
void main(){
  if (uMode.x > 0.5 && vW.y < 0.0) discard;
  vec3 n = dot(vN, vN) > 1e-6 ? normalize(vN) : vec3(0.0, 1.0, 0.0), v = uCam.xyz - vW; float dist = length(v), glow = 0.0; vec3 a = vC.rgb; float m = vC.a;
  vec4 n1 = mix(N(vW * 0.11), vec4(0.5), smoothstep(120.0, 420.0, dist)), n2 = mix(N(vW * 0.021), N(vW * 0.0047), smoothstep(300.0, 900.0, dist));
  if (m < 0.5) a *= 0.86 + 0.28 * n1.b;
  else if (m < 1.5) {                                   // land
    float s = n.y, h = vW.y; vec3 g = mix(vec3(0.115, 0.125, 0.045), vec3(0.20, 0.175, 0.075), smoothstep(0.35, 0.7, n2.r)); g *= 0.72 + 0.56 * n1.r;
    vec3 wood = vec3(0.030, 0.050, 0.028) * (0.6 + 0.8 * N(vW * vec3(0.035, 0.035, 0.035)).r), rock = vec3(0.23, 0.22, 0.20) * (0.6 + 0.8 * n1.b), sand = vec3(0.30, 0.25, 0.17) * (0.8 + 0.3 * n1.b);
    a = mix(g, wood, smoothstep(9.0, 22.0, h + (n2.r - 0.5) * 16.0)); a = mix(a, rock, smoothstep(0.80, 0.66, s + (n1.r - 0.5) * 0.12)); a = mix(sand * 0.55, a, smoothstep(0.35, 1.5, h + (n1.r - 0.5) * 1.2));
    a *= mix(0.55, 1.0, smoothstep(0.0, 0.5, h)); n = normalize(n + (n1.rgb - 0.5) * 0.35 * smoothstep(300.0, 20.0, dist));
  } else if (m < 2.5) { float k = fract(vW.z / 0.32), id = floor(vW.z / 0.32); float fd = sat(fwidth(vW.z) * 9.0); a *= mix(0.7 + 0.5 * h12(vec2(id, 3.0)), 0.95, fd) * mix(smoothstep(0.0, 0.10, k), 0.94, fd) * (0.8 + 0.4 * N(vec3(vW.x * 0.09, id * 0.13, vW.z)).b); }
  else if (m < 3.5) {                                   // stone blocks
    vec2 q = abs(n.x) > 0.6 ? vW.zy : abs(n.y) > 0.7 ? vW.xz : vW.xy; q /= vec2(1.5, 0.72); float r = floor(q.y); q.x += mod(r, 2.0) * 0.5; vec2 f = abs(fract(q) - 0.5); float mort = smoothstep(0.5, 0.45, max(f.x + 0.02, f.y)); float fade = smoothstep(220.0, 60.0, dist);
    a *= mix(1.0, mix(0.55, 0.75 + 0.5 * h12(floor(q)), mort), fade) * (0.65 + 0.7 * n2.r); a = mix(a, vec3(0.10, 0.12, 0.06), smoothstep(0.55, 0.8, n2.g) * 0.5);
  } else if (m < 4.5) { a *= 0.6 + 0.8 * N(vW * 0.23).b; n = normalize(n + (n1.rgb - 0.5) * 0.8); }
  else if (m < 5.5) { glow = 1.0; }                      // windows
  else if (m < 6.5) { glow = 2.0; }                      // lamp glass
  else if (m < 7.5) { float b = step(0.5, fract((vW.y - 1.5) / 9.4)); a = mix(vec3(0.78, 0.77, 0.73), vec3(0.52, 0.055, 0.035), b) * (0.8 + 0.3 * n2.r); }
  else if (m < 8.5) { a *= (0.75 + 0.5 * fract(vW.y * 2.6)) * (0.75 + 0.5 * n1.r); }
  else { if (dot(n, v) < 0.0) n = -n; a *= 0.45 + 0.75 * sat(vW.y * 0.8); n = normalize(n + vec3(0.0, 0.9, 0.0)); }
  float ndl = max(dot(n, uKey.xyz), 0.0); if (m > 8.5) ndl = ndl * 0.6 + 0.25;
  float sh = ndl > 0.0 && uMode.x < 0.5 ? shadow(vW, n) : 1.0;
  vec3 c = a * (uKeyE.rgb * ndl * sh + uAmb.rgb * (0.62 + 0.38 * n.y) + uAmb.rgb * vec3(0.10, 0.09, 0.06) * max(-n.y, 0.0) + (uMode.x < 0.5 ? lampLit(vW, n) : vec3(0.0)));
  if (glow > 1.5) c = LAMPC * mix(0.05, 9.0, uTw.z) + a * uAmb.rgb; else if (glow > 0.5) c = mix(vec3(0.02, 0.025, 0.03) + uHor.rgb * 0.12, LAMPC * 1.6 * (0.6 + 0.6 * h12(floor(vW.xz * 0.2))), uTw.z);
  if (uMode.x > 0.5) { float f = exp(-SIG * hInt(0.0, vW.y / max(dist, 0.1), dist, HGT)); c = mix(uFogA.rgb + uKeyE.rgb * 0.05, c, f); }
  o = vec4(c.r + c.g + c.b < 1e4 ? c : vec3(0.0), vF);   // never let a bad number into the blurred copies
}`;
const WATER_FS = `
in vec3 vW, vN; in vec4 vC; in float vF; uniform sampler2D uRef; layout(location=0) out vec4 o;
void main(){
  vec3 v = uCam.xyz - vW; float d = length(v); v /= d; vec2 q = vW.xz, w = uWind.xy; float far = 1.0 / (1.0 + d * 0.012), amp = 0.35 + uWind.z * 0.09;
  vec2 g = (N(vec3(q * 0.052 + w * 0.05, uT * 0.045)).rb - 0.5) * 0.7 + (N(vec3(q.yx * 0.017 - w * 0.03, uT * 0.02)).rb - 0.5) * 0.6 + (N(vec3(q * 0.19, uT * 0.11)).rb - 0.5) * 0.45 * far;
  vec2 b = q - uBoat.xz, hd = vec2(sin(uBoat.w), -cos(uBoat.w)); float al = -dot(b, hd), sd = abs(dot(b, vec2(-hd.y, hd.x))); float wk = exp(-pow((sd - al * 0.30) / (0.5 + al * 0.05), 2.0)) * smoothstep(1.0, 4.0, al) * exp(-al * 0.045); g += wk * 1.4 * vec2(sin(al * 2.2), cos(al * 1.7));
  float ta = uTap.w, tr = length(q - uTap.xz); if (ta < 6.0) g += normalize(q - uTap.xz + 0.001) * sin((tr - ta * 7.0) * 1.6) * exp(-abs(tr - ta * 7.0) * 0.35 - ta * 0.7) * 1.5;
  vec3 n = normalize(vec3(g.x * 0.12 * amp, 1.0, g.y * 0.12 * amp)); float ndv = max(dot(n, v), 0.0), F = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
  vec2 uv = gl_FragCoord.xy * uRes.zw + n.xz * vec2(0.55, 0.9) * (0.35 + 0.65 * far); vec3 r = textureLod(uRef, clamp(uv, 0.002, 0.998), 0.0).rgb;
  float dep = max(-ground(q), 0.0); vec3 body = mix(vec3(0.075, 0.080, 0.045), vec3(0.010, 0.026, 0.026), sat(dep * 0.35)) * (uAmb.rgb * 1.2 + uKeyE.rgb * max(uKey.y, 0.0) * 0.35 * shadow(vW, vec3(0.0, 1.0, 0.0)));
  vec3 h = normalize(v + uKey.xyz); float sp = pow(max(dot(n, h), 0.0), 700.0) * 26.0 * shadow(vW, vec3(0.0, 1.0, 0.0));
  float foam = wk * 0.35 * N(vec3(q * 0.4, uT * 0.2)).b;
  o = vec4(mix(body, r, F) + uKeyE.rgb * sp * F + foam * uAmb.rgb + lampLit(vW, vec3(0.0, 1.0, 0.0)) * 0.012, vF);
}`;
const SKY_FS = `layout(location=0) out vec4 o; uniform vec4 uMode;
void main(){ vec2 uv = gl_FragCoord.xy * uTg.zw; vec3 rd = normalize(rayU(uv)); if (uMode.x > 0.5) { vec2 n = uv * 2.0 - 1.0; rd = normalize(uFw.xyz + uRt.xyz * n.x + uUp.xyz * n.y); rd.y = -rd.y; }
  rd.y = max(rd.y, 0.0); vec3 c = skyCol(rd); float mu = dot(rd, uSun.xyz);
  c += uKeyE.rgb * uKey.w * smoothstep(0.99990, 0.99996, mu) * 30.0; vec2 q = rd.xz / (rd.y + 0.16);
  float n = N(vec3(q * vec2(0.16, 0.42) + uT * 0.0012, 0.31)).r * 0.6 + N(vec3(q * vec2(0.5, 1.1) - uT * 0.001, 0.7)).r * 0.4; float cl = smoothstep(0.48, 0.80, n) * smoothstep(0.02, 0.22, rd.y) * 0.55;
  c = mix(c, uFogA.rgb * 1.25 + uGlow.rgb * 0.12 * pow(max(mu, 0.0), 4.0), cl);
  if (uTw.w > 0.0) { vec3 s = rd * 190.0; vec3 id = floor(s), h = h32(id.xy + id.z * 37.0); float st = step(0.9965, h.x) * smoothstep(0.42, 0.0, length(fract(s) - 0.5)) * (0.3 + 0.9 * h.y); c += st * 0.5 * uTw.w * (1.0 - cl) * smoothstep(0.02, 0.3, rd.y); float mo = dot(rd, uKey.xyz); if (uKey.w < 0.5) c += vec3(1.0, 0.97, 0.9) * (smoothstep(0.99985, 0.99992, mo) * 1.2 + 0.05 * pow(max(mo, 0.0), 300.0)) * uTw.w; }
  float f = smoothstep(0.42, 0.0, rd.y); if (uMode.x > 0.5) c = mix(c, uFogA.rgb + uKeyE.rgb * 0.05, 1.0 - exp(-SIG * HGT / max(rd.y, 0.02)));
  o = vec4(c, f); }`;
