/*!
 * Upper Limb AR. Created by Mahmoud Elhawary & Salma Elhawary. Copyright (c) 2026 Mahmoud Elhawary & Salma Elhawary. All rights reserved.
 * Copying, changing or republishing this app without written permission is not allowed. See LICENSE.txt.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import * as reader from './reader.js';
import { unlocked, activate, load, loadJson } from './licence.js';

const $ = id => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- models ----------
// Mesh files use body axes: +x = the person's left, -y = front, +z = up, in mm.
// scenes.json lists, for each page, its figures: parts (name, colour, opacity), labels, view and moving joints.
async function inflate(buffer) {
  if (self.DecompressionStream) return new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer();
  const out = (await import('./fflate.js')).unzlibSync(new Uint8Array(buffer)); // older phones
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.length);
}
let PAGES = [], index = {}, bin = null;
const geo = new Map(), RAD = Math.PI / 180;
const CHAPTERS = ['Anatomical terms', 'Muscles of the shoulder and pectoral regions', 'The axilla and brachial plexus', 'Bones of the upper limb', 'Muscles and nerves of the arm',
  'Front of the forearm and the cubital fossa', 'Back of the forearm', 'Joints: shoulder, elbow and wrist', 'The hand'];
function geometry(name) {
  let g = geo.get(name);
  if (!g) {
    const [at, nv, nf] = index[name];
    g = new THREE.BufferGeometry();
    // Stored as differences: all x, then y, then z in 0.1 mm, then the triangles; low bytes first, then high bytes.
    const position = new Float32Array(nv * 3), triangles = new Uint16Array(nf * 3);
    const lo = new Uint8Array(bin, at, nv * 6), hi = lo.subarray(nv * 3);
    for (let a = 0, i = 0; a < 3; a++) for (let k = 0, v = 0; k < nv; k++, i++) { v = v + (lo[i] | hi[i] << 8) << 16 >> 16; position[k * 3 + a] = v / 10; }
    const lo2 = new Uint8Array(bin, at + nv * 6, nf * 6), hi2 = lo2.subarray(nf * 3);
    for (let i = 0, v = 0; i < triangles.length; i++) { v = v + (lo2[i] | hi2[i] << 8) & 65535; triangles[i] = v; }
    g.setAttribute('position', new THREE.BufferAttribute(position, 3));
    g.setIndex(new THREE.BufferAttribute(triangles, 1));
    g.computeVertexNormals(); g.computeBoundingBox();
    geo.set(name, g);
  }
  return g;
}

function viewMatrix({ view: [r, u, t], mirror }) {
  const m = new THREE.Matrix4().set(...r, 0, ...u, 0, ...t, 0, 0, 0, 0, 1);
  return mirror ? new THREE.Matrix4().makeScale(-1, 1, 1).multiply(m) : m;
}

// A model is outer (free to place) > spin (turned by the finger) > body (body axes) > joints > meshes.
// It is centred on its middle and 1 unit = 1 mm.
function makeModel(fig) {
  const spin = new THREE.Group(), outer = new THREE.Group(), body = new THREE.Group(), vm = viewMatrix(fig), box = new THREE.Box3(), at = new THREE.Vector3();
  const joints = new Map(), home = new Map(), meshes = new Map();
  for (const [id, j] of Object.entries(fig.joints || {})) {
    const g = new THREE.Group(), up = joints.get(j.parent);
    const rest = new THREE.Vector3(...j.pivot); if (up) rest.sub(up.pivot);
    g.position.copy(rest); (up ? up.group : body).add(g);
    const a = j.axis && new THREE.Vector3(...j.axis);
    const keys = j.keys.map(([text, x, y = 0, z = 0, tx = 0, ty = 0, tz = 0]) => ({ text, move: new THREE.Vector3(tx, ty, tz),
      q: a ? new THREE.Quaternion().setFromAxisAngle(a, x * RAD) : new THREE.Quaternion().setFromEuler(new THREE.Euler(x * RAD, y * RAD, z * RAD)) }));
    const joint = { group: g, rest, pivot: new THREE.Vector3(...j.pivot), keys };
    joints.set(id, joint); j.parts.forEach(p => home.set(p, joint));
  }
  for (const [name, colour, opacity] of fig.parts) {
    const g = geometry(name), clear = opacity < 1, joint = home.get(name);
    const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: parseInt(colour, 16), roughness: .62, metalness: 0, transparent: clear, opacity, depthWrite: !clear, side: THREE.DoubleSide }));
    if (clear) mesh.renderOrder = 1;
    if (joint) mesh.position.copy(joint.pivot).negate();
    (joint ? joint.group : body).add(mesh); meshes.set(name, mesh);
    for (let i = 0; i < 8; i++) box.expandByPoint(at.set(...['x', 'y', 'z'].map((k, n) => g.boundingBox[i >> n & 1 ? 'max' : 'min'][k])).applyMatrix4(vm));
  }
  const mid = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  const points = fig.labels.map(([name, part, x, y, z, note, nx, ny, nz]) => ({ name, part, note, node: meshes.get(part), pos: new THREE.Vector3(x, y, z), normal: nx === undefined ? null : new THREE.Vector3(nx, ny, nz) }));
  body.matrixAutoUpdate = false; body.matrix.copy(vm).premultiply(new THREE.Matrix4().makeTranslation(-mid.x, -mid.y, -mid.z));
  spin.add(body); outer.add(spin);
  return { fig, outer, spin, points, size, meshes, joints: [...joints.values()], length: Math.max(size.x, size.y), goal: new THREE.Quaternion(), zoom: 1 };
}

// Joints run through their poses in a loop: hold a pose, then ease to the next one.
const HOLD = 1500, EASE = 900;
let clock = 0, playing = !calm, last = 0;
function animate(m, now) {
  if (playing) clock += Math.min(now - last, 100);
  last = now;
  const first = m?.joints[0];
  $('motion').hidden = !first;
  if (!first) return;
  const n = first.keys.length, at = clock / (HOLD + EASE), i = Math.floor(at) % n, t = Math.max(0, ((at % 1) * (HOLD + EASE) - HOLD) / EASE), e = t * t * (3 - 2 * t);
  for (const j of m.joints) {
    const a = j.keys[i], b = j.keys[(i + 1) % n];
    j.group.quaternion.slerpQuaternions(a.q, b.q, e);
    j.group.position.lerpVectors(a.move, b.move, e).add(j.rest);
  }
  const text = first.keys[e > .5 ? (i + 1) % n : i].text;
  if ($('motion').textContent !== text) $('motion').textContent = text;
}
function play(on) { playing = on; $('play').textContent = on ? 'Pause' : 'Play'; }

function light(scene) {
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7a66, 1.5));
  const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(-1, 1.4, 2); scene.add(key);
  const back = new THREE.DirectionalLight(0xbfd8ff, .9); back.position.set(1.5, -.5, -1.5); scene.add(back);
}

// ---------- labels: two columns at the sides, joined to the bone by lines ----------
const labelEls = new Map();
let showLabels = true, picked = null;
function clearLabels() { labelEls.forEach(e => { e.b.remove(); e.l.remove(); e.c.remove(); }); labelEls.clear(); }
function labelFor(name) {
  let e = labelEls.get(name);
  if (!e) {
    const b = document.createElement('button'), ns = 'http://www.w3.org/2000/svg';
    b.textContent = name; b.onclick = () => pick(name);
    const l = document.createElementNS(ns, 'line'), c = document.createElementNS(ns, 'circle'); c.setAttribute('r', 4);
    $('labels').append(b); $('lines').append(l, c);
    e = { b, l, c, side: 0 }; e.w = b.offsetWidth; e.h = b.offsetHeight;
    labelEls.set(name, e);
  }
  return e;
}
let glow = null;
function pick(name) {
  picked = picked === name ? null : name;
  glow?.material.emissive.setHex(0); glow = null;
  const p = picked && active()?.points.find(p => p.name === picked);
  $('note').hidden = !p;
  if (!p) return;
  if (active().meshes.size > 1) { glow = p.node; glow.material.emissive.setHex(0x5a1408); }
  $('nName').textContent = p.name;
  const row = (head, text) => { const e = document.createElement('p'); if (head) { const b = document.createElement('b'); b.textContent = head + ': '; e.append(b); } e.append(text); return e; };
  $('nText').replaceChildren(...(Array.isArray(p.note) ? p.note.map(([h, t]) => row(h, t)) : p.note ? [row('', p.note)] : []));
}
const v = new THREE.Vector3(), n = new THREE.Vector3(), toEye = new THREE.Vector3(), q = new THREE.Quaternion();
function drawLabels(models, camera) {
  const W = $('stage').clientWidth, H = $('stage').clientHeight, seen = [];
  if (showLabels) for (const m of models) {
    m.outer.updateWorldMatrix(true, true);
    for (const p of m.points) {
      v.copy(p.pos).applyMatrix4(p.node.matrixWorld);
      if (p.normal) {
        n.copy(p.normal).transformDirection(p.node.matrixWorld);
        toEye.setFromMatrixPosition(camera.matrixWorld).sub(v).normalize();
        if (n.dot(toEye) < .12) continue;
      }
      v.project(camera);
      if (v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) continue;
      seen.push({ e: labelFor(p.name), name: p.name, x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H });
    }
  }
  const shown = new Set(seen.map(s => s.e));
  labelEls.forEach(e => { const d = shown.has(e) ? '' : 'none'; e.b.style.display = e.l.style.display = e.c.style.display = d; if (d) e.side = 0; });
  if (!seen.length) return;
  // Points left of the bone's own axis (a line fitted through them) get their label on the left.
  const mx = seen.reduce((t, s) => t + s.x, 0) / seen.length, my = seen.reduce((t, s) => t + s.y, 0) / seen.length;
  const lean = Math.max(-.6, Math.min(.6, seen.reduce((t, s) => t + (s.x - mx) * (s.y - my), 0) / (seen.reduce((t, s) => t + (s.y - my) ** 2, 0) || 1)));
  for (const s of seen) { const off = s.x - mx - lean * (s.y - my); if (!s.e.side || Math.abs(off) > 14) s.e.side = off < 0 ? -1 : 1; }
  const top = 78, bottom = H - $('stage').querySelector('.dock').offsetHeight - 8;
  for (const side of [-1, 1]) {
    const col = seen.filter(s => s.e.side === side).sort((a, b) => a.y - b.y);
    let y = top;
    for (const s of col) { s.top = Math.max(y, s.y - s.e.h / 2); y = s.top + s.e.h + 6; }
    let limit = bottom;
    for (const s of col.slice().reverse()) { s.top = Math.min(s.top, limit - s.e.h); limit = s.top - 6; }
    // Keep the columns near the bone on wide screens.
    const edge = side < 0 ? Math.max(8, Math.min(...seen.map(s => s.x)) - 190) : Math.min(W - 8, Math.max(...seen.map(s => s.x)) + 190);
    for (const s of col) {
      const e = s.e, x = side < 0 ? edge : edge - e.w;
      e.b.style.transform = `translate(${x}px,${s.top}px)`;
      e.b.classList.toggle('on', s.name === picked);
      e.l.setAttribute('x1', side < 0 ? x + e.w : x); e.l.setAttribute('y1', s.top + e.h / 2);
      e.l.setAttribute('x2', s.x); e.l.setAttribute('y2', s.y);
      e.c.setAttribute('cx', s.x); e.c.setAttribute('cy', s.y);
    }
  }
}

// ---------- the figure in use (a page can have two) ----------
const active = () => { const s = viewer || ar; return s?.models[s.at] || null; };
function choose(at) {
  const s = viewer || ar; if (!s) return;
  if (picked) pick(picked);
  s.at = at; clock = 0; clearLabels();
  const m = active(), other = s.models[at + 1] || s.models[0];
  $('figure').hidden = s.models.length < 2; $('figure').textContent = 'Fig. ' + other.fig.fig.replace(/[a-z]$/, '');
  if (s.models.length > 1 && other.fig.fig.replace(/[a-z]$/, '') === m.fig.fig.replace(/[a-z]$/, '')) $('figure').textContent = 'Next part';
  $('play').hidden = !m.joints.length;
  setTitle(m.fig, s.page);
  s.show?.();
}

// ---------- 3D viewer without a camera ----------
let viewer = null;
function openViewer(page, first = 0) {
  closeAll();
  openStage(false);
  const canvas = $('viewCanvas'); canvas.hidden = false;
  const renderer = viewRenderer ||= new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  const scene = new THREE.Scene(); light(scene);
  const models = page.models.map(makeModel); let model = models[0];
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 9000), orbit = new OrbitControls(camera, canvas);
  orbit.enablePan = false; orbit.enableDamping = !calm;
  const fit = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight, t = Math.tan(Math.PI / 12);
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    // Leave the sides free for the label columns and the bottom for the note.
    const free = Math.max(.42, 1 - 250 / w), d = Math.max(model.size.y / (model.joints.length ? .5 : .66) / (2 * t), model.size.x / free / (2 * t * camera.aspect)) + model.size.z / 2;
    camera.position.setLength(d); orbit.minDistance = d * .3; orbit.maxDistance = d * 1.6;
  };
  addEventListener('resize', fit);
  let raf = 0;
  const frame = now => { raf = requestAnimationFrame(frame); animate(model, now); turn(model); orbit.update(); renderer.render(scene, camera); drawLabels([model], camera); };
  viewer = { page, models, at: 0, show() { scene.remove(model.outer); model = active(); reset(model); scene.add(model.outer); camera.position.set(0, 0, 1); fit(); }, stop() { cancelAnimationFrame(raf); removeEventListener('resize', fit); orbit.dispose(); canvas.hidden = true; } };
  $('room').hidden = !navigator.mediaDevices;
  choose(first); frame(performance.now());
}
let viewRenderer = null;

// Each bone eases towards the pose that the fingers and buttons ask for.
const Z = new THREE.Vector3(0, 0, 1), step = new THREE.Quaternion(), axis = new THREE.Vector3();
function rotate(m, x, y, z, angle) {
  axis.set(x, y, z).applyAxisAngle(Z, -m.outer.rotation.z); // the bone may lie tilted on the page
  m.goal.premultiply(step.setFromAxisAngle(axis, angle));
}
function turn(m) {
  if (calm) m.spin.quaternion.copy(m.goal); else m.spin.quaternion.slerp(m.goal, .25);
  m.spin.scale.setScalar(m.zoom);
}
function reset(m) { m.goal.identity(); m.zoom = 1; }

// ---------- AR ----------
// The page itself is the marker. recog.js compares what the camera sees with every page and names the page;
// then only that page's tracking data is handed to MindAR.
const CROP = [72, 76, 683, 1010]; // the part of a page (100 dpi) used as the marker
const MARGIN = .01;
let ar = null, finder = null, features = null, tracks = null;

async function table(file) {
  const buffer = await inflate(await load(file)), size = new DataView(buffer).getUint32(0, true);
  return { head: JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size))), body: buffer.slice(4 + size) };
}
function startFinder() {
  return finder ||= (async () => {
    [features, tracks] = await Promise.all([table('./recog.bin'), table('./tracks.bin')]);
    const worker = new Worker('./recog.js');
    let answer = null;
    await new Promise((done, fail) => { worker.onerror = fail; worker.onmessage = done; worker.postMessage(features); });
    worker.onmessage = ({ data }) => answer(data);
    let queue = Promise.resolve();
    return { reset: () => worker.postMessage({ reset: true }), ask: (points, K) => queue = queue.then(() => new Promise(r => { answer = r; worker.postMessage({ points, K }); })) };
  })().catch(e => { finder = null; throw e; });
}
// Puts one page's data in the form that MindAR's compiler would give.
const made = new Map();
function targetFor(number) {
  if (made.has(number)) return made.get(number);
  const half = new Uint16Array(features.body), words = new Uint32Array(features.body);
  let at = 0, page;
  for (const p of features.head) { if (p[0] === number) { page = p; break; } at += p[1].reduce((a, b) => a + b); }
  const lists = page[1].map((count, l) => Array.from({ length: count }, () => {
    const h = at * 46, w = at++ * 23 + 2, s = page[2][l % 3][0];
    return { maxima: l < 3, x: half[h] / 16 * s - .5, y: half[h + 1] / 16 * s - .5, scale: half[h + 2] / 64 * s, angle: (half[h + 3] << 16 >> 16) / 5000, descriptors: words.slice(w, w + 21) };
  }));
  const flat = points => ({ rootNode: { leaf: true, centerPointIndex: null, pointIndexes: points.map((_, i) => i) } });
  const matchingData = page[2].map(([scale, width, height], i) => ({ scale, width, height, maximaPoints: lists[i], minimaPoints: lists[i + 3], maximaPointsCluster: flat(lists[i]), minimaPointsCluster: flat(lists[i + 3]) }));
  let from = 0, track;
  for (const t of tracks.head) { if (t[0] === number) { track = t; break; } from += t[2] * t[3]; }
  const [, scale, width, height, points] = track, data = new Uint8Array(tracks.body.slice(from, from + width * height));
  for (let i = width; i < data.length; i++) data[i] += data[i - width]; // rows are stored as differences
  const image = { scale, width, height, points: points.map(([x, y]) => ({ x, y })), data };
  const target = { targetImage: { width: CROP[2], height: CROP[3] }, matchingData, trackingData: [image, image] };
  made.set(number, target); return target;
}

async function openCamera() {
  closeAll();
  openStage(true);
  say('Starting the camera…');
  const session = ar = { models: [], at: 0, page: null, pinned: false, helped: false, found: false, show() {}, stop() {} };
  let mind;
  try {
    // Ask first, to get a clear reason if the camera is refused.
    const probe = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    probe.getTracks().forEach(t => t.stop());
    if (ar !== session) return;
    say('Getting the pages ready… the first time takes a little longer');
    const [{ MindARThree }, find] = await Promise.all([import('./mindar-image-three.prod.js'), startFinder()]);
    if (ar !== session) return;
    find.reset();
    mind = new MindARThree({ container: $('ar'), imageTargetSrc: [targetFor(64)], maxTrack: 1, uiLoading: 'no', uiScanning: 'no', uiError: 'no', filterMinCF: .0005, filterBeta: 1000, warmupTolerance: 3, missTolerance: 10 });
    light(mind.scene);
    const anchor = mind.addAnchor(0), holder = new THREE.Group();
    // The models sit in a holder of their own, so they stay on screen when the page is lost.
    holder.matrixAutoUpdate = false; holder.visible = false; mind.scene.add(holder);
    let loaded = 64;
    const scanning = () => say('Point the camera at a page with a figure and keep the whole page in view');

    function place(number) {
      const page = PAGES.find(p => p.page === number), [cx, cy, cw, ch] = CROP;
      holder.clear();
      session.page = page;
      session.models = page.models.map(fig => {
        const m = makeModel(fig), [bx, by, bw, bh] = fig.box;
        let x = bx + bw / 2, y = by + bh / 2, size = Math.min(bw / m.size.x, bh / m.size.y) * 1.08;
        if (fig.place) { const [px, py, len, tilt] = fig.place; x = px; y = py; size = len * 1.15 / m.length; m.outer.rotation.z = tilt * RAD; }
        m.outer.scale.setScalar(size / cw);
        m.outer.position.set((x - cx) / cw - .5, (ch / 2 - (y - cy)) / cw, m.size.z * size / cw * .5 + MARGIN);
        holder.add(m.outer);
        return m;
      });
      holder.visible = true;
      $('flip').hidden = $('pin').hidden = false;
      choose(0);
    }
    // Held in front, only the figure in use is shown, centred.
    session.show = () => {
      const m = active(); if (!m) return;
      session.models.forEach(x => { x.outer.visible = !session.pinned || x === m; });
      const s = m.outer.scale.x; session.item = { mid: m.outer.position, size: m.size.clone().multiplyScalar(s * (m.joints.length ? 1.25 : 1)) };
    };
    anchor.onTargetFound = () => {
      session.found = true;
      if (session.pinned || ar !== session) return;
      if (session.page?.page !== loaded) place(loaded);
      say(session.helped ? '' : 'Drag to turn it, pinch to zoom', 3500); session.helped = true;
    };
    anchor.onTargetLost = () => { session.found = false; };
    session.stop = () => { mind.renderer.setAnimationLoop(null); try { mind.stop(); } catch { /* the camera had not started */ } mind.renderer.dispose(); $('ar').replaceChildren(); };
    await mind.start();
    if (ar !== session) { session.stop(); return; }

    // Before MindAR matches a frame, ask which page it is and swap in that page's data.
    const c = mind.controller, none = { targetIndex: -1, modelViewTransform: null };
    // Every other look takes the whole view at half size, so a figure that fills the screen is recognised too.
    const W = c.inputWidth, H = c.inputHeight, small = document.createElement('canvas'), pen = small.getContext('2d'), loader = new c.inputLoader.constructor(W, H);
    small.width = W; small.height = H;
    function wholeView() {
      const v = mind.video;
      if (v.videoWidth !== W || v.videoHeight !== H) return null; // the phone was turned after the start
      pen.drawImage(v, W / 4, H / 4, W / 2, H / 2);
      const image = loader.loadInput(small), { featurePoints } = c.cropDetector.detect(image);
      image.dispose();
      for (const p of featurePoints) { p.x = p.x * 2 - W / 2; p.y = p.y * 2 - H / 2; p.scale *= 2; }
      return featurePoints;
    }
    let looks = 0, sure = true, checked = 0, other = false;
    const track = c._trackAndUpdate.bind(c);
    c._trackAndUpdate = async (...args) => {
      // Pages with the same drawing: keep checking which one it is, and let go if it is the other one.
      if (!sure && !session.pinned && performance.now() - checked > 1200) {
        checked = performance.now();
        const points = wholeView();
        if (points) find.ask(points).then(r => { if (r.sure) { sure = true; other = r.page !== loaded; } });
      }
      if (other) { other = false; return null; }
      const kept = await track(...args);
      if (kept || session.pinned || ar !== session) return kept;
      // The fine tracking lost it, for example with little of the page in view: place it from the page's features again.
      const answer = await find.ask((looks++ % 2 === 0 && wholeView()) || c.cropDetector.detectMoving(args[0]).featurePoints, c.projectionTransform);
      return answer.page === loaded ? answer.pose : null;
    };
    c._detectAndMatch = async (input, indexes) => {
      if (session.pinned || ar !== session) return none;
      const featurePoints = (looks++ % 2 === 0 && wholeView()) || c.cropDetector.detectMoving(input).featurePoints;
      const answer = await find.ask(featurePoints, c.projectionTransform), number = answer.page;
      if (!number) return none;
      sure = answer.sure; checked = performance.now();
      if (number !== loaded) {
        const old = c.tracker;
        c.addImageTargetsFromBuffer([targetFor(number)]);
        for (const list of [old.featurePointsListT, old.imagePixelsListT, old.imagePropertiesListT]) list.forEach(t => t.dispose());
        const state = c.trackingStates[0];
        if (state.showing) c.onUpdate({ type: 'updateMatrix', targetIndex: 0, worldMatrix: null });
        Object.assign(state, { showing: false, isTracking: false, trackCount: 0, trackMiss: 0 });
        loaded = number;
      }
      return answer.pose ? { targetIndex: 0, modelViewTransform: answer.pose } : c._workerMatch(featurePoints, indexes);
    };
    scanning();
    mind.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    mind.renderer.setAnimationLoop(now => {
      if (session.page) {
        if (session.pinned) holder.matrix.copy(centred(session.item, mind.camera));
        else if (anchor.group.visible) holder.matrix.copy(anchor.group.matrix);
        holder.matrixWorldNeedsUpdate = true;
        session.models.forEach(turn); animate(active(), now);
      }
      mind.renderer.render(mind.scene, mind.camera); drawLabels(session.page ? [active()] : [], mind.camera);
    });
  } catch (err) {
    console.warn('AR did not start', err);
    if (ar !== session) return;
    closeAll(); goHome();
    const why = err && err.name;
    $('status').textContent = why === 'NotFoundError' ? 'This device has no camera. You can open the figures from the list below.'
      : why === 'NotAllowedError' || !navigator.mediaDevices ? 'The camera is not allowed here. Open the page in Chrome or Safari and allow the camera, or open the figures from the list below.'
      : 'The camera did not start. Try again, or open the figures from the list below.';
  }
}

