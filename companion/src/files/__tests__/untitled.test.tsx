// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, type Ref } from 'react';
import { Alert } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressText } from '@/activity/testing/press';
import UntitledScreen from '@/app/untitled';
import { makeDisk } from '@/files/testing/disk';
import { saveFolders, untitledHref, untitledLeft } from '@/files/untitled';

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
const mockReplace = jest.fn();
let mockHold: { held: boolean; ask: (event: { repeat: () => void }) => void };
jest.mock('expo-router', () => ({
  router: { replace: (to: unknown) => mockReplace(to) },
  Stack: { Screen: ({ options }: { options: { headerRight: () => React.ReactNode } }) => options.headerRight() },
  useLocalSearchParams: () => ({ id: 'k1', projectId: 'p' }),
  usePreventRemove: (held: boolean, ask: (typeof mockHold)['ask']) => {
    mockHold = { held, ask };
  },
}));
jest.mock('@/components/composer/ScreenKeyboardSpacer', () => ({ ScreenKeyboardSpacer: () => null }));
jest.mock('@/components/files/CursorBar', () => ({ CursorBar: () => null }));
jest.mock('@/components/files/UnsavedNotes', () => ({ UnsavedNotes: () => null }));
type MockProps = { ref: Ref<unknown>; unsaved: () => string | null; onChange: () => void; onState: (state: object) => void };
let mockEditor: { text: string; type(text: string): void };
jest.mock('@/components/files/CodeEditor', () => {
  const react = jest.requireActual<typeof import('react')>('react');
  return {
    CodeEditor: ({ ref, unsaved, onChange, onState }: MockProps) => {
      const page = react.useRef({ saved: '', text: unsaved() ?? '' });
      const put = (text: string) => {
        page.current.text = text;
        onState({ dirty: text !== page.current.saved, canUndo: false, canRedo: false, cursors: 1 });
      };
      react.useImperativeHandle(ref, () => ({
        getText: async () => page.current.text,
        setText: put,
        revert: () => put(page.current.saved),
        saved: (text: string) => {
          page.current.saved = text;
          put(page.current.text);
        },
      }));
      react.useEffect(() => {
        mockEditor = {
          get text() {
            return page.current.text;
          },
          type: (text) => {
            put(text);
            onChange();
          },
        };
      });
      return null;
    },
  };
});
jest.mock('@/components/Sheet', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    Sheet: ({ visible, options, onClose }: { visible: boolean; options: { label: string; onPress: () => void }[]; onClose: () => void }) =>
      visible ? (
        <>
          <Text onPress={onClose}>close the folders</Text>
          {options.map(({ label, onPress }) => (
            <Text key={label} onPress={onPress}>
              {label}
            </Text>
          ))}
        </>
      ) : null,
  };
});
/** The name typed in the dialog, which closes before it gives it. */
let mockName = 'notes/a.md';
jest.mock('@/components/TextPrompt', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    TextPrompt: ({ visible, onClose, onSubmit }: { visible: boolean; onClose: () => void; onSubmit: (name: string) => void }) =>
      visible ? (
        <>
          <Text onPress={onClose}>no name</Text>
          <Text
            onPress={() => {
              onClose();
              onSubmit(mockName);
            }}
          >
            give the name
          </Text>
        </>
      ) : null,
  };
});
const mockSave = jest.fn<(source: unknown, text: string) => Promise<unknown>>();
jest.mock('@/files/file-source', () => ({ saveSource: (source: unknown, text: string) => mockSave(source, text) }));
const mockProjects = [
  { id: 'q', name: 'Site', root: '/site', folders: [] },
  { id: 'p', name: 'Shop', root: '/plans', folders: [{ path: '/shop' }] },
];
jest.mock('@/projects/queries', () => ({ useProjectTree: () => ({ data: { projects: mockProjects } }) }));
let mockOnline = true;
jest.mock('@/store/connection', () => ({
  useConnection: Object.assign((pick: (state: object) => unknown) => pick({ status: { state: mockOnline ? 'online' : 'offline' }, desktop: { deviceId: 'pc' } }), { getState: () => ({ status: {} }) }),
  hasCapability: () => false,
  onDesktopEvent: () => () => {},
  request: () => Promise.reject(new Error('Not expected')),
}));

