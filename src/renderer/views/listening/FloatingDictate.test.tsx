// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The microphone on the field the user is in, and the bar it opens: where they are, when they are not, and what they do.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { afterwards, area, closePage, field, leave, openPage } from './dictation.scenarios';
import { must } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';
import { engine, OFF } from '../../../../testing/voice-api';
import { chatFieldOf } from './dictation-target';
import { FloatingDictate } from './FloatingDictate';
import { barPlace, boxOf, buttonPlace } from './floating-place';
import { elementInFocus, focusedField, lookAtFocus, watchFocus } from './focused-field';
import { toggleDictation } from './until-stop';

let page: ReturnType<typeof openPage>;
let stopWatching = (): void => {};
/** Where every field is, and what is above its middle (null: itself). */
let box = { left: 100, top: 200, right: 500, bottom: 260 };
let above: Element | null = null;

const rect = ({ left, top, right, bottom }: typeof box) => ({ left, top, right, bottom, x: left, y: top, width: right - left, height: bottom - top, toJSON: () => null });

beforeEach(async () => {
  vi.useFakeTimers();
  page = openPage();
  box = { left: 100, top: 200, right: 500, bottom: 260 };
  above = null;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => rect(box));
  Object.defineProperty(document, 'elementFromPoint', { value: () => above ?? focusedField.get(), configurable: true });
  await afterwards(() => {
    stopWatching = watchFocus();
    render(<FloatingDictate />);
  });
});
afterEach(async () => {
  stopWatching();
  await closePage(page);
  vi.restoreAllMocks();
});

const later = (ms = 300) =>
  afterwards(() => {
    vi.advanceTimersByTime(ms);
  });
const floating = () => screen.queryByRole('button', { name: 'Dictate in this field' });
const bar = () => screen.queryByRole('group', { name: 'Dictation' });
const click = (name: string) =>
  afterwards(() => {
    fireEvent.click(screen.getByRole('button', { name }));
  });

describe('the button', () => {
  test('is on the field that has the focus, and goes with it', async () => {
    expect(floating()).toBeNull();
    area();
    await later(0);
    expect(floating()).toHaveStyle({ left: '470px', top: '188px' });
    leave();
    await later(0);
    expect(floating()).toBeNull();
  });

  test('is on no field that takes no words, nor on one that has a microphone beside it', async () => {
    for (const html of ['<input type="password">', '<input type="checkbox">', '<textarea readonly></textarea>', '<textarea disabled></textarea>', '<button></button>', '<select></select>']) {
      field(html);
      await later(0);
      expect(floating(), html).toBeNull();
    }
    chatFieldOf('s1', area());
    await later(0);
    expect(floating()).toBeNull();
    field('<input type="search">');
    await later(0);
    expect(floating()).not.toBeNull();
  });

  test('is on a terminal in a grid of sessions, and not on one whose header has a microphone', async () => {
    const header = document.createElement('span');
    header.id = 'dictate-control';
    document.body.append(header);
    const terminal = field('<div class="xterm" data-terminal="s1"><textarea></textarea></div>');
    terminal.querySelector('textarea')?.focus();
    above = terminal;
    await later(0);
    expect(floating()).not.toBeNull();
    const inSight = vi.spyOn(header, 'getClientRects').mockReturnValue(unchecked([rect(box)]));
    await later();
    expect(floating()).toBeNull();
    inSight.mockReturnValue(unchecked([]));
    terminal.querySelector('textarea')?.blur();
    terminal.querySelector('textarea')?.focus();
    await later(0);
    await click('Dictate in this field');
    await page.say('uno');
    await page.end();
    expect(page.voice.api.putDictated).toHaveBeenCalledExactlyOnceWith('s1', 'uno');
  });

  test('follows a field that moves, and hides while something covers it, or with the page that had it', async () => {
    const note = area();
    await later(0);
    box = { ...box, top: 300, bottom: 360 };
    await later();
    expect(floating()).toHaveStyle({ top: '288px' });
    box = { ...box, top: 320, bottom: 380 };
    await afterwards(() => {
      fireEvent.scroll(document.body);
    });
    expect(floating()).toHaveStyle({ top: '308px' });
    above = document.body;
    await afterwards(() => {
      fireEvent(window, new Event('resize'));
    });
    expect(floating()).toBeNull();
    above = null;
    await later();
    expect(floating()).not.toBeNull();
    note.remove();
    await later();
    expect([floating(), focusedField.get()]).toEqual([null, null]);
  });

  test('is not there when the settings hide it, nor when the user has to choose an engine', async () => {
    area();
    await later(0);
    for (const change of [{ dictation: { hasButton: false, isLive: false } }, { hasEngine: false }]) {
      await afterwards(() => {
        page.voice.listening.tell({ ...structuredClone(page.voice.now), ...change });
      });
      expect(floating()).toBeNull();
    }
    await afterwards(() => {
      page.voice.listening.tell({ ...structuredClone(page.voice.now), hasEngine: false, toDownload: { id: 'tiny', name: 'TinyASR', bytes: 39_257_754 } });
    });
    expect(must(floating()).title).toBe('Dictate (first it downloads TinyASR, 39 MB)');
  });

  test('a press on it stays its own: the focus is where it was, and a menu with the field does not close', async () => {
    const note = area();
    await later(0);
    const heard = vi.fn();
    for (const type of ['pointerdown', 'mousedown']) document.addEventListener(type, heard, true);
    fireEvent.pointerDown(must(floating()));
    expect(fireEvent.mouseDown(must(floating()))).toBe(false);
    expect(heard).not.toHaveBeenCalled();
    fireEvent.pointerDown(note);
    expect(fireEvent.mouseDown(note)).toBe(true);
    expect(heard).toHaveBeenCalledTimes(2);
    for (const type of ['pointerdown', 'mousedown']) document.removeEventListener(type, heard, true);
  });
});

