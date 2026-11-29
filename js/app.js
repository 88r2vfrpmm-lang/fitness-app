import * as db from './db.js';
import { BASE_FOODS, BASE_SOURCE } from './basefoods.js';

const APP_VERSION = '1.13.0';
const MUSCLE_GROUPS = ['Beine', 'Rücken', 'Brust', 'Bizeps', 'Trizeps', 'Schultern', 'Core'];
// Frühere Muskelgruppen werden beim Laden umgestellt (Wunsch vom 29.11.2026: Po gehört zu Beine).
const OLD_GROUPS = { Po: 'Beine', Bauch: 'Core', Ganzkörper: 'Core', Sonstiges: 'Core' };
const SAMPLE_EXERCISES = [
  ['Bankdrücken', 'Brust'], ['Schrägbankdrücken Kurzhantel', 'Brust'],
  ['Kreuzheben', 'Rücken'], ['Latzug', 'Rücken'], ['Rudern am Kabel', 'Rücken'],
  ['Schulterdrücken', 'Schultern'], ['Seitheben', 'Schultern'],
  ['Bizepscurls', 'Bizeps'], ['Trizepsdrücken am Kabel', 'Trizeps'],
  ['Kniebeuge', 'Beine'], ['Beinpresse', 'Beine'], ['Beinbeuger', 'Beine'],
];
const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

// ---------- Zustand ----------
// Alle Daten liegen zusätzlich im Speicher; jede Änderung wird sofort in IndexedDB geschrieben.
const S = { exercises: [], workouts: [], sets: [], dailyValues: [], templates: [], meals: [], foods: [], savedMeals: [], settings: {} };
// Name des Kurzbefehls, den der Button „Schritte vom iPhone holen“ startet.
const SHORTCUT_NAME = 'Schritte Monat';

const ui = { picker: null, startSheet: false, pasteBox: false, month: null, stepDetails: false, addMode: null, foodPick: null, mealPick: null };

async function load() {
  for (const store of ['exercises', 'workouts', 'sets', 'dailyValues', 'templates', 'meals', 'foods', 'savedMeals']) {
    S[store] = await db.getAll(store);
  }
  S.settings = {};
  for (const { key, value } of await db.getAll('settings')) S.settings[key] = value;
  // Aus Version 1.1: das eine „Standard-Training“ wird zur ersten Vorlage.
  if (S.settings.template?.length && !S.templates.length) {
    await save('templates', { id: uuid(), name: 'Standard-Training', exerciseIds: S.settings.template });
  }
  if (S.settings.template) await setSetting('template', null);
  // Übungen mit einer nicht mehr vorhandenen Muskelgruppe umstellen (auch nach Backup-Import).
  for (const e of S.exercises.filter((x) => !MUSCLE_GROUPS.includes(x.muscleGroup))) {
    await save('exercises', { ...e, muscleGroup: OLD_GROUPS[e.muscleGroup] || 'Core' });
  }
  // Einmalig (Wunsch vom 29.11.2026): vergangene November-Tage ohne Wert mit 4000 Schritten füllen.
  if (!S.settings.seededNov2026) {
    for (let d = 1; d <= 30; d++) {
      const date = `2026-11-${pad(d)}`;
      if (date < todayKey() && dailyValue(date, 'steps') == null) {
        await save('dailyValues', { date, metricKey: 'steps', value: 4000, source: 'placeholder' });
      }
    }
    await setSetting('seededNov2026', true);
    await setSetting('placeholdersMarked', true);
  }
  // Einmalig: bereits eingefügte 4000er-Platzhalter (Version 1.4–1.6) als Platzhalter kennzeichnen,
  // damit der Monats-Import sie durch echte Werte ersetzt.
  if (!S.settings.placeholdersMarked) {
    for (const v of S.dailyValues.filter((x) => x.metricKey === 'steps' && x.date.startsWith('2026-11')
      && x.value === 4000 && x.source === 'manual')) {
      await save('dailyValues', { ...v, source: 'placeholder' });
    }
    await setSetting('placeholdersMarked', true);
  }
}

function sameKey(store, a, b) {
  return store === 'dailyValues' ? a.date === b.date && a.metricKey === b.metricKey : a.id === b.id;
}

async function save(store, obj) {
  obj.updatedAt = Date.now();
  const list = S[store];
  const i = list.findIndex((x) => sameKey(store, x, obj));
  if (i >= 0) list[i] = obj; else list.push(obj);
  await db.put(store, obj);
}

async function remove(store, obj) {
  S[store] = S[store].filter((x) => !sameKey(store, x, obj));
  await db.del(store, store === 'dailyValues' ? [obj.date, obj.metricKey] : obj.id);
}

async function setSetting(key, value) {
  S.settings[key] = value;
  await db.put('settings', { key, value, updatedAt: Date.now() });
}

// ---------- Hilfsfunktionen ----------
const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  }));

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const pad = (n) => String(n).padStart(2, '0');
const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayKey = () => dateKey(new Date());
const parseDate = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (k, n) => { const d = parseDate(k); d.setDate(d.getDate() + n); return dateKey(d); };

function fmtDateLong(k) {
  return parseDate(k).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}
function fmtDateShort(k) {
  return parseDate(k).toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric', year: '2-digit' });
}
const fmtNum = (n) => (n == null || n === '' ? '' : Number(n).toLocaleString('de-DE', { maximumFractionDigits: 2 }));
const fmtSet = (s) => `${fmtNum(s.weight)}×${s.reps}`;

function parseNum(str) {
  if (str == null) return null;
  const t = String(str).trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

const byId = (store, id) => S[store].find((x) => x.id === id);
const stepGoal = () => S.settings.stepGoal ?? 4000;
// Übungen einer Trainings-Vorlage (ohne gelöschte/archivierte)
const tplExercises = (t) => (t?.exerciseIds || []).filter((id) => byId('exercises', id) && !byId('exercises', id).archived);
const sortedTemplates = () => [...S.templates].sort((a, b) => a.name.localeCompare(b.name, 'de'));
const exNames = (ids) => ids.map((id) => byId('exercises', id)?.name).filter(Boolean).join(', ');
const dailyValue = (date, key) => S.dailyValues.find((v) => v.date === date && v.metricKey === key)?.value ?? null;
const workoutsOn = (date) => S.workouts.filter((w) => w.date === date).sort((a, b) => a.startedAt - b.startedAt);
const setsOf = (workoutId, exerciseId) => S.sets
  .filter((s) => s.workoutId === workoutId && (!exerciseId || s.exerciseId === exerciseId))
  .sort((a, b) => a.order - b.order);

// Letzte frühere Session mit dieser Übung
function previousSets(workout, exerciseId) {
  const earlier = S.workouts
    .filter((w) => w.id !== workout.id && w.startedAt < workout.startedAt)
    .sort((a, b) => b.startedAt - a.startedAt);
  for (const w of earlier) {
    const sets = setsOf(w.id, exerciseId);
    if (sets.length) return { date: w.date, sets };
  }
  return { date: null, sets: [] };
}

// Vorschlag für den nächsten Satz: gleicher Satz wie letztes Mal, sonst der letzte Satz.
function prefill(current, previous) {
  const n = current.length;
  const src = previous[n] || current[n - 1] || previous[previous.length - 1];
  return src ? { weight: src.weight, reps: src.reps } : { weight: '', reps: '' };
}

let toastTimer;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

const go = (hash) => { location.hash = hash; };

// ---------- Bausteine für ein einheitliches Aussehen ----------
const ICONS = {
  refresh: '<path d="M19.5 10A7.5 7.5 0 0 0 6 6.5L4.5 8"/><path d="M4.5 4v4h4"/><path d="M4.5 14A7.5 7.5 0 0 0 18 17.5l1.5-1.5"/><path d="M19.5 20v-4h-4"/>',
  paste: '<rect x="5.5" y="4.5" width="13" height="16" rx="2"/><path d="M9 4.5h6v3H9z"/><path d="M9 12h6M9 15.5h4"/>',
  bolt: '<path d="M13 3 5.5 13.5H11L10 21l7.5-10.5H12z"/>',
  download: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/>',
  upload: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 19.5h14"/>',
  table: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M4 10h16M10 10v9"/>',
  play: '<path d="M8 5.5v13l10-6.5z"/>',
  food: '<path d="M7 3v18M4.5 3v5a2.5 2.5 0 0 0 5 0V3"/><path d="M17.5 21V3c-2 1-3.5 3.5-3.5 7v3h3.5"/>',
  bookmark: '<path d="M6.5 4h11v16.5L12 16.5l-5.5 4z"/>',
  list: '<path d="M9 6.5h11M9 12h11M9 17.5h11"/><path d="M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01"/>',
  pencil: '<path d="M4.5 19.5h4l10-10-4-4-10 10z"/><path d="M13 7l4 4"/>',
  alert: '<path d="M12 4 2.5 20h19z"/><path d="M12 10v4.5M12 17.5v.01"/>',
};
const icon = (name) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
const icoBox = (name, accent = false) => `<span class="ico${accent ? ' accent' : ''}">${icon(name)}</span>`;
const CHEV = '<span class="chev">›</span>';
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// Kopf eines Abschnitts: Titel, kleine Unterzeile, rechts optional ein Button
const secHead = (title, sub = '', action = '') => `<div class="sec-head">
  <div><h2>${title}</h2>${sub ? `<span class="sub">${sub}</span>` : ''}</div>${action}</div>`;
const fmtDateTime = (ms) => new Date(ms).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });

// ---------- Ansichten ----------
function workoutItem(w) {
  const sets = setsOf(w.id);
  const t = byId('templates', w.templateId);
  return `<a class="item" href="#/workout/${w.id}">
    <div class="grow"><strong>${esc(t ? t.name : 'Freies Training')}</strong>
    <span class="sub clamp">${esc(exNames(w.exerciseIds || []) || 'Keine Übungen')}</span></div>
    <span class="chip">${plural(sets.length, 'Satz', 'Sätze')}</span>${CHEV}</a>`;
}

function backupBanner() {
  if (!S.sets.length) return '';
  const last = S.settings.lastBackup;
  const days = last ? Math.floor((Date.now() - last) / 86400000) : null;
  if (days !== null && days < 7) return '';
  return `<a class="banner" href="#/more">${icon('alert')}<span class="grow">${days === null ? 'Noch kein Backup erstellt.' : `Letztes Backup vor ${days} Tagen.`} Jetzt sichern</span>${CHEV}</a>`;
}

function viewWorkout(id) {
  const w = byId('workouts', id);
  if (!w) return notFound();
  const active = !w.endedAt;
  const tpl = byId('templates', w.templateId);
  const ids = w.exerciseIds || [];
  const cards = ids.map((eid) => exerciseCard(w, eid)).join('');
  let duration = '';
  if (w.endedAt && w.endedAt > w.startedAt && !w.backfilled) {
    duration = ` · ${Math.round((w.endedAt - w.startedAt) / 60000)} Min.`;
  }
  return `
    <a class="back" href="#/home" data-action="back">‹ Zurück</a>
    <h1>${esc(tpl ? tpl.name : 'Training')}</h1>
    <p class="meta">${active ? 'Läuft · ' : ''}${esc(fmtDateLong(w.date))}${duration}</p>
    ${cards || '<p class="empty">Noch keine Übung. Füge die erste hinzu.</p>'}
    <button class="btn secondary" data-action="open-picker" data-kind="workout" data-id="${w.id}">+ Übung hinzufügen</button>
    ${tpl && ids.length && ids.join() !== tplExercises(tpl).join()
      ? `<button class="btn text" data-action="update-template" data-w="${w.id}">Übungen in „${esc(tpl.name)}“ übernehmen</button>` : ''}
    ${!tpl && ids.length
      ? `<button class="btn text" data-action="save-as-template" data-w="${w.id}">Als neues Training speichern</button>` : ''}
    <div class="footer-actions">
    ${active
      ? `<button class="btn primary" data-action="finish-workout" data-w="${w.id}">Training beenden</button>
         <button class="btn text danger" data-action="delete-workout" data-w="${w.id}">Training verwerfen</button>`
      : `<button class="btn primary" data-action="back">Fertig</button>
         <button class="btn text danger" data-action="delete-workout" data-w="${w.id}">Training löschen</button>`}
    </div>
    ${ui.picker?.kind === 'workout' && ui.picker.id === w.id ? pickerSheet('workout', w.id, ids) : ''}`;
}

function exerciseCard(w, eid) {
  const e = byId('exercises', eid);
  const cur = setsOf(w.id, eid);
  const prev = previousSets(w, eid);
  const pre = prefill(cur, prev.sets);
  const name = esc(e?.name || 'Gelöschte Übung');
  // Abgeschlossene Übung: kompakte Zusammenfassung, antippen öffnet sie wieder.
  if ((w.doneIds || []).includes(eid) && cur.length) {
    return `<section class="card ex done">
      <div class="ex-head">
        <div><h2>${name}</h2><p class="hint">${plural(cur.length, 'Satz', 'Sätze')}: ${cur.map(fmtSet).join(' · ')}</p></div>
        <button class="done-btn on" data-action="toggle-done" data-w="${w.id}" data-e="${eid}" aria-label="Übung wieder öffnen">✓</button>
      </div>
    </section>`;
  }
  return `<section class="card ex">
    <div class="ex-head">
      <a href="#/exercise/${eid}"><h2>${name}</h2></a>
      ${cur.length
        ? `<button class="done-btn" data-action="toggle-done" data-w="${w.id}" data-e="${eid}">✓ Fertig</button>`
        : `<button class="icon" data-action="remove-exercise" data-w="${w.id}" data-e="${eid}" aria-label="Übung entfernen">✕</button>`}
    </div>
    ${prev.sets.length ? `<p class="hint">Letztes Mal (${fmtDateShort(prev.date)}): ${prev.sets.map(fmtSet).join(' · ')}</p>` : ''}
    ${cur.length ? `<ol class="sets">${cur.map((s, i) => `<li>
      <span class="n">${i + 1}</span><span class="v">${fmtNum(s.weight)} kg × ${s.reps}</span>
      <button class="icon" data-action="delete-set" data-id="${s.id}" aria-label="Satz löschen">✕</button></li>`).join('')}</ol>` : ''}
    <div class="add-set">
      <label><span>kg</span><input id="w-${eid}" type="text" inputmode="decimal" autocomplete="off" value="${fmtNum(pre.weight)}"></label>
      <label><span>Wdh.</span><input id="r-${eid}" type="text" inputmode="numeric" autocomplete="off" value="${pre.reps ?? ''}"></label>
      <button class="btn primary" data-action="add-set" data-w="${w.id}" data-e="${eid}">+ Satz ${cur.length + 1}</button>
    </div>
  </section>`;
}

