// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Dictation with the keys held: where the words go, what ends it, and the words that found no place. The command, run from a list.
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { afterwards, area, closePage, field, openPage } from './dictation.scenarios';
import { must } from '../../../../testing/must';
import { DictationNotice } from './DictationNotice';
import { dictateHere, holding, holdToDictate } from './dictate';
import { dictation, toggleDictation } from './until-stop';

let page: ReturnType<typeof openPage>;
beforeEach(() => {
  page = openPage();
});
afterEach(() => closePage(page));

const press = (init: KeyboardEventInit = {}) =>
  afterwards(() => {
    holdToDictate(new KeyboardEvent('keydown', { code: 'KeyD', key: 'd', metaKey: true, shiftKey: true, ...init }));
  });
const release = (code: string, key: string) =>
  afterwards(() => {
    fireEvent.keyUp(document, { code, key });
  });
const kept = (text: string, why: string) =>
  afterwards(() => {
    page.voice.heard.tell({ id: page.last(), type: 'kept', text, why });
  });

describe('the keys that are held', () => {
  test('it listens while they are down, writes in the field, and ends as they are let go', async () => {
    const note = area();
    await press();
    expect(page.voice.api.openDictation).toHaveBeenCalledWith({});
    expect(holding.get()).toEqual({ field: note });
    await page.say('Axiboard, ferma tutto');
    expect(note.value).toBe('Axiboard, ferma tutto');
    await release('KeyX', 'x');
    expect(page.voice.api.endDictation).not.toHaveBeenCalled();
    await release('KeyD', 'd');
    expect(page.voice.api.endDictation).toHaveBeenCalledExactlyOnceWith(1);
    await release('KeyD', 'd');
    expect(page.voice.api.endDictation).toHaveBeenCalledOnce();
    await page.end();
    expect(holding.get()).toBeNull();
    expect(dictation.get()).toBeNull();
  });

  test('a modifier that is let go ends it too: with Cmd held the Mac never says that the letter was', async () => {
    area();
    await press();
    await release('MetaLeft', 'Meta');
    expect(page.voice.api.endDictation).toHaveBeenCalledWith(1);
  });

  test('so does leaving the window', async () => {
    area();
    await press();
    await afterwards(() => {
      fireEvent.blur(window);
    });
    expect(page.voice.api.endDictation).toHaveBeenCalledWith(1);
  });

  test('and leaving the detached sidebar, when they were pressed in it', async () => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const sidebar = must(frame.contentWindow);
    page.inView = 's1';
    const event = new KeyboardEvent('keydown', { code: 'KeyD', key: 'd' });
    Object.defineProperty(event, 'view', { value: sidebar });
    await afterwards(() => {
      holdToDictate(event);
    });
    await afterwards(() => {
      fireEvent.blur(window);
    });
    expect(page.voice.api.endDictation).not.toHaveBeenCalled();
    await afterwards(() => {
      sidebar.dispatchEvent(new Event('blur'));
    });
    expect(page.voice.api.endDictation).toHaveBeenCalledExactlyOnceWith(1);
  });

  test('pressed again before the last words came, the end of the one before is not the end of this one', async () => {
    area();
    await press();
    await release('KeyD', 'd');
    await press();
    await afterwards(() => {
      page.voice.heard.tell({ id: 1, type: 'end', problem: null });
    });
    expect(holding.get()).not.toBeNull();
    await page.end();
    expect(holding.get()).toBeNull();
  });

  test('they end a dictation that a button opened, and open none', async () => {
    area();
    await afterwards(() => {
      toggleDictation(null, null);
    });
    await press();
    expect(page.voice.api.openDictation).toHaveBeenCalledOnce();
    expect(page.voice.api.endDictation).toHaveBeenCalledExactlyOnceWith(1);
  });

  test('with nowhere to write it does not listen, and says so', async () => {
    render(<DictationNotice />);
    field('<input type="password">');
    await press();
    expect(page.voice.api.openDictation).not.toHaveBeenCalled();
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
    page.inView = 's1';
    await press();
    expect(page.voice.api.openDictation).toHaveBeenCalledWith({ sessionId: 's1' });
    await kept('uno', 'The session waits for your answer.');
    await kept('due', 'The session waits for your answer.');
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
    area();
    const why = 'The screen was locked, and the dictation ended.';
    await press();
    await kept('', why);
    expect(screen.getByRole('status')).toHaveTextContent(why);
    expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull();
    await kept('le ultime parole', why);
    expect(screen.getByRole('status')).toHaveTextContent('le ultime parole');
    expect(screen.getByRole('button', { name: 'Copy' })).toBeVisible();
  });

  test('a field that is gone leaves them to be copied', async () => {
    render(<DictationNotice />);
    const note = area();
    await press();
    note.remove();
    await page.say('uno');
    expect(screen.getByRole('status')).toHaveTextContent('The field is no longer there.uno');
  });

  test('without an engine it says where to get one', async () => {
    page.voice.api.openDictation.mockResolvedValueOnce(null);
    render(<DictationNotice />);
    area();
    await press();
    expect(screen.getByRole('status')).toHaveTextContent('Download an engine first, in Settings › Voice.');
    expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull();
    expect(page.voice.api.downloadSpeechEngine).not.toHaveBeenCalled();
    expect(holding.get()).toBeNull();
  });
});

describe('the command, run from a list', () => {
  test('opens a dictation that goes on until it is run again', async () => {
    page.inView = 's1';
    await afterwards(dictateHere);
    expect(page.voice.api.openDictation).toHaveBeenCalledExactlyOnceWith({ isUntilStop: true });
    await page.say('uno');
    await afterwards(dictateHere);
    expect(page.voice.api.endDictation).toHaveBeenCalledExactlyOnceWith(1);
    await page.end();
    expect(page.voice.api.putDictated).toHaveBeenCalledExactlyOnceWith('s1', 'uno');
  });

  test('ends the one whose keys are held', async () => {
    area();
    await press();
    await afterwards(dictateHere);
    expect(page.voice.api.openDictation).toHaveBeenCalledOnce();
    expect(page.voice.api.endDictation).toHaveBeenCalledExactlyOnceWith(1);
  });
});
