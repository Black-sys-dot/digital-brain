// Everything you can do while walking around as the person: prompts, the computer, and the things in the room.
import { CATS, findNote, search } from './graph.js';
import { h, renderMarkdown } from './markdown.js';
import { createMusic } from './music.js';

const short = (t) => (t.length > 40 ? `${t.slice(0, 38).trimEnd()}…` : t);

/** app: { world, stage, notes(), linksOf(id), openNote(id, how), openLink, newNote(), edit(n), toast, stopTour } */
export function createPlayer(app) {
  const { world, stage } = app, $ = (s) => document.querySelector(s);
  const prompt = $('#prompt'), screen = $('#computer'), music = createMusic(), TODAY = 'today';
  let seat = null, told = false, offer = null, last = null, wait = 0, desk = { id: null, text: '' };
  const playing = () => world.view === 'player';
  const daysAgo = (n) => Math.floor((Date.now() - new Date(`${n.created}T12:00`)) / 86400000);
  /** Something from a while back if there is any, so old thoughts come round again. */
  const older = () => { const all = app.notes().filter((n) => n.id !== last && daysAgo(n) >= 7); const n = all[(Math.random() * all.length) | 0]; if (n) last = n.id; return n; };
  const when = (n) => { const d = daysAgo(n); return d < 14 ? `${d} days ago` : d < 60 ? `${Math.round(d / 7)} weeks ago` : d < 700 ? `${Math.round(d / 30)} months ago` : `${Math.round(d / 365)} years ago`; };
  const any = () => { const all = app.notes().filter((n) => n.id !== last); const n = all[(Math.random() * all.length) | 0] || app.notes()[0]; last = n?.id; return n; };

  /** Holds the mouse so moving it looks around. The system may refuse, and then dragging still
   *  works. Asking without any mouse connected would crash Electron on Wayland. */
  const grab = () => { if (playing() && !busy() && matchMedia('(any-pointer: fine)').matches) Promise.resolve(stage.requestPointerLock()).catch(() => {}); };
  const free = () => { if (document.pointerLockElement) document.exitPointerLock(); };
  const busy = () => !screen.hidden || document.body.classList.contains('paneled') || document.activeElement?.tagName === 'INPUT';

  const WORDS = {
    computer: () => 'Use the computer', armchair: () => 'Sit and read', lamp: () => (world.lampsOn ? 'Turn the lamps off' : 'Turn the lamps on'), music: () => (music.on ? 'Stop the music' : 'Play music'),
    bench: () => 'Write down an idea', robot: () => (offer ? `Read “${short(offer.title)}”` : 'Talk to the robot'), pond: () => 'Throw a pebble', mushroom: () => 'Bounce',
  };
  function drawPrompt() {
    const id = world.aim, on = playing() && !busy();
    let text = null;
    if (on && seat) text = seat === 'computer' ? 'Use the computer' : 'Read another note';
    else if (on && id) text = id.startsWith('thing:') ? WORDS[id.slice(6)]?.() : 'Read this note';
    if (id !== 'thing:robot') offer = null;
    document.body.classList.toggle('aiming', !!text);
    prompt.hidden = !text;
    if (text) prompt.replaceChildren(h('kbd', {}, 'E'), text, ...(seat ? [h('kbd', {}, 'W'), 'Stand up'] : []));
  }
  /** Call when a panel opens or closes. */
  function hands() { world.busy = busy(); if (playing() && busy()) { world.rig.keys.clear(); free(); } drawPrompt(); }

  function read() { const n = any(); if (n) app.openNote(n.id, { fly: false }); }
  function use(thing) {
    app.stopTour();
    const inside = playing();
    if (thing === 'computer') { if (inside) { seat = 'computer'; world.sit('computer'); } clearTimeout(wait); wait = setTimeout(() => openComputer(), inside ? 750 : 0); }
    if (thing === 'armchair') { if (inside) { seat = 'armchair'; world.sit('armchair'); clearTimeout(wait); wait = setTimeout(read, 1100); } else world.send('read'); }
    if (thing === 'bench') { if (inside) app.newNote(); else world.send('tinker'); }
    if (thing === 'lamp') world.lampsOn = !world.lampsOn;
    if (thing === 'music') app.toast(music.toggle() ? 'Music on' : 'Music off');
    if (thing === 'robot') {
      if (offer) { const n = offer; offer = null; app.openNote(n.id, { fly: false }); }
      else {
        const back = older(), n = back || any(), line = back ? `${when(n)[0].toUpperCase()}${when(n).slice(1)} you wrote “${short(n.title)}”` : n ? `You have ${app.notes().length} notes. Remember “${short(n.title)}”?` : 'It is empty in here. Write your first note!';
        if (inside) { offer = n; app.toast(line); } else app.toast(line, n && 'Read it', () => app.openNote(n.id, { fly: false }));
      }
    }
    if (thing === 'pond') { world.splash(); music.plop(); }
    if (thing === 'mushroom') world.hop(6.4);
    drawPrompt();
  }
  /** E, or a click: whatever you are looking at. */
  function act() {
    if (busy()) return;
    if (seat === 'computer') return openComputer();
    if (seat === 'armchair') return read();
    const id = world.aim; if (!id) return;
    if (id.startsWith('thing:')) use(id.slice(6)); else app.openNote(id, { fly: false });
  }
  function stand() { clearTimeout(wait); if (seat) { seat = null; world.stand(); } drawPrompt(); }

  // ---- The computer --------------------------------------------------------
  const dateNow = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const todays = () => app.notes().find((n) => n.id === `daily-${dateNow()}`);
  const line = h('input', { type: 'text', placeholder: 'What is on your mind today?', 'aria-label': 'Add a line to today', autocomplete: 'off' });
  const jot = h('form', { class: 'jot', onsubmit: async (e) => { e.preventDefault(); const text = line.value.trim(); if (!text) return; if (await app.addToday(text)) { line.value = ''; drawPage(); } line.focus(); } }, line, h('button', { class: 'main' }, 'Add'));
  const list = h('ul', {}), page = h('article', { tabindex: '-1' }), count = h('span', { class: 'dim' });
  const box = h('input', { type: 'text', placeholder: 'Search your notes', 'aria-label': 'Search your notes', autocomplete: 'off', spellcheck: 'false' });
  screen.append(
    h('div', { class: 'top' }, h('b', {}, 'My notes'), count, h('span', { class: 'spacer' }), h('button', { class: 'main', onclick: () => { leaveScreen(); app.newNote(); } }, 'New note'), h('button', { class: 'quiet', title: 'Leave the computer (Esc)', onclick: () => closeComputer() }, 'Leave')),
    h('div', { class: 'desk' }, h('nav', { 'aria-label': 'Notes' }, box, list), page));
  const shown = () => (desk.text.trim() ? search(app.notes(), desk.text) : [...app.notes()].sort((a, b) => b.created.localeCompare(a.created)));
  function drawList() {
    const all = shown(); count.textContent = String(app.notes().length);
    list.replaceChildren(...(desk.text.trim() ? [] : [h('li', {}, h('button', { class: 'today', style: { '--c': '#f2a93b' }, 'aria-current': String(desk.id === TODAY), onclick: () => { turnTo(TODAY); line.focus(); } }, 'Today'))]), ...(all.length ? all.slice(0, 200).map((n) => h('li', {}, h('button', { style: { '--c': CATS[n.category].color }, 'aria-current': String(n.id === desk.id), onclick: () => turnTo(n.id) }, n.title))) : [h('li', { class: 'dim' }, 'Nothing matches yet')]));
  }
  function drawToday() {
    const n = todays(), held = document.activeElement === line, go = (ref) => { const t = findNote(app.notes(), ref); if (t) turnTo(t.id); };
    page.style.setProperty('--c', '#f2a93b');
    page.replaceChildren(h('h1', {}, new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })), jot,
      h('div', { class: 'prose' }, n?.body ? renderMarkdown(n.body, { onNote: go, onLink: app.openLink, exists: (r) => !!findNote(app.notes(), r) }) : h('p', { class: 'dim' }, 'Nothing yet today. Each line you add here goes on one page, with the time.')),
      ...(n ? [h('button', { class: 'quiet', onclick: () => { leaveScreen(); app.edit(n); } }, 'Edit this page')] : []));
    if (held) line.focus({ preventScroll: true });
  }
  function drawPage() {
    if (desk.id === TODAY) return drawToday();
    const n = app.notes().find((x) => x.id === desk.id);
    if (!n) return page.replaceChildren(h('p', { class: 'dim' }, app.notes().length ? 'Pick a note on the left.' : 'No notes yet. Write the first one.'));
    const near = app.linksOf(n.id).slice(0, 8), go = (ref) => { const t = findNote(app.notes(), ref); if (t) turnTo(t.id); };
    page.style.setProperty('--c', CATS[n.category].color);
    page.replaceChildren(h('div', { class: 'head' }, h('span', { class: 'chip' }, CATS[n.category].name), h('span', { class: 'meta' }, [n.source, n.created].filter(Boolean).join(', ')), h('span', { class: 'spacer' }), h('button', { class: 'quiet', onclick: () => { leaveScreen(); app.edit(n); } }, 'Edit')),
      h('h1', {}, n.title), h('div', { class: 'prose' }, n.body ? renderMarkdown(n.body, { onNote: go, onLink: app.openLink, exists: (r) => !!findNote(app.notes(), r) }) : h('p', { class: 'dim' }, 'This note is empty.')),
      ...(near.length ? [h('h2', {}, 'Connected'), h('div', { class: 'links' }, near.map((l) => { const o = app.notes().find((x) => x.id === (l.a === n.id ? l.b : l.a)); return h('button', { style: { '--c': CATS[o.category].color }, onclick: () => turnTo(o.id) }, o.title); }))] : []));
    page.scrollTop = 0;
  }
  function turnTo(id) { desk.id = id; drawList(); drawPage(); list.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' }); }
  function openComputer(id) {
    if (!screen.hidden) return;
    desk.id = app.notes().some((n) => n.id === id) && id !== todays()?.id ? id : TODAY;
    screen.hidden = false; hands(); turnTo(desk.id); (desk.id === TODAY ? line : box).focus({ preventScroll: true });
  }
  const letGo = () => { screen.hidden = true; box.blur(); line.blur(); };
  function leaveScreen() { letGo(); desk.back = true; }
  function closeComputer() { letGo(); hands(); grab(); }
  box.addEventListener('input', () => { desk.text = box.value; const first = shown()[0]; if (first && desk.text.trim()) desk.id = first.id; drawList(); drawPage(); });
  box.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault(); const all = shown(), i = all.findIndex((n) => n.id === desk.id), n = all[Math.max(0, Math.min(all.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]; if (n) turnTo(n.id);
  });

  document.addEventListener('pointerlockchange', () => document.body.classList.toggle('locked', !!document.pointerLockElement));
  document.addEventListener('focusin', (e) => { if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) hands(); });
  document.addEventListener('focusout', () => setTimeout(hands));

  return {
    use, act, stand, grab, hands, drawPrompt,
    get computing() { return !screen.hidden; }, closeComputer,
    /** The editor was opened from the computer and is done, so go back to the screen. */
    backToScreen(id) { if (!desk.back) return false; desk.back = false; openComputer(id); return true; },
    forgetScreen() { desk.back = false; },
    refresh() { if (!screen.hidden) { drawList(); if (desk.id !== TODAY && !app.notes().some((n) => n.id === desk.id)) desk.id = TODAY; drawPage(); } },
    /** Call after every change of view. */
    viewChanged() {
      const on = playing(); document.body.classList.toggle('playing', on);
      if (!on) { seat = null; clearTimeout(wait); if (!screen.hidden) letGo(); free(); }
      else if (!told) { told = true; app.toast('Mouse to look, W A S D to walk, Shift to run, E to use things, Esc for the mouse', 'Got it', () => {}); }
      hands();
    },
  };
}