// ---------- a figure in the room, without the printed page ----------
// The camera picture is the background. The phone's motion sensor keeps the model in its place while the phone turns.
async function openRoom(page, first) {
  closeAll(); openStage(true); $('flip').hidden = false;
  say('Starting the camera…');
  const box = $('ar'), video = document.createElement('video'), canvas = document.createElement('canvas');
  video.className = canvas.className = 'room'; video.muted = video.playsInline = true; video.setAttribute('playsinline', '');
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 1, .1, 100), stand = new THREE.Group(), session = ar = { page, room: true, models: page.models.map(makeModel), at: 0, pinned: false, show() {}, stop() {} };
  const facing = new THREE.Quaternion(), home = new THREE.Quaternion(), heading = new THREE.Euler();
  let stream = null, renderer = null, raf = 0, sensed = false;
  const lean = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2), Zaxis = new THREE.Vector3(0, 0, 1), tilt = new THREE.Quaternion();
  const sense = e => {
    if (e.alpha === null || e.beta === null) return;
    // From the sensor's angles to the camera's direction, also when the screen is turned.
    facing.setFromEuler(heading.set(e.beta * RAD, e.alpha * RAD, -e.gamma * RAD, 'YXZ')).multiply(lean).multiply(tilt.setFromAxisAngle(Zaxis, -(screen.orientation?.angle ?? window.orientation ?? 0) * RAD));
    if (!sensed) { sensed = true; home.copy(facing); }
  };
  const fit = () => {
    const w = box.clientWidth, h = box.clientHeight, m = active();
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    const high = 2 * Math.tan(25 * RAD), s = Math.min(high * (m.joints.length ? .42 : .55) / m.size.y, high * camera.aspect * .52 / m.size.x);
    m.outer.scale.setScalar(s);
  };
  session.stop = () => {
    cancelAnimationFrame(raf); removeEventListener('resize', fit); removeEventListener('deviceorientation', sense);
    stream?.getTracks().forEach(t => t.stop()); renderer?.dispose(); renderer?.forceContextLoss(); box.replaceChildren();
  };
  session.centre = () => { home.copy(facing); reset(active()); };
  session.show = () => { stand.clear(); reset(active()); stand.add(active().outer); fit(); };
  try {
    // iPhones ask before the motion sensor may be used. Without it the model simply stays in the middle.
    const allow = window.DeviceOrientationEvent?.requestPermission;
    if (allow) await allow.call(DeviceOrientationEvent).catch(() => {});
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } });
    if (ar !== session) { session.stop(); return; }
    video.srcObject = stream; box.append(video, canvas); await video.play();
    if (ar !== session) return;
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    light(scene); scene.add(stand);
    addEventListener('resize', fit); addEventListener('deviceorientation', sense);
    $('centre').hidden = false; choose(first);
    say('Drag to turn it, pinch to zoom', 3500);
    const frame = now => {
      raf = requestAnimationFrame(frame);
      const m = active(); turn(m); animate(m, now);
      camera.quaternion.slerp(facing, .5);
      stand.quaternion.copy(home); m.outer.position.set(0, 0, -1);
      renderer.render(scene, camera); drawLabels([m], camera);
    };
    camera.quaternion.copy(facing); frame(performance.now());
  } catch (err) {
    console.warn('The camera did not start', err);
    if (ar !== session) return;
    openViewer(page, first); say('The camera did not start. Allow the camera for this app, then try again.', 5000);
  }
}

