// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A dictation that goes on until it is stopped: where its words go and when, and what becomes of those that have no field.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { afterwards, area, closePage, field, leave, openPage } from './dictation.scenarios';
import { engine } from '../../../../testing/voice-api';
import { dictationNews } from './dictation-news';
import { chatFieldOf } from './dictation-target';
import { cancelDictation, closeBar, dictation, stopDictation, toggleDictation } from './until-stop';

let page: ReturnType<typeof openPage>;
beforeEach(() => {
  page = openPage();
});
afterEach(() => closePage(page));

const open = (session: string | null = null, clicked: Element | null = null) =>
  afterwards(() => {
    toggleDictation(clicked, session);
  });
const stop = () => afterwards(stopDictation);
const setLive = (isLive: boolean) =>
  afterwards(() => {
    page.voice.now.dictation.isLive = isLive;
    page.voice.listening.tell(structuredClone(page.voice.now));
  });
const shown = () => {
  const now = dictation.get();
  return now && { phase: now.phase, words: now.words, told: now.told };
};

describe('at the stop', () => {
  test('all of it goes in the field that is selected then, whichever it was opened in', async () => {
    const first = area();
    await open();
    expect(page.voice.api.openDictation).toHaveBeenCalledExactlyOnceWith({ isUntilStop: true });
    await page.say('Axiboard, ferma tutto');
    leave();
    await page.say('e poi');
    const second = area();
    expect(shown()).toEqual({ phase: 'open', words: 'Axiboard, ferma tutto e poi', told: '' });
    await stop();
    expect(shown()?.phase).toBe('writing');
    await stop();
    expect(page.voice.api.endDictation).toHaveBeenCalledExactlyOnceWith(1);
    await page.say('basta');
    expect([first.value, second.value]).toEqual(['', '']);
    await page.end();
    expect([first.value, second.value]).toEqual(['', 'Axiboard, ferma tutto e poi basta']);
    expect(page.voice.api.writeClipboard).not.toHaveBeenCalled();
    expect(shown()).toBeNull();
  });

  test('the field that was selected at the stop gets it, also when the focus is lost before the last words come', async () => {
    const note = area();
    await open();
    await stop();
    leave();
    await page.say('uno');
    await page.end();
    expect(note.value).toBe('uno');
  });

  test('with no field selected it goes in the clipboard, and the bar says so for a while', async () => {
    vi.useFakeTimers();
    for (const html of ['<button></button>', '<input type="password">']) {
      field(html);
      await open();
      await page.say('uno');
      await stop();
      await page.end();
      expect(page.voice.api.writeClipboard).toHaveBeenLastCalledWith('uno');
      expect(shown()).toEqual({ phase: 'over', words: 'uno', told: 'No field was selected. What you said is in the clipboard.' });
      vi.advanceTimersByTime(5000);
      expect(shown()).toBeNull();
    }
    expect(page.voice.api.writeClipboard).toHaveBeenCalledTimes(2);
  });

  test('what the bar said last goes away with a click, and not a newer one with it', async () => {
    vi.useFakeTimers();
    await open();
    await page.end();
    expect(shown()?.told).toBe('No voice was heard.');
    closeBar();
    expect(shown()).toBeNull();
    await open();
    vi.advanceTimersByTime(5000);
    closeBar();
    expect(shown()?.phase).toBe('open');
  });

  test('a field that takes no text any more leaves it in the clipboard', async () => {
    // jsdom types nothing in an editor.
    field('<div contenteditable="true" tabindex="0"></div>');
    await open();
    await page.say('uno');
    await page.end();
    expect(page.voice.api.writeClipboard).toHaveBeenCalledExactlyOnceWith('uno');
    expect(shown()?.told).toMatch(/^The field takes no text now\./);
  });

  test('what goes wrong with the microphone is said by its sign, and what was said before is written', async () => {
    const note = area();
    await open();
    await page.end('The microphone was unplugged.');
    expect(shown()).toBeNull();
    await open();
    await page.say('uno');
    await page.end('The microphone was unplugged.');
    expect([note.value, shown()]).toEqual(['uno', null]);
  });
});

