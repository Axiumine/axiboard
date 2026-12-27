// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Issues view as a whole: reading the repositories, the folders that are no repository, the repository tabs, and which page it draws.
import { fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { flush, head, issue, PATH, PROJECT, setUpWorld, tearDownWorld } from '../../../../testing/issues-kit';
import { newIssueDraft } from './model';
import type { World } from '../../../../testing/issues-kit';
import { IssuesController } from './controller';
import type { IssuesRepoData, Page } from './model';
import { IssuesTab } from './IssuesTab';
import { pageDeps } from './page-deps';
import { must } from '../../../../testing/must';

let world: World;
beforeEach(() => {
  world = setUpWorld();
});
afterEach(tearDownWorld);

async function draw(prepare: (ctl: IssuesController) => void = () => {}) {
  const ctl = new IssuesController(PROJECT);
  prepare(ctl);
  const view = render(<IssuesTab ctl={ctl} />);
  const before = view.container.textContent;
  await flush();
  const pick = (selector: string): HTMLElement => must(view.container.querySelector<HTMLElement>(selector));
  return { ...view, ctl, pick, before };
}

const onPage =
  (page: Page, extra: Partial<IssuesRepoData> = {}) =>
  (ctl: IssuesController): void => {
    Object.assign(ctl.repoData(PATH), { page, nameWithOwner: 'acme/widgets', repoId: 'R1', loadedAt: Date.now(), ...extra });
  };

describe('before and without repositories', () => {
  test('says the repositories are being read, then draws the list', async () => {
    const { before, container, pick } = await draw();
    expect(before).toBe('Reading repositories…');
    expect(pick('#iss-summary')).not.toBeNull();
    expect(container.textContent).not.toContain('Reading repositories…');
    expect(world.api.getIssues).toHaveBeenCalledWith('p1', PATH, { query: 'is:open', maxAge: 60_000 });
  });

  test('reads the sessions filed under the issues', async () => {
    const { ctl } = await draw();
    expect(world.api.getProjectPlan).toHaveBeenCalledWith('p1');
    expect(ctl.state.links).toEqual([]);
  });

  test('a list of folders that could not be read is as none', async () => {
    pageDeps.loadRepositories = () => Promise.resolve();
    expect((await draw()).container.querySelector('.git-empty-title')?.textContent).toBe('No folders attached');
  });

  test('a project with no folders says none are attached', async () => {
    world.repositories.length = 0;
    const { container } = await draw();
    expect(container.querySelector('.git-empty-title')?.textContent).toBe('No folders attached');
    expect(container.textContent).toContain('Attach a repository to this project');
    expect(world.api.getIssues).not.toHaveBeenCalled();
  });
});

describe('a folder that is no repository', () => {
  test('is said so, with its path, and nothing is read for it', async () => {
    world.repositories[0] = { path: PATH, git: false };
    const { container, pick } = await draw();
    expect(container.querySelector('.git-empty-title')?.textContent).toBe('Not a Git repository');
    expect(pick('.git-empty-state').textContent).toContain(PATH);
    expect(world.api.getIssues).not.toHaveBeenCalled();
  });

  test('keeps the repository tabs over it, so another folder can be chosen', async () => {
    world.repositories.push({ path: '/code/gadgets', git: false });
    const { container } = await draw((ctl) => {
      ctl.state.selectedRepo = '/code/gadgets';
    });
    expect(container.querySelector('.gg-repo-picker')).not.toBeNull();
    expect(container.querySelector('.git-empty-title')?.textContent).toBe('Not a Git repository');
  });
});

describe('the repository tabs', () => {
  test('are not there for one repository', async () => {
    expect((await draw()).container.querySelector('.gg-repo-picker')).toBeNull();
  });

  test('switch the repository whose issues are shown', async () => {
    world.repositories.push({ path: '/code/gadgets' });
    world.api.getIssues.mockImplementation((_id, folder) =>
      Promise.resolve({
        ok: true,
        nameWithOwner: folder === PATH ? 'acme/widgets' : 'acme/gadgets',
        items: [issue(folder === PATH ? 1 : 2)],
      }),
    );
    const { pick, container, ctl } = await draw();
    expect(pick('#iss-summary').textContent).toBe('acme/widgets');
    expect(container.querySelectorAll('.gg-repo-option')).toHaveLength(2);
    fireEvent.click(must(container.querySelector<HTMLElement>('.gg-repo-name[data-index="1"]')));
    await flush();
    expect(ctl.state.selectedRepo).toBe('/code/gadgets');
    expect(pick('#iss-summary').textContent).toBe('acme/gadgets');
    expect(container.querySelector('.iss-item')?.getAttribute('data-issue')).toBe('2');
    expect(container.querySelector('.gg-repo-option.active')?.textContent).toBe('gadgets');
  });
});

describe('the page it draws', () => {
  test('the list by default', async () => {
    world.api.getIssues.mockResolvedValue({ ok: true, nameWithOwner: 'acme/widgets', items: [issue(1), issue(2)] });
    const { container } = await draw();
    expect(container.querySelectorAll('.iss-item')).toHaveLength(2);
    expect(container.querySelector('#iss-new')).not.toBeNull();
  });

  test("an issue's page for the page that names one", async () => {
    const { container } = await draw((ctl) => {
      onPage({ kind: 'issue', number: 7 })(ctl);
      ctl.detailOf(PATH, 7).head = head();
    });
    expect(container.querySelector('.iss-title')?.textContent).toContain('Fix the cart');
    expect(container.querySelector('#iss-list')).toBeNull();
  });

  test('the new issue page for the page that is new', async () => {
    const { container } = await draw((ctl) => {
      onPage({ kind: 'new' })(ctl);
      ctl.repoData(PATH).draft = { ...newIssueDraft('R1'), templates: [], started: true };
    });
    expect(container.querySelector('#iss-new-title')).not.toBeNull();
    expect(container.querySelector('#iss-list')).toBeNull();
  });

  test('follows the controller: opening an issue from the list draws its page', async () => {
    world.api.getIssues.mockResolvedValue({ ok: true, nameWithOwner: 'acme/widgets', items: [issue(7)] });
    const { container } = await draw();
    fireEvent.click(must(container.querySelector<HTMLElement>('.pr-row')));
    await flush();
    expect(world.api.getIssue).toHaveBeenCalledWith('p1', PATH, { number: 7 });
    expect(container.querySelector('.iss-title')?.textContent).toContain('Fix the cart');
    fireEvent.click(must(container.querySelector<HTMLElement>('#iss-back')));
    await flush();
    expect(container.querySelector('#iss-list')).not.toBeNull();
  });
});
