import * as C from './calc.js';
import { STYLES, FERMENTABLES, HOPS, YEASTS, WATER_TARGETS, RO_WATER, AROMA_AXES, findStyle, byName, similarFermentables, similarHops, grainDiPh } from './data.js';
import { parseBeerXML, toBeerXML, decodeXmlBytes } from './beerxml.js';
import { toBeerJSON, fromBeerJSON, blankRecipe } from './beerjson.js';
import { store } from './store.js';
import { timer } from './timer.js';
import { startTimerSync } from './timer-sync.js';
import { fetchThingSpeak, stableFor, inBeer } from './sources.js';
import { sheetHtml, sheetPdf } from './brewsheet.js';
import { isBrewfatherBackup, fromBrewfatherBackup } from './brewfather.js';
import { unzip } from './unzip.js';
import { photos, shrink, newPhotoId } from './photos.js';
import { native, ios } from './native.js';
import { pickSelects } from './picker.js';
import { demoData } from './demo.js';
import { libraryList, libraryRecipe, LIBRARY_SOURCES, loadLibrary, libraryReady } from './library.js';

// ---------- helpers ----------
const $ = (s, el = document) => el.querySelector(s);
const view = $('#view');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sg = v => (Number.isFinite(v) && v > 0 ? v.toFixed(3) : '–');
const n = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '–');
const uid = () => Math.random().toString(36).slice(2, 7);
const slug = s => (s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9\s-]/g, '').trim().replace(/\s+/g, '-').slice(0, 40) || 'recipe';
const today = () => new Date().toISOString().slice(0, 10);
const clone = o => JSON.parse(JSON.stringify(o));

// Equipment profiles live in settings.json. A recipe points at one by id; without one it uses the default.
function profiles() {
  const s = store.get('settings', 'settings') || {};
  const list = s.profiles?.length ? s.profiles : [{ id: 'default', name: 'My brewery', ...(s.equipment || {}) }];
  return list.map(p => ({ ...C.DEFAULT_EQUIP, ...p }));
}
function defaultProfile() {
  const list = profiles();
  return list.find(p => p.id === store.get('settings', 'settings')?.defaultProfile) || list[0];
}
const equipFor = r => profiles().find(p => p.id === r?.equipment) || defaultProfile();

// The brew logs made on a profile, and what they say about its numbers (see learnEquipment in calc.js).
const learned = p => C.learnEquipment(store.list('brews').filter(x => (x.data.equipment?.id || equipFor(x.data.recipe).id) === p.id), p);

// Water. Your own profiles live in settings.json; RO water and the target profiles are built in.
const ION_LABELS = { ca: 'Ca', mg: 'Mg', na: 'Na', cl: 'Cl', so4: 'SO₄', hco3: 'HCO₃' };
const myWaters = () => store.get('settings', 'settings')?.waters || [];
const sourceWaters = () => [RO_WATER, ...myWaters()];
const targetWaters = () => [...WATER_TARGETS, ...myWaters()];
const sourceFor = r => sourceWaters().find(w => w.id === (r?.water?.source ?? store.get('settings', 'settings')?.defaultWater)) || RO_WATER;
const targetFor = r => targetWaters().find(w => w.id === r?.water?.target);
const saltList = r => Object.entries(C.SALTS).filter(([k]) => r?.water?.salts?.[k] > 0).map(([k, d]) => `${n(+r.water.salts[k])} g ${d.name.toLowerCase()}`);

function setPath(obj, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  let o = obj;
  for (const k of keys) o = o[k] ??= {};
  o[last] = value;
}
const getPath = (obj, path) => path.split('.').reduce((o, k) => o?.[k], obj);

let toastTimer;
function toast(msg, kind = '') { // kind: '' | true (error) | 'alert' (timer)
  const t = $('#toast');
  const cls = kind === true ? 'bad' : kind;
  t.textContent = msg;
  t.className = 'show ' + cls;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = ''; }, { bad: 6000, alert: 20000 }[cls] || 3000);
}
$('#toast').addEventListener('click', () => { $('#toast').className = ''; });

function download(filename, text, mime) {
  if (native) return void saveInApp(filename, text, mime);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// An app has no download link to follow: it is handed the file. The Android app puts it in
// Downloads. The iOS app opens a brew sheet in a viewer, and the share sheet for any other file.
async function saveInApp(filename, data, mime) {
  const bytes = new Uint8Array(await new Blob([data]).arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const problem = native.saveFile(filename, mime, btoa(text));
  if (problem) toast(problem, true);
  else if (!ios) toast(`Saved in Downloads as ${filename}`);
}

// A pint of the beer in question. `level` 0..1 is how full it is; the outline takes the text colour.
let pintId = 0;
function pint(hex, width = 34, level = 1, pour = false) {
  const id = 'pint' + (++pintId), top = 15 + (1 - Math.max(0, Math.min(1, level))) * 59;
  const foam = level > 0.04 ? `<g class="foam" fill="#fffaf0"><rect x="6" y="${top - 8}" width="48" height="9"/><circle cx="16" cy="${top - 8}" r="5"/><circle cx="26" cy="${top - 9.5}" r="6"/><circle cx="37" cy="${top - 8.5}" r="5.5"/><circle cx="46" cy="${top - 8}" r="4.5"/></g>` : '';
  return `<svg class="pint${pour ? ' pour' : ''}" viewBox="0 0 60 82" width="${width}" height="${Math.round(width * 82 / 60)}" aria-hidden="true">
    <defs><clipPath id="${id}"><path d="M9 4h42l-5.2 68.5a4 4 0 0 1-4 3.5H18.2a4 4 0 0 1-4-3.5z"/></clipPath></defs>
    <path d="M9 4h42l-5.2 68.5a4 4 0 0 1-4 3.5H18.2a4 4 0 0 1-4-3.5z" fill="#fffaf0" fill-opacity=".22"/>
    <g clip-path="url(#${id})"><rect class="beer" x="6" y="${top}" width="48" height="${78 - top}" fill="${hex}"/>${foam}
      <path d="M15 8l3.6 62h4.2L19.5 8z" fill="#fff" fill-opacity=".28"/></g>
    <path d="M9 4h42l-5.2 68.5a4 4 0 0 1-4 3.5H18.2a4 4 0 0 1-4-3.5z" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/>
  </svg>`;
}

// A small plain glass for ratings: filled with the beer's colour, or empty.
function miniPint(hex, width) {
  const glass = 'M9 4h42l-5.2 68.5a4 4 0 0 1-4 3.5H18.2a4 4 0 0 1-4-3.5z';
  return `<svg class="mini-pint${hex ? '' : ' empty'}" viewBox="0 0 60 82" width="${width}" height="${Math.round(width * 82 / 60)}" aria-hidden="true">
    ${hex ? `<path d="${glass}" fill="${hex}"/><path d="M9 4h42l-1 13H10z" fill="#fffaf0"/>` : ''}
    <path d="${glass}" fill="none" stroke="currentColor" stroke-width="5" stroke-linejoin="round"/></svg>`;
}
const ratingOf = b => Math.max(0, Math.min(5, Math.round(+b.rating) || 0));
const ratingPints = (rating, hex, width = 13) =>
  `<span class="rating" role="img" aria-label="Rated ${rating} out of 5">${[1, 2, 3, 4, 5].map(i => miniPint(i <= rating ? hex : null, width)).join('')}</span>`;

// ---------- photos ----------
// <img> for a stored photo. loadPhotos() fills in the picture, from this browser or the backend.
const photoImg = (p, cls, alt) => `<img class="photo${cls ? ' ' + cls : ''}" data-photo="${esc(p.id)}" width="${+p.w || 4}" height="${+p.h || 3}" alt="${esc(alt)}">`;
function loadPhotos(root) {
  root.querySelectorAll('img[data-photo]:not([data-loading])').forEach(async img => {
    img.dataset.loading = '1';
    const u = await photos.url(img.dataset.photo, store.connected ? store.backend : null);
    if (u) img.src = u; else img.classList.add('missing');
  });
}
// Every photo a brew log uses, for deleting them with the log.
const photoIdsOf = b => [...new Set([...(b.timeline || []).map(e => e.photo?.id), b.pumpClip?.id].filter(Boolean))];
// A photo file can serve several documents: every version of a recipe shares one pump clip, and a
// brew's clip can be given to its recipe. Remove the file only when nothing uses it any more.
const photoInUse = pid => store.list('recipes').some(x => x.data.pumpClip?.id === pid) || store.list('brews').some(x => photoIdsOf(x.data).includes(pid));
function dropPhoto(pid) {
  if (pid && !photoInUse(pid)) photos.remove(pid, store.connected).catch(() => {});
}
// Shrink a picked picture and keep it in this browser. Resolves what a document stores about it.
async function keepPhoto(file, max) {
  const { blob, w, h } = await shrink(file, max);
  const pid = newPhotoId();
  await photos.add(pid, blob);
  return { id: pid, w, h };
}
// The recipe that a brew was made from as it is now, or its newest version if that one was deleted.
function recipeOfBrew(b) {
  if (store.get('recipes', b.recipeId)) return { id: b.recipeId, data: store.get('recipes', b.recipeId) };
  return versionsOf(familyOf(b.recipeId, b.recipe)).at(-1) || null;
}
// The pump clip to show for a brew: its own, or else the recipe's. Every version of a recipe has the same one.
const clipOf = b => b.pumpClip || recipeOfBrew(b)?.data.pumpClip || null;
// Give every version of a recipe the same pump clip (null removes it), then remove the old file if it is free.
function setRecipeClip(id, clip) {
  const r = store.get('recipes', id);
  const old = new Set();
  for (const v of versionsOf(familyOf(id, r))) {
    if (v.data.pumpClip?.id) old.add(v.data.pumpClip.id);
    if (clip) v.data.pumpClip = { ...clip }; else delete v.data.pumpClip;
    v.data.modified = today();
    store.touch('recipes', v.id);
  }
  old.forEach(dropPhoto);
}
const clipThumb = clip => `<span class="clip-thumb">${photoImg(clip, '', '')}</span>`;
// A time as the value of a datetime-local input, in local time.
const localStamp = ms => { const d = new Date(ms); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
function photoDialog(pid, caption, when) {
  document.querySelector('dialog.sheet')?.remove();
  const dlg = document.createElement('dialog');
  dlg.className = 'sheet photo-view';
  const time = when ? new Date(when).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  dlg.innerHTML = `<div class="sec-head"><h2>${esc(time || 'Photo')}</h2><button type="button" class="icon-btn" data-x aria-label="Close">×</button></div>
    <img class="photo big" data-photo="${esc(pid)}" alt="${esc(caption || 'Brew photo')}">${caption ? `<p class="caption">${esc(caption)}</p>` : ''}`;
  document.body.append(dlg);
  dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('[data-x]')) dlg.close(); });
  dlg.addEventListener('close', () => dlg.remove());
  loadPhotos(dlg);
  dlg.showModal();
}

// Two-tap confirmation for destructive buttons: the first tap arms the button, the second does it.
function confirmTap(b, label) {
  if (b.dataset.armed) return true;
  const old = b.innerHTML, words = b.querySelector(':scope > span'); // an icon button keeps its icon: only the words change
  b.dataset.armed = '1';
  (words || b).textContent = label;
  setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.innerHTML = old; } }, 4000);
  return false;
}

// Icons for the row of actions under a recipe and a brew log. Drawn as lines in the text colour.
const ICONS = {
  sheet: '<path d="M9 3.5h6v3H9z"/><path d="M9 5H7a2 2 0 0 0-2 2v11.5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M8.5 11h7M8.5 14.5h7M8.5 18h4"/>',
  copy: '<rect x="9" y="9" width="11" height="11.5" rx="2"/><path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h3"/>',
  export: '<path d="M12 15V3.5M7.5 8 12 3.5 16.5 8M5 13.5v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/>',
  again: '<path d="M19.5 12a7.5 7.5 0 1 1-2.6-5.7M19.5 3.5v4h-4"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>',
  filter: '<path d="M4 5.5h16l-6.2 7.2v5.6l-3.6 1.7v-7.3z"/>',
  order: '<path d="M8 5v14M4.5 15.5 8 19l3.5-3.5M16 19V5M12.5 8.5 16 5l3.5 3.5"/>',
  trash: '<path d="M4.5 7h15M9.5 7V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2M6.5 7l.8 11.6a2 2 0 0 0 2 1.9h5.4a2 2 0 0 0 2-1.9L17.5 7M10 11v5.5M14 11v5.5"/>',
};
const icon = name => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
// One icon button with a short label under it. `more` holds its attributes, and a link has an href in them.
const tile = (name, label, more) => (/\bhref=/.test(more) ? `<a class="tile" ${more}>${icon(name)}<span>${label}</span></a>` : `<button type="button" class="tile${name === 'trash' ? ' danger' : ''}" ${more}>${icon(name)}<span>${label}</span></button>`);

// One form field. `c` = { f, label, num, opts, list, autofill, rerender, type, cls }
function field(c, path, value) {
  const id = 'f-' + path.replace(/\./g, '-');
  const attrs = `id="${id}" data-p="${path}"${c.rerender ? ' data-rerender="1"' : ''}`;
  let ctl;
  if (c.opts) {
    ctl = `<select ${attrs}>${c.opts.map(o => {
      const [val, text] = Array.isArray(o) ? o : [o, o];
      return `<option value="${esc(val)}"${val === value ? ' selected' : ''}>${esc(text)}</option>`;
    }).join('')}</select>`;
  } else if (c.area) {
    ctl = `<textarea ${attrs} rows="${c.area}">${esc(value)}</textarea>`;
  } else {
    const type = c.type || (c.num ? 'number' : 'text');
    ctl = `<input ${attrs} type="${type}"${c.num ? ` step="${c.step || 'any'}" inputmode="decimal"` : ''}${c.list ? ` list="${c.list}" autocomplete="off"` : ''}${c.autofill ? ` data-autofill="${c.autofill}"` : ''} value="${esc(value ?? '')}">`;
  }
  return `<label class="fld ${c.cls || ''}" for="${id}"><span>${c.label}</span>${ctl}</label>`;
}

// ---------- notes ----------
// A note shows as text with an Edit button. Nothing goes into the document before a press on Save.
// Until then the text is a draft, kept in this browser only: a phone that closes the page, or a
// press on another tab, does not lose it. The editor is open again when the person comes back.
const DRAFT = 'gyle.draft.', drafts = new Map(); // '<kind>/<document id>/<note>' -> { text, t, was: { text, t } }
const changed = d => d.text !== d.was.text || d.t !== d.was.t;
function draftOf(key) {
  if (!drafts.has(key)) { try { const d = JSON.parse(localStorage.getItem(DRAFT + key)); if (d) drafts.set(key, d); } catch { /* no draft */ } }
  return drafts.get(key);
}
function keepDraft(key, d) {
  drafts.set(key, d);
  try { if (changed(d)) localStorage.setItem(DRAFT + key, JSON.stringify(d)); else localStorage.removeItem(DRAFT + key); } catch { /* storage full: the draft lasts until a reload */ }
}
// Forget one draft, or every draft whose key starts with `start`.
function dropDraft(key) { drafts.delete(key); try { localStorage.removeItem(DRAFT + key); } catch { /* nothing kept */ } }
function dropDrafts(start = '') {
  let kept = [];
  try { kept = Object.keys(localStorage).filter(k => k.startsWith(DRAFT)).map(k => k.slice(DRAFT.length)); } catch { /* nothing kept */ }
  [...drafts.keys(), ...kept].filter(k => k.startsWith(start)).forEach(dropDraft);
}
// An editor that was opened and left without a change is closed.
window.addEventListener('hashchange', () => { for (const [k, d] of drafts) if (!changed(d)) drafts.delete(k); });

// The notes of one document. get(k) gives { text, t } (t: the time of a timeline entry), set(k, note)
// stores a saved note and returns false to refuse it, draw(k) shows note k again.
function noteEditor(kind, id, { get, set, draw }) {
  const key = k => `${kind}/${id}/${k}`, box = k => document.getElementById('nx-' + k);
  const open = k => {
    if (!draftOf(key(k))) { const { text = '', t = '' } = get(k); keepDraft(key(k), { text, t, was: { text, t } }); draw(k); }
    const el = box(k);
    el?.focus(); el?.setSelectionRange(el.value.length, el.value.length);
  };
  const close = k => { dropDraft(key(k)); draw(k); view.querySelector(`[data-act="note-edit"][data-k="${k}"]`)?.focus(); };
  const state = d => (changed(d) ? 'Not saved yet' : '');
  const editor = (k, label, { rows = 2, placeholder = '', time = false } = {}) => {
    const d = draftOf(key(k));
    return `<div class="note-edit">
      ${time ? `<label class="sr" for="nt-${k}">Time</label><input type="datetime-local" id="nt-${k}" data-note="t" data-k="${k}" value="${esc(d.t)}">` : ''}
      <label class="sr" for="nx-${k}">${label}</label>
      <textarea id="nx-${k}" data-note="text" data-k="${k}" rows="${rows}" placeholder="${placeholder}">${esc(d.text)}</textarea>
      <div class="note-btns"><button type="button" class="btn small primary" data-act="note-save" data-k="${k}">Save</button>
        <button type="button" class="btn small ghost" data-act="note-cancel" data-k="${k}">Cancel</button><span class="hint" id="ns-${k}">${state(d)}</span></div></div>`;
  };
  const inner = (k, label) => {
    const { text } = get(k), editing = draftOf(key(k));
    return `<div class="note-head"><span>${label}</span>${editing ? '' : `<button type="button" class="link-btn" data-act="note-edit" data-k="${k}" aria-label="${text ? 'Edit' : 'Add'} ${label.toLowerCase()}">${text ? 'Edit' : 'Add'}</button>`}</div>
      ${editing ? editor(k, label, { rows: 4 }) : text ? `<p class="note-text">${esc(text)}</p>` : ''}`;
  };
  return {
    open, editor,
    editing: k => !!draftOf(key(k)),
    drop: k => dropDraft(key(k)),
    // A note that is a plain field of the document, with its label.
    field: (k, label) => `<div class="note" id="note-${k}" data-label="${label}">${inner(k, label)}</div>`,
    drawField(k) { const el = document.getElementById('note-' + k); if (el) el.innerHTML = inner(k, el.dataset.label); },
    input(el) {
      const k = el.dataset.k, d = draftOf(key(k));
      if (!d || (el.dataset.note === 't' && !el.value)) return; // a date field is empty while it is half typed
      d[el.dataset.note] = el.value;
      keepDraft(key(k), d);
      document.getElementById('ns-' + k).textContent = state(d);
    },
    actions: {
      'note-edit': btn => open(btn.dataset.k),
      'note-save'(btn) {
        const k = btn.dataset.k, d = draftOf(key(k));
        if (!d) return;
        const note = { text: d.text.trim(), t: d.t };
        if (changed(d) || k === 'new') { if (set(k, note) === false) return void box(k)?.focus(); ctx.touch(); }
        close(k);
      },
      'note-cancel'(btn) {
        const k = btn.dataset.k, d = draftOf(key(k));
        if (d && changed(d) && !confirmTap(btn, 'Tap again to discard')) return;
        close(k);
      },
    },
  };
}

