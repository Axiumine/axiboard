// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { readSource, saveSource, sourceKey, sourceName, sourcePlace } from '../file-source';

const mockRequest = jest.fn<(method: string, params?: unknown[]) => Promise<unknown>>();
const mockAct = jest.fn<(method: string, params: unknown[]) => Promise<unknown>>();

jest.mock('@/store/connection', () => ({ request: (method: string, params?: unknown[]) => mockRequest(method, params), onComputerChange: jest.fn() }));
jest.mock('@/projects/queries', () => ({ act: (method: string, params: unknown[]) => mockAct(method, params) }));

// The native module and the phone's history, for the files other apps opened.
const mockDocuments = {
  resolveDocument: jest.fn<(entry: { uri: string; bookmark: string | null }) => Promise<string | null>>(),
  describeDocument: jest.fn<(uri: string) => Promise<{ canWrite: boolean }>>(),
  readDocumentText: jest.fn<(uri: string, maxBytes: number) => Promise<string>>(),
  writeDocumentText: jest.fn<(uri: string, text: string) => Promise<void>>(),
};
jest.mock('../../../modules/axiboard-documents', () => ({
  resolveDocument: (entry: { uri: string; bookmark: string | null }) => mockDocuments.resolveDocument(entry),
  describeDocument: (uri: string) => mockDocuments.describeDocument(uri),
  readDocumentText: (uri: string, maxBytes: number) => mockDocuments.readDocumentText(uri, maxBytes),
  writeDocumentText: (uri: string, text: string) => mockDocuments.writeDocumentText(uri, text),
}));
const mockCopies: Record<string, string> = {};
const mockEntry = { uri: 'content://a/1', name: 'notes.md', openedAt: '2026-12-08T10:00:00.000Z', bookmark: null, persisted: false, copy: 'file:///doc/opened/x-notes.md' };
jest.mock('../local-opened', () => ({
  findLocalOpened: (uri: string) => (uri === mockEntry.uri ? mockEntry : undefined),
  readCopy: () => mockCopies[mockEntry.copy] ?? null,
  writeCopy: (_entry: unknown, text: string) => {
    mockCopies[mockEntry.copy] = text;
    return mockEntry.copy;
  },
}));
const coded = (code: string) => Object.assign(new Error(code), { code });

beforeEach(() => {
  mockRequest.mockReset().mockResolvedValue({ ok: true, previewType: 'text', content: '# A' });
  mockAct.mockReset().mockResolvedValue({ ok: true });
});