describe('the bar', () => {
  test('opens where the button was, shows the words, and stays when the field is left, until it is stopped', async () => {
    const note = area();
    await later(0);
    await click('Dictate in this field');
    expect(page.voice.api.openDictation).toHaveBeenCalledExactlyOnceWith({ isUntilStop: true });
    expect(floating()).toBeNull();
    expect(must(bar()).style.getPropertyValue('--bar-left')).toBe('176px');
    expect(bar()).toHaveTextContent('Opening the microphone…');
    await afterwards(() => {
      page.voice.listening.tell({ ...structuredClone(page.voice.now), state: { ...OFF, mode: 'dictation', isHearing: true, isReady: true, isSpeaking: true } });
    });
    expect(bar()).toHaveTextContent('Listening…');
    leave();
    await page.say('uno due');
    await later();
    expect(bar()).toHaveTextContent('uno due');
    note.focus();
    await later(0);
    await click('Stop');
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    await page.end();
    expect(note.value).toBe('uno due');
    expect(bar()).toBeNull();
    expect(floating()).not.toBeNull();
  });

  test('is there with its Stop on a page that was not told of the microphone yet', async () => {
    cleanup();
    page.voice.api.getListening.mockResolvedValue(null);
    await afterwards(() => {
      render(<FloatingDictate />);
    });
    await afterwards(() => {
      toggleDictation(null, null);
    });
    expect(must(bar()).querySelector('.dictation-bar-words')).toBeEmptyDOMElement();
    expect(screen.getByRole('switch', { name: 'Write while I speak' })).not.toBeChecked();
    await click('Stop');
    expect(page.voice.api.endDictation).toHaveBeenCalledExactlyOnceWith(1);
  });

  test('while the last words are written it says so', async () => {
    area();
    await later(0);
    await click('Dictate in this field');
    await click('Stop');
    expect(bar()).toHaveTextContent('Writing…');
  });

  test('its switch is the one of the settings', async () => {
    const note = area();
    await later(0);
    await click('Dictate in this field');
    const live = screen.getByRole('switch', { name: 'Write while I speak' });
    expect(live).not.toBeChecked();
    await afterwards(() => {
      fireEvent.click(live);
    });
    expect(document.activeElement).toBe(note);
    expect(page.voice.api.patchSetting).toHaveBeenCalledExactlyOnceWith('global', { voiceWriteWhileSpeaking: true });
    await afterwards(() => {
      page.voice.listening.tell({ ...structuredClone(page.voice.now), dictation: { hasButton: true, isLive: true } });
    });
    expect(live).toBeChecked();
  });

  test('goes where it is dragged, but not by its buttons', async () => {
    area();
    await later(0);
    await click('Dictate in this field');
    const corner = () => ['--bar-left', '--bar-top'].map((name) => must(bar()).style.getPropertyValue(name));
    const before = corner();
    const drag = (what: Element) =>
      afterwards(() => {
        fireEvent.pointerDown(what, { clientX: 110, clientY: 215 });
        fireEvent.pointerMove(document.body, { clientX: 310, clientY: 515 });
        fireEvent.pointerUp(document.body);
        fireEvent.pointerMove(document.body, { clientX: 1, clientY: 1 });
      });
    await drag(screen.getByRole('button', { name: 'Stop' }));
    await drag(document.body);
    expect(corner()).toEqual(before);
    await drag(must(must(bar()).querySelector('.dictation-bar-words')));
    expect(corner()).toEqual(['300px', '500px']);
  });

  test('can throw all of it away', async () => {
    const note = area();
    await later(0);
    await click('Dictate in this field');
    await page.say('uno');
    await click('Cancel');
    await page.end();
    expect([note.value, bar()]).toEqual(['', null]);
  });

  test('says how it ended when no field was selected, until it is closed', async () => {
    await afterwards(() => {
      toggleDictation(null, null);
    });
    await page.say('uno');
    await page.end();
    expect(screen.getByRole('status')).toHaveTextContent('No field was selected. What you said is in the clipboard.');
    await click('Close');
    expect(bar()).toBeNull();
  });

  test('who is on one of its buttons is still in the field they came from', async () => {
    const note = area();
    await later(0);
    await click('Dictate in this field');
    await page.say('uno');
    screen.getByRole('button', { name: 'Stop' }).focus();
    await later(0);
    expect(elementInFocus()).toBe(note);
    await click('Stop');
    await page.end();
    expect(note.value).toBe('uno');
  });

  test('shows how far the first engine is, and a cancel takes it back', async () => {
    Object.assign(page.voice.now, { hasEngine: false, toDownload: { id: 'tiny', name: 'TinyASR', bytes: 39_000_000 } });
    page.voice.engines.engines = [engine('tiny', { state: 'downloading', bytes: 13_000_000 })];
    page.voice.api.openDictation.mockResolvedValueOnce(null);
    page.voice.api.downloadSpeechEngine.mockReturnValueOnce(new Promise(() => {}));
    let answer = (): void => {};
    page.voice.api.getListening
      .mockImplementationOnce(() => Promise.resolve(null))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answer = () => {
              resolve(structuredClone(page.voice.now));
            };
          }),
      );
    await afterwards(() => {
      toggleDictation(null, null);
    });
    expect(bar()).toHaveTextContent('Getting ready…');
    await afterwards(() => {
      answer();
    });
    await later(500);
    expect(bar()).toHaveTextContent('Downloading TinyASR, which writes what you say: 13 MB of 39 MB');
    expect(screen.getByRole('progressbar', { name: 'Download of TinyASR' })).toHaveAttribute('value', '13000000');
    await click('Cancel');
    expect(page.voice.api.cancelSpeechDownload).toHaveBeenCalledExactlyOnceWith('tiny');
    expect(bar()).toBeNull();
  });
});

