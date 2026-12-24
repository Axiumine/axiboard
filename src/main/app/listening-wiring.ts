// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The microphone, put together with the app: Electron's windows, keys and
// power, the settings, the sessions a dictation may go in and the speech
// service that writes it (src/main/listening).
import type { Session } from 'electron';
import { fieldsOf, isList, messageOf } from '../../common/unknown-values';
import type { IpcMainLike } from '../ipc/handler-types';
import { registerListening } from '../ipc/listening';
import type { EngineChoices } from '../ipc/listening';
import { voiceChoices } from '../listening/choices';
import type { VoiceChoices } from '../listening/choices';
import type { InSessionDeps } from '../listening/in-session';
import { guardMicrophone } from '../listening/permissions';
import { ListeningService } from '../listening/service';
import type { ListeningServiceDeps } from '../listening/service';
import type { WindowMaker } from '../listening/window';
import type { Speech } from '../speech/service';
import type { AskChat } from './chat-insert-relay';

type FromElectron = Pick<ListeningServiceDeps, 'app' | 'screen' | 'globalShortcut' | 'powerMonitor' | 'systemPreferences'>;

export interface ListeningWiringDeps extends FromElectron {
  ipcMain: Pick<IpcMainLike, 'handle' | 'on'>;
  BrowserWindow: WindowMaker & { getAllWindows(): readonly { isDestroyed(): boolean; webContents: { send(channel: string, value: unknown): void } }[] };
  session: { defaultSession: Pick<Session, 'setPermissionRequestHandler' | 'setPermissionCheckHandler'> };
  appPaths: ListeningServiceDeps['appPaths'];
  platform: string;
  env: Readonly<Record<string, string | undefined>>;
  speech: Pick<Speech, 'open' | 'isReady' | 'warmUp' | 'status' | 'download' | 'cancelDownload' | 'remove'>;
  /** The settings of the whole app, and a change to them that everybody is told of. */
  getSettings: () => unknown;
  saveSettings: (patch: Record<string, unknown>) => Promise<unknown>;
  addSink: (sink: (channel: string, args: unknown[]) => void) => unknown;
  sessionOf: InSessionDeps['session'];
  inChat: AskChat;
  inTerminal: (request: Parameters<InSessionDeps['inTerminal']>[0]) => Promise<{ ok?: boolean; error?: string }>;
  log: { error(...args: unknown[]): void };
}

export interface Listening extends Pick<ListeningService, 'onCommand' | 'onChange' | 'openCommand' | 'close' | 'putInSession' | 'bounds'> {
  /** Once Electron is ready. */
  start(): void;
  /** The engines, or a download, changed. */
  enginesChanged(): void;
  dispose(): void;
}

/** The engines for the settings: one that is downloaded is chosen when none was in use, and a deleted one leaves its place to another. */
function engineChoices({ speech, saveSettings }: Pick<ListeningWiringDeps, 'speech' | 'saveSettings'>, choices: () => VoiceChoices): EngineChoices {
  return {
    status: () => speech.status(),
    cancel: (id) => { speech.cancelDownload(id); },
    download: async (id) => {
      try {
        await speech.download(id);
      } catch (err) {
        return fieldsOf(err).code === 'cancelled' ? null : messageOf(err);
      }
      if (choices().engine === '' || !(await speech.isReady())) await saveSettings({ voiceEngine: id });
      return null;
    },
    remove: async (id) => {
      await speech.remove(id);
      const { engines } = await speech.status();
      if (choices().engine === id) await saveSettings({ voiceEngine: engines.find(({ state }) => state === 'ready')?.id ?? '' });
      return null;
    },
  };
}

export function createListening(deps: ListeningWiringDeps): Listening {
  const { ipcMain, BrowserWindow, session, env, saveSettings, addSink, inTerminal, log } = deps;
  const choices = (): VoiceChoices => voiceChoices(deps.getSettings());
  const report = (err: unknown): void => { log.error('[listening]', messageOf(err)); };
  const broadcast = (channel: string, value: unknown): void => {
    for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send(channel, value);
  };
  const service = new ListeningService({
    ...deps, choices, broadcast,
    isWayland: env.XDG_SESSION_TYPE === 'wayland',
    turnOffAlways: () => { saveSettings({ voiceAlwaysListening: false }).catch(report); },
    inSession: {
      session: deps.sessionOf,
      inChat: (id, text) => deps.inChat(id, text, 'said'),
      inTerminal: async (request) => {
        const { ok = false, error } = await inTerminal(request);
        return { ok, ...(error !== undefined && { error }) };
      },
    },
  });
  registerListening(ipcMain, service, engineChoices(deps, choices));
  addSink((channel, [change]) => {
    const { changed } = fieldsOf(change);
    if (channel !== 'global-settings-changed' || !isList(changed)) return;
    const ofVoice = changed.filter((key): key is string => typeof key === 'string' && key.startsWith('voice'));
    if (ofVoice.length > 0) service.settingsChanged(ofVoice).catch(report);
  });
  return {
    start: () => {
      guardMicrophone(session.defaultSession);
      service.start();
    },
    enginesChanged: () => {
      broadcast('speech-changed', null);
      service.settingsChanged([]).catch(report);
    },
    onCommand: (carryOut) => { service.onCommand(carryOut); },
    onChange: (watcher) => service.onChange(watcher),
    openCommand: () => { service.openCommand(); },
    close: () => { service.close(); },
    putInSession: (sessionId, text) => service.putInSession(sessionId, text),
    bounds: () => service.bounds(),
    dispose: () => { service.dispose(); },
  };
}