// Spider chart of aroma scores (0 to 5 on each of AROMA_AXES). Small ones are a bare glyph; large ones are labelled.
function radar(vals, { size = 40, labels = false } = {}) {
  const N = AROMA_AXES.length, W = labels ? 300 : 100, H = labels ? 214 : 100, cx = W / 2, cy = H / 2, R = labels ? 74 : 44;
  const pt = (i, v) => { const a = -Math.PI / 2 + i * 2 * Math.PI / N; return [cx + Math.cos(a) * R * v / 5, cy + Math.sin(a) * R * v / 5]; };
  const poly = v => AROMA_AXES.map((_, i) => pt(i, typeof v === 'number' ? v : Math.max(0.25, v[i])).map(x => x.toFixed(1)).join(',')).join(' ');
  const top = vals ? AROMA_AXES.map((name, i) => [vals[i], name.toLowerCase()]).filter(x => x[0] >= 3).sort((a, b) => b[0] - a[0]).slice(0, 3).map(x => x[1]) : [];
  return `<svg class="radar" viewBox="0 0 ${W} ${H}" width="${size}" height="${Math.round(size * H / W)}" role="img" aria-label="${vals ? `Aroma: ${top.join(', ') || 'mild'}` : 'No aroma data'}">
    ${(labels ? [1, 2, 3, 4, 5] : [5]).map(v => `<polygon class="ring" points="${poly(v)}"/>`).join('')}
    ${labels ? AROMA_AXES.map((_, i) => { const [x, y] = pt(i, 5); return `<line class="spoke" x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"/>`; }).join('') : ''}
    ${vals ? `<polygon class="shape" points="${poly(vals)}"/>` : ''}
    ${labels ? AROMA_AXES.map((name, i) => { const [x, y] = pt(i, 5.75), c = Math.cos(-Math.PI / 2 + i * 2 * Math.PI / N); return `<text x="${x.toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="${c > 0.3 ? 'start' : c < -0.3 ? 'end' : 'middle'}">${name}</text>`; }).join('') : ''}
  </svg>`;
}
const hopAroma = name => byName(HOPS, name)?.aroma;
// Colour chip for a fermentable: a small round swatch of the malt's own colour.
// Malt colours run from 3 to 1300 EBC, so they are spread over the beer colour scale on a log curve;
// otherwise everything from light crystal upwards would look black.
function maltGlyph(ebc, size = 26) {
  return `<span class="chip" data-tip="${n(+ebc || 0, 0)} EBC · ${n(C.ebcToSrm(+ebc || 0), 0)} SRM"><svg class="radar malt" viewBox="0 0 100 100" width="${size}" height="${size}" role="img" aria-label="Colour ${n(+ebc || 0, 0)} EBC"><circle class="ring" cx="50" cy="50" r="45" style="fill:${C.srmToHex(40 * Math.log(1 + (+ebc || 0) / 8) / Math.log(1 + 1300 / 8))}"/></svg></span>`;
}
const aromaWords = vals => {
  const top = AROMA_AXES.map((name, i) => [vals[i], name.toLowerCase()]).filter(x => x[0] >= 3).sort((a, b) => b[0] - a[0]).slice(0, 3).map(x => x[1]);
  return top.length ? `Mostly ${top.join(', ').replace(/, ([^,]*)$/, ' and $1')}` : 'Mild, with no strong aroma note';
};
// How much an addition contributes to aroma, per gram: dry hops and whirlpool most, long boils nothing.
const aromaWeight = h => (h.use === 'dry hop' ? 1 : h.use === 'whirlpool' ? 0.8 : (h.use || 'boil') === 'boil' ? (h.time <= 5 ? 0.6 : h.time <= 10 ? 0.4 : h.time <= 20 ? 0.2 : 0) : 0);

// Attenuation as a ring: the filled share of the circle is the share of sugar the yeast eats.
function yeastGlyph(att, size = 26) {
  const a = Math.min(100, Math.max(0, +att || 0)), r = 38, c = 2 * Math.PI * r;
  return `<span class="chip" data-tip="${n(a, 0)} % attenuation"><svg class="radar yeast" viewBox="0 0 100 100" width="${size}" height="${size}" role="img" aria-label="Attenuation ${n(a, 0)} %"><circle class="ring" cx="50" cy="50" r="${r}"/><circle class="shape" cx="50" cy="50" r="${r}" stroke-dasharray="${(c * a / 100).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 50 50)"/></svg></span>`;
}
const miscWhen = m => ({
  mash: 'mash', boil: `boil · ${m.time ?? 0} min`, fermentation: 'fermenter', package: 'packaging',
}[m.use || 'boil'] + (m.type && m.type !== 'other' ? ` · ${m.type}` : ''));

const hopWhen = h => ({
  boil: `boil · ${h.time ?? 0} min`, 'first wort': 'first wort', mash: 'mash',
  whirlpool: `whirlpool · ${h.time ?? 0} min at ${h.temp ?? 80} °C`, 'dry hop': `dry hop · ${h.time ?? 0} days`,
}[h.use || 'boil']);

// Editable lists (fermentables, hops, readings…). Each renders into #sec-<name>.
const LISTS = {
  fermentables: {
    title: 'Fermentables', empty: 'No fermentables yet. Add your base malt first.',
    addAct: 'add-ferm', // opens the picker instead of adding a blank row
    // Name, weight and share of the grist. Type, potential and colour live in the popup (tap the name).
    row: (f, i) => `<div class="row compact">
      <button type="button" class="name-btn glyph" data-act="edit-ferm" data-i="${i}" aria-label="Edit ${esc(f.name || 'fermentable')}">${maltGlyph(f.color)}<span><strong>${esc(f.name || 'Unnamed fermentable')}</strong>${f.type && f.type !== 'grain' ? `<small>${esc(f.type)}</small>` : ''}</span></button>
      <label class="amt" for="f-fermentables-${i}-amount"><span class="sr">Kilograms of ${esc(f.name)}</span><input id="f-fermentables-${i}-amount" data-p="fermentables.${i}.amount" type="number" step="0.1" inputmode="decimal" value="${esc(f.amount ?? '')}"><span aria-hidden="true">kg</span></label>
      <output class="derived" id="d-fermentables-${i}"></output>
      <button type="button" class="icon-btn" data-act="remove" data-list="fermentables" data-i="${i}" aria-label="Remove ${esc(f.name || 'row')}">×</button></div>`,
  },
  hops: {
    title: 'Hops', empty: 'No hops yet.',
    addAct: 'add-hop',
    // Name with its timing, weight and IBU. Alpha, form and timing are edited in the popup (tap the name).
    row: (h, i) => `<div class="row compact">
      <button type="button" class="name-btn glyph" data-act="edit-hop" data-i="${i}" aria-label="Edit ${esc(h.name || 'hop')}">${radar(hopAroma(h.name), { size: 38 })}<span><strong>${esc(h.name || 'Unnamed hop')}</strong><small class="when">${esc(hopWhen(h))}</small></span></button>
      <label class="amt" for="f-hops-${i}-amount"><span class="sr">Grams of ${esc(h.name)}</span><input id="f-hops-${i}-amount" data-p="hops.${i}.amount" type="number" step="1" inputmode="decimal" value="${esc(h.amount ?? '')}"><span aria-hidden="true">g</span></label>
      <output class="derived" id="d-hops-${i}"></output>
      <button type="button" class="icon-btn" data-act="remove" data-list="hops" data-i="${i}" aria-label="Remove ${esc(h.name || 'row')}">×</button></div>`,
    footer: () => '<div id="hop-aroma"></div>',
  },
  yeasts: {
    title: 'Yeast', empty: 'No yeast yet. FG is estimated at 75% attenuation until you add one.',
    addAct: 'add-yeast',
    // Name with lab and form, and the number of packs. Lab, form and attenuation are edited in the popup (tap the name).
    row: (y, i) => `<div class="row compact">
      <button type="button" class="name-btn glyph" data-act="edit-yeast" data-i="${i}" aria-label="Edit ${esc(y.name || 'yeast')}">${yeastGlyph(y.attenuation)}<span><strong>${esc(y.name || 'Unnamed yeast')}</strong><small class="when">${esc([y.lab, y.form].filter(Boolean).join(' · '))}</small></span></button>
      <label class="amt" for="f-yeasts-${i}-amount"><span class="sr">Packs of ${esc(y.name)}</span><input id="f-yeasts-${i}-amount" data-p="yeasts.${i}.amount" type="number" step="1" min="0" inputmode="decimal" value="${esc(y.amount ?? '')}"><span aria-hidden="true">pk</span></label>
      <output class="derived">${Number.isFinite(+y.attenuation) && y.attenuation !== '' ? `${n(+y.attenuation, 0)} %` : ''}</output>
      <button type="button" class="icon-btn" data-act="remove" data-list="yeasts" data-i="${i}" aria-label="Remove ${esc(y.name || 'row')}">×</button></div>`,
  },
  miscs: {
    title: 'Other additions', empty: 'Finings, nutrients, spices and the like. Water salts go in the Water card.',
    addAct: 'add-misc',
    // Name with when it goes in, and the amount. Type, unit and timing are edited in the popup (tap the name).
    row: (m, i) => `<div class="row compact">
      <button type="button" class="name-btn" data-act="edit-misc" data-i="${i}" aria-label="Edit ${esc(m.name || 'addition')}"><strong>${esc(m.name || 'Unnamed addition')}</strong><small class="when">${esc(miscWhen(m))}</small></button>
      <label class="amt" for="f-miscs-${i}-amount"><span class="sr">${m.unit === 'each' ? 'Number' : m.unit === 'ml' ? 'Millilitres' : 'Grams'} of ${esc(m.name)}</span><input id="f-miscs-${i}-amount" data-p="miscs.${i}.amount" type="number" step="${m.unit === 'each' ? 1 : 'any'}" min="0" inputmode="decimal" value="${esc(m.amount ?? '')}"><span aria-hidden="true">${m.unit === 'each' ? '×' : esc(m.unit || 'g')}</span></label>
      <output class="derived"></output>
      <button type="button" class="icon-btn" data-act="remove" data-list="miscs" data-i="${i}" aria-label="Remove ${esc(m.name || 'row')}">×</button></div>`,
  },
  mash: {
    title: 'Mash', empty: 'No mash steps (extract brew).',
    blank: () => ({ name: 'Step', temp: 66, time: 60 }),
    cols: () => [{ f: 'name', label: 'Step', cls: 'w-name' }, { f: 'temp', label: '°C', num: 1 }, { f: 'time', label: 'Min', num: 1 }],
    footer: () => '<div id="water" class="summary"></div>',
  },
  fermentation: {
    title: 'Fermentation', empty: 'No fermentation steps.',
    blank: () => ({ name: 'Step', temp: 19, days: 7 }),
    cols: () => [{ f: 'name', label: 'Step', cls: 'w-name' }, { f: 'temp', label: '°C', num: 1 }, { f: 'days', label: 'Days', num: 1 }],
  },
  readings: {
    title: 'Fermentation log', empty: 'No readings yet. Add one each time you take a gravity sample.',
    blank: () => ({ date: today(), sg: null, temp: null, note: '' }),
    cols: () => [
      { f: 'date', label: 'Date', type: 'date' },
      { f: 'sg', label: 'Gravity', num: 1, step: 0.001 },
      { f: 'temp', label: '°C', num: 1 },
      { f: 'note', label: 'Note', cls: 'w-name' },
    ],
    footer: () => '<div id="chart"></div>',
  },
};

function renderList(name) {
  const cfg = LISTS[name];
  const items = (ctx.doc[name] ??= []);
  const sec = $('#sec-' + name);
  if (!sec) return;
  sec.innerHTML = `<div class="sec-head"><h2>${cfg.title}</h2><button type="button" class="btn small" data-act="${cfg.addAct || 'add'}" data-list="${name}">Add</button></div>` +
    (items.length ? items.map((it, i) => cfg.row ? cfg.row(it, i) : `<div class="row">${cfg.cols(it).map(c => field(c, `${name}.${i}.${c.f}`, it[c.f])).join('')}` +
      (cfg.derived ? `<output class="derived" id="d-${name}-${i}"></output>` : '') +
      `<button type="button" class="icon-btn" data-act="remove" data-list="${name}" data-i="${i}" aria-label="Remove ${esc(it.name || 'row')}">×</button></div>`).join('')
      : `<p class="empty">${cfg.empty}</p>`) + (cfg.footer?.() ?? '');
}

// Popup for adding a fermentable (index null) or editing one. Pick from the built-in list or type your own.
const FERM_TYPES = ['grain', 'sugar', 'extract', 'dry extract', 'honey', 'other'];
function fermentableDialog(recipe, index, done) {
  const editing = index != null;
  const item = editing ? clone(recipe.fermentables[index]) : { name: '', type: 'grain', amount: 1, potential: 1.037, color: 6 };
  document.querySelector('dialog.sheet')?.remove();
  const dlg = document.createElement('dialog');
  dlg.className = 'sheet';
  dlg.innerHTML = `<form novalidate>
    <div class="sec-head"><h2>${editing ? 'Edit fermentable' : 'Add fermentable'}</h2><button type="button" class="icon-btn" data-x aria-label="Close">×</button></div>
    <label class="fld" for="fd-name"><span>Name</span><input id="fd-name" type="search" autocomplete="off" placeholder="Search malts, sugars and extracts" value="${esc(item.name)}"></label>
    <div class="picks" id="fd-picks"></div>
    <p class="hint" id="fd-note" role="status"></p>
    <div class="row"><label class="fld" for="fd-amount"><span>Amount, kg</span><input id="fd-amount" type="number" step="0.1" min="0" inputmode="decimal" value="${esc(item.amount ?? '')}"></label></div>
    <details id="fd-more"${editing ? " open" : ""}><summary>Type, potential and colour</summary><div class="row">
      <label class="fld" for="fd-type"><span>Type</span><select id="fd-type">${FERM_TYPES.map(t => `<option${t === item.type ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="fld" for="fd-potential"><span>Potential SG</span><input id="fd-potential" type="number" step="0.001" inputmode="decimal"></label>
      <label class="fld" for="fd-color"><span>Colour, EBC</span><input id="fd-color" type="number" step="1" inputmode="decimal"></label>
    </div><p class="hint" id="fd-srm"></p></details>
    ${editing ? '<div id="fd-subs"></div>' : ''}
    <div class="foot-actions">
      <button type="submit" class="btn primary">${editing ? 'Done' : 'Add to recipe'}</button>
      <button type="button" class="btn" data-x>Cancel</button>
    </div></form>`;
  document.body.append(dlg);
  const el = id => dlg.querySelector('#fd-' + id);
  const showSrm = () => { el('srm').textContent = Number.isFinite(+item.color) ? `${n(+item.color, 0)} EBC is ${n(C.ebcToSrm(+item.color), 0)} SRM. EBC is the European scale and runs about twice the SRM number.` : ''; };
  const fillDetails = () => { el('type').value = item.type || 'grain'; el('potential').value = item.potential ?? ''; el('color').value = item.color ?? ''; showSrm(); };
  const drawPicks = () => {
    const q = item.name.trim().toLowerCase(), exact = byName(FERMENTABLES, item.name);
    const hits = editing && exact ? [] : FERMENTABLES.filter(f => !q || exact || f.name.toLowerCase().includes(q));
    el('picks').innerHTML = hits.map(f => `<button type="button" class="pick${f === exact ? ' on' : ''}" data-n="${esc(f.name)}"><span>${esc(f.name)}</span><small>${f.type !== 'grain' ? f.type + ' · ' : ''}${f.color} EBC</small></button>`).join('');
    el('picks').hidden = !hits.length;
    const custom = q && !exact;
    el('note').textContent = custom ? (hits.length ? 'Pick one from the list, or keep typing to add your own.' : `"${item.name.trim()}" is not in the list. Set its type, potential and colour below.`) : '';
    if (custom && !hits.length) el('more').open = true;
    if (exact) el('picks').querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  };
  const adopt = hit => { Object.assign(item, { name: hit.name, type: hit.type, potential: hit.potential, color: hit.color }); fillDetails(); };
  // Substitutes: similar fermentables, with the weight that keeps this one's gravity contribution.
  const swapAmount = hit => +(((+item.potential || 1.037) - 1) * (+item.amount || 0) / (hit.potential - 1)).toFixed(2);
  const drawSubs = () => {
    if (!editing) return;
    const subs = item.name.trim() ? similarFermentables(item) : [];
    el('subs').innerHTML = subs.length ? `<h3>Swap for something similar</h3><div class="picks">${subs.map(f =>
      `<button type="button" class="pick sub" data-s="${esc(f.name)}"><span>${esc(f.name)}</span><small>${f.type !== 'grain' ? f.type + ' · ' : ''}${f.color} EBC · ${n(swapAmount(f), 2)} kg</small></button>`).join('')}</div>
      <p class="hint">Amounts shown keep the same gravity as ${n(+item.amount || 0, 2)} kg of ${esc(item.name)}.</p>` : '';
  };
  dlg.addEventListener('input', e => {
    const t = e.target;
    if (t === el('name')) { item.name = t.value; const hit = byName(FERMENTABLES, t.value); if (hit) adopt(hit); drawPicks(); }
    else if (t === el('amount')) item.amount = t.value === '' ? null : parseFloat(t.value);
    else if (t === el('type')) item.type = t.value;
    else if (t === el('potential')) item.potential = parseFloat(t.value);
    else if (t === el('color')) { item.color = parseFloat(t.value); showSrm(); }
    drawSubs();
  });
  dlg.addEventListener('click', e => {
    const swap = e.target.closest('.sub');
    if (swap) {
      const hit = byName(FERMENTABLES, swap.dataset.s), was = item.name, amount = swapAmount(hit);
      adopt(hit);
      item.amount = amount;
      el('name').value = item.name; el('amount').value = amount;
      drawPicks(); drawSubs();
      el('note').textContent = `Swapped ${was} for ${hit.name} at ${n(amount, 2)} kg. Press Done to keep it.`;
      return;
    }
    const pick = e.target.closest('.pick');
    if (pick) { adopt(byName(FERMENTABLES, pick.dataset.n)); el('name').value = item.name; drawPicks(); el('amount').focus(); el('amount').select(); return; }
    if (e.target.closest('[data-x]') || e.target === dlg) dlg.close(); // close button, Cancel, or a tap on the backdrop
  });
  dlg.querySelector('form').addEventListener('submit', e => {
    e.preventDefault();
    item.name = item.name.trim();
    if (!item.name) { el('note').textContent = 'Give the fermentable a name first.'; el('name').focus(); return; }
    if (!Number.isFinite(item.potential)) item.potential = 1.037;
    if (!Number.isFinite(item.color)) item.color = 0;
    if (editing) recipe.fermentables[index] = item; else recipe.fermentables.push(item);
    dlg.close();
    done();
  });
  dlg.addEventListener('close', () => dlg.remove());
  fillDetails();
  drawPicks();
  drawSubs();
  dlg.showModal();
  if (editing) { el('amount').focus(); el('amount').select(); } else el('name').focus();
}

// Popup for adding a hop (index null) or editing one, with substitutes when editing.
const HOP_USES = ['boil', 'first wort', 'whirlpool', 'dry hop', 'mash'];
function hopDialog(recipe, index, done) {
  const editing = index != null;
  const item = editing ? clone(recipe.hops[index]) : { name: '', amount: 20, alpha: 6, form: 'pellet', use: 'boil', time: 60 };
  document.querySelector('dialog.sheet')?.remove();
  const dlg = document.createElement('dialog');
  dlg.className = 'sheet';
  dlg.innerHTML = `<form novalidate>
    <div class="sec-head"><h2>${editing ? 'Edit hop' : 'Add hop'}</h2><button type="button" class="icon-btn" data-x aria-label="Close">×</button></div>
    <label class="fld" for="hd-name"><span>Name</span><input id="hd-name" type="search" autocomplete="off" placeholder="Search hops" value="${esc(item.name)}"></label>
    <div class="picks" id="hd-picks"></div>
    <p class="hint" id="hd-note" role="status"></p>
    <div id="hd-aroma"></div>
    <div class="row">
      <label class="fld" for="hd-amount"><span>Amount, g</span><input id="hd-amount" type="number" step="1" min="0" inputmode="decimal" value="${esc(item.amount ?? '')}"></label>
      <label class="fld" for="hd-alpha"><span>Alpha acid %</span><input id="hd-alpha" type="number" step="0.1" min="0" inputmode="decimal" value="${esc(item.alpha ?? '')}"></label>
    </div>
    <div class="row" id="hd-timing"></div>
    <div class="row"><label class="fld" for="hd-form"><span>Form</span><select id="hd-form">${['pellet', 'leaf'].map(f => `<option${f === (item.form || 'pellet') ? ' selected' : ''}>${f}</option>`).join('')}</select></label></div>
    ${editing ? '<div id="hd-subs"></div>' : ''}
    <div class="foot-actions">
      <button type="submit" class="btn primary">${editing ? 'Done' : 'Add to recipe'}</button>
      <button type="button" class="btn" data-x>Cancel</button>
    </div></form>`;
  document.body.append(dlg);
  const el = id => dlg.querySelector('#hd-' + id);
  const drawTiming = () => {
    const timed = ['boil', 'whirlpool', 'dry hop'].includes(item.use);
    el('timing').innerHTML = `<label class="fld" for="hd-use"><span>Use</span><select id="hd-use">${HOP_USES.map(u => `<option${u === item.use ? ' selected' : ''}>${u}</option>`).join('')}</select></label>` +
      (timed ? `<label class="fld" for="hd-time"><span>${item.use === 'dry hop' ? 'Days' : item.use === 'boil' ? 'Minutes from the end' : 'Minutes'}</span><input id="hd-time" type="number" step="${item.use === 'dry hop' ? 1 : 5}" min="0" inputmode="decimal" value="${esc(item.time ?? '')}"></label>` : '') +
      (item.use === 'whirlpool' ? `<label class="fld" for="hd-temp"><span>Temp °C</span><input id="hd-temp" type="number" step="1" inputmode="decimal" value="${esc(item.temp ?? 80)}"></label>` : '');
  };
  const drawPicks = () => {
    const q = item.name.trim().toLowerCase(), exact = byName(HOPS, item.name);
    const hits = editing && exact ? [] : HOPS.filter(h => !q || exact || h.name.toLowerCase().includes(q));
    el('picks').innerHTML = hits.map(h => `<button type="button" class="pick${h === exact ? ' on' : ''}" data-n="${esc(h.name)}"><span>${esc(h.name)}</span><small>${h.alpha} % · ${h.group}</small></button>`).join('');
    el('picks').hidden = !hits.length;
    el('note').textContent = q && !exact ? (hits.length ? 'Pick one from the list, or keep typing to add your own.' : `"${item.name.trim()}" is not in the list. Set its alpha acid below.`) : '';
    if (exact) el('picks').querySelector('.on')?.scrollIntoView({ block: 'nearest' });
    el('aroma').innerHTML = exact ? `<div class="aroma-box">${radar(exact.aroma, { size: 300, labels: true })}<p class="hint">${aromaWords(exact.aroma)}.</p></div>`
      : q && !hits.length ? '<p class="hint">No aroma chart for hops outside the built-in list.</p>' : '';
  };
  const adopt = hit => { item.name = hit.name; item.alpha = hit.alpha; el('alpha').value = hit.alpha; };
  // Hot-side swaps keep the bitterness (grams scale with alpha); dry hops keep their weight.
  const swapAmount = hit => (item.use === 'dry hop' ? +item.amount || 0 : Math.round((+item.amount || 0) * (+item.alpha || hit.alpha) / hit.alpha));
  const drawSubs = () => {
    if (!editing) return;
    const subs = item.name.trim() ? similarHops(item) : [];
    el('subs').innerHTML = subs.length ? `<h3>Swap for something similar</h3><div class="picks">${subs.map(h =>
      `<button type="button" class="pick sub glyph" data-s="${esc(h.name)}">${radar(h.aroma, { size: 34 })}<span>${esc(h.name)}</span><small>${h.alpha} % · ${swapAmount(h)} g</small></button>`).join('')}</div>
      <p class="hint">${item.use === 'dry hop' ? 'Dry hops keep the same weight.' : `Amounts shown keep the same bitterness as ${n(+item.amount || 0, 0)} g at ${n(+item.alpha || 0, 1)} %.`}</p>` : '';
  };
  dlg.addEventListener('input', e => {
    const t = e.target, numOr = v => (v === '' ? null : parseFloat(v));
    if (t === el('name')) { item.name = t.value; const hit = byName(HOPS, t.value); if (hit) adopt(hit); drawPicks(); }
    else if (t === el('amount')) item.amount = numOr(t.value);
    else if (t === el('alpha')) item.alpha = numOr(t.value);
    else if (t === el('form')) item.form = t.value;
    else if (t.id === 'hd-time') item.time = numOr(t.value);
    else if (t.id === 'hd-temp') item.temp = numOr(t.value);
    else if (t.id === 'hd-use') {
      item.use = t.value;
      item.time = { boil: 60, whirlpool: 20, 'dry hop': 4 }[item.use] ?? null; // a sensible start for the new use
      if (item.use === 'whirlpool') item.temp ??= 80;
      drawTiming();
      el('use').focus();
    }
    drawSubs();
  });
  dlg.addEventListener('click', e => {
    const swap = e.target.closest('.sub');
    if (swap) {
      const hit = byName(HOPS, swap.dataset.s), was = item.name, amount = swapAmount(hit);
      adopt(hit);
      item.amount = amount;
      el('name').value = item.name; el('amount').value = amount;
      drawPicks(); drawSubs();
      el('note').textContent = `Swapped ${was} for ${hit.name}: ${amount} g at ${hit.alpha} %. Press Done to keep it.`;
      return;
    }
    const pick = e.target.closest('.pick');
    if (pick) { adopt(byName(HOPS, pick.dataset.n)); el('name').value = item.name; drawPicks(); el('amount').focus(); el('amount').select(); return; }
    if (e.target.closest('[data-x]') || e.target === dlg) dlg.close();
  });
  dlg.querySelector('form').addEventListener('submit', e => {
    e.preventDefault();
    item.name = item.name.trim();
    if (!item.name) { el('note').textContent = 'Give the hop a name first.'; el('name').focus(); return; }
    if (!Number.isFinite(item.alpha)) item.alpha = 0;
    if (!['boil', 'whirlpool', 'dry hop'].includes(item.use)) delete item.time;
    if (item.use !== 'whirlpool') delete item.temp;
    if (editing) recipe.hops[index] = item; else recipe.hops.push(item);
    dlg.close();
    done();
  });
  dlg.addEventListener('close', () => dlg.remove());
  drawTiming();
  drawPicks();
  drawSubs();
  dlg.showModal();
  if (editing) { el('amount').focus(); el('amount').select(); } else el('name').focus();
}

// Popup for adding a yeast (index null) or editing one. Pick from the built-in list or type your own.
const YEAST_FORMS = ['dry', 'liquid', 'slurry', 'culture'];
function yeastDialog(recipe, index, done) {
  const editing = index != null;
  const item = editing ? clone(recipe.yeasts[index]) : { name: '', lab: '', form: 'dry', attenuation: 75, amount: 1 };
  document.querySelector('dialog.sheet')?.remove();
  const dlg = document.createElement('dialog');
  dlg.className = 'sheet';
  dlg.innerHTML = `<form novalidate>
    <div class="sec-head"><h2>${editing ? 'Edit yeast' : 'Add yeast'}</h2><button type="button" class="icon-btn" data-x aria-label="Close">×</button></div>
    <label class="fld" for="yd-name"><span>Name</span><input id="yd-name" type="search" autocomplete="off" placeholder="Search yeasts" value="${esc(item.name)}"></label>
    <div class="picks" id="yd-picks"></div>
    <p class="hint" id="yd-note" role="status"></p>
    <div class="row">
      <label class="fld" for="yd-amount"><span>Packs</span><input id="yd-amount" type="number" step="1" min="0" inputmode="decimal" value="${esc(item.amount ?? '')}"></label>
      <label class="fld" for="yd-att"><span>Attenuation %</span><input id="yd-att" type="number" step="1" min="0" max="100" inputmode="decimal" value="${esc(item.attenuation ?? '')}"></label>
    </div>
    <div class="row">
      <label class="fld" for="yd-lab"><span>Lab</span><input id="yd-lab" autocomplete="off" value="${esc(item.lab || '')}"></label>
      <label class="fld" for="yd-form"><span>Form</span><select id="yd-form">${YEAST_FORMS.map(f => `<option${f === (item.form || 'dry') ? ' selected' : ''}>${f}</option>`).join('')}</select></label>
    </div>
    <p class="hint">Attenuation sets the estimated FG. Use the lab's figure, or your own from past brews.</p>
    <div class="foot-actions">
      <button type="submit" class="btn primary">${editing ? 'Done' : 'Add to recipe'}</button>
      <button type="button" class="btn" data-x>Cancel</button>
    </div></form>`;
  document.body.append(dlg);
  const el = id => dlg.querySelector('#yd-' + id);
  const drawPicks = () => {
    const q = item.name.trim().toLowerCase(), exact = byName(YEASTS, item.name);
    const hits = editing && exact ? [] : YEASTS.filter(y => !q || exact || `${y.name} ${y.lab}`.toLowerCase().includes(q));
    el('picks').innerHTML = hits.map(y => `<button type="button" class="pick${y === exact ? ' on' : ''}" data-n="${esc(y.name)}"><span>${esc(y.name)}</span><small>${esc(y.lab)} · ${y.attenuation} %</small></button>`).join('');
    el('picks').hidden = !hits.length;
    el('note').textContent = q && !exact ? (hits.length ? 'Pick one from the list, or keep typing to add your own.' : `"${item.name.trim()}" is not in the list. Set its attenuation below.`) : '';
    if (exact) el('picks').querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  };
  const adopt = hit => {
    Object.assign(item, { name: hit.name, lab: hit.lab, form: hit.form, attenuation: hit.attenuation });
    el('lab').value = hit.lab; el('form').value = hit.form; el('att').value = hit.attenuation;
  };
  dlg.addEventListener('input', e => {
    const t = e.target, numOr = v => (v === '' ? null : parseFloat(v));
    if (t === el('name')) { item.name = t.value; const hit = byName(YEASTS, t.value); if (hit) adopt(hit); drawPicks(); }
    else if (t === el('amount')) item.amount = numOr(t.value);
    else if (t === el('att')) item.attenuation = numOr(t.value);
    else if (t === el('lab')) item.lab = t.value;
    else if (t === el('form')) item.form = t.value;
  });
  dlg.addEventListener('click', e => {
    const pick = e.target.closest('.pick');
    if (pick) { adopt(byName(YEASTS, pick.dataset.n)); el('name').value = item.name; drawPicks(); el('amount').focus(); el('amount').select(); return; }
    if (e.target.closest('[data-x]') || e.target === dlg) dlg.close();
  });
  dlg.querySelector('form').addEventListener('submit', e => {
    e.preventDefault();
    item.name = item.name.trim();
    item.lab = (item.lab || '').trim();
    if (!item.name) { el('note').textContent = 'Give the yeast a name first.'; el('name').focus(); return; }
    if (!(item.attenuation > 0 && item.attenuation <= 100)) { el('note').textContent = 'Attenuation must be between 1 and 100 %.'; el('att').focus(); return; }
    if (editing) recipe.yeasts[index] = item; else (recipe.yeasts ??= []).push(item);
    dlg.close();
    done();
  });
  dlg.addEventListener('close', () => dlg.remove());
  drawPicks();
  dlg.showModal();
  if (editing) { el('amount').focus(); el('amount').select(); } else el('name').focus();
}

// Popup for adding an "other addition" (index null) or editing one: finings, nutrients, spices and so on.
// Types are the BeerJSON ones. Only boil additions have a time; the brew-day timer counts down to them.
const MISC_TYPES = ['fining', 'spice', 'herb', 'flavor', 'wood', 'water agent', 'other'];
const MISC_USES = [['mash', 'Mash'], ['boil', 'Boil'], ['fermentation', 'Fermenter'], ['package', 'Packaging']];
function miscDialog(recipe, index, done) {
  const editing = index != null;
  const item = editing ? clone(recipe.miscs[index]) : { name: '', type: 'other', amount: 1, unit: 'g', use: 'boil', time: 10 };
  const types = MISC_TYPES.includes(item.type) ? MISC_TYPES : [...MISC_TYPES, item.type];
  document.querySelector('dialog.sheet')?.remove();
  const dlg = document.createElement('dialog');
  dlg.className = 'sheet';
  dlg.innerHTML = `<form novalidate>
    <div class="sec-head"><h2>${editing ? 'Edit addition' : 'Add addition'}</h2><button type="button" class="icon-btn" data-x aria-label="Close">×</button></div>
    <label class="fld" for="md-name"><span>Name</span><input id="md-name" autocomplete="off" placeholder="For example Irish moss" value="${esc(item.name)}"></label>
    <p class="hint" id="md-note" role="status"></p>
    <div class="row">
      <label class="fld" for="md-amount"><span>Amount</span><input id="md-amount" type="number" step="any" min="0" inputmode="decimal" value="${esc(item.amount ?? '')}"></label>
      <label class="fld" for="md-unit"><span>Unit</span><select id="md-unit">${['g', 'ml', 'each'].map(u => `<option${u === (item.unit || 'g') ? ' selected' : ''}>${u}</option>`).join('')}</select></label>
    </div>
    <div class="row" id="md-timing"></div>
    <div class="row"><label class="fld" for="md-type"><span>Type</span><select id="md-type">${types.map(t => `<option${t === (item.type || 'other') ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label></div>
    <div class="foot-actions">
      <button type="submit" class="btn primary">${editing ? 'Done' : 'Add to recipe'}</button>
      <button type="button" class="btn" data-x>Cancel</button>
    </div></form>`;
  document.body.append(dlg);
  const el = id => dlg.querySelector('#md-' + id);
  const drawTiming = () => {
    el('timing').innerHTML = `<label class="fld" for="md-use"><span>Added</span><select id="md-use">${MISC_USES.map(([v, t]) => `<option value="${v}"${v === item.use ? ' selected' : ''}>${t}</option>`).join('')}</select></label>` +
      (item.use === 'boil' ? `<label class="fld" for="md-time"><span>Minutes from the end</span><input id="md-time" type="number" step="5" min="0" inputmode="decimal" value="${esc(item.time ?? '')}"></label>` : '');
  };
  dlg.addEventListener('input', e => {
    const t = e.target, numOr = v => (v === '' ? null : parseFloat(v));
    if (t === el('name')) item.name = t.value;
    else if (t === el('amount')) item.amount = numOr(t.value);
    else if (t === el('unit')) item.unit = t.value;
    else if (t === el('type')) item.type = t.value;
    else if (t.id === 'md-time') item.time = numOr(t.value);
    else if (t.id === 'md-use') { item.use = t.value; if (item.use === 'boil' && item.time == null) item.time = 10; drawTiming(); el('use').focus(); }
  });
  dlg.addEventListener('click', e => { if (e.target.closest('[data-x]') || e.target === dlg) dlg.close(); });
  dlg.querySelector('form').addEventListener('submit', e => {
    e.preventDefault();
    item.name = item.name.trim();
    if (!item.name) { el('note').textContent = 'Give the addition a name first.'; el('name').focus(); return; }
    if (item.use !== 'boil') delete item.time; else if (!Number.isFinite(item.time)) item.time = 0;
    if (editing) recipe.miscs[index] = item; else (recipe.miscs ??= []).push(item);
    dlg.close();
    done();
  });
  dlg.addEventListener('close', () => dlg.remove());
  drawTiming();
  dlg.showModal();
  if (editing) { el('amount').focus(); el('amount').select(); } else el('name').focus();
}

// Popup for choosing the beer style. Search the built-in BJCP list, see each style's ranges, and see
// which styles this recipe already fits. Anything typed that is not in the list can be kept as a custom style.
function styleDialog(recipe, stats, done) {
  document.querySelector('dialog.sheet')?.remove();
  const dlg = document.createElement('dialog');
  dlg.className = 'sheet';
  dlg.innerHTML = `<form novalidate>
    <div class="sec-head"><h2>Beer style</h2><button type="button" class="icon-btn" data-x aria-label="Close">×</button></div>
    <label class="fld" for="sd-q"><span>Search by name or BJCP number</span><input id="sd-q" type="search" autocomplete="off" placeholder="pale, stout, 21A…"></label>
    <div class="picks tall" id="sd-picks"></div>
    <div class="foot-actions">${recipe.style ? '<button type="button" class="btn" data-clear>No style</button>' : ''}<button type="button" class="btn" data-x>Cancel</button></div>
  </form>`;
  document.body.append(dlg);
  const el = id => dlg.querySelector('#sd-' + id);
  const has = stats.og > 1.001; // nothing to compare against until the recipe has fermentables
  const within = (v, [lo, hi], d) => +v.toFixed(d) >= +lo.toFixed(d) && +v.toFixed(d) <= +hi.toFixed(d);
  const fit = st => [within(stats.og, st.og, 3), within(stats.fg, st.fg, 3), within(stats.ibu, st.ibu, 0), within(stats.srm, st.srm, 0), within(stats.abv, st.abv, 1)].filter(Boolean).length;
  const row = st => {
    const f = has ? fit(st) : 0, ebc = st.srm.map(v => Math.round(C.srmToEbc(v)));
    return `<button type="button" class="pick style${st.name === recipe.style ? ' on' : ''}" data-n="${esc(st.name)}">
      <span class="st"><span><b>${st.code}</b> ${esc(st.name)}</span>
        <small>OG&nbsp;${st.og[0].toFixed(3)}–${st.og[1].toFixed(3)} · ${st.ibu[0]}–${st.ibu[1]}&nbsp;IBU · ${ebc[0]}–${ebc[1]}&nbsp;EBC · ${st.abv[0]}–${st.abv[1]}&nbsp;%</small></span>
      ${f === 5 ? '<em class="fit yes">fits</em>' : f === 4 ? '<em class="fit near">close</em>' : ''}</button>`;
  };
  const draw = () => {
    const q = el('q').value.trim().toLowerCase();
    const hits = STYLES.filter(st => !q || st.name.toLowerCase().includes(q) || st.code.toLowerCase().startsWith(q));
    const best = !q && has ? STYLES.map(st => [fit(st), st]).filter(x => x[0] >= 4).sort((a, b) => b[0] - a[0]).slice(0, 4).map(x => x[1]) : [];
    const custom = q && !findStyle(q) && (!hits.length || q.length >= 4) ? `<button type="button" class="pick style" data-custom><span class="st"><span>Use “${esc(el('q').value.trim())}” as a custom style</span><small>No guideline ranges are shown for custom styles.</small></span></button>` : '';
    el('picks').innerHTML = (best.length ? `<h3>Closest to this recipe</h3>${best.map(row).join('')}<h3>All styles</h3>` : '')
      + hits.map(row).join('') + custom || '<p class="hint pad">No styles match.</p>';
  };
  const choose = name => { recipe.style = name; dlg.close(); done(); };
  dlg.addEventListener('input', draw);
  dlg.addEventListener('click', e => {
    const pick = e.target.closest('.pick');
    if (pick) return choose(pick.hasAttribute('data-custom') ? el('q').value.trim() : pick.dataset.n);
    if (e.target.closest('[data-clear]')) return choose('');
    if (e.target.closest('[data-x]') || e.target === dlg) dlg.close();
  });
  // Enter picks the first match.
  dlg.querySelector('form').addEventListener('submit', e => { e.preventDefault(); el('picks').querySelector('.pick')?.click(); });
  dlg.addEventListener('close', () => dlg.remove());
  draw();
  dlg.showModal();
  el('picks').querySelector('.pick.on')?.scrollIntoView({ block: 'center' });
  el('q').focus();
}

const listActions = {
  add(b) { (ctx.doc[b.dataset.list] ??= []).push(LISTS[b.dataset.list].blank()); ctx.touch(); renderList(b.dataset.list); ctx.update?.(); },
  remove(b) { ctx.doc[b.dataset.list].splice(+b.dataset.i, 1); ctx.touch(); renderList(b.dataset.list); ctx.update?.(); },
};

// Save button shared by the recipe and brew pages.
function saveState(kind, id) {
  const b = $('#save-btn');
  if (!b) return;
  const dirty = store.isDirty(kind, id);
  b.disabled = !dirty || !store.canWrite;
  b.textContent = !store.canWrite ? 'Saved on this device' : dirty ? store.words.save : store.words.saved;
  const r = $('#revert-btn');
  if (r) r.hidden = !(dirty && store.canWrite);
}
async function commit(kind, id) {
  try { await store.push(kind, id); toast(store.words.done); } catch (e) { toast(e.message, true); }
}

// ---------- view plumbing ----------
let ctx = {};
view.addEventListener('input', e => {
  const t = e.target, path = t.dataset.p;
  if (!path) return ctx.raw?.(t);
  const value = t.type === 'checkbox' ? t.checked : t.type === 'number' ? (t.value === '' ? null : parseFloat(t.value)) : t.value;
  setPath(ctx.doc, path, value);
  ctx.touch();
  ctx.update?.();
});
view.addEventListener('change', e => ctx.change?.(e.target));
// True while a mouse button or a finger is down. A list is not drawn again under a press,
// because the click that follows would then find another row, or none.
let pressed = false;
document.addEventListener('pointerdown', () => { pressed = true; }, true);
for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, () => setTimeout(() => { pressed = false; }, 0), true);
view.addEventListener('submit', e => { e.preventDefault(); ctx.submit?.(e.target); });
view.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  const fn = b && ctx.actions?.[b.dataset.act];
  if (fn) { e.preventDefault(); fn(b); }
});

// ---------- recipe versions ----------
// Every version of a recipe is its own document. They share a `family` (the id of the first
// version) and count up from version 1. Recipes from before versions existed have neither
// field: they are version 1 of a family named after their own id.
const familyOf = (id, r) => r?.family || id;
const versionOf = r => +r?.version || 1;
const vName = r => (versionOf(r) > 1 ? `${r.name} v${versionOf(r)}` : r.name);
function versionsOf(family) {
  return store.list('recipes').filter(x => familyOf(x.id, x.data) === family).sort((a, b) => versionOf(a.data) - versionOf(b.data));
}
// Recipe names are unique: only the versions of one recipe share a name.
const nameKey = s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
const nameTaken = (name, exceptFamily = null) =>
  store.list('recipes').some(x => familyOf(x.id, x.data) !== exceptFamily && nameKey(x.data.name) === nameKey(name));
// A free name based on `name`: "Name", then "Name 2", "Name 3" and so on.
function freeName(name) {
  const base = String(name || '').trim() || 'Untitled';
  let out = base, i = 2;
  while (nameTaken(out)) out = `${base} ${i++}`;
  return out;
}

// The newest version of each recipe: what the recipe list and the brew picker show.
function latestOnly(list) {
  const best = new Map();
  for (const x of list) {
    const f = familyOf(x.id, x.data), cur = best.get(f);
    if (!cur || versionOf(x.data) > versionOf(cur.data)) best.set(f, x);
  }
  return [...best.values()];
}
// In the brew queue, a recipe's place passes to its newest version.
function swapInQueue(oldId, newId) {
  const order = store.get('settings', 'settings')?.brewOrder || [];
  if (!order.includes(oldId)) return;
  saveQueue(order.map(x => (x === oldId ? newId : x)).filter((x, i, a) => a.indexOf(x) === i));
}

// Popup: a new version of recipe `id`. It starts as a copy and takes the next free number.
function newVersionDialog(id) {
  const r = store.get('recipes', id), family = familyOf(id, r);
  const all = versionsOf(family), next = versionOf(all.at(-1)?.data) + 1;
  sheetDialog(`<div class="sec-head"><h2>New version</h2><button type="button" class="icon-btn" data-x aria-label="Close">×</button></div>
    <p class="hint">Version ${next} starts as a copy of version ${versionOf(r)}. Version ${versionOf(r)} stays as it is, and brews made from it keep their link to it.</p>
    <div class="row"><label class="fld w-name" for="nv-note"><span>What will change</span><input id="nv-note" autocomplete="off" placeholder="For example less crystal, more Citra"></label></div>
    <div class="foot-actions"><button type="submit" class="btn primary">Create version ${next}</button><button type="button" class="btn" data-x>Cancel</button></div>`,
  dlg => {
    const copy = clone(r), nid = `${slug(r.name)}-v${next}-${uid()}`;
    Object.assign(copy, { family, version: next, versionNote: dlg.querySelector('#nv-note').value.trim(), created: today(), modified: today() });
    if (!copy.versionNote) delete copy.versionNote;
    store.put('recipes', nid, copy);
    swapInQueue(all.at(-1).id, nid);
    location.hash = '#recipe/' + nid;
    toast(`Version ${next} created.`);
  });
}

// Popup: a new recipe with its own name, blank or started from another recipe.
function newRecipeDialog(baseId = '') {
  const choices = latestOnly(store.list('recipes')).sort((a, b) => a.data.name.localeCompare(b.data.name));
  if (baseId && !choices.some(x => x.id === baseId)) choices.unshift({ id: baseId, data: store.get('recipes', baseId) }); // an older version
  const base = baseId && store.get('recipes', baseId);
  sheetDialog(`<div class="sec-head"><h2>New recipe</h2><button type="button" class="icon-btn" data-x aria-label="Close">×</button></div>
    <div class="row"><label class="fld w-name" for="nr-name"><span>Name</span><input id="nr-name" autocomplete="off" value="${base ? '' : 'New recipe'}" placeholder="A name of its own"></label></div>
    <div class="row"><label class="fld w-name" for="nr-base"><span>Start from</span><select id="nr-base"><option value="">A blank recipe</option>${choices.map(x => `<option value="${x.id}"${x.id === baseId ? ' selected' : ''}>${esc(vName(x.data))}</option>`).join('')}</select></label></div>
    <p class="hint" id="nr-note" role="status">${base ? 'The new recipe starts as a copy and remembers what it was based on. To change this recipe and keep its name, make a new version instead.' : ''}</p>
    <div class="foot-actions"><button type="submit" class="btn primary">Create recipe</button><button type="button" class="btn" data-x>Cancel</button></div>`,
  dlg => {
    const name = dlg.querySelector('#nr-name').value.trim(), from = dlg.querySelector('#nr-base').value, src = from && store.get('recipes', from);
    const note = dlg.querySelector('#nr-note');
    if (!name) { note.textContent = 'Give the recipe a name.'; dlg.querySelector('#nr-name').focus(); return false; }
    if (nameTaken(name)) {
      note.textContent = `There is already a recipe called ${name}. Choose another name, or open that recipe and make a new version of it.`;
      dlg.querySelector('#nr-name').focus();
      return false;
    }
    let r;
    if (src) {
      r = clone(src);
      for (const k of ['family', 'version', 'versionNote', 'pumpClip']) delete r[k];
      Object.assign(r, { name, status: 'planning', basedOn: { id: from, name: src.name, version: versionOf(src) } });
    } else r = blankRecipe(defaultProfile());
    Object.assign(r, { name, created: today(), modified: today() });
    const id = `${slug(name)}-${uid()}`;
    store.put('recipes', id, r);
    location.hash = '#recipe/' + id;
  }, dlg => dlg.querySelector('#nr-name').focus());
}

// A small popup with a form. onSubmit(dlg) returns false to keep it open.
function sheetDialog(html, onSubmit, onOpen) {
  document.querySelector('dialog.sheet')?.remove();
  const dlg = document.createElement('dialog');
  dlg.className = 'sheet';
  dlg.innerHTML = `<form novalidate>${html}</form>`;
  document.body.append(dlg);
  dlg.addEventListener('click', e => { if (e.target.closest('[data-x]') || e.target === dlg) dlg.close(); });
  dlg.querySelector('form').addEventListener('submit', e => { e.preventDefault(); if (onSubmit(dlg) !== false) dlg.close(); });
  dlg.addEventListener('close', () => dlg.remove());
  dlg.showModal();
  (onOpen || (d => d.querySelector('input')?.focus()))(dlg);
}

// Press and hold an item for a menu. `open(item)` runs after HOLD_MENU_MS with the finger still,
// and also for the right mouse button. The lift of the finger after a hold must not count as a
// tap, on the item or on the menu that now covers it, so that one click is swallowed.
const HOLD_MENU_MS = 500;
let swallowClick = false;
document.addEventListener('click', e => { if (swallowClick) { e.stopPropagation(); e.preventDefault(); } }, true);
function holdMenu(el, selector, open) {
  let timer = 0, opened = 0;
  const show = item => {
    if (Date.now() - opened < 1000) return; // Android reports a long press itself too (contextmenu)
    opened = Date.now();
    swallowClick = true;
    const free = () => setTimeout(() => { swallowClick = false; }, 350);
    for (const kind of ['pointerup', 'pointercancel', 'touchend']) window.addEventListener(kind, free, { once: true, capture: true });
    setTimeout(() => { swallowClick = false; }, 4000); // in case no such event arrives
    try { navigator.vibrate?.(15); } catch { /* not allowed */ }
    open(item);
  };
  el.addEventListener('pointerdown', e => {
    const item = e.target.closest(selector);
    clearTimeout(timer);
    if (!item || e.pointerType === 'mouse') return; // a mouse has its right button
    const stop = () => {
      clearTimeout(timer);
      for (const kind of ['pointermove', 'pointerup', 'pointercancel']) el.removeEventListener(kind, watch);
    };
    const watch = ev => { if (ev.type !== 'pointermove' || Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) > HOLD_SLOP) stop(); };
    for (const kind of ['pointermove', 'pointerup', 'pointercancel']) el.addEventListener(kind, watch);
    timer = setTimeout(() => { stop(); show(item); }, HOLD_MENU_MS);
  });
  el.addEventListener('contextmenu', e => {
    const item = e.target.closest(selector);
    if (!item) return;
    e.preventDefault();
    clearTimeout(timer);
    const mouse = e.pointerType === 'mouse' || e.button === 2;
    show(item);
    if (mouse) swallowClick = false; // a right click sends no click to swallow
  });
}
// A popup with a heading and a list of choices: [{ v, name, about?, on? }]. `pick(v)` gets the choice.
function menuDialog(title, choices, pick) {
  sheetDialog(`<div class="sec-head"><h2>${esc(title)}</h2><button type="button" class="icon-btn" data-x aria-label="Close">×</button></div>
    <div class="picks">${choices.map(c => `<button type="button" class="pick${c.on ? ' on' : ''}" data-v="${esc(c.v)}"${c.on === undefined ? '' : ` aria-pressed="${!!c.on}"`}><span>${esc(c.name)}</span>${c.about ? `<small>${esc(c.about)}</small>` : ''}</button>`).join('')}</div>`,
  () => {}, dlg => {
    (dlg.querySelector('.pick.on') || dlg.querySelector('.pick'))?.focus();
    dlg.addEventListener('click', e => {
      const v = e.target.closest('.pick')?.dataset.v;
      if (v === undefined) return;
      dlg.close();
      pick(v);
    });
  });
}

// ---------- recipes list ----------
// The brew queue: recipe ids in the order you plan to brew them, kept in settings.json
// so one drag is one small commit. Ready recipes come first, then those in planning, then
// archived ones (which the list hides). Within each group the saved order applies, and
// recipes not in the saved order yet sit at the bottom of their group.
const statusOf = data => (data?.status === 'ready' || data?.status === 'archived' ? data.status : 'planning');
const STATUS_RANK = { ready: 0, planning: 1, archived: 2 };
function queued(items) {
  const pos = new Map((store.get('settings', 'settings')?.brewOrder || []).map((id, i) => [id, i]));
  return [...items].sort((a, b) => STATUS_RANK[statusOf(a.data)] - STATUS_RANK[statusOf(b.data)]
    || (pos.get(a.id) ?? 1e9) - (pos.get(b.id) ?? 1e9)
    || (b.data.modified || '').localeCompare(a.data.modified || '') || a.data.name.localeCompare(b.data.name));
}
// Give a recipe a new status (all its versions) and put it at the bottom of its new group.
function setStatus(id, status) {
  const r = store.get('recipes', id);
  for (const v of versionsOf(familyOf(id, r))) {
    if (statusOf(v.data) === status) continue;
    v.data.status = status; v.data.modified = today(); store.touch('recipes', v.id);
  }
  const latest = versionsOf(familyOf(id, r)).at(-1)?.id || id;
  const order = queued(latestOnly(store.list('recipes'))).map(x => x.id).filter(x => x !== latest);
  saveQueue([...order, latest]);
}
function saveQueue(ids) {
  const doc = clone(store.get('settings', 'settings') || {});
  doc.brewOrder = ids;
  store.put('settings', 'settings', doc);
}

// Drag rows by their grip (pointer or touch), or move them with the arrow keys. onMove(from, to) gets list indexes.
// A mouse drags at once. A finger must hold the grip still for HOLD_MS first, so a finger that
// scrolls the page and happens to start on a grip does not move a recipe.
const HOLD_MS = 300, HOLD_SLOP = 8; // how long to hold, and how far (px) the finger can move meanwhile
function enableReorder(list, onMove) {
  let dragging = false;
  // A touch on a grip scrolls the page (touch-action: pan-y in the stylesheet). Once a drag has
  // begun, this stops the scroll, and the pointer events below keep coming.
  list.addEventListener('touchmove', e => { if (dragging) e.preventDefault(); }, { passive: false });
  list.addEventListener('contextmenu', e => { if (e.target.closest('.grip')) e.preventDefault(); }); // a long press is ours
  list.addEventListener('pointerdown', e => {
    const grip = e.target.closest('.grip');
    if (!grip || e.button > 0 || dragging) return;
    if (e.pointerType === 'mouse') { e.preventDefault(); return void begin(grip, e); }
    let last = e;
    const stop = () => {
      clearTimeout(timer);
      for (const kind of ['pointermove', 'pointerup', 'pointercancel']) grip.removeEventListener(kind, watch);
    };
    // The finger moved or lifted before the time was up: a scroll or a tap, not a drag.
    const watch = ev => {
      if (ev.pointerId !== e.pointerId) return;
      last = ev;
      if (ev.type !== 'pointermove' || Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) > HOLD_SLOP) stop();
    };
    const timer = setTimeout(() => {
      stop();
      try { navigator.vibrate?.(15); } catch { /* not allowed */ } // a tick: the row is now in the hand
      begin(grip, last);
    }, HOLD_MS);
    for (const kind of ['pointermove', 'pointerup', 'pointercancel']) grip.addEventListener(kind, watch);
  });
  function begin(grip, e) {
    const rows = [...list.querySelectorAll('.q-row')], row = grip.closest('.q-row'), from = rows.indexOf(row);
    if (from < 0) return; // the list was drawn again during the hold
    const rects = rows.map(r => { const box = r.getBoundingClientRect(); return { top: box.top + scrollY, h: box.height }; });
    const step = rects[from].h + (rows.length > 1 ? rects[1].top - rects[0].top - rects[0].h : 0);
    const startY = e.pageY;
    let to = from, clientY = e.clientY, raf;
    dragging = true;
    try { grip.setPointerCapture(e.pointerId); } catch { /* the pointer is gone: `end` runs at the next event */ }
    row.classList.add('dragging');
    const place = pageY => {
      const dy = pageY - startY, centre = rects[from].top + rects[from].h / 2 + dy;
      row.style.transform = `translateY(${dy}px)`;
      to = from;
      rows.forEach((r, i) => {
        if (i === from) return;
        const mid = rects[i].top + rects[i].h / 2;
        let shift = 0;
        if (i > from && centre > mid) { shift = -step; to = Math.max(to, i); }
        if (i < from && centre < mid) { shift = step; to = Math.min(to, i); }
        r.style.transform = shift ? `translateY(${shift}px)` : '';
      });
    };
    const move = ev => { clientY = ev.clientY; place(ev.pageY); };
    const edge = () => { // scroll the page when the row is held near the top or bottom
      const d = clientY < 130 ? -9 : clientY > innerHeight - 130 ? 9 : 0;
      if (d) { scrollBy(0, d); place(clientY + scrollY); }
      raf = requestAnimationFrame(edge);
    };
    const end = () => {
      dragging = false;
      cancelAnimationFrame(raf);
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', end);
      grip.removeEventListener('pointercancel', end);
      rows.forEach(r => { r.style.transform = ''; });
      row.classList.remove('dragging');
      if (to !== from) onMove(from, to);
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
    raf = requestAnimationFrame(edge);
  }
  list.addEventListener('keydown', e => {
    const grip = e.target.closest('.grip');
    if (!grip || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    const rows = [...list.querySelectorAll('.q-row')], from = rows.indexOf(grip.closest('.q-row'));
    const to = from + (e.key === 'ArrowUp' ? -1 : 1);
    if (to < 0 || to >= rows.length) return;
    const qid = grip.dataset.qid;
    onMove(from, to);
    // The list may have been drawn again: find the same handle by its recipe id.
    (qid && document.querySelector(`.grip[data-qid="${qid}"]`) || list.querySelectorAll('.grip')[to])?.focus();
  });
}

const RECIPE_SORTS = [['queue', 'Brew queue'], ['recent', 'Recently edited'], ['name', 'Name']];
const RECIPE_SHOWS = [['queue', 'Ready and planning'], ['ready', 'Ready to brew'], ['planning', 'In planning'], ['archived', 'Archived'], ['all', 'All recipes']];
let recipeSort = 'queue', recipeShow = 'queue';
const STATUS_PILL = { ready: ['s-finished', 'Ready'], planning: ['', 'Planning'], archived: ['s-archived', 'Archived'] };

function recipesView() {
  let shown = []; // what is on screen, in order
  ctx = {
    q: ctx.q || '',
    raw(t) { if (t.id === 'q') { ctx.q = t.value; draw(); } },
    change(t) { if (t.id === 'import-file') importFiles(t.files); },
    actions: {
      new: () => newRecipeDialog(),
      import() { $('#import-file').click(); },
      // The three tools under the heading: search, which recipes to show, and their order.
      find() {
        const box = $('#find');
        if (box.hidden) { box.hidden = false; $('#q').focus(); }
        else { box.hidden = true; $('#q').value = ''; if (ctx.q) { ctx.q = ''; draw(); } }
        drawTools();
      },
      filter() {
        const count = v => latestOnly(store.list('recipes')).filter(x => v === 'all' || (v === 'queue' ? statusOf(x.data) !== 'archived' : statusOf(x.data) === v)).length;
        menuDialog('Show', RECIPE_SHOWS.map(([v, name]) => ({ v, name, about: String(count(v)), on: v === recipeShow })), v => { recipeShow = v; draw(); });
      },
      order() {
        menuDialog('Order', RECIPE_SORTS.map(([v, name]) => ({ v, name, on: v === recipeSort })), v => { recipeSort = v; draw(); });
      },
    },
  };
  const tool = (act, name) => `<button type="button" class="tool-btn" data-act="${act}">${icon(name)}</button>`;
  view.innerHTML = `
    <div class="page-head"><h1>Recipes</h1>
      <div class="actions"><button type="button" class="btn" data-act="import">Import</button><button type="button" class="btn primary" data-act="new">New recipe</button></div>
    </div>
    <input type="file" id="import-file" accept=".xml,.beerxml,.json,.zip,application/json,text/xml,application/zip" multiple hidden>
    <div class="list-tools">
      ${tool('find', 'search')}${tool('filter', 'filter')}${tool('order', 'order')}
      <label class="find" id="find" for="q"${ctx.q ? '' : ' hidden'}><span class="sr">Search by name or style</span><input id="q" type="search" placeholder="Name or style" value="${esc(ctx.q)}"></label>
      <span class="tools-note" id="tools-note"></span>
    </div>
    <p class="hint on-wall" id="queue-hint"></p>
    <div id="bulk" class="foot-actions on-wall"></div>
    <div id="recipe-list"></div>`;
  // A tool that is not at its usual setting is marked, and the note beside the tools says what is set.
  function drawTools() {
    const label = (list, v) => list.find(([k]) => k === v)[1];
    const set = (act, on, words) => { const b = $(`.tool-btn[data-act=${act}]`); b.classList.toggle('on', on); b.setAttribute('aria-label', words); b.title = words; };
    const finding = !$('#find').hidden;
    set('find', finding, finding ? 'Close the search' : 'Search by name or style');
    $('.tool-btn[data-act=find]').setAttribute('aria-expanded', finding);
    set('filter', recipeShow !== 'queue', `Show: ${label(RECIPE_SHOWS, recipeShow)}. Press to change`);
    set('order', recipeSort !== 'queue', `Order: ${label(RECIPE_SORTS, recipeSort)}. Press to change`);
    $('#tools-note').textContent = [recipeShow !== 'queue' ? label(RECIPE_SHOWS, recipeShow) : '', recipeSort !== 'queue' ? `by ${label(RECIPE_SORTS, recipeSort).toLowerCase()}` : ''].filter(Boolean).join(', ');
  }
  // Press and hold a recipe (or right-click it) for the things people do most with one.
  holdMenu($('#recipe-list'), 'a.item', a => {
    const id = a.getAttribute('href').split('/')[1], r = store.get('recipes', id);
    if (!r) return;
    const st = statusOf(r);
    menuDialog(vName(r), [
      { v: 'brew', name: 'Brew this recipe', about: 'start a brew log' },
      { v: 'open', name: 'Open the recipe' },
      { v: 'sheet', name: 'Brew sheet' },
      ...(st === 'ready' ? [] : [{ v: 'ready', name: 'Mark as ready to brew' }]),
      ...(st === 'planning' ? [] : [{ v: 'planning', name: st === 'archived' ? 'Restore to planning' : 'Move back to planning' }]),
      ...(st === 'archived' ? [] : [{ v: 'archived', name: 'Archive', about: 'out of the queue' }]),
    ], v => {
      if (v === 'brew') location.hash = '#brew/' + newBrew(id, r);
      else if (v === 'open') location.hash = '#recipe/' + id;
      else if (v === 'sheet') location.hash = '#sheet/' + id;
      else {
        setStatus(id, v);
        toast(v === 'archived' ? `Archived ${r.name}. Show → Archived lists it.` : v === 'ready' ? `${r.name} is ready to brew, at the bottom of that group.` : `${r.name} is in planning, at the bottom of that group.`);
      }
    });
  });
  ctx.actions.restore = btn => { setStatus(btn.dataset.id, 'planning'); toast('Back in the brew queue, at the bottom.'); };
  ctx.actions['archive-shown'] = btn => {
    const ids = shown.filter(x => statusOf(x.data) !== 'archived').map(x => x.id);
    if (!confirmTap(btn, `Tap again to archive ${ids.length}`)) return;
    ids.forEach(x => setStatus(x, 'archived'));
    toast(`Archived ${ids.length} recipe${ids.length > 1 ? 's' : ''}. Show → Archived lists them.`);
  };
  const grip = (name, i, id) => `<button type="button" class="grip" data-qid="${esc(id)}" aria-label="Move ${esc(name)}, now number ${i + 1} in the queue. Hold, then drag, or use the up and down arrow keys."><b>${i + 1}</b><svg viewBox="0 0 10 16" width="10" height="16" aria-hidden="true"><g fill="currentColor"><circle cx="2" cy="2" r="1.6"/><circle cx="8" cy="2" r="1.6"/><circle cx="2" cy="8" r="1.6"/><circle cx="8" cy="8" r="1.6"/><circle cx="2" cy="14" r="1.6"/><circle cx="8" cy="14" r="1.6"/></g></svg></button>`;
  function row({ id, data, dirty }, i, canDrag, stamp) {
    const s = C.recipeStats(data, equipFor(data)), [pillCls, pillText] = STATUS_PILL[statusOf(data)];
    const archived = statusOf(data) === 'archived';
    return `<div class="q-row${archived ? ' archived' : ''}">
      ${canDrag ? grip(data.name, i, id) : ''}
      <a class="item" href="#recipe/${id}">
      ${data.pumpClip ? clipThumb(data.pumpClip) : pint(C.srmToHex(s.srm), 34)}
      <span class="item-main"><strong>${esc(data.name)}</strong><small>${versionOf(data) > 1 ? `v${versionOf(data)} · ` : ''}${esc(data.style || 'No style')} · ${n(data.batchSize, 0)} L${dirty && store.connected ? ` · <em>${store.words.unsaved}</em>` : ''}</small></span>
      ${stamp ? `<span class="pill ${pillCls}">${pillText}</span>` : ''}
      <span class="item-stats"><span><b>${sg(s.og)}</b> OG</span><span><b>${n(s.ibu, 0)}</b> IBU</span><span class="pct"><b>${n(s.abv)}</b>%</span></span>
      </a>${archived ? `<button type="button" class="btn small restore" data-act="restore" data-id="${id}" aria-label="Bring ${esc(data.name)} back to the brew queue">Restore</button>` : ''}</div>`;
  }
  function draw() {
    drawTools();
    drawRows();
    loadPhotos($('#recipe-list')); // pump clips in place of pints
  }
  function drawRows() {
    const q = ctx.q.trim().toLowerCase();
    const all = latestOnly(store.list('recipes'));
    const sorted = recipeSort === 'queue' ? queued(all)
      : recipeSort === 'name' ? [...all].sort((a, b) => a.data.name.localeCompare(b.data.name))
      : [...all].sort((a, b) => (b.data.modified || '').localeCompare(a.data.modified || '') || a.data.name.localeCompare(b.data.name));
    const want = st => recipeShow === 'all' || (recipeShow === 'queue' ? st !== 'archived' : st === recipeShow);
    shown = sorted.filter(({ data }) => (!q || `${data.name} ${data.style}`.toLowerCase().includes(q)) && want(statusOf(data)));
    const inQueue = queued(all).filter(x => statusOf(x.data) !== 'archived');
    const place = new Map(inQueue.map((x, i) => [x.id, i])); // queue numbers stay the same whatever is shown
    const showsQueue = recipeShow !== 'archived' && shown.some(x => statusOf(x.data) !== 'archived');
    // Only the two cases where the page does something that needs a word of explanation.
    $('#queue-hint').textContent = recipeSort !== 'queue' || !all.length ? ''
      : q ? (showsQueue ? 'Clear the search to reorder the queue.' : '')
      : recipeShow === 'archived' ? 'Archived recipes are out of the brew queue. Restore one to put it back at the bottom.' : '';
    // Archiving many at once: filter the list by status or a search first.
    const archivable = shown.filter(x => statusOf(x.data) !== 'archived').length;
    $('#bulk').innerHTML = archivable > 1 && (q || recipeShow === 'planning' || recipeShow === 'ready')
      ? `<button type="button" class="btn small" data-act="archive-shown">Archive these ${archivable}</button>` : '';
    if (!shown.length) {
      $('#recipe-list').innerHTML = `<div class="list">${all.length ? '<p class="empty">No recipes match.</p>'
        : `<div class="empty-state"><h2>No recipes yet</h2><p>Start a new recipe, or import BeerXML or BeerJSON files exported from BeerSmith or Brewfather, or a Brewfather backup.${store.connected ? '' : ' Choose where to keep them in Settings.'}</p></div>`}</div>`;
      return;
    }
    if (recipeSort !== 'queue') { $('#recipe-list').innerHTML = `<div class="list">${shown.map(x => row(x, 0, false, true)).join('')}</div>`; return; }
    // The queue, one group per status. The group heading says the status, so the rows carry no stamp.
    // Ready and planning groups can be reordered on their own
    // when there is no search (a search hides rows, and a drag must see the whole group).
    const groups = [['ready', 'Ready to brew'], ['planning', 'In planning'], ['archived', 'Archived']]
      .map(([st, title]) => ({ st, title, items: shown.filter(x => statusOf(x.data) === st) })).filter(g => g.items.length);
    const drag = g => !q && g.st !== 'archived' && g.items.length > 1;
    $('#recipe-list').innerHTML = groups.map(g => `<h2 class="q-head on-wall">${g.title}</h2><div class="list" data-group="${g.st}">${g.items.map(x => row(x, place.get(x.id) ?? 0, drag(g))).join('')}</div>`).join('');
    for (const g of groups.filter(drag)) {
      enableReorder($(`#recipe-list [data-group="${g.st}"]`), (from, to) => {
        const ids = g.items.map(x => x.id);
        ids.splice(to, 0, ids.splice(from, 1)[0]);
        // The queue sorts by status first, so only the order inside this group changes.
        saveQueue([...ids, ...queued(all).map(x => x.id).filter(x => !ids.includes(x))]); // redraws through the store's change event
      });
    }
  }
  ctx.refresh = draw;
  draw();
}

