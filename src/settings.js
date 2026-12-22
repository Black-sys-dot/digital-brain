// The settings side panel: notes to check, quick note, cloud notes, bringing notes in, backups, and looks.
import { CATS } from './graph.js';
import { h } from './markdown.js';
import { CHOICES, looks, setLooks } from './prefs.js';
import { isPrivate, needsReview } from './private.js';

const s = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const day = (d) => new Date(`${d}T12:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'long' });
function ago(iso) {
  const min = Math.round((Date.now() - new Date(iso)) / 60000);
  return min < 1 ? 'just now' : min < 60 ? `${s(min, 'minute')} ago` : min < 1440 ? `${s(Math.round(min / 60), 'hour')} ago` : `${s(Math.round(min / 1440), 'day')} ago`;
}

/** app: { panel, notes(), open(): is this panel showing, close(), reload(), openNote(id), attempt, toast, world } */
export function createSettings(app) {
  const { panel, attempt, toast } = app, api = window.brain;
  let keep = 0;
  const row = (name, about, ...buttons) => h('li', {}, h('div', {}, h('strong', {}, name), about && h('span', {}, about)), ...buttons);
  const button = (label, what, fn, cls = 'quiet') => h('button', { class: cls, onclick: async (e) => { const b = e.currentTarget; b.disabled = true; try { await attempt(what, fn); } finally { b.disabled = false; } } }, label);
  function frame(title, back, ...rest) {
    panel.style.setProperty('--c', '#f2a93b');
    panel.replaceChildren(
      h('div', { class: 'top' }, back && h('button', { class: 'quiet back', onclick: back }, 'Back'), h('b', {}, title), h('span', { class: 'spacer' }), h('button', { class: 'quiet close', 'aria-label': 'Close', title: 'Close (Esc)', onclick: app.close }, '✕')),
      h('div', { class: 'scroll' }, rest));
  }

  async function draw() {
    const [shortcut, cloud, backups] = await Promise.all([api.shortcut(), api.cloud(), api.backups()].map((p) => p.catch((err) => { console.error(err); return null; })));
    if (!app.open()) return;
    const check = app.notes().map((n) => [n, needsReview(n)]).filter(([, risk]) => risk), hidden = app.notes().filter(isPrivate).length;
    const decide = (n, on) => async () => { await api.setPrivate(n.id, on); await app.reload(); await redraw(); };
    const swatches = (what, name) => h('div', { class: 'field' }, h('span', {}, name), h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': name }, CHOICES[what].map((c, i) => h('button', { style: { '--s': c }, role: 'radio', 'aria-checked': String(looks()[what] === c), 'aria-label': `${name} ${i + 1}`, onclick: (e) => { app.world.setLooks(setLooks({ [what]: c })); e.currentTarget.parentElement.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b === e.currentTarget))); } }))));
    const light = h('div', { class: 'choice', role: 'radiogroup', 'aria-label': 'Light' }, [['clock', 'Follow the clock'], ['day', 'Always day'], ['night', 'Always night']].map(([v, name]) => h('label', {}, h('input', { type: 'radio', name: 'light', value: v, checked: looks().light === v, onchange: () => app.world.setLooks(setLooks({ light: v })) }), name)));
    frame('Settings', null,
      check.length > 0 && [h('h2', {}, 'Please check'), h('p', { class: 'dim' }, `${check.length === 1 ? 'This note looks' : 'These notes look'} like ${check.length === 1 ? 'it holds' : 'they hold'} something secret. AI agents can’t see ${check.length === 1 ? 'it' : 'them'} until you decide.`),
        h('ul', { class: 'agents' }, check.slice(0, 60).map(([n, risk]) => h('li', { class: 'stack' }, h('div', {}, h('button', { class: 'name', onclick: () => app.openNote(n.id) }, n.title), h('span', {}, `May contain ${risk}`)), h('p', {}, button('Keep private', 'Could not mark it', decide(n, true), 'main'), button('Agents may read it', 'Could not mark it', decide(n, false))))))],
      h('h2', {}, 'Quick note'),
      h('p', { class: 'dim' }, 'Write a thought from anywhere, even when this app is closed.'),
      shortcut?.able ? h('ul', { class: 'agents' }, row(shortcut.keys, shortcut.on ? 'On' : 'Off', button(shortcut.on ? 'Turn off' : 'Turn on', 'Could not change the shortcut', async () => { const r = await api.setShortcut(!shortcut.on); if (r.on) toast(`Press ${r.keys} anywhere to write a note`); await redraw(); }, shortcut.on ? 'quiet' : 'main')))
        : [h('p', { class: 'dim small' }, 'This desktop does not let apps add shortcuts. In your system’s keyboard settings, make one that runs:'), h('pre', { class: 'sample' }, shortcut?.command || 'digital-brain --capture')],
      cloud && [h('h2', {}, 'Cloud notes'), h('ul', { class: 'agents' }, row(cloud.count ? `${s(cloud.count, 'page')} kept up to date` : 'Nothing copied yet', cloud.problem ? `Last try failed: ${cloud.problem}` : cloud.last ? `Checked ${ago(cloud.last)}` : 'Not checked yet',
        button('Check now', 'Could not check', async () => { const { done } = await api.syncNow(); await app.reload(); await redraw(); const n = done.added.length + done.updated.length + done.removed.length; toast(n ? `${s(n, 'page')} changed` : 'Everything is up to date'); })))],
      h('h2', {}, 'Bring in notes'),
      h('p', { class: 'dim' }, 'You choose what comes in. The originals are not changed.'),
      h('ul', { class: 'agents' }, row('A folder', 'Markdown or text files, such as an Obsidian vault', button('Choose', 'Could not read that folder', () => look('folder'), 'main')), row('A Notion export', 'In Notion: Export, then “Markdown & CSV”', button('Choose', 'Could not read that file', () => look('file'), 'main'))),
      h('h2', {}, 'Backups'),
      backups?.length ? [h('p', { class: 'dim' }, 'A copy is saved each day your notes change.'), h('ul', { class: 'agents' }, backups.map((b) => row(day(b.day), s(b.notes, 'note'), button('Look', 'Could not open that backup', () => compare(b.day)))))] : h('p', { class: 'dim' }, 'The first copy is saved the next time you open the app.'),
      h('h2', {}, 'Your character'), swatches('hoodie', 'Hoodie'), swatches('hair', 'Hair'), swatches('skin', 'Skin'),
      h('h2', {}, 'Room light'), light,
      h('p', { class: 'dim small' }, `${hidden ? `${s(hidden, 'private note')}. ` : ''}Private notes are hidden from agents that use the brain command or tools. They are still ordinary files, so a program that opens your notes folder directly can read them. Don’t keep passwords here; a password manager is safer.`));
  }
  async function redraw() { keep = panel.querySelector('.scroll')?.scrollTop || 0; await draw(); if (app.open()) panel.querySelector('.scroll').scrollTop = keep; }

  // ---- Bringing notes in ----
  async function look(kind) {
    const found = await api.importLook(kind);
    if (!found || !app.open()) return;
    if (!found.notes.length) return toast('No notes with text were found there');
    const picks = new Set(found.notes.filter((n) => !n.already).map((n) => n.i)), groups = Map.groupBy(found.notes, (n) => n.folder);
    const go = h('button', { class: 'main wide' }), all = h('input', { type: 'checkbox' }), boxes = new Map();
    const count = () => { go.textContent = picks.size ? `Add ${s(picks.size, 'note')}` : 'Choose some notes'; go.disabled = !picks.size; all.checked = picks.size === found.notes.length; all.indeterminate = picks.size > 0 && !all.checked; };
    const set = (list, on) => { for (const n of list) { if (on) picks.add(n.i); else picks.delete(n.i); boxes.get(n.i).checked = on; } count(); };
    all.addEventListener('change', () => set(found.notes, all.checked));
    const category = h('select', { 'aria-label': 'Category' }, h('option', { value: '' }, 'Choose a category for me'), Object.entries(CATS).map(([k, c]) => h('option', { value: k }, `All in ${c.name}`)));
    go.addEventListener('click', async () => {
      go.disabled = true;
      const done = await attempt('Could not add the notes', () => api.importRun([...picks], category.value));
      await app.reload(); if (!done) return count();
      toast(`Added ${s(done.added, 'note')}${done.hidden ? `. ${done.hidden} may hold a password, so ${done.hidden === 1 ? 'it is' : 'they are'} private` : ''}`);
      if (app.open()) await draw();
    });
    const risky = found.notes.filter((n) => n.risk).length, already = found.notes.filter((n) => n.already).length;
    frame(`From ${found.from}`, draw,
      h('p', { class: 'dim' }, [`Found ${s(found.notes.length, 'note')}.`, already && `${already} ${already === 1 ? 'is' : 'are'} already here.`, risky && `${risky} may hold a password or key and will be private.`, found.skipped && `${s(found.skipped, 'file')} too large or too many were left out.`].filter(Boolean).join(' ')),
      category, go,
      h('label', { class: 'pick all' }, all, h('strong', {}, 'All')),
      [...groups].map(([folder, list]) => [folder && h('button', { class: 'folder', title: 'Choose or clear this folder', onclick: () => set(list, !list.every((n) => picks.has(n.i))) }, folder),
        list.map((n) => { const b = h('input', { type: 'checkbox', checked: picks.has(n.i), onchange: () => set([n], b.checked) }); boxes.set(n.i, b); return h('label', { class: 'pick', style: { '--c': CATS[n.category].color } }, b, h('span', {}, n.title), h('em', {}, n.already ? 'Already here' : n.risk ? 'Private' : CATS[n.category].name)); })]));
    count();
  }

  // ---- Backups ----
  async function compare(when) {
    const list = await api.backupChanges(when);
    if (!app.open()) return;
    frame(day(when), draw,
      h('p', { class: 'dim' }, list.length ? 'Notes that were deleted or changed since then. Bringing one back never replaces a note you have now.' : 'Nothing was deleted or changed since then.'),
      h('ul', { class: 'agents' }, list.map((c) => row(c.title, c.state === 'missing' ? 'Deleted since' : 'Changed since', button('Bring back', 'Could not bring it back', async () => { await api.restore(when, c.id); await app.reload(); toast(c.state === 'missing' ? `“${c.title}” is back` : 'The older version is back beside the new one'); await compare(when); }, 'main')))));
  }
  return { draw };
}