// Formular „Neue Übung anlegen“, eingeklappt, damit Listen übersichtlich bleiben.
function newExerciseForm(kind, targetId, label) {
  return `<details class="new-ex">
    <summary>+ Neue Übung anlegen</summary>
    <input id="new-ex-name" type="text" placeholder="Name, z. B. Dips" autocomplete="off">
    <select id="new-ex-group">${MUSCLE_GROUPS.map((g) => `<option>${g}</option>`).join('')}</select>
    <button class="btn secondary" data-action="create-and-add" data-kind="${kind}" data-id="${targetId}">${label}</button>
  </details>`;
}

function pickerSheet(kind, targetId, usedIds) {
  const used = new Set(usedIds);
  const list = S.exercises.filter((e) => !e.archived && !used.has(e.id)).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const groups = MUSCLE_GROUPS.map((g) => [g, list.filter((e) => e.muscleGroup === g)]).filter(([, l]) => l.length);
  return `<div class="overlay" data-action="close-picker"></div>
  <div class="sheet">
    <div class="sheet-head"><h2>Übung wählen</h2><button class="icon" data-action="close-picker" aria-label="Schließen">✕</button></div>
    <input id="picker-search" type="search" placeholder="Suchen…" autocomplete="off">
    <div class="sheet-body">
      ${groups.map(([g, l]) => `<div class="pick-group"><h3 class="group">${g}</h3>
        ${l.map((e) => `<button class="pick-item" data-action="choose-exercise" data-kind="${kind}" data-id="${targetId}" data-e="${e.id}" data-name="${esc(e.name.toLowerCase())}">${esc(e.name)}</button>`).join('')}
      </div>`).join('') || '<p class="empty">Keine weiteren Übungen im Katalog.</p>'}
      ${newExerciseForm(kind, targetId, 'Anlegen und hinzufügen')}
    </div>
  </div>`;
}

function viewExercises() {
  const active = S.exercises.filter((e) => !e.archived);
  const archived = S.exercises.filter((e) => e.archived).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const groups = MUSCLE_GROUPS.map((g) => [g, active.filter((e) => e.muscleGroup === g).sort((a, b) => a.name.localeCompare(b.name, 'de'))])
    .filter(([, l]) => l.length);
  const item = (e) => `<a class="item" href="#/exercise/${e.id}"><span>${esc(e.name)}</span>${CHEV}</a>`;
  const tpls = sortedTemplates();
  return `
    <h1>Training & Übungen</h1>
    <section class="panel soft">
      ${secHead('Meine Trainings', plural(tpls.length, 'Training', 'Trainings'), '<button class="pill" data-action="new-template">+ Training</button>')}
      ${tpls.length ? `<div class="tpl-cards">${tpls.map((t) => {
        const ex = tplExercises(t);
        return `<a class="tpl-card" href="#/template/${t.id}">
          <div class="grow"><strong>${esc(t.name)}</strong>
            <span class="sub clamp">${esc(exNames(ex) || 'Noch keine Übungen')}</span></div>
          <span class="chip">${ex.length}</span>${CHEV}</a>`;
      }).join('')}</div>`
      : '<p class="small">Lege Trainings wie „Ganzkörper“ oder „Oberkörper“ an. Beim Start wählst du eins aus und alle Übungen sind schon drin.</p>'}
    </section>
    <section class="panel outline">
      ${secHead('Übungskatalog', plural(active.length, 'Übung', 'Übungen'), '<a class="pill" href="#/exercise/new">+ Übung</a>')}
      ${!S.exercises.length ? `<p class="empty">Dein Katalog ist leer.</p>
        <button class="btn secondary" data-action="seed-exercises">${SAMPLE_EXERCISES.length} Beispielübungen anlegen</button>` : ''}
      ${groups.map(([g, l]) => `<h3 class="group">${g}</h3><div class="list">${l.map(item).join('')}</div>`).join('')}
      ${archived.length ? `<h3 class="group">Archiviert</h3><div class="list archived">${archived.map(item).join('')}</div>` : ''}
    </section>`;
}

function viewExercise(id) {
  const isNew = id === 'new';
  const e = isNew ? { name: '', muscleGroup: MUSCLE_GROUPS[0], note: '' } : byId('exercises', id);
  if (!e) return notFound();
  let history = '';
  if (!isNew) {
    const ws = S.workouts.filter((w) => setsOf(w.id, id).length).sort((a, b) => b.startedAt - a.startedAt);
    const all = S.sets.filter((s) => s.exerciseId === id);
    const best = all.reduce((b, s) => (!b || s.weight > b.weight || (s.weight === b.weight && s.reps > b.reps) ? s : b), null);
    history = `
      <section class="sec">
        ${secHead('Verlauf')}
        ${best ? `<div class="stats two">
          <div class="stat"><strong>${fmtNum(best.weight)} kg × ${best.reps}</strong><span>Bestes Gewicht</span></div>
          <div class="stat"><strong>${ws.length}</strong><span>${ws.length === 1 ? 'Training' : 'Trainings'}</span></div>
        </div>` : ''}
        ${ws.length ? `<table class="history"><thead><tr><th>Datum</th><th>Sätze (kg × Wdh.)</th></tr></thead><tbody>
          ${ws.map((w) => `<tr><td><a href="#/workout/${w.id}">${fmtDateShort(w.date)}</a></td>
            <td>${setsOf(w.id, id).map(fmtSet).join(' · ')}</td></tr>`).join('')}
        </tbody></table>` : '<p class="empty">Noch keine Sätze geloggt.</p>'}
      </section>`;
  }
  const hasSets = !isNew && S.sets.some((s) => s.exerciseId === id);
  return `
    <a class="back" href="#/exercises">‹ Training & Übungen</a>
    <h1>${isNew ? 'Neue Übung' : esc(e.name)}</h1>
    <div class="card form">
      <label>Name<input id="ex-name" type="text" value="${esc(e.name)}" autocomplete="off"></label>
      <label>Muskelgruppe<select id="ex-group">${MUSCLE_GROUPS.map((g) => `<option ${g === e.muscleGroup ? 'selected' : ''}>${g}</option>`).join('')}</select></label>
      <label>Notiz<textarea id="ex-note" rows="2" placeholder="z. B. Sitzhöhe 4">${esc(e.note)}</textarea></label>
      <button class="btn primary" data-action="save-exercise" data-id="${id}">Speichern</button>
    </div>
    <p class="note">Pause nach jedem Satz: 3:00 bei Beinen, 2:30 bei Rücken und Brust, sonst 2:00.${isNew ? '' : ` Für diese Übung: <strong>${fmtDuration(REST_BY_GROUP[e.muscleGroup] ?? REST_DEFAULT)}</strong>.`}</p>
    ${history}
    ${isNew ? '' : `<div class="footer-actions">
      <button class="btn text" data-action="toggle-archive" data-id="${id}">${e.archived ? 'Aus dem Archiv holen' : 'Übung archivieren'}</button>
      ${hasSets ? '' : `<button class="btn text danger" data-action="delete-exercise" data-id="${id}">Übung löschen</button>`}
    </div>`}`;
}

function viewTemplate(id) {
  const t = byId('templates', id);
  if (!t) return notFound();
  const ids = tplExercises(t);
  return `
    <a class="back" href="#/exercises">‹ Training & Übungen</a>
    <div class="title-row">
      <h1>${esc(t.name)}</h1>
      <button class="pill ghost" data-action="rename-template" data-t="${t.id}">Umbenennen</button>
    </div>
    <section class="panel soft">
      ${secHead('Ablauf', plural(ids.length, 'Übung', 'Übungen'))}
      ${ids.length ? `<div class="list">${ids.map((eid, i) => `<div class="item tpl">
        <a href="#/exercise/${eid}" class="grow">${i + 1}. ${esc(byId('exercises', eid).name)}</a>
        <button class="icon" data-action="tpl-move" data-t="${t.id}" data-id="${eid}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="Nach oben">↑</button>
        <button class="icon" data-action="tpl-move" data-t="${t.id}" data-id="${eid}" data-dir="1" ${i === ids.length - 1 ? 'disabled' : ''} aria-label="Nach unten">↓</button>
        <button class="icon" data-action="tpl-remove" data-t="${t.id}" data-id="${eid}" aria-label="Entfernen">✕</button></div>`).join('')}</div>`
        : '<p class="small">Noch keine Übungen. Kreuze unten an, was dazugehört.</p>'}
      ${ids.length && !S.workouts.some((w) => !w.endedAt)
        ? `<button class="btn primary" data-action="start-workout" data-t="${t.id}">${icon('play')}Dieses Training starten</button>` : ''}
    </section>
    <section class="panel outline">
      ${secHead('Übungen auswählen', 'Antippen zum An- und Abwählen')}
      ${checklist(t, ids)}
      ${newExerciseForm('template', t.id, 'Anlegen und ankreuzen')}
    </section>
    <button class="btn text danger" data-action="delete-template" data-t="${t.id}">Training löschen</button>`;
}

// Alle Übungen aus dem Katalog, nach Muskelgruppe; Tippen kreuzt an bzw. ab.
function checklist(t, ids) {
  const active = S.exercises.filter((e) => !e.archived);
  if (!active.length) {
    return `<p class="empty">Dein Übungskatalog ist noch leer.</p>
      <button class="btn secondary" data-action="seed-exercises">${SAMPLE_EXERCISES.length} Beispielübungen anlegen</button>`;
  }
  const chosen = new Set(ids);
  return MUSCLE_GROUPS.map((g) => [g, active.filter((e) => e.muscleGroup === g).sort((a, b) => a.name.localeCompare(b.name, 'de'))])
    .filter(([, l]) => l.length)
    .map(([g, l]) => `<h3 class="group">${g}</h3><div class="list">${l.map((e) => `<button class="item check ${chosen.has(e.id) ? 'on' : ''}"
        data-action="tpl-check" data-t="${t.id}" data-id="${e.id}" aria-pressed="${chosen.has(e.id)}">
        <span class="box">${chosen.has(e.id) ? '✓' : ''}</span><span class="grow">${esc(e.name)}</span></button>`).join('')}</div>`)
    .join('');
}

// date: leer = heute starten, sonst Training für diesen Tag nachtragen
function startSheet(date = '') {
  const d = date ? ` data-date="${date}"` : '';
  return `<div class="overlay" data-action="close-start"></div>
  <div class="sheet">
    <div class="sheet-head"><h2>${date ? `Training am ${fmtDateShort(date)} nachtragen` : 'Welches Training?'}</h2><button class="icon" data-action="close-start" aria-label="Schließen">✕</button></div>
    <div class="sheet-body">
      ${sortedTemplates().map((t) => `<button class="pick-item" data-action="start-workout" data-t="${t.id}"${d}>
        <strong>${esc(t.name)}</strong><span class="sub">${esc(exNames(tplExercises(t)) || 'Noch keine Übungen')}</span></button>`).join('')}
      <button class="pick-item" data-action="start-workout"${d}><strong>Freies Training</strong><span class="sub">ohne Vorlage, Übungen selbst wählen</span></button>
    </div>
  </div>`;
}

function dayStatus(date) {
  const today = todayKey();
  if (date > today) return 'future';
  const steps = dailyValue(date, 'steps');
  if (steps != null && steps >= stepGoal()) return 'ok';
  if (date === today) return 'today';
  return steps == null ? 'none' : 'bad';
}

