/*!
 * Upper Limb AR. Created by Mahmoud Elhawary & Salma Elhawary. Copyright (c) 2026 Mahmoud Elhawary & Salma Elhawary. All rights reserved.
 * Copying, changing or republishing this app without written permission is not allowed. See LICENSE.txt.
 */
// The book and the models are stored encrypted. A code from the owner, entered once with internet, gets the key for this one device.
// The key stays on the device in a form that a page cannot read out, so the app then works without internet.
const SERVER = 'https://script.google.com/macros/s/AKfycbzGWEpLpe59tCdG_yvRHJM5g5H6wXu_H9Mxo8MEvzhXc0fyuxI-F_soz9mYMQ3hXGA/exec';

const db = () => new Promise((ok, no) => {
  const r = indexedDB.open('licence', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kept');
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
async function kept(name, value) {
  const d = await db();
  try {
    return await new Promise((ok, no) => {
      const t = d.transaction('kept', value === undefined ? 'readonly' : 'readwrite'), s = t.objectStore('kept'), r = value === undefined ? s.get(name) : s.put(value, name);
      t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error);
    });
  } finally { d.close(); }
}

let key = null;
export async function unlocked() { key ||= await kept('key').catch(() => null) || null; return !!key; }

// The Android app knows its phone, also after it was removed and installed again. Elsewhere this copy of the app gets a random number.
async function device() {
  const phone = window.Phone?.id?.(); if (phone) return 'a-' + phone;
  let id = await kept('device');
  if (!id) { id = 'w-' + [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join(''); await kept('device', id); }
  return id;
}

// Returns '' when the code was accepted, else the reason in words.
export async function activate(code) {
  let answer;
  try {
    // Plain text keeps the browser from sending a separate question first, which the server cannot answer.
    const r = await fetch(SERVER, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ code, device: await device(), phone: navigator.userAgent }) });
    answer = await r.json();
  } catch (e) { console.warn(e); return 'No answer from the activation service. Check the internet connection and try again.'; }
  if (answer.error) return {
    wrong: 'This code is not right. Check the letters and numbers and try again.',
    used: 'This code is already used on another device. Each code works on one device only.',
  }[answer.error] || 'The activation service is busy. Try again in a minute.';
  const bytes = Uint8Array.from(atob(answer.key), c => c.charCodeAt(0));
  const made = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['decrypt']);
  await kept('key', made); key = made;
  return '';
}

export async function load(file) {
  const r = await fetch(file); if (!r.ok) throw new Error(file + ' ' + r.status);
  const all = await r.arrayBuffer();
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(all, 0, 12) }, key, new Uint8Array(all, 12));
}
export const loadJson = async file => JSON.parse(new TextDecoder().decode(await load(file)));
