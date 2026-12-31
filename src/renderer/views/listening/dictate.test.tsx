// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Dictation in the page: where the words go, the button that opens it, the keys that are held, and the words that found no place.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { setHtml } from '../../../../testing/dom-query';
import { instance, must } from '../../../../testing/must';
import { partly, unchecked } from '../../../../testing/stand-in';
import { fakeVoiceApi } from '../../../../testing/voice-api';
import { openSessions } from '../../app/shell/state';
import { shortcutChanges } from '../../app/shortcuts/bindings';
import { sessionInFront } from '../../state/claude-accounts';
import { DictateButton } from './DictateButton';
import { DictationNotice } from './DictationNotice';
import { chatFieldOf, dictateHere, holdToDictate, stopDictating, targetAt } from './dictate';
import { dictationNews } from './dictation-news';
import { installDictation } from './install';

const place = vi.hoisted((): { now: unknown } => ({ now: null }));
vi.mock('../../app/nav/current-place', () => ({ currentPlace: () => place.now }));

let voice: ReturnType<typeof fakeVoiceApi>;
const afterwards = (run: () => void) =>
  act(async () => {
    run();
    await Promise.resolve();
    await Promise.resolve();
  });
const field = (html = '<textarea></textarea>'): HTMLElement => {
  const host = document.createElement('div');
  setHtml(host, html);
  document.body.append(host);
  const made = instance(host.firstElementChild, HTMLElement);
  made.focus();
  return made;
};

beforeEach(() => {
  voice = fakeVoiceApi();
  window.api = partly<typeof window.api>({ ...voice.api });
  place.now = null;
  // jsdom has none: the field is written in without it.
  Object.defineProperty(document, 'execCommand', { value: () => false, configurable: true });
});
afterEach(async () => {
  await afterwards(() => {
    stopDictating();
  });
  for (let id = 1; id < 6; id += 1)
    act(() => {
      voice.heard.tell({ id, type: 'end', problem: null });
    });
  act(() => {
    dictationNews.set(null);
    sessionInFront.set(null);
  });
  openSessions.clear();
  document.body.innerHTML = '';
});

describe('where the words go', () => {
  test('in the terminal the focus is in, or in the Chat, they go to that session', () => {
    const terminal = field('<div><textarea class="xterm-helper-textarea"></textarea></div>');
    openSessions.set('s1', unchecked({ element: terminal }));
    const chat = field();
    expect(targetAt(terminal.querySelector('textarea'))).toEqual({ sessionId: 's1' });
    chatFieldOf('s2', chat);
    expect(targetAt(chat)).toEqual({ sessionId: 's2' });
  });

  test('in another field they go in it, and in a password nowhere', () => {
    const note = field();
    place.now = { kind: 'session', session: { sessionId: 's3' } };
    expect(targetAt(note)).toEqual({ field: note });
    expect(targetAt(field('<input type="password">'))).toBeNull();
    expect(targetAt(field('<textarea readonly></textarea>'))).toBeNull();
  });

  test('with the focus in no field, they go to the session in front, if there is one', () => {
    expect([targetAt(null), targetAt(document.body)]).toEqual([null, null]);
    place.now = { kind: 'session', session: { sessionId: 's3' } };
    expect([targetAt(null), targetAt(field('<button></button>'))]).toEqual([{ sessionId: 's3' }, { sessionId: 's3' }]);
    place.now = { kind: 'projects' };
    expect(targetAt(null)).toBeNull();
  });

  test('under a dialog, only a field takes them: not the session behind it', () => {
    place.now = { kind: 'session', session: { sessionId: 's3' } };
    const inDialog = field('<div class="new-session-overlay"><textarea></textarea></div>').querySelector('textarea');
    expect([targetAt(null), targetAt(inDialog)]).toEqual([null, { field: inDialog }]);
  });
});

