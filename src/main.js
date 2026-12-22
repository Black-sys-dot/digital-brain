import '@fontsource-variable/oxanium/wght.css';
import '@fontsource-variable/figtree/wght.css';
import './style.css';
import { CATS, connect, findNote, search } from './graph.js';
import { h, renderMarkdown } from './markdown.js';
import { createPlayer } from './player.js';
import { looks } from './prefs.js';
import { isPrivate, needsReview } from './private.js';
import { createSettings } from './settings.js';
import { createWorld } from './scene/world.js';

const $ = (s) => document.querySelector(s);
const panel = $('#panel'), query = $('#query'), results = $('#results');
let notes = [], links = [], selected = null, editing = null, tour = null, category = null, loaded = false, picked = 0;
let quiet = false; // no toast for something you just did yourself
let mode = null; // 'agents' or 'settings' while the side panel shows that instead of a note

let toastTimer;
function toast(text, action, run) {
  clearTimeout(toastTimer);
  $('#toast').replaceChildren(text, ...(action ? [h('button', { onclick: () => { $('#toast').classList.remove('on'); run(); } }, action)] : []));
  $('#toast').classList.add('on');
  toastTimer = setTimeout(() => $('#toast').classList.remove('on'), action ? 14000 : 4200);
}
const attempt = async (what, fn) => { try { return await fn(); } catch (err) { console.error(err); toast(`${what}: ${String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`); } };

let world, player;
const indoors = () => world.view === 'room' || world.view === 'player';
try {
  world = createWorld($('#stage'), $('#labels'), {
    pick(id) {
      if (editing) return;
      stopTour();
      if (!id) return !mode && (selected || category) ? clear() : undefined;
      if (id.startsWith('hub:')) return openCategory(id.slice(4));
      if (id === 'me') return show('player');
      if (id.startsWith('thing:')) return player.use(id.slice(6));
      openNote(id, { fly: !indoors() });
    },
    move: () => stopTour(),
    aim: () => player.drawPrompt(),
    grab: () => player.grab(),
  });
} catch (err) {
  console.error(err);
  document.body.append(h('p', { class: 'fatal' }, 'The 3D view could not start. Your notes are safe. Updating your graphics driver usually fixes this.'));
  throw err;
}

player = createPlayer({ world, stage: $('#stage'), notes: () => notes, addToday, linksOf: (id) => linksOf(id), openNote, openLink, newNote, edit, toast, stopTour });

world.setLooks(looks());

// ---- Data ------------------------------------------------------------------
function setNotes(next) {
  if (JSON.stringify(next) === JSON.stringify(notes) && loaded) return;
  const before = new Set(notes.map((n) => n.id));
  notes = next; links = connect(notes);
  world.setNotes(notes, links);
  drawLegend(); player.refresh();
  if (loaded && !quiet) {
    const fresh = notes.filter((n) => !before.has(n.id) && n.id !== selected);
    if (fresh.length === 1) toast(`New note: ${fresh[0].title}`, 'Go to it', () => openNote(fresh[0].id));
    else if (fresh.length) toast(`${fresh.length} new notes arrived`);
  }
  loaded = true;
  if (selected && !notes.some((n) => n.id === selected)) { if (editing) editing.gone = true; else clear(); }
  else if (selected && !editing) { drawPanel(); focusNote(selected); }
  if (document.activeElement === query && query.value) find();
}
const byId = (id) => notes.find((n) => n.id === id);
const linksOf = (id) => links.filter((l) => l.a === id || l.b === id).sort((x, y) => (x.kind === y.kind ? y.score - x.score : x.kind === 'yours' ? -1 : 1));
const refocus = () => (selected ? focusNote(selected) : world.focus(null));
function focusNote(id) { world.focus(id, new Set(linksOf(id).map((l) => (l.a === id ? l.b : l.a)))); }

// ---- Selecting -------------------------------------------------------------
function openNote(id, { fly = world.view !== 'player', seconds } = {}) {
  if (!byId(id)) return;
  selected = id; category = null; editing = null; mode = null;
  drawPanel(); setPanel(true); drawLegend(); focusNote(id);
  if (fly) { world.flyToNode(id, seconds); drawViews(); }
}
function openCategory(cat) {
  stopTour();
  if (category === cat) return clear();
  selected = null; mode = null; category = cat; setPanel(false); drawLegend();
  world.focus(null, null, new Set([`hub:${cat}`, ...notes.filter((n) => n.category === cat).map((n) => n.id)]));
  world.flyToNode(`hub:${cat}`); drawViews();
}
function clear() { selected = category = editing = mode = null; setPanel(false); world.focus(null); drawLegend(); }
function setPanel(open) {
  panel.classList.toggle('open', open); panel.inert = !open;
  document.body.classList.toggle('paneled', open);
  world.rig.panelShift = open ? Math.min(210, innerWidth * 0.2) : 0;
  player.hands();
}
function openLink(url) { return attempt('Could not open the link', () => window.brain.open(url)); }

