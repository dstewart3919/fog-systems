/* ==================== frame data ==================== */
const F = new Float32Array(46 * 4), ubo = gl.createBuffer(); gl.bindBuffer(gl.UNIFORM_BUFFER, ubo); gl.bufferData(gl.UNIFORM_BUFFER, F.byteLength, gl.DYNAMIC_DRAW); gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, ubo);
const SF = 2048, shadT = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + UNIT.uShad); gl.bindTexture(gl.TEXTURE_2D, shadT); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SF, SF); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
const shadF = fbo([], shadT);
const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((q) => q / l); };
const dirOf = (el, az) => { const e = el * Math.PI / 180, a = az * Math.PI / 180; return [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)]; };
/* Colours of the day by sun height: height, zenith, horizon, sun glow, key light, exposure */
const DAY = [
  [-18, [.0035, .0065, .017], [.010, .016, .029], [0, 0, 0], [.050, .066, .105], 6.0],
  [-9, [.010, .020, .055], [.040, .050, .085], [.04, .02, .02], [.050, .066, .105], 5.0],
  [-4, [.040, .080, .20], [.24, .21, .27], [.7, .30, .16], [0, 0, 0], 2.5],
  [0, [.10, .18, .38], [.66, .47, .41], [2.0, .85, .38], [.85, .33, .13], 1.35],
  [5, [.16, .27, .53], [.92, .72, .55], [2.8, 1.5, .75], [2.7, 1.45, .70], .95],
  [12, [.17, .33, .68], [.90, .85, .80], [2.3, 1.75, 1.2], [3.9, 3.0, 2.1], .78],
  [35, [.14, .32, .76], [.78, .93, 1.05], [1.4, 1.4, 1.3], [5.0, 4.6, 4.0], .62],
  [70, [.10, .27, .74], [.70, .90, 1.08], [1.2, 1.2, 1.2], [5.6, 5.4, 5.0], .56]];
function day(el) { let i = 0; while (i < DAY.length - 2 && el > DAY[i + 1][0]) i++; const a = DAY[i], b = DAY[i + 1], t = clamp((el - a[0]) / (b[0] - a[0]), 0, 1), m = (k) => a[k].map((v, j) => mix(v, b[k][j], t)); return { zen: m(1), hor: m(2), glow: m(3), key: m(4), exp: Math.exp(mix(Math.log(a[5]), Math.log(b[5]), t)) }; }

const env = { ...BASE }, S = { i: 0, tw: {}, x: {}, on: true, cmp: false, left: 'none', split: 0.5, show: 0, stay: false, q: 'auto' };
const cam = { p: [8, 3.7, 57], yaw: 3, pit: 1 }, vel = [0, 0, 0]; let glide = null, prevVP = null, prevP = [0, 0, 0], frame = 0, time = 40, wx = 0, wz = 0, moving = 0, W = 0, Hh = 0, scale = 1, lampOn = 0;
const tap = [0, 0, 0, 99], boatP = { x: 0, z: 0, a: 0 };
const cur = () => TECH[S.i], twv = (t) => t.p ? (S.tw[t.id] ?? t.p[3]) : 1;
let RT = null, lastShadow = '', view;
function size() {
  const cw = canvas.clientWidth || 1, ch = canvas.clientHeight || 1, dpr = Math.min(devicePixelRatio || 1, 2), bw = Math.round(cw * dpr), bh = Math.round(ch * dpr);
  if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh; }
  const cap = S.q === 'auto' ? (MOBILE ? 0.95e6 : 1.7e6) : (MOBILE ? 1.5e6 : 3.2e6), k = Math.min(1, Math.sqrt(cap / (bw * bh))) * (S.q === 'auto' ? scale : +S.q), w = Math.max(64, Math.round(bw * k / 2) * 2), h = Math.max(64, Math.round(bh * k / 2) * 2);
  if (RT && w === RT.w && h === RT.h) return; if (RT) { for (const t of RT.tex) gl.deleteTexture(t); for (const f of RT.fbs) gl.deleteFramebuffer(f); for (const s of slots) s.free(); }
  const lv = Math.floor(Math.log2(Math.max(w, h))) + 1, col = hdr(w, h, gl.LINEAR, Math.min(lv, 8)), dep = tex2(w, h, gl.DEPTH_COMPONENT24, 0, 0, gl.NEAREST), ldr = tex2(w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR), rw = Math.max(32, w >> 1), rh = Math.max(32, h >> 1), rc = hdr(rw, rh), rd = tex2(rw, rh, gl.DEPTH_COMPONENT24, 0, 0, gl.NEAREST);
  RT = { w, h, rw, rh, tex: [col, dep, ldr, rc, rd], col, dep, ldr, rc, scn: fbo([col], dep), ldrF: fbo([ldr]), ref: fbo([rc], rd) }; RT.fbs = [RT.scn, RT.ldrF, RT.ref]; W = w; Hh = h; prevVP = null;
}
class Slot { constructor() { this.t = {}; this.has = 0; this.fx = {}; this.id = ''; } free() { for (const k in this.t) this.t[k].del(); this.t = {}; this.has = 0; for (const k in this.fx) gl.deleteTexture(this.fx[k]); this.fx = {}; } get(n, w, h, one) { return this.t[n] || (this.t[n] = one ? single(w, h) : pair(w, h)); } }
const slots = [new Slot(), new Slot()];