// A file chosen for import, or each file inside a zip: [{ name, bytes }].
async function importParts(file) {
  const buf = await file.arrayBuffer(), head = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
  if (head[0] === 0x50 && head[1] === 0x4b) { // "PK": a zip archive
    const parts = (await unzip(buf)).filter(p => /\.(json|xml|beerxml)$/i.test(p.name) && !/(^|\/)(__MACOSX|\.)/.test(p.name));
    if (!parts.length) throw new Error('the zip file has no BeerXML or JSON files in it.');
    return parts.map(p => ({ name: `${file.name}: ${p.name}`, bytes: p.bytes }));
  }
  return [{ name: file.name, bytes: buf }];
}

async function importFiles(files) {
  const added = [], renamed = [], notes = [];
  for (const file of files) {
    let parts;
    try { parts = await importParts(file); } catch (e) { toast(`${file.name}: ${e.message}`, true); continue; }
    for (const part of parts) try {
      const text = decodeXmlBytes(part.bytes);
      const json = text.trimStart().startsWith('<') ? null : JSON.parse(text);
      if (isBrewfatherBackup(json)) { notes.push(importBrewfather(json, added, renamed)); continue; }
      const recipes = json ? fromBeerJSON(json) : parseBeerXML(text);
      for (const r of recipes) {
        const wanted = r.name;
        r.name = freeName(wanted);
        if (r.name !== wanted) renamed.push(`${wanted} as ${r.name}`);
        for (const k of ['family', 'version', 'versionNote', 'pumpClip']) delete r[k]; // an import starts its own recipe
        const id = `${slug(r.name)}-${uid()}`;
        r.modified = today();
        store.put('recipes', id, r);
        added.push(id);
      }
    } catch (e) {
      toast(`${part.name}: ${e instanceof SyntaxError ? 'not valid JSON or XML.' : e.message}`, true);
    }
  }
  if (!added.length && !notes.length) return;
  const said = notes.length ? notes.join(' ') : `Imported ${added.length} recipe${added.length > 1 ? 's' : ''}.`;
  const why = renamed.length > 3 ? ` ${renamed.length} names were already in use, so a number was added to them.`
    : renamed.length ? ` Some names were already in use, so these were renamed: ${renamed.join('; ')}.` : '';
  toast(said + why);
  if (added.length === 1 && !notes.length) location.hash = '#recipe/' + added[0]; else ctx.refresh?.();
}

// A Brewfather complete backup: recipes, brew logs, equipment and water profiles. Anything imported
// before (same Brewfather id) is left as it is, so importing a newer backup only adds what is new.
function importBrewfather(json, added, renamed) {
  const bf = fromBrewfatherBackup(json);
  const count = { recipes: 0, brews: 0, profiles: 0, waters: 0, had: 0 };

  const s = clone(store.get('settings', 'settings') || {});
  const profs = clone(profiles()), waters = s.waters || [];
  for (const p of bf.profiles) if (!profs.some(x => x.id === p.id)) { profs.push(p); count.profiles++; }
  for (const w of bf.waters) if (!waters.some(x => x.id === w.id)) { waters.push(w); count.waters++; }
  if (count.profiles || count.waters) {
    store.put('settings', 'settings', { ...s, profiles: profs, defaultProfile: s.defaultProfile || profs[0].id, waters });
  }

  for (const { id, data } of bf.recipes) {
    if (store.docs.recipes[id]) { count.had++; continue; } // imported before (or deleted since): leave it
    const wanted = data.name;
    data.name = freeName(wanted);
    if (data.name !== wanted) renamed.push(`${wanted} as ${data.name}`);
    store.put('recipes', id, data);
    added.push(id); count.recipes++;
  }
  for (const { id, data } of bf.brews) {
    if (store.docs.brews[id]) { count.had++; continue; }
    const now = data.recipeId && store.get('recipes', data.recipeId)?.name; // the recipe's name after any renaming
    if (now && now !== data.recipe.name && data.name.startsWith(data.recipe.name)) data.name = now + data.name.slice(data.recipe.name.length);
    if (now) data.recipe.name = now;
    store.put('brews', id, data);
    count.brews++;
  }
  const parts = [[count.recipes, 'recipe'], [count.brews, 'brew log'], [count.profiles, 'equipment profile'], [count.waters, 'water profile']]
    .filter(([k]) => k).map(([k, w]) => `${k} ${w}${k > 1 ? 's' : ''}`);
  return `From Brewfather: ${parts.length ? `imported ${parts.join(', ')}.` : 'nothing new.'}${count.recipes ? ' The recipes are archived, out of the brew queue: Show → Archived lists them, and Restore puts one back.' : ''}${count.had ? ` ${count.had} item${count.had > 1 ? 's were' : ' was'} imported before and left as ${count.had > 1 ? 'they are' : 'it is'}.` : ''}`;
}

// ---------- recipe editor ----------
const SCALE = { og: [1.02, 1.13], fg: [0.996, 1.036], ibu: [0, 120], ebc: [0, 90], abv: [0, 14] };
// `key` names a fixed scale in SCALE, or is a [low, high] pair. `words` are the verdicts for below, above and inside the range.
function gauge(key, label, value, text, range, rangeText, d = 0, extra = '', words = ['below style', 'above style', 'in style'], none = 'no style range') {
  const [lo, hi] = Array.isArray(key) ? key : SCALE[key];
  const pos = x => Math.max(0, Math.min(100, (x - lo) / (hi - lo) * 100));
  let state = '', verdict = '';
  if (range && Number.isFinite(value)) {
    const shown = +value.toFixed(d); // judge the number as displayed
    state = shown < +range[0].toFixed(d) ? 'low' : shown > +range[1].toFixed(d) ? 'high' : 'ok';
    verdict = { low: words[0], high: words[1], ok: words[2] }[state];
  }
  return `<div class="gauge ${state}">
    <div class="g-top"><span class="g-label">${label}</span><span class="g-value">${text}</span></div>
    <div class="g-track">${range ? `<span class="g-band" style="left:${pos(range[0])}%;width:${Math.max(2, pos(range[1]) - pos(range[0]))}%"></span>` : ''}<span class="g-mark" style="left:${pos(value)}%"></span></div>
    <div class="g-foot">${range ? `${rangeText} · <b>${verdict}</b>` : none}${extra}</div>
  </div>`;
}

