// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The speech engines of this computer for a paired phone: the list, and to
// download, choose or delete one, as Settings › Voice does here.
//
// The microphone of this computer is not a phone's to open. Always listening
// waits for an engine when there is none, so an engine that a phone brings
// would open it: it is turned off first, for the user to turn on again here.
import { messageOf } from '../common/unknown-values';
import type { VoiceChoices } from '../common/voice-choices';
import type { SpeechEnginesDto } from '../../shared/src/remote/dto-speech';
import type { EngineChoices } from './ipc/listening';
import { allow, allowEvent } from './remote-api';
import { isString } from './remote-checks';

export interface EngineRules {
  /** Whether a dictation opened now would have its engine. */
  hasEngine: () => Promise<boolean>;
  choices: () => Pick<VoiceChoices, 'isAlwaysListening'>;
  saveSettings: (patch: Record<string, unknown>) => Promise<unknown>;
  log: { error(...args: unknown[]): void };
}

type Engine = SpeechEnginesDto['engines'][number];
/** Why it was not done, or null. */
interface Done { error: string | null }

const isId = isString(64);
const DONE: Done = { error: null };

/** Let the paired devices manage the engines. */
export function offerEngines(engines: EngineChoices, { hasEngine, choices, saveSettings, log }: EngineRules): void {
  const status = (): Promise<SpeechEnginesDto> => engines.status();
  const keepClosed = async (): Promise<void> => {
    if (choices().isAlwaysListening && !(await hasEngine())) await saveSettings({ voiceAlwaysListening: false });
  };
  /** A method about one engine of the list. */
  const allowForEngine = (method: string, run: (engine: Engine) => Done | Promise<Done>): void => {
    allow(method, [isId], {
      local: true,
      run: async (_client: unknown, id: string): Promise<Done> => {
        const engine = (await status()).engines.find((one) => one.id === id);
        if (!engine) return { error: 'The computer has no such engine.' };
        try {
          return await run(engine);
        } catch (err) {
          return { error: messageOf(err) };
        }
      },
    });
  };

  allow('get-speech', [], { local: true, run: status });
  allowForEngine('download-speech-engine', async ({ id }) => {
    await keepClosed();
    // It goes on without the phone that asked for it. What stops it is in the list, for every device.
    engines.download(id).catch((err: unknown) => { log.error('[speech]', messageOf(err)); });
    return DONE;
  });
  allowForEngine('cancel-speech-download', ({ id }) => {
    engines.cancel(id);
    return DONE;
  });
  allowForEngine('use-speech-engine', async ({ id, state }) => {
    if (state !== 'ready') return { error: 'Download it first.' };
    await keepClosed();
    await saveSettings({ voiceEngine: id });
    return DONE;
  });
  allowForEngine('delete-speech-engine', async ({ id }) => {
    const error = await engines.remove(id);
    await keepClosed();
    return { error };
  });
}

allowEvent('speech-changed');