function uniforms(dt) {
  const el = env.sun, D = day(el), sun = dirOf(el, env.az), isSun = el > -4, key = isSun ? dirOf(Math.max(el, 0.6), env.az) : dirOf(38, env.az + 150);
  const asp = W / Hh, fv = (cur().fov || (asp < 1 ? 66 : 54)) * Math.PI / 180, ty = Math.tan(fv / 2), tx = ty * asp, cy = cam.yaw * Math.PI / 180, cp = cam.pit * Math.PI / 180;
  const f = [Math.sin(cy) * Math.cos(cp), Math.sin(cp), -Math.cos(cy) * Math.cos(cp)], r = [Math.cos(cy), 0, Math.sin(cy)], u = cross(r, f), p = cam.p, n = 0.3, fa = 7000;
  const Vw = new Float32Array([r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, -dot(r, p), -dot(u, p), dot(f, p), 1]), Pj = new Float32Array([1 / tx, 0, 0, 0, 0, 1 / ty, 0, 0, 0, 0, -(fa + n) / (fa - n), -1, 0, 0, -2 * fa * n / (fa - n), 0]), VP = mul(Pj, Vw);
  // shadow map: one big square that follows the camera in whole texels
  const R = 300, kz = norm(cross(Math.abs(key[1]) > 0.98 ? [1, 0, 0] : [0, 1, 0], key)), ku = cross(key, kz), c0 = [p[0] + f[0] * 170, 10, p[2] + f[2] * 170], tx_ = 2 * R / SF, sn = (v) => Math.round(v / tx_ / 16) * tx_ * 16, a = sn(dot(c0, kz)), b = sn(dot(c0, ku)), d = dot(c0, key);
  const SH = new Float32Array([kz[0] / R, ku[0] / R, -key[0] / 700, 0, kz[1] / R, ku[1] / R, -key[1] / 700, 0, kz[2] / R, ku[2] / R, -key[2] / 700, 0, -a / R, -b / R, d / 700, 1]);
  const amb = D.zen.map((z, i) => (z * 0.55 + D.hor[i] * 0.45) * 0.85), hl = dot(D.hor, [.2126, .7152, .0722]), fogA = D.hor.map((h, i) => mix(hl, h, 0.55) * 0.62 + D.zen[i] * 0.12);
  lampOn = sst(6, -1, el); const night = sst(-3, -10, el), spin = time * 0.42, bd = norm([Math.sin(spin), -0.035, -Math.cos(spin)]);
  const kf = dot(key, f), sx = dot(key, r) / tx / (Math.abs(kf) < 0.02 ? 0.02 * (kf < 0 ? -1 : 1) : kf), sy = dot(key, u) / ty / (Math.abs(kf) < 0.02 ? 0.02 * (kf < 0 ? -1 : 1) : kf);
  F.set(VP, 0); F.set(prevVP || VP, 16); F.set(SH, 32); const put = (i, v, w = 0) => { F[i * 4] = v[0]; F[i * 4 + 1] = v[1]; F[i * 4 + 2] = v[2]; F[i * 4 + 3] = w; };
  put(12, p, time); put(13, prevP, frame); put(14, r.map((v) => v * tx), moving); put(15, u.map((v) => v * ty)); put(16, f, D.exp); put(17, key, isSun ? 1 : 0); put(18, D.key); put(19, sun); put(20, D.zen); put(21, D.hor); put(22, D.glow); put(23, amb); put(24, fogA);
  put(25, [W, Hh, 1 / W], 1 / Hh); put(26, [3.912 / env.vis, env.h, env.pat], env.g); put(27, [wx, wz, env.wind]); put(28, [twv(cur()), 1, lampOn], night); put(29, BEAM, 9); put(30, bd); put(31, [clamp(sx, -9, 9), clamp(sy, -9, 9), kf > 0 ? sst(2.2, 1.0, Math.max(Math.abs(sx), Math.abs(sy))) : 0], asp); put(32, [boatP.x, 0, boatP.z], boatP.a); put(33, tap, tap[3]);
  lamps.forEach((l, i) => put(34 + i, l, 1.15)); gl.bindBuffer(gl.UNIFORM_BUFFER, ubo); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, F);
  view = { lx: [...kz, a], ly: [...ku, b], lz: [...key, d], VP, f, r, u, p: [...p], key, sk: [a, b, ...key.map((q) => q.toFixed(4))].join(), tx, ty, isSun };
}
const slider = (v) => { gl.bindBuffer(gl.UNIFORM_BUFFER, ubo); gl.bufferSubData(gl.UNIFORM_BUFFER, 28 * 16, new Float32Array([v])); };

/* ---------------- drawing the scene ---------------- */
const vsS = (d) => G_HEAD.replace('precision highp float;', d + 'precision highp float;') + SC_VS;
function geometry(kind, vtxFog = 0, alt = null) {   // 0 picture, 1 mirror, 2 shadow, 3 from above, 4 lamp shadow
  const fs = kind === 3 ? G_HEAD + G_SAMP + TOP_FS : kind === 2 || kind === 4 ? G_HEAD + 'void main(){}' : G_HEAD + G_SAMP + G_LIGHT + SC_FS, tag = ['sc', 'sc', 'sh', 'tp', 'sp'][kind], d = kind === 2 ? '#define DEPTHONLY\n' : kind > 2 ? '#define ALT\n' : '';
  let u = use(prog(tag, vsS(d), fs)); if (u.uMode) gl.uniform4f(u.uMode, kind === 1 ? 1 : 0, vtxFog, 0, 0); gl.uniform4f(u.uMdl, 0, 0, 0, 0); if (alt) gl.uniformMatrix4fv(u.uAlt, false, alt);
  gl.bindVertexArray(land.a); gl.drawElements(gl.TRIANGLES, land.ix, gl.UNSIGNED_INT, 0); gl.bindVertexArray(scenery.a); gl.drawArrays(gl.TRIANGLES, 0, scenery.n);
  if (kind < 2) { gl.uniform4f(u.uMdl, boatP.x, Math.sin(time * 1.3) * 0.06, boatP.z, boatP.a); gl.bindVertexArray(mover.a); gl.drawArrays(gl.TRIANGLES, 0, mover.n); }
  u = use(prog(tag + 'i', vsS(d + '#define INST\n'), fs)); if (u.uMode) gl.uniform4f(u.uMode, kind === 1 ? 1 : 0, vtxFog, 0, 0); if (alt) gl.uniformMatrix4fv(u.uAlt, false, alt); gl.bindVertexArray(trees.a); gl.drawArraysInstanced(gl.TRIANGLES, 0, trees.n, trees.k); if (!kind) { gl.bindVertexArray(reeds.a); gl.drawArraysInstanced(gl.TRIANGLES, 0, reeds.n, reeds.k); }
}
function skyPass(m, w, h) { const u = use(post('sky', SKY_FS)); gl.uniform4f(u.uTg, w, h, 1 / w, 1 / h); gl.uniform4f(u.uMode, m, 0, 0, 0); gl.depthFunc(gl.EQUAL); gl.depthMask(false); gl.depthRange(1, 1); tri(); gl.depthRange(0, 1); gl.depthMask(true); gl.depthFunc(gl.LEQUAL); }
function drawScene(vtxFog) {
  gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.clearDepth(1);
  if (view.sk !== lastShadow) { lastShadow = view.sk; gl.bindFramebuffer(gl.FRAMEBUFFER, shadF); gl.viewport(0, 0, SF, SF); gl.clear(gl.DEPTH_BUFFER_BIT); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2); geometry(2); gl.disable(gl.POLYGON_OFFSET_FILL); }
  if (cam.p[1] < 260) { gl.bindFramebuffer(gl.FRAMEBUFFER, RT.ref); gl.viewport(0, 0, RT.rw, RT.rh); gl.clear(gl.DEPTH_BUFFER_BIT); geometry(1); skyPass(1, RT.rw, RT.rh); }
  gl.bindFramebuffer(gl.FRAMEBUFFER, RT.scn); gl.viewport(0, 0, W, Hh); gl.clear(gl.DEPTH_BUFFER_BIT); geometry(0, vtxFog); bindT('uRef', RT.rc);
  const u = use(prog('water', vsS(''), G_HEAD + G_SAMP + G_LIGHT + WATER_FS)); gl.uniform4f(u.uMode, 0, vtxFog, 0, 0); gl.uniform4f(u.uMdl, 0, 0, 0, 0); gl.bindVertexArray(water.a); gl.drawArrays(gl.TRIANGLES, 0, water.n); skyPass(0, W, Hh); gl.disable(gl.DEPTH_TEST);
  bindT('uScn', RT.col); gl.generateMipmap(gl.TEXTURE_2D); bindT('uDep', RT.dep);
}

