// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert, type AlertButton } from 'react-native';

import { ConnectionError, TimeoutError, UnansweredError } from '@/remote/client';
import { doubtOf, getDraft, lineOf, moveLine, setDraftText, updateDraftAttachments, useDrafts } from '../drafts';
import { doubtHint, sendOrAsk, tellNotTyped, typeCommand, typeIn, typeLine } from '../type-in';

// A send whose answer does not come: the computer may have it, so nothing is typed twice without a question.

const mockRequest = jest.fn<(method: string, params: [string, string]) => Promise<unknown>>();
jest.mock('@/store/connection', () => ({ request: (method: string, params: [string, string]) => mockRequest(method, params) }));

const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

/** A call that gives up waiting, and the answer that may still come to it. */
function noAnswer() {
  let answer!: () => void;
  let refuse!: (why: Error) => void;
  const late = new Promise<void>((resolve, reject) => {
    answer = resolve;
    refuse = reject;
  });
  return { error: new TimeoutError('The computer took too long to answer.', late), answer, refuse };
}

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const written = () => mockRequest.mock.calls.map(([, [, data]]) => data);
const line = (id: string) => getDraft(lineOf(id)).text;
const empty = (id: string) => () => !line(id) && !getDraft(id).attachments.length;
const question = () => alert.mock.calls.at(-1)!;
const choices = () => (question()[2] as AlertButton[]).map((button) => button.text);
const choose = async (text: string) => {
  (question()[2] as AlertButton[]).find((button) => button.text === text)!.onPress!();
  await settle();
};

/** A line typed into the field and sent, with the computer silent from the write at `from` on. */
async function unanswered(id: string, text: string, from = 0) {
  const call = noAnswer();
  setDraftText(lineOf(id), text);
  for (let i = 0; i < from; i += 1) mockRequest.mockResolvedValueOnce(null);
  mockRequest.mockRejectedValueOnce(call.error);
  await typeLine(id, true);
  mockRequest.mockClear();
  return call;
}

beforeEach(() => {
  useDrafts.setState({ bySession: {} });
  alert.mockClear();
  mockRequest.mockReset().mockResolvedValue(null);
});