describe('the keys that are held', () => {
  const press = (init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { code: 'KeyD', key: 'd', metaKey: true, shiftKey: true, ...init });
    holdToDictate(event);
  };

  test('it listens while they are down, writes in the field, and ends as they are let go', async () => {
    const note = instance(field(), HTMLTextAreaElement);
    await afterwards(() => {
      press();
    });
    expect(voice.api.openDictation).toHaveBeenCalledWith({});
    voice.heard.tell({ id: 1, type: 'text', text: 'Axiboard, ferma tutto' });
    expect(note.value).toBe('Axiboard, ferma tutto');
    await afterwards(() => {
      fireEvent.keyUp(document, { code: 'KeyX', key: 'x' });
    });
    expect(voice.api.endDictation).not.toHaveBeenCalled();
    await afterwards(() => {
      fireEvent.keyUp(document, { code: 'KeyD', key: 'd' });
    });
    expect(voice.api.endDictation).toHaveBeenCalledExactlyOnceWith(1);
    await afterwards(() => {
      fireEvent.keyUp(document, { code: 'KeyD', key: 'd' });
    });
    expect(voice.api.endDictation).toHaveBeenCalledOnce();
  });

  test('a modifier that is let go ends it too: with Cmd held the Mac never says that the letter was', async () => {
    field();
    await afterwards(() => {
      press();
    });
    await afterwards(() => {
      fireEvent.keyUp(document, { code: 'MetaLeft', key: 'Meta' });
    });
    expect(voice.api.endDictation).toHaveBeenCalledWith(1);
  });

  test('so does leaving the window', async () => {
    field();
    await afterwards(() => {
      press();
    });
    await afterwards(() => {
      fireEvent.blur(window);
    });
    expect(voice.api.endDictation).toHaveBeenCalledWith(1);
  });

  test('and leaving the detached sidebar, when they were pressed in it', async () => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const sidebar = must(frame.contentWindow);
    place.now = { kind: 'session', session: { sessionId: 's1' } };
    const event = new KeyboardEvent('keydown', { code: 'KeyD', key: 'd' });
    Object.defineProperty(event, 'view', { value: sidebar });
    await afterwards(() => {
      holdToDictate(event);
    });
    await afterwards(() => {
      fireEvent.blur(window);
    });
    expect(voice.api.endDictation).not.toHaveBeenCalled();
    await afterwards(() => {
      sidebar.dispatchEvent(new Event('blur'));
    });
    expect(voice.api.endDictation).toHaveBeenCalledExactlyOnceWith(1);
  });

  test('with nowhere to write it does not listen, and says so', async () => {
    render(<DictationNotice />);
    field('<input type="password">');
    await afterwards(() => {
      press();
    });
    expect(voice.api.openDictation).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('Click where the words go first. A password field takes none.');
    await afterwards(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    });
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('the words that found no place', () => {
  test('are kept on the page to be copied, all of them, until they are closed', async () => {
    const copy = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { clipboard: { writeText: copy } });
    render(<DictationNotice />);
    place.now = { kind: 'session', session: { sessionId: 's1' } };
    await afterwards(() => {
      dictateHere();
    });
    expect(voice.api.openDictation).toHaveBeenCalledWith({ sessionId: 's1' });
    await afterwards(() => {
      voice.heard.tell({ id: 1, type: 'kept', text: 'uno', why: 'The session waits for your answer.' });
    });
    await afterwards(() => {
      voice.heard.tell({ id: 1, type: 'kept', text: 'due', why: 'The session waits for your answer.' });
    });
    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent('The session waits for your answer.');
    expect(notice).toHaveTextContent('uno due');
    await afterwards(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    });
    expect(copy).toHaveBeenCalledWith('uno due');
    expect(screen.queryByRole('status')).toBeNull();
    vi.unstubAllGlobals();
  });

  test('a dictation that was cut short says why, with nothing to copy until its last words come', async () => {
    render(<DictationNotice />);
    field();
    const why = 'The screen was locked, and the dictation ended.';
    await afterwards(() => {
      dictateHere();
    });
    await afterwards(() => {
      voice.heard.tell({ id: 1, type: 'kept', text: '', why });
    });
    expect(screen.getByRole('status')).toHaveTextContent(why);
    expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull();
    await afterwards(() => {
      voice.heard.tell({ id: 1, type: 'kept', text: 'le ultime parole', why });
    });
    expect(screen.getByRole('status')).toHaveTextContent('le ultime parole');
    expect(screen.getByRole('button', { name: 'Copy' })).toBeVisible();
    await afterwards(() => {
      voice.heard.tell({ id: 1, type: 'end', problem: why });
    });
    await afterwards(() => {
      dictateHere();
    });
    expect(voice.api.openDictation).toHaveBeenCalledTimes(2);
  });

  test('run from a list, the command ends the dictation that is open', async () => {
    field();
    await afterwards(() => {
      dictateHere();
    });
    await afterwards(() => {
      dictateHere();
    });
    expect(voice.api.openDictation).toHaveBeenCalledOnce();
    expect(voice.api.endDictation).toHaveBeenCalledExactlyOnceWith(1);
  });

  test('a field that is gone leaves them to be copied', async () => {
    render(<DictationNotice />);
    const note = field();
    await afterwards(() => {
      dictateHere();
    });
    note.remove();
    await afterwards(() => {
      voice.heard.tell({ id: 1, type: 'text', text: 'uno' });
    });
    expect(screen.getByRole('status')).toHaveTextContent('The field is no longer there.uno');
  });

  test('without an engine it says where to get one', async () => {
    voice.api.openDictation.mockResolvedValueOnce(null);
    render(<DictationNotice />);
    field();
    await afterwards(() => {
      dictateHere();
    });
    await vi.waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Download an engine first, in Settings › Voice.');
    });
    expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull();
    expect(voice.api.downloadSpeechEngine).not.toHaveBeenCalled();
  });
});

