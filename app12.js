'use strict';
// CHAD v12 · the journal: state, validation, the v11 -> v12 migration, persistence, reversible changes, the big
// "left today" line, favourites, the editable card, Ask AI (Snap + Say), barcodes, AI settings and the offline shell.
// Screens are drawn by quest12.js, Gym mode by gym11.js, the add-food sheet by builder11.js; navigation, sheets and
// toasts live in ux12.js.
(() => {
  const KEY = 'dream:journal', SHELL = 'dream-shell-v1', BACKUP = 'dream:journal-backup', APP_VERSION = 12;
  const $ = id => document.getElementById(id);
  const M = () => window.CHADMotion;
  const oneDecimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }), integer = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
  const fmt = value => oneDecimal.format(value);
  const whole = value => integer.format(Math.round(value));
  const dayKey = CHADQuest.dayKey;
  const valid = (n, min, max) => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;
  const defaults = () => ({ schemaVersion: 5, journeyStartDate: dayKey(), phaseMode: 'custom', target: 2000, proteinGoal: 150, carbsGoal: 200, fatGoal: 67, entries: [] });
  let state = defaults();
  let storageReadable = true, celebrationTimer, messageTimer, detailsOpen = false;
  let currentDay = dayKey(), observedToday = dayKey(), currentBlock, shownDay = null, turned = false;
  const selectedKey = () => CHADUX?.dateKey() || dayKey();
  // The meal a plain entry is filed under (there is no breakfast in the plan): lunch until the gym window, then dinner.
  const defaultMeal = () => { const block = CHADUX?.timeBlock() || 'midday', hour = CHADUX?.hourNow() ?? 12; return block === 'morning' || block === 'midday' ? 'Lunch' : hour < 21 ? 'Dinner' : 'Snacks'; };
  const glyph = (name, size, fallback) => window.CHADIcons?.icon(name, size) || fallback || '';
  const newId = (n = 0) => `${Date.now()}-${n}-${Math.random().toString(36).slice(2)}`;
  function node(tag, className, text) { const element = document.createElement(tag); if (className) element.className = className; if (text !== undefined) element.textContent = text; return element; }
  function message(text, error = false) {
    const m = $('message');
    m.hidden = true; m.textContent = text; m.classList.toggle('error', error); void m.offsetWidth; m.hidden = false;
    clearTimeout(messageTimer); if (text) messageTimer = setTimeout(() => { m.textContent = ''; }, error ? 6000 : 3200);
  }
  function celebrate(text) {
    const c = $('celebration');
    if (!text) { clearTimeout(celebrationTimer); c.hidden = true; return; }
    c.hidden = true; c.textContent = text; void c.offsetWidth; c.hidden = false;
    clearTimeout(celebrationTimer); celebrationTimer = setTimeout(() => { c.hidden = true; }, 3800);
  }
  // Numbers count up when you act on a day; another day's numbers simply appear with its page.
  const num = (id, value, from) => { if (M()) M().count($(id), value, { format: whole, from, instant: turned }); else $(id).textContent = whole(value); };
  const local = {
    get: k => { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
    set: (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); return true; } catch { return false; } }
  };

  /* ---- Reading and backing up earlier Dream journal formats ---- */
  function migrate(raw, parsed) {
    if (!raw || parsed.appVersion === APP_VERSION) return;
    try { if (!localStorage.getItem(BACKUP)) localStorage.setItem(BACKUP, raw); } catch { /* the backup is best effort; the journal itself is never touched here */ }
  }
  function read() {
    try {
      const raw = localStorage.getItem(KEY);
      storageReadable = true;
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || !valid(parsed.target, 1, 50000) || !Array.isArray(parsed.entries)) throw new Error();
      const ids = new Set();
      const entries = parsed.entries.filter(e => e && typeof e.id === 'string' && !ids.has(e.id) && ids.add(e.id) && typeof e.name === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.day) && valid(e.kcal, 1, 50000) && valid(e.protein, 0, 5000) && ['carbs', 'fat'].every(k => e[k] === undefined || valid(e[k], 0, 5000)));
      if (entries.length !== parsed.entries.length || (parsed.proteinGoal !== undefined && !valid(parsed.proteinGoal, 1, 5000))) throw new Error();
      if (parsed.planned12 !== undefined && (!parsed.planned12 || typeof parsed.planned12 !== 'object' || Array.isArray(parsed.planned12) || Object.entries(parsed.planned12).some(([key, items]) => !CHADUX.validDate(key) || !Array.isArray(items) || items.some(p => !validPlanned(p))))) throw new Error();
      if (parsed.goto12 !== undefined && !validGoto(parsed.goto12)) throw new Error();
      migrate(raw, parsed);
      // Journals from before schema 5 (v4) keep the XP and goals they had, as v5-v10 did.
      const prior = parsed.legacyRewards || (parsed.schemaVersion !== 5 ? { xp: RECGame.derive(parsed, dayKey()).xp } : null);
      state = { ...parsed, journeyStartDate: CHADUX.validDate(parsed.journeyStartDate) ? parsed.journeyStartDate : CHADUX.defaultJourneyStart, legacyRewards: prior, legacyGoals: parsed.legacyGoals || (parsed.schemaVersion !== 5 ? { target: parsed.target, proteinGoal: parsed.proteinGoal, carbsGoal: parsed.carbsGoal, fatGoal: parsed.fatGoal } : undefined), schemaVersion: 5, target: parsed.target, proteinGoal: parsed.proteinGoal ?? 150, carbsGoal: parsed.carbsGoal ?? 200, fatGoal: parsed.fatGoal ?? 67, entries };
    } catch { storageReadable = false; message('Saved data could not be read. Saving is paused to protect it. Your existing data has not been replaced.', true); }
  }
  // Data first, decoration second: the journal is written before anything animates.
  function save(next) {
    if (!storageReadable) { M()?.clearMarks(); message('Saving is paused to protect unreadable saved data.', true); return false; }
    try { next = { ...next, schemaVersion: 5, appVersion: APP_VERSION }; localStorage.setItem(KEY, JSON.stringify(next)); }
    catch { M()?.clearMarks(); M()?.haptic('warn'); message('Could not save. Storage may be full or unavailable. Your entry has not been changed.', true); return false; }
    state = next; render(); M()?.flush();
    return true;
  }
  function totals(entries) { return entries.reduce((sum, e) => ({ kcal: sum.kcal + e.kcal, protein: sum.protein + e.protein, carbs: sum.carbs + (e.carbs || 0), fat: sum.fat + (e.fat || 0) }), { kcal: 0, protein: 0, carbs: 0, fat: 0 }); }

  /* ---- reversible changes ---- */
  // Which containers existed before a change, so its Undo can drop the ones it created: the exact journal comes back.
  const shape = (s, key) => ({ quests: s.questsV5 !== undefined, day: s.questsV5?.[key] !== undefined });
  // Some fields of one day; undefined removes a field. Every other field and day is kept as it is.
  function patchDay(s, key, patch, was) {
    const day = { ...s.questsV5?.[key] };
    for (const [k, v] of Object.entries(patch)) if (v === undefined) delete day[k]; else day[k] = v;
    const quests = { ...s.questsV5, [key]: day };
    if (was && !was.day && !Object.keys(day).length) delete quests[key];
    const next = { ...s, questsV5: quests };
    if (was && !was.quests && !Object.keys(quests).length) delete next.questsV5;
    return next;
  }
  // Entries go back exactly where they were.
  function restoreAt(entries, saved) { const out = entries.slice(); saved.slice().sort((a, b) => a.i - b.i).forEach(({ e, i }) => out.splice(Math.min(i, out.length), 0, e)); return out; }
  function assign(s, fields) { const next = { ...s }; for (const [k, v] of Object.entries(fields)) if (v === undefined) delete next[k]; else next[k] = v; return next; }
  // One reversible change. forward and backward map the journal at that moment to the next one and touch only their own
  // fields, so a later unrelated edit (another tab included) survives an Undo. Undo offers Redo, Redo offers Undo.
  // c.toaster shows the Undo somewhere other than the bottom toast (the builder keeps it inside its sheet).
  function change(c) {
    if (!save(c.forward(state))) return false;
    const day = c.day && c.day !== dayKey() ? ' · ' + CHADUX.dayLabel(c.day) : '', kind = c.kind || 'on', toast = c.toaster || CHADUX.toast;
    if (c.haptic !== false) M()?.haptic(kind === 'off' ? 'off' : 'on');
    c.onApply?.(); c.after?.();
    const done = () => toast(c.label + day, undo, { kind });
    const undo = () => { if (!save(c.backward(state))) return; c.after?.(); M()?.haptic('off'); toast('Undone' + day, redo, { kind: 'off', action: 'Redo' }); };
    const redo = () => { if (!save(c.forward(state))) return; c.after?.(); M()?.haptic(kind === 'off' ? 'off' : 'on'); done(); };
    done();
    return true;
  }
  function logEntries(list, label) {
    const ids = new Set(list.map(e => e.id));
    return change({ label, positive: true, day: list[0].day, haptic: false,
      forward: s => ({ ...s, entries: [...s.entries.filter(e => !ids.has(e.id)), ...list] }),
      backward: s => ({ ...s, entries: s.entries.filter(e => !ids.has(e.id)) }) });
  }
  // Optional, additive day map. Missing means an older journal with no planned foods.
  const planned = (s, key) => s.planned12?.[key] || [];
  function withPlanned(s, key, items) {
    const days = { ...s.planned12 };
    if (items.length) days[key] = items; else delete days[key];
    const next = { ...s };
    if (Object.keys(days).length) next.planned12 = days; else delete next.planned12;
    return next;
  }
  const validPlanned = p => p && typeof p.id === 'string' && typeof p.name === 'string' && p.name.trim() && valid(p.kcal, 1, 50000) && valid(p.p, 0, 5000) && ['c', 'f'].every(k => p[k] === undefined || valid(p[k], 0, 5000)) && typeof p.at === 'string' && Number.isFinite(Date.parse(p.at));
  function planFood(food, key = selectedKey()) {
    const item = { id: newId(), name: String(food.name || '').trim().slice(0, 80), kcal: food.kcal, p: food.protein, c: food.carbs ?? 0, f: food.fat ?? 0, at: new Date().toISOString() };
    if (!CHADUX.validDate(key) || !validPlanned(item)) return false;
    return change({ label: 'Planned for later', day: key,
      forward: s => withPlanned(s, key, [...planned(s, key).filter(p => p.id !== item.id), item]),
      backward: s => withPlanned(s, key, planned(s, key).filter(p => p.id !== item.id)) });
  }
  function takePlanned(item, key, log) {
    const index = planned(state, key).findIndex(p => p.id === item.id);
    if (index < 0) return false;
    const entry = { id: 'food-' + newId(), day: key, name: item.name, kcal: item.kcal, protein: item.p, carbs: item.c ?? 0, fat: item.f ?? 0, at: new Date().toISOString(), meal: defaultMeal(), source: 'manual' };
    return change({ label: log ? item.name + ' · ' + whole(item.kcal) + ' kcal' : 'Planned food removed', day: key, kind: log ? 'on' : 'off',
      forward: s => ({ ...withPlanned(s, key, planned(s, key).filter(p => p.id !== item.id)), entries: log ? [...s.entries.filter(e => e.id !== entry.id), entry] : s.entries }),
      backward: s => { const items = planned(s, key).filter(p => p.id !== item.id); items.splice(Math.min(index, items.length), 0, item); return { ...withPlanned(s, key, items), entries: log ? s.entries.filter(e => e.id !== entry.id) : s.entries }; } });
  }
  function renderPlanned() {
    // Plans belong to their day: a past day's leftovers stay stored but are not offered any more.
    const section = $('planned12'), list = $('planned12-list'), key = currentDay, items = key < dayKey() ? [] : planned(state, key);
    section.hidden = !items.length;
    $('planned12-title').textContent = key === dayKey() ? 'Planned today' : 'Planned food';
    list.replaceChildren();
    for (const item of items) {
      const row = node('li', 'ch-planned__row'), text = node('span', 'ch-planned__text'), tick = node('button', 'ch-planned__tick');
      row.dataset.planned = item.id; row.tabIndex = 0; row.setAttribute('aria-label', item.name + '. Hold or press Enter to manage');
      text.append(node('b', '', item.name), node('small', '', whole(item.kcal) + ' kcal · ' + fmt(item.p) + ' g P'));
      tick.type = 'button'; tick.innerHTML = glyph('check', 20); tick.setAttribute('aria-label', 'Log ' + item.name); tick.onclick = () => takePlanned(item, key, true);
      const manage = () => { const remove = node('button', 'ch-btn ch-btn--block ch-link--danger', 'Remove planned food'); remove.type = 'button'; remove.id = 'planned12-remove'; remove.onclick = () => { if (takePlanned(item, key, false)) CHADUX.closeSheets(); }; CHADUX.detail(item.name, [node('p', 'ch-hint', whole(item.kcal) + ' kcal · ' + fmt(item.p) + ' g protein'), remove]); };
      CHADQuest.longPress(row, manage);
      row.onkeydown = e => { if (e.target === row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); manage(); } };
      row.append(text, tick); list.append(row);
    }
  }
  /* ---- Go-tos: the day's tick-off meal list, first in the meal area. The template recurs every day; a tick is an
     ordinary entry for that day tagged with the go-to's id, so totals, Recently eaten and Undo work as for any food.
     journal.goto12 exists only once the list is edited; until then the default below is used (journals stay as
     they were). Items sharing a group are "pick one": logging one hides the others until it is un-ticked. ---- */
  const GOTO_DEFAULT = [];
  const GOTO_MEALS = ['Lunch', 'Dinner', 'Snacks', 'Breakfast'];
  const validGoto = g => g && typeof g === 'object' && !Array.isArray(g) && Array.isArray(g.items) && g.items.length <= 30 && new Set(g.items.map(i => i?.id)).size === g.items.length && g.items.every(i => i && typeof i.id === 'string' && typeof i.name === 'string' && i.name.trim() && i.name.length <= 80 && valid(i.kcal, 1, 50000) && valid(i.p, 0, 5000) && ['c', 'f'].every(k => i[k] === undefined || valid(i[k], 0, 5000)) && (i.when === undefined || (typeof i.when === 'string' && i.when.length <= 40)) && (i.meal === undefined || GOTO_MEALS.includes(i.meal)) && (i.group === undefined || typeof i.group === 'string') && (i.under === undefined || valid(i.under, 1, 5000)));
  const gotoItems = s => (validGoto(s.goto12) ? s.goto12.items : GOTO_DEFAULT);
  const gotoEntry = (s, key, id) => s.entries.find(e => e.day === key && e.goto === id);
  // The list as rows: a lone item, or a pick-one group of consecutive items.
  function gotoSlots(items) {
    const out = [];
    for (const item of items) { const last = out[out.length - 1]; if (item.group && last?.group === item.group) last.items.push(item); else out.push({ group: item.group, items: [item] }); }
    return out;
  }
  let gotoTap = { id: '', t: 0 };
  function tickGoto(item, key, e) {
    const t = e?.timeStamp || 0;
    if (gotoTap.id === item.id && t && t >= gotoTap.t && t - gotoTap.t < 400) return false;   // a fast second tap is a slip
    gotoTap = { id: item.id, t };
    const had = gotoEntry(state, key, item.id);
    if (had) {
      const index = state.entries.indexOf(had);
      return change({ label: item.name + ' un-ticked', day: key, kind: 'off',
        forward: s => ({ ...s, entries: s.entries.filter(x => x.id !== had.id) }),
        backward: s => ({ ...s, entries: s.entries.some(x => x.id === had.id) ? s.entries : restoreAt(s.entries, [{ e: had, i: index }]) }) });
    }
    if (item.group && gotoItems(state).some(o => o.group === item.group && gotoEntry(state, key, o.id))) return false;   // one per group
    const entry = { id: 'goto-' + newId(), day: key, name: item.name, kcal: item.kcal, protein: item.p, carbs: item.c ?? 0, fat: item.f ?? 0, at: new Date().toISOString(), meal: item.meal || defaultMeal(), source: 'goto', goto: item.id };
    M()?.mark(`#goto12 [data-goto="${item.id}"]`, 'just-on');
    return change({ label: item.name + ' · ' + whole(item.kcal) + ' kcal', day: key,
      forward: s => ({ ...s, entries: [...s.entries.filter(x => x.id !== entry.id), entry] }),
      backward: s => ({ ...s, entries: s.entries.filter(x => x.id !== entry.id) }) });
  }
  // Template edits are reversible too; logged food is never touched by them.
  function setGoto(items, label) {
    const before = state.goto12;
    return change({ label, kind: 'save', forward: s => ({ ...s, goto12: { items } }), backward: s => assign(s, { goto12: before }) });
  }
  function editGoto(item) {
    const items = gotoItems(state), index = items.findIndex(i => i.id === item.id), form = node('form', 'ch-goto__form');
    const field = (label, name, value, type = 'number') => { const l = node('label', 'ch-field'), input = node('input'); input.name = name; input.id = 'goto-edit-' + name; input.type = type; input.value = value ?? ''; if (type === 'number') { input.inputMode = 'decimal'; input.min = '0'; input.step = 'any'; } else input.maxLength = name === 'when' ? 40 : 80; l.append(node('span', '', label), input); return l; };
    form.append(field('Name', 'name', item.name, 'text'), field('Time', 'when', item.when, 'text'), field('kcal', 'kcal', item.kcal), field('Protein g', 'p', item.p), field('Carbs g', 'c', item.c ?? 0), field('Fat g', 'f', item.f ?? 0));
    const btn = (text, cls, id, fn) => { const b = node('button', 'ch-btn ch-btn--block ' + cls, text); b.type = 'button'; b.id = id; b.onclick = fn; return b; };
    const saveB = btn('Save', 'ch-btn--primary', 'goto-edit-save', () => {
      const v = Object.fromEntries(new FormData(form)), next = { ...item, name: String(v.name || '').trim().slice(0, 80), when: String(v.when || '').trim().slice(0, 40), kcal: Number(v.kcal), p: Number(v.p), c: Number(v.c), f: Number(v.f) };
      if (!next.when) delete next.when;
      const list = index < 0 ? [...items, next] : items.map(i => (i.id === item.id ? next : i));
      if (!validGoto({ items: list })) { message('Check the name and numbers (kcal at least 1).', true); return; }
      CHADUX.closeSheets(); setGoto(list, 'Go-to saved');
    });
    const up = btn('Move up', '', 'goto-edit-up', () => { if (index < 1) return; const list = items.slice(); [list[index - 1], list[index]] = [list[index], list[index - 1]]; CHADUX.closeSheets(); setGoto(list, 'Go-to moved'); });
    up.disabled = index < 1;
    const remove = btn('Remove from go-tos', 'ch-link--danger', 'goto-edit-remove', () => { CHADUX.closeSheets(); setGoto(items.filter(i => i.id !== item.id), 'Go-to removed'); });
    const nodes = index < 0 ? [form, saveB] : [form, saveB, up, remove];
    if (index >= 0 && state.goto12) nodes.push(btn('Clear go-to list', '', 'goto-edit-reset', () => { CHADUX.closeSheets(); const before = state.goto12; change({ label: 'Go-tos reset', kind: 'save', forward: s => assign(s, { goto12: undefined }), backward: s => assign(s, { goto12: before }) }); }));
    CHADUX.detail(index < 0 ? 'Add go-to' : 'Edit go-to', nodes);
  }
  $('goto12-add').onclick = () => editGoto({ id: newId(), name: '', meal: defaultMeal() });
  function renderGoto() {
    const section = $('goto12'), list = $('goto12-list'), key = currentDay, items = gotoItems(state), slots = gotoSlots(items);
    if (!section) return;
    $('goto12-add').disabled = items.length >= 30;
    const ticked = items.map(i => gotoEntry(state, key, i.id)).filter(Boolean), sum = totals(ticked);
    const doneSlots = slots.filter(sl => sl.items.some(i => gotoEntry(state, key, i.id))).length;
    $('goto12-sum').textContent = doneSlots + ' of ' + slots.length + ' done · ' + whole(sum.kcal) + ' kcal · ' + whole(sum.protein) + ' g P';
    const dayProtein = state.entries.filter(e => e.day === key).reduce((n, e) => n + e.protein, 0);
    list.replaceChildren();
    for (const sl of slots) {
      const picked = sl.group ? sl.items.find(i => gotoEntry(state, key, i.id)) : null;
      if (sl.group) {
        const h = node('li', 'ch-goto__group', (sl.items[0].when ? sl.items[0].when + ' · ' : '') + (picked ? 'picked' : 'pick one'));
        h.setAttribute('aria-hidden', 'true'); list.append(h);
      }
      for (const item of sl.items) {
        if (picked && picked !== item) continue;   // the rest of a pick-one group collapses until it is un-ticked
        const on = !!gotoEntry(state, key, item.id), li = node('li', 'ch-goto__item'), b = node('button', 'ch-goto__row' + (on ? ' is-done' : '')), text = node('span', 'ch-goto__text'), tick = node('span', 'ch-goto__tick');
        b.type = 'button'; b.dataset.goto = item.id; b.setAttribute('aria-pressed', String(on));
        const meta = [sl.group ? '' : item.when, whole(item.kcal) + ' kcal', whole(item.p) + ' g P'].filter(Boolean).join(' · ');
        text.append(node('b', '', item.name), node('small', '', meta));
        if (item.under) {
          const have = dayProtein - (on ? item.p : 0), hint = node('small', 'ch-goto__hint' + (have < item.under ? ' is-go' : ''), have < item.under ? 'You’re at ' + whole(have) + ' g — have it' : 'Skip — you’re at ' + whole(have) + ' g');
          hint.dataset.gotoHint = have < item.under ? 'have' : 'skip'; text.append(hint);
        }
        tick.setAttribute('aria-hidden', 'true'); tick.innerHTML = glyph('check', 20);
        b.setAttribute('aria-label', (on ? 'Done: ' : 'Tick off ') + item.name + ', ' + whole(item.kcal) + ' kcal, ' + whole(item.p) + ' g protein' + (on ? '. Tap to un-tick' : '') + '. Hold to edit');
        b.onclick = e => tickGoto(item, key, e);
        CHADQuest.longPress?.(b, () => editGoto(item));
        b.append(text, tick); li.append(b); list.append(li);
      }
    }
  }
  // Merge backups, keeping existing values and IDs on conflicts. Device settings never enter this path.
  function importBackup(raw) {
    const incoming = raw?.journal;
    const safeObject = v => v && typeof v === 'object' && !Array.isArray(v) && Object.entries(v).every(([k, x]) => !['__proto__', 'constructor', 'prototype'].includes(k) && (x === null || typeof x !== 'object' || (Array.isArray(x) ? x.every(y => y === null || typeof y !== 'object' || safeObject(y)) : safeObject(x))));
    if (!safeObject(incoming) || !valid(incoming.target, 1, 50000) || !Array.isArray(incoming.entries) || incoming.entries.some(e => !e || typeof e.id !== 'string' || typeof e.name !== 'string' || !CHADUX.validDate(e.day) || !valid(e.kcal, 1, 50000) || !valid(e.protein, 0, 5000) || ['carbs', 'fat'].some(k => e[k] !== undefined && !valid(e[k], 0, 5000))) || (incoming.planned12 !== undefined && (!safeObject(incoming.planned12) || Object.entries(incoming.planned12).some(([key, items]) => !CHADUX.validDate(key) || !Array.isArray(items) || items.some(p => !validPlanned(p))))) || (incoming.goto12 !== undefined && !validGoto(incoming.goto12))) throw Error('Invalid journal backup. Nothing was changed.');
    const merge = (a, b) => {
      if (Array.isArray(a) && Array.isArray(b)) { const out = a.slice(); for (const v of b) if (!out.some(x => v?.id ? x?.id === v.id : JSON.stringify(x) === JSON.stringify(v))) out.push(v); return out; }
      if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) { const out = { ...a }; for (const k of Object.keys(b)) out[k] = k in a ? merge(a[k], b[k]) : b[k]; return out; }
      return a;
    };
    const before = state, after = merge(state, incoming);
    return change({ label: 'Backup imported', kind: 'save', forward: () => after, backward: () => before });
  }
  function add(name, kcal, protein, extras = {}) {
    const entry = { id: newId(), day: selectedKey(), name: String(name || '').trim().slice(0, 80), kcal, protein, carbs: 0, fat: 0, meal: defaultMeal(), ...extras };
    M()?.mark(`#recent12 [data-entry="${entry.id}"]`, 'just-on');
    if (!logEntries([entry], `${entry.name || 'Entry'} · ${whole(kcal)} kcal`)) return false;
    M()?.haptic('on');
    return true;
  }
  // A favourite: one tap logs one more on the day in view (a second pouch is a second entry). Undo takes it back.
  function logFavourite(fav, key = selectedKey()) {
    const [kcal, protein, carbs, fat] = fav.macros, entry = { id: 'fav-' + fav.id + '-' + newId(), day: key, name: fav.name, kcal, protein, carbs, fat, portion: fav.portion || '', meal: defaultMeal(), source: 'favourite', fav: fav.id };
    M()?.mark(`#quick [data-fav="${fav.id}"]`, 'just-on');
    if (!logEntries([entry], `${fav.short || fav.name} · ${whole(kcal)} kcal`)) return false;
    M()?.haptic('on');
    return true;
  }
  // Deleting is never final: Undo puts the entry back in its place, and a plan meal back in its slot.
  function removeEntry(e) {
    const index = state.entries.findIndex(x => x.id === e.id);
    if (index < 0) return false;
    const tier = e.planSlot ? state.questsV5?.[e.day]?.picks?.[e.planSlot] : undefined, was = shape(state, e.day);
    return change({ label: `${e.name || 'Entry'} deleted`, kind: 'off', day: e.day,
      forward: s => {
        const out = { ...s, entries: s.entries.filter(x => x.id !== e.id) };
        if (!tier) return out;
        const picks = { ...s.questsV5?.[e.day]?.picks }; delete picks[e.planSlot];
        return patchDay(out, e.day, { picks });
      },
      backward: s => {
        const out = { ...s, entries: restoreAt(s.entries.filter(x => x.id !== e.id), [{ e, i: index }]) };
        if (!tier || s.questsV5?.[e.day]?.picks?.[e.planSlot]) return out;
        return patchDay(out, e.day, { picks: { ...s.questsV5?.[e.day]?.picks, [e.planSlot]: tier } }, was);
      } });
  }
  let scanner = null, scannerSession = 0;

  /* ---- the screen ---- */
  // v12: the hero card (calories left, big, with its ring) and three small cards (protein, carbs, fat left, each with a
  // ring). A tap on the hero shows what was eaten instead, on all four, and a second tap goes back.
  const dial = (id, fraction) => {
    const d = $(id); if (!d) return;
    const p = Math.max(0, Math.min(1, fraction || 0)), fill = d.querySelector('.ch-dial__fill');
    d.style.setProperty('--p', p.toFixed(4)); d.classList.toggle('is-zero', !(p > 0)); d.classList.toggle('is-full', p >= 1);
    if (fill) fill.style.strokeDasharray = (p * 100).toFixed(2) + ' 100';     // pathLength 100: the arc is the fraction
  };
  function renderLeft(goals, t) {
    const target = goals.target ?? state.target, proteinGoal = goals.proteinGoal ?? state.proteinGoal, carbsGoal = goals.carbsGoal ?? state.carbsGoal ?? 150, fatGoal = goals.fatGoal ?? state.fatGoal ?? 45;
    const left = target - t.kcal, eaten = detailsOpen;
    num('remaining', eaten ? t.kcal : Math.abs(left));
    $('remaining-label').textContent = eaten ? 'Calories eaten' : left < 0 ? 'Calories over' : 'Calories left';
    $('calorie-left').classList.toggle('is-over', !eaten && left < 0);
    dial('kcal-dial', t.kcal / target); $('kcal-dial').classList.toggle('is-over', left < 0);
    $('phase-line').textContent = eaten ? `of ${whole(target)} kcal` : CHADQuest.phaseHint ? CHADQuest.phaseHint(state, currentDay) : '';
    const words = [];
    for (const [k, name, value, goal] of [['protein', 'Protein', t.protein, proteinGoal], ['carbs', 'Carbs', t.carbs, carbsGoal], ['fat', 'Fat', t.fat, fatGoal]]) {
      const rest = goal - value;
      num(k + '-left', eaten ? value : Math.abs(rest));
      $(k + '-left-label').textContent = name + (eaten ? ' eaten' : rest < 0 ? ' over' : ' left');
      dial(k + '-dial', value / goal);
      $(k + '-card').classList.toggle('is-over', !eaten && rest < 0);
      $(k + '-card').setAttribute('aria-label', `${name}: ${whole(value)} of ${whole(goal)} g eaten, ${whole(Math.abs(rest))} g ${rest < 0 ? 'over' : 'left'}`);
      words.push(`${whole(eaten ? value : Math.abs(rest))} g ${name.toLowerCase()} ${eaten ? 'eaten' : rest < 0 ? 'over' : 'left'}`);
    }
    $('left-line').setAttribute('aria-pressed', String(eaten));
    $('left-line').setAttribute('aria-label', (eaten ? `${whole(t.kcal)} of ${whole(target)} kcal eaten` : `${whole(Math.abs(left))} kcal ${left < 0 ? 'over' : 'left'} of ${whole(target)}`) + ', ' + words.join(', ') + '. ' + (eaten ? 'Show what is left' : 'Show what was eaten'));
  }
  function toggleDetails() { detailsOpen = !detailsOpen; M()?.haptic('tap'); render(); M()?.pulse($('left-line'), 'is-flipping', 420); }
  function render() {
    const focused = document.activeElement, view = focused?.closest?.('.view')?.id; let restore = [];
    if (focused?.dataset?.slot) restore = [`[data-slot="${focused.dataset.slot}"][data-tier="${focused.dataset.tier}"]`, `[data-meal-row="${focused.dataset.slot}"]`];
    else if (focused?.dataset?.mealRow) restore = [`[data-meal-row="${focused.dataset.mealRow}"]`];
    else if (focused?.dataset?.gymStart) restore = ['[data-gym-start]'];
    else if (focused?.dataset?.water !== undefined && focused?.classList?.contains('water-row')) restore = ['.water-row'];
    else if (focused?.dataset?.quest && view) restore = [`#${view} [data-quest="${focused.dataset.quest}"]`];
    else if (focused?.dataset?.exercise) restore = [`.training-level [data-exercise="${focused.dataset.exercise}"]`];
    else if (focused?.dataset?.fav) restore = [`#quick [data-fav="${focused.dataset.fav}"]`];
    else if (focused?.dataset?.addon) restore = [`#quick [data-addon="${focused.dataset.addon}"]`];
    else if (focused?.id === 'later-toggle') restore = ['#later-toggle'];
    currentDay = selectedKey(); observedToday = dayKey(); currentBlock = CHADUX?.timeBlock();
    turned = shownDay !== null && shownDay !== currentDay; shownDay = currentDay;
    const goals = CHADQuest.goals(state, currentDay), entries = state.entries.filter(e => e.day === currentDay);
    renderLeft(goals, totals(entries));
    CHADQuest.render(state, { save, change, showView, message, celebrate, refresh: render, patchDay, restoreAt, assign, shape, key: currentDay, logFavourite, defaultMeal });
    CHADUX?.render(state);
    renderGoto();
    renderPlanned();
    window.CHADScan12?.render();
    for (const selector of restore) { const target = document.querySelector(selector); if (target) { target.focus({ preventScroll: true }); break; } }
  }
  // Log again: one more of a food already in the journal, on the day in view (Undo takes it back).
  function logAgain(e) { return add(e.name, e.kcal, e.protein, { carbs: e.carbs || 0, fat: e.fat || 0, portion: e.portion || '', source: 'repeat' }); }
  function stopScanner() { scannerSession++; scanner?.stop(); scanner = null; $('barcode-video').hidden = true; $('stop-camera').hidden = true; }
  function showView(id) {
    stopScanner();
    CHADUX?.closeSheets();
    const before = document.querySelector('.view:not([hidden])')?.id;
    document.querySelectorAll('.view').forEach(v => v.hidden = v.id !== id);
    document.querySelectorAll('.tab').forEach(b => { b.classList.toggle('active', b.dataset.view === id); if (b.dataset.view === id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    CHADUX?.tab(id);
    if (before !== id) render();                                   // hidden tabs are not kept up to date: build this one now
    if (id === 'history') CHADQuest.paintCharts(before !== id);
    if (id === 'settings') { fillGoals(); aiStatus(); }
    window.scrollTo(0, 0);
    if (before && before !== id) { M()?.haptic('tap'); M()?.enter($(id)); }
  }
  document.querySelectorAll('.tab').forEach(b => b.onclick = () => showView(b.dataset.view));
  $('open-settings').onclick = () => showView('settings');
  $('close-settings').onclick = () => showView('today');
  $('left-line').onclick = toggleDetails;
  const presets = Object.fromEntries(CHADQuest.phases.map(([id, , , goals]) => [id, goals])), goalIds = ['daily-target', 'protein-goal', 'carbs-goal', 'fat-goal'];
  $('phase').onchange = () => { const p = presets[$('phase').value]; if (p) p.forEach((v, i) => $(goalIds[i]).value = v); };
  // Goals and Day 1 are reversible too: the toast puts the previous values back, Redo applies them again.
  $('settings-form').onsubmit = e => {
    e.preventDefault();
    const journeyStartDate = $('journey-start-date').value, mode = $('phase').value;
    if (!CHADUX.validDate(journeyStartDate)) return message('Choose a valid journey start date.', true);
    const v = goalIds.map(id => Number($(id).value));
    if (!valid(v[0], 1, 50000) || !v.slice(1).every(n => valid(n, 1, 5000))) return message('Check your goal numbers.', true);
    const fields = { journeyStartDate, phaseMode: mode, target: v[0], proteinGoal: v[1], carbsGoal: v[2], fatGoal: v[3], customGoals: v, phaseMacros: ['cut', 'reset', 'bulk'].includes(mode) ? { ...state.phaseMacros, [mode]: v } : state.phaseMacros };
    const before = Object.fromEntries(Object.keys(fields).map(k => [k, state[k]]));
    if (Object.keys(fields).every(k => JSON.stringify(fields[k]) === JSON.stringify(before[k]))) return message('Settings saved.');
    change({ label: 'Settings saved', kind: 'save', forward: s => assign(s, fields), backward: s => assign(s, before), after: fillGoals });
  };

  /* ---- the editable card: one for AI answers, barcodes and typing it in ---- */
  // Name, weight, kcal and P/C/F are all editable; one tap adds or logs. The weight scales energy and macros from
  // per-gram rates taken from the original answer (no rounding drift). A number typed straight in overrides its rate, so
  // a later weight change scales from what you typed. The photo thumbnail is only ever in memory: never stored.
  const NUMS = ['kcal', 'protein', 'carbs', 'fat'], numField = k => $('result-' + k);
  const roundNum = (k, v) => k === 'kcal' ? Math.round(v) : Math.round(v * 10) / 10;
  const numText = (k, v) => String(roundNum(k, v));
  let card = null;
  // info.add: the builder's "Add to meal" (the card fills one item of the meal being built instead of logging it).
  function openResult(item, source, info = {}) {
    if (window.CHADScan12) return window.CHADScan12.openResult(item, source, info);
    const ai = source === 'photo' || source === 'text', typed = source === 'manual', grams = item.grams || (item.basis === '100g' ? 100 : item.servingGrams) || null;
    card = { item, source, ai, add: info.add || null, rate: grams ? Object.fromEntries(NUMS.map(k => [k, (item[k] || 0) / grams])) : null };
    $('confirm-title').textContent = typed ? 'Type it in' : card.add ? 'Add to your meal' : ai ? 'Your meal, decoded.' : 'Check and log';
    $('confirm-log').textContent = card.add ? 'Add to meal' : 'Log it'; $('scan-meal-field').hidden = !!card.add;
    $('result-name').value = item.name || '';
    $('result-grams').value = grams ? String(Math.round(grams * 10) / 10) : '';
    NUMS.forEach(k => { numField(k).value = typed && !item[k] ? '' : numText(k, item[k] || 0); });
    const sure = typeof info.confidence === 'number' ? Math.round(info.confidence * 100) : null, meta = $('confidence');
    meta.textContent = typed ? 'kcal is enough; the rest is optional' : ai ? ['AI estimate', sure === null ? 'check the portions' : `${sure}% sure`].join(' · ') : ['Open Food Facts', item.brand, 'check the label'].filter(Boolean).join(' · ');
    meta.classList.toggle('is-low', ai && sure !== null && sure < 45);
    if (meta.classList.contains('is-low')) meta.textContent += ' · worth a check';
    $('result-hint').hidden = !grams;
    const shot = $('result-photo'); shot.hidden = !info.photo; if (info.photo) shot.src = info.photo; else shot.removeAttribute('src');
    // The breakdown stays folded, and is left out when it only repeats the meal.
    const parts = (info.parts || []).filter(p => p && p.name), noisy = !parts.length || (parts.length === 1 && (parts[0].kcal === item.kcal || parts[0].name.toLowerCase() === String(item.name).toLowerCase()));
    $('result-parts').hidden = noisy; $('result-parts').open = false;
    $('result-parts-title').textContent = noisy ? '' : `What’s in it · ${parts.length} item${parts.length === 1 ? '' : 's'}`;
    $('result-parts-list').replaceChildren(...(noisy ? [] : parts.slice(0, 12)).map(p => { const li = node('li'); li.append(node('span', '', p.name), node('small', '', [p.portion, `${whole(p.kcal)} kcal`].filter(Boolean).join(' · '))); return li; }));
    $('scan-meal').value = CHADUX.foodMeal() || defaultMeal();
    CHADUX.clearFoodCtx(); CHADUX.closeSheets(); CHADUX.showSheet($('confirm-sheet')); fitName();
    if (typed) (item.name ? $('result-kcal') : $('result-name')).focus({ preventScroll: true });
  }
  // The name is a title: as tall as its text (up to three lines, smaller type when long), and Return means done.
  function fitName() {
    const name = $('result-name'); name.classList.toggle('is-long', name.value.length > 30);
    name.style.height = 'auto'; name.style.height = Math.min(name.scrollHeight + 8, parseFloat(getComputedStyle(name).maxHeight) || 94) + 'px';   // + the 8 px bottom border
  }
  $('result-name').addEventListener('input', fitName);
  $('result-name').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('result-name').blur(); } });
  $('result-grams').addEventListener('input', () => {
    if (!card) return;
    const g = Number($('result-grams').value);
    if (!$('result-grams').value || !valid(g, 1, 20000)) return;             // half typed or empty: the numbers wait
    if (!card.rate) { card.rate = Object.fromEntries(NUMS.map(k => [k, (Number(numField(k).value) || 0) / g])); $('result-hint').hidden = false; return; }   // first weight for an answer without one
    NUMS.forEach(k => { numField(k).value = numText(k, card.rate[k] * g); });
  });
  NUMS.forEach(k => numField(k).addEventListener('input', () => {
    const g = Number($('result-grams').value), v = Number(numField(k).value);
    if (card?.rate && valid(g, 1, 20000) && numField(k).value !== '' && valid(v, 0, 50000)) card.rate[k] = v / g;   // typed: overrides, and scales from here
  }));
  // What would be logged right now, or a field to fix.
  function cardEntry() {
    const n = Object.fromEntries(NUMS.map(k => [k, numField(k).value === '' && k !== 'kcal' ? 0 : Number(numField(k).value)]));
    if (numField('kcal').value === '' || !valid(n.kcal, 1, 50000)) return { fix: 'kcal', text: 'Energy needs a number from 1 to 50,000 kcal.' };
    for (const k of ['protein', 'carbs', 'fat']) if (!valid(n[k], 0, 5000)) return { fix: k, text: `${k[0].toUpperCase() + k.slice(1)} needs a number from 0 to 5,000 g.` };
    const raw = $('result-grams').value, g = Number(raw);
    if (raw !== '' && !valid(g, 1, 20000)) return { fix: 'grams', text: 'Weight needs a number from 1 to 20,000 g.' };
    const name = $('result-name').value.replace(/\s+/g, ' ').trim().slice(0, 80) || (card.ai ? 'AI estimate' : 'Food');
    return { name, kcal: roundNum('kcal', n.kcal), protein: roundNum('protein', n.protein), carbs: roundNum('carbs', n.carbs), fat: roundNum('fat', n.fat), portion: raw !== '' ? `${fmt(g)} g` : card.item.portion || (card.ai ? 'AI estimate' : '') };
  }
  // The photo leaves with what it was for, at once: added or logged, its thumbnail is gone from the card.
  const dropPhoto = () => { $('result-photo').hidden = true; $('result-photo').removeAttribute('src'); };
  $('cancel-scan').onclick = () => CHADUX.closeSheet($('confirm-sheet'));
  // The photo leaves with the sheet (the close event is queued, so a sheet opened again in the meantime keeps its own).
  // Closed without adding, an "Add to meal" card goes back to the builder, where the meal is waiting.
  $('confirm-sheet').addEventListener('close', () => { if ($('confirm-sheet').open) return; $('result-photo').removeAttribute('src'); if (card?.add) { const back = card.add; card = null; back(null); } });
  $('scan-confirm-form').onsubmit = e => {
    e.preventDefault(); if (!card) return;
    const values = cardEntry();
    if (values.fix) { message(values.text, true); numField(values.fix).focus(); return; }
    if (card.add) { const back = card.add, from = card.source; card = null; dropPhoto(); CHADUX.closeSheets(); back({ ...values, source: from }); return; }
    const entry = { ...values, id: newId(), day: selectedKey(), meal: $('scan-meal').value, source: card.source };
    M()?.mark(`#recent12 [data-entry="${entry.id}"]`, 'just-on');
    if (!logEntries([entry], `${entry.name} · ${whole(entry.kcal)} kcal`)) return;
    card = null; dropPhoto(); CHADUX.closeSheets(); showView('today'); M()?.haptic('on');
  };

  /* ---- Ask AI (Snap + Say): your proxy (or your own key) estimates; with neither, say what it is and log it another way ---- */
  let photo = null, scan = null, aiRejected = false;           // scan: the estimate in flight, with its own cancel
  const aiRoute = () => { let store = null; try { store = localStorage; } catch { /* storage blocked: no AI route */ } return RECScan.settings(store); };
  // Every way an estimate can go wrong, in plain words, with the one fix that helps (if any). The three ways to log it
  // anyway (search, barcode, type it in) are always there underneath.
  const TROUBLE = {
    network: ['Could not reach the estimator. Check the connection and settings.', 'Your photo is safe here.', 'retry'],
    timeout: ['Could not reach the estimator. Check the connection and settings.', 'Your photo is safe here.', 'retry'],
    busy: ['The AI is busy', 'Try again in a moment, or log it another way.', 'retry'],
    failed: ['Could not reach the estimator. Check the connection and settings.', 'Your photo is safe here.', 'retry'],
    http: ['Could not reach the estimator. Check the connection and settings.', 'Your photo is safe here.', 'retry'],
    parse: ['That answer came back garbled', 'Try again, or log it another way.', 'retry'],
    limit: ['The AI needs a breather', 'Lots of scans lately. Try again in a few minutes, or log it another way.'],
    large: ['That photo is too big', 'Try another photo, or say what it is.'],
    empty: ['No food spotted', 'Try another photo, or say what it is.'],
    auth: ['Could not reach the estimator. Check the connection and settings.', 'Check the access token in Settings', 'retry'],
    key: ['OpenAI didn’t accept your key', 'Check it in Settings, or log it another way.', 'setup']
  };
  // The Estimate button above doubles as "Try again" when trying again can help, and steps aside when only a fresh
  // Settings can (the card's own button goes to it).
  function ways(title, text, fix) {
    $('snap-ways-title').textContent = title; $('snap-ways-text').textContent = text;
    $('snap-setup').hidden = fix !== 'setup';
    $('describe-button').textContent = fix === 'retry' ? 'Try again' : 'Estimate';
    if (aiRoute().mode !== 'none') $('describe-button').hidden = fix === 'setup';
    $('snap-ways').hidden = false;
  }
  function snapState() {
    const on = aiRoute().mode !== 'none';
    analysing(null);
    $('describe-button').hidden = !on; $('describe-button').textContent = 'Estimate';
    $('snap-hint').textContent = on ? 'Estimates can miss portions. Check before adding.' : 'AI isn’t set up on this device. Settings connects it.';
    if (on) $('snap-ways').hidden = true; else ways('Find it', 'Say what it is, then pick how to log it.');
  }
  function clearPhoto() { photo = null; $('photo-preview').hidden = true; $('photo-image').removeAttribute('src'); $('camera-label').textContent = 'Take or choose a photo'; }
  // The analysing card: the photo (or a sparkle for words) under a slow scan line, a bar that eases towards done over
  // about ten seconds, honest words as time passes, and Cancel. null puts the photo and words back on screen.
  function analysing(shot, words) {
    const on = shot !== null, panel = $('snap-analysing');
    $('camera-panel').classList.toggle('is-analysing', on); panel.hidden = !on;
    if (!on) return;
    $('analysing-image').hidden = !shot; if (shot) $('analysing-image').src = shot; else $('analysing-image').removeAttribute('src');
    panel.classList.toggle('has-photo', !!shot);
    $('analysing-title').textContent = 'Analysing…'; $('analysing-text').textContent = shot || !words ? 'About 10 s' : `“${words.length > 60 ? words.slice(0, 58) + '…' : words}” · about 10 s`;
    panel.style.setProperty('--p', '.04');
  }
  async function estimate() {
    if (scan) return;
    const hint = $('food-description').value.trim(), route = aiRoute();
    if (!photo && !hint) { $('snap-hint').textContent = RECScan.MESSAGES.input; $('food-description').focus(); return; }
    if (route.mode === 'none') return snapState();
    const source = photo ? 'photo' : 'text', shot = photo?.thumbnail || '', run = scan = { controller: new AbortController(), timers: [], ctx: CHADUX.foodCtx() };
    const say = (title, text) => { if (scan === run) { $('analysing-title').textContent = title; $('analysing-text').textContent = text; } };
    $('snap-ways').hidden = true; $('food-description').blur(); $('describe-button').textContent = 'Estimate';
    analysing(shot, hint); M()?.haptic('tap');
    // The bar eases towards done: about 70% at ten seconds, never quite full until the answer is in.
    const started = Date.now(), tick = () => { if (scan === run) $('snap-analysing').style.setProperty('--p', (0.04 + 0.9 * (1 - Math.exp((started - Date.now()) / 7000))).toFixed(3)); };
    run.ticker = setInterval(tick, 400); tick();
    run.timers.push(setTimeout(() => say('Analysing…', 'Almost there'), 12000), setTimeout(() => say('Still analysing…', 'Bigger meals take a little longer'), 25000), setTimeout(() => say('Still analysing…', 'Taking longer than usual. Cancel any time.'), 60000));
    try {
      const r = await RECScan.estimate({ image: photo?.image || null, hint }, { ...route, signal: run.controller.signal, onStatus: s => s === 'busy' ? say('The AI is busy', 'Trying again in a moment…') : say('Analysing…', 'Second go') });
      if (aiRejected) { aiRejected = false; aiStatus(); }
      clearPhoto(); $('food-description').value = '';                               // photo and words leave with their estimate
      const review = () => openResult(r.meal, source, { parts: r.parts, confidence: r.confidence, photo: shot, add: run.ctx?.add });
      // Closed the sheet while waiting? The estimate waits in a toast instead of popping up unasked.
      if ($('scan-sheet').open) { M()?.haptic('success'); review(); }
      else CHADUX.toast('Your estimate is ready', review, { action: 'Review', icon: 'sparkles', life: 12000 });
    } catch (error) {
      if (error.kind === 'cancelled') return;                                         // back to the photo and the words, nothing lost
      if (error.kind === 'auth') { aiRejected = true; aiStatus(); }
      // Never a dead end: whatever went wrong, the food can still be logged from here.
      const [title, text, fix] = TROUBLE[error.kind] || [error.message, 'Say what it is above, then pick how to log it.'];
      if ($('scan-sheet').open) { ways(title, text, fix); M()?.haptic('warn'); }
      else message(`${title}. ${text}`, true);
    } finally {
      run.timers.forEach(clearTimeout); clearInterval(run.ticker);
      if (scan === run) { scan = null; analysing(null); }
    }
  }
  // Open Settings at the endpoint or own-key field.
  function goSetup() {
    const key = aiRoute().mode === 'key';
    CHADUX.clearFoodCtx();
    showView('settings'); $('ai-more').open = true;
    $('advanced-settings').scrollIntoView({ block: 'start' }); $(key ? 'ai-key' : 'ai-proxy').focus({ preventScroll: true });
  }
  $('camera-button').onclick = () => $('photo-input').click();
  $('analysing-cancel').onclick = () => { if (!scan) return; scan.controller.abort(); M()?.haptic('off'); };
  $('snap-setup').onclick = goSetup;
  $('photo-clear').onclick = () => { clearPhoto(); if (aiRoute().mode === 'none') snapState(); };
  $('photo-input').onchange = async () => {
    const file = $('photo-input').files[0]; $('photo-input').value = '';
    if (!file || scan) return;
    try { photo = await RECScan.compress(file); }
    catch (error) { clearPhoto(); ways('That photo didn’t open', `${error.message}`); return; }
    $('photo-image').src = photo.thumbnail; $('photo-preview').hidden = false; $('camera-label').textContent = 'Use another photo';
    if (aiRoute().mode !== 'none') { estimate(); return; }
    ways('Got it. What is it?', 'Say what it is above, then pick how to log it.'); $('food-description').focus({ preventScroll: true });
  };
  $('describe-button').onclick = () => estimate();
  // The other ways, with the words going along: search (in the add-food sheet), a barcode, or typing it in.
  document.querySelectorAll('[data-snap]').forEach(b => b.onclick = () => {
    const kind = b.dataset.snap, words = $('food-description').value.trim(), ctx = CHADUX.foodCtx();
    $('food-description').value = '';                                               // the words go along; they never linger for the next meal
    if (kind === 'search') { CHADUX.clearFoodCtx(); CHADUX.closeSheets(); if (ctx?.search) ctx.search(words); else window.CHADBuilder?.open(null, { search: words }); return; }
    if (kind === 'barcode') { CHADUX.openFood('barcode', ctx, CHADUX.foodMeal()); return; }
    openResult({ name: words.slice(0, 80) }, 'manual', { add: ctx?.add });
  });

  /* ---- Settings › AI estimates: status (Test, Disconnect), ways to connect (a proxy of your
     own, a token, the hidden own-key fallback). Device only: never in the journal, never in a backup, and a token is
     never shown again once saved. ---- */
  let checkRun = 0, aiCheck = '';                                // '', 'checking', 'ok', 'offline', 'rejected'
  function aiStatus(next) {
    if (next !== undefined) aiCheck = next;
    const r = aiRoute(), where = r.proxy ? new URL(r.proxy).host : '';
    const status = r.mode !== 'proxy' ? r.mode : aiCheck === 'checking' ? 'checking' : aiRejected ? 'rejected' : aiCheck || 'set';
    const [title, text, dot] = {
      none: ['Off', 'Enter your own proxy URL or OpenAI key to enable estimates.', ''],
      key: ['Own key', 'Photo estimates go straight to OpenAI with your key.', 'set'],
      set: ['Ready', `Photo estimates go through ${where}.`, 'set'],
      checking: ['Checking…', `Looking for ${where}.`, 'checking'],
      ok: ['Connected', `Photo estimates go through ${where}.`, 'ok'],
      offline: ['Offline', 'Could not reach your proxy. Check the address and its CORS settings.', 'bad'],
      rejected: ['Access denied', 'Check the access token for your proxy.', 'bad']
    }[status];
    $('ai-status-title').textContent = title; $('ai-status-text').textContent = text; $('ai-status').dataset.state = dot || 'off';
    $('ai-dot').className = 'ch-dot' + (dot ? ' is-' + dot : '');
    $('ai-test').hidden = r.mode !== 'proxy'; $('ai-disconnect').hidden = r.mode === 'none';
    if (document.activeElement !== $('ai-proxy')) $('ai-proxy').value = r.saved;
    if (document.activeElement !== $('ai-token')) $('ai-token').value = '';              // never shown again, and never wiped while being typed
    $('ai-token').placeholder = r.token ? 'Saved on this device' : 'Not set';
    if (document.activeElement !== $('ai-key')) $('ai-key').value = r.key;
  }
  // Reachable (GET /health), and is the token accepted (an empty POST the proxy turns away before any AI runs)?
  async function checkHealth() {
    const r = aiRoute(), run = ++checkRun;
    if (r.mode !== 'proxy') { aiStatus(''); return ''; }
    aiStatus('checking');
    const result = await RECScan.check(r.proxy, r.token);
    if (run !== checkRun) return result;
    if (result === 'rejected') aiRejected = true; else if (result === 'ok') aiRejected = false;
    aiStatus(result);
    return result;
  }
  // Several device keys as one reversible change. Resolves with the check that follows it.
  function deviceChange(label, next) {
    const before = Object.fromEntries(Object.keys(next).map(k => [k, local.get(k)]));
    const apply = values => { aiRejected = false; return Object.entries(values).every(([k, v]) => local.set(k, v)); };
    if (!apply(next)) { apply(before); message('Could not save on this device.', true); aiStatus(); return null; }
    M()?.haptic('on');
    const checked = checkHealth();
    const announce = () => CHADUX.toast(label, undo, { kind: 'save' });
    const undo = () => { if (!apply(before)) return; checkHealth(); M()?.haptic('off'); CHADUX.toast('Undone', redo, { kind: 'off', action: 'Redo' }); };
    const redo = () => { if (!apply(next)) return; checkHealth(); announce(); };
    announce();
    return checked;
  }
  $('ai-proxy').onchange = () => {
    const raw = $('ai-proxy').value.trim();
    let url = '';
    try { url = raw ? RECScan.checkProxy(raw) : ''; } catch (error) { message(error.message, true); aiStatus(); return; }
    if (url === local.get(RECScan.PROXY_KEY)) return aiStatus();
    deviceChange(url ? 'AI proxy saved' : 'AI proxy removed', url ? { [RECScan.PROXY_KEY]: url } : { [RECScan.PROXY_KEY]: '', [RECScan.TOKEN_KEY]: '' });
  };
  $('ai-token').onchange = () => { const token = $('ai-token').value.trim(); $('ai-token').value = ''; if (token && token !== local.get(RECScan.TOKEN_KEY)) deviceChange('Access token saved', { [RECScan.TOKEN_KEY]: token }); };
  $('ai-key').onchange = () => { const key = $('ai-key').value.trim(); if (key !== local.get(RECScan.KEY_KEY)) deviceChange(key ? 'Key saved on this device' : 'Key removed', { [RECScan.KEY_KEY]: key }); };
  $('ai-disconnect').onclick = () => {
    const mode = aiRoute().mode;
    if (mode === 'proxy') deviceChange('AI disconnected', { [RECScan.PROXY_KEY]: '', [RECScan.TOKEN_KEY]: '' });
    else if (mode === 'key') deviceChange('Key removed', { [RECScan.KEY_KEY]: '' });
  };
  $('ai-test').onclick = async () => {
    $('ai-test').disabled = true;
    const result = await checkHealth();
    $('ai-test').disabled = false; M()?.haptic(result === 'ok' ? 'success' : 'warn');
  };
  /* ---- barcodes: one lookup opens the card; an honest offline state ---- */
  let barcodeBusy = false;
  function foodState(kind, title, text, retry) {
    const box = $('food-state'), actions = node('div', 'ch-state__actions');
    $('scan-status').textContent = '';
    box.className = 'ch-state'; box.dataset.kind = kind; box.innerHTML = glyph(kind === 'offline' ? 'wifi-off' : kind === 'empty' ? 'magnifier' : 'refresh', 32);
    box.append(node('strong', '', title), node('p', '', text));
    if (retry) { const b = node('button', 'ch-btn ch-btn--sm', 'Try again'); b.type = 'button'; b.onclick = retry; actions.append(b); }
    const typeIt = node('button', 'ch-btn ch-btn--sm', 'Type it in'); typeIt.type = 'button'; typeIt.onclick = () => openResult({ name: '' }, 'manual', { add: CHADUX.foodCtx()?.add }); actions.append(typeIt);
    box.append(actions);
    box.hidden = false;
  }
  async function findBarcode(code) {
    if (barcodeBusy) return;
    const epoch = CHADUX.session();
    barcodeBusy = true; $('food-state').hidden = true; $('scan-status').textContent = 'Looking up the barcode…';
    try { const item = await CHADFood.lookup(code); if (epoch !== CHADUX.session()) return; $('scan-status').textContent = ''; openResult(item, 'barcode', { add: CHADUX.foodCtx()?.add }); }
    catch (e) {
      M()?.haptic('warn');
      if (e.kind === 'offline') foodState('offline', 'You are offline', 'Barcodes need a connection. Type it in from the label instead.', () => findBarcode(code));
      else if (['notfound', 'incomplete', 'input'].includes(e.kind)) foodState('empty', e.kind === 'input' ? 'Check the digits' : 'No nutrition found', e.message);
      else foodState('error', 'Lookup is unavailable', e.message, () => findBarcode(code));
    } finally { barcodeBusy = false; }
  }
  $('barcode-form').onsubmit = e => { e.preventDefault(); findBarcode($('barcode').value); };
  $('barcode-camera').onclick = async () => {
    stopScanner(); const session = scannerSession;
    $('barcode-video').hidden = false; $('stop-camera').hidden = false; $('food-state').hidden = true; $('scan-status').textContent = 'Point your camera at a barcode.';
    try { const controls = await CHADFood.startScanner($('barcode-video'), code => { stopScanner(); M()?.haptic('success'); $('barcode').value = code; findBarcode(code); }); if (session !== scannerSession) controls.stop(); else scanner = controls; }
    catch (e) { stopScanner(); $('scan-status').textContent = e.message; }
  };
  $('stop-camera').onclick = stopScanner;

  window.addEventListener('storage', e => { if (e.key === KEY || e.key === null) { state = defaults(); read(); render(); fillGoals(); } if ([RECScan.PROXY_KEY, RECScan.TOKEN_KEY, RECScan.KEY_KEY, null].includes(e.key)) aiStatus(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopScanner(); else render(); });
  setInterval(() => { if (!document.hidden && !document.querySelector('dialog[open]') && (dayKey() !== observedToday || CHADUX?.timeBlock() !== currentBlock)) render(); }, 60000);
  function fillGoals() { $('journey-start-date').value = CHADUX.validDate(state.journeyStartDate) ? state.journeyStartDate : CHADUX.defaultJourneyStart; $('phase').value = state.phaseMode || 'custom'; const g = { ...state, ...CHADQuest.goals(state, dayKey()) }; [g.target, g.proteinGoal, g.carbsGoal, g.fatGoal].forEach((v, i) => $(goalIds[i]).value = v); }
  if (CHADUX) {
    Object.assign(CHADUX, { save, change, removeEntry, logAgain, openResult, aiRoute, goSetup, message, logFavourite, showView, defaultMeal, planFood, importBackup, journal: () => state, aiRejected: () => { aiRejected = true; aiStatus(); } });
    CHADUX.onFoodOpen = kind => {
      $('food-state').hidden = true; $('scan-status').textContent = '';
      if (kind === 'camera' && !scan) { clearPhoto(); snapState(); }             // an estimate in flight keeps its card
    };
  }
  CHADUX?.setup({ stopScanner, render });
  read(); render(); fillGoals(); aiStatus(); if (storageReadable) save(state);
  window.CHADGym?.resume();                                        // a workout left open comes straight back
  /* ---- offline shell ---- */
  if ('serviceWorker' in navigator) {
    const sw = navigator.serviceWorker, hadController = !!sw.controller;
    let fresh = true, handled = false;
    setTimeout(() => { fresh = false; }, 12000);
    sw.register('./sw.js', { scope: './' }).then(() => sw.ready).then(() => $('offline-status').textContent = 'Ready for offline logging. Food lookup and AI need internet.').catch(() => $('offline-status').textContent = 'Offline setup unavailable. Try opening online again.');
    // A newer shell took over this page. The shell serves page and assets from one cache, so reloading is all it takes.
    if (hadController) sw.addEventListener('controllerchange', () => {
      if (handled || !sw.controller) return;
      const channel = new MessageChannel();
      channel.port1.onmessage = e => {
        if (handled || typeof e.data !== 'string' || e.data === SHELL) return;
        handled = true;
        try { if (sessionStorage.getItem('dream:reloaded') === e.data) return; sessionStorage.setItem('dream:reloaded', e.data); } catch { /* reload at most once per page either way */ }
        // A photo still being analysed counts as busy: a reload would cut its answer off (the photo would wait for a retry).
        const busy = document.querySelector('dialog[open]') || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) || window.CHADGym?.isOpen() || window.CHADScan12?.drafts().some(d => d.status === 'pending');
        if (fresh && !busy) location.reload();
        else CHADUX?.toast('Update ready', () => location.reload(), { action: 'Reload', icon: 'refresh', life: 12000 });
      };
      sw.controller.postMessage('version', [channel.port2]);
    });
  }
})();
