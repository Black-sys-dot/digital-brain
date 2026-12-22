// Quick capture: a small box for one thought, opened by a shortcut that works anywhere, even with the app closed.
// The desktop owns the shortcut and starts the app with --capture, so nothing has to run in the background.
import { app, BrowserWindow, screen } from 'electron';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const ID = 'digital-brain-capture.desktop', ACTION = [ID, '_launch', 'Digital Brain', 'Quick note'];
const [SHIFT, CTRL, ALT, META] = [0x02000000, 0x04000000, 0x08000000, 0x10000000], N = 0x4e;
// Key remappers turn Win and Ctrl into each other, so each form Win+Alt+N can arrive in is taken.
const KEYS = [META | ALT | N, CTRL | ALT | N, META | CTRL | N];
const file = () => path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share'), 'applications', ID);
const run = (cmd, args) => new Promise((resolve, reject) => execFile(cmd, args, { timeout: 8000 }, (err, out, said) => (err ? reject(new Error(said.trim() || err.message)) : resolve(out.trim()))));
const kde = (method, ...args) => run('busctl', ['--user', 'call', 'org.kde.kglobalaccel', '/kglobalaccel', 'org.kde.KGlobalAccel', method, ...args.map(String)]);
const name = (k) => [k & META && 'Win', k & CTRL && 'Ctrl', k & ALT && 'Alt', k & SHIFT && 'Shift', String.fromCharCode(k & 0xffff)].filter(Boolean).join(' + ');

function command(root) {
  const parts = process.env.APPIMAGE ? [process.env.APPIMAGE] : app.isPackaged ? [process.execPath] : [process.execPath, path.resolve(root)];
  return [...parts, '--capture'].map((p) => `"${p.replace(/(["`$\\])/g, '\\$1').replace(/%/g, '%%')}"`).join(' ');
}
const entry = (root) => `[Desktop Entry]\nType=Application\nName=Digital Brain quick note\nComment=Write one thought into your brain\nExec=${command(root)}\nIcon=digital-brain-book\nNoDisplay=true\nStartupNotify=false\nX-KDE-Shortcuts=Meta+Alt+N\n`;

export async function shortcutState(root) {
  const on = await fs.access(file()).then(() => true, () => false);
  const able = await kde('isGlobalShortcutAvailable', 'is', KEYS[0], ID).then(() => true, () => false);
  let keys = [];
  if (on && able) keys = (await kde('shortcut', 'as', 4, ...ACTION).catch(() => 'ai 0')).split(' ').slice(2).map(Number).filter(Boolean);
  // The person may have chosen their own keys in the system settings; show those.
  return { on: on && (!able || keys.length > 0), able, keys: name(!keys.length || keys.includes(KEYS[0]) ? KEYS[0] : keys[0]), command: command(root) };
}
export async function setShortcut(root, on) {
  if (!on) {
    await kde('unregister', 'ss', ID, '_launch').catch(() => {});
    await fs.rm(file(), { force: true });
    return shortcutState(root);
  }
  const free = [];
  for (const k of KEYS) if (/true/.test(await kde('isGlobalShortcutAvailable', 'is', k, ID))) free.push(k);
  if (!free.length) throw new Error('Those keys are taken by another app');
  await fs.mkdir(path.dirname(file()), { recursive: true });
  await fs.writeFile(file(), entry(root));
  await run('kbuildsycoca6', []).catch(() => {}); // so the desktop knows the entry before it is asked to start it
  await kde('doRegister', 'as', 4, ...ACTION);
  await kde('setShortcut', 'asaiu', 4, ...ACTION, free.length, ...free, 6); // 6 = active now, and these exact keys
  return shortcutState(root);
}
/** The app may have moved since the shortcut was made. */
export async function refreshShortcut(root) {
  const have = await fs.readFile(file(), 'utf8').catch(() => null);
  if (have !== null && have !== entry(root)) await fs.writeFile(file(), entry(root));
}

let box = null;
export function openCapture(root) {
  if (box) { box.show(); box.focus(); return box; }
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea, width = 664, height = 236;
  box = new BrowserWindow({
    width, height, x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + area.height * 0.24),
    frame: false, transparent: true, resizable: false, maximizable: false, fullscreenable: false, alwaysOnTop: true, skipTaskbar: true, show: false,
    title: 'Quick note', icon: path.join(root, 'electron', 'icon.png'), backgroundColor: '#00000000',
    webPreferences: { preload: path.join(root, 'electron', 'capture.cjs'), contextIsolation: true, sandbox: true },
  });
  box.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  box.webContents.on('will-navigate', (e) => e.preventDefault());
  box.once('ready-to-show', () => { box.show(); box.focus(); });
  box.on('closed', () => { box = null; });
  box.loadURL('app://brain/capture.html');
  return box;
}
