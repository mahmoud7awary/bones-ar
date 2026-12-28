/*!
 * Upper Limb AR. Created by Mahmoud Elhawary & Salma Elhawary. Copyright (c) 2026 Mahmoud Elhawary & Salma Elhawary. All rights reserved.
 * Copying, changing or republishing this app without written permission is not allowed. See LICENSE.txt.
 */
// The book inside the app: the pages one under the other. Every figure is a button that opens its 3D model.
// book.json gives, for each page, its place in the book-N.bin files (WebP images), the contents and the boxes of the figures.
import { load, loadJson } from './licence.js';

const $ = id => document.getElementById(id);
const parts = new Map(), images = new Map(); // images: page number > object URL, only for pages near the screen
let book = null, zoom = 1, now = 1, openFigure;

const part = n => {
  if (!parts.has(n)) parts.set(n, load(`./book-${n}.bin`).then(b => new Blob([b])).catch(e => { parts.delete(n); throw e; }));
  return parts.get(n);
};
async function fill(sheet, n) {
  if (images.has(n)) return;
  images.set(n, null);
  try {
    const [file, at, size] = book.pages[n - 1], url = URL.createObjectURL((await part(file)).slice(at, at + size, 'image/webp'));
    if (!images.has(n)) { URL.revokeObjectURL(url); return; }
    images.set(n, url); sheet.querySelector('img').src = url;
  } catch (e) { images.delete(n); console.warn(e); }
}
function empty(sheet, n) {
  const url = images.get(n); images.delete(n);
  if (url) { sheet.querySelector('img').removeAttribute('src'); URL.revokeObjectURL(url); }
}

export async function setUp(models, open) {
  openFigure = open;
  book = await loadJson('./book.json');
  const [W, H] = [827, 1170], sheets = $('sheets');
  sheets.style.setProperty('--shape', `${book.size[0]}/${book.size[1]}`);
  book.pages.forEach((_, i) => {
    const n = i + 1, sheet = document.createElement('section'), img = document.createElement('img');
    sheet.className = 'sheet'; sheet.dataset.page = n; img.alt = `Page ${n}`; img.draggable = false; sheet.append(img);
    for (const [x, y, w, h, at] of book.figs[n] || []) {
      const b = document.createElement('button'), tag = document.createElement('span');
      b.className = 'fig'; b.setAttribute('aria-label', `Open in 3D: ${models.get(n).models[at].title}`);
      b.style.cssText = `left:${x / W * 100}%;top:${y / H * 100}%;width:${w / W * 100}%;height:${h / H * 100}%`;
      tag.textContent = '3D'; b.append(tag); b.onclick = () => openFigure(models.get(n), at); sheet.append(b);
    }
    sheets.append(sheet);
  });
  const near = new IntersectionObserver(list => list.forEach(e => (e.isIntersecting ? fill : empty)(e.target, +e.target.dataset.page)), { root: $('scroll'), rootMargin: '150% 0px' });
  sheets.childNodes.forEach(s => near.observe(s));

  for (const [level, title, page] of book.toc) {
    const li = document.createElement('li'), b = document.createElement('button'), name = document.createElement('span'), num = document.createElement('span');
    li.className = level ? 'sub' : ''; name.textContent = title; num.textContent = page; b.append(name, num);
    b.onclick = () => { $('contents').close(); go(page); }; li.append(b); $('toc').append(li);
  }
  $('scroll').addEventListener('scroll', track, { passive: true });
  $('openContents').onclick = () => $('contents').showModal();
  $('closeContents').onclick = () => $('contents').close();
  $('contents').onclick = e => { if (e.target === $('contents')) $('contents').close(); };
  $('goto').onsubmit = e => { e.preventDefault(); const n = Math.round(+$('number').value); if (n >= 1 && n <= book.pages.length) go(n); $('number').blur(); track(); };
  $('number').onfocus = () => $('number').select();
  $('number').onblur = track;
  $('count').textContent = `of ${book.pages.length}`;
  fingers();
}

const sheetOf = n => $('sheets').children[n - 1];
export function go(n) { const s = sheetOf(n); $('scroll').scrollTop = s.offsetTop - 8; now = n; track(); }
function track() {
  const box = $('scroll'), mid = box.scrollTop + box.clientHeight * .4, all = $('sheets').children;
  if (!box.clientHeight) return;
  let lo = 0, hi = all.length - 1;
  while (lo < hi) { const m = lo + hi + 1 >> 1; if (all[m].offsetTop <= mid) lo = m; else hi = m - 1; }
  now = lo + 1;
  if (document.activeElement !== $('number')) $('number').value = now;
  try { localStorage.setItem('page', now); } catch { /* storage is off */ }
}
export function show() {
  const first = $('reader').hidden; $('reader').hidden = false;
  if (first) { let n = now; if (n === 1) try { n = +localStorage.getItem('page') || 1; } catch { /* storage is off */ } if (place) { $('scroll').scrollTop = place[0]; $('scroll').scrollLeft = place[1]; track(); } else go(Math.min(n, book.pages.length)); }
}
let place = null;
export function hide() { place = [$('scroll').scrollTop, $('scroll').scrollLeft]; $('reader').hidden = true; }

// Two fingers zoom the page around the point between them. A double tap goes in and out.
function setZoom(z, x, y) {
  const box = $('scroll'), next = Math.min(4, Math.max(1, z)), k = next / zoom;
  if (k === 1) return;
  const left = box.scrollLeft + x, top = box.scrollTop + y;
  zoom = next; $('sheets').style.setProperty('--zoom', zoom);
  box.scrollLeft = left * k - x; box.scrollTop = top * k - y;
}
function fingers() {
  const box = $('scroll'), head = () => box.getBoundingClientRect();
  let start = null, tap = null;
  const span = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  box.addEventListener('touchstart', e => { if (e.touches.length === 2) start = { d: span(e.touches), zoom }; }, { passive: true });
  box.addEventListener('touchmove', e => {
    if (e.touches.length !== 2 || !start) return;
    e.preventDefault();
    const r = head(), t = e.touches;
    setZoom(start.zoom * span(t) / Math.max(start.d, 1), (t[0].clientX + t[1].clientX) / 2 - r.left, (t[0].clientY + t[1].clientY) / 2 - r.top);
  }, { passive: false });
  box.addEventListener('touchend', e => { if (e.touches.length < 2) start = null; });
  box.addEventListener('click', e => {
    if (e.target.closest('.fig')) return;
    const r = head();
    if (tap && e.timeStamp - tap.t < 320 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 30) { setZoom(zoom > 1.2 ? 1 : 2.2, e.clientX - r.left, e.clientY - r.top); tap = null; } else tap = { t: e.timeStamp, x: e.clientX, y: e.clientY };
  });
  box.addEventListener('wheel', e => { if (!e.ctrlKey) return; e.preventDefault(); const r = head(); setZoom(zoom * Math.exp(-e.deltaY * .004), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
}
