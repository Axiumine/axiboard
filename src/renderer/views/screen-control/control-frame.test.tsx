// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The frame that says what Axiboard does with the mouse and the keyboard, and its buttons.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import type { ControlAsk, ControlNow, ControlQuestion } from '../../../common/ipc/screen-control-api';
import { partly } from '../../../../testing/stand-in';
import { ControlFrame, saysOf, timeOf } from './ControlFrame';
import { installControlFrame } from './island';

const NOW: ControlNow = { app: 'Numbers', place: 2, text: 'Write the total', doing: 'looking', why: null, act: null, asks: null, leftMs: 754_200, sent: null };
type Listener = (now: ControlNow | null) => void;

const nobody: Listener = () => {};
const api = { first: vi.fn<() => Promise<ControlNow | null>>(), ask: vi.fn<(what: ControlAsk) => Promise<void>>(() => Promise.resolve()), tell: nobody };

beforeEach(() => {
  api.first.mockReset().mockResolvedValue(null);
  api.ask.mockClear();
  window.api = partly<typeof window.api>({
    getScreenControl: api.first,
    askScreenControl: api.ask,
    onScreenControlChanged: (listener: Listener) => {
      api.tell = listener;
      return () => {};
    },
  });
});

const afterwards = (run: () => void) =>
  act(async () => {
    run();
    await Promise.resolve();
  });
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });

test('it says the app, the step, what it does and the time that is left', async () => {
  api.first.mockResolvedValue(NOW);
  await afterwards(() => {
    render(<ControlFrame />);
  });
  expect(screen.getByText('Axiboard is using Numbers')).toBeTruthy();
  expect(screen.getByText('Step 2: Write the total')).toBeTruthy();
  expect(screen.getByText('12:35 left')).toBeTruthy();
  expect(screen.getByRole('status').textContent).toBe('Looking at the window…');
  expect(document.querySelector('.screen-control-sent')).toBeNull();
  await afterwards(() => {
    api.tell({ ...NOW, doing: 'acting', act: { name: 'click', target: 'Save' }, sent: { to: 'Claude Code', pictures: 3 } });
  });
  expect(screen.getByRole('status').textContent).toBe('Clicking what looks like “Save”…');
  expect(screen.getByText('3 pictures of the window went to Claude Code.')).toBeTruthy();
  await afterwards(() => {
    api.tell({ ...NOW, leftMs: null, sent: { to: 'Claude Code', pictures: 1 } });
  });
  expect(screen.getByText('1 picture of the window went to Claude Code.')).toBeTruthy();
  expect(document.querySelector('.screen-control-time')).toBeNull();
  await afterwards(() => {
    api.tell({ ...NOW, sent: { to: 'Claude Code', pictures: 0 } });
  });
  expect(document.querySelector('.screen-control-sent')).toBeNull();
  await afterwards(() => {
    api.tell(null);
  });
  expect(document.querySelector('.screen-control')).toBeNull();
});

test('each thing it can be at has its words, and a pause says why', () => {
  const words = (more: Partial<ControlNow>) => saysOf({ ...NOW, ...more });
  expect([words({ doing: 'asking' }), words({ doing: 'thinking' }), words({ doing: 'waiting' })]).toEqual(['Answer the question in Axiboard.', 'Deciding what to do next…', 'Waiting for you to let go of the mouse and the keyboard…']);
  expect([words({ doing: 'acting' }), words({ doing: 'acting', act: { name: 'type', target: 'the cell B2' } })]).toEqual(['', 'Typing in what looks like “the cell B2”…']);
  expect(words({ doing: 'paused' })).toBe('Paused. Click Resume to go on.');
  expect([words({ doing: 'paused', why: 'user' }), words({ doing: 'paused', why: 'caps' })]).toEqual(['Paused: the mouse or the keyboard was touched. Click Resume to go on.', 'Paused: Caps Lock is on. Turn it off, then click Resume.']);
  expect(words({ doing: 'paused', why: 'composing' })).toBe('Paused: the keyboard is set to write a language such as Chinese or Japanese. Switch to a plain keyboard, then click Resume.');
  expect([timeOf(900_000), timeOf(59_001), timeOf(1000), timeOf(0)]).toEqual(['15:00', '1:00', '0:01', '0:00']);
});

