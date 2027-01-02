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
  const FACES = Object.fromEntries(Object.entries({ calm: 'Normal', smug: 'Smug', happy: 'Happy', growl: 'Angry', shock: 'Startled', blink: 'Eyes shut', ...DOOK.faces }).filter(([k]) => k === 'calm' || DOOK.morphs.some((m) => m[0] === k)));
  const has = (re) => BONES.some((b) => re.test(b.name)), SEG = Math.max(1, ...BONES.map((b) => +(b.name.match(/^(?:Index|Middle|Ring|Pinky)0(\d)/)?.[1] || 0))), PALM = DOOK.palm || .082, HIP = REST('Hips')[2], ANKLE = REST('Foot.L')[2], RAISE = clamp(.5379 - (REST('Head')[2] - HIP), -.15, .25);   // short in the back: sits higher, so the eyes are level with the windows

  // ---- What is saved for each car ----
  const RANGE = { x: [-3.5, 3.5], y: [-2.5, 2.5], z: [-.2, 2.4], deg: [-180, 180], big: [.4, 1.6], r: [.08, .3], tilt: [-20, 90], curl: [0, 100], pc: [0, 200], w: [.002, .08], lid: [0, 110], hx: [-2.6, .6], hz: [.2, 2.2], wait: [0, 2], open: [.05, 3], close: [.05, 3] }, lim = (v, k, d) => (Number.isFinite(v) ? clamp(v, ...RANGE[k]) : d);
  const vec = (p, d) => (Array.isArray(p) && p.length === 3 ? p.map((v, i) => lim(v, 'xyz'[i], d[i])) : [...d]), degs = (p, d = [0, 0, 0]) => (Array.isArray(p) && p.length === 3 ? p.map((v, i) => lim(v, 'deg', d[i])) : [...d]);
  const limb = (p, o = {}) => ({ on: 'free', p, swing: 0, rot: [0, 0, 0], curl: 20, ...o });
  const DRIVE = () => ({ p: [-.44, .36, .33 + RAISE], turn: [0, -16, 0], big: .95, face: 'calm', wheel: { p: [-.09, .36, .77], r: .165, tilt: 24, on: true }, rot: { Spine: [0, -4, 0], Chest: [0, 6, 0], Neck: [0, 8, 0], Head: [0, 6, 0], Tail: [0, 55, 80] },
    limbs: { hL: limb([-.1, .5, .84], { on: 'wheel', curl: 62 }), hR: limb([-.1, .22, .84], { on: 'wheel', curl: 62 }), fL: limb([.12, .46, .17], { rot: [0, -25, 0] }), fR: limb([.14, .27, .17], { rot: [0, -25, 0] }) } });
  const POSES = {
    drive: { name: 'Driving', clip: 'panes', make: DRIVE },
    cruise: { name: 'One hand, leaning back', clip: 'panes', make: () => { const o = DRIVE(); o.turn = [0, -26, 0]; o.face = 'smug'; o.rot.Neck = [0, 14, 0]; o.rot.Head = [4, 10, -8]; o.limbs.hL.swing = 18; o.limbs.hR = limb([-.2, .1, .52], { curl: 30, swing: -10 }); return o; } },
    sill: { name: 'Arm out of the window', clip: 'panes', make: () => { const o = DRIVE(); o.p = [-.42, .43, .38 + RAISE]; o.wheel.p[1] = .38; o.face = 'smug'; o.rot.Head = [0, 6, 10]; o.limbs.hL = limb([-.14, .83, .95], { curl: 25, swing: 78 }); return o; } },
    trunk: { name: 'Sitting on the trunk edge', clip: 'free', make: () => ({ p: [-1.86, 0, .84], turn: [0, -4, 180], big: .95, face: 'happy', wheel: { p: [-.09, .36, .77], r: .165, tilt: 24, on: false }, rot: { Spine: [0, 5, 0], Chest: [0, 4, 0], Neck: [0, 2, 0], Tail: [0, 70, 60] }, limbs: { hL: limb([-1.80, -.30, .80], { curl: 15, swing: 25 }), hR: limb([-2.02, .47, 1.40], { curl: 8, swing: 35, rot: [0, 0, 0] }), fL: limb([-2.22, -.11, .33], { rot: [0, 10, 0] }), fR: limb([-2.24, .13, .38], { rot: [0, 10, 0] }) } }) },
    stand: { name: 'Standing beside the car', clip: 'free', make: () => ({ p: [.2, 1.35, .66], turn: [0, 0, 70], big: 1, face: 'smug', wheel: { p: [-.09, .36, .77], r: .165, tilt: 24, on: false }, rot: { Chest: [0, -3, 0], Head: [4, 4, 8] }, limbs: { hL: limb([-.06, 1.42, .62], { curl: 25, swing: 10 }), hR: limb([.47, 1.30, .72], { curl: 35, swing: 30 }), fL: limb([.10, 1.40, .03]), fR: limb([.29, 1.30, .03]) } }) },
  };
  // Panes: windows he shows through, and masks he hides behind. sym: pair = one on each side of the car, across = one that spans it, one = just this
  const pt = (p, rays = []) => ({ p, rays }), pane = (name, kind, sym, pts, o = {}) => ({ name, kind, sym, on: true, flat: false, trunk: false, ride: false, bend: false, bar: false, w: .012, dark: 0, pts: pts.map((p) => pt([...p])), ...o }), POINTS = 15, PANES = 16;
  const PANES0 = () => [
    pane('Door windows', 'show', 'pair', [[.55, .69, .88], [.12, .56, 1.23], [-.44, .54, 1.26], [-.50, .70, .90]]), pane('Rear side windows', 'show', 'pair', [[-.57, .70, .90], [-.52, .54, 1.26], [-.94, .54, 1.21], [-1.15, .68, .93]]),
    pane('Windscreen', 'show', 'across', [[.86, .62, .88], [.55, .60, 1.08], [.21, .52, 1.27]]), pane('Back window', 'show', 'across', [[-1.68, .54, .96], [-1.36, .54, 1.13], [-1.05, .49, 1.27]])];
  const TRUNK0 = () => pane('Trunk opening', 'show', 'across', [[-2.05, .42, .66], [-1.93, .52, .88], [-1.3, .52, 1.0]], { trunk: true });
  // The trunk lid: an outline kept as on the shut lid, turned about its hinge while the trunk is open. A mask can ride on it, such as a wing
  const LID0 = { on: true, always: false, lid: 55, hx: null, hz: null };     // hinge: null = at the upper corners of the lid
  const midBy = (q) => ({ p: [q.p[0], 0, q.p[2]], mid: true, auto: true, rays: [] }), withMids = (a) => (a.length > POINTS - 2 ? a : [...(a[0].mid ? [] : [midBy(a[0])]), ...a, ...(a.at(-1).mid ? [] : [midBy(a.at(-1))])]);
  const lidPane = (pts, bend = true) => ({ ...pane('Trunk lid', 'hide', 'across', [], { ride: true, lid: true, bend }), pts: withMids(pts) }), LIDP0 = () => lidPane([[-2.08, .50, .72], [-2.0, .58, .86], [-1.85, .60, .93], [-1.32, .56, 1.0]].map((p) => pt(p)), false);
  const TIME0 = { wait: 0, open: .8, close: .8, soft: true }, time = { ...TIME0 }, cleanTime = (t) => { for (const k of ['wait', 'open', 'close']) time[k] = lim(t?.[k], k, time[k]); if (typeof t?.soft === 'boolean') time.soft = t.soft; }; try { cleanTime(JSON.parse(W.getKV('time') || 'null')); } catch { /* the normal times */ }   // how lids move, for all cars
  function cleanPane(q) {
    const bar = !!q.bar && !q.flat, sym = ['pair', 'across', 'one'].includes(q.sym) ? q.sym : 'one', n = Math.min(q.pts.length, POINTS);
    return { name: String(q.name || 'Mask').slice(0, 30), kind: ['show', 'hide', 'shade'].includes(q.kind) ? q.kind : 'hide', sym, on: q.on !== false, flat: !!q.flat, trunk: !!q.trunk, ride: !!q.ride && !q.flat, bend: !!q.bend, bar, w: lim(q.w, 'w', .012), dark: lim(q.dark, 'curl', 0), ...(q.tk ? { tk: true } : {}),
      pts: q.pts.slice(0, POINTS).map((s, i) => { const o = pt(q.flat ? [0, 1, 2].map((j) => (Number.isFinite(s.p?.[j]) ? clamp(s.p[j], -.5, 1.5) : 0)) : vec(s.p, [0, 0, 1]), cleanRays(s.rays)); if (sym === 'across' && s.mid && (!i || i === n - 1)) { o.p[1] = 0; o.mid = true; if (s.auto) o.auto = true; } else if (s.sharp) o.sharp = true; return o; }) };
  }

  const GLASS = { clear: { name: 'Clear', dark: 10, tint: 10, color: '#3a4a50', haze: 0, shade: 25, see: 95 }, light: { name: 'Light tint', dark: 35, tint: 35, color: '#2c3c44', haze: 8, shade: 40, see: 90 }, dark: { name: 'Dark tint', dark: 60, tint: 45, color: '#1c262c', haze: 14, shade: 50, see: 85 }, limo: { name: 'Limo', dark: 80, tint: 55, color: '#101418', haze: 20, shade: 55, see: 75 } };
  const GROWS = { dark: 'Darken', tint: 'Tint strength', haze: 'Haze on the glass', shade: 'Darker lower down', see: `How solid ${N$} is` }, cleanGlass = (g) => { const o = {}; for (const k in GROWS) o[k] = Number.isFinite(g?.[k]) ? clamp(g[k], 0, 100) : GLASS.light[k]; o.color = /^#[0-9a-f]{6}$/i.test(g?.color) ? g.color : GLASS.light.color; return o; };
  const WEAR = Array.isArray(DOOK.wear) ? DOOK.wear : [], OUTFITS = { 1: 'Sweater and camera', 2: 'Denim vest and beanie' }, SAME = [['sweater', 'vest'], ['sweater', 'shirt'], ['pants', 'jeans'], ['boots', 'shoes']];
  const cleanWear = (o) => { const w = Object.fromEntries(WEAR.map(([k, , , , n]) => [k, typeof o?.[k] === 'boolean' ? o[k] : n !== 2])); for (const [a, b] of SAME) if (w[a] && w[b]) w[b] = false; return w; };
  const dress = (k) => { const w = set.wear; w[k] = !w[k]; if (w[k]) for (const q of SAME) if (q.includes(k)) w[q.find((x) => x !== k)] = false; }, outfit = (n) => { for (const q of WEAR) set.wear[q[0]] = (q[4] || 1) === n; }, inOutfit = (n) => WEAR.every((q) => set.wear[q[0]] === ((q[4] || 1) === n));
  let wear0 = null; try { wear0 = JSON.parse(W.getKV('wear') || 'null'); } catch { /* everything on */ }
  let light0 = null; try { light0 = JSON.parse(W.getKV('light') || 'null'); } catch { /* as the scene */ }
  let glass0 = null; try { glass0 = JSON.parse(W.getKV('glass') || 'null'); } catch { /* the usual */ }
  const rgb = (h) => { const n = parseInt(h.slice(1), 16) || 0; return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
  // ---- Lighting: a key light with shadows and a fill light from the other side. Names, angles and keys are the same as in Trunk Speakers ----
  // around: 0 = from behind the car, 90 = from its left, 180 = from ahead. height: degrees above the road
  const LIGHTS = { scene: { name: 'As the scene', around: 25, height: 65 }, real: { name: 'Real streetlights' }, street: { name: 'Street lamp', around: 25, height: 65, key: '#ffd2a0', kp: 1.1, fill: '#5a6c94', fp: .3 }, show: { name: 'Show lights', around: -35, height: 55, key: '#ffffff', kp: 1.3, fill: '#dfe8ff', fp: .55 }, sunset: { name: 'Sunset', around: 60, height: 18, key: '#ff9a4a', kp: 1.3, fill: '#5b5fa8', fp: .35 }, moon: { name: 'Moonlight', around: -50, height: 50, key: '#9db8ff', kp: .75, fill: '#26304f', fp: .35 }, back: { name: 'Headlights behind', around: 0, height: 14, key: '#fff1d6', kp: 1.4, fill: '#2a3550', fp: .25 }, club: { name: 'Club', around: 70, height: 35, key: '#ff3aa8', kp: 1.1, fill: '#2f8dff', fp: .8 } };
  const LIGHT0 = () => ({ setup: 'scene', around: 25, height: 65, power: 1, color: '', fill: 1, self: .7, soft: .35, through: true, cast: { on: true, dark: .55, soft: .45, x: 0, y: 0, z: 0 }, neon: { on: true, power: 1, flash: .65, color: '', auto: true, x: -2.2, y: 0, z: .1 } });
  function cleanLight(l) {
    const f = LIGHT0(), n = (v, a, b, d) => (Number.isFinite(v) ? clamp(v, a, b) : d); if (!l || typeof l !== 'object') return f; if (Object.hasOwn(LIGHTS, l.setup)) f.setup = l.setup; f.around = n(l.around, -180, 180, f.around); f.height = n(l.height, 5, 90, f.height); for (const k of ['power', 'fill']) f[k] = n(l[k], 0, 2, f[k]); for (const k of ['self', 'soft']) f[k] = n(l[k], 0, 1, f[k]);
    if (/^#[0-9a-f]{6}$/i.test(l.color)) f.color = l.color; f.through = l.through !== false; const c = l.cast || {}; f.cast.on = c.on !== false; for (const k of ['dark', 'soft']) f.cast[k] = n(c[k], 0, 1, f.cast[k]); for (const k of 'xyz') f.cast[k] = n(c[k], -3, 3, 0);
    const q = l.neon || {}, e = f.neon; e.on = q.on !== false; e.auto = q.auto !== false; e.power = n(q.power, 0, 3, 1); e.flash = n(q.flash, 0, 1, .65); if (/^#[0-9a-f]{6}$/i.test(q.color)) e.color = q.color; for (const k of 'xyz') e[k] = n(q[k], -3, 3, e[k]); return f;
  }
  const FRAMES = 16, ANIM0 = () => ({ time: 30, loop: true, frames: [] }); let playing = null, animAt = -1;
  const CLOTH = DOOK.cloth || [], LIFE0 = { steer: 100, lean: 100, bob: 100, tail: 100, mouth: 0, head: 100, camera: 0, cloth: 100 }, LIFE = { steer: 'Turns the wheel', head: 'Looks into the turn', lean: 'Leans in corners, braking, speeding up', bob: 'Nods to the beat', mouth: 'Sings along', tail: 'Tail and ears swing', ...(CLOTH.length ? { cloth: 'Loose clothes swing' } : {}), camera: 'Looks at the camera' };
  const fresh = () => ({ ...DRIVE(), on: true, clip: 'panes', panes: PANES0(), lid: { ...LID0 }, lidp: LIDP0(), posed: 'drive', spots: {}, anim: ANIM0(), glass: cleanGlass(glass0), light: cleanLight(light0), wear: cleanWear(wear0), life: { ...LIFE0 } });
  const cleanRays = (a) => (Array.isArray(a) ? a : []).filter((q) => [q?.o, q?.d].every((v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite))).slice(-8);
  // Each pose keeps its own place on this car, with the angle, size, arms and face he had there. The steering wheel belongs to the car
  const SPOT = ['p', 'turn', 'big', 'face', 'rot', 'limbs', 'clip'], SEAT = ['drive', 'cruise', 'sill'], spot = (o) => structuredClone(Object.fromEntries(SPOT.map((k) => [k, o[k]])));
  const guessPose = (q) => (q.p[0] < -1.35 ? 'trunk' : Math.abs(q.p[1]) > .95 ? 'stand' : q.limbs.hL.on === 'wheel' && q.limbs.hR.on === 'wheel' ? 'drive' : q.limbs.hL.on === 'wheel' || q.limbs.hR.on === 'wheel' ? 'cruise' : 'sill');   // saved before poses had names
  function cleanSet(o) {
    const f = fresh(); if (!o || !o.limbs) return f; f.on = o.on !== false; f.p = vec(o.p, f.p); f.turn = degs(o.turn, f.turn); f.big = lim(o.big, 'big', f.big); f.clip = o.clip === 'free' ? 'free' : 'panes'; f.face = Object.hasOwn(FACES, o.face) ? o.face : 'calm';
    if (o.wheel) f.wheel = { p: vec(o.wheel.p, f.wheel.p), r: lim(o.wheel.r, 'r', .165), tilt: lim(o.wheel.tilt, 'tilt', 24), on: !!o.wheel.on };
    if (o.glass) f.glass = cleanGlass(o.glass); f.light = cleanLight(o.light); f.wear = cleanWear(o.wear || wear0); f.rot = {}; for (const k in JOINTS) if (o.rot?.[k]) f.rot[k] = degs(o.rot[k]);
    for (const k in LIMBS) { const q = o.limbs[k]; if (q) f.limbs[k] = { on: q.on === 'wheel' && k[0] === 'h' ? 'wheel' : 'free', p: vec(q.p, f.limbs[k].p), swing: lim(q.swing, 'deg', 0), rot: degs(q.rot), curl: lim(q.curl, 'curl', 20) }; }
    if (Array.isArray(o.panes)) f.panes = o.panes.filter((q) => Array.isArray(q?.pts) && q.pts.length).slice(0, PANES).map(cleanPane);
    if (o.lid) { for (const k of ['lid', 'hx', 'hz']) f.lid[k] = lim(o.lid[k], k, LID0[k]); f.lid.on = o.lid.on !== false; f.lid.always = !!o.lid.always; } if (Array.isArray(o.lidp?.pts) && o.lidp.pts.length > 2) f.lidp = lidPane(cleanPane({ ...o.lidp, sym: 'across', flat: false, bar: false }).pts, o.lidp.bend !== false);
    for (const k in LIFE0) f.life[k] = lim(o.life?.[k], 'pc', LIFE0[k]); f.posed = Object.hasOwn(POSES, o.posed) ? o.posed : guessPose(f); if (o.spots && typeof o.spots === 'object') for (const k in POSES) if (o.spots[k]?.limbs) f.spots[k] = spot(cleanSet({ ...o.spots[k], posed: k, spots: null, anim: null })); f.anim = cleanAnim(o.anim); return f;
  }
  let model = '', set = fresh(), saveAt = 0;
  // Every change can be taken back, one after the other. Moving one slider counts as one change. Kept until you get into another car
  let hist = [], base = '', stepKey = '', lastKey = '', lastAt = 0; const everyPane = () => [...set.panes, set.lidp], state = () => { for (const q of everyPane()) rim(q); return JSON.stringify([set, time]); };
  function changed() {
    const now = performance.now(), s = state(); saveAt = now + 400;
    if (base && s !== base) { if (!(stepKey && stepKey === lastKey && now - lastAt < 1500 && hist.length)) { hist.push(base); if (hist.length > 60) hist.shift(); } lastKey = stepKey; lastAt = now; }
    if (playing && JSON.stringify(spot(set)) !== playing.was) play(false); base = s; stepKey = ''; for (const b of document.querySelectorAll('[data-do=undo]')) b.disabled = !hist.length;
  }
  function undo() { if (!hist.length) return; const [o, t] = JSON.parse(hist.pop()); set = cleanSet(o); cleanTime(t); traceSays = ''; lastKey = ''; tidyPick(); base = state(); saveAt = performance.now() + 400; }

  const save = () => { saveAt = 0; W.setKV('time', JSON.stringify(time)); if (model && W.setKV('car.' + model, JSON.stringify(set)) === false) note = 'Could not save: the widget storage is full.'; };
  function loadCar(name) { if (saveAt) save(); playing = null; animAt = -1; model = name; let o = null; try { o = JSON.parse(W.getKV('car.' + name) || 'null'); } catch { /* start fresh */ } set = cleanSet(o); pick = 0; dot1 = 0; wasOpen = null; stopTrace(); traceSays = ''; hist = []; base = state(); meshes(); if (editing) { paint(); buildGrabs(); } }

  // ---- Sound: how loud the bass, mids and treble are against what the song usually does ----
  const bands = [0, 1, 2, 3].map(() => ({ low: null, high: 0, env: 0 })); let music = null, heard = 0, car = null, demo = false;
  function hear(levels, dt) {
    if (!demo) { const now = performance.now(); TEMPO.hear(levels, clamp((now - heardAt) / 1000, .001, 2)); heardAt = now; }
    bands.forEach((b, i) => {
      const v = Math.max(+levels[i * 2] || 0, +levels[i * 2 + 1] || 0); b.low = b.low === null ? v : b.low + (v - b.low) * (1 - Math.exp(-dt / (v < b.low ? .15 : 2.5))); b.high = v > b.high ? v : b.high + (v - b.high) * (1 - Math.exp(-dt / 4));
      const want = clamp((v - b.low) / Math.max(b.high - b.low, i > 1 ? .02 : .05)); b.env += (want - b.env) * (1 - Math.exp(-dt / (want > b.env ? .03 : .16)));
    });
  }
  // ---- Tempo: how fast the song goes and where its beats are, so the nod is even instead of jumping at every sound ----
  const TEMPO = (() => {
    const H = .02, N = 450, ring = new Float32Array(N); let n = 0, acc = 0, last = null, t = 0, next = 0, held = 0, from = 0;   // 9 s of "how much louder did it just get", 50 a second
    const s = { bpm: 0, beat: 0, sure: 0, go: 0, loud: 0 }; let T = 0, want = 0, votes = 0;
    const clear = () => { ring.fill(0); n = 0; acc = 0; last = null; held = 0; T = 0; votes = 0; s.bpm = 0; s.sure = 0; next = 0; };
    function hear(v, dt) {
      if (dt > 1.5) { clear(); first = true; } from = 0; let up = 0, sum = 0; for (let i = 0; i < 8; i++) { const x = clamp(+v[i] || 0); sum += x; if (last) up += Math.max(0, x - last[i]) * (i < 2 ? 2 : i < 4 ? 1 : .6); } last = v.slice(0, 8);
      s.loud += (clamp(sum / 8 * 6) - s.loud) * (1 - Math.exp(-dt / .6)); held += up; acc += dt;
      const k = Math.floor(acc / H); if (k < 1) return; if (k > 75) { clear(); return; } for (let i = 0; i < Math.min(k, 30); i++) { ring[n++ % N] = held / k; } acc -= k * H; held = 0;
    }
    function look() {   // the tempo whose beats line up best over the last seconds; steady ones win over new ones
      const m = Math.min(n, N); if (m < 175) return; const x = new Float32Array(m); for (let i = 0; i < m; i++) x[i] = Math.sqrt(ring[(n - m + i) % N]);
      const y = new Float32Array(m); { let a = 0, c = 0; for (let i = 0, lo = 0, hi = 0; i < m; i++) { while (hi < m && hi <= i + 20) { a += x[hi++]; c++; } while (lo < i - 20) { a -= x[lo++]; c--; } y[i] = x[i] - a / c; } }
      const z = y.map((q, i) => (y[Math.max(0, i - 1)] + 2 * q + y[Math.min(m - 1, i + 1)]) / 4); let e = 0; for (const q of z) e += q * q; if (e < 1e-4) { s.sure *= .8; return; }
      const ac = (l) => { const a = Math.floor(l), f = l - a; let p = 0, q = 0; for (let i = a + 1; i < m; i++) { p += z[i] * z[i - a]; q += z[i] * z[i - a - 1]; } return (p * (1 - f) + q * f) / e * m / (m - a); };
      const score = (l) => { let a = 0, w = 0; for (const [k, g] of [[1, 1], [2, .7], [3, .4], [4, .5]]) if (l * k < m * .7) { a += ac(l * k) * g; w += g; } return a / w * Math.exp(-.5 * (Math.log2(60 / (l * H) / 105) / .75) ** 2); };
      let best = 0, at = 0; for (let b = 62; b <= 185; b *= 1.012) { const q = score(60 / b / H); if (q > best) { best = q; at = b; } } if (!at) { s.sure *= .8; return; }
      for (let w = .008; w > .0008; w /= 2) for (const c of [at * (1 - w), at * (1 + w)]) { const q = score(60 / c / H); if (q > best) { best = q; at = c; } }
      s.sure += (clamp((best - .2) * 6) - s.sure) * .4; if (best < .1) return;
      const now = T ? 60 / T : 0, old = now ? score(T / H) : 0;
      if (!T) { T = 60 / at; } else if (Math.abs(at / now - 1) < .04) { T += (60 / at - T) * .35; votes = 0; }
      else if (best > old * 1.12) { votes = Math.abs(at / want - 1) < .04 ? votes + 1 : 1; want = at; if (votes >= 3) { T = 60 / at; votes = 0; } } else votes = 0;
      s.bpm = 60 / T;
      // where the beat falls: fold the last seconds onto one beat
      const B = 24, f = new Float32Array(B), L = T / H; for (let i = Math.max(0, m - 300); i < m; i++) { const p = (((i - m + 1) / L) % 1 + 1) % 1, q = Math.max(0, z[i]) * Math.exp((i - m) / 200); const a = p * B, b = Math.floor(a), g = a - b; f[b % B] += q * (1 - g); f[(b + 1) % B] += q * g; }
      let top = -1, pk = 0; const g = (i) => { const a = (k) => f[(i + k + B) % B]; return a(0) * 2 + (a(1) + a(-1)) * 1.4 + (a(2) + a(-2)) * .5; }; for (let i = 0; i < B; i++) { const q = g(i); if (q > top) { top = q; pk = i; } }
      if (!first) {   // stays on the beat it is on, unless another spot is clearly stronger for a while (songs with kicks between the beats)
        const here = ((acc / T - s.beat - fix) % 1 + 2) % 1 * B; let mine = -1, mk = 0; for (let d = -3; d <= 3; d++) { const i = (Math.round(here) + d + B) % B, q = g(i); if (q > mine) { mine = q; mk = i; } }
        const away = Math.min((pk - mk + B) % B, (mk - pk + B) % B); if (away > 2 && (top < mine * 1.3 || ++moves < 6)) { if (top < mine * 1.3) moves = 0; top = mine; pk = mk; } else { if (away > 2) first = true; moves = 0; }
      }
      const a = g((pk + B - 1) % B), c = g((pk + 1) % B), ph = (pk + (a - c) / (2 * (a - 2 * top + c) || 1)) / B, goal = ((-ph + (acc / (T || 1))) % 1 + 1) % 1;   // share of the beat that has passed by now
      let off = goal - ((s.beat % 1) + 1) % 1; off -= Math.round(off); fix = first ? off : off * .5; if (first) { if (T && s.go < .05) { s.beat += off; fix = 0; } else fix = off; } first = false;
    }
    let fix = 0, first = true, moves = 0;
    function step(dt, since = 0) {   // every picture: the beat runs on by itself and is only nudged
      t += dt; from = since; if (from > .6) s.loud *= Math.exp(-dt / .4); if (from > 1.5 && T) { clear(); first = true; }
      if (t >= next && from < .3) { next = t + .5; look(); } const q = fix * (1 - Math.exp(-dt / .35)); fix -= q; if (T) s.beat += dt / T + q;
      s.go += ((T && from < .6 ? clamp(.15 + s.sure) * clamp(s.loud * 3) : 0) - s.go) * (1 - Math.exp(-dt / .9));
    }
    // 1 = head down on the beat, 0 = up. Fast songs: every second beat
    const nod = (every) => { const k = every || (s.bpm > 138 ? 2 : 1), p = (s.beat + .07 * s.bpm / 60) / k; return (.5 + .5 * Math.cos(p * 2 * Math.PI)) * s.go; };
    return { s, hear, step, nod, every: () => (s.bpm > 138 ? 2 : 1) };
  })();
  let heardAt = 0, stepAt = 0; const NODS = { auto: 'To the tempo', one: 'Every beat', two: 'Every second beat', hit: 'To every sound' }; let nods = W.getKV('nods'); if (!Object.hasOwn(NODS, nods)) nods = 'auto';
  W.on('audio', (a) => { const now = performance.now(), dt = clamp((now - heard) / 1000, .001, .1), song = cfg.react === 'any' || (music && music.kind !== 'none' && !music.off && !music.ended); if (demo || now - tube.at < 600 || !a?.active || a.muted || !Array.isArray(a.spectrum) || !song) return; heard = now; hear(a.spectrum, dt); });
  W.on('music', (m) => { music = m; });
  // YouTube plays in its own tab. The DookTunes-YoutubeLinker script tells how loud it is; the trunk widget next door keeps the picture and the sound
  const tube = { at: -1e9, link: -1e9, version: '' };
  setInterval(() => { for (const w of new Set([window.parent, window.top])) if (w !== window) try { w.postMessage({ __trunkScreen: 1, do: 'listen' }, '*'); } catch { /* nobody there */ } }, 1000);
  window.addEventListener('message', (e) => {
    const m = e.data, now = performance.now(); if (!m || m.__trunkScreen !== 1 || (e.source !== window.parent && e.source !== window.top)) return;
    if (m.do === 'listening') { tube.link = now; tube.version = String(m.version || '').slice(0, 12); }
    else if (m.do === 'sound' && !demo && Array.isArray(m.spectrum) && m.spectrum.length === 8) { const v = m.spectrum.map((x) => clamp(+x || 0)); if (Math.max(...v) > .02) tube.at = now; if (now - tube.at < 600) { const dt = clamp((now - heard) / 1000, .001, .1); heard = now; hear(v, dt); } }   // paused: the game's own music counts again
  });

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
  const blend = (a, b, k) => { const s = a.reduce((t, x, i) => t + x * b[i], 0) < 0 ? -1 : 1, q = a.map((x, i) => x * (1 - k) + b[i] * s * k), l = Math.hypot(...q) || 1; return q.map((x) => x / l); };   // from one turn to another
  const held = () => set.limbs.hL.on === 'wheel' || set.limbs.hR.on === 'wheel';
  const wheelAxes = () => { const t = set.wheel.tilt * RAD; return { n: [-Math.cos(t), 0, Math.sin(t)], u: [Math.sin(t), 0, Math.cos(t)], r: [0, -1, 0] }; };
  const onRim = (deg, out = 0) => { const { n, u, r } = wheelAxes(), a = deg * RAD; return add(add(add(set.wheel.p, r, Math.cos(a) * (set.wheel.r + out)), u, Math.sin(a) * (set.wheel.r + out)), n, 0); };
  function bend(S, T, l1, l2, pole) { // where the elbow or knee goes. T too far away: stretched towards it
    let d = sub(T, S), L = len(d); const far = (l1 + l2) * .999; if (L > far) { d = scale(d, far / L); L = far; } if (L < Math.abs(l1 - l2) + .01) L = Math.abs(l1 - l2) + .01; const D = unit(d), P = unit(add(pole, D, -dot(pole, D))), c = clamp((l1 * l1 + L * L - l2 * l2) / (2 * l1 * L), -1, 1);
    return { E: add(add(S, D, l1 * c), P, l1 * Math.sqrt(1 - c * c)), T: add(S, D, L), hinge: cross(P, D) };
  }
  function pose(now, dt) {
    const s = set.big, L = set.life, d = drive, alive = !still, f = (k) => (alive ? L[k] / 100 : 0), base = euler(set.turn), t = now / 1000;
    const beat = (nods === 'hit' ? bands[0].env : demo ? .5 + .5 * Math.cos(now / (nods === 'two' ? 1000 : 500) * 2 * Math.PI) : TEMPO.nod(nods === 'one' ? 1 : nods === 'two' ? 2 : 0)) * f('bob'), steer = d.steer * f('steer') * +(set.wheel.on || set.limbs.hL.on === 'wheel' || set.limbs.hR.on === 'wheel');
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
          const mix = o.mix ?? 1; if (o.on === 'wheel') { // the palm lies on the rim from the driver's side, fingers over it. Past a quarter turn the hands stay and the wheel slides
            const { n: N1, u, r } = wheelAxes(), at = (S > 0 ? 152 : 28) + clamp(steer, -62, 62), out = unit(add(scale(r, Math.cos(at * RAD)), u, Math.sin(at * RAD))), rim = onRim(at), fing = unit(add(add(scale(u, .75), out, .35), N1, -.35));
            const back = unit(add(add(N1, u, .25), fing, -dot(add(N1, u, .25), fing))); hold = qframe(scale(cross(fing, back), S), scale(fing, S), back); T = add(add(rim, fing, -PALM * s), back, .026 * s); if (mix < 1) T = add(scale(o.p, 1 - mix), T, mix);
          }
          const D = unit(sub(T, pos[i])), out0 = qturn(rot[0], arm ? [-.35, S * .45, -1] : [1, S * .12, .55]), pole = qturn(axis(D, o.swing * RAD * S), out0), k = bend(pos[i], T, len(a) * s, len(c) * s, pole), rest = arm ? [0, 0, -S] : [0, 1, 0];
          const hinge = arm ? scale(k.hinge, 1) : k.hinge; arms[id] = { k, a, c, rest, hinge, hold, o, S, arm }; q = swing(a, rest, sub(k.E, pos[i]), hinge);
        } else if (m[1] === 'Lower') { const g = arms[id]; place(i, Q0); q = swing(g.c, g.rest, sub(g.k.T, pos[i]), g.hinge); }
        else { const g = arms[id]; const free = () => qmul(arm ? up : qmul(base, euler([0, -set.turn[1], 0])), euler(o.rot.map((x, j) => (j === 1 ? x : x * S)))), held = g.hold && qmul(g.hold, euler(o.rot)); q = !held ? free() : (o.mix ?? 1) >= 1 ? held : blend(free(), held, o.mix); }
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
  function bone(i, q, s, p, at) { // three rows of a matrix
    const X = scale(qturn(q, [1, 0, 0]), s), Y = scale(qturn(q, [0, 1, 0]), s), Z = scale(qturn(q, [0, 0, 1]), s), o = i * 12;
    for (let j = 0; j < 3; j++) { boneData[o + j * 4] = X[j]; boneData[o + j * 4 + 1] = Y[j]; boneData[o + j * 4 + 2] = Z[j]; boneData[o + j * 4 + 3] = p[j] - X[j] * at[0] - Y[j] * at[1] - Z[j] * at[2]; }
  }
  const MIXED = CLOTH.length > 0 && !DOOK.wear, SKIN = CLOTH.length && !MIXED ? Math.min(...DOOK.wear.map((w) => w[2])) : DOOK.n, morphNow = new Float32Array(DOOK.n * 3); let morphKey = ''; const clothMorph = MIXED ? new Float32Array(DOOK.n * 3) : morphNow;
  function face(now, dt) { // the expression, blinking and singing
    const L = set.life, want = { [set.face]: 1 }; if (!still) { if (now > blinkAt + 170) blinkAt = now + 1800 + Math.random() * 4200; const b = now - blinkAt; if (b > 0 && set.face !== 'blink') want.blink = Math.sin(clamp(b / 170) * Math.PI); want.open = clamp(bands[1].env * L.mouth / 100) * .9; }
    for (const [k] of DOOK.morphs) { const w = want[k] || 0; faceNow[k] = k === 'blink' || k === 'open' ? w : (faceNow[k] ?? w) + (w - (faceNow[k] ?? w)) * (1 - Math.exp(-dt / .12)); }
    const key = DOOK.morphs.map(([k]) => Math.round(faceNow[k] * 60)).join(); if (key === morphKey || !mesh) return; morphKey = key; morphNow.fill(0, 0, SKIN * 3);
    mesh.morphs.forEach(({ ix, d, s }, j) => { const w = Math.round(faceNow[DOOK.morphs[j][0]] * 60) / 60 * s / 127; if (w) for (let i = 0; i < ix.length; i++) { const o = ix[i] * 3; morphNow[o] += d[i * 3] * w; morphNow[o + 1] += d[i * 3 + 1] * w; morphNow[o + 2] += d[i * 3 + 2] * w; } });
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.morphBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, MIXED ? joined(0, DOOK.n) : morphNow, 0, SKIN * 3);
  }

  // ---- Animation: poses he was put in, one after the other, the same time between each two. Loop also goes from the last back to the first ----
  let animSaid = 0;
  const round4 = (o) => JSON.parse(JSON.stringify(o, (k, v) => (typeof v === 'number' ? +v.toFixed(4) : v)));
  function capture() { // a hand on the wheel also keeps where it is, for the way to a pose where it is free
    const f = spot(set); for (const k of ['hL', 'hR']) if (f.limbs[k].on === 'wheel') f.limbs[k].p = [...bonePos('Hand' + (k === 'hL' ? '.L' : '.R'))]; f.posed = set.posed; return round4(f);
  }
  const cleanAnim = (o) => { const f = ANIM0(); if (!o || typeof o !== 'object') return f; if (Number.isFinite(o.time)) f.time = clamp(o.time, 2, 300); f.loop = o.loop !== false; f.frames = (Array.isArray(o.frames) ? o.frames : []).filter((q) => q?.limbs).slice(0, FRAMES).map((q) => { const c = cleanSet({ ...q, spots: null, anim: null }); return round4({ ...spot(c), posed: c.posed }); }); return f; };
  const gaps = () => Math.max(1, set.anim.frames.length - +!set.anim.loop);
  function play(on) { playing = on && set.anim.frames.length > 1 ? { t0: performance.now(), was: JSON.stringify(spot(set)) } : null; if (editing) { paint(); buildGrabs(); } }
  // one number on its way: smooth through every pose, and never further than the poses themselves, so hands don't shoot through the car
  const way = (a, b, c, d, u, turn) => {
    const go = (x, y) => (turn ? ((y - x) % 360 + 540) % 360 - 180 : y - x), d0 = a === null ? null : go(a, b), d1 = go(b, c), d2 = d === null ? null : go(c, d), soft = (x, y) => (x === null || y === null || x * y <= 0 ? 0 : 2 * x * y / (x + y)), m0 = soft(d0, d1), m1 = soft(d1, d2), v = u * u, w = v * u;
    return b + m0 * (w - 2 * v + u) + d1 * (3 * v - 2 * w) + m1 * (w - v);
  };
  function midway(now) { // how he is at this moment
    const { frames: F, time: T, loop } = set.anim, n = F.length; if (n < 2) return null; const t = playing.t = (now - playing.t0) / 1000, parts = gaps(), x = loop ? (t / T % 1) * parts : Math.min(t / T, 1) * parts, i = Math.min(Math.floor(x), parts - 1), u = x - i, f = (j) => (loop ? F[(j + n) % n] : F[j] || null), [A, B, C, D] = [f(i - 1), f(i), f(i + 1), f(i + 2)];
    playing.says = `Pose ${i + 1} to ${(i + 1) % n + 1}, ${(loop ? t % T : Math.min(t, T)).toFixed(0)} of ${T} s`; if (!loop && t > T) playing.over = true;
    const one = (get, turn) => way(A && get(A), get(B), get(C), D && get(D), u, turn), three = (get, turn) => [0, 1, 2].map((k) => one((q) => get(q)?.[k] ?? 0, turn)), near = u < .5 ? B : C, r = { p: three((q) => q.p), turn: three((q) => q.turn, true), big: one((q) => q.big), face: near.face, clip: near.clip, rot: {}, limbs: {} };
    for (const k in JOINTS) if ([A, B, C, D].some((q) => q?.rot[k])) r.rot[k] = three((q) => q.rot[k], true);
    for (const k in LIMBS) { const g = (q) => q.limbs[k], mix = one((q) => +(g(q).on === 'wheel')); r.limbs[k] = { on: mix > 1e-3 ? 'wheel' : 'free', mix, p: three((q) => g(q).p), swing: one((q) => g(q).swing, true), rot: three((q) => g(q).rot, true), curl: one((q) => g(q).curl) }; }
    return r;
  }
  function acting(now, draw) { // only while he is drawn. What you set up stays as it is
    const q = playing && midway(now); if (!q) { if (playing) play(false); return draw(); } const was = Object.fromEntries(SPOT.map((k) => [k, set[k]])); Object.assign(set, q); try { draw(); } finally { Object.assign(set, was); }
    if (editing && tab === 'anim' && now - animSaid > 200) { animSaid = now; const el = $('animsay'); if (el) el.textContent = playing.over ? 'Finished. He stays in the last pose until you press Stop.' : playing.says; }
  }
  const paintAnim = () => {
    const { frames: F, time: T, loop } = set.anim, n = F.length, k = animAt, step = T / gaps(), head = `<h2>Animation</h2>`;
    if (playing) return secs([`${head}<p id="animsay">${playing.says || ''}</p><div>${but('animplay', 'Stop', true)}${but('animloop', 'Loop', loop)}</div><p>You can close this panel, it keeps playing. Alt+Shift+P also starts and stops it.</p>`]);
    return secs([`${head}<p>Put ${N$} in a pose with the dots on him, or under Pose and Arms and joints. Capture it, change the pose, and capture again.</p><div>${n < FRAMES ? but('animadd', `+ Capture pose ${n + 1}`) : `<p>${FRAMES} poses is the most.</p>`}</div>
      ${n ? `<div>${F.map((_, i) => `<button type="button" data-frame="${i}" class="${i === k ? 'on' : ''}">${i + 1}</button>`).join('')}</div><p>${k >= 0 && k < n ? `Pose ${k + 1}:` : `Press a number to put ${N$} in that pose.`}</p>${k >= 0 && k < n ? `<div>${but('animset', 'Replace with how he is now')}${k ? but('animleft', 'Earlier') : ''}${k < n - 1 ? but('animright', 'Later') : ''}${but('animdrop', 'Remove')}</div>` : ''}` : ''}`],
    [`<h2>Play</h2>${slide('anim/time', 'Whole animation', 2, 180, 1, 's')}<div>${n > 1 ? but('animplay', 'Play') : ''}${but('animloop', 'Loop: back to pose 1', loop)}</div><p>${n > 1 ? `${n} poses, ${step.toFixed(1)} s from each to the next. Alt+Shift+P starts and stops it with the panel closed.` : 'Capture at least two poses to play them.'}</p>`]);
  };
  function animDo(a, frame) { // true: it was for the animation
    const A = set.anim, F = A.frames, k = animAt;
    if (frame !== undefined) { animAt = +frame; const { posed, ...q } = structuredClone(F[animAt]); set.spots[set.posed] = spot(set); Object.assign(set, q); set.posed = posed; }
    else if (a === 'animplay') play(!playing); else if (a === 'animloop') A.loop = !A.loop;
    else if (a === 'animadd') { if (F.length < FRAMES) { F.push(capture()); animAt = F.length - 1; } } else if (a === 'animset') F[k] = capture(); else if (a === 'animdrop') { F.splice(k, 1); animAt = -1; }
    else if (a === 'animleft' || a === 'animright') { const j = k + (a === 'animleft' ? -1 : 1); [F[k], F[j]] = [F[j], F[k]]; animAt = j; } else return false; return true;
  }

  // ---- Loose clothes: shapes from a cloth simulation (Blender). How much of each follows from his feet, shins, arms and the pull on his chest ----
  let clothKey = {}; const clothNow = {};
  function cloth(dt) {
    if (!CLOTH.length || !mesh) return; const q = (n) => rot[BI[n]], k = still ? 0 : set.life.cloth / 100, d = drive, asin = (x) => Math.asin(clamp(x, -1, 1)) / RAD;
    const pull = [-d.ax * .8 * k, -d.ay * .8 * k, -9.8];                                      // where loose cloth wants to hang
    const swing = (n, to, hz, damp) => { if (!k) springs['c:' + n] = { x: to, v: 0 }; clothNow[n] = k ? to + (spring('c:' + n, to, dt, hz, damp) - to) * Math.min(1, k) : to; };
    const w = (piece, n, x, a = 0, b = 1.1) => { clothNow[`${piece}:${n}`] = clamp(x, a, b); };
    for (const [S, s] of [['L', 1], ['R', -1]]) {
      const shin = q('LowerLeg.' + S), toe = qturn(qinv(shin), qturn(q('Foot.' + S), [1, 0, 0])), g = qturn(qinv(shin), pull);
      swing('foot' + S, asin(toe[2]), 5, .55); swing('shin' + S, Math.atan2(-g[0], -g[2]) / RAD, 2.4, .2);
      w('jeans', 'FootUp_' + S, clothNow['foot' + S] / 28); w('jeans', 'FootDown_' + S, -clothNow['foot' + S] / 45); w('jeans', 'ShinOut_' + S, clothNow['shin' + S] / 70); { const h = clothNow['jeans:ShinOut_' + S]; w('jeans', 'ShinOutHalf_' + S, 4 * h * (1 - h)); } w('jeans', 'ShinOutFootDown_' + S, clothNow['jeans:FootDown_' + S] * clothNow['jeans:ShinOut_' + S]);
      const arm = qturn(qinv(q('Chest')), qturn(q('UpperArm.' + S), [0, s, 0])), down = Math.max(0, asin(-arm[2]) / 64), fwd = Math.max(0, asin(arm[0]) / 62), m = Math.max(1, down + fwd);
      swing('down' + S, down / m, 3, .35); swing('fwd' + S, fwd / m, 3, .35); w('vest', 'ArmDown_' + S, clothNow['down' + S]); w('vest', 'ArmForward_' + S, clothNow['fwd' + S]);
    }
    const g = qturn(qinv(q('Chest')), pull), L = len(g); swing('ahead', asin(g[0] / L) / 30, 1.7, .16); swing('side', asin(g[1] / L) / 30, 1.5, .16); const a = clothNow.ahead, b = clothNow.side;
    w('vest', 'SwingForward', a); w('vest', 'SwingBack', -a); w('vest', 'SwingLeft', b); w('vest', 'SwingRight', -b);
    for (const piece of MIXED ? [''] : new Set(CLOTH.map((c) => c[0]))) { // another avatar's clothes are no separate pieces: all at once
      if (piece && !set.wear[piece]) continue; const of = piece ? mesh.cloth.filter((c) => c.piece === piece) : mesh.cloth, W = of.map((c) => Math.round((clothNow[`${c.piece}:${c.key}`] || 0) * 100) / 100), key = W.join(); if (key === clothKey[piece]) continue; clothKey[piece] = key;
      const [, , from, to] = piece ? DOOK.wear.find((x) => x[0] === piece) : mesh.span, N = mesh.normNow; clothMorph.fill(0, from * 3, to * 3); for (let i = from * 3; i < to * 3; i++) nacc[i] = mesh.Nn[i];
      of.forEach(({ ix, d: D, dn, s }, j) => { const w = W[j], m = w * s / 127; if (w) for (let i = 0; i < ix.length; i++) for (let a = 0, o = ix[i] * 3, e = i * 3; a < 3; a++, o++, e++) { clothMorph[o] += D[e] * m; nacc[o] += dn[e] * 2 * w; } });
      for (let i = from * 3; i < to * 3; i += 3) { const l = 127 / (Math.hypot(nacc[i], nacc[i + 1], nacc[i + 2]) || 1); N[i] = nacc[i] * l; N[i + 1] = nacc[i + 1] * l; N[i + 2] = nacc[i + 2] * l; }
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.morphBuf); gl.bufferSubData(gl.ARRAY_BUFFER, from * 12, MIXED ? joined(from, to) : morphNow, from * 3, (to - from) * 3); gl.bindBuffer(gl.ARRAY_BUFFER, mesh.normBuf); gl.bufferSubData(gl.ARRAY_BUFFER, from * 3, N, from * 3, (to - from) * 3);
    }
  }
  const both = MIXED ? new Float32Array(DOOK.n * 3) : null; function joined(from, to) { for (let i = from * 3; i < to * 3; i++) both[i] = morphNow[i] + clothMorph[i]; return both; }   // face and clothes in one mesh
  const nacc = new Float32Array(CLOTH.length ? DOOK.n * 3 : 0);

  // ---- WebGL ----
  const LIGHTGL = `
  uniform highp sampler2DShadow uBody, uBlock; uniform sampler2D uOpen; uniform mat4 uSM; uniform vec3 uKeyD; uniform float uReach;
  float spin() { return fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) * 6.2832; }
  vec2 disk(int i, int n, float a) { float r = sqrt((float(i) + .5) / float(n)); a += float(i) * 2.39996; return r * vec2(cos(a), sin(a)); }
  float seen(highp sampler2DShadow m, vec3 p, float soft) { // 1 = the light reaches this place. soft: metres
    vec3 q = (uSM * vec4(p, 1.)).xyz; vec2 u = q.xy * .5 + .5; if (any(lessThan(u, vec2(.002))) || any(greaterThan(u, vec2(.998)))) return 1.; float z = min(q.z, .9999) - .0016, s = 0., a = spin(), r = soft / uReach * .5;
    for (int i = 0; i < 20; i++) s += textureLod(m, vec3(u + disk(i, 20, a) * r, z), 0.); return s / 20.;
  }
  float opened(vec3 p, float soft) { vec2 u = (uSM * vec4(p, 1.)).xy * .5 + .5; float s = 0., a = spin(), r = soft / uReach * .5; for (int i = 0; i < 20; i++) s += textureLod(uOpen, u + disk(i, 20, a) * r, 0.).r; return s / 20.; }`;
  const VS = `#version 300 es
  precision highp float; precision highp int; precision highp sampler2D;
  layout(location=0) in vec3 a; layout(location=1) in vec2 t; layout(location=2) in vec3 n; layout(location=3) in uvec4 j; layout(location=4) in vec4 w; layout(location=5) in vec3 m;
  uniform mat4 uM; uniform vec3 uLo, uSize, uEye; uniform float uBack; uniform sampler2D uBones; out vec3 vP, vN; out vec2 vT; invariant gl_Position;
  void main() {
    vec4 p = vec4(uLo + uSize * a + m, 1.); vec4 A = vec4(0.), B = A, C = A;
    for (int i = 0; i < 4; i++) if (w[i] > 0.) { int k = int(j[i]) * 3; A += w[i] * texelFetch(uBones, ivec2(k, 0), 0); B += w[i] * texelFetch(uBones, ivec2(k + 1, 0), 0); C += w[i] * texelFetch(uBones, ivec2(k + 2, 0), 0); }
    vP = vec3(dot(A, p), dot(B, p), dot(C, p)); vN = vec3(dot(A.xyz, n), dot(B.xyz, n), dot(C.xyz, n)); vT = t;
    gl_Position = uM * vec4(vP, 1.); if (uBack > 0.) { vec4 q = uM * vec4(vP - uBack * normalize(uEye - vP), 1.); gl_Position.z = q.z / q.w * gl_Position.w; } gl_Position.z = 2. * gl_Position.z - gl_Position.w;    // the game's depth goes 0..1, WebGL's -1..1
  }`;
  const FS = `#version 300 es
  precision highp float; precision highp int;
  in vec3 vP, vN; in vec2 vT; out vec4 o; uniform sampler2D uTex; uniform vec4 uFlat, uCol; uniform vec3 uCam; uniform float uGain, uAlpha, uShine; uniform int uPass, uPanes;
  uniform vec4 uGlass; uniform vec3 uTint; uniform float uTop;   // behind glass: darken, tint, haze, shade; colour; top of the windows
  uniform vec4 uPl[24], uPc[24];                           // planes of the windows the camera is outside of; middle and reach of each
  uniform float uLit; uniform vec3 uKeyC, uFillC, uSelf;${LIGHTGL}   // the lamp: key and fill colour; self shadow, softness, only through openings
  uniform vec4 uNeonP; uniform vec3 uNeonC;                // the car's neon: middle and half its length; colour
  uniform vec3 uSide[6], uAbove; uniform float uLive;      // u2fx's light on the paint: right, left, road, sky, ahead, behind; and from lamps
  vec3 live(vec3 n) { vec3 q = n * n; vec3 l = q.y * uSide[n.y > 0. ? 1 : 0] + q.z * uSide[n.z > 0. ? 3 : 2] + q.x * uSide[n.x > 0. ? 4 : 5]; return mix(vec3(1.), l + uAbove * (.55 + .45 * n.z), uLive); }
  void main() {
    if (uPass > 0) { bool free = false; for (int i = 0; i < uPanes; i++) if (dot(uPl[i].xyz, vP) > uPl[i].w + .006 && distance(vP, uPc[i].xyz) < uPc[i].w) free = true; if (free != (uPass == 2)) discard; }   // hangs out of a window?
    vec4 T = uFlat.a > 0. ? vec4(1.) : texture(uTex, vT); if (T.a < uCol.a) discard;                       // cut-out parts such as lashes
    vec3 n = normalize(vN), e = normalize(uCam - vP); if (dot(n, e) < 0. && !gl_FrontFacing) n = -n;
    vec3 c = uFlat.a > 0. ? uFlat.rgb : T.rgb * uCol.rgb;
    float d = .60 + .26 * n.z + .40 * max(dot(n, normalize(vec3(-.45, .25, .85))), 0.); vec3 g = d * live(n);
    if (uLit > 0.) { // a key light with shadows and a fill light from the other side, over what is left of the scene
      float k = max(dot(n, uKeyD), 0.), s = 1.; if (k > 0.) { vec3 p = vP + n * .012; s = mix(1., seen(uBody, p, uSelf.y), uSelf.x); if (uSelf.z > 0.) { s *= seen(uBlock, p, uSelf.y); if (uPass == 1) s *= opened(p, uSelf.y); } }
      vec3 F = vec3(-normalize(uKeyD.xy) * .819, .574); float w = .5 + .5 * dot(n, F); g = g * uLit + uKeyC * k * s + uFillC * w * w; float rim = pow(1. - max(dot(n, e), 0.), 3.); g += uKeyC * s * rim * max(dot(-e, uKeyD) * .5 + .5, 0.) * .5;
    }
    { vec3 v = vec3(clamp(vP.x, uNeonP.x - uNeonP.w, uNeonP.x + uNeonP.w), uNeonP.yz) - vP; float q = dot(v, v), w = max(dot(n, v) / sqrt(q + 1e-4) * .72 + .28, 0.); g += uNeonC * w * w / (1. + 2. * q); }
    c *= g * uGain;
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
    [prog, loc] = program(VS, FS, ['uM', 'uBack', 'uEye', 'uLo', 'uSize', 'uBones', 'uTex', 'uFlat', 'uCol', 'uCam', 'uGain', 'uAlpha', 'uShine', 'uPass', 'uPanes', 'uPl', 'uPc', 'uSide', 'uAbove', 'uLive', 'uGlass', 'uTint', 'uTop', 'uLit', 'uKeyC', 'uFillC', 'uSelf', 'uBody', 'uBlock', 'uOpen', 'uSM', 'uKeyD', 'uReach', 'uNeonP', 'uNeonC']); [pprog, ploc] = program(PVS, PFS, ['uM', 'uFlat2', 'uInk']);
    const N = DOOK.n; let at = 0; const take = (T, n) => { const x = new T(bin.slice(at, at + n * T.BYTES_PER_ELEMENT)); at += n * T.BYTES_PER_ELEMENT; return x; }, nix = PARTS.reduce((a, g) => a + g.n, 0), Int = WIDE ? Uint32Array : Uint16Array;
    const P = take(Uint16Array, N * 3), T = take(Uint16Array, N * 2), I = take(Int, nix), morphs = DOOK.morphs.map(([, n, s]) => { const q = { ix: take(Int, n), d: take(Int8Array, n * 3), s }; return q; }), Nn = take(Int8Array, N * 3), J = take(Uint8Array, N * 4), Ww = take(Uint8Array, N * 4), cloth = CLOTH.map(([piece, key, n, s]) => ({ piece, key, s, ix: take(Int, n), d: take(Int8Array, n * 3), dn: take(Int8Array, n * 3) }));
    const U = DOOK.uv || [0, 0, 1, 1], uv = new Float32Array(N * 2); for (let i = 0; i < N * 2; i++) { const v = U[i % 2] + T[i] / 16383 * U[2 + i % 2]; uv[i] = i % 2 ? 1 - v : v; }
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao); const f = (i, n, type, norm, d, use) => { const b = buffer(d, use); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, type, norm, 0, 0); return b; };
    f(0, 3, gl.UNSIGNED_SHORT, true, P); f(1, 2, gl.FLOAT, false, uv); const normBuf = f(2, 3, gl.BYTE, true, Nn, CLOTH.length ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW); buffer(J); gl.enableVertexAttribArray(3); gl.vertexAttribIPointer(3, 4, gl.UNSIGNED_BYTE, 0, 0); f(4, 4, gl.UNSIGNED_BYTE, true, Ww); const morphBuf = f(5, 3, gl.FLOAT, false, morphNow, gl.DYNAMIC_DRAW); buffer(I, gl.STATIC_DRAW, gl.ELEMENT_ARRAY_BUFFER); gl.bindVertexArray(null); clothKey = {}; mesh = { vao, morphs, morphBuf, cloth, span: cloth.reduce((a, c) => c.ix.reduce((q, i) => (i < q[2] && (q[2] = i), i >= q[3] && (q[3] = i + 1), q), a), [0, 0, N, 0]), normBuf, Nn, normNow: Nn.slice(), skin: { P, J, Ww } }; morphKey = '';
    mesh.tex = texs.map((img) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); const x = gl.getExtension('EXT_texture_filter_anisotropic'); if (x) gl.texParameterf(gl.TEXTURE_2D, x.TEXTURE_MAX_ANISOTROPY_EXT, 4); return t; });
    boneTex = gl.createTexture(); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, boneTex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, boneData.length / 4, 1, 0, gl.RGBA, gl.FLOAT, null); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST); gl.activeTexture(gl.TEXTURE0);
    wheelMesh = makeWheel(); paneMeshes = []; startLight(); meshes();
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
  // The outline as it is used: straight from point to point, or a smooth curve through them. A sharp point keeps its corner. Half of it for shapes across the car
  function rim(q) {
    const s = q.pts, across = q.sym === 'across' && !q.flat, n = s.length; if (across && n > 1) for (const [m, e] of [[s[0], s[1]], [s[n - 1], s[n - 2]]]) if (m.auto) m.p = [e.p[0], 0, e.p[2]];
    const a = s.map((x) => x.p); if (!q.bend || n < 3) return a; const closed = !across && !q.bar, N = closed ? n : n - 1, S = n > 9 ? 4 : 6, out = closed ? [] : [a[0]], at = (i) => a[(i + n) % n];
    for (let i = 0; i < N; i++) {
      const p1 = at(i), p2 = at(i + 1), s1 = s[i], s2 = s[(i + 1) % n], p0 = s1.sharp ? p1 : closed || i ? at(i - 1) : s1.mid ? flip(p2) : p1, p3 = s2.sharp ? p2 : closed || i + 2 < n ? at(i + 2) : s2.mid ? flip(p1) : p2, L = len(sub(p2, p1)), short = (d) => { const l = len(d); return l > L * 1.2 ? scale(d, L * 1.2 / l) : d; }, m1 = short(scale(sub(p2, p0), .5)), m2 = short(scale(sub(p3, p1), .5));
      for (let j = 1; j <= S; j++) { const t = j / S, t2 = t * t, t3 = t2 * t; out.push(p1.map((x, k) => (2 * t3 - 3 * t2 + 1) * x + (t3 - 2 * t2 + t) * m1[k] + (-2 * t3 + 3 * t2) * p2[k] + (t3 - t2) * m2[k])); }
    }
    return across ? out.map((p) => [p[0], Math.max(0, p[1]), p[2]]) : out;
  }
  const loops = (q) => { const a = rim(q); return q.flat ? [a] : q.sym === 'across' ? [[...a, ...a.map(flip).reverse()].filter((p, i, z) => !i || len(sub(p, z[i - 1])) > 1e-5)] : q.sym === 'pair' ? [a, a.map(flip)] : [a]; };
  function lidMesh(a) { // straight across the car from one side to the other, so it can be bent, and the curved ends filled in
    const h = [...a]; if (Math.abs(h[0][1]) > 1e-4) h.unshift([h[0][0], 0, h[0][2]]); if (Math.abs(h.at(-1)[1]) > 1e-4) h.push([h.at(-1)[0], 0, h.at(-1)[2]]);
    const A = h[0], D = sub(h.at(-1), A), L = dot(D, D) || 1, w = Math.max(.01, ...h.map((p) => p[1])); let b = 1, t = 1, lo = -1e9, hi = -1e9; h.forEach((p, i) => { if (!i || i === h.length - 1) return; const s = dot(sub(p, A), D) / L * 1.5, y = p[1] / w; if (y - s > lo + 1e-6) { lo = y - s; b = i; } if (y + s >= hi - 1e-6) { hi = y + s; t = i; } }); [b, t] = [Math.min(b, t), Math.max(b, t)];
    const T = [], cap = (q) => { if (q.length > 2) T.push(...triangles(q)); }; for (let i = b; i < t; i++) { const p = h[i], q = h[i + 1]; T.push(p, q, flip(q), p, flip(q), flip(p)); }
    const low = h.slice(1, b + 1), top = h.slice(t, -1); cap([h[0], ...low, ...low.map(flip).reverse()]); cap([h.at(-1), ...top.map(flip).reverse(), ...top]); return T;
  }
  function barMesh(P, r) { // a round bar through the points, with round ends
    const T = [], S = 10, ring = (c, U, V, k) => Array.from({ length: S }, (_, i) => { const a = i / S * Math.PI * 2; return add(add(c, U, Math.cos(a) * r * k), V, Math.sin(a) * r * k); }), rings = [], n = P.length - 1; let U = null;
    P.forEach((p, i) => { const a = i ? unit(sub(p, P[i - 1])) : null, b = i < n ? unit(sub(P[i + 1], p)) : null, D = a && b ? unit(add(a, b)) : a || b; U = unit(U ? sub(U, scale(D, dot(U, D))) : cross(Math.abs(D[2]) > .9 ? [0, 1, 0] : [0, 0, 1], D)); const V = cross(D, U), wide = a && b ? Math.min(1.6, 1 / Math.max(.6, dot(a, D))) : 1; if (!i) for (const [d, k] of [[-1, .01], [-.7, .7]]) rings.push(ring(add(p, D, d * r), U, V, k)); rings.push(ring(p, U, V, wide)); if (i === n) for (const [d, k] of [[.7, .7], [1, .01]]) rings.push(ring(add(p, D, d * r), U, V, k)); });
    for (let j = 0; j + 1 < rings.length; j++) for (let i = 0; i < S; i++) { const k = (i + 1) % S, [a, b, c, d] = [rings[j][i], rings[j][k], rings[j + 1][k], rings[j + 1][i]]; T.push(a, b, c, a, c, d); } return T;
  }
  const normal = (a) => { const n = [0, 0, 0]; a.forEach((p, i) => { const q = a[(i + 1) % a.length]; n[0] += (p[1] - q[1]) * (p[2] + q[2]); n[1] += (p[2] - q[2]) * (p[0] + q[0]); n[2] += (p[0] - q[0]) * (p[1] + q[1]); }); return unit(n); };
  function triangles(a) {
    const n = normal(a), i0 = n.map(Math.abs).indexOf(Math.max(...n.map(Math.abs))), [u, v] = [[1, 2], [2, 0], [0, 1]][i0], P = a.map((p) => [p[u], p[v]]), area = (x, y, z) => (y[0] - x[0]) * (z[1] - x[1]) - (y[1] - x[1]) * (z[0] - x[0]), s = Math.sign(P.reduce((t, p, i) => { const q = P[(i + 1) % P.length]; return t + p[0] * q[1] - q[0] * p[1]; }, 0)) || 1;
    const left = P.map((_, i) => i), out = []; let guard = 400;
    while (left.length > 3 && guard--) { let cut = false; for (let i = 0; i < left.length; i++) { const [x, y, z] = [left[(i + left.length - 1) % left.length], left[i], left[(i + 1) % left.length]]; if (area(P[x], P[y], P[z]) * s <= 0 || left.some((k) => k !== x && k !== y && k !== z && [[x, y], [y, z], [z, x]].every(([c, d]) => area(P[c], P[d], P[k]) * s >= 0))) continue; out.push(x, y, z); left.splice(i, 1); cut = true; break; } if (!cut) left.splice(0, 1); }
    if (left.length === 3) out.push(...left); return out.flatMap((i) => a[i]);
  }
  function meshes() { // new after every change to a shape
    if (!gl || gl.isContextLost()) return; for (const m of paneMeshes) { gl.deleteVertexArray(m.vao); gl.deleteBuffer(m.b); } paneMeshes = [];
    for (const q of everyPane()) for (const a of loops(q)) {
      if (a.length < (q.bar ? 2 : 3)) continue; const v = q.bar ? barMesh(a, q.w) : q.sym === 'across' && !q.flat ? lidMesh(rim(q)) : triangles(a), vao = gl.createVertexArray(); gl.bindVertexArray(vao); const b = buffer(new Float32Array(v.flat())); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);
      const c = scale(a.reduce((s, p) => add(s, p), [0, 0, 0]), 1 / a.length), mid = [c[0] < -1.25 ? -1.6 : -.35, 0, .45]; let n = normal(a); if (dot(n, sub(c, mid)) < 0) n = scale(n, -1); paneMeshes.push({ vao, b, n: v.length, q, plane: [...n, dot(n, c)], c, reach: Math.max(...a.map((p) => len(sub(p, c)))) * 1.7 + .45 }); }
    const e = set.lidp.pts.findLast((s) => !s.mid)?.p; if (!e) return; const y = e[1] + .06, [t, d] = [e[2] + .01, e[2] - .45], V = [[e[0], y, t], [e[0], -y, t], [e[0], -y, d], [e[0], y, t], [e[0], -y, d], [e[0], y, d]], vao = gl.createVertexArray(); gl.bindVertexArray(vao);   // what is under the open lid at the glass: the wall behind the rear seats
    const b = buffer(new Float32Array(V.flat())); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null); paneMeshes.push({ vao, b, n: 6, q: { lid: true, wall: true, kind: 'hide' }, plane: [0, 0, 0, 0], c: V[0], reach: 0 });
  }
  const active = (q) => (q.lid ? set.lid.on && swingT > 0 : q.on && (!q.trunk || swingT > 0));

  // ---- The lid turns about its hinge, a line across the car. Shut is where its points are kept ----
  let swingT = 0, flipAt = -1e9, wasOpen = null; const isOpen = () => forced ?? (set.lid.always || !!car?.body?.trunk), eased = () => (time.soft ? swingT * swingT * (3 - 2 * swingT) : swingT), lidTurn = () => set.lid.lid * eased() * RAD;
  const hinge = () => { const q = set.lidp.pts.findLast((s) => !s.mid) || set.lidp.pts.at(-1); return [set.lid.hx ?? q.p[0], set.lid.hz ?? q.p[2]]; };
  function turnXZ(p, [hx, hz], a, dir) { const c = Math.cos(a), k = Math.sin(a), x = p[0] - (dir ? 0 : hx), z = p[2] - (dir ? 0 : hz); return [(dir ? 0 : hx) + x * c + z * k, p[1], (dir ? 0 : hz) - x * k + z * c]; }
  const lidMatrix = () => { const [hx, hz] = hinge(), a = lidTurn(), c = Math.cos(a), k = Math.sin(a); return [c, 0, -k, 0, 0, 1, 0, 0, k, 0, c, 0, hx - hx * c - hz * k, 0, hz + hx * k - hz * c, 1]; };
  const flipRay = (r) => ({ o: flip(r.o), d: flip(r.d) }), shutRay = (r, h = hinge(), a = lidTurn()) => ({ o: turnXZ(r.o, h, -a), d: turnXZ(r.d, h, -a, true) });
  // Where a point is seen, and a line of sight as if the lid were shut and on the side the point is kept
  const sideOf = (q) => (q.flat || q.sym === 'one' ? 1 : grip?.side ?? (q.pts.reduce((t, s) => t + s.p[1], 0) * now3.o[1] < 0 ? -1 : 1));
  const seen = (q, p) => { const r = sideOf(q) < 0 ? flip(p) : p; return q.ride ? turnXZ(r, hinge(), lidTurn()) : r; }, kept = (q, ray) => { const r = q.ride ? shutRay(ray) : ray; return sideOf(q) < 0 ? flipRay(r) : r; };

  // ---- u2fx: the script answers a message with its light on the paint. No answer: nothing changes ----
  const paintLight = { sides: null, lamps: [0, 0, 0], goal: null, at: -1e9, asked: -1e9, version: '', on: 0, seen: 0 };
  // The streetlamp that lights the car: where it comes from (kept in the world's axes, so it turns with every picture), colour, 0 = one clear lamp .. 1 = from all around
  const street = { dir: null, rgb: [0, 0, 0], even: 0, goal: null, known: false, on: 0 }, turned = (v, back) => { const m = view.carWorld, R = [0, 4, 8].map((i) => unit(m.slice(i, i + 3))); return back ? R.map((x) => dot(x, v)) : [0, 1, 2].map((i) => v[0] * R[0][i] + v[1] * R[1][i] + v[2] * R[2][i]); };
  function heardStreet(q) {
    street.known = q !== undefined; const num = (a) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite), ok = q && num(q.from) && num(q.rgb) && Math.hypot(...q.from) > .5 && view?.carWorld?.some((x) => x);
    street.goal = ok ? { dir: turned(unit(q.from)), rgb: q.rgb.map((x) => clamp(x, 0, 6)), even: clamp(+q.even || 0) } : null;
  }
  function easeStreet(now, dt) {
    const s = street, g = now - paintLight.at < 1500 ? s.goal : null, k = 1 - Math.exp(-dt / .15); s.on = clamp(s.on + (g ? dt : -dt) / .3); if (!g) return;
    if (!s.dir || !s.on) { s.dir = g.dir; s.rgb = [...g.rgb]; s.even = g.even; return; } const d = add(s.dir, sub(g.dir, s.dir), k); if (Math.hypot(...d) > .05) s.dir = unit(d); else s.dir = g.dir; s.rgb = s.rgb.map((x, i) => x + (g.rgb[i] - x) * k); s.even += (g.even - s.even) * k;
  }
  const streetDir = () => { if (!street.dir || !view?.carWorld) return [-.4, .2, .9]; const d = turned(street.dir, true), z = Math.max(d[2], .0872), f = Math.sqrt(1 - Math.min(z, .9999) ** 2) / Math.max(Math.hypot(d[0], d[1]), 1e-4); return z >= .9999 ? [-.014, 0, .9999] : [d[0] * f, d[1] * f, z]; };
  function askLight(now) { if (!cfg.u2fx && set.light.setup !== 'real' || now - paintLight.asked < (now - paintLight.at < 4000 ? 100 : 3000)) return; paintLight.asked = now; for (const w of new Set([window.parent, window.top])) if (w !== window) try { w.postMessage({ __u2fx: 'light' }, '*'); } catch { /* nobody there */ } }
  window.addEventListener('message', (e) => {
    const m = e.data; if (!m || m.__u2fx !== 'light' || (e.source !== window.parent && e.source !== window.top)) return; const good = (a) => Array.isArray(a) && a.length === 3 && a.every((x) => Number.isFinite(x) && x >= -.01), l = m.light; paintLight.at = performance.now(); paintLight.version = String(m.version || '').slice(0, 12);
    paintLight.goal = l && Array.isArray(l.sides) && l.sides.length === 6 && l.sides.every(good) && good(l.lamps) ? [...l.sides, l.lamps].map((a) => a.map((x) => clamp(x, 0, 6))) : null; if (paintLight.goal) paintLight.seen = paintLight.at; heardStreet(l ? l.street : street.known ? null : undefined);
  });
  function easeLight(now, dt) { const p = paintLight, want = p.goal || (now - p.at < 1500 && now - p.seen < 4000) ? +(now - p.at < 1500) : 0, k = 1 - Math.exp(-dt / .15); p.on += (want - p.on) * (1 - Math.exp(-dt / .4)); if (p.on < .003 && !want) p.on = 0; if (p.goal) { if (!p.sides) { p.sides = p.goal.slice(0, 6).map((a) => [...a]); p.lamps = [...p.goal[6]]; } else for (let i = 0; i < 7; i++) { const a = i < 6 ? p.sides[i] : p.lamps; for (let c = 0; c < 3; c++) a[c] += (p.goal[i][c] - a[c]) * k; } } }
  let level = 1;
  // ---- The car's neon shines up at him: a long soft light low by the car, in the colour the game reports and flashing with the bass.
  // The game tells the colour but not how strongly the neon glows at a moment, so the flashing is worked out here from the same music
  const NEON = { k: 0, rgb: [0, 0, 0], own: false, hi: 0, lo: 1, flash: 1 }, neonOn = () => set.light.neon.on && (!!set.light.neon.color || !!car?.neon?.on);
  const neonSpot = () => { const n = set.light.neon; if (!n.auto) return [n.x, n.y, n.z]; const [x, y] = set.p; return x < -1.3 ? [-2.2, y, .1] : x > 1 ? [2.2, y, .1] : Math.abs(y) > .85 ? [x, Math.sign(y) * .8, .1] : [x + .35, y, .1]; };   // below the edge of the car he is at
  function neonMove(p) { const n = set.light.neon; n.auto = false; p.forEach((v, i) => { n['xyz'[i]] = clamp(v, [-3, -2, 0][i], [3, 2, 2][i]); }); }
  function easeNeon(now, dt) {
    const n = set.light.neon, N = NEON, c = n.color ? rgb(n.color) : Array.isArray(car?.neon?.color) ? car.neon.color.map((x) => clamp(+x || 0)) : [0, 0, 0], m = Math.max(...c);
    if (!n.color && car?.neon?.on) { const k = Math.exp(-dt / 3); N.hi = Math.max(m, N.hi * k); N.lo = Math.min(m, 1 - (1 - N.lo) * k); N.own = N.hi > .05 && N.lo < N.hi * .85; } else N.own = false;   // the colour itself goes up and down: then it flashes by itself
    const song = demo || now - heard < 1500, want = song && !N.own ? 1 - n.flash * (1 - bands[0].env) : 1; N.flash += (want - N.flash) * (1 - Math.exp(-dt / (want > N.flash ? .02 : .09)));
    N.k += (+neonOn() - N.k) * (1 - Math.exp(-dt / .15)); if (neonOn()) { const k = 1 - Math.exp(-dt / .03); N.rgb.forEach((x, i) => { N.rgb[i] = x + (c[i] - x) * k; }); }
  }
  function useNeon(gain) { // as bright as it is, whatever the light of the scene
    const day = view.daytime ? clamp((+view.sunElev || 0) * 3 + .15) : 0, k = NEON.k > .004 ? NEON.k * NEON.flash * set.light.neon.power * (1 - .75 * day) * 4.6 * (bright / 100) / Math.max(gain, .05) : 0;
    gl.uniform3fv(loc.uNeonC, NEON.rgb.map((x) => x * k)); gl.uniform4f(loc.uNeonP, ...neonSpot(), .45);
  }
  function useLight() {
    const p = paintLight, f = p.sides ? p.on * cfg.u2fx / 100 : 0, y = (a) => a[0] * .3 + a[1] * .59 + a[2] * .11; gl.uniform1f(loc.uLive, +(f > 0)); level = 1; if (!f) return 1;
    const S = p.sides.map((a) => a.map((x) => 1 + (x - 1) * f)), own = isReal() ? street.on : 0, A = p.lamps.map((x, i) => Math.max(0, x - street.rgb[i] * own) * f); level = clamp(S.reduce((q, a) => q + y(a) / 6, 0) + y(A) * .55, .1, 2.5); gl.uniform3fv(loc.uSide, S.flat().map((x) => x / level)); gl.uniform3fv(loc.uAbove, A.map((x) => x / level)); return level;
  }
  let bright = clamp(Number(W.getKV('bright') ?? W.settings?.bright) || 100, 20, 300); const setBright = (v) => { bright = clamp(v, 20, 300); W.setKV('bright', String(bright)); };   // for all cars
  const sceneGain = () => { const day = view.daytime ? clamp((+view.sunElev || 0) * 3 + .15) : 0; return (.74 + day * .42) * (1 - .3 * (+view.cover || 0) * day) * bright / 100; };

  // ---- Drawing ----
  const isLit = () => set.light.setup !== 'scene', isReal = () => set.light.setup === 'real', litNow = () => isLit() && (!isReal() || street.on > .003), lightDir = (l = set.light) => { if (isReal()) return streetDir(); const a = l.around * RAD, h = Math.min(l.height, 89.9) * RAD; return [-Math.cos(h) * Math.cos(a), Math.cos(h) * Math.sin(a), Math.sin(h)]; }, lightMid = () => add(set.p, qturn(euler(set.turn), [0, 0, .22 * set.big])), castOff = () => 'xyz'.split('').map((k) => set.light.cast[k]);
  function aimLight(d) { set.light.height = clamp(Math.asin(clamp(d[2], -1, 1)) / RAD, 5, 90); if (Math.hypot(d[0], d[1]) > .02) set.light.around = Math.atan2(d[1], -d[0]) / RAD; }
  // The picture the light sees: flat, 2.4 body sizes wide. xy = -1..1, z = 0..1 going away from the light, .5 = the middle of the body
  const DEEP = 4; function lightMatrix() { const L = lightDir(), c = lightMid(), r = 1.35 * set.big, X = unit(cross(Math.abs(L[2]) > .98 ? [1, 0, 0] : [0, 0, 1], L)), Y = cross(L, X); return [0, 1, 2].flatMap((i) => [X[i] / r, Y[i] / r, -L[i] / DEEP, 0]).concat([-dot(c, X) / r, -dot(c, Y) / r, dot(c, L) / DEEP + .5, 1]); }
  const MAP = 1024; let light3 = null, sunR = 1;
  function startLight() { // three pictures from the light: the body, what blocks it (masks, the lid), and the windows it comes in through
    const names = ['uM', 'uR', 'uSM', 'uBody', 'uBlock', 'uOpen', 'uKeyD', 'uReach', 'uOff', 'uDark', 'uSoft', 'uRoad'], tex = (fmt, linear) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, MAP, MAP); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], ...(linear ? [] : [[gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]])]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
    gl.activeTexture(gl.TEXTURE2); const L = light3 = { body: tex(gl.DEPTH_COMPONENT24), block: tex(gl.DEPTH_COMPONENT24), open: tex(gl.R8, true) }; const frame = (at, t) => { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, at, gl.TEXTURE_2D, t, 0); if (at === gl.DEPTH_ATTACHMENT) { gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); } return f; };
    L.fBody = frame(gl.DEPTH_ATTACHMENT, L.body); L.fBlock = frame(gl.DEPTH_ATTACHMENT, L.block); L.fOpen = frame(gl.COLOR_ATTACHMENT0, L.open); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    [L.dprog, L.dloc] = program(VS, '#version 300 es\nprecision highp float; in vec3 vP, vN; in vec2 vT; uniform sampler2D uTex; uniform vec4 uFlat, uCol; void main() { if (uFlat.a == 0. && texture(uTex, vT).a < uCol.a) discard; }', ['uM', 'uBack', 'uEye', 'uLo', 'uSize', 'uBones', 'uTex', 'uFlat', 'uCol']);
    [L.sprog, L.sloc] = program('#version 300 es\nlayout(location=0) in vec3 a; uniform mat4 uM, uR; out highp vec3 vP; void main() { vec4 p = uR * vec4(a, 1.); vP = p.xyz; gl_Position = uM * p; gl_Position.z = 2. * gl_Position.z - gl_Position.w; }', `#version 300 es
  precision highp float; in highp vec3 vP; out vec4 o; uniform vec3 uOff; uniform float uDark, uSoft; uniform bool uRoad;${LIGHTGL}
  bool box(vec3 a, vec3 b) { vec3 t0 = (a - vP) / uKeyD, t1 = (b - vP) / uKeyD, lo = min(t0, t1), hi = max(t0, t1); return max(max(lo.x, lo.y), max(lo.z, 0.)) < min(min(hi.x, hi.y), hi.z); }
  void main() {
    if (uRoad && (box(vec3(-2.1, -.8, .2), vec3(2.05, .8, .85)) || box(vec3(-1.2, -.55, .85), vec3(.4, .55, 1.25)))) discard;    // the car's own shadow is there already
    vec3 p = vP - uOff; float far = clamp(((uSM * vec4(p, 1.)).z - .5) * ${DEEP}. + .25, 0., 3.); o = vec4(0., 0., 0., (1. - seen(uBody, p, uSoft * (.02 + .14 * far))) * uDark * mix(1., .7, min(far * .6, 1.)));
  }`, names);
    // A rough car, only to hide the part of a shadow that lies behind it
    const T = [], hull = (a, b) => { const q = (x, y, z, w) => T.push(x, y, z, x, z, w), n = a.length; for (let i = 0; i < n; i++) q(a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]); q(...a); q(...b); }, rect = (x0, x1, y, z) => [[x0, y, z], [x1, y, z], [x1, -y, z], [x0, -y, z]]; hull(rect(-2.05, 2, .82, .2), rect(-2.05, 2, .82, .76)); hull(rect(-1.6, .8, .66, .76), rect(-1, .2, .5, 1.24));
    L.car = gl.createVertexArray(); gl.bindVertexArray(L.car); buffer(new Float32Array(T.flat())); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null); L.n = T.length;
    for (const [i, t] of [[2, L.body], [3, L.block], [4, L.open]]) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); } gl.activeTexture(gl.TEXTURE0); gl.useProgram(prog); for (const [k, i] of [['uBody', 2], ['uBlock', 3], ['uOpen', 4]]) gl.uniform1i(loc[k], i); gl.useProgram(L.sprog); for (const [k, i] of [['uBody', 2], ['uBlock', 3], ['uOpen', 4]]) gl.uniform1i(L.sloc[k], i);
  }
  function lightMaps(M, all, lidR) { // drawn anew every frame: he moves
    const L = light3, K = lightDir(), draw = (m, P = pprog, u = ploc) => { gl.uniformMatrix4fv(u.uM, false, m.q.ride ? mul(lidR, M) : M); gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, m.n); }; for (const i of [2, 3, 4]) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); } gl.activeTexture(gl.TEXTURE0);
    gl.viewport(0, 0, MAP, MAP); gl.disable(gl.STENCIL_TEST); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LESS); gl.colorMask(true, true, true, true); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2);
    gl.bindFramebuffer(gl.FRAMEBUFFER, L.fBody); gl.clear(gl.DEPTH_BUFFER_BIT); gl.useProgram(L.dprog); gl.uniformMatrix4fv(L.dloc.uM, false, M); gl.uniform3fv(L.dloc.uEye, K.map((x) => x * 100)); gl.uniform1i(L.dloc.uTex, 0); gl.uniform1i(L.dloc.uBones, 1); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, boneTex); gl.activeTexture(gl.TEXTURE0); body(0, 1, 1, L.dprog, L.dloc); gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.useProgram(pprog); gl.uniform1i(ploc.uFlat2, 0); gl.uniform4f(ploc.uInk, 1, 1, 1, 1); gl.bindFramebuffer(gl.FRAMEBUFFER, L.fBlock); gl.clear(gl.DEPTH_BUFFER_BIT); if (set.light.through) for (const m of all) if (m.q.kind === 'hide' && !m.q.flat && !m.q.wall) draw(m);
    gl.bindFramebuffer(gl.FRAMEBUFFER, L.fOpen); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.disable(gl.DEPTH_TEST); for (const m of all) if (m.q.kind === 'show' && !m.q.flat && dot(m.plane, K) > 0) draw(m);     // only windows on the side the light is on
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindVertexArray(null); for (const [i, t] of [[2, L.body], [3, L.block], [4, L.open]]) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); } gl.activeTexture(gl.TEXTURE0); gl.enable(gl.DEPTH_TEST); gl.enable(gl.STENCIL_TEST);
  }
  function useLamp(M) { // the numbers for his own light
    const l = set.light, p = LIGHTS[l.setup], on = litNow(), K = lightDir(), real = isReal(); gl.useProgram(prog); gl.uniform1f(loc.uLit, on ? (real ? 1 : .45) : 0); if (!on) return; gl.uniformMatrix4fv(loc.uSM, false, M); gl.uniform3fv(loc.uKeyD, K); gl.uniform1f(loc.uReach, 1.35 * set.big); const S = street, bright = Math.max(...S.rgb), own = l.color ? rgb(l.color).map((x) => x * bright) : S.rgb, k = S.on / level;   // the lamp's own light, on top of the rest of the scene
    gl.uniform3fv(loc.uKeyC, real ? own.map((x) => x * 1.1 * l.power * (1 - .6 * S.even) * k) : rgb(l.color || p.key).map((x) => x * p.kp * l.power)); gl.uniform3fv(loc.uFillC, real ? S.rgb.map((x) => x * .6 * S.even * l.fill * k) : rgb(p.fill).map((x) => x * p.fp * l.fill)); gl.uniform3f(loc.uSelf, l.self * (real ? 1 - .7 * S.even : 1), .003 + l.soft * .07, +l.through);
  }
  const shadeAt = (m, h = hinge(), t = lidTurn()) => { const f = (p, dir) => (m.q.ride ? turnXZ(p, h, t, dir) : p); return { c: f(m.c), n: f(m.plane.slice(0, 3), true) }; };
  function castShadows(M, all, lidR) { // laid over the game's picture: darker where he keeps the light away
    const c = set.light.cast, L = light3, K = lightDir(), list = all.filter((m) => m.q.kind === 'shade'); if (!c.on || !c.dark || !list.length) return;
    gl.colorMask(false, false, false, false); gl.depthMask(true); gl.depthFunc(gl.LESS); gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE); gl.stencilMask(6); gl.stencilFunc(gl.ALWAYS, 0, 0); gl.useProgram(pprog); gl.uniform1i(ploc.uFlat2, 0); gl.uniformMatrix4fv(ploc.uM, false, now3.m); gl.bindVertexArray(L.car); gl.drawArrays(gl.TRIANGLES, 0, L.n);
    const mask = (m) => { gl.uniformMatrix4fv(ploc.uM, false, m.q.ride ? mul(lidR, now3.m) : now3.m); gl.uniform1i(ploc.uFlat2, +m.q.flat); gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, m.n); }; for (const m of all) if (m.q.kind === 'hide' && !m.q.flat && !m.q.wall && !m.q.lid) mask(m);
    gl.depthMask(false); gl.depthFunc(gl.ALWAYS); let see = 0; for (const m of all) if (m.q.flat) { const bit = m.q.kind === 'hide' ? 2 : 4; if (bit === 4) see = 4; gl.stencilMask(bit); gl.stencilFunc(gl.ALWAYS, bit, 255); mask(m); }
    gl.stencilMask(0); gl.stencilFunc(gl.EQUAL, see, 2 | see); gl.colorMask(true, true, true, true); gl.depthFunc(gl.LEQUAL); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.useProgram(L.sprog); const u = L.sloc; gl.uniformMatrix4fv(u.uM, false, now3.m); gl.uniformMatrix4fv(u.uSM, false, M); gl.uniform3fv(u.uKeyD, K.map((x) => (Math.abs(x) < 1e-4 ? 1e-4 : x))); gl.uniform1f(u.uReach, 1.35 * set.big); gl.uniform3fv(u.uOff, castOff()); gl.uniform1f(u.uDark, c.dark * (isReal() ? street.on * (1 - .7 * street.even) * clamp(Math.max(...street.rgb) / .4) : 1)); gl.uniform1f(u.uSoft, c.soft);
    for (const m of list) { const { c: at, n } = shadeAt(m), a = dot(n, K), b = dot(n, sub(now3.o, at)); if (Math.abs(a) < .02 || a * b < 0) continue; gl.uniform1i(u.uRoad, +m.q.pts.every((s) => s.p[2] < .12)); gl.uniformMatrix4fv(u.uR, false, m.q.ride ? lidR : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, m.n); }
    gl.disable(gl.BLEND); gl.stencilMask(255); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT); gl.useProgram(prog);
  }
  function clear() { if (blank || !gl) return; gl.clearColor(0, 0, 0, 0); gl.clearStencil(0); gl.stencilMask(255); gl.depthMask(true); gl.colorMask(true, true, true, true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT); blank = true; }
  function body(pass, gain, alpha, P = prog, U = loc) {
    gl.useProgram(P); gl.uniform1i(U.uPass, pass); gl.uniform1f(U.uGain, gain); gl.uniform1f(U.uAlpha, alpha); gl.uniform3fv(U.uLo, DOOK.lo); gl.uniform3fv(U.uSize, DOOK.size); gl.uniform4f(U.uFlat, 0, 0, 0, 0); gl.bindVertexArray(mesh.vao);
    let at = 0; const wide = WIDE ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, step = WIDE ? 4 : 2, over = Math.max(0, ...PARTS.map((g) => (g.near && (!g.on || set.wear[g.on]) ? g.near : 0))); for (const g of PARTS) { if (g.on && !set.wear[g.on] || g.off && g.off.some((k) => set.wear[k])) { at += g.n; continue; } gl.bindTexture(gl.TEXTURE_2D, mesh.tex[g.tex]); gl.uniform4f(U.uCol, ...g.col, g.cut); gl.uniform1f(U.uShine, g.shine || 0); gl.uniform1f(U.uBack, g.near ? 0 : over * set.big); gl.drawElements(gl.TRIANGLES, g.n, wide, at * step); at += g.n; } gl.uniform1f(U.uBack, 0); gl.uniform4f(U.uCol, 1, 1, 1, 0);
    if (set.wheel.on && (set.clip === 'panes' || held())) { gl.uniform3f(U.uLo, 0, 0, 0); gl.uniform3f(U.uSize, 1, 1, 1); gl.uniform4f(U.uFlat, .09, .09, .1, 1); gl.uniform1f(U.uShine, .25); gl.bindVertexArray(wheelMesh.vao); gl.vertexAttribI4ui(3, BONES.length, 0, 0, 0); gl.vertexAttrib4f(4, 1, 0, 0, 0); gl.vertexAttrib3f(5, 0, 0, 0); gl.drawElements(gl.TRIANGLES, wheelMesh.n, gl.UNSIGNED_SHORT, 0); }
  }
  function draw() {
    const [w, h] = size(), k = Math.min(window.devicePixelRatio || 1, 2560 / w), cw = Math.round(w * k), ch = Math.round(h * k); if (shownW !== cw || shownH !== ch) { canvas.width = shownW = cw; canvas.height = shownH = ch; } blank = false; clear(); blank = false;
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, boneTex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, boneData.length / 4, 1, gl.RGBA, gl.FLOAT, boneData); gl.activeTexture(gl.TEXTURE0); const lidR = lidMatrix(), all = paneMeshes.filter((m) => active(m.q)), LM = litNow() && lightMatrix(); if (LM) lightMaps(LM, all, lidR);
    const r = viewRect; gl.viewport(r[0] * cw, (1 - r[1] - r[3]) * ch, r[2] * cw, r[3] * ch); gl.enable(gl.DEPTH_TEST); gl.enable(gl.STENCIL_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); if (LM) castShadows(LM, all, lidR);
    useLamp(LM);
    gl.useProgram(prog); gl.uniformMatrix4fv(loc.uM, false, now3.m); gl.uniform3fv(loc.uCam, now3.o); gl.uniform3fv(loc.uEye, now3.o); gl.uniform1i(loc.uTex, 0); gl.uniform1i(loc.uBones, 1); const gain = sceneGain() * useLight(); useNeon(gain); const ghost = editing && !preview;
    const wins = all.filter((m) => m.q.kind === 'show' && !m.q.flat), hides = all.filter((m) => m.q.kind === 'hide'), only = all.filter((m) => m.q.kind === 'show' && m.q.flat), through = set.clip === 'panes';
    const near = through ? wins.filter((m) => dot(m.plane, now3.o) > m.plane[3] + .01).slice(0, 24) : []; gl.uniform1i(loc.uPanes, near.length); if (near.length) { gl.uniform4fv(loc.uPl, near.flatMap((m) => m.plane)); gl.uniform4fv(loc.uPc, near.flatMap((m) => [...m.c, m.reach])); }
    // 1. How far away he is
    gl.colorMask(false, false, false, false); gl.depthMask(true); gl.depthFunc(gl.LESS); gl.stencilFunc(gl.ALWAYS, 0, 0); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP); body(0, 1, 1);
    // 2. Marks: 1 = a window is in front of him, 2 = a mask is, 4 = inside a "show only here" shape
    gl.depthMask(false); gl.useProgram(pprog); gl.uniformMatrix4fv(ploc.uM, false, now3.m); gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE); const mark = (list, bit) => { gl.stencilMask(bit); gl.stencilFunc(gl.ALWAYS, bit, 255); for (const m of list) { gl.depthFunc(m.q.flat ? gl.ALWAYS : gl.LESS); gl.uniformMatrix4fv(ploc.uM, false, m.q.ride ? lidM : now3.m); gl.uniform1i(ploc.uFlat2, +m.q.flat); gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, m.n); } };
    const lidM = mul(lidR, now3.m); if (through) mark(wins, 1); mark(hides, 2); mark(only, 4);
    // 3. Him, where he may be seen
    gl.stencilMask(0); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP); gl.colorMask(true, true, true, true); gl.depthFunc(gl.LEQUAL); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); const see = only.length ? 4 : 0;
    if (ghost) { gl.stencilFunc(gl.ALWAYS, 0, 0); body(0, gain, curTab() ? .22 : .42); }
    gl.disable(gl.BLEND); if (through) {
      const G = set.glass, a = clamp(G.see / 100, .05, 1); gl.useProgram(prog); gl.uniform4f(loc.uGlass, G.dark / 100, G.tint / 100, G.haze / 100, G.shade / 100); gl.uniform3fv(loc.uTint, rgb(G.color)); gl.uniform1f(loc.uTop, Math.max(.3, ...wins.filter((m) => !m.q.trunk).flatMap((m) => m.q.pts.map((s) => s.p[2]))));
      if (a < 1) gl.enable(gl.BLEND); gl.stencilMask(8); gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE); gl.stencilFunc(gl.EQUAL, 9 | see, 3 | see); body(1, gain, a);
      const more = wins.filter((m) => m.q.dark); if (more.length) { // single windows darker than the rest: laid over him only
        gl.stencilMask(0); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP); gl.stencilFunc(gl.EQUAL, 8, 8); gl.depthFunc(gl.LESS); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ZERO, gl.SRC_COLOR, gl.ZERO, gl.ONE); gl.useProgram(pprog); gl.uniform1i(ploc.uFlat2, 0); gl.uniformMatrix4fv(ploc.uM, false, now3.m); for (const m of more) { const k = 1 - m.q.dark / 100; gl.uniform4f(ploc.uInk, k, k, k, 1); gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, m.n); } gl.depthFunc(gl.LEQUAL); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      }
      gl.stencilMask(0); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP); gl.disable(gl.BLEND); gl.stencilFunc(gl.EQUAL, see, 2 | see); body(2, gain, 1); } else { gl.stencilFunc(gl.EQUAL, see, 2 | see); body(0, gain, 1); }
    if (editing && !preview && curTab()) { // the masks themselves in a thin colour, so it shows what they cover
      gl.stencilFunc(gl.ALWAYS, 0, 0); gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.useProgram(pprog); for (const m of hides) if (!m.q.wall) { const k = m.q === cur() ? .3 : .12, c = m.q.lid ? [.44, .83, 1] : [1, .42, .35]; gl.uniformMatrix4fv(ploc.uM, false, m.q.ride ? lidM : now3.m); gl.uniform1i(ploc.uFlat2, +m.q.flat); gl.uniform4f(ploc.uInk, ...c.map((x) => x * k), k); gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, m.n); } gl.disable(gl.BLEND);
    }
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
  function putOn(s, ray) { let a = 0, b = 0; for (const q of others(s, ray)) { const f = dot(q.d, ray.d), w = sub(q.o, ray.o); a += dot(ray.d, w) - f * dot(q.d, w); b += 1 - f * f; } let t = b > .01 ? a / b : dot(sub(s.p, ray.o), ray.d); if (!(t > .3)) t = Math.max(.3, dot(sub(s.p, ray.o), ray.d)); if (s.mid && Math.abs(ray.d[1]) > .12 && -ray.o[1] / ray.d[1] > .3) t = -ray.o[1] / ray.d[1]; s.p = box3(add(ray.o, ray.d, t)); if (s.mid) s.p[1] = 0; }   // in the middle of the car one line of sight is enough
  function settle(s) { // the point that fits all lines of sight best
    if (s.rays.length < (s.mid ? 1 : 2)) return; const M = [0, 0, 0, 0, 0, 0], b = [0, 0, 0]; for (const { o, d } of s.rays) { const w = 1 / Math.max(.25, dot(sub(s.p, o), sub(s.p, o))), m = [1 - d[0] * d[0], -d[0] * d[1], -d[0] * d[2], 1 - d[1] * d[1], -d[1] * d[2], 1 - d[2] * d[2]]; m.forEach((x, i) => { M[i] += w * x; }); b[0] += w * (m[0] * o[0] + m[1] * o[1] + m[2] * o[2]); b[1] += w * (m[1] * o[0] + m[3] * o[1] + m[4] * o[2]); b[2] += w * (m[2] * o[0] + m[4] * o[1] + m[5] * o[2]); }
    for (let i = 0; i < 3; i++) { M[[0, 3, 5][i]] += 1e-5; b[i] += 1e-5 * s.p[i]; } if (s.mid) M[3] += 1e3; const [a, c, e, f, g, h] = M, A = f * h - g * g, B = e * g - c * h, C = c * g - e * f, det = a * A + c * B + e * C; if (Math.abs(det) < 1e-12) return;
    s.p = box3([(A * b[0] + B * b[1] + C * b[2]) / det, (B * b[0] + (a * h - e * e) * b[1] + (c * e - a * g) * b[2]) / det, (C * b[0] + (c * e - a * g) * b[1] + (a * f - c * c) * b[2]) / det]); if (s.mid) s.p[1] = 0;
  }
  function unsure(s) { let best = 0, far = 0; for (const a of s.rays) { far = Math.max(far, len(sub(s.p, a.o))); if (s.mid) best = Math.max(best, Math.abs(a.d[1])); for (const b of s.rays) best = Math.max(best, len(cross(a.d, b.d))); } return best < .08 ? Infinity : far * .005 / best; }
  const weak = (s) => !s.auto && unsure(s) > .035;
  // Points seen on the open lid, and the lines of sight to the same points on the shut lid: which hinge and angle bring them together?
  function fitLid(P, R, start) {
    const res = (u) => P.flatMap((p, i) => { if (!R[i]) return []; const q = sub(turnXZ(p, [u[0], u[1]], -u[2]), R[i].o), t = dot(q, R[i].d), e = add(q, R[i].d, -t), w = 3 / Math.max(1, t); return e.map((x) => x * w); }), sum = (r) => r.reduce((s, x) => s + x * x, 0); let best = null;
    for (const a0 of [35, 60, 85]) {
      let u = [...start, a0 * Math.PI / 180], r = res(u), c = sum(r), damp = 1e-3;
      for (let n = 0; n < 60 && damp < 1e6; n++) {
        const J = [0, 1, 2].map((k) => { const v = [...u]; v[k] += 1e-5; return res(v).map((x, i) => (x - r[i]) / 1e-5); }), A = J.map((x) => J.map((y) => x.reduce((s, q, i) => s + q * y[i], 0))), g = J.map((x) => x.reduce((s, q, i) => s + q * r[i], 0)); for (let k = 0; k < 3; k++) A[k][k] += damp * (A[k][k] + 1e-6);
        const d = dot(A[0], cross(A[1], A[2])); if (Math.abs(d) < 1e-18) break; const s = [cross(A[1], A[2]), cross(A[2], A[0]), cross(A[0], A[1])], v = u.map((x, k) => x - (s[0][k] * g[0] + s[1][k] * g[1] + s[2][k] * g[2]) / d), r2 = res(v), c2 = sum(r2);
        if (c2 < c) { const done = c - c2 < 1e-12; u = v; r = r2; c = c2; damp /= 5; if (done) break; } else damp *= 4;
      }
      if (u[2] > .1 && u[2] < 2.2 && (!best || c < best.c)) best = { hx: u[0], hz: u[1], a: u[2], c, off: Math.sqrt(c / Math.max(1, R.filter(Boolean).length)) };
    }
    return best;
  }

  // ---- Tracing: click round the edge in one view, turn the camera, click the same points again. Where the two lines of sight meet is the point ----
  const TRTURN = 10; let tr = null, trArea = null, traceSays = '';
  function meet(a, b) {
    const w = sub(a.o, b.o), k = dot(a.d, b.d), den = 1 - k * k; if (den < 1e-5) return null; const s = (k * dot(b.d, w) - dot(a.d, w)) / den, t = (dot(b.d, w) - k * dot(a.d, w)) / den, p = add(a.o, a.d, s), q = add(b.o, b.d, t);
    return { p: p.map((x, i) => (x + q[i]) / 2), miss: len(sub(p, q)), turn: Math.asin(Math.sqrt(den)) * 180 / Math.PI, ahead: s > 0 && t > 0 };
  }
  const trLeast = () => (tr.what !== 'pane' ? 5 : tr.q.bar ? 2 : tr.q.sym === 'across' ? 3 : 3), trMost = () => 13, trRide = () => tr.what === 'pane' && tr.q.ride, trKeep = (r) => (trRide() ? shutRay(r) : r), trSee = (p) => (trRide() ? turnXZ(p, hinge(), lidTurn()) : p);
  function trCentre() { const a = rim(tr.q), m = (k, f) => f(...a.map((p) => p[k])), one = tr.q.sym !== 'across', s = tr.q.sym === 'pair' && m(1, Math.min) * now3.o[1] < 0 ? -1 : 1, c = [(m(0, Math.min) + m(0, Math.max)) / 2, one ? (m(1, Math.min) + m(1, Math.max)) / 2 * s : 0, (m(2, Math.min) + m(2, Math.max)) / 2]; return tr.what === 'lid' ? turnXZ(c, hinge(), set.lid.lid * RAD) : trSee(c); }
  function trTurned() { const o = tr.from1; if (!o || !now3) return 0; const c = trCentre(); return Math.acos(clamp(dot(unit(sub(o, c)), unit(sub(now3.o, c))), -1, 1)) / RAD; }
  const trReady = () => (tr.what === 'shut' ? swingT === 0 : tr.pass ? trTurned() >= TRTURN : true), trAt = () => (tr.what === 'shut' ? tr.shut.length : tr.hits.length);
  function startTrace(what) { preview = false; grip = null; const q = what === 'lid' ? set.lidp : cur(); if (!q || q.flat) return; if (what === 'lid' || q.trunk) setPop(true); tr = { what, q, pass: 0, aim: false, a: [], hits: [], shut: [], note: '', key: '' }; paint(); buildGrabs(); }
  function stopTrace() { if (!tr) return; tr = null; trArea = null; $('area').hidden = true; $('area').removeAttribute('data-widget-interactive'); $('lMarks').textContent = ''; for (const id of ['lTrace', 'lSight']) $(id).setAttribute('d', ''); if (forced === false) setPop(true); }
  function trMark(ray) {
    tr.note = ''; if (tr.what === 'shut') { tr.shut.push(ray); if (tr.shut.length === tr.hits.length) endLid(); return; } const from = ray.o; ray = trKeep(ray);
    if (!tr.pass) { if (!tr.a.length) tr.from1 = from; if (tr.a.length < trMost()) tr.a.push(ray); if (tr.a.length === trMost()) trNext(); return; }
    const i = tr.hits.length, q = meet(tr.a[i], ray), p = q?.p;
    if (!q || !q.ahead || q.miss > .05 || p[0] < -4 || p[0] > 3 || Math.abs(p[1]) > 1.4 || p[2] < 0 || p[2] > 3.2) { tr.note = `That doesn't fit point ${i + 1}. It has to lie on the green line.`; return; }
    if (q.turn < 3) { tr.note = 'Turn the camera a little more first.'; return; } tr.hits.push({ p, rays: [tr.a[i], ray] }); if (tr.hits.length === tr.a.length) endPass();
  }
  const trNext = () => { tr.pass = 1; tr.aim = false; tr.note = ''; };
  function trUndo() { tr.note = ''; if (tr.what === 'shut') tr.shut.pop(); else if (tr.pass) { if (!tr.hits.pop()) { tr.pass = 0; tr.a.pop(); } } else tr.a.pop(); }
  // One side was traced, whichever it was: kept as the left one, from the bumper to the glass, with the ends in the middle of the car
  function tidy(hits, turn) {
    const s = hits.reduce((n, q) => n + q.p[1], 0) < 0 ? -1 : 1, m = (v) => [v[0], v[1] * s, v[2]]; let q = hits.map((x) => ({ p: m(x.p), rays: x.rays.map((r) => ({ o: m(r.o), d: m(r.d) })) })); if (turn(q)) q.reverse();
    q = q.map((x, i) => { const end = !i || i === q.length - 1, a = i && !end && unit(sub(x.p, q[i - 1].p)), b = a && unit(sub(q[i + 1].p, x.p)); if (end && Math.abs(x.p[1]) < .15) return { ...x, p: [x.p[0], 0, x.p[2]], mid: true }; return { ...x, p: [x.p[0], Math.max(0, x.p[1]), x.p[2]], ...(a && dot(a, b) < .5 ? { sharp: true } : {}) }; }); return withMids(q);
  }
  function endPass() {
    if (tr.what === 'lid') {
      const y = Math.max(...tr.hits.map((x) => Math.abs(x.p[1]))), l = Math.max(...tr.hits.flatMap((a) => tr.hits.map((b) => Math.hypot(a.p[0] - b.p[0], a.p[2] - b.p[2])))); if (y < .2 || l < .12) { Object.assign(tr, { pass: 0, aim: false, a: [], hits: [], note: 'That came out too narrow or crooked. Please trace it again.' }); return; }
      tr.what = 'shut'; tr.aim = false; setPop(false); return;
    }
    const q = tr.q, n = tr.hits.length;
    if (q.sym === 'across') q.pts = tidy(tr.hits, (a) => (q.trunk ? a[0].p[0] > a.at(-1).p[0] : false)); else q.pts = tr.hits.map((x, i, z) => { const a = unit(sub(x.p, z[(i + n - 1) % n].p)), b = unit(sub(z[(i + 1) % n].p, x.p)); return { p: box3(x.p), rays: x.rays, ...(dot(a, b) < .5 ? { sharp: true } : {}) }; });
    q.bend = q.pts.length > 4; dot1 = 0; stopTrace(); traceSays = `Traced with ${n} points. Turn the camera to check it, and drag any point that is off.`; meshes(); changed();
  }
  function trFit() { return tr.shut.filter(Boolean).length < 3 ? null : fitLid(tr.hits.map((q) => q.p), tr.shut, tr.from ??= hinge()); }
  function endLid() {
    const f = trFit(); if (!f || f.off > .06) { tr.shut = []; tr.aim = false; tr.note = f ? `The shut lid doesn't match the open one (${Math.round(f.off * 100)} cm off). Mark its points again.` : 'At least 3 points are needed on the shut lid.'; return; }
    const h = [f.hx, f.hz], q = tidy(tr.hits.map((x, i) => ({ p: turnXZ(x.p, h, -f.a), rays: [...x.rays.map((r) => shutRay(r, h, f.a)), ...(tr.shut[i] ? [tr.shut[i]] : [])] })), (a) => a[0].p[0] > a.at(-1).p[0]);
    Object.assign(set.lid, { on: true, lid: f.a / RAD, hx: f.hx, hz: f.hz }); set.lidp = lidPane(q); dot1 = 0; stopTrace(); traceSays = `The lid opens ${Math.round(set.lid.lid)}\u00b0, and open and shut agree to ${Math.max(1, Math.round(f.off * 100))} cm. Open and close the trunk to check it.`; meshes(); changed();
  }
  function paintTrace() {
    const n = tr.what === 'shut' || tr.pass ? tr.hits.length : tr.a.length, i = trAt(), m = tr.what === 'shut' ? tr.hits.length : tr.a.length, turned = Math.round(trTurned()), ready = trReady(), across = tr.q.sym === 'across', lid = tr.what !== 'pane', least = trLeast(), thing = lid ? 'the lid' : esc(tr.q.name); let t;
    if (tr.what === 'shut') t = tr.aim ? `<b>Point ${i + 1} of ${m}.</b> Click the same corner on the <b>shut</b> lid. Blue is my guess. Skip it if you can't see it.` : `<b>Last view: lid shut.</b> Go where you can see the edge of the shut lid from the same side, then press Mark.`;
    else if (!tr.pass) t = tr.aim ? `${lid ? 'Click along the edge of the lid, corner by corner. Start in the <b>middle of the lower edge</b>, go round <b>one side</b>, and end in the <b>middle of the edge by the glass</b>.' : tr.q.bar ? 'Click along the middle of the bar, from one end to the other.' : across ? 'Click along <b>one half</b> of the edge, corner by corner. Start in the <b>middle of the lower edge</b> and end in the <b>middle of the upper edge</b>.' : 'Click round the edge, corner by corner, until you are back near the first.'} Marked: <b>${n}</b> of ${least} to ${trMost()}. Clicks count inside the dashed box. Drag the box to move it.` : `<b>View 1.</b> Get ${across ? `one half of ${thing} in the picture, and press Mark. The other half is mirrored.` : `all of ${thing} in the picture, and press Mark.`}`;
    else t = tr.aim ? `<b>Point ${i + 1} of ${m}.</b> Click the same spot again. It is where the green line crosses the edge.` : `<b>View 2.</b> Move the camera round to the side or up. Turned: <b>${turned}\u00b0</b>${ready ? ', enough. Press Mark.' : ` of ${TRTURN}\u00b0`}`;
    return `${tr.note ? `<p style="color:#ff9a8c">${tr.note}</p>` : ''}<p style="margin:6px 0">${t}</p><div><button type="button" data-do="trAim" class="on" ${tr.aim || ready ? '' : 'disabled'}>${tr.aim ? 'Move camera' : 'Mark'}</button>${tr.what !== 'shut' && !tr.pass && tr.a.length >= least ? but('trNext', 'Next view') : ''}${tr.what === 'shut' && tr.aim ? but('trSkip', 'Skip') : ''}${tr.what === 'shut' && tr.shut.filter(Boolean).length >= 3 ? but('trEnd', 'That is enough') : ''}${(tr.what === 'shut' ? tr.shut : tr.a).length ? but('trUndo', 'Undo') : ''}${but('trStop', 'Cancel')}</div>`;
  }
  function trDraw(link) { // the marks, the line to look on, and where clicks are taken
    const key = [tr.what, tr.pass, tr.aim, trAt(), tr.a.length, trReady(), tr.note, tr.pass && !tr.aim ? Math.round(trTurned()) : 0].join(); if (key !== tr.key) { tr.key = key; paint(); }
    const c = trCentre(), K = trRide() ? turnXZ(c, hinge(), -lidTurn()) : c, onRay = (r) => add(r.o, r.d, dot(sub(K, r.o), r.d)), P = tr.what === 'shut' ? tr.shut.map((r) => r && onRay(r)) : (tr.pass ? tr.hits.map((q) => q.p) : tr.a.map(onRay)).map(trSee);
    let marks = ''; const put = (p, t, col) => { const s = p && toScreen(p); if (s) marks += `<circle cx="${s[0].toFixed(1)}" cy="${s[1].toFixed(1)}" r="4.5" style="stroke:${col};stroke-width:2"/><text x="${(s[0] + 8).toFixed(1)}" y="${(s[1] - 7).toFixed(1)}" style="fill:${col}">${t}</text>`; };
    P.forEach((p, i) => put(p, i + 1, tr.pass || tr.what === 'shut' ? '#ffd24a' : '#6cff8a')); $('lTrace').setAttribute('d', P.length > 1 && P.every(Boolean) ? link(P, '') : ''); let sight = '';
    if (tr.aim && tr.pass && tr.what !== 'shut') { const r = tr.a[tr.hits.length]; let up = false; if (r) for (let i = 0; i < 48; i++) { const s = toScreen(trSee(add(r.o, r.d, .2 * 1.09 ** i))); if (s) sight += (up ? 'L' : 'M') + s[0].toFixed(1) + ' ' + s[1].toFixed(1); up = !!s; } }
    if (tr.what === 'shut' && tr.aim) { if (tr.fitN !== tr.shut.length) { tr.fitN = tr.shut.length; tr.fit = trFit(); } const f = tr.fit, i = tr.shut.length; if (tr.hits[i]) put(turnXZ(tr.hits[i].p, f ? [f.hx, f.hz] : tr.from ??= hinge(), -(f ? f.a : set.lid.lid * RAD)), i + 1, '#6fd3ff'); }
    $('lSight').setAttribute('d', sight); if ($('lMarks').innerHTML !== marks) $('lMarks').innerHTML = marks;
    const el = $('area'); if (el.hidden === tr.aim) { el.hidden = !tr.aim; el.toggleAttribute('data-widget-interactive', tr.aim); trArea = null; if (!tr.aim) W.refreshInteractive(); } if (!tr.aim) return;
    const [w, h] = size(), s = tr.what === 'lid' ? [w / 2, h / 2] : toScreen(c) || [w / 2, h / 2], most = w * h * .33 - panel.offsetWidth * panel.offsetHeight, aw = Math.min(w * .62, Math.sqrt(most * 1.7)), ah = Math.min(h, most / aw), x = clamp(tr.box ? tr.box[0] : s[0] - aw / 2, 0, w - aw), y = clamp(tr.box ? tr.box[1] : s[1] - ah / 2, 0, h - ah);
    if (tr.box && trArea && (trArea[0] !== x || trArea[1] !== y)) { trArea = [x, y, aw, ah]; Object.assign(el.style, { left: x + 'px', top: y + 'px' }); if (!trHold) W.refreshInteractive(); tr.moved = true; }
    if (tr.moved && !trHold) { tr.moved = false; W.refreshInteractive(); }
    if (!trArea || Math.abs(trArea[0] - x) > 24 || Math.abs(trArea[1] - y) > 24 || Math.abs(trArea[2] - aw) > 4 || Math.abs(trArea[3] - ah) > 4) { trArea = [x, y, aw, ah]; Object.assign(el.style, { left: x + 'px', top: y + 'px', width: aw + 'px', height: ah + 'px' }); W.refreshInteractive(); }
  }
  let trHold = null;                                                         // a click marks a point, dragging moves the box
  $('area').addEventListener('pointerdown', (e) => { if (e.button || !tr?.aim || !now3) return; e.preventDefault(); trHold = { x: e.clientX, y: e.clientY, at: [...(trArea || [0, 0])], far: false }; try { $('area').setPointerCapture(e.pointerId); } catch { /* already up */ } });
  $('area').addEventListener('pointermove', (e) => { if (!trHold || !tr) return; const dx = e.clientX - trHold.x, dy = e.clientY - trHold.y; if (Math.hypot(dx, dy) > 7) trHold.far = true; if (trHold.far) tr.box = [trHold.at[0] + dx, trHold.at[1] + dy]; });
  $('area').addEventListener('pointerup', (e) => { const q = trHold; trHold = null; if (!q || q.far || !tr?.aim || !now3 || !trReady()) return; trMark(rayAt(q.x, q.y)); if (!tr) { paint(); buildGrabs(); } });
  $('area').addEventListener('pointercancel', () => { trHold = null; });



  // ---- Dots to drag. On him: each moves in the plane that faces the camera, so turn the camera for the other direction ----
  let editing = false, preview = false, track = false, tab = 'poses', pick = 0, dot1 = 0, joint = 'Head', limbNow = 'hL', grabs = [], grabAt = 0, grip = null, forced = null, note = '', surf = 'glass', addKind = 'hide', text = '';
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
  const cur = () => (tab === 'lid' ? set.lidp : tab === 'light' && !isLit() ? null : curTab() ? set.panes[pick] : null), curTab = () => ['windows', 'masks', 'lid', 'light'].includes(tab), isMask = (q) => q.kind === 'hide' || q.flat, pageOf = (q) => (q.kind === 'shade' ? 'light' : isMask(q) ? 'masks' : 'windows');
  const PTMIN = (q) => (q.lid ? 4 : q.bar || q.sym === 'across' ? 2 : 3), closed = (q) => !q.bar && (q.flat || q.sym !== 'across');
  function tidyPick() { // the chosen shape has to be one that this page shows
    if (['windows', 'masks', 'light'].includes(tab)) { const ok = (q) => q && pageOf(q) === tab; if (!ok(set.panes[pick])) { pick = set.panes.findIndex(ok); dot1 = 0; } } dot1 = clamp(dot1, 0, Math.max(0, (cur()?.pts.length || 1) - 1));
  }
  function half(q, i) { // halfway from one point to the next, on the curve if there is one
    const n = q.pts.length, r = rim(q), N = closed(q) ? n : n - 1; if (r.length > n) { const S = Math.round((r.length - +!closed(q)) / N); return r[i * S + S / 2 - +closed(q)]; } const a = q.pts[i].p, b = q.pts[(i + 1) % n].p; return a.map((v, j) => (v + b[j]) / 2);
  }
  function addPoint(q, i) { const s = pt(half(q, i)); q.pts.splice(i + 1, 0, s); for (const k of [i, (i + 2) % q.pts.length]) delete q.pts[k].auto; dot1 = i + 1; meshes(); return s; }
  let heldAt = -1e9;
  function buildGrabs() {
    grip = null; $('grabs').textContent = ''; grabs = []; if (!editing || preview || tr) { W.refreshInteractive(); return; }
    const make = (cls, g) => { const el = document.createElement('div'); el.className = 'grab ' + cls; el.dataset.widgetInteractive = ''; el.hidden = true; el.title = g.name || ''; Object.assign(g, { el, x: -99, y: -99 }); grabs.push(g); $('grabs').append(el);
      el.addEventListener('pointerdown', (e) => { heldAt = performance.now(); if (e.button || !now3) return; const c = g.screen(); if (!c) return; grip = { g, dx: c[0] - e.clientX, dy: c[1] - e.clientY, start: g.at?.(), moved: false, side: g.q ? sideOf(g.q) : 1 }; g.down?.(); el.classList.add('drag'); try { el.setPointerCapture(e.pointerId); } catch { /* already up */ } });
      el.addEventListener('pointermove', (e) => { if (grip?.g !== g || !now3) return; if (!grip.moved && Math.hypot(e.clientX + grip.dx - g.x, e.clientY + grip.dy - g.y) < 2) return; grip.moved = true; g.move(e.clientX + grip.dx, e.clientY + grip.dy); });
      const drop = () => { if (grip?.g !== g) return; const m = grip.moved; grip = null; el.classList.remove('drag'); g.up?.(m); changed(); paint(); buildGrabs(); }; for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(n, () => { heldAt = performance.now(); drop(); });
      el.addEventListener('click', () => { if (performance.now() - heldAt < 600 || !now3 || grip) return; grip = { g, dx: 0, dy: 0, start: g.at?.(), moved: false, side: g.q ? sideOf(g.q) : 1 }; g.down?.(); drop(); }); return el; };   // a tap passed on by the game
    if (['place', 'poses', 'anim', 'limbs'].includes(tab) && !playing) for (const h of HANDLES()) make(h.soft ? 'soft' : '', { name: h.name, at: h.at, screen: () => toScreen(h.at()), down: () => { h.pick?.(); paint(); }, move: (x, y) => { const p = hit(rayAt(x, y), grip.start, now3.ray(0, 0).d); if (p) h.to(p); } });
    if (tab === 'light' && set.light.neon.on) make('neon', { name: 'Neon light', screen: () => toScreen(neonSpot()), down: () => { grip.from = neonSpot(); }, move: (x, y) => { const q = hit(rayAt(x, y), grip.from, now3.ray(0, 0).d); if (q) neonMove(q); }, up: () => {} });
    if (tab === 'light' && isLit()) {
      const seenAt = (r) => { const s = toScreen(add(lightMid(), lightDir(), r)); return s && s[0] > 20 && s[1] > 20 && s[0] < size()[0] - 20 && s[1] < size()[1] - 20; }, R = () => { sunR = grip?.R ?? ([.95, .75, .55, .4, .28].find((k) => seenAt(k * set.big)) ?? .95) * set.big; return sunR; };   // close by, the light comes nearer so that it stays in the picture
      if (!isReal()) make('sun', { name: 'The light', screen: () => toScreen(add(lightMid(), lightDir(), R())), down: () => { grip.R = sunR; grip.near = dot(lightDir(), sub(now3.o, lightMid())) >= 0; }, move: (x, y) => { // on a ball around him, on the side of it where the light was
        const r = rayAt(x, y), c = lightMid(), w = sub(c, r.o), t = dot(w, r.d), m = add(r.o, r.d, t), v = sub(m, c), h2 = R() ** 2 - dot(v, v); aimLight(unit(h2 > 0 ? add(v, r.d, Math.sqrt(h2) * (grip.near ? -1 : 1)) : v)); }, up: () => {} });
      const spot = () => { if (!litNow()) return null; const L = lightDir(), o = add(lightMid(), castOff()); let best = null; for (const m of paneMeshes) if (m.q.kind === 'shade' && active(m.q)) { const { c, n } = shadeAt(m), k = dot(n, L); if (Math.abs(k) < .03) continue; const at = add(o, L, -dot(sub(o, c), n) / k), far = len(sub(at, c)) / m.reach; if (!best || far < best.far) best = { at, n, far }; } return best && len(sub(best.at, o)) < 7 ? best : null; };
      if (set.light.cast.on && set.panes.some((x) => x.kind === 'shade')) make('mid', { name: 'Move the shadow', screen: () => { const s = spot(); return s && toScreen(s.at); }, down: () => { grip.s = spot(); grip.off = castOff(); }, move: (x, y) => { const s = grip.s, h = s && hit(rayAt(x, y), s.at, s.n); if (h) add(grip.off, sub(h, s.at)).forEach((v, i) => { set.light.cast['xyz'[i]] = clamp(v, -3, 3); }); } });
    }
    const q = cur();
    if (q) {
      const n = q.pts.length, where = (p) => (q.flat ? fromFlat(p) : toScreen(seen(q, p))), plane = () => { const a = loops(q)[0]; return a.length > 2 && !q.bar && !q.lid ? normal(a) : null; };
      // A point slides along its shape's own surface, until it has been placed from another angle too: then the two lines of sight decide
      const slideTo = (s, x, y) => { delete s.auto; if (q.flat) { s.p = [...toFlat(x, y), 0]; meshes(); return; } const r = kept(q, rayAt(x, y)), N = grip.plane ??= plane(), h = N && !s.mid && !others(s, r).length && Math.abs(dot(r.d, N)) > .2 ? hit(r, grip.from ??= [...s.p], N) : null; if (h) s.p = box3(h); else putOn(s, r); s.last = r; meshes(); };
      const settled = (s, m) => { if (m && !q.flat && s.last) { s.rays = [...others(s, s.last), s.last].slice(-8); settle(s); } delete s.last; meshes(); };
      q.pts.forEach((s, i) => make('pt' + (i === dot1 ? ' on' : '') + (!q.flat && weak(s) ? ' weak' : ''), { q, name: `Point ${i + 1}`, screen: () => where(s.p), down: () => { dot1 = i; grabs.forEach((g, j) => g.el.classList.toggle('on', j === i)); }, move: (x, y) => slideTo(s, x, y), up: (m) => settled(s, m) }));
      if (!q.lid && q.kind !== 'shade' && n < 14) make('mid', { q, name: 'Move all of it. Wheel: size', screen: () => where(middle(q)), move: (x, y) => { const c = middle(q); let d; if (q.flat) { const a = toFlat(x, y); d = [a[0] - c[0], a[1] - c[1], 0]; } else { const r = kept(q, rayAt(x, y)), N = grip.plane ??= plane(), h = hit(r, c, N && Math.abs(dot(r.d, N)) > .2 ? N : r.d); if (!h) return; d = sub(h, c); if (q.sym === 'across') d[1] = 0; } moveShape(q, d); meshes(); } })
        .addEventListener('wheel', (e) => { e.preventDefault(); const c = middle(q), f = Math.exp(-e.deltaY * .0008); for (const s of q.pts) { s.p = add(c, sub(s.p, c), f); if (!q.flat) { s.p = box3(s.p); s.rays = []; } } meshes(); stepKey = 'wheel' + pick; changed(); }, { passive: false });
      const N = n >= POINTS ? 0 : closed(q) ? n : n - 1, far = (i) => Math.abs(i + .5 - dot1);   // the game takes 16 clickable places, the window is one: with many points only the gaps next to the chosen one show a +
      for (const i of Array.from({ length: N }, (_, k) => k).sort((a, b) => far(a) - far(b)).slice(0, Math.max(0, 15 - grabs.length))) { let s = null; make('plus', { q, plus: true, name: 'Add a point here', screen: () => where(s ? s.p : half(q, i)), down: () => { s = addPoint(q, i); }, move: (x, y) => slideTo(s, x, y), up: (m) => settled(s, m) }).textContent = '+'; }
    }
    grabAt = 0; W.refreshInteractive();
  }
  // Where a cast shadow falls: shapes laid on the road and on the car, edited like windows
  const SHADES = { road: ['Road', () => pane('Road', 'shade', 'one', [[-2.6, -2, .01], [2.6, -2, .01], [2.6, 2, .01], [-2.6, 2, .01]].map(([x, y, z]) => [clamp(x + (set.p[0] < -1 ? -1 : 0), -3.5, 3.5), clamp(y + (Math.abs(set.p[1]) > .9 ? Math.sign(set.p[1]) * .5 : 0), -2.5, 2.5), z]))], lid: ['Trunk lid', () => ({ ...pane('Trunk lid', 'shade', 'across', set.lidp.pts.filter((s) => !s.mid).map((s) => s.p).filter((p, i, a) => i >= Math.min(1, a.length - 2)), { ride: true }) })], tail: ['Back of the car', () => pane('Back of the car', 'shade', 'across', [[-2.12, .78, .28], [-2.1, .78, .86]])], side: ['Side of the car', () => { const y = set.p[1] < 0 ? -.86 : .86; return pane('Side of the car', 'shade', 'one', [[-1.9, y, .25], [1.9, y, .25], [1.9, y, .82], [-1.9, y, .86]]); }], hood: ['Hood', () => pane('Hood', 'shade', 'across', [[.9, .68, .88], [2.0, .66, .72]])], roof: ['Roof', () => pane('Roof', 'shade', 'across', [[-1, .5, 1.28], [.2, .5, 1.28]])] };
  function addShade(k) { const name = SHADES[k][0], i = set.panes.findIndex((q) => q.kind === 'shade' && q.name === name); if (i >= 0) { pick = i; dot1 = 0; } else if (room()) addPane(SHADES[k][1]()); }
  function usualShades() { const p = set.p, list = ['road', ...(p[0] < -1.3 && Math.abs(p[1]) < .8 && p[2] > .6 ? ['lid', 'tail'] : Math.abs(p[1]) > .85 ? ['side'] : p[0] > .8 ? ['hood'] : p[2] > 1.2 ? ['roof'] : [])]; set.panes = set.panes.filter((q) => q.kind !== 'shade'); for (const k of list) addShade(k); }
  function moveGrabs(now) { // the game takes four changes a second
    if (tr || now < grabAt) return; grabAt = now + 200; let any = false; for (const g of grabs) { const c = g.screen(), hide = !c; if (g.el.hidden !== hide) { g.el.hidden = hide; any = true; } if (c && Math.hypot(c[0] - g.x, c[1] - g.y) > 1) { g.x = c[0]; g.y = c[1]; g.el.style.left = c[0] + 'px'; g.el.style.top = c[1] + 'px'; any = true; } } if (any) W.refreshInteractive();
  }

  // ---- A new shape starts as a square or a bar, laid on the car or flat on the screen ----
  const SURF = { glass: 'Side windows', door: 'Side of the car', front: 'Windscreen', back: 'Back window', roof: 'Roof', hood: 'Hood, trunk lid', tail: 'Back of the car', him: `In front of ${N$}`, screen: 'Flat on the screen' };
  function surface(k) { const s = now3.o[1] < 0 ? -1 : 1, pl = (x, n) => [x, unit(n)]; return { glass: pl([0, .70 * s, .88], [0, .42 * s, .16]), door: pl([0, .86 * s, .5], [0, 1, 0]), front: pl([.85, 0, .88], [.4, 0, .65]), back: pl([-1.05, 0, 1.27], [-.31, 0, .63]), roof: pl([0, 0, 1.3], [0, 0, 1]), hood: pl([0, 0, .88], [0, 0, 1]), tail: pl([-2.1, 0, .6], [1, 0, 0]), him: pl(add(add(set.p, [0, 0, .3 * set.big]), now3.ray(0, 0).d, -.55 * set.big), now3.ray(0, 0).d) }[k]; }
  const middle = (q) => { const a = q.pts.map((s) => s.p), c = scale(a.reduce((t, p) => add(t, p), [0, 0, 0]), 1 / a.length); if (q.sym === 'across' && !q.flat) c[1] = 0; return c; };
  function moveShape(q, d) { for (const s of q.pts) { const p = add(s.p, d); s.p = q.flat ? p : box3(p); for (const r of s.rays) r.o = add(r.o, d); } }
  const room = () => { if (set.panes.length < PANES) return true; note = `There is room for ${PANES} windows and masks. Remove one first.`; return false; }, nameNew = (word) => { let i = 1; while (set.panes.some((q) => q.name === `${word} ${i}`)) i++; return `${word} ${i}`; };
  const addPane = (q) => { set.panes.push(q); pick = set.panes.length - 1; dot1 = 0; };
  function newShape(what) { // window, area or bar
    if (!room()) return; if (!now3) { note = 'Your car has to be on the screen for this.'; return; }
    const flat = surf === 'screen' && what === 'area', head = add(bonePos('Head'), [0, 0, .06]), on = toScreen(head), bar = what === 'bar'; let pts;
    if (flat) { const [w, h] = size(), c = on ? toFlat(on[0], on[1]).map((v) => clamp(v, .15, .85)) : [.5, .5], a = .11, b = a * (w * viewRect[2]) / (h * viewRect[3]); pts = [[-a, -b], [a, -b], [a, b], [-a, b]].map(([x, y]) => pt([c[0] + x, c[1] + y, 0])); }
    else { // where the line of sight to his head meets the surface, so it lands in front of him
      const [p, n] = surface(surf === 'screen' ? 'him' : surf), aim = on && hit(rayAt(on[0], on[1]), p, n), c = aim && len(sub(aim, p)) < 1.6 ? aim : p, u = Math.abs(n[2]) > .9 ? [0, 1, 0] : unit(cross([0, 0, 1], n)), v = unit(cross(n, u)), r = .17; pts = (bar ? [[-r * 1.4, 0], [r * 1.4, 0]] : [[-r, -r], [r, -r], [r, r], [-r, r]]).map(([x, y]) => pt(box3(add(add(c, u, x), v, y)))); }
    const show = what === 'window' || flat && addKind === 'show'; addPane({ ...pane(nameNew(bar ? 'Bar' : show ? 'Window' : 'Free shape'), show ? 'show' : 'hide', 'one', [], { flat, bar, w: .02 }), pts });
  }
  function wing() { // a wing stands on the lid and goes up with it. Kept as on the shut lid
    if (!room()) return; const a = set.lidp.pts.filter((s) => !s.mid), x = Math.min(...a.map((s) => s.p[0])), z = Math.max(...a.map((s) => s.p[2])), y = Math.max(...a.map((s) => s.p[1])); addPane(pane(nameNew('Wing'), 'hide', 'across', [[x - .02, y, z + .2], [x + .24, y, z + .2]].map(box3), { ride: true })); tab = box.tab = 'masks';
  }
  function lines() {
    const path = (a, f, end = 'Z') => { const q = a.map((p) => (f ? fromFlat(p) : toScreen(p))); return q.every(Boolean) ? 'M' + q.map((p) => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L') + end : ''; }, h = hinge(), t = lidTurn(), of = (list) => list.flatMap((q) => loops(q).map((a) => path(q.ride ? a.map((p) => turnXZ(p, h, t)) : a, q.flat, q.bar ? '' : 'Z'))).join('');
    const clip = curTab() && !preview && !tr, q = clip && cur(), rest = (kind) => set.panes.filter((x) => x !== q && active(x) && x.kind === kind); $('lNow').setAttribute('d', q && !q.lid ? of([q]) : ''); $('lRest').setAttribute('d', clip ? of(rest('show')) : ''); $('lBlock').setAttribute('d', clip ? of(rest('hide')) : ''); $('lLid').setAttribute('d', clip && (tab === 'lid' || active(set.lidp)) ? of([set.lidp]) : '');
    const rect = (x0, x1, y, z) => [[x0, y, z], [x1, y, z], [x1, -y, z], [x0, -y, z]]; $('lCar').setAttribute('d', track && !tr ? [rect(-2.2, 2.15, .88, .02), rect(-2.2, 2.15, .88, .75), rect(-1.05, .2, .54, 1.3)].map((x) => path(x)).join('') : ''); $('lSun').setAttribute('d', tab === 'light' && litNow() && !preview && !tr ? path([lightMid(), add(lightMid(), lightDir(), sunR)], false, '') : ''); if (tr) trDraw((a, end) => path(a, false, end));
  }

  // ---- Panel: rows of buttons at the top that stay, a page with parts, and Undo at the bottom. Laid out as in Trunk Speakers ----
  const GROUPS = { mask: ['Masking', { windows: 'Windows', masks: 'Custom Mask', lid: 'Lid', camera: 'Camera zoom' }], poses: ['Poses', { poses: 'Pose', place: `Place ${N$}`, limbs: 'Arms and joints', anim: 'Animation' }], custom: ['Custom', { ...(WEAR.length ? { wear: 'Clothes' } : {}), light: 'Lighting', glass: 'Glass', life: 'Movement' }], save: ['Save', { save: '' }] };
  const groupOf = (t) => Object.keys(GROUPS).find((g) => t in GROUPS[g][1]), lastIn = {};
  const panel = $('panel'), pbody = $('pbody'), box = { x: null, y: 70, w: 480, h: 460, small: false, tab: 'poses' }; try { const q = JSON.parse(W.getKV('window') || 'null'); if (q) { for (const k of ['x', 'y', 'w', 'h']) if (Number.isFinite(q[k])) box[k] = q[k]; box.small = !!q.small; if (groupOf(q.tab)) box.tab = tab = q.tab; } } catch { /* the first place */ }
  let hold = null, holdAt = 0, dd = '', nudge = .005; const keepBox = () => W.setKV('window', JSON.stringify(box));
  const touchy = () => car?.input?.device === 'touch' || !!window.matchMedia?.('(pointer: coarse)').matches, phone = () => touchy() && Math.min(...size()) < 560;
  function place() { // clickable things may cover about a third of the screen
    const [w, h] = size(), root = document.documentElement.classList; root.toggle('finger', touchy()); if (phone()) { if (box.x === null) Object.assign(box, { w: 310, h: 400, y: 6 }); box.w = Math.min(box.w, 380); if (w * h < 300000) box.w = Math.min(box.w, 300); } root.toggle('tight', phone() && w * h < 300000);
    box.w = clamp(box.w, 240, Math.max(240, w - 8)); box.h = clamp(box.h, 220, Math.max(220, Math.min(h - 8, w * h * (phone() ? w < 540 ? .4 : .36 : .3) / box.w))); const x = clamp(box.x ?? w - box.w - 16, 0, Math.max(0, w - box.w)), y = clamp(box.y, 0, Math.max(0, h - (box.small ? 34 : box.h)));
    if (tr) { Object.assign(panel.style, { left: clamp(box.x ?? w - 316, 0, Math.max(0, w - 300)) + 'px', top: clamp(box.y, 0, Math.max(0, h - 180)) + 'px', width: '300px', height: 'auto' }); panel.classList.remove('small'); return [x, y]; }
    Object.assign(panel.style, { left: x + 'px', top: y + 'px', width: box.w + 'px', height: box.small ? 'auto' : box.h + 'px' }); panel.classList.toggle('small', box.small); return [x, y];
  }
  panel.addEventListener('pointerdown', (e) => { const s = e.target.classList.contains('psize'); if (e.button || e.target.closest('button') || !s && !e.target.closest('#pbar')) return; e.preventDefault(); const [x, y] = place(); hold = { s, px: e.clientX, py: e.clientY, x, y, w: box.w, h: box.h }; try { (s ? e.target : $('pbar')).setPointerCapture(e.pointerId); } catch { /* already up */ } });
  panel.addEventListener('pointermove', (e) => { if (!hold) return; const dx = e.clientX - hold.px, dy = e.clientY - hold.py; if (hold.s) { box.x = hold.x; box.w = hold.w + dx; box.h = hold.h + dy; } else { box.x = hold.x + dx; box.y = hold.y + dy; } const [x, y] = place(); box.x = x; box.y = y; const now = performance.now(); if (now - holdAt > 250) { holdAt = now; W.refreshInteractive(); } });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) panel.addEventListener(n, () => { if (!hold) return; hold = null; keepBox(); W.refreshInteractive(); W.releaseFocus(); });
  window.addEventListener('resize', () => { place(); if (editing) W.refreshInteractive(); });
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`), mm = (x) => Math.round(x * 1000) + ' mm', deg = (x) => Math.round(x) + '\u00b0', pct = (x) => Math.round(x) + '%', sec = (x) => x.toFixed(2) + ' s';
  const but = (what, t, on) => `<button type="button" data-do="${what}" class="${on ? 'on' : ''}">${t}</button>`, choose = (what, all, now) => `<div>${Object.entries(all).map(([k, t]) => `<button type="button" data-${what}="${k}" class="${k === String(now) ? 'on' : ''}">${t}</button>`).join('')}</div>`;
  const secs = (...a) => a.filter(Boolean).map((x) => (Array.isArray(x) ? `<section class="sec one">${x[0]}</section>` : `<section class="sec">${x}</section>`)).join('<hr>');   // parts of a page, with a line between them; [x] = not in columns
  const undoer = () => `<button type="button" data-do="undo" ${hist.length ? '' : 'disabled'}>Undo</button>`, drop = (id, text) => `<button type="button" class="drop${dd === id ? ' open' : ''}" data-dd="${id}">${text}</button>`;
  // A slider for anything in the set: its path, name, range and how to say the number
  const SAY = { s: (x) => Math.round(x) + ' s', mm, deg, pct, sec, big: (x) => Math.round(x * 100) + '%', wide: (x) => mm(x * 2) }, at = (p) => p.split('/').reduce((o, k) => o?.[k], set) ?? 0, put = (p, v) => { const k = p.split('/'), l = k.pop(); let o = set; for (const q of k) o = o[q] ??= [0, 0, 0]; o[l] = v; };
  const slide = (p, t, a, b, step, say, v = at(p)) => `<label>${t}<b>${SAY[say](v)}</b><input type="range" data-path="${p}" data-say="${say}" min="${a}" max="${b}" step="${step}" value="${v}"></label>`;
  const nud = (p, t, a, b) => `<div class="nud"><button type="button" data-nudge="${p}" data-by="-1" title="One step">\u2212</button>${slide(p, t, a, b, nudge, 'mm', read(p))}<button type="button" data-nudge="${p}" data-by="1" title="One step">+</button></div>`, steps = () => `<div class="steps"><span>Step size, mm</span>${[.001, .002, .005, .01].map((q) => `<button type="button" data-step="${q}" class="${q === nudge ? 'on' : ''}">${q * 1000}</button>`).join('')}</div>`;
  const xyz = (p) => nud(p + '/0', 'Back / forward', -3, 3) + nud(p + '/1', 'Right / left', -2, 2) + nud(p + '/2', 'Down / up', -.1, 2.2);
  // pt/0..2 = the chosen point as it is seen: on an open lid it moves up when you say up
  const ptNow = () => { const q = cur(), s = q?.pts[dot1]; if (!s) return [0, 0, 0]; return q.ride ? turnXZ(s.p, hinge(), lidTurn()) : s.p; }, NP = /^light\/neon\/([xyz])$/, read = (p) => (p.startsWith('pt/') ? ptNow()[+p[3]] : NP.test(p) ? neonSpot()['xyz'.indexOf(p[11])] : at(p));
  function setAny(p, v) {
    if (NP.test(p)) { const q = neonSpot(); q['xyz'.indexOf(p[11])] = v; neonMove(q); return; }
    if (p.startsWith('pt/')) { const q = cur(), s = q?.pts[dot1], i = +p[3]; if (!s || s.mid && i === 1) return; let r = [...ptNow()]; delete s.auto; r[i] = v; if (q.ride) r = turnXZ(r, hinge(), -lidTurn()); const d = sub(r, s.p); for (const x of s.rays) x.o = add(x.o, d); s.p = r; meshes(); return; }
    const old = at(p), body = p.match(/^p\/(\d)$/); if (body) for (const k in LIMBS) if (set.limbs[k].on === 'free') set.limbs[k].p[+body[1]] += v - old;       // hands and feet go with him
    if (p === 'big') for (const k in LIMBS) if (set.limbs[k].on === 'free') set.limbs[k].p = add(set.p, sub(set.limbs[k].p, set.p), v / old);
    put(p, v); if (p.startsWith('panes/')) meshes();
  }
  const paintPlace = () => secs(`<div style="break-inside:avoid"><p>Drag the white dots to fit the car: the lowest one moves the whole body. Each dot follows the camera's view, so turn the camera for the other direction.</p>${slide('big', 'Size', .4, 1.6, .005, 'big')}${slide('turn/2', 'Turn', -180, 180, 1, 'deg')}${slide('turn/1', 'Lean back / forward', -90, 90, 1, 'deg')}${slide('turn/0', 'Tip sideways', -90, 90, 1, 'deg')}</div><div style="break-inside:avoid">${xyz('p')}${steps()}<div style="margin-top:6px">${but('flip', 'Other side of the car')}${but('show', set.on ? 'Shown' : 'Hidden', set.on)}</div></div>`,
    `<div style="break-inside:avoid"><h2>Steering wheel</h2>${but('wheel', 'Draw a wheel', set.wheel.on)}${slide('wheel/r', 'Size', .08, .3, .002, 'mm')}${slide('wheel/tilt', 'Tilt', -20, 90, 1, 'deg')}</div><div style="break-inside:avoid">${xyz('wheel/p')}</div>`);
  const paintPoses = () => secs([`<h2>Pose</h2><p>Every pose remembers where you last had ${N$} on this car, with the angle, size and arms.</p>${choose('pose', Object.fromEntries(Object.entries(POSES).map(([k, q]) => [k, q.name])), set.posed)}${but('there', { trunk: 'Back to the trunk edge', stand: 'Back beside the car' }[set.posed] || 'Back to the usual seat')}`], [`<h2>Face</h2>${choose('face', FACES, set.face)}`]);
  function paintLimbs() {
    const o = set.limbs[limbNow], arm = limbNow[0] === 'h', r = `rot/${joint}`;
    return secs([`<p>White dots: head, hands, feet. Blue dots: elbows, knees and the wheel. Fine turns are here.</p><h2>Arms and legs</h2>${choose('limb', LNAME, limbNow)}${arm ? `<div>${but('onwheel', 'On the wheel', o.on === 'wheel')}${but('offwheel', 'Free', o.on === 'free')}</div>` : ''}<div class="cols">${slide(`limbs/${limbNow}/swing`, arm ? 'Elbow around' : 'Knee around', -180, 180, 1, 'deg')}${arm ? slide(`limbs/${limbNow}/curl`, 'Close the hand', 0, 100, 1, 'pct') : ''}${slide(`limbs/${limbNow}/rot/0`, arm ? 'Twist the wrist' : 'Tip the foot', -180, 180, 1, 'deg')}${slide(`limbs/${limbNow}/rot/1`, arm ? 'Bend the wrist sideways' : 'Toes down / up', -120, 120, 1, 'deg')}${slide(`limbs/${limbNow}/rot/2`, arm ? 'Bend the wrist' : 'Turn the foot', -120, 120, 1, 'deg')}</div>`],
      [`<h2>Joints</h2>${choose('joint', JOINTS, joint)}${joint === 'Eyes' || joint === 'Tail' ? '' : slide(r + '/0', 'Tilt', -90, 90, 1, 'deg')}${slide(r + '/1', joint === 'Tail' ? 'Lift / drop' : 'Nod', -120, 120, 1, 'deg')}${slide(r + '/2', joint === 'Tail' ? 'Curl sideways' : 'Turn', -120, 120, 1, 'deg')}<div>${but('zero', 'Joint back to rest')}</div>`]);
  }
  const HOWTO = 'Select a point on the car. Move it with the sliders, or drag it with the mouse. Press a green + on the car to add a point there.';
  function angleSays(s) { if (s.auto) return '<p>Stays level with the corner beside it until you move it.</p>'; const n = s.rays.length, u = unsure(s); return `<p>Placed from ${n} angle${n === 1 ? '' : 's'}. ${!weak(s) ? `Good from all sides${u < 9 ? `, to about ${Math.max(1, Math.round(u * 100))} cm` : ''}.` : n < 2 ? 'It can look right from here and wrong from elsewhere. Go well round to the side and drag it again.' : `The angles are too alike: it may be ${u === Infinity ? 'far' : Math.round(u * 100) + ' cm'} off. Drag it again from further round.`}</p>`; }
  function pointPart(q, ends) { // the chosen point: what is known about it, and a slider for each direction with a small step at each end
    const s = q.pts[dot1], n = q.pts.length; if (!s) return ''; const text = `<h2>Point ${dot1 + 1} of ${n}${s.mid && ends ? `, middle of the ${ends[+!!dot1]}` : ''}</h2>${q.flat ? '<p>Drag it on the screen.</p>' : angleSays(s)}${n > PTMIN(q) && !s.mid ? but('ptdrop', 'Remove point') : ''}${q.bend && !s.mid ? but('sharp', 'Sharp corner here', !!s.sharp) : ''}`;
    return `<div style="break-inside:avoid"><p>${HOWTO}</p>${text}</div>${q.flat ? '' : `<div style="break-inside:avoid">${nud('pt/0', 'Back / forward', -3.6, 3)}${s.mid ? '' : nud('pt/1', 'Right / left', -1.4, 1.4)}${nud('pt/2', 'Down / up', 0, 2.8)}${steps()}</div>`}`;
  }
  const todoList = () => { const a = [[set.panes.filter((q) => pageOf(q) === 'windows' && q.on), 'window'], [set.panes.filter((q) => isMask(q) && q.on && !q.flat), 'mask'], [set.lid.on ? [set.lidp] : [], 'lid']].map(([l, t]) => [l.reduce((n, q) => n + q.pts.filter(weak).length, 0), t]).filter(([n]) => n); return a.length ? `<p style="color:#ff9a8c">Needs another angle: ${a.map(([n, t]) => `${n} ${t} point${n > 1 ? 's' : ''}`).join(', ')}. They are red.</p>` : '<p style="color:#6cff8a">Everything is fixed from all sides.</p>'; };
  const where = (what) => `<h2>Where it goes</h2>${drop('surf', SURF[surf])}${dd === 'surf' ? `<div class="rowlist">${Object.entries(SURF).filter(([k]) => what === 'masks' || !['him', 'screen'].includes(k)).map(([k, t]) => `<button type="button" data-surf="${k}" class="${k === surf ? 'on' : ''}">${t}</button>`).join('')}</div>` : ''}`;
  function shapePart(q, i) { // folded up, or open with everything about it
    const title = `${esc(q.name)}${q.sym === 'pair' ? ', both sides' : ''}${q.on ? '' : ', off'}`; if (i !== pick) return [`<button type="button" class="drop" data-pick="${i}">${title}</button>`]; const win = pageOf(q) === 'windows';
    return [`<h2 id="openPart">${esc(q.name)}</h2><div>${but('paneon', q.on ? 'In use' : 'Off', q.on)}${q.flat ? but('flatkind', q.kind === 'show' ? `${N$} shows only inside` : `${N$} hides behind it`, true) : `${but('sone', 'Just here', q.sym === 'one')}${but('spair', 'Both sides', q.sym === 'pair')}${but('sacross', 'Across the car', q.sym === 'across')}`}${!q.flat && !win ? but('ride', 'Moves with the lid', q.ride) : ''}${q.flat ? '' : but('strunk', 'Only with the trunk open', q.trunk)}${but('panecopy', 'Copy')}${but('panedrop', 'Remove')}</div>
      <div class="cols" style="margin-top:6px">${pointPart(q, ['lower edge', 'upper edge'])}</div><div style="margin-top:6px">${q.flat ? '' : but('trPane', win ? 'Trace the window' : 'Trace it', true)}${but('bend', 'Curved edges', q.bend)}${q.flat ? '' : but('forget', 'Forget angles')}</div>${q.flat ? '' : `<p>${traceSays || 'Trace: click round the edge from two views, and it is measured for you. Works best in Photo Mode.'}</p>`}${q.bar ? slide(`panes/${i}/w`, 'Thickness', .002, .08, .001, 'wide') : ''}`];
  }
  const paintWindows = () => secs([`<h2>Where ${N$} shows</h2><div>${but('panes', 'Only through the windows', set.clip === 'panes')}${but('free', 'Everywhere, except behind masks', set.clip === 'free')}</div><p>${set.clip === 'panes' ? 'The car hides everything, apart from the windows below. What hangs out of a window shows too.' : 'For poses on or beside the car. Masks still hide things.'}</p>`],
    ...set.panes.map((q, i) => pageOf(q) === 'windows' && shapePart(q, i)),
    [`${where('windows')}<div style="margin-top:4px">${but('window', '+ Window', true)}${but('trunk', '+ Trunk opening')}${but('panes0', 'Usual windows again')}</div>`]);
  const paintMasks = () => secs([`<p>${N$} hides behind a mask, and the car's own picture shows there. Use a bar for roll cages and struts, and a free shape for a panel or a wing.</p>${where('masks')}${surf === 'screen' ? `<p>Stays on the screen when the camera moves. For Photo Mode.</p><div>${but('addhide', `${N$} hides behind it`, addKind === 'hide')}${but('addshow', `${N$} shows only inside it`, addKind === 'show')}</div>` : ''}<div style="margin-top:4px">${surf === 'screen' ? '' : but('bar', '+ Bar')}${but('area', '+ Free shape', true)}${but('wing', '+ Wing on the lid')}</div>`],
    ...set.panes.map((q, i) => isMask(q) && shapePart(q, i)));
  const LIDS = [['lid', 'How far it opens', 0, 110, 1, 'deg'], ['hx', 'Hinge: back / forward', -2.6, .6, .005, 'mm'], ['hz', 'Hinge: down / up', .2, 2.2, .005, 'mm']];
  const paintLid = () => secs([`<p>While the trunk is open, ${N$} hides behind the lid. The blue frame shows where the widget thinks it is.</p><div>${but('lidon', 'The lid hides ' + N$, set.lid.on)}${but('lidalways', 'My trunk is always open', set.lid.always)}${but('wing', '+ Wing on the lid')}</div>`], pointPart(set.lidp, ['lower edge', 'edge by the glass']),
    [`${but('trLid', 'Trace the lid', true)}<p>${traceSays || 'Click round the open lid from two views, then mark the same corners with the lid shut. That gives its shape, its hinge and how far it opens.'}</p>`], [`<h2>From Trunk Speakers</h2><p>Already fitted this lid there? In Trunk Speakers press Save, then Copy this trunk as text, and paste it here.</p>${pasteBox()}<div>${but('usetrunk', 'Use its lid and masks')}</div>`],
    [`${but('lid0', 'Start over')}${but('bend', 'Curved edges', set.lidp.bend)}${but('forget', 'Forget angles')}${undoer()}<p>Forget angles is for the selected point: its next drag counts as the first.</p>`],
    `<div style="break-inside:avoid"><h2>Hinge</h2><p>Open and close the trunk, and set these until the blue frame moves with the real lid.</p>${LIDS.map(([k, t, a, b, st, say]) => slide('lid/' + k, t, a, b, st, say, set.lid[k] ?? hinge()[+(k === 'hz')])).join('')}${set.lid.hx != null || set.lid.hz != null ? but('hinge0', 'Hinge at the upper corners') : ''}</div><div style="break-inside:avoid"><h2>Movement, for all cars</h2>${[['wait', 'Wait before it moves', 0, 2], ['open', 'Opening takes', .05, 3], ['close', 'Closing takes', .05, 3]].map(([k, t, a, b]) => `<label>${t}<b>${sec(time[k])}</b><input type="range" data-time="${k}" min="${a}" max="${b}" step=".05" value="${time[k]}"></label>`).join('')}${but('soft', 'Soft start and stop', time.soft)}</div>`);
  const pc = (p, t, max = 1) => `<label>${t}<b>${Math.round(at(p) * 100)}%</b><input type="range" data-path="${p}" data-say="big" min="0" max="${max}" step=".01" value="${at(p)}"></label>`;
  const lightBut = () => `<div>${but('lightcopy', 'Copy light')}${but('lightuse', 'Paste light')}${but('light0', 'Use this light for new cars too')}</div><label>Paste it here<input type="text" id="text" maxlength="400000" placeholder="{...}"></label>`;
  const streetSays = () => `<span id="street">${performance.now() - paintLight.at > 4000 || !street.known ? 'Needs u2fx v0.88 or newer. Until it answers, the light is as in the scene.' : street.goal ? `u2fx: a streetlight is lighting ${N$}.` : 'u2fx: no streetlight near you.'}</span>`;
  const neonSays = () => set.light.neon.color ? 'In your own colour, also without neon on the car.' : !car?.neon ? "Waiting for the car's neon." : car.neon.on ? "In your neon's colour, as the game reports it." : "Your car's neon is off right now, so this light is too.";
  const paintNeon = () => { const n = set.light.neon; return [`<h2>Neon from below</h2><div>${but('neonon', n.on ? 'On' : 'Off', n.on)}</div>` + (n.on ? `<p id="neonsays">${neonSays()}</p>${pc('light/neon/power', 'Neon strength', 3)}${pc('light/neon/flash', 'Flashes with the music')}<label>Own colour<input type="color" id="neoncol" value="${n.color || '#' + NEON.rgb.map((x) => Math.round(clamp(x) * 255).toString(16).padStart(2, '0')).join('')}"></label>${n.color ? but('neoncol0', "The car's neon colour") : ''}` : ''), n.on ? `<h2>Where it shines from</h2><p>Drag the pink light, or use the sliders.</p>${nud('light/neon/x', 'Back / forward', -3, 3)}${nud('light/neon/y', 'Right / left', -2, 2)}${nud('light/neon/z', 'Down / up', 0, 2)}${steps()}${n.auto ? '' : but('neonspot', 'Back under ' + N$)}` : '']; };
  const neonParts = () => { const [a, b] = paintNeon(); return b ? `<div style="break-inside:avoid;display:flow-root">${a}</div><div style="break-inside:avoid">${b}</div>` : [a]; };
  setInterval(() => { const q = $('neonsays'); if (q && q.textContent !== neonSays()) q.textContent = neonSays(); }, 500);
  function paintLamp() {
    const l = set.light, c = l.cast, all = [`<label>Overall brightness<b>${pct(bright)}</b><input type="range" id="bright" min="20" max="300" step="5" value="${bright}"></label><p>Makes all of ${N$} brighter or darker, with any setup and on every car.</p>${bright === 100 ? '' : but('bright0', 'Back to 100%')}`], setups = [`<h2>Setup</h2>${choose('light', Object.fromEntries(Object.entries(LIGHTS).map(([k, p]) => [k, p.name])), l.setup)}<p>${isReal() ? streetSays() : isLit() ? `Drag the yellow light on the car to move it around ${N$}. The sliders do the same.` : `This is the light ${N$} always had. Pick another one for shadows.`}</p>`]; if (!isLit()) return secs(all, setups, neonParts(), [lightBut()]);
    return secs(all, setups, `<div style="break-inside:avoid;display:flow-root">${isReal() ? '' : slide('light/around', 'Light around', -180, 180, 1, 'deg') + slide('light/height', 'Light height', 5, 90, 1, 'deg')}${pc('light/power', 'Light strength', 2)}<label>Light colour<input type="color" id="lampcol" value="${l.color || LIGHTS[l.setup].key || '#ffd2a0'}"></label>${l.color ? but('lampcol0', isReal() ? "The lamp's own colour" : "Back to the setup's colour") : ''}</div><div style="break-inside:avoid">${pc('light/fill', 'Fill light', 2)}${pc('light/self', 'Shadows on itself')}${pc('light/soft', 'Shadow softness')}</div>`,
      [`${but('through', 'Light only comes in through the openings', l.through)}<p>${l.through ? `Inside the car, light falls on ${N$} in the shape of your windows, and the bodywork keeps the rest out. Custom masks and the open lid block it too.` : `The light reaches ${N$} everywhere, as if the car weren't there.`}</p>`],
      neonParts(), `<div style="break-inside:avoid"><h2>Cast shadow</h2>${but('caston', c.on ? 'On' : 'Off', c.on)}${pc('light/cast/dark', 'Darkness')}${pc('light/cast/soft', 'Softness')}<p>Drag the white square to move the shadow.</p>${but('cast0', 'Back under ' + N$)}</div><div style="break-inside:avoid">${nud('light/cast/x', 'Back / forward', -3, 3)}${nud('light/cast/y', 'Right / left', -3, 3)}${nud('light/cast/z', 'Down / up', -3, 3)}${steps()}</div>`,
      [`<h2>Where the shadow falls</h2><p>Drag the points of a surface onto the real one.</p><div>${but('shades', 'The usual ones for this place', true)}${Object.entries(SHADES).filter(([, [n]]) => !set.panes.some((q) => q.kind === 'shade' && q.name === n)).map(([k, [n]]) => `<button type="button" data-shade="${k}">+ ${n}</button>`).join('')}</div>`], ...set.panes.map((q, i) => q.kind === 'shade' && shapePart(q, i)), [lightBut()]);
  }
  const paintWear = () => secs(`<div style="break-inside:avoid"><h2>Outfit</h2><div>${Object.entries(OUTFITS).map(([n, t]) => `<button type="button" data-outfit="${n}" aria-pressed="${inOutfit(+n)}" class="${inOutfit(+n) ? 'on' : ''}">${t}</button>`).join('')}${but('wearnone', 'Nothing')}</div></div>`, ...Object.keys(OUTFITS).map((n) => `<div style="break-inside:avoid"><h2>${OUTFITS[n]}</h2><div>${WEAR.filter((q) => (q[4] || 1) === +n).map(([k, t]) => `<button type="button" data-wear="${k}" aria-pressed="${set.wear[k]}" class="${set.wear[k] ? 'on' : ''}">${esc(t)}</button>`).join('')}</div></div>`), `<p>Mix pieces as you like. Two that go in the same place swap.</p>${but('wear0', 'Use these clothes for new cars too')}`);
  const paintGlass = () => secs(`<div style="break-inside:avoid"><p>For what is behind the windows. An arm that hangs out keeps its normal light.</p>${set.clip === 'free' ? `<p style="color:#ff9a8c">${N$} shows everywhere now, so there is no glass in front. Choose "Only through the windows" under Windows.</p>` : ''}${choose('glass', Object.fromEntries(Object.entries(GLASS).map(([k, g]) => [k, g.name])), Object.keys(GLASS).find((k) => JSON.stringify(cleanGlass(GLASS[k])) === JSON.stringify(cleanGlass(set.glass))))}<label>Tint colour<input type="color" id="tint" value="${set.glass.color}"></label></div>${Object.entries(GROWS).map(([k, t]) => slide(`glass/${k}`, t, k === 'see' ? 5 : 0, 100, 1, 'pct')).join('')}`,
    `<h2>Extra dark, for single windows</h2>${set.panes.map((q, i) => (q.kind === 'show' && !q.flat && q.on ? slide(`panes/${i}/dark`, esc(q.name), 0, 100, 1, 'pct') : '')).join('')}`, [but('glass0', 'Use this glass for new cars too')]);
  const tempoSays = () => nods === 'hit' ? 'Follows the bass directly, for all cars.' : TEMPO.s.bpm ? `This song: about ${Math.round(TEMPO.s.bpm)} beats a minute.` : 'Finds the tempo after about 4 seconds of music.';
  setInterval(() => { const q = $('tempo'); if (q && q.textContent !== tempoSays()) q.textContent = tempoSays(); }, 500);
  const paintLife = () => secs(`<p>${N$} moves with your car and the music. Test drive shows it while you are parked.</p>${Object.entries(LIFE).map(([k, t]) => slide(`life/${k}`, t, 0, k === 'camera' ? 100 : 200, 5, 'pct')).join('')}`, [`<h2>Nods</h2><div>${Object.entries(NODS).map(([k, t]) => `<button type="button" data-nods="${k}" aria-pressed="${nods === k}" class="${nods === k ? 'on' : ''}">${t}</button>`).join('')}</div><p id="tempo">${tempoSays()}</p>`], [`${but('still', 'Hold still', still)}<p>u2fx: ${!cfg.u2fx ? 'off' : performance.now() - paintLight.at > 6000 ? 'not answering, so the usual light is used' : `lights ${N$} like your paint`}.</p><p>YouTube: ${performance.now() - tube.at < 1500 ? `${N$} hears it` : performance.now() - tube.link < 4000 ? 'linked, nothing playing' : 'not linked. It needs the DookTunes-YoutubeLinker script, version 1.4.0 or newer'}.</p>`]);
  const pasteBox = () => '<label>Paste it here<input type="text" id="text" maxlength="400000" placeholder="{...}"></label>';
  const paintSave = () => secs([`<h2>Copy this car</h2><p>Pose, windows and masks are kept for ${esc(model || 'each car')} by themselves. Copy them to use them on another car.</p>${but('copy', 'Copy as text')}`],
    [`<h2>Use a copied one</h2>${pasteBox()}<div>${but('useall', 'Use all of it')}${but('usepose', 'Only the pose')}${but('useclip', 'Only windows and masks')}</div><div>${but('usetrunk', 'From Trunk Speakers: its lid and masks')}</div>`], [but('reset', 'Start over on this car')]);
  const zoomSet = () => { const z = zooms[kindOf()]; return z.by !== 1 || !!z.near; }, numbers = () => JSON.stringify({ v: W.manifest.version, camera: view?.camera, proj: view?.proj.map((x) => +x.toFixed(5)), view: view?.view, carWorld: view?.carWorld, rect: view?.rect, state: view?.state, photo: car?.mode?.photo, zoom: view && zoomBy(), near: zooms[kindOf()].near, window: [innerWidth, innerHeight, devicePixelRatio], car: car?.carModel });
  const zoomBar = (id, t, v, a, b, step, say) => `<div class="nud"><button type="button" data-zoomby="${id}" data-by="-1" title="One step">\u2212</button><label>${t}<b>${say}</b><input type="range" id="${id}" min="${a}" max="${b}" step="${step}" value="${v}"></label><button type="button" data-zoomby="${id}" data-by="1" title="One step">+</button></div>`;
  const paintCamera = () => { const z = view ? zoomBy() : 1, k = kindOf(), n = zooms[k].near || 0; return secs(`<div><p>The green shape should fit around your car, with its bottom on the road. If it doesn't, move Zoom until it fits. If it fits from far away but not from close by, use Camera closer.</p><p>Now set for: <b>${{ photo: 'Photo Mode', free: 'drone, skate and replay', drive: 'driving cameras' }[k]}</b>. Each of the three keeps its own numbers.</p></div>`, `<div>${zoomBar('zoom', 'Zoom', z, .6, 2, .005, z.toFixed(3))}${zoomBar('near', 'Camera closer', n, -2, 2, .02, n.toFixed(2) + ' m')}${but('zoom0', 'Back to normal', !zoomSet())}</div>`,
    [`<h2>Same numbers as the trunk widget</h2><p>If the trunk widget fits, press "Copy camera numbers" there (Alt+K, Check tracking), then paste them here with the same camera on.</p><label>Paste here<input type="text" id="text" maxlength="400000" placeholder="{...}"></label><div>${but('zoomuse', 'Use these numbers')}${but('numbers', 'Copy my camera numbers')}</div>`]); };
  // On a touch screen the game hands a widget real touches only while nothing of it can be seen outside its clickable places; it cuts the
  // widget's picture down to those. With the avatar in view it passes on single taps instead, as clicks: no dragging, swiping or sliders.
  // So everything here works with taps, and the avatar can be hidden for a while (bare) to get real touches
  let bare = false; const plainTab = () => tab === 'save', isBare = () => editing && touchy() && (bare || plainTab()) && !tr;
  const shown = (on) => { const c = $('gl'), off = !on && touchy(); if (c.hidden !== off) { c.hidden = off; W.refreshInteractive(); setTimeout(() => W.refreshInteractive(), 300); } };
  function dressTaps() { // after the panel is written: steps beside every slider, and short words
    const on = touchy(), root = document.documentElement.classList; root.toggle('bare', isBare()); $('ptitle').textContent = on ? NAME : NAME + ' in the car'; if (!on || tr) return;
    const q = panel.querySelector('[data-do=bare]'); q.textContent = isBare() ? 'Show' : 'Hide'; q.hidden = plainTab();
    const short = { '[data-group=mask]': 'Masks', '[data-tab=place]': 'Place', '[data-tab=masks]': 'Custom', '[data-tab=camera]': 'Zoom', '[data-tab=limbs]': 'Joints', '[data-do=demo]': 'Drive', '[data-do=pop]': isOpen() ? 'Shut' : 'Trunk' }; for (const k in short) { const b = panel.querySelector(k); if (b) b.textContent = short[k]; }
    for (const n of pbody.querySelectorAll('.nud')) { const [a, b] = n.querySelectorAll('button'), far = (e, t) => { const c = e.cloneNode(); c.dataset.by = e.dataset.by * 10; c.title = 'Ten steps'; c.textContent = t; return c; }; n.prepend(far(a, '\u00ab'), a); n.append(b, far(b, '\u00bb')); }
    for (const e of pbody.querySelectorAll('input[type=range]')) { if (e.closest('.nud')) continue; const box = document.createElement('span'); box.className = 'sl'; for (const [n, t] of [[-10, '\u00ab'], [-1, '\u2039'], [1, '\u203a'], [10, '\u00bb']]) { const i = document.createElement('i'); i.setAttribute('role', 'button'); i.dataset.sl = n; i.textContent = t; box.append(i); } e.after(box); e.parentNode.classList.add('two-col'); }
    for (const b of pbody.querySelectorAll('[data-do=trPane], [data-do=trLid]')) { b.disabled = true; const t = b.parentNode.querySelector('p') || b.parentNode.nextElementSibling; if (t?.tagName === 'P') t.textContent = 'Tracing needs a mouse. Here, tap a point and move it with the steps.'; }
  }
  function stepSlider(i) { // « and » go a tenth of the way, ‹ and › one step, but never less than half a percent
    const e = i.parentNode.previousElementSibling, lo = +e.min, hi = +e.max, st = +e.step || 1, n = +i.dataset.sl, by = Math.abs(n) > 1 ? Math.max(st, (hi - lo) / 10) : Math.max(st, (hi - lo) / 200); e.value = String(clamp(+e.value + Math.sign(n) * Math.max(st, Math.round(by / st) * st), lo, hi)); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function setBare(on) { bare = on; paint(); tick(); W.refreshInteractive(); }
  panel.addEventListener('focusin', (e) => { if (touchy() && !isBare() && e.target.matches('input[type=text], textarea')) { setBare(true); $('ptitle').textContent = 'Tap again'; } });
  function paint() { paintAll(); if (editing) dressTaps(); }
  function paintAll() {
    if (!editing) return; for (const id of ['ptabs', 'psub', 'pfoot']) $(id).hidden = !!tr; if (tr) { pbody.innerHTML = paintTrace(); place(); return; }
    track = tab === 'camera'; tidyPick(); const rows = ['ptabs', 'psub', 'pfoot'].map((id) => [$(id), $(id).scrollLeft]); place(); const top = pbody.scrollTop, group = groupOf(tab), subs = Object.entries(GROUPS[group][1]); lastIn[group] = tab;
    $('ptabs').innerHTML = Object.entries(GROUPS).map(([g, [t]]) => `<button type="button" data-group="${g}" class="${g === group ? 'on' : ''}">${t}</button>`).join('');
    $('psub').hidden = subs.length < 2; $('psub').innerHTML = subs.length < 2 ? '' : subs.map(([k, t]) => `<button type="button" data-tab="${k}" class="${k === tab ? 'on' : ''}">${t}</button>`).join('');
    $('pfoot').innerHTML = `${undoer()}${but('pop', isOpen() ? 'Close trunk' : 'Open trunk')}${but('preview', 'Preview', preview)}${but('demo', 'Test drive', demo)}`;
    for (const [el, x] of rows) { el.scrollLeft = x; const q = el.id !== 'pfoot' && el.querySelector('.on'); if (q) el.scrollLeft = clamp(x, q.offsetLeft + q.offsetWidth - el.offsetLeft - el.clientWidth + 8, Math.max(0, q.offsetLeft - el.offsetLeft - 8)); }   // on a phone they slide sideways
    pbody.innerHTML = `${bent() ? '<p style="color:#ff9a8c">Hidden: this Photo Mode lens bends the picture. Use the normal lens.</p>' : ''}${note ? `<p style="color:#ffd24a">${esc(note)}</p>` : ''}${curTab() && tab !== 'light' ? todoList() : ''}<div id="pcols">${{ place: paintPlace, poses: paintPoses, anim: paintAnim, limbs: paintLimbs, windows: paintWindows, masks: paintMasks, lid: paintLid, wear: paintWear, light: paintLamp, glass: paintGlass, life: paintLife, save: paintSave, camera: paintCamera }[tab]()}</div>`;
    if ($('text')) $('text').value = text; pbody.scrollTop = top;
  }
  panel.addEventListener('input', (e) => {
    const t = e.target, v = Number(t.value), say = (x) => { t.previousElementSibling.textContent = x; }; if (t.id === 'text') { text = t.value; return; }
    if (t.id === 'bright') { setBright(v); say(pct(bright)); return; }
    if (t.id === 'zoom') { if (view) setZoom(v); say(v.toFixed(3)); return; } if (t.id === 'near') { zooms[kindOf()].near = v; W.setKV('zooms', JSON.stringify(zooms)); say(v.toFixed(2) + ' m'); return; }
    stepKey = [t.id, ...Object.entries(t.dataset).flat(), tab, pick, dot1].join(); if (t.id === 'tint') { set.glass.color = t.value; changed(); return; } if (t.id === 'neoncol') { set.light.neon.color = t.value; changed(); return; } if (t.id === 'lampcol') { set.light.color = t.value; changed(); return; } if (t.dataset.time) { time[t.dataset.time] = v; say(sec(v)); changed(); return; }
    const p = t.dataset.path; if (!p) return; setAny(p, v); say(SAY[t.dataset.say](v)); changed();
  });
  panel.addEventListener('change', () => { try { W.releaseFocus(); } catch { /* not focused */ } });
  function toPose(k) { // back to where he last was in this pose. The first time: seats share their place, the others start at their usual one
    if (k === set.posed) return usePose(k); set.spots[set.posed] = spot(set); const was = set.posed, q = set.spots[k];
    if (q) { Object.assign(set, structuredClone(q)); set.posed = k; return; }
    if (!SEAT.includes(k)) return usePose(k, true); if (SEAT.includes(was)) return usePose(k);
    const seat = SEAT.map((n) => set.spots[n]).find(Boolean); if (!seat) return usePose(k, true); Object.assign(set, structuredClone(seat)); usePose(k);
  }
  function usePose(k, there) { // how he sits, not where: place, size and wheel stay. there: also go where this pose is usually struck
    const o = POSES[k].make(); if (there) set.clip = POSES[k].clip; else if (set.p[1] < -.05 && o.p[1] > .05) mirror(o);          // driving on the right: the other arm goes to the window
    const p = there ? o.p : set.p, f = set.big / o.big; set.p = [...p]; set.turn = o.turn; set.rot = o.rot; set.face = o.face;
    for (const id in LIMBS) { const q = o.limbs[id]; q.p = box3(add(set.p, sub(q.p, o.p), f)); set.limbs[id] = q; }
    if (k === 'stand') { if (there) set.p[2] = HIP * set.big; for (const id of ['fL', 'fR']) set.limbs[id].p[2] = set.p[2] - (HIP - ANKLE) * set.big; }       // legs as long as they are
    if (k === 'sill') { // the arm lies on the lower edge of the window he sits at
      const S = set.p[1] < 0 ? -1 : 1, x = set.p[0] + .30 * set.big; let best = null; for (const q of set.panes) if (q.on && q.kind === 'show' && !q.flat && q.sym !== 'across') for (const a of loops(q)) if (a[0][1] * S > 0) a.forEach((A, i) => { const B = a[(i + 1) % a.length], t = (x - A[0]) / (B[0] - A[0]); if (t >= 0 && t <= 1) { const e = add(A, sub(B, A), t); if (!best || e[2] < best[2]) best = e; } });
      if (best) set.limbs[S > 0 ? 'hL' : 'hR'].p = box3([x, best[1] + S * .13, best[2] + .06]);
    }
    if (k === 'trunk') sit(there);
    set.posed = k;
  }
  function sit(there) { // measured on this avatar's own body, so any build ends up on the car: seat on the lid, knees over the edge, hands on the thighs
    if (!mesh) return; const B = set.big, L1 = len(sub(REST('LowerLeg.L'), REST('UpperLeg.L'))) * B, L2 = len(sub(REST('Foot.L'), REST('LowerLeg.L'))) * B, wide = Math.abs(REST('UpperLeg.L')[1]) * B, was = still, deck = .905, sides = [['hL', 'fL', '.L', -1], ['hR', 'fR', '.R', 1]];   // facing back, the left is on the car's right
    still = true; if (there) set.p = [-2.1 + L1 * .6, 0, deck + .12]; const edge = there ? -2.1 : set.p[0] - L1 * .6;
    const legs = () => { for (const [, f, , y] of sides) { const hip = set.p[2] + (REST('UpperLeg.L')[2] - HIP) * B; set.limbs[f] = limb(box3([set.p[0] - L1 * .98 + (y < 0 ? .015 : -.03), (wide + .035) * y, hip - L1 * .12 - L2 * .97]), { rot: [0, 8, 0] }); } pose(performance.now(), .001); };
    legs(); const seat = (n) => skinned((k) => n.includes(BONES[k].name)); if (there) { const low = Math.min(...seat(['Hips', 'UpperLeg.L', 'UpperLeg.R']).filter((q) => q[0] > edge + .02).map((q) => q[2])); if (Number.isFinite(low)) { set.p[2] += deck - low; legs(); } }
    for (const [h, , s, y] of sides) { // the wrist lies on top of the thigh, the fingers towards the knee
      const A = bonePos('UpperLeg' + s), K = bonePos('LowerLeg' + s), at = add(A, sub(K, A), .5), top = Math.max(at[2] + .03, ...seat(['UpperLeg' + s]).filter((q) => Math.abs(q[0] - at[0]) < .04).map((q) => q[2]));
      set.limbs[h] = limb(box3([at[0], at[1] + y * .01, top + .028 * B]), { curl: 14, swing: 12 });
    }
    pose(performance.now(), .001);
    for (const [h, , s] of sides) { const S = s === '.L' ? 1 : -1, d = unit(sub(bonePos('LowerLeg' + s), bonePos('UpperLeg' + s))), want = swing([0, S, 0], [0, 0, 1], unit(add(d, [0, S * .15, -.12])), [0, 0, 1]); set.limbs[h].rot = angles(qmul(qinv(rot[BI['LowerArm' + s]]), want)).map((x, j) => (j === 1 ? x : x * S)); }
    pose(performance.now(), .001); still = was;
  }
  function skinned(want) { // where the skin of some bones is now, in car space
    const { P, J, Ww } = mesh.skin, out = [], skip = WEAR.filter(([k]) => !set.wear[k] || ['camera', 'bag', 'bands', 'beanie', 'glasses', 'necklace'].includes(k)); for (let i = 0; i < DOOK.n; i++) { if (skip.some((q) => i >= q[2] && i < q[3])) continue;
      let b = 0; for (let j = 1; j < 4; j++) if (Ww[i * 4 + j] > Ww[i * 4 + b]) b = j; if (!want(J[i * 4 + b])) continue; const p = [0, 1, 2].map((k) => DOOK.lo[k] + DOOK.size[k] * P[i * 3 + k] / 65535), q = [0, 0, 0]; let t = 0;
      for (let j = 0; j < 4; j++) { const w = Ww[i * 4 + j], o = J[i * 4 + j] * 12; if (w) { t += w; for (let r = 0; r < 3; r++) q[r] += w * (boneData[o + r * 4] * p[0] + boneData[o + r * 4 + 1] * p[1] + boneData[o + r * 4 + 2] * p[2] + boneData[o + r * 4 + 3]); } } out.push(q.map((x) => x / t)); }
    return out;
  }
  function mirror(o) { const m = (p) => [p[0], -p[1], p[2]], t = (r) => [-r[0], r[1], -r[2]], L = o.limbs, w = (a) => ({ ...a, p: m(a.p), rot: a.rot.map((x) => x) }), r = {}; o.p = m(o.p); o.turn = t(o.turn); o.wheel.p = m(o.wheel.p); o.limbs = { hL: w(L.hR), hR: w(L.hL), fL: w(L.fR), fR: w(L.fL) }; for (const k in o.rot) r[k.replace(/\.([LR])$/, (_, c) => (c === 'L' ? '.R' : '.L'))] = t(o.rot[k]); o.rot = r; }
  function useTrunk(o) { // the lid, its hinge and timing, the opening and the masks, from Trunk Speakers' "Copy this trunk as text"
    const line = (a) => cleanPane({ sym: 'across', kind: 'hide', pts: a.filter((s) => Array.isArray(s?.p)) }).pts, open = line(o.shape); if (open.length < 2) return false;
    set.lidp = lidPane(Array.isArray(o.lidp) && o.lidp.length > 2 ? line(o.lidp) : structuredClone(open), !!o.bend); Object.assign(set.lid, { on: true, lid: lim(o.lid?.lid, 'lid', 55), hx: lim(o.lid?.hx, 'hx', null), hz: lim(o.lid?.hz, 'hz', null) }); if (o.time) cleanTime(o.time);
    set.panes = set.panes.filter((q) => !q.tk); const was = set.panes.find((q) => q.trunk && q.kind === 'show'), hole = { ...TRUNK0(), bend: !!o.bend, pts: withMids(open) }; if (was) Object.assign(was, { sym: 'across', bend: hole.bend, pts: hole.pts }); else if (set.panes.length < PANES) set.panes.push({ ...hole, on: false, tk: true });
    let n = 0; for (const c of Array.isArray(o.covers) ? o.covers : []) if (Array.isArray(c?.pts) && c.pts.length > 1 && set.panes.length < PANES) { n++; set.panes.push(cleanPane({ name: `Trunk ${c.kind === 'bar' ? 'bar' : 'shape'} ${n}`, kind: 'hide', sym: c.pair ? 'pair' : 'one', bar: c.kind === 'bar', w: c.w, trunk: true, tk: true, pts: c.pts })); }
    note = `Took over the lid${n ? ` and ${n} mask${n > 1 ? 's' : ''}` : ''}${o.car && model && o.car !== model ? ` of ${o.car}. This is ${model}, so check the fit` : ''}. The trunk opening is under Windows${was ? '' : ', switched off'}.`; return true;
  }
  panel.addEventListener('click', (e) => {
    const sl = e.target.closest('[data-sl]'); if (sl) { e.preventDefault(); stepSlider(sl); return; }
    if (touchy() && !isBare() && e.target.closest('input[type=color], select')) { e.preventDefault(); setBare(true); $('ptitle').textContent = 'Tap again'; return; }
    const b = e.target.closest('button'); if (!b) return; if (b.dataset.do === 'up' || b.dataset.do === 'down') { pbody.scrollTop += (b.dataset.do === 'up' ? -1 : 1) * Math.max(60, Math.round(pbody.clientHeight * .75)); return; }
    if (b.dataset.do === 'bare') return setBare(!bare); if (b.dataset.do === 'flip') { const [w] = size(); box.x = (box.x ?? w) + box.w / 2 > w / 2 ? 6 : w - box.w - 6; place(); keepBox(); W.refreshInteractive(); return; }
    const d = b.dataset, q = cur(), s = q?.pts[dot1], a = d.do; note = ''; stepKey = '';
    if (d.group || d.tab) { const to = d.tab || lastIn[d.group] || Object.keys(GROUPS[d.group][1])[0]; if (to !== tab) { tab = box.tab = to; dd = ''; traceSays = ''; dot1 = 0; pbody.scrollTop = 0; keepBox(); } }
    else if (d.dd) dd = dd === d.dd ? '' : d.dd; else if (d.surf) { surf = d.surf; dd = ''; } else if (d.step) nudge = +d.step;
    else if (d.nudge) { const r = b.parentElement.querySelector('input'); setAny(d.nudge, clamp(read(d.nudge) + d.by * nudge, +r.min, +r.max)); stepKey = ['nudge', d.nudge, d.by, tab, pick, dot1].join(); }
    else if (d.frame !== undefined || a?.startsWith('anim')) animDo(a, d.frame); else if (d.pose) toPose(d.pose); else if (d.glass) set.glass = cleanGlass(GLASS[d.glass]); else if (a === 'glass0') { W.setKV('glass', JSON.stringify(set.glass)); note = 'Cars you have not set up yet will start with this glass.'; } else if (d.face) set.face = d.face; else if (d.limb) limbNow = d.limb; else if (d.joint) joint = d.joint; else if (d.pick) { pick = +d.pick; dot1 = 0; traceSays = ''; }
    else if (a === 'psmall') { box.small = !box.small; place(); keepBox(); W.refreshInteractive(); return; } else if (a === 'done') return edit(false);
    else if (a === 'undo') { undo(); meshes(); paint(); buildGrabs(); return; }
    else if (a === 'trPane') return startTrace('pane'); else if (a === 'trLid') return startTrace('lid'); else if (tr && a === 'trAim') { tr.aim = !tr.aim; tr.note = ''; } else if (tr && a === 'trNext') trNext(); else if (tr && a === 'trUndo') trUndo(); else if (tr && a === 'trSkip') { tr.shut.push(null); if (tr.shut.length === tr.hits.length) endLid(); } else if (tr && a === 'trEnd') endLid(); else if (a === 'trStop') stopTrace();
    else if (d.zoomby) { const by = +d.by; if (d.zoomby === 'zoom') { if (view) setZoom(clamp(zoomBy() + by * .005, .5, 2.5)); } else { const z = zooms[kindOf()]; z.near = clamp((z.near || 0) + by * .02, -2, 2); W.setKV('zooms', JSON.stringify(zooms)); } }
    else if (a === 'zoomuse') { let o = null; try { o = JSON.parse(text); } catch { /* not a copy */ } const st = o?.state, k = !o ? '' : st?.photo || o.camera === 'photo' ? 'photo' : filming(st) ? 'free' : 'drive'; if (!(o?.zoom >= .5 && o.zoom <= 2.5) || !view) note = 'Those are not camera numbers.'; else if (k !== kindOf()) note = 'Those numbers are from another kind of camera. Use the same one here.'; else { zooms[k].near = Math.abs(o.near) <= 2 ? +o.near : 0; setZoom(o.zoom); text = ''; note = 'Done.'; } }
    else if (a === 'zoom0') { zooms[kindOf()] = { by: 1, near: 0 }; W.setKV('zooms', JSON.stringify(zooms)); } else if (a === 'numbers') { W.copyText(numbers()); b.textContent = 'Copied'; return; }
    else if (d.light) { const p = LIGHTS[d.light], l = set.light; l.setup = d.light; if (p.around !== undefined) { l.around = p.around; l.height = p.height; } l.color = ''; if (isLit() && !set.panes.some((x) => x.kind === 'shade') && set.clip === 'free') usualShades(); } else if (d.shade) addShade(d.shade); else if (a === 'shades') usualShades(); else if (a === 'through') set.light.through = !set.light.through; else if (a === 'lampcol0') set.light.color = ''; else if (a === 'caston') set.light.cast.on = !set.light.cast.on; else if (a === 'cast0') Object.assign(set.light.cast, { x: 0, y: 0, z: 0 });
    else if (a === 'lightcopy') { W.copyText(JSON.stringify({ nfsu2light: 1, light: set.light })); b.textContent = 'Copied'; return; } else if (a === 'lightuse') { let o = null; try { o = JSON.parse(text); } catch { /* not a copy */ } if (o?.light && typeof o.light === 'object') { set.light = cleanLight(o.light); text = ''; note = 'Done.'; } else note = 'That is not a copied light.'; }
    else if (a === 'bright0') setBright(100); else if (a === 'neonon') set.light.neon.on = !set.light.neon.on; else if (a === 'neoncol0') set.light.neon.color = ''; else if (a === 'neonspot') set.light.neon.auto = true; else if (a === 'light0') { W.setKV('light', JSON.stringify(set.light)); note = 'Cars you have not set up yet will start with this light.'; } else if (d.nods) { nods = d.nods; W.setKV('nods', nods); } else if (d.wear) dress(d.wear); else if (d.outfit) outfit(+d.outfit); else if (a === 'wearnone') for (const k in set.wear) set.wear[k] = false; else if (a === 'wear0') { W.setKV('wear', JSON.stringify(set.wear)); note = 'Cars you have not set up yet will start with these clothes.'; } else if (a === 'flip') mirror(set); else if (a === 'there') usePose(set.posed, true); else if (a === 'show') set.on = !set.on; else if (a === 'demo') demo = !demo; else if (a === 'preview') preview = !preview; else if (a === 'track') track = !track; else if (a === 'still') still = !still; else if (a === 'pop') setPop(!isOpen());
    else if (a === 'wheel') set.wheel.on = !set.wheel.on; else if (a === 'onwheel') { set.limbs[limbNow].on = 'wheel'; set.limbs[limbNow].curl = Math.max(set.limbs[limbNow].curl, 55); } else if (a === 'offwheel') { const o = set.limbs[limbNow]; if (o.on === 'wheel') { o.p = [...bonePos('Hand' + side(LIMBS[limbNow][1]))]; o.on = 'free'; o.curl = 25; } }
    else if (a === 'zero') delete set.rot[joint]; else if (a === 'panes' || a === 'free') set.clip = a; else if (a === 'addhide' || a === 'addshow') addKind = a.slice(3); else if (['window', 'area', 'bar'].includes(a)) newShape(a); else if (a === 'wing') wing();
    else if (a === 'trunk') { if (room()) addPane(TRUNK0()); } else if (a === 'panes0') { set.panes = [...PANES0(), ...set.panes.filter((x) => pageOf(x) !== 'windows')].slice(0, PANES); pick = 0; dot1 = 0; }
    else if (a === 'lidon' || a === 'lidalways') { const k = a.slice(3); set.lid[k] = !set.lid[k]; } else if (a === 'lid0') { set.lidp = LIDP0(); set.lid = { ...LID0 }; dot1 = 0; traceSays = ''; } else if (a === 'hinge0') set.lid.hx = set.lid.hz = null; else if (a === 'soft') time.soft = !time.soft;
    else if (q && a === 'paneon') q.on = !q.on; else if (q && a === 'flatkind') q.kind = q.kind === 'show' ? 'hide' : 'show'; else if (q && a === 'strunk') q.trunk = !q.trunk; else if (q && a === 'ride') q.ride = !q.ride;
    else if (q && ['sone', 'spair', 'sacross'].includes(a)) { q.sym = a.slice(1); if (q.sym === 'one' && !q.bar && q.pts.length < 3) q.sym = 'across'; if (q.sym !== 'across') for (const x of q.pts) { delete x.mid; delete x.auto; } else if (q.pts.reduce((t, x) => t + x.p[1], 0) < 0) for (const x of q.pts) { x.p = flip(x.p); x.rays = x.rays.map(flipRay); } }
    else if (q && a === 'bend') { q.bend = !q.bend; if (q.bend && q.sym === 'across' && !q.flat && !q.bar) { const n = q.pts.length; q.pts = withMids(q.pts); if (q.pts.length > n) dot1++; } } else if (s && a === 'sharp') { if (s.sharp) delete s.sharp; else s.sharp = true; } else if (s && a === 'forget') s.rays = [];
    else if (s && a === 'ptdrop' && q.pts.length > PTMIN(q) && !s.mid) { q.pts.splice(dot1, 1); dot1 = Math.max(0, dot1 - 1); } else if (q && a === 'panedrop') { set.panes.splice(pick, 1); pick = -1; dot1 = 0; } else if (q && a === 'panecopy') { if (room()) { const c = structuredClone(q), n = nameNew(q.name.replace(/ \d+$/, '')); delete c.tk; c.name = n; moveShape(c, q.flat ? [.03, .03, 0] : [0, 0, .05]); for (const x of c.pts) x.rays = []; addPane(c); } }
    else if (a === 'copy') { W.copyText(JSON.stringify({ dook: 1, car: model, ...set, time, ...Object.fromEntries([['panes', set.panes], ['lidp', [set.lidp]]].map(([k, l]) => [k, l.map((x) => ({ ...x, pts: x.pts.map(({ rays, ...r }) => ({ ...r, p: r.p.map((v) => +v.toFixed(4)) })) }))]).map(([k, l]) => [k, k === 'lidp' ? l[0] : l])) })); b.textContent = 'Copied'; return; }
    else if (['useall', 'usepose', 'useclip', 'usetrunk'].includes(a)) { let o = null; try { o = JSON.parse(text); } catch { /* not a copy */ }
      if (o && !o.dook && Array.isArray(o.shape) && Array.isArray(o.speakers)) { if (useTrunk(o)) text = ''; else note = 'There is no trunk shape in that text.'; } else if (a === 'usetrunk') note = 'That is not a trunk copied from Trunk Speakers.'; else if (!o?.dook) note = 'That is not a copied setup.';
      else { const c = cleanSet(o), masks = { panes: c.panes, clip: c.clip, glass: c.glass, ...(o.lidp ? { lid: c.lid, lidp: c.lidp } : { lid: set.lid, lidp: set.lidp }) }; set = a === 'useall' ? { ...c, ...masks } : a === 'usepose' ? { ...c, panes: set.panes, clip: set.clip, glass: set.glass, light: set.light, wear: set.wear, lid: set.lid, lidp: set.lidp } : { ...set, ...masks }; pick = 0; dot1 = 0; text = ''; note = 'Done.'; } }
    else if (a === 'reset') { set = fresh(); pick = 0; dot1 = 0; }
    tidyPick(); meshes(); changed(); paint(); buildGrabs(); if (d.pick || d.shade || ['window', 'area', 'bar', 'wing', 'trunk', 'panecopy'].includes(a)) { const el = $('openPart'); if (el) pbody.scrollTop += el.getBoundingClientRect().top - pbody.getBoundingClientRect().top - 8; }   // what was opened comes into view
  });
  function setPop(on) { forced = on; W.carLooks.set('self', { showoff: on === null ? null : { trunk: on } }); }
  // ---- One small round button on the screen, for phones: no keys there. A tap opens it up into its options. It starts right below the trunk widget's
  const quick = $('quick'), spotQ = { x: 0, y: null }; let slow = true, pull = null, foldAt = 0, movedAt = -1e9, eatTill = 0; try { const q = JSON.parse(W.getKV('button') || 'null'); if (q && Number.isFinite(q.x) && Number.isFinite(q.y)) { spotQ.x = clamp(q.x); spotQ.y = clamp(q.y); } } catch { /* the first place */ }
  function placeQuick() { // the round part stays where it is; the options come out on the side with room
    const [w, h] = size(), right = spotQ.x > .5, room = Math.max(1, h - 50); spotQ.y ??= clamp((Math.max(0, h - 50) * .36 + 48) / room); const x = 5 + spotQ.x * Math.max(0, w - 50), y = 5 + spotQ.y * Math.max(0, h - 50), put = (k, v) => { if (quick.style[k] !== v) quick.style[k] = v; };
    quick.classList.toggle('right', right); put('left', right ? 'auto' : Math.round(x) + 'px'); put('right', right ? Math.round(w - 40 - x) + 'px' : 'auto'); put('top', Math.round(y) + 'px');
  }
  function unfold(on) { quick.classList.toggle('open', on); foldAt = on ? performance.now() + 6000 : 0; placeQuick(); W.refreshInteractive(); }
  function showQuick() {
    const s = car?.state, v = Math.abs(car?.speed || 0); slow = slow ? v < 4 : v < 1.5;
    const on = !editing && cfg.buttons !== 'never' && (cfg.buttons === 'always' || touchy()) && !!car?.car && !!s?.world && !s.menu && !s.race && !s.cutscene && !s.hudHidden && !filming(s) && (slow || !!pull);
    if (quick.hidden === on) { quick.hidden = !on; quick.toggleAttribute('data-widget-interactive', on); pull = null; unfold(false); } if (!on) return; if (foldAt && performance.now() > foldAt) unfold(false);
    const b = quick.querySelector('[data-q=show]'), t = set.on ? 'Hide' : 'Show'; if (b.textContent !== t) b.textContent = t; if (!pull?.moved) placeQuick();
  }
  quick.addEventListener('pointerdown', (e) => { if (e.button) return; pull = { id: e.pointerId, px: e.clientX, py: e.clientY, x: spotQ.x, y: spotQ.y, moved: false }; });
  quick.addEventListener('pointermove', (e) => {
    if (!pull || e.pointerId !== pull.id) return; const dx = e.clientX - pull.px, dy = e.clientY - pull.py; if (!pull.moved) { if (Math.hypot(dx, dy) < 10) return; pull.moved = true; unfold(false); try { quick.setPointerCapture(e.pointerId); } catch { /* already up */ } }
    const [w, h] = size(); spotQ.x = clamp(pull.x + dx / Math.max(1, w - 50)); spotQ.y = clamp(pull.y + dy / Math.max(1, h - 50)); placeQuick(); const now = performance.now(); if (now - movedAt > 60) { movedAt = now; W.refreshInteractive(); }
  });
  for (const n of ['pointerup', 'pointercancel']) quick.addEventListener(n, (e) => { if (!pull || e.pointerId !== pull.id) return; const m = pull.moved; pull = null; if (m) { movedAt = performance.now(); W.setKV('button', JSON.stringify(spotQ)); W.refreshInteractive(); W.releaseFocus(); } else if (n === 'pointerup') { tapQuick(e); eatTill = performance.now() + 450; } });
  document.addEventListener('click', (e) => { if (e.isTrusted && performance.now() < eatTill) { eatTill = 0; e.stopPropagation(); e.preventDefault(); } }, true);   // the click that follows a touch already answered
  quick.addEventListener('click', tapQuick);                                 // taps the game passes on come as a click and nothing else
  function tapQuick(e) {
    const at = e.target.closest('[data-q]')?.dataset.q; if (!at || performance.now() - movedAt < 350) return;
    if (at === 'main') unfold(!quick.classList.contains('open')); else { unfold(false); if (at === 'menu') { edit(true); return; } set.on = !set.on; changed(); showQuick(); } W.releaseFocus();
  }
  setInterval(() => { try { showQuick(); } catch { /* next time */ } }, 200);
  function edit(on) { editing = on; bare = false; showQuick(); panel.hidden = !on; $('lines').toggleAttribute('hidden', !on); if (!on) { stopTrace(); traceSays = ''; demo = false; preview = false; track = false; if (forced !== null) setPop(null); save(); W.releaseFocus(); } paint(); buildGrabs(); W.refreshInteractive(); }

  // ---- Every frame ----
  let last = 0, broken = false, saidAt = 0, streetWas = ''; const filming = (st) => !!(st && (st.photo || st.drone || st.skate || st.replay)), bent = () => !!car?.mode?.photo?.on && ['fisheye', 'planet'].includes(car.mode.photo.lens);   // these lenses bend the picture, flat matrices can't follow
  function tick() {
    const now = performance.now(), dt = clamp((now - last) / 1000, .001, .1); last = now; if (saveAt && now > saveAt) save(); const st = view?.state, open = isOpen();
    if (open !== wasOpen) { if (wasOpen === null) swingT = +open; else flipAt = now; wasOpen = open; if (editing && !grip && !panel.contains(document.activeElement)) paint(); } if (now - flipAt >= time.wait * 1000) swingT = clamp(swingT + (open ? dt / time.open : -dt / time.close));
    const usable = gl && mesh && !gl.isContextLost() && now3 && now - viewAt < 400 && st?.world && (!st.menu || filming(st)) && !st.cutscene && !bent() && !['cockpit', 'hood', 'bumper'].includes(view.camera) && view.carWorld.some((x) => x), show = usable && (set.on || editing) && !tr && !isBare();
    TEMPO.step(clamp((now - stepAt) / 1000, .001, 2), (now - heardAt) / 1000); stepAt = now; if (demo) { const b = now / 500, k = Math.exp(-(b % 1) * 7); heard = now; hear([k, k, .7 * Math.exp(-((b + .5) % 1) * 6), .3 * k, 0, 0, 0, 0], dt); } else if (now - heard > 250) for (const b of bands) b.env *= Math.exp(-dt / .15);
    if (editing && tab === 'light' && isReal() && $('street') && now - saidAt > 500) { saidAt = now; const t = streetSays(); if (t !== streetWas) $('street').outerHTML = streetWas = t; }
    if (show) { shown(true); feel(view.carWorld, now, dt); askLight(now); easeLight(now, dt); easeStreet(now, dt); easeNeon(now, dt); acting(now, () => { face(now, dt); pose(now, dt); cloth(dt); draw(); }); } else { shown(false); clear(); }
    if (editing) { $('lines').toggleAttribute('hidden', !usable || isBare() || preview && !track && !tr); if (usable) { lines(); if (!grip) moveGrabs(now); else { const c = grip.g.screen(); if (c && Number.isFinite(c[0])) { grip.g.el.style.left = c[0] + 'px'; grip.g.el.style.top = c[1] + 'px'; } } } }
  }
  const safe = (f) => (...a) => { try { f(...a); } catch (e) { if (!broken) { broken = true; console.error(NAME + ': ' + (e?.stack || e)); } } };
  // The game's own camera numbers are right as they are. Up to 0.4 Photo Mode was zoomed 1.21 times, which was wrong: gone, also where it
  // was saved without anyone choosing it. keep = zoom times tan(half the photo angle)
  const kindOf = () => (view?.state?.photo || view?.camera === 'photo' ? 'photo' : filming(view?.state) ? 'free' : 'drive'), halfTan = () => { const a = car?.mode?.photo?.on ? +car.mode.photo.fov : 0; return a > 4 && a < 176 ? Math.tan(a * Math.PI / 360) : 0; };
  const zooms = { photo: { by: 1 }, free: { by: 1 }, drive: { by: 1 } }; try { const q = JSON.parse(W.getKV('zooms') || '{}'); for (const k in zooms) if (q[k]?.by >= .5 && q[k].by <= 2.5) zooms[k] = { by: k === 'photo' && q[k].by === 1.21 && !(q[k].keep > 0) ? 1 : +q[k].by, keep: q[k].keep > 0 && Number.isFinite(q[k].keep) ? q[k].keep : 0, near: Math.abs(q[k].near) <= 3 ? +q[k].near : 0 }; } catch { /* as measured */ }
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
  W.on('hotkey', safe((id) => { if (id === 'place') edit(!editing); else if (id === 'toggle') { set.on = !set.on; changed(); paint(); } else if (id === 'anim') play(!playing); })); W.on('action', safe((id) => { if (id === 'placeNow') edit(true); }));
})();
