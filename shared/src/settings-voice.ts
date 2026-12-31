// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Voice in the catalog (settings-model.ts): the engine that writes
// what is said, and how its microphone is opened. All of it is of one computer,
// never of a folder. `where`: a phone does not change it. Shared with the phone app: no DOM, no Node.
import type { FieldChoice } from './settings-choices';

type VoiceField = { key: string; tab: 'voice'; section: string; label: string; help: string; folder: false; where?: 'computer' } & (
  { kind: 'bool'; choices?: undefined; default: boolean } | { kind: 'text'; choices?: undefined; default: string; maxLength: number } | { kind: 'choice'; choices: FieldChoice[]; default: string }
);

const LANGUAGES: FieldChoice[] = [
  { value: '', label: 'Automatic' },
  { value: 'en', label: 'English' },
  { value: 'it', label: 'Italian' },
  { value: 'es', label: 'Spanish' },
  { value: 'fr', label: 'French' },
  { value: 'de', label: 'German' },
  { value: 'pt', label: 'Portuguese' },
  { value: 'nl', label: 'Dutch' },
  { value: 'pl', label: 'Polish' },
  { value: 'sv', label: 'Swedish' },
  { value: 'da', label: 'Danish' },
  { value: 'fi', label: 'Finnish' },
  { value: 'cs', label: 'Czech' },
  { value: 'ro', label: 'Romanian' },
  { value: 'hu', label: 'Hungarian' },
  { value: 'el', label: 'Greek' },
  { value: 'ru', label: 'Russian' },
];

/** What the voice does with no question: off until the user says otherwise, on the computer alone. */
const mayDo = (key: string, label: string, help: string): VoiceField => ({ key, tab: 'voice', section: 'Without asking', kind: 'bool', label, help, default: false, folder: false, where: 'computer' });

// The keys are written as the shortcuts' are (common/shortcuts/keys.ts), and a
// microphone by its name, the one thing of it the user sees.
const VOICE_FIELDS: readonly VoiceField[] = [
  { key: 'voiceEngine', tab: 'voice', section: 'Engine', kind: 'text', label: 'Engine', help: 'The speech model that writes what you say, on this computer. The sound never leaves it.', default: '', folder: false, maxLength: 64 },
  { key: 'voiceLanguage', tab: 'voice', section: 'Engine', kind: 'choice', label: 'Language', choices: LANGUAGES, help: 'The language you speak most. Automatic finds it by itself, and suits those who mix two. Some engines always find it by themselves.', default: '', folder: false },
  {
    key: 'voiceDictationButton',
    tab: 'voice',
    section: 'Dictation',
    kind: 'bool',
    label: 'Dictation button',
    help: 'A microphone on the text field you are in, in the Chat and in the terminal. It listens until you stop it, then writes in the field that is selected, or copies to the clipboard when none is. Without it, the keys of the dictation still work.',
    default: true,
    folder: false,
    where: 'computer',
  },
  { key: 'voiceWriteWhileSpeaking', tab: 'voice', section: 'Dictation', kind: 'bool', label: 'Write while I speak', help: 'Each sentence is written where the cursor is as soon as it is said. Off, all of it is written when you stop.', default: false, folder: false, where: 'computer' },
  { key: 'voiceShortcut', tab: 'voice', section: 'Microphone', kind: 'text', label: 'Speak a command', help: 'From any app. The microphone opens, and closes when you stop speaking.', default: 'Ctrl+Alt+KeyV', folder: false, maxLength: 64, where: 'computer' },
  { key: 'voiceMicrophone', tab: 'voice', section: 'Microphone', kind: 'text', label: 'Microphone', help: 'When it is not connected, the one your system uses.', default: '', folder: false, maxLength: 200, where: 'computer' },
  {
    key: 'voiceAlwaysListening',
    tab: 'voice',
    section: 'Microphone',
    kind: 'bool',
    label: 'Always listening',
    help: 'Say “Axiboard” and what to do. The microphone stays open while Axiboard runs, and a sign on the screen says so. What does not begin with the name is thrown away at once, and nothing is recorded. It stops while that sign is out of sight, the screen is locked or the computer sleeps.',
    default: false,
    folder: false,
    where: 'computer',
  },
  {
    key: 'voiceModel',
    tab: 'voice',
    section: 'Commands',
    kind: 'text',
    label: 'Model for commands',
    help: 'The local model that understands what you ask in your own words. It runs in Ollama on this computer, and has to be in the GGUF format: with another one Ollama could keep what you say on the disk. Without one, dictation and the commands said word by word still work.',
    default: 'qwen3.5:4b-q4_K_M',
    folder: false,
    maxLength: 200,
  },
  mayDo('voiceMayWrite', 'Write', 'Notes, drafts, messages to sessions, and changes of a plan and its todos. It also opens and watches what you did not name yourself.'),
  mayDo('voiceMayStart', 'Start sessions', 'Empty or with a task, also in a new worktree.'),
  mayDo('voiceMayStop', 'Stop sessions', 'What the session is doing is cut short.'),
  mayDo('voiceMayCarryOut', 'Carry out a plan', 'As soon as it is thought through, when it has no question for you and you also allow here what its steps do. You can still pause it and stop it.'),
  mayDo('voiceMayUseScreen', 'Use the mouse and the keyboard', 'For a step of a plan, in the apps the plan names. A picture of the window goes each time to the model that uses the screen. A Mac may still ask for Touch ID or your password.'),
  mayDo('voiceMayDoLasting', 'Do what cannot be undone', 'On the screen and in a plan: delete, move, overwrite, send or publish, and press what the system has no name for. Without this, Axiboard waits for your click.'),
  mayDo('voiceMayWhenUnsure', 'Even when it may not be your wish', 'After it has read a text that others wrote, as that of a session or a file, which may tell it what to do. And when only the name “Axiboard” opened the microphone, as a video can say it too.'),
];

export type { VoiceField };
export { VOICE_FIELDS };
