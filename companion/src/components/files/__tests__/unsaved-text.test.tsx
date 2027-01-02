// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file with text typed in it and not saved: the app that ends and opens again, the file left, and the file that changes.
import { act, type Ref } from 'react';
import { Alert } from 'react-native';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressText, textsOf } from '@/activity/testing/press';
import { leaveFiles } from '@/files/drafts/open-files';
import { ComputerDraft } from '@/files/testing/computer-drafts';
import { makeDisk } from '@/files/testing/disk';
import { queryClient } from '@/remote/query';
import { FileView } from '../FileView';

const mockDisk = makeDisk();
jest.mock('expo-file-system', () => ({
  get File() {
    return mockDisk.module.File;
  },
  get Directory() {
    return mockDisk.module.Directory;
  },
  get Paths() {
    return mockDisk.module.Paths;
  },
}));

/** The screen is held, and what asks before it goes. */
let mockHold: { held: boolean; ask: (event: { repeat: () => void }) => void };
jest.mock('expo-router', () => ({
  Stack: { Screen: ({ options }: { options: { headerRight: () => React.ReactNode } }) => options.headerRight() },
  usePreventRemove: (held: boolean, ask: (typeof mockHold)['ask']) => {
    mockHold = { held, ask };
  },
}));
jest.mock('expo-sharing', () => ({}));
jest.mock('@/components/composer/ScreenKeyboardSpacer', () => ({ ScreenKeyboardSpacer: () => null }));

type Editor = { text: string; marksBase: string | null; type(text: string): void };
type MockProps = { ref: Ref<unknown>; text: string; marksBase: string | null; editable: boolean; unsaved: () => string | null; onChange: () => void; onState: (state: unknown) => void };
/** The editor on screen, with the text a person sees in it. */
let mockEditor: Editor | null = null;
jest.mock('@/components/files/CodeEditor', () => {
  const react = jest.requireActual<typeof import('react')>('react');
  return {
    CodeEditor: ({ ref, text, marksBase, editable, unsaved, onChange, onState }: MockProps) => {
      const page = react.useRef({ original: text, text: unsaved() ?? text });
      const tell = () => onState({ dirty: page.current.text !== page.current.original, canUndo: false, canRedo: false, cursors: 1 });
      const put = (next: string) => {
        page.current.text = next;
        tell();
      };
      react.useEffect(() => {
        const isClean = page.current.text === page.current.original;
        page.current.original = text;
        if (isClean) page.current.text = text;
        tell();
      }, [text]);
      react.useImperativeHandle(ref, () => ({
        getText: async () => page.current.text,
        setText: put,
        revert: () => put(page.current.original),
        saved: (saved: string) => {
          page.current.original = saved;
          tell();
        },
      }));
      react.useEffect(() => {
        mockEditor = {
          marksBase,
          get text() {
            return page.current.text;
          },
          type: (next) => {
            if (!editable) throw new Error('The file is not being edited');
            put(next);
            onChange();
          },
        };
        return () => {
          mockEditor = null;
        };
      });
      return null;
    },
  };
});
jest.mock('@/components/files/code/CodePanels', () => ({ CodePanels: () => null }));
jest.mock('@/components/files/CursorBar', () => ({ CursorBar: () => null }));
jest.mock('@/components/files/FindBar', () => ({ FindBar: () => null }));
jest.mock('@/components/files/FileMenu', () => ({ FileMenu: () => null }));
jest.mock('@/components/files/FontSizeButtons', () => ({ FontSizeButtons: () => null }));
jest.mock('@/files/live/useLiveCode', () => ({ useLiveCode: () => ({ can: null, note: null, problems: [], onLive: () => {} }), useUsageCounts: () => [] }));
jest.mock('@/components/files/ProblemsLine', () => ({ ProblemsLine: () => null }));
jest.mock('@/components/files/HtmlPreview', () => ({ HtmlPreview: () => null }));
jest.mock('@/components/files/JsonTree', () => ({ JsonTree: () => null }));
jest.mock('@/components/files/EditorTools', () => ({ EditorStatusLine: () => null, EditorToolsSheet: () => null, saveFirst: () => {} }));
jest.mock('@/editor/prefs', () => ({ useEditorPrefs: () => ({ prefs: {}, canHave: () => true, toggle: () => {} }) }));
jest.mock('@/components/files/MarkdownPreview', () => ({ MarkdownPreview: () => null }));
jest.mock('@/components/files/ShareButton', () => ({ ShareButton: () => null }));
jest.mock('@/components/files/DocumentView', () => ({ DocumentView: () => null }));
jest.mock('@/components/files/ImagePreview', () => ({ ImagePreview: () => null }));
jest.mock('@/components/git/DiffBody', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return { DiffBody: ({ lines }: { lines: { text: string }[] }) => <Text>{`compares ${lines.length} lines`}</Text> };
});
jest.mock('@/components/HeaderButton', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return { HeaderButton: ({ accessibilityLabel, onPress }: { accessibilityLabel: string; onPress: () => void }) => <Text onPress={onPress}>{accessibilityLabel}</Text> };
});
jest.mock('@/files/download', () => ({ downloadSupported: () => false }));

