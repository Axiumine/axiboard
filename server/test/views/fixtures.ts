// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tests of the views of files, search, tasks and schedules share: made-up entries, and dialogs answered by
// the test.
import type { Project } from '@axiboard/shared/remote/dto';
import type { FileEntry } from '@axiboard/shared/remote/dto-files';
import type { Dialogs } from '../../src/ui/contract';

export const file = (relativePath: string, more: Partial<FileEntry> = {}): FileEntry => ({
  name: relativePath.split('/').pop() ?? relativePath,
  relativePath,
  type: 'file',
  size: 420,
  viewable: true,
  previewType: 'text',
  ...more,
});

export const folder = (relativePath: string): FileEntry => file(relativePath, { type: 'directory', size: 0, previewType: null });

export const PROJECT: Project = { id: 'p1', name: 'harbor', root: '/work/harbor', status: 'active', snoozedUntil: null, defaultCwd: null, folders: [], tracks: [], schedules: [], sessions: [] };

export const TREE = { projects: [PROJECT] };

export interface Asked {
  readonly kind: 'confirm' | 'prompt' | 'pick';
  readonly asked: unknown;
}

export interface FakeDialogs extends Dialogs {
  readonly asked: Asked[];
  readonly notices: { text: string; kind: string }[];
}

/** Dialogs that answer what the test says, one answer for each question. */
export function fakeDialogs(...answers: unknown[]): FakeDialogs {
  const asked: Asked[] = [];
  const notices: { text: string; kind: string }[] = [];
  const answer = (kind: Asked['kind'], question: unknown): unknown => {
    asked.push({ kind, asked: question });
    return answers.shift();
  };
  const written = (kind: Asked['kind'], question: unknown): Promise<string | null> => {
    const given = answer(kind, question);
    return Promise.resolve(typeof given === 'string' ? given : null);
  };
  return {
    asked,
    notices,
    confirm: (question) => Promise.resolve(answer('confirm', question) === true),
    prompt: (question) => written('prompt', question),
    pick: (question) => written('pick', question),
    notice: (text, kind = 'info') => {
      notices.push({ text, kind });
    },
  };
}

// What a file's version is: a sha1.
export const V1 = '1'.repeat(40);
export const V2 = '2'.repeat(40);
export const V3 = '3'.repeat(40);
export const V9 = '9'.repeat(40);
export const V10 = 'a'.repeat(40);
