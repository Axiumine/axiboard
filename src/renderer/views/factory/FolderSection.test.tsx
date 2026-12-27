// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { FolderView } from '../../../common/factory/types';
import type { FactoryPreflight } from '../../../common/ipc/factory-api';
import { installApi, restoreApi, settingsOf } from './panels.scenarios';
import { FolderSection } from './FolderSection';
import { folderDraftOf } from '../../../../shared/src/factory-settings-draft';
import { callsOf } from '../../../../testing/must';

afterEach(restoreApi);

const FOLDER = '/work/app';

function setup(preflight: unknown, view?: FolderView, draft = folderDraftOf(settingsOf(), FOLDER, view)) {
  const api = installApi({ factoryPreflight: vi.fn().mockResolvedValue(preflight) });
  const onChange = vi.fn();
  render(<FolderSection projectId="p1" folder={FOLDER} draft={draft} view={view} onChange={onChange} />);
  return { api, onChange };
}

const found = (over: Partial<FolderView> = {}): FolderView => ({ path: FOLDER, baseBranch: 'trunk', baseAuto: true, checkCommand: 'npm test', checkAuto: true, submodules: false, ...over });

const result = (over: Partial<FactoryPreflight> = {}): FactoryPreflight => ({
  ok: true,
  local: false,
  maxLevel: 'pr',
  repo: 'acme/app',
  items: [
    { key: 'gh', ok: true, text: 'GitHub CLI is signed in' },
    { key: 'check', ok: false, text: 'No check command' },
  ],
  ...over,
});

test('the protected paths field says its lines are added to the built-in list', () => {
  setup(result());
  expect(screen.getByText(/Added to the built-in list/)).toBeInTheDocument();
});

describe('the built-in protected paths', () => {
  const builtIn = ['.github/**', '.githooks/**', 'local.sh'];
  const withBuiltIn = (): FolderView => ({ ...found(), builtInPaths: builtIn });

  test("are listed apart, folded and read only, and the box holds only the user's own", () => {
    setup(result(), withBuiltIn(), { ...folderDraftOf(settingsOf(), FOLDER, withBuiltIn()), protectedPaths: 'docs/**' });
    expect(screen.getByLabelText<HTMLTextAreaElement>('Protected paths').value).toBe('docs/**');
    const section = screen.getByText('Built-in paths, always on (3)').closest('details');
    expect(section).not.toBeNull();
    expect(section).not.toHaveAttribute('open');
    expect([...(section?.querySelectorAll('li') ?? [])].map((item) => item.textContent)).toEqual(builtIn);
    expect(section?.querySelector('input, textarea')).toBeNull();
  });

  test("change what the hint of the box says: its lines are the user's own, and the built-in ones always apply", () => {
    setup(result(), withBuiltIn());
    expect(screen.getByText(/Your own paths/)).toHaveTextContent('The built-in ones, listed below, always apply');
    expect(screen.queryByText(/Added to the built-in list/)).toBeNull();
  });

  test('are not shown while the engine does not say which they are (no list, or an empty one)', () => {
    setup(result(), found());
    expect(screen.queryByText(/Built-in paths/)).toBeNull();
    cleanup();
    setup(result(), { ...found(), builtInPaths: [] });
    expect(screen.queryByText(/Built-in paths/)).toBeNull();
    expect(screen.getByText(/Added to the built-in list/)).toBeInTheDocument();
  });
});

test('each field reports its change', () => {
  const { onChange } = setup(result());
  fireEvent.change(screen.getByLabelText('Check command'), { target: { value: 'npm test' } });
  fireEvent.change(screen.getByLabelText('Setup command'), { target: { value: 'npm ci' } });
  fireEvent.change(screen.getByLabelText('Base branch'), { target: { value: 'develop' } });
  fireEvent.change(screen.getByLabelText('Commit style'), { target: { value: 'conventional' } });
  fireEvent.change(screen.getByLabelText('Protected paths'), { target: { value: 'a\nb' } });
  expect(callsOf(onChange)).toEqual([[{ checkCommand: 'npm test' }], [{ setupCommand: 'npm ci' }], [{ baseBranch: 'develop' }], [{ commitStyle: 'conventional' }], [{ protectedPaths: 'a\nb' }]]);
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
  setup(
    result({
      items: [
        { key: 'a', ok: true, text: 'Fine' },
        { key: 'b', ok: false, text: 'No protection', blocking: false },
        { key: 'c', ok: false, text: 'No check command', blocking: true },
        { key: 'd', ok: false, text: 'No remote' },
      ],
    }),
  );
  fireEvent.click(screen.getByText('Check this folder'));
  expect(await screen.findByText('No protection')).toBeInTheDocument();
  expect(screen.getByText('No protection').closest('li')?.className).toBe('fx-note-item');
  expect(screen.getByLabelText('note').textContent).toBe('i');
  expect(screen.getAllByLabelText('failed')).toHaveLength(2);
  expect(screen.getByText('No check command').closest('li')?.className).toBe('fx-fail');
  expect(screen.getByText('No remote').closest('li')?.className).toBe('fx-fail');
});