/** The file on the computer, and the unsaved text its editors keep. */
const mockFile: { text: string | null } = { text: 'one' };
let mockComputer: ComputerDraft;
let mockOnline = true;
const mockListeners = new Set<(event: string, args: unknown[]) => void>();
const mockStatus = () => ({ status: { state: mockOnline ? 'online' : 'offline' }, desktop: { deviceId: 'pc' } });
const mockVersion = (text: string) => `v:${text}`;
const mockSaved: string[] = [];
/** Git's staged copy of the file, null for one it does not have; and the watches let go of. */
let mockStaged: string | null = null;
const mockLetGo: string[] = [];
async function mockRequest(method: string, params: any[]): Promise<unknown> {
  if (!mockOnline) throw new Error('Not connected');
  if (method === 'get-file-draft') return mockComputer.link.read(params[0]);
  if (method === 'save-file-draft') return mockComputer.link.save(params[0], params[1]);
  if (method === 'drop-file-draft') return mockComputer.link.drop(params[0], params[1]);
  if (method === 'watch-open-file') return { ok: true, id: 'watched' };
  if (method === 'unwatch-open-file') return mockLetGo.push(params[0]) > 0;
  if (method === 'get-file-change-base') return { base: mockStaged };
  if (method === 'create-project-entry') {
    mockFile.text = '';
    return { ok: true };
  }
  if (method === 'read-project-file') return mockFile.text === null ? { ok: false, code: 'ENOENT', error: 'The file does not exist' } : { ok: true, previewType: 'text', content: mockFile.text, version: mockVersion(mockFile.text) };
  if (method === 'save-project-file') {
    const [, , text, version] = params;
    const isEmptyOne = mockFile.text === '';
    if (version && !isEmptyOne && version !== mockVersion(mockFile.text ?? '')) return { ok: false, code: 'CHANGED', error: 'The file changed' };
    mockFile.text = text;
    mockSaved.push(text);
    return { ok: true, version: mockVersion(text) };
  }
  throw new Error(`Not expected: ${method}`);
}
jest.mock('@/store/connection', () => ({
  useConnection: Object.assign((pick: (state: unknown) => unknown) => pick(mockStatus()), { getState: () => mockStatus() }),
  useCapability: () => mockOnline,
  hasCapability: () => mockOnline,
  onComputerChange: () => () => {},
  request: (method: string, params: unknown[]) => mockRequest(method, params),
  onDesktopEvent: (listener: (event: string, args: unknown[]) => void) => {
    mockListeners.add(listener);
    return () => mockListeners.delete(listener);
  },
}));

const source = { kind: 'project' as const, root: '/shop', path: 'cart.ts' };
let alert: jest.SpiedFunction<typeof Alert.alert>;
type Screen = ReturnType<typeof createRoot>;
const mounted: Screen[] = [];

const settle = (ms = 30) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
const draw = (screen: Screen) =>
  act(async () => {
    screen.render(
      <QueryClientProvider client={queryClient}>
        <FileView source={source} />
      </QueryClientProvider>,
    );
  });