// Pinned: the bone faces the viewer in the middle of the screen, wherever the camera points.
const pinM = new THREE.Matrix4(), move = new THREE.Matrix4();
function centred(it, camera) {
  const D = 1000, h = 2 * D * Math.tan(camera.fov * Math.PI / 360), w = h * camera.aspect;
  const s = Math.min(h * .58 / it.size.y, w * .55 / it.size.x);
  return pinM.makeTranslation(0, 0, -D).multiply(move.makeScale(s, s, s)).multiply(move.makeTranslation(-it.mid.x, -it.mid.y, -it.mid.z));
}
function pin(on) {
  if (!ar?.page || ar.room) return;
  ar.pinned = on; $('pin').textContent = on ? 'Back to page' : 'Hold in front'; $('pin').setAttribute('aria-pressed', on);
  ar.models.forEach(reset); ar.show();
  if (!on && !ar.found) say('Point the camera at the page again', 3000);
}

// One finger turns the bone, two fingers zoom and twist it, a double tap puts it back.
const fingers = new Map();
let lastTap = 0;
$('ar').addEventListener('pointerdown', e => {
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (fingers.size === 1) { if (e.timeStamp - lastTap < 300) active() && reset(active()); lastTap = e.timeStamp; }
});
addEventListener('pointermove', e => {
  const f = fingers.get(e.pointerId);
  const m = active();
  if (!f || !ar || !m) return;
  const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1], dx = e.clientX - f.x, dy = e.clientY - f.y;
  if (Math.hypot(dx, dy) > 3) lastTap = 0;
  if (other) {
    const a0 = Math.atan2(f.y - other.y, f.x - other.x), a1 = Math.atan2(e.clientY - other.y, e.clientX - other.x);
    const d0 = Math.hypot(f.x - other.x, f.y - other.y), d1 = Math.hypot(e.clientX - other.x, e.clientY - other.y);
    m.zoom = Math.min(4, Math.max(.4, m.zoom * d1 / Math.max(d0, 1))); rotate(m, 0, 0, 1, a0 - a1);
  } else { rotate(m, 0, 1, 0, dx * .01); rotate(m, 1, 0, 0, dy * .01); }
  f.x = e.clientX; f.y = e.clientY;
});
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, e => fingers.delete(e.pointerId));
$('ar').addEventListener('wheel', e => { e.preventDefault(); const m = active(); if (m) m.zoom = Math.min(4, Math.max(.4, m.zoom * Math.exp(-e.deltaY * .0015))); }, { passive: false });