// Under the recipe name: which version this is, links to the others, and what it was based on.
function versionBar(id, r) {
  const all = versionsOf(familyOf(id, r)), latest = all.at(-1);
  const libId = libIdOf(r);
  const based = r.basedOn && (libId ? `<a href="#library/${esc(libId)}">${esc(r.basedOn.name)}</a> in the Library`
    : store.get('recipes', r.basedOn.id) ? `<a href="#recipe/${esc(r.basedOn.id)}">${esc(vName(r.basedOn))}</a>` : esc(vName(r.basedOn)));
  const list = all.length ? all : [{ id, data: r }];
  const parts = [
    `<span class="v-list" aria-label="Versions">${list.map(x => x.id === id
      ? `<b aria-current="page">v${versionOf(x.data)}</b>` : `<a href="#recipe/${x.id}" title="${esc(x.data.versionNote || '')}">v${versionOf(x.data)}</a>`).join('')}</span>`,
    '<button type="button" class="btn small ghost" data-act="new-version">New version</button>',
  ];
  if (based) parts.push(`<span>Based on ${based}</span>`);
  const old = latest && latest.id !== id
    ? `<p class="v-old">This is version ${versionOf(r)}. The newest is <a href="#recipe/${latest.id}">version ${versionOf(latest.data)}</a>.</p>` : '';
  return `<div class="v-bar">${parts.join('')}</div>${old}`;
}

function recipeView(id) {
  const r = store.get('recipes', id);
  if (!r) return notFound('recipe', '#recipes');
  // Hops are in the order they go in and fermentables are in order of weight, always. A recipe from
  // before this rule, or from an import, is put in order here. That alone is not a change to save.
  C.sortIngredients(r);
  // A new weight can move a fermentable. The list is sorted when the person leaves the field, not
  // while they type, and the focus goes with the row. It waits for a press and for a popup to end.
  function resort() {
    if (ctx.doc !== r) return;
    if (pressed || $('dialog[open]')) return setTimeout(resort, 80);
    const a = document.activeElement, inList = !!$('#sec-fermentables')?.contains(a);
    const at = inList ? (a.dataset.i ?? a.id.match(/^f-fermentables-(\d+)-/)?.[1]) : null;
    const item = at != null ? r.fermentables[+at] : null, act = a?.dataset?.act;
    if (!C.sortIngredients(r)) return;
    renderList('fermentables'); update();
    if (!inList) return;
    const i = r.fermentables.indexOf(item);
    (!item ? $(`#sec-fermentables [data-act="${act}"]`) : act ? $(`#sec-fermentables [data-act="${act}"][data-i="${i}"]`) : $(`#f-fermentables-${i}-amount`))?.focus();
  }
  const notes = noteEditor('recipes', id, {
    get: k => ({ text: r[k] || '' }),
    set(k, { text }) { r[k] = text; },
    draw: k => notes.drawField(k),
  });
  ctx = {
    doc: r,
    touch() { r.modified = today(); store.touch('recipes', id); },
    // The name is checked as you type and only kept when no other recipe uses it.
    // All versions of this recipe take the new name.
    raw(t) {
      if (t.dataset.note) return notes.input(t);
      if (t.id !== 'f-name') return;
      const name = t.value.trim(), family = familyOf(id, r), err = $('#name-err');
      const problem = !name ? 'A recipe needs a name.' : nameTaken(name, family) ? `There is already a recipe called ${name}.` : '';
      err.textContent = problem;
      t.toggleAttribute('aria-invalid', !!problem);
      ctx.nameBefore ??= r.name; // what to go back to if the typing ends on a refused name
      if (!problem) rename(name);
    },
    change(t) {
      if (t.id === 'clip-file') { setClip(t.files[0]); t.value = ''; return; }
      if (t.dataset.p?.startsWith('fermentables.')) { setTimeout(resort, 0); return; }
      if (t.id !== 'f-name') return;
      if (t.hasAttribute('aria-invalid')) rename(ctx.nameBefore ?? r.name);
      t.value = r.name;
      ctx.nameBefore = undefined;
      $('#name-err').textContent = '';
      t.removeAttribute('aria-invalid');
    },
    update,
    actions: {
      ...listActions,
      ...notes.actions,
      save: () => commit('recipes', id),
      async revert(btn) {
        if (!confirmTap(btn, 'Tap again to discard')) return;
        const clip = r.pumpClip?.id;
        try { await store.revert('recipes', id); dropPhoto(clip); route(); } catch (e) { toast(e.message, true); }
      },
      'clip-view': () => r.pumpClip && photoDialog(r.pumpClip.id, `Pump clip for ${r.name}`),
      'clip-del'(btn) {
        if (!confirmTap(btn, 'Tap again to remove')) return;
        setRecipeClip(id, null);
        update();
      },
      'new-version': () => newVersionDialog(id),
      'new-from': () => newRecipeDialog(id),
      delete(btn) {
        if (!confirmTap(btn, versionsOf(familyOf(id, r)).length > 1 ? `Tap again to delete v${versionOf(r)}` : 'Tap again to delete')) return;
        const family = familyOf(id, r);
        store.remove('recipes', id);
        dropDrafts(`recipes/${id}/`);
        dropPhoto(r.pumpClip?.id);
        const rest = versionsOf(family);
        if (rest.length) { swapInQueue(id, rest.at(-1).id); location.hash = '#recipe/' + rest.at(-1).id; } else location.hash = '#recipes';
      },
      // Export asks which format, then saves the file.
      export() {
        const name = slug(vName(r));
        sheetDialog(`<div class="sec-head"><h2>Export recipe</h2><button type="button" class="icon-btn" data-x aria-label="Close">×</button></div>
          <div class="picks">
            <button type="button" class="pick" data-fmt="json"><span>BeerJSON</span><small>${esc(name)}.json</small></button>
            <button type="button" class="pick" data-fmt="xml"><span>BeerXML</span><small>${esc(name)}.xml</small></button>
          </div>
          <p class="hint">BeerJSON is the format Gyle stores, so it keeps every detail. BeerXML is the older format that most brewing software can read.</p>`,
        () => {}, dlg => dlg.addEventListener('click', e => {
          const fmt = e.target.closest('[data-fmt]')?.dataset.fmt;
          if (!fmt) return;
          if (fmt === 'json') download(name + '.json', JSON.stringify(toBeerJSON(r), null, 2), 'application/json');
          else download(name + '.xml', toBeerXML(r), 'text/xml');
          dlg.close();
        }));
      },
      brew() { location.hash = '#brew/' + newBrew(id, r); },
      // The status stamp under the name: a press opens this menu.
      'status-menu'() {
        const now = statusOf(r);
        const choices = [['planning', 'In planning', 'after the ready ones'], ['ready', 'Ready to brew', 'first in the queue'], ['archived', 'Archived', 'out of the queue']];
        sheetDialog(`<div class="sec-head"><h2>Recipe status</h2><button type="button" class="icon-btn" data-x aria-label="Close">×</button></div>
          <div class="picks">${choices.map(([v, name, about]) => `<button type="button" class="pick${v === now ? ' on' : ''}" data-v="${v}" aria-pressed="${v === now}"><span>${name}</span><small>${about}</small></button>`).join('')}</div>`,
        () => {}, dlg => {
          dlg.querySelector('.pick.on')?.focus();
          dlg.addEventListener('click', e => {
            const v = e.target.closest('[data-v]')?.dataset.v;
            if (!v) return;
            dlg.close();
            if (v !== now) ctx.actions.status({ dataset: { v } });
          });
        });
      },
      status(btn) {
        const was = statusOf(r);
        setStatus(id, btn.dataset.v); update();
        if (btn.dataset.v === 'archived') toast('Archived. It is out of the brew queue. Press the Archived stamp to bring it back.');
        else if (was === 'archived') toast('Back in the brew queue, at the bottom.');
      },
      'add-ferm': () => fermentableDialog(r, null, () => { C.sortIngredients(r); ctx.touch(); renderList('fermentables'); update(); }),
      'edit-ferm': btn => fermentableDialog(r, +btn.dataset.i, () => { C.sortIngredients(r); ctx.touch(); renderList('fermentables'); update(); }),
      'suggest-salts'() {
        const tgt = targetFor(r);
        if (!tgt) return toast('Choose a target profile first.', true);
        const litres = C.recipeStats(r, equipFor(r)).totalWater;
        r.water = { ...r.water, source: sourceFor(r).id, target: tgt.id, salts: C.suggestSalts(sourceFor(r), tgt, litres) };
        ctx.touch(); drawWater(); update();
        toast(saltList(r).length ? `Salts set for ${tgt.name}.` : 'Your water already meets or exceeds this target. Salts can only add minerals.');
      },
      'suggest-acid'(btn) {
        r.water = { ...r.water, acid: { type: r.water?.acid?.type || 'lactic88', ml: +btn.dataset.ml } };
        ctx.touch(); drawWater(); update();
      },
      'pick-style': () => styleDialog(r, C.recipeStats(r, equipFor(r)), () => { ctx.touch(); update(); $('[data-act="pick-style"]')?.focus(); }),
      'add-hop': () => hopDialog(r, null, () => { C.sortIngredients(r); ctx.touch(); renderList('hops'); update(); }),
      'edit-hop': btn => hopDialog(r, +btn.dataset.i, () => { C.sortIngredients(r); ctx.touch(); renderList('hops'); update(); }),
      'add-yeast': () => yeastDialog(r, null, () => { ctx.touch(); renderList('yeasts'); update(); }),
      'edit-yeast': btn => yeastDialog(r, +btn.dataset.i, () => { ctx.touch(); renderList('yeasts'); update(); }),
      'add-misc': () => miscDialog(r, null, () => { ctx.touch(); renderList('miscs'); update(); }),
      'edit-misc': btn => miscDialog(r, +btn.dataset.i, () => { ctx.touch(); renderList('miscs'); update(); }),
      // Rescale every ingredient so OG and IBU stay put on the chosen profile's batch size and efficiency.
      fit() {
        const eq = equipFor(r), before = C.recipeStats(r, eq);
        if (!(r.batchSize > 0) || !(eq.batchSize > 0) || !(eq.efficiency > 0)) return toast('Batch size and efficiency must be above zero to scale.', true);
        const vol = eq.batchSize / r.batchSize, eff = r.efficiency / eq.efficiency;
        const kettle = (+eq.batchSize + +eq.kettleLoss) / (+r.batchSize + +eq.kettleLoss);
        r.fermentables.forEach(f => { f.amount = +((+f.amount || 0) * vol * (C.isMashed(f) ? eff : 1)).toFixed(2); });
        r.hops.forEach(h => { h.amount = Math.round((+h.amount || 0) * (h.use === 'dry hop' ? vol : kettle)); });
        r.miscs.forEach(m => { m.amount = +((+m.amount || 0) * vol).toFixed(m.unit === 'each' ? 0 : 1); });
        r.batchSize = +eq.batchSize; r.efficiency = +eq.efficiency;
        ctx.touch();
        route();
        const after = C.recipeStats(r, eq);
        toast(`Scaled to ${n(+eq.batchSize)} L. OG ${sg(before.og)} → ${sg(after.og)}, IBU ${n(before.ibu, 0)} → ${n(after.ibu, 0)}.`);
      },
    },
    refresh: () => saveState('recipes', id),
    ref: () => store.get('recipes', id),
  };

  // All versions of this recipe share its name.
  function rename(name) {
    if (name === r.name) return;
    for (const v of versionsOf(familyOf(id, r))) {
      if (v.id === id) continue;
      const doc = store.get('recipes', v.id);
      doc.name = name; doc.modified = today(); store.touch('recipes', v.id);
    }
    r.name = name;
    ctx.touch();
    update();
  }

  // The pump clip belongs to the beer, so every version of the recipe gets it.
  async function setClip(file) {
    if (!file) return;
    try {
      setRecipeClip(id, await keepPhoto(file, 1000));
      update();
    } catch (e) { toast(e.message, true); }
  }

  view.innerHTML = `
    <div class="page-head"><a class="back" href="#recipes">← Recipes</a>
      <div class="actions"><button type="button" class="btn ghost" id="revert-btn" data-act="revert" hidden>Discard changes</button><button type="button" class="btn primary" id="save-btn" data-act="save"></button></div>
    </div>
    <section class="label-card">
      <div class="label-main"><span class="overline" id="hero-over"></span>
        <label class="title-fld" for="f-name"><span class="sr">Recipe name</span><input id="f-name" class="title-input" value="${esc(r.name)}" aria-describedby="name-err"></label>
        <p class="name-err" id="name-err" role="status"></p>
        ${versionBar(id, r)}
        <div class="status-line" id="status-toggle"></div>
        <div class="clip-links" id="clip-links"></div></div>
      <div class="label-art" id="hero-art"></div>
    </section>
    <section class="gauges" id="gauges" aria-label="Recipe numbers"></section>
    <section class="card"><div class="sec-head"><h2>Batch</h2></div><div class="row">
      <div class="fld w-name"><span id="style-lbl">Style</span>
        <button type="button" class="pick-field" data-act="pick-style" aria-haspopup="dialog" aria-labelledby="style-lbl style-val"><span id="style-val"></span>
          <svg viewBox="0 0 12 8" width="12" height="8" aria-hidden="true"><path d="M1 1.5l5 5 5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>
      ${field({ label: 'Batch L', num: 1 }, 'batchSize', r.batchSize)}
      ${field({ label: 'Boil min', num: 1 }, 'boilTime', r.boilTime)}
      ${field({ label: 'Efficiency %', num: 1 }, 'efficiency', r.efficiency)}
      ${field({ label: 'Brewer' }, 'author', r.author)}
      ${field({ label: 'Equipment', cls: 'w-name', opts: profiles().map(p => [p.id, p.name]) }, 'equipment', equipFor(r).id)}
    </div><p class="hint" id="fit-line"></p></section>
    ${['fermentables', 'hops', 'yeasts', 'miscs'].map(k => `<section class="card" id="sec-${k}"></section>`).join('')}
    <section class="card" id="sec-mash"></section>
    <section class="card" id="sec-water"></section>
    <section class="card" id="sec-fermentation"></section>
    <section class="card"><div class="sec-head"><h2>Packaging & notes</h2></div>
      <div class="row">${field({ label: 'Carbonation, vols CO₂', num: 1, step: 0.1 }, 'carbonation', r.carbonation)}${field({ label: 'Mash ratio L/kg', num: 1, step: 0.1 }, 'mashRatio', r.mashRatio)}</div>
      ${versionOf(r) > 1 ? field({ label: `What changed in version ${versionOf(r)}`, cls: 'block' }, 'versionNote', r.versionNote || '') : ''}
      ${notes.field('notes', 'Notes')}
    </section>
    <div class="end-actions">
      <button type="button" class="btn primary" data-act="brew">Brew this recipe</button>
      <div class="toolbar">
        ${tile('sheet', 'Brew sheet', `href="#sheet/${id}"`)}
        ${tile('copy', 'Copy', 'data-act="new-from" title="New recipe from this one"')}
        ${tile('export', 'Export', 'data-act="export" title="Export as BeerJSON or BeerXML"')}
        ${tile('trash', 'Delete', 'data-act="delete"')}
      </div>
    </div>`;
  ['fermentables', 'hops', 'yeasts', 'miscs', 'mash', 'fermentation'].forEach(renderList);
  let poured = false; // the pint pours once, when the recipe opens
  const drawWater = () => {
    const w = r.water || {};
    $('#sec-water').innerHTML = `<div class="sec-head"><h2>Water</h2><button type="button" class="btn small" data-act="suggest-salts">Suggest salts</button></div>
      <div class="row">
        ${field({ label: 'Your water', cls: 'w-name', opts: sourceWaters().map(x => [x.id, x.name]) }, 'water.source', sourceFor(r).id)}
        ${field({ label: 'Target profile', cls: 'w-name', opts: [['', 'No target'], ...targetWaters().map(x => [x.id, x.name])] }, 'water.target', w.target || '')}
      </div>
      <div class="row salts">${Object.entries(C.SALTS).map(([k, d]) => field({ label: `${d.name} g`, num: 1, step: 0.1 }, `water.salts.${k}`, w.salts?.[k] ?? '')).join('')}</div>
      <div id="water-table"></div>
      <div class="ph-block">
        <h3>Mash pH</h3>
        <div class="row">
          ${field({ label: 'Acid', cls: 'w-name', opts: Object.entries(C.ACIDS).map(([k, a]) => [k, a.name]) }, 'water.acid.type', w.acid?.type || 'lactic88')}
          ${field({ label: 'Acid ml', num: 1, step: 0.1 }, 'water.acid.ml', w.acid?.ml ?? '')}
          ${field({ label: 'Target pH', num: 1, step: 0.05 }, 'water.targetPh', w.targetPh ?? 5.4)}
        </div>
        <div id="ph-out"></div>
      </div>`;
  };
  drawWater();

  function update() {
    const eq = equipFor(r);
    const s = C.recipeStats(r, eq);
    const st = findStyle(r.style);
    $('#hero-over').textContent = `${r.style || 'No style set'} · ${n(+r.batchSize, 0)} L`;
    $('#style-val').textContent = r.style ? `${st ? st.code + ' · ' : ''}${r.style}` : 'Choose a style';
    $('#style-val').classList.toggle('unset', !r.style);
    const status = statusOf(r);
    const [stampCls, stampText] = STATUS_PILL[status];
    $('#status-toggle').innerHTML = `<button type="button" class="pill status-stamp ${stampCls}" data-act="status-menu" aria-haspopup="dialog" aria-label="Status: ${stampText}. Press to change it">${stampText}<svg viewBox="0 0 10 6" width="9" height="6" aria-hidden="true"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`;
    const art = $('#hero-art'), clip = r.pumpClip;
    if (!clip) art.innerHTML = pint(C.srmToHex(s.srm), 84, 1, !poured) + `<span class="stamp"><b>${n(s.abv)}</b>% ABV</span>`;
    if ((clip?.id || '') !== (art.dataset.clip ?? '-')) { // only when the clip changes, so typing does not make the picture blink
      art.dataset.clip = clip?.id || '';
      art.classList.toggle('has-clip', !!clip);
      if (clip) art.innerHTML = `<button type="button" class="clip-btn" data-act="clip-view" aria-label="Open the pump clip">${photoImg(clip, 'clip-img', `Pump clip for ${r.name}`)}</button>`;
      loadPhotos(art);
      $('#clip-links').innerHTML = `<input type="file" id="clip-file" class="sr" accept="image/*"><label class="link-btn file-btn" for="clip-file">${clip ? 'Change pump clip' : 'Add pump clip'}</label>
        ${clip ? '<button type="button" class="link-btn danger" data-act="clip-del">Remove</button>' : ''}`;
    }
    poured = true;
    $('#fit-line').innerHTML = +r.batchSize === +eq.batchSize && +r.efficiency === +eq.efficiency
      ? `Water volumes and IBU use the ${esc(eq.name)} profile.`
      : `${esc(eq.name)} brews ${n(+eq.batchSize)} L at ${n(+eq.efficiency, 0)} % efficiency; this recipe is set to ${n(+r.batchSize)} L at ${n(+r.efficiency, 0)} %. <button type="button" class="btn small" data-act="fit">Scale recipe to fit</button>`;
    const rng = (a, d) => `${a[0].toFixed(d)}–${a[1].toFixed(d)}`;
    $('#gauges').innerHTML =
      gauge('og', 'OG', s.og, sg(s.og), st?.og, st && rng(st.og, 3), 3) +
      gauge('fg', 'FG', s.fg, sg(s.fg), st?.fg, st && rng(st.fg, 3), 3) +
      gauge('ibu', 'IBU', s.ibu, n(s.ibu, 0), st?.ibu, st && rng(st.ibu, 0)) +
      gauge('ebc', `Colour <i class="dot" style="background:${C.srmToHex(s.srm)}"></i>`, s.ebc, `${n(s.ebc, 0)} EBC`, st?.srm.map(C.srmToEbc), st && rng(st.srm.map(C.srmToEbc), 0), 0, `<br>same as ${n(s.srm, 0)} SRM`) +
      gauge('abv', 'ABV', s.abv, `${n(s.abv)} %`, st?.abv, st && rng(st.abv, 1), 1) +
      `<div class="gauge plain"><div class="g-top"><span class="g-label">BU:GU</span><span class="g-value">${n(s.buGu, 2)}</span></div>
        <div class="g-foot">${n(s.totalKg, 2)} kg fermentables · ${n((r.hops || []).reduce((a, h) => a + (+h.amount || 0), 0), 0)} g hops</div></div>`;
    s.fermPct.forEach((p, i) => { const o = $(`#d-fermentables-${i}`); if (o) o.textContent = `${n(p, 0)} %`; });
    s.hopIbus.forEach((v, i) => { const o = $(`#d-hops-${i}`); if (o) o.textContent = r.hops[i].use === 'dry hop' ? '' : `${n(v, 0)} IBU`; });
    const w = $('#water');
    if (w) w.innerHTML = s.grainKg > 0
      ? `<span><b>${n(s.mashWater)} L</b> strike water at <b>${n(s.strikeTemp)} °C</b></span><span><b>${n(s.spargeWater)} L</b> sparge</span><span><b>${n(s.preBoilVol)} L</b> pre-boil at <b>${sg(s.preBoilSG)}</b></span>`
      : `<span><b>${n(s.preBoilVol)} L</b> pre-boil at <b>${sg(s.preBoilSG)}</b></span>`;
    // Hop aroma of the whole recipe: each hop's profile, weighted by grams and how late it goes in.
    const mix = AROMA_AXES.map(() => 0);
    let weightSum = 0, unknown = 0;
    (r.hops || []).forEach(h => {
      const w = (+h.amount || 0) * aromaWeight(h), a = hopAroma(h.name);
      if (!w) return;
      if (!a) { unknown++; return; }
      a.forEach((v, i) => { mix[i] += v * w; });
      weightSum += w;
    });
    const ha = $('#hop-aroma');
    if (ha) ha.innerHTML = weightSum ? `<div class="aroma-box"><h3>Hop aroma of this recipe</h3>${radar(mix.map(v => v / weightSum), { size: 300, labels: true })}
      <p class="hint">${aromaWords(mix.map(v => v / weightSum))}. Late boil, whirlpool and dry hop additions count, weighted by weight; this shows character, not strength.${unknown ? ` ${unknown} hop${unknown > 1 ? 's' : ''} without aroma data left out.` : ''}</p></div>` : '';

    // Water: what the salts do to the source water, against the target.
    const src = sourceFor(r), tgt = targetFor(r), got = C.waterWithSalts(src, r.water?.salts, s.totalWater);
    const ratio = got.cl > 0 ? got.so4 / got.cl : null;
    // One gauge per ion: the band is the target give or take 20% (at least 15 ppm), the marker is the treated water.
    const WORDS = ['below target', 'above target', 'on target'];
    $('#water-table').innerHTML = `<div class="gauges inset">${C.IONS.map(i => {
      const t = tgt?.[i], tol = tgt ? Math.max(15, 0.2 * t) : 0;
      const top = Math.max(60, (t || 0) * 1.6, got[i] * 1.15);
      return gauge([0, top], ION_LABELS[i], got[i], `${n(got[i], 0)} <small>ppm</small>`, tgt && [Math.max(0, t - tol), t + tol],
        tgt && `target ${n(t, 0)}`, 0, '', ['low', 'high', 'good'], 'no target');
    }).join('')}</div>
      <p class="hint">Salts are dissolved in all ${n(s.totalWater)} L of brewing water (mash plus sparge).${ratio == null ? '' : ` Sulfate to chloride is ${n(ratio, 1)}: ${ratio > 2 ? 'leans dry and bitter' : ratio < 0.7 ? 'leans full and malty' : 'balanced'}.`}</p>`;

    // Mash pH from the treated water, the grist and any acid.
    const target = +r.water?.targetPh || 5.4, m = C.mashPh(r, got, s.mashWater, grainDiPh);
    if (!m) $('#ph-out').innerHTML = '<p class="hint">Add grain to estimate mash pH.</p>';
    else {
      const need = +m.mlFor(target).toFixed(1), have = +r.water?.acid?.ml || 0;
      const state = Math.abs(+m.ph.toFixed(2) - target) <= 0.05 ? 'ok' : m.ph > target ? 'high' : 'low';
      const advice = state === 'ok' ? 'On target.'
        : need > 0 ? `${n(need)} ml of ${m.acid.name.toLowerCase()} would bring it to ${n(target, 2)}. <button type="button" class="btn small" data-act="suggest-acid" data-ml="${need}">Use ${n(need)} ml</button>`
        : have > 0 ? `That is below target. No acid is needed for ${n(target, 2)}. <button type="button" class="btn small" data-act="suggest-acid" data-ml="0">Remove the acid</button>`
        : 'That is already below target without acid. A little baking soda would raise it.';
      $('#ph-out').innerHTML = `<div class="gauges inset one">${gauge([4.8, 6.2], 'Estimated mash pH', m.ph, n(m.ph, 2), [target - 0.05, target + 0.05], `target ${n(target, 2)}`, 2, '', WORDS)}</div>
        <p class="hint">${advice}</p>
        <p class="hint">Without acid this mash would sit at about ${n(m.phNoAcid, 2)}. The estimate is good to roughly ±0.1, so check with a pH meter. Acid goes into the ${n(s.mashWater)} L of mash water; sparge water is not acidified here.</p>`;
    }
    saveState('recipes', id);
  }
  update();
}

// ---------- brews ----------
const STATUSES = ['planned', 'brew day', 'fermenting', 'conditioning', 'packaged', 'finished'];

function newBrew(recipeId, r) {
  const count = store.list('brews').length + 1;
  const id = `${today()}-${slug(r.name)}-${uid()}`;
  const snap = clone(r);
  C.sortIngredients(snap);
  delete snap.pumpClip; // the log shows the recipe's clip as it is now, or one of its own
  store.put('brews', id, {
    name: `${vName(r)} #${count}`, recipeId, recipe: snap, equipment: clone(equipFor(r)), status: 'planned', brewDate: today(), packagedDate: '',
    measured: { preBoilVol: null, preBoilSG: null, og: null, fermenterVol: null, fg: null },
    readings: [], checklist: {}, notes: '', tasting: '', rating: null,
  });
  return id;
}

function brewSteps(r, eq) {
  const s = C.recipeStats(r, eq), steps = [];
  const hops = (r.hops || []).filter(h => h.name || h.amount);
  const hop = h => `${n(+h.amount, 0)} g ${h.name}`;
  if (saltList(r).length) steps.push(`Treat ${n(s.totalWater)} L of brewing water: ${saltList(r).join(', ')}`);
  if (r.water?.acid?.ml > 0 && s.grainKg > 0) steps.push(`Add ${n(+r.water.acid.ml)} ml of ${(C.ACIDS[r.water.acid.type] || C.ACIDS.lactic88).name.toLowerCase()} to the mash water`);
  if (s.grainKg > 0) {
    steps.push(`Heat ${n(s.mashWater)} L of strike water to ${n(s.strikeTemp)} °C and mash in ${n(s.grainKg, 2)} kg of grain`);
    hops.filter(h => h.use === 'mash').forEach(h => steps.push(`Mash hops: ${hop(h)}`));
    (r.miscs || []).filter(m => m.use === 'mash').forEach(m => steps.push(`Add to mash: ${m.amount} ${m.unit} ${m.name}`));
    (r.mash || []).forEach(m => steps.push(`${m.name}: hold ${m.temp} °C for ${m.time} min`));
    if (s.spargeWater > 0) steps.push(`Sparge with ${n(s.spargeWater)} L`);
  }
  hops.filter(h => h.use === 'first wort').forEach(h => steps.push(`First wort hops: ${hop(h)}`));
  steps.push(`Collect ${n(s.preBoilVol)} L. Target pre-boil gravity ${sg(s.preBoilSG)}`);
  const boil = [
    ...hops.filter(h => h.use === 'boil').map(h => ({ t: +h.time || 0, text: hop(h) })),
    ...(r.miscs || []).filter(m => m.use === 'boil').map(m => ({ t: +m.time || 0, text: `${m.amount} ${m.unit} ${m.name}` })),
  ].sort((a, b) => b.t - a.t);
  steps.push(`Bring to the boil. Boil for ${r.boilTime} min`);
  boil.forEach(b => steps.push(b.t > 0 ? `${b.t} min left: add ${b.text}` : `Flame-out: add ${b.text}`));
  hops.filter(h => h.use === 'whirlpool').forEach(h => steps.push(`Whirlpool at ${h.temp ?? 80} °C for ${h.time} min: ${hop(h)}`));
  steps.push(`Chill and transfer ${n(+r.batchSize, 0)} L to the fermenter. Target OG ${sg(s.og)}`);
  if (r.yeasts?.length) steps.push(`Pitch ${r.yeasts.map(y => y.name).filter(Boolean).join(' + ')}`);
  steps.after = steps.length; // the steps from here on come after brew day. A tick is kept by position in the whole list
  (r.fermentation || []).forEach(f => steps.push(`${f.name}: ${f.temp} °C for ${f.days} days`));
  hops.filter(h => h.use === 'dry hop').forEach(h => steps.push(`Dry hop for ${h.time} days: ${hop(h)}`));
  (r.miscs || []).filter(m => m.use === 'fermentation' || m.use === 'package').forEach(m => steps.push(`Add at ${m.use}: ${m.amount} ${m.unit} ${m.name}`));
  return steps;
}

