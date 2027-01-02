// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, net, Notification, powerMonitor, protocol, safeStorage, screen, session, shell, systemPreferences, Tray, type IpcMainEvent, type IpcMainInvokeEvent, type MenuItemConstructorOptions } from 'electron';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { WebSocket } from 'ws';

import { screenLock } from '../../../src/main/screen/lock';
import { createSecretBoxFor, isReleaseBuild } from '../../../src/main/secret-box';
import type { FileRef, MessageBox, ShellCommand, ShellNotification } from '../../src/shell/contract';
import { APP_POLICY, APP_URL, bundleFile, FILE_POLICY, isBundled, linkAmong, PAGE_POLICY, PARTS_POLICY, pathOfLink, SCHEME, typeOf, withBridge } from './addresses';
import { CHANNEL, type ShellInfo, type SyncAnswer } from './channels';
import { createFiles } from './files';
import { watchLock } from './lock';
import { MICROPHONE_SETTINGS, pagePermission } from './permissions';
import { createSockets, type WsConstructor } from './sockets';
import { createVault } from './vault';
import { guardWebview, isBrowserUrl, isWebPageUrl, WEB_PARTITION, webPageMayLoad, webPagePermission } from './web-pages';
import { DEFAULT_SIZE, FIRST_SIZES, MIN_SIZE, placeBeside, readWindowState, usableBounds, writeWindowState, type WindowState } from './window-state';
import { clampZoom, zoomFactor } from './zoom';

// Axiboard Remote: the phone app (exported for the web) in a window, and what a
// phone gives it natively: the keychain, files, notifications, connections.
// It drives Axiboard on another computer; nothing of Axiboard runs here. A tab,
// Stats, a note… can be in a window of its own beside the main one, as on DeX:
// another page of the same app, with a connection of its own.

const APP_ID = 'com.axiumine.axiboard.remote';
const platform = process.platform === 'darwin' || process.platform === 'win32' ? process.platform : 'linux';
// A page that closes by itself is loaded again, so many times in this long.
const CRASH_WINDOW_MS = 60_000;
const MAX_CRASHES = 3;
// For development, never in a packaged app: the page from Metro (npm run desktop:dev), and data of its own.
const devUrl = app.isPackaged ? null : process.env.AXIBOARD_REMOTE_URL || null;
const defaultUserData = app.getPath('userData');
if (process.env.AXIBOARD_REMOTE_DATA_DIR) app.setPath('userData', path.resolve(process.env.AXIBOARD_REMOTE_DATA_DIR));
app.setAppUserModelId(APP_ID);

protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } }]);

/** A window with the app's page in it. `spec`: what a window of its own shows (src/windows/window-spec.ts); null for the main one. */
type View = {
  window: BrowserWindow;
  spec: string | null;
  sockets: ReturnType<typeof createSockets>;
  /** The page hears commands once it is up. */
  ready: boolean;
  crashes: number[];
  /** Who waits to know whether it closed or, for the main window, whether its page lets it. */
  closing: ((gone: boolean) => void)[];
  /** The main window is closing: `asks` until its page has let it go, then `goes`. */
  leaving: 'no' | 'asks' | 'goes';
};

if (!app.requestSingleInstanceLock()) app.quit();
else start();

