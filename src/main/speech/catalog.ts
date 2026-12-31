// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dictation engines the app can use, each a speech model it downloads when
// the user asks. To add an engine or drop one, change its entry in ENGINES and
// nothing else: the choice, the downloads and the notices all read this list.
//
// A model is fixed to a commit of its repository, with its size and SHA-256, so
// what was tried is what is downloaded. Every build asks whether the addresses
// still answer (scripts/after-pack-speech.js), which loads this file with
// Node's type stripping: no import that is needed at run time goes in here.

/** A file of a model, at a fixed commit of its Hugging Face repository. */
export interface ModelFile {
  name: string;
  repository: string;
  /** The folder of the repository it is in, when it is not at the top. */
  folder?: string;
  commit: string;
  bytes: number;
  sha256: string;
}

/** What to show before a download, and in the notices: the app never carries the models itself. */
export interface ModelLicense {
  name: string;
  url: string;
  /** Who made the model and who converted it, as its licence asks. */
  credit: string;
  /** The model's own page. */
  page: string;
}

/** On which computers an engine makes the fewest mistakes without being slow; null for the others. */
type BestOn = 'gpu' | 'cpu' | null;

export interface SpeechEngine {
  id: string;
  name: string;
  file: ModelFile;
  license: ModelLicense;
  bestOn: BestOn;
  /** The one for who chose none: the first dictation downloads it. */
  isSuggested?: true;
  /** What the model is told of a language ('it'; null when it is not known); undefined to say nothing. */
  languageCode: (language: string | null) => string | undefined;
  /** The only languages it writes, for one that does not write all those of the settings. */
  languages?: readonly string[];
  /** What else to know before it is downloaded. */
  note?: string;
  /** For a model that TinyASR runs, and not transcribe-cpp: what it needs beside it, to find the voice and the language. */
  tinyAsr?: { voice: ModelFile; languages: ModelFile };
}

const HOST = 'https://huggingface.co';
const CONVERTED = 'converted to GGUF by handy-computer';

/** Finds the voice in the audio, before any engine: without it, an engine makes words out of noise. Every engine needs it. */
export const VOICE_DETECTOR: ModelFile = {
  name: 'silero-vad-v6.2-F32.gguf',
  repository: 'handy-computer/silero-vad-v6.2-gguf',
  commit: 'a9b2d61c20ae4ddf3644edb34969e8185a485448',
  bytes: 1_241_056,
  sha256: '0d871a800c420fdd5d1b17a3aea4296d1c39608f0ff4a9295eb76457eb1c88e6',
};

export const VOICE_DETECTOR_LICENSE: ModelLicense = {
  name: 'MIT',
  url: 'https://github.com/snakers4/silero-vad/blob/master/LICENSE',
  credit: `Silero VAD by the Silero Team, ${CONVERTED}`,
  page: `${HOST}/${VOICE_DETECTOR.repository}`,
};

/** A file of TinyASR's: they are all of one commit. */
const tinyAsrFile = (name: string, bytes: number, sha256: string): ModelFile => ({ name, repository: 'TelegramMessenger/TinyASR', folder: 'models', commit: '0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239', bytes, sha256 });