let alert: jest.SpiedFunction<typeof Alert.alert>;
const mounted: ReturnType<typeof createRoot>[] = [];
const settle = (ms = 20) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
async function open() {
  const screen = createRoot();
  mounted.push(screen);
  await act(async () => {
    screen.render(<UntitledScreen />);
  });
  await settle();
  return screen;
}
async function close() {
  for (const screen of mounted.splice(0)) {
    await act(async () => {
      screen.unmount();
    });
  }
}
const type = async (text: string) => {
  await act(async () => {
    mockEditor.type(text);
  });
  await settle(340);
};
const press = async (screen: Awaited<ReturnType<typeof open>>, label: string, ms?: number) => {
  expect(await pressText(screen, label)).toBe(true);
  await settle(ms);
};
/** On iOS the dialog of the name waits for the sheet of the folders to slide away. */
const pickFolder = (screen: Awaited<ReturnType<typeof open>>, label: string) => press(screen, label, 480);

beforeEach(() => {
  jest.restoreAllMocks();
  mockDisk.files.clear();
  mockOnline = true;
  mockReplace.mockClear();
  mockSave.mockReset().mockResolvedValue({ ok: true });
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(close);

describe('a file with no name yet', () => {
  it('is saved into a folder of a project, under the name it is given', async () => {
    const screen = await open();
    await type('# Notes\nfirst');
    await press(screen, 'Save');
    await pickFolder(screen, 'Shop · shop');
    await press(screen, 'give the name');
    expect(mockSave).toHaveBeenCalledWith({ kind: 'project', root: '/shop', path: 'notes/a.md', isNew: true }, '# Notes\nfirst');
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/file', params: { root: '/shop', path: 'notes/a.md' } });
    expect(untitledLeft()).toEqual([]);
  });

  it('is kept on the device when the app ends, and the Files page finds it', async () => {
    await open();
    await type('\n# Notes\nfirst');
    await close();
    expect(untitledLeft()).toEqual([{ id: 'k1', title: '# Notes' }]);
    expect(untitledHref('k1')).toEqual({ pathname: '/untitled', params: { id: 'k1' } });
    await open();
    expect(mockEditor.text).toBe('\n# Notes\nfirst');
  });

  it('stays as it is when the folder or the name is not given, and when it is taken', async () => {
    const screen = await open();
    await type('text');
    await press(screen, 'Save');
    await press(screen, 'close the folders');
    await press(screen, 'Save');
    await pickFolder(screen, 'Shop');
    await press(screen, 'no name');
    expect(mockSave).not.toHaveBeenCalled();
    mockSave.mockRejectedValue(Object.assign(new Error('changed'), { code: 'CHANGED' }));
    await press(screen, 'Save');
    await pickFolder(screen, 'Site');
    await press(screen, 'give the name');
    expect(alert).toHaveBeenLastCalledWith('Could not save', 'There is already a file named notes/a.md there.');
    expect(mockEditor.text).toBe('text');
    expect(untitledLeft()).toHaveLength(1);
    mockOnline = false;
    await close();
    await press(await open(), 'Save');
    expect(alert).toHaveBeenLastCalledWith('The computer is not connected', expect.anything());
  });

  it('asks before it is left, and then goes where it was asked to', async () => {
    const screen = await open();
    await type('text');
    expect(mockHold.held).toBe(true);
    const repeat = jest.fn();
    await act(async () => mockHold.ask({ repeat }));
    await act(async () => alert.mock.lastCall![2]!.find(({ text }) => text === 'Save')!.onPress!());
    await settle();
    await pickFolder(screen, 'Shop');
    await press(screen, 'give the name');
    expect(repeat).toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('goes into the folders of its project first, each there once', () => {
    expect(saveFolders(mockProjects as never, 'p')).toEqual([
      { root: '/plans', label: 'Shop' },
      { root: '/shop', label: 'Shop · shop' },
      { root: '/site', label: 'Site' },
    ]);
    expect(saveFolders([...mockProjects, mockProjects[0]] as never, undefined)).toHaveLength(3);
  });
});