function drawPanel() {
  const n = byId(selected); if (!n) return;
  const near = linksOf(n.id), c = CATS[n.category];
  const go = (ref) => { const t = findNote(notes, ref); if (t) openNote(t.id, { fly: !indoors() }); };
  panel.style.setProperty('--c', c.color);
  panel.replaceChildren(
    h('div', { class: 'top' },
      h('button', { class: 'chip', onclick: () => openCategory(n.category) }, c.name),
      h('span', { class: 'spacer' }),
      h('button', { class: 'quiet', 'aria-pressed': String(isPrivate(n)), title: isPrivate(n) ? 'Hidden from AI agents. Press to let them read it' : 'Hide this note from AI agents', onclick: () => setPrivate(n, !isPrivate(n)) }, 'Private'),
      h('button', { class: 'quiet', title: 'Edit (Enter)', onclick: () => edit(n) }, 'Edit'),
      h('button', { class: 'quiet', onclick: () => removeNote(n) }, 'Delete'),
      h('button', { class: 'quiet close', 'aria-label': 'Close', title: 'Close (Esc)', onclick: clear }, '✕')),
    h('div', { class: 'scroll' },
      h('h1', {}, n.title),
      h('p', { class: 'meta' }, [n.source, n.created && new Date(`${n.created}T12:00`).toString() !== 'Invalid Date' ? new Date(`${n.created}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : n.created].filter(Boolean).join(', ')),
      needsReview(n) && h('div', { class: 'notice' }, h('p', {}, `This may contain ${needsReview(n)}, so AI agents can’t see it.`), h('button', { onclick: () => setPrivate(n, true) }, 'Keep private'), h('button', { onclick: () => setPrivate(n, false) }, 'Agents may read it')),
      n.link && h('button', { class: 'source', onclick: () => openLink(n.link) }, h('span', {}, n.link.replace(/^https?:\/\/(www\.)?/, '')), h('b', {}, 'Open')),
      h('div', { class: 'prose' }, n.body ? renderMarkdown(n.body, { onNote: go, onLink: openLink, exists: (r) => !!findNote(notes, r) }) : h('p', { class: 'dim' }, 'This note is empty.')),
      n.tags.length > 0 && h('div', { class: 'tags' }, n.tags.map((t) => h('button', { onclick: () => { query.value = t; query.focus(); find(); } }, `#${t}`))),
      indoors() && h('button', { class: 'wide', onclick: () => openNote(n.id, { fly: true }) }, 'Find it in the brain'),
      h('h2', {}, near.length ? `Connected to ${near.length}` : 'No connections yet'),
      !near.length && h('p', { class: 'dim' }, 'Write [[another note’s title]] in this note to link them.'),
      h('ul', { class: 'near' }, near.map((l) => {
        const o = byId(l.a === n.id ? l.b : l.a);
        return h('li', {}, h('button', { style: { '--c': CATS[o.category].color }, onclick: () => openNote(o.id, { fly: !indoors() }) },
          h('strong', {}, o.title), h('span', {}, l.kind === 'yours' ? 'Linked in your notes' : `Found: both mention ${l.shared.join(', ')}`)));
      }))));
  panel.querySelector('.scroll').scrollTop = 0;
}

// ---- Editing ---------------------------------------------------------------
function edit(n) {
  stopTour(); mode = null; editing = { id: n?.id };
  const draft = n || { title: '', category: category || 'ideas', tags: [], source: '', link: '', body: '' };
  const field = (label, el) => h('label', {}, h('span', {}, label), el);
  const title = h('input', { name: 'title', required: true, maxlength: '160', placeholder: 'What is it about?' }); title.value = draft.title;
  const body = h('textarea', { name: 'body', rows: '12', placeholder: 'Write anything. Link another note with [[its title]].' }); body.value = draft.body;
  const tags = h('input', { name: 'tags', placeholder: 'energy, brain' }); tags.value = draft.tags.join(', ');
  const source = h('input', { name: 'source', placeholder: 'Book, meeting, video' }); source.value = draft.source;
  const link = h('input', { name: 'link', placeholder: 'https://' }); link.value = draft.link;
  const cat = h('div', { class: 'pickcat', role: 'radiogroup', 'aria-label': 'Category' }, Object.entries(CATS).map(([k, c]) => h('label', { style: { '--c': c.color } }, h('input', { type: 'radio', name: 'cat', value: k, checked: k === draft.category, onchange: () => panel.style.setProperty('--c', c.color) }), c.name)));
  const save = h('button', { class: 'main', type: 'submit' }, n ? 'Save changes' : 'Add to brain');
  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault(); save.disabled = true;
      const url = link.value.trim();
      const saved = await attempt('Could not save', () => window.brain.save({ id: editing.gone ? undefined : n?.id, title: title.value, category: form.elements.cat.value, tags: tags.value.split(','), source: source.value, link: url && !/^[a-z][\w+.-]*:/i.test(url) ? `https://${url}` : url, body: body.value }));
      save.disabled = false;
      if (!saved) return;
      editing = null; selected = saved.id;
      setNotes(await window.brain.list());
      if (player.backToScreen(saved.id)) { clear(); return toast(n ? 'Saved' : 'Added to your brain'); }
      openNote(saved.id, { fly: !indoors() });
      toast(n ? 'Saved' : 'Added to your brain');
    },
  },
  h('div', { class: 'top' }, h('b', {}, n ? 'Edit note' : 'New note'), h('span', { class: 'spacer' }), h('button', { type: 'button', class: 'quiet', onclick: cancelEdit }, 'Cancel'), save),
  h('div', { class: 'scroll' }, field('Title', title), h('div', { class: 'field' }, h('span', {}, 'Category'), cat), field('Note', body), field('Tags', tags), field('Where it came from', source), field('Link', link)));
  panel.style.setProperty('--c', CATS[draft.category].color);
  panel.replaceChildren(form); setPanel(true);
  const start = JSON.stringify([title.value, body.value, tags.value, source.value, link.value]);
  editing.dirty = () => JSON.stringify([title.value, body.value, tags.value, source.value, link.value]) !== start;
  title.focus({ preventScroll: true });
}
function cancelEdit() {
  const { id, gone } = editing;
  if (editing.dirty() && !editing.warned) { editing.warned = true; toast('You have unsaved changes', 'Discard them', () => { if (editing) { editing.dirty = () => false; cancelEdit(); } }); setTimeout(() => { if (editing) editing.warned = false; }, 14000); return; }
  if (editing.dirty()) return;
  editing = null;
  if (player.backToScreen(id)) return clear();
  if (id && !gone) { selected = id; drawPanel(); focusNote(id); } else clear();
}
async function setPrivate(n, on) {
  const ok = await attempt('Could not change the note', async () => { await window.brain.setPrivate(n.id, on); return true; });
  if (ok) { setNotes(await window.brain.list()); toast(on ? 'Private: AI agents can’t see this note' : 'AI agents may read this note'); }
}
async function addToday(text) {
  const id = await attempt('Could not save that', () => window.brain.today(text));
  if (id) { quiet = true; setNotes(await window.brain.list()); quiet = false; }
  return !!id;
}
function newNote() { if (editing) return; selected = null; world.focus(null); edit(null); }
function removeNote(n) {
  toast(`Move “${n.title}” to the trash?`, 'Move to trash', async () => {
    const ok = await attempt('Could not delete', async () => { await window.brain.remove(n.id); return true; });
    if (ok) { clear(); setNotes(await window.brain.list()); toast('Moved to the trash'); }
  });
}

