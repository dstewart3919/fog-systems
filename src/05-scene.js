/* ==================== setup ==================== */
{
'use strict';
const $ = (id) => document.getElementById(id);
const canvas = $('c'), MOBILE = matchMedia('(pointer: coarse)').matches, TEST = /[?&]test\b/.test(location.search), CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;
{ const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=Overpass:wght@400;700;800&display=swap'; document.head.appendChild(l); }
const fail = (m) => { const e = $('err'); e.hidden = false; e.textContent = m; $('load').hidden = true; throw new Error(m); };
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: TEST });
if (!gl) fail('This page needs WebGL 2, which this browser or device does not offer.');
if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) fail('This device cannot draw to high-range pictures, which the fog needs.');
gl.getExtension('OES_texture_float_linear');
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); $('err').hidden = false; $('err').textContent = 'The graphics chip dropped this page. Reload to start again.'; });
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t, sst = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/* ---------------- programs, textures, targets ---------------- */
const UNIT = { uDep: 0, uN: 1, uShad: 2, uHm: 3, uBlue: 4, uScn: 5, uMisc: 6, uFlu: 7, uFow: 8, uFxA: 9, uFxB: 10, uI: 11, uA: 11, uTr: 12, uB: 12, uHI: 13, uHis: 13, uHT: 14, uPre: 14, uRef: 15, uPuffT: 15, uTop: 8, uPro: 9, uTile: 6, uSpS: 7, uPg: 9, uAl: 10, uShR: 12 };
const progs = {};
function prog(key, vs, fs) {
  if (progs[key]) return progs[key];
  const mk = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; };
  const p = gl.createProgram(), a = mk(gl.VERTEX_SHADER, vs), b = mk(gl.FRAGMENT_SHADER, fs); gl.attachShader(p, a); gl.attachShader(p, b); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) fail('Shader ' + key + '\n' + (gl.getShaderInfoLog(a) || '') + (gl.getShaderInfoLog(b) || '') + (gl.getProgramInfoLog(p) || ''));
  gl.useProgram(p); const ub = gl.getUniformBlockIndex(p, 'Frame'); if (ub < 1e6) gl.uniformBlockBinding(p, ub, 0);
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const f = gl.getActiveUniform(p, i), nm = f.name.replace('[0]', ''); const l = gl.getUniformLocation(p, f.name); if (l) { u[nm] = l; if (nm in UNIT) gl.uniform1i(l, UNIT[nm]); } }
  return (progs[key] = { p, u });
}
const post = (key, body, pre = '') => prog(key, VFULL, G_HEAD.replace('precision highp float;', pre + 'precision highp float;') + G_SAMP + body);
const use = (P) => { gl.useProgram(P.p); return P.u; };
const bindT = (name, tex, target = gl.TEXTURE_2D) => { gl.activeTexture(gl.TEXTURE0 + UNIT[name]); gl.bindTexture(target, tex); };
function tex2(w, h, ifmt, fmt, type, filt, data = null, wrap = gl.CLAMP_TO_EDGE, levels = 1) {
  const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + 15); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, levels, ifmt, w, h); if (data) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, fmt, type, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : filt); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filt); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap); return t;
}
const hdr = (w, h, filt = gl.LINEAR, levels = 1) => tex2(w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, filt, null, gl.CLAMP_TO_EDGE, levels);
function fbo(cols, depth) { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); cols.forEach((c, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, c, 0)); if (depth) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0); gl.drawBuffers(cols.length ? cols.map((_, i) => gl.COLOR_ATTACHMENT0 + i) : [gl.NONE]); if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) fail('This device refused a drawing target.'); return f; }
const pair = (w, h) => { const I = hdr(w, h), T = hdr(w, h); return { w, h, I, T, f: fbo([I, T]), del() { gl.deleteTexture(I); gl.deleteTexture(T); gl.deleteFramebuffer(this.f); } }; };
const single = (w, h, filt) => { const I = hdr(w, h, filt); return { w, h, I, f: fbo([I]), del() { gl.deleteTexture(I); gl.deleteFramebuffer(this.f); } }; };
const vol = (w, h, d) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + 13); gl.bindTexture(gl.TEXTURE_3D, t); gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RGBA16F, w, h, d); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); for (const a of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, a, gl.CLAMP_TO_EDGE); return t; };
const voidVAO = gl.createVertexArray(), layerFB = gl.createFramebuffer();
const tri = () => { gl.bindVertexArray(voidVAO); gl.drawArrays(gl.TRIANGLES, 0, 3); };
const into = (t, u) => { gl.bindFramebuffer(gl.FRAMEBUFFER, t.f); gl.viewport(0, 0, t.w, t.h); if (u && u.uTg) gl.uniform4f(u.uTg, t.w, t.h, 1 / t.w, 1 / t.h); };