describe('a session', () => {
  test('gets it when the focus is in its Chat or in its terminal', async () => {
    chatFieldOf('s1', area());
    await open('s1');
    await page.say('uno');
    await page.end();
    field('<div data-terminal="s2"><textarea></textarea></div>').querySelector('textarea')?.focus();
    await open('s1');
    await page.say('due');
    await page.end();
    expect(page.voice.api.putDictated.mock.calls).toEqual([
      ['s1', 'uno'],
      ['s2', 'due'],
    ]);
  });

  test('gets it with the focus in no field, when its button opened or ended it and it is still in view', async () => {
    page.inView = 's1';
    await open('s1');
    await page.say('uno');
    await page.end();
    await open();
    await page.say('due');
    await open('s1');
    await page.end();
    expect(page.voice.api.putDictated.mock.calls).toEqual([
      ['s1', 'uno'],
      ['s1', 'due'],
    ]);
    await open('s1');
    await page.say('tre');
    page.inView = 's2';
    await page.end();
    expect(page.voice.api.putDictated).toHaveBeenCalledTimes(2);
    expect(page.voice.api.writeClipboard).toHaveBeenCalledExactlyOnceWith('tre');
  });

  test('that takes nothing now leaves it in the clipboard, with the reason', async () => {
    page.inView = 's1';
    page.voice.api.putDictated.mockResolvedValue({ error: 'The session waits for your answer.' });
    await open('s1');
    await page.say('uno');
    await page.end();
    expect(page.voice.api.writeClipboard).toHaveBeenCalledExactlyOnceWith('uno');
    expect(shown()?.told).toBe('The session waits for your answer. What you said is in the clipboard.');
  });
});

describe('with "Write while I speak"', () => {
  beforeEach(() => {
    page.voice.now.dictation.isLive = true;
  });

  test('each sentence goes where the focus is as it is said, and those with no field wait for the next', async () => {
    const first = area();
    await open();
    await page.say('uno');
    expect([first.value, shown()?.words]).toEqual(['uno', '']);
    leave();
    await page.say('due');
    expect(shown()?.words).toBe('due');
    const second = area();
    await setLive(true);
    expect(second.value).toBe('');
    await page.say('tre');
    expect([first.value, second.value]).toEqual(['uno', 'due tre']);
    await page.end();
    expect(page.voice.api.writeClipboard).not.toHaveBeenCalled();
    expect(shown()).toBeNull();
  });

  test('those that never had one go in the clipboard at the end', async () => {
    const note = area();
    await open();
    await page.say('uno');
    leave();
    await page.say('due');
    await page.end();
    expect(note.value).toBe('uno');
    expect(page.voice.api.writeClipboard).toHaveBeenCalledExactlyOnceWith('due');
  });

  test('turned on while speaking, it writes what waits; turned off, the rest waits for the stop', async () => {
    page.voice.now.dictation.isLive = false;
    const note = area();
    await open();
    await page.say('uno');
    expect(note.value).toBe('');
    await setLive(true);
    expect(note.value).toBe('uno');
    await setLive(false);
    await page.say('due');
    expect(note.value).toBe('uno');
    await page.end();
    expect(note.value).toBe('uno due');
  });

  test('a sentence that a session does not take waits, in its order', async () => {
    page.inView = 's1';
    page.voice.api.putDictated.mockResolvedValueOnce({ error: 'The session waits for your answer.' });
    await open('s1');
    await page.say('uno');
    expect(shown()?.words).toBe('uno');
    await page.say('due');
    expect(page.voice.api.putDictated).toHaveBeenLastCalledWith('s1', 'uno due');
    await page.end();
    expect(page.voice.api.writeClipboard).not.toHaveBeenCalled();
  });

  test('a page that is not told of the settings writes at the stop', async () => {
    page.voice.api.getListening.mockResolvedValue(null);
    const note = area();
    await open();
    await page.say('uno');
    expect(note.value).toBe('');
    await page.end();
    expect(note.value).toBe('uno');
  });
});

test('cut short, it writes nothing more: the words stay on the page with the reason', async () => {
  const why = 'The screen was locked, and the dictation ended.';
  for (const isLive of [false, true]) {
    page.voice.now.dictation.isLive = isLive;
    const note = area();
    await open();
    await page.say('uno');
    for (const text of ['', 'due'])
      await afterwards(() => {
        page.voice.heard.tell({ id: page.last(), type: 'kept', text, why });
      });
    await page.end(why);
    expect(note.value).toBe(isLive ? 'uno' : '');
    expect(dictationNews.get()).toEqual({ why, words: isLive ? 'due' : 'uno due' });
    expect([shown(), page.voice.api.writeClipboard.mock.calls]).toEqual([null, []]);
    dictationNews.set(null);
  }
});