test('in the sidebar with a window of its own, both are in that window, and the bar comes here when it closes', async () => {
  const frame = document.createElement('iframe');
  document.body.append(frame);
  const other = must(frame.contentWindow);
  const inside = other.document.createElement('textarea');
  other.document.body.append(inside);
  Object.defineProperty(other.document, 'elementFromPoint', { value: () => inside });
  inside.getBoundingClientRect = () => rect(box);
  // The user is in that window (views/sidebar/two-windows.ts).
  vi.stubGlobal('sidebarBridge', { window: () => other, activeWindow: () => other, subscribe: () => () => {} });
  inside.focus();
  await afterwards(lookAtFocus);
  const there = must(other.document.querySelector('.dictation-float'));
  await afterwards(() => {
    fireEvent.click(there);
  });
  expect([bar(), other.document.querySelectorAll('.dictation-bar').length]).toEqual([null, 1]);
  Object.defineProperty(other, 'closed', { value: true });
  await page.say('uno');
  expect(bar()).toHaveTextContent('uno');
  vi.unstubAllGlobals();
});

test('they keep inside their window, and the bar goes below what has no room above', () => {
  const view = window;
  const { innerWidth: width, innerHeight: height } = view;
  expect(buttonPlace({ left: -300, top: -50, right: -10, bottom: 10 }, view)).toEqual({ left: 4, top: 4 });
  expect(buttonPlace({ left: 0, top: height + 90, right: width + 90, bottom: height + 200 }, view)).toEqual({ left: width - 28, top: height - 28 });
  expect(barPlace({ left: 400, top: 300, right: 500, bottom: 320 }, view)).toEqual({ left: 176, top: 162 });
  expect(barPlace({ left: 400, top: 20, right: 500, bottom: 40 }, view)).toEqual({ left: 176, top: 46 });
  expect(barPlace(null, view)).toEqual({ left: width - 336, top: height - 138 });
});

test('a field is not seen when it is too narrow for the button, or has no height; an editor is as big as its frame', () => {
  const note = area();
  above = note;
  expect(boxOf(note)).toEqual(box);
  box = { left: 100, top: 200, right: 140, bottom: 260 };
  expect(boxOf(note)).toBeNull();
  box = { left: 100, top: 200, right: 500, bottom: 200 };
  expect(boxOf(note)).toBeNull();
  box = { left: 100, top: 200, right: 500, bottom: 260 };
  const frame = field('<div class="cm-editor"><div class="cm-content" contenteditable="true"></div><i></i></div>');
  above = must(frame.querySelector('i'));
  expect(boxOf(must(frame.querySelector('.cm-content')))).toEqual(box);
});
