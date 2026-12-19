// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The GitLab tab as a whole: reading the repositories, the folders that are no repository, the empty state of each
// thing that can be missing, the bar of views once the project is ready, and the remote picked among several.
import { fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { flush, PATH, PROJECT, ready, setUpWorld, target, tearDownWorld } from '../../../../testing/gitlab-kit';
import type { World } from '../../../../testing/gitlab-kit';
import { GitlabController } from './controller';
import { GitlabTab, Missing } from './GitlabTab';
import { pageDeps } from './page-deps';

let world: World;
beforeEach(() => { world = setUpWorld(); });
afterEach(tearDownWorld);

async function draw(prepare: (ctl: GitlabController) => void = () => {}) {
  const ctl = new GitlabController(PROJECT);
  prepare(ctl);
  const view = render(<GitlabTab ctl={ctl} />);
  const before = view.container.textContent;
  await flush();
  const pick = (selector: string): HTMLElement => view.container.querySelector(selector) as HTMLElement;
  return { ...view, ctl, pick, before };
}

describe('before and without repositories', () => {
  test('says the repositories are being read, then asks main about the folder', async () => {
    const { before, pick } = await draw();
    expect(before).toBe('Reading repositories…');
    expect(world.api.getGitlabStatus).toHaveBeenCalledWith('p1', PATH, {});
    expect(pick('#gitlab-view')).not.toBeNull();
  });

  test('a project with no folders says none are attached', async () => {
    world.repositories.length = 0;
    const { container } = await draw();
    expect(container.querySelector('.git-empty-title')?.textContent).toBe('No folders attached');
    expect(world.api.getGitlabStatus).not.toHaveBeenCalled();
  });

  test('a folder that is no repository is said so, and nothing is asked for it', async () => {
    world.repositories[0] = { path: PATH, git: false };
    const { container } = await draw();
    expect(container.querySelector('.git-empty-title')?.textContent).toBe('Not a Git repository');
    expect(container.textContent).toContain(PATH);
    expect(world.api.getGitlabStatus).not.toHaveBeenCalled();
  });

  test('the repository tabs choose another folder, which is then read', async () => {
    world.repositories.push({ path: '/code/gadgets' });
    const { container, ctl } = await draw();
    expect(container.querySelectorAll('.gg-repo-option')).toHaveLength(2);
    fireEvent.click(container.querySelector('.gg-repo-name[data-index="1"]') as HTMLElement);
    await flush();
    expect(ctl.state.selectedRepo).toBe('/code/gadgets');
    expect(world.api.getGitlabStatus).toHaveBeenLastCalledWith('p1', '/code/gadgets', {});
  });

  test('a list of folders that could not be read is as none', async () => {
    pageDeps.loadRepositories = () => Promise.resolve();
    const { container } = await draw();
    expect(container.querySelector('.git-empty-title')?.textContent).toBe('No folders attached');
  });
});

describe('what can be missing', () => {
  const missing = async (status: unknown) => {
    world.api.getGitlabStatus.mockResolvedValue(status);
    return draw();
  };

  test('glab: the CLI is said to be missing, with how to get it', async () => {
    const { container } = await missing({ state: 'glab-missing', error: 'The GitLab CLI (glab) is needed.' });
    expect(container.querySelector('.git-empty-title')?.textContent).toBe('The GitLab CLI is missing');
    expect(container.textContent).toContain('The GitLab CLI (glab) is needed.');
  });

  test('a GitLab remote: none, with the other hosts the remotes are on', async () => {
    const { container } = await missing({ state: 'no-project', error: 'This repository has no GitLab remote.', otherHosts: ['git.example.com', 'code.example.org'], hosts: [] });
    expect(container.querySelector('.git-empty-title')?.textContent).toBe('No GitLab remote');
    expect(container.textContent).toContain('If git.example.com or code.example.org is a GitLab server, sign in to it with glab');
    const none = await missing({ state: 'no-project', error: 'No remote.', otherHosts: [], hosts: [] });
    expect(none.container.textContent).not.toContain('If ');
  });

  test('the sign-in: asked for, naming the host', async () => {
    const { container } = await missing({ state: 'signed-out', target: target(), hosts: [], error: 'Sign in to gitlab.com: in a terminal, run glab auth login, then try again.' });
    expect(container.querySelector('.git-empty-title')?.textContent).toBe('Sign in to gitlab.com');
    expect(container.textContent).toContain('glab auth login');
  });

  test('a failure is shown as it is, and Read again asks main again', async () => {
    const { container, pick } = await missing({ state: 'failed', error: 'not a git repository', code: 'git-failed' });
    expect(container.querySelector('.git-empty-title')?.textContent).toBe('GitLab could not be read');
    expect(container.textContent).toContain('not a git repository');
    world.api.getGitlabStatus.mockResolvedValue(ready());
    fireEvent.click(pick('[data-act="refresh"]'));
    await flush();
    expect(world.api.getGitlabStatus).toHaveBeenCalledTimes(2);
    expect(container.querySelector('#gitlab-view')).not.toBeNull();
  });

  test('Missing draws each state without a controller', () => {
    const { container } = render(<Missing status={{ state: 'failed', error: 'x', code: 'c' }} onRefresh={() => {}} />);
    const button = container.querySelector('[data-act="refresh"]');
    expect(button?.textContent).toBe('Read again');
    // The text button is a word button of the page, not the 24 px box of the icon that refreshes the changes list: its label would wrap in that box.
    expect(button?.classList.contains('ws-btn')).toBe(true);
    expect(container.querySelector('.git-refresh-btn')).toBeNull();
  });
});

describe('a project that is ready', () => {
  test('has the bar of views, merge requests first, and a view not there yet says so', async () => {
    const { container, pick } = await draw();
    const tabs = [...container.querySelectorAll<HTMLElement>('.git-workspace-nav-btn')];
    expect(tabs.map(tab => tab.textContent)).toEqual(['Merge Requests', 'Issues', 'Pipelines']);
    expect(tabs.map(tab => tab.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
    expect(pick('#gitlab-view .git-tab-title').textContent).toBe('Merge requests');
    fireEvent.click(container.querySelector('#gitlab-pipelines-tab') as HTMLElement);
    expect(container.querySelector('#gitlab-pipelines-tab')?.getAttribute('aria-selected')).toBe('true');
    expect(pick('#gitlab-view #gitlab-pipelines')).not.toBeNull();
  });

  test('has no remote picker for one remote, and one for several', async () => {
    expect((await draw()).container.querySelector('.session-filter-select')).toBeNull();
    world.api.getGitlabStatus.mockResolvedValue(ready({ remotes: [{ name: 'origin', host: 'gitlab.com', slug: 'acme/widgets' }, { name: 'upstream', host: 'gitlab.com', slug: 'org/widgets' }] }));
    const { pick, ctl } = await draw();
    const select = pick('.session-filter-select') as HTMLSelectElement;
    expect([...select.options].map(option => option.textContent)).toEqual(['origin (acme/widgets)', 'upstream (org/widgets)']);
    fireEvent.change(select, { target: { value: 'upstream' } });
    await flush();
    expect(world.api.getGitlabStatus).toHaveBeenLastCalledWith('p1', PATH, { remote: 'upstream' });
    expect(ctl.repoStatus(PATH).remote).toBe('upstream');
  });
});

test('a seam that was not filled stops the tab with a plain message', async () => {
  pageDeps.repoPaths = () => { throw new Error('The GitLab tab is not set up'); };
  const ctl = new GitlabController(PROJECT);
  render(<GitlabTab ctl={ctl} />);
  await expect(ctl.open()).rejects.toThrow('The GitLab tab is not set up');
});
