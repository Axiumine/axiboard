// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Attachments in the Chat's composer: chosen, pasted and dropped, kept with the session's draft, sent as paths
// after the text, and gone with the Attachments switch off.
// Run: npx vitest run src/renderer/views/chat/ChatComposer.attachments.test.tsx
import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ChatComposer } from './ChatComposer';
import { dropChatDraft, getChatFiles, rekeyChatDraft, settleChatAttachment } from './chat-drafts';

type Saved = { ok: true; path: string } | { ok: false; error: string };
type SettingsChange = { settings: Record<string, unknown> | null; changed: string[] };

let paths: Map<File, string>;
let settingsChanged: (change: SettingsChange) => void;
const api = {
  sendInput: vi.fn<(sessionId: string, data: string) => void>(),
  claimPrompt: vi.fn(() => Promise.resolve({ waiting: null })),
  getSetting: vi.fn<() => Promise<unknown>>(),
  onGlobalSettingsChanged: vi.fn((callback: (change: SettingsChange) => void) => {
    settingsChanged = callback;
  }),
  getPathForFile: vi.fn((file: File) => paths.get(file) ?? ''),
  savePastedAttachment: vi.fn<(sessionId: string, name: string, bytes: Uint8Array) => Promise<Saved>>(),
};

beforeEach(() => {
  paths = new Map();
  api.getSetting.mockResolvedValue(null);
  api.savePastedAttachment.mockResolvedValue({ ok: true, path: '/data/attachments/s1/shot.png' });
  Object.defineProperty(window, 'api', { value: api, configurable: true, writable: true });
  Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:preview'), revokeObjectURL: vi.fn() });
});

afterEach(() => {
  cleanup();
  for (const id of ['s1', 's2', 'real']) dropChatDraft(id);
  vi.useRealTimers();
  vi.clearAllMocks();
});

const view = (sessionId = 's1', running = true) => <ChatComposer sessionId={sessionId} cli="Claude" running={running} activity="idle" onOpenTerminal={() => {}} />;
const show = async (sessionId?: string, running?: boolean) => {
  const shown = render(view(sessionId, running));
  await act(async () => {});
  return shown;
};
const field = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message Claude' });
const composer = () => field().closest('.chat-composer') ?? document.body;
const send = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Send' });
const chooser = () => document.querySelector<HTMLInputElement>('input[type="file"]');
const names = () => [...document.querySelectorAll('.chat-attachment-name')].map((el) => el.textContent);

/** A file of this computer when it has a path, else one that is only in memory. */
function file(name: string, path = '', type = 'text/plain', content = 'x'): File {
  const made = new File([content], name, { type });
  Object.defineProperty(made, 'arrayBuffer', { value: () => Promise.resolve(new TextEncoder().encode(content).buffer) });
  if (path) paths.set(made, path);
  return made;
}

async function choose(...files: File[]): Promise<void> {
  const input = chooser();
  if (!input) throw new Error('no file chooser');
  fireEvent.change(input, { target: { files } });
  await act(async () => {});
}

async function paste(files: File[], text = ''): Promise<boolean> {
  const event = createEvent.paste(field(), { clipboardData: { files, getData: () => text } });
  fireEvent(field(), event);
  await act(async () => {});
  return event.defaultPrevented;
}

const dragged = (files: File[], types = ['Files']) => ({ dataTransfer: { files, types, dropEffect: 'none' } });