// ---- Search ----------------------------------------------------------------
let found = [];
function find() {
  found = search(notes, query.value).slice(0, 8);
  picked = Math.min(picked, Math.max(0, found.length - 1));
  const has = !!query.value.trim();
  results.hidden = !has;
  results.replaceChildren(...(found.length ? found.map((n, i) => h('li', { role: 'option', 'aria-selected': String(i === picked), style: { '--c': CATS[n.category].color }, onpointerdown: (e) => { e.preventDefault(); choose(n); } }, h('strong', {}, n.title), h('span', {}, CATS[n.category].name))) : [h('li', { class: 'none' }, 'Nothing matches yet')]));
  if (has && !editing) world.focus(null, null, new Set(search(notes, query.value).map((n) => n.id)));
  else if (!editing) refocus();
}
function choose(n) {
  query.value = ''; results.hidden = true; query.blur(); if (editing) return toast('Finish or cancel the note you are writing first'); stopTour(); openNote(n.id);
}
query.addEventListener('input', () => { picked = 0; find(); });
query.addEventListener('focus', () => { if (query.value) find(); });
query.addEventListener('blur', () => { results.hidden = true; if (query.value && !editing) refocus(); });
query.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); picked = (picked + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % (found.length || 1); find(); }
  if (e.key === 'Enter' && found[picked]) choose(found[picked]);
  if (e.key === 'Escape') { query.value = ''; find(); query.blur(); }
});