describe('cancelled', () => {
  test('nothing of it is written, nor what still comes', async () => {
    const note = area();
    await open();
    await page.say('uno');
    await afterwards(cancelDictation);
    expect(page.voice.api.endDictation).toHaveBeenCalledExactlyOnceWith(1);
    expect(shown()).toBeNull();
    await page.say('due');
    await page.end();
    expect([note.value, page.voice.api.writeClipboard.mock.calls, dictationNews.get()]).toEqual(['', [], null]);
    await afterwards(cancelDictation);
    expect(stopDictation()).toBe(false);
  });

  test('while a session takes its last words, it leaves nothing in the clipboard', async () => {
    page.inView = 's1';
    for (const isLive of [false, true]) {
      page.voice.now.dictation.isLive = isLive;
      let answer: (error: string) => void = () => {};
      page.voice.api.putDictated.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answer = (error) => {
              resolve({ error });
            };
          }),
      );
      await open('s1');
      await page.say('uno');
      await page.end();
      await afterwards(cancelDictation);
      await afterwards(() => {
        answer('It waits.');
      });
      expect([shown(), page.voice.api.writeClipboard.mock.calls]).toEqual([null, []]);
    }
  });
});

describe('with no engine yet', () => {
  let arrive: (error: string | null) => void = () => {};
  beforeEach(() => {
    vi.useFakeTimers();
    Object.assign(page.voice.now, { hasEngine: false, toDownload: { id: 'tiny', name: 'TinyASR', bytes: 39_000_000 } });
    page.voice.engines.engines = [engine('tiny', { state: 'downloading', bytes: 13_000_000 })];
    page.voice.api.openDictation.mockResolvedValueOnce(null);
    page.voice.api.downloadSpeechEngine.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          arrive = (error) => {
            resolve({ error });
          };
        }),
    );
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  const isHere = () =>
    afterwards(() => {
      page.voice.engines.engines = [engine('tiny', { state: 'ready' })];
      page.voice.now.hasEngine = true;
      arrive(null);
    });

  test('it is downloaded in sight, and then the microphone opens', async () => {
    const note = area();
    await open();
    expect(page.voice.api.downloadSpeechEngine).toHaveBeenCalledExactlyOnceWith('tiny');
    expect(dictation.get()).toMatchObject({ phase: 'coming', coming: { name: 'TinyASR', bytes: 0, totalBytes: 39_000_000 } });
    await afterwards(() => {
      vi.advanceTimersByTime(500);
    });
    expect(dictation.get()?.coming?.bytes).toBe(13_000_000);
    expect(stopDictation()).toBe(true);
    expect(shown()?.phase).toBe('coming');
    await isHere();
    expect(dictation.get()).toMatchObject({ phase: 'open', coming: null });
    expect(page.voice.api.openDictation).toHaveBeenCalledTimes(2);
    await page.end();
    expect(note.value).toBe('');
  });

  test('with the user somewhere else the microphone stays closed, and the bar says that they can dictate', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    await open();
    await isHere();
    expect(page.voice.api.openDictation).toHaveBeenCalledOnce();
    expect(shown()).toEqual({ phase: 'over', words: '', told: 'TinyASR is here: you can dictate now.' });
  });

  test('a second click takes the download back, and the microphone does not open when it ends', async () => {
    await open();
    await open();
    expect(page.voice.api.cancelSpeechDownload).toHaveBeenCalledExactlyOnceWith('tiny');
    expect(shown()).toBeNull();
    await isHere();
    expect(page.voice.api.openDictation).toHaveBeenCalledOnce();
    expect(shown()).toBeNull();
  });

  test('a download that fails says why', async () => {
    await open();
    await afterwards(() => {
      arrive('No network');
    });
    expect(shown()?.told).toBe('No network');
  });

  test('when the user has to choose one, it says where', async () => {
    page.voice.now.toDownload = null;
    await open();
    expect(shown()?.told).toContain('Settings › Voice');
    expect(page.voice.api.cancelSpeechDownload).not.toHaveBeenCalled();
  });
});