let sayTimer = 0;
function say(text, ms) { clearTimeout(sayTimer); $('hint').textContent = text; if (ms) sayTimer = setTimeout(() => { $('hint').textContent = ''; }, ms); }

// ---------- screens ----------
function setTitle(fig, page) { $('tMain').textContent = fig ? fig.title : 'Camera'; $('tSub').textContent = fig ? `Page ${page.page}, Fig. ${fig.fig.replace(/[a-z]$/, '')}` : ''; }
function openStage(live) {
  if (!$('reader').hidden) reader.hide();
  $('home').hidden = true; $('stage').hidden = false; fingers.clear(); $('stage').classList.toggle('live', live);
  $('viewCanvas').hidden = true; $('ar').hidden = !live; say(''); play(!calm);
  $('pin').textContent = 'Hold in front'; $('pin').setAttribute('aria-pressed', false);
  $('pin').hidden = $('room').hidden = $('centre').hidden = $('figure').hidden = $('play').hidden = $('motion').hidden = true; $('flip').hidden = live; setTitle();
  hero.stop();
}
function closeAll() {
  viewer?.stop(); viewer = null;
  const a = ar; ar = null; a?.stop();
  clearLabels(); picked = null; glow = null; $('note').hidden = true;
}
let from = 'home'; // the screen that a figure was opened from
function goHome() { from = 'home'; $('stage').hidden = true; if (!$('reader').hidden) reader.hide(); $('home').hidden = false; hero.start(); }
function openBook() { closeAll(); from = 'book'; $('stage').hidden = $('home').hidden = true; hero.stop(); reader.show(); }
// One step back: from the room to the 3D view, from there to the book or the list. False when there is nothing to go back to.
function back() {
  if ($('contents').open) { $('contents').close(); return true; }
  if (!$('stage').hidden) {
    if (ar?.room) { openViewer(ar.page, ar.at); return true; }
    closeAll(); if (from === 'book') openBook(); else goHome(); return true;
  }
  if (!$('reader').hidden) { goHome(); return true; }
  return false;
}
window.appBack = back; // the Android app calls it for the phone's back button