test('the three buttons keep their places, so that reaching for Pause never lands on Resume', async () => {
  api.first.mockResolvedValue(NOW);
  await afterwards(() => {
    render(<ControlFrame />);
  });
  const names = () => screen.getAllByRole('button').map(({ textContent }) => textContent);
  expect(names()).toEqual(['Pause', 'Resume', 'Stop']);
  expect([button('Pause').disabled, button('Resume').disabled]).toEqual([false, true]);
  fireEvent.click(button('Pause'));
  fireEvent.click(button('Resume'));
  await afterwards(() => {
    api.tell({ ...NOW, doing: 'paused', why: 'user' });
  });
  expect(screen.getByText('Axiboard has paused in Numbers')).toBeTruthy();
  expect(names()).toEqual(['Pause', 'Resume', 'Stop']);
  expect([button('Pause').disabled, button('Resume').disabled]).toEqual([true, false]);
  fireEvent.click(button('Resume'));
  fireEvent.click(button('Stop'));
  expect(api.ask.mock.calls).toEqual([['pause'], ['resume'], ['stop']]);
});

const ASKS: ControlQuestion = { name: 'click', target: 'Invia', isCalled: 'Invia', keys: '', text: '', may: ['publishes'], warns: [], seen: [{ image: 'data:image/png;base64,AAAA', width: 320, at: { x: 0.5, y: 0.25 } }], where: { app: 'Mail', title: '', whole: null } };

test('it asks about what may not come back, by the name the system gives it, or says that it only reads one', async () => {
  api.first.mockResolvedValue({ ...NOW, doing: 'paused', why: 'sure', asks: ASKS });
  await afterwards(() => {
    render(<ControlFrame />);
  });
  const asked = () => screen.getByRole('alert').textContent;
  const asks = (more: Partial<ControlQuestion>) =>
    afterwards(() => {
      api.tell({ ...NOW, doing: 'paused', why: 'sure', asks: { ...ASKS, ...more } });
    });
  expect(asked()).toBe('Axiboard wants to click “Invia”.This may send something.App: “Mail”.Do it');
  expect(screen.queryByRole('status')).toBeNull();
  fireEvent.click(button('Do it'));
  // Going on is a no to it, and the button says so.
  fireEvent.click(button('Skip it'));
  expect(api.ask.mock.calls).toEqual([['do-it'], ['resume']]);
  await asks({ target: 'OK', isCalled: 'Elimina tutto', may: ['deletes', 'moves', 'publishes'] });
  expect(asked()).toBe('Axiboard wants to click “Elimina tutto”, which it took for “OK”. Check the picture.This may delete, move, or send something.App: “Mail”.Do it');
  await asks({ name: 'keys', target: 'the field', isCalled: '', keys: 'enter', may: [] });
  expect(asked()).toBe('Axiboard wants to press enter in what looks like “the field”. Check the picture: is it the right place?App: “Mail”.Do it');
  // Whatever direction a name is written in, the words around it stay in their places.
  expect(document.querySelector('.screen-control-asks bdi')?.textContent).toBe('the field');
  await asks({ target: 'Export', isCalled: 'Esporta…', may: [], warns: ['again'] });
  expect(asked()).toContain('Axiboard already pressed “Esporta…” in this step. Press it again?');
  await asks({ name: 'keys', target: 'the message', isCalled: '', keys: 'enter', may: [], warns: ['again'] });
  expect(asked()).toContain('Axiboard already pressed enter in “the message” in this step. Press it again?');
  await asks({ name: 'type', target: 'the message', text: 'Dear all', may: [], warns: ['no-field', 'again'] });
  expect(asked()).toContain('This does not look like a place to write in. Typing here may do something else, such as press a button.Axiboard already typed this text there in this step. Type it again?');
  for (const [warning, says] of [
    ['twice', 'One click is enough here: a double-click may do it twice.'],
    ['still', 'Axiboard scrolled three times and nothing moved. Scroll again?'],
    ['same', 'Axiboard did this three times in a row and nothing else in the window changed. Do it again?'],
    ['unnamed', '“Do it” lets Axiboard type in the fields without a name of this window, until this step ends or you pause it.'],
  ] as const) {
    await asks({ may: [], warns: [warning] });
    expect(asked()).toContain(says);
  }
  await asks({ name: 'double-click', target: 'the file', isCalled: '', may: [], warns: ['opens'] });
  expect(asked()).toBe('Axiboard wants to double-click what looks like “the file”. Check the picture: is it the right place?This may open a file, and a file can start a program.App: “Mail”.Do it');
});