// Gravity over time. Hydrometer-device readings (if any) draw the line; readings you typed in are dots on top.
function readingsChart(readings, og, targetFg, device = []) {
  const manual = readings.filter(x => x.date && x.sg > 0.9).map(x => ({ t: Date.parse(x.date), sg: +x.sg })).filter(p => !Number.isNaN(p.t)).sort((a, b) => a.t - b.t);
  const auto = device.map(x => ({ t: Date.parse(x.t), sg: +x.sg })).filter(p => !Number.isNaN(p.t));
  const pts = auto.length > 1 ? auto : manual, all = [...manual, ...auto];
  if (pts.length < 2) return '';
  const W = 320, H = 130, L = 44, R = 10, T = 12, B = 22;
  const t0 = Math.min(...all.map(p => p.t)), t1 = Math.max(...all.map(p => p.t));
  const hi = Math.max(og || 0, ...all.map(p => p.sg)) + 0.002, lo = Math.min(targetFg || 2, ...all.map(p => p.sg)) - 0.002;
  const x = t => L + (t - t0) / Math.max(1, t1 - t0) * (W - L - R), y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.sg).toFixed(1)}`).join(' ');
  const days = Math.round((t1 - t0) / 864e5), dots = auto.length > 1 ? manual : pts.slice(0, -1), end = pts.at(-1);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gravity over ${days} days, from ${sg(pts[0].sg)} to ${sg(end.sg)}">
    <line class="axis" x1="${L}" y1="${y(hi)}" x2="${W - R}" y2="${y(hi)}"/><line class="axis" x1="${L}" y1="${y(lo)}" x2="${W - R}" y2="${y(lo)}"/>
    ${targetFg ? `<line class="target" x1="${L}" y1="${y(targetFg)}" x2="${W - R}" y2="${y(targetFg)}"/>` : ''}
    <path class="area" d="${line} L${x(end.t).toFixed(1)},${y(lo)} L${x(pts[0].t).toFixed(1)},${y(lo)} Z"/><path class="line" d="${line}"/>
    ${dots.map(p => `<circle class="pt" cx="${x(p.t).toFixed(1)}" cy="${y(p.sg).toFixed(1)}" r="2.5"/>`).join('')}
    <circle class="end" cx="${x(end.t).toFixed(1)}" cy="${y(end.sg).toFixed(1)}" r="4"/>
    <text x="${L - 6}" y="${y(hi) + 4}" text-anchor="end">${hi.toFixed(3)}</text><text x="${L - 6}" y="${y(lo) + 4}" text-anchor="end">${lo.toFixed(3)}</text>
    <text x="${L}" y="${H - 5}">day 0</text><text x="${W - R}" y="${H - 5}" text-anchor="end">day ${days}</text>
  </svg><p class="hint">${[targetFg ? `Dashed line: target FG ${sg(targetFg)}.` : '', auto.length > 1 ? `Line: hydrometer${manual.length ? '; dots: your own readings' : ''}.` : ''].filter(Boolean).join(' ')}</p>`;
}

// The hydrometer chart: gravity, and temperature below it on the same time scale (two charts,
// not two y-scales on one). Pointer or arrow keys move a crosshair over both and fill the readout.
// `device` is hourly readings { t, sg, temp }, `typed` the brew's own readings (shown as dots).
function deviceChart(device, typed, og, targetFg) {
  const pts = device.map(r => ({ t: Date.parse(r.t), sg: +r.sg, temp: Number.isFinite(r.temp) ? +r.temp : null })).filter(p => !Number.isNaN(p.t) && p.sg > 0.9);
  if (pts.length < 2) return null;
  const manual = (typed || []).filter(x => x.date && x.sg > 0.9).map(x => ({ t: Date.parse(x.date), sg: +x.sg })).filter(p => !Number.isNaN(p.t));
  const W = 340, L = 46, R = 12, t0 = Math.min(pts[0].t, ...manual.map(p => p.t)), t1 = Math.max(pts.at(-1).t, ...manual.map(p => p.t));
  const x = t => L + (t - t0) / Math.max(1, t1 - t0) * (W - L - R);
  const days = (t1 - t0) / 864e5, dStep = days <= 8 ? 1 : days <= 16 ? 2 : days <= 40 ? 7 : 14;
  const dayTicks = []; for (let d = 0; d <= days + 1e-9; d += dStep) dayTicks.push(d);
  const path = (list, y, f) => list.filter(p => p[f] != null).map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p[f]).toFixed(1)}`).join(' ');

  // One panel: horizontal gridlines with labels, day ticks, the line, a crosshair dot.
  const panel = (cls, H, lo, hi, step, fmt, f, extra = '', label = '') => {
    const T = label ? 20 : 8, B = 20, y = v => T + (hi - v) / (hi - lo) * (H - T - B), grid = [];
    for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) grid.push(v);
    const line = path(pts, y, f);
    return { y, svg: `<svg class="dchart ${cls}" viewBox="0 0 ${W} ${H}" aria-hidden="true">
      ${grid.map(v => `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text x="${L - 6}" y="${(y(v) + 3.5).toFixed(1)}" text-anchor="end">${fmt(v)}</text>`).join('')}
      ${dayTicks.map(d => `<text x="${x(t0 + d * 864e5).toFixed(1)}" y="${H - 5}" text-anchor="middle">${d === 0 ? 'day 0' : d}</text>`).join('')}
      ${extra ? extra(y) : ''}
      <path class="area" d="${line} L${x(pts.at(-1).t).toFixed(1)},${H - B} L${x(pts[0].t).toFixed(1)},${H - B} Z"/>
      <path class="line" d="${line}"/>
      ${label ? `<text class="ptitle" x="${L}" y="11">${label}</text>` : ''}
      <line class="xh" x1="0" x2="0" y1="${T}" y2="${H - B}" visibility="hidden"/><circle class="xh-dot" r="4.5" visibility="hidden"/>
    </svg>` };
  };

  const sgs = pts.map(p => p.sg).concat(manual.map(p => p.sg));
  let hi = Math.max(og || 0, ...sgs) + 0.002, lo = Math.min(targetFg || 2, ...sgs) - 0.002;
  const sgStep = hi - lo > 0.05 ? 0.01 : 0.005;
  hi = Math.ceil(hi / sgStep) * sgStep; lo = Math.floor(lo / sgStep) * sgStep;
  const g = panel('grav', 182, lo, hi, sgStep, v => v.toFixed(3), 'sg', y => `
    ${targetFg ? `<line class="target" x1="${L}" x2="${W - R}" y1="${y(targetFg).toFixed(1)}" y2="${y(targetFg).toFixed(1)}"/>` : ''}
    ${manual.map(p => `<circle class="pt" cx="${x(p.t).toFixed(1)}" cy="${y(p.sg).toFixed(1)}" r="4"/>`).join('')}`, 'Gravity');

  const temps = pts.map(p => p.temp).filter(v => v != null);
  let t = null;
  if (temps.length > 1) {
    const tlo0 = Math.min(...temps), thi0 = Math.max(...temps), tStep = thi0 - tlo0 > 12 ? 5 : thi0 - tlo0 > 5 ? 2 : 1;
    t = panel('temp', 108, Math.floor((tlo0 - 0.5) / tStep) * tStep, Math.ceil((thi0 + 0.5) / tStep) * tStep, tStep, v => `${v}°`, 'temp', null, 'Temperature °C');
  }
  const first = pts[0], last = pts.at(-1);
  const summary = `Gravity from ${sg(first.sg)} to ${sg(last.sg)} over ${Math.round(days)} days${og ? `, ${n(C.abv(og, last.sg), 1)} % ABV` : ''}.`;
  const html = `<div class="dchart-wrap" tabindex="0" role="img" aria-label="${summary} Use the left and right arrow keys to read each hour.">
      <p class="readout" aria-live="polite"></p>${g.svg}${t ? t.svg : ''}</div>
    <p class="hint">${[targetFg ? `Dashed line: target FG ${sg(targetFg)}.` : '', manual.length ? 'Dots: your own readings.' : '', 'Touch or hover over the chart to read a value.'].filter(Boolean).join(' ')}</p>`;

  // Fill the readout for reading i (or the latest one), and place the crosshair.
  function wire(root) {
    const wrap = root.querySelector('.dchart-wrap');
    if (!wrap) return;
    const out = wrap.querySelector('.readout');
    const when = p => new Date(p.t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const text = p => `Day ${Math.floor((p.t - t0) / 864e5)}, ${when(p)}: <b>${sg(p.sg)}</b>${p.temp != null ? ` · <b>${n(p.temp, 1)} °C</b>` : ''}${og && og > p.sg ? ` · ${n(C.abv(og, p.sg), 1)} % ABV so far` : ''}`;
    let at = -1;
    function show(i) {
      at = i;
      const p = pts[i] || last;
      out.innerHTML = (i < 0 ? 'Latest. ' : '') + text(p);
      for (const [svg, panelInfo, f] of [[wrap.querySelector('.grav'), g, 'sg'], [wrap.querySelector('.temp'), t, 'temp']]) {
        if (!svg) continue;
        const xh = svg.querySelector('.xh'), dot = svg.querySelector('.xh-dot'), vis = i < 0 ? 'hidden' : 'visible';
        xh.setAttribute('visibility', vis); xh.setAttribute('x1', x(p.t)); xh.setAttribute('x2', x(p.t));
        dot.setAttribute('visibility', vis && p[f] != null ? vis : 'hidden');
        if (p[f] != null) { dot.setAttribute('cx', x(p.t)); dot.setAttribute('cy', panelInfo.y(p[f])); }
      }
    }
    const nearest = clientX => {
      const box = wrap.querySelector('svg').getBoundingClientRect();
      const tt = t0 + ((clientX - box.left) / box.width * W - L) / (W - L - R) * (t1 - t0);
      let best = 0;
      pts.forEach((p, i) => { if (Math.abs(p.t - tt) < Math.abs(pts[best].t - tt)) best = i; });
      return best;
    };
    wrap.addEventListener('pointermove', e => show(nearest(e.clientX)));
    wrap.addEventListener('pointerdown', e => show(nearest(e.clientX)));
    wrap.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') show(-1); });
    wrap.addEventListener('keydown', e => {
      const step = { ArrowLeft: -1, ArrowRight: 1, PageUp: -24, PageDown: 24, Home: -1e9, End: 1e9 }[e.key];
      if (!step) return;
      e.preventDefault();
      show(Math.max(0, Math.min(pts.length - 1, (at < 0 ? pts.length - 1 : at) + step)));
    });
    wrap.addEventListener('blur', () => show(-1));
    show(-1);
  }
  return { html, wire };
}

// Timed parts of a brew day: each mash step, the boil with its additions, each whirlpool stand.
function timerSegments(r) {
  const segs = [];
  const hasGrain = (r.fermentables || []).some(f => C.isMashed(f) && f.amount > 0);
  if (hasGrain) (r.mash || []).filter(m => m.time > 0).forEach(m => segs.push({ name: m.name || 'Mash', min: +m.time, alerts: [] }));
  const boilTime = +r.boilTime || 0;
  if (boilTime > 0) {
    const at = new Map();
    const add = (t, text) => { const k = Math.max(0, Math.min(boilTime, +t || 0)); at.set(k, [...(at.get(k) || []), text]); };
    (r.hops || []).filter(h => h.use === 'boil' && h.amount > 0).forEach(h => add(h.time, `${n(+h.amount, 0)} g ${h.name}`));
    (r.miscs || []).filter(m => m.use === 'boil').forEach(m => add(m.time, `${m.amount} ${m.unit} ${m.name}`));
    segs.push({ name: 'Boil', min: boilTime, alerts: [...at].sort((a, b) => b[0] - a[0]).map(([t, list]) => ({ at: t, text: `Add ${list.join(' + ')}` })) });
  }
  const wp = new Map();
  (r.hops || []).filter(h => h.use === 'whirlpool' && h.time > 0).forEach(h => wp.set(+h.time, [...(wp.get(+h.time) || []), `${n(+h.amount, 0)} g ${h.name} at ${h.temp ?? 80} °C`]));
  [...wp].forEach(([t, list]) => segs.push({ name: 'Whirlpool', min: t, alerts: [{ at: t, text: `Add ${list.join(' + ')}` }] }));
  return segs;
}
const clock = ms => {
  const s = Math.ceil(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

// Brew days: one row per year (newest at the top), a dot in the beer's colour on each brew date,
// so gaps in brewing show at a glance. `items` is [{ id, name, date: 'YYYY-MM-DD', hex }].
function brewDaysChart(items, width = 340) {
  const list = items.filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x.date)).sort((a, b) => a.date.localeCompare(b.date));
  if (!list.length) return null;
  const DAY = 864e5, ms = d => Date.parse(d + 'T12:00:00Z'), now = new Date(), todayStr = today();
  const span = d => (d < 60 ? `${d} days` : `${Math.round(d / 30.44)} months`);
  const nice = d => new Date(ms(d)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const month = d => new Date(ms(d)).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  list.forEach((x, i) => { x.after = i ? Math.round((ms(x.date) - ms(list[i - 1].date)) / DAY) : null; });

  // Figures under the title: how many, how recent, the longest gap.
  const since = Math.round((ms(todayStr) - ms(list.at(-1).date)) / DAY);
  const yearAgo = new Date(now); yearAgo.setFullYear(now.getFullYear() - 1);
  const lastYear = list.filter(x => ms(x.date) >= yearAgo.getTime()).length;
  const longest = list.reduce((best, x, i) => (x.after != null && x.after > (best?.days || 0) ? { days: x.after, from: list[i - 1].date, to: x.date } : best), null);
  const facts = [
    `${list.length} ${list.length === 1 ? 'brew' : 'brews'} since ${month(list[0].date)}`,
    `${lastYear} in the last 12 months`,
    longest ? `longest gap ${span(longest.days)} (${month(longest.from)} to ${month(longest.to)})` : '',
    since > 0 ? `last brew ${span(since)} ago${longest && since > longest.days ? ', the longest gap yet' : ''}` : since === 0 ? 'brewed today' : '',
  ].filter(Boolean);

  const W = Math.max(280, Math.round(width)), L = 34, R = 8, TOP = 16, ROW = 24, y0 = +list[0].date.slice(0, 4), yN = Math.max(now.getFullYear(), +list.at(-1).date.slice(0, 4));
  const years = []; for (let y = yN; y >= y0; y--) years.push(y);
  const H = TOP + years.length * ROW + 4, X = (L + 0), TW = W - L - R;
  const xOf = d => { const y = +d.slice(0, 4), start = Date.UTC(y, 0, 1), end = Date.UTC(y + 1, 0, 1); return X + (ms(d) - start) / (end - start) * TW; };
  const rowY = y => TOP + years.indexOf(y) * ROW + ROW / 2;
  const months = 'JFMAMJJASOND'.split('');
  const nowX = xOf(todayStr);
  let svg = months.map((m, i) => `<text class="mlabel" x="${(X + (i + 0.5) * TW / 12).toFixed(1)}" y="10" text-anchor="middle">${m}</text>`).join('');
  for (const y of years) {
    const cy = rowY(y), future = y === now.getFullYear() ? nowX : y > now.getFullYear() ? X : X + TW;
    svg += `<text class="ylabel" x="${L - 6}" y="${cy + 3.5}" text-anchor="end">${y}</text>
      <rect class="track" x="${X}" y="${cy - 7}" width="${(future - X).toFixed(1)}" height="14" rx="3"/>
      ${future < X + TW ? `<rect class="track future" x="${future.toFixed(1)}" y="${cy - 7}" width="${(X + TW - future).toFixed(1)}" height="14" rx="3"/>` : ''}
      ${months.slice(1).map((_, i) => `<line class="mdiv" x1="${(X + (i + 1) * TW / 12).toFixed(1)}" x2="${(X + (i + 1) * TW / 12).toFixed(1)}" y1="${cy - 7}" y2="${cy + 7}"/>`).join('')}`;
    if (y === now.getFullYear()) svg += `<line class="today" x1="${nowX.toFixed(1)}" x2="${nowX.toFixed(1)}" y1="${cy - 10}" y2="${cy + 10}"/>`;
  }
  // Brews close together in one row are nudged up and down so each dot can be seen and tapped.
  let prev = null, flip = 1;
  const dots = list.map(x => {
    const y = +x.date.slice(0, 4), cx = xOf(x.date);
    let cy = rowY(y);
    if (prev && prev.y === y && cx - prev.cx < 9) { flip = -flip; cy += flip * 4; } else flip = 1;
    prev = { y, cx };
    return `<a href="#brew/${esc(x.id)}" class="bday" data-i="${list.indexOf(x)}" aria-label="${esc(x.name)}, ${esc(nice(x.date))}"><circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="5" fill="${x.hex}"/><circle class="hit" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="10"/></a>`;
  }).join('');
  const html = `<div class="sec-head"><h2>Brew days</h2></div>
    <p class="bd-facts">${esc(facts.map(f => f[0].toUpperCase() + f.slice(1)).join('. '))}.</p>
    <svg class="bdays" viewBox="0 0 ${W} ${H}" role="group" aria-label="Brew days by year">${svg}${dots}</svg>
    <p class="bd-readout" aria-live="polite"></p>
    <p class="hint">One dot per brew, in the colour of the beer. Tap a dot to open the brew.</p>`;
  function wire(root) {
    const out = root.querySelector('.bd-readout');
    const show = i => {
      const x = list[i];
      const latest = !x;
      const y = x || list.at(-1);
      out.innerHTML = `${latest ? 'Latest: ' : ''}<b>${esc(y.name)}</b> · ${esc(nice(y.date))}${y.after != null ? ` · ${span(y.after)} after the brew before` : ' · the first brew'}`;
    };
    show(-1);
    root.querySelectorAll('.bday').forEach(a => {
      a.addEventListener('pointerenter', () => show(+a.dataset.i));
      a.addEventListener('focus', () => show(+a.dataset.i));
      a.addEventListener('pointerleave', () => show(-1));
      a.addEventListener('blur', () => show(-1));
    });
  }
  return { html, wire };
}

function brewsView() {
  ctx = {};
  const brews = store.list('brews').sort((a, b) => (b.data.brewDate || '').localeCompare(a.data.brewDate || ''));
  view.innerHTML = `
    <div class="page-head"><h1>Brews</h1></div>
    <section class="card" id="brew-days" hidden></section>
    <div class="list">${brews.length ? brews.map(({ id, data: b, dirty }) => {
      const m = b.measured || {}, typed = [...(b.readings || [])].filter(x => x.sg).sort((a, c) => (a.date || '').localeCompare(c.date || '')).at(-1);
      const auto = inBeer(b.deviceReadings).at(-1), last = auto && (!typed || auto.t.slice(0, 10) >= (typed.date || '')) ? auto : typed;
      const fg = m.fg || last?.sg, hex = C.srmToHex(C.recipeStats(b.recipe, b.equipment || equipFor(b.recipe)).srm);
      return `<a class="item" href="#brew/${id}">
        ${clipOf(b) ? clipThumb(clipOf(b)) : pint(hex, 34)}
        <span class="item-main"><strong>${esc(b.name)}</strong><small>${esc(b.brewDate || 'no date')}${dirty && store.connected ? ` · <em>${store.words.unsaved}</em>` : ''}</small>${ratingOf(b) ? ratingPints(ratingOf(b), hex) : ''}</span>
        <span class="pill s-${b.status.replace(' ', '-')}">${esc(b.status)}</span>
        <span class="item-stats"><span><b>${sg(m.og)}</b> OG</span><span><b>${sg(fg)}</b> SG</span><span class="pct"><b>${m.og && fg ? n(C.abv(m.og, fg)) : '–'}</b>%</span></span>
      </a>`;
    }).join('') : `<div class="empty-state"><h2>No brews logged</h2><p>Open a recipe and press Brew this recipe. A brew log keeps a snapshot of the recipe, a brew-day checklist, your measurements and gravity readings.</p></div>`}</div>`;
  loadPhotos(view);
  // Drawn at the card's own width, so dots and labels keep one size on a phone and on a wide screen.
  const dayItems = brews.map(({ id, data: b }) => ({ id, name: b.name, date: b.brewDate || '', hex: C.srmToHex(C.recipeStats(b.recipe, b.equipment || equipFor(b.recipe)).srm) }));
  const bd = $('#brew-days');
  let drawnWidth = 0;
  const drawDays = () => {
    bd.hidden = false;
    const cs = getComputedStyle(bd), w = bd.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    if (Math.abs(w - drawnWidth) < 2) return;
    drawnWidth = w;
    const days = brewDaysChart(dayItems, w);
    if (!days) { bd.hidden = true; return; }
    bd.innerHTML = days.html; days.wire(bd);
  };
  if (dayItems.some(x => x.date)) { drawDays(); new ResizeObserver(() => bd.isConnected && drawDays()).observe(bd); }
}

// ---------- hydrometer devices ----------
// Devices live in the settings document (Settings → Devices). A ThingSpeak read key is kept in
// this browser only, by channel, so it never reaches the repo or the account.
const tsKeyName = ch => 'gyle.tskey.' + ch;
const tsKey = ch => { try { return (ch && localStorage.getItem(tsKeyName(ch))) || ''; } catch { return ''; } };
const setTsKey = (ch, k) => { try { if (!ch) return; if (k) localStorage.setItem(tsKeyName(ch), k); else localStorage.removeItem(tsKeyName(ch)); } catch { /* not remembered */ } };
const devicesList = () => store.get('settings', 'settings')?.devices || [];
const agoText = t => { const h = (Date.now() - Date.parse(t)) / 36e5; return h < 1 ? 'under an hour ago' : h < 48 ? `${Math.round(h)} hours ago` : `${Math.round(h / 24)} days ago`; };
// Brews linked before devices existed hold the channel themselves. Make (or find) the matching
// device and link the brew to it instead.
function adoptOldDevice(b) {
  if (!b.device?.channel || b.deviceId) return false;
  const st = clone(store.get('settings', 'settings') || {});
  st.devices ??= [];
  let d = st.devices.find(x => String(x.channel) === String(b.device.channel));
  if (!d) {
    d = { id: 'd-' + uid(), name: `iSpindel (channel ${b.device.channel})`, type: 'thingspeak', channel: String(b.device.channel), gravityField: b.device.gravityField || '', tempField: b.device.tempField || '' };
    st.devices.push(d);
    store.put('settings', 'settings', st);
  }
  b.deviceId = d.id;
  delete b.device;
  return true;
}

// Brews imported from Brewfather before the timeline existed keep their dated notes as text
// ("2025-01-20 (Fermenting): Krausen up", one per paragraph). Move them into the timeline.
function notesToTimeline(id, b) {
  if (b.timeline || !id.startsWith('bf-') || !b.notes) return false;
  const head = /^(\d{4}-\d{2}-\d{2})(?: \(([^)]*)\))?: /;
  const parts = b.notes.split(/\n\n(?=\d{4}-\d{2}-\d{2}(?: \([^)]*\))?: )/);
  if (!parts.every(p => head.test(p))) return false;
  b.timeline = parts.map((p, i) => {
    const [all, d, stage] = p.match(head);
    return { id: `${id}-n${i}`, t: `${d}T12:00`, text: p.slice(all.length).trim(), ...(stage ? { stage } : {}) };
  });
  b.notes = '';
  return true;
}

// A card that folds to its heading. A press anywhere on the heading folds or opens the card.
const foldHead = (k, title, count, open) => `<div class="sec-head fold-head" data-act="fold" data-k="${k}"><h2>${title}</h2><span class="count" id="count-${k}">${count}</span>
  <button type="button" class="fold-btn" aria-expanded="${open}" aria-label="${title}"><svg viewBox="0 0 12 8" width="12" height="8" aria-hidden="true"><path d="M1 1.5l5 5 5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>`;
const foldChoice = {}; // '<brew id>:<card>' -> folded, for a card that the brewer folded or opened by hand. Kept until the page reloads