// ---- AI agents -------------------------------------------------------------
async function openAgents() {
  if (editing) return toast('Finish or cancel the note you are writing first');
  clear(); mode = 'agents';
  const state = await attempt('Could not look for AI agents', () => window.brain.agents());
  if (!state) { mode = null; return; }
  if (mode === 'agents') { drawAgents(state); setPanel(true); }
}
const settings = createSettings({ panel, world, notes: () => notes, open: () => mode === 'settings', close: clear, attempt, toast, openNote: (id) => openNote(id, { fly: !indoors() }), reload: async () => setNotes(await window.brain.list()) });
async function openSettings() {
  if (editing) return toast('Finish or cancel the note you are writing first');
  clear(); mode = 'settings';
  await attempt('Could not open the settings', () => settings.draw());
  if (mode === 'settings') setPanel(true);
}
function drawAgents({ command, agents }) {
  const act = (button, what, fn) => attempt(what, async () => { button.disabled = true; try { const next = await fn(); if (mode === 'agents') drawAgents(next); return true; } finally { button.disabled = false; } });
  const row = (name, state, label, what, fn) => h('li', {}, h('div', {}, h('strong', {}, name), h('span', {}, state)), label && h('button', { class: label === 'Disconnect' ? 'quiet' : 'main', 'aria-label': `${label} ${name}`, onclick: async (e) => { const ok = await act(e.currentTarget, what, fn); if (ok && label === 'Connect') toast(`${name} is connected. Restart it if it is open`); } }, label));
  const here = agents.filter((a) => a.installed || a.connected);
  panel.style.setProperty('--c', '#8f7bff');
  panel.replaceChildren(
    h('div', { class: 'top' }, h('b', {}, 'AI agents'), h('span', { class: 'spacer' }), h('button', { class: 'quiet close', 'aria-label': 'Close', title: 'Close (Esc)', onclick: clear }, '✕')),
    h('div', { class: 'scroll' },
      h('p', { class: 'dim' }, 'Let the AI agents on this computer use your brain. Then just tell them “check my brain for…” or “save this to my brain”.'),
      h('h2', {}, 'Terminal command'),
      h('ul', { class: 'agents' }, row('brain', command ? 'Installed' : 'Works for any agent that can use a terminal, and for you', !command && 'Install', 'Could not install', () => window.brain.installCommand())),
      command && h('pre', { class: 'sample' }, 'brain search sleep\nbrain add "Title" "Text"\nbrain show memory\nbrain help'),
      h('h2', {}, 'Connect an agent'),
      here.length ? h('ul', { class: 'agents' }, here.map((a) => row(a.name, a.connected ? 'Connected' : 'Not connected', a.connected ? 'Disconnect' : 'Connect', a.connected ? 'Could not disconnect' : 'Could not connect', () => window.brain.setAgent(a.id, !a.connected)))) : h('p', { class: 'dim' }, 'No supported agents were found on this computer.'),
      h('p', { class: 'dim small' }, 'A connected agent can read every note here that is not private, and what it reads goes to the company that runs it. The brain tools can add notes and add to them, but not delete or overwrite them.')));
}

// ---- Tour ------------------------------------------------------------------
function stopTour() { if (!tour) return; clearTimeout(tour.timer); tour = null; $('#tour').setAttribute('aria-pressed', 'false'); }
function startTour() {
  if (editing || !notes.length) return;
  tour = { seen: new Set() }; $('#tour').setAttribute('aria-pressed', 'true');
  const step = () => {
    if (!tour) return;
    let options = selected ? linksOf(selected).map((l) => (l.a === selected ? l.b : l.a)).filter((id) => !tour.seen.has(id)) : [];
    if (!options.length) options = notes.map((n) => n.id).filter((id) => !tour.seen.has(id));
    if (!options.length) { tour.seen.clear(); options = notes.map((n) => n.id); }
    const id = options[(Math.random() * options.length) | 0];
    tour.seen.add(id); openNote(id, { fly: true, seconds: 3.4 });
    tour.timer = setTimeout(step, 9000);
  };
  step();
}