const hero = { raf: 0, start() {}, stop() { cancelAnimationFrame(this.raf); } };
function buildHero() {
  const canvas = $('heroCanvas'), renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(26, 1, 10, 9000), model = makeModel(PAGES.find(p => p.page === 64).models[0]);
  light(scene); scene.add(model.outer);
  hero.start = () => {
    hero.stop();
    const frame = t => {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * renderer.getPixelRatio())) { renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(w, h, false); camera.aspect = w / h; camera.position.z = Math.max(model.size.y * 2.35, model.size.x * 2.6 / camera.aspect); camera.updateProjectionMatrix(); }
      model.spin.rotation.y = calm ? .4 : Math.sin(t / 2600) * .9;
      renderer.render(scene, camera);
      if (!calm) hero.raf = requestAnimationFrame(frame);
    };
    frame(0);
  };
  if (!$('home').hidden) hero.start();
}

function buildList() {
  let ul, chapter = 0;
  for (const p of PAGES) {
    const c = parseInt(p.models[0].fig);
    if (c !== chapter) { chapter = c; const h = document.createElement('h3'); h.textContent = `${c}. ${CHAPTERS[c - 1]}`; ul = document.createElement('ul'); $('list').append(h, ul); }
    const li = document.createElement('li'), b = document.createElement('button');
    for (const [cls, text] of [['n', p.page], ['e', p.models.map(m => m.title).join('. ')]]) { const s = document.createElement('span'); s.className = cls; s.textContent = text; b.append(s); }
    b.onclick = () => openViewer(p); li.append(b); ul.append(li);
  }
}
console.info('Upper Limb AR. Created by Mahmoud Elhawary & Salma Elhawary. Copyright (c) 2026 Mahmoud Elhawary & Salma Elhawary. All rights reserved.');
$('start').onclick = openCamera;
$('close').onclick = $('leave').onclick = back;
$('read').onclick = openBook;
$('room').onclick = () => viewer && openRoom(viewer.page, viewer.at);
$('centre').onclick = () => ar?.centre?.();
$('toggle').onclick = () => { showLabels = !showLabels; $('toggle').setAttribute('aria-pressed', showLabels); if (!showLabels && picked) pick(picked); };
$('flip').onclick = () => active() && rotate(active(), 0, 1, 0, Math.PI);
$('figure').onclick = () => choose(((viewer || ar).at + 1) % (viewer || ar).models.length);
$('play').onclick = () => play(!playing);
$('pin').onclick = () => pin(!ar?.pinned);