function brewView(id) {
  const b = store.get('brews', id);
  if (!b) return notFound('brew', '#brews');
  b.measured ??= {}; b.checklist ??= {}; b.readings ??= [];
  if (notesToTimeline(id, b) | adoptOldDevice(b)) store.touch('brews', id);
  const r = b.recipe, eq = b.equipment || equipFor(r), plan = C.recipeStats(r, eq), steps = brewSteps(r, eq);
  // Notes: 'notes' and 'tasting' are fields of the log, 'new' is a timeline note that is being
  // written, and any other name is the id of a timeline entry (a note, or a photo with its caption).
  const isField = k => k === 'notes' || k === 'tasting', entryOf = k => (b.timeline || []).find(x => x.id === k);
  const notes = noteEditor('brews', id, {
    get: k => (isField(k) ? { text: b[k] || '' } : k === 'new' ? { t: localStamp(Date.now()) } : { text: entryOf(k)?.text || '', t: entryOf(k)?.t || '' }),
    set(k, { text, t }) {
      if (isField(k)) { b[k] = text; return true; }
      const e = entryOf(k);
      if (!text && !e?.photo) { toast('Write something in the note first.', true); return false; }
      if (e) Object.assign(e, { text, t }); else (b.timeline ??= []).push({ id: newPhotoId(), t, text });
      return true;
    },
    draw: k => (isField(k) ? notes.drawField(k) : drawTimeline()),
  });
  ctx = {
    doc: b,
    touch: () => store.touch('brews', id),
    update,
    actions: {
      ...listActions,
      save: () => commit('brews', id),
      // A new brew log from the same recipe. It uses the newest version of the recipe as it is now.
      // If the recipe was deleted, it uses the copy that this log holds.
      again() {
        const latest = versionsOf(familyOf(b.recipeId, b.recipe)).at(-1);
        const r = latest?.data || b.recipe;
        location.hash = '#brew/' + newBrew(latest?.id || b.recipeId, r);
        toast(`New brew log from ${vName(r)}.`);
      },
      delete(btn) {
        if (!confirmTap(btn, 'Tap again to delete')) return;
        const mine = photoIdsOf(b);
        store.remove('brews', id);
        dropDrafts(`brews/${id}/`);
        mine.forEach(dropPhoto);
        location.hash = '#brews';
      },
    },
    refresh: () => saveState('brews', id),
    ref: () => store.get('brews', id),
    change(t) {
      if (t.id === 't-wake') timer.setWake(t.checked);
      else if (t.dataset.p === 'status') { for (const k of FOLDS) delete foldChoice[`${id}:${k}`]; autoFold(); drawFolds(); }
      else if (t.id === 'dev-pick') {
        if (t.value) b.deviceId = t.value; else delete b.deviceId;
        deviceMsg = '';
        ctx.touch(); drawDevice();
        if (b.deviceId) fetchDevice();
      }
      else if (t.id === 'tl-file') { addPhotos([...t.files]); t.value = ''; }
      else if (t.id === 'clip-file') { setClip(t.files[0]); t.value = ''; }
    },
    raw(t) { if (t.dataset.note) notes.input(t); },
    timer(kind) { if (kind === 'tick') tickTimer(); else drawTimer(); },
  };
  Object.assign(ctx.actions, notes.actions, {
    't-start': () => timer.start(),
    't-pause': () => timer.pause(),
    't-reset': () => timer.select(timer.state.seg),
    't-adj': btn => timer.adjust(+btn.dataset.d),
    't-seg': btn => (timer.running ? toast('Pause the timer before switching step.', true) : timer.select(+btn.dataset.i)),
    't-take': () => timer.open(id, b.name, segs, true),
    't-notify': () => timer.askToNotify(),
    't-test': () => timer.test(),
    rate(btn) {
      const v = +btn.dataset.v;
      b.rating = ratingOf(b) === v ? null : v;
      ctx.touch();
      drawRating();
      $(`#rate [data-v="${v}"]`)?.focus();
    },
  });
  const segs = timerSegments(r);

  // The timer and the two step lists fold away when their part of the brew is over, so a brewer who
  // comes back to add notes does not scroll past them. "Over" comes from the status, or from a
  // list with every step ticked. It is worked out when the page opens and when the status changes,
  // not on each tick, so a card does not close under a finger.
  const FOLDS = ['timer', 'day', 'after'], split = steps.after, auto = {};
  const ticked = (from, to) => steps.slice(from, to).filter((_, i) => b.checklist['s' + (from + i)]).length;
  function autoFold() {
    const st = timer.state, timing = st?.brewId === id && st.started && !st.done;
    auto.day = ['fermenting', 'conditioning', 'packaged', 'finished'].includes(b.status) || ticked(0, split) === split;
    auto.after = ['packaged', 'finished'].includes(b.status) || ticked(split, steps.length) === steps.length - split;
    auto.timer = auto.day && !timing;
  }
  const folded = k => foldChoice[`${id}:${k}`] ?? auto[k];
  function drawFolds() {
    for (const k of ['day', 'after']) {
      const card = $('#card-' + k), shut = folded(k);
      if (!card) continue; // a recipe with nothing to do in the fermenter has no second card
      card.classList.toggle('folded', shut);
      card.querySelector('.steps').hidden = shut;
      card.querySelector('.fold-btn').setAttribute('aria-expanded', !shut);
    }
    drawTimer();
  }
  ctx.actions.fold = head => { const k = head.dataset.k; foldChoice[`${id}:${k}`] = !folded(k); drawFolds(); $(`[data-k="${k}"] .fold-btn`)?.focus(); };
  autoFold();

  function drawRating() {
    const el = $('#rate'), rating = ratingOf(b), hex = C.srmToHex(plan.srm);
    if (el) el.innerHTML = [1, 2, 3, 4, 5].map(i => `<button type="button" class="rate-btn" data-act="rate" data-v="${i}" aria-pressed="${i === rating}" aria-label="${i} out of 5">${miniPint(i <= rating ? hex : null, 22)}</button>`).join('')
      + `<span class="rate-num">${rating ? `${rating} / 5` : 'Not rated'}</span>`;
  }

  // ---- wireless hydrometer: a device from Settings → Devices ----
  let deviceMsg = '', fetching = false;
  function drawDevice() {
    const el = $('#sec-device');
    if (!el) return;
    const devs = devicesList(), dev = devs.find(d => d.id === b.deviceId), list = b.deviceReadings || [], latest = list.at(-1);
    el.innerHTML = `<div class="sec-head"><h2>Hydrometer</h2><span class="count">${list.length ? `${list.length} hourly readings` : dev ? 'no readings yet' : 'no device'}</span></div>
      <div id="dev-chart"></div>
      ${devs.length || b.deviceId ? `<div class="row dev-row">
          <label class="fld w-name" for="dev-pick"><span>Device</span><select id="dev-pick"><option value="">None</option>${devs.map(d => `<option value="${esc(d.id)}"${d.id === b.deviceId ? ' selected' : ''}>${esc(d.name || 'Unnamed device')}</option>`).join('')}${b.deviceId && !dev ? `<option value="${esc(b.deviceId)}" selected>A deleted device</option>` : ''}</select></label>
          ${dev ? `<button type="button" class="btn primary" data-act="dev-fetch"${fetching ? ' disabled' : ''}>${fetching ? 'Fetching…' : 'Fetch readings'}</button>` : ''}
        </div>
        <p class="hint">Gyle fetches the device's readings from the brew date to the packaged date and keeps one per hour in this brew log.</p>`
        : '<p class="hint">To bring in gravity readings from an iSpindel, add it in <a href="#settings/devices">Settings → Devices</a>, then choose it here.</p>'}
      ${latest ? `<div class="summary"><span>Latest <b>${sg(latest.sg)}</b>${latest.temp != null ? ` at <b>${n(latest.temp)} °C</b>` : ''}, ${agoText(latest.t)}</span>${latest.battery != null ? `<span>Battery <b>${n(latest.battery, 2)} V</b></span>` : ''}
        ${stableFor(inBeer(list)) ? '<span class="stable">Stable for 2 days: likely finished</span>' : ''}</div>` : ''}
      ${list.length ? '<div class="tl-actions"><button type="button" class="link-btn danger" data-act="dev-clear">Clear the readings</button></div>' : ''}
      <p class="hint" role="status">${esc(deviceMsg)}</p>`;
    drawDeviceChart();
  }
  // Redrawn on each edit too, so a new OG or a typed reading shows straight away.
  let chartKey = '';
  function drawDeviceChart() {
    const el = $('#dev-chart');
    if (!el) return;
    const key = JSON.stringify([b.deviceReadings?.length, b.deviceReadings?.at(-1), b.measured.og, plan.fg, b.readings]);
    if (key === chartKey && el.firstChild) return; // unchanged: keep the crosshair where it is
    chartKey = key;
    const ch = deviceChart(inBeer(b.deviceReadings), b.readings, b.measured.og, plan.fg);
    el.innerHTML = ch ? ch.html : '';
    ch?.wire(el);
  }
  async function fetchDevice(quiet = false) {
    const dev = devicesList().find(d => d.id === b.deviceId);
    if (!dev) return;
    if (!dev.channel) { deviceMsg = `${dev.name || 'This device'} has no channel ID. Set it in Settings → Devices.`; return drawDevice(); }
    const from = b.brewDate ? new Date(b.brewDate + 'T00:00:00') : null;
    const to = b.packagedDate ? new Date(b.packagedDate + 'T23:59:59') : null;
    fetching = true; deviceMsg = ''; drawDevice();
    try {
      const out = await fetchThingSpeak(dev, tsKey(dev.channel), from, to);
      const changed = JSON.stringify(b.deviceReadings || []) !== JSON.stringify(out.readings);
      if (changed) { b.deviceReadings = out.readings; ctx.touch(); }
      deviceMsg = out.readings.length ? `Fetched ${out.raw} readings${b.brewDate ? ` since ${b.brewDate}` : ''}.${changed ? ' They are saved with this brew log.' : ' Nothing new.'}` : `The device has no gravity readings${b.brewDate ? ` since ${b.brewDate}` : ''} yet.`;
    } catch (e) {
      if (!quiet || b.deviceReadings?.length) deviceMsg = `${e.message} Check the device in Settings → Devices.`;
    }
    fetching = false;
    drawDevice(); update();
  }
  Object.assign(ctx.actions, {
    'dev-fetch': () => fetchDevice(),
    'dev-clear'(btn) {
      if (!confirmTap(btn, 'Tap again to clear the readings')) return;
      delete b.deviceReadings;
      deviceMsg = 'The readings were removed from this brew log.';
      ctx.touch(); drawDevice(); update();
    },
  });

  let lastLevel = -1;
  function drawTimer() {
    lastLevel = -1;
    const el = $('#timer-card');
    if (!el) return;
    const shut = folded('timer');
    const head = state => foldHead('timer', 'Timer', state, !shut);
    const word = st => (timer.running ? 'running' : st.done ? 'finished' : st.started ? 'paused' : 'ready');
    el.classList.toggle('folded', shut);
    let st = timer.state;
    if (shut) { el.innerHTML = head(st?.brewId === id && st.started ? word(st) : ''); return; } // a folded timer stays as it is: it is not loaded for this brew
    if (!segs.length) { el.innerHTML = head('') + '<p class="hint">This recipe has no timed steps.</p>'; return; }
    if (st && st.brewId !== id && st.started && !st.done) {
      el.innerHTML = head('in use') + `<p class="hint">The timer is running for ${esc(st.brewName)}.</p><div class="foot-actions"><button type="button" class="btn" data-act="t-take">Use it for this brew instead</button></div>`;
      return;
    }
    if (!st || st.brewId !== id) { timer.open(id, b.name, segs, true); return; } // redraws through the change event
    const seg = st.segments[st.seg], running = timer.running;
    const allowed = timer.notifyStatus(), canAsk = allowed === 'default' || (native && allowed === 'denied');
    const note = { granted: 'Notifications are on.', denied: native ? 'Notifications are off for Gyle. The timer will still beep and show an alert here.' : 'Notifications are blocked for this site in your browser settings. The timer will still beep and show an alert here.', unsupported: 'This browser cannot show notifications here. The timer will still beep and show an alert on screen.' }[allowed];
    el.innerHTML = head(word(st)) + `
      <div class="segs">${st.segments.map((x, i) => `<button type="button" class="seg${i === st.seg ? ' on' : ''}" data-act="t-seg" data-i="${i}"${i === st.seg ? ' aria-current="step"' : ''}>${esc(x.name)} <b>${x.min}</b></button>`).join('')}</div>
      <div class="t-face${running ? ' run' : ''}"><div class="t-glass" id="t-glass"></div><div class="t-read"><output class="t-time" id="t-time"></output><div class="t-next" id="t-next"></div></div></div>
      <div class="actions">
        ${running ? '<button type="button" class="btn primary" data-act="t-pause">Pause</button>' : `<button type="button" class="btn primary" data-act="t-start"${st.remaining <= 0 ? ' disabled' : ''}>${st.started && !st.done && st.remaining < seg.min * 60000 ? 'Resume' : 'Start'}</button>`}
        <button type="button" class="btn" data-act="t-adj" data-d="-1" aria-label="Take one minute off">−1 min</button>
        <button type="button" class="btn" data-act="t-adj" data-d="1" aria-label="Add one minute">+1 min</button>
        <button type="button" class="btn ghost" data-act="t-reset">Reset</button>
      </div>
      ${seg.alerts.length ? `<ol class="t-alerts">${seg.alerts.map((a, j) => `<li class="${st.fired[`${st.seg}:${j}`] ? 'done' : ''}"><b>${a.at > 0 ? `${a.at} min left` : 'At the end'}</b><span>${esc(a.text)}</span></li>`).join('')}</ol>` : ''}
      <div class="t-opts">
        <label for="t-wake"><input type="checkbox" id="t-wake"${timer.prefs.wake ? ' checked' : ''}><span>Keep the screen on while the timer runs</span></label>
        <p class="hint">${note || 'Get a notification when a step ends or an addition is due.'}
          ${canAsk ? '<button type="button" class="btn small" data-act="t-notify">Turn on notifications</button>' : ''}
          <button type="button" class="btn small ghost" data-act="t-test">Test alert</button></p>
      </div>`;
    tickTimer();
  }
  function tickTimer() {
    const st = timer.state, out = $('#t-time');
    if (!out || !st || st.brewId !== id) return;
    const rem = timer.remaining(), seg = st.segments[st.seg];
    out.textContent = clock(rem);
    const level = Math.round(Math.min(1, rem / (seg.min * 60000)) * 200) / 200; // the pint drains as the step runs down
    if (level !== lastLevel) { $('#t-glass').innerHTML = pint(C.srmToHex(plan.srm), 62, level); lastLevel = level; }
    const next = seg.alerts.filter((a, j) => !st.fired[`${st.seg}:${j}`] && a.at > 0 && a.at * 60000 < rem).sort((a, c) => c.at - a.at)[0];
    const after = st.segments[st.seg + 1];
    $('#t-next').textContent = st.done ? (after ? `Done. Next step: ${after.name}.` : 'Done. That was the last timed step.')
      : next ? `${next.text} in ${clock(rem - next.at * 60000)}`
      : `${seg.name}, ${seg.min} min`;
  }
  view.innerHTML = `
    <div class="page-head"><a class="back" href="#brews">← Brews</a>
      <div class="actions"><button type="button" class="btn primary" id="save-btn" data-act="save"></button></div></div>
    <section class="label-card">
      <div class="label-main"><span class="overline">Brew log · ${esc(r.style || 'no style')}</span>
        <label class="title-fld" for="f-name"><span class="sr">Brew name</span><input id="f-name" class="title-input" data-p="name" value="${esc(b.name)}"></label></div>
      <div class="label-art" id="label-art"></div>
    </section>
    <section class="card"><div class="row">
      ${field({ label: 'Status', opts: STATUSES }, 'status', b.status)}
      ${field({ label: 'Brew date', type: 'date' }, 'brewDate', b.brewDate)}
      ${field({ label: 'Packaged', type: 'date' }, 'packagedDate', b.packagedDate)}
    </div><p class="hint">Recipe snapshot: ${store.get('recipes', b.recipeId) ? `<a href="#recipe/${b.recipeId}">${esc(vName(r))}</a>` : esc(vName(r))}, ${n(+r.batchSize, 0)} L on ${esc(eq.name || 'the default equipment')}. Later edits to the recipe or profile do not change this log.</p></section>
    <section class="card"><div class="sec-head"><h2>Measurements</h2></div><div class="row">
      ${field({ label: 'Pre-boil L', num: 1 }, 'measured.preBoilVol', b.measured.preBoilVol)}
      ${field({ label: 'Pre-boil SG', num: 1, step: 0.001 }, 'measured.preBoilSG', b.measured.preBoilSG)}
      ${field({ label: 'OG', num: 1, step: 0.001 }, 'measured.og', b.measured.og)}
      ${field({ label: 'Into fermenter L', num: 1 }, 'measured.fermenterVol', b.measured.fermenterVol)}
      ${field({ label: 'FG', num: 1, step: 0.001 }, 'measured.fg', b.measured.fg)}
    </div><div id="pva"></div></section>
    <section class="card" id="timer-card"></section>
    ${[['day', 'Brew day', 0, split], ['after', 'Fermentation', split, steps.length]].filter(x => x[3] > x[2]).map(([k, title, from, to]) => `<section class="card" id="card-${k}">${foldHead(k, title, '', true)}
      <ol class="steps">${steps.slice(from, to).map((s, j) => { const i = from + j; return `<li><label for="st-${i}"><input type="checkbox" id="st-${i}" data-p="checklist.s${i}"${b.checklist['s' + i] ? ' checked' : ''}><span>${esc(s)}</span></label></li>`; }).join('')}</ol></section>`).join('')}
    <section class="card" id="sec-device"></section>
    <section class="card" id="sec-readings"></section>
    <section class="card" id="sec-timeline"></section>
    <section class="card"><div class="sec-head"><h2>Notes & tasting</h2></div>
      ${notes.field('notes', 'Brew notes')}
      ${notes.field('tasting', 'Tasting notes')}
      <div class="rate-wrap"><span class="rate-label" id="rate-label">Rating</span><div class="rate" id="rate" role="group" aria-labelledby="rate-label"></div>
        <p class="hint">Tap a glass to rate the beer out of 5. Tap the same glass again to clear the rating.</p></div></section>
    <div class="toolbar">
      ${tile('sheet', 'Brew sheet', `href="#sheet/brew/${id}"`)}
      ${tile('again', 'Brew again', 'data-act="again" title="Start a new brew log from this recipe"')}
      ${tile('trash', 'Delete', 'data-act="delete" title="Delete this brew log"')}
    </div>`;
  renderList('readings');
  drawRating();
  drawArt();
  drawTimeline();

  // ---- pump clip and timeline ----
  // The pump clip takes the pint's place at the top. It is a photo of its own, or one from the timeline.
  function drawArt() {
    const el = $('#label-art');
    if (!el) return;
    const clip = clipOf(b);
    el.classList.toggle('has-clip', !!clip);
    el.innerHTML = clip
      ? `<button type="button" class="clip-btn" data-act="tl-view" data-photo-id="${clip.id}" aria-label="Open the pump clip">${photoImg(clip, 'clip-img', `Pump clip for ${b.name}`)}</button>`
      : `${pint(C.srmToHex(plan.srm), 84, 1, true)}<span class="stamp"><b>${n(plan.abv)}</b>% plan</span>`;
    loadPhotos(el);
  }
  const forgetPhoto = dropPhoto; // `b` is the stored log, so the check sees the change just made
  async function addPhotos(files) {
    if (!files.length) return;
    toast(files.length > 1 ? `Adding ${files.length} photos…` : 'Adding the photo…');
    let added = 0;
    for (const f of files) {
      try {
        const photo = await keepPhoto(f);
        (b.timeline ??= []).push({ id: newPhotoId(), t: localStamp(f.lastModified || Date.now()), text: '', photo });
        added++;
      } catch (e) { toast(`${f.name}: ${e.message}`, true); }
    }
    if (!added) return;
    ctx.touch(); drawTimeline();
    toast(added > 1 ? `Added ${added} photos to the timeline.` : 'Added the photo to the timeline.');
  }
  async function setClip(file) {
    if (!file) return;
    try {
      const old = b.pumpClip?.id;
      b.pumpClip = await keepPhoto(file, 1000);
      forgetPhoto(old);
      ctx.touch(); drawArt(); drawTimeline();
    } catch (e) { toast(e.message, true); }
  }
  // Under the buttons: where the clip at the top comes from, and what can be done with it.
  function clipLine() {
    const rec = recipeOfBrew(b);
    if (!b.pumpClip) return rec?.data.pumpClip ? '<p class="hint">The pump clip at the top comes from the recipe. Add one here to give this brew its own.</p>' : '';
    return `<div class="tl-actions">${rec && rec.data.pumpClip?.id !== b.pumpClip.id ? '<button type="button" class="link-btn" data-act="clip-recipe">Use this pump clip for the recipe too</button>' : ''}
      <button type="button" class="link-btn danger" data-act="clip-del">Remove the pump clip</button></div>`;
  }
  function drawTimeline() {
    const el = $('#sec-timeline');
    if (!el) return;
    const list = [...(b.timeline || [])].sort((x, y) => (x.t || '').localeCompare(y.t || ''));
    const day = d => {
      const n0 = b.brewDate ? Math.round((Date.parse(d) - Date.parse(b.brewDate)) / 864e5) : NaN;
      const label = new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
      return n0 === 0 ? `Brew day · ${label}` : n0 > 0 ? `Day ${n0} · ${label}` : label;
    };
    const groups = [];
    for (const e of list) {
      const d = (e.t || '').slice(0, 10) || 'no date';
      if (groups.at(-1)?.d !== d) groups.push({ d, items: [] });
      groups.at(-1).items.push(e);
    }
    const entry = (e, editing = notes.editing(e.id)) => `<li class="tl-entry">
        ${e.photo ? `<button type="button" class="tl-photo" data-act="tl-view" data-photo-id="${e.photo.id}" aria-label="Open this photo">${photoImg(e.photo, '', e.text ? e.text : 'Brew photo')}</button>` : ''}
        <div class="tl-body">
          <div class="tl-meta">${editing ? '' : `<time>${esc((e.t || '').slice(11, 16))}</time>`}${e.stage ? `<span class="tl-stage">${esc(e.stage)}</span>` : ''}</div>
          ${editing ? notes.editor(e.id, e.photo ? 'Caption' : 'Note', { time: true, placeholder: e.photo ? 'Add a caption' : 'Write a note' }) : e.text ? `<p class="note-text">${esc(e.text)}</p>` : ''}
          <div class="tl-actions">${editing ? '' : `<button type="button" class="link-btn" data-act="note-edit" data-k="${e.id}">Edit</button>`}
            ${e.photo ? `<button type="button" class="link-btn" data-act="tl-pin" data-id="${e.id}" aria-pressed="${b.pumpClip?.id === e.photo.id}">${b.pumpClip?.id === e.photo.id ? 'Pinned as the pump clip' : 'Pin as the pump clip'}</button>` : ''}
            <button type="button" class="link-btn danger" data-act="tl-del" data-id="${e.id}">Delete</button></div>
        </div></li>`;
    el.innerHTML = `<div class="sec-head"><h2>Timeline</h2><span class="count">${list.length ? `${list.length} ${list.length === 1 ? 'entry' : 'entries'}` : ''}</span></div>
      <p class="hint">Photos and notes from brew day to the glass: the mash, the fermenter, a sample, the finished beer.</p>
      <div class="tl-add">
        <input type="file" id="tl-file" class="sr" accept="image/*" multiple><label class="btn primary file-btn" for="tl-file">Add photos</label>
        <button type="button" class="btn" data-act="tl-note">Add note</button>
        <input type="file" id="clip-file" class="sr" accept="image/*"><label class="btn file-btn" for="clip-file">${b.pumpClip ? 'Change pump clip' : 'Add pump clip'}</label>
      </div>
      ${notes.editing('new') ? `<div class="tl-new"><h3>New note</h3>${notes.editor('new', 'Note', { time: true, rows: 3, placeholder: 'Write a note' })}</div>` : ''}
      ${clipLine()}
      ${groups.length ? `<ol class="timeline">${groups.map(g => `<li class="tl-day"><h3>${g.d === 'no date' ? 'No date' : day(g.d)}</h3><ol>${g.items.map(e => entry(e)).join('')}</ol></li>`).join('')}</ol>` : ''}`;
    loadPhotos(el);
  }
  Object.assign(ctx.actions, {
    'tl-note': () => notes.open('new'),
    'tl-del'(btn) {
      if (!confirmTap(btn, 'Tap again to delete')) return;
      const i = (b.timeline || []).findIndex(x => x.id === btn.dataset.id);
      if (i < 0) return;
      const [gone] = b.timeline.splice(i, 1);
      forgetPhoto(gone.photo?.id);
      notes.drop(gone.id);
      ctx.touch(); drawTimeline();
    },
    'tl-pin'(btn) {
      const e = (b.timeline || []).find(x => x.id === btn.dataset.id);
      if (!e?.photo) return;
      const old = b.pumpClip?.id;
      b.pumpClip = old === e.photo.id ? null : { ...e.photo };
      if (old !== e.photo.id) forgetPhoto(old);
      ctx.touch(); drawArt(); drawTimeline();
      $(`[data-act="tl-pin"][data-id="${e.id}"]`)?.focus();
    },
    'clip-del'(btn) {
      if (!confirmTap(btn, 'Tap again to remove')) return;
      const old = b.pumpClip?.id;
      b.pumpClip = null;
      forgetPhoto(old);
      ctx.touch(); drawArt(); drawTimeline();
    },
    'clip-recipe'() {
      const rec = recipeOfBrew(b);
      if (!rec || !b.pumpClip) return;
      setRecipeClip(rec.id, b.pumpClip);
      drawTimeline();
      toast('The recipe now has this pump clip. Its other brews show it too.');
    },
    'tl-view'(btn) {
      const pid = btn.dataset.photoId, e = (b.timeline || []).find(x => x.photo?.id === pid);
      photoDialog(pid, e?.text || (clipOf(b)?.id === pid ? 'Pump clip' : ''), e?.t);
    },
  });

  // A line under the measurements when this brew and the ones before it disagree with the profile.
  function suggestion() {
    const p = profiles().find(x => x.id === (b.equipment?.id || equipFor(r).id)), got = p && learned(p);
    const off = got ? [['efficiency', 'efficiency', '%', 0], ['boilOff', 'boil-off', 'L/hour', 1]].filter(([k]) => got[k].change && got[k].used.some(x => x.id === id)) : [];
    return off.length ? `<p class="hint">Your last brews suggest ${off.map(([k, name, unit, d]) => `${name} of ${n(got[k].value, d)} ${unit}, not ${n(got[k].now, d)}`).join(', and ')}. <a href="#settings/equipment/${encodeURIComponent(p.id)}">Look at ${esc(p.name)}</a></p>` : '';
  }
  function update() {
    const m = b.measured;
    const typed = [...b.readings].filter(x => x.sg).sort((a, c) => (a.date || '').localeCompare(c.date || '')).at(-1);
    const auto = inBeer(b.deviceReadings).at(-1);
    const last = auto && (!typed || auto.t.slice(0, 10) >= (typed.date || '')) ? auto : typed;
    const fg = m.fg || last?.sg, fgNote = !m.fg && last ? (last === auto ? ' (latest from hydrometer)' : ' (latest reading)') : '';
    const eff = C.measuredEfficiency(r, m.og, m.fermenterVol, eq);
    const diff = (actual, planned, d, tol) => {
      if (!Number.isFinite(actual) || !actual) return '<td>–</td>';
      const delta = actual - planned;
      return `<td class="${Math.abs(delta) <= tol ? 'ok' : delta < 0 ? 'low' : 'high'}">${actual.toFixed(d)}</td>`;
    };
    $('#pva').innerHTML = `<table class="pva"><thead><tr><th></th><th>Plan</th><th>Actual</th></tr></thead><tbody>
      <tr><th>Pre-boil gravity</th><td>${sg(plan.preBoilSG)}</td>${diff(m.preBoilSG, plan.preBoilSG, 3, 0.002)}</tr>
      <tr><th>OG</th><td>${sg(plan.og)}</td>${diff(m.og, plan.og, 3, 0.002)}</tr>
      <tr><th>FG${fgNote}</th><td>${sg(plan.fg)}</td>${diff(fg, plan.fg, 3, 0.002)}</tr>
      <tr><th>ABV %</th><td>${n(plan.abv)}</td>${diff(m.og && fg ? C.abv(m.og, fg) : NaN, plan.abv, 1, 0.3)}</tr>
      <tr><th>Attenuation %</th><td>${n(plan.attenuation, 0)}</td>${diff(m.og && fg ? (m.og - fg) / (m.og - 1) * 100 : NaN, plan.attenuation, 0, 3)}</tr>
      <tr><th>Efficiency %</th><td>${n(+r.efficiency, 0)}</td>${diff(eff ?? NaN, +r.efficiency, 0, 3)}</tr>
      <tr><th>Into fermenter L</th><td>${n(+r.batchSize)}</td>${diff(m.fermenterVol, +r.batchSize, 1, 0.5)}</tr>
    </tbody></table>${suggestion()}`;
    $('#count-day').textContent = `${ticked(0, split)} of ${split} done`;
    if ($('#count-after')) $('#count-after').textContent = `${ticked(split, steps.length)} of ${steps.length - split} done`;
    const c = $('#chart');
    // With hydrometer data, the Hydrometer card has the chart (with these readings as dots).
    const hasDevice = inBeer(b.deviceReadings).length > 1;
    if (c) c.innerHTML = hasDevice ? (b.readings.some(x => x.sg) ? '<p class="hint">Your readings show as dots on the hydrometer chart.</p>' : '') : readingsChart(b.readings, m.og, plan.fg);
    drawDeviceChart();
    saveState('brews', id);
  }
  update();
  drawFolds();
  drawDevice();
  // While a brew is fermenting, pull new hydrometer readings each time its log is opened.
  if (devicesList().some(d => d.id === b.deviceId) && ['fermenting', 'conditioning'].includes(b.status)) fetchDevice(true);
}

// ---------- brew sheet ----------
// The sheet for a recipe (#sheet/<recipe id>) has blanks to fill in by hand. The sheet for a
// brew log (#sheet/brew/<brew id>) uses the log's recipe snapshot and fills in what was measured.
function sheetModel(r, eq, b = null) {
  const s = C.recipeStats(r, eq), m = b?.measured || {};
  const val = (v, f) => (v == null || v === '' || !Number.isFinite(+v) ? null : f(+v));
  const steps = brewSteps(r, eq);
  const acid = r.water?.acid?.ml > 0 ? `${n(+r.water.acid.ml)} ml ${(C.ACIDS[r.water.acid.type] || C.ACIDS.lactic88).name.toLowerCase()}` : '';
  const ph = s.grainKg > 0 ? C.mashPh(r, C.waterWithSalts(sourceFor(r), r.water?.salts, s.totalWater), s.mashWater, grainDiPh) : null;
  const sections = [];
  sections.push({ title: 'Fermentables', table: {
    cols: [{ h: 'Name', w: 0.5 }, { h: 'Type', w: 0.17 }, { h: 'EBC', w: 0.1, right: 1 }, { h: 'kg', w: 0.12, right: 1 }, { h: '%', w: 0.11, right: 1 }],
    rows: (r.fermentables || []).map((f, i) => ({ f, i })).sort((a, b) => C.fermentableOrder(a.f, b.f)).map(({ f, i }) => [f.name, f.type || 'grain', n(+f.color, 0), n(+f.amount, 2), n(s.fermPct[i], 0)]),
  } });
  sections.push({ title: 'Hops', table: {
    cols: [{ h: 'Name', w: 0.3 }, { h: 'When', w: 0.36 }, { h: 'Alpha', w: 0.12, right: 1 }, { h: 'g', w: 0.1, right: 1 }, { h: 'IBU', w: 0.12, right: 1 }],
    rows: (r.hops || []).map((h, i) => ({ h, i })).sort((a, b) => C.hopOrder(a.h, b.h)).map(({ h, i }) => [h.name, hopWhen(h), n(+h.alpha, 1), n(+h.amount, 0), h.use === 'dry hop' ? '' : n(s.hopIbus[i], 0)]),
  } });
  if (r.mash?.length && s.grainKg > 0) sections.push({ title: 'Mash', half: true, table: {
    cols: [{ h: 'Step', w: 0.56 }, { h: '°C', w: 0.22, right: 1 }, { h: 'Min', w: 0.22, right: 1 }],
    rows: r.mash.map(x => [x.name, n(+x.temp, 1), n(+x.time, 0)]),
  }, note: `Mash ${n(s.grainKg, 2)} kg in ${n(s.mashWater)} L at ${n(s.strikeTemp)} °C strike. Sparge ${n(s.spargeWater)} L.` });
  sections.push({ title: 'Water', half: true, table: {
    cols: [{ h: 'Item', w: 0.55 }, { h: 'Amount', w: 0.45, right: 1 }],
    rows: [
      ['Source water', sourceFor(r).name],
      ...(targetFor(r) ? [['Target profile', targetFor(r).name]] : []),
      ...Object.entries(C.SALTS).filter(([k]) => r.water?.salts?.[k] > 0).map(([k, d]) => [d.name, `${n(+r.water.salts[k])} g`]),
      ...(acid ? [['Acid, in the mash water', acid]] : []),
      ...(ph ? [['Estimated mash pH', n(ph.ph, 2)]] : []),
    ],
  }, note: `Salts go in all ${n(s.totalWater)} L of brewing water.` });
  if (r.yeasts?.length) sections.push({ title: 'Yeast', half: true, table: {
    cols: [{ h: 'Name', w: 0.5 }, { h: 'Form', w: 0.2 }, { h: 'Atten.', w: 0.16, right: 1 }, { h: 'Packs', w: 0.14, right: 1 }],
    rows: r.yeasts.map(y => [[y.name, y.lab && `(${y.lab})`].filter(Boolean).join(' '), y.form || '', `${n(+y.attenuation, 0)} %`, n(+y.amount || 0, 0)]),
  } });
  if (r.fermentation?.length) sections.push({ title: 'Fermentation', half: true, table: {
    cols: [{ h: 'Step', w: 0.56 }, { h: '°C', w: 0.22, right: 1 }, { h: 'Days', w: 0.22, right: 1 }],
    rows: r.fermentation.map(x => [x.name, n(+x.temp, 1), n(+x.days, 0)]),
  } });
  if (r.miscs?.length) sections.push({ title: 'Other additions', table: {
    cols: [{ h: 'Name', w: 0.4 }, { h: 'Type', w: 0.18 }, { h: 'When', w: 0.24 }, { h: 'Amount', w: 0.18, right: 1 }],
    rows: r.miscs.map(x => [x.name, x.type || 'other', miscWhen({ ...x, type: '' }), `${x.amount} ${x.unit === 'each' ? '' : x.unit}`.trim()]),
  } });
  const list = (from, to) => steps.slice(from, to).map((text, i) => ({ text, done: !!b?.checklist?.['s' + (from + i)] }));
  sections.push({ title: 'Brew day', checklist: list(0, steps.after) });
  if (steps.length > steps.after) sections.push({ title: 'Fermentation steps', checklist: list(steps.after, steps.length) }); // the table above is 'Fermentation'
  sections.push({ title: 'Measurements', table: {
    cols: [{ h: '', w: 0.46 }, { h: 'Plan', w: 0.27, right: 1 }, { h: 'Actual', w: 0.27, right: 1 }],
    rows: [
      ["Mash pH", ph ? n(targetPh(r), 2) : '–', null],
      ['Pre-boil volume, L', n(s.preBoilVol), val(m.preBoilVol, v => n(v))],
      ['Pre-boil gravity', sg(s.preBoilSG), val(m.preBoilSG, sg)],
      ['Original gravity', sg(s.og), val(m.og, sg)],
      ['Into the fermenter, L', n(+r.batchSize), val(m.fermenterVol, v => n(v))],
      ['Pitch temperature, °C', n(+(r.fermentation?.[0]?.temp ?? 19), 0), null],
      ['Final gravity', sg(s.fg), val(m.fg, sg)],
      ['ABV %', n(s.abv), m.og && m.fg ? n(C.abv(+m.og, +m.fg)) : null],
    ],
  } });
  const notes = [r.versionNote && `What changed in version ${versionOf(r)}: ${r.versionNote}`, r.notes, b?.notes].filter(Boolean).join('\n\n');
  sections.push({ title: 'Notes', text: notes, lines: b?.notes ? 3 : 6 });
  return {
    title: b ? b.name : vName(r),
    subtitle: [b ? vName(r) : versionOf(r) > 1 ? `Version ${versionOf(r)}` : '', r.style || 'No style', `${n(+r.batchSize, 0)} L`, r.basedOn ? `based on ${vName(r.basedOn)}` : ''].filter(Boolean).join(' · '),
    colour: C.srmToHex(s.srm),
    meta: [['Brewer', r.author || null], ['Equipment', eq.name || 'Default'], ['Brew date', b?.brewDate || null], ['Boil', `${n(+r.boilTime, 0)} min`]],
    stats: [['OG', sg(s.og)], ['FG', sg(s.fg)], ['ABV', `${n(s.abv)} %`], ['IBU', n(s.ibu, 0)], ['Colour', `${n(s.ebc, 0)} EBC`], ['Efficiency', `${n(+r.efficiency, 0)} %`], ['CO2', `${n(+r.carbonation)} vols`]],
    sections,
    footer: `Gyle brew sheet · ${vName(r)} · printed ${today()}`,
  };
}
const targetPh = r => +r.water?.targetPh || 5.4;

function sheetView(arg) {
  const [kind, bid] = arg.split('/');
  const b = kind === 'brew' ? store.get('brews', bid) : null;
  const r = b ? b.recipe : store.get('recipes', arg);
  if (!r) return notFound(kind === 'brew' ? 'brew' : 'recipe', kind === 'brew' ? '#brews' : '#recipes');
  const eq = b ? b.equipment || equipFor(r) : equipFor(r);
  const back = b ? `#brew/${bid}` : `#recipe/${arg}`;
  const model = sheetModel(r, eq, b);
  ctx = {
    actions: {
      print: () => (native ? native.print(model.title) : window.print()),
      pdf: () => download(`${slug(model.title)}-brew-sheet.pdf`, sheetPdf(model), 'application/pdf'),
    },
  };
  view.innerHTML = `
    <div class="page-head no-print"><a class="back" href="${back}">← ${b ? 'Brew log' : 'Recipe'}</a>
      <div class="actions"><button type="button" class="btn" data-act="print">Print</button><button type="button" class="btn primary" data-act="pdf">Download PDF</button></div></div>
    <p class="hint on-wall no-print">${b ? 'Filled in from this brew log. ' : 'Blanks are for writing in on brew day. '}Print uses your browser's print dialog, which can also save a PDF.</p>
    ${sheetHtml(model)}`;
}

