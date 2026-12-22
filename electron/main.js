import { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, shell } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { connectAgent, disconnectAgent, listAgents } from './agents.js';
import { secretIn } from '../src/private.js';
import { readThought } from '../src/thought.js';
import { createBackups } from './backup.js';
import { openCapture, refreshShortcut, setShortcut, shortcutState } from './capture.js';
import { commandInstalled, commandPath, installCommand } from './command.js';
import { createImporter } from './import.js';
import { readSync, sync } from './sync.js';
import { createVault } from './vault.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

// Started only for the small capture box: no 3D, so leave the fast graphics chip asleep.
const wantsCapture = (argv) => argv.includes('--capture');
const small = wantsCapture(process.argv);
if (!small) app.commandLine.appendSwitch('force_high_performance_gpu');
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

let win;

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 880, minWidth: 860, minHeight: 560,
    backgroundColor: '#04050b',
    title: 'Digital Brain',
    icon: path.join(root, 'electron', 'icon.png'),
    show: false,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: '#aab4d6', height: 52 },
    webPreferences: { preload: path.join(root, 'electron', 'preload.cjs'), contextIsolation: true, sandbox: true },
  });
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  for (const [event, awake] of [['minimize', false], ['hide', false], ['restore', true], ['show', true], ['focus', true]]) win.on(event, () => win.webContents.send('window:awake', awake));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    if (input.key === 'F12' && !app.isPackaged) win.webContents.toggleDevTools();
  });
  win.on('closed', () => { win = null; });
  win.loadURL('app://brain/index.html');
}

/** `brain show` and `brain open` leave a small file; reading and removing it tells them the app is here. */
function showAsked(file) {
  let asked;
  try { asked = JSON.parse(fs.readFileSync(file, 'utf8')); fs.rmSync(file); } catch { return; } // already handled
  if (Array.isArray(asked.ids)) win?.webContents.send('notes:show', { ids: asked.ids.map(String), label: String(asked.label || '') });
}

function watch(vault) {
  let timer;
  const signal = path.join(vault.dir, '.show.json');
  fs.watch(vault.dir, (_type, name) => {
    if (name === '.show.json') return showAsked(signal);
    if (name && !name.endsWith('.md')) return;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try { win?.webContents.send('notes:changed', await vault.list()); } catch (err) { console.error('Could not re-read notes:', err); }
    }, 180);
  });
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_e, argv) => {
    if (wantsCapture(argv)) return openCapture(root);
    // Only the capture box is open, in a process set up without 3D: start the real app instead.
    if (small && !win) { app.relaunch({ args: process.argv.slice(1).filter((a) => a !== '--capture') }); return app.exit(0); }
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    protocol.handle('app', (req) => {
      const file = path.normalize(path.join(dist, decodeURIComponent(new URL(req.url).pathname)));
      if (!file.startsWith(dist + path.sep)) return new Response('Not found', { status: 404 });
      return net.fetch(pathToFileURL(file).href);
    });

    // BRAIN_DIR lets you point the app at any folder of Markdown notes.
    const dir = process.env.BRAIN_DIR || path.join(app.getPath('documents'), 'Digital Brain');
    const vault = createVault(dir, (f) => shell.trashItem(f));
    const backups = createBackups(path.join(os.homedir(), '.local/share/digital-brain/backups'), vault);
    const backUp = () => backups.snapshot().catch((err) => console.error('Could not back up the notes:', err));

    ipcMain.handle('capture:save', async (_e, { text, today }) => {
      const risk = secretIn(text), thought = readThought(text);
      if (!thought.title) throw new Error('There is nothing to save');
      await fs.promises.mkdir(dir, { recursive: true });
      // A secret gets a private note of its own, never a line on a page agents can read.
      if (today && !risk) return vault.today(text);
      return (await vault.save({ ...thought, category: 'ideas', source: 'Quick note', ...(risk ? { private: true } : {}) })).id;
    });
    ipcMain.on('capture:close', (e) => BrowserWindow.fromWebContents(e.sender)?.close());
    if (small) return openCapture(root);

    await vault.seed(path.join(root, 'sample-notes'));
    await backUp(); // before anything can change today
    setInterval(backUp, 3600000).unref();

    ipcMain.handle('notes:list', () => vault.list());
    ipcMain.handle('notes:save', (_e, note) => vault.save(note));
    ipcMain.handle('notes:remove', (_e, id) => vault.remove(id));
    ipcMain.handle('notes:clear-samples', () => vault.clearSamples());
    ipcMain.handle('notes:private', (_e, id, on) => vault.setPrivate(id, !!on));
    ipcMain.handle('notes:today', (_e, text) => vault.today(text));

    ipcMain.handle('backup:list', () => backups.list());
    ipcMain.handle('backup:changes', (_e, day) => backups.changes(day));
    ipcMain.handle('backup:restore', (_e, day, id) => backups.restore(day, id));

    const importer = createImporter(vault);
    ipcMain.handle('import:look', async (_e, kind) => {
      const picked = await dialog.showOpenDialog(win, kind === 'folder'
        ? { title: 'Choose a folder of notes', buttonLabel: 'Look inside', properties: ['openDirectory'] }
        : { title: 'Choose a Notion export or a note', buttonLabel: 'Look inside', properties: ['openFile'], filters: [{ name: 'Notion export or notes', extensions: ['zip', 'md', 'markdown', 'txt'] }] });
      return picked.canceled ? null : importer.look(picked.filePaths[0]);
    });
    ipcMain.handle('import:run', (_e, picks, category) => importer.run(picks, category));

    ipcMain.handle('shortcut:get', () => shortcutState(root));
    ipcMain.handle('shortcut:set', (_e, on) => setShortcut(root, on));
    refreshShortcut(root).catch((err) => console.error('Could not update the shortcut:', err));

    // Only what the settings page shows; the server's address stays out of the window.
    const cloud = async () => { const c = await readSync(); return c && { last: c.last, count: c.count || 0, problem: c.problem }; };
    ipcMain.handle('sync:get', cloud);
    ipcMain.handle('sync:run', async () => { const done = await sync(vault); return { ...(await cloud()), done }; });

    ipcMain.handle('vault:reveal', () => shell.openPath(vault.dir));
    ipcMain.handle('link:open', (_e, url) => {
      if (!/^(https?|mailto):/i.test(url)) throw new Error('Only web and email links can be opened');
      return shell.openExternal(url);
    });

    const script = path.join(root, 'dist-cli', 'brain.mjs');
    const agents = async () => ({ command: await commandInstalled(), agents: await listAgents() });
    ipcMain.handle('agents:list', agents);
    ipcMain.handle('agents:install', async () => { await installCommand(script, dir); return agents(); });
    ipcMain.handle('agents:set', async (_e, id, on) => {
      if (on) { if (!(await commandInstalled())) await installCommand(script, dir); await connectAgent(id, commandPath()); }
      else await disconnectAgent(id);
      return agents();
    });
    // Keep an installed command in step with this version of the app.
    if (!process.env.BRAIN_DIR && await commandInstalled()) installCommand(script, dir).catch((err) => console.error('Could not update the brain command:', err));

    createWindow();
    watch(vault);
  });
}
