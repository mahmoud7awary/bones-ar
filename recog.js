/*!
 * Upper Limb AR. Created by Mahmoud Elhawary & Salma Elhawary. Copyright (c) 2026 Mahmoud Elhawary & Salma Elhawary. All rights reserved.
 * Copying, changing or republishing this app without written permission is not allowed. See LICENSE.txt.
 */
// Names the book page that the camera sees. The page sends it recog.bin: the FREAK descriptors of every book page (made by pack.py).
// Each camera feature is compared with every page; the matches must agree on one position, turn and size of the page.
const NEAR = 150, FIRST = 30; // most differing bits out of 672, and out of the first 96
let desc, quick, place, pages = [];
const score = new Map();
let level = 0; // frames in a row in which pages with the same drawing were level

function start({ head, body }) {
  // 92 bytes per point: x, y (1/16 px), scale (1/64), angle (1/5000 rad), 21 descriptor words
  const n = body.byteLength / 92, half = new Uint16Array(body), words = new Uint32Array(body);
  desc = new Uint32Array(n * 18); quick = new Uint32Array(n * 3); place = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const h = i * 46, w = i * 23 + 2;
    place[i * 4] = half[h] / 16; place[i * 4 + 1] = half[h + 1] / 16; place[i * 4 + 2] = half[h + 2] / 64; place[i * 4 + 3] = (half[h + 3] << 16 >> 16) / 5000;
    quick.set(words.subarray(w, w + 3), i * 3); desc.set(words.subarray(w + 3, w + 21), i * 18);
  }
  let at = 0;
  // For each page: first its light spots, then its dark spots.
  for (const [page, c] of head) { const light = c[0] + c[1] + c[2], dark = c[3] + c[4] + c[5]; pages.push({ page, from: at, mid: at + light, to: at + light + dark }); at += light + dark; }
  postMessage({ ready: true });
}

const LIMIT = 400, A = Array.from({ length: 4 }, () => new Float32Array(LIMIT));
function agree(ms) {
  // Every match alone gives a full placement of the page. Count the matches that fit it.
  const [qx, qy, X, Y] = A, N = Math.min(ms.length, LIMIT);
  for (let i = 0; i < N; i++) { const m = ms[i]; qx[i] = m.qx; qy[i] = m.qy; X[i] = m.x; Y[i] = m.y; }
  let best = 0; agree.lead = -1;
  for (let i = 0; i < N; i++) {
    const m = ms[i], s = m.qs / m.s, t = m.qa - m.a, c = Math.cos(t) * s, d = Math.sin(t) * s;
    if (s < .1 || s > 4) continue;
    let n = 0;
    for (let j = 0; j < N; j++) {
      const dx = X[j] - X[i], dy = Y[j] - Y[i], ux = qx[j] - qx[i], uy = qy[j] - qy[i], ex = ux - c * dx + d * dy, ey = uy - d * dx - c * dy;
      const room = 7 + .16 * Math.sqrt(ux * ux + uy * uy);
      if (ex * ex + ey * ey < room * room) n++;
    }
    if (n > best) { best = n; agree.lead = i; }
  }
  return best;
}

// Least squares for a small system, by elimination. Null if it has no clear answer.
function solve(M, v) {
  const n = v.length;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    if (Math.abs(M[p][i]) < 1e-9) return null;
    [M[i], M[p]] = [M[p], M[i]]; [v[i], v[p]] = [v[p], v[i]];
    for (let r = 0; r < n; r++) if (r !== i) { const f = M[r][i] / M[i][i]; for (let k = i; k < n; k++) M[r][k] -= f * M[i][k]; v[r] -= f * v[i]; }
  }
  return v.map((b, i) => b / M[i][i]);
}

// The 3x3 map from page to camera that fits the matches. Few points say little about perspective, so it is held back a bit.
function fit(ms) {
  const mid = k => ms.reduce((a, m) => a + m[k], 0) / ms.length, x0 = mid('x'), y0 = mid('y'), u0 = mid('qx'), v0 = mid('qy');
  const wide = (a, b, p, q) => ms.reduce((t, m) => t + Math.hypot(m[a] - p, m[b] - q), 0) / ms.length || 1, s = wide('x', 'y', x0, y0), t = wide('qx', 'qy', u0, v0);
  const M = Array.from({ length: 8 }, () => new Array(8).fill(0)), b = new Array(8).fill(0);
  for (const m of ms) {
    const x = (m.x - x0) / s, y = (m.y - y0) / s, u = (m.qx - u0) / t, v = (m.qy - v0) / t;
    for (const [row, r] of [[[x, y, 1, 0, 0, 0, -x * u, -y * u], u], [[0, 0, 0, x, y, 1, -x * v, -y * v], v]])
      for (let i = 0; i < 8; i++) { b[i] += row[i] * r; for (let j = 0; j < 8; j++) M[i][j] += row[i] * row[j]; }
  }
  M[6][6] += 2; M[7][7] += 2;
  const h = solve(M, b); if (!h) return null;
  // Back from the centred, scaled numbers to pixels.
  const row = (a, b, c) => [a / s, b / s, c - (a * x0 + b * y0) / s], X = row(h[0], h[1], h[2]), Y = row(h[3], h[4], h[5]), Z = row(h[6], h[7], 1);
  return [X.map((a, i) => a * t + u0 * Z[i]), Y.map((a, i) => a * t + v0 * Z[i]), Z];
}