/* ---------------- noise ---------------- */
let seed = 7; const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const hsh = (x, y) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const vn = (x, y) => { const i = Math.floor(x), j = Math.floor(y); let a = x - i, b = y - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); return mix(mix(hsh(i, j), hsh(i + 1, j), a), mix(hsh(i, j + 1), hsh(i + 1, j + 1), a), b); };
const fbm = (x, y, o) => { let s = 0, a = 0.5; for (let i = 0; i < o; i++) { s += a * vn(x, y); x = x * 2.03 + 17.1; y = y * 2.03 + 9.2; a *= 0.5; } return s; };
{ // 64 x 64 x 64 noise that repeats: r smooth clouds, g round billows, b fine grain
  const S = 64, D = new Uint8Array(S * S * S * 4), G = [], R = new Float32Array(S * S * S), W = new Float32Array(S * S * S), B = new Float32Array(S * S * S);
  const lat = (n) => { const a = new Float32Array(n * n * n * 3); for (let i = 0; i < a.length; i++) a[i] = rand(); return a; };
  const add = (n, amp, out) => { const L = lat(n), s = n / S; for (let z = 0, q = 0; z < S; z++) { const zz = z * s, k = zz | 0, c = zz - k, c1 = c * c * c * (c * (c * 6 - 15) + 10); for (let y = 0; y < S; y++) { const yy = y * s, j = yy | 0, b = yy - j, b1 = b * b * b * (b * (b * 6 - 15) + 10); for (let x = 0; x < S; x++, q++) { const xx = x * s, i = xx | 0, a = xx - i, a1 = a * a * a * (a * (a * 6 - 15) + 10); let v = 0; for (let e = 0; e < 8; e++) { const ex = e & 1, ey = (e >> 1) & 1, ez = e >> 2, m = (((k + ez) % n) * n * n + ((j + ey) % n) * n + ((i + ex) % n)) * 3; v += ((L[m] * 2 - 1) * (a - ex) + (L[m + 1] * 2 - 1) * (b - ey) + (L[m + 2] * 2 - 1) * (c - ez)) * (ex ? a1 : 1 - a1) * (ey ? b1 : 1 - b1) * (ez ? c1 : 1 - c1); } out[q] += v * amp; } } } };
  const cell = (n, amp, out) => { const L = lat(n), s = n / S; for (let z = 0, q = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++, q++) { const X = x * s, Y = y * s, Z = z * s, i = X | 0, j = Y | 0, k = Z | 0; let m = 9; for (let c = -1; c < 2; c++) for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) { const l = (((k + c + n) % n) * n * n + ((j + b + n) % n) * n + (i + a + n) % n) * 3, u = i + a + L[l] - X, v = j + b + L[l + 1] - Y, w = k + c + L[l + 2] - Z, d = u * u + v * v + w * w; if (d < m) m = d; } out[q] += (1 - Math.sqrt(m)) * amp; } };
  add(4, 1, R); add(8, 0.5, R); add(16, 0.25, R); add(32, 0.12, R); cell(4, 0.6, W); cell(8, 0.28, W); cell(16, 0.12, W); add(16, 1, B); add(32, 0.6, B);
  for (const [c, a] of [[0, R], [1, W], [2, B]]) { let m = 0, v = 0; for (const x of a) m += x; m /= a.length; for (const x of a) v += (x - m) ** 2; v = Math.sqrt(v / a.length); for (let i = 0; i < a.length; i++) D[i * 4 + c] = clamp(0.5 + (a[i] - m) / v * 0.17, 0, 1) * 255; }
  const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + UNIT.uN); gl.bindTexture(gl.TEXTURE_3D, t); gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RGBA8, S, S, S); gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, S, S, S, gl.RGBA, gl.UNSIGNED_BYTE, D);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, k, gl.LINEAR); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, k, gl.REPEAT);
}
{ // blue noise: keep dropping points into the emptiest spot
  const S = 64, E = new Float32Array(S * S), D = new Uint8Array(S * S), K = []; for (let y = -6; y <= 6; y++) for (let x = -6; x <= 6; x++) K.push([x, y, Math.exp(-(x * x + y * y) / 4.2)]);
  for (let i = 0; i < S * S; i++) E[i] = rand() * 0.01; for (let n = 0; n < S * S; n++) { let b = 0, m = 1e9; for (let i = 0; i < S * S; i++) if (E[i] < m) { m = E[i]; b = i; } D[b] = n / 16; const x = b & 63, y = b >> 6; for (const [a, c, w] of K) E[((y + c) & 63) * S + ((x + a) & 63)] += w; E[b] += 1e6; }
  bindT('uBlue', tex2(S, S, gl.R8, gl.RED, gl.UNSIGNED_BYTE, gl.NEAREST, D, gl.REPEAT));
}