/* ---------------- fog passes ---------------- */
const fxDef = (o, ks) => Object.entries(o).filter(([k]) => !ks || ks.includes(k)).map(([k, v]) => `#define ${k} ${v}`).join('\n') + '\n';
function setX(u, t) { if (!u.uX || !t.x) return; const a = new Float32Array(32); for (const q of t.x) { const [i, c] = t.xm[q[0]], v = xv(t, q); if (c < 0) a.set([1, 3, 5].map((k) => Math.pow(parseInt(v.slice(k, k + 2), 16) / 255, 2.2)), i * 4); else a[i * 4 + c] = v; } gl.uniform4fv(u.uX, a); }
function techProg(t) {
  const r = t.run || {}, ta = (t.xd || '') + (r.ta ? '#define TA\n' : ''); let body;
  if (r.froxel) return post('T_' + t.id, (r.froxel.FARMARCH ? '#define DENS 1\n' + G_DENS : '') + G_FX + (r.froxel.DENS === 4 ? '#define NOTAIL\n' : '') + fxDef(r.froxel, ['DMUL', 'FULL', 'FARMARCH']) + FX_USE + G_MAIN, ta);
  if (r.voxel) return post('T_' + t.id, (r.seep ? '#define SEEP\n' : '') + VX_USE + G_MAIN, ta);
  if (t.m) body = Object.entries(t.m).map(([k, v]) => `#define ${k} ${v}`).join('\n') + '\n' + G_DENS + G_MARCH; else body = (r.turn ? '#define TURN\n' : '') + (r.ext ? 'uniform vec4 uLx, uLy, uLc;\n' : '') + (r.svt ? SVT_G : '') + (t.lfv ? LFV_G : '') + (r.tile ? 'uniform highp usampler2D uTile;\n' : '') + (r.spot ? 'uniform mat4 uSpM; uniform vec4 uSpP, uSpD; uniform highp sampler2DShadow uSpS;\n' : '') + ('dens' in t ? `#define DENS ${t.dens}\n` + G_DENS : '') + FN(t.f);
  return post('T_' + t.id, body + G_MAIN, ta);
}
function layers(P, u, texs, w, h, d, setTex) { gl.bindFramebuffer(gl.FRAMEBUFFER, layerFB); gl.drawBuffers([gl.COLOR_ATTACHMENT0]); gl.viewport(0, 0, w, h); if (u.uTg) gl.uniform4f(u.uTg, w, h, 1 / w, 1 / h); gl.bindVertexArray(voidVAO); for (let k = 0; k < d; k++) { if (setTex) setTex(k); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, texs[k % texs.length], 0, k); gl.uniform1f(u.uSl, k); gl.drawArrays(gl.TRIANGLES, 0, 3); } }
function froxels(s, t) {
  const o = t.run.froxel, x = s.fx, gx = (k, d) => (t.x && t.xm[k] ? +xv(t, t.x.find((q) => q[0] === k)) : d), gp = gx('GPX', 8), gn = gx('GSP', 0.8), keep = o.TORCH ? twv(t) : gx('HWT', 0.92); if (s.gp !== gp) { for (const k of ['a', 'b', 's0', 's1']) if (x[k]) { gl.deleteTexture(x[k]); delete x[k]; } s.gp = gp; s.has = 0; }
  if (!x.a) { x.w = 0; const cells = clamp(14400 * 64 / (gp * gp), 400, 38000), w = Math.round(Math.sqrt(cells * W / Hh)), h = Math.round(cells / w); s.fw = w; s.fh = h; delete x.w; x.a = vol(w, h, FXD); x.b = vol(w, h, FXD); x.s0 = vol(w, h, FXD); x.s1 = vol(w, h, FXD); }
  const w = s.fw, h = s.fh, df = (t.xd || '') + fxDef(o), P = post('FXL' + JSON.stringify(o) + (t.x ? t.id : ''), G_FX + G_DENS + FX_LIGHT, df), u = use(P);
  setX(u, t); if (u.uVol) gl.uniform4fv(u.uVol, vols(t.run.vols)); if (u.uSpark) gl.uniform4fv(u.uSpark, new Float32Array(sparks().flat()));
  if (u.uPuff) { const a = new Float32Array(64); for (let i = 0; i < 16; i++) { const q = (time * 0.035 + i / 16) % 1, b = i * 2.4; a.set([12 + Math.cos(b) * 9 + q * 46, 3 + q * 22, -44 + Math.sin(b) * 9 - q * 14, 3 + q * 8], i * 4); } gl.uniform4fv(u.uPuff, a); }
  if (!s.has) { gl.bindFramebuffer(gl.FRAMEBUFFER, layerFB); gl.clearColor(0, 0, 0, 0); for (let k = 0; k < FXD; k++) { gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, x.a, 0, k); gl.clear(gl.COLOR_BUFFER_BIT); } }
  const n = s.has || !o.FTA ? 1 : 6; for (let q = 0; q < n; q++) { [x.a, x.b] = [x.b, x.a]; bindT('uHis', x.b, gl.TEXTURE_3D); if (u.uKeep) gl.uniform1f(u.uKeep, s.has ? keep : q / (q + 1)); gl.uniform1f(u.uFxN, gn); layers(P, u, [x.a], w, h, FXD); }
  const Q = post('FXS', G_FX + FX_SUM), v = use(Q); gl.uniform1f(v.uFxN, gn); s.gn = gn; bindT('uHis', x.a, gl.TEXTURE_3D); layers(Q, v, [x.s0, x.s1], w, h, FXD, (k) => bindT('uPre', k & 1 ? x.s0 : x.s1, gl.TEXTURE_3D)); bindT('uFxA', x.s0, gl.TEXTURE_3D); bindT('uFxB', x.s1, gl.TEXTURE_3D);
}
const org = () => [Math.floor(cam.p[0] / 6) * 6 - 180 + Math.round(view.f[0] * 14) * 6, 0, Math.floor(cam.p[2] / 6) * 6 - 180 + Math.round(view.f[2] * 14) * 6, 0];
function voxels(s, sp) { const x = s.fx; if (!x.v) x.v = vol(60, 60, 24); const P = post('VXL', '#define DENS 1\n' + G_DENS + VX_LIGHT), u = use(P); gl.uniform4f(u.uOrg, ...org()); layers(P, u, [x.v], 60, 60, 24);
  if (sp) { const O = org(); if (!x.p) { x.p = vol(60, 60, 24); x.q = vol(60, 60, 24); s.org = O; gl.bindFramebuffer(gl.FRAMEBUFFER, layerFB); gl.clearColor(0, 0, 0, 0); for (let k = 0; k < 24; k++) { gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, x.p, 0, k); gl.clear(gl.COLOR_BUFFER_BIT); } s.has = 0; }
    const Q = post('SEEP', SEEP_FS), v = use(Q); bindT('uHis', x.v, gl.TEXTURE_3D); const n = s.has ? 2 : 24; for (let i = 0; i < n; i++) { gl.uniform4f(v.uShift, (O[0] - s.org[0]) / 6, (O[2] - s.org[2]) / 6, 0, 0); s.org = O; bindT('uPre', x.p, gl.TEXTURE_3D); layers(Q, v, [x.q], 60, 60, 24); [x.p, x.q] = [x.q, x.p]; } bindT('uFxB', x.p, gl.TEXTURE_3D); }
  bindT('uFxA', x.v, gl.TEXTURE_3D); }