describe('a line whose text got no answer', () => {
  it('stays in the field, and is not called "Not sent"', async () => {
    await unanswered('a1', 'make');
    expect(question()).toEqual(['No answer', 'The computer did not answer. It may still get there, so it stays in the field.\nLook at the terminal: the next Send asks before it types.']);
    expect(line('a1')).toBe('make');
  });

  it('leaves the field when the answer comes late, and Send is then Enter alone', async () => {
    const call = await unanswered('a2', 'make');
    alert.mockClear();
    call.answer();
    await settle();
    expect(line('a2')).toBe('');
    expect(doubtHint(doubtOf('a2'))).toBe('Not run yet');
    const send = jest.fn();
    sendOrAsk('a2', empty('a2'), send);
    await settle();
    expect(written()).toEqual(['\r']);
    expect(alert).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(doubtOf('a2')).toBeUndefined();
  });

  it('is asked about by the next Send, and "Press Enter only" types nothing twice', async () => {
    await unanswered('a3', 'make');
    const send = jest.fn();
    sendOrAsk('a3', empty('a3'), send);
    expect(choices()).toEqual(['Cancel', 'Press Enter only', 'Send it again']);
    expect(written()).toEqual([]);
    await choose('Press Enter only');
    expect(written()).toEqual(['\r']);
    expect(line('a3')).toBe('');
    expect(send).not.toHaveBeenCalled();
    expect(doubtOf('a3')).toBeUndefined();
  });

  it('is typed again when the user chooses so', async () => {
    await unanswered('a4', 'make');
    sendOrAsk('a4', empty('a4'), () => void typeLine('a4', true));
    await choose('Send it again');
    // The Enter comes a moment after the text.
    await new Promise((done) => setTimeout(done, 100));
    expect(written()).toEqual(['make', '\r']);
    expect(doubtOf('a4')).toBeUndefined();
  });

  it('is still asked about when what the user chose to send again could not leave', async () => {
    await unanswered('a10', 'make');
    sendOrAsk('a10', empty('a10'), () => void typeLine('a10', true));
    mockRequest.mockRejectedValueOnce(new ConnectionError('Not connected to the computer'));
    await choose('Send it again');
    expect(question()[0]).toBe('Not sent');
    const send = jest.fn();
    sendOrAsk('a10', empty('a10'), send);
    expect(choices()).toEqual(['Cancel', 'Press Enter only', 'Send it again']);
    expect(send).not.toHaveBeenCalled();
  });

  it('is not typed again when its answer came while the question was up', async () => {
    const call = await unanswered('a5', 'make');
    const send = jest.fn();
    sendOrAsk('a5', empty('a5'), send);
    call.answer();
    await settle();
    await choose('Send it again');
    expect(send).not.toHaveBeenCalled();
    expect(written()).toEqual(['\r']);
  });

  it('is sent with no question once the computer said that it refused it', async () => {
    const call = await unanswered('a6', 'make');
    call.refuse(new Error('No such session'));
    await settle();
    const send = jest.fn();
    sendOrAsk('a6', empty('a6'), send);
    expect(send).toHaveBeenCalledTimes(1);
    expect(line('a6')).toBe('make');
  });

  it('stays in doubt when the connection is lost after all', async () => {
    const call = await unanswered('a7', 'make');
    call.refuse(new UnansweredError('The connection was lost'));
    await settle();
    expect(doubtOf('a7')).toBeDefined();
  });

  it('goes with a session that gets another id, late answer included', async () => {
    const call = await unanswered('a8', 'make');
    moveLine('a8', 'a9');
    call.answer();
    await settle();
    expect(line('a9')).toBe('');
    expect(doubtOf('a9')).toMatchObject({ arrived: true });
  });
});

describe('what else may get no answer', () => {
  it('a connection that drops on the way is in doubt too, one that was never there is not', async () => {
    setDraftText(lineOf('b1'), 'make');
    mockRequest.mockRejectedValueOnce(new UnansweredError('The connection was lost'));
    await typeLine('b1', true);
    expect(doubtOf('b1')).toBeDefined();
    setDraftText(lineOf('b2'), 'make');
    mockRequest.mockRejectedValueOnce(new ConnectionError('Not connected to the computer'));
    await typeLine('b2', true);
    expect(doubtOf('b2')).toBeUndefined();
    expect(question()[0]).toBe('Not sent');
  });

  it('the Enter: its late answer ends the doubt', async () => {
    const call = await unanswered('b3', 'make', 1);
    expect(line('b3')).toBe('');
    sendOrAsk('b3', empty('b3'), jest.fn());
    expect(choices()).toEqual(['Cancel', 'Press Enter only']);
    call.answer();
    await settle();
    expect(doubtOf('b3')).toBeUndefined();
  });

  it('the Enter: one typed at the terminal ends the doubt too, but not while the text is in the field', async () => {
    await unanswered('b4', 'make', 1);
    await typeIn('b4', 'x');
    expect(doubtOf('b4')).toBeDefined();
    await typeIn('b4', '\r');
    expect(doubtOf('b4')).toBeUndefined();
    await unanswered('b5', 'make');
    await typeIn('b5', '\r');
    expect(doubtOf('b5')).toBeDefined();
  });

  it('an attachment path: the late answer takes it from the draft', async () => {
    updateDraftAttachments('b6', () => [{ id: 'f', state: 'done', path: '/data/f.jpg', uri: 'file:///f.jpg', name: 'f.jpg' }]);
    const call = await unanswered('b6', 'look at', 1);
    expect(getDraft('b6').attachments).toHaveLength(1);
    call.answer();
    await settle();
    expect(getDraft('b6').attachments).toEqual([]);
    expect(doubtOf('b6')).toMatchObject({ arrived: true });
  });

  it('the Enter alone that the user asked for', async () => {
    await unanswered('b7', 'make');
    sendOrAsk('b7', empty('b7'), jest.fn());
    const second = noAnswer();
    mockRequest.mockRejectedValueOnce(second.error);
    await choose('Press Enter only');
    expect(question()[0]).toBe('No answer');
    expect(line('b7')).toBe('make');
    second.answer();
    await settle();
    expect(line('b7')).toBe('');
    expect(doubtOf('b7')).toBeUndefined();
  });
});