/* ---------------- land ---------------- */
const LH = [62, -178];
function H(x, z) {
  const cx = 30 * Math.sin(z * 0.008), w = 55 + 25 * Math.sin(z * 0.011 + 1); let d = Math.abs(x - cx) - w - (fbm(x * 0.02, z * 0.02, 2) - 0.37) * 16;
  const sea = Math.max(40 - x, -150 + 0.35 * (x - 40) - z); const k = 18, q = clamp(0.5 + 0.5 * (sea - d) / k, 0, 1); d = mix(sea, d, q) - k * q * (1 - q);
  d = Math.max(d, z - 82 - x * 0.15, -z - 520 - x * 0.1);
  let h; if (d > 0) { const r = Math.hypot(x, z + 60), hill = sst(16, 280, d); h = 1.5 * (1 - Math.exp(-d / 7)) + d * 0.018 + hill * (fbm(x * 0.0062 + 3.1, z * 0.0062, 5) - 0.22) * 125 + hill * 6; const far = sst(480, 1300, r); if (far > 0) { const n = 1 - Math.abs(2 * fbm(x * 0.0017 + 7, z * 0.0017 + 2, 6) - 0.98); h += far * n * n * 240; } if (h < 0.4) h = 0.4; }
  else h = Math.max(d * 0.16, -6);
  const r2 = (x - LH[0]) ** 2 + (z - LH[1]) ** 2; h += 7.5 * Math.exp(-r2 / 260) + (r2 < 1600 ? (fbm(x * 0.16, z * 0.16, 3) - 0.4) * 5 * Math.exp(-r2 / 500) : 0); return h;
}
const HN = 512, HW = 1536, hf = new Float32Array(HN * HN); for (let j = 0; j < HN; j++) for (let i = 0; i < HN; i++) hf[j * HN + i] = H(((i + 0.5) / HN - 0.5) * HW, ((j + 0.5) / HN - 0.5) * HW);
{ const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + UNIT.uHm); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, HN, HN, 0, gl.RED, gl.FLOAT, hf); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE); }
const ground = (x, z) => { const u = clamp((x / HW + 0.5) * HN - 0.5, 0, HN - 1.001), v = clamp((z / HW + 0.5) * HN - 0.5, 0, HN - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j; return mix(mix(hf[j * HN + i], hf[j * HN + i + 1], a), mix(hf[(j + 1) * HN + i], hf[(j + 1) * HN + i + 1], a), b); };

/* ---------------- building things ---------------- */
let V_ = []; const FL_ = 10;
const M = { x: 0, y: 0, z: 0, c: 1, s: 0 }; const place = (x, y, z, a = 0) => { M.x = x; M.y = y; M.z = z; M.c = Math.cos(a); M.s = Math.sin(a); };
const vtx = (p, n, c, m) => V_.push(p[0] * M.c - p[2] * M.s + M.x, p[1] + M.y, p[0] * M.s + p[2] * M.c + M.z, n[0] * M.c - n[2] * M.s, n[1], n[0] * M.s + n[2] * M.c, c[0], c[1], c[2], m);
const nrm = (a, b, c) => { const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1; return n.map((q) => q / l); };
const T3 = (a, b, c, col, m) => { const n = nrm(a, b, c); vtx(a, n, col, m); vtx(b, n, col, m); vtx(c, n, col, m); };
const Q4 = (a, b, c, d, col, m) => { T3(a, b, c, col, m); T3(a, c, d, col, m); };
function box(x0, y0, z0, x1, y1, z1, c, m = 0) { const p = (i) => [i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0]; for (const f of [[4, 5, 7, 6], [1, 0, 2, 3], [5, 1, 3, 7], [0, 4, 6, 2], [2, 6, 7, 3], [0, 1, 5, 4]]) Q4(...f.map(p), c, m); }
function cyl(x, z, y0, y1, r0, r1, n, c, m = 0, cap = 1) { for (let i = 0; i < n; i++) { const a = i / n * 6.28319, b = (i + 1) / n * 6.28319, P = (r, t, y) => [x + Math.sin(t) * r, y, z + Math.cos(t) * r]; const A = P(r0, a, y0), B = P(r0, b, y0), C = P(r1, b, y1), D = P(r1, a, y1), na = [Math.sin(a), (r0 - r1) / (y1 - y0), Math.cos(a)], nb = [Math.sin(b), na[1], Math.cos(b)]; for (const [p, q] of [[A, na], [B, nb], [C, nb], [A, na], [C, nb], [D, na]]) vtx(p, q, c, m); if (cap && r1 > 0) T3([x, y1, z], D, C, c, m); } }
function mesh(arr, inst) {
  const a = gl.createVertexArray(); gl.bindVertexArray(a); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW);
  for (const [i, n, o] of [[0, 3, 0], [1, 3, 12], [2, 4, 24]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 40, o); }
  const r = { a, n: arr.length / FL_, k: 0 }; if (inst) { gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(inst), gl.STATIC_DRAW); for (const [i, n, o] of [[3, 4, 0], [4, 2, 16]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 24, o); gl.vertexAttribDivisor(i, 1); } r.k = inst.length / 6; } return r;
}
const WOOD = [0.23, 0.18, 0.13], DARK = [0.09, 0.075, 0.06], IRON = [0.05, 0.055, 0.06], STONE = [0.36, 0.33, 0.28], lamps = [];
const lampPost = (x, y, z, dir) => { cyl(x, z, y, y + 4.1, 0.07, 0.05, 6, IRON); box(Math.min(x, x + dir * 0.8), y + 4.0, z - 0.04, Math.max(x, x + dir * 0.8), y + 4.08, z + 0.04, IRON); const lx = x + dir * 0.8; cyl(lx, z, y + 3.45, y + 3.85, 0.13, 0.17, 8, [1, 1, 1], 6); cyl(lx, z, y + 3.85, y + 4.05, 0.26, 0.05, 8, IRON); lamps.push([lx, y + 3.62, z, 1]); };
// pier
place(0, 0, 0); box(5.7, 1.45, -72, 10.3, 1.7, 66, WOOD, 2); box(2, 1.45, -78, 14, 1.7, -66, WOOD, 2); for (let z = -76; z < 66; z += 5.5) for (const x of [5.9, 10.1]) { cyl(x, z, -5, z % 11 < 5.5 ? 2.5 : 1.45, 0.17, 0.15, 7, DARK); box(5.9, 0.9, z - 0.1, 10.1, 1.15, z + 0.1, DARK); }
for (let i = 0; i < 9; i++) lampPost(i % 2 ? 10.2 : 5.8, 1.7, 47 - i * 14, i % 2 ? -1 : 1);
for (let z = -64; z < 60; z += 11) { box(10.15, 2.35, z, 10.23, 2.43, z + 11, DARK); }
for (const [x, z] of [[9.4, 38], [9.5, 39.1], [6.5, -30], [12.5, -74], [3.5, -70]]) { box(x - 0.45, 1.7, z - 0.45, x + 0.45, 2.45, z + 0.45, WOOD, 2); }
// viaduct
{ const y0 = 28, top = 39, W = 3.4, step = 20, r = 8; for (let x = -200; x <= 200; x += step) { const g = Math.min(H(x, -330), H(x - 2, -327), H(x + 2, -333)) - 3; if (g < y0) { box(x - 2, g, -330 - W, x + 2, y0, -330 + W, STONE, 3); box(x - 2.5, y0 - 1, -330 - W - 0.4, x + 2.5, y0, -330 + W + 0.4, STONE, 3); box(x - 2.6, g, -330 - W - 0.8, x + 2.6, Math.min(g + 6, y0 - 2), -330 + W + 0.8, STONE, 3); } if (x < 200) { const c = x + 10, n = 12; for (let i = 0; i < n; i++) { const a = Math.PI * (1 - i / n), b = Math.PI * (1 - (i + 1) / n), p = [c + Math.cos(a) * r, y0 + Math.sin(a) * r], q = [c + Math.cos(b) * r, y0 + Math.sin(b) * r]; for (const [z, f] of [[-330 + W, 0], [-330 - W, 1]]) { const A = [p[0], p[1], z], B = [q[0], q[1], z], C = [q[0], top - 2, z], D = [p[0], top - 2, z]; f ? Q4(B, A, D, C, STONE, 3) : Q4(A, B, C, D, STONE, 3); } Q4([q[0], q[1], -330 + W], [p[0], p[1], -330 + W], [p[0], p[1], -330 - W], [q[0], q[1], -330 - W], STONE, 3); } } box(x - 2, y0, -330 - W, x + 2, top - 2, -330 + W, STONE, 3); }
  box(-240, top - 2, -330 - W - 0.5, 240, top - 1.3, -330 + W + 0.5, STONE, 3); for (const s of [-1, 1]) box(-240, top - 1.3, -330 + s * (W + 0.1) - 0.25, 240, top, -330 + s * (W + 0.1) + 0.25, STONE, 3); }