describe('choosing files', () => {
  test('a chosen file is listed by name, and its path goes after the text on Send', async () => {
    await show();
    const click = vi.spyOn(HTMLInputElement.prototype, 'click');
    fireEvent.click(screen.getByRole('button', { name: 'Attach files' }));
    expect(click).toHaveBeenCalledTimes(1);
    click.mockRestore();
    await choose(file('notes.md', "/work/it's here/notes.md"));
    expect(names()).toEqual(['notes.md']);
    expect(api.savePastedAttachment).not.toHaveBeenCalled();
    fireEvent.change(field(), { target: { value: 'read this ' } });
    vi.useFakeTimers();
    fireEvent.click(send());
    await act(async () => {});
    act(() => {
      vi.advanceTimersByTime(299);
    });
    expect(api.sendInput.mock.calls).toEqual([
      ['s1', 'read this '],
      ['s1', "\x1b[200~'/work/it'\\''s here/notes.md'\x1b[201~"],
    ]);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(api.sendInput.mock.calls.at(-1)).toEqual(['s1', '\r']);
    expect(names()).toEqual([]);
  });

  test('an attachment alone can be sent, with Enter too', async () => {
    await show();
    expect(send()).toBeDisabled();
    await choose(file('a.txt', '/work/a.txt'));
    expect(send()).toBeEnabled();
    vi.useFakeTimers();
    fireEvent.keyDown(field(), { key: 'Enter' });
    await act(async () => {});
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(api.sendInput.mock.calls).toEqual([
      ['s1', '\x1b[200~/work/a.txt\x1b[201~'],
      ['s1', '\r'],
    ]);
  });

  test('Remove takes it off and lets its picture go', async () => {
    await show();
    await choose(file('pic.png', '/work/pic.png', 'image/png'));
    expect(document.querySelector('.chat-attachment img')).toHaveAttribute('src', 'blob:preview');
    fireEvent.click(screen.getByRole('button', { name: 'Remove pic.png' }));
    expect(names()).toEqual([]);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview');
    expect(send()).toBeDisabled();
  });

  test('a file name that would press Enter in the terminal is refused beside the box', async () => {
    await show();
    await choose(file('bad', '/work/a\nb'), file('good.txt', '/work/good.txt'));
    expect(screen.getByRole('alert')).toHaveTextContent('bad: that file name cannot be sent');
    expect(names()).toEqual(['good.txt']);
    await choose(file('more.txt', '/work/more.txt'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('a chooser closed with no file adds nothing, and a session that is not running has no chooser to open', async () => {
    await show('s1', false);
    expect(screen.getByRole('button', { name: 'Attach files' })).toBeDisabled();
    const input = chooser();
    if (!input) throw new Error('no file chooser');
    fireEvent.change(input, { target: { files: null } });
    expect(names()).toEqual([]);
  });
});

describe('pasting', () => {
  test('a screenshot is saved for the session, and Send waits for it', async () => {
    let done: (saved: Saved) => void = () => {};
    api.savePastedAttachment.mockReturnValue(
      new Promise<Saved>((resolve) => {
        done = resolve;
      }),
    );
    await show();
    fireEvent.change(field(), { target: { value: 'look' } });
    expect(await paste([file('image.png', '', 'image/png', 'png')])).toBe(true);
    expect(screen.getByText('Saving…')).toBeInTheDocument();
    expect(send()).toBeDisabled();
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(api.sendInput).not.toHaveBeenCalled();
    expect(api.savePastedAttachment.mock.calls.map(([sessionId, name, bytes]) => [sessionId, name, [...bytes]])).toEqual([['s1', 'image.png', [112, 110, 103]]]);
    await act(() => {
      done({ ok: true, path: '/data/shot.png' });
      return Promise.resolve();
    });
    expect(screen.queryByText('Saving…')).toBeNull();
    expect(send()).toBeEnabled();
  });

  test('a save that is refused or fails says why and leaves no attachment', async () => {
    await show();
    api.savePastedAttachment.mockResolvedValueOnce({ ok: false, error: 'The file is empty' });
    await paste([file('a.png')]);
    expect(screen.getByRole('alert')).toHaveTextContent('a.png: The file is empty');
    expect(names()).toEqual([]);
    api.savePastedAttachment.mockRejectedValueOnce(new Error('disk full'));
    await paste([file('b.png')]);
    expect(screen.getByRole('alert')).toHaveTextContent('b.png: disk full');
    api.savePastedAttachment.mockRejectedValueOnce({});
    await paste([file('c.png')]);
    expect(screen.getByRole('alert')).toHaveTextContent('c.png: Could not save the file');
  });

  test('a picture over the limit is refused before it is read', async () => {
    await show();
    const big = file('big.png', '', 'image/png');
    Object.defineProperty(big, 'size', { value: 8 * 1024 * 1024 + 1 });
    await paste([big]);
    expect(screen.getByRole('alert')).toHaveTextContent('big.png: Too large (max 8 MB)');
    expect(api.savePastedAttachment).not.toHaveBeenCalled();
  });

  test('copied files are attached by their path; text, with or without a picture of itself, is pasted as text', async () => {
    await show();
    expect(await paste([], 'hello')).toBe(false);
    expect(await paste([file('table.png', '', 'image/png')], 'a table')).toBe(false);
    expect(names()).toEqual([]);
    expect(await paste([file('a.txt', '/work/a.txt')], 'a.txt')).toBe(true);
    expect(names()).toEqual(['a.txt']);
  });

  test('a file the page cannot give a path for is saved', async () => {
    await show();
    api.getPathForFile.mockImplementationOnce(() => {
      throw new Error('not a file');
    });
    await choose(file('a.txt'));
    expect(api.savePastedAttachment).toHaveBeenCalledTimes(1);
  });
});

describe('dropping', () => {
  // jsdom has no DragEvent: a mouse event carries where the pointer went.
  const leave = (to: Node) => fireEvent(composer(), new MouseEvent('dragleave', { bubbles: true, relatedTarget: to }));

  test('files held over the composer say so, and are attached when let go', async () => {
    await show();
    const over = createEvent.dragOver(composer(), dragged([]));
    fireEvent(composer(), over);
    expect(over.defaultPrevented).toBe(true);
    expect(screen.getByText('Drop to attach')).toBeInTheDocument();
    leave(field());
    expect(screen.getByText('Drop to attach')).toBeInTheDocument();
    leave(document.body);
    expect(screen.queryByText('Drop to attach')).toBeNull();
    fireEvent.dragOver(composer(), dragged([]));
    fireEvent.dragLeave(composer());
    expect(screen.queryByText('Drop to attach')).toBeNull();
    fireEvent.dragOver(composer(), dragged([]));
    fireEvent.drop(composer(), dragged([file('a.txt', '/work/a.txt')]));
    expect(screen.queryByText('Drop to attach')).toBeNull();
    expect(names()).toEqual(['a.txt']);
  });

  test('dragged text is left to the field', async () => {
    await show();
    for (const event of [createEvent.dragOver(composer(), dragged([], ['text/plain'])), createEvent.drop(composer(), dragged([], ['text/plain']))]) {
      fireEvent(composer(), event);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(screen.queryByText('Drop to attach')).toBeNull();
  });

  test('a session that is not running takes no drop', async () => {
    await show('s1', false);
    fireEvent.drop(composer(), dragged([file('a.txt', '/work/a.txt')]));
    expect(names()).toEqual([]);
  });
});

describe('the draft', () => {
  test('each session keeps its own attachments', async () => {
    const shown = await show();
    await choose(file('a.txt', '/work/a.txt'));
    shown.rerender(view('s2'));
    expect(names()).toEqual([]);
    shown.unmount();
    await show('s1');
    expect(names()).toEqual(['a.txt']);
  });

  test('a save that ends after the session got its real id lands there; a removed one lands nowhere', async () => {
    let done: (saved: Saved) => void = () => {};
    api.savePastedAttachment.mockReturnValue(
      new Promise<Saved>((resolve) => {
        done = resolve;
      }),
    );
    await show();
    await choose(file('first.txt', '/work/first.txt'));
    await paste([file('a.png', '', 'image/png')]);
    act(() => rekeyChatDraft('s1', 'real'));
    await act(() => {
      done({ ok: true, path: '/data/a.png' });
      return Promise.resolve();
    });
    expect(getChatFiles('real').items.map((item) => item.path)).toEqual(['/work/first.txt', '/data/a.png']);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    settleChatAttachment('file-gone', { path: '/data/b.png' });
    expect(getChatFiles('real').items).toHaveLength(2);
    act(() => dropChatDraft('real'));
    expect(getChatFiles('real').items).toEqual([]);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview');
  });
});

describe('the Attachments switch', () => {
  test('off: no button, paste and drop are left alone, and nothing of the draft is shown or sent', async () => {
    const shown = await show();
    await choose(file('a.txt', '/work/a.txt'));
    shown.unmount();
    api.getSetting.mockResolvedValue({ chatAttachments: false });
    await show();
    expect(screen.queryByRole('button', { name: 'Attach files' })).toBeNull();
    expect(names()).toEqual([]);
    expect(await paste([file('b.png')])).toBe(false);
    const drop = createEvent.drop(composer(), dragged([file('c.txt', '/work/c.txt')]));
    fireEvent(composer(), drop);
    expect(drop.defaultPrevented).toBe(false);
    expect(send()).toBeDisabled();
    fireEvent.change(field(), { target: { value: 'go' } });
    vi.useFakeTimers();
    fireEvent.click(send());
    await act(async () => {});
    act(() => {
      vi.advanceTimersByTime(80);
    });
    expect(api.sendInput.mock.calls).toEqual([
      ['s1', 'go'],
      ['s1', '\r'],
    ]);
  });

  test('follows a change in Settings, and only of its own key', async () => {
    await show();
    act(() => settingsChanged({ settings: { chatAttachments: false }, changed: ['appTheme'] }));
    expect(screen.getByRole('button', { name: 'Attach files' })).toBeInTheDocument();
    act(() => settingsChanged({ settings: { chatAttachments: false }, changed: ['chatAttachments'] }));
    expect(screen.queryByRole('button', { name: 'Attach files' })).toBeNull();
    act(() => settingsChanged({ settings: null, changed: ['chatAttachments'] }));
    expect(screen.getByRole('button', { name: 'Attach files' })).toBeInTheDocument();
  });

  test('settings that cannot be read leave it off, and an answer after the composer is gone is dropped', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    api.getSetting.mockRejectedValue(new Error('no database'));
    const shown = await show();
    expect(screen.queryByRole('button', { name: 'Attach files' })).toBeNull();
    expect(error).toHaveBeenCalledWith('Could not read the settings:', expect.any(Error));
    error.mockRestore();
    api.getSetting.mockResolvedValue(null);
    shown.unmount();
    render(view()).unmount();
    await act(async () => {});
  });
});

test('Remove leaves the focus in the box', async () => {
  await show();
  await choose(file('a.txt', '/work/a.txt'));
  fireEvent.click(screen.getByRole('button', { name: 'Remove a.txt' }));
  expect(document.activeElement).toBe(field());
});