async function openFile(): Promise<Screen> {
  const screen = createRoot();
  mounted.push(screen);
  await draw(screen);
  await settle();
  return screen;
}
/** The system ends the app: nothing is asked, and nothing of it is left but what is on the disk. */
async function endApp() {
  for (const screen of mounted.splice(0))
    await act(async () => {
      screen.unmount();
    });
  queryClient.clear();
}
async function type(text: string) {
  await act(async () => {
    mockEditor!.type(text);
  });
  // The text is kept a moment after the typing stops.
  await settle(360);
}
const tell = (event: string, ...args: unknown[]) =>
  act(async () => {
    for (const listener of mockListeners) listener(event, args);
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
async function answer(choice: string) {
  const button = alert.mock.lastCall![2]!.find((b) => b.text === choice)!;
  await act(async () => {
    button.onPress!();
  });
  await settle(80);
}
const asksToLeave = async () => {
  const repeat = jest.fn();
  await act(async () => mockHold.ask({ repeat }));
  return repeat;
};

beforeEach(() => {
  mockDisk.files.clear();
  mockFile.text = 'one';
  mockComputer = new ComputerDraft();
  mockOnline = true;
  mockSaved.length = 0;
  mockLetGo.length = 0;
  mockStaged = null;
  jest.restoreAllMocks();
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(endApp);

describe('the app closed and opened again', () => {
  it('has the text that was typed and not saved', async () => {
    const screen = await openFile();
    await pressText(screen, 'Edit cart.ts');
    await type('one, and two');
    await endApp();
    const again = await openFile();
    expect(mockEditor!.text).toBe('one, and two');
    // In the editor, ready to go on or to save.
    expect(textsOf(again)).toContain('Save');
    expect(mockComputer.draft).toMatchObject({ content: 'one, and two', base: 'one' });
    await pressText(again, 'Save');
    await settle();
    expect(mockSaved).toEqual(['one, and two']);
    expect(mockComputer.draft).toBeNull();
    await endApp();
    await openFile();
    expect(mockEditor!.text).toBe('one, and two');
  });

  it('has what was typed while the computer was away', async () => {
    const screen = await openFile();
    await pressText(screen, 'Edit cart.ts');
    mockOnline = false;
    await type('typed on the train');
    await endApp();
    expect(mockComputer.draft).toBeNull();
    mockOnline = true;
    await openFile();
    expect(mockEditor!.text).toBe('typed on the train');
  });

  it('has the text of a file that is gone, and makes the file again', async () => {
    mockComputer.type('kept', 'one');
    mockFile.text = null;
    const screen = await openFile();
    expect(mockEditor!.text).toBe('kept');
    expect(textsOf(screen).join(' ')).toContain('no longer on the computer');
    await pressText(screen, 'Save');
    await settle();
    expect(mockFile.text).toBe('kept');
    await endApp();
    mockFile.text = null;
    expect(textsOf(await openFile())).toContain('The file does not exist');
  });
});

describe('leaving a file with text that is not saved', () => {
  it('asks, and saves, loses or keeps it as it is told', async () => {
    const screen = await openFile();
    await pressText(screen, 'Edit cart.ts');
    expect(mockHold.held).toBe(false);
    await type('two');
    expect(mockHold.held).toBe(true);
    let repeat = await asksToLeave();
    expect(alert).toHaveBeenCalledWith('Do you want to save the changes you made to cart.ts?', expect.anything(), expect.anything(), expect.anything());
    await answer('Cancel');
    expect(repeat).not.toHaveBeenCalled();
    expect(mockEditor!.text).toBe('two');
    repeat = await asksToLeave();
    await answer('Save');
    expect(repeat).toHaveBeenCalled();
    expect(mockSaved).toEqual(['two']);
    await pressText(screen, 'Edit cart.ts');
    await type('three');
    repeat = await asksToLeave();
    await answer("Don't save");
    expect(repeat).toHaveBeenCalled();
    expect(mockComputer.draft).toBeNull();
    expect(mockEditor!.text).toBe('two');
  });

  it('asks for Cancel and for another file beside the tree too, once', async () => {
    const screen = await openFile();
    await pressText(screen, 'Edit cart.ts');
    await type('two');
    await pressText(screen, 'Cancel');
    const left = leaveFiles();
    expect(alert).toHaveBeenCalledTimes(1);
    await answer("Don't save");
    expect(await left).toBe(true);
    expect(textsOf(screen)).toContain('Edit cart.ts');
    expect(await leaveFiles()).toBe(true);
    expect(alert).toHaveBeenCalledTimes(1);
  });

  it('does not ask about what was typed elsewhere and only shown here, and leaves it there', async () => {
    mockComputer.type('typed on the computer', 'one');
    const screen = await openFile();
    expect(mockEditor!.text).toBe('typed on the computer');
    expect(mockHold.held).toBe(false);
    await pressText(screen, 'Cancel');
    await settle();
    expect(mockEditor!.text).toBe('one');
    expect(textsOf(screen).join(' ')).toContain('Edit shows it');
    await pressText(screen, 'Edit cart.ts');
    expect(mockEditor!.text).toBe('typed on the computer');
    expect(mockComputer.draft?.content).toBe('typed on the computer');
  });
});

describe('a file open on the device', () => {
  it('is shown as it is now when it changes on the computer, and is let go of when it closes', async () => {
    await openFile();
    mockFile.text = 'by an agent';
    await tell('open-file-changed', 'another');
    await settle();
    expect(mockEditor!.text).toBe('one');
    await tell('open-file-changed', 'watched');
    await settle();
    expect(mockEditor!.text).toBe('by an agent');
    await endApp();
    expect(mockLetGo).toEqual(['watched']);
  });

  it('keeps what is typed when it changes, and asks which text stays', async () => {
    const screen = await openFile();
    await pressText(screen, 'Edit cart.ts');
    await type('mine');
    mockFile.text = 'by an agent';
    await tell('open-file-changed', 'watched');
    await settle();
    expect(mockEditor!.text).toBe('mine');
    expect(textsOf(screen)).toContain('Keep mine');
  });

  it('has its lines marked from git’s copy, or from the text it was opened with', async () => {
    mockStaged = 'staged';
    await openFile();
    expect(mockEditor!.marksBase).toBe('staged');
    await endApp();
    mockStaged = null;
    await openFile();
    expect(mockEditor!.marksBase).toBe('one');
    mockFile.text = 'two';
    await tell('open-file-changed', 'watched');
    await settle();
    expect(mockEditor!.text).toBe('two');
    expect(mockEditor!.marksBase).toBe('one');
  });
});

describe('a file that changes while it is edited', () => {
  it('is never written over the text typed here: the user says which stays', async () => {
    const screen = await openFile();
    await pressText(screen, 'Edit cart.ts');
    await type('mine');
    mockFile.text = 'by an agent';
    await pressText(screen, 'Save');
    await settle();
    expect(mockFile.text).toBe('by an agent');
    expect(mockEditor!.text).toBe('mine');
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['Compare', 'Reload', 'Keep mine']));
    await pressText(screen, 'Compare');
    expect(textsOf(screen).join(' ')).toContain('compares');
    await pressText(screen, 'Save');
    expect(alert).toHaveBeenCalledWith('Choose which text stays', expect.anything());
    await pressText(screen, 'Keep mine');
    await settle();
    await pressText(screen, 'Save');
    await settle();
    expect(mockFile.text).toBe('mine');
  });

  it('is shown as it is now on Reload', async () => {
    mockComputer.type('kept', 'an older text');
    const screen = await openFile();
    expect(mockEditor!.text).toBe('kept');
    await pressText(screen, 'Reload');
    await settle();
    expect(mockEditor!.text).toBe('one');
    expect(mockComputer.draft).toBeNull();
  });

  it('shows what is typed on the computer, and what was saved there', async () => {
    const screen = await openFile();
    mockComputer.type('typed there', 'one');
    await tell('file-draft-changed', 'id', 'dirty');
    expect(mockEditor!.text).toBe('one');
    await pressText(screen, 'Edit cart.ts');
    expect(mockEditor!.text).toBe('typed there');
    mockComputer.type('typed there, and more', 'one');
    await tell('file-draft-changed', 'id', 'dirty');
    expect(mockEditor!.text).toBe('typed there, and more');
    mockFile.text = 'typed there, and more.';
    mockComputer.draft = null;
    await tell('file-draft-changed', 'id', 'clean');
    await settle();
    expect(mockEditor!.text).toBe('typed there, and more.');
  });

  it('asks which of two unsaved texts stays', async () => {
    const screen = await openFile();
    await pressText(screen, 'Edit cart.ts');
    mockComputer.type('theirs', 'one');
    await type('mine');
    expect(textsOf(screen)).toContain('Use that one');
    expect(mockComputer.draft?.content).toBe('theirs');
    await pressText(screen, 'Use that one');
    await settle();
    expect(mockEditor!.text).toBe('theirs');
    expect(textsOf(screen)).not.toContain('Use that one');
  });
});