// lighthouse
const lhY = H(...LH) - 0.6, BEAM = [LH[0], lhY + 29.4, LH[1]]; { const [x, z] = LH; place(0, 0, 0); cyl(x, z, lhY - 3, lhY + 1.4, 6.2, 5.6, 20, STONE, 3); cyl(x, z, lhY + 1.4, lhY + 27, 4.1, 2.6, 24, [0.8, 0.8, 0.76], 7); cyl(x, z, lhY + 27, lhY + 27.6, 3.8, 3.8, 24, IRON); for (let i = 0; i < 16; i++) cyl(x + Math.sin(i / 16 * 6.283) * 3.6, z + Math.cos(i / 16 * 6.283) * 3.6, lhY + 27.6, lhY + 28.7, 0.05, 0.05, 4, IRON); cyl(x, z, lhY + 27.6, lhY + 28.3, 2.0, 2.0, 16, [0.7, 0.7, 0.66]); cyl(x, z, lhY + 28.3, lhY + 30.7, 1.7, 1.7, 12, [1, 1, 1], 6); for (let i = 0; i < 8; i++) cyl(x + Math.sin(i / 8 * 6.283) * 1.8, z + Math.cos(i / 8 * 6.283) * 1.8, lhY + 28.3, lhY + 30.7, 0.09, 0.09, 4, IRON); cyl(x, z, lhY + 30.7, lhY + 32.6, 2.3, 0.2, 16, [0.45, 0.05, 0.035]); cyl(x, z, lhY + 32.6, lhY + 34, 0.07, 0.03, 5, IRON); }
// cottages
const homes = [], windows = []; function house(x, z, a, w, d, h, wall, roof) { const g = Math.min(H(x, z), H(x + 4, z + 4), H(x - 4, z - 4), H(x - 4, z + 4), H(x + 4, z - 4)); homes.push([x, z]); place(x, g, z, a); box(-w / 2, -3, -d / 2, w / 2, h, d / 2, wall); const e = 0.5, rh = d * 0.42, A = -w / 2 - e, B = w / 2 + e, zf = d / 2 + e; Q4([A, h - 0.3, zf], [B, h - 0.3, zf], [B, h + rh, 0], [A, h + rh, 0], roof, 8); Q4([B, h - 0.3, -zf], [A, h - 0.3, -zf], [A, h + rh, 0], [B, h + rh, 0], roof, 8); for (const s of [-1, 1]) { const X = s * w / 2; s > 0 ? T3([X, h, d / 2], [X, h, -d / 2], [X, h + rh * 0.92, 0], wall, 0) : T3([X, h, -d / 2], [X, h, d / 2], [X, h + rh * 0.92, 0], wall, 0); }
  box(w * 0.22, h, -0.5, w * 0.22 + 0.9, h + rh + 1.3, 0.4, STONE, 3); for (const zz of [d / 2, -d / 2 - 0.06]) for (let i = 0; i < 3; i++) { const X = -w / 2 + w * (i + 0.5) / 3; if (i === 1) box(X - 0.5, 0, zz, X + 0.5, 2.1, zz + 0.06, [0.12, 0.17, 0.16]); else { box(X - 0.62, 1.0, zz - 0.02, X + 0.62, 2.42, zz + 0.05, [0.7, 0.7, 0.66]); box(X - 0.5, 1.12, zz - 0.03, X + 0.5, 2.3, zz + 0.09, [1, 1, 1], 5); const s = Math.sign(zz), wz = zz + s * 1.2; windows.push([X * M.c - wz * M.s + M.x, g + 1.7, X * M.s + wz * M.c + M.z, -s * M.s, s * M.c]); } } for (const s of [-1, 1]) box(s * w / 2 - 0.05, h * 0.55, -0.5, s * w / 2 + 0.05, h * 0.55 + 1.2, 0.5, [1, 1, 1], 5); }
