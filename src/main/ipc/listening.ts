// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The microphone and the speech engines for the pages. Only the app's own may
// ask, and only the one that has the microphone gives its audio. A paired
// phone has none of these: it has a microphone of its own.
import type { DictationRequest, SpeechEngines } from '../../common/ipc/listening-api';
import { fieldsOf, messageOf } from '../../common/unknown-values';
import type { DictationPage } from '../listening/dictations';
import type { ListeningService } from '../listening/service';
import { isAppPage } from './app-page';
import type { PageEvent } from './app-page';
import type { IpcMainLike } from './handler-types';

/** The engines to choose from, as the settings ask for them. */
export interface EngineChoices {
  status: () => Promise<SpeechEngines>;
  /** Why it was not downloaded, or null. */
  download: (id: string) => Promise<string | null>;
  cancel: (id: string) => void;
  /** It rejects with why not. */
  remove: (id: string) => Promise<void>;
}

type AskingPage = PageEvent & { sender: DictationPage };

/** The longest piece of audio one message has: a second. */
const MOST_SAMPLES = 16_000;

function requestOf(value: unknown): DictationRequest {
  const { sessionId, isTest, isUntilStop } = fieldsOf(value);
  return { ...(typeof sessionId === 'string' && { sessionId }), isTest: isTest === true, isUntilStop: isUntilStop === true };
}

type Reply = (page: DictationPage, ...values: unknown[]) => unknown;

/** What the app's own pages are answered; anyone else gets null. */
const forPage =
  (reply: Reply) =>
  (event: AskingPage | null, ...values: unknown[]): unknown =>
    event && isAppPage(event) ? reply(event.sender, ...values) : null;

export function registerListening(ipcMain: Pick<IpcMainLike, 'handle' | 'on'>, listening: ListeningService, engines: EngineChoices): void {
  ipcMain.handle(
    'get-listening',
    forPage(() => listening.now),
  );
  ipcMain.handle(
    'open-voice-command',
    forPage(() => {
      listening.openCommand();
    }),
  );
  ipcMain.handle(
    'close-microphone',
    forPage(() => {
      listening.close();
    }),
  );
  ipcMain.handle(
    'open-dictation',
    forPage((page, request) => listening.dictate(page, requestOf(request))),
  );
  ipcMain.handle(
    'end-dictation',
    forPage((page, id) => {
      listening.endDictation(page, id);
    }),
  );
  ipcMain.handle(
    'put-dictated',
    forPage(async (_page, sessionId, text) => {
      const done = await listening.putInSession(String(sessionId), String(text));
      return { error: done.ok ? null : done.error };
    }),
  );
  registerEngines(ipcMain, engines);
  registerMicrophone(ipcMain, listening);
}

/** The speech engines, as the settings choose among them. */
function registerEngines(ipcMain: Pick<IpcMainLike, 'handle'>, engines: EngineChoices): void {
  ipcMain.handle(
    'get-speech',
    forPage(() => engines.status()),
  );
  ipcMain.handle(
    'download-speech-engine',
    forPage(async (_page, id) => ({ error: await engines.download(String(id)) })),
  );
  ipcMain.handle(
    'cancel-speech-download',
    forPage((_page, id) => {
      engines.cancel(String(id));
    }),
  );
  ipcMain.handle(
    'delete-speech-engine',
    forPage(async (_page, id) => ({ error: await engines.remove(String(id)).then(() => null, messageOf) })),
  );
}

/** What the page with the microphone asks and sends. */
function registerMicrophone(ipcMain: Pick<IpcMainLike, 'handle' | 'on'>, listening: ListeningService): void {
  // The page that has the microphone, and no other.
  const forMicrophone = (reply: (value: unknown) => unknown) => forPage((page, value) => (listening.isPage(page) ? reply(value) : null));
  ipcMain.handle(
    'get-microphone-wanted',
    forMicrophone(() => listening.wanted),
  );
  ipcMain.on(
    'microphone-heard',
    forMicrophone((samples) => {
      if (samples instanceof Float32Array && samples.length <= MOST_SAMPLES) listening.heard(samples);
    }),
  );
  ipcMain.on(
    'microphone-lost',
    forMicrophone((why) => {
      listening.lost(why);
    }),
  );
  ipcMain.on(
    'microphone-devices-changed',
    forMicrophone(() => {
      listening.devicesChanged();
    }),
  );
}
