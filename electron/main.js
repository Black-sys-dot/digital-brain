import { app, BrowserWindow, ipcMain, Menu, net, protocol, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { connectAgent, disconnectAgent, listAgents } from './agents.js';
import { commandInstalled, commandPath, installCommand } from './command.js';
import { createVault } from './vault.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

app.commandLine.appendSwitch('force_high_performance_gpu');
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
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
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
    await vault.seed(path.join(root, 'sample-notes'));

    ipcMain.handle('notes:list', () => vault.list());
    ipcMain.handle('notes:save', (_e, note) => vault.save(note));
    ipcMain.handle('notes:remove', (_e, id) => vault.remove(id));
    ipcMain.handle('notes:clear-samples', () => vault.clearSamples());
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