function viewHome() {
  const today = todayKey();
  const active = S.workouts.find((w) => !w.endedAt);
  const month = ui.month || today.slice(0, 7);
  const [y, m] = month.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const offset = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(y, m, 0).getDate();
  let cells = '<span class="day blank"></span>'.repeat(offset);
  for (let d = 1; d <= daysInMonth; d++) {
    const k = `${month}-${pad(d)}`;
    const status = dayStatus(k);
    const trained = workoutsOn(k).some((w) => setsOf(w.id).length);
    cells += `<a class="day ${status}${k === today ? ' is-today' : ''}${trained ? ' trained' : ''}" href="#/day/${k}">
      <span class="num">${d}</span></a>`;
  }
  const prev = dateKey(new Date(y, m - 2, 1)).slice(0, 7);
  const next = dateKey(new Date(y, m, 1)).slice(0, 7);
  const startBtn = active
    ? `<a class="btn primary" href="#/workout/${active.id}">Laufendes Training öffnen</a>`
    : S.templates.length
      ? '<button class="btn primary" data-action="open-start">Training starten</button>'
      : `<button class="btn primary" data-action="start-workout">Training starten</button>
         <p class="note center">Tipp: Unter „Training & Übungen“ kannst du feste Trainings wie „Ganzkörper“ anlegen.</p>`;
  const waiting = awaitingPaste();
  const lastImport = S.settings.lastStepsImport
    ? `Zuletzt übernommen: ${fmtDateTime(S.settings.lastStepsImport)}`
    : 'Einrichtung: Mehr → Kurzbefehle einrichten';
  return `
    <h1>Home</h1>
    ${backupBanner()}
    <div class="month-nav">
      <button class="icon" data-action="month" data-m="${prev}" aria-label="Vorheriger Monat">‹</button>
      <strong>${MONTHS[m - 1]} ${y}</strong>
      <button class="icon" data-action="month" data-m="${next}" aria-label="Nächster Monat">›</button>
    </div>
    <div class="cal">${WEEKDAYS.map((w) => `<span class="wd">${w}</span>`).join('')}${cells}</div>
    <div class="legend">
      <span><i class="ring ok"></i>Ziel erreicht</span><span><i class="ring bad"></i>verfehlt</span>
      <span><i class="tday">1</i>Training</span>
    </div>
    ${startBtn}
    <section class="sec">
      ${secHead('Schritte', '', `<button class="pill ghost" data-action="toggle-step-details"
        aria-expanded="${ui.stepDetails ? 'true' : 'false'}">Details ${ui.stepDetails ? '▴' : '▾'}</button>`)}
      <div class="list">
        ${waiting
          ? `<button class="item" data-action="import-steps">${icoBox('paste', true)}<span class="grow highlight">Jetzt einsetzen</span>${CHEV}</button>`
          : `<button class="item" data-action="run-shortcut">${icoBox('refresh', true)}<span class="grow">Vom iPhone holen</span>${CHEV}</button>`}
        ${ui.stepDetails ? `
        ${waiting
          ? `<button class="item" data-action="run-shortcut">${icoBox('refresh')}<span class="grow">Kurzbefehl nochmal starten</span>${CHEV}</button>`
          : `<button class="item" data-action="import-steps">${icoBox('paste')}<span class="grow">Kurzbefehl schon ausgeführt? Einsetzen</span>${CHEV}</button>`}
        <a class="item" href="#/day/${today}">${icoBox('pencil')}<span class="grow">Heute von Hand eintragen</span>${CHEV}</a>` : ''}
      </div>
      ${ui.stepDetails ? `<p class="note">${lastImport}</p>` : ''}
      ${ui.pasteBox ? `<div class="card form">
        <label>Text vom Kurzbefehl hier einfügen (lange tippen → Einsetzen)<textarea id="paste-steps" rows="4"></textarea></label>
        <button class="btn primary" data-action="import-steps-text">Übernehmen</button></div>` : ''}
    </section>
    ${ui.startSheet === true ? startSheet() : ''}`;
}

function viewDay(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return notFound();
  const steps = dailyValue(date, 'steps');
  const weight = dailyValue(date, 'weight');
  const goal = stepGoal();
  const status = dayStatus(date);
  const ws = workoutsOn(date);
  const statusText = {
    ok: `Schrittziel erreicht (${fmtNum(goal)})`,
    bad: `Ziel verfehlt – ${fmtNum(goal - steps)} fehlten`,
    today: steps == null ? 'Heute noch keine Schritte' : `Noch ${fmtNum(goal - steps)} bis zum Ziel`,
    none: 'Keine Schritte eingetragen',
    future: '',
  }[status];
  const canAdd = date <= todayKey();
  const nMeals = mealsOn(date).length;
  const nTotals = dayTotals(date);
  return `
    <a class="back" href="#/home">‹ Home</a>
    <div class="day-nav">
      <a class="icon" href="#/day/${addDays(date, -1)}" aria-label="Vortag">‹</a>
      <h1>${esc(parseDate(date).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'long' }))}</h1>
      <a class="icon" href="#/day/${addDays(date, 1)}" aria-label="Nächster Tag">›</a>
    </div>
    ${statusText ? `<p class="day-status"><span class="tag ${status}">${statusText}</span></p>` : ''}
    <section class="sec">
      ${secHead('Tageswerte')}
      <div class="list">
        <div class="field"><label for="d-steps">Schritte</label>
          <input id="d-steps" type="text" inputmode="numeric" value="${steps ?? ''}" placeholder="–" autocomplete="off"><span class="unit"></span></div>
        <div class="field"><label for="d-weight">Körpergewicht</label>
          <input id="d-weight" type="text" inputmode="decimal" value="${fmtNum(weight)}" placeholder="–" autocomplete="off"><span class="unit">kg</span></div>
      </div>
      <button class="btn primary" data-action="save-day" data-date="${date}">Speichern</button>
    </section>
    <section class="sec">
      ${secHead('Ernährung')}
      <div class="list"><a class="item" href="#/nutrition/${date}">${icoBox('food', true)}
        <div class="grow">${nMeals ? fmtKcal(nTotals.kcal) : 'Noch nichts eingetragen'}
          <span class="sub">${nMeals ? `${plural(nMeals, 'Mahlzeit', 'Mahlzeiten')} · ${fmtG(nTotals.protein)} Eiweiß` : 'Mahlzeiten eintragen'}</span></div>${CHEV}</a></div>
    </section>
    <section class="sec">
      ${secHead('Training', ws.length ? plural(ws.length, 'Training', 'Trainings') : '',
        canAdd ? `<button class="pill" data-action="${S.templates.length ? 'open-start' : 'start-workout'}" data-date="${date}">+ Nachtragen</button>` : '')}
      ${ws.length ? `<div class="list">${ws.map(workoutItem).join('')}</div>` : '<p class="empty">Kein Training an diesem Tag.</p>'}
    </section>
    ${ui.startSheet === date ? startSheet(date) : ''}`;
}

function viewMore() {
  const last = S.settings.lastBackup;
  const lw = latestWeight();
  const ng = nutritionGoals();
  const fresh = last && Date.now() - last < 7 * 86400000;
  return `
    <h1>Mehr</h1>
    <section class="sec">
      ${secHead('Schrittziel', 'Ab diesem Wert ist ein Tag im Kalender grün')}
      <div class="list">
        <div class="field">
          <label for="goal">Schritte</label>
          <input id="goal" type="text" inputmode="numeric" value="${stepGoal()}" autocomplete="off">
          <button class="pill" data-action="save-goal">Sichern</button>
        </div>
      </div>
    </section>
    <section class="sec">
      ${secHead('Ernährungsziel', 'Eiweiß 1,8 g/kg · Fett 25 % · Rest KH',
        '<button class="pill" data-action="save-nutrition">Sichern</button>')}
      <div class="list">
        <div class="field"><label for="kcal-goal">Kalorien pro Tag</label>
          <input id="kcal-goal" type="text" inputmode="numeric" value="${S.settings.kcalGoal ?? ''}" placeholder="z. B. 2500" autocomplete="off"><span class="unit">kcal</span></div>
        <div class="field"><label for="body-weight">Körpergewicht</label>
          <input id="body-weight" type="text" inputmode="decimal" value="${lw ? fmtNum(lw.value) : ''}" placeholder="z. B. 82" autocomplete="off"><span class="unit">kg</span></div>
      </div>
      ${ng.carbs != null ? `<div class="stats goal-stats">
        ${MACROS.map((k) => `<div class="stat m-${k.key}"><strong>${fmtG(ng[k.key])}</strong><span><i class="dot"></i>${k.key === 'carbs' ? 'KH' : k.label}</span></div>`).join('')}
      </div>` : '<p class="note">Trag beides ein, dann berechnet die App deine Tagesziele für Eiweiß, Kohlenhydrate und Fett.</p>'}
      ${lw && lw.date !== todayKey() ? `<p class="note">Körpergewicht zuletzt eingetragen am ${fmtDateShort(lw.date)}. Ein neuer Wert wird für heute gespeichert.</p>` : ''}
    </section>
    <section class="sec">
      ${secHead('Schritte vom iPhone', 'Übernahme aus Apple Health per Kurzbefehl')}
      <div class="list">
        <a class="item" href="#/shortcut">${icoBox('bolt', true)}
          <div class="grow">Kurzbefehle einrichten<span class="sub">Schritte übernehmen & Erinnerung</span></div>${CHEV}</a>
      </div>
    </section>
    <section class="sec">
      ${secHead('Datensicherung', 'Beim Teilen „In Dateien sichern“ wählen, z. B. iCloud Drive')}
      <div class="status-line${fresh ? ' ok' : ''}"><i class="dot"></i>${last ? `Letztes Backup: ${fmtDateTime(last)}` : 'Noch kein Backup erstellt'}</div>
      <div class="list">
        <button class="item" data-action="export-json">${icoBox('download', true)}<span class="grow">Backup erstellen</span>${CHEV}</button>
        <label class="item file-btn">${icoBox('upload')}<span class="grow">Backup wiederherstellen</span>${CHEV}
          <input id="import-file" type="file" accept=".json,application/json"></label>
        <button class="item" data-action="export-csv">${icoBox('table')}<span class="grow">Trainings als Tabelle (CSV)</span>${CHEV}</button>
      </div>
    </section>
    <section class="sec">
      ${secHead('Über die App')}
      <div class="stats">
        <div class="stat"><strong>${S.exercises.length}</strong><span>Übungen</span></div>
        <div class="stat"><strong>${S.workouts.length}</strong><span>Trainings</span></div>
        <div class="stat"><strong>${S.sets.length}</strong><span>Sätze</span></div>
      </div>
      <div class="list">
        <div class="item"><span>Version</span><span class="muted">${APP_VERSION}</span></div>
        <div class="item"><span>Daten dauerhaft gespeichert</span><span class="muted" id="persist">…</span></div>
      </div>
      <p class="note">Öffne die App immer über das Icon auf dem Home-Bildschirm. Safari selbst hat einen getrennten Speicher.</p>
      <p class="note">Nährwerte der Grundnahrungsmittel: Max Rubner-Institut (2025), Bundeslebensmittelschlüssel (BLS) 4.0,
        <a class="highlight" href="https://doi.org/10.25826/Data20251217-134202-0" target="_blank" rel="noopener">doi.org/10.25826/Data20251217-134202-0</a>,
        Lizenz <a class="highlight" href="https://creativecommons.org/licenses/by/4.0/deed.de" target="_blank" rel="noopener">CC BY 4.0</a>. Auswahl, Namen und Rundung angepasst.</p>
    </section>`;
}

// Aufklappbarer Abschnitt der Anleitung
function guide(title, sub, body, open = false) {
  return `<details class="panel guide"${open ? ' open' : ''}>
    <summary><div class="grow"><h2>${title}</h2><span class="sub">${sub}</span></div>${CHEV}</summary>
    <div class="guide-body">${body}</div>
  </details>`;
}

function viewShortcut() {
  const goal = stepGoal();
  const month = `
    <p>Füllt alle Tage des aktuellen Monats, für die noch <strong>kein</strong> Wert eingetragen ist (die 4000er-Platzhalter im November werden dabei ersetzt). Vorhandene Werte und Tage in der Zukunft bleiben unverändert.</p>
    <p><strong>So nutzt du es:</strong> Home → <strong>„Schritte vom iPhone holen“</strong>. Der Kurzbefehl läuft, dann oben links auf <strong>„◀ Fitness“</strong> tippen → <strong>„Jetzt einsetzen“</strong> → bei iOS <strong>„Einsetzen“</strong>. Wichtig: Der Kurzbefehl muss genau <strong>„${esc(SHORTCUT_NAME)}“</strong> heißen.</p>
    <ol class="steps">
      <li>Neuer Kurzbefehl (<strong>+</strong>), Name <strong>„${esc(SHORTCUT_NAME)}“</strong>.</li>
      <li><strong>Health-Messungen suchen</strong> hinzufügen. Typ <strong>Schritte</strong>. Beim Filter auf <strong>„ist heute“</strong> tippen und auf <strong>„ist in den letzten“</strong> ändern, Zahl <strong>31</strong>, Einheit <strong>Tage</strong>. Darunter <strong>Gruppieren nach</strong> → <strong>Tag</strong>.</li>
      <li><strong>Wiederholen mit jedem Objekt</strong> hinzufügen.</li>
      <li><strong>Text</strong> suchen und so hinziehen, dass es <strong>zwischen</strong> „Wiederholen mit jedem“ und „Ende Wiederholen“ steht.</li>
      <li>Ins Textfeld tippen. Über der Tastatur erscheint <strong>Wiederholungsobjekt</strong> – antippen. Dann das blaue <strong>Wiederholungsobjekt</strong> im Text antippen und in der Liste <strong>Startdatum</strong> wählen.</li>
      <li>Hinter das blaue Feld tippen und ein <strong>;</strong> (Semikolon) schreiben. Wieder <strong>Wiederholungsobjekt</strong> über der Tastatur antippen, dann das neue blaue Feld antippen → <strong>Wert</strong>. Im Text steht jetzt: <code>Startdatum;Wert</code></li>
      <li>Ganz unten (nach „Ende Wiederholen“): <strong>Text kombinieren</strong> hinzufügen, Trennzeichen <strong>Neue Zeile</strong>.</li>
      <li><strong>In Zwischenablage kopieren</strong> hinzufügen. Fertig.</li>
    </ol>
    <p class="note">Tipp: Zum Prüfen im Kurzbefehl unten ▶︎ tippen – unter „Text kombinieren“ sollten Zeilen wie „01.12.2026, 00:00;5.234“ stehen.</p>`;
  const today = `
    <p>Ein kleiner Kurzbefehl mit nur 3 Aktionen kopiert deine heutigen Schritte. Die App übernimmt sie mit einem Tipp.</p>
    <ol class="steps">
      <li>Öffne die App <strong>Kurzbefehle</strong>. Unten Tab <strong>Kurzbefehle</strong>, oben rechts <strong>+</strong>.</li>
      <li>Tippe unten ins Suchfeld <strong>„Aktion suchen“</strong>, tippe <strong>Health</strong> und wähle <strong>Health-Messungen suchen</strong>. Tippe im blauen Text auf den Typ und wähle <strong>Schritte</strong>. Steht dort noch kein „Startdatum ist heute“, tippe auf <strong>Filter hinzufügen</strong> und stelle <strong>Startdatum – ist heute</strong> ein.</li>
      <li>Suche wieder unten: <strong>Statistik</strong> → wähle <strong>Statistik berechnen</strong> und stelle <strong>Summe</strong> ein.</li>
      <li>Suche: <strong>Zwischenablage</strong> → wähle <strong>In Zwischenablage kopieren</strong>.</li>
      <li>Oben auf den Namen tippen → <strong>Umbenennen</strong> → „Schritte heute“. Dann <strong>Fertig</strong>.</li>
    </ol>
    <p><strong>So nutzt du es:</strong> Kurzbefehl „Schritte heute“ antippen → Fitness-App öffnen → <strong>Home → Details → „Kurzbefehl schon ausgeführt? Einsetzen“</strong> → bei iOS <strong>„Einsetzen“</strong>.</p>
    <p class="note">Tipp: Lege den Kurzbefehl als Widget oder Icon neben die Fitness-App (im Kurzbefehl unten auf ⓘ → Zum Home-Bildschirm). Am besten abends ausführen, dann stimmt die Tageszahl.</p>`;
  const reminder = `
    <p>Die Kurzbefehle-App prüft jeden Abend deine Schritte aus Apple Health und meldet sich nur, wenn du unter ${fmtNum(goal)} liegst. Das richtest du einmal ein, es braucht kein Internet.</p>
    <ol class="steps">
      <li>Öffne die App <strong>Kurzbefehle</strong> und tippe unten auf <strong>Automation</strong>, dann oben rechts auf <strong>+</strong>.</li>
      <li>Wähle <strong>Tageszeit</strong>, stelle <strong>20:00</strong> und <strong>Täglich</strong> ein und wähle <strong>Sofort ausführen</strong>. Tippe auf <strong>Weiter</strong>.</li>
      <li>Tippe auf <strong>Neue leere Automation</strong>.</li>
      <li>Füge die Aktion <strong>Health-Messungen suchen</strong> hinzu. Tippe auf den Typ und wähle <strong>Schritte</strong>. Füge den Filter <strong>Startdatum ist heute</strong> hinzu.</li>
      <li>Füge die Aktion <strong>Statistik berechnen</strong> hinzu und wähle <strong>Summe</strong>.</li>
      <li>Füge <strong>Wenn</strong> hinzu: <em>Statistik</em> <strong>ist kleiner als</strong> <strong>${goal}</strong>.</li>
      <li>Ziehe die Aktion <strong>Mitteilung anzeigen</strong> zwischen „Wenn“ und „Sonst“. Text zum Beispiel: <em>„Schrittziel verfehlt – noch eine Runde gehen?“</em></li>
      <li>Lösche den Teil <strong>Sonst</strong>, falls er leer bleibt, und tippe auf <strong>Fertig</strong>.</li>
      <li>Teste es: Tippe die Automation an und dann auf ▶︎. Beim ersten Mal fragt iOS nach dem Zugriff auf Health. Erlaube ihn.</li>
    </ol>
    <p class="note">Je nach iOS-Version heißen die Aktionen leicht anders. Suche dann einfach nach „Health“, „Statistik“ und „Mitteilung“.</p>`;
  return `
    <a class="back" href="#/more">‹ Mehr</a>
    <h1>Kurzbefehle</h1>
    <p class="note">Die App kann Apple Health nicht direkt lesen. Ein Kurzbefehl kopiert die Schritte, die App setzt sie mit einem Tipp ein.</p>
    <div class="card info">
      <p><strong>Health-Zugriff erlauben</strong> (einmalig, sonst kommt immer 0):
      Health-App → oben rechts dein <strong>Profilbild</strong> → <strong>Apps</strong> → <strong>Kurzbefehle</strong> → <strong>Schritte</strong> einschalten.</p>
    </div>
    ${guide(`Schritte des Monats`, `Empfohlen · Kurzbefehl „${esc(SHORTCUT_NAME)}“`, month)}
    ${guide('Nur heutige Schritte', 'Einfachste Variante mit 3 Aktionen', today)}
    ${guide('Erinnerung um 20 Uhr', `Meldet sich, wenn du unter ${fmtNum(goal)} Schritten liegst`, reminder)}`;
}

