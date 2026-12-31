// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The speech engines of this computer for a paired phone: the list, and to
// download, choose or delete one, as Settings › Voice does here.
//
// The microphone of this computer is not a phone's to open: always listening
// that does not hear is turned off before a phone changes anything, for the
// user to turn on again here (listening/service.ts).
//
// An error of the disk or of the library may hold a path, and the user's name
// in it: a phone gets words of the app's own, and the rest stays in the log.
// Where each model is on the disk is for this computer alone, for the same reason.
import { messageOf } from '../common/unknown-values';
import type { ShownSpeechEngine, SpeechEngines } from '../common/ipc/listening-api';
import type { SpeechEngineDto, SpeechEnginesDto } from '../../shared/src/remote/dto-speech';
import type { EngineChoices } from './ipc/listening';
import { allow, allowEvent } from './remote-api';
import { isString } from './remote-checks';

export interface EngineRules {
  /** Always listening that does not hear now does not begin with what comes next. */
  keepClosed: () => Promise<void>;
  saveSettings: (patch: Record<string, unknown>) => Promise<unknown>;
  log: { error(...args: unknown[]): void };
}

type Engine = SpeechEngines['engines'][number];
type Failure = NonNullable<Engine['error']>;
/** Why it was not done, or null. */
interface Done {
  error: string | null;
}

const isId = isString(64);
const DONE: Done = { error: null };
const UNAVAILABLE = 'Dictation does not work on the computer. See why there, in Settings › Voice.';
const NOT_DONE = 'The computer could not do it. See why there, in Settings › Voice.';
/** By what stopped a download; `needed` and `free` say how much room is missing. */
const STOPPED: Readonly<Record<string, string>> = {
  offline: 'The download stopped: the computer lost the connection. Go on with it when it is back.',
  refused: 'The server did not give the engine. Try again later.',
  damaged: 'What came was damaged: download it again.',
  'disk-full': 'There is not enough room on the computer’s disk.',
  cancelled: 'The download was cancelled.',
};

/** What a phone is told of an engine: each thing by name, so that nothing new goes to it unseen. */
function forPhone({ id, name, state, bytes, totalBytes, license, isBest, isSuggested, isUsed, sharedBy, note }: ShownSpeechEngine): Omit<SpeechEngineDto, 'error'> {
  return { id, name, state, bytes, totalBytes, license, isBest, isSuggested, isUsed, ...(sharedBy && { sharedBy }), ...(note && { note }) };
}

/** The list for a phone. It is read again and again: what is wrong is in the log once. */
function statusForPhone(engines: Pick<EngineChoices, 'status'>, log: EngineRules['log']): () => Promise<SpeechEnginesDto> {
  const logged = new Set<string>();
  const note = (why: string): void => {
    if (!logged.has(why)) log.error('[speech]', why);
    logged.add(why);
  };
  const failureOf = ({ code, message, needed, free }: Failure): Failure => {
    note(message);
    return { code, message: STOPPED[code] ?? NOT_DONE, needed, free };
  };
  return async () => {
    const { unavailable, engines: all } = await engines.status();
    if (unavailable !== null) note(unavailable);
    return { unavailable: unavailable === null ? null : UNAVAILABLE, engines: all.map((engine) => ({ ...forPhone(engine), error: engine.error && failureOf(engine.error) })) };
  };
}

/** Let the paired devices manage the engines. */
export function offerEngines(engines: EngineChoices, { keepClosed, saveSettings, log }: EngineRules): void {
  const status = statusForPhone(engines, log);
  /** A method about one engine of the list. */
  const allowForEngine = (method: string, run: (engine: SpeechEnginesDto['engines'][number]) => Done | Promise<Done>): void => {
    allow(method, [isId], {
      local: true,
      run: async (_client: unknown, id: string): Promise<Done> => {
        try {
          const engine = (await status()).engines.find((one) => one.id === id);
          return engine ? await run(engine) : { error: 'The computer has no such engine.' };
        } catch (err) {
          log.error('[speech]', messageOf(err));
          return { error: NOT_DONE };
        }
      },
    });
  };

  /** It goes on without the phone that asked for it. What stops it is in the list, for every device. */
  const bring = (id: string): Done => {
    engines.download(id).catch((err: unknown) => {
      log.error('[speech]', messageOf(err));
    });
    return DONE;
  };

  allow('get-speech', [], { local: true, run: status });
  allowForEngine('download-speech-engine', async ({ id }) => {
    await keepClosed();
    return bring(id);
  });
  allowForEngine('cancel-speech-download', ({ id }) => {
    engines.cancel(id);
    return DONE;
  });
  allowForEngine('use-speech-engine', async ({ id, state, sharedBy }) => {
    if (state !== 'ready' && !sharedBy) return { error: 'Download it first.' };
    await keepClosed();
    // What is missing to use another app's model is small, and it is chosen once that has come.
    if (sharedBy) return bring(id);
    await saveSettings({ voiceEngine: id });
    return DONE;
  });
  allowForEngine('delete-speech-engine', async ({ id }) => {
    await keepClosed();
    await engines.remove(id);
    return DONE;
  });
}

allowEvent('speech-changed');