describe('a file to show and edit', () => {
  it('reads a project file with read-project-file', async () => {
    await readSource({ kind: 'project', root: '/p', path: 'a.md' });
    expect(mockRequest).toHaveBeenCalledWith('read-project-file', ['/p', 'a.md']);
  });

  it('reads a listed file with read-listed-file', async () => {
    await readSource({ kind: 'listed', filePath: '/n/notes.md' });
    expect(mockRequest).toHaveBeenCalledWith('read-listed-file', ['/n/notes.md']);
  });

  it('saves a listed file with the version it read', async () => {
    await saveSource({ kind: 'listed', filePath: '/n/notes.md' }, 'x', 'abc');
    expect(mockAct).toHaveBeenLastCalledWith('save-listed-file', ['/n/notes.md', 'x', 'abc']);
    await saveSource({ kind: 'listed', filePath: '/n/notes.md' }, 'x');
    expect(mockAct).toHaveBeenLastCalledWith('save-listed-file', ['/n/notes.md', 'x']);
  });

  it('saves a project file as before', async () => {
    await saveSource({ kind: 'project', root: '/p', path: 'a.md' }, 'x', 'abc');
    expect(mockAct).toHaveBeenLastCalledWith('save-project-file', ['/p', 'a.md', 'x', 'abc']);
  });

  it('opens a new file empty, and makes it at the first save only', async () => {
    const source = { kind: 'project', root: '/p', path: 'note.md', isNew: true } as const;
    mockRequest.mockResolvedValue({ ok: false, code: 'ENOENT', error: 'gone' });
    expect(await readSource(source)).toEqual({ ok: true, previewType: 'text', content: '' });
    expect(await readSource({ ...source, isNew: false })).toMatchObject({ ok: false, code: 'ENOENT' });
    mockRequest.mockResolvedValue({ ok: false, code: 'EACCES', error: 'no' });
    expect(await readSource(source)).toMatchObject({ ok: false, code: 'EACCES' });
    expect(mockAct).not.toHaveBeenCalled();
    // Another key: what the file tab holds of a file that is not there is not what this opens with.
    expect(sourceKey(source)).toEqual(['new-file', '/p', 'note.md']);

    await saveSource(source, '# A');
    const empty = 'da39a3ee5e6b4b0d3255bfef95601890afd80709';
    expect(mockAct.mock.calls).toEqual([
      ['create-project-entry', ['/p', '', 'note.md', 'file']],
      ['save-project-file', ['/p', 'note.md', '# A', empty]],
    ]);
    // Read with a text in it, it is saved as any other.
    mockAct.mockClear();
    await saveSource(source, '# B', 'abc');
    expect(mockAct.mock.calls).toEqual([['save-project-file', ['/p', 'note.md', '# B', 'abc']]]);
  });

  it('saves a new file that an earlier save made and did not write, and not over a text', async () => {
    const source = { kind: 'project', root: '/p', path: 'note.md', isNew: true } as const;
    mockAct.mockImplementation(async (method) => {
      if (method === 'create-project-entry') throw new Error('It is there already');
      return { ok: true };
    });
    await expect(saveSource(source, '# A')).resolves.toEqual({ ok: true });
    // The version of an empty file is asked for: the computer refuses to write over another.
    mockAct.mockRejectedValue(new Error('The file changed'));
    await expect(saveSource(source, '# A')).rejects.toThrow('The file changed');
  });

  it('keeps the project query key', () => {
    expect(sourceKey({ kind: 'project', root: '/p', path: 'a.md' })).toEqual(['file', '/p', 'a.md']);
    expect(sourceKey({ kind: 'listed', filePath: '/n/notes.md' })).toEqual(['listed-file', '/n/notes.md']);
  });

  it('names and places a listed file', () => {
    expect(sourceName({ kind: 'listed', filePath: '/n/notes.md' })).toBe('notes.md');
    expect(sourcePlace({ kind: 'listed', filePath: '/n/notes.md' })).toEqual({ root: '/n', path: 'notes.md' });
    expect(sourceName({ kind: 'project', root: '/p', path: 'docs/a.md' })).toBe('a.md');
    expect(sourcePlace({ kind: 'project', root: '/p', path: 'docs/a.md' })).toEqual({ root: '/p', path: 'docs/a.md' });
  });

  it('a local file is read from its original', async () => {
    mockDocuments.resolveDocument.mockResolvedValue('content://a/1');
    mockDocuments.describeDocument.mockResolvedValue({ canWrite: true });
    mockDocuments.readDocumentText.mockResolvedValue('# A');
    expect(await readSource({ kind: 'local', uri: 'content://a/1' })).toEqual({ ok: true, previewType: 'text', content: '# A', canWrite: true, fromCopy: false, version: '# A' });
    expect(mockDocuments.readDocumentText).toHaveBeenCalledWith('content://a/1', 2 * 1024 * 1024);
  });

  it('a local file whose original is gone opens its copy', async () => {
    mockCopies[mockEntry.copy] = '# Kept';
    mockDocuments.resolveDocument.mockResolvedValue('content://a/1');
    mockDocuments.describeDocument.mockResolvedValue({ canWrite: true });
    mockDocuments.readDocumentText.mockRejectedValue(coded('NOT_FOUND'));
    expect(await readSource({ kind: 'local', uri: 'content://a/1' })).toEqual({ ok: true, previewType: 'text', content: '# Kept', canWrite: false, fromCopy: true, version: '# Kept' });
    mockDocuments.resolveDocument.mockResolvedValue(null);
    expect(await readSource({ kind: 'local', uri: 'content://a/1' })).toMatchObject({ ok: true, content: '# Kept', fromCopy: true });
  });

  it('a local file larger than 2 MB is refused', async () => {
    mockDocuments.resolveDocument.mockResolvedValue('content://a/1');
    mockDocuments.describeDocument.mockResolvedValue({ canWrite: true });
    mockDocuments.readDocumentText.mockRejectedValue(coded('TOO_LARGE'));
    expect(await readSource({ kind: 'local', uri: 'content://a/1' })).toEqual({ ok: false, error: 'The file is larger than 2 MB' });
  });

  it('a local file is saved to its original and its copy', async () => {
    mockDocuments.resolveDocument.mockResolvedValue('content://a/1');
    mockDocuments.writeDocumentText.mockResolvedValue();
    await saveSource({ kind: 'local', uri: 'content://a/1' }, '# New');
    expect(mockDocuments.writeDocumentText).toHaveBeenLastCalledWith('content://a/1', '# New');
    expect(mockCopies[mockEntry.copy]).toBe('# New');
  });

  it('does not write over a local file that another app changed since it was read', async () => {
    mockDocuments.resolveDocument.mockResolvedValue('content://a/1');
    mockDocuments.writeDocumentText.mockReset().mockResolvedValue();
    const save = () => saveSource({ kind: 'local', uri: 'content://a/1' }, '# Mine', '# Read');
    mockDocuments.readDocumentText.mockResolvedValue('# Theirs');
    await expect(save()).rejects.toMatchObject({ code: 'CHANGED' });
    // Grown past what can be read: changed too.
    mockDocuments.readDocumentText.mockRejectedValue(coded('TOO_LARGE'));
    await expect(save()).rejects.toMatchObject({ code: 'CHANGED' });
    expect(mockDocuments.writeDocumentText).not.toHaveBeenCalled();
    // As it was read, already what is being saved, or unreadable: written.
    mockDocuments.readDocumentText.mockResolvedValue('# Read');
    await save();
    mockDocuments.readDocumentText.mockResolvedValue('# Mine');
    await save();
    mockDocuments.readDocumentText.mockRejectedValue(coded('NO_PERMISSION'));
    await save();
    expect(mockDocuments.writeDocumentText).toHaveBeenCalledTimes(3);
  });

  it('a read-only local file asks for a copy', async () => {
    mockDocuments.resolveDocument.mockResolvedValue('content://a/1');
    mockDocuments.writeDocumentText.mockRejectedValue(coded('NO_PERMISSION'));
    await expect(saveSource({ kind: 'local', uri: 'content://a/1' }, '# New')).rejects.toMatchObject({ code: 'READ_ONLY' });
    mockDocuments.resolveDocument.mockResolvedValue(null);
    await expect(saveSource({ kind: 'local', uri: 'content://a/1' }, '# New')).rejects.toMatchObject({ code: 'READ_ONLY' });
  });

  it('names a local file by the name the other app gave it, with no folder for links', () => {
    expect(sourceName({ kind: 'local', uri: 'content://a/1' })).toBe('notes.md');
    expect(sourcePlace({ kind: 'local', uri: 'content://a/1' })).toEqual({ root: '', path: 'notes.md' });
    expect(sourceKey({ kind: 'local', uri: 'content://a/1' })).toEqual(['local-file', 'content://a/1']);
  });
});