// ---------- Ernährung ----------
// Jeder Eintrag speichert Eiweiß, Kohlenhydrate und Fett in Gramm.
// Kalorien werden daraus berechnet: Eiweiß und Kohlenhydrate 4 kcal, Fett 9 kcal je Gramm.
const MACROS = [
  { key: 'protein', label: 'Eiweiß', short: 'E' },
  { key: 'carbs', label: 'Kohlenhydrate', short: 'KH' },
  { key: 'fat', label: 'Fett', short: 'F' },
];
const PROTEIN_PER_KG = 1.8; // g Eiweiß je kg Körpergewicht – hat immer Vorrang
const FAT_SHARE = 0.25; // Anteil Fett am Kalorienziel; der Rest sind Kohlenhydrate
const kcalOf = (m) => Math.round(4 * (m.protein || 0) + 4 * (m.carbs || 0) + 9 * (m.fat || 0));
const round1 = (n) => Math.round(n * 10) / 10;
const fmtG = (n) => `${fmtNum(Math.round(n))} g`;
const fmtKcal = (n) => `${fmtNum(Math.round(n))} kcal`;
const macroText = (m) => `E ${fmtNum(Math.round(m.protein))} · KH ${fmtNum(Math.round(m.carbs))} · F ${fmtNum(Math.round(m.fat))} g`;
const per100Text = (f) => `${fmtKcal(f.per100.kcal)} · ${macroText(f.per100)}`;
const previewText = (it) => `= ${fmtKcal(it.kcal)} · ${macroText(it)}`;

function sumMacros(items) {
  const t = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  for (const i of items) {
    t.kcal += i.kcal || 0;
    t.protein += i.protein || 0;
    t.carbs += i.carbs || 0;
    t.fat += i.fat || 0;
  }
  return t;
}
const mealsOn = (date) => S.meals.filter((m) => m.date === date).sort((a, b) => a.createdAt - b.createdAt);
const dayTotals = (date) => sumMacros(mealsOn(date).flatMap((m) => m.items));
const mealNumber = (meal) => mealsOn(meal.date).findIndex((m) => m.id === meal.id) + 1;
const mealTime = (m) => (m.timed ? new Date(m.createdAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '');

function scaleFood(f, grams) {
  const k = grams / 100;
  const it = { protein: round1(f.per100.protein * k), carbs: round1(f.per100.carbs * k), fat: round1(f.per100.fat * k) };
  // Gespeicherte kcal pro 100 g haben Vorrang (enthalten z. B. Ballaststoffe oder Alkohol)
  it.kcal = f.per100.kcal != null ? Math.round(f.per100.kcal * k) : kcalOf(it);
  return it;
}

// Eingebaute Grundnahrungsmittel (nur lesen); eigene Kopien landen in „Meine Lebensmittel“.
const BASE = BASE_FOODS.map(([code, name, cat, kcal, protein, carbs, fat, plabel, pgrams, words]) => ({
  id: `bls:${code}`, name, cat, words: words || '', base: true,
  per100: { kcal, protein, carbs, fat },
  portion: plabel ? { label: plabel, grams: pgrams } : null,
}));
const BASE_BY_ID = new Map(BASE.map((f) => [f.id, f]));
const BASE_CATS = [...new Set(BASE.map((f) => f.cat))];
const foodById = (id) => byId('foods', id) || BASE_BY_ID.get(id);

// Letztes eingetragenes Körpergewicht (bis heute)
function latestWeight() {
  return S.dailyValues.filter((v) => v.metricKey === 'weight' && v.date <= todayKey())
    .sort((a, b) => b.date.localeCompare(a.date))[0] || null;
}

// Tagesziele aus Kalorienziel und Körpergewicht
function nutritionGoals() {
  const kcal = S.settings.kcalGoal || null;
  const w = latestWeight();
  const protein = w ? Math.round(w.value * PROTEIN_PER_KG) : null;
  if (!kcal || !protein) return { kcal, protein, carbs: null, fat: null };
  let fat = Math.round((kcal * FAT_SHARE) / 9);
  let carbs = Math.round((kcal - protein * 4 - fat * 9) / 4);
  if (carbs < 0) { // sehr niedriges Kalorienziel: Eiweiß bleibt, Fett wird gekürzt
    carbs = 0;
    fat = Math.max(0, Math.round((kcal - protein * 4) / 9));
  }
  return { kcal, protein, carbs, fat };
}

// Ring: gegessene Kalorien im Verhältnis zum Ziel
function kcalRing(eaten, goal) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const pct = goal ? Math.min(eaten / goal, 1) : 0;
  const over = goal && eaten > goal;
  return `<svg class="ring" viewBox="0 0 120 120" aria-hidden="true">
    <circle class="ring-track" cx="60" cy="60" r="${r}"/>
    ${pct > 0 ? `<circle class="ring-fill${over ? ' over' : ''}" cx="60" cy="60" r="${r}"
      stroke-dasharray="${(c * pct).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 60 60)"/>` : ''}
  </svg>`;
}

// Drei Balken für Eiweiß, Kohlenhydrate, Fett – zugleich die Legende der Farben
function macroRows(t, g) {
  return MACROS.map((m) => {
    const goal = g[m.key];
    const val = t[m.key];
    const pct = goal ? Math.min(100, (val / goal) * 100) : 0;
    const done = m.key === 'protein' && goal && val >= goal;
    return `<div class="macro m-${m.key}">
      <div class="macro-head"><span class="macro-name"><i class="dot"></i>${m.label}</span>
        <span class="macro-val${done ? ' done' : ''}">${fmtNum(Math.round(val))}${goal ? ` / ${fmtNum(goal)}` : ''} g${done ? ' ✓' : ''}</span></div>
      <div class="bar"><div class="bar-fill" style="width:${pct.toFixed(1)}%"></div></div>
    </div>`;
  }).join('');
}

// Aufteilung einer Mahlzeit nach Kalorienanteil (Eiweiß / Kohlenhydrate / Fett)
function splitBar(t) {
  const parts = [['protein', 4 * t.protein], ['carbs', 4 * t.carbs], ['fat', 9 * t.fat]].filter(([, v]) => v > 0);
  if (!parts.length) return '';
  return `<div class="split" aria-hidden="true">${parts.map(([k, v]) => `<span class="seg m-${k}" style="flex-grow:${v.toFixed(1)}"></span>`).join('')}</div>`;
}

// Wochen-Diagramm: Kalorien pro Tag (Mo–So), Ziel als gestrichelte Linie, ausgewählter Tag hervorgehoben
function weekChart(date) {
  const monday = addDays(date, -((parseDate(date).getDay() + 6) % 7));
  const g = nutritionGoals();
  const days = Array.from({ length: 7 }, (_, i) => {
    const k = addDays(monday, i);
    return { k, t: dayTotals(k) };
  });
  const max = Math.max(g.kcal ? g.kcal * 1.15 : 0, ...days.map((d) => d.t.kcal * 1.08), 1);
  return `<div class="week">
    <div class="week-plot">
      ${g.kcal ? `<div class="goal-line" style="bottom:${((g.kcal / max) * 100).toFixed(1)}%"><span>Ziel</span></div>` : ''}
      ${days.map(({ k, t }, i) => `<a class="wcol${k === date ? ' sel' : ''}" href="#/nutrition/${k}"
          aria-label="${WEEKDAYS[i]}: ${fmtKcal(t.kcal)}">
        ${k === date && t.kcal ? `<span class="wval">${fmtNum(Math.round(t.kcal))}</span>` : ''}
        <span class="wbar" style="height:${((t.kcal / max) * 100).toFixed(1)}%"></span></a>`).join('')}
    </div>
    <div class="week-axis">${days.map(({ k, t }, i) => `<span class="${k === date ? 'sel' : ''}">${WEEKDAYS[i]}${g.protein && t.protein >= g.protein ? '<i class="pdot"></i>' : ''}</span>`).join('')}</div>
  </div>`;
}

function mealItem(m, n) {
  const t = sumMacros(m.items);
  const time = mealTime(m);
  return `<a class="item meal" href="#/meal/${m.id}">
    <div class="grow"><strong>Mahlzeit ${n}</strong>
      <span class="sub clamp">${time ? `${time} · ` : ''}${esc(m.items.map((i) => i.name).join(', ') || 'leer')}</span>
      ${splitBar(t)}</div>
    <span class="kcal">${fmtNum(Math.round(t.kcal))}<small> kcal</small></span>${CHEV}</a>`;
}

function viewNutrition(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) date = todayKey();
  const t = dayTotals(date);
  const g = nutritionGoals();
  const meals = mealsOn(date);
  const label = date === todayKey() ? 'Heute'
    : parseDate(date).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'long' });
  const hints = [];
  if (g.kcal) {
    const left = g.kcal - Math.round(t.kcal);
    hints.push(left >= 0 ? `${fmtKcal(left)} übrig` : `${fmtKcal(-left)} über dem Ziel`);
  }
  if (g.protein) {
    const left = g.protein - Math.round(t.protein);
    hints.push(left > 0 ? `noch ${fmtG(left)} Eiweiß` : 'Eiweißziel erreicht');
  }
  return `
    <h1>Ernährung</h1>
    <div class="month-nav">
      <a class="icon" href="#/nutrition/${addDays(date, -1)}" aria-label="Vortag">‹</a>
      <strong>${esc(label)}</strong>
      <a class="icon" href="#/nutrition/${addDays(date, 1)}" aria-label="Nächster Tag">›</a>
    </div>
    ${!g.kcal || !g.protein ? `<a class="banner" href="#/more">${icon('alert')}<span class="grow">Trag unter Mehr dein Kalorienziel${g.protein ? '' : ' und Körpergewicht'} ein</span>${CHEV}</a>` : ''}
    <div class="card hero">
      <div class="ring-wrap">${kcalRing(t.kcal, g.kcal)}
        <div class="ring-center"><strong>${fmtNum(Math.round(t.kcal))}</strong><span>${g.kcal ? `von ${fmtNum(g.kcal)} kcal` : 'kcal'}</span></div>
      </div>
      <div class="macros">${macroRows(t, g)}</div>
    </div>
    ${hints.length ? `<p class="note center">${hints.join(' · ')}</p>` : ''}
    <section class="sec">
      ${secHead('Mahlzeiten', meals.length ? plural(meals.length, 'Mahlzeit', 'Mahlzeiten') : '',
        date <= todayKey() ? `<button class="pill" data-action="add-meal" data-date="${date}">+ Mahlzeit</button>` : '')}
      ${meals.length ? `<div class="list">${meals.map((m, i) => mealItem(m, i + 1)).join('')}</div>`
        : '<p class="empty">Noch keine Mahlzeit eingetragen.</p>'}
    </section>
    <section class="sec">
      ${secHead('Woche', 'Kalorien pro Tag – tippe einen Tag an')}
      <div class="card">${weekChart(date)}</div>
      <p class="note">Gestrichelt: dein Kalorienziel · <i class="pdot"></i> Eiweißziel erreicht</p>
    </section>
    <section class="sec">
      <div class="list">
        <a class="item" href="#/foods">${icoBox('list')}<div class="grow">Meine Lebensmittel
          <span class="sub">${S.foods.length ? `${S.foods.length} gespeichert` : 'Werte pro 100 g für schnelles Eintragen'}</span></div>${CHEV}</a>
        <a class="item" href="#/savedmeals">${icoBox('bookmark')}<div class="grow">Meine Mahlzeiten
          <span class="sub">${S.savedMeals.length ? `${S.savedMeals.length} gespeichert` : 'Ganze Mahlzeiten mit einem Tipp eintragen'}</span></div>${CHEV}</a>
      </div>
    </section>`;
}