const WALLS = [[0.62, 0.60, 0.54], [0.50, 0.22, 0.15], [0.62, 0.52, 0.32], [0.30, 0.38, 0.40], [0.58, 0.58, 0.56]], ROOFS = [[0.13, 0.13, 0.14], [0.20, 0.09, 0.06], [0.11, 0.12, 0.12]];
{ let k = 0; for (let z = 34; z > -128; z -= 17) { let x = -20; while (H(x, z) < 1.25 && x > -160) x -= 1; x -= 7; house(x, z, -Math.PI / 2 + (hsh(k, 3) - 0.5) * 0.5 + 0.1, 8 + hsh(k, 5) * 3, 5.6 + hsh(k, 6), 3.4 + (k % 3 === 1 ? 2.2 : 0), WALLS[k % 5], ROOFS[k % 3]); if (k % 2) house(x - 17, z + 7, -1.4 + hsh(k, 8), 8, 6, 3.4, WALLS[(k + 2) % 5], ROOFS[(k + 1) % 3]); k++; } house(LH[0] + 15, LH[1] - 9, 0.4, 9, 6, 3.6, WALLS[0], ROOFS[1]);
  place(0, 0, 0); for (const z of [22, -30, -80]) { let x = -20; while (H(x, z) < 1.1 && x > -160) x -= 1; lampPost(x - 1.5, H(x - 1.5, z) - 0.1, z, 1); } }
