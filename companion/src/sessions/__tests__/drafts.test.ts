// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it } from '@jest/globals';

import { clearDraft, getDraft, idNow, lineOf, moveLine, sendDraft, sendLine, setDraftText, updateDraftAttachments, useDrafts, type AttachmentItem } from '../drafts';

const photo = (id: string, state: AttachmentItem['state'], path?: string): AttachmentItem => ({ id, state, path, uri: `file:///cache/${id}.jpg`, name: `${id}.jpg`, mimeType: 'image/jpeg' });

/** A terminal that records what is written, and a pause that does not wait. */
function fakeTerminal() {
  const writes: string[] = [];
  const pauses: number[] = [];
  return {
    writes,
    pauses,
    write: async (data: string) => {
      writes.push(data);
    },
    wait: async (ms: number) => {
      pauses.push(ms);
    },
  };
}

beforeEach(() => useDrafts.setState({ bySession: {} }));

describe('drafts', () => {
  it('keeps the text and attachments of each session apart', () => {
    setDraftText('s1', 'Look at the header');
    setDraftText('s2', 'Run the tests');
    updateDraftAttachments('s1', (items) => [...items, photo('a1', 'done', '/data/attachments/s1/a1.jpg')]);
    expect(getDraft('s1')).toMatchObject({ text: 'Look at the header', attachments: [{ id: 'a1' }] });
    expect(getDraft('s2')).toEqual({ text: 'Run the tests', attachments: [] });
    expect(getDraft('s3')).toEqual({ text: '', attachments: [] });
    clearDraft('s1');
    expect(getDraft('s1')).toEqual({ text: '', attachments: [] });
    expect(getDraft('s2').text).toBe('Run the tests');
  });

  it('sends the text, then the paths as a paste, then Enter, and is empty afterwards', async () => {
    setDraftText('s1', 'What is wrong here?');
    updateDraftAttachments('s1', () => [photo('a1', 'done', '/data/attachments/s1/a1.jpg')]);
    setDraftText('s2', 'untouched');
    const terminal = fakeTerminal();
    await expect(sendDraft('s1', terminal.write, { wait: terminal.wait })).resolves.toBe(true);
    expect(terminal.writes).toEqual(['What is wrong here? ', '\x1b[200~/data/attachments/s1/a1.jpg\x1b[201~', '\r']);
    expect(terminal.pauses).toEqual([300]);
    expect(getDraft('s1')).toEqual({ text: '', attachments: [] });
    expect(getDraft('s2').text).toBe('untouched');
  });

  it('sends nothing while an attachment uploads or failed, or when there is nothing to send', async () => {
    const terminal = fakeTerminal();
    expect(await sendDraft('s1', terminal.write, { wait: terminal.wait })).toBe(false);
    setDraftText('s1', '   ');
    expect(await sendDraft('s1', terminal.write, { wait: terminal.wait })).toBe(false);
    setDraftText('s1', 'with a photo');
    updateDraftAttachments('s1', () => [photo('a1', 'uploading')]);
    expect(await sendDraft('s1', terminal.write, { wait: terminal.wait })).toBe(false);
    updateDraftAttachments('s1', () => [photo('a1', 'failed')]);
    expect(await sendDraft('s1', terminal.write, { wait: terminal.wait })).toBe(false);
    expect(terminal.writes).toEqual([]);
    expect(getDraft('s1').text).toBe('with a photo');
  });

  it('keeps the draft when the computer cannot be reached', async () => {
    setDraftText('s1', 'hello');
    const failing = async () => {
      throw new Error('Not connected');
    };
    await expect(sendDraft('s1', failing, { wait: async () => {} })).rejects.toThrow('Not connected');
    expect(getDraft('s1').text).toBe('hello');
  });

  it('keeps what was typed or attached while the message went out', async () => {
    setDraftText('s1', 'first');
    const terminal = fakeTerminal();
    const write = async (data: string) => {
      await terminal.write(data);
      if (data === 'first') {
        setDraftText('s1', 'second');
        updateDraftAttachments('s1', (items) => [...items, photo('a2', 'uploading')]);
      }
    };
    await sendDraft('s1', write, { wait: terminal.wait });
    expect(getDraft('s1')).toMatchObject({ text: 'second', attachments: [{ id: 'a2' }] });
  });

  it('leaves attachments alone when the computer takes none', async () => {
    setDraftText('s1', 'just text');
    updateDraftAttachments('s1', () => [photo('a1', 'failed')]);
    const terminal = fakeTerminal();
    expect(await sendDraft('s1', terminal.write, { attach: false, wait: terminal.wait })).toBe(true);
    expect(terminal.writes).toEqual(['just text', '\r']);
    expect(getDraft('s1')).toMatchObject({ text: '', attachments: [{ id: 'a1' }] });
  });
});