describe('a command typed with no field to hold it', () => {
  const write = (id: string) => (data: string) => mockRequest('terminal-input', [id, data]);
  const run = (id: string, text: string, done?: () => void) => typeCommand(id, text, write(id), { button: 'Run it', failed: 'Could not run it', done });
  /** The Enter comes a moment after the text. */
  const entered = () => new Promise<void>((done) => setTimeout(done, 150));

  it('goes with its Enter, and says when it got there', async () => {
    const done = jest.fn();
    run('c1', '/agents', done);
    await entered();
    expect(written()).toEqual(['/agents', '\r']);
    expect(done).toHaveBeenCalledTimes(1);
    expect(doubtOf('c1')).toBeUndefined();
    expect(alert).not.toHaveBeenCalled();
  });

  it('leaves the doubt a Send leaves when it gets no answer, and the next Send asks', async () => {
    const call = noAnswer();
    mockRequest.mockRejectedValueOnce(call.error);
    const done = jest.fn();
    run('c2', '/agents', done);
    await settle();
    expect(question()[0]).toBe('No answer');
    expect(done).not.toHaveBeenCalled();
    expect(doubtHint(doubtOf('c2'))).toBe('No answer');
    const send = jest.fn();
    setDraftText(lineOf('c2'), 'say R1');
    sendOrAsk('c2', empty('c2'), send);
    expect(choices()).toEqual(['Cancel', 'Press Enter only', 'Send the field']);
    expect(send).not.toHaveBeenCalled();
    call.answer();
    await settle();
    expect(doubtHint(doubtOf('c2'))).toBe('Not run yet');
  });

  it('is asked about itself while a write may wait at the prompt', async () => {
    await unanswered('c3', 'make');
    run('c3', '/agents');
    expect(choices()).toEqual(['Cancel', 'Press Enter only', 'Run it']);
    expect(written()).toEqual([]);
    await choose('Run it');
    await entered();
    expect(written()).toEqual(['/agents', '\r']);
    expect(doubtOf('c3')).toBeUndefined();
  });

  it('says that it did not go while an Enter alone is on its way', async () => {
    await unanswered('c5', 'make');
    mockRequest.mockImplementationOnce(() => new Promise(() => {}));
    sendOrAsk('c5', empty('c5'), jest.fn());
    await choose('Press Enter only');
    alert.mockClear();
    mockRequest.mockClear();
    run('c5', '/agents');
    await settle();
    expect(written()).toEqual([]);
    expect(question()).toEqual(['Could not run it', 'Something else is on its way to this session.']);
  });

  it('holds the next one back while it is on its way', async () => {
    mockRequest.mockImplementationOnce(() => new Promise(() => {}));
    run('c4', '/agents');
    run('c4', '/help');
    await settle();
    expect(written()).toEqual(['/agents']);
    expect(question()).toEqual(['Could not run it', 'Something else is on its way to this session.']);
    expect(getDraft('c4').sending).toBe(true);
  });
});

describe('why something did not get typed', () => {
  it('is said in plain words, with no name of a method', () => {
    tellNotTyped('Could not run it', new TimeoutError('The computer took too long to answer.'));
    expect(question()).toEqual(['No answer', 'The computer did not answer. It may still arrive at the prompt: look at the terminal before you try again.']);
    tellNotTyped('Could not run it', new ConnectionError('Not connected to the computer'));
    expect(question()).toEqual(['Could not run it', 'The computer cannot be reached.']);
    tellNotTyped('Could not run it', new Error('No such session'));
    expect(question()).toEqual(['Could not run it', 'No such session']);
  });
});