function viewMeal(id) {
  const m = byId('meals', id);
  if (!m) return notFound();
  const t = sumMacros(m.items);
  const time = mealTime(m);
  return `
    <a class="back" href="#/nutrition/${m.date}">‹ Ernährung</a>
    <h1>Mahlzeit ${mealNumber(m)}</h1>
    <p class="meta">${esc(fmtDateLong(m.date))}${time ? ` · ${time}` : ''}</p>
    <div class="stats four">
      <div class="stat"><strong>${fmtNum(Math.round(t.kcal))}</strong><span>kcal</span></div>
      ${MACROS.map((k) => `<div class="stat m-${k.key}"><strong>${fmtG(t[k.key])}</strong><span><i class="dot"></i>${k.key === 'carbs' ? 'KH' : k.label}</span></div>`).join('')}
    </div>
    <section class="sec">
      ${secHead('Einträge', m.items.length ? plural(m.items.length, 'Eintrag', 'Einträge') : '',
        m.items.length ? `<a class="pill" href="#/add/${m.id}">+ Lebensmittel</a>` : '')}
      ${m.items.length ? `<div class="list">${m.items.map((i) => `<div class="item">
        <div class="grow">${esc(i.name)}<span class="sub">${i.grams ? `${fmtNum(i.grams)} g · ` : ''}${macroText(i)}</span></div>
        <span class="kcal">${fmtNum(i.kcal)}<small> kcal</small></span>
        <button class="icon" data-action="remove-food-item" data-m="${m.id}" data-i="${i.id}" aria-label="Eintrag entfernen">✕</button>
      </div>`).join('')}</div>` : '<p class="empty">Noch leer. Füge ein Lebensmittel hinzu.</p>'}
    </section>
    <div class="footer-actions">
      ${m.items.length ? `<a class="btn primary" href="#/nutrition/${m.date}">Fertig</a>`
        : `<a class="btn primary" href="#/add/${m.id}">+ Lebensmittel hinzufügen</a>`}
      ${m.items.length ? `<button class="btn text" data-action="save-meal-template" data-m="${m.id}">${icon('bookmark')}Mahlzeit für später speichern</button>` : ''}
      <button class="btn text danger" data-action="delete-meal" data-m="${m.id}">Mahlzeit löschen</button>
    </div>`;
}

// Eingabefelder für Name + Makros; dieselben IDs nutzt die Live-Berechnung der Kalorien.
function macroFields(withGrams, v = {}) {
  const val = (x) => (x == null ? '' : esc(fmtNum(x)));
  return `<div class="list">
    <div class="field"><label for="n-name">Name</label><input id="n-name" class="wide" type="text" value="${esc(v.name || '')}" placeholder="z. B. Müsli" autocomplete="off"></div>
    ${withGrams ? '<div class="field"><label for="n-grams">Menge</label><input id="n-grams" type="text" inputmode="decimal" placeholder="optional" autocomplete="off"><span class="unit">g</span></div>' : ''}
    ${MACROS.map((k) => `<div class="field m-${k.key}"><label for="n-${k.key}"><i class="dot"></i>${k.label}</label>
      <input id="n-${k.key}" type="text" inputmode="decimal" value="${val(v[k.key])}" placeholder="0" autocomplete="off"><span class="unit">g</span></div>`).join('')}
  </div>`;
}

function viewAddFood(mealId) {
  const m = byId('meals', mealId);
  if (!m) return notFound();
  const tabs = [['foods', 'Lebensmittel'], ['meals', 'Mahlzeiten'], ['manual', 'Eingeben']];
  let mode = ui.addMode || S.settings.addMode;
  if (!tabs.some(([k]) => k === mode)) mode = 'foods';
  return `
    <a class="back" href="#/meal/${m.id}">‹ Mahlzeit ${mealNumber(m)}</a>
    <h1>Hinzufügen</h1>
    <div class="segmented three">${tabs.map(([k, l]) => `<button class="${mode === k ? 'on' : ''}" data-action="add-mode" data-mode="${k}">${l}</button>`).join('')}</div>
    ${mode === 'foods' ? foodListPanel(m) : mode === 'meals' ? savedMealPanel(m) : manualPanel(m)}`;
}

// Selbst eingeben: Werte gelten entweder für die gegessene Menge oder pro 100 g (wie auf der Verpackung).
function manualPanel(m) {
  const basis = S.settings.manualBasis === '100g' ? '100g' : 'portion';
  return `<div id="manual" data-basis="${basis}">
    <div class="list">
      <div class="field"><label for="n-name">Name</label><input id="n-name" class="wide" type="text" placeholder="z. B. Müsli" autocomplete="off"></div>
    </div>
    <div class="basis">
      <span class="sub">Nährwerte gelten für</span>
      <div class="segmented small">
        <button class="${basis === 'portion' ? 'on' : ''}" data-action="manual-basis" data-basis="portion">Gegessene Menge</button>
        <button class="${basis === '100g' ? 'on' : ''}" data-action="manual-basis" data-basis="100g">Pro 100 g</button>
      </div>
    </div>
    <div class="list">
      ${MACROS.map((k) => `<div class="field m-${k.key}"><label for="n-${k.key}"><i class="dot"></i>${k.label}</label>
        <input id="n-${k.key}" type="text" inputmode="decimal" placeholder="0" autocomplete="off"><span class="unit">g</span></div>`).join('')}
      <div class="field"><label for="n-grams"><span class="only-portion">Menge</span><span class="only-100g">Davon gegessen</span></label>
        <input id="n-grams" type="text" inputmode="decimal" placeholder="${basis === '100g' ? 'z. B. 80' : 'optional'}" autocomplete="off"><span class="unit">g</span></div>
    </div>
    <p class="note" id="n-kcal">${basis === '100g' ? 'Werte pro 100 g eintragen, dann die gegessene Menge' : '= 0 kcal'}</p>
    <label class="check-row"><input id="n-save" type="checkbox">
      <span>In „Meine Lebensmittel“ speichern<span class="sub">Braucht die Menge – gespeichert wird pro 100 g</span></span></label>
    <button class="btn primary" data-action="add-manual-food" data-m="${m.id}">Hinzufügen</button>
    <p class="note"><span class="only-portion">Trag die Werte für die Menge ein, die du gegessen hast.</span><span class="only-100g">Trag die Werte pro 100 g von der Verpackung ein und darunter, wie viel du gegessen hast.</span> Die Kalorien rechnet die App selbst aus.</p>
  </div>`;
}

// Liest das Formular „Eingeben“ und rechnet auf die gegessene Menge und auf 100 g um.
function readManual() {
  const basis = document.getElementById('manual').dataset.basis;
  const grams = parseNum(document.getElementById('n-grams').value);
  const entered = {};
  for (const k of MACROS) {
    const v = parseNum(document.getElementById(`n-${k.key}`).value);
    if (Number.isNaN(v) || (v != null && v < 0)) return { error: `${k.label} ungültig` };
    entered[k.key] = round1(v ?? 0);
  }
  if (Number.isNaN(grams) || (grams != null && grams <= 0)) return { error: 'Menge ungültig' };
  const withKcal = (o) => ({ ...o, kcal: kcalOf(o) });
  if (basis === '100g') {
    if (entered.protein + entered.carbs + entered.fat > 100) return { error: 'Pro 100 g sind höchstens 100 g Nährstoffe möglich' };
    const per100 = withKcal(entered);
    if (!grams) return { basis, per100, error: 'Bitte angeben, wie viel du davon gegessen hast' };
    return { basis, grams, per100, vals: scaleFood({ per100 }, grams) };
  }
  const vals = withKcal(entered);
  const per100 = grams ? withKcal({
    protein: round1((vals.protein * 100) / grams), carbs: round1((vals.carbs * 100) / grams), fat: round1((vals.fat * 100) / grams),
  }) : null;
  return { basis, grams, per100, vals };
}

function updateManualPreview() {
  const out = document.getElementById('n-kcal');
  const r = readManual();
  if (r.vals) out.textContent = `${previewText(r.vals)}${r.basis === '100g' ? ` (für ${fmtNum(r.grams)} g)` : ''}`;
  else if (r.per100 && r.per100.kcal) out.textContent = `pro 100 g: ${fmtKcal(r.per100.kcal)} – jetzt die gegessene Menge eintragen`;
  else if (r.per100) out.textContent = 'Werte pro 100 g eintragen, dann die gegessene Menge';
  else out.textContent = r.error;
}

const scaleItems = (items, f) => items.map((i) => {
  const v = { protein: round1(i.protein * f), carbs: round1(i.carbs * f), fat: round1(i.fat * f) };
  return { id: uuid(), name: i.name, grams: i.grams ? round1(i.grams * f) : null, foodId: i.foodId || null, ...v, kcal: Math.round(i.kcal * f) };
});
const savedSub = (s) => `${fmtKcal(sumMacros(s.items).kcal)} · ${esc(s.items.map((i) => i.name).join(', '))}`;

function savedMealPanel(m) {
  if (!S.savedMeals.length) {
    return `<p class="empty">Noch keine Mahlzeiten gespeichert.</p>
      <p class="note center">Öffne eine eingetragene Mahlzeit und tippe auf „Mahlzeit für später speichern“. Danach trägst du sie hier mit einem Tipp wieder ein.</p>`;
  }
  const pick = ui.mealPick && byId('savedMeals', ui.mealPick);
  const list = [...S.savedMeals].sort((a, b) => a.name.localeCompare(b.name, 'de'));
  return `
    ${pick ? `<div class="panel soft">
      ${secHead(esc(pick.name), plural(pick.items.length, 'Eintrag', 'Einträge'), '<button class="icon" data-action="meal-unpick" aria-label="Abbrechen">✕</button>')}
      <div class="list"><div class="field"><label for="p-factor">Portion<span class="sub">1 = ganz · 0,5 = halb</span></label>
        <input id="p-factor" type="text" inputmode="decimal" value="1" autocomplete="off"><span class="unit">×</span></div></div>
      <p class="note" id="p-preview">${previewText(sumMacros(pick.items))}</p>
      <button class="btn primary" data-action="add-picked-meal" data-m="${m.id}">Hinzufügen</button>
    </div>` : ''}
    <input id="food-search" type="search" placeholder="Suchen…" autocomplete="off">
    <div class="list food-list">${list.map((sm) => `<button class="item${pick && pick.id === sm.id ? ' on' : ''}" data-action="pick-meal"
        data-s="${sm.id}" data-name="${esc(sm.name.toLowerCase())}">
      <div class="grow">${esc(sm.name)}<span class="sub clamp">${savedSub(sm)}</span></div>${CHEV}</button>`).join('')}</div>`;
}

function foodRow(f, pick) {
  return `<button class="item${pick && pick.id === f.id ? ' on' : ''}" data-action="pick-food" data-f="${f.id}"
      data-name="${esc(`${f.name} ${f.words || ''}`.toLowerCase())}">
    <div class="grow">${esc(f.name)}<span class="sub">pro 100 g · ${per100Text(f)}</span></div>${CHEV}</button>`;
}

// Eigene Lebensmittel oben, darunter die eingebauten Grundnahrungsmittel nach Gruppen
function foodListPanel(m) {
  const pick = ui.foodPick && foodById(ui.foodPick);
  const remembered = pick && (pick.base ? S.settings.baseGrams?.[pick.id] : pick.lastGrams);
  const grams = pick ? remembered || pick.portion?.grams || 100 : 100;
  const own = [...S.foods].sort((a, b) => a.name.localeCompare(b.name, 'de'));
  return `
    ${pick ? `<div class="panel soft">
      ${secHead(esc(pick.name), `pro 100 g · ${per100Text(pick)}`, '<button class="icon" data-action="food-unpick" aria-label="Abbrechen">✕</button>')}
      <div class="list"><div class="field"><label for="f-grams">Menge</label>
        <input id="f-grams" type="text" inputmode="decimal" value="${fmtNum(grams)}" autocomplete="off"><span class="unit">g</span></div></div>
      ${pick.portion ? `<div class="portion-row">${[1, 2].map((n) => `<button class="pill ghost" data-action="set-grams" data-g="${n * pick.portion.grams}">
        ${n === 1 ? esc(pick.portion.label) : '2 ×'} · ${fmtNum(n * pick.portion.grams)} g</button>`).join('')}</div>` : ''}
      <p class="note" id="f-preview">${previewText(scaleFood(pick, grams))}</p>
      <button class="btn primary" data-action="add-picked-food" data-m="${m.id}">Hinzufügen</button>
      ${pick.base ? `<button class="btn text" data-action="copy-base-food" data-f="${pick.id}">Werte anpassen (als eigenes Lebensmittel)</button>` : ''}
    </div>` : ''}
    <input id="food-search" type="search" placeholder="Suchen, z. B. Skyr oder Nudeln" autocomplete="off">
    ${own.length ? `<div class="food-group"><h3 class="group">Meine Lebensmittel</h3>
      <div class="list food-list">${own.map((f) => foodRow(f, pick)).join('')}</div></div>` : ''}
    ${BASE_CATS.map((c) => `<div class="food-group"><h3 class="group">${esc(c)}</h3>
      <div class="list food-list">${BASE.filter((f) => f.cat === c).map((f) => foodRow(f, pick)).join('')}</div></div>`).join('')}
    <p class="empty no-hits" hidden>Nichts gefunden. Unter „Eingeben“ kannst du es selbst eintragen.</p>
    <p class="note">Grundnahrungsmittel: ${esc(BASE_SOURCE)}. Werte pro 100 g, gerundet.</p>`;
}

