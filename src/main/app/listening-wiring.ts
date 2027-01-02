// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The microphone, put together with the app: Electron's windows, keys and
// power, the settings, the sessions a dictation may go in and the speech
// service that writes it (src/main/listening).
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Session } from 'electron';
import type { VoiceShortcutState } from '../../common/ipc/listening-api';
import { fieldsOf, isList, messageOf } from '../../common/unknown-values';
import { usualVoiceKeys, voiceChoices, type VoiceChoices } from '../../common/voice-choices';
import { emit } from '../broadcast';
import type { IpcMainLike } from '../ipc/handler-types';
import { registerListening } from '../ipc/listening';
import type { EngineChoices } from '../ipc/listening';
import type { InSessionDeps } from '../listening/in-session';
import { cloakReader } from '../listening/cloaked';
import { guardMicrophone } from '../listening/permissions';
import { ListeningService } from '../listening/service';
import type { ListeningServiceDeps } from '../listening/service';
import type { WindowMaker } from '../listening/window';
import type { SentNotification } from '../notification-center-types';
import { offerEngines } from '../remote-speech';
import { screenLock, type ScreenLockDeps } from '../screen/lock';
import type { Speech } from '../speech/service';
import type { AskChat } from './chat-insert-relay';

/** The app's windows, as they are made. */
interface AppWindows {
  on(event: 'browser-window-created', listener: (event: unknown, win: { webContents: { once(event: 'did-finish-load', listener: () => void): unknown } }) => void): unknown;
}

type FromElectron = Pick<ListeningServiceDeps, 'screen' | 'globalShortcut' | 'systemPreferences'>;

export interface ListeningWiringDeps extends FromElectron {
  app: ListeningServiceDeps['app'] & AppWindows;
  ipcMain: Pick<IpcMainLike, 'handle' | 'on'>;
  BrowserWindow: WindowMaker & { getAllWindows(): readonly { isDestroyed(): boolean; webContents: { send(channel: string, value: unknown): void } }[] };
  session: { defaultSession: Pick<Session, 'setPermissionRequestHandler' | 'setPermissionCheckHandler'> };
  powerMonitor: ListeningServiceDeps['powerMonitor'] & ScreenLockDeps['powerMonitor'];
  /** Runs a program; Node does when it is left out. */
  run?: ScreenLockDeps['run'];
  appPaths: ListeningServiceDeps['appPaths'];
  platform: string;
  env: Readonly<Record<string, string | undefined>>;
  speech: Pick<Speech, 'open' | 'engineState' | 'isReady' | 'warmUp' | 'status' | 'atRest' | 'download' | 'cancelDownload' | 'remove'>;
  /** The settings of the whole app, and a change to them that everybody is told of. */
  getSettings: () => unknown;
  saveSettings: (patch: Record<string, unknown>) => Promise<unknown>;
  addSink: (sink: (channel: string, args: unknown[]) => void) => unknown;
  sessionOf: InSessionDeps['session'];
  inChat: AskChat;
  inTerminal: (request: Parameters<InSessionDeps['inTerminal']>[0]) => Promise<{ ok?: boolean; error?: string }>;
  /** The notification center, for what the user must learn of. */
  notifications: { send(sessionId: string, sent: SentNotification, options: { always: boolean }): unknown };
  log: { error(...args: unknown[]): void };
  /** Axiboard Server, which opens no microphone: the user types there, and dictates from a paired phone. */
  isServer?: boolean;
}

const ALWAYS_IS_OFF: SentNotification = { kind: 'agent', title: 'Always listening is off', body: 'Its engine was not ready on this computer. Check the engines in Settings › Voice, then turn it on again there.' };

export interface Listening extends Pick<ListeningService, 'onCommand' | 'onChange' | 'during' | 'openCommand' | 'close' | 'putInSession' | 'bounds' | 'keepClosed'> {
  /** The engines to download, use and delete, as the settings choose among them. */
  engines: EngineChoices;
  /** Once Electron is ready. */
  start(): void;
  /** The keys that open the microphone from any app, as they are now. */
  shortcut(): VoiceShortcutState;
  /** The engines, or a download, changed. */
  enginesChanged(): void;
  dispose(): void;
}

/** The engines for the settings: one that is downloaded is chosen when none was in use, as is another app's, which is asked for only to be used; and a deleted one leaves its place to another. */
function engineChoices({ speech, saveSettings }: Pick<ListeningWiringDeps, 'speech' | 'saveSettings'>, choices: () => VoiceChoices): EngineChoices {
  const isShared = (id: string): boolean => speech.atRest().engines.some((engine) => engine.id === id && engine.sharedBy !== undefined);
  return {
    status: () => speech.status(),
    cancel: (id) => {
      speech.cancelDownload(id);
    },
    download: async (id) => {
      try {
        await speech.download(id);
      } catch (err) {
        return fieldsOf(err).code === 'cancelled' ? null : messageOf(err);
      }
      if (choices().engine === '' || isShared(id) || !(await speech.isReady())) await saveSettings({ voiceEngine: id });
      return null;
    },
    remove: async (id) => {
      const isInUse = choices().engine === id && !isShared(id);
      const other = isInUse ? (await speech.status()).engines.find((one) => one.id !== id && one.state === 'ready') : undefined;
      // First, so that always listening goes on with it.
      if (other) await saveSettings({ voiceEngine: other.id });
      await speech.remove(id);
      if (isInUse && !other) await saveSettings({ voiceEngine: '' });
    },
  };
}