test('the user sees the picture itself, with the place in it, and all of the text it would type', async () => {
  api.first.mockResolvedValue({ ...NOW, doing: 'paused', why: 'sure', asks: ASKS });
  await afterwards(() => {
    render(<ControlFrame />);
  });
  expect(screen.getByRole<HTMLImageElement>('img', { name: 'The window, where it goes' }).src).toBe('data:image/png;base64,AAAA');
  const place = document.querySelector<HTMLElement>('.screen-control-place');
  expect([place?.style.left, place?.style.top, place?.parentElement?.style.width]).toEqual(['50%', '25%', '320px']);
  await afterwards(() => {
    api.tell({ ...NOW, doing: 'paused', why: 'sure', asks: { ...ASKS, name: 'type', text: 'Dear all, 42', seen: [{ image: 'data:image/png;base64,BBBB', width: 160, at: null }] } });
  });
  expect(screen.getByLabelText('The text').textContent).toBe('Dear all, 42');
  expect(screen.getByRole('img', { name: 'The window it goes to' })).toBeTruthy();
  expect(document.querySelector('.screen-control-place')).toBeNull();
});

test('beside it is all of the window, with the same places, and its names', async () => {
  const whole = {
    image: 'data:image/png;base64,CCCC',
    width: 146,
    places: [
      { x: 0.1, y: 0.2 },
      { x: 0.3, y: 0.4 },
    ],
  };
  api.first.mockResolvedValue({ ...NOW, doing: 'paused', why: 'sure', asks: { ...ASKS, where: { app: 'Mail', title: 'Drafts (3)', whole } } });
  await afterwards(() => {
    render(<ControlFrame />);
  });
  const image = screen.getByRole<HTMLImageElement>('img', { name: 'All of the window' });
  expect([image.src, image.parentElement?.style.width]).toEqual(['data:image/png;base64,CCCC', '146px']);
  const places = [...document.querySelectorAll<HTMLElement>('.screen-control-where .screen-control-place')];
  expect(places.map(({ style }) => [style.left, style.top])).toEqual([
    ['10%', '20%'],
    ['30%', '40%'],
  ]);
  expect(document.querySelector('.screen-control-where p')?.textContent).toBe('App: “Mail”. Window: “Drafts (3)”.');
  expect([...document.querySelectorAll('.screen-control-where bdi')].map(({ textContent }) => textContent)).toEqual(['Mail', 'Drafts (3)']);
});

test("before the user's yes it does not say that it is using anything", async () => {
  api.first.mockResolvedValue({ ...NOW, doing: 'asking', act: null, leftMs: null });
  await afterwards(() => {
    render(<ControlFrame />);
  });
  expect(screen.getByText('Axiboard asks to use Numbers')).toBeTruthy();
});

test('what it was told while it asked is newer than the answer', async () => {
  let answer: Listener = nobody;
  api.first.mockImplementation(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  render(<ControlFrame />);
  await afterwards(() => {
    api.tell({ ...NOW, app: 'Notes' });
  });
  await afterwards(() => {
    answer(NOW);
  });
  expect(screen.getByText('Axiboard is using Notes')).toBeTruthy();
});

test('its page draws it where it has a place for it', async () => {
  api.first.mockResolvedValue(NOW);
  cleanup();
  installControlFrame();
  expect(api.first).not.toHaveBeenCalled();
  document.body.innerHTML = '<div id="screen-control"></div>';
  await act(async () => {
    installControlFrame();
    await new Promise((go) => {
      setTimeout(go, 0);
    });
  });
  expect(document.querySelector('.screen-control')).not.toBeNull();
});