// ---- Chrome ----------------------------------------------------------------
function drawViews() { document.querySelectorAll('#views button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === world.view))); player.viewChanged(); }
function show(view) { if (editing) return; stopTour(); category = null; if (view === 'player') { if (world.view === 'player') return player.grab(); clear(); } drawLegend(); if (!selected) refocus(); world.show(view); drawViews(); if (selected) drawPanel(); }
function drawLegend() {
  $('#cats').replaceChildren(...Object.entries(CATS).map(([k, c]) => h('button', { style: { '--c': c.color }, 'aria-pressed': String(category === k), onclick: () => { if (!editing) openCategory(k); } }, c.name, h('b', {}, String(notes.filter((n) => n.category === k).length)))));
}
document.querySelectorAll('#views button').forEach((b) => b.addEventListener('click', () => { show(b.dataset.view); b.blur(); player.grab(); }));
$('#add').addEventListener('click', newNote);
$('#agents').addEventListener('click', () => (mode === 'agents' ? clear() : openAgents()));
$('#settings').addEventListener('click', () => (mode === 'settings' ? clear() : openSettings()));
$('#tour').addEventListener('click', () => (tour ? stopTour() : startTour()));
$('#folder').addEventListener('click', () => attempt('Could not open the folder', () => window.brain.reveal()));

const MOVE = new Set(['w', 'a', 's', 'd', 'q', 'e', 'shift', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']);
addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase(), typing = /^(INPUT|TEXTAREA)$/.test(e.target.tagName);
  if ((e.ctrlKey || e.metaKey) && k === 'k') { e.preventDefault(); query.focus(); query.select(); return; }
  if (e.key === 'Escape' && e.target !== query) {
    if (player.computing) player.closeComputer(); else if (editing) cancelEdit(); else if (world.view === 'player' && !selected && !mode) show('room'); else if (selected || category || mode) { stopTour(); clear(); } else if (world.view !== 'map') show('map');
    return;
  }
  if ((e.ctrlKey || e.metaKey) && k === 'enter' && editing) return panel.querySelector('form').requestSubmit();
  if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
  if (world.view === 'player') {
    if (player.computing) return;
    if (k === 'e') { e.preventDefault(); if (!e.repeat) { if (selected && !editing) { clear(); player.grab(); } else player.act(); } return; }
    if (k === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); world.hop(); return; }
    if (k === 'q') return;
    if (MOVE.has(k) && k !== 'shift') { if (editing) return; if (selected) { clear(); player.grab(); } player.stand(); }
  }
  if (MOVE.has(k)) { if (k !== 'shift') stopTour(); world.rig.keys.add(k); return; }
  if (k === '1' || k === '2' || k === '3' || k === '4') { show(['map', 'island', 'room', 'player'][k - 1]); if (k === '4') player.grab(); }
  if (k === 'n') { e.preventDefault(); newNote(); }
  if (k === 't') tour ? stopTour() : startTour();
  if (k === '/') { e.preventDefault(); query.focus(); }
  if (k === 'enter' && e.target === document.body && selected && !editing) { e.preventDefault(); edit(byId(selected)); }
});
addEventListener('keyup', (e) => world.rig.keys.delete(e.key.toLowerCase()));

// Leave room for the system's window buttons, wherever this desktop puts them.
const wco = navigator.windowControlsOverlay;
const fitBar = () => { const r = wco?.visible ? wco.getTitlebarAreaRect() : null; $('#bar').style.paddingRight = `${r ? innerWidth - r.right + 12 : 16}px`; $('#bar').style.paddingLeft = `${r ? r.left + 16 : 16}px`; };
wco?.addEventListener('geometrychange', fitBar); addEventListener('resize', fitBar); fitBar();
globalThis.brainWorld = world; // handy from the dev tools (F12)

window.brain.onChange(setNotes);
window.brain.onShow(({ ids, label }) => {
  const known = ids.filter(byId);
  if (!known.length || editing) return;
  stopTour();
  if (known.length === 1) return openNote(known[0]);
  clear(); show('map'); world.focus(null, null, new Set(known));
  toast(`${known.length} notes lit up${label ? `: ${label}` : ''}`, 'Clear', clear);
});
window.brain.onAwake((v) => world.setAwake(v));
// Some desktops never announce a restore, so any sign of life wakes the view too.
for (const sign of ['focus', 'pointermove', 'keydown']) addEventListener(sign, () => world.setAwake(true));
drawLegend();
const initial = await attempt('Could not read your notes', () => window.brain.list());
setNotes(initial || []);
world.intro();
document.body.classList.add('ready');
if (notes.some((n) => n.extra.sample === 'true')) {
  setTimeout(() => { if (!editing) toast('These are sample notes to explore', 'Clear them', async () => { await attempt('Could not clear the samples', () => window.brain.clearSamples()); clear(); setNotes(await window.brain.list()); }); }, 7000);
}