const toEveryWindow =
  (windows: ListeningWiringDeps['BrowserWindow']) =>
  (channel: string, value: unknown): void => {
    for (const win of windows.getAllWindows()) if (!win.isDestroyed()) win.webContents.send(channel, value);
  };

/** Always listening is over, and its user, who may not be there now, finds out why. */
async function giveUpAlways({ saveSettings, notifications }: Pick<ListeningWiringDeps, 'saveSettings' | 'notifications'>): Promise<void> {
  await saveSettings({ voiceAlwaysListening: false });
  notifications.send('', ALWAYS_IS_OFF, { always: true });
}

/** `begin`, once, when the first window of the app is drawn: the microphone's own must not come before it, nor hold it back. */
function afterFirstWindow(app: AppWindows, begin: () => void): void {
  let hasBegun = false;
  app.on('browser-window-created', (_event, win) => {
    if (hasBegun) return;
    win.webContents.once('did-finish-load', () => {
      if (!hasBegun) begin();
      hasBegun = true;
    });
  });
}

/** Where a dictation goes when it is for a session. */
const inSessionOf = ({ sessionOf, inChat, inTerminal }: ListeningWiringDeps): InSessionDeps => ({
  session: sessionOf,
  inChat: (id, text) => inChat(id, text, 'said'),
  inTerminal: async (request) => {
    const { ok = false, error } = await inTerminal(request);
    return { ok, ...(error !== undefined && { error }) };
  },
});

/** What the rest of the app has of the microphone. */
function faceOf(service: ListeningService, { session, app }: ListeningWiringDeps, report: (err: unknown) => void, engines: EngineChoices): Listening {
  return {
    engines,
    keepClosed: () => service.keepClosed(),
    start: () => {
      guardMicrophone(session.defaultSession);
      afterFirstWindow(app, () => {
        service.start();
      });
    },
    enginesChanged: () => {
      // The main window, and the paired phones.
      emit('speech-changed', null);
      service.settingsChanged([]).catch(report);
    },
    shortcut: () => service.now.shortcut,
    onCommand: (carryOut) => {
      service.onCommand(carryOut);
    },
    onChange: (watcher) => service.onChange(watcher),
    during: (hear) => service.during(hear),
    openCommand: () => {
      service.openCommand();
    },
    close: () => {
      service.close();
    },
    putInSession: (sessionId, text) => service.putInSession(sessionId, text),
    bounds: () => service.bounds(),
    dispose: () => {
      service.dispose();
    },
  };
}

export function createListening(deps: ListeningWiringDeps): Listening {
  const { ipcMain, BrowserWindow, platform, env, powerMonitor, run = promisify(execFile), saveSettings, addSink, log } = deps;
  const choices = (): VoiceChoices => voiceChoices({ voiceShortcut: usualVoiceKeys(platform), ...fieldsOf(deps.getSettings()) });
  const report = (err: unknown): void => {
    log.error('[listening]', messageOf(err));
  };
  const service = new ListeningService({
    ...deps,
    choices,
    broadcast: toEveryWindow(BrowserWindow),
    isWayland: env.XDG_SESSION_TYPE === 'wayland',
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- a native library only Windows needs, and only once its microphone opens
    isCloaked: platform === 'win32' ? cloakReader(() => require('koffi') as typeof import('koffi'), log) : () => false,
    // macOS and Windows say it by themselves, at once.
    isLocked: platform === 'linux' ? screenLock({ platform, env, powerMonitor, run }) : null,
    turnOffAlways: () => {
      saveSettings({ voiceAlwaysListening: false }).catch(report);
    },
    giveUpAlways: () => giveUpAlways(deps),
    inSession: inSessionOf(deps),
    noMicrophone: deps.isServer === true,
  });
  const engines = engineChoices(deps, choices);
  registerListening(ipcMain, service, engines);
  offerEngines(engines, { keepClosed: () => service.keepClosed(), saveSettings, log });
  addSink((channel, [change]) => {
    const { changed } = fieldsOf(change);
    if (channel !== 'global-settings-changed' || !isList(changed)) return;
    const ofVoice = changed.filter((key): key is string => typeof key === 'string' && key.startsWith('voice'));
    if (ofVoice.length > 0) service.settingsChanged(ofVoice).catch(report);
  });
  return faceOf(service, deps, report, engines);
}
