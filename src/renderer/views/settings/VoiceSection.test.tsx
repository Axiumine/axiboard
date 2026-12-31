// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Voice: the engines and their downloads, the language, the keys, the microphone, always listening and the try.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { stubView } from '../../../../testing/in-view';
import { engine, fakeVoiceApi, OFF } from '../../../../testing/voice-api';
import { partly, unchecked } from '../../../../testing/stand-in';
import type { SpeechEngines } from '../../../common/ipc/listening-api';
import { present } from '../../../common/present';
import { FieldState } from './field-state';
import { VoiceSection } from './VoiceSection';

let voice: ReturnType<typeof fakeVoiceApi>;
let media: EventTarget & { enumerateDevices: () => Promise<MediaDeviceInfo[]> };
const confirm = vi.fn(() => true);

beforeEach(() => {
  voice = fakeVoiceApi();
  voice.now.shortcut = { keys: 'Ctrl+Alt+KeyV', isOn: true, problem: null };
  media = Object.assign(new EventTarget(), {
    enumerateDevices: vi.fn(() =>
      Promise.resolve([
        partly<MediaDeviceInfo>({ kind: 'audioinput', label: 'Default - Built-in', deviceId: 'default' }),
        partly<MediaDeviceInfo>({ kind: 'audioinput', label: 'Built-in', deviceId: 'a' }),
        partly<MediaDeviceInfo>({ kind: 'audioinput', label: '', deviceId: 'b' }),
        partly<MediaDeviceInfo>({ kind: 'audiooutput', label: 'Speakers', deviceId: 'c' }),
      ]),
    ),
  });
  vi.stubGlobal('navigator', { platform: 'Linux x86_64', userAgent: 'Linux', mediaDevices: media });
  stubView();
  window.api = partly<typeof window.api>(voice.api);
  confirm.mockClear().mockReturnValue(true);
  vi.spyOn(window, 'confirm').mockImplementation(confirm);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const afterwards = (run: () => void) =>
  act(async () => {
    run();
    await Promise.resolve();
  });
async function open(settings: Record<string, unknown> = {}) {
  render(<VoiceSection settings={settings} fields={new FieldState()} />);
  await afterwards(() => {});
  await afterwards(() => {});
}
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const row = (name: string) => within(screen.getByRole('group', { name }));
const saved = () => voice.api.patchSetting.mock.calls.map(([, patch]) => patch);

describe('the engines', () => {
  test('one that is not there shows its size, its licence and who made it before it is downloaded', async () => {
    voice.engines.engines = [engine('a', { isBest: true }), engine('b', { totalBytes: 740_000_000, isSuggested: true })];
    await open();
    const a = row('Engine a');
    expect(a.getByText('Best for this computer')).toBeInTheDocument();
    expect(a.getByText(/2 GB/)).toBeInTheDocument();
    expect(a.getByText(/Engine a by its makers/)).toBeInTheDocument();
    fireEvent.click(a.getByRole('button', { name: 'Apache-2.0' }));
    fireEvent.click(a.getByRole('button', { name: 'About the model' }));
    expect(voice.api.openExternal.mock.calls).toEqual([['https://example.com/license'], ['https://example.com/a']]);
    expect(row('Engine b').getByText(/740 MB/)).toBeInTheDocument();
    expect(row('Engine b').queryByText('Best for this computer')).toBeNull();
    expect(row('Engine b').getByText('Suggested')).toBeInTheDocument();
    expect(a.queryByText('Suggested')).toBeNull();
    await afterwards(() => {
      fireEvent.click(a.getByRole('button', { name: 'Download' }));
    });
    expect(voice.api.downloadSpeechEngine).toHaveBeenCalledWith('a');
  });

  test('a download shows how far it is, and can be cancelled', async () => {
    voice.engines.engines = [engine('a', { state: 'waiting' })];
    await open();
    expect(row('Engine a').getByText('Waiting…')).toBeInTheDocument();
    voice.engines.engines = [engine('a', { state: 'downloading', bytes: 500_000_000 })];
    await afterwards(() => {
      voice.speech.tell(undefined);
    });
    const a = row('Engine a');
    expect(a.getByText('500 MB of 2 GB')).toBeInTheDocument();
    expect(a.getByRole('progressbar')).toHaveAttribute('value', '500000000');
    fireEvent.click(a.getByRole('button', { name: 'Cancel' }));
    expect(voice.api.cancelSpeechDownload).toHaveBeenCalledWith('a');
    voice.engines.engines = [engine('a', { state: 'checking', bytes: 2_000_000_000 })];
    await afterwards(() => {
      voice.speech.tell(undefined);
    });
    expect(row('Engine a').getByText('Checking what came…')).toBeInTheDocument();
  });

  test('one that stopped half way goes on, says why it stopped, and can be deleted', async () => {
    voice.engines.engines = [engine('a', { state: 'partial', bytes: 500_000_000, error: { code: 'offline', message: 'No network', needed: null, free: null } })];
    await open();
    const a = row('Engine a');
    expect(a.getByRole('alert')).toHaveTextContent('No network');
    await afterwards(() => {
      fireEvent.click(a.getByRole('button', { name: 'Resume' }));
    });
    expect(voice.api.downloadSpeechEngine).toHaveBeenCalledWith('a');
    await afterwards(() => {
      fireEvent.click(a.getByRole('button', { name: 'Delete' }));
    });
    expect(voice.api.deleteSpeechEngine).toHaveBeenCalledWith('a');
    expect(confirm).not.toHaveBeenCalled();
  });

  test('one that is there can be used, and is deleted only after a yes', async () => {
    voice.engines.engines = [engine('a', { state: 'ready', bytes: 2_000_000_000, isUsed: true }), engine('b', { state: 'ready', bytes: 2_000_000_000 })];
    await open();
    expect(row('Engine a').getByText('In use')).toBeInTheDocument();
    expect(row('Engine a').getByText('2 GB on this disk')).toBeInTheDocument();
    expect(row('Engine a').queryByRole('button', { name: 'Use' })).toBeNull();
    await afterwards(() => {
      fireEvent.click(row('Engine b').getByRole('button', { name: 'Use' }));
    });
    expect(saved()).toEqual([{ voiceEngine: 'b' }]);
    confirm.mockReturnValueOnce(false);
    await afterwards(() => {
      fireEvent.click(row('Engine b').getByRole('button', { name: 'Delete' }));
    });
    expect(voice.api.deleteSpeechEngine).not.toHaveBeenCalled();
    voice.api.deleteSpeechEngine.mockResolvedValueOnce({ error: 'It is in use' });
    await afterwards(() => {
      fireEvent.click(row('Engine b').getByRole('button', { name: 'Delete' }));
    });
    expect(row('Engine b').getByRole('alert')).toHaveTextContent('It is in use');
  });

  test('where none can run, it says what is missing', async () => {
    voice.engines.unavailable = 'Install the redistributable';
    await open();
    expect(screen.getByRole('alert')).toHaveTextContent('Install the redistributable');
  });

  test('an answer that comes after a newer one is not shown', async () => {
    const late: ((engines: SpeechEngines) => void)[] = [];
    voice.api.getSpeech.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          late.push(resolve);
        }),
    );
    voice.engines.engines = [engine('new')];
    await open();
    await afterwards(() => {
      voice.speech.tell(undefined);
    });
    await afterwards(() => {
      late.forEach((answer) => {
        answer({ unavailable: null, engines: [engine('old')], detector: null, prepared: null });
      });
    });
    expect(screen.getByRole('group', { name: 'Engine new' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Engine old' })).toBeNull();
  });

  test('a page that is no longer allowed to ask shows none', async () => {
    voice.api.getSpeech.mockResolvedValueOnce(null);
    await open();
    expect(screen.queryByRole('group', { name: /^Engine/ })).toBeNull();
  });
});

test('the language is saved as it is chosen, and follows what is saved elsewhere', async () => {
  await open({ voiceLanguage: 'it' });
  const language = screen.getByRole('combobox', { name: 'Language' });
  expect(language).toHaveValue('it');
  await afterwards(() => {
    fireEvent.change(language, { target: { value: 'en' } });
  });
  expect(saved()).toEqual([{ voiceLanguage: 'en' }]);
  await afterwards(() => {
    voice.settings.tell({ settings: { voiceLanguage: 'fr' } });
  });
  expect(language).toHaveValue('fr');
  voice.api.patchSetting.mockResolvedValueOnce({ ok: false, error: 'Not now', settings: {} });
  await afterwards(() => {
    fireEvent.change(language, { target: { value: 'de' } });
  });
  expect(language).toHaveValue('fr');
  expect(screen.getByText('Not now')).toBeInTheDocument();
});

describe('the global shortcut', () => {
  test('is recorded, refused when it cannot be used, removed and put back', async () => {
    await open();
    expect(screen.getByText('Ctrl+Alt+V')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reset' })).toBeNull();
    fireEvent.click(button('Change'));
    await afterwards(() => {
      fireEvent.keyDown(window, { key: 'a', code: 'KeyA' });
    });
    expect(saved()).toEqual([]);
    expect(screen.getByText('Press the keys…')).toBeInTheDocument();
    await afterwards(() => {
      fireEvent.keyDown(window, { key: 'j', code: 'KeyJ', ctrlKey: true, altKey: true });
    });
    expect(saved()).toEqual([{ voiceShortcut: 'Ctrl+Alt+KeyJ' }]);
    await afterwards(() => {
      voice.settings.tell({ settings: { voiceShortcut: 'Ctrl+Alt+KeyJ' } });
    });
    await afterwards(() => {
      fireEvent.click(button('Remove'));
    });
    expect(saved().at(-1)).toEqual({ voiceShortcut: '' });
    await afterwards(() => {
      voice.settings.tell({ settings: { voiceShortcut: '' } });
    });
    expect(screen.getByText('Not set')).toBeInTheDocument();
    await afterwards(() => {
      fireEvent.click(button('Reset'));
    });
    expect(saved().at(-1)).toEqual({ voiceShortcut: 'Ctrl+Alt+KeyV' });
    fireEvent.click(button('Change'));
    await afterwards(() => {
      fireEvent.click(button('Cancel'));
    });
    expect(saved()).toHaveLength(3);
  });

  test('on Windows go back to others: there Ctrl+Alt writes characters', async () => {
    window.api = partly<typeof window.api>({ ...voice.api, platform: 'win32' });
    await open({ voiceShortcut: 'Cmd+Alt+KeyV' });
    expect(screen.getByText('Win+Alt+V')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reset' })).toBeNull();
    await afterwards(() => {
      voice.settings.tell({ settings: { voiceShortcut: 'F6' } });
    });
    await afterwards(() => {
      fireEvent.click(button('Reset'));
    });
    expect(saved()).toEqual([{ voiceShortcut: 'Cmd+Alt+KeyV' }]);
  });

  test('is not the one of a command of the app, and its own first keys are always good', async () => {
    await open({ voiceShortcut: 'F6' });
    fireEvent.click(button('Change'));
    await afterwards(() => {
      fireEvent.keyDown(window, { key: 'Y', code: 'KeyY', ctrlKey: true, shiftKey: true });
    });
    expect(screen.getByText(/^Ctrl\+Shift\+Y is the shortcut of “.+”: change that one first\.$/)).toBeInTheDocument();
    expect(saved()).toEqual([]);
    await afterwards(() => {
      fireEvent.keyDown(window, { key: 'v', code: 'KeyV', ctrlKey: true, altKey: true });
    });
    expect(saved()).toEqual([{ voiceShortcut: 'Ctrl+Alt+KeyV' }]);
  });

  test('that another app has says so', async () => {
    voice.now.shortcut = { keys: 'Ctrl+Alt+KeyV', isOn: false, problem: 'Another app uses these keys.' };
    await open();
    expect(screen.getByText('Another app uses these keys.')).toBeInTheDocument();
    voice.now.shortcut = { keys: 'Ctrl+Alt+KeyV', isOn: true, problem: null };
    await afterwards(() => {
      voice.listening.tell(structuredClone(voice.now));
    });
    expect(screen.queryByText('Another app uses these keys.')).toBeNull();
  });
});

describe('the dictation', () => {
  test('has its button and writes at the stop, until the user says otherwise', async () => {
    await open();
    const [button, live] = ['Dictation button', 'Write while I speak'].map((name) => screen.getByRole('switch', { name }));
    expect([button, live].map((each) => unchecked<HTMLInputElement>(each).checked)).toEqual([true, false]);
    for (const each of [button, live])
      await afterwards(() => {
        fireEvent.click(present(each, 'a switch'));
      });
    expect(saved()).toEqual([{ voiceDictationButton: false }, { voiceWriteWhileSpeaking: true }]);
  });
});

describe('the microphone', () => {
  test('on a Mac, says who else can use it before the system asks, with no engine yet; elsewhere there is no such permission', async () => {
    voice.now.hasEngine = false;
    for (const [platform, isSaid] of [
      ['darwin', true],
      ['linux', false],
      ['win32', false],
    ] as const) {
      window.api = partly<typeof window.api>({ ...voice.api, platform });
      await open();
      const field = present(screen.getByRole('combobox', { name: 'Microphone' }).closest<HTMLElement>('.settings-field'), 'its field');
      expect(field.textContent.includes('a program that a session starts can use it too')).toBe(isSaid);
      expect(field.textContent.includes('orange dot')).toBe(isSaid);
      cleanup();
    }
  });

  test('is one of those that are connected, by its name, and the one that was chosen stays in the list', async () => {
    await open({ voiceMicrophone: 'USB' });
    const microphone = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Microphone' });
    expect([...microphone.options].map(({ text }) => text)).toEqual(['The system’s', 'Built-in', 'USB (not connected)']);
    await afterwards(() => {
      fireEvent.change(microphone, { target: { value: 'Built-in' } });
    });
    expect(saved()).toEqual([{ voiceMicrophone: 'Built-in' }]);
    media.enumerateDevices = () => Promise.resolve([partly<MediaDeviceInfo>({ kind: 'audioinput', label: 'USB', deviceId: 'd' })]);
    await afterwards(() => {
      media.dispatchEvent(new Event('devicechange'));
    });
    expect([...microphone.options].map(({ text }) => text)).toContain('USB');
  });

  test('that is found after the page was closed is of no use', async () => {
    const found: ((devices: MediaDeviceInfo[]) => void)[] = [];
    media.enumerateDevices = () =>
      new Promise((resolve) => {
        found.push(resolve);
      });
    await open();
    const { options } = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Microphone' });
    cleanup();
    await afterwards(() => {
      found.forEach((tell) => {
        tell([partly<MediaDeviceInfo>({ kind: 'audioinput', label: 'USB', deviceId: 'd' })]);
      });
    });
    expect([...options].map(({ text }) => text)).toEqual(['The system’s']);
  });

  test('without an engine always listening cannot be turned on, and with one it is a setting', async () => {
    voice.now.hasEngine = false;
    await open();
    const always = screen.getByRole('switch', { name: 'Always listening' });
    expect(always).toBeDisabled();
    expect(always).not.toBeChecked();
    expect(screen.getAllByText('Download an engine first.')).not.toHaveLength(0);
    voice.now.hasEngine = true;
    await afterwards(() => {
      voice.listening.tell(structuredClone(voice.now));
    });
    await afterwards(() => {
      fireEvent.click(always);
    });
    expect(saved()).toEqual([{ voiceAlwaysListening: true }]);
  });

  test('always listening that is on can be turned off, even with no engine', async () => {
    voice.now.hasEngine = false;
    await open({ voiceAlwaysListening: true });
    await afterwards(() => {
      fireEvent.click(screen.getByRole('switch', { name: 'Always listening' }));
    });
    expect(saved()).toEqual([{ voiceAlwaysListening: false }]);
  });
});

describe('the try', () => {
  test('shows how loud the voice is and what was written, and keeps nothing of it', async () => {
    await open();
    await afterwards(() => {
      fireEvent.click(button('Try it'));
    });
    expect(voice.api.openDictation).toHaveBeenCalledWith({ isTest: true });
    voice.now.state = { ...OFF, mode: 'test', isHearing: true, isSpeaking: true, level: 0.5 };
    await afterwards(() => {
      voice.listening.tell(structuredClone(voice.now));
    });
    expect(screen.getByRole('meter')).toHaveAttribute('value', '0.5');
    await afterwards(() => {
      voice.heard.tell({ id: 1, type: 'text', text: 'prova uno' });
      voice.heard.tell({ id: 1, type: 'text', text: 'due' });
    });
    expect(screen.getByText('prova uno due')).toBeInTheDocument();
    await afterwards(() => {
      fireEvent.click(button('Stop'));
    });
    expect(voice.api.endDictation).toHaveBeenCalledWith(1);
    await afterwards(() => {
      voice.heard.tell({ id: 1, type: 'end', problem: null });
    });
    expect(screen.queryByRole('meter')).toBeNull();
    expect(screen.getByText('prova uno due')).toBeInTheDocument();
    await afterwards(() => {
      fireEvent.click(button('Try it'));
    });
    expect(screen.queryByText('prova uno due')).toBeNull();
    expect(saved()).toEqual([]);
  });

  test('shows no voice until the app says how loud it is', async () => {
    voice.api.getListening.mockReturnValue(new Promise(() => {}));
    await open();
    await afterwards(() => {
      fireEvent.click(button('Try it'));
    });
    expect(screen.getByRole('meter')).toHaveAttribute('value', '0');
    voice.now.state = { ...OFF, mode: 'test', isHearing: true, isSpeaking: true, level: 0.5 };
    await afterwards(() => {
      voice.listening.tell(structuredClone(voice.now));
    });
    expect(screen.getByRole('meter')).toHaveAttribute('value', '0.5');
  });

  test('says when nothing was heard, and what went wrong', async () => {
    await open();
    await afterwards(() => {
      fireEvent.click(button('Try it'));
    });
    await afterwards(() => {
      voice.heard.tell({ id: 1, type: 'end', problem: null });
    });
    expect(screen.getByText('No voice was heard.')).toBeInTheDocument();
    await afterwards(() => {
      fireEvent.click(button('Try it'));
    });
    await afterwards(() => {
      voice.heard.tell({ id: 2, type: 'end', problem: 'No microphone is connected.' });
    });
    expect(screen.getByRole('alert')).toHaveTextContent('No microphone is connected.');
    voice.api.openDictation.mockResolvedValueOnce(null);
    await afterwards(() => {
      fireEvent.click(button('Try it'));
    });
    await afterwards(() => {});
    expect(screen.getByRole('alert')).toHaveTextContent('Download an engine first.');
  });

  test('ends with the page', async () => {
    const page = render(<VoiceSection settings={{}} fields={new FieldState()} />);
    await afterwards(() => {});
    await afterwards(() => {
      fireEvent.click(button('Try it'));
    });
    page.unmount();
    await afterwards(() => {});
    expect(voice.api.endDictation).toHaveBeenCalledWith(1);
  });
});