// The app runs only from its own addresses. A copy on another site sends people to the original.
const HOME = 'https://mahmoud7awary.github.io/bones-ar/';
const own = ['mahmoud7awary.github.io', 'appassets.androidplatform.net', 'localhost'].includes(location.hostname);
// Opened as an app (the Android app, or the icon on a home screen), it starts on the home screen, with the choice between camera and book.
const android = location.hostname.endsWith('androidplatform.net'), icon = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;

async function open() {
  try {
    const [scenes, buffer] = await Promise.all([loadJson('./scenes.json'), load('./parts.bin')]);
    PAGES = scenes.pages; index = scenes.parts; bin = await inflate(buffer); buildList(); buildHero();
    await reader.setUp(new Map(PAGES.map(p => [p.page, p])), openViewer);
    $('start').disabled = false; $('read').hidden = false; $('status').textContent = '';
    if (icon && navigator.serviceWorker) {
      // Keep everything on the phone. The Android app has the files inside already.
      $('status').textContent = 'Saving the app and the book on this phone. Keep it open…';
      navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready).then(() => { $('status').textContent = 'Saved on this phone. It works without internet.'; })
        .catch(e => { console.warn(e); $('status').textContent = 'Not saved for use without internet yet. Open the app again with internet.'; });
    }
    navigator.storage?.persist?.();
    // On its own site the camera opens with the link. Inside another page it needs a tap first.
    if (self === top && navigator.mediaDevices && !icon && !android) openCamera();
  } catch (err) {
    console.error(err); $('status').textContent = 'The 3D models did not load. Close the app and open it again.';
  }
}
function gate(on) { document.body.classList.toggle('locked', on); $('gate').hidden = !on; }
$('codeForm').onsubmit = async e => {
  e.preventDefault();
  const code = $('code').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 8) { $('codeSays').textContent = 'The code has 8 letters and numbers.'; return; }
  $('unlock').disabled = true; $('codeSays').textContent = 'Checking the code…';
  const problem = await activate(code).catch(err => { console.warn(err); return 'This phone did not keep the code. Turn off private browsing and try again.'; });
  $('unlock').disabled = false; $('codeSays').textContent = problem;
  if (!problem) { $('code').blur(); gate(false); $('status').textContent = 'Loading the 3D models…'; open(); }
};
if (!own) $('status').innerHTML = `This is a copy. The original app is at <a href="${HOME}">${HOME}</a>`;
else if (await unlocked()) open();
else {
  // On an iPhone the home screen app and Safari keep separate data, so a code used in Safari would be lost to the app.
  $('install').hidden = !iphone || icon; $('codeForm').hidden = iphone && !icon;
  $('status').textContent = ''; gate(true);
}