// ---------- tools ----------
const TOOLS = [
  { id: 'abv', title: 'ABV and attenuation', fields: [['og', 'Original gravity', 1.05], ['fg', 'Final gravity', 1.01]],
    out: v => [['ABV', `${n(C.abv(v.og, v.fg))} %`], ['Apparent attenuation', `${n((v.og - v.fg) / (v.og - 1) * 100, 0)} %`]] },
  { id: 'hydro', title: 'Hydrometer temperature correction', fields: [['sg', 'Reading', 1.05], ['t', 'Sample temp °C', 30], ['cal', 'Calibration temp °C', 20]],
    out: v => [['Corrected gravity', sg(C.hydrometerCorrect(v.sg, v.t, v.cal))]] },
  { id: 'refrac', title: 'Refractometer', by: [['brix', 'Brix'], ['sg', 'Gravity']], // the original reading: from the refractometer, or an OG that is known already
    fields: [['ob', 'Original Brix', 12.5, 'brix'], ['og', 'Original gravity', 1.048, 'sg'], ['fb', 'Current Brix', 6.5], ['wcf', 'Wort correction factor', 1.04]],
    out: v => {
      const og = v.by === 'sg' ? v.og : C.platoToSg(v.ob / v.wcf);
      const fg = C.refractometerFG(v.by === 'sg' ? C.sgToPlato(v.og) * v.wcf : v.ob, v.fb, v.wcf);
      return [['Original gravity', sg(og)], ['Current gravity, alcohol-corrected', sg(fg)], ['ABV so far', `${n(C.abv(og, fg))} %`]];
    } },
  { id: 'prime', title: 'Priming sugar', fields: [['vol', 'Beer volume L', 20], ['temp', 'Warmest beer temp °C', 20], ['co2', 'Target vols CO₂', 2.4]],
    out: v => {
      const p = C.primingSugar(v.vol, v.temp, v.co2);
      return [['CO₂ already in the beer', `${n(p.residual, 2)} vols`], ['Dextrose', `${n(p.dextrose, 0)} g`], ['Table sugar', `${n(p.sucrose, 0)} g`], ['Dry malt extract', `${n(p.dme, 0)} g`]];
    } },
  { id: 'dilute', title: 'Dilution and boil-off', fields: [['v', 'Current volume L', 25], ['sg', 'Current gravity', 1.045], ['target', 'Target gravity', 1.05]],
    out: v => {
      const end = C.volumeAtGravity(v.v, v.sg, v.target), d = end - v.v;
      return [['Volume at target', `${n(end)} L`], [d >= 0 ? 'Water to add' : 'Boil off', `${n(Math.abs(d))} L`]];
    } },
  { id: 'strike', title: 'Strike water', fields: [['kg', 'Grain kg', 5], ['ratio', 'Water L per kg', 3], ['grain', 'Grain temp °C', 18], ['mash', 'Target mash temp °C', 66]],
    out: v => [['Strike water', `${n(v.kg * v.ratio)} L`], ['Heat it to', `${n(C.strikeTemp(v.ratio, v.grain, v.mash))} °C`]] },
  { id: 'convert', title: 'Gravity conversion', fields: [['sg', 'Specific gravity', 1.05]],
    out: v => [['Plato / Brix', `${n(C.sgToPlato(v.sg))} °P`], ['Gravity points', n((v.sg - 1) * 1000, 0)]] },
  { id: 'pitch', title: 'Yeast pitch rate', fields: [['vol', 'Wort volume L', 21], ['og', 'Original gravity', 1.05], ['rate', 'Rate, M cells/ml/°P (0.75 ale, 1.5 lager)', 0.75]],
    out: v => {
      const cells = C.pitchCells(v.vol, v.og, v.rate);
      return [['Cells needed', `${n(cells, 0)} billion`], ['Fresh liquid packs (100 billion each)', n(cells / 100, 1)]];
    } },
];
const toolVals = {};

const TOOL_DESC = {
  abv: 'Alcohol and apparent attenuation from an original and a final gravity.',
  hydro: 'Correct a hydrometer reading taken above or below its calibration temperature.',
  refrac: 'Turn Brix readings into gravity, including readings taken once alcohol is present. Give the original reading in Brix or as a gravity.',
  prime: 'How much sugar to add at bottling for the carbonation you want.',
  dilute: 'How much water to add, or how much to boil off, to hit a target gravity.',
  strike: 'Volume and temperature of mash water for a target mash temperature.',
  convert: 'Specific gravity to Plato, Brix and gravity points.',
  pitch: 'Yeast cells needed for a batch, by volume and gravity.',
};

// The tools index: one link per calculator.
// Line drawings for the tools, on a 32-unit grid, drawn in the badge's ink colour.
const TOOL_ICONS = {
  // a percent sign with rising bubbles
  abv: '<circle cx="10" cy="11" r="3.2"/><circle cx="20" cy="23" r="3.2"/><path d="M22 8 8 26"/><circle cx="25" cy="15" r="1.3" class="fill"/><circle cx="27" cy="9" r="1"  class="fill"/>',
  // a hydrometer floating in a sample jar
  hydro: '<path d="M9 9v16a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3V9"/><path d="M9 14h4.5M18.5 14H23" class="thin"/><path d="M16 4v12"/><path d="M14 16h4v6a2 2 0 0 1-4 0z" class="fill"/>',
  // light bending through a prism, with a drop of wort on top
  refrac: '<path d="M16 9 26 26H6z"/><path d="M3 21l8.5-3.5M20.5 17.5 29 23" class="thin"/><path d="M16 2.5c0 2-1.8 2.7-1.8 4.2a1.8 1.8 0 0 0 3.6 0c0-1.5-1.8-2.2-1.8-4.2z" class="fill"/>',
  // a bottle with a sugar cube beside it
  prime: '<path d="M11 4h4v6l2.5 3.5V27a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1V13.5L11 10z"/><path d="M8.5 19h9" class="thin"/><rect x="20" y="20" width="7" height="7" rx="1"/><path d="M22.5 22.5h2" class="thin"/>',
  // a kettle with steam rising
  dilute: '<path d="M7 15h18v9a4 4 0 0 1-4 4H11a4 4 0 0 1-4-4z"/><path d="M5 15h22"/><path d="M12 11c-1.5-1.5 1.5-2.5 0-4.5M16 11c-1.5-1.5 1.5-2.5 0-4.5M20 11c-1.5-1.5 1.5-2.5 0-4.5" class="thin"/>',
  // a thermometer with heat lines
  strike: '<path d="M13 19V7a3 3 0 0 1 6 0v12a5 5 0 1 1-6 0z"/><circle cx="16" cy="23" r="2.2" class="fill"/><path d="M16 21V12"/><path d="M23 9h3M23 13h3M23 17h2" class="thin"/>',
  // two arrows, one each way
  convert: '<path d="M6 11h18l-4-4M26 21H8l4 4"/>',
  // yeast cells, one budding
  pitch: '<circle cx="12" cy="13" r="5"/><circle cx="19.5" cy="8.5" r="2.3"/><circle cx="21" cy="21" r="4.5"/><circle cx="10" cy="24" r="2.6"/><circle cx="12" cy="13" r="1.2" class="fill"/><circle cx="21" cy="21" r="1.1" class="fill"/>',
};
const toolIcon = (id, size = 46) => `<span class="tool-icon" style="--s:${size}px" aria-hidden="true"><svg viewBox="0 0 32 32" width="${Math.round(size * 0.6)}" height="${Math.round(size * 0.6)}">${TOOL_ICONS[id] || ''}</svg></span>`;

function toolsView() {
  ctx = {};
  view.innerHTML = `<div class="page-head"><h1>Tools</h1></div><div class="list">${TOOLS.map(t => `<a class="item tool-link" href="#tool/${t.id}">
      ${toolIcon(t.id)}<span class="item-main"><strong>${t.title}</strong><small>${TOOL_DESC[t.id]}</small></span><span class="go" aria-hidden="true">→</span>
    </a>`).join('')}</div>`;
}

// One calculator on its own page. Values are kept while the app stays open.
function toolView(id) {
  const t = TOOLS.find(x => x.id === id);
  if (!t) return notFound('tool', '#tools');
  const v = (toolVals[t.id] ??= { ...(t.by && { by: t.by[0][0] }), ...Object.fromEntries(t.fields.map(([k, , d]) => [k, d])) });
  const fields = t.fields.filter(f => !f[3] || f[3] === v.by); // a tool with `by` shows some fields for one choice only
  const draw = () => {
    const ok = fields.every(([k]) => Number.isFinite(v[k]));
    $('#out-' + t.id).innerHTML = ok ? t.out(v).map(([k, val]) => `<div><dt>${k}</dt><dd>${val}</dd></div>`).join('') : '<div><dt>Fill in every field</dt><dd>–</dd></div>';
  };
  ctx = {
    raw(el) {
      if (!el.dataset.tool) return;
      v[el.dataset.tool] = parseFloat(el.value);
      draw();
    },
    actions: {
      reset() { delete toolVals[t.id]; toolView(id); },
      // Brix or gravity for the original reading. The number that is there is converted.
      by(btn) {
        const to = btn.dataset.v;
        if (to === v.by) return;
        const value = to === 'sg' ? +C.platoToSg(v.ob / v.wcf).toFixed(3) : +(C.sgToPlato(v.og) * v.wcf).toFixed(1);
        if (Number.isFinite(value)) v[to === 'sg' ? 'og' : 'ob'] = value;
        v.by = to;
        toolView(id);
        $(`[data-act="by"][data-v="${to}"]`)?.focus();
      },
    },
  };
  view.innerHTML = `<div class="page-head"><a class="back" href="#tools">← Tools</a></div>
    <section class="card tool"><div class="sec-head tool-head">${toolIcon(t.id, 40)}<h2>${t.title}</h2></div>
      <p class="hint">${TOOL_DESC[t.id]}</p>
      ${t.by ? `<div class="segs" role="group" aria-label="Original reading in">${t.by.map(([k, name]) => `<button type="button" class="seg${k === v.by ? ' on' : ''}" data-act="by" data-v="${k}" aria-pressed="${k === v.by}">${name}</button>`).join('')}</div>` : ''}
      <div class="tool-fields">${fields.map(([k, label]) =>
        `<label class="fld" for="t-${t.id}-${k}"><span>${label}</span><input id="t-${t.id}-${k}" type="number" step="${v[k] > 0.9 && v[k] < 1.2 && !/factor|Rate/.test(label) ? 0.001 : 'any'}" inputmode="decimal" data-tool="${k}" value="${v[k]}"></label>`).join('')}</div>
      <dl class="results" id="out-${t.id}"></dl>
      <div class="foot-actions"><button type="button" class="btn small ghost" data-act="reset">Reset to defaults</button></div>
    </section>`;
  draw();
}

// ---------- settings ----------
const EQUIP_LABELS = {
  batchSize: 'Batch size L', efficiency: 'Efficiency %', boilTime: 'Boil min', boilOff: 'Boil-off L/hour',
  kettleLoss: 'Kettle loss L', mashLoss: 'Mash tun loss L', absorption: 'Absorption L/kg', mashRatio: 'Mash ratio L/kg', grainTemp: 'Grain temp °C',
};

// ---------- Gyle account sign-in ----------
// One form and one set of actions, used by Settings → Storage and by the welcome screen of the
// apps. `say` shows a message beside the form. `done` runs after a sign-in, with '' or the
// problem that the first sync had.
const PROVIDER_NAMES = { github: 'GitHub', google: 'Google' };
const providerButtons = () => store.account.providers.map(p =>
  `<button type="button" class="btn small" data-act="sb-oauth" data-v="${p}">Continue with ${PROVIDER_NAMES[p]}</button>`).join('');
const projectFields = () => (store.account.builtIn ? '' : `<div class="row">
    <label class="fld w-name" for="sb-url"><span>Supabase project URL</span><input id="sb-url" value="${esc(store.account.url)}" placeholder="https://xxxx.supabase.co" autocapitalize="off" autocomplete="off" spellcheck="false"></label>
    <label class="fld w-name" for="sb-key"><span>Public (publishable or anon) key</span><input id="sb-key" value="${esc(store.account.key)}" autocapitalize="off" autocomplete="off" spellcheck="false"></label>
  </div>`);
let providersAsked = 0;
function signInForm() {
  // The form shows a button only for a sign-in service that the project has switched on. Ask the
  // project again now and then, and redraw the buttons if the answer changed.
  if (Date.now() - providersAsked > 60000) {
    providersAsked = Date.now();
    store.account.loadProviders().then(changed => { const el = $('#sb-providers'); if (changed && el) el.innerHTML = providerButtons(); });
  }
  return `<form id="sb-form" novalidate><div class="row">
      <label class="fld w-name" for="sb-email"><span>Email</span><input id="sb-email" type="email" autocomplete="username" autocapitalize="off" spellcheck="false"></label>
      <label class="fld w-name" for="sb-password"><span>Password</span><input id="sb-password" type="password" autocomplete="current-password"></label>
    </div>
    <div class="foot-actions"><button type="submit" class="btn primary">Sign in</button><button type="button" class="btn" data-act="sb-signup">Create account</button>
      <button type="button" class="btn ghost" data-act="sb-recover">Forgot password</button></div></form>
    <div class="foot-actions alt" id="sb-providers">${providerButtons()}</div>`;
}
function signInActions(say, done) {
  const val = id => ($('#' + id)?.value ?? '').trim();
  const projectReady = () => {
    if (!store.account.builtIn) store.account.configure({ url: val('sb-url'), key: val('sb-key') });
    if (!store.account.configured) { say('Enter the Supabase project URL and public key first.'); return false; }
    return true;
  };
  async function signIn(create) {
    if (!projectReady()) return;
    const email = val('sb-email'), password = $('#sb-password')?.value || '';
    if (!email || !password) return say('Enter your email address and a password.');
    say(create ? 'Creating your account…' : 'Signing in…');
    try {
      if (create && await store.account.signUp(email, password) === 'confirm') {
        return say('Check your email for a confirmation link, then come back here and sign in.');
      }
      if (!create) await store.account.signIn(email, password);
      store.setMode('supabase');
      await store.sync();
      done(store.status.state === 'error' ? store.status.message : '');
    } catch (e) { say(/invalid login/i.test(e.message) ? 'That email and password do not match an account.' : e.message); }
  }
  return {
    signIn,
    actions: {
      'sb-signup': () => signIn(true),
      'sb-oauth'(btn) {
        if (!projectReady()) return;
        store.setMode('supabase');
        store.account.oauth(btn.dataset.v);
      },
      async 'sb-recover'() {
        if (!projectReady()) return;
        if (!val('sb-email')) return say('Enter your email address first, then press Forgot password.');
        try { await store.account.recover(val('sb-email')); say('If that address has an account, a reset link is on its way. Open it on this device.'); } catch (e) { say(e.message); }
      },
    },
  };
}

// ---------- welcome and demo (the apps only) ----------
// An app keeps data in a Gyle account only, so a person who is not signed in can make nothing
// that lasts. The welcome screen says so and offers the two ways on: sign in, or look around in
// the demo. route() shows it for every address until the person chooses one.
function loadDemo() {
  store.wipe(); // so equipFor() below sees no settings from before
  timer.clear();
  dropDrafts();
  const { recipes, brews } = demoData();
  Object.values(recipes).forEach(C.sortIngredients);
  for (const b of Object.values(brews)) {
    const r = recipes[b.recipeId], eq = clone(equipFor(r)), ticked = Math.round(brewSteps(r, eq).length * b.stepsDone);
    Object.assign(b, { recipe: clone(r), equipment: eq, checklist: Object.fromEntries(Array.from({ length: ticked }, (_, i) => ['s' + i, true])) });
    delete b.stepsDone;
  }
  store.startDemo({ recipes, brews });
}
function welcomeView() {
  if (store.connected) return void go('#recipes');
  const inDemo = store.demo;
  const say = m => { const el = $('#storage-msg'); if (el) el.textContent = m; };
  const account = signInActions(say, problem => { toast(problem || 'Signed in.', !!problem); go('#recipes'); });
  ctx = {
    actions: {
      ...account.actions,
      demo(btn) {
        // Only after a sign-in that ran out can there be unsaved work here.
        if (store.dirtyCount && !confirmTap(btn, 'Unsaved changes on this phone will be lost. Tap again')) return;
        loadDemo();
        toast('This is the demo. Nothing here is saved to an account.');
        go('#recipes');
      },
      'demo-back': () => go('#recipes'),
      'demo-reset'(btn) {
        if (!confirmTap(btn, 'Tap again to start the demo again')) return;
        loadDemo();
        toast('The demo is as new again.');
        go('#recipes');
      },
    },
    submit(form) { if (form.id === 'sb-form') account.signIn(false); },
  };
  view.innerHTML = `
    <div class="welcome-head">${pint('#eaa21a', 40)}<div><h1>Welcome to Gyle</h1><p>Recipes, brew logs and a brew-day timer for your homebrew.</p></div></div>
    <section class="card" id="welcome-account">
      <div class="sec-head"><h2>${inDemo ? 'Sign in to use Gyle' : 'Use Gyle'}</h2></div>
      <p class="hint">Sign in, or create an account. Your recipes and brew logs are kept in your account, so they are the same on every phone and computer where you sign in.${inDemo ? ' Signing in removes the demo from this phone.' : ''}</p>
      ${projectFields()}${signInForm()}
      <p class="hint" id="storage-msg" role="status">${esc(store.status.state === 'error' ? store.status.message : '')}</p>
    </section>
    <section class="card" id="welcome-demo">
      <div class="sec-head"><h2>${inDemo ? 'The demo' : 'Look around first'}</h2></div>
      <p class="hint">${inDemo ? 'You are in the demo. It has example recipes and brew logs. Nothing in it is saved to an account.'
        : 'Open the demo. It has example recipes and brew logs, and you can change anything. The demo stays on this phone, and it is removed when you sign in.'}</p>
      <div class="foot-actions">${inDemo ? '<button type="button" class="btn primary" data-act="demo-back">Back to the demo</button><button type="button" class="btn ghost" data-act="demo-reset">Start the demo again</button>'
        : '<button type="button" class="btn" data-act="demo">Open the demo</button>'}</div>
    </section>`;
}

let storageNote = ''; // a message to show on the Storage card the next time Settings is drawn
// Settings has one page per subject. The tab bar's Settings link opens the first one. Equipment,
// Water and Devices are lists of names, and each name opens a page of its own: #settings/water/<id>.
const SETTINGS_PAGES = [['equipment', 'Equipment'], ['water', 'Water'], ['devices', 'Devices'], ['storage', 'Storage']];
const deviceFieldsSeen = {}, deviceNotes = {}; // per device id, kept while the app is open: ThingSpeak field names, the last test result
// What each of those pages holds: its list in the settings document, the word for one entry, and
// the heading of the page that shows one.
const SETTINGS_LISTS = { equipment: { key: 'profiles', what: 'equipment profile', title: 'Equipment profile' }, water: { key: 'waters', what: 'water profile', title: 'Water profile' }, devices: { key: 'devices', what: 'device', title: 'Hydrometer device' } };
let settingsNew = ''; // the id of an entry that was just added: its page opens with the name selected
function settingsView(sub = '') {
  const [first, itemId] = sub.split('/');
  const page = SETTINGS_PAGES.some(([k]) => k === first) ? first : 'equipment', kind = SETTINGS_LISTS[page];
  let base = store.get('settings', 'settings'); // what `doc` was copied from, to see a newer copy arrive
  const doc = clone(store.get('settings', 'settings') || {});
  doc.profiles = clone(profiles());
  doc.defaultProfile = defaultProfile().id;
  delete doc.equipment; // older single-profile settings become the first profile
  doc.waters ??= [];
  doc.devices ??= [];
  const at = itemId ? doc[kind?.key]?.findIndex(x => x.id === decodeURIComponent(itemId)) ?? -1 : -1; // the entry that this page shows
  if (itemId && kind && at < 0) return notFound(kind.what, '#settings/' + page);
  const listHash = '#settings/' + page, openItem = x => { location.hash = `${listHash}/${encodeURIComponent(x.id)}`; };
  const some = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
  // The list: one row per entry with its name, a line of facts, and a stamp on the default.
  const rows = (list, facts, defaultId, none) => (list.length ? `<div class="set-list">${list.map(x => `<a class="set-row" href="${listHash}/${encodeURIComponent(x.id)}">
      <span class="set-main"><strong>${esc(x.name || 'No name')}</strong><small>${esc(facts(x))}</small></span>${x.id === defaultId ? '<span class="pill s-finished">Default</span>' : ''}<span class="go" aria-hidden="true">→</span></a>`).join('')}</div>` : `<p class="empty">${none}</p>`);
  // Add an entry and open its page.
  const add = x => { doc[kind.key].push(x); touch(); settingsNew = x.id; openItem(x); };
  const val = id => ($('#' + id)?.value ?? '').trim();
  const account = signInActions(m => say(m), problem => {
    storageNote = problem || 'Signed in. Changes now save to your account automatically.';
    settingsView('storage');
  });
  const touch = () => { base = doc; store.put('settings', 'settings', doc); };
  const drawProfiles = () => {
    const el = $('#profiles');
    if (!el || ctx.doc !== doc) return;
    const inUse = id => some(store.list('recipes').filter(r => (r.data.equipment || doc.defaultProfile) === id).length, 'recipe');
    const p = doc.profiles[at], i = at;
    el.innerHTML = !p ? rows(doc.profiles, x => `${n(+x.batchSize)} L · ${n(+x.efficiency, 0)} % · ${inUse(x.id)}${Object.values(learned(x)).some(l => l.change) ? ' · your brews suggest a change' : ''}`, doc.defaultProfile, '') : `
      <div class="row">${field({ label: 'Profile name', cls: 'w-name' }, `profiles.${i}.name`, p.name)}
        ${Object.keys(EQUIP_LABELS).map(k => field({ label: EQUIP_LABELS[k], num: 1 }, `profiles.${i}.${k}`, p[k])).join('')}</div>
      <div class="profile-foot"><span class="count">${inUse(p.id)}</span>
        ${p.id === doc.defaultProfile ? '<span class="pill s-finished">Default</span>' : '<button type="button" class="btn small" data-act="default">Make default</button>'}
        <button type="button" class="btn small" data-act="copy">Duplicate</button>
        ${doc.profiles.length > 1 ? '<button type="button" class="btn small danger" data-act="drop">Delete</button>' : ''}</div>`;
    saveState('settings', 'settings');
  };
  // Under a profile: its efficiency and boil-off against what the brew logs measured.
  const drawLearned = () => {
    const el = $('#learned'), p = doc.profiles[at];
    if (!el || !p || ctx.doc !== doc) return;
    const got = learned(p);
    const line = (k, title, unit, d, needs) => {
      const { now, value, used, min, change } = got[k], show = v => `${n(v, d)} ${unit}`;
      const said = value == null ? `${used.length} of ${min} brews so far. Gyle needs ${needs} in the brew log.`
        : change ? `The profile says ${show(now)}. Your last ${used.length} brews were typically at ${show(value)}.`
        : `The profile says ${show(now)}, and your last ${used.length} brews agree.`;
      return `<div class="learn"><div class="learn-top"><strong>${title}</strong>${change ? `<button type="button" class="btn small primary" data-act="learn" data-k="${k}" data-v="${value}">Use ${show(value)}</button>` : ''}</div>
        <p class="hint">${said}</p>
        ${used.length ? `<ul>${used.map(x => `<li><a href="#brew/${x.id}">${esc(x.name || 'No name')}</a><span>${show(x.value)}</span></li>`).join('')}</ul>` : ''}</div>`;
    };
    el.innerHTML = line('efficiency', 'Efficiency', '%', 0, 'OG and Into fermenter L')
      + line('boilOff', 'Boil-off', 'L/hour', 1, 'Pre-boil L and Into fermenter L');
  };
  const drawWaters = () => {
    const el = $('#waters');
    if (!el || ctx.doc !== doc) return;
    const w = doc.waters[at], i = at;
    el.innerHTML = !w ? rows(doc.waters, x => C.IONS.map(k => `${ION_LABELS[k]}\u00a0${n(+x[k] || 0, 0)}`).join(' · '), doc.defaultWater, 'No water profiles yet. Recipes start from RO or distilled water until you add your own.') : `
      <div class="row">${field({ label: 'Water name', cls: 'w-name' }, `waters.${i}.name`, w.name)}</div>
      <div class="row ions-row">${C.IONS.map(k => field({ label: `${ION_LABELS[k]} ppm`, num: 1, step: 1 }, `waters.${i}.${k}`, w[k])).join('')}</div>
      <div class="profile-foot"><span class="count"></span>
        ${w.id === doc.defaultWater ? '<span class="pill s-finished">Default</span>' : '<button type="button" class="btn small" data-act="default-water">Make default</button>'}
        <button type="button" class="btn small danger" data-act="drop-water">Delete</button></div>`;
    saveState('settings', 'settings');
  };
  const drawDevices = () => {
    const el = $('#devices');
    if (!el || ctx.doc !== doc) return; // the answer of a test can arrive when another page is open
    const used = id => { const u = store.list('brews').filter(x => x.data.deviceId === id).length; return u ? some(u, 'brew') : 'No brews yet'; };
    const d = doc.devices[at], i = at;
    if (!d) el.innerHTML = rows(doc.devices, x => `${x.channel ? `ThingSpeak channel ${x.channel}` : 'No channel yet'} · ${used(x.id)}`, null, 'No devices yet.');
    else {
      const seen = deviceFieldsSeen[d.id];
      const pick = (key, label) => {
        const opts = seen || (d[key] ? { [d[key]]: `field ${d[key]}` } : {});
        return `<label class="fld" for="dv-${key}-${i}"><span>${label}</span><select id="dv-${key}-${i}" data-p="devices.${i}.${key}"><option value="">Work it out</option>${Object.entries(opts).map(([k, name]) => `<option value="${esc(k)}"${String(d[key] || '') === k ? ' selected' : ''}>${esc(k)}: ${esc(name)}</option>`).join('')}</select></label>`;
      };
      el.innerHTML = `
        <div class="row">${field({ label: 'Device name', cls: 'w-name' }, `devices.${i}.name`, d.name)}</div>
        <div class="row">${field({ label: 'ThingSpeak channel ID' }, `devices.${i}.channel`, d.channel)}
          <label class="fld w-name" for="dv-key-${i}"><span>Read API key (blank if public)</span><input id="dv-key-${i}" type="password" autocomplete="off" data-dev-key="${i}" value="${esc(tsKey(d.channel))}"></label></div>
        ${seen || d.gravityField || d.tempField ? `<div class="row">${pick('gravityField', 'Gravity field')}${pick('tempField', 'Temperature field')}</div>` : ''}
        <p class="hint" role="status">${esc(deviceNotes[d.id] || '')}</p>
        <div class="profile-foot"><span class="count">${used(d.id)}</span>
          <button type="button" class="btn small" data-act="dev-test">Test</button>
          <button type="button" class="btn small danger" data-act="drop-device">Delete</button></div>`;
    }
    saveState('settings', 'settings');
  };
  ctx = {
    doc,
    touch,
    // The read key is not a settings field: it is kept in this browser, by channel.
    raw(t) {
      if (t.dataset.devKey == null) return;
      const d = doc.devices[+t.dataset.devKey];
      if (d) setTsKey(d.channel, t.value.trim());
    },
    // A sync brought newer settings: draw them, so that an edit does not put the old ones back.
    refresh() {
      if (page !== 'storage' && store.get('settings', 'settings') !== base) settingsView(sub);
      else saveState('settings', 'settings');
    },
    // A changed channel ID takes the key in its box along with it.
    update() {
      doc.devices.forEach((d, i) => { const k = $(`#dv-key-${i}`); if (k) setTsKey(d.channel, k.value.trim()); });
      drawLearned();
      saveState('settings', 'settings');
    },
    actions: {
      save: () => commit('settings', 'settings'),
      'add-water'() {
        const w = { id: 'w-' + uid(), name: doc.waters.length ? 'New water' : 'My tap water', ca: 0, mg: 0, na: 0, cl: 0, so4: 0, hco3: 0 };
        doc.defaultWater ??= w.id;
        add(w);
      },
      'add-device': () => add({ id: 'd-' + uid(), name: doc.devices.length ? 'New device' : 'iSpindel', type: 'thingspeak', channel: '', gravityField: '', tempField: '' }),
      async 'dev-test'() {
        const i = at, d = doc.devices[i];
        if (!d) return;
        const key = ($(`#dv-key-${i}`)?.value || '').trim();
        setTsKey(d.channel, key);
        if (!String(d.channel || '').trim()) { deviceNotes[d.id] = 'Enter the channel ID first.'; return drawDevices(); }
        deviceNotes[d.id] = 'Testing…'; drawDevices();
        try {
          const out = await fetchThingSpeak(d, key, new Date(Date.now() - 7 * 864e5), null);
          deviceFieldsSeen[d.id] = out.fields;
          const last = out.readings.at(-1);
          deviceNotes[d.id] = last
            ? `Working. Latest gravity ${sg(last.sg)}${last.temp != null ? ` at ${n(last.temp)} °C` : ''}, ${agoText(last.t)}. Gravity is field ${out.used.gravity}${out.used.temp ? `, temperature field ${out.used.temp}` : ''}.`
            : 'Connected, but the channel has no gravity readings from the last 7 days.';
        } catch (e) {
          if (e.fields) deviceFieldsSeen[d.id] = e.fields;
          deviceNotes[d.id] = e.message;
        }
        drawDevices();
      },
      'drop-device'(b) {
        if (!confirmTap(b, 'Tap again to delete')) return;
        doc.devices.splice(at, 1);
        touch(); location.hash = listHash;
        toast('Device deleted. Brews keep the readings they already have.');
      },
      'default-water'() { doc.defaultWater = doc.waters[at].id; touch(); drawWaters(); },
      'drop-water'(b) {
        if (!confirmTap(b, 'Tap again to delete')) return;
        const [gone] = doc.waters.splice(at, 1);
        if (doc.defaultWater === gone.id) doc.defaultWater = doc.waters[0]?.id;
        touch(); location.hash = listHash;
      },
      'add-profile': () => add({ ...C.DEFAULT_EQUIP, id: 'p-' + uid(), name: 'New profile' }),
      copy() { const src = doc.profiles[at]; add({ ...clone(src), id: 'p-' + uid(), name: src.name + ' (copy)' }); },
      learn(btn) {
        const k = btn.dataset.k;
        doc.profiles[at][k] = +btn.dataset.v;
        touch(); drawProfiles(); drawLearned();
        toast(k === 'efficiency' ? 'Changed. New recipes start from it. A recipe that you have keeps its own efficiency until you press Scale recipe to fit.' : 'Changed. Water volumes in your recipes now use it.');
      },
      default() { doc.defaultProfile = doc.profiles[at].id; touch(); drawProfiles(); },
      drop(b) {
        if (!confirmTap(b, 'Tap again to delete')) return;
        const [gone] = doc.profiles.splice(at, 1);
        if (doc.defaultProfile === gone.id) doc.defaultProfile = doc.profiles[0].id;
        touch(); location.hash = listHash;
        toast('Profile deleted. Recipes that used it now use the default.');
      },
      // ---- storage ----
      mode(btn) {
        if (btn.dataset.v === 'local') store.detach();
        store.setMode(btn.dataset.v);
        storageMsg = '';
        drawStorage();
        if (store.connected) store.sync();
      },
      async connect() {
        const [owner, repo] = val('gh-repo').replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '').split('/');
        if (!owner || !repo) return toast('Enter the repo as owner/name.', true);
        store.git.configure({ owner, repo, branch: val('gh-branch') || 'main', token: val('gh-token') });
        store.setMode('git');
        say('Checking…');
        try {
          const info = await store.git.verify();
          await store.sync();
          storageMsg = store.status.state === 'error' ? store.status.message
            : !store.git.config.token ? 'Connected read-only. Add a token to save changes.'
            : info.canPush ? `Connected to ${owner}/${repo}. Changes are committed to ${store.git.config.branch}.`
            : 'Connected, but this token cannot write to the repo. Give it Contents: Read and write.';
        } catch (e) { storageMsg = e.message; }
        drawStorage();
      },
      disconnect() {
        store.git.configure({ owner: '', repo: '', token: '' });
        store.detach();
        storageMsg = 'Disconnected. Your recipes are still on this device.';
        drawStorage();
      },
      ...account.actions,
      async 'sb-signout'(btn) {
        if (store.dirtyCount) {
          try { await store.push(); } catch { if (!confirmTap(btn, 'Unsaved changes. Tap again to sign out anyway')) return; }
        }
        await store.account.signOut();
        timer.clear(); // it stays in the account
        dropDrafts();
        store.wipe();
        if (native) { toast('Signed out. Your recipes are in your account, no longer on this phone.'); return void route(); } // the welcome screen
        storageNote = 'Signed out. Your recipes are in your account, no longer on this device.';
        settingsView('storage');
      },
      'sb-sync': () => store.sync(),
    },
    submit(form) {
      if (form.id === 'sb-form') account.signIn(false);
      if (form.id === 'sb-newpass') newPassword();
    },
  };
  // Storage card: where the data lives, with the connection or sign-in form for the chosen option.
  let storageMsg = storageNote || (store.status.state === 'error' ? store.status.message : '');
  storageNote = '';
  const say = m => { storageMsg = m; const el = $('#storage-msg'); if (el) el.textContent = m; };
  async function newPassword() {
    const pw = $('#sb-new')?.value || '';
    if (pw.length < 8) return say('Use at least 8 characters.');
    try { await store.account.setPassword(pw); storageMsg = 'Password changed.'; drawStorage(); } catch (e) { say(e.message); }
  }
  function drawStorage() {
    const el = $('#storage');
    if (!el) return;
    const g = store.git.config, acct = store.account, mode = store.mode;
    const seg = (v, t) => `<button type="button" class="seg${mode === v ? ' on' : ''}" data-act="mode" data-v="${v}" aria-pressed="${mode === v}">${t}</button>`;
    const body = mode === 'git' ? `
      <p class="hint">Recipes are saved as BeerJSON files in <code>recipes/</code>, brew logs in <code>brews/</code>. Every save is a commit, so git keeps the full history.</p>
      <div class="row">
        <label class="fld w-name" for="gh-repo"><span>Repo, as owner/name</span><input id="gh-repo" value="${esc(g.owner && g.repo ? `${g.owner}/${g.repo}` : '')}" autocapitalize="off" autocomplete="off" spellcheck="false"></label>
        <label class="fld" for="gh-branch"><span>Branch</span><input id="gh-branch" value="${esc(g.branch)}" autocapitalize="off" spellcheck="false"></label>
      </div>
      <div class="row"><label class="fld w-name" for="gh-token"><span>Personal access token</span><input id="gh-token" type="password" value="${esc(g.token)}" autocomplete="off"></label></div>
      <p class="hint">Create a fine-grained token at GitHub → Settings → Developer settings, limited to this one repo, with <b>Contents: Read and write</b>. It is stored only in this browser.</p>
      <div class="foot-actions"><button type="button" class="btn primary" data-act="connect">Connect and sync</button>${store.git.ready ? '<button type="button" class="btn" data-act="disconnect">Disconnect</button>' : ''}</div>`
      : mode === 'supabase' ? `
      <p class="hint">Sign in and your recipes, brew logs and settings are kept in your account and saved as you go. Use the same sign-in on your phone and computer.</p>
      ${projectFields()}
      ${acct.recovering ? `<form id="sb-newpass" novalidate><div class="row">
          <label class="fld w-name" for="sb-new"><span>Choose a new password</span><input id="sb-new" type="password" autocomplete="new-password"></label>
          <button type="submit" class="btn primary">Set password</button></div></form>`
        : acct.user ? `<div class="summary"><span>Signed in as <b>${esc(acct.user.email || 'your account')}</b></span></div>
        <div class="foot-actions"><button type="button" class="btn" data-act="sb-sync">Sync now</button><button type="button" class="btn" data-act="sb-signout">Sign out</button></div>`
        : `${signInForm()}
        <p class="hint">${store.demo ? 'Signing in removes the demo from this phone. Your own recipes then come from your account.' : 'Signing in copies any recipes already on this device into your account.'}</p>`}`
      : '<p class="hint">Nothing leaves this browser. Clearing its site data would delete everything, so export the recipes you care about, or choose one of the other options to keep a proper copy.</p>';
    // The Android and iOS apps keep data in a Gyle account only, so they offer no choice.
    el.innerHTML = `${native ? '' : `<div class="segs" role="group" aria-label="Where to keep your data">${seg('local', 'This device')}${seg('supabase', 'Gyle account')}${seg('git', 'GitHub repo')}</div>`}
      ${body}<p class="hint" id="storage-msg" role="status">${esc(storageMsg)}</p>`;
  }
  const pages = {
    equipment: `<section class="card"><div class="sec-head"><h2>Equipment profiles</h2></div>
      <p class="hint">One profile per setup you brew on. Each recipe picks a profile, which sets its water volumes, pre-boil gravity and IBU. New recipes start from the default.</p>
      <div id="profiles"></div>
      <div class="foot-actions"><button type="button" class="btn" data-act="add-profile">Add profile</button></div>
    </section>`,
    water: `<section class="card"><div class="sec-head"><h2>Water profiles</h2></div>
      <p class="hint">Enter the mineral content of the water you brew with, from your supplier's report or a test kit. Recipes use the default as their starting water, and any profile here can also be picked as a target.</p>
      <div id="waters"></div>
      <div class="foot-actions"><button type="button" class="btn" data-act="add-water">Add water profile</button></div>
    </section>`,
    devices: `<section class="card"><div class="sec-head"><h2>Hydrometer devices</h2></div>
      <p class="hint">An iSpindel that posts to a ThingSpeak channel. Add it here once, then choose it on each brew log to bring in its gravity readings. The read key is kept ${native ? 'on this phone' : 'in this browser'} only, so enter it on each device you use.</p>
      <div id="devices"></div>
      <div class="foot-actions"><button type="button" class="btn" data-act="add-device">Add device</button></div>
    </section>`,
    storage: `<section class="card"><div class="sec-head"><h2>Storage</h2></div>
      <p class="hint">${store.demo && !store.connected ? 'You are in the demo. Nothing here is kept in an account. Sign in to use Gyle with your own recipes.' : native ? 'Your recipes, brew logs and settings are kept in your Gyle account. The app keeps a working copy on this phone, so Gyle still works offline.' : 'Where your recipes, brew logs and settings are kept. Whichever you choose, this browser keeps a working copy so Gyle still works offline.'}</p>
      <div id="storage"></div>
    </section>`,
  };
  const saveBtn = '<div class="actions"><button type="button" class="btn primary" id="save-btn" data-act="save"></button></div>';
  if (at >= 0) view.innerHTML = `
    <div class="page-head"><a class="back" href="${listHash}">← ${SETTINGS_PAGES.find(([k]) => k === page)[1]}</a>${saveBtn}</div>
    <section class="card"><div class="sec-head"><h2>${kind.title}</h2></div><div id="${kind.key}"></div></section>${page === 'equipment' ? `
    <section class="card"><div class="sec-head"><h2>From your brews</h2></div>
      <p class="hint">What the brew logs on this equipment measured. Nothing changes until you press a button. The boil-off takes the kettle loss above as right.</p><div id="learned"></div></section>` : ''}`;
  else view.innerHTML = `
    <div class="page-head"><h1>Settings</h1>${page === 'storage' ? '' : saveBtn}</div>
    <nav class="segs subnav" aria-label="Settings pages">${SETTINGS_PAGES.map(([k, t]) => `<a class="seg${k === page ? ' on' : ''}" href="#settings/${k}"${k === page ? ' aria-current="page"' : ''}>${t}</a>`).join('')}</nav>
    ${pages[page]}`;
  drawProfiles();
  drawLearned();
  drawWaters();
  drawDevices();
  drawStorage();
  if (at >= 0 && doc[kind.key][at].id === settingsNew) { settingsNew = ''; const el = $(`#f-${kind.key}-${at}-name`); el?.focus(); el?.select(); }
}