// telegraph poles up the shore
{ place(0, 0, 0); let last = null; for (let z = 60; z > -300; z -= 26) { let x = -20; while (H(x, z) < 1.7 && x > -190) x -= 1; x -= 22; const g = H(x, z) - 0.5; cyl(x, z, g, g + 9, 0.16, 0.11, 6, DARK); box(x - 1.2, g + 8.1, z - 0.07, x + 1.2, g + 8.28, z + 0.07, DARK); if (last) for (const o of [-1, 1]) { const N_ = 6; for (let i = 0; i < N_; i++) { const f = (t) => [mix(last[0], x, t) + o, mix(last[1], g, t) + 8.35 - 4 * t * (1 - t) * 0.9, mix(last[2], z, t)], a = f(i / N_), b = f((i + 1) / N_); Q4([a[0], a[1], a[2]], [b[0], b[1], b[2]], [b[0], b[1] + 0.05, b[2]], [a[0], a[1] + 0.05, a[2]], IRON, 0); Q4([a[0] - 0.02, a[1], a[2]], [b[0] - 0.02, b[1], b[2]], [b[0] + 0.03, b[1], b[2]], [a[0] + 0.03, a[1], a[2]], IRON, 0); } } last = [x, g, z]; } }
// boats and buoys
function boat(x, z, a, L, col, cabin) { place(x, 0, z, a); const n = 10, sec = (t) => { const w = L * 0.17 * Math.pow(Math.max(0, 1 - Math.pow(Math.max(0, (t - 0.35) / 0.65), 2.2)), 0.8) * (0.82 + 0.18 * Math.min(1, t / 0.35)); return { z: L / 2 - t * L, w, y: 0.75 + 0.55 * t * t * L / 8 }; }; for (let i = 0; i < n; i++) { const p = sec(i / n), q = sec((i + 1) / n); for (const s of [-1, 1]) { const A = [s * p.w * 0.55, -0.3, p.z], B = [s * q.w * 0.55, -0.3, q.z], C = [s * q.w, q.y, q.z], D = [s * p.w, p.y, p.z]; s < 0 ? Q4(B, A, D, C, col, 0) : Q4(A, B, C, D, col, 0); } Q4([-p.w * 0.97, p.y - 0.25, p.z], [p.w * 0.97, p.y - 0.25, p.z], [q.w * 0.97, q.y - 0.25, q.z], [-q.w * 0.97, q.y - 0.25, q.z], WOOD, 2); } const e = sec(0); Q4([-e.w * 0.55, -0.3, e.z], [e.w * 0.55, -0.3, e.z], [e.w, e.y, e.z], [-e.w, e.y, e.z], col, 0);
  if (cabin) { box(-L * 0.10, 0.5, -L * 0.06, L * 0.10, 2.5, L * 0.18, [0.72, 0.71, 0.67]); box(-L * 0.12, 2.5, -L * 0.09, L * 0.12, 2.66, L * 0.21, [0.45, 0.06, 0.04]); box(-L * 0.08, 1.5, -L * 0.065, L * 0.08, 2.2, -L * 0.055, [1, 1, 1], 5); for (const s of [-1, 1]) box(s * L * 0.101 - 0.02, 1.5, -L * 0.03, s * L * 0.101 + 0.02, 2.2, L * 0.14, [1, 1, 1], 5); cyl(0, L * 0.1, 2.6, 5.4, 0.06, 0.04, 5, DARK); } else cyl(0, -L * 0.1, 0.4, L * 0.95, 0.08, 0.05, 6, WOOD); }