test("a note has its glyph too, and no glyph is the plan row's mark button (which is hidden until hovered)", async () => {
  setup(
    result({
      items: [
        { key: 'n', ok: false, blocking: false, text: 'Only a note' },
        { key: 'g', ok: true, text: 'Fine' },
      ],
    }),
  );
  fireEvent.click(screen.getByText('Check this folder'));
  await screen.findByText('Only a note');
  expect(screen.getByRole('img', { name: 'note' }).textContent).toBe('i');
  const glyphs = [...document.querySelectorAll('.fx-preflight-items span')];
  expect(glyphs).toHaveLength(2);
  expect(glyphs.every((glyph) => glyph.className === 'fx-pf-mark')).toBe(true);
});

describe('what the factory found in the folder', () => {
  const baseField = (): HTMLInputElement => screen.getByLabelText<HTMLInputElement>('Base branch');
  const checkField = (): HTMLInputElement => screen.getByLabelText<HTMLInputElement>('Check command');

  test('an automatic base branch and check command are empty, with the value found as the placeholder and in the words', () => {
    setup(result(), found());
    expect(baseField().value).toBe('');
    expect(baseField().placeholder).toBe('trunk');
    expect(checkField().value).toBe('');
    expect(checkField().placeholder).toBe('npm test');
    expect(screen.getByText('Automatic: trunk, found in the repository. Type a branch to override it.')).toBeInTheDocument();
    expect(screen.getByText(/Automatic: npm test, found in the repository\./)).toBeInTheDocument();
  });

  test('says when no check command was found', () => {
    setup(result(), found({ checkCommand: '' }));
    expect(checkField().placeholder).toBe('');
    expect(screen.getByText(/No command was found in the repository: set one to run checks\./)).toBeInTheDocument();
  });

  test('a value the user set has no placeholder and no found words', () => {
    const own = { ...folderDraftOf(settingsOf(), FOLDER), baseBranch: 'develop', checkCommand: 'make' };
    setup(result(), found({ baseAuto: false, checkAuto: false }), own);
    expect(baseField().placeholder).toBe('');
    expect(checkField().placeholder).toBe('');
    expect(screen.queryByText(/found in the repository/)).toBeNull();
    expect(screen.getByText(/The branch jobs start from/)).toBeInTheDocument();
  });

  test('a folder the engine did not look at says that empty means automatic', () => {
    setup(result());
    expect(screen.getAllByText(/Empty means automatic\./)).toHaveLength(2);
    expect(baseField().placeholder).toBe('');
    cleanup();
    setup(result(), found({ baseAuto: false, checkAuto: false }), { ...folderDraftOf(settingsOf(), FOLDER), baseBranch: '' });
    expect(baseField().placeholder).toBe('');
    expect(screen.getByText(/The branch jobs start from.*Empty means automatic\./)).toBeInTheDocument();
  });
});

test("the code graph of each job's worktree is a checkbox that reports its change", () => {
  const { onChange } = setup(result());
  const box = screen.getByLabelText<HTMLInputElement>("Code graph of each job's worktree (uses disk space)");
  expect(box.checked).toBe(false);
  fireEvent.click(box);
  expect(onChange).toHaveBeenCalledWith({ worktreeGraph: true });
});

test('the checkbox is ticked when the folder has the graph on', () => {
  setup(result(), undefined, { ...folderDraftOf(settingsOf(), FOLDER), worktreeGraph: true });
  expect(screen.getByLabelText<HTMLInputElement>("Code graph of each job's worktree (uses disk space)").checked).toBe(true);
});

test('the hint of the code graph says that only the stages on Claude Code use it', () => {
  setup(result());
  expect(screen.getByText(/the stages of each job that run on Claude Code a graph of the code/)).toBeInTheDocument();
  expect(screen.getByText(/Stages on another provider do not use it/)).toBeInTheDocument();
});

test.each([
  ['the review diff leaves lock files out', 'Leave lock files out of the review diff', 'leaveLockFilesOut'],
  ['a job that removes tests asks', 'Ask me when tests are removed', 'askOnTestRemoval'],
])('%s unless the folder says no, and the box changes it', (_what, label, key) => {
  const { onChange } = setup({}, found());
  const box = screen.getByLabelText<HTMLInputElement>(label);
  expect(box.checked).toBe(true);
  fireEvent.click(box);
  expect(onChange).toHaveBeenCalledWith({ [key]: false });
});

test('the screenshot command is blank for a folder that has none, and the box changes it', () => {
  const { onChange } = setup({}, found());
  const box = screen.getByLabelText<HTMLInputElement>('Screenshot command');
  expect(box.value).toBe('');
  fireEvent.change(box, { target: { value: 'npm run shots' } });
  expect(onChange).toHaveBeenCalledWith({ screenshotCommand: 'npm run shots' });
});