function viewSavedMeals() {
  const list = [...S.savedMeals].sort((a, b) => a.name.localeCompare(b.name, 'de'));
  return `
    <a class="back" href="#/nutrition">‹ Ernährung</a>
    <h1>Meine Mahlzeiten</h1>
    <section class="sec">
      ${secHead('Gespeichert', 'Unter „+ Mahlzeit → Mahlzeiten“ mit einem Tipp eintragen')}
      ${list.length ? `<div class="list">${list.map((sm) => `<a class="item" href="#/savedmeal/${sm.id}">
        <div class="grow">${esc(sm.name)}<span class="sub clamp">${savedSub(sm)}</span></div>${CHEV}</a>`).join('')}</div>`
        : '<p class="empty">Noch keine Mahlzeiten gespeichert.</p>'}
      <p class="note">So speicherst du eine Mahlzeit: Mahlzeit öffnen → „Mahlzeit für später speichern“.</p>
    </section>`;
}

function viewSavedMeal(id) {
  const sm = byId('savedMeals', id);
  if (!sm) return notFound();
  const t = sumMacros(sm.items);
  return `
    <a class="back" href="#/savedmeals">‹ Meine Mahlzeiten</a>
    <div class="title-row">
      <h1>${esc(sm.name)}</h1>
      <button class="pill ghost" data-action="rename-saved-meal" data-s="${sm.id}">Umbenennen</button>
    </div>
    <div class="stats four">
      <div class="stat"><strong>${fmtNum(Math.round(t.kcal))}</strong><span>kcal</span></div>
      ${MACROS.map((k) => `<div class="stat m-${k.key}"><strong>${fmtG(t[k.key])}</strong><span><i class="dot"></i>${k.key === 'carbs' ? 'KH' : k.label}</span></div>`).join('')}
    </div>
    <section class="sec">
      ${secHead('Einträge', plural(sm.items.length, 'Eintrag', 'Einträge'))}
      ${sm.items.length ? `<div class="list">${sm.items.map((i, n) => `<div class="item">
        <div class="grow">${esc(i.name)}<span class="sub">${i.grams ? `${fmtNum(i.grams)} g · ` : ''}${macroText(i)}</span></div>
        <span class="kcal">${fmtNum(i.kcal)}<small> kcal</small></span>
        <button class="icon" data-action="remove-saved-item" data-s="${sm.id}" data-n="${n}" aria-label="Eintrag entfernen">✕</button>
      </div>`).join('')}</div>` : '<p class="empty">Keine Einträge mehr.</p>'}
    </section>
    <div class="footer-actions">
      <button class="btn text danger" data-action="delete-saved-meal" data-s="${sm.id}">Gespeicherte Mahlzeit löschen</button>
    </div>`;
}

function viewFoods() {
  const foods = [...S.foods].sort((a, b) => a.name.localeCompare(b.name, 'de'));
  return `
    <a class="back" href="#/nutrition">‹ Ernährung</a>
    <h1>Meine Lebensmittel</h1>
    <section class="sec">
      ${secHead('Gespeichert', 'Alle Werte pro 100 g', '<a class="pill" href="#/fooditem/new">+ Neu</a>')}
      ${foods.length ? `<div class="list">${foods.map((f) => `<a class="item" href="#/fooditem/${f.id}">
        <div class="grow">${esc(f.name)}<span class="sub">${per100Text(f)}</span></div>${CHEV}</a>`).join('')}</div>`
        : '<p class="empty">Noch keine Lebensmittel gespeichert.</p>'}
      <p class="note">Tipp: Die Werte pro 100 g stehen auf jeder Verpackung in der Nährwerttabelle. Rund ${BASE.length} Grundnahrungsmittel sind außerdem schon eingebaut – du findest sie beim Hinzufügen unter „Lebensmittel“.</p>
    </section>`;
}

function viewFoodItem(id) {
  const isNew = id === 'new';
  const f = isNew ? null : byId('foods', id);
  if (!isNew && !f) return notFound();
  return `
    <a class="back" href="#/foods">‹ Meine Lebensmittel</a>
    <h1>${isNew ? 'Neues Lebensmittel' : esc(f.name)}</h1>
    <section class="sec">
      ${secHead('Werte pro 100 g', 'Wie in der Nährwerttabelle der Verpackung')}
      ${macroFields(false, f ? { name: f.name, ...f.per100 } : {})}
      <p class="note" id="n-kcal" data-suffix=" pro 100 g">= ${fmtKcal(f ? f.per100.kcal : 0)} pro 100 g</p>
      <button class="btn primary" data-action="save-food" data-id="${id}">Speichern</button>
    </section>
    ${isNew ? '' : `<div class="footer-actions">
      <button class="btn text danger" data-action="delete-food" data-id="${id}">Lebensmittel löschen</button></div>`}`;
}

function notFound() {
  return '<a class="back" href="#/home">‹ Home</a><h1>Nicht gefunden</h1><p class="empty">Diesen Eintrag gibt es nicht mehr.</p>';
}

// ---------- Rendern ----------
const app = document.getElementById('app');
let lastHash = null;

function route() {
  const parts = (location.hash || '#/home').replace(/^#\/?/, '').split('/');
  return [parts[0] || 'home', decodeURIComponent(parts[1] || '')];
}

function render() {
  const [page, arg] = route();
  const views = {
    home: viewHome, workout: () => viewWorkout(arg), exercises: viewExercises, exercise: () => viewExercise(arg),
    template: () => viewTemplate(arg),
    day: () => viewDay(arg), more: viewMore, shortcut: viewShortcut,
    nutrition: () => viewNutrition(arg), meal: () => viewMeal(arg), add: () => viewAddFood(arg),
    foods: viewFoods, fooditem: () => viewFoodItem(arg), savedmeals: viewSavedMeals, savedmeal: () => viewSavedMeal(arg),
  };
  const keepScroll = location.hash === lastHash;
  const y = window.scrollY;
  app.innerHTML = (views[page] || viewHome)();
  window.scrollTo(0, keepScroll ? y : 0);
  lastHash = location.hash;

  const tab = { exercises: 'exercises', exercise: 'exercises', template: 'exercises', more: 'more', shortcut: 'more',
    nutrition: 'nutrition', meal: 'nutrition', add: 'nutrition', foods: 'nutrition', fooditem: 'nutrition', savedmeals: 'nutrition', savedmeal: 'nutrition' }[page] || 'home';
  document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));

  if (page === 'more') {
    const el = document.getElementById('persist');
    if (navigator.storage?.persisted) navigator.storage.persisted().then((p) => { el.textContent = p ? 'ja' : 'nein'; });
    else el.textContent = 'unbekannt';
  }
}