let flu = null, fluT = 0; function fluid(push) {
  if (!flu) { const m = () => single(FL, FL); flu = { a: m(), b: m(), p: m(), q: m(), d: m() }; gl.clearColor(0, 0, 1, 0); for (const k of ['a', 'b']) { gl.bindFramebuffer(gl.FRAMEBUFFER, flu[k].f); gl.clear(gl.COLOR_BUFFER_BIT); } gl.clearColor(0, 0, 0, 0); fluT = time - 1; }
  const f = flu; let n = clamp(Math.round((time - fluT) / 0.033), 0, frame < 3 ? 30 : 3); fluT = time;
  while (n-- > 0) { let u = use(post('fA', FL_ADV)); gl.uniform4f(u.uF, 0.033, push, env.wind * 0.5, env.wind * 0.2); bindT('uA', f.a.I); into(f.b, u); tri(); u = use(post('fD', FL_DIV)); bindT('uA', f.b.I); into(f.d, u); tri(); u = use(post('fJ', FL_JAC)); bindT('uB', f.d.I); for (let k = 0; k < 14; k++) { bindT('uA', f.p.I); into(f.q, u); tri(); [f.p, f.q] = [f.q, f.p]; } u = use(post('fP', FL_PRJ)); bindT('uA', f.p.I); bindT('uB', f.b.I); into(f.a, u); tri(); }
  bindT('uFlu', f.a.I);
}
const FW = 128, fowA = new Float32Array(FW * FW), fowB = new Float32Array(FW * FW), fowD = new Uint8Array(FW * FW * 2), fowT = tex2(FW, FW, gl.RG8, gl.RG, gl.UNSIGNED_BYTE, gl.LINEAR); let fowK = 0;
function war(dt) { const c = 520 / FW, eyes = [[boatP.x, boatP.z, 50], [-85, -40, 44], [LH[0], LH[1], 58]]; if (tap[3] < 5) eyes.push([tap[0], tap[2], 46]); if (!fowK) { fowK = 1; for (let a = 0; a < 6.28; a += 0.2) eyes.push([42 + 14 * Math.cos(a), -40 + 70 * Math.sin(a), 48]); eyes.push([0, 40, 50]); dt = 1; }
  for (let j = 0, i = 0; j < FW; j++) for (let k = 0; k < FW; k++, i++) { const x = (k + 0.5) * c - 250, z = (j + 0.5) * c - 320; let v = 0; for (const e of eyes) { const d = (x - e[0]) ** 2 + (z - e[1]) ** 2, r = e[2]; if (d < r * r * 1.3) v = Math.max(v, sst(r * 1.12, r * 0.88, Math.sqrt(d))); } fowA[i] += (v - fowA[i]) * Math.min(1, dt * 3); if (v > fowB[i]) fowB[i] += (v - fowB[i]) * Math.min(1, dt * 4); fowD[i * 2] = fowA[i] * 255; fowD[i * 2 + 1] = fowB[i] * 255; }
  bindT('uFow', fowT); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, FW, FW, gl.RG, gl.UNSIGNED_BYTE, fowD); }
