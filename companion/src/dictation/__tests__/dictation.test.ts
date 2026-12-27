// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { DICTATION_MS, DICTATION_PIECE_SAMPLES, DICTATION_RATE } from '@axiboard/shared/dictation';
import { fakeAppState } from '@/overview/testing/app-state';
import { ConnectionError } from '@/remote/client';
import { clearDraft, getDraft, setDraftText } from '@/sessions/drafts';

import { cancelDictation, clearProblem, cursorMoved, finishDictation, replaceDraft, startDictation, useDictation } from '../dictation';
import { MicrophoneRefused, type MicrophoneListener } from '../model';

type Call = [method: string, params: unknown[]];
let mockCalls: Call[] = [];
let mockAnswer: (method: string, params: unknown[]) => Promise<unknown>;
let mockAsk: () => Promise<void>;
let mockOpen: () => Promise<void>;
let mockHears: (listener: MicrophoneListener) => void;
/** The microphones that were opened, and whether each is still open. */
let mockMicrophones: (MicrophoneListener & { isOpen: boolean })[] = [];

jest.mock('@/store/connection', () => ({
  request: (method: string, params: unknown[]) => {
    mockCalls.push([method, params]);
    return mockAnswer(method, params);
  },
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => `dictation-${mockMicrophones.length}-0123456789` }));
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: async () => {}, deactivateKeepAwake: async () => {} }));
jest.mock('../microphone', () => ({
  askForMicrophone: () => mockAsk(),
  openMicrophone: async (listener: MicrophoneListener) => {
    const one = { ...listener, isOpen: true };
    mockHears(listener);
    await mockOpen();
    mockMicrophones.push(one);
    return () => {
      one.isOpen = false;
    };
  },
}));

const SESSION = 's1';
const settled = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};
const now = () => useDictation.getState();
const microphone = () => mockMicrophones.at(-1)!;
const speak = (samples = DICTATION_PIECE_SAMPLES) => microphone().onSound(new Int16Array(samples).fill(3000));
const methods = () => mockCalls.map(([method]) => method);
let app: ReturnType<typeof fakeAppState>;

beforeEach(async () => {
  jest.restoreAllMocks();
  mockAsk = async () => {};
  mockOpen = async () => {};
  mockHears = () => {};
  mockAnswer = async (method) => (method === 'finish-dictation' ? { text: 'and the docs.', isPartial: false } : { ok: true });
  cancelDictation();
  mockCalls = [];
  mockMicrophones = [];
  clearDraft(SESSION);
  app = fakeAppState();
});
// One that is left open looks at its clock every second, and the test's process would stay for it.
afterEach(() => {
  cancelDictation();
});

describe('a dictation', () => {
  it('goes to the computer in numbered pieces, and its text into the field, sent to nobody', async () => {
    setDraftText(SESSION, 'Fix the tests, please');
    cursorMoved(SESSION, 'Fix the tests'.length);
    await startDictation(SESSION);
    expect(now()).toMatchObject({ sessionId: SESSION, phase: 'listening', ms: 0 });
    speak();
    speak(DICTATION_PIECE_SAMPLES / 2);
    expect(now().ms).toBe(375);
    expect(now().levels).toHaveLength(2);
    const done = finishDictation();
    expect(microphone().isOpen).toBe(false);
    expect(now().phase).toBe('writing');
    await done;
    expect(methods()).toEqual(['start-dictation', 'send-dictation-piece', 'send-dictation-piece', 'finish-dictation']);
    const [id] = mockCalls[0]![1];
    expect(mockCalls.map(([, params]) => params[0])).toEqual([id, id, id, id]);
    expect(mockCalls.slice(1).map(([, params]) => params[1])).toEqual([0, 1, 2]);
    expect((mockCalls[2]![1][2] as string).length).toBe(Math.ceil(DICTATION_PIECE_SAMPLES / 3) * 4);
    expect(getDraft(SESSION).text).toBe('Fix the tests and the docs., please');
    expect(now()).toMatchObject({ phase: 'idle', problem: null });
  });

  it('is followed by the next one, where the first ended', async () => {
    for (const text of ['One.', 'Two.']) {
      mockAnswer = async (method) => (method === 'finish-dictation' ? { text, isPartial: false } : { ok: true });
      await startDictation(SESSION);
      speak();
      await finishDictation();
    }
    expect(getDraft(SESSION).text).toBe('One. Two.');
  });

  it('goes after what was typed meanwhile, wherever the cursor was', async () => {
    cursorMoved(SESSION, 40);
    setDraftText(SESSION, 'Hi');
    await startDictation(SESSION);
    speak();
    await finishDictation();
    expect(getDraft(SESSION).text).toBe('Hi and the docs.');
  });

  it('that is a try gives its text to who asked, and to no field', async () => {
    const take = jest.fn();
    await startDictation('a-try', take);
    speak();
    await finishDictation();
    expect(take.mock.calls).toEqual([['and the docs.']]);
    expect(getDraft('a-try').text).toBe('');
  });

  it('is one at a time', async () => {
    await startDictation(SESSION);
    await startDictation('s2');
    expect(mockMicrophones).toHaveLength(1);
    expect(now().sessionId).toBe(SESSION);
  });

  it('ends by itself at two minutes', async () => {
    await startDictation(SESSION);
    speak((DICTATION_MS / 1000) * DICTATION_RATE - 1);
    expect(now().phase).toBe('listening');
    speak(1);
    expect(microphone().isOpen).toBe(false);
    await settled();
    expect(getDraft(SESSION).text).toBe('and the docs.');
  });

  it('ends when the app goes to the background, or the microphone stops: what was said is kept', async () => {
    for (const end of [() => app.goes('background'), () => microphone().onEnded()]) {
      clearDraft(SESSION);
      await startDictation(SESSION);
      speak();
      app.goes('inactive');
      expect(microphone().isOpen).toBe(true);
      end();
      expect(microphone().isOpen).toBe(false);
      await settled();
      expect(getDraft(SESSION).text).toBe('and the docs.');
      expect(app.count()).toBe(0);
      app.goes('active');
    }
  });
});

