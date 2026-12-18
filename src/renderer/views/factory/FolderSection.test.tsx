// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { FactoryPreflight } from '../../../common/ipc/factory-api';
import { installApi, restoreApi, settingsOf } from './panels.scenarios';
import { FolderSection } from './FolderSection';
import { folderDraftOf } from './settings-draft';

afterEach(restoreApi);

const FOLDER = '/work/app';

function setup(preflight: unknown) {
  const api = installApi({ factoryPreflight: vi.fn().mockResolvedValue(preflight) });
  const onChange = vi.fn();
  render(<FolderSection projectId="p1" folder={FOLDER} draft={folderDraftOf(settingsOf(), FOLDER)} onChange={onChange} />);
  return { api, onChange };
}

const result = (over: Partial<FactoryPreflight> = {}): FactoryPreflight => ({
  ok: true, local: false, maxLevel: 'pr', repo: 'acme/app', items: [{ key: 'gh', ok: true, text: 'GitHub CLI is signed in' }, { key: 'check', ok: false, text: 'No check command' }], ...over,
});

test('the protected paths field says its lines are added to the built-in list', () => {
  setup(result());
  expect(screen.getByText(/Added to the built-in list/)).toBeInTheDocument();
});

test('each field reports its change', () => {
  const { onChange } = setup(result());
  fireEvent.change(screen.getByLabelText('Check command'), { target: { value: 'npm test' } });
  fireEvent.change(screen.getByLabelText('Setup command'), { target: { value: 'npm ci' } });
  fireEvent.change(screen.getByLabelText('Base branch'), { target: { value: 'develop' } });
  fireEvent.change(screen.getByLabelText('Commit style'), { target: { value: 'conventional' } });
  fireEvent.change(screen.getByLabelText('Protected paths'), { target: { value: 'a\nb' } });
  expect(onChange.mock.calls).toEqual([
    [{ checkCommand: 'npm test' }], [{ setupCommand: 'npm ci' }], [{ baseBranch: 'develop' }], [{ commitStyle: 'conventional' }], [{ protectedPaths: 'a\nb' }],
  ]);
  expect(screen.getByRole('heading', { name: FOLDER })).toBeInTheDocument();
});

test('Check this folder lists the items with their marks and the highest level', async () => {
  const { api } = setup(result());
  fireEvent.click(screen.getByText('Check this folder'));
  expect(await screen.findByText('GitHub CLI is signed in')).toBeInTheDocument();
  expect(api.factoryPreflight).toHaveBeenCalledWith('p1', FOLDER);
  expect(screen.getByRole('img', { name: 'ok' }).textContent).toBe('✓');
  expect(screen.getByRole('img', { name: 'failed' }).textContent).toBe('✗');
  expect(screen.getByText('Highest level: To the pull request')).toBeInTheDocument();
  expect(screen.queryByText(/No GitHub remote/)).toBeNull();
});

test('a folder with no remote says where its jobs end, and one that cannot run says so', async () => {
  setup(result({ local: true, maxLevel: null, ok: false }));
  fireEvent.click(screen.getByText('Check this folder'));
  expect(await screen.findByText('No GitHub remote: jobs end at a ready branch.')).toBeInTheDocument();
  expect(screen.getByText('No job can run here yet.')).toBeInTheDocument();
});

test('an error replaces the last result', async () => {
  const { api } = setup(result());
  fireEvent.click(screen.getByText('Check this folder'));
  await screen.findByText('GitHub CLI is signed in');
  api.factoryPreflight.mockResolvedValue({ error: 'Not a git folder.' });
  fireEvent.click(screen.getByText('Check this folder'));
  expect(await screen.findByText('Not a git folder.')).toBeInTheDocument();
  expect(screen.queryByText('GitHub CLI is signed in')).toBeNull();
});

test('an item that is not blocking is a note, not a failure', async () => {
  setup(result({ items: [{ key: 'a', ok: true, text: 'Fine' }, { key: 'b', ok: false, text: 'No protection', blocking: false }, { key: 'c', ok: false, text: 'No check command', blocking: true }, { key: 'd', ok: false, text: 'No remote' }] }));
  fireEvent.click(screen.getByText('Check this folder'));
  expect(await screen.findByText('No protection')).toBeInTheDocument();
  expect(screen.getByText('No protection').closest('li')?.className).toBe('fx-note-item');
  expect(screen.getByLabelText('note').textContent).toBe('i');
  expect(screen.getAllByLabelText('failed')).toHaveLength(2);
  expect(screen.getByText('No check command').closest('li')?.className).toBe('fx-fail');
  expect(screen.getByText('No remote').closest('li')?.className).toBe('fx-fail');
});

test('a note has its glyph too, and no glyph is the plan row\'s mark button (which is hidden until hovered)', async () => {
  setup(result({ items: [{ key: 'n', ok: false, blocking: false, text: 'Only a note' }, { key: 'g', ok: true, text: 'Fine' }] }));
  fireEvent.click(screen.getByText('Check this folder'));
  await screen.findByText('Only a note');
  expect(screen.getByRole('img', { name: 'note' }).textContent).toBe('i');
  const glyphs = [...document.querySelectorAll('.fx-preflight-items span')];
  expect(glyphs).toHaveLength(2);
  expect(glyphs.every(glyph => glyph.className === 'fx-pf-mark')).toBe(true);
});
