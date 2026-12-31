// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The microphone of a session's Chat and terminal: when it is there, what it says, and what a click does.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { afterwards, closePage, openPage } from './dictation.scenarios';
import { must } from '../../../../testing/must';
import { shortcutChanges } from '../../app/shortcuts/bindings';
import { sessionInFront } from '../../state/claude-accounts';
import { DictateButton } from './DictateButton';
import { holdToDictate } from './dictate';
import { installDictation } from './install';

vi.mock('../../app/nav/current-place', () => ({ currentPlace: () => null }));

let page: ReturnType<typeof openPage>;
beforeEach(() => {
  page = openPage();
});
afterEach(async () => {
  await closePage(page);
  act(() => {
    sessionInFront.set(null);
  });
});

const button = () => screen.getByRole('button', { name: 'Dictate' });
const show = (...sessions: string[]) =>
  afterwards(() => {
    render(sessions.map((sessionId) => <DictateButton key={sessionId} sessionId={sessionId} />));
  });
const click = (what: Element) =>
  afterwards(() => {
    fireEvent.click(what);
  });
const tell = () =>
  afterwards(() => {
    page.voice.listening.tell(structuredClone(page.voice.now));
  });

test('is there only with an engine, unless Settings › Voice hides it', async () => {
  page.voice.now.hasEngine = false;
  await show('s1');
  expect(screen.queryByRole('button')).toBeNull();
  page.voice.now.hasEngine = true;
  await tell();
  expect(button()).toHaveAttribute('aria-pressed', 'false');
  page.voice.now.dictation.hasButton = false;
  await tell();
  expect(screen.queryByRole('button')).toBeNull();
});

test('a click opens a dictation, with its bar, and another ends it: the words go in the session', async () => {
  page.inView = 's1';
  await show('s1');
  await click(button());
  expect(page.voice.api.openDictation).toHaveBeenCalledExactlyOnceWith({ isUntilStop: true });
  expect([button().getAttribute('aria-pressed'), button().title]).toEqual(['true', 'Stop dictating']);
  await page.say('uno');
  await click(button());
  expect(page.voice.api.endDictation).toHaveBeenCalledExactlyOnceWith(1);
  await page.end();
  expect(page.voice.api.putDictated).toHaveBeenCalledExactlyOnceWith('s1', 'uno');
  expect(button()).toHaveAttribute('aria-pressed', 'false');
});

test('a dictation is open for all of them, and the one that ends it gets the words', async () => {
  page.inView = 's2';
  await show('s1', 's2');
  const [one, two] = screen.getAllByRole('button', { name: 'Dictate' }).map((each) => must(each));
  await click(must(one));
  expect([one, two].map((each) => must(each).getAttribute('aria-pressed'))).toEqual(['true', 'true']);
  await page.say('uno');
  await click(must(two));
  await page.end();
  expect(page.voice.api.putDictated).toHaveBeenCalledExactlyOnceWith('s2', 'uno');
});

test('with the keys held it is only the one of the session they write in', async () => {
  page.inView = 's1';
  await show('s1', 's2');
  await afterwards(() => {
    holdToDictate(new KeyboardEvent('keydown', { code: 'KeyD', key: 'd' }));
  });
  expect(screen.getAllByRole('button', { name: 'Dictate' }).map((each) => each.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
});

test('is there for who chose no engine, and says what the first click downloads', async () => {
  Object.assign(page.voice.now, { hasEngine: false, toDownload: { id: 'tiny', name: 'TinyASR', bytes: 39_257_754 } });
  await show('s1');
  expect(button().title).toBe('Dictate (first it downloads TinyASR, 39 MB)');
});

test('says the keys to hold, when the command has some', async () => {
  await show('s1');
  expect(button().title).toMatch(/^Dictate \(or hold .+D\)$/);
  act(() => {
    shortcutChanges.set({ dictate: null });
  });
  expect(button().title).toBe('Dictate');
  act(() => {
    shortcutChanges.set({});
  });
});

test('a press does not take the focus from where the user writes', async () => {
  await show('s1');
  expect(fireEvent.mouseDown(button())).toBe(false);
});

test('the header of a terminal has it for the session in front, before the others', async () => {
  document.body.innerHTML = '<div id="terminal-header-controls"><span></span><button id="terminal-stop-btn"></button></div>';
  await afterwards(installDictation);
  expect(screen.queryByRole('button', { name: 'Dictate' })).toBeNull();
  await afterwards(() => {
    sessionInFront.set('s7');
  });
  expect(must(button().parentElement).nextElementSibling?.id).toBe('terminal-stop-btn');
  await click(button());
  expect(page.voice.api.openDictation).toHaveBeenCalledOnce();
  expect(screen.getByRole('group', { name: 'Dictation' })).toBeInTheDocument();
});

test('a page without that header has the rest: the words that found no place', async () => {
  await afterwards(installDictation);
  await afterwards(() => {
    holdToDictate(new KeyboardEvent('keydown', { code: 'KeyD', key: 'd' }));
  });
  expect(screen.getByRole('status')).toHaveTextContent('Click where the words go first. A password field takes none.');
});
