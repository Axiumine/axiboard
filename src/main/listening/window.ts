// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The little window at the bottom of the screen that says the microphone is
// open. It is also the page that has it (src/renderer/listening.html): the
// microphone cannot be open where nothing shows it, and a click on what shows
// it closes it. It takes no focus, so that the words go where the user was.
import type { BrowserWindow, BrowserWindowConstructorOptions, Rectangle, WebContents } from 'electron';
import type { ListeningState, MicrophoneWanted } from '../../common/ipc/listening-api';
import { logLoad } from '../app/page-load';

type MadeWindow = Pick<BrowserWindow, 'loadFile' | 'setAlwaysOnTop' | 'setVisibleOnAllWorkspaces' | 'setBounds' | 'showInactive' | 'hide' | 'isDestroyed' | 'destroy'> & {
  webContents: Pick<WebContents, 'send' | 'setWindowOpenHandler'> & { on(event: string, listener: (event: { preventDefault(): void }) => void): unknown };
};

export type WindowMaker = new (options: BrowserWindowConstructorOptions) => MadeWindow;

export interface ListeningWindowDeps {
  app: { on(event: 'browser-window-created', listener: (event: unknown, win: { on(event: 'closed', listener: () => void): unknown }) => void): unknown };
  BrowserWindow: WindowMaker & { getAllWindows(): readonly unknown[] };
  screen: { getCursorScreenPoint(): { x: number; y: number }; getDisplayNearestPoint(point: { x: number; y: number }): { workArea: Rectangle } };
  appPaths: { page(name: string): string; preload(): string };
  platform: string;
  /** Its page fell, and the microphone with it. */
  onGone: () => void;
}

/** While it only waits for the app's name there is nothing to read. */
const SMALL = { width: 52, height: 52 };
const WIDE = { width: 340, height: 64 };
const ABOVE_THE_EDGE = 24;
/** What went wrong can be read for so long after the microphone is closed. */
const LAST_WORDS_MS = 4000;

export class ListeningWindow {
  /** What the page is to do with the microphone: it asks when it opens, and is told of each change. */
  wanted: MicrophoneWanted = { isWanted: false, name: '' };
  private readonly deps: ListeningWindowDeps;
  private win: MadeWindow | null = null;
  private place: Rectangle | null = null;
  private lastWords: NodeJS.Timeout | undefined;

  constructor(deps: ListeningWindowDeps) {
    this.deps = deps;
    // An app that ends with its last window must not find this one, hidden, still there.
    if (deps.platform !== 'darwin') deps.app.on('browser-window-created', (_event, win) => { win.on('closed', () => { this.leaveWithTheOthers(); }); });
  }

  want(isWanted: boolean, name: string): void {
    this.wanted = { isWanted, name };
    if (isWanted) this.prepare();
    this.tell('microphone-wanted', this.wanted);
  }

  /** Ready for the microphone, hidden: made when it opens, it would lose the first words. */
  prepare(): void {
    this.win ??= this.make();
  }

  tell(channel: string, value: unknown): void {
    this.win?.webContents.send(channel, value);
  }

  isPage(sender: unknown): boolean {
    return this.win !== null && sender === this.win.webContents;
  }

  /** Where it is on the screen, or null while it is hidden. */
  bounds(): Rectangle | null {
    return this.place;
  }

  show(state: ListeningState): void {
    if (state.mode !== 'off' || state.isWriting) {
      clearTimeout(this.lastWords);
      this.lastWords = undefined;
      this.put(state.mode === 'always' && !state.isCalled && state.problem === null ? SMALL : WIDE);
    } else if (state.problem === null) this.hide();
    else this.lastWords ??= setTimeout(() => { this.hide(); }, LAST_WORDS_MS);
  }

  dispose(): void {
    clearTimeout(this.lastWords);
    this.place = null;
    const { win } = this;
    this.win = null;
    win?.destroy();
  }

  private put({ width, height }: { width: number; height: number }): void {
    const { win, place } = this;
    if (!win || (place?.width === width && place.height === height)) return;
    // It opens on the screen the user is on, and stays there.
    const middle = place ? { x: place.x + place.width / 2, y: place.y } : this.deps.screen.getCursorScreenPoint();
    const { workArea } = this.deps.screen.getDisplayNearestPoint(middle);
    this.place = { x: Math.round(workArea.x + (workArea.width - width) / 2), y: workArea.y + workArea.height - ABOVE_THE_EDGE - height, width, height };
    win.setBounds(this.place);
    win.showInactive();
  }

  private hide(): void {
    this.place = null;
    this.win?.hide();
  }

  private leaveWithTheOthers(): void {
    if (this.deps.BrowserWindow.getAllWindows().every((win) => win === this.win)) this.dispose();
  }

  private make(): MadeWindow {
    const { BrowserWindow, appPaths, platform, onGone } = this.deps;
    const win = new BrowserWindow({
      ...WIDE, show: false, frame: false, transparent: true, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
      // A click on it leaves the app in front where it is.
      focusable: false, acceptFirstMouse: true, skipTaskbar: true, title: 'Axiboard is listening', ...(platform === 'darwin' && { type: 'panel' }),
      webPreferences: { preload: appPaths.preload(), nodeIntegration: false, nodeIntegrationInSubFrames: false, contextIsolation: true, backgroundThrottling: false },
    });
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event) => { event.preventDefault(); });
    win.webContents.on('render-process-gone', () => {
      this.dispose();
      onGone();
    });
    logLoad(win.loadFile(appPaths.page('listening.html')), 'the window of the microphone');
    return win;
  }
}
