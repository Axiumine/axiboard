// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A page of the app that dictates, for the tests: a microphone the test speaks for (voice-api.ts), the fields of the
// page, and the sessions it shows.
import { act } from '@testing-library/react';
import { vi } from 'vitest';
import { closeBar, cancelDictation } from './until-stop';
import { letGo } from './dictate';
import { dictationNews } from './dictation-news';
import { knowSessions } from './dictation-target';
import { focusedField } from './focused-field';
import { setHtml } from '../../../../testing/dom-query';
import { instance } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';
import { fakeVoiceApi } from '../../../../testing/voice-api';

/** Runs it, and waits for what follows from it: answers of the main process, one after the other. */
export const afterwards = (run: () => void) =>
  act(async () => {
    run();
    for (let turn = 0; turn < 12; turn += 1) await Promise.resolve();
  });

/** A new field at the end of the page, with the focus. */
export function field(html = '<textarea></textarea>'): HTMLElement {
  const host = document.createElement('div');
  setHtml(host, html);
  document.body.append(host);
  const made = instance(host.firstElementChild, HTMLElement);
  made.focus();
  return made;
}

export const area = (): HTMLTextAreaElement => instance(field(), HTMLTextAreaElement);

/** The focus is in no field. */
export const leave = (): void => {
  instance(document.activeElement, HTMLElement).blur();
};

export function openPage() {
  const voice = fakeVoiceApi();
  window.api = partly<typeof window.api>({ ...voice.api });
  // jsdom has none: the field is written in without it.
  Object.defineProperty(document, 'execCommand', { value: () => false, configurable: true });
  const page = {
    voice,
    /** The session in view. */
    inView: null as string | null,
    /** What the engine writes of the dictation that is open. */
    say: (text: string) =>
      afterwards(() => {
        voice.heard.tell({ id: page.last(), type: 'text', text });
      }),
    /** Its last words were written, or it was stopped by a problem. */
    end: (problem: string | null = null) =>
      afterwards(() => {
        voice.heard.tell({ id: page.last(), type: 'end', problem });
      }),
    last: () => voice.api.openDictation.mock.calls.length,
  };
  knowSessions({ ofTerminal: (element) => element.closest('[data-terminal]')?.getAttribute('data-terminal') ?? undefined, inView: () => page.inView });
  return page;
}

/** Nothing of a test is left for the next one. */
export async function closePage(page: ReturnType<typeof openPage>): Promise<void> {
  vi.useRealTimers();
  await afterwards(() => {
    cancelDictation();
    closeBar();
    letGo();
  });
  for (let id = 1; id <= page.last(); id += 1)
    act(() => {
      page.voice.heard.tell({ id, type: 'end', problem: null });
    });
  act(() => {
    dictationNews.set(null);
    focusedField.set(null);
  });
  knowSessions({ ofTerminal: () => undefined, inView: () => null });
  document.body.innerHTML = '';
}