describe('the microphone is open only while it is heard and seen to be', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });
  const pass = async (ms: number) => {
    await jest.advanceTimersByTimeAsync(ms);
  };

  it('one that gives no more sound, taken by a call or an alarm, is closed, and what was said is written', async () => {
    await startDictation(SESSION);
    for (let second = 0; second < 6; second++) {
      await pass(1000);
      speak();
    }
    expect(now().phase).toBe('listening');
    await pass(6000);
    expect(microphone().isOpen).toBe(false);
    expect(getDraft(SESSION).text).toBe('and the docs.');
    expect(now()).toMatchObject({ phase: 'idle', problem: null });
  });

  it('one that never gives any says so', async () => {
    await startDictation(SESSION);
    await pass(6000);
    expect(microphone().isOpen).toBe(false);
    expect(now()).toMatchObject({ phase: 'idle', problem: { isRefused: false, text: expect.stringMatching(/No sound/) } });
    expect(methods()).toEqual(['start-dictation', 'cancel-dictation']);
  });

  it('two minutes are of the clock too, when the sound comes slower than it is said', async () => {
    await startDictation(SESSION);
    for (let second = 0; second < DICTATION_MS / 1000 - 1; second++) {
      await pass(1000);
      speak(100);
    }
    expect(now().phase).toBe('listening');
    await pass(2000);
    expect(microphone().isOpen).toBe(false);
    expect(getDraft(SESSION).text).toBe('and the docs.');
  });

  it('it is not opened behind another app, when the user left while the system asked', async () => {
    mockAsk = async () => {
      app.goes('background');
    };
    const started = startDictation(SESSION);
    await pass(3000);
    await started;
    expect(mockMicrophones).toEqual([]);
    expect(mockCalls).toEqual([]);
    expect(now()).toMatchObject({ phase: 'idle', problem: { text: expect.stringMatching(/in front/) } });
  });

  it("it opens once the app is back from the system's question", async () => {
    mockAsk = async () => {
      app.goes('background');
    };
    const started = startDictation(SESSION);
    await pass(300);
    expect(mockMicrophones).toEqual([]);
    app.goes('active');
    await started;
    expect(microphone().isOpen).toBe(true);
    expect(app.count()).toBe(1);
  });

  it('Done while it opens, with something heard already, closes it as it comes', async () => {
    let open = () => {};
    mockOpen = () =>
      new Promise((done) => {
        open = done;
      });
    let hears = () => {};
    mockHears = (listener) => {
      hears = () => listener.onSound(new Int16Array(DICTATION_PIECE_SAMPLES));
    };
    let write = (_: unknown) => {};
    mockAnswer = (method) =>
      method === 'finish-dictation'
        ? new Promise((done) => {
            write = done;
          })
        : Promise.resolve({ ok: true });
    const started = startDictation(SESSION);
    await pass(0);
    hears();
    const done = finishDictation();
    open();
    await started;
    expect(microphone().isOpen).toBe(false);
    expect(now().phase).toBe('writing');
    write({ text: 'and the docs.', isPartial: false });
    await done;
    expect(now().phase).toBe('idle');
    expect(getDraft(SESSION).text).toBe('and the docs.');
  });
});

describe('a text put in the field by the app, which tells nobody where the cursor went', () => {
  const dictate = async () => {
    await startDictation(SESSION);
    speak();
    await finishDictation();
    return getDraft(SESSION).text;
  };

  it('in front of what was written, the cursor stays where it was in it', async () => {
    setDraftText(SESSION, 'fix the tests');
    cursorMoved(SESSION, 'fix'.length);
    replaceDraft(SESSION, '/review fix the tests');
    expect(await dictate()).toBe('/review fix and the docs. the tests');
  });

  it('in place of it, the cursor is at its end and never in a word', async () => {
    setDraftText(SESSION, '/rev');
    cursorMoved(SESSION, 4);
    replaceDraft(SESSION, '/review ');
    expect(await dictate()).toBe('/review and the docs.');
    replaceDraft(SESSION, 'Something else entirely');
    cursorMoved(SESSION, 4);
    replaceDraft(SESSION, 'Improved words');
    expect(await dictate()).toBe('Improved words and the docs.');
  });
});

