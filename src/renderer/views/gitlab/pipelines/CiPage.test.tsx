// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The CI/CD file page: the file at a ref, GitLab's check of it, the merged YAML, and the ref picked.
import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { BASE, flush, makeStore, pick, renderLive, setUpApi, tearDownApi } from '../../../../../testing/pipelines-kit';
import type { Api } from '../../../../../testing/pipelines-kit';
import { CiPage } from './CiPage';
import type { PipelinesStore } from './store';
import type { CiFile } from './types';

let api: Api;
let store: PipelinesStore;
beforeEach(() => {
  api = setUpApi();
  store = makeStore();
});
afterEach(tearDownApi);

const file = (extra: Partial<CiFile> = {}): CiFile => ({
  path: '.gitlab-ci.yml',
  ref: 'main',
  defaultBranch: 'main',
  text: 'build:\n  script: [make]\n',
  note: null,
  lintError: null,
  lint: { valid: true, errors: [], warnings: [], includes: [], mergedYaml: null },
  ...extra,
});

async function draw(data: CiFile) {
  api.getGitlabCiFile.mockResolvedValue({ ok: true, ...data });
  store.page = { kind: 'ci' };
  const view = renderLive(store, () => <CiPage store={store} base={BASE} />);
  await store.loadCi();
  await flush();
  return view;
}

describe('states', () => {
  test('it says it is reading; a failure says why, goes back and tries again', async () => {
    const view = renderLive(store, () => <CiPage store={store} base={BASE} />);
    expect(view.container.textContent).toContain('Reading the CI/CD file…');
    api.getGitlabCiFile.mockResolvedValueOnce({ error: 'GitLab does not know this project.', code: 'not-found' });
    await store.loadCi();
    await flush();
    expect(view.container.querySelector('.git-empty-title')?.textContent).toBe('Not found on GitLab');
    fireEvent.click(screen.getByLabelText('Back'));
    expect(store.page).toEqual({ kind: 'list' });
    fireEvent.click(screen.getByText('Try again'));
    await flush();
    expect(api.getGitlabCiFile).toHaveBeenCalledTimes(2);
  });
});

describe('the file and its lint', () => {
  test('the file is shown with its path and ref, and a valid configuration is said valid', async () => {
    const view = await draw(file());
    expect(view.container.querySelector('h2')?.textContent).toBe('.gitlab-ci.yml');
    expect(view.container.querySelector('pre')?.textContent).toBe('build:\n  script: [make]\n');
    expect(pick(view.container, '[data-section="lint"]').textContent).toBe('GitLab says this CI/CD configuration is valid.');
    expect(view.container.querySelector('.act-chip')).toBeNull();
    fireEvent.click(screen.getByLabelText('Back'));
    expect(store.page).toEqual({ kind: 'list' });
  });

  test('errors, warnings and includes of the lint are listed', async () => {
    const view = await draw(file({ lint: { valid: false, errors: ['jobs:build config should be a hash'], warnings: ['may run twice'], includes: [{ type: 'local', location: 'ci/extra.yml' }], mergedYaml: null } }));
    const lint = pick(view.container, '[data-section="lint"]');
    expect(lint.className).toContain('act-banner--warn');
    expect(lint.textContent).toContain('is not valid');
    expect(pick(lint, '[data-lint="errors"]').textContent).toBe('jobs:build config should be a hash');
    expect(pick(lint, '[data-lint="warnings"]').textContent).toBe('may run twice');
    expect(pick(lint, '[data-lint="includes"]').textContent).toBe('Includes: ci/extra.yml (local)');
  });

  test('a lint that could not be asked is said, and no lint at all says nothing', async () => {
    const view = await draw(file({ lint: null, lintError: 'GitLab does not let this account do that.' }));
    expect(pick(view.container, '[data-section="lint"]').textContent).toBe('GitLab could not check the file: GitLab does not let this account do that.');
    await draw(file({ lint: null, lintError: null }));
    expect(view.container.querySelector('[data-section="lint"]')).toBeNull();
  });

  test('a file that is not there says why, and says something when nothing does', async () => {
    const view = await draw(file({ text: null, note: 'There is no .gitlab-ci.yml at main.' }));
    expect(pick(view.container, '[data-section="note"]').textContent).toBe('There is no .gitlab-ci.yml at main.');
    await draw(file({ text: null, note: null }));
    expect(pick(view.container, '[data-section="note"]').textContent).toBe('There is no file to show.');
  });

  test('the merged YAML is a tab beside the file', async () => {
    const view = await draw(file({ lint: { valid: true, errors: [], warnings: [], includes: [], mergedYaml: 'merged: yes\n' } }));
    fireEvent.click(screen.getByText('Merged YAML'));
    expect(view.container.querySelector('pre')?.textContent).toBe('merged: yes\n');
    expect(screen.getByText('Merged YAML').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByText('The file'));
    expect(view.container.querySelector('pre')?.textContent).toBe('build:\n  script: [make]\n');
  });

  test('merged YAML of a file that is not there shows the note', async () => {
    const view = await draw(file({ text: null, note: 'Kept elsewhere.', lint: { valid: true, errors: [], warnings: [], includes: [], mergedYaml: 'merged: yes\n' } }));
    expect(pick(view.container, '[data-section="note"]').textContent).toBe('Kept elsewhere.');
    fireEvent.click(screen.getByText('Merged YAML'));
    expect(view.container.querySelector('pre')?.textContent).toBe('merged: yes\n');
  });
});

describe('the ref and the buttons', () => {
  test('another ref is read on Enter or when left, never the same one or an empty one', async () => {
    await draw(file({ ref: 'main' }));
    const box = screen.getByLabelText('Branch or tag');
    expect(box).toHaveValue('main');
    fireEvent.blur(box);
    fireEvent.change(box, { target: { value: '  ' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    fireEvent.change(box, { target: { value: 'main' } });
    fireEvent.blur(box);
    expect(api.getGitlabCiFile).toHaveBeenCalledTimes(1);
    fireEvent.change(box, { target: { value: 'dev' } });
    fireEvent.keyDown(box, { key: 'a' });
    expect(api.getGitlabCiFile).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(api.getGitlabCiFile).toHaveBeenLastCalledWith('p1', '/code/widgets', { remote: 'origin', ref: 'dev' });
    await flush();
  });

  test('another ref left by blur is read', async () => {
    await draw(file());
    const box = screen.getByLabelText('Branch or tag');
    fireEvent.change(box, { target: { value: 'v1.0.0' } });
    fireEvent.blur(box);
    expect(api.getGitlabCiFile).toHaveBeenLastCalledWith('p1', '/code/widgets', { remote: 'origin', ref: 'v1.0.0' });
    await flush();
  });

  test('the file is read again for its ref, and opens on GitLab', async () => {
    const view = await draw(file({ ref: 'feature/x' }));
    fireEvent.click(screen.getByLabelText('Read again'));
    expect(api.getGitlabCiFile).toHaveBeenLastCalledWith('p1', '/code/widgets', { remote: 'origin', ref: 'feature/x' });
    fireEvent.click(pick(view.container, '[data-act="open-web"]'));
    expect(api.openExternal).toHaveBeenCalledWith(`${BASE}/-/blob/feature%2Fx/.gitlab-ci.yml`);
    await flush();
  });
});
