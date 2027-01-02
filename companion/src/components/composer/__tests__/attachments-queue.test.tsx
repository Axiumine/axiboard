// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';
import { Alert } from 'react-native';

import { TimeoutError } from '@/remote/client';
import { getDraft, sendDraft, setDraftText } from '@/sessions/drafts';
import { TerminalComposer } from '../TerminalComposer';
import { useAttachments, type Attachments } from '../useAttachments';

type Upload = { name: string; done: (path: string) => void; fail: (error: Error) => void };

// The uploads asked for and not answered yet.
let mockUploads: Upload[] = [];
let mockCanAttach = true;
const mockStarted: string[] = [];
// What the terminal composers' Send typed, and in which session.
let mockSent: [string, string][] = [];
let mockLost = false;
// What a call fails with, once.
let mockError: Error | null = null;
// What the Commands panel was given to type with.
let mockWrite: (data: string) => unknown = () => {};

jest.mock('@/photos/editing', () => ({ canEdit: () => false, editPhotos: jest.fn() }));
jest.mock('@/sessions/attachments', () => ({
  MAX_ATTACHMENTS: 6,
  TOO_LARGE: 'The file is larger than 8 MB',
  pickAttachments: jest.fn(),
  terminalSend: (text: string, paths: string[]) => ({ writes: [[text, ...paths].join(' ')], enterAfterMs: 0 }),
  uploadHint: () => '',
  uploadAttachment: (_sessionId: string, item: { name: string }) =>
    new Promise<string>((done, fail) => {
      mockStarted.push(item.name);
      mockUploads.push({ name: item.name, done, fail });
    }),
}));
jest.mock('@/store/connection', () => ({
  useCapability: () => mockCanAttach,
  useConnection: () => 'computer',
  request: async (_method: string, typed: [string, string]) => {
    if (mockLost) throw new Error('The connection was lost');
    mockSent.push(typed);
    const error = mockError;
    mockError = null;
    if (error) throw error;
  },
}));
jest.mock('@/dictation/queries', () => ({ useDictationReady: () => false }));
jest.mock('@/shell/touch', () => ({ useTouchKeys: () => false }));
jest.mock('@/terminal/terminal-buttons.generated', () => ({ TERMINAL_BUTTONS: { fn: {} } }), { virtual: true });
jest.mock('../AttachButton', () => ({ AttachButton: () => null }));
jest.mock('../AttachmentStrip', () => ({ AttachmentStrip: () => null }));
jest.mock('../CommandsButton', () => ({
  useCommandsPanel: ({ write }: { write: (data: string) => unknown }) => {
    mockWrite = write;
    return { dock: null, button: null };
  },
}));
jest.mock('../CommandSuggestions', () => ({ CommandSuggestions: () => null }));
jest.mock('../ImproveButton', () => ({ useImproveButton: () => null }));
jest.mock('../TerminalKeys', () => ({ TerminalKeys: () => null }));
jest.mock('../ComposerField', () => {
  const { TextInput } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    ComposerField: ({ value, onChangeText, onSend, note }: { value: string; onChangeText: (t: string) => void; onSend: () => void; note?: string }) => <TextInput value={value} accessibilityHint={note} onChangeText={onChangeText} onSubmitEditing={onSend} />,
  };
});
jest.mock('../SendButton', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SendButton: ({ disabled }: { disabled: boolean }) => <View testID="send" accessibilityState={{ disabled }} /> };
});

const file = (name: string) => ({ uri: `file:///cache/${name}`, name });
let session = 0;
let id = '';
const states = () => getDraft(id).attachments.map((a) => `${a.name} ${a.state}`);
const answer = (path: string) =>
  act(async () => {
    mockUploads.shift()!.done(path);
  });
const refuse = (why: string) =>
  act(async () => {
    mockUploads.shift()!.fail(new Error(why));
  });

beforeEach(() => {
  // A session of its own: drafts and the upload queue live as long as the app.
  id = `s${++session}`;
  mockUploads = [];
  mockSent = [];
  mockLost = false;
  mockStarted.length = 0;
  mockCanAttach = true;
});

async function hook() {
  let seen: Attachments;
  const keep = (value: Attachments) => {
    seen = value;
  };
  const Probe = ({ on }: { on: (value: Attachments) => void }) => {
    on(useAttachments(id));
    return null;
  };
  const renderer = createRoot();
  await act(async () => {
    renderer.render(<Probe on={keep} />);
  });
  return () => seen;
}

