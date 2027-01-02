// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressText, textsOf } from '@/activity/testing/press';
import { CodePanels } from '@/components/files/code/CodePanels';
import { useCodeIntel, type CodeFile, type CodeIntel } from '@/components/files/code/useCodeIntel';

const mockRequest = jest.fn<(method: string, params: unknown[]) => Promise<unknown>>();
const mockPush = jest.fn();
let mockSupported = true;
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) } }));
jest.mock('@/store/connection', () => ({ request: (method: string, params: unknown[]) => mockRequest(method, params), useCapability: () => mockSupported }));
jest.mock('@/components/Sheet', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    Sheet: ({ title, options, children, footer }: { title?: string; options?: { label: string; hint?: string; onPress: () => void; disabled?: boolean }[]; children?: React.ReactNode; footer?: string }) => (
      <>
        {title ? <Text>{title}</Text> : null}
        {children}
        {options?.map((option) => (
          <Text key={option.label} onPress={option.disabled ? undefined : option.onPress}>
            {option.label}
          </Text>
        ))}
        {footer ? <Text>{footer}</Text> : null}
      </>
    ),
  };
});
jest.mock('@/components/TextPrompt', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return { TextPrompt: ({ title, onSubmit }: { title: string; onSubmit: (value: string) => void }) => <Text onPress={() => onSubmit('toCent')}>{title}</Text> };
});

const at = { word: 'toCents', line: 7, character: 4 };
const place = { root: '/srv/shop', relativePath: 'src/money.ts', line: 2, character: 13, text: 'export function toCents' };
const goTo = jest.fn();
const reload = jest.fn();
const file: CodeFile = {
  source: { kind: 'project', root: '/srv/shop', path: 'src/cart.ts' },
  editor: { current: { goTo, getText: async () => 'unsaved', symbolAt: async () => null, symbols: async () => [{ name: 'cartTotal', kind: 'function', line: 3, depth: 0 }] } as never },
  dirty: false,
  version: 'v1',
  reload,
};

async function shown(over: Partial<CodeFile> = {}) {
  let code!: CodeIntel;
  function Screen() {
    code = useCodeIntel({ ...file, ...over });
    return <CodePanels code={code} />;
  }
  const renderer = createRoot();
  await act(async () => renderer.render(<Screen />));
  const run = (action: Parameters<CodeIntel['run']>[0], name?: typeof at | null) => act(async () => void (await code.run(action, name)));
  return { renderer, run, texts: () => textsOf(renderer) };
}

beforeEach(() => {
  mockRequest.mockReset();
  mockSupported = true;
});

describe('code intelligence over the editor', () => {
  it('shows what a pressed name is, and opens its definition in another file', async () => {
    mockRequest.mockResolvedValue({ ok: true, hover: 'toCents(value: number): number\nRounds to cents.', definitions: { places: [place], outside: 0 }, usages: { places: [], outside: 2 }, canRename: true, source: 'server' });
    const { renderer, run, texts } = await shown();
    await run('menu', at);
    expect(mockRequest).toHaveBeenCalledWith('get-code-symbol', ['/srv/shop', 'src/cart.ts', { ...at, text: undefined }]);
    expect(texts()).toEqual(expect.arrayContaining(['toCents(value: number): number', 'Rounds to cents.', 'Go to definition', 'Find usages', 'Rename symbol…', 'Go to symbol…']));
    await pressText(renderer, 'Find usages');
    expect(texts()).toEqual(expect.arrayContaining(['Usages of toCents', '2 places outside the project']));
    await run('definition', at);
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/file', params: { root: '/srv/shop', path: 'src/money.ts', line: '3' } });
  });

  it('sends unsaved text, and asks to save before a rename', async () => {
    mockRequest.mockResolvedValue({ ok: true, definitions: { places: [{ ...place, relativePath: 'src/cart.ts' }], outside: 0 }, note: 'There is no language server for this kind of file.' });
    const { run, texts } = await shown({ dirty: true });
    await run('definition', at);
    expect(mockRequest.mock.calls[0]![1][2]).toMatchObject({ text: 'unsaved' });
    expect(goTo).toHaveBeenCalledWith(2, 13);
    await run('rename', at);
    expect(texts()).toContain('Save the file first');
    await run('usages', at);
    expect(texts()).toContain('There is no language server for this kind of file.');
  });

  it('renames only after the list of files is accepted', async () => {
    mockRequest.mockResolvedValueOnce({ ok: true, token: 't', files: [{ root: '/srv/shop', relativePath: 'src/money.ts', edits: 2 }] }).mockResolvedValueOnce({ ok: true, applied: true });
    const { renderer, run, texts } = await shown();
    await run('rename', at);
    await pressText(renderer, 'Rename toCents');
    expect(texts()).toEqual(expect.arrayContaining(['Rename to "toCent" in 1 file?', 'src/money.ts · 2 changes']));
    await pressText(renderer, 'Rename');
    expect(mockRequest).toHaveBeenLastCalledWith('rename-code-symbol', ['/srv/shop', 'src/cart.ts', { line: 7, character: 4, name: 'toCent', version: 'v1', token: 't', outside: true }]);
    expect(reload).toHaveBeenCalled();
  });

  it('lists the files outside the projects and those with a new name before it is made', async () => {
    mockRequest.mockResolvedValue({ ok: true, token: 't', files: [{ root: '/srv/shop', relativePath: 'src/money.ts', edits: 2 }], outside: [{ path: '~/lib/cents.ts', edits: 1 }], moves: [{ from: '~/lib/toCents.ts', to: '~/lib/toCent.ts' }] });
    const { renderer, run, texts } = await shown();
    await run('rename', at);
    await pressText(renderer, 'Rename toCents');
    expect(texts()).toEqual(expect.arrayContaining(['Rename to "toCent" in 2 files?', 'Outside the folders of the projects:', '~/lib/cents.ts · 1 change', 'These files take another name:', '~/lib/toCents.ts → ~/lib/toCent.ts']));
  });

  it('lists the symbols of the file and goes to one, with an older computer too', async () => {
    mockSupported = false;
    const { renderer, run, texts } = await shown();
    await run('symbols');
    await pressText(renderer, 'cartTotal');
    expect(goTo).toHaveBeenCalledWith(3);
    await run('definition', at);
    expect(texts().join(' ')).toContain('Update Axiboard on the computer');
    await run('definition');
    expect(texts()).toContain('No name chosen');
    expect(mockRequest).not.toHaveBeenCalled();
  });
});
