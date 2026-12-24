// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The only module that speaks to transcribe-cpp, the native library that runs
// the speech models. The rest of dictation knows the interfaces below, and its
// tests put made-up ones in their place. It runs in the engine's own process
// (src/workers/speech-engine.ts): a native library that fails takes its whole
// process with it.
import path from 'node:path';
import type * as Transcribe from 'transcribe-cpp';
import { narrowed } from '../../common/narrow';
import { isRecord } from '../../common/unknown-values';

export interface VoiceDetector {
  /** How likely a voice is in each frame (512 samples) these samples complete; it goes on from the ones before. */
  probabilities: (samples: Float32Array) => Promise<number[]>;
  /** Give its memory back. Not while it is at work. */
  dispose: () => void;
}

export interface TranscribeRequest {
  language?: string;
  vocabulary: readonly string[];
  signal: AbortSignal;
}

export interface SpeechModelsInUse {
  /** The text of one piece of speech. One at a time: the model does not run two. The samples must not change meanwhile. */
  transcribe: (samples: Float32Array, request: TranscribeRequest) => Promise<string>;
  /** A voice detector for one microphone. */
  detector: () => VoiceDetector;
}

export interface SpeechLibrary {
  hasGpu: () => Promise<boolean>;
  load: (files: { engine: string; detector: string }) => Promise<SpeechModelsInUse>;
}

type Native = Pick<typeof Transcribe, 'artifactDir' | 'initialize' | 'getAvailableBackendsAsync' | 'OutputTruncated'>
  & { TranscribeModel: Pick<typeof Transcribe.TranscribeModel, 'load'> };

interface SpeechLibraryDeps {
  open: () => Promise<Native>;
  env: NodeJS.ProcessEnv;
  platform: string;
  cores: number;
}

const USED = ['artifactDir', 'initialize', 'getAvailableBackendsAsync', 'OutputTruncated', 'TranscribeModel'];
const isNative = (value: unknown): value is Native => isRecord(value) && USED.every((name) => typeof value[name] === 'function');

/** Open transcribe-cpp: an ES module, so only when it is asked for, and an error is the caller's to tell. */
export async function openNative(name = 'transcribe-cpp'): Promise<Native> {
  // eslint-disable-next-line no-unsanitized/method -- the name is the default above: only the tests give another
  const found: unknown = await import(name);
  return narrowed(found, isNative, 'the speech library this app is made for');
}

const MOST_THREADS = 4;
const NATIVE_NAMES: Readonly<Record<string, string>> = { darwin: 'libtranscribe.dylib', win32: 'transcribe.dll' };

const PACKED = /app\.asar(?=[\\/])/;

/**
 * The native library of a folder. The system cannot open one inside app.asar: the build keeps it beside the archive.
 * From the sources the environment may name another; a packed app opens no library but its own.
 */
const nativeIn = (folder: string, platform: string, named: string | undefined): string =>
  (named && !PACKED.test(folder) ? named : path.join(folder.replace(PACKED, 'app.asar.unpacked'), NATIVE_NAMES[platform] ?? 'libtranscribe.so'));

export function speechLibrary({ open, env, platform, cores }: SpeechLibraryDeps): SpeechLibrary {
  let started: Promise<Native> | null = null;

  const start = async (): Promise<Native> => {
    const native = await open();
    env.TRANSCRIBE_LIBRARY = nativeIn(native.artifactDir(), platform, env.TRANSCRIBE_LIBRARY);
    await native.initialize();
    return native;
  };
  const library = (): Promise<Native> => (started ??= start());
  // Only a card of its own (or Apple's chip): the graphics inside a processor were not tried, and drivers fail there.
  const hasGpu = async (): Promise<boolean> => (await (await library()).getAvailableBackendsAsync()).some((device) => device.deviceType === 'gpu');

  return {
    hasGpu,
    load: async (files) => {
      const native = await library();
      const detecting = await native.TranscribeModel.load(files.detector, { backend: 'cpu' });
      const engine = await native.TranscribeModel.load(files.engine, { backend: await hasGpu() ? 'auto' : 'cpu' });
      const session = engine.createSession({ nThreads: Math.min(MOST_THREADS, cores) });
      const takesWords = engine.supports('vocabulary');
      return {
        transcribe: async (samples, { language, vocabulary, signal }) => {
          try {
            const { text } = await session.run(samples, { timestamps: 'none', signal, ...(language ? { language } : {}), ...(takesWords ? { vocabulary } : {}) });
            return text.trim();
          } catch (err) {
            // Too long, or it began to repeat itself: the library gives what came before, without the repeats.
            if (err instanceof native.OutputTruncated) return err.partialResult?.text.trim() ?? '';
            throw err;
          }
        },
        detector: () => {
          const listening = detecting.createVadSession({ nThreads: 1 });
          return { probabilities: async (samples) => (await listening.streamFeed(samples)).probs, dispose: () => { listening.dispose(); } };
        },
      };
    },
  };
}