describe('the button', () => {
  const button = () => screen.getByRole('button', { name: 'Dictate' });

  test('is there only with an engine, and opens and ends the dictation of its session', async () => {
    voice.now.hasEngine = false;
    await afterwards(() => {
      render(<DictateButton sessionId="s1" />);
    });
    expect(screen.queryByRole('button')).toBeNull();
    voice.now.hasEngine = true;
    await afterwards(() => {
      voice.listening.tell(structuredClone(voice.now));
    });
    expect(button()).toHaveAttribute('aria-pressed', 'false');
    await afterwards(() => {
      fireEvent.click(button());
    });
    expect(voice.api.openDictation).toHaveBeenCalledWith({ sessionId: 's1' });
    expect(button()).toHaveAttribute('aria-pressed', 'true');
    await afterwards(() => {
      fireEvent.click(button());
    });
    expect(voice.api.endDictation).toHaveBeenCalledWith(1);
    await afterwards(() => {
      voice.heard.tell({ id: 1, type: 'end', problem: null });
    });
    expect(button()).toHaveAttribute('aria-pressed', 'false');
  });

  test('is there for who chose no engine, says what the first click downloads, and the click downloads it', async () => {
    Object.assign(voice.now, { hasEngine: false, toDownload: { id: 'tiny', name: 'TinyASR', bytes: 39_257_754 } });
    voice.api.openDictation.mockResolvedValueOnce(null);
    await afterwards(() => {
      render(<DictateButton sessionId="s1" />);
    });
    expect(button().title).toBe('Dictate (first it downloads TinyASR, 39 MB)');
    await afterwards(() => {
      fireEvent.click(button());
    });
    await vi.waitFor(() => {
      expect(voice.api.downloadSpeechEngine).toHaveBeenCalledExactlyOnceWith('tiny');
    });
    expect(button()).toHaveAttribute('aria-pressed', 'false');
  });

  test('says the keys to hold, when the command has some', async () => {
    await afterwards(() => {
      render(<DictateButton sessionId="s1" />);
    });
    expect(button().title).toMatch(/^Dictate \(hold .+D\)$/);
    act(() => {
      shortcutChanges.set({ dictate: null });
    });
    expect(button().title).toBe('Dictate');
    act(() => {
      shortcutChanges.set({});
    });
  });

  test('of another session starts there, and the one before ends', async () => {
    await afterwards(() => {
      render(
        <>
          <DictateButton sessionId="s1" />
          <DictateButton sessionId="s2" />
        </>,
      );
    });
    const [one, two] = screen.getAllByRole('button', { name: 'Dictate' });
    await afterwards(() => {
      fireEvent.click(must(one));
    });
    await afterwards(() => {
      fireEvent.click(must(two));
    });
    expect(voice.api.endDictation).toHaveBeenCalledWith(1);
    expect(voice.api.openDictation).toHaveBeenLastCalledWith({ sessionId: 's2' });
    await afterwards(() => {
      voice.heard.tell({ id: 1, type: 'end', problem: null });
    });
    expect([one, two].map((each) => must(each).getAttribute('aria-pressed'))).toEqual(['false', 'true']);
  });

  test('a press does not take the focus from where the user writes', async () => {
    await afterwards(() => {
      render(<DictateButton sessionId="s1" />);
    });
    expect(fireEvent.mouseDown(button())).toBe(false);
  });
});

test('the header of a terminal has the button for the session in front, before the others, and the page the words that found no place', async () => {
  document.body.innerHTML = '<div id="terminal-header-controls"><span></span><button id="terminal-stop-btn"></button></div>';
  await afterwards(() => {
    installDictation();
  });
  expect(screen.queryByRole('button', { name: 'Dictate' })).toBeNull();
  await afterwards(() => {
    sessionInFront.set('s7');
  });
  const button = screen.getByRole('button', { name: 'Dictate' });
  expect(must(button.parentElement).nextElementSibling?.id).toBe('terminal-stop-btn');
  await afterwards(() => {
    fireEvent.click(button);
  });
  expect(voice.api.openDictation).toHaveBeenCalledWith({ sessionId: 's7' });
  await afterwards(() => {
    voice.heard.tell({ id: 1, type: 'kept', text: 'uno', why: 'It waits.' });
  });
  expect(screen.getByRole('status')).toHaveTextContent('It waits.uno');
});

test('a page without that header has only the words', async () => {
  await afterwards(() => {
    installDictation();
  });
  await afterwards(() => {
    dictateHere();
  });
  expect(screen.getByRole('status')).toHaveTextContent('Click where the words go first. A password field takes none.');
});