// ---------- Aktionen ----------
const actions = {
  async 'start-workout'(el) {
    const t = byId('templates', el.dataset.t);
    const date = el.dataset.date;
    const w = { id: uuid(), date: todayKey(), startedAt: Date.now(), endedAt: null,
      templateId: t?.id ?? null, exerciseIds: tplExercises(t), note: '' };
    if (date) {
      // Nachtragen: Training liegt am gewählten Tag (12 Uhr) und ist gleich abgeschlossen
      Object.assign(w, { date, startedAt: parseDate(date).getTime() + 12 * 3600000, backfilled: true });
      w.endedAt = w.startedAt;
    }
    ui.startSheet = false;
    await save('workouts', w);
    go(`#/workout/${w.id}`);
  },
  'run-shortcut'() {
    // Startet den Kurzbefehl in der Kurzbefehle-App. Zurück geht es oben links über „◀ Fitness“.
    localStorage.setItem('awaitPaste', String(Date.now()));
    render();
    location.href = `shortcuts://run-shortcut?name=${encodeURIComponent(SHORTCUT_NAME)}`;
  },
  async 'import-steps'() {
    let text = '';
    try {
      text = await navigator.clipboard.readText();
    } catch {
      text = '';
    }
    if (!text.trim()) {
      ui.pasteBox = true;
      render();
      return toast('Zwischenablage leer – Kurzbefehl zuerst ausführen');
    }
    await importSteps(text);
  },
  async 'import-steps-text'() {
    await importSteps(document.getElementById('paste-steps').value);
  },
  // ----- Ernährung -----
  async 'add-meal'(el) {
    const date = el.dataset.date || todayKey();
    const today = date === todayKey();
    // Nachgetragene Tage bekommen keine Uhrzeit; die Reihenfolge bleibt trotzdem erhalten.
    const createdAt = today ? Date.now() : parseDate(date).getTime() + 12 * 3600000 + mealsOn(date).length * 60000;
    const m = { id: uuid(), date, createdAt, timed: today, items: [] };
    await save('meals', m);
    go(`#/add/${m.id}`);
  },
  'add-mode'(el) {
    ui.addMode = el.dataset.mode;
    ui.foodPick = null;
    ui.mealPick = null;
    setSetting('addMode', el.dataset.mode);
    render();
  },
  // Umschalten ohne neu zu zeichnen, damit schon getippte Werte stehen bleiben
  'manual-basis'(el) {
    const box = document.getElementById('manual');
    box.dataset.basis = el.dataset.basis;
    box.querySelectorAll('[data-action="manual-basis"]').forEach((b) => b.classList.toggle('on', b === el));
    document.getElementById('n-grams').placeholder = el.dataset.basis === '100g' ? 'z. B. 80' : 'optional';
    setSetting('manualBasis', el.dataset.basis);
    updateManualPreview();
  },
  'pick-meal'(el) { ui.mealPick = el.dataset.s; render(); window.scrollTo(0, 0); },
  'meal-unpick'() { ui.mealPick = null; render(); },
  async 'add-picked-meal'(el) {
    const m = byId('meals', el.dataset.m);
    const sm = byId('savedMeals', ui.mealPick);
    const f = parseNum(document.getElementById('p-factor').value);
    if (!f || Number.isNaN(f) || f <= 0 || f > 10) return toast('Bitte eine Portion wie 1 oder 0,5 eingeben');
    m.items.push(...scaleItems(sm.items, f));
    await save('meals', m);
    toast(`${sm.name} hinzugefügt`);
    go(`#/meal/${m.id}`);
  },
  async 'save-meal-template'(el) {
    const m = byId('meals', el.dataset.m);
    const name = prompt('Name für diese Mahlzeit, z. B. Frühstück-Bowl')?.trim();
    if (!name) return;
    const existing = S.savedMeals.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (existing && !confirm(`„${existing.name}“ gibt es schon. Ersetzen?`)) return;
    const sm = existing || { id: uuid(), createdAt: Date.now() };
    Object.assign(sm, { name, items: m.items.map(({ id, ...rest }) => ({ ...rest })) });
    await save('savedMeals', sm);
    toast(`Als „${name}“ gespeichert`);
  },
  async 'rename-saved-meal'(el) {
    const sm = byId('savedMeals', el.dataset.s);
    const name = prompt('Neuer Name', sm.name)?.trim();
    if (!name) return;
    sm.name = name;
    await save('savedMeals', sm);
    render();
  },
  async 'remove-saved-item'(el) {
    const sm = byId('savedMeals', el.dataset.s);
    sm.items.splice(Number(el.dataset.n), 1);
    await save('savedMeals', sm);
    render();
  },
  async 'delete-saved-meal'(el) {
    const sm = byId('savedMeals', el.dataset.s);
    if (!confirm(`„${sm.name}“ löschen?\n\nBereits eingetragene Mahlzeiten bleiben unverändert.`)) return;
    await remove('savedMeals', sm);
    go('#/savedmeals');
  },
  'pick-food'(el) { ui.foodPick = el.dataset.f; render(); window.scrollTo(0, 0); },
  'food-unpick'() { ui.foodPick = null; render(); },
  'set-grams'(el) {
    const input = document.getElementById('f-grams');
    input.value = fmtNum(Number(el.dataset.g));
    input.dispatchEvent(new Event('input', { bubbles: true }));
  },
  async 'copy-base-food'(el) {
    const b = foodById(el.dataset.f);
    const f = { id: uuid(), name: b.name, per100: { ...b.per100 }, createdAt: Date.now() };
    await save('foods', f);
    toast('Kopie angelegt – passe die Werte an');
    go(`#/fooditem/${f.id}`);
  },
  async 'add-picked-food'(el) {
    const m = byId('meals', el.dataset.m);
    const f = foodById(ui.foodPick);
    const grams = parseNum(document.getElementById('f-grams').value);
    if (!grams || Number.isNaN(grams) || grams <= 0) return toast('Bitte eine Menge eingeben');
    m.items.push({ id: uuid(), name: f.name, grams, foodId: f.id, ...scaleFood(f, grams) });
    await save('meals', m);
    if (f.base) {
      await setSetting('baseGrams', { ...(S.settings.baseGrams || {}), [f.id]: grams });
    } else {
      f.lastGrams = grams;
      await save('foods', f);
    }
    toast(`${f.name} hinzugefügt`);
    go(`#/meal/${m.id}`);
  },
  async 'add-manual-food'(el) {
    const m = byId('meals', el.dataset.m);
    const name = document.getElementById('n-name').value.trim() || 'Eintrag';
    const r = readManual();
    if (r.error) return toast(r.error);
    if (!r.vals.protein && !r.vals.carbs && !r.vals.fat) return toast('Bitte mindestens einen Wert eingeben');
    const keep = document.getElementById('n-save').checked;
    if (keep && !r.per100) return toast('Zum Speichern bitte die Menge angeben');
    let foodId = null;
    if (keep) {
      const f = { id: uuid(), name, per100: r.per100, lastGrams: r.grams, createdAt: Date.now() };
      await save('foods', f);
      foodId = f.id;
    }
    m.items.push({ id: uuid(), name, grams: r.grams ?? null, foodId, ...r.vals });
    await save('meals', m);
    toast(keep ? 'Hinzugefügt und gespeichert' : 'Hinzugefügt');
    go(`#/meal/${m.id}`);
  },
  async 'remove-food-item'(el) {
    const m = byId('meals', el.dataset.m);
    m.items = m.items.filter((i) => i.id !== el.dataset.i);
    await save('meals', m);
    render();
  },
  async 'delete-meal'(el) {
    const m = byId('meals', el.dataset.m);
    if (m.items.length && !confirm(`Mahlzeit ${mealNumber(m)} mit ${plural(m.items.length, 'Eintrag', 'Einträgen')} löschen?`)) return;
    await remove('meals', m);
    go(`#/nutrition/${m.date}`);
  },
  async 'save-food'(el) {
    const name = document.getElementById('n-name').value.trim();
    if (!name) return toast('Bitte einen Namen eingeben');
    const per100 = {};
    for (const k of MACROS) {
      const v = parseNum(document.getElementById(`n-${k.key}`).value);
      if (Number.isNaN(v) || (v != null && (v < 0 || v > 100))) return toast(`${k.label} ungültig`);
      per100[k.key] = round1(v ?? 0);
    }
    const isNew = el.dataset.id === 'new';
    const f = isNew ? { id: uuid(), createdAt: Date.now() } : byId('foods', el.dataset.id);
    const unchanged = f.per100 && MACROS.every((k) => f.per100[k.key] === per100[k.key]);
    per100.kcal = unchanged && f.per100.kcal != null ? f.per100.kcal : kcalOf(per100);
    Object.assign(f, { name, per100 });
    await save('foods', f);
    toast('Gespeichert');
    go('#/foods');
  },
  async 'delete-food'(el) {
    const f = byId('foods', el.dataset.id);
    if (!confirm(`„${f.name}“ aus „Meine Lebensmittel“ löschen?\n\nBereits eingetragene Mahlzeiten bleiben unverändert.`)) return;
    await remove('foods', f);
    go('#/foods');
  },
  async 'save-nutrition'() {
    const kcal = parseNum(document.getElementById('kcal-goal').value);
    const weight = parseNum(document.getElementById('body-weight').value);
    if (kcal != null && (Number.isNaN(kcal) || !Number.isInteger(kcal) || kcal < 800 || kcal > 6000)) return toast('Kalorienziel ungültig (800–6000)');
    if (weight != null && (Number.isNaN(weight) || weight < 30 || weight > 300)) return toast('Körpergewicht ungültig');
    await setSetting('kcalGoal', kcal);
    const lw = latestWeight();
    if (weight != null && (!lw || lw.value !== weight)) {
      await save('dailyValues', { date: todayKey(), metricKey: 'weight', value: weight, source: 'manual' });
    }
    toast('Ziel gespeichert');
    render();
  },
  'skip-rest'() { stopRest(); },
  'toggle-step-details'() { ui.stepDetails = !ui.stepDetails; render(); },
  'open-start'(el) { ui.startSheet = el.dataset.date || true; render(); },
  'close-start'() { ui.startSheet = false; render(); },
  back() {
    if (history.length > 1) history.back(); else go('#/home');
  },
  async 'new-template'() {
    const name = prompt('Name des Trainings, z. B. Ganzkörper')?.trim();
    if (!name) return;
    const t = { id: uuid(), name, exerciseIds: [] };
    await save('templates', t);
    go(`#/template/${t.id}`);
  },
  async 'rename-template'(el) {
    const t = byId('templates', el.dataset.t);
    const name = prompt('Neuer Name des Trainings', t.name)?.trim();
    if (!name) return;
    t.name = name;
    await save('templates', t);
    toast('Gespeichert');
    render();
  },
  async 'tpl-move'(el) {
    const t = byId('templates', el.dataset.t);
    const ids = tplExercises(t);
    const i = ids.indexOf(el.dataset.id);
    const j = i + Number(el.dataset.dir);
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    t.exerciseIds = ids;
    await save('templates', t);
    render();
  },
  async 'tpl-check'(el) {
    const t = byId('templates', el.dataset.t);
    const id = el.dataset.id;
    t.exerciseIds = t.exerciseIds.includes(id) ? t.exerciseIds.filter((x) => x !== id) : [...t.exerciseIds, id];
    await save('templates', t);
    render();
  },
  async 'tpl-remove'(el) {
    const t = byId('templates', el.dataset.t);
    t.exerciseIds = t.exerciseIds.filter((id) => id !== el.dataset.id);
    await save('templates', t);
    render();
  },
  async 'delete-template'(el) {
    const t = byId('templates', el.dataset.t);
    if (!confirm(`Training „${t.name}“ löschen?\n\nDeine bisher geloggten Einheiten bleiben erhalten.`)) return;
    await remove('templates', t);
    go('#/exercises');
  },
  async 'update-template'(el) {
    const w = byId('workouts', el.dataset.w);
    const t = byId('templates', w.templateId);
    t.exerciseIds = [...w.exerciseIds];
    await save('templates', t);
    toast(`„${t.name}“ aktualisiert`);
    render();
  },
  async 'save-as-template'(el) {
    const name = prompt('Name des Trainings, z. B. Ganzkörper')?.trim();
    if (!name) return;
    const w = byId('workouts', el.dataset.w);
    const t = { id: uuid(), name, exerciseIds: [...w.exerciseIds] };
    await save('templates', t);
    w.templateId = t.id;
    await save('workouts', w);
    toast(`„${name}“ gespeichert`);
    render();
  },
  'open-picker'(el) { ui.picker = { kind: el.dataset.kind, id: el.dataset.id }; render(); },
  'close-picker'() { ui.picker = null; render(); },
  async 'choose-exercise'(el) {
    await addToTarget(el.dataset.kind, el.dataset.id, el.dataset.e);
  },
  async 'create-and-add'(el) {
    const name = document.getElementById('new-ex-name').value.trim();
    if (!name) return toast('Bitte einen Namen eingeben');
    const e = { id: uuid(), name, muscleGroup: document.getElementById('new-ex-group').value, note: '', archived: false };
    await save('exercises', e);
    await addToTarget(el.dataset.kind, el.dataset.id, e.id);
  },
  async 'toggle-done'(el) {
    const w = byId('workouts', el.dataset.w);
    const id = el.dataset.e;
    const done = new Set(w.doneIds || []);
    const nowDone = !done.has(id);
    if (nowDone) done.add(id); else done.delete(id);
    w.doneIds = [...done];
    await save('workouts', w);
    if (nowDone) {
      if (navigator.vibrate) navigator.vibrate(15);
      toast(`${byId('exercises', id)?.name ?? 'Übung'} gespeichert ✓`);
    }
    render();
  },
  async 'remove-exercise'(el) {
    const w = byId('workouts', el.dataset.w);
    w.exerciseIds = (w.exerciseIds || []).filter((id) => id !== el.dataset.e);
    await save('workouts', w);
    render();
  },
  async 'add-set'(el) {
    const { w: workoutId, e: exerciseId } = el.dataset;
    const weight = parseNum(document.getElementById(`w-${exerciseId}`).value);
    const reps = parseNum(document.getElementById(`r-${exerciseId}`).value);
    if (Number.isNaN(weight) || (weight != null && weight < 0)) return toast('Gewicht ungültig');
    if (reps == null || Number.isNaN(reps) || reps <= 0 || !Number.isInteger(reps)) return toast('Bitte Wiederholungen eingeben');
    const order = setsOf(workoutId).reduce((m, s) => Math.max(m, s.order), 0) + 1;
    await save('sets', { id: uuid(), workoutId, exerciseId, order, weight: weight ?? 0, reps, isWarmup: false });
    if (navigator.vibrate) navigator.vibrate(10);
    render();
    if (!byId('workouts', workoutId).endedAt) startRest(workoutId, exerciseId);
  },
  async 'delete-set'(el) {
    const s = byId('sets', el.dataset.id);
    if (!s || !confirm(`Satz ${fmtNum(s.weight)} kg × ${s.reps} löschen?`)) return;
    await remove('sets', s);
    render();
  },
  async 'finish-workout'(el) {
    const w = byId('workouts', el.dataset.w);
    if (!setsOf(w.id).length) {
      if (!confirm('Noch keine Sätze erfasst. Training verwerfen?')) return;
      await remove('workouts', w);
      stopRest();
      return go('#/home');
    }
    // Übungen ohne Sätze (heute ausgelassen) nicht im gespeicherten Training behalten
    w.exerciseIds = (w.exerciseIds || []).filter((eid) => setsOf(w.id, eid).length);
    w.endedAt = Date.now();
    await save('workouts', w);
    stopRest();
    toast('Training gespeichert');
    go('#/home');
  },
  async 'delete-workout'(el) {
    const w = byId('workouts', el.dataset.w);
    const n = setsOf(w.id).length;
    if (n && !confirm(`Training mit ${n} Sätzen endgültig löschen?`)) return;
    for (const s of setsOf(w.id)) await remove('sets', s);
    await remove('workouts', w);
    stopRest();
    go('#/home');
  },
  async 'seed-exercises'() {
    for (const [name, muscleGroup] of SAMPLE_EXERCISES) {
      await save('exercises', { id: uuid(), name, muscleGroup, note: '', archived: false });
    }
    render();
  },
  async 'save-exercise'(el) {
    const name = document.getElementById('ex-name').value.trim();
    if (!name) return toast('Bitte einen Namen eingeben');
    const isNew = el.dataset.id === 'new';
    const e = isNew ? { id: uuid(), archived: false } : byId('exercises', el.dataset.id);
    Object.assign(e, { name, muscleGroup: document.getElementById('ex-group').value, note: document.getElementById('ex-note').value.trim() });
    await save('exercises', e);
    toast('Gespeichert');
    if (isNew) go('#/exercises'); else render();
  },
  async 'toggle-archive'(el) {
    const e = byId('exercises', el.dataset.id);
    e.archived = !e.archived;
    await save('exercises', e);
    toast(e.archived ? 'Archiviert' : 'Wiederhergestellt');
    render();
  },
  async 'delete-exercise'(el) {
    const e = byId('exercises', el.dataset.id);
    if (!confirm(`„${e.name}“ löschen?`)) return;
    for (const w of S.workouts.filter((x) => x.exerciseIds?.includes(e.id))) {
      w.exerciseIds = w.exerciseIds.filter((id) => id !== e.id);
      await save('workouts', w);
    }
    for (const t of S.templates.filter((x) => x.exerciseIds.includes(e.id))) {
      t.exerciseIds = t.exerciseIds.filter((id) => id !== e.id);
      await save('templates', t);
    }
    await remove('exercises', e);
    go('#/exercises');
  },
  month(el) { ui.month = el.dataset.m; render(); },
  async 'save-day'(el) {
    const date = el.dataset.date;
    const steps = parseNum(document.getElementById('d-steps').value);
    const weight = parseNum(document.getElementById('d-weight').value);
    if (Number.isNaN(steps) || (steps != null && (steps < 0 || !Number.isInteger(steps)))) return toast('Schritte ungültig');
    if (Number.isNaN(weight) || (weight != null && weight <= 0)) return toast('Gewicht ungültig');
    for (const [metricKey, value] of [['steps', steps], ['weight', weight]]) {
      const existing = S.dailyValues.find((v) => v.date === date && v.metricKey === metricKey);
      if (value == null) { if (existing) await remove('dailyValues', existing); } else {
        await save('dailyValues', { date, metricKey, value, source: 'manual' });
      }
    }
    toast('Gespeichert');
    render();
  },
  async 'save-goal'() {
    const g = parseNum(document.getElementById('goal').value);
    if (!g || Number.isNaN(g) || g < 1 || !Number.isInteger(g)) return toast('Ziel ungültig');
    await setSetting('stepGoal', g);
    toast('Ziel gespeichert');
    render();
  },
  'export-json'() {
    const data = { app: 'fitness', schema: 1, exportedAt: new Date().toISOString(), data: {
      exercises: S.exercises, workouts: S.workouts, sets: S.sets, dailyValues: S.dailyValues, templates: S.templates,
      meals: S.meals, foods: S.foods, savedMeals: S.savedMeals,
      settings: Object.entries(S.settings).map(([key, value]) => ({ key, value })),
    } };
    shareFile(`fitness-backup-${todayKey()}.json`, JSON.stringify(data, null, 1), 'application/json')
      .then(async (ok) => { if (ok) { await setSetting('lastBackup', Date.now()); render(); } });
  },
  'export-csv'() {
    const rows = [['Datum', 'Übung', 'Muskelgruppe', 'Satz', 'Gewicht (kg)', 'Wiederholungen']];
    const ws = [...S.workouts].sort((a, b) => a.startedAt - b.startedAt);
    for (const w of ws) {
      for (const eid of w.exerciseIds || []) {
        const e = byId('exercises', eid);
        setsOf(w.id, eid).forEach((s, i) => rows.push([w.date, e?.name ?? '', e?.muscleGroup ?? '', i + 1, fmtNum(s.weight), s.reps]));
      }
    }
    const csv = '﻿' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    shareFile(`fitness-trainings-${todayKey()}.csv`, csv, 'text/csv');
  },
};

// Übung an ein laufendes Training oder eine Vorlage anhängen
async function addToTarget(kind, id, exerciseId) {
  const store = kind === 'template' ? 'templates' : 'workouts';
  const target = byId(store, id);
  target.exerciseIds = [...(target.exerciseIds || []), exerciseId];
  ui.picker = null;
  await save(store, target);
  render();
}

