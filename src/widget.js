// Uses only what the game offers to widgets: camera, car position, sound levels. Nothing is sent to other players.
// Car axes: x ahead, y left, z up, metres. Matrices are row-vector, row-major, as the game sends them.
// Camera, sound and placing work as in Trunk Speakers and Neon.
(() => {
  'use strict';
  const W = window.nfsu2Widget, $ = (id) => document.getElementById(id), DOOK = /*MODEL*/null, NAME = String(DOOK.name || 'Dook').slice(0, 24), N$ = NAME.replace(/[&<>"'`]/g, '');
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), RAD = Math.PI / 180, mix = (a, b, k) => a + (b - a) * k;
  const DEFAULTS = {}; for (const s of W.manifest.settings) if (s.type !== 'button') DEFAULTS[s.key] = s.default;
  const cleanCfg = (s) => { const c = { ...DEFAULTS }; for (const k in c) if (s && typeof s[k] === typeof c[k] && (typeof c[k] !== 'number' || Number.isFinite(s[k]))) c[k] = s[k]; return c; };
  let cfg = cleanCfg(W.settings);

  // ---- Small maths ----
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], sub = (a, b) => add(a, b, -1), scale = (a, k) => a.map((x) => x * k);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.hypot(...a), unit = (a) => { const l = len(a) || 1; return a.map((x) => x / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const mul = (a, b) => { const o = new Array(16); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) o[r * 4 + c] = a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + a[r * 4 + 3] * b[12 + c]; return o; };
  const apply = (p, m) => [0, 1, 2, 3].map((c) => p[0] * m[c] + p[1] * m[4 + c] + p[2] * m[8 + c] + m[12 + c]);
  function inverse(m) { // Gauss-Jordan
    const a = []; for (let r = 0; r < 4; r++) a.push([...m.slice(r * 4, r * 4 + 4), ...[0, 1, 2, 3].map((c) => +(c === r))]);
    for (let c = 0; c < 4; c++) {
      let p = c; for (let r = c + 1; r < 4; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
      if (Math.abs(a[p][c]) < 1e-12) return null;
      [a[c], a[p]] = [a[p], a[c]]; const d = a[c][c]; a[c] = a[c].map((x) => x / d);
      for (let r = 0; r < 4; r++) if (r !== c) { const f = a[r][c]; if (f) a[r] = a[r].map((x, i) => x - f * a[c][i]); }
    }
    return a.flatMap((r) => r.slice(4));
  }
  // Turns as quaternions [x, y, z, w]. In rest every bone has the car's axes: turning about x tilts, about y nods, about z looks around
  const Q0 = [0, 0, 0, 1], qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
  const qinv = (q) => [-q[0], -q[1], -q[2], q[3]], qturn = (q, v) => { const t = scale(cross(q, v), 2); return add(add(v, t, q[3]), cross(q, t)); };
  const axis = (n, a) => { const s = Math.sin(a / 2); return [n[0] * s, n[1] * s, n[2] * s, Math.cos(a / 2)]; };
  const euler = (r) => (r ? qmul(axis([0, 0, 1], r[2] * RAD), qmul(axis([0, 1, 0], r[1] * RAD), axis([1, 0, 0], r[0] * RAD))) : Q0);
  const angles = ([x, y, z, w]) => [Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)), Math.asin(clamp(2 * (w * y - z * x), -1, 1)), Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z))].map((a) => a / RAD);
  function qframe(X, Y, Z) { // axes -> turn
    const t = X[0] + Y[1] + Z[2]; let q;
    if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(Y[2] - Z[1]) / s, (Z[0] - X[2]) / s, (X[1] - Y[0]) / s, s / 4]; }
    else if (X[0] > Y[1] && X[0] > Z[2]) { const s = Math.sqrt(1 + X[0] - Y[1] - Z[2]) * 2; q = [s / 4, (Y[0] + X[1]) / s, (Z[0] + X[2]) / s, (Y[2] - Z[1]) / s]; }
    else if (Y[1] > Z[2]) { const s = Math.sqrt(1 + Y[1] - X[0] - Z[2]) * 2; q = [(Y[0] + X[1]) / s, s / 4, (Z[1] + Y[2]) / s, (Z[0] - X[2]) / s]; }
    else { const s = Math.sqrt(1 + Z[2] - X[0] - Y[1]) * 2; q = [(Z[0] + X[2]) / s, (Z[1] + Y[2]) / s, s / 4, (X[1] - Y[0]) / s]; }
    const l = Math.hypot(...q); return q.map((x) => x / l);
  }
  const look = (a, h) => { const X = unit(a), Y = unit(add(h, X, -dot(h, X))); return qframe(X, Y, cross(X, Y)); };      // a stays exact, h as near as possible
  const swing = (a, h, b, k) => qmul(look(b, k), qinv(look(a, h)));                                                       // the turn that brings a to b and h to k
  const between = (a, b, k) => { a = unit(a); b = unit(b); const c = cross(a, b), l = len(c); return l < 1e-6 ? Q0 : axis(scale(c, 1 / l), Math.atan2(l, dot(a, b)) * k); };

  // ---- Dook: bones and limbs ----
  const BONES = DOOK.bones.map(([name, up, ...p]) => ({ name, up, at: p.slice(0, 3), end: p.slice(3) })), BI = Object.fromEntries(BONES.map((b, i) => [b.name, i])), REST = (n) => BONES[BI[n]].at;
  const LIMBS = { hL: ['Hand', 1], hR: ['Hand', -1], fL: ['Foot', 1], fR: ['Foot', -1] }, LNAME = { hL: 'Left hand', hR: 'Right hand', fL: 'Left foot', fR: 'Right foot' }, side = (s) => (s > 0 ? '.L' : '.R');
  const JOINTS = { Spine: 'Belly', Chest: 'Chest', Neck: 'Neck', Head: 'Head', 'Shoulder.L': 'Left shoulder', 'Shoulder.R': 'Right shoulder', 'Ear01.L': 'Left ear', 'Ear01.R': 'Right ear', Eyes: 'Eyes', Tail: 'Tail' }; for (const [k, re] of [['Ear01.L', /^Ear01\.L/], ['Ear01.R', /^Ear01\.R/], ['Eyes', /^Eye\./], ['Tail', /^Tail/], ['Shoulder.L', /^Shoulder/], ['Shoulder.R', /^Shoulder/]]) if (!BONES.some((b) => re.test(b.name))) delete JOINTS[k];
  const FACES = Object.fromEntries(Object.entries({ calm: 'Normal', smug: 'Smug', happy: 'Happy', growl: 'Angry', shock: 'Startled', blink: 'Eyes shut' }).filter(([k]) => k === 'calm' || DOOK.morphs.some((m) => m[0] === k)));
  const has = (re) => BONES.some((b) => re.test(b.name)), SEG = Math.max(1, ...BONES.map((b) => +(b.name.match(/^(?:Index|Middle|Ring|Pinky)0(\d)/)?.[1] || 0))), PALM = DOOK.palm || .082, HIP = REST('Hips')[2], ANKLE = REST('Foot.L')[2], RAISE = clamp(.5379 - (REST('Head')[2] - HIP), -.15, .25);   // short in the back: sits higher, so the eyes are level with the windows

  // ---- What is saved for each car ----
  const RANGE = { x: [-3.5, 3.5], y: [-2.5, 2.5], z: [-.2, 2.4], deg: [-180, 180], big: [.4, 1.6], r: [.08, .3], tilt: [-20, 90], curl: [0, 100], pc: [0, 200] }, lim = (v, k, d) => (Number.isFinite(v) ? clamp(v, ...RANGE[k]) : d);
  const vec = (p, d) => (Array.isArray(p) && p.length === 3 ? p.map((v, i) => lim(v, 'xyz'[i], d[i])) : [...d]), degs = (p, d = [0, 0, 0]) => (Array.isArray(p) && p.length === 3 ? p.map((v, i) => lim(v, 'deg', d[i])) : [...d]);
  const limb = (p, o = {}) => ({ on: 'free', p, swing: 0, rot: [0, 0, 0], curl: 20, ...o });
  const DRIVE = () => ({ p: [-.44, .36, .33 + RAISE], turn: [0, -16, 0], big: .95, face: 'calm', wheel: { p: [-.09, .36, .77], r: .165, tilt: 24, on: true }, rot: { Spine: [0, -4, 0], Chest: [0, 6, 0], Neck: [0, 8, 0], Head: [0, 6, 0], Tail: [0, 55, 80] },
    limbs: { hL: limb([-.1, .5, .84], { on: 'wheel', curl: 62 }), hR: limb([-.1, .22, .84], { on: 'wheel', curl: 62 }), fL: limb([.12, .46, .17], { rot: [0, -25, 0] }), fR: limb([.14, .27, .17], { rot: [0, -25, 0] }) } });
  const POSES = {
    drive: { name: 'Driving', clip: 'panes', make: DRIVE },
    cruise: { name: 'One hand, leaning back', clip: 'panes', make: () => { const o = DRIVE(); o.turn = [0, -26, 0]; o.face = 'smug'; o.rot.Neck = [0, 14, 0]; o.rot.Head = [4, 10, -8]; o.limbs.hL.swing = 18; o.limbs.hR = limb([-.2, .1, .52], { curl: 30, swing: -10 }); return o; } },
    sill: { name: 'Arm out of the window', clip: 'panes', make: () => { const o = DRIVE(); o.p = [-.42, .43, .38 + RAISE]; o.wheel.p[1] = .38; o.face = 'smug'; o.rot.Head = [0, 6, 10]; o.limbs.hL = limb([-.14, .83, .95], { curl: 25, swing: 78 }); return o; } },
    trunk: { name: 'Sitting on the trunk edge', clip: 'free', make: () => ({ p: [-1.86, 0, .84], turn: [0, -6, 180], big: .95, face: 'happy', wheel: { p: [-.09, .36, .77], r: .165, tilt: 24, on: false }, rot: { Neck: [0, 8, 0], Tail: [0, 70, 60] }, limbs: { hL: limb([-1.80, -.30, .80], { curl: 15, swing: 25 }), hR: limb([-2.02, .47, 1.40], { curl: 8, swing: 35, rot: [0, 0, 0] }), fL: limb([-2.22, -.11, .33], { rot: [0, 10, 0] }), fR: limb([-2.24, .13, .38], { rot: [0, 10, 0] }) } }) },
    stand: { name: 'Standing beside the car', clip: 'free', make: () => ({ p: [.2, 1.35, .66], turn: [0, 0, 70], big: 1, face: 'smug', wheel: { p: [-.09, .36, .77], r: .165, tilt: 24, on: false }, rot: { Chest: [0, -3, 0], Head: [4, 4, 8] }, limbs: { hL: limb([-.06, 1.42, .62], { curl: 25, swing: 10 }), hR: limb([.47, 1.30, .72], { curl: 35, swing: 30 }), fL: limb([.10, 1.40, .03]), fR: limb([.29, 1.30, .03]) } }) },
  };
  // Panes: windows he shows through, and masks he hides behind. sym: pair = one on each side of the car, across = one that spans it, one = just this
  const pt = (p, rays = []) => ({ p, rays }), pane = (name, kind, sym, pts, o = {}) => ({ name, kind, sym, on: true, flat: false, trunk: false, dark: 0, pts: pts.map((p) => pt([...p])), ...o }), POINTS = 12, PANES = 12;
  const PANES0 = () => [
    pane('Door windows', 'show', 'pair', [[.55, .69, .88], [.12, .56, 1.23], [-.44, .54, 1.26], [-.50, .70, .90]]), pane('Rear side windows', 'show', 'pair', [[-.57, .70, .90], [-.52, .54, 1.26], [-.94, .54, 1.21], [-1.15, .68, .93]]),
    pane('Windscreen', 'show', 'across', [[.86, .62, .88], [.55, .60, 1.08], [.21, .52, 1.27]]), pane('Back window', 'show', 'across', [[-1.68, .54, .96], [-1.36, .54, 1.13], [-1.05, .49, 1.27]])];
  const TRUNK0 = () => pane('Trunk opening', 'show', 'across', [[-2.05, .42, .66], [-1.93, .52, .88], [-1.3, .52, 1.0]], { trunk: true });
  const GLASS = { clear: { name: 'Clear', dark: 10, tint: 10, color: '#3a4a50', haze: 0, shade: 25, see: 95 }, light: { name: 'Light tint', dark: 35, tint: 35, color: '#2c3c44', haze: 8, shade: 40, see: 90 }, dark: { name: 'Dark tint', dark: 60, tint: 45, color: '#1c262c', haze: 14, shade: 50, see: 85 }, limo: { name: 'Limo', dark: 80, tint: 55, color: '#101418', haze: 20, shade: 55, see: 75 } };
  const GROWS = { dark: 'Darken', tint: 'Tint strength', haze: 'Haze on the glass', shade: 'Darker lower down', see: `How solid ${N$} is` }, cleanGlass = (g) => { const o = {}; for (const k in GROWS) o[k] = Number.isFinite(g?.[k]) ? clamp(g[k], 0, 100) : GLASS.light[k]; o.color = /^#[0-9a-f]{6}$/i.test(g?.color) ? g.color : GLASS.light.color; return o; };
  let glass0 = null; try { glass0 = JSON.parse(W.getKV('glass') || 'null'); } catch { /* the usual */ }
  const rgb = (h) => { const n = parseInt(h.slice(1), 16) || 0; return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
  const LIFE0 = { steer: 100, lean: 100, bob: 100, tail: 100, mouth: 0, head: 100, camera: 0 }, LIFE = { steer: 'Turns the wheel', head: 'Looks into the turn', lean: 'Leans in corners, braking, speeding up', bob: 'Nods to the beat', mouth: 'Sings along', tail: 'Tail and ears swing', camera: 'Looks at the camera' };
  const fresh = () => ({ ...DRIVE(), on: true, clip: 'panes', panes: PANES0(), glass: cleanGlass(glass0), life: { ...LIFE0 } });
  const cleanRays = (a) => (Array.isArray(a) ? a : []).filter((q) => [q?.o, q?.d].every((v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite))).slice(-8);
  function cleanSet(o) {
    const f = fresh(); if (!o || !o.limbs) return f; f.on = o.on !== false; f.p = vec(o.p, f.p); f.turn = degs(o.turn, f.turn); f.big = lim(o.big, 'big', f.big); f.clip = o.clip === 'free' ? 'free' : 'panes'; f.face = Object.hasOwn(FACES, o.face) ? o.face : 'calm';
    if (o.wheel) f.wheel = { p: vec(o.wheel.p, f.wheel.p), r: lim(o.wheel.r, 'r', .165), tilt: lim(o.wheel.tilt, 'tilt', 24), on: !!o.wheel.on };
    if (o.glass) f.glass = cleanGlass(o.glass); f.rot = {}; for (const k in JOINTS) if (o.rot?.[k]) f.rot[k] = degs(o.rot[k]);
    for (const k in LIMBS) { const q = o.limbs[k]; if (q) f.limbs[k] = { on: q.on === 'wheel' && k[0] === 'h' ? 'wheel' : 'free', p: vec(q.p, f.limbs[k].p), swing: lim(q.swing, 'deg', 0), rot: degs(q.rot), curl: lim(q.curl, 'curl', 20) }; }
    if (Array.isArray(o.panes)) f.panes = o.panes.slice(0, PANES).filter((q) => Array.isArray(q?.pts) && q.pts.length).map((q) => ({ name: String(q.name || 'Mask').slice(0, 30), kind: ['show', 'hide'].includes(q.kind) ? q.kind : 'hide', sym: ['pair', 'across', 'one'].includes(q.sym) ? q.sym : 'one', on: q.on !== false, flat: !!q.flat, trunk: !!q.trunk, dark: lim(q.dark, 'curl', 0), pts: q.pts.slice(0, POINTS).map((s) => pt(q.flat ? [0, 1, 2].map((i) => (Number.isFinite(s.p?.[i]) ? clamp(s.p[i], -.5, 1.5) : 0)) : vec(s.p, [0, 0, 1]), cleanRays(s.rays))) }));
    for (const k in LIFE0) f.life[k] = lim(o.life?.[k], 'pc', LIFE0[k]); return f;
  }
  let model = '', set = fresh(), saveAt = 0;
  const save = () => { saveAt = 0; if (model && W.setKV('car.' + model, JSON.stringify(set)) === false) note = 'Could not save: the widget storage is full.'; }, changed = () => { saveAt = performance.now() + 400; };
  function loadCar(name) { if (saveAt) save(); posed = ''; model = name; let o = null; try { o = JSON.parse(W.getKV('car.' + name) || 'null'); } catch { /* start fresh */ } set = cleanSet(o); pick = 0; dot1 = 0; undo = null; meshes(); if (editing) { paint(); buildGrabs(); } }

  // ---- Sound: how loud the bass, mids and treble are against what the song usually does ----
  const bands = [0, 1, 2, 3].map(() => ({ low: null, high: 0, env: 0 })); let music = null, heard = 0, car = null, demo = false;
  function hear(levels, dt) {
    bands.forEach((b, i) => {
      const v = Math.max(+levels[i * 2] || 0, +levels[i * 2 + 1] || 0); b.low = b.low === null ? v : b.low + (v - b.low) * (1 - Math.exp(-dt / (v < b.low ? .15 : 2.5))); b.high = v > b.high ? v : b.high + (v - b.high) * (1 - Math.exp(-dt / 4));
      const want = clamp((v - b.low) / Math.max(b.high - b.low, i > 1 ? .02 : .05)); b.env += (want - b.env) * (1 - Math.exp(-dt / (want > b.env ? .03 : .16)));
    });
  }
  W.on('audio', (a) => { const now = performance.now(), dt = clamp((now - heard) / 1000, .001, .1), song = cfg.react === 'any' || (music && music.kind !== 'none' && !music.off && !music.ended); if (demo || !a?.active || a.muted || !Array.isArray(a.spectrum) || !song) return; heard = now; hear(a.spectrum, dt); });
  W.on('music', (m) => { music = m; });

  // ---- How the car moves, from its place in the world: speed, turning, pushing. In car axes ----
  const drive = { v: 0, w: 0, ax: 0, ay: 0, steer: 0, was: null, at: 0 };
  function feel(m, now, dt) {
    const d = drive;
    if (demo) { const t = now / 1000; d.steer += (Math.sin(t * .9) * 75 - d.steer) * .1; d.ay = Math.sin(t * .9) * 5; d.ax = Math.sin(t * .5) * 3; return; }
    const P = m.slice(12, 15), X = unit(m.slice(0, 3)), was = d.was, gap = (now - d.at) / 1000;
    if (was && gap < .012) return; d.was = { P, X, v: d.v }; d.at = now; if (!was || gap > .2) return;
    const v = dot(sub(P, was.P), X) / gap, w = Math.asin(clamp(cross(was.X, X)[2], -1, 1)) / gap; if (Math.abs(v) > 160 || Math.abs(w) > 8) return;   // put somewhere else, not driven
    const k = 1 - Math.exp(-gap / .12), v0 = d.v; d.v += (v - d.v) * k; d.w += (w - d.w) * k; d.ax += (clamp((d.v - v0) / gap, -15, 15) - d.ax) * (1 - Math.exp(-gap / .25)); d.ay += (clamp(d.v * d.w, -15, 15) - d.ay) * k;
    const want = Math.abs(d.v) > 1.5 ? clamp(Math.atan(2.5 * d.w / d.v) / RAD * 11, -160, 160) : d.steer * .98; d.steer += (want - d.steer) * (1 - Math.exp(-gap / .14));
  }
  const springs = {}; function spring(k, to, dt, hz = 2.2, damp = .28) { const s = springs[k] ??= { x: to, v: 0 }, w = hz * 6.283, n = Math.ceil(dt / .008), h = dt / n; for (let i = 0; i < n; i++) { s.v += ((to - s.x) * w * w - 2 * damp * w * s.v) * h; s.x += s.v * h; } return s.x; }
  let blinkAt = 2000, faceNow = {}, still = false;

  // ---- Pose: where every bone is, in car space ----
  const pos = BONES.map(() => [0, 0, 0]), rot = BONES.map(() => Q0), boneData = new Float32Array((BONES.length + 1) * 12);
  const held = () => set.limbs.hL.on === 'wheel' || set.limbs.hR.on === 'wheel';
  const wheelAxes = () => { const t = set.wheel.tilt * RAD; return { n: [-Math.cos(t), 0, Math.sin(t)], u: [Math.sin(t), 0, Math.cos(t)], r: [0, -1, 0] }; };
  const onRim = (deg, out = 0) => { const { n, u, r } = wheelAxes(), a = deg * RAD; return add(add(add(set.wheel.p, r, Math.cos(a) * (set.wheel.r + out)), u, Math.sin(a) * (set.wheel.r + out)), n, 0); };
  function bend(S, T, l1, l2, pole) { // where the elbow or knee goes. T too far away: stretched towards it
    let d = sub(T, S), L = len(d); const far = (l1 + l2) * .999; if (L > far) { d = scale(d, far / L); L = far; } if (L < Math.abs(l1 - l2) + .01) L = Math.abs(l1 - l2) + .01; const D = unit(d), P = unit(add(pole, D, -dot(pole, D))), c = clamp((l1 * l1 + L * L - l2 * l2) / (2 * l1 * L), -1, 1);
    return { E: add(add(S, D, l1 * c), P, l1 * Math.sqrt(1 - c * c)), T: add(S, D, L), hinge: cross(P, D) };
  }
  function pose(now, dt) {
    const s = set.big, L = set.life, d = drive, alive = !still, f = (k) => (alive ? L[k] / 100 : 0), base = euler(set.turn), t = now / 1000;
    const beat = bands[0].env * f('bob'), steer = d.steer * f('steer') * +(set.wheel.on || set.limbs.hL.on === 'wheel' || set.limbs.hR.on === 'wheel');
    const roll = spring('roll', -d.ay * 1.5 * f('lean'), dt, 1.6, .5), pitch = spring('pitch', -d.ax * 1.4 * f('lean'), dt, 1.6, .5), nod = spring('nod', beat * 13, dt, 5, .5), breath = alive ? Math.sin(t * 1.7) * .8 : 0;
    const inv = qinv(base), local = (r, p, y) => { const q = qmul(inv, qmul(euler([r, p, y]), base)); return q; };       // leaning is about the car's axes, however he sits
    const extra = { Spine: local(roll * .45, pitch * .45, 0), Chest: qmul(local(roll * .45, pitch * .4, 0), euler([0, nod * .25 + breath, 0])), Neck: euler([0, nod * .5, clamp(d.steer * .12, -18, 18) * f('head')]), Head: qmul(local(-roll * .7, -pitch * .5, 0), euler([0, nod * .5, clamp(d.steer * .16, -24, 24) * f('head')])) };
    const swayY = spring('tail', -d.ay * 5 * f('tail') + (alive ? Math.sin(t * 1.3) * 5 * f('tail') : 0), dt, 1.1, .22), swayZ = spring('tailz', d.ax * 3 * f('tail') + beat * 8, dt, 1.3, .25), ear = spring('ear', (-Math.abs(d.v) * .25 - beat * 14) * f('tail'), dt, 4, .3);
    const place = (i, q) => { const b = BONES[i]; if (b.up < 0) { pos[i] = [...set.p]; rot[i] = q; return; } pos[i] = add(pos[b.up], qturn(rot[b.up], scale(sub(b.at, BONES[b.up].at), s))); rot[i] = q; };
    const arms = {};
    for (let i = 0; i < BONES.length; i++) {
      const b = BONES[i], n = b.name, up = b.up < 0 ? base : rot[b.up]; let q = null;
      const m = n.match(/^(Upper|Lower)(Arm|Leg)(\.[LR])$/) || n.match(/^()(Hand|Foot)(\.[LR])$/);
      if (m) {
        const arm = m[2] === 'Arm' || m[2] === 'Hand', S = m[3] === '.L' ? 1 : -1, id = (arm ? 'h' : 'f') + (S > 0 ? 'L' : 'R'), o = set.limbs[id], N = arm ? ['UpperArm', 'LowerArm', 'Hand'] : ['UpperLeg', 'LowerLeg', 'Foot'], [A, B, C] = N.map((x) => REST(x + m[3]));
        if (m[1] === 'Upper') {
          place(i, Q0); let T = o.p, hold = null, a = sub(B, A), c = sub(C, B);
          if (o.on === 'wheel') { // the palm lies on the rim from the driver's side, fingers over it. Past a quarter turn the hands stay and the wheel slides
            const { n: N1, u, r } = wheelAxes(), at = (S > 0 ? 152 : 28) + clamp(steer, -62, 62), out = unit(add(scale(r, Math.cos(at * RAD)), u, Math.sin(at * RAD))), rim = onRim(at), fing = unit(add(add(scale(u, .75), out, .35), N1, -.35));
            const back = unit(add(add(N1, u, .25), fing, -dot(add(N1, u, .25), fing))); hold = qframe(scale(cross(fing, back), S), scale(fing, S), back); T = add(add(rim, fing, -PALM * s), back, .026 * s);
          }
          const D = unit(sub(T, pos[i])), out0 = qturn(rot[0], arm ? [-.35, S * .45, -1] : [1, S * .12, .55]), pole = qturn(axis(D, o.swing * RAD * S), out0), k = bend(pos[i], T, len(a) * s, len(c) * s, pole), rest = arm ? [0, 0, -S] : [0, 1, 0];
          const hinge = arm ? scale(k.hinge, 1) : k.hinge; arms[id] = { k, a, c, rest, hinge, hold, o, S, arm }; q = swing(a, rest, sub(k.E, pos[i]), fix(hinge, rest, a, k, pos[i]));
        } else if (m[1] === 'Lower') { const g = arms[id]; place(i, Q0); q = swing(g.c, g.rest, sub(g.k.T, pos[i]), fix(g.hinge, g.rest, g.a, g.k, pos[BONES[i].up])); }
        else { const g = arms[id]; q = g.hold ? qmul(g.hold, euler(o.rot)) : qmul(arm ? up : qmul(base, euler([0, -set.turn[1], 0])), euler(o.rot.map((x, j) => (j === 1 ? x : x * S)))); }
      } else {
        const e = euler(set.rot[n]); q = e; if (extra[n]) q = qmul(extra[n], e);
        if (n === 'Hips') q = base; else {
          const fg = n.match(/^(Index|Middle|Ring|Pinky|Thumb)0(\d)(\.[LR])$/), S = n.endsWith('.L') ? 1 : -1;
          if (fg) { const c = set.limbs[S > 0 ? 'hL' : 'hR'].curl; q = fg[1] === 'Thumb' ? euler([-S * c * .25, 0, -S * c * .35 + S * 12]) : euler([-S * c * (fg[2] === '1' ? .85 : 1) * 2 / Math.max(2, SEG), 0, 0]); }
          else if (n.startsWith('Tail')) { const j = +n.slice(-1), T = set.rot.Tail || [0, 0, 0]; q = euler([0, (T[1] + swayZ * (.4 + j * .15)) / (j === 1 ? 1.6 : 4), (T[2] / 5 + swayY * (.3 + j * .2) / 3)]); }
          else if (n.startsWith('Ear01')) q = qmul(e, euler([0, ear, 0]));
          else if (n.startsWith('Eye.')) { const E = set.rot.Eyes || [0, 0, 0]; q = euler([0, E[1] * .5, clamp(E[2] * .5 + d.steer * .06 * f('head'), -28, 28)]); }
          q = qmul(up, q);
        }
        place(i, q); if (n === 'Head' && f('camera') && now3) { // turns to the camera as far as a neck goes
          const h = pos[i], w = qturn(qinv(q), unit(sub(now3.o, add(h, qturn(q, [0, 0, .1 * s]))))), yaw = Math.atan2(w[1], w[0]) / RAD, tip = -Math.asin(clamp(w[2], -1, 1)) / RAD, k = clamp(f('camera')) * clamp((130 - Math.abs(yaw)) / 40); rot[i] = qmul(q, euler([0, clamp(tip, -35, 30) * k, clamp(yaw, -72, 72) * k]));
        }
        continue;
      }
      if (m[1] === '' ) place(i, q); else rot[i] = q;
    }
    BONES.forEach((b, i) => bone(i, rot[i], s, pos[i], b.at));
    const { n, u, r } = wheelAxes(); bone(BONES.length, qmul(axis(n, steer * RAD), qframe(r, u, n)), set.wheel.r, set.wheel.p, [0, 0, 0]);
  }
  // Stretched almost straight, the bend has no direction of its own: then keep the one of the pole
  const fix = (hinge, rest, a, k, S) => { const w = qturn(between(a, sub(k.E, S), 1), rest); return dot(hinge, w) < 0 ? scale(hinge, -1) : hinge; };
  function bone(i, q, s, p, at) { // three rows of a matrix
    const X = scale(qturn(q, [1, 0, 0]), s), Y = scale(qturn(q, [0, 1, 0]), s), Z = scale(qturn(q, [0, 0, 1]), s), o = i * 12;
    for (let j = 0; j < 3; j++) { boneData[o + j * 4] = X[j]; boneData[o + j * 4 + 1] = Y[j]; boneData[o + j * 4 + 2] = Z[j]; boneData[o + j * 4 + 3] = p[j] - X[j] * at[0] - Y[j] * at[1] - Z[j] * at[2]; }
  }
  const morphNow = new Float32Array(DOOK.n * 3); let morphKey = '';
  function face(now, dt) { // the expression, blinking and singing
    const L = set.life, want = { [set.face]: 1 }; if (!still) { if (now > blinkAt + 170) blinkAt = now + 1800 + Math.random() * 4200; const b = now - blinkAt; if (b > 0 && set.face !== 'blink') want.blink = Math.sin(clamp(b / 170) * Math.PI); want.open = clamp(bands[1].env * L.mouth / 100) * .9; }
    for (const [k] of DOOK.morphs) { const w = want[k] || 0; faceNow[k] = k === 'blink' || k === 'open' ? w : (faceNow[k] ?? w) + (w - (faceNow[k] ?? w)) * (1 - Math.exp(-dt / .12)); }
    const key = DOOK.morphs.map(([k]) => Math.round(faceNow[k] * 60)).join(); if (key === morphKey || !mesh) return; morphKey = key; morphNow.fill(0);
    mesh.morphs.forEach(({ ix, d, s }, j) => { const w = Math.round(faceNow[DOOK.morphs[j][0]] * 60) / 60 * s / 127; if (w) for (let i = 0; i < ix.length; i++) { const o = ix[i] * 3; morphNow[o] += d[i * 3] * w; morphNow[o + 1] += d[i * 3 + 1] * w; morphNow[o + 2] += d[i * 3 + 2] * w; } });
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.morphBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, morphNow);
  }

  // ---- WebGL ----
  const VS = `#version 300 es
  precision highp float; precision highp int; precision highp sampler2D;
  layout(location=0) in vec3 a; layout(location=1) in vec2 t; layout(location=2) in vec3 n; layout(location=3) in uvec4 j; layout(location=4) in vec4 w; layout(location=5) in vec3 m;
  uniform mat4 uM; uniform vec3 uLo, uSize; uniform sampler2D uBones; out vec3 vP, vN; out vec2 vT; invariant gl_Position;
  void main() {
    vec4 p = vec4(uLo + uSize * a + m, 1.); vec4 A = vec4(0.), B = A, C = A;
    for (int i = 0; i < 4; i++) if (w[i] > 0.) { int k = int(j[i]) * 3; A += w[i] * texelFetch(uBones, ivec2(k, 0), 0); B += w[i] * texelFetch(uBones, ivec2(k + 1, 0), 0); C += w[i] * texelFetch(uBones, ivec2(k + 2, 0), 0); }
    vP = vec3(dot(A, p), dot(B, p), dot(C, p)); vN = vec3(dot(A.xyz, n), dot(B.xyz, n), dot(C.xyz, n)); vT = t;
    gl_Position = uM * vec4(vP, 1.); gl_Position.z = 2. * gl_Position.z - gl_Position.w;    // the game's depth goes 0..1, WebGL's -1..1
  }`;
  const FS = `#version 300 es
  precision highp float; precision highp int;
  in vec3 vP, vN; in vec2 vT; out vec4 o; uniform sampler2D uTex; uniform vec4 uFlat, uCol; uniform vec3 uCam; uniform float uGain, uAlpha, uShine; uniform int uPass, uPanes;
  uniform vec4 uGlass; uniform vec3 uTint; uniform float uTop;   // behind glass: darken, tint, haze, shade; colour; top of the windows
  uniform vec4 uPl[24], uPc[24];                           // planes of the windows the camera is outside of; middle and reach of each
  uniform vec3 uSide[6], uAbove; uniform float uLive;      // u2fx's light on the paint: right, left, road, sky, ahead, behind; and from lamps
  vec3 live(vec3 n) { vec3 q = n * n; vec3 l = q.y * uSide[n.y > 0. ? 1 : 0] + q.z * uSide[n.z > 0. ? 3 : 2] + q.x * uSide[n.x > 0. ? 4 : 5]; return mix(vec3(1.), l + uAbove * (.55 + .45 * n.z), uLive); }
  void main() {
    if (uPass > 0) { bool free = false; for (int i = 0; i < uPanes; i++) if (dot(uPl[i].xyz, vP) > uPl[i].w + .006 && distance(vP, uPc[i].xyz) < uPc[i].w) free = true; if (free != (uPass == 2)) discard; }   // hangs out of a window?
    vec4 T = uFlat.a > 0. ? vec4(1.) : texture(uTex, vT); if (T.a < uCol.a) discard;                       // cut-out parts such as lashes
    vec3 n = normalize(vN), e = normalize(uCam - vP); if (dot(n, e) < 0. && !gl_FrontFacing) n = -n;
    vec3 c = uFlat.a > 0. ? uFlat.rgb : T.rgb * uCol.rgb;
    float d = .60 + .26 * n.z + .40 * max(dot(n, normalize(vec3(-.45, .25, .85))), 0.); c *= d * live(n) * uGain;
    float f = pow(1. - max(dot(n, e), 0.), 3.); c += c * f * .35 + uShine * vec3(.9, .95, 1.) * pow(max(dot(reflect(-e, n), normalize(vec3(-.3, .3, .9))), 0.), 24.) * uGain;
    if (uPass == 1) {
      float y = dot(c, vec3(.3, .59, .11)); c = mix(c, y * uTint / max(max(uTint.r, uTint.g), max(uTint.b, .02)), uGlass.y) * (1. - uGlass.x);
      c *= mix(1., smoothstep(uTop - .75, uTop - .1, vP.z), uGlass.w); c = mix(c, uTint * (.35 + .65 * uGain), uGlass.z);
    }
    o = vec4(c, 1.) * uAlpha;
  }`;
  const PVS = '#version 300 es\nlayout(location=0) in vec3 a; uniform mat4 uM; uniform bool uFlat2; void main() { if (uFlat2) gl_Position = vec4(a.x * 2. - 1., 1. - a.y * 2., 0., 1.); else { gl_Position = uM * vec4(a, 1.); gl_Position.z = 2. * gl_Position.z - gl_Position.w; } }', PFS = '#version 300 es\nprecision mediump float; uniform vec4 uInk; out vec4 o; void main() { o = uInk; }';
  const PARTS = DOOK.groups.map((g, i) => (typeof g === 'number' ? { n: g, tex: i, col: [1, 1, 1], cut: 0, shine: i === 2 ? .5 : 0 } : g)), WIDE = DOOK.n > 65535;
  const canvas = $('gl'); let gl = null, prog, loc, pprog, ploc, mesh = null, bin = null, texs = [], boneTex, wheelMesh, paneMeshes = [], shownW = 0, shownH = 0, blank = false;
  const ready = (async () => { // unpack the model
    const raw = Uint8Array.from(atob(DOOK.bin), (c) => c.charCodeAt(0)); bin = await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const pic = (s) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = s.startsWith('data:') ? s : 'data:image/webp;base64,' + s; }); texs = await Promise.all(DOOK.tex.map(pic)); startGL();
  })().catch((e) => { console.error(NAME + ': ' + (e?.stack || e)); });
  function program(v, f, names) {
    const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error('shader: ' + gl.getShaderInfoLog(x)); return x; };
    const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, v)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, f)); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('link: ' + gl.getProgramInfoLog(p)); return [p, Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(p, n)]))];
  }
  const buffer = (d, use = gl.STATIC_DRAW, t = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); gl.bindBuffer(t, b); gl.bufferData(t, d, use); return b; };
  function startGL() {
    gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true, depth: true, stencil: true }); if (!gl) { console.error(NAME + ': WebGL 2 is not available'); return; }
    [prog, loc] = program(VS, FS, ['uM', 'uLo', 'uSize', 'uBones', 'uTex', 'uFlat', 'uCol', 'uCam', 'uGain', 'uAlpha', 'uShine', 'uPass', 'uPanes', 'uPl', 'uPc', 'uSide', 'uAbove', 'uLive', 'uGlass', 'uTint', 'uTop']); [pprog, ploc] = program(PVS, PFS, ['uM', 'uFlat2', 'uInk']);
    const N = DOOK.n; let at = 0; const take = (T, n) => { const x = new T(bin.slice(at, at + n * T.BYTES_PER_ELEMENT)); at += n * T.BYTES_PER_ELEMENT; return x; }, nix = PARTS.reduce((a, g) => a + g.n, 0), Int = WIDE ? Uint32Array : Uint16Array;
    const P = take(Uint16Array, N * 3), T = take(Uint16Array, N * 2), I = take(Int, nix), morphs = DOOK.morphs.map(([, n, s]) => { const q = { ix: take(Int, n), d: take(Int8Array, n * 3), s }; return q; }), Nn = take(Int8Array, N * 3), J = take(Uint8Array, N * 4), Ww = take(Uint8Array, N * 4);
    const U = DOOK.uv || [0, 0, 1, 1], uv = new Float32Array(N * 2); for (let i = 0; i < N * 2; i++) { const v = U[i % 2] + T[i] / 16383 * U[2 + i % 2]; uv[i] = i % 2 ? 1 - v : v; }
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao); const f = (i, n, type, norm, d, use) => { const b = buffer(d, use); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, type, norm, 0, 0); return b; };
    f(0, 3, gl.UNSIGNED_SHORT, true, P); f(1, 2, gl.FLOAT, false, uv); f(2, 3, gl.BYTE, true, Nn); buffer(J); gl.enableVertexAttribArray(3); gl.vertexAttribIPointer(3, 4, gl.UNSIGNED_BYTE, 0, 0); f(4, 4, gl.UNSIGNED_BYTE, true, Ww); const morphBuf = f(5, 3, gl.FLOAT, false, morphNow, gl.DYNAMIC_DRAW); buffer(I, gl.STATIC_DRAW, gl.ELEMENT_ARRAY_BUFFER); gl.bindVertexArray(null); mesh = { vao, morphs, morphBuf }; morphKey = '';
    mesh.tex = texs.map((img) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); const x = gl.getExtension('EXT_texture_filter_anisotropic'); if (x) gl.texParameterf(gl.TEXTURE_2D, x.TEXTURE_MAX_ANISOTROPY_EXT, 4); return t; });
    boneTex = gl.createTexture(); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, boneTex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, boneData.length / 4, 1, 0, gl.RGBA, gl.FLOAT, null); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST); gl.activeTexture(gl.TEXTURE0);
    wheelMesh = makeWheel(); paneMeshes = []; meshes();
  }
  function makeWheel() { // rim, hub and three spokes. Radius 1, turned and sized by its own bone
    const v = [], ix = [], A = 36, B = 8, r = .1; for (let i = 0; i < A; i++) for (let k = 0; k < B; k++) { const a = i / A * 6.2832, b = k / B * 6.2832, n = [Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), Math.sin(b)]; v.push([Math.cos(a) + n[0] * r, Math.sin(a) + n[1] * r, n[2] * r, ...n]); const q = (x, y) => (x % A) * B + (y % B); ix.push(q(i, k), q(i + 1, k), q(i + 1, k + 1), q(i, k), q(i + 1, k + 1), q(i, k + 1)); }
    const slab = (p, z0, z1) => { for (const [z, s] of [[z1, 1], [z0, -1]]) { const b = v.length; p.forEach(([x, y]) => v.push([x, y, z, 0, 0, s])); for (let i = 1; i + 1 < p.length; i++) ix.push(b, b + i, b + i + 1); } };
    slab(Array.from({ length: 12 }, (_, i) => [Math.cos(i / 12 * 6.2832) * .3, Math.sin(i / 12 * 6.2832) * .3]), -.16, -.02); for (const a of [0, 180, 270]) { const c = Math.cos(a * RAD), s = Math.sin(a * RAD), w = .1; slab([[c * .2 - s * w, s * .2 + c * w], [c * .2 + s * w, s * .2 - c * w], [c * .96 + s * w * .7, s * .96 - c * w * .7], [c * .96 - s * w * .7, s * .96 + c * w * .7]], -.1, -.04); }
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao); buffer(new Float32Array(v.flat())); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 24, 12); buffer(new Uint16Array(ix), gl.STATIC_DRAW, gl.ELEMENT_ARRAY_BUFFER); gl.bindVertexArray(null); return { vao, n: ix.length };
  }
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); gl = null; mesh = null; }); canvas.addEventListener('webglcontextrestored', () => startGL());

  // ---- Panes as flat shapes. Any outline works, also hollow ones: cut into triangles by clipping ears ----
  const flip = (p) => [p[0], -p[1], p[2]];
  const loops = (q) => { const a = q.pts.map((s) => s.p); return q.flat ? [a] : q.sym === 'across' ? [[...a, ...a.map(flip).reverse()]] : q.sym === 'pair' ? [a, a.map(flip)] : [a]; };
  const normal = (a) => { const n = [0, 0, 0]; a.forEach((p, i) => { const q = a[(i + 1) % a.length]; n[0] += (p[1] - q[1]) * (p[2] + q[2]); n[1] += (p[2] - q[2]) * (p[0] + q[0]); n[2] += (p[0] - q[0]) * (p[1] + q[1]); }); return unit(n); };
  function triangles(a) {
    const n = normal(a), i0 = n.map(Math.abs).indexOf(Math.max(...n.map(Math.abs))), [u, v] = [[1, 2], [2, 0], [0, 1]][i0], P = a.map((p) => [p[u], p[v]]), area = (x, y, z) => (y[0] - x[0]) * (z[1] - x[1]) - (y[1] - x[1]) * (z[0] - x[0]), s = Math.sign(P.reduce((t, p, i) => { const q = P[(i + 1) % P.length]; return t + p[0] * q[1] - q[0] * p[1]; }, 0)) || 1;
    const left = P.map((_, i) => i), out = []; let guard = 400;
    while (left.length > 3 && guard--) { let cut = false; for (let i = 0; i < left.length; i++) { const [x, y, z] = [left[(i + left.length - 1) % left.length], left[i], left[(i + 1) % left.length]]; if (area(P[x], P[y], P[z]) * s <= 0 || left.some((k) => k !== x && k !== y && k !== z && [[x, y], [y, z], [z, x]].every(([c, d]) => area(P[c], P[d], P[k]) * s >= 0))) continue; out.push(x, y, z); left.splice(i, 1); cut = true; break; } if (!cut) left.splice(0, 1); }
    if (left.length === 3) out.push(...left); return out.flatMap((i) => a[i]);
  }
  function meshes() { // new after every change to a pane
    if (!gl || gl.isContextLost()) return; for (const m of paneMeshes) { gl.deleteVertexArray(m.vao); gl.deleteBuffer(m.b); } paneMeshes = [];
    for (const q of set.panes) for (const a of loops(q)) { if (a.length < 3) continue; const v = triangles(a), vao = gl.createVertexArray(); gl.bindVertexArray(vao); const b = buffer(new Float32Array(v)); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);
      const c = scale(a.reduce((s, p) => add(s, p), [0, 0, 0]), 1 / a.length), mid = [c[0] < -1.25 ? -1.6 : -.35, 0, .45]; let n = normal(a); if (dot(n, sub(c, mid)) < 0) n = scale(n, -1); paneMeshes.push({ vao, b, n: v.length / 3, q, plane: [...n, dot(n, c)], c, reach: Math.max(...a.map((p) => len(sub(p, c)))) * 1.7 + .45 }); }
  }
  const active = (q) => q.on && (!q.trunk || !!car?.body?.trunk || forced === true);

  // ---- u2fx: the script answers a message with its light on the paint. No answer: nothing changes ----
  const paintLight = { sides: null, lamps: [0, 0, 0], goal: null, at: -1e9, asked: -1e9, version: '', on: 0, seen: 0 };
  function askLight(now) { if (!cfg.u2fx || now - paintLight.asked < (now - paintLight.at < 4000 ? 100 : 3000)) return; paintLight.asked = now; for (const w of new Set([window.parent, window.top])) if (w !== window) try { w.postMessage({ __u2fx: 'light' }, '*'); } catch { /* nobody there */ } }
  window.addEventListener('message', (e) => {
    const m = e.data; if (!m || m.__u2fx !== 'light' || (e.source !== window.parent && e.source !== window.top)) return; const good = (a) => Array.isArray(a) && a.length === 3 && a.every((x) => Number.isFinite(x) && x >= -.01), l = m.light; paintLight.at = performance.now(); paintLight.version = String(m.version || '').slice(0, 12);
    paintLight.goal = l && Array.isArray(l.sides) && l.sides.length === 6 && l.sides.every(good) && good(l.lamps) ? [...l.sides, l.lamps].map((a) => a.map((x) => clamp(x, 0, 6))) : null; if (paintLight.goal) paintLight.seen = paintLight.at;
  });
  function easeLight(now, dt) { const p = paintLight, want = p.goal || (now - p.at < 1500 && now - p.seen < 4000) ? +(now - p.at < 1500) : 0, k = 1 - Math.exp(-dt / .15); p.on += (want - p.on) * (1 - Math.exp(-dt / .4)); if (p.on < .003 && !want) p.on = 0; if (p.goal) { if (!p.sides) { p.sides = p.goal.slice(0, 6).map((a) => [...a]); p.lamps = [...p.goal[6]]; } else for (let i = 0; i < 7; i++) { const a = i < 6 ? p.sides[i] : p.lamps; for (let c = 0; c < 3; c++) a[c] += (p.goal[i][c] - a[c]) * k; } } }
  function useLight() {
    const p = paintLight, f = p.sides ? p.on * cfg.u2fx / 100 : 0, y = (a) => a[0] * .3 + a[1] * .59 + a[2] * .11; gl.uniform1f(loc.uLive, +(f > 0)); if (!f) return 1;
    const S = p.sides.map((a) => a.map((x) => 1 + (x - 1) * f)), A = p.lamps.map((x) => x * f), level = clamp(S.reduce((q, a) => q + y(a) / 6, 0) + y(A) * .55, .1, 2.5); gl.uniform3fv(loc.uSide, S.flat().map((x) => x / level)); gl.uniform3fv(loc.uAbove, A.map((x) => x / level)); return level;
  }
  const sceneGain = () => { const day = view.daytime ? clamp((+view.sunElev || 0) * 3 + .15) : 0; return (.74 + day * .42) * (1 - .3 * (+view.cover || 0) * day) * cfg.bright / 100; };

  // ---- Drawing ----
  function clear() { if (blank || !gl) return; gl.clearColor(0, 0, 0, 0); gl.clearStencil(0); gl.stencilMask(255); gl.depthMask(true); gl.colorMask(true, true, true, true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT); blank = true; }
  function body(pass, gain, alpha) {
    gl.useProgram(prog); gl.uniform1i(loc.uPass, pass); gl.uniform1f(loc.uGain, gain); gl.uniform1f(loc.uAlpha, alpha); gl.uniform3fv(loc.uLo, DOOK.lo); gl.uniform3fv(loc.uSize, DOOK.size); gl.uniform4f(loc.uFlat, 0, 0, 0, 0); gl.bindVertexArray(mesh.vao);
    let at = 0; const wide = WIDE ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, step = WIDE ? 4 : 2; for (const g of PARTS) { gl.bindTexture(gl.TEXTURE_2D, mesh.tex[g.tex]); gl.uniform4f(loc.uCol, ...g.col, g.cut); gl.uniform1f(loc.uShine, g.shine || 0); gl.drawElements(gl.TRIANGLES, g.n, wide, at * step); at += g.n; } gl.uniform4f(loc.uCol, 1, 1, 1, 0);
    if (set.wheel.on && (set.clip === 'panes' || held())) { gl.uniform3f(loc.uLo, 0, 0, 0); gl.uniform3f(loc.uSize, 1, 1, 1); gl.uniform4f(loc.uFlat, .09, .09, .1, 1); gl.uniform1f(loc.uShine, .25); gl.bindVertexArray(wheelMesh.vao); gl.vertexAttribI4ui(3, BONES.length, 0, 0, 0); gl.vertexAttrib4f(4, 1, 0, 0, 0); gl.vertexAttrib3f(5, 0, 0, 0); gl.drawElements(gl.TRIANGLES, wheelMesh.n, gl.UNSIGNED_SHORT, 0); }
  }
  function draw() {
    const [w, h] = size(), k = Math.min(window.devicePixelRatio || 1, 2560 / w), cw = Math.round(w * k), ch = Math.round(h * k); if (shownW !== cw || shownH !== ch) { canvas.width = shownW = cw; canvas.height = shownH = ch; } blank = false; clear(); blank = false;
    const r = viewRect; gl.viewport(r[0] * cw, (1 - r[1] - r[3]) * ch, r[2] * cw, r[3] * ch); gl.enable(gl.DEPTH_TEST); gl.enable(gl.STENCIL_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, boneTex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, boneData.length / 4, 1, gl.RGBA, gl.FLOAT, boneData); gl.activeTexture(gl.TEXTURE0);
    gl.useProgram(prog); gl.uniformMatrix4fv(loc.uM, false, now3.m); gl.uniform3fv(loc.uCam, now3.o); gl.uniform1i(loc.uTex, 0); gl.uniform1i(loc.uBones, 1); const gain = sceneGain() * useLight(), ghost = editing && !preview;
    const all = paneMeshes.filter((m) => active(m.q)), wins = all.filter((m) => m.q.kind === 'show' && !m.q.flat), hides = all.filter((m) => m.q.kind === 'hide'), only = all.filter((m) => m.q.kind === 'show' && m.q.flat), through = set.clip === 'panes';
    const near = through ? wins.filter((m) => dot(m.plane, now3.o) > m.plane[3] + .01).slice(0, 24) : []; gl.uniform1i(loc.uPanes, near.length); if (near.length) { gl.uniform4fv(loc.uPl, near.flatMap((m) => m.plane)); gl.uniform4fv(loc.uPc, near.flatMap((m) => [...m.c, m.reach])); }
    // 1. How far away he is
    gl.colorMask(false, false, false, false); gl.depthMask(true); gl.depthFunc(gl.LESS); gl.stencilFunc(gl.ALWAYS, 0, 0); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP); body(0, 1, 1);
    // 2. Marks: 1 = a window is in front of him, 2 = a mask is, 4 = inside a "show only here" shape
    gl.depthMask(false); gl.useProgram(pprog); gl.uniformMatrix4fv(ploc.uM, false, now3.m); gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE); const mark = (list, bit) => { gl.stencilMask(bit); gl.stencilFunc(gl.ALWAYS, bit, 255); for (const m of list) { gl.depthFunc(m.q.flat ? gl.ALWAYS : gl.LESS); gl.uniform1i(ploc.uFlat2, +m.q.flat); gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, m.n); } };
    if (through) mark(wins, 1); mark(hides, 2); mark(only, 4);
    // 3. Him, where he may be seen
    gl.stencilMask(0); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP); gl.colorMask(true, true, true, true); gl.depthFunc(gl.LEQUAL); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); const see = only.length ? 4 : 0;
    if (ghost) { gl.stencilFunc(gl.ALWAYS, 0, 0); body(0, gain, tab === 'clip' ? .22 : .42); }
    gl.disable(gl.BLEND); if (through) {
      const G = set.glass, a = clamp(G.see / 100, .05, 1); gl.useProgram(prog); gl.uniform4f(loc.uGlass, G.dark / 100, G.tint / 100, G.haze / 100, G.shade / 100); gl.uniform3fv(loc.uTint, rgb(G.color)); gl.uniform1f(loc.uTop, Math.max(.3, ...wins.filter((m) => !m.q.trunk).flatMap((m) => m.q.pts.map((s) => s.p[2]))));
      if (a < 1) gl.enable(gl.BLEND); gl.stencilMask(8); gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE); gl.stencilFunc(gl.EQUAL, 9 | see, 3 | see); body(1, gain, a);
      const more = wins.filter((m) => m.q.dark); if (more.length) { // single windows darker than the rest: laid over him only
        gl.stencilMask(0); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP); gl.stencilFunc(gl.EQUAL, 8, 8); gl.depthFunc(gl.LESS); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ZERO, gl.SRC_COLOR, gl.ZERO, gl.ONE); gl.useProgram(pprog); gl.uniform1i(ploc.uFlat2, 0); for (const m of more) { const k = 1 - m.q.dark / 100; gl.uniform4f(ploc.uInk, k, k, k, 1); gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, m.n); } gl.depthFunc(gl.LEQUAL); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      }
      gl.stencilMask(0); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP); gl.disable(gl.BLEND); gl.stencilFunc(gl.EQUAL, see, 2 | see); body(2, gain, 1); } else { gl.stencilFunc(gl.EQUAL, see, 2 | see); body(0, gain, 1); }
    gl.depthMask(true); gl.bindVertexArray(null);
  }

  // ---- Camera ----
  let view = null, viewAt = 0, now3 = null, viewRect = [0, 0, 1, 1]; const size = () => [window.innerWidth || 1, window.innerHeight || 1];
  function camera(m) { // everything that depends on the camera, in car space
    const inv = inverse(m); if (!inv) return null; const at = (x, y, z) => { const q = apply([x, y, z], inv); return q.slice(0, 3).map((v) => v / q[3]); };
    const a0 = at(0, 0, .1), a1 = at(0, 0, .9), d = unit(sub(a1, a0)), b0 = at(.8, .5, .1), b1 = at(.8, .5, .9), e = unit(sub(b1, b0)), w = sub(a0, b0), b = dot(d, e), t = (b * dot(e, w) - dot(d, w)) / (1 - b * b), o = add(a0, d, t);   // where two lines of sight meet
    return { m, o, ray: (nx, ny) => ({ o, d: unit(sub(at(nx, ny, .9), at(nx, ny, .1))) }) };
  }
  function toScreen(p, c = now3) { const q = apply(p, c.m); if (q[3] <= .05) return null; const [w, h] = size(), r = viewRect; return [(r[0] + (q[0] / q[3] + 1) / 2 * r[2]) * w, (r[1] + (1 - q[1] / q[3]) / 2 * r[3]) * h, q[3]]; }
  const toFlat = (px, py) => { const [w, h] = size(), r = viewRect; return [(px / w - r[0]) / r[2], (py / h - r[1]) / r[3]]; }, fromFlat = (p) => { const [w, h] = size(), r = viewRect; return [(r[0] + p[0] * r[2]) * w, (r[1] + p[1] * r[3]) * h]; };
  const rayAt = (px, py) => { const [x, y] = toFlat(px, py); return now3.ray(x * 2 - 1, 1 - y * 2); };
  const hit = (ray, p, n) => { const d = dot(ray.d, n); if (Math.abs(d) < 1e-4) return null; const t = dot(sub(p, ray.o), n) / d; return t > .05 ? add(ray.o, ray.d, t) : null; };

  // ---- Placing window points: drag, turn the camera, drag again. Two lines of sight give the real place ----
  const NEAR = Math.cos(5 * RAD), others = (s, ray) => s.rays.filter((q) => dot(q.d, ray.d) < NEAR), box3 = (p) => p.map((x, i) => clamp(x, ...RANGE['xyz'[i]]));
  function putOn(s, ray) { let a = 0, b = 0; for (const q of others(s, ray)) { const f = dot(q.d, ray.d), w = sub(q.o, ray.o); a += dot(ray.d, w) - f * dot(q.d, w); b += 1 - f * f; } let t = b > .01 ? a / b : dot(sub(s.p, ray.o), ray.d); if (!(t > .3)) t = Math.max(.3, dot(sub(s.p, ray.o), ray.d)); s.p = box3(add(ray.o, ray.d, t)); }
  function settle(s) { // the point that fits all lines of sight best
    if (s.rays.length < 2) return; const M = [0, 0, 0, 0, 0, 0], b = [0, 0, 0]; for (const { o, d } of s.rays) { const w = 1 / Math.max(.25, dot(sub(s.p, o), sub(s.p, o))), m = [1 - d[0] * d[0], -d[0] * d[1], -d[0] * d[2], 1 - d[1] * d[1], -d[1] * d[2], 1 - d[2] * d[2]]; m.forEach((x, i) => { M[i] += w * x; }); b[0] += w * (m[0] * o[0] + m[1] * o[1] + m[2] * o[2]); b[1] += w * (m[1] * o[0] + m[3] * o[1] + m[4] * o[2]); b[2] += w * (m[2] * o[0] + m[4] * o[1] + m[5] * o[2]); }
    for (let i = 0; i < 3; i++) { M[[0, 3, 5][i]] += 1e-5; b[i] += 1e-5 * s.p[i]; } const [a, c, e, f, g, h] = M, A = f * h - g * g, B = e * g - c * h, C = c * g - e * f, det = a * A + c * B + e * C; if (Math.abs(det) < 1e-12) return;
    s.p = box3([(A * b[0] + B * b[1] + C * b[2]) / det, (B * b[0] + (a * h - e * e) * b[1] + (c * e - a * g) * b[2]) / det, (C * b[0] + (c * e - a * g) * b[1] + (a * f - c * c) * b[2]) / det]);
  }
  function unsure(s) { let best = 0, far = 0; for (const a of s.rays) { far = Math.max(far, len(sub(s.p, a.o))); for (const b of s.rays) best = Math.max(best, len(cross(a.d, b.d))); } return best < .08 ? Infinity : far * .005 / best; }
  const weak = (s) => unsure(s) > .035;

  // ---- Dots to drag. On him: each moves in the plane that faces the camera, so turn the camera for the other direction ----
  let editing = false, preview = false, track = false, tab = 'dook', pick = 0, dot1 = 0, joint = 'Head', limbNow = 'hL', grabs = [], grabAt = 0, grip = null, forced = null, note = '', undo = null, surf = 'glass', addKind = 'hide', text = '';
  const keep = () => { undo = JSON.stringify(set); };
  const bonePos = (n) => pos[BI[n]], elbow = (id) => bonePos((id[0] === 'h' ? 'LowerArm' : 'LowerLeg') + side(LIMBS[id][1]));
  const HANDLES = () => [
    { name: 'body', at: () => set.p, to: (p) => { const d = sub(p, set.p); set.p = box3(p); for (const k in LIMBS) if (set.limbs[k].on === 'free') set.limbs[k].p = box3(add(set.limbs[k].p, d)); } },
    { name: 'head', at: () => add(bonePos('Head'), qturn(rot[BI.Head], [0, 0, .1 * set.big])), to: leanTo, pick: () => { joint = 'Head'; } },
    ...(set.wheel.on || set.limbs.hL.on === 'wheel' || set.limbs.hR.on === 'wheel' ? [{ name: 'wheel', soft: true, at: () => add(set.wheel.p, wheelAxes().n, .02), to: (p) => { set.wheel.p = box3(p); } }] : []),
    ...Object.keys(LIMBS).flatMap((id) => [{ name: LNAME[id], at: () => bonePos(LIMBS[id][0] + side(LIMBS[id][1])), to: (p) => { if (set.limbs[id].on === 'wheel') set.limbs[id].curl = 25; set.limbs[id].on = 'free'; set.limbs[id].p = box3(p); }, pick: () => { limbNow = id; } }, { name: id + 'bend', soft: true, at: () => elbow(id), to: (p) => swingTo(id, p), pick: () => { limbNow = id; } }]),
  ];
  function leanTo(p) { // bends belly, chest and neck until the head is there
    const at = add(bonePos('Head'), qturn(rot[BI.Head], [0, 0, .1 * set.big]));
    let H = at; for (const [n, k] of [['Neck', .3], ['Chest', .5], ['Spine', .7]]) { const i = BI[n], q = between(sub(H, pos[i]), sub(p, pos[i]), k), up = rot[BONES[i].up], e = euler(set.rot[n]); set.rot[n] = angles(qmul(qmul(qinv(up), qmul(q, up)), e)).map((x, j) => clamp(x, -55, [55, 70, 60][j])); H = add(pos[i], qturn(q, sub(H, pos[i]))); }
  }
  function swingTo(id, p) { // turns the elbow or knee about the line from shoulder to hand
    const o = set.limbs[id], S = LIMBS[id][1], n = side(S), A = bonePos((id[0] === 'h' ? 'UpperArm' : 'UpperLeg') + n), C = bonePos(LIMBS[id][0] + n), D = unit(sub(C, A)), f = (q) => { const v = sub(q, A); return unit(add(v, D, -dot(v, D))); }, a = f(elbow(id)), b = f(p), ang = Math.atan2(dot(cross(a, b), D), dot(a, b)) / RAD * S; o.swing = ((o.swing + ang + 540) % 360) - 180;
  }
  function buildGrabs() {
    grip = null; $('grabs').textContent = ''; grabs = []; if (!editing || preview) { W.refreshInteractive(); return; }
    const make = (cls, g) => { const el = document.createElement('div'); el.className = 'grab ' + cls; el.dataset.widgetInteractive = ''; el.hidden = true; el.title = g.name || ''; Object.assign(g, { el, x: -99, y: -99 }); grabs.push(g); $('grabs').append(el);
      el.addEventListener('pointerdown', (e) => { if (e.button || !now3) return; const c = g.screen(); if (!c) return; keep(); grip = { g, dx: c[0] - e.clientX, dy: c[1] - e.clientY, start: g.at?.(), moved: false }; g.down?.(); el.classList.add('drag'); try { el.setPointerCapture(e.pointerId); } catch { /* already up */ } });
      el.addEventListener('pointermove', (e) => { if (grip?.g !== g || !now3) return; grip.moved = true; g.move(e.clientX + grip.dx, e.clientY + grip.dy); });
      const drop = () => { if (grip?.g !== g) return; const m = grip.moved; grip = null; el.classList.remove('drag'); g.up?.(m); changed(); paint(); grabAt = 0; }; for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(n, drop); return el; };
    if (tab === 'dook' || tab === 'pose') for (const h of HANDLES()) make(h.soft ? 'soft' : '', { name: h.name, at: h.at, screen: () => toScreen(h.at()), down: () => { h.pick?.(); paint(); }, move: (x, y) => { const p = hit(rayAt(x, y), grip.start, now3.ray(0, 0).d); if (p) { h.to(p); if (h.name !== 'body') return; } } });
    const q = tab === 'clip' && set.panes[pick];
    if (q) {
      const closed = q.flat || q.sym !== 'across', n = q.pts.length, where = (p) => (q.flat ? fromFlat(p) : toScreen(p)), half = (i) => { const a = q.pts[i].p, b = q.pts[(i + 1) % n].p; return a.map((v, j) => (v + b[j]) / 2); }, plane = () => { const a = loops(q)[0]; return a.length > 2 ? normal(a) : null; };
      // A point slides along its shape's own surface, until it has been placed from another angle too: then the two lines of sight decide
      const slideTo = (s, x, y) => { if (q.flat) { s.p = [...toFlat(x, y), 0]; meshes(); return; } const r = rayAt(x, y), N = grip.plane ??= plane(), h = N && !others(s, r).length && Math.abs(dot(r.d, N)) > .2 ? hit(r, grip.from ??= [...s.p], N) : null; if (h) s.p = box3(h); else putOn(s, r); s.last = r; meshes(); };
      const settled = (s, m) => { if (m && !q.flat && s.last) { s.rays = [...others(s, s.last), s.last].slice(-8); settle(s); } delete s.last; meshes(); buildGrabs(); };
      q.pts.forEach((s, i) => make('pt' + (i === dot1 ? ' on' : '') + (!q.flat && weak(s) ? ' weak' : ''), { name: `Point ${i + 1}`, screen: () => where(s.p), down: () => { dot1 = i; grabs.forEach((g, j) => g.el.classList.toggle('on', j === i)); }, move: (x, y) => slideTo(s, x, y), up: (m) => settled(s, m) }));
      make('mid', { name: 'Move all of it. Wheel: size', screen: () => where(middle(q)), move: (x, y) => { const c = middle(q); let d; if (q.flat) { const a = toFlat(x, y); d = [a[0] - c[0], a[1] - c[1], 0]; } else { const r = rayAt(x, y), N = grip.plane ??= plane(), h = hit(r, c, N && Math.abs(dot(r.d, N)) > .2 ? N : now3.ray(0, 0).d); if (!h) return; d = sub(h, c); if (q.sym === 'across') d[1] = 0; } moveShape(q, d); meshes(); }, up: () => buildGrabs() })
        .addEventListener('wheel', (e) => { e.preventDefault(); const c = middle(q), f = Math.exp(-e.deltaY * .0008); for (const s of q.pts) { s.p = add(c, sub(s.p, c), f); if (!q.flat) { s.p = box3(s.p); s.rays = []; } } meshes(); changed(); }, { passive: false });
      if (n < POINTS) { const all = [...q.pts.keys()].filter((i) => closed || i + 1 < n), room = 15 - n, near = all.length <= room ? all : all.filter((i) => i === dot1 || (i + 1) % n === dot1).slice(0, room);   // the game takes 16 clickable places
        for (const i of near) { let s = null; make('edge', { name: 'Pull to add a point', screen: () => where(s ? s.p : half(i)), down: () => { s = pt(half(i)); q.pts.splice(i + 1, 0, s); dot1 = i + 1; meshes(); }, move: (x, y) => slideTo(s, x, y), up: (m) => settled(s, m) }); } }
    }
    grabAt = 0; W.refreshInteractive();
  }
  function moveGrabs(now) { // the game takes four changes a second
    if (now < grabAt) return; grabAt = now + 200; let any = false; for (const g of grabs) { const c = g.screen(), hide = !c; if (g.el.hidden !== hide) { g.el.hidden = hide; any = true; } if (c && Math.hypot(c[0] - g.x, c[1] - g.y) > 1) { g.x = c[0]; g.y = c[1]; g.el.style.left = c[0] + 'px'; g.el.style.top = c[1] + 'px'; any = true; } } if (any) W.refreshInteractive();
  }

  // ---- A new shape starts as a square, laid on the car or flat on the screen ----
  const SURF = { glass: 'Side windows', door: 'Side of the car', front: 'Windscreen', back: 'Back window', roof: 'Roof', hood: 'Hood, trunk lid', tail: 'Back of the car', him: `In front of ${N$}`, screen: 'Flat on the screen' };
  function surface(k) { const s = now3.o[1] < 0 ? -1 : 1, pl = (x, n) => [x, unit(n)]; return { glass: pl([0, .70 * s, .88], [0, .42 * s, .16]), door: pl([0, .86 * s, .5], [0, 1, 0]), front: pl([.85, 0, .88], [.4, 0, .65]), back: pl([-1.05, 0, 1.27], [-.31, 0, .63]), roof: pl([0, 0, 1.3], [0, 0, 1]), hood: pl([0, 0, .88], [0, 0, 1]), tail: pl([-2.1, 0, .6], [1, 0, 0]), him: pl(add(add(set.p, [0, 0, .3 * set.big]), now3.ray(0, 0).d, -.55 * set.big), now3.ray(0, 0).d) }[k]; }
  const middle = (q) => { const a = q.pts.map((s) => s.p), c = scale(a.reduce((t, p) => add(t, p), [0, 0, 0]), 1 / a.length); if (q.sym === 'across' && !q.flat) c[1] = 0; return c; };
  function moveShape(q, d) { for (const s of q.pts) { const p = add(s.p, d); s.p = q.flat ? p : box3(p); for (const r of s.rays) r.o = add(r.o, d); } }
  function square() {
    if (set.panes.length >= PANES) { note = `There is room for ${PANES} shapes. Delete one first.`; return; } if (!now3) { note = 'Your car has to be on the screen for this.'; return; }
    const flat = surf === 'screen', head = add(bonePos('Head'), [0, 0, .06]), on = toScreen(head); let pts;
    if (flat) { const [w, h] = size(), c = on ? toFlat(on[0], on[1]).map((v) => clamp(v, .15, .85)) : [.5, .5], a = .11, b = a * (w * viewRect[2]) / (h * viewRect[3]); pts = [[-a, -b], [a, -b], [a, b], [-a, b]].map(([x, y]) => pt([c[0] + x, c[1] + y, 0])); }
    else { // where the line of sight to his head meets the surface, so it lands in front of him
      const [p, n] = surface(surf), aim = on && hit(rayAt(on[0], on[1]), p, n), c = aim && len(sub(aim, p)) < 1.6 ? aim : p, u = Math.abs(n[2]) > .9 ? [0, 1, 0] : unit(cross([0, 0, 1], n)), v = unit(cross(n, u)), r = .17; pts = [[-r, -r], [r, -r], [r, r], [-r, r]].map(([x, y]) => pt(box3(add(add(c, u, x), v, y)))); }
    const word = addKind === 'hide' ? 'Mask' : 'Window'; let i = 1; while (set.panes.some((q) => q.name === `${word} ${i}`)) i++; set.panes.push({ name: `${word} ${i}`, kind: addKind, sym: 'one', on: true, flat, trunk: false, dark: 0, pts }); pick = set.panes.length - 1; dot1 = 0;
  }
  function lines() {
    const path = (a, f) => { const q = a.map((p) => (f ? fromFlat(p) : toScreen(p))); return q.every(Boolean) ? 'M' + q.map((p) => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L') + 'Z' : ''; }, of = (list) => list.flatMap((q) => loops(q).map((a) => path(a, q.flat))).join('');
    const clip = tab === 'clip'; $('lNow').setAttribute('d', clip && set.panes[pick] ? of([set.panes[pick]]) : ''); $('lRest').setAttribute('d', clip ? of(set.panes.filter((q, i) => i !== pick && q.on && q.kind === 'show')) : ''); $('lBlock').setAttribute('d', clip ? of(set.panes.filter((q, i) => i !== pick && q.on && q.kind === 'hide')) : '');
    const rect = (x0, x1, y, z) => [[x0, y, z], [x1, y, z], [x1, -y, z], [x0, -y, z]]; $('lCar').setAttribute('d', track ? [rect(-2.2, 2.15, .88, .02), rect(-2.2, 2.15, .88, .75), rect(-1.05, .2, .54, 1.3)].map((q) => path(q)).join('') : '');
  }

  // ---- Panel ----
  const panel = $('panel'), pbody = $('pbody'), box = { x: null, y: 70, w: 480, h: 400, small: false }; try { const q = JSON.parse(W.getKV('window') || 'null'); if (q) { for (const k of ['x', 'y', 'w', 'h']) if (Number.isFinite(q[k])) box[k] = q[k]; box.small = !!q.small; } } catch { /* the first place */ }
  let hold = null, holdAt = 0; const keepBox = () => W.setKV('window', JSON.stringify(box));
  function place() { // clickable things may cover about a third of the screen
    const [w, h] = size(); box.w = clamp(box.w, 240, Math.max(240, w - 8)); box.h = clamp(box.h, 150, Math.max(150, Math.min(h - 8, w * h * .28 / box.w))); const x = clamp(box.x ?? w - box.w - 16, 0, Math.max(0, w - box.w)), y = clamp(box.y, 0, Math.max(0, h - (box.small ? 34 : box.h))); Object.assign(panel.style, { left: x + 'px', top: y + 'px', width: box.w + 'px', height: box.small ? 'auto' : box.h + 'px' }); panel.classList.toggle('small', box.small); return [x, y];
  }
  panel.addEventListener('pointerdown', (e) => { const s = e.target.classList.contains('psize'); if (e.button || e.target.closest('button') || !s && !e.target.closest('#pbar')) return; e.preventDefault(); const [x, y] = place(); hold = { s, px: e.clientX, py: e.clientY, x, y, w: box.w, h: box.h }; try { (s ? e.target : $('pbar')).setPointerCapture(e.pointerId); } catch { /* already up */ } });
  panel.addEventListener('pointermove', (e) => { if (!hold) return; const dx = e.clientX - hold.px, dy = e.clientY - hold.py; if (hold.s) { box.x = hold.x; box.w = hold.w + dx; box.h = hold.h + dy; } else { box.x = hold.x + dx; box.y = hold.y + dy; } const [x, y] = place(); box.x = x; box.y = y; const now = performance.now(); if (now - holdAt > 250) { holdAt = now; W.refreshInteractive(); } });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) panel.addEventListener(n, () => { if (!hold) return; hold = null; keepBox(); W.refreshInteractive(); W.releaseFocus(); });
  window.addEventListener('resize', () => { place(); if (editing) W.refreshInteractive(); });
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`), mm = (x) => Math.round(x * 1000) + ' mm', deg = (x) => Math.round(x) + '\u00b0', pct = (x) => Math.round(x) + '%';
  const but = (what, t, on) => `<button type="button" data-do="${what}" class="${on ? 'on' : ''}">${t}</button>`, choose = (what, all, now) => `<div>${Object.entries(all).map(([k, t]) => `<button type="button" data-${what}="${k}" class="${k === String(now) ? 'on' : ''}">${t}</button>`).join('')}</div>`;
  // A slider for anything in the set: its path, name, range and how to say the number
  const SAY = { mm, deg, pct, big: (x) => Math.round(x * 100) + '%' }, at = (p) => p.split('/').reduce((o, k) => o?.[k], set) ?? 0, put = (p, v) => { const k = p.split('/'), l = k.pop(); let o = set; for (const q of k) o = o[q] ??= [0, 0, 0]; o[l] = v; };
  const slide = (p, t, a, b, step, say) => `<label>${t}<b>${SAY[say](at(p))}</b><input type="range" data-path="${p}" data-say="${say}" min="${a}" max="${b}" step="${step}" value="${at(p)}"></label>`;
  const xyz = (p) => slide(p + '/0', 'Forward / back', -3, 3, .005, 'mm') + slide(p + '/1', 'Left / right', -2, 2, .005, 'mm') + slide(p + '/2', 'Up / down', -.1, 2.2, .005, 'mm');
  function paintDook() {
    return `<p>A pose changes how ${N$} sits. Place, size and wheel stay. Drag the white dots to fit the car: the lowest one moves the whole body. Each dot follows the camera's view, so turn the camera for the other direction.</p>${choose('pose', Object.fromEntries(Object.entries(POSES).map(([k, q]) => [k, q.name])), posed)}${posed ? but('there', { trunk: 'Move to the trunk edge', stand: 'Move beside the car' }[posed] || 'Move to the usual seat') : ''}
      <div>${but('flip', 'Other side of the car')}${undo ? but('undo', 'Undo') : ''}</div><h2>Face</h2>${choose('face', FACES, set.face)}<h2>Whole body</h2>${slide('big', 'Size', .4, 1.6, .005, 'big')}${xyz('p')}${slide('turn/2', 'Turn', -180, 180, 1, 'deg')}${slide('turn/1', 'Lean back / forward', -90, 90, 1, 'deg')}${slide('turn/0', 'Tip sideways', -90, 90, 1, 'deg')}
      <h2>Steering wheel</h2>${but('wheel', 'Draw a wheel', set.wheel.on)}${slide('wheel/r', 'Size', .08, .3, .002, 'mm')}${slide('wheel/tilt', 'Tilt', -20, 90, 1, 'deg')}${xyz('wheel/p')}`;
  }
  function paintPose() {
    const o = set.limbs[limbNow], arm = limbNow[0] === 'h', r = `rot/${joint}`;
    return `<p>White dots: head, hands, feet. Blue dots: elbows, knees and the wheel. Fine turns are here.</p><h2>Arms and legs</h2>${choose('limb', LNAME, limbNow)}${arm ? `<div>${but('onwheel', 'On the wheel', o.on === 'wheel')}${but('offwheel', 'Free', o.on === 'free')}</div>` : ''}${slide(`limbs/${limbNow}/swing`, arm ? 'Elbow around' : 'Knee around', -180, 180, 1, 'deg')}${arm ? slide(`limbs/${limbNow}/curl`, 'Close the hand', 0, 100, 1, 'pct') : ''}${slide(`limbs/${limbNow}/rot/0`, arm ? 'Twist the wrist' : 'Tip the foot', -180, 180, 1, 'deg')}${slide(`limbs/${limbNow}/rot/1`, arm ? 'Bend the wrist sideways' : 'Toes down / up', -120, 120, 1, 'deg')}${slide(`limbs/${limbNow}/rot/2`, arm ? 'Bend the wrist' : 'Turn the foot', -120, 120, 1, 'deg')}
      <h2>Joints</h2>${choose('joint', JOINTS, joint)}${joint === 'Eyes' || joint === 'Tail' ? '' : slide(r + '/0', 'Tilt', -90, 90, 1, 'deg')}${slide(r + '/1', joint === 'Tail' ? 'Lift / drop' : 'Nod', -120, 120, 1, 'deg')}${slide(r + '/2', joint === 'Tail' ? 'Curl sideways' : 'Turn', -120, 120, 1, 'deg')}<div>${but('zero', 'Joint back to rest')}${undo ? but('undo', 'Undo') : ''}</div>`;
  }
  function paintClip() {
    const q = set.panes[pick], s = q?.pts[dot1];
    return `<h2>Where ${N$} shows</h2><div>${but('panes', 'Only through the windows', set.clip === 'panes')}${but('free', 'Everywhere, except behind masks', set.clip === 'free')}</div><p>${set.clip === 'panes' ? 'The car hides everything, apart from the windows below. What hangs out of a window shows too.' : 'For poses on or beside the car. Masks still hide things.'}</p>
      <h2>Add a square</h2><div>${but('addhide', `${N$} hides behind it`, addKind === 'hide')}${but('addshow', surf === 'screen' ? `${N$} shows only inside it` : `A window ${N$} shows through`, addKind === 'show')}</div><p>Where it lies:</p>${choose('surf', SURF, surf)}${surf === 'screen' ? '<p>Stays on the screen when the camera moves. For Photo Mode.</p>' : ''}${but('square', '+ Square', true)}
      <h2>Windows and masks</h2><div>${set.panes.map((x, i) => `<button type="button" data-pick="${i}" class="${i === pick ? 'on' : x.on ? '' : 'off'}">${x.kind === 'hide' ? '&#9632; ' : '&#9633; '}${esc(x.name)}</button>`).join('')}</div><div>${but('trunk', '+ Trunk opening')}${but('panes0', 'Usual windows again')}${undo ? but('undo', 'Undo') : ''}</div>
      ${q ? `<h2>${esc(q.name)}</h2><p>Drag a corner to move it. Pull a small dot on an edge to add a point there. The middle dot moves all of it, and the wheel over it changes the size. ${q.flat ? '' : `To fix the depth, turn the camera and drag the corners onto the same places again. ${q.pts.filter(weak).length ? `<span style="color:#ff9a8c">${q.pts.filter(weak).length} of ${q.pts.length} need another angle: they are red.</span>` : '<span style="color:#6cff8a">Fixed from all sides.</span>'}`}</p>
      <div>${but('paneon', 'In use', q.on)}${but('kshow', q.flat ? 'Shows only inside' : 'Shows through', q.kind === 'show')}${but('khide', 'Hides behind', q.kind === 'hide')}</div>${q.flat ? '' : `<div>${but('sone', 'Just here', q.sym === 'one')}${but('spair', 'Both sides', q.sym === 'pair')}${but('sacross', 'Across the car', q.sym === 'across')}${but('strunk', 'Only with the trunk open', q.trunk)}</div>`}
      <div>${q.pts.length < POINTS ? but('ptadd', '+ Point') : ''}${q.pts.length > (q.sym === 'across' ? 2 : 3) ? but('ptdrop', 'Remove point') : ''}${but('forget', 'Forget angles')}${but('panedrop', 'Delete')}</div>${s && !q.flat ? `<h2>Point ${dot1 + 1} of ${q.pts.length}</h2>${xyz(`panes/${pick}/pts/${dot1}/p`)}` : ''}` : ''}`;
  }
  const paintGlass = () => `<p>For what is behind the windows. An arm that hangs out keeps its normal light.</p>${set.clip === 'free' ? `<p style="color:#ff9a8c">${N$} shows everywhere now, so there is no glass in front. Choose "Only through the windows" under Windows and masks.</p>` : ''}${choose('glass', Object.fromEntries(Object.entries(GLASS).map(([k, g]) => [k, g.name])), Object.keys(GLASS).find((k) => JSON.stringify(cleanGlass(GLASS[k])) === JSON.stringify(cleanGlass(set.glass))))}
      <label>Tint colour<input type="color" id="tint" value="${set.glass.color}"></label>${Object.entries(GROWS).map(([k, t]) => slide(`glass/${k}`, t, k === 'see' ? 5 : 0, 100, 1, 'pct')).join('')}
      <h2>Extra dark, for single windows</h2>${set.panes.map((q, i) => (q.kind === 'show' && !q.flat && q.on ? slide(`panes/${i}/dark`, esc(q.name), 0, 100, 1, 'pct') : '')).join('')}<div>${but('glass0', 'Use this glass for new cars too')}${undo ? but('undo', 'Undo') : ''}</div>`;
  const paintLife = () => `<p>${N$} moves with your car and the music. Test drive shows it while you are parked.</p>${Object.entries(LIFE).map(([k, t]) => slide(`life/${k}`, t, 0, k === 'camera' ? 100 : 200, 5, 'pct')).join('')}<div>${but('still', 'Hold still', still)}</div><p>u2fx: ${!cfg.u2fx ? 'off' : performance.now() - paintLight.at > 6000 ? 'not answering, so the usual light is used' : `lights ${N$} like your paint`}.</p>`;
  const paintCopy = () => `<p>Pose, windows and masks are kept for ${esc(model || 'each car')}. Copy them to use them on another car.</p><div>${but('copy', 'Copy as text')}</div><label>Paste a copied one<input type="text" id="text" maxlength="200000" placeholder="{...}"></label><div>${but('useall', 'Use all of it')}${but('usepose', 'Only the pose')}${but('useclip', 'Only windows and masks')}${undo ? but('undo', 'Undo') : ''}</div><div style="margin-top:8px">${but('reset', 'Start over on this car')}</div>`;
  const paintTrack = () => { const z = view ? zoomBy() : 1, k = kindOf(); return `<p>The green shape should fit around your car, with its bottom on the road. If it doesn't, move Zoom until it fits. If you already found the numbers in Trunk Speakers, set the same ones here.</p><label>Zoom, ${{ photo: 'Photo Mode', free: 'drone, skate and replay', drive: 'driving cameras' }[k]}<b>${z.toFixed(3)}</b><input type="range" id="zoom" min="0.6" max="2" step="0.005" value="${z}"></label><label>Camera closer<b>${(zooms[k].near || 0).toFixed(2)} m</b><input type="range" id="near" min="-2" max="2" step="0.02" value="${zooms[k].near || 0}"></label>`; };
  function paint() {
    if (!editing) return; place(); const top = pbody.scrollTop, tabs = { dook: N$, pose: 'Pose', clip: 'Windows and masks', glass: 'Glass', life: 'Movement', copy: 'Copy' };
    pbody.innerHTML = `${choose('tab', tabs, tab)}<div style="margin:4px 0 6px">${but('show', set.on ? 'Shown' : 'Hidden', set.on)}${but('demo', 'Test drive', demo)}${but('preview', 'Preview', preview)}${but('track', 'Check tracking', track)}${set.panes.some((q) => q.trunk) ? but('pop', forced ? 'Close trunk' : 'Open trunk') : ''}</div>${track ? paintTrack() : ''}${bent() ? '<p style="color:#ff9a8c">Hidden: this Photo Mode lens bends the picture. Use the normal lens.</p>' : ''}${note ? `<p style="color:#ffd24a">${esc(note)}</p>` : ''}<div id="pcols">${{ dook: paintDook, pose: paintPose, clip: paintClip, glass: paintGlass, life: paintLife, copy: paintCopy }[tab]()}</div><div style="margin-top:8px">${but('done', 'Done', true)}</div>`;
    if ($('text')) $('text').value = text; pbody.scrollTop = top;
  }
  panel.addEventListener('input', (e) => {
    const t = e.target, v = Number(t.value); if (t.id === 'text') { text = t.value; return; }
    if (t.id === 'zoom') { if (view) setZoom(v); t.previousElementSibling.textContent = v.toFixed(3); return; } if (t.id === 'near') { zooms[kindOf()].near = v; W.setKV('zooms', JSON.stringify(zooms)); t.previousElementSibling.textContent = v.toFixed(2) + ' m'; return; }
    if (t.id === 'tint') { set.glass.color = t.value; changed(); return; } const p = t.dataset.path; if (!p) return; const old = at(p), body = p.match(/^p\/(\d)$/);
    if (body) for (const k in LIMBS) if (set.limbs[k].on === 'free') set.limbs[k].p[+body[1]] += v - old;       // hands and feet go with him
    if (p === 'big') for (const k in LIMBS) if (set.limbs[k].on === 'free') set.limbs[k].p = add(set.p, sub(set.limbs[k].p, set.p), v / old);
    if (/^panes\/\d+\/pts/.test(p)) { const i = +p.split('/').at(-1); for (const q of set.panes[pick].pts[dot1].rays) q.o[i] += v - old; }
    put(p, v); t.previousElementSibling.textContent = SAY[t.dataset.say](v); if (p.startsWith('panes/')) meshes(); changed();
  });
  panel.addEventListener('change', () => { try { W.releaseFocus(); } catch { /* not focused */ } });
  let posed = '';
  function usePose(k, there) { // how he sits, not where: place, size and wheel stay. there: also go where this pose is usually struck
    const o = POSES[k].make(); if (there) set.clip = POSES[k].clip; else if (set.p[1] < -.05 && o.p[1] > .05) mirror(o);          // driving on the right: the other arm goes to the window
    const p = there ? o.p : set.p, f = set.big / o.big; set.p = [...p]; set.turn = o.turn; set.rot = o.rot; set.face = o.face;
    for (const id in LIMBS) { const q = o.limbs[id]; q.p = box3(add(set.p, sub(q.p, o.p), f)); set.limbs[id] = q; }
    if (k === 'stand') { if (there) set.p[2] = HIP * set.big; for (const id of ['fL', 'fR']) set.limbs[id].p[2] = set.p[2] - (HIP - ANKLE) * set.big; }       // legs as long as they are
    if (k === 'sill') { // the arm lies on the lower edge of the window he sits at
      const S = set.p[1] < 0 ? -1 : 1, x = set.p[0] + .30 * set.big; let best = null; for (const q of set.panes) if (q.on && q.kind === 'show' && !q.flat && q.sym !== 'across') for (const a of loops(q)) if (a[0][1] * S > 0) a.forEach((A, i) => { const B = a[(i + 1) % a.length], t = (x - A[0]) / (B[0] - A[0]); if (t >= 0 && t <= 1) { const e = add(A, sub(B, A), t); if (!best || e[2] < best[2]) best = e; } });
      if (best) set.limbs[S > 0 ? 'hL' : 'hR'].p = box3([x, best[1] + S * .13, best[2] + .06]);
    }
    posed = k;
  }
  function mirror(o) { const m = (p) => [p[0], -p[1], p[2]], t = (r) => [-r[0], r[1], -r[2]], L = o.limbs, w = (a) => ({ ...a, p: m(a.p), rot: a.rot.map((x) => x) }), r = {}; o.p = m(o.p); o.turn = t(o.turn); o.wheel.p = m(o.wheel.p); o.limbs = { hL: w(L.hR), hR: w(L.hL), fL: w(L.fR), fR: w(L.fL) }; for (const k in o.rot) r[k.replace(/\.([LR])$/, (_, c) => (c === 'L' ? '.R' : '.L'))] = t(o.rot[k]); o.rot = r; }
  panel.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset, q = set.panes[pick], a = d.do; note = '';
    if (['flip', 'panes', 'free', 'trunk', 'panes0', 'ptadd', 'ptdrop', 'forget', 'panedrop', 'useall', 'usepose', 'useclip', 'reset', 'zero', 'there', 'square'].includes(a) || d.pose) keep();
    if (d.tab) { tab = d.tab; pbody.scrollTop = 0; } else if (d.pose) usePose(d.pose);
    else if (d.glass) { keep(); set.glass = cleanGlass(GLASS[d.glass]); } else if (a === 'glass0') { W.setKV('glass', JSON.stringify(set.glass)); note = 'Cars you have not set up yet will start with this glass.'; } else if (d.face) set.face = d.face; else if (d.limb) limbNow = d.limb; else if (d.joint) joint = d.joint; else if (d.pick) { pick = +d.pick; dot1 = 0; } else if (d.surf) surf = d.surf;
    else if (a === 'psmall') { box.small = !box.small; place(); keepBox(); W.refreshInteractive(); return; } else if (a === 'done') return edit(false);
    else if (a === 'undo' && undo) { const now = JSON.stringify(set); set = cleanSet(JSON.parse(undo)); undo = now; pick = Math.min(pick, Math.max(0, set.panes.length - 1)); dot1 = 0; }
    else if (a === 'flip') mirror(set); else if (a === 'there') usePose(posed || 'drive', true); else if (a === 'show') set.on = !set.on; else if (a === 'demo') demo = !demo; else if (a === 'preview') preview = !preview; else if (a === 'track') track = !track; else if (a === 'still') still = !still; else if (a === 'pop') setPop(!forced);
    else if (a === 'wheel') set.wheel.on = !set.wheel.on; else if (a === 'onwheel') { set.limbs[limbNow].on = 'wheel'; set.limbs[limbNow].curl = Math.max(set.limbs[limbNow].curl, 55); } else if (a === 'offwheel') { const o = set.limbs[limbNow]; if (o.on === 'wheel') { o.p = [...bonePos('Hand' + side(LIMBS[limbNow][1]))]; o.on = 'free'; o.curl = 25; } }
    else if (a === 'zero') delete set.rot[joint]; else if (a === 'panes' || a === 'free') set.clip = a; else if (a === 'addhide' || a === 'addshow') addKind = a.slice(3); else if (a === 'square') square();
    else if (a === 'trunk' && set.panes.length < PANES) { set.panes.push(TRUNK0()); pick = set.panes.length - 1; dot1 = 0; } else if (a === 'panes0') { set.panes = [...PANES0(), ...set.panes.filter((x) => x.kind === 'hide' || x.flat)].slice(0, PANES); pick = 0; dot1 = 0; }
    else if (q && a === 'paneon') q.on = !q.on; else if (q && (a === 'kshow' || a === 'khide')) q.kind = a.slice(1); else if (q && ['sone', 'spair', 'sacross'].includes(a)) { q.sym = a.slice(1); if (q.sym === 'one' && q.pts.length < 3) q.sym = 'across'; } else if (q && a === 'strunk') q.trunk = !q.trunk;
    else if (q && a === 'ptadd' && q.pts.length < POINTS) { const x = q.pts[dot1].p, last = dot1 === q.pts.length - 1, y = last && q.sym === 'across' ? q.pts[dot1 - 1].p : q.pts[(dot1 + 1) % q.pts.length].p; q.pts.splice(last && q.sym === 'across' ? dot1 : dot1 + 1, 0, pt(x.map((v, i) => (v + y[i]) / 2))); if (!last) dot1++; }
    else if (q && a === 'ptdrop') { q.pts.splice(dot1, 1); dot1 = Math.max(0, dot1 - 1); } else if (q && a === 'forget') for (const s of q.pts) s.rays = []; else if (q && a === 'panedrop') { set.panes.splice(pick, 1); pick = Math.max(0, pick - 1); dot1 = 0; }
    else if (a === 'copy') { W.copyText(JSON.stringify({ dook: 1, car: model, ...set, panes: set.panes.map((x) => ({ ...x, pts: x.pts.map((s) => ({ p: s.p.map((v) => +v.toFixed(4)) })) })) })); b.textContent = 'Copied'; return; }
    else if (['useall', 'usepose', 'useclip'].includes(a)) { let o = null; try { o = JSON.parse(text); } catch { /* not a copy */ } if (!o?.dook) note = 'That is not a copied setup.'; else { const c = cleanSet(o); set = a === 'useall' ? c : a === 'usepose' ? { ...c, panes: set.panes, clip: set.clip, glass: set.glass } : { ...set, panes: c.panes, clip: c.clip, glass: c.glass }; pick = 0; dot1 = 0; text = ''; note = 'Done.'; } }
    else if (a === 'reset') { set = fresh(); pick = 0; dot1 = 0; }
    meshes(); changed(); paint(); buildGrabs();
  });
  function setPop(on) { forced = on || null; W.carLooks.set('self', { showoff: on ? { trunk: true } : null }); }
  function edit(on) { editing = on; panel.hidden = !on; $('lines').toggleAttribute('hidden', !on); if (!on) { demo = false; preview = false; track = false; if (forced) setPop(false); save(); W.releaseFocus(); } paint(); buildGrabs(); W.refreshInteractive(); }

  // ---- Every frame ----
  let last = 0, broken = false; const filming = (st) => !!(st && (st.photo || st.drone || st.skate || st.replay)), bent = () => !!car?.mode?.photo?.on && ['fisheye', 'planet'].includes(car.mode.photo.lens);   // these lenses bend the picture, flat matrices can't follow
  function tick() {
    const now = performance.now(), dt = clamp((now - last) / 1000, .001, .1); last = now; if (saveAt && now > saveAt) save(); const st = view?.state;
    const usable = gl && mesh && !gl.isContextLost() && now3 && now - viewAt < 400 && st?.world && (!st.menu || filming(st)) && !st.cutscene && !bent() && !['cockpit', 'hood', 'bumper'].includes(view.camera) && view.carWorld.some((x) => x), show = usable && (set.on || editing);
    if (demo) { const b = now / 500, k = Math.exp(-(b % 1) * 7); heard = now; hear([k, k, .7 * Math.exp(-((b + .5) % 1) * 6), .3 * k, 0, 0, 0, 0], dt); } else if (now - heard > 250) for (const b of bands) b.env *= Math.exp(-dt / .15);
    if (show) { feel(view.carWorld, now, dt); askLight(now); easeLight(now, dt); face(now, dt); pose(now, dt); draw(); } else clear();
    if (editing) { $('lines').toggleAttribute('hidden', !usable || preview && !track); if (usable) { lines(); if (!grip) moveGrabs(now); else { const c = grip.g.screen(); if (c) { grip.g.el.style.left = c[0] + 'px'; grip.g.el.style.top = c[1] + 'px'; } } } }
  }
  const safe = (f) => (...a) => { try { f(...a); } catch (e) { if (!broken) { broken = true; console.error(NAME + ': ' + (e?.stack || e)); } } };
  // Zoom of the picture against what the game reports, as measured for Trunk Speakers. keep = zoom times tan(half the photo angle)
  const kindOf = () => (view?.state?.photo || view?.camera === 'photo' ? 'photo' : filming(view?.state) ? 'free' : 'drive'), halfTan = () => { const a = car?.mode?.photo?.on ? +car.mode.photo.fov : 0; return a > 4 && a < 176 ? Math.tan(a * Math.PI / 360) : 0; };
  const zooms = { photo: { by: 1.21 }, free: { by: 1 }, drive: { by: 1 } }; try { const q = JSON.parse(W.getKV('zooms') || '{}'); for (const k in zooms) if (q[k]?.by >= .5 && q[k].by <= 2.5) zooms[k] = { by: +q[k].by, keep: q[k].keep > 0 && Number.isFinite(q[k].keep) ? q[k].keep : 0, near: Math.abs(q[k].near) <= 3 ? +q[k].near : 0 }; } catch { /* as measured */ }
  function zoomBy() { const k = kindOf(), z = zooms[k], t = k === 'photo' ? halfTan() : 0; return z.keep && t && view.proj[0] ? clamp(z.keep / t / view.proj[0], .3, 5) : z.by; }
  const zoomed = (proj) => { const by = zoomBy(), p = [...proj]; for (const i of [0, 1, 4, 5]) p[i] *= by; return p; }, setZoom = (by) => { const k = kindOf(), t = k === 'photo' ? halfTan() : 0; zooms[k] = { near: zooms[k].near, by, keep: t ? by * view.proj[0] * t : 0 }; W.setKV('zooms', JSON.stringify(zooms)); }, nearer = (rel) => { const n = zooms[kindOf()].near; if (!n) return rel; const m = [...rel]; m[14] -= n; return m; };
  let past = null, pace = 1 / 60;
  function ahead(rel, now) { // the picture is a little newer than the numbers: carry the last movement on
    const was = past, dt = was ? (now - was.at) / 1000 : 0; past = { rel, at: now, v: null }; if (!was || dt < .002 || dt > .12) return rel; pace += (clamp(dt, 1 / 144, 1 / 24) - pace) * .1;
    const v = rel.map((x, i) => (x - was.rel[i]) / dt), shift = Math.hypot(v[12], v[13], v[14]) * dt, turn = Math.hypot(...v.slice(0, 3), ...v.slice(4, 7)) * dt; if (shift > 3 || turn > .6) return rel; past.v = v; if (!was.v || !cfg.sync || grip) return rel;
    const t = cfg.sync * pace, p = rel.map((x, i) => x + (v[i] * 1.5 - was.v[i] * .5) * t), X = unit(p.slice(0, 3)), y = p.slice(4, 7), Y = unit(add(y, X, -dot(y, X))), Z = cross(X, Y), z = rel.slice(8, 11), f = dot(Z, z) < 0 ? -1 : 1; return [...X, 0, ...Y, 0, ...Z.map((q) => q * f), 0, p[12], p[13], p[14], 1];
  }
  W.on('view', safe((v) => { view = v; viewAt = performance.now(); viewRect = v.rect || [0, 0, 1, 1]; if (!Array.isArray(v.carWorld) || !v.carWorld.some((x) => x)) { now3 = null; past = null; return; } now3 = camera(mul(ahead(nearer(mul(v.carWorld, v.view)), viewAt), zoomed(v.proj))); tick(); }));
  setInterval(safe(() => { if (performance.now() - viewAt > 400) { view = null; tick(); } }), 250);
  W.on('car', safe((c) => { car = c; if (c?.car && c.carModel && c.carModel !== model) loadCar(c.carModel); }));
  W.on('settings', safe((s) => { cfg = cleanCfg(s); }));
  W.on('hotkey', safe((id) => { if (id === 'place') edit(!editing); else if (id === 'toggle') { set.on = !set.on; changed(); paint(); } })); W.on('action', safe((id) => { if (id === 'placeNow') edit(true); }));
})();