export const ENGINES: readonly SpeechEngine[] = [
  {
    id: 'qwen3-asr-1.7b',
    name: 'Qwen3-ASR 1.7B',
    file: {
      name: 'Qwen3-ASR-1.7B-Q8_0.gguf',
      repository: 'handy-computer/Qwen3-ASR-1.7B-gguf',
      commit: '0e0a596e3959c3f3f2ab7d443a5b6f0f4a4bba6f',
      bytes: 2_185_030_624,
      sha256: '9a0d81792dfea2d5f278b8a63deb3ea6e02139ce42c2301f32ea19c4f77526b7',
    },
    license: {
      name: 'Apache-2.0',
      url: 'https://www.apache.org/licenses/LICENSE-2.0',
      credit: `Qwen3-ASR by the Qwen team, Alibaba Cloud, ${CONVERTED}`,
      page: `${HOST}/handy-computer/Qwen3-ASR-1.7B-gguf`,
    },
    // The fewest mistakes, but seconds for each sentence without a graphics card.
    bestOn: 'gpu',
    languageCode: (language) => language ?? undefined,
  },
  {
    id: 'parakeet-ultra',
    name: 'Parakeet Ultra',
    file: {
      name: 'parakeet-ultra-Q8_0.gguf',
      repository: 'handy-computer/parakeet-ultra-gguf',
      commit: 'a1539be1b849ea7463b88343e5277b373d0c4ea9',
      bytes: 740_363_168,
      sha256: '007a59761e9258779f189df396b50d12b83bb5b79e66df4b955c230d2f2a0a59',
    },
    license: {
      name: 'CC-BY-4.0',
      url: 'https://creativecommons.org/licenses/by/4.0/',
      credit: `Parakeet Ultra by Moondream, ${CONVERTED}`,
      page: `${HOST}/handy-computer/parakeet-ultra-gguf`,
    },
    bestOn: 'cpu',
    // It finds the language by itself.
    languageCode: () => undefined,
  },
  {
    id: 'nemotron-3.5-asr',
    name: 'Nemotron 3.5 ASR 0.6B',
    file: {
      name: 'nemotron-3.5-asr-streaming-0.6b-Q8_0.gguf',
      repository: 'handy-computer/nemotron-3.5-asr-streaming-0.6b-gguf',
      commit: '53ce288f69326b415aeef030cfcb02a08a8096dd',
      bytes: 751_094_240,
      sha256: 'b94545b313b3223fda7b2857a52681da813935c2127643d1e9ff0c23d988089c',
    },
    license: {
      name: 'OpenMDW-1.1',
      url: 'https://openmdw.ai/license/1-1/',
      credit: `Nemotron 3.5 ASR by NVIDIA, ${CONVERTED}`,
      page: `${HOST}/handy-computer/nemotron-3.5-asr-streaming-0.6b-gguf`,
    },
    bestOn: null,
    // Held to one language, it gets most words of another one wrong, and those who dictate mix two.
    languageCode: () => 'auto',
  },
  {
    id: 'tinyasr-en-es-it-pt',
    name: 'TinyASR',
    file: tinyAsrFile('en-es-it-pt.tzf.gz', 32_201_841, '7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20'),
    tinyAsr: {
      voice: tinyAsrFile('silero_vad.onnx.gz', 1_936_861, '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13'),
      languages: tinyAsrFile('tinylid.bin.gz', 3_877_996, '40237963d6012b31ac8a62a3efe887f0a1a1a07ed6dd99bf0b3e48b739029876'),
    },
    license: {
      name: 'Apache-2.0',
      url: 'https://www.apache.org/licenses/LICENSE-2.0',
      credit: 'TinyASR by its authors, published by Telegram Messenger, with Silero VAD by the Silero Team (MIT)',
      page: `${HOST}/TelegramMessenger/TinyASR`,
    },
    // The smallest by far, and quick on any processor; it gets more of the English words in an Italian sentence wrong.
    bestOn: null,
    isSuggested: true,
    languageCode: (language) => language ?? undefined,
    languages: ['en', 'es', 'it', 'pt'],
    note: 'English, Spanish, Italian and Portuguese only. Small and quick, and it takes little memory. It writes one language at a time: English words in a sentence of another language often come out wrong.',
  },
];

/** The files that are an engine's alone: its model, and what it needs beside it. */
export const ownFilesOf = ({ file, tinyAsr }: Pick<SpeechEngine, 'file' | 'tinyAsr'>): ModelFile[] => [file, ...(tinyAsr ? [tinyAsr.voice, tinyAsr.languages] : [])];

export const addressOf = ({ repository, commit, folder, name }: ModelFile): string => [HOST, repository, 'resolve', commit, ...(folder === undefined ? [] : [folder]), name].join('/');

/** The name a file is kept under: each version has its own, so an older one never passes for it. */
export const storedName = (file: ModelFile): string => `${file.commit.slice(0, 8)}-${file.name}`;

/** What there is to know of an engine, wherever its model is. */
export type KnownEngine = Omit<SpeechEngine, 'file'>;

/** What decides the engine with no look at the computer. `language`: the one that is dictated, as far as it is known ('it', or ''). */
export interface EngineChoice {
  chosen: string | null;
  language: string;
}

/** The engine for who chose none, when it writes their language. */
export const suggestedEngine = (language: string, engines: readonly KnownEngine[] = ENGINES): KnownEngine | undefined => engines.find(({ isSuggested, languages }) => isSuggested && (language === '' || languages?.includes(language) !== false));

/** The one the user chose, else the suggested one; undefined when the graphics card decides. */
export const settledEngine = ({ chosen, language }: EngineChoice, engines: readonly KnownEngine[] = ENGINES): KnownEngine | undefined => engines.find(({ id }) => id === chosen) ?? suggestedEngine(language, engines);

/** The engine that is best on this computer, else the first there is. */
export function bestEngine(gpu: boolean, engines: readonly KnownEngine[] = ENGINES): KnownEngine {
  const best: BestOn = gpu ? 'gpu' : 'cpu';
  const found = engines.find((engine) => engine.bestOn === best) ?? engines.at(0);
  if (!found) throw new Error('There is no dictation engine in the catalog');
  return found;
}