boat(13.4, 22, 0.1, 7, [0.10, 0.20, 0.26], 0); boat(2.6, -8, 3.0, 6, [0.42, 0.06, 0.04], 0); boat(13.8, -38, 0.05, 9, [0.55, 0.54, 0.50], 1); boat(-38, -30, 0.8, 7, [0.12, 0.22, 0.16], 0);
place(0, 0, 0); for (const [x, z] of [[26, 14], [30, -66], [22, -112], [66, -20], [-24, -84], [-12, -170], [-18, -246]]) { cyl(x, z, -0.4, 0.55, 0.95, 0.9, 12, [0.52, 0.05, 0.03]); cyl(x, z, 0.55, 2.5, 0.55, 0.14, 8, [0.52, 0.05, 0.03]); cyl(x, z, 2.5, 2.85, 0.16, 0.12, 6, IRON); }
// rocks at the headland
for (let i = 0; i < 70; i++) { const a = rand() * 6.283, r = 13 + rand() * 24, x = LH[0] + Math.cos(a) * r, z = LH[1] + Math.sin(a) * r * 0.9, g = H(x, z); if (g > 4 || g < -2.5) continue; place(x, g, z, a); const s = 0.8 + rand() * 2.4; const P = (u, v) => { const k = s * (0.75 + 0.5 * hsh(i * 7 + (u % 6), v)); return [Math.sin(u * 1.0472) * Math.cos(v * 0.7 - 0.7) * k, Math.sin(v * 0.7 - 0.7) * k * 0.8 + 0.2, Math.cos(u * 1.0472) * Math.cos(v * 0.7 - 0.7) * k]; }; for (let u = 0; u < 6; u++) for (let v = 0; v < 3; v++) Q4(P(u, v), P(u + 1, v), P(u + 1, v + 1), P(u, v + 1), [0.17, 0.16, 0.145], 0); }
const scenery = mesh(V_); V_ = [];
boat(0, 0, 0, 9, [0.50, 0.49, 0.45], 1); const mover = mesh(V_); V_ = [];
{ // pine
  place(0, 0, 0); cyl(0, 0, -0.6, 6, 0.24, 0.13, 6, [0.16, 0.115, 0.08], 0, 0); cyl(0, 0, 6, 14, 0.13, 0.03, 5, [0.14, 0.10, 0.07], 0, 0);
  for (let t = 0; t < 7; t++) { const y = 3.6 + t * 1.65, r = 2.75 * Math.pow(1 - t / 7.6, 0.85), n = 11, up = 2.5; for (let i = 0; i < n; i++) { const a0 = (i + t * 0.37) / n * 6.283, a1 = (i + 1 + t * 0.37) / n * 6.283, am = (a0 + a1) / 2, k = 0.75 + 0.5 * hsh(i, t), P = (a, R, Y) => [Math.sin(a) * R, Y, Math.cos(a) * R], c = [0.045 + 0.02 * hsh(i, t + 9), 0.075 + 0.025 * hsh(i, t + 20), 0.035]; const tip = [0, y + up, 0], A = P(a0, r * 0.58, y + 0.35), B = P(a1, r * 0.58, y + 0.35), D = P(am, r * k, y - 0.45 * k); T3(A, D, tip, c, 4); T3(D, B, tip, c, 4); T3(A, B, D, c.map((q) => q * 0.5), 4); } }
}
const I_T = []; { const near = (x, z) => homes.some((h) => (h[0] - x) ** 2 + (h[1] - z) ** 2 < 110); const N_ = 14000; for (let i = 0; i < N_ && I_T.length < 1900 * 6; i++) { const close = i % 3 === 0; const x = close ? -40 - rand() * 200 : (rand() - 0.5) * 900, z = close ? -130 - rand() * 180 : 150 - rand() * 760, g = ground(x, z); if (g < 3.2 || g > 120 || (Math.abs(z + 330) < 9 && Math.abs(x) < 245) || near(x, z) || Math.hypot(x - LH[0], z - LH[1]) < 34) continue; if (vn(x * 0.02 + 4, z * 0.02) + (close ? 0.25 : 0) + sst(8, 30, g) * 0.2 < 0.55) continue; if (Math.hypot(x + 118, z + 196) < 5) continue; let ok = 1; for (let q = 0; q < I_T.length; q += 6) if ((I_T[q] - x) ** 2 + (I_T[q + 2] - z) ** 2 < (close ? 17 : 24)) { ok = 0; break; } if (ok) I_T.push(x, g, z, 0.85 + rand() * 0.75, rand() * 6.283, 0.7 + rand() * 0.6); } }
const trees = mesh(V_, I_T); V_ = [];
{ for (let i = 0; i < 9; i++) { const a = rand() * 6.283, r = 0.35 * rand(), h = 0.9 + rand() * 1.1, x = Math.cos(a) * r, z = Math.sin(a) * r, w = 0.035, l = (rand() - 0.5) * 0.5, b = rand() * 3.14, c = [0.24 + rand() * 0.08, 0.21 + rand() * 0.05, 0.10]; T3([x - Math.cos(b) * w, -0.1, z - Math.sin(b) * w], [x + Math.cos(b) * w, -0.1, z + Math.sin(b) * w], [x + l, h, z + l * 0.6], c, 9); } }
const I_R = []; for (let i = 0; i < 60000 && I_R.length < 2600 * 6; i++) { const x = -150 + rand() * 300, z = 84 - rand() * 330, g = H(x, z); if (g > -0.28 && g < 1.0 && vn(x * 0.06, z * 0.06) > 0.38) I_R.push(x, Math.max(g, -0.2), z, 0.7 + rand() * 0.7, rand() * 6.283, 0.75 + rand() * 0.5); }
const reeds = mesh(V_, I_R); V_ = [];
let land, water; {
  const N_ = 256, P = new Float32Array((N_ + 1) ** 2 * 10), ax = (i) => { const u = i / N_ * 2 - 1; return u * (330 + 2300 * Math.pow(Math.abs(u), 2.4)); }; let q = 0; const X = [...Array(N_ + 1)].map((_, i) => ax(i)), hh = new Float32Array((N_ + 1) ** 2);
  for (let j = 0; j <= N_; j++) for (let i = 0; i <= N_; i++) hh[j * (N_ + 1) + i] = H(X[i], X[j] - 80);
  for (let j = 0; j <= N_; j++) for (let i = 0; i <= N_; i++, q += 10) { const a = Math.max(i - 1, 0), b = Math.min(i + 1, N_), c = Math.max(j - 1, 0), d = Math.min(j + 1, N_), k = N_ + 1, nx = -(hh[j * k + b] - hh[j * k + a]) / (X[b] - X[a]), nz = -(hh[d * k + i] - hh[c * k + i]) / (X[d] - X[c]), l = Math.hypot(nx, 1, nz); P.set([X[i], hh[j * k + i], X[j] - 80, nx / l, 1 / l, nz / l, 0.2, 0.2, 0.1, 1], q); }
  const Ix = new Uint32Array(N_ * N_ * 6); q = 0; for (let j = 0; j < N_; j++) for (let i = 0; i < N_; i++) { const a = j * (N_ + 1) + i, b = a + N_ + 1; Ix.set([a, b, a + 1, a + 1, b, b + 1], q); q += 6; }
  land = mesh(P); gl.bindVertexArray(land.a); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, Ix, gl.STATIC_DRAW); land.ix = Ix.length;
  place(0, 0, 0); const g = [-5000, -900, -420, -200, -90, 0, 90, 200, 420, 900, 5000]; for (let i = 0; i < 10; i++) for (let j = 0; j < 10; j++) Q4([g[i], 0, g[j + 1]], [g[i + 1], 0, g[j + 1]], [g[i + 1], 0, g[j]], [g[i], 0, g[j]], [0, 0, 0], 10); water = mesh(V_); V_ = [];
}
{ // closed meshes for "fog inside any mesh"
  const P = []; const R = 40, S = 14, F = (u, v) => { const a = u / R * 6.28319, b = v / S * 6.28319, k = 0.30 + 0.05 * Math.sin(a * 5), r = 0.95 + 0.22 * Math.cos(3 * a) + Math.cos(b) * k; return [Math.cos(2 * a) * r, 0.42 * Math.sin(3 * a) + Math.sin(b) * k, Math.sin(2 * a) * r]; }; for (let i = 0; i < R * 2; i++) for (let j = 0; j < S; j++) for (const [a, b] of [[0, 0], [0, 1], [1, 1], [0, 0], [1, 1], [1, 0]]) P.push(...F((i + a) / 2, j + b)); const a = gl.createVertexArray(); gl.bindVertexArray(a); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(P), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0); var knot = { a, n: P.length / 3 };
}
{ // one smoke puff, baked as seen when lit from six sides
  const S = 48, d = new Float32Array(S ** 3), at = (x, y, z) => z * S * S + y * S + x; const lobes = [...Array(16)].map(() => { const a = rand() * 6.283, b = Math.acos(rand() * 2 - 1), r = 0.42 * Math.cbrt(rand()); return [Math.sin(b) * Math.cos(a) * r, Math.cos(b) * r * 0.85, Math.sin(b) * Math.sin(a) * r, 0.22 + rand() * 0.20]; });
  for (let z = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const X = x / (S - 1) * 2 - 1, Y = y / (S - 1) * 2 - 1, Z = z / (S - 1) * 2 - 1; let m = 0; for (const l of lobes) { const q = 1 - Math.hypot(X - l[0], Y - l[1], Z - l[2]) / l[3]; if (q > m) m = q; } const f = (vn(x * 0.21 + z * 0.13, y * 0.21 + z * 0.17) - 0.5) * 0.5 + (vn(x * 0.45 + 9 - z * 0.3, y * 0.45 + z * 0.2) - 0.5) * 0.25; d[at(x, y, z)] = Math.max(0, Math.min(1, (m + f - 0.08) * 1.6)) * sst(1, 0.72, Math.hypot(X, Y, Z)); }
  const K = 3.4 / S * 2, lit6 = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [-1, 0, 0], [0, -1, 0], [0, 0, -1]].map((v) => { const T = new Float32Array(S ** 3); const ax = v.findIndex((q) => q), s = v[ax]; for (let a = 0; a < S; a++) for (let b = 0; b < S; b++) { let o = 0; for (let k = 0; k < S; k++) { const c = s > 0 ? S - 1 - k : k, i = ax === 0 ? at(c, a, b) : ax === 1 ? at(a, c, b) : at(a, b, c); T[i] = Math.exp(-o * 0.75); o += d[i] * K; } } return T; });
  const D = new Uint8Array(S * 2 * S * 4); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const L = [0, 0, 0, 0, 0, 0]; let Tr = 1; for (let z = 0; z < S; z++) { const i = at(x, y, z), a = 1 - Math.exp(-d[i] * K); for (let k = 0; k < 6; k++) L[k] += Tr * a * lit6[k][i]; Tr *= 1 - a; } const A = 1 - Tr, n = Math.max(A, 0.02), i = (y * S * 2 + x) * 4, j = i + S * 4; for (let k = 0; k < 3; k++) { D[i + k] = L[k] / n * 255; D[j + k] = L[k + 3] / n * 255; } D[i + 3] = D[j + 3] = A * 255; }
  var puffT = tex2(S * 2, S, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR, D);
}