/** A terminal that stops answering at one write, counted from 0. */
function lostAt(count: number, terminal = fakeTerminal()) {
  return async (data: string) => {
    if (terminal.writes.length === count) throw new Error('The connection was lost');
    await terminal.write(data);
  };
}

describe('the line of a terminal', () => {
  const line = () => getDraft(lineOf('s1'));
  const type = (text: string) => setDraftText(lineOf('s1'), text);
  const wait = async () => {};

  beforeEach(() => updateDraftAttachments('s1', () => [photo('a1', 'done', '/data/a1.jpg')]));

  it('sends the text, the paths, then Enter, apart from the chat draft', async () => {
    setDraftText('s1', 'for the chat');
    type('ls');
    const terminal = fakeTerminal();
    expect(await sendLine('s1', terminal.write, { wait: terminal.wait })).toBeNull();
    expect(terminal.writes).toEqual(['ls ', '\x1b[200~/data/a1.jpg\x1b[201~', '\r']);
    expect(terminal.pauses).toEqual([300]);
    expect(line()).toEqual({ text: '', attachments: [], sending: false });
    expect(getDraft('s1')).toEqual({ text: 'for the chat', attachments: [] });
  });

  it('keeps everything when nothing got to the computer', async () => {
    type('rm build');
    expect(await sendLine('s1', lostAt(0), { wait })).toMatchObject({ at: 'all' });
    expect(line()).toMatchObject({ text: 'rm build', sending: false });
    expect(getDraft('s1').attachments).toHaveLength(1);
  });

  it('keeps only what did not get there when some of it did', async () => {
    type('look at');
    expect(await sendLine('s1', lostAt(1), { wait })).toMatchObject({ at: 'part' });
    expect(line().text).toBe('');
    expect(getDraft('s1').attachments).toHaveLength(1);
  });

  it('says so when Enter alone did not get there, and types nothing twice', async () => {
    type('make');
    expect(await sendLine('s1', lostAt(2), { wait })).toMatchObject({ at: 'enter' });
    expect(line().text).toBe('');
    expect(getDraft('s1').attachments).toEqual([]);
  });

  it('keeps what was typed while the answer was awaited, and sends one line at a time', async () => {
    type('ls');
    const terminal = fakeTerminal();
    const write = async (data: string) => {
      await terminal.write(data);
      if (terminal.writes.length !== 1) return;
      type('lspwd');
      expect(await sendLine('s1', terminal.write, { wait })).toBeNull();
    };
    await sendLine('s1', write, { attach: false, wait });
    expect(terminal.writes).toEqual(['ls', '\r']);
    expect(line().text).toBe('pwd');
    expect(getDraft('s1').attachments).toHaveLength(1);
  });

  it('keeps whole a line changed while the answer was awaited', async () => {
    type('ls');
    const write = async (data: string) => {
      if (data === 'ls') type('cat x');
    };
    await sendLine('s1', write, { attach: false, wait });
    expect(line().text).toBe('cat x');
  });

  it('goes with a session that gets another id', () => {
    type('half a command');
    moveLine('s1', 's9');
    moveLine('s1', 's9');
    expect(line().text).toBe('');
    expect(getDraft(lineOf('s9')).text).toBe('half a command');
  });

  it('goes on to the new id with what was still to be sent', () => {
    expect(idNow('s20')).toBe('s20');
    moveLine('s20', 's21');
    moveLine('s21', 's22');
    expect([idNow('s20'), idNow('s21'), idNow('s22')]).toEqual(['s22', 's22', 's22']);
    // Back to an id it had: it is the one it has now.
    moveLine('s22', 's20');
    expect([idNow('s20'), idNow('s21'), idNow('s22')]).toEqual(['s20', 's20', 's20']);
  });
});