function start() {
  const userData = app.getPath('userData');
  const bundle = path.join(app.getAppPath(), 'out', 'web');
  const stateFile = path.join(userData, 'window.json');
  const startUrl = devUrl ?? APP_URL;
  const pages = new Map<string, { html: string; policy: string }>();
  const shownNotifications = new Map<string, { notification: Notification; data: ShellNotification }>();

  const views = new Map<number, View>(); // by the id of the window's contents
  let main: View | null = null;
  let tray: Tray | null = null;
  let keepText: string | null = null;
  let quitting = false;
  /** The system's session ends: nothing may hold that. */
  let ending = false;
  let state: WindowState = readWindowState(stateFile);
  const keep = (change: Partial<WindowState>) => {
    state = { ...state, ...change };
    writeWindowState(stateFile, state);
  };
  // What the main page has to hear once it is up (a pairing link can start the app).
  const commands: ShellCommand[] = [];
  const opening = linkAmong(process.argv);
  if (opening) commands.push({ type: 'open-path', path: opening });

  const files = createFiles({ document: path.join(userData, 'files'), cache: path.join(userData, 'transfer') });
  // The mode is the build's: the release workflow's builds use the system keychain, any other build on a Mac its own key (secret-box.ts).
  const secrets = createSecretBoxFor({
    service: 'Axiboard Remote secret key',
    dataDir: process.env.AXIBOARD_REMOTE_DATA_DIR,
    defaultDataDir: defaultUserData,
    releaseBuild: isReleaseBuild(),
    platform,
    safeStorage: () => safeStorage,
  });
  const vault = createVault({
    file: path.join(userData, 'computers.json'),
    cipher: secrets,
    warn: (message) => console.warn(message),
  });
  const send = ({ window }: View, channel: string, value: unknown) => {
    if (!window.isDestroyed()) window.webContents.send(channel, value);
  };

  function command(value: ShellCommand) {
    if (main?.ready) send(main, CHANNEL.command, value);
    else commands.push(value);
  }

  function bringToFront(window: BrowserWindow) {
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  }
  function show() {
    if (!main) createMain();
    bringToFront(main!.window);
  }

  function openLink(link: unknown) {
    const to = pathOfLink(link);
    if (to) command({ type: 'open-path', path: to });
    if (app.isReady()) show();
  }

  // --- The windows ---

  const factor = () => zoomFactor(state.pointer, state.zoom);
  function zoomAll() {
    for (const { window } of views.values()) window.webContents.setZoomFactor(factor());
  }
  function zoomTo(step: number) {
    keep({ zoom: clampZoom(step) });
    zoomAll();
  }

  /** A window with the app's page, and what every one of them does. */
  function openView(spec: string | null, title: string, place: object): View {
    const created = new BrowserWindow({
      ...place,
      minWidth: MIN_SIZE.width,
      minHeight: MIN_SIZE.height,
      title,
      backgroundColor: '#111118',
      show: false,
      autoHideMenuBar: true,
      ...(platform === 'linux' ? { icon: path.join(app.getAppPath(), 'out', 'icon.png') } : {}),
      webPreferences: {
        preload: path.join(app.getAppPath(), 'out', 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webviewTag: true,
        spellcheck: false,
        zoomFactor: factor(),
      },
    });
    const contents = created.webContents;
    const { id } = contents;
    const view: View = {
      window: created,
      spec,
      ready: false,
      crashes: [],
      closing: [],
      leaving: 'no',
      sockets: createSockets({ WebSocket: WebSocket as unknown as WsConstructor, emit: (event) => send(view, CHANNEL.socketEvent, event) }),
    };
    views.set(id, view);
    created.once('ready-to-show', () => created.show());
    // The page is the phone app's, and says its name.
    created.on('page-title-updated', (event) => event.preventDefault());
    created.on('closed', () => {
      views.delete(id);
      view.sockets.closeAll();
      for (const done of view.closing.splice(0)) done(true);
    });
    // Windows is shutting down, or the user signs out.
    const end = () => {
      quitting = true;
      ending = true;
    };
    created.on('query-session-end', end);
    created.on('session-end', end);
    created.on('focus', () => send(view, CHANNEL.focus, true));
    created.on('blur', () => send(view, CHANNEL.focus, false));
    created.on('minimize', () => send(view, CHANNEL.focus, false));
    contents.on('did-start-navigation', (details) => {
      // Loaded again (a new theme): what the last page held goes with it.
      if (!details.isMainFrame || details.isSameDocument) return;
      view.ready = false;
      view.sockets.closeAll();
    });
    // The page holds its unload while something in it is unsaved, and Electron then keeps the window without a word. Only
    // the main one, as it closes, is asked for it: what loads its page again, or closes one of its own, has asked before.
    contents.on('will-prevent-unload', (event) => {
      const asks = view.leaving === 'asks' && !ending;
      view.leaving = 'no';
      if (asks) askToLeave(view);
      else event.preventDefault();
    });
    // A frame holds a page of the app's own: the one of an HTML file can send itself to another page of its project, which the app shows.
    contents.on('will-frame-navigate', (event) => {
      if (event.isMainFrame || event.url.startsWith(`${SCHEME}://page/`)) return;
      event.preventDefault();
      send(view, CHANNEL.pageGoes, event.url);
    });
    contents.on('did-finish-load', () => contents.setZoomFactor(factor()));
    contents.on('render-process-gone', (_event, details) => {
      if (details.reason === 'clean-exit') return;
      view.sockets.closeAll();
      view.ready = false;
      view.crashes = [...view.crashes.filter((at) => Date.now() - at < CRASH_WINDOW_MS), Date.now()];
      if (created.isDestroyed()) return;
      if (view.crashes.length <= MAX_CRASHES) {
        contents.reload();
        return;
      }
      // It would only go on: the user says when to try again.
      void dialog.showMessageBox(created, { type: 'error', message: `${title} stopped working`, detail: `Its window closed by itself ${view.crashes.length} times (${details.reason}).`, buttons: ['Try again', spec ? 'Close' : 'Quit'], defaultId: 0, cancelId: 1, noLink: true }).then(({ response }) => {
        view.crashes = [];
        if (response === 0) contents.reload();
        else if (spec) created.destroy();
        else app.quit();
      });
    });
    contents.on('context-menu', (_event, params) => {
      const items: MenuItemConstructorOptions[] = params.isEditable ? [{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { type: 'separator' }, { role: 'selectAll' }] : params.selectionText ? [{ role: 'copy' }] : [];
      if (items.length) Menu.buildFromTemplate(items).popup({ window: created });
    });
    void created.loadURL(spec === null ? startUrl : `${startUrl}?window=${encodeURIComponent(spec)}`);
    return view;
  }

  function createMain() {
    const bounds = usableBounds(
      state.bounds,
      screen.getAllDisplays().map((d) => d.workArea),
    );
    const view = openView(null, 'Axiboard Remote', bounds ?? DEFAULT_SIZE);
    const created = view.window;
    main = view;
    if (state.maximized) created.maximize();
    created.on('close', (event) => {
      if (!created.isMinimized()) keep({ bounds: created.getNormalBounds(), maximized: created.isMaximized() });
      // Kept running: the page stays, with its connection, and only goes out of sight.
      if (quitting || keepText === null) {
        if (view.leaving === 'no') view.leaving = 'asks';
        return;
      }
      event.preventDefault();
      sayItStays();
      const putAway = () => {
        created.hide();
        send(view, CHANNEL.focus, false);
      };
      if (created.isFullScreen()) {
        created.once('leave-full-screen', putAway);
        created.setFullScreen(false);
      } else putAway();
    });
    created.on('closed', () => {
      if (main === view) main = null;
    });
  }

  /** The main window was held by what is unsaved in its page. That asks the user, and then the window, or the app, goes; meanwhile neither is closing. */
  function askToLeave(view: View) {
    const wasQuitting = quitting;
    quitting = false;
    view.closing.push((goes) => {
      if (!goes) return;
      view.leaving = 'goes';
      if (wasQuitting) app.quit();
      else if (!view.window.isDestroyed()) view.window.close();
    });
    // It may be out of sight, in the tray.
    bringToFront(view.window);
    send(view, CHANNEL.command, { type: 'close' } satisfies ShellCommand);
  }

  /** The kind of thing a window of its own shows, or null for what is not one. */
  function kindOf(spec: unknown): string | null {
    if (typeof spec !== 'string' || spec.length > 8192) return null;
    try {
      const { kind } = JSON.parse(spec) as { kind?: unknown };
      return typeof kind === 'string' && /^[a-z-]{1,40}$/.test(kind) ? kind : null;
    } catch {
      return null;
    }
  }

  function openOwned(spec: string, title: string, from: BrowserWindow) {
    const kind = kindOf(spec);
    if (!kind) return;
    const open = [...views.values()].find((view) => view.spec === spec);
    if (open) {
      bringToFront(open.window);
      return;
    }
    // Several opened together (the sessions of a list) go down as steps, not one over the other.
    const last = [...views.values()].filter((view) => view.spec !== null && kindOf(view.spec) === kind).at(-1);
    const place = (last?.window ?? from).getBounds();
    const view = openView(spec, title, placeBeside(state.owned[kind] ?? FIRST_SIZES[kind], place, screen.getDisplayMatching(place).workArea));
    const created = view.window;
    created.on('closed', () => {
      if (main && !quitting) send(main, CHANNEL.command, { type: 'window-closed', spec } satisfies ShellCommand);
    });
    let stuck = false;
    created.on('unresponsive', () => {
      stuck = true;
    });
    created.on('responsive', () => {
      stuck = false;
    });
    created.on('close', (event) => {
      if (!created.isMinimized() && !created.isMaximized()) {
        const { width, height } = created.getNormalBounds();
        keep({ owned: { ...state.owned, [kind]: { width, height } } });
      }
      // Nothing to settle with a page that is not up, or does not answer.
      if (quitting || !view.ready || created.webContents.isCrashed() || stuck) return;
      event.preventDefault();
      send(view, CHANNEL.command, { type: 'close' } satisfies ShellCommand);
    });
  }

  /** Closes the windows of their own, each after what it has to save; false when one stays. */
  async function closeOwned(): Promise<boolean> {
    const owned = [...views.values()].filter((view) => view.spec !== null);
    const gone = await Promise.all(
      owned.map(
        (view) =>
          new Promise<boolean>((resolve) => {
            view.closing.push(resolve);
            view.window.close();
          }),
      ),
    );
    return gone.every(Boolean);
  }

  /** The first time the window closes and the app goes on: where it went (a Mac's Dock shows it). */
  function sayItStays() {
    const told = path.join(userData, 'stays-in-tray');
    if (platform === 'darwin' || fs.existsSync(told)) return;
    try {
      fs.writeFileSync(told, '');
    } catch {
      /* it says so again next time */
    }
    if (!Notification.isSupported()) return;
    const notification = new Notification({ title: 'Axiboard Remote is still running', body: 'It stays connected, in the tray, to tell you when a session needs you. Open it again to bring it back; Settings › Computer turns this off.' });
    notification.on('click', show);
    notification.show();
  }

  const isOurs = (url: string) => (devUrl ? url.startsWith(devUrl) : url.startsWith(APP_URL));

  // Every page: ours stays on its own address, GitHub's on https; the rest goes to the browser.
  app.on('web-contents-created', (_event, contents) => {
    const outside = (url: string) => {
      if (isBrowserUrl(url)) void shell.openExternal(url).catch(() => {});
    };
    contents.setWindowOpenHandler(({ url }) => {
      outside(url);
      return { action: 'deny' };
    });
    contents.on('will-attach-webview', (event, preferences, params) => {
      if (!guardWebview(preferences as Record<string, unknown>, params)) event.preventDefault();
    });
    contents.on('will-navigate', (event) => {
      if (contents.getType() === 'webview' ? isWebPageUrl(event.url) : isOurs(event.url)) return;
      event.preventDefault();
      outside(event.url);
    });
  });

  // --- What the page asks ---

  /** The window whose page asks: only the app's own page, in one of its windows, is answered. */
  function viewOf(event: IpcMainEvent | IpcMainInvokeEvent): View | null {
    const view = views.get(event.sender.id);
    return view && event.senderFrame === event.sender.mainFrame && isOurs(event.senderFrame.url) ? view : null;
  }
  const on = (channel: string, run: (view: View, ...args: any[]) => void) =>
    ipcMain.on(channel, (event, ...args) => {
      const view = viewOf(event);
      if (view) run(view, ...args);
    });
  const handle = (channel: string, run: (view: View, ...args: any[]) => unknown) =>
    ipcMain.handle(channel, (event, ...args) => {
      const view = viewOf(event);
      if (!view) throw new Error('Not allowed');
      return run(view, ...args);
    });

  // Windows and macOS always have a keychain. Asking for it can make the system ask the user (a Mac does, for
  // a build signed anew), so nothing is asked before the window is open: the first secret read does it.
  const secure = () => platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text';
  ipcMain.on(CHANNEL.info, (event) => {
    event.returnValue = {
      platform,
      version: app.getVersion(),
      deviceName: os.hostname().replace(/\.local$/i, ''),
      secure: secure(),
      focused: !!views.get(event.sender.id)?.window.isFocused(),
    } satisfies ShellInfo;
  });

  handle(CHANNEL.vault, (_view, operation: string, key: unknown, value: unknown) => {
    if (typeof key !== 'string' || !/^[\w.-]{1,200}$/.test(key)) throw new Error('Not a key');
    if (operation === 'get') return vault.get(key);
    if (operation === 'remove') return vault.remove(key);
    if (operation === 'set' && typeof value === 'string') return vault.set(key, value);
    throw new Error('Unknown operation');
  });

  on(CHANNEL.socketOpen, ({ sockets }, id: number, url: string, headers?: Record<string, string>) => sockets.open(id, url, headers));
  on(CHANNEL.socketSend, ({ sockets }, id: number, data: string | Uint8Array) => sockets.send(id, data));
  on(CHANNEL.socketClose, ({ sockets }, id: number, code?: number, reason?: string) => sockets.close(id, code, reason));

  const syncFiles: Record<string, (...args: any[]) => unknown> = {
    exists: files.exists,
    size: files.size,
    list: files.list,
    makeFolder: files.makeFolder,
    remove: files.remove,
    rename: files.rename,
    readText: files.readText,
    writeText: files.writeText,
  };
  ipcMain.on(CHANNEL.filesSync, (event, operation: string, ...args: unknown[]) => {
    let answer: SyncAnswer;
    try {
      if (!viewOf(event) || !Object.hasOwn(syncFiles, operation)) throw new Error('Not allowed');
      answer = { value: syncFiles[operation]!(...args) };
    } catch (err) {
      answer = { error: (err as Error).message };
    }
    event.returnValue = answer;
  });

  let lastFolder: string | undefined;
  handle(CHANNEL.files, async ({ window }, operation: string, ...args: any[]) => {
    switch (operation) {
      case 'write':
        return files.write(args[0], args[1], !!args[2]);
      case 'read':
        return files.read(args[0], Number(args[1]), Number(args[2]));
      case 'copy':
        return files.copy(args[0], args[1]);
      case 'pickFolder': {
        const { canceled, filePaths } = await dialog.showOpenDialog(window, { properties: ['openDirectory', 'createDirectory'], defaultPath: lastFolder ?? app.getPath('downloads') });
        const dir = filePaths[0];
        if (canceled || !dir) return null;
        lastFolder = dir;
        return { ref: { root: files.grant(dir), path: '' }, name: path.basename(dir) };
      }
      case 'saveAs': {
        const from = files.where(args[0] as FileRef);
        const name = path.basename(String(args[1]));
        const { canceled, filePath } = await dialog.showSaveDialog(window, { defaultPath: path.join(lastFolder ?? app.getPath('downloads'), name) });
        if (canceled || !filePath) return false;
        lastFolder = path.dirname(filePath);
        await fs.promises.copyFile(from, filePath);
        return true;
      }
      default:
        throw new Error('Unknown operation');
    }
  });

  handle(CHANNEL.servePage, (_view, html: unknown, makesParts: unknown, isFile: unknown) => {
    if (typeof html !== 'string' || html.length > 16 * 1024 * 1024) throw new Error('Not a page');
    const ours = makesParts === true ? PARTS_POLICY : PAGE_POLICY;
    const policy = isFile === true ? FILE_POLICY : ours;
    const id = createHash('sha256').update(policy).update(html).digest('hex');
    if (!pages.has(id)) pages.set(id, { html: withBridge(html), policy });
    return `${SCHEME}://page/${id}`;
  });

  on(CHANNEL.notify, (_view, data: ShellNotification) => {
    if (!Notification.isSupported() || typeof data?.id !== 'string') return;
    dismiss(data.id);
    const notification = new Notification({ title: String(data.title).slice(0, 200), body: String(data.body).slice(0, 1000) });
    shownNotifications.set(data.id, { notification, data });
    const forget = () => {
      if (shownNotifications.get(data.id)?.notification === notification) shownNotifications.delete(data.id);
    };
    notification.on('click', () => {
      forget();
      show();
      command({ type: 'notification', data: data.data });
    });
    notification.on('close', forget);
    notification.on('failed', () => {
      forget();
      command({ type: 'notification-failed', data: data.data });
    });
    notification.show();
  });
  function dismiss(id: string) {
    const shown = shownNotifications.get(id);
    shownNotifications.delete(id);
    shown?.notification.close();
  }
  on(CHANNEL.dismiss, (_view, id: string) => dismiss(id));
  handle(CHANNEL.shown, () => [...shownNotifications.values()].map(({ data }) => data));

  on(CHANNEL.keepRunning, (_view, text: unknown) => {
    keepText = typeof text === 'string' ? text.slice(0, 120) : null;
    syncTray();
  });

  handle(CHANNEL.ask, async ({ window }, box: MessageBox) => {
    const buttons = box.buttons.map(String).slice(0, 8);
    const dismissed = box.cancel ?? buttons.length;
    const { response } = await dialog.showMessageBox(window, {
      type: box.warning ? 'warning' : 'none',
      message: String(box.title),
      detail: box.message ? String(box.message) : undefined,
      buttons,
      defaultId: box.warning ? (box.cancel ?? 0) : buttons.length - 1,
      cancelId: dismissed,
      noLink: true,
    });
    return response >= 0 && response < buttons.length ? response : null;
  });

  handle(CHANNEL.openExternal, async (_view, url: unknown) => {
    if (!isBrowserUrl(url)) throw new Error('This address cannot be opened');
    await shell.openExternal(url);
  });
  handle(CHANNEL.microphoneSettings, async () => {
    const settings = MICROPHONE_SETTINGS[platform];
    if (settings) await shell.openExternal(settings);
  });

  on(CHANNEL.ready, (view) => {
    view.ready = true;
    if (view === main) for (const value of commands.splice(0)) send(view, CHANNEL.command, value);
  });

  on(CHANNEL.windowOpen, ({ window }, spec: unknown, title: unknown) => {
    if (typeof spec === 'string') openOwned(spec, String(title).slice(0, 200), window);
  });
  on(CHANNEL.windowTitle, (view, title: unknown) => {
    if (view.spec !== null) view.window.setTitle(String(title).slice(0, 200));
  });
  on(CHANNEL.windowInMain, (_view, to: unknown, carried: unknown) => {
    if (typeof to !== 'string' || !to.startsWith('/') || to.length > 16384) return;
    // The texts the screen starts from, which an address never holds.
    const texts = typeof carried === 'string' && carried.length <= 1_000_000 ? { carried } : {};
    command({ type: 'push', path: to, ...texts });
    show();
  });
  on(CHANNEL.windowOnTop, (view, onTop: unknown) => {
    if (view.spec !== null) view.window.setAlwaysOnTop(onTop === true, 'floating');
  });
  handle(CHANNEL.windowsClose, closeOwned);
  on(CHANNEL.windowAnswer, (view, goes: unknown) => {
    if (view.spec !== null && goes === true) view.window.destroy();
    else for (const done of view.closing.splice(0)) done(goes === true);
  });
  on(CHANNEL.pointer, (_view, pointer: unknown) => {
    const now = pointer === 'touch' ? 'touch' : 'mouse';
    if (now === state.pointer) return;
    keep({ pointer: now });
    zoomAll();
  });

  // --- The tray and the menu ---

  /** With the window closed the app stays in the tray; on a Mac the Dock has it already. */
  function syncTray() {
    if (platform === 'darwin') return;
    if (keepText === null) {
      tray?.destroy();
      tray = null;
      return;
    }
    if (!tray) {
      tray = new Tray(nativeImage.createFromPath(path.join(app.getAppPath(), 'out', 'tray.png')));
      tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open Axiboard Remote', click: show }, { type: 'separator' }, { label: 'Quit', click: () => app.quit() }]));
      tray.on('click', show);
    }
    tray.setToolTip(`Axiboard Remote: ${keepText}`);
  }

  function buildMenu() {
    const open =
      (to: string): MenuItemConstructorOptions['click'] =>
      () => {
        show();
        command({ type: 'open-path', path: to });
      };
    const settings: MenuItemConstructorOptions = { label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: open('/settings') };
    const template: MenuItemConstructorOptions[] = [
      ...(platform === 'darwin'
        ? [
            {
              role: 'appMenu' as const,
              submenu: [
                { role: 'about' as const },
                { type: 'separator' as const },
                settings,
                { type: 'separator' as const },
                { role: 'services' as const },
                { type: 'separator' as const },
                { role: 'hide' as const },
                { role: 'hideOthers' as const },
                { role: 'unhide' as const },
                { type: 'separator' as const },
                { role: 'quit' as const },
              ],
            },
          ]
        : []),
      {
        label: 'File',
        submenu: [
          { label: 'New Session…', accelerator: 'CmdOrCtrl+N', click: open('/new') },
          { label: 'Add a Computer…', click: open('/pair') },
          { type: 'separator' },
          ...(platform === 'darwin' ? [{ role: 'close' as const }] : [settings, { type: 'separator' as const }, { role: 'close' as const }, { role: 'quit' as const }]),
        ],
      },
      { role: 'editMenu' },
      {
        label: 'View',
        submenu: [
          { label: 'Back', accelerator: platform === 'darwin' ? 'Cmd+[' : 'Alt+Left', click: () => command({ type: 'back' }) },
          { type: 'separator' },
          { label: 'Actual Size', accelerator: 'CmdOrCtrl+0', click: () => zoomTo(0) },
          { label: 'Zoom In', accelerator: 'CmdOrCtrl+Plus', click: () => zoomTo(state.zoom + 1) },
          { label: 'Zoom In', accelerator: 'CmdOrCtrl+=', visible: false, acceleratorWorksWhenHidden: true, click: () => zoomTo(state.zoom + 1) },
          { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: () => zoomTo(state.zoom - 1) },
          { type: 'separator' },
          { role: 'togglefullscreen' },
          { role: 'toggleDevTools' },
        ],
      },
      { role: 'windowMenu' },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  }

  // --- The app ---

  // A Mac hands a link over as an event; elsewhere a second start of the app carries it.
  app.on('open-url', (event, url) => {
    event.preventDefault();
    openLink(url);
  });
  app.on('second-instance', (_event, argv) => {
    const to = linkAmong(argv);
    if (to) command({ type: 'open-path', path: to });
    show();
  });
  app.on('activate', show);
  app.on('before-quit', (event) => {
    if (quitting) return;
    if ([...views.values()].every((view) => view.spec === null)) {
      quitting = true;
      return;
    }
    // Each window of its own first saves what it has; one that stays keeps the app running.
    event.preventDefault();
    void closeOwned().then((gone) => {
      if (gone) app.quit();
    });
  });
  app.on('window-all-closed', () => {
    if (platform !== 'darwin') app.quit();
  });

  void app.whenReady().then(() => {
    // Installed, the system knows the links from the package; this keeps the last one started as theirs.
    if (app.isPackaged) app.setAsDefaultProtocolClient('axiboard');
    protocol.handle(SCHEME, async (request) => {
      const url = new URL(request.url);
      if (url.host === 'page') {
        const page = pages.get(url.pathname.slice(1));
        return page ? new Response(page.html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': page.policy } }) : new Response('Not found', { status: 404 });
      }
      if (url.host !== 'app') return new Response('Not found', { status: 404 });
      // A route can end like a file (a project called "notes.md"): only the bundle's own folders answer "not found".
      const asked = bundleFile(bundle, url);
      const file = asked && (isBundled(url) || fs.existsSync(asked)) ? asked : path.join(bundle, 'index.html');
      try {
        const found = await net.fetch(pathToFileURL(file).toString());
        return new Response(found.body, { headers: { 'Content-Type': typeOf(file), 'Content-Security-Policy': APP_POLICY, 'X-Content-Type-Options': 'nosniff' } });
      } catch {
        return new Response('Not found', { status: 404 });
      }
    });
    // Behind a locked screen no window is in front, and no microphone stays open.
    const tellFocus = (isLocked: boolean) => {
      for (const view of views.values()) send(view, CHANNEL.focus, !isLocked && view.window.isFocused());
    };
    const microphoneOpened =
      platform === 'linux'
        ? watchLock({ isLocked: screenLock({ platform, env: process.env, powerMonitor, run: promisify(execFile) }), onChange: tellFocus })
        : () => {
            /* macOS and Windows say it by themselves. */
          };
    powerMonitor.on('lock-screen', () => tellFocus(true));
    powerMonitor.on('unlock-screen', () => tellFocus(false));
    // The app's page: the camera, the microphone and the clipboard. GitHub's: less.
    const isOwnPage = (contents: Electron.WebContents | null, isMainFrame: boolean) => !!contents && views.has(contents.id) && isMainFrame && isOurs(contents.getURL());
    session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
      const allowed = pagePermission({ permission, isOwnPage: isOwnPage(contents, details.isMainFrame), ...('mediaTypes' in details && details.mediaTypes ? { mediaTypes: details.mediaTypes } : {}) });
      if (allowed === 'ask-for-microphone') microphoneOpened();
      // A Mac asks its user the first time, and never again.
      if (allowed === 'ask-for-microphone' && platform === 'darwin') void systemPreferences.askForMediaAccess('microphone').then(callback, () => callback(false));
      else callback(allowed !== 'no');
    });
    session.defaultSession.setPermissionCheckHandler((contents, permission, _origin, details) => pagePermission({ permission, isOwnPage: isOwnPage(contents, details.isMainFrame) }) !== 'no');
    const web = session.fromPartition(WEB_PARTITION);
    web.setPermissionRequestHandler((_contents, permission, callback) => callback(webPagePermission(permission)));
    web.setPermissionCheckHandler((_contents, permission) => webPagePermission(permission));
    web.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !webPageMayLoad(details.url) }));
    powerMonitor.on('resume', () => command({ type: 'resumed' }));
    buildMenu();
    createMain();
  });
}