describe('cancelled', () => {
  it('it closes the microphone, tells the computer and leaves the field alone', async () => {
    setDraftText(SESSION, 'Mine');
    await startDictation(SESSION);
    speak();
    cancelDictation();
    expect(microphone().isOpen).toBe(false);
    expect(methods().at(-1)).toBe('cancel-dictation');
    expect(now()).toMatchObject({ phase: 'idle', sessionId: null });
    speak();
    expect(methods().at(-1)).toBe('cancel-dictation');
    expect(getDraft(SESSION).text).toBe('Mine');
  });

  it('while the text is written, the text goes nowhere', async () => {
    let answer = (_: unknown) => {};
    mockAnswer = (method) =>
      method === 'finish-dictation'
        ? new Promise((done) => {
            answer = done;
          })
        : Promise.resolve({ ok: true });
    await startDictation(SESSION);
    speak();
    const done = finishDictation();
    cancelDictation();
    answer({ text: 'late', isPartial: false });
    await done;
    expect(getDraft(SESSION).text).toBe('');
    expect(now()).toMatchObject({ phase: 'idle', problem: null });
  });

  it('while the microphone opens, or the system asks, it does not stay open', async () => {
    let open = () => {};
    mockOpen = () =>
      new Promise((done) => {
        open = done;
      });
    const started = startDictation(SESSION);
    await settled();
    cancelDictation();
    open();
    await started;
    expect(microphone().isOpen).toBe(false);
    expect(now().phase).toBe('idle');

    let allow = () => {};
    mockAsk = () =>
      new Promise((done) => {
        allow = done;
      });
    const asked = startDictation(SESSION);
    cancelDictation();
    allow();
    await asked;
    expect(mockMicrophones).toHaveLength(1);
  });

  it('the app going away as the microphone opens cancels it: nothing was said', async () => {
    let open = () => {};
    mockOpen = () =>
      new Promise((done) => {
        open = done;
      });
    const started = startDictation(SESSION);
    await settled();
    app.goes('background');
    open();
    await started;
    expect(microphone().isOpen).toBe(false);
    expect(methods()).toEqual(['start-dictation', 'cancel-dictation']);
  });

  it('so does Done before a word', async () => {
    await startDictation(SESSION);
    await finishDictation();
    expect(methods()).toEqual(['start-dictation', 'cancel-dictation']);
    expect(now().phase).toBe('idle');
    await finishDictation();
  });
});

describe('what goes wrong is said', () => {
  const problem = () => now().problem?.text;

  it('a microphone that is refused, with the way to its settings, and nothing asked of the computer', async () => {
    mockAsk = async () => {
      throw new MicrophoneRefused();
    };
    await startDictation(SESSION);
    expect(now()).toMatchObject({ sessionId: SESSION, phase: 'idle', problem: { isRefused: true } });
    expect(problem()).toMatch(/may not use the microphone/);
    expect(mockCalls).toEqual([]);
    clearProblem();
    expect(now().problem).toBeNull();
  });

  it('one that does not open, and the computer forgets the dictation', async () => {
    mockOpen = async () => {
      throw new Error('No microphone was found.');
    };
    await startDictation(SESSION);
    expect(now().problem).toEqual({ text: 'No microphone was found.', isRefused: false });
    expect(methods()).toEqual(['start-dictation', 'cancel-dictation']);
    expect(app.count()).toBe(0);
  });

  it('what the computer says, as soon as it says it: the microphone closes', async () => {
    mockAnswer = async (method) => {
      if (method === 'send-dictation-piece') throw new Error('Download a dictation engine on the computer first.');
      return { ok: true };
    };
    await startDictation(SESSION);
    speak();
    speak();
    await settled();
    expect(microphone().isOpen).toBe(false);
    expect(problem()).toBe('Download a dictation engine on the computer first.');
    expect(now().phase).toBe('idle');
  });

  it('a connection that goes, in words of its own', async () => {
    mockAnswer = async (method) => {
      if (method === 'finish-dictation') throw new ConnectionError('The computer did not answer finish-dictation');
      return { ok: true };
    };
    setDraftText(SESSION, 'Mine');
    await startDictation(SESSION);
    speak();
    await finishDictation();
    expect(problem()).toMatch(/connection to the computer was lost/);
    expect(getDraft(SESSION).text).toBe('Mine');
  });

  it('no words, and words that are missing', async () => {
    for (const [answer, said, text] of [
      [{ text: ' ', isPartial: false }, /No words/, ''],
      [{ text: 'Half', isPartial: true }, /Some of what you said is missing/, 'Half'],
    ] as const) {
      mockAnswer = async () => answer;
      await startDictation(SESSION);
      speak();
      await finishDictation();
      expect(problem()).toMatch(said);
      expect(getDraft(SESSION).text).toBe(text);
    }
    await startDictation(SESSION);
    expect(now().problem).toBeNull();
  });
});