// ---------- shell ----------
// ---------- library ----------
// Reference recipes from js/library.js. They are read-only: a person copies one into their own
// recipes to brew it or change it. The copy remembers the library recipe as `basedOn.id`, 'lib:<id>'.
const libIdOf = r => (String(r?.basedOn?.id || '').startsWith('lib:') ? r.basedOn.id.slice(4) : '');
// The brewery's name as it reads in front of a beer name: "Avery Brewing" -> "Avery".
const libShort = lib => lib.brewery.replace(/ (Brewing|Brewery)$/, '');
// A source that is not a brewery (`plain`) does not put its name in front of the name of a copy.
const libPlain = lib => !!LIBRARY_SOURCES[lib.src].plain;
const libCopyName = r => (libPlain(r.lib) || r.name.startsWith(libShort(r.lib)) ? r.name : `${libShort(r.lib)} ${r.name}`);
// The beer's colour: the brewery's own number when it gives one, because Gyle's estimate reads pale.
const libHex = (r, s) => C.srmToHex(r.lib.stated.ebc ? C.ebcToSrm(r.lib.stated.ebc) : s.srm);
const libSourceUrl = lib => lib.url || LIBRARY_SOURCES[lib.src].url;

function copyFromLibrary(id) {
  const src = libraryRecipe(id);
  if (!src) return;
  const { lib, ...r } = src, source = LIBRARY_SOURCES[lib.src], st = lib.stated;
  let name = libCopyName(src);
  for (let i = 2; nameTaken(name); i++) name = `${libCopyName(src)} (${i})`;
  const figures = [st.og && `OG ${sg(st.og)}`, st.fg && `FG ${sg(st.fg)}`, st.abv && `ABV ${n(st.abv)} %`, st.ibu && `${n(st.ibu, 0)} IBU`, st.ebc && `${n(st.ebc, 0)} EBC`].filter(Boolean).join(', ');
  const filled = [...source.filled, ...(lib.filled || [])];
  Object.assign(r, {
    name, status: 'planning', created: today(), modified: today(),
    basedOn: { id: 'lib:' + id, name: `${src.name}, ${lib.brewery}`, version: 1 },
    notes: [
      `Copied from the Gyle library. Source: ${source.name} (${libSourceUrl(lib)}).`,
      figures && `The source's figures: ${figures}.`,
      lib.twist && `From the source: ${lib.twist}`,
      filled.length && `What Gyle filled in:\n${filled.map(x => '- ' + x).join('\n')}`,
    ].filter(Boolean).join('\n\n'),
  });
  const nid = `${slug(name)}-${uid()}`;
  store.put('recipes', nid, r);
  location.hash = '#recipe/' + nid;
  toast(`${name} is in your recipes. This copy is yours to change.`);
}

let libShow = 'all', libQ = ''; // the brewery filter and the search, kept while the app is open
const libOpen = new Set(); // the groups of the list that the person opened
function libraryView(id) {
  // Most of the library is in a file of its own, which loads the first time someone comes here.
  if (!libraryReady()) {
    const key = routeKey;
    ctx = { actions: { retry: () => route() } };
    view.innerHTML = '<div class="page-head"><h1>Library</h1></div><p class="hint on-wall" id="lib-wait">Loading the library…</p>';
    loadLibrary().then(() => { if (routeKey === key) route(true); }, () => {
      if (routeKey === key) $('#lib-wait').outerHTML = '<div class="empty-state"><h2>The library did not load</h2><p>It needs a connection the first time.</p><button type="button" class="btn" data-act="retry">Try again</button></div>';
    });
    return;
  }
  if (id) return libraryPage(id);
  const all = libraryList(), eq = defaultProfile();
  const breweries = [...new Set(all.map(x => x.data.lib.brewery))];
  const byName = (a, b) => a.data.name.localeCompare(b.data.name);
  ctx = {
    raw(t) { if (t.id === 'q') { libQ = t.value; draw(); } },
    actions: {
      find() {
        const box = $('#find');
        if (box.hidden) { box.hidden = false; $('#q').focus(); }
        else { box.hidden = true; $('#q').value = ''; if (libQ) libQ = ''; }
        draw();
      },
      filter() {
        menuDialog('Show', [{ v: 'all', name: 'Everything', about: String(all.length), on: libShow === 'all' },
          ...breweries.map(b => ({ v: b, name: b, about: String(all.filter(x => x.data.lib.brewery === b).length), on: libShow === b }))], v => { libShow = v; draw(); });
      },
      group(t) { const b = t.closest('[data-b]').dataset.b; if (!libOpen.delete(b)) libOpen.add(b); draw(); },
    },
  };
  const tool = (act, name) => `<button type="button" class="tool-btn" data-act="${act}">${icon(name)}</button>`;
  view.innerHTML = `
    <div class="page-head"><h1>Library</h1></div>
    <p class="hint on-wall lib-intro">${all.length} recipes from breweries, maltsters, a homebrew shop and the American Homebrewers Association. To brew one, open it and copy it to your recipes.</p>
    <div class="list-tools">
      ${tool('find', 'search')}${tool('filter', 'filter')}
      <label class="find" id="find" for="q"${libQ ? '' : ' hidden'}><span class="sr">Search by beer, brewery or style</span><input id="q" type="search" placeholder="Beer, brewery or style" value="${esc(libQ)}"></label>
      <span class="tools-note" id="tools-note"></span>
    </div>
    <div id="lib-list"></div>`;
  const row = ({ id, data: r }) => {
    const s = C.recipeStats(r, eq);
    return `<a class="item" href="#library/${id}">${pint(libHex(r, s), 34)}
      <span class="item-main"><strong>${esc(r.name)}</strong><small>${esc(r.style)} · ${n(r.batchSize, 0)} L</small></span>
      <span class="item-stats"><span><b>${sg(s.og)}</b> OG</span>${r.lib.stated.ibu ? `<span><b>${n(r.lib.stated.ibu, 0)}</b> IBU</span>` : ''}<span class="pct"><b>${n(r.lib.stated.abv ?? s.abv)}</b>%</span></span></a>`;
  };
  function draw() {
    const set = (act, on, words) => { const b = $(`.tool-btn[data-act=${act}]`); b.classList.toggle('on', on); b.setAttribute('aria-label', words); b.title = words; };
    const finding = !$('#find').hidden;
    set('find', finding, finding ? 'Close the search' : 'Search by beer, brewery or style');
    $('.tool-btn[data-act=find]').setAttribute('aria-expanded', finding);
    set('filter', libShow !== 'all', `Show: ${libShow === 'all' ? 'Everything' : libShow}. Press to change`);
    const q = libQ.trim().toLowerCase();
    const shown = all.filter(({ data: r }) => (libShow === 'all' || r.lib.brewery === libShow) && (!q || `${r.name} ${r.lib.brewery} ${r.style}`.toLowerCase().includes(q)));
    $('#tools-note').textContent = libShow !== 'all' || q ? `${shown.length} of ${all.length}` : '';
    // Each group folds to its heading. A search or a filter opens what it finds.
    const narrowed = libShow !== 'all' || !!q;
    const chevron = '<svg viewBox="0 0 12 8" width="12" height="8" aria-hidden="true"><path d="M1 1.5l5 5 5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    $('#lib-list').innerHTML = shown.length
      ? breweries.map(b => ({ b, items: shown.filter(x => x.data.lib.brewery === b) })).filter(g => g.items.length).map(g => {
        const open = narrowed || libOpen.has(g.b), lib = g.items[0].data.lib;
        return `<h2 class="q-head on-wall lib-group"><button type="button" data-act="group" data-b="${esc(g.b)}" aria-expanded="${open}"${narrowed ? ' disabled' : ''}><span>${esc(g.b)} · ${esc(lib.place)}</span><span class="count">${g.items.length}</span>${narrowed ? '' : chevron}</button></h2>
          ${open ? `<div class="list">${(libPlain(lib) ? [...g.items].sort(byName) : g.items).map(row).join('')}</div>` : ''}`;
      }).join('')
      : '<div class="list"><p class="empty">No library recipes match.</p></div>';
  }
  draw();
}

// One library recipe, read-only.
function libraryPage(id) {
  const r = libraryRecipe(id);
  if (!r) return notFound('library recipe', '#library');
  C.sortIngredients(r);
  const lib = r.lib, source = LIBRARY_SOURCES[lib.src], st = lib.stated, s = C.recipeStats(r, defaultProfile());
  const mine = latestOnly(store.list('recipes').filter(x => libIdOf(x.data) === id));
  ctx = { actions: { copy: () => copyFromLibrary(id) } };
  const ro = (glyph, name, small, amount, derived) => `<div class="row compact ro"><span class="name-btn${glyph ? ' glyph' : ''}">${glyph}<span><strong>${esc(name)}</strong>${small ? `<small class="when">${esc(small)}</small>` : ''}</span></span>
    <span class="ro-amt">${amount}</span><output class="derived">${derived}</output></div>`;
  const card = (title, rows) => (rows.length ? `<section class="card"><div class="sec-head"><h2>${title}</h2></div>${rows.join('')}</section>` : '');
  const num = (v, text) => (v ? text : '–');
  const figure = (label, theirs, ours) => `<tr><th>${label}</th><td>${theirs}</td><td>${ours}</td></tr>`;
  const filled = [...source.filled, ...(lib.filled || [])];
  const copyBtn = '<button type="button" class="btn primary" data-act="copy">Copy to my recipes</button>';
  view.innerHTML = `
    <div class="page-head"><a class="back" href="#library">← Library</a><div class="actions">${copyBtn}</div></div>
    <section class="label-card">
      <div class="label-main"><span class="overline">${esc(lib.brewery)} · ${esc(lib.place)}</span>
        <h1 class="lib-title">${esc(r.name)}</h1>
        <p class="lib-about">${esc(lib.about)}</p>
        <p class="lib-facts">${esc(r.style)} · ${n(r.batchSize, 0)} L · ${esc(r.type)}${lib.first ? ` · first brewed ${esc(lib.first)}` : ''}</p></div>
      <div class="label-art">${pint(libHex(r, s), 84)}<span class="stamp"><b>${n(st.abv ?? s.abv)}</b>% ABV</span></div>
    </section>
    ${mine.length ? `<p class="hint on-wall lib-mine">In your recipes: ${mine.map(x => `<a href="#recipe/${x.id}">${esc(vName(x.data))}</a>`).join(', ')}</p>` : ''}
    <section class="card"><div class="sec-head"><h2>Numbers</h2></div>
      <table class="pva lib-nums"><thead><tr><th></th><th>${libPlain(lib) ? 'Source' : esc(libShort(lib))}</th><th>Gyle</th></tr></thead><tbody>
        ${figure('OG', num(st.og, sg(st.og)), sg(s.og))}${figure('FG', num(st.fg, sg(st.fg)), sg(s.fg))}
        ${figure('ABV %', num(st.abv, n(st.abv)), n(s.abv))}${figure('IBU', num(st.ibu, n(st.ibu, 0)), n(s.ibu, 0))}
        ${figure('Colour EBC', num(st.ebc, n(st.ebc, 0)), n(s.ebc, 0))}
      </tbody></table>
      <p class="hint">The first column is what the source states for the beer. The second is what Gyle works out from the ingredients below, at ${n(+r.efficiency, 0)} % efficiency. They differ most in bitterness and colour.</p></section>
    ${card('Fermentables', r.fermentables.map((f, i) => ro(maltGlyph(f.color), f.name, f.type !== 'grain' ? f.type : '', `${n(f.amount, 2)} kg`, `${n(s.fermPct[i], 0)} %`)))}
    ${card('Hops', r.hops.map(h => ro(radar(hopAroma(h.name), { size: 38 }), h.name, `${hopWhen(h)}${h.form === 'leaf' ? ' · whole cone' : ''}`, `${n(h.amount, h.amount % 1 ? 1 : 0)} g`, `${n(h.alpha, 1)} %`)))}
    ${card('Yeast', r.yeasts.map(y => ro(yeastGlyph(y.attenuation), y.name, [y.lab, y.form].filter(Boolean).join(' · '), '', `${n(+y.attenuation, 0)} %`)))}
    ${card('Other additions', r.miscs.map(m => ro('', m.name, miscWhen(m), `${n(m.amount, m.amount % 1 ? 1 : 0)} ${m.unit}`, '')))}
    ${card(r.type === 'extract' ? 'Steep' : 'Mash', r.mash.map(m => ro('', m.name, '', `${n(m.temp, m.temp % 1 ? 1 : 0)} °C`, `${n(m.time, 0)} min`)))}
    ${card('Fermentation', r.fermentation.map(f => ro('', f.name, '', `${n(f.temp, f.temp % 1 ? 1 : 0)} °C`, `${n(f.days, 0)} days`)))}
    <section class="card"><div class="sec-head"><h2>Source</h2></div>
      <p class="lib-source"><a href="${esc(libSourceUrl(lib))}" target="_blank" rel="noopener">${esc(source.name)}</a>, ${esc(source.by)}. ${esc(source.about)}</p>
      ${lib.twist ? `<p class="lib-source"><b>From the source:</b> ${esc(lib.twist)}</p>` : ''}
      <details class="lib-filled"><summary>What Gyle filled in</summary><ul>${filled.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
        <p class="hint">Malt colours and potentials are typical values. Check them, and the alpha acid of your hops, when you brew.</p></details></section>
    <div class="foot-actions on-wall lib-foot">${copyBtn}<p class="hint on-wall">The copy goes into your recipes, where you can scale it to your equipment and change it. The library recipe stays as it is.</p></div>`;
}

function notFound(what, back) {
  ctx = {};
  view.innerHTML = `<div class="empty-state"><h2>That ${what} is not here</h2><p>It may have been deleted, or not synced to this device yet.</p><a class="btn" href="${back}">Back</a></div>`;
}

const ROUTES = { recipes: recipesView, recipe: recipeView, sheet: sheetView, brews: brewsView, brew: brewView, tools: toolsView, tool: toolView, settings: settingsView, welcome: welcomeView, library: libraryView };
const TAB_OF = { recipe: 'recipes', brew: 'brews', tool: 'tools' };
let routeKey = '';
// In an app, a person who is not signed in and not in the demo must choose one first.
const mustChoose = () => !!native && !store.connected && !store.demo;

function route(keepScroll = false) {
  const [name, ...rest] = location.hash.replace(/^#/, '').split('/');
  const key = mustChoose() ? 'welcome' : ROUTES[name] && (name !== 'welcome' || native) ? name : 'recipes';
  if (key === 'welcome') rest.length = 0;
  routeKey = key + '/' + rest.join('/');
  const tab = key === 'sheet' ? (rest[0] === 'brew' ? 'brews' : 'recipes') : TAB_OF[key] || key;
  document.querySelectorAll('#tabs a').forEach(a => a.toggleAttribute('aria-current', a.dataset.tab === tab));
  document.body.classList.toggle('bare', key === 'welcome'); // the welcome screen has no tab bar
  drawDemoBar();
  ROUTES[key](rest.join('/'));
  if (keepScroll !== true) window.scrollTo(0, 0);
}
// Draw the open page again after a sync, and leave the cursor in the note that is being written.
function redraw() {
  const at = document.activeElement, { id, selectionStart, selectionEnd } = at || {}, writing = at?.dataset?.note === 'text';
  route(true);
  const el = writing && document.getElementById(id);
  if (el) { el.focus({ preventScroll: true }); el.setSelectionRange(selectionStart, selectionEnd); }
}
// Go to a screen. Draws it again when the address is that screen already.
function go(hash) {
  if (location.hash === hash) route(); else location.hash = hash;
}
// The strip under the header that says "this is the demo", on every screen of the demo.
function drawDemoBar() {
  const bar = $('#demo-bar');
  if (bar) bar.hidden = !(store.demo && !store.connected) || routeKey === 'welcome/';
}

// The sync light in the header. When there is nothing to say it is only a dot: green in sync,
// flashing gold while it syncs, steady gold with changes still to save, red after a problem.
// It keeps its words where they tell the person something to do: "Demo", "This device only",
// and "2 to commit" for a repo, where a press makes the commit. The words are always there for
// a screen reader.
let pressedSync = false; // a sync that the person started: it shows as syncing for a moment even when it is quick
function drawChip() {
  const chip = $('#sync-chip'), dirty = store.dirtyCount;
  const state = pressedSync ? 'syncing' : store.status.state;
  const [cls, text] = state === 'syncing' ? ['busy', 'Syncing…']
    : store.demo && !store.connected ? ['demo', 'Demo']
    : !store.connected ? ['off', native ? 'Not signed in' : 'This device only']
    : dirty ? ['dirty', store.words.pending(dirty)]
    : state === 'error' ? ['bad', 'Sync problem']
    : ['ok', 'In sync'];
  const words = cls === 'demo' || cls === 'off' || (cls === 'dirty' && !store.auto);
  chip.className = `sync ${cls}${words ? '' : ' dot'}`;
  chip.innerHTML = words ? esc(text) : `<span class="sr">${esc(text)}</span>`;
  chip.title = state === 'error' ? `Sync problem: ${store.status.message}` : state === 'syncing' ? 'Syncing…'
    : store.connected ? (dirty ? `${text}. Press to save now` : 'In sync. Press to sync now') : native ? 'Sign in to your Gyle account' : 'Choose where to keep your recipes';
  drawDemoBar();
}

// The small popup under the sync light. It says how a sync that the person started is going,
// and it explains a red light.
let tipTimer = 0;
function showTip(text, { bad = false, retry = false, ms = 0 } = {}) {
  const tip = $('#sync-tip');
  clearTimeout(tipTimer);
  tip.className = 'sync-tip' + (bad ? ' bad' : '');
  tip.innerHTML = `<span>${esc(text)}</span>${retry ? '<button type="button" class="btn small" id="sync-retry">Try again</button>' : ''}`;
  tip.hidden = false;
  if (ms) tipTimer = setTimeout(hideTip, ms);
}
function hideTip() {
  clearTimeout(tipTimer);
  $('#sync-tip').hidden = true;
}
const showProblem = () => showTip(`Sync problem: ${store.status.message || 'the last sync did not finish.'}`, { bad: true, retry: true });
async function syncNow() {
  if (store.dirtyCount && !store.canWrite) { hideTip(); toast(store.words.need, true); location.hash = '#settings/storage'; return; }
  showTip('Syncing…');
  const saving = store.dirtyCount > 0, least = new Promise(done => setTimeout(done, 700));
  pressedSync = true;
  drawChip();
  try {
    if (saving) await store.push(); else await store.sync();
  } catch { /* the status holds the message */ }
  await least;
  pressedSync = false;
  drawChip();
  if (store.status.state === 'error') showProblem();
  else showTip(saving ? store.words.all : 'In sync.', { ms: 1800 });
}
$('#sync-chip').addEventListener('click', () => {
  if (!store.connected) { location.hash = native ? '#welcome' : '#settings/storage'; return; }
  if (store.status.state === 'syncing' || pressedSync) return showTip('Syncing…', { ms: 1800 });
  // A red light first says what is wrong. "Try again" in the popup, or a second press, syncs.
  if (store.status.state === 'error' && !store.dirtyCount && $('#sync-tip').hidden) return showProblem();
  syncNow();
});
document.addEventListener('click', e => {
  if (e.target.closest('#sync-retry')) return void syncNow();
  if (!e.target.closest('#sync-tip, #sync-chip')) hideTip();
});
window.addEventListener('hashchange', hideTip);

function drawTimerChip() {
  const chip = $('#timer-chip'), st = timer.state;
  chip.hidden = !st?.started;
  if (!st?.started) return;
  chip.href = '#brew/' + st.brewId;
  chip.className = 'tchip' + (timer.running ? ' run' : st.done ? ' done' : '');
  chip.innerHTML = `<span class="t-step">${esc(st.segments[st.seg].name)}</span><span>${st.done ? 'done' : clock(timer.remaining())}</span>`;
}
// The browser tab shows the countdown while the timer runs, so it can be read from another tab.
const BASE_TITLE = document.title, SHORT_TITLE = 'Gyle'; // the timer uses the short name, so the time stays visible
function drawTabTitle() {
  const st = timer.state, seg = st?.segments[st.seg];
  const title = timer.running && seg ? `${clock(timer.remaining())} ${seg.name} · ${SHORT_TITLE}`
    : st?.started && st.done && seg ? `${seg.name} done · ${SHORT_TITLE}` : BASE_TITLE;
  if (document.title !== title) document.title = title;
}
timer.on((kind, payload) => {
  drawTimerChip();
  drawTabTitle();
  if (kind === 'alert') toast(`${payload.title}. ${payload.body}`, 'alert');
  ctx.timer?.(kind);
});

store.init();
if (native) pickSelects(); // Gyle's own popup for every <select>, in place of the phone's own list
let lastSynced = false, wasDemo = store.demo;
store.on(() => {
  drawChip();
  if (wasDemo && !store.demo) { timer.clear(); dropDrafts(); } // a timer and drafts of the demo
  wasDemo = store.demo;
  // An app whose sign-in ended (sign-out, or a session that ran out) goes back to the welcome screen.
  if (mustChoose() && routeKey !== 'welcome/') return route();
  const synced = store.status.state === 'synced';
  // After a pull, list pages redraw; open editors only refresh their save button so typing is never interrupted.
  if (synced && !lastSynced && /^(recipes|brews)\/$/.test(routeKey)) route(true);
  else if (synced && !lastSynced && view.querySelector('.empty-state') && /^(recipe|brew|settings)\//.test(routeKey)) route(true);
  else if (ctx.ref && ctx.ref() !== ctx.doc) redraw(); // storage had a newer copy of the open document
  else ctx.refresh?.();
  lastSynced = synced;
});
window.addEventListener('beforeunload', () => store.persist());
// A phone can close a page in the background without warning, so keep the working copy when the
// page is hidden. An app stays open for days: it looks for changes when it comes back.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') store.persist();
  else if (native && Date.now() - store.lastSync > 5 * 60000) store.sync();
});
// Arriving from a sign-in link (email confirmation, password reset, GitHub or Google)? The link is
// read when the page loads. An app can also hand one to a page that is already open.
async function arrive() {
  const arrived = await store.account.takeRedirect();
  if (arrived?.ok) store.setMode('supabase');
  return arrived;
}
function greet(arrived) {
  if (arrived?.error) toast(`Sign-in did not complete: ${arrived.error}`, true);
  else if (arrived?.recovering) toast('Choose a new password in Settings.');
  else if (arrived?.ok) toast('Signed in.');
}
window.addEventListener('hashchange', async () => {
  const arrived = await arrive();
  route();
  if (arrived) { greet(arrived); store.sync(); }
});
const arrived = await arrive();
drawChip();
drawTimerChip();
drawTabTitle();
route();
greet(arrived);
store.sync();
startTimerSync();

// First run without a repo (a local test, say): load the example recipe that ships in recipes/.
// The apps have the demo for this.
(async () => {
  try {
    if (native || store.connected || store.list('recipes').length || localStorage.getItem('gyle.seeded')) return;
    const res = await fetch('recipes/house-pale-ale.json');
    if (!res.ok) return;
    store.put('recipes', 'house-pale-ale', fromBeerJSON(await res.json())[0]);
    localStorage.setItem('gyle.seeded', '1');
  } catch { /* no example available; the empty state explains what to do */ }
})();