describe('useAttachments', () => {
  it('uploads one file at a time, in the order they came, and takes six at most', async () => {
    const attachments = await hook();
    await act(async () => {
      attachments().addGiven(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(file));
    });
    expect(getDraft(id).attachments).toHaveLength(6);
    expect(attachments().full).toBe(true);
    expect(mockStarted).toEqual(['a']);
    await answer('/up/a');
    expect(mockStarted).toEqual(['a', 'b']);
    expect(attachments().paths).toEqual(['/up/a']);
    expect(attachments().uploading).toBe(true);
    for (const name of ['b', 'c', 'd', 'e', 'f']) await answer(`/up/${name}`);
    expect(attachments().uploading).toBe(false);
    expect(attachments().paths).toEqual(['a', 'b', 'c', 'd', 'e', 'f'].map((n) => `/up/${n}`));
  });

  it('never uploads a file removed while it waited', async () => {
    const attachments = await hook();
    await act(async () => {
      attachments().addGiven(['a', 'b', 'c'].map(file));
    });
    await act(async () => {
      attachments().remove(getDraft(id).attachments[1]!.id);
    });
    await answer('/up/a');
    await answer('/up/c');
    expect(mockStarted).toEqual(['a', 'c']);
    expect(attachments().paths).toEqual(['/up/a', '/up/c']);
  });

  it('retries a failed upload, but not one of a file that is too large', async () => {
    const attachments = await hook();
    await act(async () => {
      attachments().addGiven(['a', 'b'].map(file));
    });
    await refuse('Not connected');
    await refuse('The file is larger than 8 MB');
    expect(states()).toEqual(['a failed', 'b failed']);
    expect(attachments().failed).toBe(true);
    await act(async () => {
      for (const item of getDraft(id).attachments) attachments().retry(item.id);
    });
    expect(states()).toEqual(['a uploading', 'b failed']);
    await answer('/up/a');
    expect(mockStarted).toEqual(['a', 'b', 'a']);
    expect(states()).toEqual(['a done', 'b failed']);
  });
});

describe('Send in the terminal composer', () => {
  async function composer() {
    const attachments = await hook();
    const renderer = createRoot();
    await act(async () => {
      renderer.render(<TerminalComposer sessionId={id} send={() => {}} />);
    });
    const node = (test: (props: any) => boolean) => renderer.container.queryAll((n) => test(n.props))[0]!.props as any;
    const field = () => node((p) => typeof p.onChangeText === 'function');
    await act(async () => {
      field().onChangeText('look');
    });
    return {
      attachments,
      renderer,
      field,
      // The Enter of an earlier test may still come: only this session's.
      sent: () => mockSent.filter(([to]) => to === id).map(([, data]) => data),
      shut: () => node((p) => p.testID === 'send').accessibilityState.disabled,
      // Enter on a keyboard goes the same way as the button.
      enter: () =>
        act(async () => {
          field().onSubmitEditing();
        }),
    };
  }

  it('waits for the uploads, and for a failed one to be retried or removed', async () => {
    const { attachments, sent, shut, enter } = await composer();
    expect(shut()).toBe(false);
    await act(async () => {
      attachments().addGiven([file('a')]);
    });
    expect(shut()).toBe(true);
    await enter();
    expect(sent()).toEqual([]);
    await refuse('Not connected');
    expect(shut()).toBe(true);
    await enter();
    expect(sent()).toEqual([]);
    await act(async () => {
      attachments().retry(getDraft(id).attachments[0]!.id);
    });
    await answer('/up/a');
    expect(shut()).toBe(false);
    await enter();
    expect(sent()[0]).toBe('look /up/a');
    expect(getDraft(id).attachments).toEqual([]);
  });

  it('is shut while a message of the chat is on its way, which has the same attachments', async () => {
    const { shut, enter, sent } = await composer();
    expect(shut()).toBe(false);
    setDraftText(id, 'hello');
    await act(async () => void sendDraft(id, () => new Promise(() => {})));
    expect(shut()).toBe(true);
    await enter();
    expect(sent()).toEqual([]);
  });

  it('presses Enter alone, once the computer says late that it has the text', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    let answer!: () => void;
    const late = new Promise<void>((resolve) => {
      answer = resolve;
    });
    mockError = new TimeoutError('The computer took too long to answer.', late);
    const { field, sent, shut, enter } = await composer();
    await enter();
    expect(field().value).toBe('look');
    await act(async () => answer());
    expect(field().value).toBe('');
    expect(field().accessibilityHint).toBe('Not run yet');
    expect(shut()).toBe(false);
    await enter();
    expect(sent()).toEqual(['look', '\r']);
    expect(shut()).toBe(true);
    alert.mockRestore();
  });

  it('keeps what was not sent, says so, and shows it again after the composer left the page', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockLost = true;
    const first = await composer();
    await first.enter();
    expect(alert).toHaveBeenCalledTimes(1);
    expect(first.field().value).toBe('look');
    await act(async () => first.renderer.unmount());
    const renderer = createRoot();
    await act(async () => {
      renderer.render(<TerminalComposer sessionId={id} send={() => {}} />);
    });
    expect(renderer.container.queryAll((n) => typeof n.props.onChangeText === 'function')[0]!.props.value).toBe('look');
    alert.mockRestore();
  });

  it('lets a command of the Commands panel know that it did not get there', async () => {
    await composer();
    mockLost = true;
    await expect(mockWrite('/help')).rejects.toThrow('The connection was lost');
  });

  it('is not held by what a computer too old for files does not show', async () => {
    mockCanAttach = false;
    const { attachments, sent, shut, enter } = await composer();
    await act(async () => {
      attachments().addGiven([file('a')]);
    });
    expect(shut()).toBe(false);
    await enter();
    expect(sent()[0]).toBe('look');
    await answer('/up/a');
  });
});