/* ---------------- Unreal's extras ---------------- */
const xv = (t, q) => (S.x[t.id] && S.x[t.id][q[0]] !== undefined ? S.x[t.id][q[0]] : typeof q[2] === 'string' ? q[2] : q[4]);
const sparks = () => [...Array(24)].map((_, i) => { const a = time * (0.10 + 0.12 * hsh(i, 1)) + i * 2.4, r = 6 + hsh(i, 2) * 26; return [12 + Math.cos(a) * r, 1.6 + hsh(i, 3) * 9 + Math.sin(time * 0.7 + i) * 1.2, -22 - hsh(i, 5) * 40 + Math.sin(a) * r * 0.7, 0.55 + 0.35 * Math.sin(time * 2 + i * 1.7)]; });
function vols(n) {   // far to near, so each can be laid over the last
  const L = n === 5 ? [0, 1, 2, 3, 4].map((k) => [-46 + 30 * k, 0, -46 - 26 * ((k * 1.6) % 2), 20 + 6 * (k % 2)]) : [...Array(n)].map((_, i) => { const x = -120 + hsh(i, 41) * 230, z = 10 - hsh(i, 42) * 260; return [x, Math.max(ground(x, z), 0), z, 11 + hsh(i, 43) * 16]; });
  const d = (q) => (q[0] - cam.p[0]) ** 2 + (q[1] - cam.p[1]) ** 2 + (q[2] - cam.p[2]) ** 2; const pr = (q) => (n === 5 && q[0] === 14 && S.x.uelocal ? (S.x.uelocal.PRI || 0) : 0); L.sort((a, b) => pr(a) - pr(b) || d(b) - d(a)); const a = new Float32Array(128); L.forEach((q, i) => a.set(q, i * 4)); return a;
}
let topM = null, topK = ''; const topO = [0, 0, 170, 0];
function topMap() {   // the lit land drawn from straight above, then blurred by its own smaller copies
  if (!topM) { const c = hdr(512, 512, gl.LINEAR, 10); topM = { c, f: fbo([c], tex2(512, 512, gl.DEPTH_COMPONENT24, 0, 0, gl.NEAREST)) }; }
  const R = topO[2], cx = Math.round((cam.p[0] + view.f[0] * 110) / 8) * 8, cz = Math.round((cam.p[2] + view.f[2] * 110) / 8) * 8, k = [cx, cz, ...view.key.map((q) => q.toFixed(3)), env.sun].join(); topO[0] = cx; topO[1] = cz;
  if (k !== topK) { topK = k; gl.bindFramebuffer(gl.FRAMEBUFFER, topM.f); gl.viewport(0, 0, 512, 512); gl.clearColor(0, 0, 0, 0); gl.enable(gl.DEPTH_TEST); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); geometry(3, 0, new Float32Array([1 / R, 0, 0, 0, 0, 0, -1 / 160, 0, 0, 1 / R, 0, 0, -cx / R, -cz / R, 1 - 10 / 160, 1])); gl.disable(gl.DEPTH_TEST); bindT('uTop', topM.c); gl.generateMipmap(gl.TEXTURE_2D); }
  bindT('uTop', topM.c);
}
let spotM = null; function spotMap() {   // one lamp in the wood with its own shadow map; nothing it lights moves, so once is enough
  if (!spotM) {
    const t = tex2(1024, 1024, gl.DEPTH_COMPONENT24, 0, 0, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); const f = fbo([], t);
    const L = [-147, ground(-147, -233) + 5.5, -233], D = norm([-114 - L[0], ground(-118, -196) + 2 - L[1], -197 - L[2]]), r = norm(cross(D, [0, 1, 0])), u = cross(r, D), c = 1 / Math.tan(0.96), n = 0.5, fa = 160;
    const Vw = new Float32Array([r[0], u[0], -D[0], 0, r[1], u[1], -D[1], 0, r[2], u[2], -D[2], 0, -dot(r, L), -dot(u, L), dot(D, L), 1]), M = mul(new Float32Array([c, 0, 0, 0, 0, c, 0, 0, 0, 0, -(fa + n) / (fa - n), -1, 0, 0, -2 * fa * n / (fa - n), 0]), Vw);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.viewport(0, 0, 1024, 1024); gl.enable(gl.DEPTH_TEST); gl.clear(gl.DEPTH_BUFFER_BIT); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2); geometry(4, 0, M); gl.disable(gl.POLYGON_OFFSET_FILL); gl.disable(gl.DEPTH_TEST); spotM = { t, L, D, M };
  }
  bindT('uSpS', spotM.t); return spotM;
}
const tex3 = (w, h, d, ifmt, fmt, type, filt, data) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + 13); gl.bindTexture(gl.TEXTURE_3D, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage3D(gl.TEXTURE_3D, 0, ifmt, w, h, d, 0, fmt, type, data); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, k, filt); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, k, gl.CLAMP_TO_EDGE); return t; };
let proT = null; function probes() {   // every window and lamp added into a 64 x 64 x 12 grid, once
  if (!proT) {
    const D = new Float32Array(64 * 64 * 12 * 4), L = [...lamps.map((l) => [...l.slice(0, 3), 0, 0, 0.42]), ...windows.map((w) => [...w, 0.30])]; let i = 0;
    for (let k = 0; k < 12; k++) for (let j = 0; j < 64; j++) for (let q = 0; q < 64; q++, i += 4) { const x = -170 + (q + 0.5) * 5, y = (k + 0.5) * 3, z = -220 + (j + 0.5) * 5; let s = 0; for (const l of L) { const dx = x - l[0], dy = y - l[1], dz = z - l[2], d2 = dx * dx + dy * dy + dz * dz; if (d2 > 9000) continue; let v = l[5] * 2.6 / (d2 + 6); if (l[3] || l[4]) v *= Math.max(0, (dx * l[3] + dz * l[4]) / Math.sqrt(d2 + 0.1)) * 2.2 + 0.05; if (d2 > 80 && Math.max(ground(l[0] + dx * 0.5, l[2] + dz * 0.5), 0) > l[1] + dy * 0.5) v = 0; s += v; } D[i] = s; D[i + 1] = s * 0.60; D[i + 2] = s * 0.27; }
    proT = tex3(64, 64, 12, gl.RGBA16F, gl.RGBA, gl.FLOAT, gl.LINEAR, D);
  }
  bindT('uPro', proT, gl.TEXTURE_3D);
}
let svtT = null; function sparse() {   // record a fog cloud, then keep only the blocks that hold something
  if (!svtT) {
    const X = 64, Y = 32, Z = 64, d = new Float32Array(X * Y * Z), at = (x, y, z) => x < 0 || y < 0 || z < 0 || x >= X || y >= Y || z >= Z ? 0 : d[(z * Y + y) * X + x], blobs = [...Array(30)].map((_, i) => { const a = i / 30 * 7.2 + 0.4, r = 5 + i * 0.72; return [32 + Math.cos(a) * r, 5 + hsh(i, 61) * 7 + (i > 22 ? (i - 22) * 1.6 : 0), 32 + Math.sin(a) * r, 4 + hsh(i, 62) * 4.5]; });
    for (let z = 0, i = 0; z < Z; z++) for (let y = 0; y < Y; y++) for (let x = 0; x < X; x++, i++) { let m = 0; for (const b of blobs) { const q = 1 - Math.hypot(x - b[0], (y - b[1]) * 1.15, z - b[2]) / b[3]; if (q > m) m = q; } if (m > 0) { const n = (fbm(x * 0.17 + z * 0.05, y * 0.2 + z * 0.16, 3) - 0.44) * 1.5; d[i] = clamp((m + n - 0.05) * 1.7, 0, 1); } }
    const pg = new Uint8Array(8 * 4 * 8 * 4), al = new Uint8Array(60 ** 3); let n = 0;
    for (let k = 0; k < 8; k++) for (let j = 0; j < 4; j++) for (let i = 0; i < 8; i++) { let any = 0; for (let z = -1; z < 9 && !any; z++) for (let y = -1; y < 9 && !any; y++) for (let x = -1; x < 9; x++) if (at(i * 8 + x, j * 8 + y, k * 8 + z) > 0.01) { any = 1; break; } if (!any || n >= 216) continue; const t = [n % 6, (n / 6 | 0) % 6, n / 36 | 0]; pg.set([...t, 255], ((k * 4 + j) * 8 + i) * 4); for (let z = 0; z < 10; z++) for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) al[((t[2] * 10 + z) * 60 + t[1] * 10 + y) * 60 + t[0] * 10 + x] = at(i * 8 + x - 1, j * 8 + y - 1, k * 8 + z - 1) * 255; n++; }
    svtT = { n, p: tex3(8, 4, 8, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.NEAREST, pg), a: tex3(60, 60, 60, gl.R8, gl.RED, gl.UNSIGNED_BYTE, gl.LINEAR, al) };
  }
  bindT('uPg', svtT.p, gl.TEXTURE_3D); bindT('uAl', svtT.a, gl.TEXTURE_3D);
}
const rawS = gl.createSampler(); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.samplerParameteri(rawS, k, gl.NEAREST); gl.samplerParameteri(rawS, gl.TEXTURE_COMPARE_MODE, gl.NONE); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.samplerParameteri(rawS, k, gl.CLAMP_TO_EDGE);
function setL(u, n) { const c = [0, 1, 2].map((i) => cam.p[i] + view.f[i] * 62), d3 = (a) => dot(c, a) - a[3], q = 4 / 600; gl.uniform4f(u.uLx, ...view.lx); gl.uniform4f(u.uLy, ...view.ly); if (u.uLz) gl.uniform4f(u.uLz, ...view.lz); gl.uniform4f(u.uLc, clamp(Math.round((d3(view.lx) / 600 + 0.5) / q) * q, 0.18, 0.82), clamp(Math.round((d3(view.ly) / 600 + 0.5) / q) * q, 0.18, 0.82), 0.34, n); }
function extrude(s, n) { const m = s.get('misc', W, Hh, 1); into(m); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); const u = use(prog('ext', G_HEAD + EXT_VS, G_HEAD + G_SAMP + EXT_FS)); setL(u, n); bindT('uShR', shadT); gl.bindSampler(UNIT.uShR, rawS); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.bindVertexArray(voidVAO); gl.drawArrays(gl.TRIANGLES, 0, n * n * 6 + 6); gl.disable(gl.BLEND); gl.bindSampler(UNIT.uShR, null); bindT('uShR', RT.rc); bindT('uMisc', m.I); }
const BC = [6, 19, -74]; function setB(u) { const k = view.lx, y = view.ly, z = view.lz, R = 60; gl.uniform4f(u.uBx, k[0] / R, k[1] / R, k[2] / R, -dot(BC, k) / R); gl.uniform4f(u.uBy, y[0] / R, y[1] / R, y[2] / R, -dot(BC, y) / R); gl.uniform4f(u.uBz, z[0], z[1], z[2], dot(BC, z) + 60); if (u.uBc) gl.uniform4f(u.uBc, ...BC, 0); }
function beerMap(s) { const m = s.t.bm || (s.t.bm = single(160, 160)); const u = use(post('beerm', SVT_G + BEER_FS)); setB(u); into(m, u); tri(); bindT('uMisc', m.I); }
const PANES = [[[-14, 0.4, -46], [-4, 0.4, -46], 6, [0.10, 0.45, 0.42]], [[12, 0.4, -30], [22, 0.4, -34], 7, [0.75, 0.30, 0.08]], [[14, 0.4, 44], [15, 0.4, -150], 7, [0.12, 0.30, 0.65]], [[-3.5, 0.4, 50], [-3, 0.4, -150], 7, [0.65, 0.10, 0.12]], [[-13, 0.4, 8], [-5, 0.4, 5], 6, [0.62, 0.52, 0.12]]];
function glass() { const u = use(prog('glass', G_HEAD + G_SAMP + GLASS_VS, G_HEAD + G_SAMP + GLASS_FS)); gl.bindVertexArray(voidVAO); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); for (const [a, b, h, c] of PANES) { gl.uniform4fv(u.uQ, [...a, 0, ...b, 0, a[0], a[1] + h, a[2], 0, b[0], b[1] + h, b[2], 0]); gl.uniform4f(u.uTint, ...c, 0.42); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); } gl.disable(gl.BLEND); }
function tiles(s, V) { const T = Math.max(24, Math.round(Math.max(W, Hh) / 14)), w = Math.ceil(W / T), h = Math.ceil(Hh / T); if (!s.t.tl) { const I = tex2(w, h, gl.R32UI, gl.RED_INTEGER, gl.UNSIGNED_INT, gl.NEAREST); s.t.tl = { w, h, I, f: fbo([I]), del() { gl.deleteTexture(I); gl.deleteFramebuffer(this.f); } }; } const u = use(prog('tile', VFULL, G_HEAD + 'uniform vec4 uVol[32]; uniform vec4 uTg;\n' + TILE_FS)); into(s.t.tl); gl.uniform4fv(u.uVol, V); gl.uniform4f(u.uK, T, 0, 0, 0); tri(); bindT('uTile', s.t.tl.I); return T; }
/* cards */
const cardA = gl.createVertexArray(), cardB = gl.createBuffer(); gl.bindVertexArray(cardA); gl.bindBuffer(gl.ARRAY_BUFFER, cardB); for (const [i, o] of [[0, 0], [1, 16]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, o); gl.vertexAttribDivisor(i, 1); }
const MODE = { hard: 0, soft: 1, puffs: 2, shells: 3, six: 4, beams: 5, halo: 6, sparks: 7, oit: 2, motes: 8 };
function cards(kind, v) {
  let m = MODE[kind]; const L = [], wrap = (a, n) => ((a % n) + n) % n;
  if (m <= 1) for (let i = 0; i < 26; i++) L.push([-60 + hsh(i, 1) * 130, 0, 22 - i * 7.5, 22 + hsh(i, 2) * 14, 4.5 + hsh(i, 3) * 4, hsh(i, 4), 1, 0]);
  else if (m === 8) for (let i = 0; i < v; i++) { const f = (k, c, n, d) => { const q = hsh(i, k) * n + d - c; return c - n / 2 + ((q % n) + n) % n; }; L.push([f(71, cam.p[0], 22, wx * 0.25 + Math.sin(time * 0.4 + i) * 0.4), Math.max(f(72, cam.p[1] + 1, 9, Math.sin(time * 0.3 + i * 1.7) * 0.5), ground(cam.p[0], cam.p[2])), f(73, cam.p[2], 22, wz * 0.25 + Math.cos(time * 0.35 + i) * 0.4), 0.012, 0, 0, 0.4 + hsh(i, 74), 0]); }
  else if (m === 2) for (let i = 0; i < 320; i++) { const s = 7 + hsh(i, 2) * 9; L.push([-90 + wrap(hsh(i, 1) * 190 + wx, 190), 1.5 + hsh(i, 5) * hsh(i, 6) * 13, 30 - hsh(i, 3) * 200, s, s, hsh(i, 4), 0.35 + 0.4 * hsh(i, 7), hsh(i, 8) * 6.28 + time * 0.05 * (hsh(i, 9) - 0.5)]); }
  else if (m === 4) for (let i = 0; i < 46; i++) { const s = 9 + hsh(i, 2) * 9; L.push([-60 + wrap(hsh(i, 1) * 150 + wx * 0.6, 150), 4 + hsh(i, 5) * 10, -12 - hsh(i, 3) * 130, s, s, hsh(i, 4), 0.9, 0]); }
  else if (m === 3) for (let i = 0; i < 20; i++) L.push([cam.p[0], 0.25 + i / 20 * v, cam.p[2] - 60, 330, 1, i / 20, 1, 0]);
  else if (m === 5) for (let i = 0; i < 44; i++) { const x = -118 + (hsh(i, 1) - 0.72) * 90, z = -196 - hsh(i, 2) * 70; L.push([x, ground(x, z) + 13 + hsh(i, 3) * 5, z, 0.5 + hsh(i, 4) * 1.3, 24, hsh(i, 5), 1, 0]); }
  else if (m === 7) { for (const q of sparks()) L.push([q[0], q[1], q[2], 0.55, 0, 0, 1 + q[3] * 2.4, 0]); m = 6; }
  else { for (const l of lamps) L.push([l[0], l[1], l[2], 1.7 * v, 0, 0, 1, 0]); L.push([...BEAM, 7 * v, 0, 0, 1.4, 0]); }
  if (kind === 'oit' && v < 1.5) L.sort((a, b) => a[5] - b[5]); else if (m === 3) { L.sort((a, b) => Math.abs(b[1] - cam.p[1]) - Math.abs(a[1] - cam.p[1])); } else { const d = (q) => (q[0] - cam.p[0]) * view.f[0] + (q[2] - cam.p[2]) * view.f[2]; L.sort((a, b) => d(b) - d(a)); }
  const u = use(prog('card', G_HEAD + G_SAMP + CARD_VS, G_HEAD + G_SAMP + CARD_FS)); gl.uniform1i(u.uMode, m); gl.uniform4f(u.uOit, kind === 'oit' ? 1 : 0, kind === 'oit' && v > 0.5 && v < 1.5 ? 1 : 0, 0, 0); if (kind === 'oit') slider(0.75); bindT('uPuffT', puffT); gl.bindVertexArray(cardA); gl.bindBuffer(gl.ARRAY_BUFFER, cardB); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(L.flat()), gl.DYNAMIC_DRAW); gl.enable(gl.BLEND); if (kind === 'oit' && v > 0.5 && v < 1.5) gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE_MINUS_SRC_ALPHA); else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, L.length); gl.disable(gl.BLEND);
}
function runFog(s, t, dt) {   // leaves the added light in .I and the scene's share in .T
  const r = t.run || {}, v = twv(t), key = t.id; if (s.id !== key) { s.id = key; s.has = 0; } slider(v); gl.disable(gl.SCISSOR_TEST); const hw = W >> 1, hh = Hh >> 1; let u;
  const VL = r.vols ? vols(r.vols) : null; if (r.baked) probes(); if (r.top) topMap(); if (r.svt) sparse(); const sp = r.spot ? spotMap() : null, TL = r.tile ? tiles(s, VL) : 0;
  if (r.occ) { const a = s.get('ra', hw, hh, 1), b = s.get('rb', hw, hh, 1); u = use(post('occ', OCC_FS)); for (const [src, dst, x, y] of [[b, a, 0, xv(t, t.x[0])], [a, b, 1, 0.85], [b, a, 2, 0.85 / 12]]) { bindT('uI', src.I); into(dst, u); gl.uniform4f(u.uK, x, y, 0, 0); tri(); } bindT('uMisc', a.I); }
  if (r.ext) extrude(s, v); if (r.beer) beerMap(s);
  if (r.froxel) froxels(s, t); if (r.voxel) voxels(s, r.seep); if (r.fluid) { fluid(v); } if (r.fow) war(dt);
  if (r.mesh) { const m = s.get('misc', W, Hh, 1); into(m); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); u = use(prog('thick', G_HEAD + THICK_VS, G_HEAD + THICK_FS)); gl.uniform4fv(u.uAt, [-14, 10, -52, 8.5, 30, 12, -76, 10, 62, 11, -50, 8]); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.bindVertexArray(knot.a); gl.drawArraysInstanced(gl.TRIANGLES, 0, knot.n, 3); gl.disable(gl.BLEND); bindT('uMisc', m.I); }
  if (r.radial) { const a = s.get('ra', hw, hh, 1), b = s.get('rb', hw, hh, 1); u = use(post('mask', MASK_FS)); into(a, u); tri(); u = use(post('rad', RAD_FS)); bindT('uI', a.I); into(b, u); gl.uniform4f(u.uK, 0.75, 0, 0.045, 2.0); tri(); bindT('uI', b.I); into(a, u); gl.uniform4f(u.uK, 0.75 / 12, 1, 0, 1); tri(); bindT('uMisc', a.I); }
  if (r.epi) { const a = s.t.ep || (s.t.ep = single(256, 512, gl.NEAREST)); u = use(post('epi', EPI_FS)); into(a, u); gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, 256, Math.round(v)); tri(); gl.disable(gl.SCISSOR_TEST); bindT('uMisc', a.I); }
  const P = techProg(t); u = use(P); if (u.uOrg) gl.uniform4f(u.uOrg, ...org()); setX(u, t); if (u.uFxN) gl.uniform1f(u.uFxN, s.gn || 0.8); if (r.ext) setL(u, v); if (u.uBx) setB(u); if (u.uTopO) gl.uniform4f(u.uTopO, ...topO); if (VL && u.uVol) gl.uniform4fv(u.uVol, VL); if (u.uVolN) gl.uniform4f(u.uVolN, r.vols, TL, 0, 0); if (sp) { gl.uniformMatrix4fv(u.uSpM, false, sp.M); gl.uniform4f(u.uSpP, ...sp.L, 0); gl.uniform4f(u.uSpD, ...sp.D, 0); } let out = r.half ? s.get('raw', hw, hh) : s.get('full', W, Hh); into(out, u); tri();
  if (r.blur && v > 0.5) { const b = s.get('bl', hw, hh); u = use(post('blur', BLUR_FS)); for (const [f, g, x, y] of [[out, b, 1, 0], [b, out, 0, 1]]) { bindT('uI', f.I); bindT('uTr', f.T); into(g, u); gl.uniform2f(u.uDir, x, y); tri(); } }
  if (r.ta) { const a = s.get('h0', hw, hh), b = s.get('h1', hw, hh), [src, dst] = s.fl ? [a, b] : [b, a]; s.fl = !s.fl; u = use(post('ta', TA_FS)); bindT('uI', out.I); bindT('uTr', out.T); bindT('uHI', src.I); bindT('uHT', src.T); into(dst, u); gl.uniform4f(u.uK, r.keep ? v : r.conv ? 0.95 : 0.9, s.has && prevVP ? 1 : 0, r.conv || (r.fluid && 0) ? 0 : 1, r.turn ? 1 : 0); tri(); out = dst; }
  if (r.half) { const f = s.get('full', W, Hh); u = use(post('up', UP_FS)); bindT('uI', out.I); bindT('uTr', out.T); into(f, u); gl.uniform4f(u.uK, hw, hh, r.naive && v > 0.5 ? 1 : 0, 0); tri(); out = f; }
  if (r.cards === 'oit' && v > 0.5 && v < 1.5) { const a = s.get('oi', W, Hh); gl.bindFramebuffer(gl.FRAMEBUFFER, a.f); gl.viewport(0, 0, W, Hh); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 1]); gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 1]); cards('oit', v); const q = use(post('oitr', OIT_FS)); bindT('uI', a.I); bindT('uTr', a.T); into(out, q); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); tri(); gl.disable(gl.BLEND); }
  else if (r.cards) { gl.bindFramebuffer(gl.FRAMEBUFFER, out.f); gl.viewport(0, 0, W, Hh); cards(r.cards, v); }
  if (r.glass) { gl.bindFramebuffer(gl.FRAMEBUFFER, out.f); gl.viewport(0, 0, W, Hh); glass(); }
  s.has = 1; return out;
}
function compose(o, t, x0, x1, s) { const u = use(post('comp', COMP_FS)); bindT('uI', o ? o.I : RT.rc); bindT('uTr', o ? o.T : RT.rc); gl.bindFramebuffer(gl.FRAMEBUFFER, RT.ldrF); gl.viewport(0, 0, W, Hh); gl.enable(gl.SCISSOR_TEST); gl.scissor(x0, 0, Math.max(0, x1 - x0), Hh); gl.uniform4f(u.uK, t && t.comp === 'blur' ? twv(t) : 0, t && t.comp === 'shade' ? twv(t) : t && t.comp === 'cloud' ? -Math.max(twv(t), 0.001) : 0, S.show, o ? 1 : 0); const fs = t && t.comp === 'blur' ? t.x.map((q) => xv(t, q)) : [1, 1, 1, 0]; gl.uniform4f(u.uFs, ...fs); gl.uniform1f(u.uBs, t && t.comp === 'beer' && s ? twv(t) : 0); bindT('uMisc', RT.rc); if (t && t.comp === 'beer' && s) { setB(u); bindT('uMisc', s.t.bm.I); } tri(); gl.disable(gl.SCISSOR_TEST); }
function render(dt) {
  size(); uniforms(dt); const t = cur(), l = S.left === 'none' ? null : TECH.find((q) => q.id === S.left), vt = [t, S.cmp && l].find((q) => q && q.vtx); drawScene(vt ? 3.912 / env.vis * twv(vt) : 0);
  const sx = S.cmp ? Math.round(W * S.split) : 0; if (S.cmp && sx > 0) { const o = l ? runFog(slots[1], l, dt) : null; compose(o, l, 0, sx, slots[1]); } if (sx < W) { const o = S.on ? runFog(slots[0], t, dt) : null; compose(o, S.on ? t : null, sx, W, slots[0]); }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height); const u = use(post('aa', AA_FS)); bindT('uI', RT.ldr); gl.uniform4f(u.uK, 1, 0, 1 / canvas.width, 1 / canvas.height); tri(); prevVP = view.VP; prevP = view.p; frame++;
}