// Where the page lies in front of the camera, from its matches: rotation and position, as MindAR writes them.
function pose(ms, K) {
  if (ms.length < 6 || !agree(ms) || agree.lead < 0) return null;
  const m = ms[agree.lead], z = m.qs / m.s, t = m.qa - m.a, c = Math.cos(t) * z, d = Math.sin(t) * z;
  let H = [[c, -d, m.qx - c * m.x + d * m.y], [d, c, m.qy - d * m.x - c * m.y], [0, 0, 1]], held;
  for (const room of [0, 14, 8, 6, 6]) {
    held = ms.filter(p => {
      const w = H[2][0] * p.x + H[2][1] * p.y + H[2][2], ex = (H[0][0] * p.x + H[0][1] * p.y + H[0][2]) / w - p.qx, ey = (H[1][0] * p.x + H[1][1] * p.y + H[1][2]) / w - p.qy;
      return Math.hypot(ex, ey) < (room || 7 + .16 * Math.hypot(p.qx - m.qx, p.qy - m.qy));
    });
    if (held.length < 6) return null;
    H = fit(held); if (!H) return null;
  }
  if (held.length < 8) return null;
  const P = [0, 1, 2].map(i => [(H[0][i] - K[0][2] * H[2][i]) / K[0][0], (H[1][i] - K[1][2] * H[2][i]) / K[1][1], H[2][i]]);
  const [n1, n2] = [Math.hypot(...P[0]), Math.hypot(...P[1])], a = P[0].map(v => v / n1), b = P[1].map(v => v / n2), T = P[2].map(v => v * 2 / (n1 + n2));
  const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], l = Math.hypot(...n);
  if (T[2] <= 0 || l < .5) return null;
  return a.map((_, i) => [a[i], b[i], n[i] / l, T[i]]);
}

const bits = new Uint8Array(65536);
for (let i = 1; i < 65536; i++) bits[i] = bits[i >> 1] + (i & 1);

// The closest point of each page to one camera feature, if it is close enough.
function nearest(d, light, pages, out) {
  const B = bits, K = quick, D = desc, a = d[0], b = d[1], c = d[2];
  for (let g = 0; g < pages.length; g++) {
    const p = pages[g], to = light ? p.mid : p.to;
    let best = NEAR + 1, at = -1;
    for (let i = light ? p.from : p.mid, k = i * 3; i < to; i++, k += 3) {
      let v = K[k] ^ a, n = B[v & 65535] + B[v >>> 16];
      v = K[k + 1] ^ b; n += B[v & 65535] + B[v >>> 16];
      if (n > FIRST) continue;
      v = K[k + 2] ^ c; n += B[v & 65535] + B[v >>> 16];
      if (n > FIRST) continue;
      for (let j = i * 18, q = 3; q < 21 && n < best; q++, j++) { v = D[j] ^ d[q]; n += B[v & 65535] + B[v >>> 16]; }
      if (n < best) { best = n; at = i; }
    }
    out[g] = at;
  }
}

let found;
function look(points) {
  found = pages.map(() => []);
  const at = new Int32Array(pages.length);
  points.forEach((p, q) => {
    nearest(Uint32Array.from(p.descriptors), p.maxima, pages, at);
    for (let g = 0; g < at.length; g++) if (at[g] >= 0) {
      const h = at[g] * 4;
      found[g].push({ q, qx: p.x, qy: p.y, qs: p.scale, qa: p.angle, x: place[h], y: place[h + 1], s: place[h + 2], a: place[h + 3] });
    }
  });
  return found.map((ms, g) => [pages[g].page, ms.length > 3 ? agree(ms) : 0, ms.length]);
}

onmessage = ({ data }) => {
  if (data.body) { start(data); return; }
  if (data.reset) { score.clear(); level = 0; return; }
  const now = look(data.points);
  // Evidence is added up over a few frames, and the winner must lead clearly.
  for (const [page, n] of now) score.set(page, (score.get(page) || 0) * .6 + Math.max(0, n - 3));
  const rank = [...score].sort((a, b) => b[1] - a[1]), [first, second] = rank, chance = rank[8][1];
  const sure = first[1] >= 6 && first[1] > second[1] * 1.3 + 1;
  // Some pages carry the same drawing. When only that drawing is in view they stay level, so after a few frames
  // the leader is taken; the page asks again until one of them is clearly ahead.
  level = !sure && first[1] > chance * 1.6 + 8 ? level + 1 : 0;
  const page = sure || level >= 4 ? first[0] : 0;
  postMessage({ page, sure, pose: page && data.K ? pose(found[pages.findIndex(p => p.page === page)], data.K) : null, top: now.sort((a, b) => b[1] - a[1]).slice(0, 3), points: data.points.length });
};
