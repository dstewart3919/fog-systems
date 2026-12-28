/* ==================== the techniques ====================
   Every technique in the order the arrows visit them.
   v: camera [x, metres above ground or sea, z, yaw, pitch, 1 = height is absolute]. Yaw 0 looks down the pier (-z), 90 looks right (+x).
   e: weather that shows it best, over BASE. p: its own slider [name, min, max, start, step, unit]. c: cost 1 to 5. k: what kind of maths.
   f: a shader body. m: switches for the ray marcher. run: extra passes (half, ta, blur, froxel, cards ...). */
const V = { pier: [8, 3.7, 57, 3, 1], quay: [22, 2.6, 30, -52, 2], high: [-20, 74, 150, 4, -13, 1], arch: [-14, 5, -238, 0, 7], wood: [-118, 2.2, -196, -38, 6], lamps: [5.6, 3.6, 34, 2, 2], light: [30, 3.4, -84, 19, 9], top: [10, 190, 120, 0, -44, 1], over: [-30, 92, 190, 3, -9, 1], bay: [4, 6, 40, 22, 1] };
const BASE = { sun: 12, az: 34, vis: 420, h: 28, pat: 0, g: 0.7, wind: 2 };
const FN = (b) => `void fog(vec3 ro, vec3 rd, float t, float z, bool sky, inout vec3 I, inout vec3 T){\n${b.replace(/^\n|\s+$/g, '')}\n}`;
const HEXP = `  float od = SIG * hInt(ro.y, rd.y, t, HGT);\n  cover(lit(rd), 1.0 - exp(-od), I, T);`;
const TECH = [
/* ---------- distance ---------- */
{ id: 'linear', g: 'Distance fog', n: 'Linear fog', c: 1, k: 'One formula', d: 'Clear up to a start distance, solid at an end distance, and a straight ramp between. The oldest fog in games, mostly there to hide the edge of the world.', v: V.pier, p: ['Start', 0, 250, 30, 5, 'm'], f: `
  float far = 3.912 / SIG;                      // how far you can see
  float f = clamp((t - SLIDER) / (far - SLIDER), 0.0, 1.0);
  if (sky) f *= skyF(rd);
  cover(uFogA.rgb, f, I, T);` },
{ id: 'exp', g: 'Distance fog', n: 'Exponential fog', c: 1, k: 'One formula', d: 'Every metre removes the same share of the light that is left. This is how real, even fog behaves.', v: V.pier, p: ['Density', 0.2, 4, 1, 0.1, '×'], f: `
  float f = 1.0 - exp(-SIG * SLIDER * t);
  if (sky) f *= skyF(rd);
  cover(uFogA.rgb, f, I, T);` },
{ id: 'exp2', g: 'Distance fog', n: 'Exponential squared fog', c: 1, k: 'One formula', d: 'Stays clear near you and then closes in fast. Not physical, but it keeps the foreground clean.', v: V.pier, p: ['Density', 0.2, 4, 1, 0.1, '×'], f: `
  float x = SIG * SLIDER * 0.6 * t;
  float f = 1.0 - exp(-x * x);
  if (sky) f *= skyF(rd);
  cover(uFogA.rgb, f, I, T);` },
{ id: 'vertex', g: 'Distance fog', n: 'Vertex fog', c: 1, k: 'Per corner', d: 'Fog is worked out only at the corners of each triangle and blended across. Cheap on old hardware, but big triangles like the water get it wrong.', v: V.pier, p: ['Density', 0.5, 5, 2, 0.1, '×'], vtx: 1, f: `
  // the scene's vertex shader wrote 1 - exp(-density * distance) into alpha
  float f = texelFetch(uScn, ivec2(gPx), 0).a;
  if (sky) f = skyF(rd);
  cover(uFogA.rgb, f, I, T);` },
{ id: 'planez', g: 'Distance fog', n: 'Depth fog', c: 1, k: 'One formula', d: 'Uses depth straight ahead instead of true distance. Watch the view turn: things clear up as they reach the edge of the screen, which is the giveaway.', v: V.quay, p: ['End', 60, 300, 105, 5, 'm'], e: { sun: 24 }, fov: 98, swing: 34, f: `
  float f = clamp((z - 45.0) / (SLIDER - 45.0), 0.0, 1.0);   // z, not t
  if (sky) f = skyF(rd);
  cover(uFogA.rgb, f, I, T);` },
{ id: 'range', g: 'Distance fog', n: 'Range fog', c: 1, k: 'One formula', d: 'The fix for depth fog: measure the real distance to each point. Now turning the camera changes nothing.', v: V.quay, p: ['End', 60, 300, 105, 5, 'm'], e: { sun: 24 }, fov: 98, swing: 34, f: `
  float f = clamp((t - 45.0) / (SLIDER - 45.0), 0.0, 1.0);   // t = true distance
  if (sky) f = skyF(rd);
  cover(uFogA.rgb, f, I, T);` },
{ id: 'table', g: 'Distance fog', n: 'Table fog', c: 1, k: 'Lookup', d: 'Early 3D cards read fog from a short list of values. Too few entries and you see rings.', v: V.pier, p: ['Entries', 3, 64, 10, 1, ''], f: `
  float f = 1.0 - exp(-SIG * t);
  f = floor(f * SLIDER + 0.5) / SLIDER;         // only this many steps in the table
  if (sky) f *= skyF(rd);
  cover(uFogA.rgb, f, I, T);` },
{ id: 'dither', g: 'Distance fog', n: 'Dithered fog', c: 1, k: 'Pattern', d: 'No blending at all. Each pixel is either scene or fog, picked by a fixed pattern. Used where hardware could not blend.', v: V.pier, p: ['Pixel size', 1, 6, 2, 1, 'px'], f: `
  float f = 1.0 - exp(-SIG * t);
  if (sky) f *= skyF(rd);
  f = step(bayer(floor(gPx / SLIDER)), f);      // 0 or 1, nothing between
  cover(uFogA.rgb, f, I, T);` },
{ id: 'dark', g: 'Distance fog', n: 'Fade to black', c: 1, k: 'One formula', d: 'Distance takes light away and adds none. Early shooters did this with a table of darkened colours; it reads as a deep cave or night.', v: V.arch, p: ['Reach', 20, 400, 130, 5, 'm'], e: { sun: 6 }, f: `
  T = vec3(exp(-t / SLIDER));                   // nothing is added
  if (sky) T = vec3(0.0);` },
{ id: 'ramp', g: 'Distance fog', n: 'Colour ramp fog', c: 1, k: 'Lookup', d: 'An artist paints a strip of colours and distance picks one. Great for stylised worlds, with no physics at all.', v: V.over, p: ['Reach', 150, 2500, 900, 50, 'm'], e: { sun: 9, az: 60 }, f: `
  float x = sat(t / SLIDER), L = lum(uHor.rgb) * 1.15;
  vec3 c = mix(vec3(0.95, 0.42, 0.30), vec3(0.98, 0.70, 0.42), smoothstep(0.05, 0.35, x));
  c = mix(c, vec3(0.52, 0.66, 0.78), smoothstep(0.3, 0.65, x));
  c = mix(c, vec3(0.62, 0.80, 0.95), smoothstep(0.65, 1.0, x));
  float f = pow(x, 0.75) * 0.96;
  if (sky) f = skyF(rd) * 0.96;
  cover(c * L, f, I, T);` },
{ id: 'scroll', g: 'Distance fog', n: 'Scrolling noise fog', c: 1, k: 'One lookup', d: 'Plain distance fog with moving noise read where the ray lands. Looks alive for almost nothing, but the noise is glued to surfaces instead of hanging in the air.', v: V.pier, p: ['Contrast', 0, 1, 0.8, 0.05, ''], e: { wind: 5 }, f: `
  float n = patchy((ro + rd * min(t, 600.0)) * 1.6);
  float f = 1.0 - exp(-SIG * t * mix(1.0, n, SLIDER));
  if (sky) f *= skyF(rd);
  cover(uFogA.rgb, f, I, T);` },
/* ---------- colour ---------- */
{ id: 'suntint', g: 'Fog colour', n: 'Fog tinted by the sun', c: 1, k: 'One formula', d: 'Fog turns warm toward the sun and cool away from it. One line of maths that removes the flat grey look.', v: V.pier, p: ['Tightness', 1, 32, 8, 1, ''], e: { sun: 6, az: 10 }, f: `
  float f = 1.0 - exp(-SIG * t);
  if (sky) f *= skyF(rd);
  float s = pow(max(dot(rd, uKey.xyz), 0.0), SLIDER);
  cover(uFogA.rgb + uKeyE.rgb * s * 0.4, f, I, T);` },
{ id: 'skymip', g: 'Fog colour', n: 'Fog coloured by the sky', c: 1, k: 'One lookup', d: 'Far fog takes the exact sky colour behind it, near fog a blurred average. Hills melt into the sky with no line. Often called mip fog.', v: V.over, p: ['Sharp from', 200, 4000, 1500, 100, 'm'], e: { sun: 5, az: 20, vis: 1500 }, f: `
  float f = 1.0 - exp(-SIG * t);
  vec3 avg = mix(uFogA.rgb, skyCol(normalize(vec3(rd.x, 0.12, rd.z))), 0.4);
  vec3 c = mix(avg, skyCol(rd), smoothstep(100.0, SLIDER, t));
  if (sky) f = 1.0;                             // same colour, so no seam
  cover(c, f, I, T);` },
{ id: 'rgbext', g: 'Fog colour', n: 'Fog per colour channel', c: 1, k: 'One formula', d: 'Red, green and blue fade at different speeds, and light is added at a different speed than it is lost. Distance shifts hue as well as fading.', v: V.over, p: ['Colour split', 0, 1.5, 0.8, 0.05, ''], e: { sun: 18, vis: 2200 }, f: `
  vec3 lose = SIG * mix(vec3(1.0), vec3(0.55, 0.95, 1.7), SLIDER);
  vec3 gain = SIG * mix(vec3(1.0), vec3(0.35, 0.75, 1.5), SLIDER);
  T = exp(-lose * t);
  I = lit(rd) * (1.0 - exp(-gain * t));
  if (sky) { float k = skyF(rd); T = mix(vec3(1.0), T, k); I *= k; }` },
{ id: 'aerial', g: 'Fog colour', n: 'Aerial perspective', c: 1, k: 'One formula', d: 'Clean air scatters blue, haze scatters white toward the sun. This is the blue of far hills, turned up here because the harbour is small.', v: V.over, p: ['Strength', 2, 120, 45, 1, '×'], e: { sun: 26, az: 60, vis: 3000 }, f: `
  vec3 bR = vec3(5.8, 13.5, 33.1) * 1e-6 * SLIDER;   // air
  vec3 bM = vec3(4.0e-6) * SLIDER;                   // haze
  float mu = dot(rd, uKey.xyz);
  T = exp(-(bR + bM) * t);
  vec3 S = uKeyE.rgb * (bR * 0.75 * (1.0 + mu * mu) * 0.16 + bM * hg(mu, 0.76) * 2.4) + uZen.rgb * bR * 0.9;
  I = S / (bR + bM) * (1.0 - T);
  if (sky) { T = vec3(1.0); I = vec3(0.0); }` },
/* ---------- height ---------- */
{ id: 'hgrad', g: 'Height fog', n: 'Height gradient', c: 1, k: 'One formula', d: 'Fog depends only on how low the surface is. Simple, but it paints objects instead of filling the air, so the water and the sky ignore each other.', v: V.high, p: ['Strength', 0.2, 1, 0.9, 0.05, ''], f: `
  vec3 p = ro + rd * t;
  float f = sky ? 0.0 : exp(-max(p.y, 0.0) / (HGT * 0.6)) * SLIDER * (1.0 - exp(-t * SIG * 3.0));
  cover(lit(rd), f, I, T);` },
{ id: 'hplane', g: 'Height fog', n: 'Fog below a level', c: 1, k: 'Exact', d: 'Even fog under a flat ceiling. Count how much of the ray is below the line. It has a hard lid when you look across it.', v: V.high, p: ['Density', 0.5, 6, 2, 0.1, '×'], e: { h: 18 }, f: `
  float a = ro.y, b = ro.y + rd.y * t;          // height at both ends
  float below = (min(a, HGT) - min(b, HGT)) / (a - b);
  if (abs(a - b) < 1e-3) below = a < HGT ? 1.0 : 0.0;
  else if (max(a, b) < HGT) below = 1.0;
  cover(lit(rd), 1.0 - exp(-SIG * SLIDER * below * t), I, T);` },
{ id: 'half', g: 'Height fog', n: 'Half-space linear fog', c: 1, k: 'Exact', d: 'Under the ceiling, fog gets thicker the deeper you go. The sum has an exact answer with no loop, and the lid turns soft.', v: V.high, p: ['Density', 0.5, 8, 3, 0.1, '×'], e: { h: 30 }, f: `
  float a = ro.y, b = ro.y + rd.y * t;
  float len = t;                                // part of the ray under the ceiling
  if (a > HGT && b > HGT) len = 0.0;
  else if (max(a, b) > HGT) len *= (HGT - min(a, b)) / abs(a - b);
  float da = max(HGT - a, 0.0), db = max(HGT - b, 0.0);
  float od = SIG * SLIDER * len * 0.5 * (da + db) / HGT;   // average depth times length
  cover(lit(rd), 1.0 - exp(-od), I, T);` },
{ id: 'hexp', g: 'Height fog', n: 'Exponential height fog', c: 1, k: 'Exact', d: 'Thins smoothly with height and has an exact answer along any ray. The standard fog in Unreal and many other engines.', v: V.high, p: ['Density', 0.2, 6, 2, 0.1, '×'], f: `
  // hInt adds up exp(-height / falloff) from the eye to the surface, exactly
  float od = SIG * SLIDER * hInt(ro.y, rd.y, t, HGT);
  cover(lit(rd), 1.0 - exp(-od), I, T);` },
{ id: 'two', g: 'Height fog', n: 'Two height layers', c: 1, k: 'Exact', d: 'A thick layer on the water plus a thin tall haze. Just add the two sums together.', v: V.high, p: ['Upper haze', 0, 1, 0.28, 0.02, ''], e: { h: 9, vis: 180 }, f: `
  float od = SIG * hInt(ro.y, rd.y, t, HGT)
           + SIG * SLIDER * 0.35 * hInt(ro.y, rd.y, t, 160.0);
  cover(lit(rd), 1.0 - exp(-od), I, T);` },
{ id: 'hnoise', g: 'Height fog', n: 'Height fog with noise', c: 2, k: 'Exact + 4 lookups', d: 'The exact height sum, multiplied by noise read at four points on the ray. Suggests drifting banks without marching.', v: V.high, p: ['Contrast', 0, 1, 0.85, 0.05, ''], e: { vis: 260, h: 14, wind: 5 }, f: `
  float a = 0.0, b = min(t, 900.0), top = HGT * 2.5;
  if (rd.y < 0.0 && ro.y > top) a = min((top - ro.y) / rd.y, b);   // where the ray enters the layer
  float n = 0.0;
  for (int i = 0; i < 4; i++) n += patchy(ro + rd * mix(a, b, (float(i) + 0.5) / 4.0)) * 0.25;
  float od = SIG * 1.4 * hInt(ro.y, rd.y, t, HGT) * mix(1.0, n * n * 1.3, SLIDER);
  cover(lit(rd), 1.0 - exp(-od), I, T);` },
{ id: 'follow', g: 'Height fog', n: 'Fog that follows the land', c: 2, k: 'March + height map', d: 'Density is measured from the ground, not from sea level, so mist climbs the hills with you. It needs the height map and a short march.', v: [-96, 26, 40, 8, -8], p: ['Steps', 6, 48, 24, 1, ''], e: { vis: 260, h: 24 }, run: { half: 1, ta: 1 }, m: { DENS: 3, STEPS: 'SLIDER', RANGE: '700.0', EXPO: 1, JIT: 'jit()', ALBEDO: '1.0' } },
/* ---------- volumes ---------- */
{ id: 'sphere', g: 'Fog in a shape', n: 'Fog balls', c: 2, k: 'Exact', d: 'A ball that is densest in the middle can be summed exactly along a ray. Cheap enough for dozens of puffs.', v: V.bay, p: ['Density', 0.2, 5, 1.1, 0.1, '×'], e: { sun: 14 }, f: `
  float od = 0.0;
  for (int i = 0; i < 7; i++) {
    vec4 s = vec4(-24.0 + 15.0 * float(i), 5.0 + 3.0 * sin(float(i) * 2.4 + uT * 0.3), -34.0 - 17.0 * mod(float(i) * 1.7, 3.0), 10.0 + 3.0 * mod(float(i), 3.0));
    vec3 o = (ro - s.xyz) / s.w; float D = t / s.w, b = dot(rd, o), c = dot(o, o) - 1.0, h = b * b - c;
    if (h <= 0.0) continue;
    h = sqrt(h); float a = max(-b - h, 0.0), e = min(-b + h, D); if (e <= a) continue;
    // integral of 1 - r*r between entry a and exit e
    od += (-(c * e + b * e * e + e * e * e / 3.0) + (c * a + b * a * a + a * a * a / 3.0)) * 0.75 * SLIDER;
  }
  cover(lit(rd), 1.0 - exp(-od), I, T);` },
{ id: 'box', g: 'Fog in a shape', n: 'Fog box', c: 1, k: 'Exact', d: 'Find where the ray enters and leaves a box; the length between is the fog. Shooters used these to fill pits and rooms.', v: V.bay, p: ['Density', 0.5, 10, 2.5, 0.1, '×'], e: { sun: 14 }, f: `
  float od = 0.0;
  for (int i = 0; i < 3; i++) {
    vec3 c = vec3(-22.0 + 32.0 * float(i), 6.0, -58.0 - 12.0 * float(i)), h = vec3(11.0, 7.0 + 2.0 * float(i), 13.0);
    vec3 m = 1.0 / rd, q = m * (ro - c), k = abs(m) * h, a = -q - k, b = -q + k;
    float n = max(max(max(a.x, a.y), a.z), 0.0), f = min(min(min(b.x, b.y), b.z), t);
    od += max(f - n, 0.0) * SIG * SLIDER;
  }
  cover(lit(rd), 1.0 - exp(-od), I, T);` },
{ id: 'mesh', g: 'Fog in a shape', n: 'Fog inside any mesh', c: 2, k: 'Two-sided draw', d: 'Draw the back faces of a mesh with plus distance and the front faces with minus. What is left in the buffer is the thickness, whatever the shape.', v: V.bay, p: ['Density', 1, 12, 5, 0.5, '×'], e: { sun: 14 }, run: { mesh: 1 }, f: `
  // uMisc holds (back distances - front distances), already cut off at the scene
  float thick = max(textureLod(uMisc, gPx * uTg.zw, 0.0).r, 0.0);
  cover(lit(rd), 1.0 - exp(-thick * SIG * SLIDER), I, T);` },
{ id: 'gauss', g: 'Fog in a shape', n: 'Gaussian blobs', c: 2, k: 'Exact', d: 'Soft blobs with no edge at all. A bell curve can be summed exactly with the error function, the same maths Gaussian splats use.', v: V.bay, p: ['Density', 0.5, 8, 1.8, 0.1, '×'], e: { sun: 14 }, f: `
  #define ERF(x) (sign(x) * sqrt(1.0 - exp(-1.2732 * (x) * (x))))
  float od = 0.0;
  for (int i = 0; i < 14; i++) {
    float k = float(i); vec3 r = h32(vec2(k, 3.0));
    vec3 c = vec3(-62.0 + 11.0 * k + 5.0 * sin(uT * 0.2 + k), 3.0 + r.y * 5.0, -20.0 - 95.0 * r.z);
    float s = 3.5 + 3.5 * fract(r.x * 7.0); vec3 v = c - ro; float b = dot(v, rd), h2 = dot(v, v) - b * b;
    od += exp(-h2 / (2.0 * s * s)) * s * 1.2533 * (ERF((t - b) / (1.4142 * s)) - ERF(-b / (1.4142 * s))) * SIG * SLIDER;
  }
  cover(lit(rd), 1.0 - exp(-od), I, T);` },
{ id: 'lfv', g: 'Fog in a shape', n: 'Local fog volumes', c: 2, k: 'Exact', d: 'Balls of fog with a height fade inside, so they sit on the ground like mist in a hollow. Unreal ships these for phones.', v: V.bay, p: ['Density', 0.5, 10, 2.6, 0.1, '×'], e: { sun: 14 }, f: `
  float A = 1.0;
  for (int i = 0; i < 5; i++) {
    float k = float(i), R = 22.0 + 6.0 * mod(k, 2.0); vec3 c = vec3(-46.0 + 30.0 * k, 0.0, -50.0 - 26.0 * mod(k * 1.6, 2.0));
    vec3 o = (ro - c) / R; float D = t / R, b = dot(rd, o), q = dot(o, o) - 1.0, h = b * b - q; if (h <= 0.0) continue;
    h = sqrt(h); float n = max(-b - h, 0.0), f = min(-b + h, D); if (f <= n) continue;
    float mid = clamp(-b, n, f), rad = 1.0 - dot(o + rd * mid, o + rd * mid);          // how central
    float hgt = hInt(max(o.y + rd.y * n, 0.0) * 5.0, rd.y * 5.0, f - n, 1.0);           // height fade
    A *= exp(-sat(rad) * hgt * R * SIG * SLIDER);
  }
  cover(lit(rd), 1.0 - A, I, T);` },
{ id: 'sdf', g: 'Fog in a shape', n: 'Fog from a distance field', c: 4, k: 'March, 40 steps', d: 'A formula gives the distance to any shape; fog fills the inside and noise frays the edge. Here a ring, a block and a ball.', v: V.bay, p: ['Steps', 8, 80, 40, 1, ''], e: { sun: 16, az: 60, h: 40 }, run: { half: 1, ta: 1 }, m: { DENS: 4, STEPS: 'SLIDER', RANGE: '190.0', JIT: 'jit()', SELF: '0.7', ALBEDO: '1.0' } },
/* ---------- cards ---------- */
{ id: 'overlay', g: 'Cards and particles', n: 'Screen overlay', c: 1, k: 'One lookup', d: 'A moving smoke picture laid over the whole screen. It ignores depth, so it covers near things as much as far ones.', v: V.pier, p: ['Strength', 0, 1, 0.65, 0.05, ''], f: `
  vec2 uv = gPx * uTg.zw * vec2(uSunS.w, 1.0);
  float n = N(vec3(uv * 0.7 + vec2(uT * 0.03, 0.0), uT * 0.01)).r * 0.6 + N(vec3(uv * 1.7 - vec2(uT * 0.05, 0.0), 0.4)).r * 0.4;
  cover(lit(rd), smoothstep(0.25, 0.8, n) * SLIDER, I, T);` },
{ id: 'hard', g: 'Cards and particles', n: 'Hard fog cards', c: 2, k: 'Blended quads', d: 'Flat see-through pictures standing in the scene. Look where they meet the pier and the water: a sharp cut line.', v: V.bay, p: ['Strength', 0.1, 1, 0.7, 0.05, ''], e: { vis: 1500, wind: 5 }, run: { cards: 'hard' }, f: HEXP },
{ id: 'soft', g: 'Cards and particles', n: 'Soft fog cards', c: 2, k: 'Blended quads', d: 'The same cards, but each fades out near solid things and near your eye, and its noise scrolls. Still a favourite for low mist.', v: V.bay, p: ['Strength', 0.1, 1, 0.7, 0.05, ''], e: { vis: 1500, wind: 5 }, run: { cards: 'soft' }, f: HEXP },
{ id: 'puffs', g: 'Cards and particles', n: 'Soft particles', c: 3, k: 'Blended quads', d: 'Hundreds of drifting puffs that always face you, drawn far to near. Cost comes from the overlap.', v: V.bay, p: ['Strength', 0.1, 1, 0.55, 0.05, ''], e: { vis: 1500, wind: 5 }, run: { cards: 'puffs' }, f: HEXP },
{ id: 'six', g: 'Cards and particles', n: 'Six-way lit particles', c: 3, k: 'Blended quads', d: 'Each puff stores how it looks lit from six sides, then mixes them by where the sun is. Flat cards that shade like real volume. Move the sun.', v: V.bay, p: ['Strength', 0.1, 1, 0.85, 0.05, ''], e: { sun: 22, az: 80 }, run: { cards: 'six' }, f: HEXP },
{ id: 'shells', g: 'Cards and particles', n: 'Stacked layers', c: 3, k: 'Blended quads', d: 'Twenty level sheets with holes cut by noise, like the pages of a book. Good from above; at eye level you see between the pages.', v: [-6, 20, 60, 8, -14, 1], p: ['Height', 2, 24, 9, 0.5, 'm'], e: { vis: 1200, wind: 4 }, run: { cards: 'shells' }, f: HEXP },
{ id: 'slices', g: 'Cards and particles', n: 'Depth sheets', c: 2, k: '9 lookups', d: 'Noise sheets hung at nine fixed distances, all in one pass. Near ones slide past far ones as you move, which sells the depth.', v: V.pier, p: ['Strength', 0.1, 1, 0.6, 0.05, ''], e: { wind: 5 }, f: `
  float d = 7.0, A = 1.0;
  for (int i = 0; i < 9; i++) {
    vec3 p = ro + rd * d; p.xz += uWind.xy * 1.5;
    float n = N(p * vec3(0.016, 0.03, 0.016) * (12.0 / (d + 12.0) + 0.4)).r;
    float a = smoothstep(0.38, 0.75, n) * exp(-max(ro.y + rd.y * d, 0.0) / (HGT * 0.6)) * SLIDER;
    A *= 1.0 - a * sat((t - d) / (d * 0.25));     // fade before it touches anything
    d *= 1.62;
  }
  A *= exp(-SIG * 0.4 * hInt(ro.y, rd.y, t, HGT));
  cover(lit(rd), 1.0 - A, I, T);` },
/* ---------- marching ---------- */
{ id: 'march', g: 'Ray marching', n: 'Plain ray march', c: 3, k: 'March', d: 'Walk along the ray, read the fog at each step, add it up. Few steps with nothing to hide them leaves bands you can count.', v: V.arch, p: ['Steps', 4, 96, 12, 1, ''], e: { sun: 14, az: 30, vis: 320, h: 45 }, m: { DENS: 0, STEPS: 'SLIDER', RANGE: '420.0', JIT: '0.5', SHADOW: 1, ALBEDO: '1.0' } },
{ id: 'jitter', g: 'Ray marching', n: 'Jittered march', c: 3, k: 'March, 12 steps', d: 'Start every ray at a slightly different place and bands turn into grain. The slider goes through none, random, Bayer, gradient and blue noise.', v: V.arch, p: ['Pattern', 0, 4, 4, 1, 'pat'], e: { sun: 14, az: 30, vis: 320, h: 45 }, m: { DENS: 0, STEPS: '12', RANGE: '420.0', JIT: '(SLIDER < 0.5 ? 0.5 : SLIDER < 1.5 ? h12(gPx) : SLIDER < 2.5 ? bayer(gPx) : SLIDER < 3.5 ? ign(gPx) : blue(gPx))', SHADOW: 1, ALBEDO: '1.0' } },
{ id: 'expo', g: 'Ray marching', n: 'Steps that grow', c: 3, k: 'March', d: 'Short steps near you, long ones far away. The same number of steps puts the detail where you can see it.', v: V.wood, p: ['Steps', 4, 64, 20, 1, ''], e: { sun: 24, az: -42, vis: 190, h: 40 }, m: { DENS: 0, STEPS: 'SLIDER', RANGE: '420.0', EXPO: 1, JIT: 'jit()', SHADOW: 1, TAIL: 1, ALBEDO: '1.0' } },
{ id: 'adapt', g: 'Ray marching', n: 'Steps that adapt', c: 3, k: 'March', d: 'Strides out through clear air and slows down inside thick patches.', v: V.bay, p: ['Steps', 8, 80, 36, 1, ''], e: { vis: 260, h: 12, wind: 4 }, run: { half: 1, ta: 1 }, m: { DENS: 1, STEPS: 'SLIDER', RANGE: '420.0', ADAPT: 1, JIT: 'jit()', SHADOW: 1, TAIL: 1, ALBEDO: '1.0' } },
{ id: 'slab', g: 'Ray marching', n: 'March only the layer', c: 2, k: 'March', d: 'Ground fog has a top, so skip straight to where the ray enters it. From up here the same steps look far better.', v: V.over, p: ['Steps', 4, 64, 22, 1, ''], e: { vis: 130, h: 8, wind: 4 }, run: { half: 1, ta: 1 }, m: { DENS: 1, STEPS: 'SLIDER', RANGE: '1200.0', TOP: '(HGT * 3.5)', JIT: 'jit()', SHADOW: 1, ALBEDO: '1.0' } },
{ id: 'fbm', g: 'Ray marching', n: 'Noise-shaped fog', c: 4, k: 'March, 40 steps', d: 'Drifting 3D noise carves the fog into banks. The base recipe for most moving fog.', v: V.bay, p: ['Steps', 8, 80, 40, 1, ''], e: { vis: 230, h: 13, wind: 4 }, run: { half: 1, ta: 1 }, m: { DENS: 1, STEPS: 'SLIDER', RANGE: '420.0', EXPO: 1, JIT: 'jit()', SHADOW: 1, TAIL: 1, ALBEDO: '1.0' } },
{ id: 'warp', g: 'Ray marching', n: 'Torn wisps', c: 4, k: 'March, 48 steps', d: 'Noise that bends other noise pulls soft blobs into threads and curls.', v: V.bay, p: ['Steps', 8, 96, 48, 1, ''], e: { vis: 190, h: 12, wind: 3 }, run: { half: 1, ta: 1 }, m: { DENS: 2, STEPS: 'SLIDER', RANGE: '420.0', EXPO: 1, JIT: 'jit()', SHADOW: 1, ALBEDO: '1.0' } },
{ id: 'self', g: 'Ray marching', n: 'Fog that shades itself', c: 5, k: 'March in march', d: 'At every step a second short march heads for the sun, so thick banks get a bright side and a dark side.', v: V.high, p: ['Steps', 8, 64, 36, 1, ''], e: { vis: 80, h: 15, sun: 11, az: 82, wind: 4 }, run: { half: 1, ta: 1 }, m: { DENS: 1, STEPS: 'SLIDER', RANGE: '900.0', TOP: '(HGT * 3.5)', JIT: 'jit()', SELF: '1.0', ALBEDO: '1.0' } },
{ id: 'half', idx: 'lowres', g: 'Ray marching', n: 'Half size, sharp edges', c: 2, k: 'March, quarter the pixels', d: 'Fog is soft, so march it at half size and enlarge it, using depth to keep it from leaking round edges. The slider mixes in plain stretching, which leaks.', v: V.wood, p: ['Plain stretch', 0, 1, 0, 1, 'sw'], e: { sun: 24, az: -42, vis: 190, h: 40 }, run: { half: 1, naive: 1 }, m: { DENS: 0, STEPS: '28', RANGE: '420.0', EXPO: 1, JIT: 'jit()', SHADOW: 1, TAIL: 1, ALBEDO: '1.0' } },
{ id: 'blurm', g: 'Ray marching', n: 'Few steps, then blur', c: 2, k: 'March, 8 steps', d: 'Neighbouring pixels take turns at different depths, then a depth-aware blur shares the results. Eight steps look like many.', v: V.wood, p: ['Blur', 0, 1, 1, 1, 'sw'], e: { sun: 24, az: -42, vis: 190, h: 40 }, run: { half: 1, blur: 1 }, m: { DENS: 0, STEPS: '8', RANGE: '420.0', EXPO: 1, JIT: 'bayer(gPx)', SHADOW: 1, TAIL: 1, ALBEDO: '1.0' } },
{ id: 'temporal', g: 'Ray marching', n: 'Share between frames', c: 2, k: 'March, 10 steps', d: 'Move the samples every frame and blend with the last frame, shifted to match the camera. Smooth at rest; fast moves show a little grain.', v: V.wood, p: ['Keep', 0, 0.96, 0.92, 0.02, ''], e: { sun: 24, az: -42, vis: 190, h: 40 }, run: { half: 1, ta: 1, keep: 1 }, m: { DENS: 0, STEPS: '10', RANGE: '420.0', EXPO: 1, JIT: 'jit()', SHADOW: 1, TAIL: 1, ALBEDO: '1.0' } },
{ id: 'delta', g: 'Ray marching', n: 'Random free paths', c: 4, k: 'Random walk', d: 'Follow one light particle at a time and roll dice for where it hits a droplet. Exact on average, noisy until frames pile up. Film renderers work this way.', v: V.bay, p: ['Paths', 1, 6, 2, 1, ''], e: { vis: 260, h: 14 }, run: { half: 1, ta: 1, conv: 1 }, dens: 1, f: `
  float big = SIG * 2.6, hits = 0.0, end = min(t, 700.0), k = 1.0;   // big = the thickest the fog can be
  vec3 sun = uKeyE.rgb * phK(dot(rd, uKey.xyz));
  for (int s = 0; s < int(SLIDER); s++) {
    float x = 0.0;
    for (int i = 0; i < 48; i++) {
      x -= log(1.0 - rnd(k) * 0.9999) / big; k += 1.0;          // random step
      if (x > end) break;
      vec3 p = ro + rd * x;
      if (dens(p) / big > rnd(k += 1.0)) { I += uFogA.rgb + sun * vis(p); hits += 1.0; break; }  // real droplet or empty air?
    }
  }
  I /= SLIDER; T = vec3(1.0 - hits / SLIDER);` },
/* ---------- grids ---------- */
{ id: 'froxel', g: 'Fog grids', n: 'Froxel fog', c: 3, k: '3D grid', d: 'The view is cut into 64 slices of small cells. Fog and light are worked out once per cell, then added up front to back. Used in most big engines since 2014.', v: V.wood, p: ['Density', 0.3, 4, 1, 0.1, '×'], e: { sun: 24, az: -42, vis: 190, h: 40 }, run: { froxel: { DENS: 0 } } },
{ id: 'froxt', g: 'Fog grids', n: 'Froxel fog over time', c: 3, k: '3D grid', d: 'Each cell samples a new spot every frame and blends with its own past. This removes the blocky shimmer of the plain grid.', v: V.wood, p: ['Density', 0.3, 4, 1, 0.1, '×'], e: { sun: 24, az: -42, vis: 190, h: 40, pat: 0.5 }, run: { froxel: { DENS: 0, FTA: 1 } } },
{ id: 'froxl', g: 'Fog grids', n: 'Froxels with many lamps', c: 3, k: '3D grid', d: 'Every cell also adds the lamps and the lighthouse, so all lights glow in the fog for one price.', v: V.lamps, p: ['Density', 0.3, 4, 1, 0.1, '×'], e: { sun: -14, vis: 170, h: 30, pat: 0.4 }, run: { froxel: { DENS: 0, FTA: 1, LAMPS: 1 } } },
{ id: 'froxo', g: 'Fog grids', n: 'Shapes poured into froxels', c: 4, k: '3D grid', d: 'Meshes and particles write fog into the grid instead of drawing on screen, so they are lit and shadowed like the rest.', v: V.bay, p: ['Density', 0.3, 4, 1.2, 0.1, '×'], e: { sun: 16, az: 60, h: 40 }, run: { froxel: { DENS: 4, FTA: 1, PUFFS: 1 } } },
{ id: 'voxel', g: 'Fog grids', n: 'World-fixed grid', c: 3, k: '3D grid + march', d: 'The grid is pinned to the world instead of the screen, so it can be shared or updated slowly. Its cells are 6 m wide; switch smoothing off to see them.', v: V.bay, p: ['Smooth', 0, 1, 1, 1, 'sw'], e: { vis: 210, h: 13, wind: 4 }, run: { voxel: 1 } },
{ id: 'fluid', g: 'Fog grids', n: 'Simulated fog', c: 4, k: 'Fluid solver', d: 'A real fluid simulation moves the fog. The boat pushes a wake through it, and a tap on the water blasts a hole that closes again.', v: [30, 52, 62, -2, -30, 1], p: ['Boat push', 0, 3, 1.6, 0.1, '×'], e: { vis: 70, h: 7, sun: 14, az: 70, wind: 3 }, run: { half: 1, ta: 1, fluid: 1 }, m: { DENS: 5, STEPS: '34', RANGE: '900.0', TOP: '(HGT * 3.2)', JIT: 'jit()', SHADOW: 1, ALBEDO: '1.0' } },
/* ---------- light ---------- */
{ id: 'shafts', g: 'Light in fog', n: 'Shadowed light shafts', c: 4, k: 'March, 40 steps', d: 'Every step asks the shadow map whether the sun can reach it. Arches and trees cut true beams, even with the sun off screen.', v: V.arch, p: ['Steps', 8, 96, 40, 1, ''], e: { sun: 14, az: 30, vis: 300, h: 45 }, run: { half: 1, ta: 1 }, m: { DENS: 0, STEPS: 'SLIDER', RANGE: '420.0', JIT: 'jit()', SHADOW: 1, TAIL: 1, ALBEDO: '1.0' } },
{ id: 'radial', g: 'Light in fog', n: 'Screen-space rays', c: 2, k: 'Radial blur', d: 'Bright sky is smeared outward from the sun in the finished picture. Cheap and pretty, and gone when the sun leaves the screen.', v: V.arch, p: ['Strength', 0, 2, 1, 0.05, ''], e: { sun: 16, az: 5, vis: 500, h: 45 }, run: { radial: 1 }, f: `
  // uMisc holds the sky mask, blurred away from the sun in two passes
  float od = SIG * hInt(ro.y, rd.y, t, HGT);
  cover(uFogA.rgb + uKeyE.rgb * 0.12, 1.0 - exp(-od), I, T);
  I += textureLod(uMisc, gPx * uTg.zw, 0.0).rgb * SLIDER;` },
{ id: 'epi', g: 'Light in fog', n: 'Epipolar shafts', c: 3, k: 'March on lines', d: 'Shafts only change slowly along lines that fan out from the sun. So march along those lines, then stretch the result over the screen.', v: V.arch, p: ['Lines', 64, 512, 384, 32, ''], e: { sun: 14, az: 30, vis: 300, h: 45 }, run: { epi: 1 }, f: `
  // uMisc: one row per line from the sun, one column per place on that line. rgb = light, a = distance it was marched to
  vec2 n = (gPx * uTg.zw * 2.0 - 1.0 - uSunS.xy) * vec2(uSunS.w, 1.0);
  float ang = atan(n.y, n.x) / (2.0 * PI) + 0.5, r = length(n) / (length(vec2(uSunS.w, 1.0)) + length(uSunS.xy * vec2(uSunS.w, 1.0)));
  vec2 st = vec2(sqrt(r) * 256.0, ang * SLIDER) - 0.5, fl = floor(st), fr = st - fl; vec4 s = vec4(0.0); float w = 0.0, m = min(t, 420.0);
  for (int i = 0; i < 4; i++) {
    ivec2 o = ivec2(i & 1, i >> 1), q = ivec2(fl) + o; q.x = clamp(q.x, 0, 255); q.y = int(mod(float(q.y), SLIDER));
    vec4 v = texelFetch(uMisc, q, 0);
    float a = (o.x == 1 ? fr.x : 1.0 - fr.x) * (o.y == 1 ? fr.y : 1.0 - fr.y) / (0.02 + abs(v.a - m) / m) + 1e-4;   // skip neighbours at another depth
    s += v * a; w += a;
  }
  T = vec3(exp(-SIG * hInt(ro.y, rd.y, t, HGT)));
  I = s.rgb / w + lit(rd) * max(exp(-SIG * hInt(ro.y, rd.y, m, HGT)) - T.x, 0.0);` },
{ id: 'cards2', g: 'Light in fog', n: 'Fake beam cards', c: 1, k: 'Blended quads', d: 'Long soft strips placed by hand between the trees and turned to face you. No maths about light at all, and still in most games.', v: V.wood, p: ['Strength', 0, 1.5, 0.7, 0.05, ''], e: { sun: 30, az: -42, vis: 260, h: 40 }, run: { cards: 'beams' }, f: HEXP },
{ id: 'halo', g: 'Light in fog', n: 'Halo sprites', c: 1, k: 'Blended quads', d: 'A glow picture on every lamp. It fades when something blocks the lamp. One quad each, and it knows nothing about the fog.', v: V.lamps, p: ['Size', 0.3, 3, 1, 0.1, '×'], e: { sun: -14, vis: 240, h: 30 }, run: { cards: 'halo' }, f: HEXP },
{ id: 'airlight', g: 'Light in fog', n: 'Exact lamp glow', c: 2, k: 'Exact', d: 'The light a lamp adds along a whole ray has an exact answer using arctangent. Perfectly smooth halos with no steps, but no shadows.', v: V.lamps, p: ['Glow', 0.2, 4, 1.2, 0.1, '×'], e: { sun: -14, vis: 240, h: 30 }, f: `
  float od = SIG * hInt(ro.y, rd.y, t, HGT);
  cover(lit(rd), 1.0 - exp(-od), I, T);
  float g = 0.0;
  for (int i = 0; i < 12; i++) {
    vec3 q = ro - uLampP[i].xyz; float b = dot(rd, q), c = dot(q, q), s = inversesqrt(max(c - b * b, 0.02));
    // integral of 1 / distance squared from the eye to the surface, dimmed by the fog in between
    g += uLampP[i].w * s * (atan((t + b) * s) - atan(b * s)) * exp(-SIG * sqrt(c));
  }
  I += LAMPC * g * SIG * SLIDER * 0.35 * uTw.z;` },
{ id: 'equi', g: 'Light in fog', n: 'Samples near the lamp', c: 3, k: 'Smart sampling', d: 'Instead of even steps, spread samples by angle as seen from the lamp. They bunch up where it is bright, so very few are needed. Called equiangular sampling.', v: V.lamps, p: ['Samples', 1, 8, 2, 1, ''], e: { sun: -14, vis: 170, h: 30, pat: 0.6 }, run: { half: 1, ta: 1 }, dens: 0, f: `
  float od = SIG * hInt(ro.y, rd.y, t, HGT); cover(lit(rd), 1.0 - exp(-od), I, T);
  float j = jit();
  for (int i = 0; i < 12; i++) {
    vec3 l = uLampP[i].xyz - ro; float m = dot(l, rd), D = sqrt(max(dot(l, l) - m * m, 0.02));   // nearest point to the lamp
    float a = atan(-m / D), b = atan((t - m) / D);
    for (int k = 0; k < int(SLIDER); k++) {
      float x = m + D * tan(mix(a, b, (float(k) + j) / SLIDER));
      I += LAMPC * uLampP[i].w * dens(ro + rd * x) * (b - a) / D / SLIDER * exp(-SIG * x) * 0.4 * uTw.z;
    }
  }` },
{ id: 'resv', g: 'Light in fog', n: 'One lamp by lottery', c: 3, k: 'Reservoir sampling', d: 'Each pixel draws a few lamps at random, keeps the best one by weighted lottery, and lights with only that. The price stays flat with a thousand lamps. The idea behind ReSTIR and MegaLights in Unreal.', v: V.lamps, p: ['Tickets', 1, 24, 10, 1, ''], e: { sun: -14, vis: 170, h: 30 }, run: { half: 1, ta: 1, conv: 1 }, dens: 0, f: `
  float od = SIG * hInt(ro.y, rd.y, t, HGT); cover(lit(rd), 1.0 - exp(-od), I, T);
  float sum = 0.0, best = 0.0, k = 0.0;
  for (int i = 0; i < int(SLIDER); i++) {
    vec4 L = uLampP[int(rnd(k += 1.0) * 11.999)]; vec3 l = L.xyz - ro; float m = dot(l, rd), D = sqrt(max(dot(l, l) - m * m, 0.02));
    float a = atan(-m / D), b = atan((t - m) / D), x = m + D * tan(mix(a, b, rnd(k += 1.0)));
    float w = L.w * dens(ro + rd * x) * exp(-SIG * x) * (b - a) / D * 12.0;      // light divided by the chance of drawing it
    sum += w; if (rnd(k += 1.0) * sum < w) best = w;                              // keep it with chance w / sum
  }
  if (best > 0.0) I += LAMPC * sum / SLIDER * 0.4 * uTw.z;` },
{ id: 'cone', g: 'Light in fog', n: 'Lighthouse beam', c: 3, k: 'Cone + march', d: 'Find where the ray crosses the cone of light and sample only inside it. The beam flares as it swings toward you.', v: V.light, p: ['Samples', 2, 32, 14, 1, ''], e: { sun: -14, vis: 520, h: 60, pat: 0.5 }, run: { half: 1, ta: 1 }, dens: 0, f: `
  float od = SIG * hInt(ro.y, rd.y, t, HGT); cover(lit(rd), 1.0 - exp(-od), I, T);
  vec3 o = ro - uBeamP.xyz, D = uBeamD.xyz; float cc = 0.9925 * 0.9925, dv = dot(rd, D), ov = dot(o, D);
  float a = dv * dv - cc, b = dv * ov - dot(rd, o) * cc, c = ov * ov - dot(o, o) * cc, h = b * b - a * c;
  if (h <= 0.0) return;
  h = sqrt(h); float x0 = (-b - h) / a, x1 = (-b + h) / a; if (x0 > x1) { float s = x0; x0 = x1; x1 = s; }
  bool i0 = ov + x0 * dv > 0.0, i1 = ov + x1 * dv > 0.0;          // keep only the lit half of the double cone
  float n = i0 ? (i1 ? x0 : -1e4) : x1, f = i0 && i1 ? x1 : (i0 ? x0 : 1e4); if (!i0 && !i1) return;
  if (!(i0 && i1)) { n = i1 ? x1 : 0.0; f = i1 ? 600.0 : x0; }
  n = max(n, 0.0); f = min(min(f, t), n + 500.0); if (f <= n) return;
  float ds = (f - n) / SLIDER, j = jit();
  for (int i = 0; i < int(SLIDER); i++) { float x = n + (float(i) + j) * ds; vec3 p = ro + rd * x; I += lampsAt(p) * dens(p) * ds * exp(-SIG * x) * 1.6; }` },
{ id: 'gobo', g: 'Light in fog', n: 'Patterned beam', c: 3, k: 'March, 40 steps', d: 'A stencil in front of the lamp cuts its light into spokes, and the fog shows the pattern in the air. Engines call it a light cookie or light function.', v: [60, 5, -118, 2, 14], p: ['Spokes', 2, 16, 7, 1, ''], e: { sun: -14, vis: 420, h: 90 }, run: { half: 1, ta: 1 }, dens: 0, f: `
  vec3 L = uBeamP.xyz, D = normalize(vec3(-0.12, -0.10, 1.0)), X = normalize(cross(D, vec3(0.0, 1.0, 0.0))), Y = cross(X, D);
  float od = SIG * hInt(ro.y, rd.y, t, HGT); cover(lit(rd), 1.0 - exp(-od), I, T);
  float e = min(t, 260.0), ds = e / 48.0, j = jit();
  for (int i = 0; i < 48; i++) {
    float x = (float(i) + j) * ds; vec3 p = ro + rd * x, v = p - L; float l = length(v), a = dot(v / l, D);
    if (a < 0.80) continue;
    float phi = atan(dot(v, Y), dot(v, X)) * SLIDER + uT * 1.2;                      // angle round the beam
    float ring = smoothstep(0.80, 0.83, a) * smoothstep(-0.25, 0.25, sin(phi));
    I += vec3(1.0, 0.93, 0.78) * ring * 1.4 / (1.0 + l * 0.05) * dens(p) * ds * exp(-SIG * x) * uTw.z;
  }` },
{ id: 'phase', g: 'Light in fog', n: 'Which way fog throws light', c: 1, k: 'One formula', d: 'Droplets do not scatter evenly. The slider goes through six recipes: even, Henyey-Greenstein, two-lobe, Schlick, clean air, and measured water droplets.', v: V.pier, p: ['Recipe', 0, 5, 1, 1, 'phase'], e: { sun: 11, az: 6, vis: 300, h: 60 }, f: `
  float mu = dot(rd, uKey.xyz), g = uFog.w, ph;
  if (SLIDER < 0.5) ph = 1.0 / (4.0 * PI);                                   // even
  else if (SLIDER < 1.5) ph = hg(mu, g);                                     // one forward lobe
  else if (SLIDER < 2.5) ph = mix(hg(mu, g), hg(mu, -0.35), 0.35);           // plus a weak one backward
  else if (SLIDER < 3.5) { float k = 1.55 * g - 0.55 * g * g * g, q = 1.0 - k * mu; ph = (1.0 - k * k) / (4.0 * PI * q * q); }  // no power function
  else if (SLIDER < 4.5) ph = 3.0 / (16.0 * PI) * (1.0 + mu * mu);           // Rayleigh, for clean air
  else {                                                                     // fit to real 10 micron droplets (Jendersie and d'Eon 2023)
    float d = 10.0, gh = exp(-0.0990567 / (d - 1.67154)), gd = exp(-2.20679 / (d + 3.91029) - 0.428934);
    float al = exp(3.62489 - 8.29288 / (d + 5.52825)), w = exp(-0.599085 / (d - 0.641583) - 0.665888);
    float dr = hg(mu, gd) * (1.0 + al * mu * mu) / (1.0 + al * (1.0 + 2.0 * gd * gd) / 3.0);
    ph = mix(hg(mu, gh), dr, w);
  }
  float f = 1.0 - exp(-SIG * hInt(ro.y, rd.y, t, HGT));
  cover(uFogA.rgb * 0.45 + uKeyE.rgb * min(ph, 2.0) * 0.9, f, I, T);` },
{ id: 'multi', g: 'Light in fog', n: 'Light that bounces twice', c: 3, k: 'March, 24 steps', d: 'In thick fog light bounces many times and gets everywhere. Repeating the sum with weaker, softer copies fakes it. Off is one bounce, which goes too dark.', v: V.high, p: ['Bounces', 1, 6, 4, 1, ''], e: { vis: 60, h: 14, sun: 20, az: 40 }, run: { half: 1, ta: 1 }, dens: 1, f: `
  float top = HGT * 3.5, a = 0.0, b = min(t, 1200.0);
  if (ro.y > top) { if (rd.y >= 0.0) return; a = (top - ro.y) / rd.y; } else if (rd.y > 0.0) b = min(b, (top - ro.y) / rd.y);
  if (b <= a) return;
  float mu = dot(rd, uKey.xyz), ds = (b - a) / 24.0, Tr = 1.0, j = jit();
  for (int i = 0; i < 24; i++) {
    vec3 p = ro + rd * (a + (float(i) + j) * ds); float d = dens(p); if (d < 1e-6) continue;
    float up = (dens(p + uKey.xyz * 5.0) + d) * 0.5 * HGT / max(uKey.y, 0.12);         // fog between here and the sun
    vec3 S = vec3(0.0); float A = 1.0, B = 1.0, C = uFog.w;
    for (int k = 0; k < int(SLIDER); k++) {                                             // each bounce: dimmer, less blocked, less directed
      S += (uKeyE.rgb * min(hg(mu, C), 1.2) * 1.7 + uFogA.rgb * 0.16) * A * exp(-up * B); A *= 0.62; B *= 0.32; C *= 0.55;
    }
    S += uFogA.rgb * 0.12;
    float q = 1.0 - exp(-d * ds); I += Tr * S * q; Tr *= 1.0 - q;
  }
  T = vec3(Tr);` },
{ id: 'ssms', g: 'Light in fog', n: 'Fog that blurs', c: 2, k: 'Screen blur', d: 'Light passing through fog is nudged off course, so things behind it go soft and lamps spread. Unreal 5.8 added this as Fog Screen Space Scattering.', v: V.lamps, p: ['Blur', 0, 1, 0.7, 0.05, ''], e: { sun: -10, vis: 260, h: 30 }, comp: 'blur', x: [['FA', 'Scene scattering amount', 0, 2, 1, 0.05, ''], ['FP', 'Amount power', 0.2, 4, 1, 0.05, ''], ['FS', 'Spread scale', 0, 1, 0.8, 0.05, ''], ['FB', 'Blur control', 0, 1, 0.25, 0.05, '']], f: HEXP + `\n  // the final pass then blends in a blurred scene: more fog, more blur` },
{ id: 'shade', g: 'Light in fog', n: 'Fog that shades the ground', c: 1, k: 'One formula', d: 'Sunlight has to come down through the fog before it lands. Low ground gets less direct sun and softer light. Most fog skips this.', v: V.high, p: ['Strength', 0, 2, 1.2, 0.1, ''], e: { vis: 260, h: 26, sun: 18, az: 70 }, comp: 'shade', f: HEXP + `\n  // the final pass then dims each surface by exp(-density * path to the sun)` },
{ id: 'ambient', g: 'Light in fog', n: 'Dark at the bottom', c: 3, k: 'March, 24 steps', d: 'Sky light fades as it works down through the fog, so deep fog is dim at your feet and bright on top.', v: V.arch, p: ['Darkness', 0, 6, 1.3, 0.1, ''], e: { vis: 110, h: 26, sun: 28, az: 120 }, run: { half: 1, ta: 1 }, m: { DENS: 0, STEPS: '24', RANGE: '600.0', EXPO: 1, JIT: 'jit()', DARKBASE: 1, SHADOW: 1, ALBEDO: '1.0' } },
{ id: 'bow', g: 'Light in fog', n: 'Fogbow', c: 1, k: 'One formula', d: 'Turn your back to the sun and fog droplets send back a wide white arc, a rainbow with its colours smeared out, and a small glory in the middle.', v: V.pier, p: ['Strength', 0, 3, 1.2, 0.1, ''], e: { sun: 16, az: 178, vis: 220, h: 60 }, f: `
  float f = 1.0 - exp(-SIG * hInt(ro.y, rd.y, t, HGT));
  float a = degrees(acos(clamp(-dot(rd, uKey.xyz), -1.0, 1.0)));             // angle from the point opposite the sun
  vec3 c = vec3(38.3, 37.6, 36.9), w = (a - c) / 3.6;                         // red a little outside blue
  vec3 bow = exp(-w * w) + 0.25 * exp(-pow((vec3(a) - 31.0) / 2.0, vec3(2.0)));
  bow += (0.5 + 0.5 * cos(a * vec3(2.6, 3.0, 3.5))) * exp(-a * a / 9.0);
  cover(uFogA.rgb * 0.8 + uKeyE.rgb * bow * 0.055 * SLIDER, f, I, T);` },
/* ---------- style ---------- */
{ id: 'toon', g: 'Stylised fog', n: 'Banded fog', c: 1, k: 'Steps', d: 'Distance is cut into a few flat tones, like paper layers or a cartoon background.', v: V.over, p: ['Bands', 2, 10, 5, 1, ''], e: { sun: 20, vis: 1400 }, f: `
  float x = (1.0 - exp(-SIG * t)) * SLIDER;
  float f = (floor(x) + smoothstep(0.92, 1.0, fract(x))) / SLIDER;             // flat, with a thin soft edge
  if (sky) f = skyF(rd) * 0.9;
  cover(mix(uFogA.rgb, uHor.rgb, 0.5), f, I, T);` },
{ id: 'tone', g: 'Stylised fog', n: 'Halftone fog', c: 1, k: 'Pattern', d: 'Fog is printed as dots that grow with distance, as in comics.', v: V.over, p: ['Dot size', 4, 20, 8, 1, 'px'], e: { sun: 20, vis: 3200 }, f: `
  float f = 1.0 - exp(-SIG * t);
  if (sky) f *= skyF(rd);
  vec2 q = mat2(0.7071, -0.7071, 0.7071, 0.7071) * gPx / SLIDER, c = fract(q) - 0.5;
  float r = sqrt(f) * 0.74, a = sat((r - length(c)) * SLIDER * 0.6 + 0.5);
  cover(mix(uFogA.rgb, uHor.rgb, 0.6) * 1.1, a, I, T);` },
{ id: 'ink', g: 'Stylised fog', n: 'Ink wash', c: 1, k: 'Steps', d: 'Each distance layer is a paler wash of ink, and mist eats the foot of every hill, as in East Asian landscape painting.', v: V.over, p: ['Layers', 3, 12, 7, 1, ''], e: { sun: 30, vis: 700, h: 30 }, f: `
  float n = floor(log2(1.0 + t / 70.0) / 6.0 * SLIDER) / SLIDER;               // which layer
  vec3 p = ro + rd * min(t, 3000.0); float paper = 1.1 / uFw.w;
  float foot = exp(-max(p.y, 0.0) / (2.0 + t * 0.014)) * smoothstep(60.0, 400.0, t);   // mist at the bottom of each
  float ink = lum(textureLod(uScn, gPx * uTg.zw, 0.0).rgb) * uFw.w;
  float v = mix(0.03 + 0.72 * smoothstep(0.03, 0.8, ink), 0.96, pow(sat(n), 1.25));
  v = mix(v, 0.98, foot * 0.7); if (sky) v = 0.97; v = pow(v, 1.7);
  v *= 0.97 + 0.05 * N(vec3(gPx * 0.0035, 0.2)).b;
  I = vec3(1.0, 0.975, 0.92) * v * paper; T = vec3(0.0);` },
{ id: 'fow', g: 'Stylised fog', n: 'Fog of war', c: 1, k: 'Map texture', d: 'Strategy games hide what you have not seen. A small map remembers it: hidden, seen before, in sight now. The boat scouts for you; tap to reveal.', v: V.top, p: ['Seen before', 0.1, 1, 0.45, 0.05, ''], e: { sun: 40, az: 120, wind: 2 }, run: { fow: 1 }, f: `
  if (sky) t = rd.y < 0.0 ? ro.y / -rd.y : SKYT;
  vec3 p = ro + rd * t; p.xz += (N(vec3(p.xz * 0.02, uT * 0.01)).rg - 0.5) * 16.0;   // rough edge
  vec2 m = textureLod(uFow, (p.xz - vec2(10.0, -60.0)) / 520.0 + 0.5, 0.0).rg;      // r in sight, g seen before
  float n = N(vec3(p.x + uWind.x * 2.0, uT * 0.6, p.z) * 0.012).r;
  float a = smoothstep(0.2, 0.8, m.r), b = smoothstep(0.2, 0.8, m.g);
  T = vec3(mix(mix(0.0, SLIDER, b), 1.0, a));
  I = mix(vec3(0.045, 0.06, 0.075) + n * 0.10, vec3(0.03, 0.04, 0.05), b) * (1.0 - T) / uFw.w * 1.6;` },
/* ---------- nature ---------- */
{ id: 'radi', g: 'Real fogs', n: 'Ground fog at dawn', c: 4, k: 'March, 44 steps', d: 'On a clear still night the land cools and chills the air above it. Shallow, silky, and gone soon after sunrise.', v: V.bay, p: ['Steps', 12, 90, 44, 1, ''], e: { sun: 5, az: 24, vis: 90, h: 4.5, wind: 1 }, run: { half: 1, ta: 1 }, m: { DENS: 1, STEPS: 'SLIDER', RANGE: '600.0', TOP: '(HGT * 5.0)', EXPO: 1, JIT: 'jit()', SHADOW: 1, ALBEDO: '1.0' } },
{ id: 'bank', g: 'Real fogs', n: 'Sea fog rolling in', c: 5, k: 'March, 56 steps', d: 'Warm wet air slides over cold water and turns to a wall of fog. It moves as a front and swallows the lighthouse.', v: [-40, 12, 62, 46, 3, 1], p: ['Steps', 16, 110, 56, 1, ''], e: { sun: 18, az: -60, vis: 170, h: 20, wind: 5 }, run: { half: 1, ta: 1 }, m: { DENS: 6, STEPS: 'SLIDER', RANGE: '420.0', TOP: '64.0', JIT: 'jit()', SELF: '0.8', ALBEDO: '1.0' } },
{ id: 'steam', g: 'Real fogs', n: 'Steam fog', c: 4, k: 'March, 56 steps', d: 'Freezing air over warmer water. Wisps rise, twist and vanish. Also called sea smoke.', v: [14, 2.4, 44, 16, 1.5], p: ['Steps', 16, 110, 56, 1, ''], e: { sun: 7, az: 70, vis: 240, h: 14, wind: 2 }, run: { half: 1, ta: 1 }, m: { DENS: 7, STEPS: 'SLIDER', RANGE: '300.0', TOP: '30.0', EXPO: 1, JIT: 'jit()', SHADOW: 1, ALBEDO: '1.0' } },
{ id: 'valley', g: 'Real fogs', n: 'Valley fog from above', c: 5, k: 'March, 48 steps', d: 'Cold air drains into the valley and fills it to a level top. Hills and the viaduct stand out like islands.', v: [-20, 104, 200, 2, -13, 1], p: ['Steps', 16, 100, 48, 1, ''], e: { sun: 9, az: 72, vis: 200, h: 24, wind: 3 }, run: { half: 1, ta: 1 }, m: { DENS: 8, STEPS: 'SLIDER', RANGE: '1400.0', TOP: '(HGT + 22.0)', EXPO: 1, JIT: 'jit()', SELF: '0.8', TAIL: 1, ALBEDO: '1.0' } },
{ id: 'cap', g: 'Real fogs', n: 'Hill fog', c: 4, k: 'March, 40 steps', d: 'Air pushed up a slope cools until it turns to cloud. From below, the hills lose their tops.', v: [10, 6, 20, -10, 8], p: ['Steps', 12, 90, 40, 1, ''], e: { sun: 22, az: 90, vis: 330, h: 44, wind: 5 }, run: { half: 1, ta: 1 }, m: { DENS: 9, STEPS: 'SLIDER', RANGE: '1500.0', TOP: '260.0', FLOOR: 'max(HGT - 32.0, 0.0)', JIT: 'jit()', ALBEDO: '1.0' } },
{ id: 'smog', g: 'Real fogs', n: 'Smog', c: 3, k: 'March, 28 steps', d: 'Smoke under a lid of warm air. It soaks up blue light as well as scattering it, so it goes brown.', v: V.over, p: ['Steps', 8, 64, 28, 1, ''], e: { sun: 15, az: 50, vis: 700, h: 62 }, run: { half: 1, ta: 1 }, m: { DENS: 10, STEPS: 'SLIDER', RANGE: '1800.0', TOP: '(HGT * 1.6)', JIT: 'jit()', ALBEDO: 'vec3(0.86, 0.66, 0.40)' } },
/* ---------- Unreal ----------
   x: extra settings, named as in Unreal. [id, name, min, max, start, step, unit] or [id, name, '#colour']. They reach the shader as X_<ID>. */
{ id: 'ueheight', g: 'Unreal fog', n: 'Height fog, every setting', c: 1, k: 'Exact', d: "Unreal's Exponential Height Fog with all its settings, in Unreal's own units. Two layers, sun glow, sky-map colour, and start, end and cut-off distances.", v: V.high, p: ['Fog density', 0, 0.5, 0.16, 0.01, ''], e: { sun: 11, az: 30 },
  x: [['FAL', 'Fog height falloff', 0.02, 2, 0.4, 0.02, ''], ['D2', 'Second fog density', 0, 0.3, 0.02, 0.005, ''], ['F2', 'Second height falloff', 0.01, 1, 0.06, 0.01, ''], ['O2', 'Second height offset', -20, 80, 0, 1, 'm'], ['COL', 'Fog inscattering colour', '#000000'], ['SKY', 'Sky contribution', 0, 2, 1, 0.05, ''], ['MAX', 'Fog max opacity', 0, 1, 1, 0.01, ''], ['ST', 'Start distance', 0, 400, 0, 5, 'm'], ['EN', 'End distance (0 off)', 0, 1500, 0, 10, 'm'], ['CUT', 'Fog cutoff distance (0 off)', 0, 3000, 0, 20, 'm'], ['DEX', 'Directional exponent', 2, 64, 6, 1, ''], ['DST', 'Directional start distance', 0, 800, 60, 10, 'm'], ['DCO', 'Directional colour', '#ffd9a8'], ['CUB', 'Inscattering cubemap', 0, 1, 0, 0.05, ''], ['CFU', 'Cubemap fully directional at', 100, 4000, 1200, 50, 'm'], ['CNO', 'Cubemap average until', 0, 1000, 100, 10, 'm'], ['CRO', 'Sky capture roughness', 0, 1, 0.1, 0.05, ''], ['CAN', 'Cubemap angle', -180, 180, 0, 5, '°'], ['CTI', 'Inscattering texture tint', '#ffffff']], f: `
  if (X_CUT > 0.0 && t > X_CUT) return;                              // cutoff: leave far things and the sky alone
  if (X_EN > 0.0) t = min(t, X_EN / max(length(rd.xz), 0.001));      // end distance is measured flat
  float k = 0.1 * 0.6931;                                            // Unreal units to one per metre
  float s = X_ST, y = ro.y + rd.y * s, l = max(t - s, 0.0);
  float od = SLIDER * k * hInt(y, rd.y, l, 1.0 / (X_FAL * k)) + X_D2 * k * hInt(max(y - X_O2, 0.0), rd.y, l, 1.0 / (X_F2 * k));
  float f = max(exp(-od), 1.0 - X_MAX);
  vec3 c = X_COL / uFw.w + uFogA.rgb * X_SKY;
  vec3 up = normalize(vec3(rd.x, 0.15 + 0.5 * X_CRO, rd.z));         // blurry and sharp looks at the sky
  float ca = radians(X_CAN); mat2 cr = mat2(cos(ca), sin(ca), -sin(ca), cos(ca)); up.xz = cr * up.xz; vec3 rq = rd; rq.xz = cr * rq.xz;
  vec3 cube = X_CTI * mix(mix(uFogA.rgb, skyCol(up), 0.4), skyCol(mix(rq, up, X_CRO)), smoothstep(X_CNO, max(X_CFU, X_CNO + 1.0), t));
  c = mix(c, cube, X_CUB);
  float od2 = od * max(t - max(X_DST, s), 0.0) / max(l, 0.001);      // sun glow has its own start
  vec3 dir = X_DCO * uKeyE.rgb * 0.30 * pow(max(dot(rd, uKey.xyz), 0.0), X_DEX) * (1.0 - X_CUB);
  T = vec3(f); I = c * (1.0 - f) + dir * (1.0 - max(exp(-od2), 1.0 - X_MAX));` },
{ id: 'uevol', g: 'Unreal fog', n: 'Volumetric fog, every setting', c: 4, k: '3D grid', d: "Unreal's Volumetric Fog with all its settings. The grid only reaches the view distance; past that, plain height fog takes over. Pull the slider down to see the join.", v: V.lamps, p: ['View distance', 10, 600, 300, 10, 'm'], e: { sun: 3, az: 16, vis: 230, h: 26, pat: 0.4 }, run: { froxel: { DENS: 0, FTA: 1, FULL: 1, DMUL: '1.0' }, baked: 1 },
  x: [['VG', 'Scattering distribution', -0.9, 0.9, 0.5, 0.05, ''], ['VAL', 'Albedo', '#ffffff'], ['VEM', 'Emissive', '#1fd6c4'], ['VES', 'Emissive strength', 0, 3, 0, 0.05, ''], ['VEX', 'Extinction scale', 0.1, 5, 1, 0.05, ''], ['VST', 'Start distance', 0, 100, 0, 1, 'm'], ['VNF', 'Near fade in distance', 0, 100, 0, 1, 'm'], ['VSL', 'Static lighting scattering', 0, 5, 1, 0.1, ''], ['VSU', 'Sun scattering intensity', 0, 5, 1, 0.1, ''], ['VLA', 'Lamp scattering intensity', 0, 5, 1.5, 0.1, ''], ['OVR', 'Override light colours', 0, 1, 0, 1, 'sw'], ['OVC', 'Override: fog colour', '#8aa0b8'], ['OVD', 'Override: sun colour', '#ff9a5c'], ['GPX', 'Grid pixel size', 5, 32, 8, 1, 'px'], ['GSP', 'First slice at', 0.2, 10, 0.8, 0.1, 'm'], ['HWT', 'History weight', 0, 0.97, 0.92, 0.01, '']] },
{ id: 'uelocal', g: 'Unreal fog', n: 'Local volumes, every setting', c: 2, k: 'Exact', d: "Unreal's Local Fog Volume. A soft ball and a height fade are solved separately, then multiplied, which gives soft edges and ground-hugging mist together.", v: V.bay, p: ['Radial density', 0, 12, 5, 0.1, ''], e: { sun: 14 }, run: { vols: 5 },
  x: [['HD', 'Height fog density', 0, 12, 6, 0.1, ''], ['HF', 'Height fog falloff', 1, 20, 3, 0.1, ''], ['HO', 'Height fog offset', -1, 1, 0, 0.02, ''], ['PG', 'Scattering distribution', 0, 0.95, 0.2, 0.01, ''], ['AL', 'Fog albedo', '#ffffff'], ['EM', 'Fog emissive', '#000000'], ['SD', 'Start distance', 0, 200, 10, 1, 'm'], ['PRI', 'Middle volume sort priority', -10, 10, 0, 1, '']], f: `
  float od = SIG * 0.15 * hInt(ro.y, rd.y, t, HGT); cover(lit(rd), 1.0 - exp(-od), I, T);     // height fog first
  vec3 S = X_AL * (uFogA.rgb + uKeyE.rgb * (min(hg(dot(rd, uKey.xyz), X_PG), 1.2) + 0.03)) + X_EM * 1.4 / uFw.w;
  for (int i = 0; i < 5; i++) {                                                               // then the volumes, far to near
    float a = lfvCover(ro, rd, t, uVol[i], SLIDER, X_HD, X_HF, X_HO) * smoothstep(X_SD, X_SD + 8.0, length(uVol[i].xyz - ro));
    I = I * (1.0 - a) + S * a; T *= 1.0 - a;
  }`, lfv: 1 },
{ id: 'uetile', g: 'Unreal fog', n: '32 volumes, sorted into tiles', c: 2, k: 'Exact + tiles', d: 'The screen is cut into tiles, and each tile lists only the volumes that touch it. Switch the tiles on: blue is one volume, red is many.', v: [10, 40, 60, 6, -17, 1], p: ['Show tiles', 0, 1, 0, 1, 'sw'], e: { sun: 14, az: 70 }, run: { vols: 32, tile: 1 }, lfv: 1, f: `
  uint m = texelFetch(uTile, ivec2(gPx / uVolN.y), 0).r; float n = 0.0;      // bit i is set if volume i touches this tile
  vec3 S = uFogA.rgb + uKeyE.rgb * (min(hg(dot(rd, uKey.xyz), 0.3), 1.2) * 0.6 + 0.03);
  for (int i = 0; i < 32; i++) {
    if (((m >> uint(i)) & 1u) == 0u) continue;
    n += 1.0; float a = lfvCover(ro, rd, t, uVol[i], 1.8, 2.4, 3.0, 0.0); I = I * (1.0 - a) + S * a; T *= 1.0 - a;
  }
  if (SLIDER > 0.5) { vec3 h = mix(vec3(0.05, 0.25, 0.9), vec3(0.95, 0.12, 0.05), sat((n - 1.0) / 8.0)); vec2 e = fract(gPx / uVolN.y); float a = n > 0.0 ? 0.45 : 0.0; if (min(e.x, e.y) < 0.03) a = 0.6; I = I * (1.0 - a) + h * a / uFw.w; T *= 1.0 - a; }` },
{ id: 'uegrid', g: 'Unreal fog', n: 'Local volumes in the grid', c: 3, k: '3D grid', d: 'With volumetric fog on, Unreal pours the same balls into the 3D grid. Now they take shadows and lamp light, but only as far as the grid reaches.', v: V.bay, p: ['Density', 0.3, 3, 1, 0.1, '×'], e: { sun: 12, az: 50, h: 20 }, run: { vols: 5, froxel: { DENS: 11, FTA: 1, LAMPS: 1 } } },
{ id: 'socc', g: 'Unreal fog', n: 'Light shaft occlusion', c: 2, k: 'Radial blur', d: 'Near things make a dark mask, which is smeared away from the sun and used to dim the fog. Shadows do the work here, where screen-space rays add light.', v: V.arch, p: ['Mask darkness', 0, 1, 0.05, 0.05, ''], e: { sun: 16, az: 5, vis: 480, h: 60, g: 0.55 }, run: { occ: 1 }, x: [['ODR', 'Occlusion depth range', 40, 2000, 400, 10, 'm']], f: `
  // uMisc: 1 where the sky is open, smeared away from the sun
  float m = mix(1.0, textureLod(uMisc, gPx * uTg.zw, 0.0).r, uSunS.z);
  float od = SIG * hInt(ro.y, rd.y, t, HGT);
  vec3 c = uFogA.rgb * mix(0.4, 1.0, m) + uKeyE.rgb * phK(dot(rd, uKey.xyz)) * 0.7 * mix(SLIDER, 1.0, m);
  cover(c, 1.0 - exp(-od), I, T);` },
{ id: 'emis', g: 'Unreal fog', n: 'Glowing fog', c: 4, k: 'March, 36 steps', d: 'Fog that gives off its own light. Unreal calls it emissive. Good for magic, toxic gas and neon haze. Pick its colour in the settings.', v: V.wood, p: ['Glow', 0, 3, 1, 0.05, ''], e: { sun: -15, vis: 90, h: 5, wind: 3 }, run: { half: 1, ta: 1 }, x: [['EMC', 'Emissive', '#1fd6a4']], m: { DENS: 1, STEPS: '36', RANGE: '260.0', EXPO: 1, JIT: 'jit()', EMIS: '(0.5 / uFw.w)', ALBEDO: '1.0' } },
{ id: 'spots', g: 'Unreal fog', n: 'Lamp that casts shadows', c: 4, k: 'March + shadow map', d: 'A spotlight with its own shadow map, so every trunk cuts a dark blade through the fog. Unreal calls it Cast Volumetric Shadow, and says it costs about three times as much.', v: V.wood, p: ['Shadows', 0, 1, 1, 1, 'sw'], e: { sun: -16, vis: 200, h: 40, pat: 0.4 }, run: { half: 1, ta: 1, spot: 1 }, dens: 0, f: `
  vec3 L = uSpP.xyz, D = uSpD.xyz; float od = SIG * hInt(ro.y, rd.y, t, HGT); cover(lit(rd), 1.0 - exp(-od), I, T);
  float e = min(t, 120.0), ds = e / 44.0, j = jit();
  for (int i = 0; i < 44; i++) {
    float x = (float(i) + j) * ds; vec3 p = ro + rd * x, v = p - L; float l = length(v), a = dot(v / l, D); if (a < 0.62) continue;
    vec4 q = uSpM * vec4(p, 1.0); vec3 s = q.xyz / q.w * 0.5 + 0.5;
    float w = SLIDER > 0.5 ? textureLod(uSpS, vec3(s.xy, s.z - 0.0004), 0.0) : 1.0;            // is a tree in the way?
    I += vec3(1.0, 0.90, 0.72) * w * smoothstep(0.62, 0.74, a) * 260.0 / (l * l + 30.0) * (hg(dot(rd, -v / l) , 0.55) * 2.0 + 0.12) * dens(p) * ds * exp(-SIG * x) * uTw.z;
  }` },
{ id: 'ies', g: 'Unreal fog', n: 'Real lamp profiles', c: 4, k: 'March + profile', d: 'Lamp makers publish how bright a lamp is at each angle, called an IES profile. Fog makes the shape visible. Unreal added this for fog in 5.8.', v: V.lamps, p: ['Profile', 0, 3, 1, 1, 'ies'], e: { sun: -15, vis: 190, h: 34 }, run: { half: 1, ta: 1 }, dens: 0, f: `
  // brightness every 10 degrees, from straight down to straight up: bulb, street lamp, narrow downlight, up and down
  const float P[76] = float[76](1., 1., 1., 1., 1., 1., 1., 1., 1., 1., 1., 1., 1., 1., 1., 1., 1., 1., 1.,
    1.1, 1.2, 1.3, 1.6, 2.1, 2.9, 3.6, 2.6, .5, .05, 0., 0., 0., 0., 0., 0., 0., 0., 0.,
    9., 6.5, 2.4, .5, .12, .05, .02, 0., 0., 0., 0., 0., 0., 0., 0., 0., 0., 0., 0.,
    3.6, 2.8, 1.2, .3, .08, .02, 0., 0., 0., 0., 0., 0., .02, .08, .3, 1.2, 2.8, 3.8, 4.2);
  float od = SIG * hInt(ro.y, rd.y, t, HGT); cover(lit(rd), 1.0 - exp(-od), I, T);
  float j = jit();
  for (int i = 0; i < 12; i++) {
    vec3 l = uLampP[i].xyz - ro; float m = dot(l, rd), D = sqrt(max(dot(l, l) - m * m, 0.02)), a = atan(-m / D), b = atan((t - m) / D);
    for (int k = 0; k < 4; k++) {
      float x = m + D * tan(mix(a, b, (float(k) + j) / 4.0)); vec3 p = ro + rd * x, v = normalize(p - uLampP[i].xyz);
      float g = acos(clamp(-v.y, -1.0, 1.0)) * 5.7296; int n = int(min(g, 17.0)), o = int(SLIDER) * 19; float c = mix(P[o + n], P[o + n + 1], min(g, 18.0) - float(n));
      I += LAMPC * uLampP[i].w * c * dens(p) * (b - a) / D / 4.0 * exp(-SIG * x) * 0.55 * uTw.z;
    }
  }` },
{ id: 'rect', g: 'Unreal fog', n: 'Glowing panel', c: 3, k: 'March, 32 steps', d: 'A flat light, like a screen or a shop window. Each step picks a random spot on the panel, so the glow has soft, wide edges. Barn doors narrow it.', v: [2, 3.6, 34, -4, 3], p: ['Barn doors', 0, 80, 0, 1, '°'], e: { sun: -15, vis: 150, h: 34 }, run: { half: 1, ta: 1, conv: 1 }, dens: 0, x: [['RCO', 'Panel colour', '#ff4fa0']], f: `
  vec3 C = vec3(-8.0, 5.0, -4.0), N0 = normalize(vec3(0.75, 0.0, 0.66)), X = vec3(-N0.z, 0.0, N0.x), Y = vec3(0.0, 1.0, 0.0); vec2 S = vec2(4.5, 2.4);
  float h = dot(C - ro, N0) / dot(rd, N0); vec3 q = ro + rd * h - C; bool on = h > 0.0 && h < t && abs(dot(q, X)) < S.x && abs(q.y) < S.y; if (on) t = h;    // the ray hits the panel
  float od = SIG * hInt(ro.y, rd.y, t, HGT); cover(lit(rd), 1.0 - exp(-od), I, T);
  if (on) { I += T * X_RCO * 7.0 / uFw.w * step(0.0, -dot(rd, N0)); T = vec3(0.0); }
  float e = min(t, 90.0), ds = e / 32.0, j = jit();
  for (int i = 0; i < 32; i++) {
    float x = (float(i) + j) * ds; vec3 p = ro + rd * x, s = C + X * S.x * (rnd(float(i)) * 2.0 - 1.0) + Y * S.y * (rnd(float(i) + 40.0) * 2.0 - 1.0), v = p - s; float l2 = dot(v, v) + 0.3, c = dot(v, N0) / sqrt(l2);
    c *= smoothstep(-0.02, 0.10, c - sin(radians(SLIDER)));                                                     // barn doors
    I += X_RCO * max(c, 0.0) * 22.0 / uFw.w * 6.0 / l2 * dens(p) * ds * exp(-SIG * x);
  }` },
{ id: 'skyocc', g: 'Unreal fog', n: 'Sky light that gets blocked', c: 4, k: 'March + map from above', d: 'Trees and arches hide part of the sky, so the fog under them is darker. Unreal does this with distance fields; here it uses a height map seen from above.', v: [-126, 3, -203, -36, 5], p: ['Occlusion', 0, 1, 1, 0.05, ''], e: { sun: -3.4, az: 150, vis: 100, h: 45, g: 0.1 }, run: { half: 1, ta: 1, top: 1 }, m: { DENS: 0, STEPS: '28', RANGE: '260.0', EXPO: 1, JIT: 'jit()', SHADOW: 1, SKYOCC: 1, TAIL: 1, ALBEDO: '1.0' } },
{ id: 'lumen', g: 'Unreal fog', n: 'Light bounced off the ground', c: 4, k: 'March + map from above', d: 'Sunlight hits grass, sand and roofs and tints the fog above them. Unreal gets this from Lumen; here the lit land is drawn from above and blurred.', v: [-60, 7, 34, -58, -4], p: ['Bounce', 0, 6, 2.5, 0.1, '×'], e: { sun: 42, az: 60, vis: 150, h: 16 }, run: { half: 1, ta: 1, top: 1 }, m: { DENS: 0, STEPS: '28', RANGE: '300.0', EXPO: 1, JIT: 'jit()', SHADOW: 1, BOUNCE: 1, TAIL: 1, ALBEDO: '1.0' } },
{ id: 'baked', g: 'Unreal fog', n: 'Baked light in fog', c: 3, k: 'March + light grid', d: 'Light from every window and lamp is worked out once and stored in a coarse 3D grid, then the fog just reads it. Unreal calls this a volumetric lightmap.', v: [-56, 6, 38, -44, -3], p: ['Static light', 0, 5, 2, 0.1, '×'], e: { sun: -9, vis: 170, h: 22 }, run: { half: 1, ta: 1, baked: 1 }, m: { DENS: 0, STEPS: '32', RANGE: '260.0', EXPO: 1, JIT: 'jit()', BAKED: 1, TAIL: 1, ALBEDO: '1.0' } },
{ id: 'sparks', g: 'Unreal fog', n: 'Particle lights', c: 4, k: '3D grid', d: 'Each drifting spark is also a tiny light, added to the grid. Unreal lets Niagara particles do this.', v: V.bay, p: ['Density', 0.3, 4, 1.2, 0.1, '×'], e: { sun: -15, vis: 130, h: 24 }, run: { froxel: { DENS: 0, FTA: 1, SPARKS: 1 }, cards: 'sparks' } },
{ id: 'cloudsh', g: 'Unreal fog', n: 'Cloud shadows in fog', c: 4, k: 'March, 36 steps', d: 'Clouds you cannot see from here let the sun through in places, so wide soft beams sweep over the bay with the wind.', v: V.high, p: ['Cloud cover', 0, 1, 1, 0.05, ''], e: { sun: 34, az: 24, vis: 620, h: 90, wind: 6, g: 0.62 }, run: { half: 1, ta: 1 }, comp: 'cloud', m: { DENS: 0, STEPS: '36', RANGE: '900.0', JIT: 'jit()', SHADOW: 1, CLOUDS: 1, TAIL: 1, ALBEDO: '1.0' } },
{ id: 'svt', g: 'Unreal fog', n: 'Stored fog in sparse blocks', c: 4, k: 'March + block map', d: 'A recorded 3D fog cloud. Empty space is not stored: a small map points to the blocks that hold something. Unreal calls these sparse volume textures.', v: V.bay, p: ['Show blocks', 0, 1, 0, 1, 'sw'], e: { sun: 18, az: 80 }, run: { half: 1, ta: 1, svt: 1 }, f: `
  float od = SIG * 0.12 * hInt(ro.y, rd.y, t, HGT); cover(lit(rd), 1.0 - exp(-od), I, T);
  vec3 A = vec3(-34.0, 0.0, -112.0), B = vec3(80.0, 38.0, 76.0), m = 1.0 / rd, a = (A - ro) * m, b = (A + B - ro) * m, lo = min(a, b), hi = max(a, b);
  float n = max(max(max(lo.x, lo.y), lo.z), 0.0), f = min(min(min(hi.x, hi.y), hi.z), t); if (f <= n) return;
  vec3 sun = uKeyE.rgb * phK(dot(rd, uKey.xyz)); float ds = (f - n) / 44.0, j = jit(), Tr = 1.0; vec3 S = vec3(0.0);
  for (int i = 0; i < 44; i++) {
    vec3 u = (ro + rd * (n + (float(i) + j) * ds) - A) / B; vec4 pg = svtPage(u);
    if (pg.a < 0.5) continue;                                              // empty block: nothing to read
    float d = svtRead(u) * 0.55; if (SLIDER > 0.5) { vec3 e = abs(fract(u * vec3(8.0, 4.0, 8.0)) - 0.5); d += 0.03; S += Tr * vec3(0.9, 0.25, 0.1) / uFw.w * 0.05 * step(0.46, max(max(min(e.x, e.y), min(e.y, e.z)), min(e.x, e.z))) * ds; }
    if (d < 0.001) continue;
    float o = 0.0; for (int k = 1; k < 5; k++) o += svtRead(u + uKey.xyz * float(k) * 2.4 / B) * 0.55 * 2.4;       // shade itself
    float q = 1.0 - exp(-d * ds); S += Tr * (uFogA.rgb * mix(0.6, 1.0, exp(-o)) + (sun + uKeyE.rgb * 0.10) * exp(-o)) * q; Tr *= 1.0 - q;
  }
  I = I * Tr + S; T *= Tr;` },
{ id: 'glass', g: 'Unreal fog', n: 'Fog on see-through things', c: 1, k: 'Per corner or pixel', d: 'Glass has no depth in the picture, so it must work out its own fog. The slider goes through none, at the corners only, and at every pixel. Corners go wrong on long sheets.', v: [1, 5, 58, 2, -1], p: ['Fog on glass', 0, 2, 2, 1, 'glass'], e: { sun: 22, az: 130, vis: 190, h: 60 }, run: { glass: 1 }, f: HEXP },
{ id: 'miss', g: 'Unreal fog', n: 'Extra samples for new cells', c: 4, k: '3D grid', d: 'When you turn, cells at the edge have no past to blend with and look grainy. Unreal gives just those cells several samples at once. Watch the edge as the view swings.', v: V.wood, p: ['Samples', 1, 8, 4, 1, ''], e: { sun: 24, az: -42, vis: 190, h: 40, pat: 0.5 }, swing: 60, run: { froxel: { DENS: 0, FTA: 1, MISS: 1, DMUL: '1.0' } } },
/* ---------- other engines and tricks ---------- */
{ id: 'blendv', g: 'Other engines', n: 'Fog boxes that mix', c: 4, k: 'March, 40 steps', d: 'A box can add to the fog around it, multiply it, keep the smaller or larger, replace it, or take it away. Subtract makes a clear pocket, handy for rooms. From Unity and Godot.', v: [-34, 33, 32, 34, -19, 1], p: ['Mix', 0, 5, 5, 1, 'blend'], e: { vis: 75, h: 13, wind: 3, sun: 24, az: 110 }, run: { half: 1, ta: 1 }, m: { DENS: 12, STEPS: '40', RANGE: '260.0', EXPO: 1, JIT: 'jit()', SHADOW: 1, TAIL: 1, ALBEDO: '1.0' } },
{ id: 'extrude', g: 'Other engines', n: 'Light as a solid mesh', c: 4, k: 'Two-sided draw', d: 'The shadow map pushes a flat mesh into the shape of the lit air. Its far sides add light and its near sides take it away, so there is no marching at all. From NVIDIA.', v: V.wood, p: ['Mesh detail', 24, 256, 200, 8, ''], e: { sun: 24, az: -42, vis: 190, h: 40 }, run: { ext: 1 }, f: `
  float sun = phK(dot(rd, uKey.xyz)), F = 1.0 - exp(-SIG * hInt(ro.y, rd.y, t, HGT));
  // the mesh only covers a square around you, so find the part of the ray inside that square
  vec2 o = vec2(dot(ro, uLx.xyz) - uLx.w, dot(ro, uLy.xyz) - uLy.w) / 300.0 - (uLc.xy * 2.0 - 1.0), d = vec2(dot(rd, uLx.xyz), dot(rd, uLy.xyz)) / 300.0, a = (-uLc.z - o) / d, b = (uLc.z - o) / d;
  float n = max(max(min(a.x, b.x), min(a.y, b.y)), 0.0), f = min(min(max(a.x, b.x), max(a.y, b.y)), t), box = 0.0;
  if (f > n) box = exp(-SIG * hInt(ro.y, rd.y, n, HGT)) - exp(-SIG * hInt(ro.y, rd.y, f, HGT));      // that part if all of it were lit
  float lit = f > n ? clamp(texelFetch(uMisc, ivec2(gPx), 0).r, 0.0, box) : 0.0;                      // what the mesh says is lit
  T = vec3(1.0 - F); I = uFogA.rgb * 0.58 * F + uKeyE.rgb * sun * (F - box + lit);` },
{ id: 'beer', g: 'Other engines', n: 'Fog that casts a shadow', c: 4, k: 'March + fog shadow map', d: 'The fog is marched once from the sun and three numbers are kept per spot. Then the fog shades itself and darkens the water below without a second march. New engines keep more numbers, called moments.', v: [-30, 30, 10, 22, -16, 1], p: ['Shadow', 0, 2.5, 1.2, 0.1, '×'], e: { sun: 38, az: 60 }, run: { half: 1, ta: 1, svt: 1, beer: 1 }, comp: 'beer', f: `
  float od = SIG * 0.12 * hInt(ro.y, rd.y, t, HGT); cover(lit(rd), 1.0 - exp(-od), I, T);
  float n, f; if (!svtBox(ro, rd, t, n, f)) return;
  vec3 sun = uKeyE.rgb * (phK(dot(rd, uKey.xyz)) + 0.10), S = vec3(0.0); float ds = (f - n) / 48.0, j = jit(), Tr = 1.0;
  for (int i = 0; i < 48; i++) {
    vec3 p = ro + rd * (n + (float(i) + j) * ds); float d = svtRead((p - SVT_A) / SVT_B) * 0.55; if (d < 0.001) continue;
    float s = exp(-beerOD(p) * SLIDER), q = 1.0 - exp(-d * ds);                  // one lookup, not a march to the sun
    S += Tr * (uFogA.rgb * mix(0.5, 1.0, s) + sun * s) * q; Tr *= 1.0 - q;
  }
  I = I * Tr + S; T *= Tr;` },
{ id: 'rate', g: 'Other engines', n: 'Light less often when thick', c: 4, k: 'March, 64 steps', d: 'Deep inside thick fog you barely see each step, so work out its light every few steps instead. A trick from the volume renderer in 007 First Light.', v: V.bay, p: ['Light every', 1, 12, 4, 1, ''], e: { sun: 18, az: 80 }, run: { half: 1, ta: 1, svt: 1 }, f: `
  float od = SIG * 0.12 * hInt(ro.y, rd.y, t, HGT); cover(lit(rd), 1.0 - exp(-od), I, T);
  float n, f; if (!svtBox(ro, rd, t, n, f)) return;
  vec3 sun = uKeyE.rgb * (phK(dot(rd, uKey.xyz)) + 0.10), S = vec3(0.0); float ds = (f - n) / 64.0, j = jit(), Tr = 1.0, L = 1.0; int wait = 0;
  for (int i = 0; i < 64; i++) {
    vec3 u = (ro + rd * (n + (float(i) + j) * ds) - SVT_A) / SVT_B; float d = svtRead(u) * 0.55; if (d < 0.001) { wait = 0; continue; }
    if (wait-- <= 0) {                                                           // time for a fresh look at the sun
      float o = 0.0; for (int k = 1; k < 6; k++) o += svtRead(u + uKey.xyz * float(k) * 2.2 / SVT_B) * 1.2; L = exp(-o);
      wait = Tr > 0.6 ? 0 : Tr > 0.3 ? int(SLIDER * 0.5) : int(SLIDER) - 1;      // full, half, then lowest rate
    }
    float q = 1.0 - exp(-d * ds); S += Tr * (uFogA.rgb * mix(0.55, 1.0, L) + sun * L) * q; Tr *= 1.0 - q; if (Tr < 0.01) break;
  }
  I = I * Tr + S; T *= Tr;` },
{ id: 'hybrid', g: 'Other engines', n: 'Grid near, march far', c: 4, k: '3D grid + march', d: 'The fog grid covers what is close, then a cheap march with long steps carries the same fog to the horizon. Open-world games need this, since a grid runs out.', v: V.high, p: ['Grid reach', 15, 300, 90, 5, 'm'], e: { vis: 210, h: 15, sun: 13, az: 50, wind: 4 }, run: { froxel: { DENS: 1, FTA: 1, FARMARCH: 1, DMUL: '1.0' }, ta: 1, half: 1 } },
{ id: 'seep', g: 'Other engines', n: 'Light that seeps through fog', c: 4, k: '3D grid + spreading', d: 'Lit cells pass some light to their neighbours, a little further each frame. Shadows inside thick fog fill with a soft glow, as they do in real life.', v: V.wood, p: ['Spread light', 0, 3, 1.2, 0.1, '×'], e: { sun: 24, az: -42, vis: 210, h: 40, g: 0.6 }, run: { voxel: 1, seep: 1, half: 1, ta: 1 } },
{ id: 'torch', g: 'Other engines', n: 'Fast lights leave trails', c: 3, k: '3D grid', d: 'Grids that lean on past frames smear a light that moves quickly. Turn the memory down and the trail goes, but grain comes back. Both Epic and Godot warn about this.', v: [2, 7, 56, 6, -3], p: ['Memory', 0, 0.97, 0.94, 0.01, ''], e: { sun: -15, vis: 120, h: 34 }, run: { froxel: { DENS: 0, FTA: 1, TORCH: 1, DMUL: '1.0' } } },
{ id: 'skip', g: 'Other engines', n: 'Jump straight to the fog', c: 3, k: 'Sphere tracing', d: 'A distance field says how far away the nearest fog is, so a ray leaps across empty air and only slows down inside. Show steps: dark is few, bright is many.', v: V.bay, p: ['Show steps', 0, 1, 0, 1, 'sw'], e: { sun: 16, az: 60, h: 40 }, run: { half: 1, ta: 1 }, f: `
  float x = jit() * 0.8, Tr = 1.0, n = 0.0; vec3 sun = uKeyE.rgb * (phK(dot(rd, uKey.xyz)) + 0.06), S = vec3(0.0);
  for (int i = 0; i < 70 && x < min(t, 260.0) && Tr > 0.01; i++) {
    vec3 p = ro + rd * x; n += 1.0; float d = 1e5;
    for (int k = 0; k < 7; k++) { float a = float(k); vec3 c = vec3(-42.0 + 17.0 * a, 7.0 + 4.0 * sin(a * 2.1 + uT * 0.3), -48.0 - 22.0 * mod(a * 1.7, 2.0)); float q = length(p - c) - 7.0 - 2.0 * mod(a, 2.0), h = sat(0.5 + 0.5 * (d - q) / 5.0); d = mix(d, q, h) - 5.0 * h * (1.0 - h); }
    if (d > 2.6) { x += d - 2.0; continue; }                                      // nothing within d metres: leap
    float g = SIG * 22.0 * smoothstep(0.5, -2.5, d + (N(p * 0.05 + uT * 0.01).r - 0.5) * 4.0), ds = 1.1, q = 1.0 - exp(-g * ds);
    S += Tr * (uFogA.rgb + sun * smoothstep(-9.0, 1.0, d + dot(p - ro, uKey.xyz) * 0.0)) * q; Tr *= 1.0 - q; x += ds;
  }
  I = S; T = vec3(Tr); if (SLIDER > 0.5) { I = vec3(0.2, 0.75, 1.0) * pow(n / 70.0, 1.2) * 2.2 / uFw.w; T = vec3(0.12); }` },
{ id: 'checker', g: 'Other engines', n: 'A quarter of the pixels', c: 2, k: 'March, taking turns', d: 'Only one pixel in every block of four does the march each frame. The other three reuse what they had, moved to match the camera. Four times cheaper, slower to react.', v: V.wood, p: ['Steps', 8, 64, 30, 1, ''], e: { sun: 24, az: -42, vis: 190, h: 40 }, run: { half: 1, ta: 1, turn: 1 }, m: { DENS: 0, STEPS: 'SLIDER', RANGE: '420.0', EXPO: 1, JIT: 'jit()', SHADOW: 1, TAIL: 1, ALBEDO: '1.0' } },
{ id: 'oit', g: 'Other engines', n: 'Particles in any order', c: 3, k: 'Weighted blending', d: 'See-through puffs should be drawn far to near. Weighted blending drops the sorting and gets close. The slider compares unsorted, weighted and sorted.', v: V.bay, p: ['Method', 0, 2, 1, 1, 'oit'], e: { vis: 1500, wind: 4, sun: 20, az: 80 }, run: { cards: 'oit' }, f: HEXP },
{ id: 'flow', g: 'Other engines', n: 'Fog on a flow map', c: 4, k: 'March, 40 steps', d: 'Noise slides along a stored wind that bends round the hills. Two copies take turns fading out, so it never stretches too far. Looks like a simulation for a fraction of the cost.', v: V.high, p: ['Flow', 0, 3, 1, 0.1, '×'], e: { vis: 80, h: 13, sun: 13, az: 70 }, run: { half: 1, ta: 1 }, m: { DENS: 13, STEPS: '40', RANGE: '1000.0', TOP: '(HGT * 3.2)', JIT: 'jit()', SHADOW: 1, ALBEDO: '1.0' } },
{ id: 'leaves', g: 'Other engines', n: 'Sun through leaves', c: 4, k: 'March, 36 steps', d: 'A moving pattern of holes sits in front of the sun, so thin beams flicker in the fog with no leaves in the scene. Unreal calls this a light function on the sun.', v: V.pier, p: ['Hole size', 2, 30, 9, 1, ''], e: { sun: 30, az: 26, vis: 150, h: 50, g: 0.6 }, run: { half: 1, ta: 1 }, m: { DENS: 0, STEPS: '36', RANGE: '240.0', EXPO: 1, JIT: 'jit()', SHADOW: 1, LEAVES: 1, TAIL: 1, ALBEDO: '1.0' } },
{ id: 'motes', g: 'Other engines', n: 'Dust in the beams', c: 3, k: 'March + specks', d: 'Hundreds of tiny specks drift around you and light up only where the sun reaches them. Cheap, and it makes shafts feel close enough to touch.', v: V.wood, p: ['Specks', 100, 1500, 700, 50, ''], e: { sun: 24, az: -42, vis: 260, h: 40 }, run: { half: 1, ta: 1, cards: 'motes' }, m: { DENS: 0, STEPS: '24', RANGE: '420.0', EXPO: 1, JIT: 'jit()', SHADOW: 1, TAIL: 1, ALBEDO: '1.0' } },
{ id: 'uwater', g: 'Other engines', n: 'Underwater fog', c: 3, k: 'March, 24 steps', d: 'Water is thick fog that eats red first, then green. Sunlight comes down in dancing shafts, and the sky shrinks to a bright round window overhead.', v: [2.4, -2.5, 34, 10, 24, 1], under: 1, p: ['Murk', 0.3, 4, 1, 0.1, '×'], e: { sun: 52, az: 24, wind: 2 }, run: { half: 1, ta: 1 }, f: `
  if (ro.y > -0.05) { cover(lit(rd), 1.0 - exp(-SIG * hInt(ro.y, rd.y, t, HGT)), I, T); return; }    // you came up for air
  vec3 a = vec3(0.30, 0.085, 0.075) * SLIDER, L = refract(-uKey.xyz, vec3(0.0, 1.0, 0.0), 0.75);       // loss per metre, and the sun bent by the surface
  float ts = rd.y > 1e-4 ? -ro.y / rd.y : 1e5; bool top = ts < t + 0.3; vec3 c = vec3(0.0); if (top) { t = ts;
    vec2 q = ro.xz + rd.xz * ts; vec2 w = (N(vec3(q * 0.09, uT * 0.06)).rb - 0.5) * 0.5; float up = clamp(rd.y + w.x * 0.35, 0.0, 1.0), win = smoothstep(0.63, 0.70, up);   // beyond 49 degrees the surface is a mirror
    vec3 r = refract(rd, normalize(vec3(w.x * 0.3, -1.0, w.y * 0.3)), 1.333); c = mix(vec3(0.02, 0.10, 0.11) * uAmb.rgb, skyCol(r) + uKeyE.rgb * pow(max(dot(r, uKey.xyz), 0.0), 60.0), win); }
  T = exp(-a * t); vec3 deep = vec3(0.05, 0.42, 0.46) * uAmb.rgb * 0.40; float ds = min(t, 40.0) / 24.0, j = jit();
  for (int i = 0; i < 24; i++) {
    float x = (float(i) + j) * ds; vec3 p = ro + rd * x; vec2 s = p.xz - L.xz * (p.y / min(L.y, -0.2));        // where this light crossed the surface
    float k = N(vec3(s * 0.13, uT * 0.05)).r * 0.6 + N(vec3(s * 0.31, uT * 0.08)).b * 0.4; k = pow(1.0 - abs(2.0 * k - 1.0), 9.0) * 3.2;
    I += (deep * exp(p.y * 0.30) * 1.3 + uKeyE.rgb * vec3(0.35, 0.95, 0.9) * k * 0.16 * exp(a * p.y * 1.2)) * exp(-a * x) * (a * 0.55 + 0.02) * ds;
  }
  I += deep * (exp(-a * min(t, 40.0)) - T); if (top) { I += c * T; T = vec3(0.0); }` },
];
TECH.forEach((t) => { if (t.idx) t.id = t.idx; });
const PAT_N = ['None', 'Random', 'Bayer', 'Gradient', 'Blue'], PHASE_N = ['Even', 'HG', '2 lobes', 'Schlick', 'Air', 'Droplets'], IES_N = ['Bulb', 'Street', 'Spot', 'Up + down'], GLASS_N = ['None', 'Corner', 'Pixel'], BLEND_N = ['Add', 'Multiply', 'Smaller', 'Larger', 'Replace', 'Subtract'], OIT_N = ['Unsorted', 'Weighted', 'Sorted'];
/* Give each extra setting a place in uX: plain numbers first, four to a slot, then colours. */
for (const t of TECH) if (t.x) { const f = t.x.filter((q) => typeof q[2] !== 'string'), c = t.x.filter((q) => typeof q[2] === 'string'), n = Math.ceil(f.length / 4); t.xm = {}; f.forEach((q, i) => { t.xm[q[0]] = [i >> 2, i & 3]; }); c.forEach((q, i) => { t.xm[q[0]] = [n + i, -1]; }); t.xd = Object.entries(t.xm).map(([k, a]) => `#define X_${k} uX[${a[0]}].${a[1] < 0 ? 'rgb' : 'xyzw'[a[1]]}`).join('\n') + '\n'; }
function techSrc(t) {   // the part that belongs to this technique, as shown by the Code button
  if (t.f) return FN(t.f);
  if (t.m) return Object.entries(t.m).map(([k, v]) => `#define ${k} ${v}`).join('\n') + '\n' + G_MARCH.trim();
  return '';
}
