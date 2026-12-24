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

/** The engines to choose from, as the settings ask for them. Each answer is why it was not done, or null. */
export interface EngineChoices {
  status: () => Promise<SpeechEngines>;
  download: (id: string) => Promise<string | null>;
  cancel: (id: string) => void;
  remove: (id: string) => Promise<string | null>;
}

type AskingPage = PageEvent & { sender: DictationPage };

/** The longest piece of audio one message has: a second. */
const MOST_SAMPLES = 16_000;

function requestOf(value: unknown): DictationRequest {
  const { sessionId, isTest } = fieldsOf(value);
  return { ...(typeof sessionId === 'string' && { sessionId }), isTest: isTest === true };
}

export function registerListening(ipcMain: Pick<IpcMainLike, 'handle' | 'on'>, listening: ListeningService, engines: EngineChoices): void {
  const answer = (channel: string, reply: (page: DictationPage, value: unknown) => unknown): void => {
    ipcMain.handle(channel, (event: AskingPage | null, value: unknown) => (event && isAppPage(event) ? reply(event.sender, value) : null));
  };
  answer('get-listening', () => listening.now);
  answer('open-voice-command', () => { listening.openCommand(); });
  answer('close-microphone', () => { listening.close(); });
  answer('open-dictation', (page, request) => listening.dictate(page, requestOf(request)));
  answer('end-dictation', (page, id) => { listening.endDictation(page, id); });

  answer('get-speech', () => engines.status());
  answer('download-speech-engine', async (_page, id) => ({ error: await engines.download(String(id)) }));
  answer('cancel-speech-download', (_page, id) => { engines.cancel(String(id)); });
  answer('delete-speech-engine', async (_page, id) => ({ error: await engines.remove(String(id)).catch(messageOf) }));

  answer('get-microphone-wanted', (page) => (listening.isPage(page) ? listening.wanted : null));
  const hear = (channel: string, take: (value: unknown) => void): void => {
    ipcMain.on(channel, (event: AskingPage | null, value: unknown) => { if (event && isAppPage(event) && listening.isPage(event.sender)) take(value); });
  };
  hear('microphone-heard', (samples) => { if (samples instanceof Float32Array && samples.length <= MOST_SAMPLES) listening.heard(samples); });
  hear('microphone-lost', (why) => { listening.lost(why); });
  hear('microphone-devices-changed', () => { listening.devicesChanged(); });
}