// ---------- Schritte aus dem Kurzbefehl ----------
// Erwartet pro Zeile ein Datum und eine Schrittzahl, z. B. „2026-11-29;5234“ oder „29.11.2026, 00:00;5.234“.
const MONTH_NAMES = { jan: 1, feb: 2, mär: 3, mar: 3, apr: 4, mai: 5, jun: 6, jul: 7, aug: 8, sep: 9, okt: 10, nov: 11, dez: 12 };

function parseStepsLine(line) {
  let date = null;
  let rest = line;
  let m;
  if ((m = line.match(/(\d{4})-(\d{2})-(\d{2})(T[\d:.]+([+-]\d{2}:?\d{2}|Z)?)?/))) {
    date = `${m[1]}-${m[2]}-${m[3]}`;
  } else if ((m = line.match(/(\d{1,2})\.(\d{1,2})\.(\d{2,4})/))) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    date = `${y}-${pad(m[2])}-${pad(m[1])}`;
  } else if ((m = line.match(/(\d{1,2})\.?\s+([A-Za-zÄÖÜäöü]{3,})\.?\s+(\d{4})/))) {
    const mon = MONTH_NAMES[m[2].slice(0, 3).toLowerCase()];
    if (mon) date = `${m[3]}-${pad(mon)}-${pad(m[1])}`;
  }
  if (!date || !m) return null;
  rest = line.includes(';') ? line.slice(line.indexOf(';') + 1) : line.replace(m[0], '').replace(/\d{1,2}:\d{2}(:\d{2})?/g, '');
  const nums = rest.match(/\d[\d.,]*/g);
  if (!nums) return null;
  let raw = nums[nums.length - 1].replace(/[.,]$/, '');
  raw = /^\d{1,3}([.,]\d{3})+$/.test(raw) ? raw.replace(/[.,]/g, '') : raw.replace(',', '.');
  const steps = Math.round(Number(raw));
  if (!Number.isFinite(steps) || steps < 0 || steps > 200000) return null;
  return { date, steps };
}

function parseSteps(text) {
  // Einfacher Kurzbefehl: nur eine Zahl (z. B. „5234“ oder „5.234“) = Schritte von heute
  const only = text.trim().match(/^(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)(\s*[A-Za-zÄÖÜäöü.]+)?$/i);
  if (only) {
    const raw = /^\d{1,3}([.,]\d{3})+$/.test(only[1]) ? only[1].replace(/[.,]/g, '') : only[1].replace(',', '.');
    const steps = Math.round(Number(raw));
    return Number.isFinite(steps) && steps <= 200000 ? [{ date: todayKey(), steps, single: true }] : [];
  }
  const byDate = new Map();
  for (const line of text.split(/\r?\n/)) {
    const r = line.trim() && parseStepsLine(line.trim());
    if (r && r.date <= todayKey()) byDate.set(r.date, (byDate.get(r.date) || 0) + r.steps);
  }
  return [...byDate.entries()].map(([date, steps]) => ({ date, steps })).sort((a, b) => a.date.localeCompare(b.date));
}

async function importSteps(text) {
  localStorage.removeItem('awaitPaste');
  const entries = parseSteps(text || '');
  if (!entries.length) {
    ui.pasteBox = true;
    render();
    const box = document.getElementById('paste-steps');
    if (box && text) box.value = text.slice(0, 500);
    return toast('Keine Schritte erkannt – Kurzbefehl zuerst ausführen');
  }
  // 0 Schritte heißt fast immer: Kurzbefehle darf Health nicht lesen (iOS liefert dann still keine Daten).
  if (entries.every((e) => e.steps === 0)) {
    alert(`In der Zwischenablage steht: „${String(text).trim().slice(0, 80)}“ – also 0 Schritte.\n\n1. Kurzbefehl jetzt erneut ausführen (die Zwischenablage enthält sonst noch den alten Wert).\n2. Kommt wieder 0: Health-App → Profilbild → Apps → Kurzbefehle → „Schritte“ einschalten.`);
    return;
  }
  let todo = entries;
  if (!entries[0].single) {
    // Mehrere Tage (Monats-Kurzbefehl): nur aktueller Monat, nicht in der Zukunft, nur Tage ohne Wert
    const month = todayKey().slice(0, 7);
    const isEmpty = (date) => {
      const v = S.dailyValues.find((x) => x.date === date && x.metricKey === 'steps');
      return !v || v.source === 'placeholder';
    };
    todo = entries.filter((e) => e.date.startsWith(month) && e.date <= todayKey() && isEmpty(e.date));
    if (!todo.length) {
      render();
      return toast('Schon aktuell – alle Tage haben einen Wert');
    }
  }
  for (const { date, steps } of todo) {
    await save('dailyValues', { date, metricKey: 'steps', value: steps, source: 'shortcut' });
  }
  await setSetting('lastStepsImport', Date.now());
  ui.pasteBox = false;
  toast(`Schritte für ${todo.length} ${todo.length === 1 ? 'Tag' : 'Tage'} übernommen`);
  render();
}

async function shareFile(name, text, type) {
  const file = new File([text], name, { type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (err) {
      if (err.name === 'AbortError') return false;
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return true;
}

async function importBackup(file) {
  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    return toast('Datei ist kein gültiges Backup');
  }
  const d = parsed?.data;
  if (parsed?.app !== 'fitness' || !d || !['exercises', 'workouts', 'sets', 'dailyValues'].every((k) => Array.isArray(d[k]))) {
    return toast('Datei ist kein gültiges Backup');
  }
  const when = parsed.exportedAt ? new Date(parsed.exportedAt).toLocaleString('de-DE') : 'unbekannt';
  if (!confirm(`Backup vom ${when} mit ${d.workouts.length} Trainings laden?\n\nAlle aktuellen Daten in der App werden dadurch ersetzt.`)) return;
  await db.replaceAll({ ...d, settings: Array.isArray(d.settings) ? d.settings : [], templates: Array.isArray(d.templates) ? d.templates : [] });
  await load();
  toast('Backup wiederhergestellt');
  render();
}

// ---------- Ereignisse ----------
document.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-action]');
  if (!el) return;
  const fn = actions[el.dataset.action];
  if (!fn) return;
  ev.preventDefault();
  try {
    await fn(el);
  } catch (err) {
    console.error(err);
    toast('Fehler: ' + err.message);
  }
});

document.addEventListener('input', (ev) => {
  const id = ev.target.id;
  if (id === 'food-search') {
    const q = ev.target.value.trim().toLowerCase();
    document.querySelectorAll('.food-list .item').forEach((b) => { b.hidden = !b.dataset.name.includes(q); });
    document.querySelectorAll('.food-group').forEach((g) => { g.hidden = !g.querySelector('.item:not([hidden])'); });
    const none = document.querySelector('.no-hits');
    if (none) none.hidden = !!document.querySelector('.food-list .item:not([hidden])');
  }
  if (id === 'f-grams') {
    const f = foodById(ui.foodPick);
    const g = parseNum(ev.target.value);
    document.getElementById('f-preview').textContent = f && g > 0 ? previewText(scaleFood(f, g)) : '–';
  }
  if (id === 'p-factor') {
    const sm = byId('savedMeals', ui.mealPick);
    const f = parseNum(ev.target.value);
    document.getElementById('p-preview').textContent = sm && f > 0 ? previewText(sumMacros(scaleItems(sm.items, f))) : '–';
  }
  if (document.getElementById('manual') && ['n-protein', 'n-carbs', 'n-fat', 'n-grams'].includes(id)) {
    updateManualPreview();
  } else if (id === 'n-protein' || id === 'n-carbs' || id === 'n-fat') {
    const v = {};
    for (const k of MACROS) v[k.key] = parseNum(document.getElementById(`n-${k.key}`).value) || 0;
    const out = document.getElementById('n-kcal');
    out.textContent = `= ${fmtKcal(kcalOf(v))}${out.dataset.suffix || ''}`;
  }
  if (ev.target.id === 'picker-search') {
    const q = ev.target.value.trim().toLowerCase();
    document.querySelectorAll('.pick-item').forEach((b) => { b.hidden = !b.dataset.name.includes(q); });
    document.querySelectorAll('.pick-group').forEach((g) => { g.hidden = !g.querySelector('.pick-item:not([hidden])'); });
  }
});

document.addEventListener('change', (ev) => {
  if (ev.target.id === 'import-file' && ev.target.files[0]) {
    importBackup(ev.target.files[0]);
    ev.target.value = '';
  }
});

// Beim Antippen eines Zahlenfelds den Inhalt markieren, damit man direkt überschreiben kann.
document.addEventListener('focusin', (ev) => {
  if (ev.target.matches('input[inputmode]')) setTimeout(() => ev.target.select(), 0);
});

// Ein nachgetragenes Training ohne Sätze wird beim Verlassen wieder entfernt.
window.addEventListener('hashchange', async (ev) => {
  ui.picker = null;
  ui.startSheet = false;
  ui.pasteBox = false;
  ui.addMode = null;
  ui.foodPick = null;
  ui.mealPick = null;
  // Eine Mahlzeit ohne Einträge verschwindet, sobald man sie verlässt.
  for (const m of S.meals.filter((x) => !x.items.length && !location.hash.includes(x.id))) await remove('meals', m);
  const left = new URL(ev.oldURL).hash.match(/^#\/workout\/(.+)$/);
  const w = left && byId('workouts', decodeURIComponent(left[1]));
  if (w && w.endedAt && !location.hash.startsWith(`#/workout/${w.id}`)) {
    if (!setsOf(w.id).length) {
      await remove('workouts', w);
    } else if ((w.exerciseIds || []).some((eid) => !setsOf(w.id, eid).length)) {
      w.exerciseIds = w.exerciseIds.filter((eid) => setsOf(w.id, eid).length);
      await save('workouts', w);
    }
  }
  render();
});

// Nach dem Start des Kurzbefehls 10 Minuten lang „Jetzt einsetzen“ als Hauptknopf zeigen.
function awaitingPaste() {
  return Date.now() - Number(localStorage.getItem('awaitPaste') || 0) < 10 * 60 * 1000;
}

// ---------- Pausentimer ----------
// Nach jedem gespeicherten Satz im laufenden Training startet eine Pause.
// Die Länge hängt von der Muskelgruppe der Übung ab (Sekunden):
const REST_BY_GROUP = { Beine: 180, Rücken: 150, Brust: 150 };
const REST_DEFAULT = 120;
const restSeconds = (exerciseId) => REST_BY_GROUP[byId('exercises', exerciseId)?.muscleGroup] ?? REST_DEFAULT;
const fmtDuration = (sec) => `${Math.floor(sec / 60)}:${pad(sec % 60)}`;
// Ende und Länge werden gespeichert, damit der Timer auch nach App-Wechsel stimmt.
let restTick = null;
let audioCtx = null;

function startRest(workoutId, exerciseId) {
  const sec = restSeconds(exerciseId);
  localStorage.setItem('restEnd', String(Date.now() + sec * 1000));
  localStorage.setItem('restTotal', String(sec));
  localStorage.setItem('restWorkout', workoutId);
  unlockAudio();
  updateRest();
}

function stopRest() {
  localStorage.removeItem('restEnd');
  localStorage.removeItem('restTotal');
  localStorage.removeItem('restWorkout');
  updateRest();
}

function updateRest() {
  const bar = document.getElementById('rest');
  const end = Number(localStorage.getItem('restEnd') || 0);
  const workoutId = localStorage.getItem('restWorkout');
  const w = workoutId && byId('workouts', workoutId);
  const left = Math.ceil((end - Date.now()) / 1000);
  if (!end || left <= 0 || !w || w.endedAt) {
    clearInterval(restTick);
    restTick = null;
    bar.hidden = true;
    document.body.classList.remove('rest-on');
    if (end) {
      localStorage.removeItem('restEnd');
      localStorage.removeItem('restTotal');
      localStorage.removeItem('restWorkout');
      // Nur melden, wenn die Pause gerade eben abgelaufen ist (nicht nach langer Abwesenheit)
      if (w && !w.endedAt && left > -5) { beep(); toast('Pause vorbei – nächster Satz'); }
    }
    return;
  }
  bar.hidden = false;
  document.body.classList.add('rest-on');
  bar.querySelector('.rest-info').href = `#/workout/${w.id}`;
  const total = Number(localStorage.getItem('restTotal')) || REST_DEFAULT;
  bar.querySelector('.rest-time').textContent = fmtDuration(left);
  bar.querySelector('.rest-fill').style.width = `${Math.min(100, ((end - Date.now()) / (total * 1000)) * 100)}%`;
  if (!restTick) restTick = setInterval(updateRest, 250);
}

// iOS spielt Töne nur ab, wenn sie vorher durch einen Tipp freigeschaltet wurden.
function unlockAudio() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch {
    audioCtx = null;
  }
}

// Zwei kurze, leise Töne am Ende der Pause
function beep() {
  if (!audioCtx) return;
  try {
    const t = audioCtx.currentTime;
    for (const d of [0, 0.25]) {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.frequency.value = 880;
      o.connect(g);
      g.connect(audioCtx.destination);
      g.gain.setValueAtTime(0.0001, t + d);
      g.gain.exponentialRampToValueAtTime(0.3, t + d + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.18);
      o.start(t + d);
      o.stop(t + d + 0.2);
    }
  } catch {
    // Ton ist nur ein Extra – ohne Ton geht es auch.
  }
}

// Zurück aus der Kurzbefehle-App: Ansicht auffrischen, damit „Jetzt einsetzen“ erscheint.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { render(); updateRest(); }
});

// ---------- Start ----------
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
if (navigator.storage?.persist) navigator.storage.persist();

load().then(() => { sessionStorage.removeItem('reloaded'); render(); updateRest(); }).catch((err) => {
  // Direkt nach einem Update können kurz alte und neue Dateien gemischt sein – einmal neu laden hilft.
  if (!sessionStorage.getItem('reloaded')) {
    sessionStorage.setItem('reloaded', '1');
    location.reload();
    return;
  }
  app.innerHTML = `<h1>Fehler</h1><p>Die Daten konnten nicht geladen werden: ${esc(err.message)}</p>`;
});
